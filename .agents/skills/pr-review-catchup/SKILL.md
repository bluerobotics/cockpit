---
name: pr-review-catchup
description: Catch up on the review feedback of a Cockpit pull request. Fetches the automated review bot's rounds, inline review threads and conversation comments, decides what to act on, implements it as fixups, autosquashes and pushes, updates the PR description when it went stale, appends the round to the PR's single follow-up comment and asks the bot for the next review. Runs round after round on its own until no finding is left open, the rest needs a maintainer, it stops making progress, or 10 rounds. Say "once" for a single round, or "local" to keep everything off GitHub. Use when asked to address, answer or catch up on the reviews of a Cockpit PR.
argument-hint: "[PR number or URL] [once|local]"
disable-model-invocation: true
---

# PR Review Catch-up (Cockpit)

Address a Cockpit pull request's review feedback end to end: fetch everything, decide what to act on, implement it, update the PR description when it's now stale, and answer in the PR's follow-up comment. Re-runnable across review rounds, and by default it runs them unattended until the PR is ready to merge.

The scripts live next to this file, in `.agents/skills/pr-review-catchup/scripts/`, and every command below runs from the root of a Cockpit clone. They always talk to `bluerobotics/cockpit`, so they work the same from a clone of a fork.

**How Cockpit's review bot works**, in short — `.github/workflows/claude-pr-review*.yml` and `.github/claude-review/review-guidelines.md` are the full story:

- Every round of the automated review lives in **one** comment by `github-actions[bot]`. Each round is a folded block opening with `<!-- claude-pr-review-bot:v1 seq=<n> sha=<sha> -->` and closing with a hidden `claude-pr-review-ledger` block, one `{id, severity, status, title, raised_at}` entry per finding. The round number is the `seq`.
- A disputed finding gets a comment of its own asking for a decision; maintainers vote on it with 👍/👎.
- A new round is requested by a `/review` comment, or — the way this skill does it — by adding a `/review round N` line to your follow-up comment, N being the newest round. Maintainers can also `/resolve <ids> <reason>` findings and grant reviews with `/allow-extra-reviews`.
- Without write access, every review request spends one of the PR's leftover reviews (each PR starts with one). The bot's quota comment says how many are left; when none are, ask a maintainer for `/allow-extra-reviews`.

## Inputs

- **No input needed by default:** the skill resolves the PR from the **current git branch**. Run it from your Cockpit clone with the PR branch checked out.
- Optional override: a PR URL (`https://github.com/bluerobotics/cockpit/pull/123`), a bare PR number, or a branch name — useful when not on the branch or to target a different PR.
- **Pick from a list:** if the prompt asks to choose/list (e.g. contains `list`, `pick`, `choose`, `which pr`) or the current branch has no PR, present the most recently updated PRs and let the user select one (see Step 0).
- The skill runs **multiple rounds on the same PR** as new review rounds arrive — on its own by default, or one per invocation under `once`. Either way a round never assumes it is the first.
- **By default the skill finishes the round for you** (see Steps 4, 6, and 7): autosquash the fixups and push, update the PR description when it's stale, append this round's follow-up to the PR's one follow-up comment, ending it with a `/review round N` line that asks the bot for the next review — unless a review is already running, or the PR has no leftover reviews for you, in which case the line is left out.
- `local` in the prompt turns all of that off: leave `fixup!` commits stacked and unpushed, and print the follow-up (and any proposed description rewrite) in chat only.
- **Looping is the default:** after finishing a round the skill waits for the next automated review and runs the whole workflow again, until a stop condition holds (see Step 8). `once` in the prompt stops after one round; `local` implies `once`, since a loop needs the push and the review request to actually happen.

## Prerequisites

- `gh` CLI authenticated (`gh auth status`) and `jq` installed.
- Be inside your Cockpit clone (branch auto-detection uses the current branch). If the PR branch isn't checked out, check it out first: `gh pr checkout <number> --repo bluerobotics/cockpit`.

## Workflow

Copy this checklist and track progress:

