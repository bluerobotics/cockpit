#!/usr/bin/env bash
# Block until Cockpit's review bot publishes a review round newer than the one
# already addressed, then print a single wake sentinel on stdout.
#
# Used by the skill's loop mode: the agent arms this in a background shell with
# output monitoring on `^PR_CATCHUP_WAKE` and gets woken when the next review
# round lands (or when the wait gives up).
#
# Usage: wait_for_review.sh <pr-number> <addressed-seq> [options]
#   --round N        round the agent is on, echoed back in the payload (default 1)
#   --max-rounds N   echoed back in the payload (default 10)
#   --poll S         seconds between polls (default 60)
#   --nudge-after S  seconds of silence before re-posting `/review` (default 1800)
#   --max-nudges N   most `/review` nudges to post (default 2)
#   --timeout S      give up and wake anyway after this long (default 7200)
#   --trigger-comment ID  your follow-up comment, whose `/review round N` line is the trigger:
#                    a nudge removes that line and adds it back instead of posting a `/review`
#                    comment. Needs --trigger-round.
#   --trigger-round N     the N in that line, i.e. the round being answered
#   --self-check     verify the marker parsing against a fixture and exit
#
# Exactly one sentinel line is printed before exit; everything else is progress:
#   PR_CATCHUP_WAKE {"event":"new-review","seq":2,"sha":"...","url":"...","round":2,"maxRounds":10}
#   PR_CATCHUP_WAKE {"event":"timeout","waited":7200,"nudges":2,"round":2,"maxRounds":10}
#
# Requires: gh (authenticated), jq.

set -euo pipefail

# Both mirror the contract in .github/workflows/claude-pr-review*.yml: every review
# round opens with the marker, and these are the two workflows that publish one.
#
# The trailing $ is load-bearing, not an oversight: a third workflow is named
# "Claude PR Review Current" and it only sets the review-is-current status on a push.
# It publishes no review, so counting it would suppress nudges after every push.
MARKER_PREFIX='<!-- claude-pr-review-bot:v1'
WORKFLOW_REGEX='^Claude PR (Review|Re-review)$'

