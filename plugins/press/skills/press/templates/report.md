# Report

What was found and what it means. Bold sections are required; leave the others out when there is nothing to say. Keep this order.

**Headings are short and specific:** "Connections held during the call", not "Cause" and not a full sentence that needs the section to be understood. The first sentence below gives the finding.

| Section | Answers | Form |
|---|---|---|
| **Conclusion** | What is it, and what do I do? | `decision`; when nothing is to be decided, `label` it "Conclusion" |
| Key figures | How big is it? | `figures`, only numbers the decision needs and that are clear without the body; one or two fit better in a sentence |
| **3 to 5 findings**, one `##` each | Why should I believe it? | prose that explains it, with a table, a chart or a diagram where that is faster to understand |
| **What this cannot tell** | Where does it stop? | a short list: what is unknown, and what that means for the decision |
| Actions | Who does what by when? | a table, the next date first |
| **Scope and sources** | Can I check it? | one line on what was looked at, then the sources in `details` |

By kind:

- **Incident:** key figures, a finding on impact, a `timeline`, a finding on the root cause, and actions are all required. No blame.
- **Bug or vulnerability:** where it is, what triggers it and what was tested, in a few sentences. The lines at fault and the fix as a `diff` go in `details`.
- **Research:** give each finding its source, and add where the sources disagree.
- **Data analysis:** state the period and define each measure where it first appears. Give a range for an estimate.