```
- [ ] 0. Select the PR (explicit selector, current branch, or pick from list)
- [ ] 1. Fetch PR data + read repo conventions
- [ ] 2. Determine round: new vs. already-addressed feedback, and read votes on disputed findings
- [ ] 3. Triage every comment (decide act / decline / clarify)
- [ ] 4. Implement the changes + fixup commits, then autosquash + push (unless "local")
- [ ] 5. Verify (lint/type-check per `AGENTS.md`)
- [ ] 6. Update the PR description if it's now stale (unless "local")
- [ ] 7. Append the follow-up block to the one follow-up comment, and trigger a review only if none is pending (unless "local")
- [ ] 8. Loop: stop or wait for the next review (unless "once" or "local")
```

### Step 0: Select the PR

Decide the target PR in this order:

1. **Explicit selector in the prompt** (URL, number, or branch name) → use it directly in Step 1.
2. **Prompt asks to list/choose** (`list`, `pick`, `choose`, `which pr`, etc.) → show the list (below).
3. **Otherwise** → resolve from the current branch in Step 1. If that finds no PR, fall back to showing the list.

To show the list, run:

```bash
bash .agents/skills/pr-review-catchup/scripts/list_prs.sh
```

It prints a numbered list of the most recently updated open Cockpit PRs (add `--mine` for only yours, `--all` for closed/merged, `--limit N` to change count) and caches the data at `/tmp/pr_review_list.json`.

Then let the user choose:
- **Interactive (preferred):** if your agent has a tool for asking the user a multiple-choice question, use it with one option per PR (label = `#<number> <headRefName> — <title>`), so they click to select.
- **Fallback:** present the numbered list in chat and ask them to reply with a number.

Map the choice to its PR number/URL (e.g. `jq -r '.[N-1].url' /tmp/pr_review_list.json`) and continue to Step 1 with that selector.

### Step 1: Fetch PR data + read repo conventions

Run the helper script. With no argument it resolves the PR from the current branch; it returns one JSON object with reviews, inline review threads (with `isResolved`/`isOutdated`), conversation comments, recent commits, and changed files:

```bash
bash .agents/skills/pr-review-catchup/scripts/fetch_pr.sh
```

To target a specific PR, pass a URL, number, or branch name. Read the JSON fully before reasoning. The `meta.url`/`meta.number` in the output confirm which PR was resolved — verify it matches the intended one. `meta.body` is the current PR description — Step 6 compares it to current `HEAD`. Each entry in `issueComments` carries its numeric `id`, `createdAt`, `updatedAt` and `reactions` (`content` + `user`), which Step 2 needs to date comments and read votes on disputed findings.

```bash
bash .agents/skills/pr-review-catchup/scripts/fetch_pr.sh "<pr-url|number|branch>"
```

Then read `AGENTS.md` before triaging — it decides many calls (reuse before reinventing, comment and JSDoc style, separation of concerns, commit hygiene), and the review bot judges against it too. Honoring it is often the difference between an accepted fix and a declined nit.

### Step 2: Determine the review round

This skill is called repeatedly, so always establish what is genuinely new before acting:

1. **Find your previous follow-up.** All follow-ups on a PR live in **one** comment by the PR author, one folded `<details>` block per round appended to it (see the template below; older PRs may still have one comment per round). Find it in `issueComments` by `Review follow-up`. Its newest block is the last round answered: its `round N` is the bot round it answered. The watermark is when that block was added — the comment's `updatedAt` (`updated_at` in the REST API), or the newest such comment's `createdAt` on an older PR.
2. **Classify each comment relative to the watermark:**
   - **New** — `createdAt` (or, for an edited comment, `updatedAt`) after the watermark, or a bot review round with a `seq` above the last round answered (the current round to focus on). The bot keeps every round in one comment and edits it in place, so its `createdAt` says nothing about the newest round: go by `seq`.
   - **Carried over** — older but on an **unresolved** thread (`isResolved: false`): still owed a response or action.
   - **Done** — on a **resolved** thread, or already explicitly answered in a prior follow-up. Don't re-litigate; only mention if status changed.
