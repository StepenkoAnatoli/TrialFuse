# Proposal: stop unproven investment without prematurely killing good ideas

**Status:** owner approved this design. V2 is opt-in and implemented separately from the unchanged v1 decision semantics; see [implementation decisions](DECISIONS.md) and the README for exact commands.

## Purpose

Killswitch exists to protect time and money, not to declare whether an idea is universally good or bad. A failed experiment is not automatically evidence that its hypothesis is false. Yet an inconclusive experiment must not become permission to spend indefinitely.

The unit of decision is a **bounded investment in an exact hypothesis for a named use case**. Preserve the evidence when funding stops. Never delete, archive, merge or disable a repository automatically.

The v1 CLI already freezes a contract, caps resources and follow-ups, and makes KEEP/DROP terminal. Keep those strengths. Its current rules turn exhausted budgets and a second unsuccessful trial into DROP, and insufficient baseline headroom is a warning. Those are useful spend controls, but mix evidence of poor value with absence of evidence. In v2 separate the two.

## 1. Freeze a small experiment contract before building

Write this on day one, in ordinary language plus machine-checkable fields.

| Field | Question |
|---|---|
| Problem, user, setting | Who has the problem, how often, and why does it matter? |
| Hypothesis and scope | What small change should deliver value? What is explicitly out of scope? |
| Baseline | What is the best practical existing approach, without the proposed tool? |
| Primary value and direction | What measurable result would justify investment? What is the unit and meaningful minimum effect? |
| Validity criteria | How do we know the test could reveal a meaningful benefit or harm? |
| Keep and drop conditions | What observations would support KEEP, support DROP, or leave uncertainty? |
| Guardrails | Maximum acceptable time, cost, failures, manual effort, adverse effects, non-adoption; record absolute limits when ratios are meaningless. |
| Measurement | Task/sample selection, independent or paired repetitions, denominator, aggregation, missing/failed runs, evidence requirements. |
| Resource cap | Maximum hours, money and deadline; no discretionary spend beyond the cap. |
| Follow-up | At most one bounded follow-up, its purpose, eligibility and maximum extra budget frozen in advance. |
| Reopening | What genuinely new evidence or use case would justify a new contract? |

Hash the complete contract before the first scored observation. Preserve the original; any change requires a new contract linked to the previous one and does not rewrite its decision. A hash detects changes relative to the stored commitment, not truth or tamper-proofing. No agent, hidden research workflow, AI dependency or network calls.

No universal 15-point rule. For a small developer tool, a prevented high-cost failure, a recurring time saving, improved adoption or improved quality may be the relevant metric. Define how the value will be measured before seeing results. Zero observations in a small sample do not imply an event is impossible.

## 2. Calibrate before evaluating effectiveness

Use the cheapest representative calibration/control test first. Its job is to establish that the intended experiment is actually capable of answering the question.

- A correct baseline, comparable inputs/environments, a working measurement and credible positive/negative controls.
- Sufficient headroom to show the predeclared improvement (for a bounded score, maxScore − baseline for higher-is-better; baseline − minScore for lower-is-better). A metric with insufficient headroom cannot establish lack of effectiveness. Use a harder representative task or another predeclared metric, not easier tasks or a moved threshold.
- Confirm that the proposed tool was actually used, where use is necessary to test efficacy. Adoption is a separate measurable hypothesis: a valid real-world adoption failure can itself justify DROP if that was the frozen question/condition.
- A plausible chance to observe the primary effect. Rare-failure tools need representative exposure, not merely many trivially safe tasks. Synthetic controls prove that a mechanism works, not how often it matters. Freeze what qualifies as an eligible opportunity, the minimum completed exposure, and how blocked or incomplete attempts count. Report assigned and completed exposure separately. For a rare-event tool, zero catches below the frozen minimum is insufficient evidence for an efficacy DROP; when the allowance is exhausted, PARK unless another independently verified hard stop applies. A simple integer count and an explicit eligibility rule suffice; no new statistical engine is required.
- Check complete denominators and required retained evidence. Missing inputs, measurement faults, uncomparable arms, invalid scoring, or lost required evidence are not a failed hypothesis.

