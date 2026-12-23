#!/usr/bin/env bash
# List the most recently updated open Cockpit PRs so the user can pick one.
# Usage: list_prs.sh [--mine] [--limit N] [--all]
#   --mine  only PRs opened by the authenticated user
#   --all   include closed/merged PRs too (default: open only)
#
# Output (stdout): a numbered, human-readable list, most-recent first.
# Each row: N) #<pr>  <headRefName>  <title>  (@author, updated <relative>)
#
# Requires: gh (authenticated), jq.

set -euo pipefail

err() { echo "ERROR: $*" >&2; exit 1; }
command -v gh >/dev/null 2>&1 || err "gh CLI not found. Install: https://cli.github.com"
command -v jq >/dev/null 2>&1 || err "jq not found. Install jq."

LIMIT=20; STATE="open"
GH_ARGS=(--repo bluerobotics/cockpit)
while [ $# -gt 0 ]; do
  case "$1" in
    --mine) GH_ARGS+=(--author "@me"); shift;;
    --limit) LIMIT="${2:-20}"; shift 2;;
    --all) STATE="all"; shift;;
    *) err "Unknown arg: $1";;
  esac
done

# sort:updated-desc → most recently touched branches/PRs first.
gh pr list --state "$STATE" --limit "$LIMIT" --search "sort:updated-desc" \
  "${GH_ARGS[@]}" \
  --json number,title,headRefName,author,updatedAt,isDraft,url \
  > /tmp/pr_review_list.json 2>/dev/null \
  || err "Could not list PRs. Check 'gh auth status'."

COUNT="$(jq 'length' /tmp/pr_review_list.json)"
[ "$COUNT" -gt 0 ] || err "No ${STATE} PRs found."

jq -r 'to_entries[] | "\(.key+1)) #\(.value.number)  [\(.value.headRefName)]  \(.value.title)\n     \(if .value.isDraft then "draft · " else "" end)@\(.value.author.login) · updated \(.value.updatedAt) · \(.value.url)"' \
  /tmp/pr_review_list.json

echo ""
echo "Reply with a number (1-$COUNT) to pick a PR. Machine-readable data cached at /tmp/pr_review_list.json."