3. **Cross-check against commits.** Use `commits` and `git log`/`git diff` to see what the branch already changed since the relevant comments, so you don't redo work or claim something is done when it isn't.
4. **Reconcile stale reviews.** The branch may have been rebased/force-pushed since a review, so comment commit hashes and `isOutdated: true` threads can point at code that has moved. Match the comment's intent against current `HEAD` rather than trusting line numbers; if the concern no longer applies, mark it Done/obsolete and say so. Always implement and verify against current `HEAD`.
5. **Read the votes on any disputed findings.** When you decline a finding, the bot posts a decision comment (its body starts with `<!-- claude-pr-review-decision:v1`) that a maintainer settles by reacting — a 👍 accepting your argument, a 👎 asking for the change anyway. Only votes from people with write access count. Those votes are answers to you, so read them before writing anything: inspect the `reactions` on those comments.
   - Ignore reactions whose `user` ends in `[bot]` — the bot seeds both options so either answer is one click.
   - A remaining 👎 means **implement it**; treat the finding as accepted and drop your earlier argument. A 👍 closes it, so do not re-argue a point already granted.
   - No human reaction means the vote is genuinely still open, and only then may you report it as awaiting an answer.

   Never describe a finding as "waiting on a reaction" without having looked, and check the reaction timestamps against your own last follow-up: a vote cast between the review and your comment is easy to miss and makes the follow-up wrong the moment it posts.

If no previous follow-up exists, treat it as round 1: everything unresolved is in scope.

### Step 3: Triage every comment

Feedback comes from **humans** (maintainers and other contributors) and from **the automated review bot**. Apply judgment per comment — do not blindly implement bot suggestions:

For each in-scope comment decide one of:
- **Implement** — correct and worth doing now (real bug, valid improvement, style the repo follows).
- **Implement with modification** — the concern is valid but the proposed fix isn't ideal; do the better fix.
- **Decline** — wrong, out of scope, conflicts with the PR's intent, or a false positive (common for bots). Note a brief reason.
- **Defer** — valid but belongs in a separate PR/issue; say so explicitly.
- **Needs clarification** — ambiguous; ask the human reviewer in the follow-up.

Weight feedback by substance, not source: a human nit and a bot-flagged null-deref are judged on merit. Bots produce false positives — verify against the actual code before acting.

A finding a maintainer already settled by vote (Step 2, item 5) is not yours to triage again: a 👎 makes it **Implement**, however well you argued the other way last round. If your argument was that the change could not be verified here, check whether that is still true before implementing — the blocker may have been temporary, and a decline you can now verify is worth verifying rather than shipping blind.

**Preserve reviewer identifiers.** When a reviewer numbers or labels its points (e.g. `1.1`, `6.2`, "Comment 3"), keep those identifiers in your triage and the follow-up so each response maps unambiguously back to the original comment.

### Step 4: Implement + create fixup commits, then autosquash + push

- Make the edits for everything marked Implement / Implement with modification.
- Keep changes tightly scoped to the feedback; avoid unrelated refactors.
- After implementing (and verifying, Step 5), create `fixup!` commits: map each change to the original commit it belongs to with `git commit --fixup=<sha>`. Group related edits into the fixup for their target commit.

- Never add a `Co-authored-by:` trailer naming an AI tool, or a "Generated with <tool>" line, to a commit message or to a PR body you rewrite — `AGENTS.md` forbids it and a CI check fails on it. Commit as the local git identity only.

**Default (autosquash + push):**
- Fold each fixup into its target, rebasing onto the parent of the PR's first commit — not onto your local `master` or a fork's, which may lag `bluerobotics/cockpit` and would drag other commits into the rebase:

  ```bash
  first=$(gh pr view <number> --repo bluerobotics/cockpit --json commits --jq '.commits[0].oid')
  GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash "$first^"
  ```

- Push to the PR's head branch. After the rebase that needs `git push --force-with-lease` (never plain `--force`, and never to `master`).

**When the skill-call prompt contains "local":**
- Do **not** run `git rebase --autosquash` and do **not** push. Leave the fixups stacked on top for the user to review.

Respect `AGENTS.md`'s commit hygiene: `fixup!` commits never stay in pushed history, and commit messages never reference issues or PRs.

### Step 5: Verify

Run the checks `AGENTS.md` asks for — `yarn lint:fix`, and review whatever it rewrote. Do not add tests unless that file (or the user) requires them. Fix anything you broke. Report what you ran and the result in the chat (not in the pasted follow-up comment).

### Step 6: Update the PR description if it's stale

Every catchup re-reads `meta.body` against current `HEAD` and what this round actually changed. Do this before Step 7 so the next review sees the updated description.

