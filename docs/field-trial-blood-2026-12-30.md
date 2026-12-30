# Eight bounded Blood contribution decisions (December 30–31, 2026)

This is a small real-use case study of Killswitch v2, not a benchmark against a
manual workflow. The goal was to produce useful evidence for the
[Blood language](https://github.com/anomalyco/blood) maintainers, not to make
Killswitch win. Before each investigation the owner approved the scope, a
cash budget of $0, a finite time limit, and no extension. A manual review
of the evidence was required before a public comment.

The property-replay contract used the merged [PR #2](https://github.com/StepenkoAnatoli/killswitch/pull/2) commit `1e30d53ab07ef3c6975273f1065157b21caaebec`.
The CSV and TOML value-edit contracts used the merged [PR #3](https://github.com/StepenkoAnatoli/killswitch/pull/3)
commit `7bfd8e7f3a5ae7c5ae4eb736265ad1944867b723`.
The last five used the merged [PR #4](https://github.com/StepenkoAnatoli/killswitch/pull/4)
commit `c76b5c2c7e82bc3a8941022407deca7446396fcf`. All tests were local against
Blood v0.0.28 on Linux, with a verified release archive and pinned packages
where needed. No paid external services.

| Scoped investigation | Frozen time cap | Actual elapsed | Trial validity / action | Result |
|---|---:|---:|---|---|
| Property-test replay | 45m | 3m 24s | INVALID / PARK | Documented control failed and replayed as expected; the predeclared variant did not produce a failing case to replay. No extra seeds selected after the outcome. |
| CSV streaming chunk boundaries | 18m | 1m 49s | VALID / DROP | Whole-input and fixed chunk results matched the expected records, including CRLF, escaped quotes and Unicode; repeated successfully. |
| TOML value editing | 18m | 57s | VALID / DROP | Unicode-key CRLF edit preserved all comments and unrelated bytes; repeated successfully. |
| TOML table deletion | 15m | 3m 31s | VALID / KEEP | Existing older report reproduced on current Linux release, both CLI and library: [upstream comment](https://github.com/anomalyco/blood/issues/11456#issuecomment-8234712956). |
| Package dependency no-op | 15m | 1m 34s | VALID / KEEP | Both comment loss and false test-dependency advice reproduced in independent fresh manifests: [upstream comment](https://github.com/anomalyco/blood/issues/9757#issuecomment-8235017617). |
| bgrep multiline context | 15m | 1m 48s | VALID / KEEP | Both original mismatches reproduced against ripgrep, simple-pattern control worked: [upstream comment](https://github.com/anomalyco/blood/issues/12388#issuecomment-8235026107). |
| bcsv statistics output dialect | 15m | 1m 20s | VALID / KEEP | Both TSV and custom delimiter statistics emitted commas; matching downstream selection failed, default CSV control worked. Repeated twice on bcsv 0.1.3: [upstream comment](https://github.com/anomalyco/blood/issues/11452#issuecomment-8236181360). |
| bgrep Unicode smart-case | 15m | 53s | VALID / KEEP | Uppercase Unicode literal produced false match; ripgrep 15.2.0 and explicit case-sensitive controls behaved as expected. Repeated twice on bgrep 0.1.9: [upstream comment](https://github.com/anomalyco/blood/issues/11515#issuecomment-8236189071). |

**Totals:** 5 KEEP, 2 DROP, 1 PARK. About 15m 16s summed recorded
per-trial elapsed time (including setup; some trials overlapped), not
end-to-end wall time; 30 minutes conservatively logged. $0 paid. No
extensions, duplicate new issues, or automatic external posts. Five reports
were posted individually on existing issues only after owner approval.
The other three investigations stopped without a public report.

## What we learned

- **Separate the achieved outcome from the idea.** An unexercised test was
  INVALID/PARK rather than negative evidence. Successful controls and
  correct candidate results meant the narrow issue-finding investigation
  could DROP. It did not mean Blood was bug-free or should be abandoned.
- **Test a useful opportunity.** Retesting a specific older issue on a new
  version/platform produced concrete maintainer evidence, whereas the
  original speculative property replay never reached its eligible failing
  case. KEEP meant permission to present one useful comment, not permission
  to expand scope.
- **The workflow exposed real friction.** Exact decimal-hour inputs cannot
  represent every whole minute. Two requested 20-minute limits had to be
  conservatively reduced to 18 minutes, and time rounded up in 3-minute
  increments for logging. Explicit integer-minute input is the smallest
  useful improvement; keep existing decimal-hour compatibility and exact
  storage. PR #5 is a separate implementation/review of that and other
  reported real-use friction.
- **What this does not establish.** These eight small investigations had no
  paired manual-control arm, no independently stated counterfactual
  investment, and no isolated measurement of CLI administrative overhead.
  They demonstrate that recorded stopping conditions can be applied in
  practice and that useful contributions resulted, not causal time
  savings, better judgment than a disciplined manual checklist, a general
  accuracy advantage, or proof that maintainers will accept a finding.

## Decision

Keep Killswitch as an optional local decision tool for real uncertain
investments. Fix only concrete, witnessed defects and usability friction.
Freeze decision machinery. Do not run dedicated benchmark rounds merely to
demonstrate value. Future improvements should respond to independently
useful project work, not to finding a more favorable metric.
