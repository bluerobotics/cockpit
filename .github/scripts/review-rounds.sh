#!/usr/bin/env bash
#
# Every round of the automated review lives in one comment: each round is appended to it as its own
# collapsed block, opening with its marker line and closing with its ledger. This script is the one
# place that knows that layout.
#
# `split` turns a stream of issue-comment JSON objects (as `gh api --paginate --jq '.[]'` prints
# them) into the same stream with each bot review comment exploded into one object per round, body
# starting at that round's marker. Every reader written for one-comment-per-round keeps working on
# its output. Only comments the workflow itself posted are split: a marker is a label anyone can type.
# A round's `created_at` is the comment's for the first round and `updated_at` for the last, which is
# when that round was appended.
# ponytail: middle rounds carry the comment's created_at, nothing reads their time today; stamp the
# marker with a time if a reader ever needs it.
#
# `latest` prints the newest round number in that stream, 0 when there is none.
#
# `append` prints the comment body with a new round appended, after trimming the collapsed blocks of
# older rounds when the result would pass GitHub's comment size limit. Blocks go in a fixed order —
# the clean-sections list, then commit hygiene, then the change map, then the since-last-round
# block — oldest round first, and only as many as needed. The trimmed text stays in the comment's
# edit history. Exits 3 when the round cannot fit even then, so the caller starts a new comment.
#
# Usage: review-rounds.sh split                         # ndjson comments on stdin
#        review-rounds.sh latest                        # ndjson comments on stdin
#        review-rounds.sh append <comment-body> <review> # prints the new body, exit 3 if it cannot fit
#        review-rounds.sh --self-check

set -euo pipefail

MARKER='<!-- claude-pr-review-bot:v1'

