#!/usr/bin/env bash
#
# Leftover `/review` count for a PR, shared by everyone who cannot push. Each PR starts with one.
# A maintainer's `/allow-extra-reviews` banks more, and each leftover `/review` spends one.
# The ledger is the bot's own quota comment, same as a `/resolve`, so a run that dies after banking
# still leaves the spend on the thread. Every grant, spend and refusal is a hidden record appended to
# that one comment, which the bot rewrites with the count left and one history line per record.
# Older PRs carry one quota comment per record; `remaining` reads every record in every one of them.
#
# Author-filtered: a marker is a label anyone can type. The record bodies are written here so the
# workflow and the self-check post the same bytes.
#
# Usage: review-quota.sh remaining                     # ndjson comments on stdin; prints a non-negative integer
#        review-quota.sh append <op> <n> <by> <ref> [start]
#                                                      # the quota comment's body on stdin (empty when there is
#                                                      # none); prints it with the record added. op is
#                                                      # grant|consume|refuse, n is the grant (0 otherwise),
#                                                      # ref names the event, so a re-run adds nothing twice,
#                                                      # and start is what the PR's other quota comments leave
#                                                      # (older PRs have one per record; default: the initial 1)
#        review-quota.sh has <ref>                     # ndjson comments on stdin; exit 0 when ref is recorded
#        review-quota.sh --self-check

set -euo pipefail

INITIAL=1
MARKER='<!-- claude-pr-review-quota:v1'

