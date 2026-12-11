---
name: grilling
description: "Interview the person in rounds of numbered questions, each with a recommended answer, until every decision in a plan is settled; researchable questions go to macro-loop:research. Its decisions feed macro-loop's spec. Use when the user wants a plan, decision or Issue stress-tested, or uses any 'grill' trigger phrases."
---

Interview the user relentlessly until you reach a shared understanding. Map this as a **design tree**: every decision branches into the decisions that hang off it.

Work the tree in **rounds**. The **frontier** is every decision whose prerequisites are already settled: the questions you can ask _now_ without guessing at answers you haven't heard yet. Ask the whole frontier in one round: number each question and give your recommended answer. Then wait for the user's answers before the next round.

Format a round like so:

```
❓ **Q1** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

➡️ <your recommended answer>

---

❓ **Q2** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

➡️ <your recommended answer>
```

Each round the user answers reshapes the tree: settled decisions push the frontier outward and unblock questions that depended on them. Recompute the frontier and ask the next round. A question whose answer depends on another question still open in this round belongs to a _later_ round, not this one.

Research before asking. Split each frontier question into **researchable** (technical approach, library, convention, prior art) and **the person's** (domain and business rules, priorities, preferences, scope trade-offs). Once per round, not once per question, call the Skill tool for `macro-loop:research` with all the researchable questions: it finds the web tools, starts one sub-agent, and returns answers with their sources. Put to the person only the second kind.

A question is the person's only when its answer is a rule about the business or its users that no source can settle. A design choice that widely used libraries or docs answer the same way, a **conventional answer**, is researched, such as where state lives, how edge characters are handled or what a function returns. For example, whether two posts may share a title is the person's; where the list of taken slugs comes from is researched. A question research can narrow but not settle goes under **Settled by research** with its alternatives and a recommendation, and the person can overrule it; do not ask it as a separate question.

Show the researchable questions in the round under **Settled by research**, each with its answer, source URLs and a one-line reason, and one `Webtools:` line for the round:

```
🔎 **Settled by research**

**R1** - **<question title>**: <answer> (<one-line reason>) - <source URLs>

Webtools: <tools used, or "none">
```

The person can override any of them. Their settled decisions, with their sources, go into the spec's Decisions with the source in the reason. The session still ends only when the person confirms the whole picture, research-settled decisions included.

Finding _facts_ is your job, never the user's. When a frontier question needs a fact from the environment (filesystem, tools, etc.), dispatch a sub-agent to find it; don't ask the user for anything you could look up yourself. Don't block on it: a running exploration is an unsettled prerequisite, so only the questions downstream of it wait for the sub-agent to report; ask the rest of the frontier now. The _decisions_ are the user's: put each to them and wait.

At the start, run `node ${CLAUDE_PLUGIN_ROOT}/scripts/trust.mjs` in the checkout and take `config.uiKit` (see **Configuration** in `${CLAUDE_PLUGIN_ROOT}/reference/workflow.md`). When it is set, or the plan is about a screen, put one question in the first round: does this change what a person sees on a screen? On yes, call the Skill tool for `macro-loop:ui-placement` to settle the placement. Its result goes into the spec as the `UI: yes` and `Placement:` lines. When `uiKit` is `null` and nothing in the plan is about a screen, ask nothing.

On yes, the next round also asks the design questions: the screen's purpose, who uses it, the mood it should have, and which reference apps it should look like. The reference apps are researchable: `macro-loop:research` finds candidates that fit the purpose and mood, and the person picks among them. Then call the Skill tool for `macro-loop:mockup` with the Issue number and these answers; its `Mockup:` line goes into the spec right after `Placement:`.

A question about how something looks (placement, density, color, a rendered state) is hard to answer from words, so show the options instead of describing them: call the Skill tool for `macro-loop:ui-placement`. It reads the real screen first, shows the options as ASCII wireframes or on a comparison page built from the repo's UI kit, and gives back the chosen option.

The session is done when the frontier is empty: every branch of the design tree visited, nothing left silently assumed. Do not act on it until the user confirms you have reached a shared understanding.

When research ran in the session, ask once at the end whether to leave the findings on the Issue. Show one combined draft in the shape `macro-loop:research` gives, and post it only on a yes. Ask nothing when no research ran.

While grilling, the working tree is read-only, and code that must run goes to a sub-agent in a worktree: follow **Working tree before implement** in `${CLAUDE_PLUGIN_ROOT}/reference/workflow.md`.

When the arguments carry `Unattended: #<t>`, no one can answer: ask nothing, run no round and wait for no confirmation. Settle each researchable question by research, take its recommendation where research only narrows it, and write each as a decision with its reason and source; offer no findings for posting. A question that is the person's, a `ui-placement` choice or a mockup pick included, goes on tracking Issue `<t>` as a queue item (**Question queue** in `github.md`), which holds this child; keep working the rest of the tree.

Read GitHub as **GitHub** in `${CLAUDE_PLUGIN_ROOT}/reference/core.md` says.