# Newest review round by marker seq, as {seq, sha, url}; empty when there is none. A bot that
# keeps every round in one comment repeats the marker at the start of each round, so every
# marker line in a body counts, not only the first. Only the bot's own comments count: a
# marker is a label anyone can type, and a forged round could stop or misdirect the loop.
LATEST_JQ='
  [.[] | select(.user.login == "github-actions[bot]" and .user.type == "Bot" and (.body | startswith($marker)))
   | .html_url as $url
   | .body | match("(?m)^<!-- claude-pr-review-bot:v1 seq=([0-9]+)(?: sha=([0-9a-fA-F]+))?"; "g")
   | {seq: (.captures[0].string | tonumber), sha: (.captures[1].string // ""), url: $url}]
  | max_by(.seq) // empty
'

# The newest `/review` trigger the authenticated user posted, as {id}; empty when there
# is none. Both filters are load-bearing, since the id goes straight into a DELETE: the
# body must be the bare trigger and nothing else, and the comment must be one of ours.
OWN_TRIGGER_JQ='
  map(select((.body | gsub("^\\s+|\\s+$"; "")) == "/review"))
  | map(select(.user.login == $me))
  | max_by(.created_at) // empty
  | {id: .id}
'

err() { echo "ERROR: $*" >&2; exit 1; }
command -v gh >/dev/null 2>&1 || err "gh CLI not found. Install: https://cli.github.com"
command -v jq >/dev/null 2>&1 || err "jq not found. Install jq."

if [ "${1:-}" = "--self-check" ]; then
  GOT="$(jq -c --arg marker "$MARKER_PREFIX" "$LATEST_JQ" <<'JSON'
[ {"body":"just a comment","html_url":"u0","user":{"login":"someone","type":"User"}},
  {"body":"<!-- claude-pr-review-bot:v1 seq=2 sha=beef123 -->\n## Re-review","html_url":"u2","user":{"login":"github-actions[bot]","type":"Bot"}},
  {"body":"<!-- claude-pr-review-bot:v1 seq=1 sha=cafe456 -->\n## Review","html_url":"u1","user":{"login":"github-actions[bot]","type":"Bot"}},
  {"body":"<!-- claude-pr-review-bot:v1 seq=9 sha=forged -->","html_url":"u8","user":{"login":"evil","type":"User"}},
  {"body":"<!-- claude-pr-review-bot:v1 no seq here -->","html_url":"u9","user":{"login":"github-actions[bot]","type":"Bot"}} ]
JSON
)"
  WANT='{"seq":2,"sha":"beef123","url":"u2"}'
  [ "$GOT" = "$WANT" ] || err "self-check failed (latest review): got $GOT, want $WANT"

  GOT="$(jq -c --arg marker "$MARKER_PREFIX" "$LATEST_JQ" <<'JSON'
[ {"body":"<!-- claude-pr-review-bot:v1 seq=1 sha=aaa -->\nr1\n\n<!-- claude-pr-review-bot:v1 seq=3 sha=ccc -->\nr3\n\n<!-- claude-pr-review-bot:v1 seq=2 sha=bbb -->\nr2","html_url":"one","user":{"login":"github-actions[bot]","type":"Bot"}} ]
JSON
)"
  WANT='{"seq":3,"sha":"ccc","url":"one"}'
  [ "$GOT" = "$WANT" ] || err "self-check failed (rounds in one comment): got $GOT, want $WANT"

  # The id this picks is deleted without further confirmation, so the fixture carries
  # every near miss: another author's trigger, a `/review` with content after it, and
  # the older of our own two.
  GOT="$(jq -c --arg me "me" "$OWN_TRIGGER_JQ" <<'JSON'
[ {"id":1,"body":"/review","user":{"login":"me"},"created_at":"2026-01-01T00:00:00Z"},
  {"id":2,"body":"/review please, and also fix the tests","user":{"login":"me"},"created_at":"2026-01-04T00:00:00Z"},
  {"id":3,"body":" /review\n","user":{"login":"me"},"created_at":"2026-01-03T00:00:00Z"},
  {"id":4,"body":"/review","user":{"login":"someone-else"},"created_at":"2026-01-05T00:00:00Z"} ]
JSON
)"
  WANT='{"id":3}'
  [ "$GOT" = "$WANT" ] || err "self-check failed (own trigger): got $GOT, want $WANT"

  GOT="$(jq -c --arg me "me" "$OWN_TRIGGER_JQ" <<<'[{"id":9,"body":"nothing here","user":{"login":"me"},"created_at":"2026-01-01T00:00:00Z"}]')"
  [ -z "$GOT" ] || err "self-check failed (no trigger): got $GOT, want nothing"

  echo "self-check OK"
  exit 0
fi

REPO="bluerobotics/cockpit"; PR="${1:-}"; AFTER_SEQ="${2:-}"
[ -n "$PR" ] && [ -n "$AFTER_SEQ" ] \
  || err "usage: wait_for_review.sh <pr-number> <addressed-seq> [options]"
[[ "$PR" =~ ^[0-9]+$ ]] || err "expected a PR number, got '$PR'"
[[ "$AFTER_SEQ" =~ ^[0-9]+$ ]] || err "expected the addressed seq as a number, got '$AFTER_SEQ'"
shift 2