Calibrations consume logged budget. They are not scored replications and cannot turn into cherry-picked results. If calibration fails, stop the planned efficacy test until the named problem is resolved within the frozen allowance; otherwise PARK. If the primary question is adoption or a predeclared safety/operational failure, evaluate that question on its own valid evidence.

## 3. Record trial validity separately from the investment decision

Proposed trial classifications:

- **VALID:** the frozen measurement protocol and evidence requirements were met.
- **INVALID:** the trial cannot support the decision it was intended to test. Record which frozen validity check failed and evidence. Do not silently discard failed trials or convert an invalid trial into zero gain.
- **INCONCLUSIVE:** valid evidence, but insufficient to meet either frozen decision bar. For example, small sample/uncertainty or a result between the KEEP and DROP lines.

Proposed overall actions (not trial classifications):

| Action | Meaning |
|---|---|
| TESTING | Contract open, safe next action in budget, not ready for a final decision. |
| KEEP | Valid timely evidence meets the frozen minimum value and every required guardrail. Authorizes only the next agreed investment, not unlimited expansion. |
| DROP | Valid timely evidence meets a frozen negative criterion for this hypothesis/use case, or a verified predeclared hard stop (e.g. unacceptable safety harm or failure of the explicit adoption test). Stop this investment. |
| INCONCLUSIVE | One named, informative follow-up is available within the predeclared allowance; not permission for general development. |
| PARK | Budget, follow-up or decisive evidence exhausted without proof either way. Stop spending equally firmly; do not claim the hypothesis was disproved. Record what could justify reopening later. |

INVALID is explicitly reported on the trial; it is not a project verdict. A terminal PARK is as binding for expenditure as DROP. No proof by deadline, by itself, is a funding decision, not experimental falsification. In an invalid trial even a large measured gain cannot KEEP, and a small or negative measured gain cannot DROP for efficacy. A hard stop still applies on independently valid evidence of the hard-stop condition.

### Decision precedence

1. Reject malformed or altered contract/state. No verdict from unreadable data.
2. Maintain the immutable terminal decision once reached. A later evidence audit may add a visible issue/withdrawal record and recommend suspending use, but must not silently rewrite history or authorize more spend.
3. Validate each trial against its frozen criteria and required evidence; account for invalid/missing runs. Evaluate independently verified hard stops.
4. Only timely valid eligible evidence can satisfy KEEP or efficacy DROP. At or before the budget boundary, accept already-completed proof; do not authorize new work that would exceed any cap. A winning result delivered after the budget cutoff cannot KEEP.
5. If evidence is inconclusive or invalid, permit at most one predeclared bounded follow-up only if it resolves the named uncertainty, its eligibility/measurement is satisfied, and the approved resources can cover it. Record its reason and freeze the first trial's classification. No additional rounds, no arbitrary extension and no editing the original thresholds.
6. When there is no permissible follow-up or budget left, terminal PARK unless valid evidence already satisfies DROP. If a valid follow-up fails the negative bar, DROP; if it misses both bars, PARK. Both stop further work. A favorable late result is recorded as late, not accepted as proof within the contract.

## 4. Close with a decision receipt

A small durable local record (optionally linked from a PR), including:

- Contract identity, date and frozen question; original and effective budgets vs actual spend.
- Observed trial/sample counts, per-trial validity and reason, score/value and time/cost/adoption, missing or blocked runs, exact aggregation and evidence links/hashes.
- Decision and plain-language reason. Explicitly distinguish what was and was not established.
- What to salvage, what to stop, and the trigger for a new investment contract.
- For KEEP, the next bounded investment cap. For PARK/DROP, no additional spend unless owner explicitly opens a new contract with materially new evidence or a genuinely different use case, referencing past decisions. No automatic re-run or archive.

## 5. Examples and lessons

