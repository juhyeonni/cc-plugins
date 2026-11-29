# In CI only the trusted list is trusted, and verify asks nothing

Status: Accepted

When `trust.mjs` runs in a GitHub Actions job, it trusts the `trusted` list in the default branch's `.github/macro-loop.json` and nobody else: no one for running the skill, and no owner fallback when the list is empty. A job that posts verdicts names its own login, such as `github-actions[bot]`, in that list.

`verify` in such a job (`CI: yes`) asks nothing. A trusted author's PR runs the spec's commands and the tests, and any other PR neither. A missing input records its `skipped:*` label and goes on; any other question stops the run with no verdict.

Why: nobody runs the skill in a job, and the job's token cannot read `/user`. Trusting the job's login by default would let any workflow that can post a comment write a verdict that counts. Nobody can answer a question there either. This narrows ADR-0002's "the person running the skill" to sessions, and ADR-0005's question on a missing input to sessions, as ADR-0019 does inside `goal`.

Source: #346 D3, D4, D8, D11 (https://github.com/juhyeonni/cc-plugins/issues/346#issuecomment-7248524974)
