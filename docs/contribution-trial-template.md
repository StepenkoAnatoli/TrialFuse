# A bounded contribution trial: evidence worth reporting

Use this when deciding whether to invest a little more time in an existing issue.
This is **not** a test of TrialFuse's effectiveness, a security audit, or permission
to post upstream. It applies the lesson from the [50-trial case study](field-trial-blood-50.md):
reproducing a known issue is often easy; contributing something genuinely useful is harder.

## Freeze the bar before the experiment

Read the current issue, comments, documentation and release status first. If the
existing evidence already answers the maintainer's question, skip the trial.
Otherwise, identify one unmet, specific need (e.g. a minimal failing input with
a passing control when the existing report has no reproducer). Do not count
another confirmation of the same fact unless an independently useful missing
environment or version was identified before running.

Use a binary rubric for this narrow question:

- **0:** the missing evidence is still absent, or the new work merely repeats what
  the issue or another open issue already establishes. (That a behavior is documented
  or already fixed is news if the issue doesn't say so.)
- **1:** the predeclared missing evidence is established on the pinned release,
  with the expected passing control, two agreeing reproductions and an explicit
  comparison against the issue's existing evidence. It is useful to a maintainer
  in a way the existing report is not.
- **INVALID:** the control did not work, the expected behavior is uncertain,
  the issue/release changed materially, or the evidence cannot be verified.
  Do not score these as 0.

Keep **validity** separate from the predicted outcome. Check the compiler/toolchain,
fixture syntax, command qualification and measurement/parser against known passing
and failing controls before exposing the candidate. A candidate contrary to the
hypothesis is not automatically invalid when the controls work; score what the
frozen rubric actually says. A bad or ambiguous measurement/control is INVALID,
not a reason to change the bar or quietly restart the same contract.

An independent reader should check that the claimed novelty satisfies the rubric.
TrialFuse checks numeric thresholds, evidence bytes and recorded attestations;
it cannot decide whether a contribution is novel or worthwhile.

## Example contract (12 minutes, no spending or extension)

The following assumes a fresh directory and a locally available `trialfuse` CLI.
Replace the example's identified need, release and controls with your actual
findings before running init (including the capitalized placeholders). Use exact
minute input with the current CLI (`12m`, `log 1m`). Version 0.2.1 and later support minute suffixes;
version 0.2.0 requires the older decimal-hour equivalents (`0.2` hours and whole compatible increments).

```sh
trialfuse init --version 2 \
  --project "Issue evidence" \
  --scope "Issue ISSUE_ID at exact RELEASE_SHA; minimal reproducer only" \
  --question "Can we provide the missing minimal reproducer?" \
  --proof "New minimal reproducer absent from the cited issue snapshot; aids maintainer diagnosis" \
  --test "Reduce input, run a passing control, repeat the failing case twice" \
  --baseline-method "ISSUE_URL and COMMENT_SNAPSHOT (checked DATE); existing evidence lacks minimal reproducer" \
  --metric "material evidence" --direction higher --min-score 0 --max-score 1 \
  --min-gain 1 --too-small 0 --drop-mode gain --max-overhead 1000 \
  --max-trial-time 300 --require-cost no --require-evidence yes \
  --aggregation "0=no material new reproducer; 1=new useful missing reproducer with passing control and two repeats; baseline review vs investigation elapsed seconds" \
  --validity-checks "Exact RELEASE_SHA, CONTROL_EXPECTATION, two agreeing repeats, documented expected behavior, independent novelty review" \
  --opportunity "One eligible issue with a verified missing reproducer" --min-exposure 1 \
  --max-hours 12m --max-usd 0 \
  --max-extend-hours 0 --max-extend-usd 0 --max-extend-days 0 \
  --follow-up none --drop-if "Verified unacceptable operational harm" \
  --reopen-when "A maintainer requests distinct evidence or a new release changes behavior" \
  --next-investment "Owner reviews one proposed contribution; no automatic posting"
```

The absolute time guardrail is illustrative; choose a meaningful bound before the
test. The ratio is deliberately out of the way: with `--max-overhead 4`, a proven
finding was parked because its issue took only 14 seconds to read. A yes/no score
with `--drop-mode gain` leaves the time to `--max-trial-time`. Record actual baseline review and investigation times in the same
unit, including failed attempts. Log actual total time spent (including setup,
review and controls) rather than just subprocess time. Round once to the CLI's
supported minute resolution and retain measured seconds separately.

## Score it so that the score holds

In the [third field trial](field-trial-blood-second-fifty.md) two scorers with the same
scale and evidence disagreed on five of ten decisions. Before the test, freeze in
`--aggregation` who scores and which score counts, for example: "two scorers who don't
see the bars; both must give 1, otherwise 0". Then:

- Give the scorers the finding and its raw output, not the bars or the finder's opinion.
- Let them first score one finding known to be good and one known to be empty. If either
  lands on the wrong side, that is `calibrate --status fail`.
- Keep every score in the evidence file, also the one that didn't count.

## Retain evidence and record the outcome

Create `calibration.txt` with the actual pinned version, command, input, output
and passing control. Create `trial.txt` with the actual baseline issue/comment
references, current documentation, commands, inputs, complete relevant outputs
and exit statuses from both repetitions, elapsed times, and the reviewer's
assessment of what is materially new. Save the complete rubric in the frozen
criteria, not just a pointer to editable notes. Record the files only after their contents
are complete.

A **single file's SHA-256 does not verify other files it names**. A summary
containing a path to `raw.log` can remain unchanged while `raw.log` changes.
Either include the actual relevant outputs in the evidence file (as above), or
archive the files together in one retained artifact and pass that artifact as
`--evidence`. If using a manifest of member hashes instead, explicitly verify
each member against the manifest yourself before relying on the decision.
TrialFuse does not recursively check the references or prove the claims. If a control is genuinely repairable, and an explicitly frozen repair-only follow-up is eligible, record the invalidity first and use the remaining allowance via `extend --eligible yes --reason "..."`; do not relax the validity criterion, increase the budget without a frozen allowance, or invent a new equivalent trial. Two actual examples are in the [PR #9 follow-up report](field-trial-blood-pr9.md).
Do not publish local paths, secrets or private data.

The next commands illustrate a completed **valid winning** trial, with invented
numbers solely to show the CLI syntax. Use your actual measured amounts and
reviewed score instead.

```sh
trialfuse log 6m --note "Six minutes spent across review, control and investigation"
trialfuse calibrate --status pass --note "Frozen controls checked" --evidence calibration.txt
trialfuse result --baseline 0 --with-it 1 --baseline-time 60 --with-it-time 180 \
  --used yes --validity valid --validity-reason "All frozen checks and novelty review met" \
  --assigned 1 --completed 1 --evidence trial.txt --note "New evidence established"
trialfuse check
trialfuse receipt
```

For the **valid repeat-only** case, record `--with-it 0` with the real measured
time and a reason explaining why the new evidence fails the rubric. The frozen
gain-only negative bar gives DROP even if the test was fast. For a **failed
control**, record `calibrate --status fail --note "..."` (or use
`result invalid --validity-reason "..." --assigned 1 --completed 0 --note "..."`
after calibration if validity fails later), then check: without a follow-up,
the outcome is PARK. Do not edit the criteria, fabricate a score, or start an
equivalent new contract merely to get KEEP.

A KEEP here authorizes only the next scoped human review. It means neither a new
bug nor a fix nor permission to send a comment. Preserve the evidence for
DROP/PARK too, then stop spending on this scoped question.
