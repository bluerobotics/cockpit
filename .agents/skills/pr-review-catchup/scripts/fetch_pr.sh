#!/usr/bin/env bash
# Fetch everything needed to review a Cockpit PR's feedback in one structured JSON blob.
# Usage: fetch_pr.sh [pr-url|number|branch]
#
# With no selector, resolves the PR from the current git branch, which works from a fork's
# clone as well: the PR is looked up on bluerobotics/cockpit by its head branch. You can
# also pass a full PR URL, a PR number, or a branch name.
#
# Output (stdout): a single JSON object with keys:
#   meta            -> title, body, state, isDraft, author, head/base refs, url
#   reviews         -> formal reviews (APPROVED / CHANGES_REQUESTED / COMMENTED) with body
#   reviewThreads   -> inline code comments grouped by thread, with isResolved/isOutdated
#   issueComments   -> top-level conversation comments, each with its numeric id, its
#                      createdAt and updatedAt (the review bot and the follow-up comment
#                      both grow by edits), and its reactions (content + user + createdAt),
#                      so votes on decision comments can be read, and dated against the
#                      last follow-up, without a second API call
#   commits         -> recent commits (oid, headline, date) to see what changed
#   files           -> changed file paths with additions/deletions
#
# Requires: gh (authenticated), jq.

set -euo pipefail

err() { echo "ERROR: $*" >&2; exit 1; }
command -v gh >/dev/null 2>&1 || err "gh CLI not found. Install: https://cli.github.com"
command -v jq >/dev/null 2>&1 || err "jq not found. Install jq."

ARG="${1:-}"
UPSTREAM="bluerobotics/cockpit"

OWNER=""; REPO=""; NUMBER=""
if [[ "$ARG" =~ github\.com/([^/]+)/([^/]+)/pull/([0-9]+) ]]; then
  # Full PR URL: parse directly, no lookup needed.
  OWNER="${BASH_REMATCH[1]}"; REPO="${BASH_REMATCH[2]}"; NUMBER="${BASH_REMATCH[3]}"
else
  # Selector may be a number, a branch name, or empty (empty => the current branch).
  # Always asked of the upstream repo: in a fork's clone, gh would otherwise look on the fork.
  if [[ "$ARG" =~ ^[0-9]+$ ]]; then
    PR_URL="$(gh pr view "$ARG" --repo "$UPSTREAM" --json url -q .url 2>/dev/null || true)"
  else
    BRANCH="${ARG:-$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)}"
    [ -n "$BRANCH" ] && [ "$BRANCH" != HEAD ] || err "Not on a branch. Pass a PR URL, number or branch name."
    # `--head` matches the PR's head branch, which is how a fork PR is found.
    PR_URL="$(gh pr list --head "$BRANCH" --state all --limit 1 --repo "$UPSTREAM" --json url -q '.[0].url' 2>/dev/null || true)"
  fi
  [ -n "$PR_URL" ] || err "No PR found on $UPSTREAM for '${ARG:-$BRANCH}'. Pass a PR URL/number or a branch name."

  [[ "$PR_URL" =~ github\.com/([^/]+)/([^/]+)/pull/([0-9]+) ]] \
    || err "Unexpected PR URL from gh: $PR_URL"
  OWNER="${BASH_REMATCH[1]}"; REPO="${BASH_REMATCH[2]}"; NUMBER="${BASH_REMATCH[3]}"
fi

read -r -d '' QUERY <<'GRAPHQL' || true
query($owner:String!,$repo:String!,$number:Int!){
  repository(owner:$owner,name:$repo){
    pullRequest(number:$number){
      number title body state isDraft url
      headRefName baseRefName
      author{login}
      reviews(first:100){ nodes{ author{login} state body submittedAt } }
      comments(first:100){ nodes{
        databaseId author{login} body createdAt updatedAt
        reactions(first:100){ nodes{ content createdAt user{login} } }
      } }
      reviewThreads(first:100){
        nodes{
          isResolved isOutdated path line
          comments(first:50){ nodes{ author{login} body createdAt diffHunk } }
        }
      }
      commits(last:30){ nodes{ commit{ oid messageHeadline committedDate } } }
      files(first:100){ nodes{ path additions deletions } }
    }
  }
}
GRAPHQL

RAW="$(gh api graphql -f query="$QUERY" -F owner="$OWNER" -F repo="$REPO" -F number="$NUMBER")" \
  || err "GraphQL fetch failed for $OWNER/$REPO#$NUMBER. Check 'gh auth status' and repo access."

echo "$RAW" | jq '.data.repository.pullRequest as $pr | {
  meta: {
    number: $pr.number, title: $pr.title, state: $pr.state, isDraft: $pr.isDraft,
    url: $pr.url, author: $pr.author.login, head: $pr.headRefName, base: $pr.baseRefName,
    body: $pr.body
  },
  reviews: [ $pr.reviews.nodes[] | {author: .author.login, state, body, submittedAt} ],
  issueComments: [ $pr.comments.nodes[] | {
    id: .databaseId, author: .author.login, body, createdAt, updatedAt,
    reactions: [ .reactions.nodes[] | {content, createdAt, user: .user.login} ]
  } ],
  reviewThreads: [ $pr.reviewThreads.nodes[] | {
    path, line, isResolved, isOutdated,
    comments: [ .comments.nodes[] | {author: .author.login, createdAt, body, diffHunk} ]
  } ],
  commits: [ $pr.commits.nodes[] | {oid: .commit.oid[0:9], headline: .commit.messageHeadline, date: .commit.committedDate} ],
  files: [ $pr.files.nodes[] | {path, additions, deletions} ]
}'
