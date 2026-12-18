# Macro Loop

**A regular routine for AI-assisted development on GitHub Issues.**

## Why

Requests arrive in different shapes, stages get skipped, and the agent that wrote a change is often the one that checks it. Macro Loop gives the work a fixed set of stages around a GitHub Issue, one skill per stage:

```text
Issue → triage → grilling → spec → implement → open-pr → verify → merge
```

Any stage can be the entry point. When a stage's input is missing, the skill warns and asks. If you go ahead, it records the gap on the Issue as a `skipped:*` label, so skipped stages can be counted later instead of disappearing. GitHub Free private repos cannot enforce required checks, so the routine records rather than blocks.

## Use

| Skill | What it does | Leaves behind |
|---|---|---|
| `/macro-loop:init` | Optional setup: asks where the records go. Local: a `.macro-loop/` folder git ignores. GitHub: labels, bug and feature Issue templates, `.github/macro-loop.json`, and `.macro-loop/` in `.gitignore` | A folder, or labels and files |
| `/macro-loop:triage` | Proposes a priority, a state and a source for each Issue, and applies them after approval. Given a request in plain words instead of an Issue number, it opens the Issue, already triaged | Labels, and new Issues |
| `/macro-loop:grilling` | Interviews you until every decision is settled. For a change to what a person sees, it also shows at least two placement options against the real screen, then generates three mockup images per round with the image model in `.github/macro-loop.json` and records the one you pick. Without a provider, a key or a gh with `--attach`, it asks you to upload a mockup instead | Decisions in the conversation; for a visible change, an Issue comment with the mockups, and the `UI: yes`, `Placement:` and `Mockup:` lines for the spec |
| `/macro-loop:research` | Finds references and prior art with the web tools the session has, stops when its key questions are answered with sources, and leaves a comment that names the tools used and each source. `grilling` calls it for its researchable questions; it is not a stage | An Issue comment with findings, sources, Gaps and the tools used |
| `/macro-loop:spec` | Writes the spec: goal, decisions with reasons, testable acceptance criteria, out of scope | A pinned Issue comment |
| `/macro-loop:implement` | Builds what the spec asks for, commits, and hands over to `open-pr` and `verify` | Commits |
| `/macro-loop:open-pr` | Pushes the branch and opens a draft PR with `Closes #n`, asking first unless you asked for the push | A draft PR |
| `/macro-loop:verify` | Judges the PR against the spec in fresh-context subagents and posts PASS or NEEDS-FIX; after a PASS, runs Claude Code's `/security-review` in the background and posts its findings apart | PR comments |
| `/macro-loop:goal` | The one command that carries work forward, up to the merge: a goal in words, a tracking Issue, or ordinary Issues. See [Carry work forward](#carry-work-forward) | Local: a record under `.macro-loop/`, commits, a draft PR. GitHub: what each stage leaves behind, and for a goal a tracking Issue, child Issues and a summary comment |

`init` and `goal` start only from their slash command. The other skills also start from plain words, or when another skill hands over to them.

### Carry work forward

What `/macro-loop:goal` does follows from what you give it:

| You type | What happens |
|---|---|
| `/macro-loop:goal <goal>` | A new goal, taken to draft PRs. With local records: a spec you approve once, its tasks, and one draft PR. With GitHub records: Issues carried through every stage without asking for implementation details |
| `/macro-loop:goal 40` (a tracking Issue) | Resumes that goal |
| `/macro-loop:goal 12` | Takes the Issue through its stages in order, from the one it is at, and stops where you have to act |
| `/macro-loop:goal 12 15 18` | Asks every question once, then implements, opens draft PRs and verifies the ready ones together; the others are reported with the reason |
| `/macro-loop:goal local <goal>` | Keeps this one run's records in `.macro-loop/`, whatever you chose before; `github` does the opposite. See [Local records](#local-records) |

A NEEDS-FIX goes back to `implement`, or straight to `verify` when the spec was edited after that verdict, until `stage.mjs` says `stop` (three verdicts, the newest NEEDS-FIX); then a person decides. An open PR that conflicts with its base, or whose files the base changed since it branched off, also goes back to `implement`, which merges the base in and sends it to `verify` again.

## Walkthrough

One Issue, from request to merge. Install the plugin first (see [Install](#install)) and check the [Requirements](#requirements), such as a logged-in `gh`. Then start Claude Code in your repo's checkout and type the commands there. The example Issue is `#12`.

1. **Triage.** Type `/macro-loop:triage #12`, or describe a new request in plain words after `/macro-loop:triage`. Claude proposes a priority, a state and a source (who the request came from). You approve or change them. On GitHub: three labels, and a new Issue if you described one.
2. **Grilling.** Type `/macro-loop:grilling #12`. Claude asks rounds of numbered questions, each with a recommended answer. You answer until nothing is open. The decisions are in the conversation only, so go on to the next step in the same session.
3. **Spec.** Type `/macro-loop:spec #12`. Claude drafts the goal, the decisions, the acceptance criteria and what is out of scope. You read the draft and approve it. On GitHub: a pinned comment on the Issue. Everything later is judged against it.
4. **Implement.** Type `/macro-loop:implement #12`. Claude builds on a branch and commits. From this step on a new session works too, since the spec is on the Issue. Some acceptance criteria are checked by a shell command written in the spec: it lists those and asks before it runs them.
5. **Open the PR.** `implement` goes on to this by itself. Claude asks before it pushes. On GitHub: a draft PR that says `Closes #12`.
6. **Verify.** This follows by itself too. Claude judges the PR against the spec in a fresh context. On GitHub: a comment on the PR that says PASS or NEEDS-FIX.
   - NEEDS-FIX: read the findings, then type `/macro-loop:implement <branch>` with the PR's branch, shown on the PR page. It fixes them, updates the PR (asking before the push) and verifies again. If the third verdict is still NEEDS-FIX, it stops: fix the PR yourself, change the spec and ask for another round, or close the PR.
   - PASS: a security review follows and posts its own comment. It never changes the verdict. To fix a finding before you merge, ask Claude in plain words to fix it on the PR's branch and push, then type `/macro-loop:verify #<PR number>` for the new commit. The security review does not run again by itself: to have the new commit reviewed, type `/macro-loop:verify security` on the PR's branch.
7. **Merge.** Read the verdict, do the checks it marks as manual, mark the draft "Ready for review", and merge. Claude does not merge. If a manual check fails, do not merge: tell Claude what failed, ask it to fix it on the PR's branch and push, and verify again.

Instead of typing each command, `/macro-loop:goal #12` takes the Issue from the stage it is at now, skipping the finished ones, and stops where you have to act.

If an Issue is labelled `needs-info`, a triage comment on the Issue asks you questions. Answer in a comment on that Issue. Nothing starts by itself: the maintainer runs `/macro-loop:goal #12` or `/macro-loop:triage #12` to pick the answer up.

## Local records

`/macro-loop:goal <goal>` can keep its records in `.macro-loop/` instead of GitHub Issues. `init`, or the first `goal` run, asks which; your choice is saved for this repo and only for you. In the terminal, a row under the status line, `macro-loop: local` or `macro-loop: GitHub`, always shows where they go; with no choice made there is no row. To override it for one run, put `local` or `github` first: `/macro-loop:goal local <goal>`. While that run uses another place than your saved choice, the row says so: `macro-loop: local (this run)`.

1. It researches what it can and asks, once, only what blocks the work and you alone can decide.
2. It writes the spec and shows what a yes approves, such as the push and the draft PR. On your yes it sets Claude Code's own `/goal`, so the session goes on by itself until the criteria are met, 20 turns have passed, or it has a question for you. `/goal clear` stops it.
3. It makes one task per behavior. Each one sees its new tests fail, implements, and commits tests and code together, so the tests pass at every commit. It records evidence for each criterion.
4. When every check passes, it opens one draft PR. In a repo set up with `init` for GitHub that is part of your yes; in any other it asks you for it. In a fork, or without push access, it tells you beforehand that it will show the PR's text and push nothing.

The result is **self-checked**, never a PASS. The folder ignores itself, so nothing shows in `git status`; it also has no backup. `/macro-loop:goal` with no argument lists unfinished records.

## How the verdicts turn out

`scripts/outcomes.mjs` counts what happened after `verify` judged: how many rounds a PASS took, which PRs merged without a current PASS, and how many PASS merges were later reverted or found to have caused a bug. No skill runs it. Run it by hand in your repo's checkout, with the path to this plugin's folder:

```sh
node <path to macro-loop>/scripts/outcomes.mjs --last 20
```

It only reads, and prints one JSON line. `missedPass` is the bugs `verify` missed: PASS merges named by an Issue with the `missed-by-verify` label, which `triage` adds. `--last 20` reads the 20 most recently merged PRs; `--since` and `--until <YYYY-MM-DD>` set a period instead, and `--table` adds one row per PR. A value that reads `cannot tell` was not counted; it does not mean zero.

## Contents

| Path | What |
|---|---|
| `skills/*/SKILL.md` | One skill per stage. |
| `skills/spec/WRITING-RULES.md` | How to write a spec that stays true and can be checked. |
| `skills/init/templates/` | Issue templates and the default config file. |
| `agents/verifier.md` | The fresh-context verifier `verify` runs, one per axis. |
| `agents/security-reviewer.md` | Runs Claude Code's bundled `/security-review` on the PR's diff, once per PR after a PASS, in the background, for `verify` and `goal`. |
| `scripts/trust.mjs` | Decides trust in code: the config on the default branch, the trusted logins, an Issue's spec, and a PR's author, last verdict and round. |
| `scripts/spec-check.mjs` | Names the decisions in a spec draft that no criterion covers and no `No check:` note excuses, before `spec` publishes it. |
| `scripts/verdict.mjs` | Decides the verdict and writes the comment `verify` and `goal` post, from the verifiers' reports; with `--security`, writes the security review's comment. |
| `scripts/mockup.mjs` | Generates the three mockup images of one round with the configured provider's image API. |
| `scripts/execute.mjs` | Picks the Issues one `goal` run carries and the stage each starts at, gives each the script that starts its workflow run, and renders the report. |
| `scripts/run-wrapper.mjs` | That script: it names the run after the Issue and calls the saved workflow. `scripts/verifier-repo.mjs` refuses any other script given a run's args. |
| `scripts/outcomes.mjs` | Counts how verify's verdicts turned out. Run by hand: see [How the verdicts turn out](#how-the-verdicts-turn-out). |
| `workflows/execute-run.js` | The saved workflow `goal` runs once for each ready Issue: implement, open-pr and verify. It posts no verdict. |
| `hooks/hooks.json` | Holds the verifiers and the security reviewer to their rules with `scripts/verifier-flags.mjs` (Agent calls), `scripts/verifier-repo.mjs` (Agent calls and `goal`'s workflow run: only for a change of the repo the session was started in), `scripts/verifier-worktree.mjs` (Bash calls) and `scripts/verifier-report.mjs` and `scripts/verifier-cleanup.mjs` (a verifier's stop), and sends a Bash call that reads the plugin's own files back to the Read or Glob tool with `scripts/plugin-reads.mjs`; each script's header says what it does. Every other call passes through unchanged. |
| `hooks/mode.mjs` | The `macro-loop: local` or `macro-loop: GitHub` row under the status line, ending in `(this run)` when one run uses another place than the saved choice. |
| `hooks/goal.mjs` | The `set_goal` tool: sets `/goal` with the condition you approved. |
| `hooks/mod.mjs`, `hooks/band.mjs` | The [band](BAND.md): a row above the prompt for each Issue the session worked on. It only observes. |
| `reference/github.md` | GitHub REST calls, markers, and which comments are trusted. |
| `reference/workflow.md` | Labels, config, the warn-and-record rule, and what to do without an Issue. |
| `reference/ui-placement.md`, `reference/mockup.md` | How `grilling` settles where a visible change goes, and its mockups. Read only for a visible change. |
| `reference/local.md` | How `goal` runs with local records. |
| `reference/one-issue.md` | How `goal` takes one Issue through its stages. |
| `reference/run.md` | How `goal` carries ready Issues, each in a workflow run of its own. |
| `scripts/records.mjs` | Says where the records go, and sets up `.macro-loop/`. |
| `reference/core.md` | The rules every run but a local `goal` reads first: REST only, bodies through a file, when a post counts, trust and what `trust.mjs` prints, untrusted text. |
| `NOTICE.md` | Upstream license and the list of derived files. |
| `skills/open-pr/CREDITS.md` | Where the PR body template comes from. |

## Design notes

- **The spec is the contract.** `verify` sees only the Issue and the diff, so the spec comment carries testable acceptance criteria and an out-of-scope list, not just decisions.
- **Labels index; comments carry content.** GitHub filters Issues by label but cannot find comments by content. Priority, state, source and skipped stages are labels. The spec and the verdicts are comments that start with a hidden marker (`<!-- macro-loop:spec -->`, `<!-- macro-loop:verify round=N -->`), counted only when written by a trusted author (see `reference/github.md`).
- **REST only.** Claude Code cloud sessions block GitHub GraphQL, which `gh issue` and `gh pr` use. Every GitHub call goes through `gh api`, so the skills work the same locally and in the cloud. The one exception is `grilling`'s mockups: it uploads the images with `gh issue comment --attach`, and so generates mockups in local runs only.
- **Verdict.** NEEDS-FIX when an acceptance criterion is unmet or wrong, the diff introduces a test or lint failure, or a `UI: yes` PR has a Design finding (contrast, focus, layout or token); everything else is reported, not failed. After two re-verifications, a person decides.
- **Security after a PASS.** The security review runs once per PR, after a PASS, in the background, and posts its own comment; its findings never fail a PR. A PASS PR can merge before it reports, unless `security.waitBeforeMerge` is `true` in `.github/macro-loop.json`. `/macro-loop:verify security` runs it on demand.
- **Outside tools, unchanged.** `verify` runs Claude Code's bundled `/security-review` as it ships, so its updates reach you. It only diffs against `origin/HEAD`, so a PR based on another branch gets a security comment that says it did not run.
- **Fresh context, same model.** The `verifier` runs on the session's model in a fresh context that has not seen how the change was written, and is told not to manufacture findings.
- **Running code.** Each verifier runs in a disposable worktree of its own, never in your checkout, and `verify` asks before it runs a spec's commands, or an untrusted author's tests. In CI nobody is asked: a trusted author's PR runs both, any other neither (see **Verify in CI**). No command from an Issue body ever runs.
- **Read-only before implement.** `triage`, `grilling`, `research` and `spec` never change the working tree or run the repo's code in it. Code they need to see run goes to a subagent in a disposable worktree.
- **Enforced, or followed.** Claude Code enforces two things: the verifier's worktree, which its definition declares, and the permission prompts for commands. Who is trusted, which comment is the spec or a verdict, and the verdict itself are decided in code (`scripts/trust.mjs`, `scripts/verdict.mjs`), the same way on every run, and the plugin's hooks hold the verifiers to their rules (see `hooks/hooks.json`). Every other rule here is an instruction the model follows, not a guarantee.

## Claude Ship and Code Review

macro-loop and Claude Code's Code Review judge different things, so use both. macro-loop's `verify` judges a PR against its Issue's acceptance criteria: did the change do what the spec asked. Code Review judges the code itself. Claude Ship can fix and approve a PR; macro-loop, on purpose, only opens drafts and never marks a PR ready or merges it (ADR-0006), so the merge stays a person's decision.

## Verify in CI

This repo can run `verify` from a GitHub Actions job, with no session open: `.github/workflows/verify.yml` runs `scripts/ci-verify.mjs` when a draft PR is marked ready for review, or when you add the label `verify`. It never runs on push, since every run costs API credit. The job posts the same verdict comment a session does, and its check fails on NEEDS-FIX or when no verdict was posted, unless the PR is already merged, which it skips. It also skips, before starting Claude, a PR with no `Closes #<n>` line and one past the round cap with a NEEDS-FIX, since verify in CI would stop on both. It judges with the base branch's copy of the script and this plugin, so a PR's own changes to them take effect only once merged.

To set it up:

1. In the Claude Console, make a workspace for CI and set its monthly spend limit, then make an API key in it. The job runs through the Agent SDK, which a Max plan's monthly API credit covers; `claude -p` would count as Claude Code, which it does not.
2. Add the key as the repository secret `ANTHROPIC_API_KEY`.
3. List `github-actions[bot]` in `trusted` in `.github/macro-loop.json` on the default branch, together with yourself: in CI only the list is trusted (ADR-0021), and a list that is not empty no longer trusts the repo's owner by default.
4. Create the label `verify`.

The job runs the spec's commands and the tests only for a PR whose author is trusted, and judges any other PR from its diff. Session `verify` stays for what the job does not do: the security review (`/macro-loop:verify security`), a PR from a fork, which gets no secrets, and a branch with no PR.

## Recommended

Install the `security-guidance` plugin as well. It checks code for security problems while it is written, before `verify`'s review of the finished diff. Put any security rules of your own in that plugin's settings file, not in macro-loop.

## Requirements

- A GitHub repository, and the `gh` CLI signed in to it. `goal` with local records needs neither, except to open a PR.
- Node 22 or later, for the scripts in `scripts/` and the hooks.
- For the [band](BAND.md) only: Claude Code 2.1.287 or later (mods). Without it the band is not drawn and the rest works.

## Install

Add the marketplace first (see the [repo README](../../README.md)), then:

```
/plugin install macro-loop@juhyeonni
```

Restart Claude Code after installing.

For local testing:

```bash
claude --plugin-dir ./plugins/macro-loop
```

## Credits

The skills are forked from [mattpocock/skills](https://github.com/mattpocock/skills) (MIT) at commit `d81f3a1`. See [NOTICE.md](NOTICE.md) for the license and the list of derived files.
