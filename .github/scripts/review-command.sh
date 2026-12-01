#!/usr/bin/env bash
#
# Reads the slash command out of a PR comment: which command it is, and for `/resolve` the finding
# ids and reason. This is the authoritative gate — a workflow `if:` cannot see past the first line of
# a body, so it only pre-filters, and this decides whether a run happens.
#
# The ids are taken only from the leading run of them: a reason is free text and routinely cites
# another finding ("same reasoning as 6.3"), which a scan of the whole line would silently close.
#
# A `/review round N` line anywhere in the body is also a `/review`, for the author who keeps all their
# follow-ups in one comment and edits it each round: N is the round they answered, and the gate runs
# the review only while N is still the latest one. On an edit (COMMENT_ACTION=edited) that line is the
# only command read, and only when the edit added it (COMMENT_BODY_BEFORE is the body it replaced) —
# fixing a typo in a comment must not re-run a review or re-issue a `/resolve`.
#
# `/allow-extra-reviews` works the same way: every such line the comment gains is a grant of its
# own, so a maintainer can keep granting by adding lines to one comment. A new comment's lines all
# count; an edit counts only the lines it added, duplicates included. A comment that also asks for a
# review gets both: the command is the review, and `grant=yes` tells the gate to bank the grant first.
#
# Reads COMMENT_BODY, COMMENT_BODY_BEFORE, COMMENT_ACTION, COMMENT_AUTHOR and COMMENT_URL from the
# environment rather than taking the body as an argument, so a comment can never reach a shell as code.
#
# Usage: review-command.sh --command          # prints `command=review|resolve|allow-extra-reviews|none`,
#                                             # then `round=N` (empty unless a round line asked for it)
#                                             # and `grant=yes` when grant lines ride along another command
#        review-command.sh <output-file>      # writes the /resolve or /allow-extra-reviews payload, or `{}`
#        review-command.sh --grant <file>     # writes the grant payload of the lines the comment gained,
#                                             # whatever its command, or `{}` when it gained none
#        review-command.sh --self-check

set -euo pipefail

# Native expansions rather than `printf | head -1 | tr`: under `pipefail` a body larger than the pipe
# buffer makes printf exit 141 when head closes the pipe, which would take the whole step with it.
first_line_of() {
  local line=${1-}
  line=${line%%$'\n'*}
  printf '%s' "${line%$'\r'}"
}

# Anchored on both ends: `(?:$|\s)` stops `/resolved 6.1 yesterday` from spending a run and closing
# 6.1, and the id group stops the scan before the reason starts.
parse() {
  jq -n --arg l "$1" --arg by "${2-}" --arg url "${3-}" '
    (($l | capture("^/resolve(?:$|\\s+)(?<args>.*)$") | .args) // "") as $args
    | (($args | capture("^(?<ids>(?:[0-9]+\\.[0-9]+[\\s,]*)+)(?<rest>.*)$")) // null) as $m
    | {
        ids: (if $m then ($m.ids | [scan("[0-9]+\\.[0-9]+")]) else [] end),
        reason: ((if $m then $m.rest else $args end) | sub("^[\\s,]+";"") | sub("\\s+$";"")),
        by: $by,
        url: $url
      }'
}

# The `/allow-extra-reviews` lines in $1 that $2 did not have, as a JSON array. Counted, not set-
# compared: a second identical line is a second grant.
grant_lines() {
  jq -nc --arg now "${1-}" --arg before "${2-}" '
    def grants: [splits("\r?\n") | sub("\\s+$"; "") | select(test("^/allow-extra-reviews(?:$|\\s)"))];
    reduce ($now | grants)[] as $l ({old: ($before | grants), added: []};
      (.old | index($l)) as $i
      | if $i == null then .added += [$l] else .old |= del(.[$i]) end)
    | .added'
}

# Bare command → 3. A leading non-negative integer is taken even when it is 0 or less than 3.
# A token that is not a non-negative integer is invalid, not a silent 3. Several lines add up, and one
# invalid line makes the whole grant invalid rather than silently granting the rest.
parse_grant() {
  jq -n --argjson lines "$1" --arg by "${2-}" --arg url "${3-}" '
    [$lines[] | (capture("^/allow-extra-reviews(?:$|\\s+)(?<rest>.*)$") | .rest | sub("\\s+$";"")) as $rest
     | if $rest == "" then 3
       elif ($rest | test("^[0-9]+(?:\\s|$)")) then ($rest | capture("^(?<n>[0-9]+)") | .n | tonumber)
       else null end] as $ns
    | if ($ns | length) > 0 and all($ns[]; . != null) then {valid:true, n:($ns | add), by:$by, url:$url}
      else {valid:false, by:$by, url:$url}
      end
  '
}

# The highest round named by a `/review round N` line in $1 and not in $2, or empty.
round_of() {
  jq -nr --arg now "${1-}" --arg before "${2-}" '
    def rounds: [splits("\r?\n") | capture("^/review round (?<n>[0-9]+)\\s*$").n | tonumber];
    ($before | rounds) as $old
    | [($now | rounds)[] | select(. as $n | $old | index($n) | not)] | max // ""'
}

command_of() {
  local grants
  grants=$(grant_lines "${1-}" "${COMMENT_BODY_BEFORE-}")
  if [ "${COMMENT_ACTION-}" = edited ]; then
    if [ "$grants" != '[]' ]; then echo allow-extra-reviews; else echo none; fi
    return
  fi
  case $(first_line_of "${1-}") in
    '/review' | '/review '*) echo review ;;
    '/resolve' | '/resolve '*) echo resolve ;;
    *) if [ "$grants" != '[]' ]; then echo allow-extra-reviews; else echo none; fi ;;
  esac
}