- **Fetchproof:** initial easy benchmark had a ceiling effect and established no incremental accuracy benefit. Later hard rounds failed to demonstrate enough value for the mandatory workflow at its observed overhead; stop the product investment. The gate's planted rejections still establish a narrower mechanism. See [research benchmark and decision](https://github.com/StepenkoAnatoli/Fetchproof/pull/457).
- **CaptureReceipt:** separate hypothesis targeting only capture integrity. Two pilot rounds together ran 20 matched pairs (40 sessions) and observed zero natural consequential catches; second pilot scored 30/30 in both arms, first-draft gate 10/10, median paired overhead 1.102×. All 14 mechanism tests passed. Under the frozen test rule, stop expanding the tool; keep the tiny offline verifier as optional reference code. This does not prove it never protects audit evidence. A real, recurring evidence-loss use case could justify a new contract, rather than a third generic benchmark. [Report](https://github.com/StepenkoAnatoli/CaptureReceipt/blob/25050855cfa918ac649b06e5c1436be75f67fa97/benchmarks/evidence-handoff-pilot/REPORT.md).
- **Good project, bad test:** a proposed accuracy tool needs a 10-point gain but baseline is 98/100. A low measured gain from that task is INVALID for testing the target gain. Fix calibration only within the allowance; otherwise PARK, not DROP.
- **Good project, rare event:** a validated ledger checker may catch a costly, infrequent loss. Set realistic exposure or an evidence-based loss/benefit threshold at init; don't call zero catches in a tiny exposure proof of zero value. Stop funding if adequate exposure cannot be obtained cheaply.
- **Actual negative result:** a representative, predeclared trial has ample headroom, correct measurements and equal adoption; no meaningful gain plus unacceptable overhead meets the frozen negative bar. DROP even if the author believes a sixth round might win.

## 6. Minimal v2 implementation

Extend the existing zero-dependency CLI; do not build a project manager or benchmark runner.

- Add versioned contract fields for scope, validity checks, evidence requirement, follow-up eligibility and reopening trigger. Existing frozen v1 files and exit codes retain their original semantics; never silently reinterpret their history.
- Store each trial's structured validity outcome and concrete reason, measured inputs/denominators, evidence digest and decision timestamp. Mechanical validity checks (e.g. bounds, headroom, required evidence, recorded budget) are automatic; judgment about representativeness or hard stops stays explicit/manual, not a fake score or an AI verdict.
- Keep existing exact decimal arithmetic, immutable decisions, locking, atomic persistence, one extension and explicit error exit code. Add a terminal PARK action (proposed exit 5) without changing existing KEEP/DROP/TESTING/INCONCLUSIVE/error codes. Display reviewable trial validity independently. Existing v1 CLI remains unchanged by this design PR.
- Save the decision receipt alongside state using existing persistence patterns. A linked new contract must not reset the old contract or spend history. Reopening requires an explicit owner decision and new frozen budget; a test runner cannot do it automatically.
- No additional services, plugins, hooks, collectors, automatic scoring, project manipulations or dashboards. Start with one real project under this contract, compare its decisions to v1, and stop further product work if the extra distinctions do not improve decisions.

### Acceptance tests before implementing

| Scenario | Expected v2 behavior |
|---|---|
| Valid meaningful gain within budget and guardrails | KEEP, final; later checks unchanged |
| Valid negative condition met | DROP, final |
| Ceilinged baseline plus expensive tool in efficacy test | INVALID trial; no efficacy DROP; bounded follow-up or PARK |
| Huge apparent win but required evidence missing / incomparable arms | INVALID, never KEEP |
| Rare-event tool: zero catches, but only 19 of 20 required eligible exposure units completed (one blocked before the intervention could act) | Below frozen minimum; report 19 completed of 20 assigned, bounded follow-up if permitted or PARK, never efficacy DROP solely for zero catches |
| Non-use in efficacy test vs valid predeclared non-adoption criterion | INVALID efficacy trial vs DROP for adoption, respectively |
| No evidence before deadline or hours/money exhausted | PARK, no further spending; late win cannot KEEP |
| First valid result between bars, eligible follow-up valid and winning | KEEP; first trial and extension receipt preserved |
| Follow-up inconclusive or invalid | PARK; no third trial/extension |
| Follow-up valid and meets negative bar | DROP; no third trial/extension |
| Edited threshold, corrupted state or missing required hash | error, no decision |
| Terminal result then a later result or request to extend | refusal; reopening only with distinct owner-approved linked contract |
| Existing v1 state | original decision semantics unchanged; no implicit migration |

**Owner decision:** approve implementation of this contract, without retroactively reclassifying previous experiments. Keep v2 small enough that Killswitch itself can be evaluated under a frozen Killswitch contract.