ROUND=1; MAX_ROUNDS=10; POLL=60; NUDGE_AFTER=1800; MAX_NUDGES=2; TIMEOUT=7200
TRIGGER_COMMENT=""; TRIGGER_ROUND=""
while [ $# -gt 0 ]; do
  case "$1" in
    --round) ROUND="${2:-}"; shift 2 ;;
    --max-rounds) MAX_ROUNDS="${2:-}"; shift 2 ;;
    --poll) POLL="${2:-}"; shift 2 ;;
    --nudge-after) NUDGE_AFTER="${2:-}"; shift 2 ;;
    --max-nudges) MAX_NUDGES="${2:-}"; shift 2 ;;
    --timeout) TIMEOUT="${2:-}"; shift 2 ;;
    --trigger-comment) TRIGGER_COMMENT="${2:-}"; shift 2 ;;
    --trigger-round) TRIGGER_ROUND="${2:-}"; shift 2 ;;
    *) err "unknown option '$1'" ;;
  esac
done
for pair in "round:$ROUND" "max-rounds:$MAX_ROUNDS" "poll:$POLL" "nudge-after:$NUDGE_AFTER" \
            "max-nudges:$MAX_NUDGES" "timeout:$TIMEOUT"; do
  [[ "${pair#*:}" =~ ^[0-9]+$ ]] || err "--${pair%%:*} expects a number, got '${pair#*:}'"
done
if [ -n "$TRIGGER_COMMENT$TRIGGER_ROUND" ]; then
  [[ "$TRIGGER_COMMENT" =~ ^[0-9]+$ ]] && [[ "$TRIGGER_ROUND" =~ ^[0-9]+$ ]] \
    || err "--trigger-comment and --trigger-round go together, both as numbers"
fi

wake() { printf 'PR_CATCHUP_WAKE %s\n' "$1"; exit 0; }

# Every page, oldest first: this endpoint takes no sort order, and a PR past 100 comments keeps
# its newest ones on later pages.
all_comments() {
  gh api --paginate "repos/$REPO/issues/$PR/comments?per_page=100" --jq '.[]' 2>&1
}

# A read that fails is reported rather than swallowed: silent failures are
# indistinguishable from "no review yet", which would burn the whole wait.
latest_review() {
  local raw
  raw="$(all_comments)" || {
    echo "[wait] WARNING: cannot read comments on $REPO#$PR — ${raw%%$'\n'*}" >&2
    return 1
  }
  jq -sc --arg marker "$MARKER_PREFIX" "$LATEST_JQ" <<<"$raw"
}

# True unless we can prove no review run is queued or running, so an unknown answer
# counts as busy: skipping a nudge only costs a wait.
#
# A nudge over a run in flight no longer destroys it — claude-pr-review-continue.yml
# sets `cancel-in-progress: false` and serializes on `claude-pr-rereview-serial-<pr>`,
# so a superseded `/review` queues behind the running one. It still costs a duplicate
# run against the PR's review quota, which is reason enough to wait it out.
#
# The query is repo-wide, since a `/review` run is triggered by issue_comment and so
# does not carry the PR's branch. Another PR's review therefore reads as busy here.
# That only delays a nudge, which is the harmless direction to be wrong in.
review_in_flight() {
  local running
  running="$(gh run list --repo "$REPO" --limit 30 --json workflowName,status 2>/dev/null \
    | jq --arg re "$WORKFLOW_REGEX" '[.[]
        | select(.workflowName | test($re))
        | select(.status == "queued" or .status == "in_progress")] | length' 2>/dev/null)" || running=""
  [ "$running" = "0" ] && return 1 || return 0
}

# Only our own `/review` is ever deleted, so without a login there is nothing safe to
# match on and the nudge falls back to posting alone.
ME="$(gh api user --jq .login 2>/dev/null || true)"
[ -n "$ME" ] || echo "[wait] WARNING: cannot read the authenticated login — nudges will post without clearing the old trigger." >&2