**Update when it makes sense** — the description is now wrong or incomplete for a reviewer/merger:
- User-facing behavior, defaults, scope, or public API changed (this round or an earlier one that never got a description edit)
- The body claims something the branch no longer does, or omits something the PR now does that a merger would need
- The approach described was replaced
- Body is empty/placeholder and the PR has real scope

**Leave it alone** when the body is still accurate: nits, style, internal refactors with no documented-behavior change, comment-only rounds, or "I could phrase this nicer." Do not rewrite for prose. Do not append a review-round changelog — that's the follow-up comment.

**How:** keep the existing structure (Summary, Test plan, `Fixes #N`, checklists, screenshots). Edit only the stale sentences. Write the full new body to a temp file and:

```bash
gh pr edit <meta.number> --repo bluerobotics/cockpit --body-file <file>
```

Say in chat that you updated it and what changed (one line). Do not mention it in the follow-up unless the description itself was the review subject. If nothing to change, skip — no need to announce an accurate description.

**When the skill-call prompt contains "local":** print the proposed body in chat only — do not call `gh pr edit`.

### Step 7: Write the follow-up comment

Address reviewers by referencing their point so it reads naturally as a reply, and group by file/thread when there are many.

**Default — append to the PR's follow-up comment.** Show this round's block as a **markdown code block in the chat**, then add it to GitHub. A PR has **one** follow-up comment, and each round is appended to it as a new folded block, so the conversation stays one line per round instead of a new comment every time.

- **No follow-up comment yet** (round 1): create it with the block as its whole body (write it to a temp file to keep formatting intact):

  ```bash
  gh pr comment <meta.number> --repo bluerobotics/cockpit --body-file block.md
  ```

- **It exists:** read its **current** body from GitHub right before writing — never from your own earlier copy, since people edit these by hand and their edits must survive — append a blank line and the new block, and PATCH it:

  ```bash
  gh api repos/bluerobotics/cockpit/issues/comments/<id> --jq .body > body.md
  printf '\n\n' >> body.md; cat block.md >> body.md
  jq -Rs '{body: .}' < body.md | gh api -X PATCH repos/bluerobotics/cockpit/issues/comments/<id> --input -
  ```

**The block's last line, `/review round N`, asks for the next review.** N is the newest bot round (its highest `seq`) — the round this block answers. Adding that line is the request, whether the comment is created or edited; post no separate `/review` comment. The bot runs only for the newest round's N, so the lines left in earlier blocks never fire again. Leave the line out when:

- **A review is already pending.** Two requests in flight review the same state twice and race each other's output. Check `gh run list --repo bluerobotics/cockpit --workflow claude-pr-review-continue.yml` for a queued or in-progress run. If there is one, say in chat that the pending review will cover the new push, and wait for it to land before starting another round.
- **You have no leftover reviews.** Without write access (`gh api repos/bluerobotics/cockpit/collaborators/$(gh api user --jq .login)/permission --jq .permission` is not `admin` or `write`), every request spends one of the PR's leftover reviews. Count them first:

  ```bash
  gh api repos/bluerobotics/cockpit/issues/<number>/comments --paginate --jq '.[]' \
    | .github/scripts/review-quota.sh remaining
  ```

  At `0`, say so in chat and stop: a maintainer has to comment `/allow-extra-reviews` before the bot reviews again.

**When the skill-call prompt contains "local":** print the markdown block in chat only — post nothing to GitHub. The user copies it into a PR comment themselves. End your response by asking: **"Should I auto-squash, push, update the description, and post the follow-up?"** If the user replies `y` (or similar), run the default Step 4, Step 6, and Step 7 actions. That does not start a loop — offer Step 8 separately if they want one.

### Step 8: Loop until it is worth stopping

This is where a run normally goes after Step 7. It is skipped when the prompt says `once`, and when it says `local` — a loop needs the push and the review request to actually happen, so a local round has nothing to wait for. If the prompt somehow asks for both `local` and `loop`, do the `local` round and say the loop was skipped.

Because looping is the default, say so once at the end of the first round: which stop conditions are in play, and that interrupting or saying stop ends it. Without write access, also say each round spends one of the PR's leftover reviews. Nobody should have to discover from a wake-up that the skill was still running.

