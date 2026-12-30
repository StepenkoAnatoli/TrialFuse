# Fifty contracts scored by somebody else

December 31, 2026. Fifty open bug reports in [Blood](https://github.com/anomalyco/blood), a compiler, each with its own frozen contract (the tool was still called Killswitch, commit `b25eea9`). The question was always the same: is there something new about this bug that is worth telling its maintainers? This run is separate from the fifty trials in [pull request 6](https://github.com/StepenkoAnatoli/TrialFuse/pull/6): here somebody other than the finder gave the score, and no bug is in both. Three findings were posted on Blood afterwards, each approved by the owner: [7639](https://github.com/anomalyco/blood/issues/7639#issuecomment-8237480326), [11949](https://github.com/anomalyco/blood/issues/11949#issuecomment-8237480333) and [11726](https://github.com/anomalyco/blood/issues/11726#issuecomment-8237480334).

## How it was done

- **Choice:** a script took the next fifty compiler bugs from a shuffled list of open reports without comments. None was skipped or swapped.
- **Bars, frozen before any run:** 6 points or more of 10 is KEEP, 2 or less is DROP, one second look of at most 5 minutes in between. At most 15 minutes and $0 per bug.
- **Work:** every report was first run as written on Blood 0.0.28 (Linux x86_64), then the search for a new fact began. Sets 2 to 5 were each done by a separate AI agent that knew TrialFuse only from its README and `help`, and wrote down every problem.
- **Score:** a different agent read the report, the finding and the raw output, reran the main claims, and gave the points. It was not told the bars. Scores were recorded unchanged.
- **Variation:** sets 1 and 2 used v2 with flags, set 3 also the prompts, set 4 v1, set 5 v2 with a real baseline (its scores are "with the search (rerun only)").

## Result

**27 KEEP, 2 DROP, 19 PARK, 2 that v1 cannot close.** Most bugs took between 15 seconds and 2 minutes. 30 ended without a decision at first. The 14 of those that were one point short got the second look, and 9 of them became KEEP. The other 16 were parked, or stayed open under v1.

| Set | Blood issue | Score | Second look | Decision | The new fact |
|---:|---:|---:|---:|---|---|
| 1 | 2532 | 7 |  | KEEP | The refusal needs `@inline` on the called function; reproduced without the package the report uses. |
| 1 | 9454 | 2 |  | DROP | Only details of a hint that the report already explains. |
| 1 | 9487 | 5 | 6 | KEEP | `race` also loses a message with one channel and a timer that is ready at once. |
| 1 | 9235 | 6 |  | KEEP | Half of it is better on 0.0.28; the `match e` half is unchanged. |
| 1 | 9020 | 5 | 7 | KEEP | A plain field or a whole parameter is refused too, and so is a bare return inside `if` or `match`. |
| 1 | 7834 | 3 |  | PARK | More refused forms of the known cause. |
| 1 | 9652 | 4 |  | PARK | Two fallback forms for a `Result` are refused as well. |
| 1 | 9732 | 7 |  | KEEP | With a module `const` of the same name, the default compiles and silently takes the constant. |
| 1 | 7637 | 4 |  | PARK | Leaving out the type arguments passes the check. |
| 1 | 9266 | 2 |  | DROP | Everything follows from the cause that the report names. |
| 2 | 12748 | 6 |  | KEEP | The wrong `O(n^2)` advice also hits a loop that returns after one removal. |
| 2 | 9557 | 5 | 7 | KEEP | A block that ends in `return` is accepted and runs at once: 99 instead of 6. |
| 2 | 10309 | 7 |  | KEEP | Following the hint compiles and gives 35 instead of 291. |
| 2 | 7628 | 6 |  | KEEP | The list does shrink when the test stops at the failing element. |
| 2 | 11699 | 4 |  | PARK | The report's manifest now stops one step earlier. |
| 2 | 8349 | 5 | 4 | PARK | `blood show --sig` already lists every missing service. |
| 2 | 7592 | 5 | 7 | KEEP | `check` goes by the name `main`, not by the manifest's `entry`. |
| 2 | 9414 | 7 |  | KEEP | The new advice in 0.0.28 leads back to the same refusal. |
| 2 | 2584 | 6 |  | KEEP | Naming the receiver's type, as advised, changes nothing; `.clone()` passes. |
| 2 | 2644 | 4 |  | PARK | With several layers, the error names none. |
| 3 | 13024 | 5 | 7 | KEEP | Plain tests ignore a type's own `std.Draw`; `prop` uses it. |
| 3 | 3911 | 6 |  | KEEP | `fn defer` is accepted, and `defer(y);` never calls it. |
| 3 | 9554 | 6 |  | KEEP | The wording that the report asks for would be refused for slices and arrays. |
| 3 | 9639 | 5 | 6 | KEEP | The rule that the report asks for would replace advice that is right today. |
| 3 | 10093 | 4 |  | PARK | A new route to a known fault. |
| 3 | 9511 | 4 |  | PARK | Interpolating a `u8` gives its number. |
| 3 | 9388 | 6 |  | KEEP | `5f64.` at a line end takes the next line's `max(x)` and gives 100 instead of 5. |
| 3 | 8910 | 6 |  | KEEP | A trait method of the same name runs instead of the private one. |
| 3 | 9559 | 4 |  | PARK | Close to another open report. |
| 3 | 9659 | 5 | 6 | KEEP | The behaviour is a rule in the shipped guide; only the hint is wrong. |
| 4 | 13112 | 6 |  | KEEP | The guard is refused for a field that is never written. |
| 4 | 12246 | 5 | 7 | KEEP | It needs a slice or `view` of the big type together with any closure. |
| 4 | 11726 | 8 |  | KEEP | `signal_safe: true` is the trigger; a plain function is exported. |
| 4 | 2341 | 6 |  | KEEP | The printed path can name another file, and `check` then says `ok`. |
| 4 | 9849 | 7 |  | KEEP | The method that the report proposes does not exist on arrays and slices. |
| 4 | 7639 | 9 |  | KEEP | The same call runs a different function (4 or 200) depending on an unrelated line. |
| 4 | 11949 | 9 |  | KEEP | The buffer is freed after its last use at any size, and the guide documents it. |
| 4 | 9472 | 4 |  | not closed | In a release build the mistake hangs instead of crashing. |
| 4 | 9679 | 4 |  | not closed | Both halves of the hint fail for a record that holds an `Atomic`. |
| 4 | 7290 | 5 | 6 | KEEP | `std.crypto.ct_mask_u64` already keeps the branch away. |
| 5 | 9992 | 4 (1) |  | PARK | Two of the hints are right on unsigned vectors. |
| 5 | 9436 | 5 (1) |  | PARK | A `return` in the closure compiles and gives a wrong result. |
| 5 | 2448 | 7 (6) |  | PARK | The message now has the bound, but only for unsigned types. |
| 5 | 12971 | 6 (1) | 6 (1) | PARK | The lost clone also makes `check` refuse correct code. |
| 5 | 2533 | 7 (2) | 6 (2) | PARK | All labels form one argument, so closures are not the cause. |
| 5 | 9158 | 7 (2) | 7 (2) | PARK | `[1, 127]` passes and `[1, 128]` is refused. |
| 5 | 10045 | 6 (1) | 5 (1) | PARK | The half fix from the lint also hits a plain nested field. |
| 5 | 9631 | 5 (1) |  | PARK | A refined `u32` is refused where a plain one passes. |
| 5 | 5995 | 4 (1) |  | PARK | A forgotten `mut` gets the same text. |
| 5 | 3464 | 7 (5) |  | PARK | One line of any output switches the new warning off. |

## What the separate score showed

- **It caught a false claim.** In 9487 the finder said that one engine keeps the message. The reviewer reran it, and it doesn't. Under self-scoring that claim would have gone out.
- **A bar at 6 rests on one opinion.** Ten findings with exactly 6 points were scored again by a third agent. Two fell to 5 (7628 and 2341), five stayed, three rose to 7. One reviewer's points are not a measurement, and TrialFuse cannot know that.
- **DROP was rare, but it happened.** PARK did most of the stopping: 19 of 50.
- **Set 5 parked good findings.** Four scored 7, but v2 looks only at the gain. Two of them had a baseline of 2, so the gain was 5. The other two had a baseline of 5 or 6, which left no room for a gain of 6 at all, and v2 correctly called that test INVALID. The contract was wrong for the question, and nothing said so when it was frozen.

## Defects found and fixed in this pull request

Each has a test that fails on the code before the fix.

1. `calibrate --status pass` without the evidence that the contract requires was accepted and used up the attempt. It is refused now, and nothing is recorded.
2. `result` answered "Recorded result" even when the trial was INVALID, for example without a calibration. It now says INVALID, why, and that the attempt is used.
3. A deadline in the past was accepted and frozen, and the first `check` parked the contract for good. `init` refuses it now.
4. `check | head -1` could end in a Node stack trace and leave the lock behind. It ends quietly now.
5. Messages that did not say what to do: a baseline time of 0 now names `--max-trial-time`, missing and v2-only flags are named as they are typed, `init` says first that a contract already exists, `log 9m` answers `9m`, and "unchanged" is written once.
6. After the rename, a folder with a `killswitch.json` was told to run `init`. It is told to rename the file now.

`receipt` gave the same output before and after these changes on all 55 contracts of the night, and so did `check`, apart from the texts named here.

## Worth improving, not done here

In the order of what cost most in these fifty. These are proposals: the project's rule is no new features without the owner's word.

1. **Read the numbers back before freezing.** `init` repeats the free texts, but not the bars, the drop mode, the hours or the deadline. "KEEP at a gain of 6 or more; DROP at 2 or less; 15 minutes" would have caught set 5, the past deadline and the missing trial-time cap.
2. **Say which contract it is.** `check` never prints the project name. Ten contracts give ten identical blocks.
3. **A shorter way to a similar contract.** A v2 contract takes about 30 settings. Everybody wrote a script. `init --from ../other/trialfuse.json --project NAME` would do.
4. **A correction for a wrong time entry.** `log 6`, meant as minutes, is 6 hours and can end a v1 contract. There is no way to correct it, even visibly.
5. **A minimum score beside the minimum gain,** for questions that have no baseline of their own.
6. **Say why it is a DROP.** The text is the same as for KEEP with another number. Changing it needs care, because v2 verifies saved reasons.
7. **Point new users to v2.** Plain `init` makes a v1 contract without saying so, and v1 has no `park`, no required evidence, and calls a score far under the "too small" bar INCONCLUSIVE when time is within its limit.

## What this does not show

The finders and reviewers were AI agents of the same kind, so they may share blind spots. There was no arm without TrialFuse, so this says nothing about time saved or better judgement. A KEEP means that a reviewer found the fact useful, not that Blood's maintainers do. Two related reports were known only by title, and some KEEPs overlap with other open reports.
