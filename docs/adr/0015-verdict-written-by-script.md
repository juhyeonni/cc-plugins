# A script writes the verdict from the verifiers' data

Status: Accepted, amended by #395

`scripts/verdict.mjs` decides the verdict and writes the comment, opening paragraph included, from the data block each verifier report ends with (a fenced `macro-loop-report` block of JSON). It reads data, never prose. It decides by verify's rules: INCONCLUSIVE when could-not-run is not empty, NEEDS-FIX when a criterion is unmet or wrong, a failure is introduced, or the design report has a finding (contrast, focus, layout or token), else PASS. A spec with `UI: yes` and no design report is INCONCLUSIVE; the design report's notes never change the verdict. A missing or invalid block is INCONCLUSIVE and nothing is posted. `verify` and `execute` post its output unchanged. A verifier call whose prompt holds a line that is not an identifier line is refused, naming the line, rather than stripped.

Why: the session that wrote the change wrote the part of the verdict a person reads first. Stripping an extra line from a verifier's prompt would erase the sign that a note was added (ADR-0004), and a script that cannot read its input fails closed, as `trust.mjs` does (ADR-0009).

How the reports reach it: `scripts/verifier-report.mjs`, a SubagentStop hook, saves each verifier's last message when it stops, and `verify` passes the script the verifiers' agent ids, so the session never copies a report (#176). A reviewer run in a background subagent hands its report back through SubagentHandback, which the same hook saves (#204).

The security report (#197) is not part of the verdict and never changes it (#343): the security review runs after a PASS, and the same script writes its own comment (`--security`) from its data block. One whose `couldNotRun` is not empty is still posted and says "Security did not run: <reason>"; a missing or invalid security report posts nothing. The report is advice for a person (ADR-0018), and an unavailable external tool should not block a spec and standards verdict.

Source: #164 D1, D2, D3 and D4 (https://github.com/juhyeonni/cc-plugins/issues/164#issuecomment-6595450265), #197 S1 (https://github.com/juhyeonni/cc-plugins/pull/209), #343 D1, D2 (https://github.com/juhyeonni/cc-plugins/issues/343#issuecomment-7217085532), #395 D10, D11 (https://github.com/juhyeonni/cc-plugins/issues/395#issuecomment-7619139150)