# Re-trigger the review bot by replacing the trigger that went unanswered rather than
# stacking another one under it. A `/review` already sitting on the PR fires nothing on
# its own, so the delete is what makes the repost a fresh event instead of a duplicate,
# and it keeps the thread down to one live trigger for the next round to reason about.
# The delete is best-effort: a nudge that cannot tidy up still beats no nudge.
#
# With a trigger comment the bot is asked by an edit instead: the `/review round N` line is
# taken out and put back, and only the second edit adds the line, which is what the bot
# reads as a request. Nothing is posted and nothing is deleted.
renudge() {
  local raw trigger id body line
  if [ -n "$TRIGGER_COMMENT" ]; then
    line="/review round $TRIGGER_ROUND"
    body="$(gh api "repos/$REPO/issues/comments/$TRIGGER_COMMENT" --jq .body)" || return 1
    jq -n --arg b "$body" --arg l "$line" \
      '{body: ($b | split("\n") | map(select(sub("\\s+$"; "") != $l)) | join("\n"))}' \
      | gh api -X PATCH "repos/$REPO/issues/comments/$TRIGGER_COMMENT" --input - >/dev/null || return 1
    jq -n --arg b "$body" '{body: $b}' \
      | gh api -X PATCH "repos/$REPO/issues/comments/$TRIGGER_COMMENT" --input - >/dev/null
    return
  fi
  if [ -n "$ME" ]; then
    raw="$(all_comments 2>/dev/null)" || raw=""
    trigger="$([ -n "$raw" ] && jq -sc --arg me "$ME" "$OWN_TRIGGER_JQ" <<<"$raw" || true)"
    if [ -n "$trigger" ]; then
      id="$(jq -r '.id' <<<"$trigger")"
      if gh api -X DELETE "repos/$REPO/issues/comments/$id" >/dev/null 2>&1; then
        echo "[wait] deleted the unanswered /review (comment $id)."
      else
        echo "[wait] WARNING: could not delete the unanswered /review (comment $id) — posting the new one anyway." >&2
      fi
    fi
  fi
  gh pr comment "$PR" --repo "$REPO" --body "/review" >/dev/null 2>&1
}

START="$(date +%s)"
QUIET_SINCE="$START"
NUDGES=0
echo "[wait] PR #$PR on $REPO: waiting for a review with seq > $AFTER_SEQ (round $ROUND/$MAX_ROUNDS)"

while :; do
  LATEST="$(latest_review || true)"
  SEQ=0
  [ -n "$LATEST" ] && SEQ="$(jq -r '.seq' <<<"$LATEST")"

  if [ "$SEQ" -gt "$AFTER_SEQ" ]; then
    wake "$(jq -cn --argjson l "$LATEST" --argjson round "$ROUND" --argjson max "$MAX_ROUNDS" \
      '{event:"new-review", seq:$l.seq, sha:$l.sha, url:$l.url, round:$round, maxRounds:$max}')"
  fi

  NOW="$(date +%s)"
  ELAPSED=$(( NOW - START ))
  QUIET=$(( NOW - QUIET_SINCE ))

  if [ "$QUIET" -ge "$NUDGE_AFTER" ] && [ "$NUDGES" -lt "$MAX_NUDGES" ]; then
    if review_in_flight; then
      echo "[wait] ${QUIET}s quiet, but a review run is queued or in progress — not nudging."
    elif renudge; then
      NUDGES=$(( NUDGES + 1 ))
      QUIET_SINCE="$NOW"
      echo "[wait] ${QUIET}s quiet with no run in flight — reposted /review (nudge $NUDGES/$MAX_NUDGES)."
    else
      echo "[wait] wanted to nudge but posting '/review' failed — will retry next poll."
    fi
  fi

  if [ "$ELAPSED" -ge "$TIMEOUT" ]; then
    wake "$(jq -cn --argjson w "$ELAPSED" --argjson n "$NUDGES" --argjson round "$ROUND" \
      --argjson max "$MAX_ROUNDS" \
      '{event:"timeout", waited:$w, nudges:$n, round:$round, maxRounds:$max}')"
  fi

  echo "[wait] ${ELAPSED}s elapsed, latest seq=$SEQ, ${NUDGES} nudge(s) sent"
  sleep "$POLL"
done