# Drives the script's real entry points, so the command gate is covered and not just the parse.
self_check() {
  local failures=0 tmp
  tmp=$(mktemp)
  trap 'rm -f "$tmp"' RETURN

  check_command() {
    local body=$1 expected=$2 got
    got=$(COMMENT_BODY=$body "$0" --command | head -1)
    if [ "$got" = "command=$expected" ]; then
      echo "  ok    [command] ${body//$'\n'/\\n}"
    else
      echo "  FAIL  [command] ${body//$'\n'/\\n}"
      echo "        expected command=$expected, got $got"
      failures=$((failures + 1))
    fi
  }

  # Expected is the command, then the round when there is one: `review 7`, `none`.
  check_round() {
    local action=$1 before=$2 body=$3 expected=$4 got
    got=$(COMMENT_ACTION=$action COMMENT_BODY_BEFORE=$before COMMENT_BODY=$body "$0" --command \
      | sed 's/^[a-z]*=//' | paste -sd' ' - | sed 's/ *$//')
    if [ "$got" = "$expected" ]; then
      echo "  ok    [round]   $action ${body//$'\n'/\\n}"
    else
      echo "  FAIL  [round]   $action ${body//$'\n'/\\n}"
      echo "        expected $expected, got $got"
      failures=$((failures + 1))
    fi
  }

  check_resolve() {
    local body=$1 expected=$2 got
    COMMENT_BODY=$body COMMENT_AUTHOR=u COMMENT_URL=U "$0" "$tmp" > /dev/null
    got=$(jq -c 'if has("ids") then {ids,reason} else . end' "$tmp")
    if [ "$got" = "$expected" ]; then
      echo "  ok    [resolve] ${body//$'\n'/\\n}"
    else
      echo "  FAIL  [resolve] ${body//$'\n'/\\n}"
      echo "        expected $expected"
      echo "        got      $got"
      failures=$((failures + 1))
    fi
  }

  check_grant() {
    local body=$1 expected=$2 action=${3-} before=${4-} got
    COMMENT_ACTION=$action COMMENT_BODY_BEFORE=$before COMMENT_BODY=$body COMMENT_AUTHOR=u COMMENT_URL=U \
      "$0" --grant "$tmp" > /dev/null
    got=$(jq -c 'if has("valid") then (if .valid then {valid,n} else {valid} end) else . end' "$tmp")
    if [ "$got" = "$expected" ]; then
      echo "  ok    [grant]   ${body//$'\n'/\\n}"
    else
      echo "  FAIL  [grant]   ${body//$'\n'/\\n}"
      echo "        expected $expected"
      echo "        got      $got"
      failures=$((failures + 1))
    fi
  }

  # A command is the first token of the first line. The bodies that broke when this lived in the
  # workflow `if:` — trailing newline, and command-then-context — are the first two here.
  check_command '/review' review
  check_command $'/review\n' review
  check_command $'/review\n\npushed the fixes' review
  check_command $'/review\r\nCRLF from the web UI' review
  check_command '/review please' review
  check_command '/resolve 1.1 fine by me' resolve
  check_command $'/resolve\n' resolve
  check_command '/reviewing this now' none
  check_command '/resolved 6.1 yesterday' none
  check_command '/allow-extra-reviews' allow-extra-reviews
  check_command $'/allow-extra-reviews\n' allow-extra-reviews
  check_command '/allow-extra-reviews 5' allow-extra-reviews
  check_command '/allow-extra-reviews 0' allow-extra-reviews
  check_command '/allow-extra-reviews-please' none
  check_command 'just a normal comment' none
  check_command '' none

  # The single-comment follow-up: the round line is the command, wherever it sits.
  check_round created '' $'<details>\n<summary>Follow-up</summary>\n\n/review round 1\n</details>' 'review 1'
  check_round created '' $'notes\n/review round 3   ' 'review 3'
  check_round created '' $'notes\n/review round three' 'none'
  check_round created '' $'notes\n  /review round 3' 'none'
  check_round created '' $'/review\n/review round 2' 'review 2'
  check_round edited $'r1\n/review round 1' $'r1\n/review round 1\n\nr2\n/review round 2' 'review 2'
  check_round edited $'r1\r\n/review round 1' $'r1\r\n/review round 1\r\n\r\nr2\r\n/review round 2' 'review 2'
  check_round edited '' $'r1\n/review round 1' 'none'
  # Both in one comment: the review is the command, and the grant rides along.
  check_round created '' $'/review\n/allow-extra-reviews 2' 'review  yes'
  check_round edited 'r1' $'r1\n/allow-extra-reviews\n/review round 4' 'review 4 yes'
  check_round created '' $'/resolve 1.1 ok\n/allow-extra-reviews' 'resolve  yes'
  # An edit that adds no round line is no command at all — not even when line 1 is one.
  check_round edited $'r1\n/review round 1' $'r1 fixed typo\n/review round 1' 'none'
  check_round edited '/review' $'/review\nmore context' 'none'
  check_round edited '/resolve 1.1 ok' '/resolve 1.1 ok, and 1.2' 'none'

  check_resolve '/resolve 1.1 accepted the scoping argument' \
    '{"ids":["1.1"],"reason":"accepted the scoping argument"}'
  check_resolve '/resolve 6.1, 6.3 both deliberate' \
    '{"ids":["6.1","6.3"],"reason":"both deliberate"}'
  check_resolve '/resolve 8.1' '{"ids":["8.1"],"reason":""}'
  # The reason cites a sibling finding, which must stay in the text and out of `ids`.
  check_resolve '/resolve 6.1 same reasoning as 6.3, which we already settled' \
    '{"ids":["6.1"],"reason":"same reasoning as 6.3, which we already settled"}'
  check_resolve '/resolve 1.1 vuetify 3.5 already handles this' \
    '{"ids":["1.1"],"reason":"vuetify 3.5 already handles this"}'
  check_resolve '/resolve no id at all' '{"ids":[],"reason":"no id at all"}'
  check_resolve $'/resolve 1.1 fine\nsecond line ignored' \
    '{"ids":["1.1"],"reason":"fine"}'
  check_resolve '/resolved 6.1 yesterday, see below' '{}'
  check_resolve '/review' '{}'
  check_grant '/allow-extra-reviews' '{"valid":true,"n":3}'
  check_grant $'/allow-extra-reviews\nfoo' '{"valid":true,"n":3}'
  check_grant '/allow-extra-reviews 5' '{"valid":true,"n":5}'
  check_grant '/allow-extra-reviews 0' '{"valid":true,"n":0}'
  check_grant '/allow-extra-reviews 2 please' '{"valid":true,"n":2}'
  check_grant '/allow-extra-reviews foo' '{"valid":false}'
  check_grant '/allow-extra-reviews -1' '{"valid":false}'
  check_grant '/review' '{}'
  # One comment, edited to grant again: only the lines the edit added count.
  check_grant $'/allow-extra-reviews\n/allow-extra-reviews 2' '{"valid":true,"n":5}'
  check_grant $'thanks for the PR\n/allow-extra-reviews 2' '{"valid":true,"n":2}'
  check_grant $'/allow-extra-reviews\n/allow-extra-reviews 4' '{"valid":true,"n":4}' edited '/allow-extra-reviews'
  check_grant $'/allow-extra-reviews\n/allow-extra-reviews' '{"valid":true,"n":3}' edited '/allow-extra-reviews'
  check_grant $'/allow-extra-reviews\nfixed a typo' '{}' edited '/allow-extra-reviews'
  check_grant $'/allow-extra-reviews\n/allow-extra-reviews lots' '{"valid":false}' edited '/allow-extra-reviews'
  check_grant $'say `/allow-extra-reviews` to get more' '{}'
  check_grant $'/review\n/allow-extra-reviews 2' '{"valid":true,"n":2}'
  check_grant $'/resolve 1.1 fine\n/allow-extra-reviews' '{"valid":true,"n":3}'
  # Shell metacharacters stay data: the body never reaches a shell, only jq --arg.
  check_resolve '/resolve 1.1 $(whoami) `id` && rm -rf /' \
    '{"ids":["1.1"],"reason":"$(whoami) `id` && rm -rf /"}'

  if [ "$failures" -gt 0 ]; then
    echo "$failures case(s) failed"
    exit 1
  fi
  echo "all cases passed"
}

