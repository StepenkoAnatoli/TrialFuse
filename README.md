![An hourglass wired to an open switch](assets/trialfuse.webp)

# TrialFuse

Decide early whether a project is worth continuing. Freeze the experiment and budget on day one. **Validity-first v2** separates an invalid test from a failed idea, while still stopping unproven spending. Legacy v1 contracts retain their original semantics.

Existing projects should rename their contract file to `trialfuse.json` in the same directory before running TrialFuse. Keep its contents unchanged.

## Why

Set kill criteria before you build. Tiny gains plus high overhead can justify dropping the idea under a frozen negative bar. A project that drags on for weeks before being dropped has already spent the budget the rule was meant to save.

TrialFuse is intended for substantial, bounded experiments where a mistaken decision could consume meaningful time or money: for example, whether to continue developing a tool after a representative paired test. For a small, reversible task, use a simple checklist and stop condition instead.

## Install and use

Requires Node.js 20 or newer. The published package is [trialfuse on npm](https://www.npmjs.com/package/trialfuse).

```sh
# Latest published release
npm install -g trialfuse
trialfuse help

# To use the current repository version, including the newer field-use fixes:
npm install -g github:StepenkoAnatoli/TrialFuse
trialfuse init --version 2
```

Run from the project directory. The CLI creates a local `trialfuse.json`; no API key, AI, or hosted service is required. Published version 0.2.1 includes the minute-input and interactive-init improvements described below. The current repository version includes additional field-use fixes, including the per-attempt time guard; those are not yet a new npm release. If you are using 0.2.0, update with `npm install -g trialfuse@0.2.1`.

## What real use taught us

Six sets of 50 bugs exercised the CLI on Blood compiler, library and application issues. Each set used its own scoring rules.

| Trial set | KEEP | DROP | PARK | Still open (v1) |
|---|---:|---:|---:|---:|
| [First 50](docs/field-trial-blood-50.md) | 37 | 9 | 4 | 0 |
| [Separately scored 50](docs/field-trial-blood-scored.md) | 27 | 2 | 19 | 2 |
| [0.2.1 follow-up 50](docs/field-trial-blood-021.md) | 22 | 19 | 9 | 0 |
| [Updated PR #9 follow-up 50](docs/field-trial-blood-pr9.md) | 28 | 17 | 5 | 0 |
| [PR #9 paired inputs](https://github.com/StepenkoAnatoli/TrialFuse/blob/main/field/blood-low/README.md) | 14 | 35 | 1 | 0 |
| [Scored twice, 41 contracts](docs/field-trial-blood-second-fifty.md) | 23 | 2 | 16 | 0 |

A KEEP authorizes only the next scoped review. In the [paired-input study](https://github.com/StepenkoAnatoli/TrialFuse/blob/main/field/blood-low/RESULTS.md), an unsupported option earned KEEP while two consistently wrong outputs earned DROP. Two separate scorers of the same ten findings agreed on [only five decisions](docs/field-trial-blood-second-fifty.md): treat one score near a bar as unsettled. Choose a metric that captures the decision you actually face. Check the reference version and inspect the raw output before relying on a score. For a practical example of stronger evidence criteria, see the [bounded contribution trial](docs/contribution-trial-template.md).

A [controlled six-session pilot](docs/field-pilot-checklist.md) compared three paired proposals using a manual checklist (A) or TrialFuse (C). All three pairs reached the same spending decision; total measured time was 131 seconds for A versus 139.367 seconds for C. For the ceilinged third case, C recorded PARK (baseline at the ceiling, so efficacy was not established) while A recorded DROP; both stopped spending. These controlled cases demonstrate no advantage over the checklist, not that the tools are equivalent in general. They do not warrant expanding the feature set.

## Validity-first v2 quickstart (recommended for new projects)

Use Node.js 20+ from a clone (Node 20.0.0 and current LTS are the CI matrix targets on Linux, macOS and Windows). The numbers are examples; choose meaningful thresholds and a cheap, representative test for your own hypothesis. Explicit `--version 2` opts into the new contract. With a terminal, `node bin/trialfuse.js init --version 2` prompts for required fields.

```sh
node bin/trialfuse.js init --version 2 \
  --project Demo \
  --scope "Developers reviewing repeated evidence handoffs" \
  --question "Does the checker improve supported decisions?" \
  --proof "Gain >= 15 points at <= 1.5x time" \
  --test "Matched representative handoff tasks" \
  --baseline-method "Normal citations without the checker" \
  --metric points --direction higher --min-score 0 --max-score 100 \
  --min-gain 15 --too-small 5 --max-overhead 1.5 --drop-mode both \
  --aggregation "One paired round; 100-point scale; seconds; count missing runs" \
  --require-cost no --require-evidence yes \
  --validity-checks "Comparable arms, working controls, enough headroom" \
  --opportunity "One representative completed handoff" --min-exposure 10 \
  --max-hours 2 --max-usd 0 \
  --max-extend-hours 1 --max-extend-usd 0 --max-extend-days 0 \
  --follow-up "Resolve the named evidence uncertainty only" \
  --drop-if "Independently documented unacceptable operational harm" \
  --reopen-when "Real new evidence or a materially different use case" \
  --next-investment "One additional hour and $0"

# Illustrative local files; in an actual run retain real evidence, not invented logs.
# calibration.txt and trial.txt must exist before these commands.
node bin/trialfuse.js log 30m --note "Calibration and paired test"
node bin/trialfuse.js calibrate --status pass --note "Controls and representativeness checked" --evidence calibration.txt
node bin/trialfuse.js result --baseline 70 --with-it 88 --baseline-time 10 --with-it-time 12 \
  --used yes --validity valid --validity-reason "Frozen checks met" \
  --assigned 10 --completed 10 --evidence trial.txt --note "Matched results" --salvage "Retain the reference checker"
node bin/trialfuse.js check
node bin/trialfuse.js receipt
```

All flags use the documented kebab-case names. Unknown, duplicate, misplaced or valueless flags and unexpected positional arguments return exit 4 without applying the command. Use `--flag=value` if a text value begins with a hyphen. Run `trialfuse help` for available options.

### V2 rules

| Check action | Exit | Meaning |
|---|---:|---|
| KEEP | 0 | Valid, timely proof meets the frozen benefit and guardrails. Stop this contract; explicitly approve the next bounded one. |
| DROP | 1 | Valid negative evidence meets the negative bar, or independently verified hard-stop evidence is explicitly attested. Stop the scoped investment. |
| TESTING | 2 | No scored or invalid attempt yet; budget remains. Calibrate before efficacy scoring. |
| INCONCLUSIVE | 3 | A predeclared bounded follow-up is available or approved. No spending on it until `extend`. |
| error | 4 | Malformed input, state, or forbidden operation; no verdict. |
| PARK | 5 | Budget/eligible follow-up exhausted without decisive proof, or owner chooses to stop. Equally terminal for spending, but not proof the idea failed. |

A result reports **VALID** or **INVALID** with a reason, separately from the check action. Valid evidence between the two bars is inconclusive. Scores cannot KEEP or efficacy-DROP if the baseline has insufficient headroom, eligible completed exposure is below the frozen minimum, the tool was not used, calibration is absent/invalid, requested/required evidence is unavailable, or the owner explicitly records invalidity.

- Freeze the negative bar with `--drop-mode both|gain|overhead|either` (default `both` preserves the original small-gain AND excessive-overhead bar). For example, a rare-event checker may need a gain-only rule; once adequate eligible exposure is established, zero benefit can meet that rule even at low overhead. Gain-only/either require non-overlapping thresholds. KEEP always requires meaningful gain and all guardrails.
- Calibration is a manual attestation against the frozen validity requirements; pass once for each attempt. If the contract requires evidence, `calibrate --status pass` without `--evidence` is refused and uses up nothing. `calibrate --status fail --note ...` consumes a bounded attempt without a score. Invalid measurement can also be recorded via `result invalid --validity-reason TEXT --assigned N --completed N --note TEXT`; no fabricated scores are needed.
- For each scored attempt `result --validity valid|invalid --validity-reason TEXT --assigned N --completed N` records the actual denominators, including blocked attempts. If evidence is supplied it must be a readable regular local file; an empty file, a directory, a FIFO, a device, the active contract and its lock are refused. A `valid` result without its calibration, with a changed calibration file, or without required evidence is refused and records nothing. A zero-catch test below the minimum exposure cannot justify efficacy DROP.
- `result fail --validity valid --validity-reason TEXT --assigned N --completed N --evidence FILE --note TEXT` is a manual **hard-stop attestation** against the frozen `--drop-if`. It requires a retained file, not calibration or ordinary efficacy exposure. The CLI cannot judge whether the file actually proves the claim; the owner must verify it independently.
- `extend --eligible yes --reason TEXT [--hours N] [--usd N] [--days N | --deadline DATE]` requires attesting the frozen follow-up condition; exactly one is possible. No extra budget is necessary if the existing allowance suffices. The first trial's reason/classification is preserved. A failed or invalid follow-up with no decisive negative evidence becomes PARK. `--follow-up none` disallows it. New caps may not be introduced during extension.
- Spending is manually logged, not intercepted; a log records actual spend even when it exceeds a limit. Log actual time and incurred expenses **before** `result` or a failed calibration that consumes an attempt: each requires a positive increment of logged time since the previous attempt (a cost-only log is not time). A passing calibration does not consume an attempt and may precede the log. A decisive result closes the contract at once and later time is refused. The sole exception is an independently attested, verified hard stop after an unresolved first attempt without an extension: logging is blocked there and the hard stop can only DROP. `result` prints the decision and cumulative spend it counted; check that it includes all actual time and expenses for this attempt. This is a minimum accounting guard, not proof that logging is complete. `log 30` means 30 hours; if a bare number breaks the limit, it has to be written `30m` or `30h`. At a positive cap, `check` without proof may PARK; record already-completed timely proof before closing the contract. A $0 money cap allows free work within the time/deadline cap. V2 deadlines are inclusive UTC dates so a timezone change cannot move the recorded decision boundary. No late winning result can KEEP. A late finding may be noted using `audit`.
- Optional frozen absolute guardrails `--max-trial-time N` (same unit as paired time) and `--max-trial-usd N` supplement ratios for positive baselines; for a zero baseline they replace the undefined ratio for that measure. Absolute USD requires a cost pair.
- `park --reason TEXT` declines further investment without inventing a failed experiment. `receipt` exports the contract, budget, spend, evidence hashes, trial validity, decision, salvage notes and next action as read-only local JSON. It never closes the contract: if no terminal decision has been recorded, `actionIsPreview: true` means the computed action is a preview. Use `check` to deliberately finalize a computed terminal action after recording any admissible completed proof. `audit --note TEXT [--evidence FILE]` adds a post-decision note without rewriting the original; changed/deleted evidence is warned about. Suspend reliance on a result until independently resolved. A historical KEEP still remains KEEP, but `receipt.next` directs you to resolve evidence warnings before beginning its next investment. For known incurred expenses before closure, `log 0m --usd 0.11` records a cost without inventing time. At an exact budget cap before the v2 decision is persisted, log already-incurred charges even if they exceed the cap; stop new work, and an over-budget result cannot KEEP. If an unusually large actual aggregate cannot be represented exactly, do not omit the charge and record a win: PARK and reconcile the amount in a documented audit/external ledger. Receipt spend is the manually recorded decision-time total, not an invoice: document charges discovered after closure in an audit note or reconcile them outside TrialFuse. Do not publish receipts containing private paths or notes.
- Reopening requires a separate directory and explicit new contract: run v2 init there with `--previous ../old/trialfuse.json --reopen-reason "material new evidence"` and the complete new criteria/budget. The prior contract must have a recorded terminal decision. Its identity, verdict, reason and aggregate spend are linked without editing it. The tool cannot authenticate the human owner or establish that the reason is genuinely new.
- The CLI remains local, deterministic, and dependency-free. There is no service, AI, automated scoring, external authorization, repo manipulation, or automatic restart. The human owns calibration quality, manual truth claims and opportunity selection. Hashes check bytes relative to the stored receipt, not scientific validity or tamper-proof history.

See the [approved design](docs/validity-first-decision.md), [implementation decisions](docs/DECISIONS.md), [first eight real-use trials](docs/field-trial-blood-2026-12-30.md), [50-trial follow-up](docs/field-trial-blood-50.md), and [separately scored trials](docs/field-trial-blood-scored.md).

### Avoid easy KEEP decisions

For contributions to existing issues, decide what *materially new, useful evidence* would justify the next investment before testing. A repeat of an already established fact is not automatically a win. Use the [worked bounded contribution trial](docs/contribution-trial-template.md) for a binary novelty rubric, passing controls, and separate KEEP/DROP/PARK examples. The owner judges novelty; no new scoring machinery is required.

When using `--evidence`, the hash covers only the selected file, not files or URLs mentioned in its text. Include actual relevant output in one evidence file, hash a retained archive, or independently verify each referenced file against a manifest. A verified hash does not establish that a claim is true.

### Recording evidence and limits on this branch

Keep evidence separate from the active contract and lock. Use the exact filename, including any leading spaces. V2 dates a result after verifying its evidence and calibration, so finish verification before the UTC deadline. Enter budgets like `20m` and log once for each measured interval. Retain exact seconds separately when a trial lasts less than a minute. Exposure and extension days must be whole numbers. Use `log 0m --usd 0.11` for a separate positive charge. If you have reached the v2 cap, stop new work and log outstanding expenses before closing the decision. If a total cannot be stored exactly, park the trial and reconcile it separately. Check the receipt if a process stops before acknowledging a write, since retrying an already saved log can count it twice.

### Contracts in git

Commit after `init`, `result` and `check`: checking out an older version of `trialfuse.json` reopens a closed contract, and only the history shows it. Let one person at a time change a contract, because two branches that both log or score can merge cleanly into a file that is refused. Add `* -text` to a `.gitattributes` in the evidence folder, so that git doesn't change line endings and with them the hashes.

In scripts, read the verdict word as well as the exit code: a failed `npx` also exits 1, and `--help` exits 0.

### What init and a borderline KEEP tell you

`init` ends with what the frozen numbers will do: the gain KEEP and DROP each take, what happens in between, the overhead limit, and the highest (or lowest) baseline score that still leaves room for a KEEP. Read it before you spend anything. A v1 contract whose minimum gain doesn't fit the score range is still written, with a warning that KEEP can't be reached; v2 refuses it.

When a KEEP has exactly the minimum gain, `result` and `check` add a line that starts with `Borderline:`. It asks for a second scorer and changes nothing else: the verdict, exit code, saved file and receipt stay as they are. With a yes/no score and a minimum gain of 1, every KEEP is borderline, because one step is the whole scale. No such line doesn't mean that the score is settled: only an exact match is marked.

### Reading exact guardrails

`check` displays time and cost comparisons separately using the exact measured operands and frozen limits, including zero-baseline and absolute-cap cases. The receipt retains the original stored reasons and also provides a derived `display` object for presentation. Previously recorded reasons may contain rounded ratios; they remain untouched and verified for historical compatibility. The displayed comparisons do not alter any verdict.

## Legacy v1 quickstart

The numbers below are example settings, not universal defaults. `init` asks for your own bars.

```sh
npx --yes github:StepenkoAnatoli/TrialFuse init \
  --project Demo \
  --question "Does the tool beat baseline by 15 points at <=1.5x overhead?" \
  --proof "Gain of at least 15 points with overhead at most 1.5x" \
  --test "Run the cheap paired check" \
  --metric points \
  --direction higher \
  --min-gain 15 \
  --too-small 5 \
  --max-overhead 1.5 \
  --aggregation "single paired trial; times in seconds" \
  --require-cost no \
  --max-score 100 \
  --deadline "$(node -e "const d=new Date(); d.setDate(d.getDate()+14); console.log(d.toISOString().slice(0,10))")" \
  --max-hours 16 \
  --max-usd 5 \
  --max-extend-hours 4 \
  --max-extend-usd 10 \
  --max-extend-days 7 \
  --drop-if "The cheap test misses the drop line"

npx --yes github:StepenkoAnatoli/TrialFuse log 2 --usd 1 --note "cheap test"
npx --yes github:StepenkoAnatoli/TrialFuse result \
  --baseline 70 --with-it 88 \
  --baseline-time 10 --with-it-time 12 \
  --used yes --note "paired cheap test"
npx --yes github:StepenkoAnatoli/TrialFuse check
```

From a clone:

```sh
DEADLINE=$(node -e "const d=new Date(); d.setDate(d.getDate()+14); console.log(d.toISOString().slice(0,10))")
node bin/trialfuse.js init \
  --project Demo \
  --question "Does the tool beat baseline by 15 points at <=1.5x overhead?" \
  --proof "Gain of at least 15 points with overhead at most 1.5x" \
  --test "Run the cheap paired check" \
  --metric points \
  --direction higher \
  --min-gain 15 \
  --too-small 5 \
  --max-overhead 1.5 \
  --aggregation "single paired trial; times in seconds" \
  --require-cost no \
  --max-score 100 \
  --deadline "$DEADLINE" \
  --max-hours 16 \
  --max-usd 5 \
  --max-extend-hours 4 \
  --max-extend-usd 10 \
  --max-extend-days 7 \
  --drop-if "The cheap test misses the drop line"
node bin/trialfuse.js log 2 --usd 1 --note "cheap test"
node bin/trialfuse.js result --baseline 70 --with-it 88 --baseline-time 10 --with-it-time 12 --used yes --note "paired cheap test"
node bin/trialfuse.js check
```

`check` prints the original question, a verdict, the reason, budget used, and how far the budget grew from the original. Exit codes: `0` KEEP, `1` DROP, `2` TESTING, `3` INCONCLUSIVE, `4` error.

`trialfuse init` with no flags asks the same questions interactively. An answer that can't be used is asked again on the spot.

## Legacy v1 state machine

- `TESTING`: no counted result yet, and spend/deadline have not gone past the frozen budget.
- `INCONCLUSIVE`: the first completed trial is between KEEP and DROP, or the tool was not used. One follow-up is allowed, and only after `extend`.
- `KEEP`: timely proof. Gain meets the minimum, overhead is within the max, the tool was used, any supplied evidence still matches, and spend was not already over the cap. KEEP is final.
- `DROP`: drop condition, too-small gain with overhead over the max, failed follow-up, second unused trial, or budget/deadline exceeded without timely proof. DROP is final.

A KEEP or DROP reached in time stays that verdict when checked later.

## What stays manual in v1

- You decide whether the written drop-if condition happened, then record `result fail`.
- You log hours and money yourself. On the repository version, each new result (including a follow-up) requires additional logged time; record all actual time and incurred expenses before deciding. Historical records remain readable.
- You choose whether to attach an evidence file. If you do, a changed or missing file cannot prove KEEP, unless `check` has already saved it; then the decision stays, with a warning.
- A local SHA-256 detects later edits to the frozen contract. It is not a tamper-proof commitment: someone who can rewrite the file can also rewrite the hash.
- v1 re-derives the saved verdict on every `check`, but not the saved reason text: an edited reason is printed as it stands. v2 refuses it.
- Commands publish lock metadata atomically. Where hard links don't exist (some synced folders, FAT drives), the contract is still published in one step, by a rename under the lock. The lock itself is then an exclusive create, so a crash in the middle of that write can leave an empty `trialfuse.json.lock` to delete by hand. The lock records a process ID, so use a shared folder from one machine at a time. Use the same CLI version for concurrent commands in the same directory. A lock is recovered only when its PID is confirmed dead; stale-lock removal is serialized so another process cannot remove the replacement lock. A live or permission-denied PID is never stolen, even if the lock is old. A process in another container cannot be seen. An empty or unreadable lock is left alone. If recovery itself is interrupted, `trialfuse.json.lock.recover` may remain; it does not prevent ordinary acquisition, but it blocks another automatic recovery. Only after all TrialFuse invocations in that directory have stopped, inspect and remove any leftover lock or recovery guard manually.

## Legacy v1 commands

- `init` writes `trialfuse.json` and stores a SHA-256 of the frozen contract, including the aggregation receipt and the maximum follow-up extension.
- `log <hours> [--usd N] [--note ...]` appends spend. Write hours as a decimal (`0.5`) or as hours and minutes (`7m`, `2h`, `1h30m`); the hour limits at `init` and `extend` take the same forms. Decimal hours must convert exactly to whole minutes and money to whole cents; use `log 0m --usd N` for a positive separate expense; extra precision such as `$1.005` is rejected.
- `result` records baseline vs with-it scores, a complete time pair, optional cost pair, whether the thing was actually used, the frozen aggregation receipt, and an optional evidence file hash. `result fail` records the drop condition. A second completed trial that does not KEEP is DROP.
- `check` computes gain and overhead from the frozen contract, then prints the verdict.
- `extend --reason ...` is allowed only after the first INCONCLUSIVE result. It freezes that first trial's classification, so later evidence changes cannot turn it into KEEP. It may raise time or money only up to the amounts frozen at init. One extension.

KEEP needs gain at least the minimum **and** overhead at most the max. Scores, gains, times, and overhead ratios are compared as exact decimals with at most 6 places; extra precision is rejected. Scores must sit inside the metric range. `--direction lower` means a smaller number is better.

## Lessons from Fetchproof

These rules come from the [Fetchproof keep/drop benchmark](https://github.com/StepenkoAnatoli/Fetchproof/pull/457):

- Freeze a hash of the criteria. Hard round v5 preregistered the keep/drop rule before scoring; later edits must not rewrite the verdict.
- Compare baseline vs with-it, including overhead. The last round gained only +3.75 points at about 1.4–1.6x time. Freeze a written aggregation receipt for how those external time and cost numbers were produced.
- Allow INCONCLUSIVE, then one finite follow-up. A close result is not a win, and a second inconclusive round is a drop.
- Cap budget extensions. The earlier run raised the money cap from $5 to $15 mid-project.
- Treat a ceilinged baseline, unused tooling, and changed evidence as non-proof. Early rounds scored 100% vs 100%, a cheap model used the tool in 0/6 runs, and published files were SHA-256 hashed.

## License

PolyForm Shield License 1.0.0. See [LICENSE](LICENSE).