When the PR has no automated review yet (the skill was run right after opening it), skip Steps 2–7 entirely and go straight to the wait below with an addressed-seq of `0`. There is nothing to catch up on until the first review lands, and the nudge covers an initial review that never ran.

**Round accounting comes from the PR, not from memory.** Every automated review round opens with `<!-- claude-pr-review-bot:v1 seq=<n> sha=<sha> -->` and ends with a hidden `claude-pr-review-ledger` block holding one `{id, severity, status, title, raised_at}` entry per finding. The round number is the highest `seq`, and the ledgers are the objective record of what each round left open, so the loop keeps no state of its own and survives losing its context:

```bash
gh api --paginate "repos/bluerobotics/cockpit/issues/<number>/comments?per_page=100" --jq '.[]' | jq -sc '
  [.[] | select(.user.login == "github-actions[bot]" and .user.type == "Bot"
                and (.body | startswith("<!-- claude-pr-review-bot:v1")))
   | .body | splits("\\n+(?=<!-- claude-pr-review-bot:v1 )")]
  | map({ seq: ((capture("seq=(?<n>[0-9]+)").n | tonumber) // 0),
          ledger: ((capture("claude-pr-review-ledger\\s*(?<j>\\[.*\\])\\s*-->"; "m").j) // "[]" | fromjson) })
  | sort_by(.seq)'
```

**After Step 7, decide whether to stop.** A finding counts as open when its `status` is `open` or `disputed`; `addressed`, `obsolete` and `resolved` are the closed ones. Stop when any of these holds, and say in chat which one fired:

- **Ready to merge** — no finding is open at all. This is the goal, and the only clean exit: `MINOR SUGGESTIONS` is not good enough to stop on, so keep going while any finding is open, whatever its severity. `.github/claude-review/review-guidelines.md` derives the verdict mechanically (any open `critical` is `DO NOT MERGE`, else any open `major` is `IMPORTANT FIXES REQUIRED`, else any open finding is `MINOR SUGGESTIONS`, else `BOT IS HAPPY`), so an empty open set and a `BOT IS HAPPY` verdict are the same statement.
- **Waiting on a human** — every remaining open finding is `disputed` with no human reaction on its decision comment. A dispute is open until someone votes, and no number of further rounds can close it, so stopping here is not giving up: it is the loop refusing to spin on a question that is not its to answer. Name the ids and link their decision comments. Re-running after the vote picks them up.
- **Stuck on the same findings** — the same id is still open two rounds after you acted on it, or argued against it. That is disagreement rather than progress; name those ids and let the human settle them.
- **Nothing implemented** — two rounds running produced no code change because everything was declined or already done.
- **Round cap** — the latest `seq` has reached 10.
- **Out of reviews** — you lack write access and the PR has no leftover reviews (Step 7). Say a maintainer needs to comment `/allow-extra-reviews`.
- **Blocked** — the push was rejected, verification fails for something the feedback did not ask you to touch, or the wait timed out twice.

Disjoint finding ids between rounds are normal: the reviewer re-reads the whole PR each time and numbers new points, so fresh ids are not a stall — a round that closes three findings and raises two is progress, and the loop keeps going. What matters is whether ids carry over.

Holding out for an empty ledger means the loop will spend rounds on `nit`s, which is the intent, but it is also how a loop runs away. The guard is the other four conditions, and they only work if each round is judged honestly: a finding declined to make the set shrink is the one failure mode that turns this from thorough into dishonest. Step 3 still decides, and `Won't change` is still a legitimate answer — it just routes to a dispute and a human, not to a stop.

**Otherwise, arm the wait and end the turn.** Run this in the background, passing the `seq` you just addressed:

```bash
bash .agents/skills/pr-review-catchup/scripts/wait_for_review.sh <number> <addressed-seq> --round <next-round> --max-rounds 10 --trigger-comment <follow-up-comment-id> --trigger-round <addressed-seq>
```

The two `--trigger-*` options point the nudge at your `/review round N` line, so it re-adds that line instead of posting a `/review` comment. Drop them only when there is no follow-up comment yet (the first review never arrived). Without write access, add `--max-nudges 0`: a nudge is another request, and it would spend a leftover review.

