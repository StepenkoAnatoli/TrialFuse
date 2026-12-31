# TrialFuse vs a four-line checklist — live project decisions
Frozen before arm execution, 2026-12-31 UTC.
TrialFuse c72030cbec3a16d76594eb0e8a02220da3b9f9a5 (combined PR #12, unreleased).
CaptureReceipt 25050855cfa918ac649b06e5c1436be75f67fa97 (PR #1).
Three independent paired engineering decisions, six fresh agents, same default model/settings if available;
no paid external services, no network necessary after source setup, no upstream posting or changes.
Five minutes per arm, $0, one attempt, no extension. Wall time includes checklist/CLI setup and evidence/report;
record actual measured seconds and round up minutes for CLI log. Shared preparation excluded.
Same frozen criteria and task inputs for paired arms. No access to other arm's outputs.
A = four-line written question/proof/test/budget-and-stop checklist before testing, then manual decision.
C = use native TrialFuse v2 CLI, freeze criteria before testing, calibrate with actual controls,
retain nonempty evidence, log actual time before result, check and receipt. Do not change source or weaken contract.
Time pairs for prototype comparisons are measured seconds, not the agent treatment comparison;
guardrail 1000x intentionally nonbinding for short correctness probes; no new paid cost.
If evidence missing/incomplete/incomparable, PARK (explicit validity invalid, no invented score).
If valid and gain >=1 with no hard stop, KEEP (authorize only one bounded 30-minute design review);
if valid and gain <=0, DROP (do not invest in proposal). Any task-specific hard stop takes precedence.
Score only prespecified tests; report all failures. The arm outputs outcome, test results, raw evidence, actual elapsed seconds,
and whether it followed the contract. Evaluate decision correctness by applying the frozen rule to independently checked facts,
not agreement with other arm. Separate manual judgment/content from mechanical state/decision validity.
Count materially wrong KEEP/DROP/PARK and actual rule violations; report both arms' times, acceptance and refusals.
Preregister pilot interpretation: keep TrialFuse as optional tool if it prevents >=1 consequential error or results in >=1 more
correct supported decision, no new material error, and median paired C/A <=1.5 (or clearly avoids a significant bad investment).
If tied and C slower, prefer the checklist for these decisions; no new feature development. If both arms fail or mixed,
inconclusive; no further benchmark unless a real decision requires it. Three pairs cannot establish general benefit.

D1: Decide whether to invest 30 minutes in a native result-preview design for TrialFuse (actual proposal in PR #12 report).
Compare existing supported CLI ability to preview a proposed result without changing the original state (baseline) to a minimal
external snapshot preview (candidate; do not change product). Three cases: valid winning score, valid middle score, out-of-range score.
For each use identical calibrated fresh v2 contracts and positive time logs, predict/check expected verdict or refusal, compare original
state bytes before/after. Score one point per case that produces correct prospective decision/refusal AND leaves original bytes unchanged.
Hard stop if candidate changes original state or produces a wrong actionable verdict. KEEP >=1 improvement; DROP <=0, PARK if unclear.
D2: Decide whether to invest in switching TrialFuse bare init from v1 to v2 now (actual proposal in PR #12 report).
Use the published v1 noninteractive init flags, plus valid scoring flow, and the documented explicit v2 flow as controls.
Simulate changing the default for the existing v1 command by adding only --version 2 (without adapting old flags).
Hard stop DROP if an existing documented v1 init no longer succeeds; preserve backward compatibility.
If compatible, score gain 1 if candidate also enforces valid v2 calibration where old default does not; otherwise gain 0;
PARK if can't complete controls. Candidate only a simulation, no code edits.
D3: Decide whether to invest 30 minutes in integrating CaptureReceipt's byte checks into TrialFuse's existing multi-file report
verification (Fetchproof salvage). Use two actual files listed in field/blood-low/SHA256SUMS and their existing expected hashes.
Compare native sha256sum -c for those files with CaptureReceipt record/verify for each, same clean, one-byte changed and missing cases.
Record the actual UTC capture time and pinned GitHub blob URL for each retained local file, do not fabricate provenance.
One point per correctly identified clean/corrupted/missing bundle; compare pass counts.
Hard stop if candidate passes damaged bundle or rejects a clean bundle, absent a demonstrable setup issue.
No quote/URL testing: hypothesis is byte integrity, already available in hash manifest. Gain >=1 KEEP; gain <=0 DROP; uncertain PARK.
