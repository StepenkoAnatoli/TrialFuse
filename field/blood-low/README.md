# Fifty Blood investigations on TrialFuse PR #9

**Recommendation.** Fix the recording defects, then pause feature development. Use the CLI for decisions worth the cost of defining a good comparison. The strongest reason to use it here was being able to audit the frozen question after seeing a misleading result. A spreadsheet or a short script might serve equally well. This study did not compare those alternatives.

[All 50 observations and raw records](RESULTS.md) · [Issue snapshots and comment fingerprints](issues.json) · [Frozen probe definitions](cases.py) · [Verification](verify.py)

## What ran

On 2026-12-31 the CLI was [PR #9 at 20b5bdd1c0e383e300218a6f22705880ac3064ab](https://github.com/StepenkoAnatoli/TrialFuse/commit/20b5bdd1c0e383e300218a6f22705880ac3064ab). [All six CI jobs passed](https://github.com/StepenkoAnatoli/TrialFuse/actions/runs/52885061499) on Ubuntu, macOS and Windows across Node 20.0.0 and LTS. Local baseline passed 115/115 on Node 24.24.0. The version string still says 0.2.1. We ran that commit directly from source throughout the field study, before changing the CLI.

We selected 39 open and 11 closed issues by tool and feasibility, all numbered at most 11523. We excluded numbers in the first eight, first 50, separately scored 50 and 0.2.1 field reports. The snapshot index records URLs, update times and hashes of issue bodies and comment texts returned by GitHub. Three of the first eight trials had no linked issue number. We avoided those topics too. The sample favors short, deterministic CLI comparisons. Closed issues are regression checks. No payments, issue comments, upstream changes, extensions or replacement trials.

| Blood app | KEEP | DROP | PARK |
|---|---:|---:|---:|
| bsqlite | 6 | 14 | 0 |
| bsed | 2 | 9 | 0 |
| bjq | 3 | 6 | 1 |
| bdiff | 1 | 4 | 0 |
| bgrep | 2 | 2 | 0 |
| **Total** | **14** | **35** | **1** |

Each new directory received a fresh v2 contract before any case commands ran. Its criteria bind the issue, proposed change, complete input plan and runner by digest. For each app and reference we ran one matching positive control, one rejection control and two repetitions apiece of A and B in separate temporary directories. That is 600 subprocesses. A was an issue-specific example or reduction, B a related variant. Some comparisons deliberately test a narrower case than the full report. We recorded calibration after running the pair and retained all output. A failing control would invalidate the comparison. All control pairs passed the mechanical checks.

The question was whether reference agreement changed across the two inputs. Agreement meant equal exit status and stdout, except for the malformed JSON diagnostic category on 10696 and JSON match line numbers/text on 2758. A repeatable change earned one point for a regression pair to review. No change earned zero. An invalid measurement stayed unscored. The automated scorer requires a successful reference run except for two expected error cases. It does not prove that the comparator is correct or the observation is new. We varied the encoding between benefit and missing benefit, with a minimum gain of one, negative bar zero and gain or either DROP mode. In all 50 cases the outcome matched the frozen rule. No natural wrong TrialFuse classification was demonstrated.

## Where the frozen question misled us

- **Potential false rejection.** [11493](records/11493.json) earned DROP because GNU diff 3.10 and bdiff agreed on both outputs. A separate Git 2.56.1 application check rejected both one-line context patches at the second hunk and accepted both two-line context patches. That makes the first output useful regression evidence even though it matches GNU. Our initial application setup lacked the target b. The [supplemental log](follow.json) includes that setup error and the corrected control with the original bytes at b. [11492](records/11492.json) also earned DROP. Replacing first with limit still consumed the remainder, which narrows the investigation.
- **Weak KEEP.** [11450](records/11450.json) passed only because bdiff rejected the custom tab-stop option. Default agreement on eight spaces does not establish correct display alignment. A better future control would check option support and rendered columns. We would decline further investment on this pair alone.
- **Bad denominator or reference.** [2538](records/2538.json) preserved a real seven-field mktime discrepancy, but jq rejected the null-field variant. The frozen protocol correctly parked it. [2758](records/2758.json) earned KEEP against ripgrep 15.2.0. The [post hoc run](follow.json) against the issue's 16.0.0 reversed which input matched. Blood emitted one combined record for the star pattern and two for plus. Version 16 emitted two for each, version 15 one for each. Record the target version before attributing a regression.
- **Timing friction.** 300 TrialFuse calls occupied 35.086 s against 1.967 s in probe processes. Summed serial case intervals through receipt were 37.405 s. The measured interval used for decisions ran from initialization through scoring, including controls and both repeats, totaling 7.689 s. The remaining commands recorded or exported the result. These times exclude shared issue research, build and harness preparation, later review and verification. They measure elapsed process time on one host, not labor or causal overhead. A no-run baseline costs 0 seconds and $0. Each contract used the frozen 30 s and $0 absolute limits, $0 logged and a one to three minute budget. Rounding each interval up once logged 50 minutes. Seventeen landed exactly at the time cap, with five KEEP, eleven DROP and one PARK. Record completed proof before running check at the cap.

## Blood cases worth a maintainer's time

1. [7689](records/7689.json) gives one spurious JSON numeric match against a TEXT column. Unary plus on that column restores the reference count of zero. [11509](records/11509.json) recovers the expected JOIN pair by limiting only the index stream to one item.
2. [4316](records/4316.json) isolates a backreference discrepancy by reversing two alternatives. [4589](records/4589.json) distinguishes U+200D and U+2060 without the original emoji context. [11511](records/11511.json) distinguishes adjacent powers of ten at fixed precision.
3. [11493](records/11493.json) warrants a patch applicability test even with a DROP. Review the live issues, intended compatibility and related fixes before suggesting any of these externally. No claim of a new defect or an accepted contribution follows from these decisions.

## Planned fault probes, separate from the field results

Line references below use the pinned head. The [CLI regressions](../../test/v2.test.js) are executable reproductions. [All eleven new tests failed](faults/regressions-before.txt) on that head (checkout path normalized). The initial fix passed 126 tests locally on Node 20.0.0 and 24.24.0. Four more regressions cover the CI and accounting findings below. The offline installed-package smoke test passed on 24.24.0. No stored decision or schema changed.

| Priority | Trigger and observed failure | Change |
|---|---|---|
| P1 | src/cli.js 874 trims a path. With both “ proof” and “proof” present, changing the selected calibration file still allows KEEP. Line 835 can also link the wrong prior contract. | Preserve literal filenames. Changed calibration produces INVALID. |
| P1 | src/cli.js 550–558 timestamps a win before reading evidence. Moving the clock across UTC midnight on opening the proof still yields KEEP. | Date v2 results after verification. A late score becomes INVALID and PARK. The clock transition was simulated, all file operations were real. |
| P2 | src/cli.js 874 accepts the active state or temporary lock as evidence. A hard stop can DROP using the lock that the command itself deletes. | Refuse those paths including resolved aliases before consuming the attempt. |
| P2 | src/cli.js 822 and 470 round 19.9999999999999999 completions to 20 and 0.99999999999999999 days to one. src/store.js 186 accepts 0.19999999999999998 hours as 12 minutes. | Validate fractional digits before conversion can hide them. Preserve integral forms with trailing zeros. |
| P2, extreme values | src/store.js 664 and 737 combine separately valid amounts. Adding one cent to 70368744177664 dollars can authorize two cents of headroom or leave spend impossible to save in a trial. Adding one minute to a 2^50 minute limit persists an unreadable extension. | Check aggregate representability before committing the log or extension. Refuse without changing the prior state. |

### Additional faults during validation

- **P2, observed in CI.** The [Windows Node 20 fallback-lock test](https://github.com/StepenkoAnatoli/TrialFuse/actions/runs/52887166551/job/163730074866) failed with EPERM opening the exclusive lock while six writers competed without hard links. The exact OS scheduling was not captured. A controlled one-shot EPERM reproduced the failure. Retry only that Windows lock open, up to three times with 20 ms waits. Never infer that a holder is dead from EPERM.
- **P2, injected.** At src/store.js 342 the retry handler also enclosed the command. A callback throwing EEXIST on its first call ran twice and returned success. The lock now surrounds one invocation, and callback errors propagate. No duplicate field write was observed.
- **P2, cross-check with [PR #10](https://github.com/StepenkoAnatoli/TrialFuse/pull/10) at 2c22eea.** Its 50 issue numbers have zero overlap with these. We reproduced its separate-expense refusal at an exact time cap and fractional-day acceptance in legacy init. Reused its accounting, aggregate checks and whole-day validation here so both branches use the same fixes. Record an already incurred charge before finalizing. A two-hour trial with a $1 limit now accepts a separate $1.01 bill, blocks the apparent win and parks. In an isolated checkout of this candidate all six PR #10 accounting tests passed. No higher-numbered trials were rerun or included.

The [four additional regression failures](faults/additional-before.txt) were captured on the first candidate before these changes. None count as natural findings from the 50.

[Linux crash harness](faults/crash.py) and [before](faults/base.jsonl) / [after](faults/proposed.jsonl) results. We sent SIGKILL immediately before or after the state rename and raced 12 real log writers against each dead lock. All 48 successful writes survived exactly once. The interrupted entry was absent before rename and present after it. A lost acknowledgment can still lead to a duplicate if a person retries blindly. Inspect state first. These tests cover one machine, process termination and a local filesystem. They cannot establish power-loss durability, distributed locking, or safety against arbitrary concurrent file replacement.

## What to take from Fetchproof

[PR #457 at 016b658](https://github.com/StepenkoAnatoli/Fetchproof/tree/016b65829ab0088384bf37fb208fdd5d6532ba23/benchmarks/2026-12-research-ab) reports a 50/50 tie with 772 vs 348 seconds and 69 extra credits for Fetchproof. Its filename-hash check caught one typo. The harder same-backend comparison tied at 34/35 on completed pairs, with a shared credit meter blocking one run. The [regular-file hash check](https://github.com/StepenkoAnatoli/Fetchproof/blob/016b65829ab0088384bf37fb208fdd5d6532ba23/fetchproof/lib/core.mjs#L1613-L1623) and [serialized stale recovery](https://github.com/StepenkoAnatoli/Fetchproof/blob/016b65829ab0088384bf37fb208fdd5d6532ba23/fetchproof/lib/provenance.mjs#L334-L404) address concrete failure modes already covered by PR #9. Keep those protections, bind exact input bytes and verify independently. No retrieval service, research gate, ledger, new decision rule or automatic cost attribution was added.

## Replay and audit

Use a Linux checkout with LF endings. From this directory run the following with Node and Python 3.12. The audit needs no Blood build, network or external packages.

```sh
sha256sum -c SHA256SUMS
python -B verify.py
# Optional second checkout at the PR #9 pin
python -B verify.py /path/to/pinned/TrialFuse
```

Each record stores frozen and terminal state strings, exact control and pair file contents, and CLI calls with stdout, stderr, exit codes, UTC starts and elapsed nanoseconds. The last stdout is the raw receipt. The only CLI substitution is $TF for the checkout root. Probe fixtures include argv, stdin, files, locale and both outputs. TZ was UTC. Rehydrate strings as UTF-8 without an extra newline. Both CLI trees reproduced all 50 checks and receipts byte for byte with unchanged state and 100 matching evidence hashes. The five older synthetic fixtures passed the historical tests. Earlier public field reports provide summaries, so this makes no claim to revalidate unpublished raw records from those rounds.

For fresh runs, build [Blood v0.0.28](https://github.com/anomalyco/blood/tree/c3b7430d145ebedb7248e0b92a86780d14c8c211) on Linux x86-64 with its release compiler (#de7e0ab5, store #b6a0044a, tarball SHA-256 6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b). Clang 19.1.7 and LLD 19 were on PATH. Initial build setup lacked Clang and GCC was unsuitable for Blood. The SQLite reference uses the 3.55.0 amalgamation with soundex and percentile enabled. Other references were jq 1.8.2, GNU sed 4.9, GNU diff 3.10 and ripgrep 15.2.0. [Binary fingerprints](tools.sha256) are enforced by the runner. Use absolute PATH entries. A rebuild may differ, so review tool versions and create a separate manifest in a disposable copy for any different build.

```sh
# From the Blood source root, OUT points to an existing output directory.
for app in bsqlite bsed bjq bdiff bgrep; do
  blood build --dev apps/$app/main.blood -o "$OUT/$app"
done
# From the SQLite amalgamation directory
gcc -DSQLITE_SOUNDEX -DSQLITE_ENABLE_PERCENTILE -DSQLITE_ENABLE_FTS5 -DSQLITE_DQS=3 shell.c sqlite3.c -lm -ldl -lpthread -o "$OUT/sqlref"
# From this directory with those binaries and references on PATH
python -B run.py /tmp/new-trialfuse-records
python -B faults/crash.py ../..
# Optional supplemental comparisons with rg16 on PATH and Git available
python -B follow.py
```

Replays create new times and hashes. The supplemental reference checks never enter a contract. The raw records and scripts live outside the npm package file list.