split() {
  jq -c --arg m "$MARKER" '
    if .user.login == "github-actions[bot]" and .user.type == "Bot" and (.body | startswith($m)) then
      . as $c
      | [.body | splits("\n+(?=" + $m + " )")] as $rounds
      | range(0; $rounds | length) as $i
      | $c + {body: $rounds[$i],
              created_at: (if $i > 0 and $i == ($rounds | length) - 1 then ($c.updated_at // $c.created_at)
                           else $c.created_at end)}
    else . end
  '
}

latest() {
  split | jq -rs --arg m "$MARKER" '
    [.[] | select(.user.login == "github-actions[bot]" and .user.type == "Bot" and (.body | startswith($m)))
     | (.body | capture("seq=(?<n>[0-9]+)").n | tonumber)?] | max // 0'
}

append() {
  local body=$1 review=$2
  # GitHub rejects a comment body over 65536 characters; the margin covers the separator and any
  # counting difference on its side. Overridable so the self-check can exercise the trimming.
  local limit=${REVIEW_COMMENT_LIMIT:-65000}
  jq -nr --rawfile body "$body" --rawfile review "$review" --arg m "$MARKER" --argjson limit "$limit" '
    def note: "_Trimmed so later rounds fit in this comment. The full text is in the edit history._";
    # One collapsed block per pattern, matched by the start of its <summary>; these blocks hold no
    # nested <details>, so the first </details> after the summary closes it.
    def trim($p): sub("(?s)(?<h><summary>" + $p + "[^\n]*</summary>\n).*?(?<t>\n</details>)";
                      "\(.h)\n\(note)\n\(.t)");
    def joined($new): (. + [$new]) | join("\n\n");
    ($review | sub("\\s+$"; "")) as $new
    | [$body | sub("\\s+$"; "") | splits("\n+(?=" + $m + " )")] as $rounds
    | ["Sections with nothing to report", "8\\. Commit Hygiene", "Change map", "Since round"] as $order
    | [$order[] as $p | range(0; $rounds | length) | [$p, .]] as $steps
    | reduce $steps[] as $s ($rounds;
        if (joined($new) | length) <= $limit then . else .[$s[1]] |= trim($s[0]) end)
    | joined($new)
    | if length <= $limit then . else ("" | halt_error(3)) end
  ' || return $?
}

self_check() {
  local failures=0 dir
  dir=$(mktemp -d)
  trap 'rm -rf "$dir"' RETURN

  expect() {
    local name=$1 got=$2 wanted=$3
    if [ "$got" = "$wanted" ]; then
      echo "  ok    $name"
    else
      echo "  FAIL  $name"
      echo "        expected: $wanted"
      echo "        got:      $got"
      failures=$((failures + 1))
    fi
  }

  round() {
    local seq=$1 filler=$2
    printf '%s seq=%s sha=s%s -->\n<details>\n<summary>VERDICT (Automated PR Review — round %s)</summary>\n\n' \
      "$MARKER" "$seq" "$seq" "$seq"
    printf '<details>\n<summary>Since round %s — 1 closed</summary>\n\nSINCE%s\n</details>\n\n' "$seq" "$filler"
    printf '<details>\n<summary>Change map — what was established before judging</summary>\n\nMAP%s\n</details>\n\n' "$filler"
    printf '<details>\n<summary>8. Commit Hygiene — 1 finding</summary>\n\nHYGIENE%s\n</details>\n\n' "$filler"
    printf '<details>\n<summary>Sections with nothing to report (8)</summary>\n\nCLEAN%s\n</details>\n\n</details>\n\n' "$filler"
    printf '<!-- claude-pr-review-ledger\n[{"id":"1.%s"}]\n-->\n' "$seq"
  }

  comment() {
    jq -nc --arg login "$1" --arg type "$2" --arg body "$3" \
      '{user:{login:$login,type:$type},body:$body,created_at:"t0",updated_at:"t9"}'
  }

  # split
  local one two got
  one=$(round 1 x)
  two=$(round 2 x)
  got=$(comment 'github-actions[bot]' Bot "$(printf '%s\n\n%s\n\n%s' "$one" "$two" "$(round 3 x)")" | split \
    | jq -sc 'map((.body | capture("seq=(?<n>[0-9]+)").n) as $n
                  | {seq: $n, at: .created_at, ledger: (.body | contains("\"1." + $n + "\""))})')
  expect 'split: one object per round, each with its own ledger, last round at updated_at' "$got" \
    '[{"seq":"1","at":"t0","ledger":true},{"seq":"2","at":"t0","ledger":true},{"seq":"3","at":"t9","ledger":true}]'
  expect 'split: a single round keeps created_at' \
    "$(comment 'github-actions[bot]' Bot "$one" | split | jq -sc 'map(.created_at)')" '["t0"]'
  expect 'split: a non-bot comment is passed through whole' \
    "$(comment evil User "$(printf '%s\n\n%s' "$one" "$two")" | split | jq -sc 'length')" 1
  expect 'split: other comments pass through' \
    "$(comment someone User 'plain comment' | split | jq -c .body)" '"plain comment"'

  expect 'latest: the newest round across the comment' \
    "$(comment 'github-actions[bot]' Bot "$(printf '%s\n\n%s' "$one" "$two")" | latest)" 2
  expect 'latest: 0 when there is no review' "$(comment someone User 'hi' | latest)" 0
  expect 'latest: a forged marker does not count' \
    "$(comment evil User "$(round 9 x)" | latest)" 0

  # append
  printf '%s\n' "$one" > "$dir/body"
  printf '%s\n' "$two" > "$dir/review"
  expect 'append: fits, nothing trimmed' "$(append "$dir/body" "$dir/review")" "$(printf '%s\n\n%s' "$one" "$two")"

  # Rounds 1 and 2 carry 1000 characters of filler in every block, so each trim saves about 900.
  local big full
  big=$(printf '%*s' 1000 '' | tr ' ' 'x')
  printf '%s\n\n%s\n' "$(round 1 "$big")" "$(round 2 "$big")" > "$dir/body"
  round 3 '' > "$dir/review"
  full=$(printf '%s\n\n%s\n\n%s' "$(round 1 "$big")" "$(round 2 "$big")" "$(round 3 '')" | jq -Rs length)
  # The blocks of rounds 1 and 2 that still hold their filler, one letter per block.
  kept() {
    REVIEW_COMMENT_LIMIT=$((full - $1)) append "$dir/body" "$dir/review" \
      | jq -Rrs '[splits("\n+(?=<!-- claude-pr-review-bot:v1 )")][:2]
                 | map([("CLEAN", "HYGIENE", "MAP", "SINCE") as $b | select(contains($b + "x")) | $b[:1]] | join(""))
                 | join(" ")'
  }
  expect 'append: clean-sections go first, in every older round, and nothing more' "$(kept 1500)" 'HMS HMS'
  expect 'append: then commit hygiene, oldest round first' "$(kept 2500)" 'MS HMS'
  expect 'append: the since-last-round block goes last' "$(kept 6000)" ' S'
  expect 'append: the new round is never trimmed' \
    "$(REVIEW_COMMENT_LIMIT=$((full - 1500)) append "$dir/body" "$dir/review" | grep -c "^$MARKER seq=3 ")" 1

  local code=0
  REVIEW_COMMENT_LIMIT=100 append "$dir/body" "$dir/review" > /dev/null 2>&1 || code=$?
  expect 'append: exits 3 when it cannot fit' "$code" 3

  if [ "$failures" -gt 0 ]; then
    echo "$failures case(s) failed"
    exit 1
  fi
  echo "all cases passed"
}

case "${1:-}" in
  --self-check) self_check ;;
  split) split ;;
  latest) latest ;;
  append)
    [ $# -eq 3 ] || { echo 'usage: review-rounds.sh append <comment-body> <review>' >&2; exit 1; }
    append "$2" "$3"
    ;;
  *)
    echo 'usage: review-rounds.sh split | latest | append <comment-body> <review> | --self-check' >&2
    exit 1
    ;;
esac
