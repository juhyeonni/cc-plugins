---
name: init
description: "Choose where macro-loop keeps its records in this repo and set it up. Local: a .macro-loop/ folder git ignores, and nothing else. GitHub: labels, bug and feature Issue templates and .github/macro-loop.json, each only after approval. Optional."
disable-model-invocation: true
---

# Init

## 0. Choose

Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/records.mjs` and show the current choice, if any. Unless the person named one, ask where the records go:

- **Local:** in `.macro-loop/`, for this person only. The repo does not change. Fits solo work and other people's projects.
- **GitHub:** in Issues, for everyone who uses the repo. Adds labels, Issue templates and a config file.

Save the answer with `node ${CLAUDE_PLUGIN_ROOT}/scripts/records.mjs --set <local|github>`. If it fails, stop and show its error.

For **local**, that is all: say where the folder is, that git ignores it, that it has no backup, and that `/macro-loop:goal <goal>` starts. For **GitHub**, go on: set up the repo so the other skills have their labels, Issue templates and config.

Before the first GitHub call, read `${CLAUDE_PLUGIN_ROOT}/reference/core.md` with the Read tool. Then run `node ${CLAUDE_PLUGIN_ROOT}/scripts/trust.mjs` in the repo's checkout. **Trust and trust.mjs** in `core.md` says what it prints.

## 1. Explore

Look at the repo's starting state:

- `git remote -v`: is this a GitHub repo, and which one? Is its owner a person or an organization?
- The repo's existing labels (see `github.md`).
- `.github/ISSUE_TEMPLATE/`: which templates exist?
- `docs/adr/` (or the ADR directory the repo uses), `CLAUDE.md` and `AGENTS.md`: does the repo have ADRs, and does the file it uses point to them? Tracked paths naming `adr` or `decision` elsewhere? ADR files with no `Status: Accepted` line?
- `.github/macro-loop.json`: `configFile` in the trust command's output says whether the default branch has it, and `config.labels`, against [the template](templates/macro-loop.json), shows which labels it renames.

## 2. Present and ask, one section at a time

Summarise what is present and what is missing. Then take the sections in order, one answer each. Lead each with the recommended answer so the user can accept it in a word, and skip a section that exploration already settled.

**A. Labels.** Create the labels from `workflow.md` that the repo lacks, with these colors and each label's meaning from `workflow.md` as its description. Leave existing labels alone.

| Labels | Color |
|---|---|
| `P0` | `b60205` |
| `P1` | `d93f0b` |
| `P2` | `fbca04` |
| `ready-for-agent` | `0e8a16` |
| `needs-info` | `d876e3` |
| `needs-decision` | `1d76db` |
| `wontfix` | `ffffff` |
| `source:*` | `c5def5` |
| `skipped:*` | `ededed` |
| `missed-by-verify` | `5319e7` |

When the config file renames a label, create the renamed label with the color of the default it replaces.

**B. Issue templates.** Add [bug.yml](templates/bug.yml) and [feature.yml](templates/feature.yml) to `.github/ISSUE_TEMPLATE/`. Their "How was this opened?" question is what `triage` reads to pick the source label. If templates with these names exist, show the difference and ask.

**C. Config file.** Write [macro-loop.json](templates/macro-loop.json) to `.github/macro-loop.json`. Recommend the defaults, unless the repo already uses other names for the same roles (for example `priority:high` for `P1`). Then map those names in the file, so the skills use the existing labels instead of creating duplicates.

The file's `trusted` list names whose spec and verdict comments count, and whose `check: cmd` commands `verify` may run after asking (see **Who is trusted** in `github.md`). On a repo owned by a person, recommend leaving it empty. On an organization's repo, ask which logins to trust and fill them in.

**D. Standing decisions.** With ADRs (default `docs/adr/`) and no pointer, propose one line in the `CLAUDE.md` or `AGENTS.md` the repo uses saying where the ADRs are; if neither file exists, ask before creating `CLAUDE.md`. For records elsewhere, the pointer names their directory or index file. List ADRs with no `Status: Accepted` line (none binds) and propose adding it to each the person confirms is in force. With no ADRs, do nothing: no pointer and no directory, since the first ADR a `spec` promotes creates both. There is no config key for the path.

## 3. Confirm and write

Show what each approved section will do: the labels to create and the files to write. Then:

- Create the labels with REST (see `github.md`).
- Write the files.
- Without asking, add the line `.macro-loop/` to `.gitignore`, creating the file if needed, unless the line is already there: it keeps `goal`'s local records out of the repo.
- Ask whether to commit the files; if yes, commit them to the current branch.

## 4. Done

Say what was set up in the user's terms: the labels, the Issue templates, the config file and who is trusted. Don't refer to this plugin's own files. Say that the templates and `.github/macro-loop.json` can be edited directly later, that the config file takes effect once it is on the default branch, and that re-running this skill only adds what is still missing.