It exits as soon as it has something to say, so backgrounding it is enough to be woken — no output monitoring needed, though `^PR_CATCHUP_WAKE` is the line to match on a harness that wants a pattern. It polls once a minute for a review with a `seq` above the one you addressed.

After 30 quiet minutes it re-triggers the bot, but only when no review workflow is queued or running. With `--trigger-comment` it takes the `/review round N` line out of the follow-up comment and puts it back, two edits of which the second adds the line, and posts nothing. Without them it deletes the `/review` that went unanswered and posts a fresh one, rather than stacking a second trigger under the first. Only a comment whose whole body is `/review` and whose author is the authenticated user is ever deleted; a failed delete is reported and the new trigger still goes out. Two nudges is the limit, then it gives up after two hours and wakes you anyway.

Background it with no pipe on the command — piping to `head` or `tail` closes the pipe under it and kills the wait, which then exits without ever printing a sentinel. Read its output file to confirm it started, then end the turn; never block on it.

Step 7 may have left out its `/review round N` line because a review was already pending. That is fine and needs nothing extra here: the pending review will publish a `seq` above the one you addressed, which is exactly what the wait is watching for.

**On wake, read the JSON payload on the sentinel line:**
- `new-review` → run the whole workflow again from Step 1 for that round, treating any human comments since the last round as in-scope feedback like the bot's.
- `timeout` → report that no review arrived and how many nudges went out, then stop without re-arming.

Loop mode changes nothing about judgment: Step 3 still applies, and a bot finding is implemented because it is right, not because the loop wants to converge. Open each round with a one-line status in chat (round number, what the review raised, what you are about to change) so the user can follow along after the fact. If the user asks to stop, kill the waiter's PID so its completion does not wake you later.

## Follow-up comment template

Render exactly this structure inside a fenced ```markdown block so the user can copy it verbatim.

**Wrap the whole thing in `<details>`, folded.** A PR gets one of these per round, all appended to the same comment (Step 7), and they are long; left open they bury the human conversation under a wall of bookkeeping nobody rereads. The `<summary>` is the only part visible until someone opens it, so it carries the title. Use `<strong>` rather than a heading: a heading inside `<summary>` breaks onto its own line and takes the disclosure triangle with it.

Keep the blank line after `</summary>` and before `</details>` — without them GitHub does not render the markdown inside.

```markdown
<details>
<summary><strong>Review follow-up — round N</strong></summary>

### Done
- **`path/to/file.ext`** (<id> — <comment summary>): <what changed + commit ref if any>
- **General** (<id>): <what changed>

### Done differently
- **`path/to/file.ext`** (<id> — <comment summary>): <what I did instead and why>

### Won't change (with reasoning)
- **<id> — <comment summary>**: <why declined / why it's a false positive / why out of scope>

### Deferred
- **<id> — <comment summary>**: tracked for follow-up — <issue/PR link or "will open issue">

### Questions for reviewers
- **`path/to/file.ext`** (<id>): <what's ambiguous and the decision you need>

/review round N
</details>
```

Rules for the block:
- Set `round N` to the bot round this block answers (its highest `seq`, Step 2), so follow-up round 7 answers review round 7. A bot without a `seq` marker: count the previous blocks + 1.
- The `/review round N` line carries the same N and is the block's last line; drop it when Step 7 says to.
- `<id>` is the reviewer's own identifier for the point (e.g. `1.2`, `6.1`); drop it if the reviewer didn't number their comments.
- No greeting/pleasantries (no "Thanks for the review") and no verification section — keep it to the substance of what changed and why. Report verification results in chat instead (Step 5), not in the pasted comment.
- Omit any section that is empty.
- Keep each line concise and reference the file path and reviewer where it helps the reviewer locate the thread.
- If nothing was actionable this round (e.g. only resolved/approved), say so briefly and summarize current status.

## Notes

- Quote `<pr-url>` to avoid shell globbing.
- If a script errors on auth, run `gh auth status` and `gh auth login`.
- Large PRs: `fetch_pr.sh` caps lists at 100; if truncated, fetch additional pages or focus on unresolved threads first.
- The follow-up's `### Won't change` answers are what the bot reads to mark a finding `disputed`; a maintainer then settles it by vote or `/resolve`. Explain the reason in the code's terms — the bot judges the argument, and maintainers read it.
