#!/usr/bin/env bash
#
# Prints the number of the open, non-draft pull request whose head a `workflow_run` ran on, or
# nothing when none does any more: the PR moved to a newer head, went back to draft, or closed.
# `workflow_run.pull_requests` is empty for PRs from forks, so the PR is looked up by its head
# instead. A non-zero exit means the lookup itself failed.
#
# Usage: pr-from-workflow-run.sh <repo> <head repo> <head branch> <head sha>

set -euo pipefail

repo=$1 head_repo=$2 head_branch=$3 head_sha=$4

# A deleted fork leaves no head repository to look up.
[ -n "$head_repo" ] || exit 0

gh api --method GET "repos/$repo/pulls" -f state=open -f head="${head_repo%%/*}:$head_branch" \
  | jq -r --arg sha "$head_sha" 'map(select(.head.sha == $sha and (.draft | not)))[0].number // empty'
