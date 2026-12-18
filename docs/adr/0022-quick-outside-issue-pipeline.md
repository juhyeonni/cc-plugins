# quick stands outside the Issue pipeline

Status: Superseded by ADR-0023

`/macro-loop:quick` makes no GitHub call. Labels, trusted comments, `skipped:*` records and verdicts do not apply to it. Its record is a local file under `.macro-loop/`, never committed, and its result is called self-checked, never PASS.

Why: a small or throwaway change needs agreed criteria and evidence, not an Issue and a fresh-context verdict, and a project may have no GitHub repo. A different name for the result keeps it from passing as a verify verdict.

Source: #379 D1, D4 and D7 (https://github.com/juhyeonni/cc-plugins/issues/379#issuecomment-7587742587)