# A grant rides along any other command, so it is read off the lines the comment gained.
write_grant() {
  local grants
  grants=$(grant_lines "${COMMENT_BODY-}" "${COMMENT_BODY_BEFORE-}")
  if [ "$grants" != '[]' ]; then
    parse_grant "$grants" "${COMMENT_AUTHOR-}" "${COMMENT_URL-}" > "$1"
  else
    echo '{}' > "$1"
  fi
}

case "${1:-}" in
  --grant)
    [ $# -eq 2 ] || { echo 'usage: review-command.sh --grant <output-file>' >&2; exit 1; }
    write_grant "$2"
    jq -c . "$2"
    ;;
  --self-check)
    self_check
    ;;
  --command)
    # GitHub never stores an empty body, so an edit without the one it replaced is an event that
    # lost it; diffing against nothing would replay every command line the comment holds.
    if [ "${COMMENT_ACTION-}" = edited ] && [ -z "${COMMENT_BODY_BEFORE-}" ]; then
      echo "command=none"
      echo "round="
      echo "grant="
      exit 0
    fi
    command=$(command_of "${COMMENT_BODY-}")
    round=$(round_of "${COMMENT_BODY-}" "${COMMENT_BODY_BEFORE-}")
    if [ -n "$round" ] && [ "$command" != resolve ]; then
      command=review
    else
      round=''
    fi
    grant=''
    if [ "$command" != allow-extra-reviews ] \
      && [ "$(grant_lines "${COMMENT_BODY-}" "${COMMENT_BODY_BEFORE-}")" != '[]' ]; then
      grant=yes
    fi
    echo "command=$command"
    echo "round=$round"
    echo "grant=$grant"
    ;;
  '')
    echo 'usage: review-command.sh --command | <output-file> | --self-check' >&2
    exit 1
    ;;
  *)
    output=$1
    first_line=$(first_line_of "${COMMENT_BODY-}")
    case "$(command_of "${COMMENT_BODY-}")" in
      resolve)
        parse "$first_line" "${COMMENT_AUTHOR-}" "${COMMENT_URL-}" > "$output"
        ;;
      *)
        write_grant "$output"
        ;;
    esac
    jq -c . "$output"
    ;;
esac
