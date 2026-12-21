# Review

A judgement of code or a document. Bold sections are required; leave the others out when there is nothing to say. Keep this order.

**Each finding is its own `###` heading** that states the problem, under fixed group names as `##`. Order findings by importance, not by file.

| Section | Answers | Form |
|---|---|---|
| **Verdict** (the first screen, no heading) | Can it go ahead, and on what condition? | `decision` labelled "Verdict", then `figures` with the count per group |
| **Checked and not checked** | What does this cover? | one or two lines, or `checks` when there are criteria |
| **Must fix** (when there is any) | What has to change first? | one `###` per finding, with a `diff` |
| Should fix | What would be better? | a table: problem, place, suggestion |
| Questions | What could not be confirmed? | a numbered list; a doubt is a question, not a finding |
| What works | What should stay? | a short list, each with its reason |
| Nits | Small things | `details` |

A finding under "Must fix" says, in this order: the problem (the heading), where it is, the evidence, what happens because of it, and a suggested fix.

- Judge the work, not its author.
- Merge findings with the same cause, and name every place it occurs.
- Leave out a retelling of the change, the list of files you opened and anything a linter reports.
- You are one reviewer: say a severity is your judgement when others could rate it differently.
