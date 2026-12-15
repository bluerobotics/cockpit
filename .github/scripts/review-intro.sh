#!/usr/bin/env bash
#
# Posts the comment that explains the review bot, right after a PR's first automated review, once per
# PR author: GitHub keeps nothing per user that a workflow token can write, so the record is the comment
# itself, found on the author's other PRs through the search API by its visible first line. A failed
# search posts anyway, since a repeated explanation costs less than a missing one.
#
# Reads REPO and PR_NUMBER from the environment, and needs a token that can comment on the PR.
#
# Usage: review-intro.sh

set -euo pipefail

MARKER='<!-- claude-pr-review-notice:v1 intro -->'
HEADLINE='This repository reviews pull requests automatically'

gh api "repos/$REPO/issues/$PR_NUMBER/comments" --paginate \
  --jq '.[] | select(.user.login == "github-actions[bot]" and .user.type == "Bot")' > intro-comments.ndjson

if jq -e --arg m "$MARKER" 'select(.body | startswith($m))' intro-comments.ndjson > /dev/null; then
  echo "This PR already has the introduction."
  exit 0
fi

# The search only narrows: anyone can quote the headline, so each hit is confirmed by the bot's marker.
bot_intro_on() {
  gh api "repos/$REPO/issues/$1/comments" --paginate --jq '.[]' \
    | jq -e --arg m "$MARKER" 'select(.user.login == "github-actions[bot]" and .user.type == "Bot"
                                      and (.body | startswith($m)))' > /dev/null
}

author=$(gh pr view "$PR_NUMBER" --repo "$REPO" --json author --jq '.author.login')
query="repo:$REPO is:pr author:$author commenter:app/github-actions in:comments \"$HEADLINE\""
if hits=$(gh api -X GET search/issues -f q="$query" -f per_page=20 --jq '.items[].number'); then
  for n in $hits; do
    if bot_intro_on "$n"; then
      echo "$author already got the introduction on #$n."
      exit 0
    fi
  done
else
  echo "::warning::could not search $author's earlier PRs; posting the introduction anyway"
fi

url=$(jq -rs '[.[] | select(.body | startswith("<!-- claude-pr-review-bot:v1 seq=1 "))] | first | .html_url // empty' \
  intro-comments.ndjson)
[ -n "$url" ] || { echo "::error::found no first review comment to point the introduction at"; exit 1; }

cat > intro.md <<EOF
$MARKER
**$HEADLINE.** You only get this note once, on your first reviewed PR.

The review is in [the review comment]($url). Every later round is added to that same comment instead of a new one, so check there for the results.

- **Ask for another round** after pushing your changes by commenting \`/review\`. If you keep your replies in one comment, edit it and add a \`/review round 1\` line instead (\`/review round 2\` after the next round, and so on). Edits notify nobody, so the bot reacts with 🚀 on your comment once the round is published.
- **Without write access** to this repository you get one extra \`/review\` per PR. A maintainer can grant more with \`/allow-extra-reviews\`.
- **Disagree with a finding?** Say why in a comment: the next round reads every comment since the last one. A maintainer can close a finding with \`/resolve <id> <reason>\` (e.g. \`/resolve 2.1 intended behavior\`), or settle a disputed one by reacting 👍 or 👎 on its vote comment.
- **The \`review-is-current\` check** fails when commits land after the latest review. A new \`/review\` clears it.
EOF
gh pr comment "$PR_NUMBER" --repo "$REPO" --body-file intro.md