# Every record in every quota comment the bot posted, oldest comment first, in body order.
records() {
  jq -s --arg m "$MARKER" '
    [.[] | select(.user.login == "github-actions[bot]" and .user.type == "Bot" and (.body | startswith($m)))
     | .body | [scan("(?s)<!-- claude-pr-review-quota:v1\n(.*?)\n-->")][] | (.[0] | fromjson)? // empty]'
}

# The count after each record, folded from $1 (default the initial leftover) and floored at 0, as
# `{r, before, after}`.
fold() {
  jq --argjson initial "${1:-$INITIAL}" '
    reduce .[] as $r ({left: $initial, out: []};
      (if $r.op == "grant" then .left + ($r.n | numbers // 0)
       elif $r.op == "consume" then ([.left - 1, 0] | max)
       else .left end) as $after
      | .out += [{r: $r, before: .left, after: $after}] | .left = $after)'
}

remaining() {
  records | fold | jq -r '.left'
}

has() {
  records | jq -e --arg ref "$1" 'any(.[]; .ref == $ref)' > /dev/null
}

append() {
  local op=$1 n=$2 by=$3 ref=$4 start=${5:-$INITIAL}
  jq -Rs --arg m "$MARKER" --arg op "$op" --argjson n "$n" --arg by "$by" --arg ref "$ref" '
    [scan("(?s)<!-- claude-pr-review-quota:v1\n(.*?)\n-->")[] | fromjson? // empty]
    | if any(.[]; .ref == $ref) then .
      # A refusal right after one to the same person only takes the new ref: refused requests cost
      # nothing to send, and each would otherwise grow the comment towards the size limit of GitHub.
      elif $op == "refuse" and ((last // {}) | .op == "refuse" and .by == $by) then .[-1].ref = $ref
      else . + [{op: $op, n: $n, by: $by, ref: $ref}] end
  ' | fold "$start" | jq -r --arg m "$MARKER" '
    def who: if .by then "@\(.by)" else "someone" end;
    def line: (.r | who) as $who
      | if .r.op == "grant" then "- \($who) granted \(.r.n): \(.before) → \(.after)"
        elif .r.op == "consume" then "- \($who)\u0027s `/review`: \(.before) → \(.after)"
        else "- \($who)\u0027s `/review` was refused: none left" end;
    ([.out[].r | "\($m)\n\(del(.. | nulls) | tojson)\n-->"] | join("\n")),
    "",
    "**This PR has \(.left) `/review` request\(if .left == 1 then "" else "s" end) left** for people without write access. A maintainer can comment `/allow-extra-reviews` (3 more) or `/allow-extra-reviews N`, or add that line to an earlier such comment.",
    "",
    (.out[] | line)'
}

self_check() {
  local failures=0

  comment() {
    jq -nc --arg login "$1" --arg type "$2" --arg body "$3" \
      '{user:{login:$login,type:$type},body:$body}'
  }

  # The layout older PRs carry: one quota comment per record, with no by or ref.
  legacy() {
    comment 'github-actions[bot]' Bot "$(printf '%s\n%s\n-->\nThis PR has some left.' "$MARKER" "$1")"
  }

  # One quota comment built by `append`, one record per `op:n` argument.
  single() {
    local body='' arg i=0
    for arg in "$@"; do
      i=$((i + 1))
      body=$(printf '%s' "$body" | append "${arg%%:*}" "${arg#*:}" user "ref$i")
    done
    comment 'github-actions[bot]' Bot "$body"
  }

  check() {
    local name=$1 input=$2 expected=$3 got
    got=$(printf '%s\n' "$input" | remaining) || {
      echo "  FAIL  $name (remaining exited $?)"
      failures=$((failures + 1))
      return
    }
    if [ "$got" = "$expected" ]; then
      echo "  ok    $name"
    else
      echo "  FAIL  $name"
      echo "        expected $expected"
      echo "        got      $got"
      failures=$((failures + 1))
    fi
  }

  check 'no comments is the initial leftover' '' 1
  check 'one spend' "$(single consume:0)" 0
  check 'spent then granted the default 3' "$(single consume:0 grant:3)" 3
  check 'grant smaller than the default' "$(single consume:0 grant:1)" 1
  check 'grant of 0 changes nothing' "$(single consume:0 grant:0)" 0
  check 'unused leftover plus a grant' "$(single grant:3)" 4
  check 'two spends without a grant floor at 0' "$(single consume:0 consume:0)" 0
  check 'a refusal spends nothing' "$(single consume:0 refuse:0 grant:2)" 2
  check 'older one-comment-per-record layout' \
    "$(printf '%s\n%s\n' "$(legacy '{"op":"consume"}')" "$(legacy '{"op":"grant","n":3}')")" 3
  check 'legacy records then the single comment' \
    "$(printf '%s\n%s\n' "$(legacy '{"op":"consume"}')" "$(single grant:3 consume:0)")" 2
  check 'non-bot forgery is ignored' \
    "$(printf '%s\n%s\n' \
      "$(comment evil User "$(printf '%s\n{"op":"grant","n":99}\n-->' "$MARKER")")" \
      "$(single consume:0)")" \
    0

  local body
  body=$(printf '' | append grant 3 maint e1 | append grant 3 maint e1)
  if [ "$(printf '%s' "$body" | grep -c '^- ')" = 1 ]; then
    echo '  ok    a re-run with the same ref records nothing twice'
  else
    echo '  FAIL  a re-run with the same ref records nothing twice'
    failures=$((failures + 1))
  fi

  body=$(printf '' | append consume 0 alice e1 | append grant 3 maint e2 | append refuse 0 bob e3)
  if [ "$(printf '%s' "$body" | grep '^- ')" = "$(printf '%s\n%s\n%s' \
      "- @alice's \`/review\`: 1 → 0" '- @maint granted 3: 0 → 3' "- @bob's \`/review\` was refused: none left")" ] \
    && printf '%s' "$body" | grep -q '^\*\*This PR has 3 `/review` requests left\*\*' \
    && [ "$(printf '%s' "$body" | head -c ${#MARKER})" = "$MARKER" ]; then
    echo '  ok    the comment opens with a record, then the count left, then the history'
  else
    echo '  FAIL  the comment opens with a record, then the count left, then the history'
    echo "        got $(printf '%q' "$body")"
    failures=$((failures + 1))
  fi

  body=$(printf '' | append consume 0 alice e1 3)
  if printf '%s' "$body" | grep -q "^- @alice's \`/review\`: 3 → 2$"; then
    echo '  ok    the history continues from what older quota comments left'
  else
    echo '  FAIL  the history continues from what older quota comments left'
    echo "        got $(printf '%q' "$body")"
    failures=$((failures + 1))
  fi

  body=$(printf '' | append consume 0 bob e1 | append refuse 0 bob e2 | append refuse 0 bob e3)
  if [ "$(printf '%s' "$body" | grep -c '^- ')" = 2 ] \
    && printf '%s\n' "$(comment 'github-actions[bot]' Bot "$body")" | has e3; then
    echo '  ok    repeated refusals to one person keep one line, under the newest ref'
  else
    echo '  FAIL  repeated refusals to one person keep one line, under the newest ref'
    echo "        got $(printf '%q' "$body")"
    failures=$((failures + 1))
  fi

  if printf '%s\n' "$(single grant:1)" | has ref1 && ! printf '%s\n' "$(single grant:1)" | has ref9; then
    echo '  ok    has finds a recorded ref and only that'
  else
    echo '  FAIL  has finds a recorded ref and only that'
    failures=$((failures + 1))
  fi

  if printf 'not json\n' | remaining >/dev/null 2>&1; then
    echo '  FAIL  malformed input should exit non-zero'
    failures=$((failures + 1))
  else
    echo '  ok    malformed input exits non-zero'
  fi

  if [ "$failures" -gt 0 ]; then
    echo "$failures case(s) failed"
    exit 1
  fi
  echo "all cases passed"
}

case "${1:-}" in
  --self-check) self_check ;;
  remaining) remaining ;;
  has)
    [ $# -eq 2 ] || { echo 'usage: review-quota.sh has <ref>' >&2; exit 1; }
    has "$2"
    ;;
  append)
    [ $# -eq 5 ] || [ $# -eq 6 ] || { echo 'usage: review-quota.sh append <op> <n> <by> <ref> [start]' >&2; exit 1; }
    case $2 in grant | consume | refuse) ;; *) echo "unknown op '$2'" >&2; exit 1 ;; esac
    [[ $3 =~ ^[0-9]+$ ]] || { echo "n must be a non-negative integer, got '$3'" >&2; exit 1; }
    [[ ${6:-0} =~ ^[0-9]+$ ]] || { echo "start must be a non-negative integer, got '$6'" >&2; exit 1; }
    append "$2" "$3" "$4" "$5" "${6:-$INITIAL}"
    ;;
  *)
    echo 'usage: review-quota.sh remaining | has <ref> | append <op> <n> <by> <ref> [start] | --self-check' >&2
    exit 1
    ;;
esac
