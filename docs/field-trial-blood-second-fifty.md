# Fifty more, to find what can go badly wrong

December 31, 2026. TrialFuse 0.2.1 as installed from npm, on fifty more open bug reports in [Blood](https://github.com/anomalyco/blood), a compiler. No bug is in the first two sets. Four of them (13174, 11944, 11955 and 12346) are also in the sets of pull requests 9 and 10, which ran at the same time. The aim this time was TrialFuse itself: what could make it lose or falsify a decision, and which weaknesses are in the idea and not in the code. Nothing was posted on Blood.

## How it was done

- **Five sets of ten, each using it differently:** the shipped [contribution guide](contribution-trial-template.md) (set 1), one contract for ten bugs (2), the whole life of a contract with its ends (3), contracts in a git repository with two clones (4), and driven by a script (5).
- **The work was real:** each report was run on Blood 0.0.28, then searched for a fact it lacks. An AI agent per set knew TrialFuse only from its README, docs and `help`.
- **Points came from other agents** who reran the main claims and saw neither the bars nor the finder's opinion. Set 3's contracts were closed on the finder's own points, because that set needed verdicts early; both scorers then scored those ten as well.
- **Two code reviews** beside it, one of the decisions and one of the stored data, and a reading of Fetchproof.

## Result

**41 contracts: 23 KEEP, 2 DROP, 16 PARK.** Twelve of the parked ones lay between the bars and got no second look in this round. Set 2 was one contract for ten bugs: 6 reached the bar against 1 for a plain rerun, a gain of 5, which is exactly its KEEP bar.

### The weakest part is the score, not the arithmetic

Ten findings were scored by both scorers, with the same scale and the same evidence.

- **They gave the same decision on 5 of 10.** One finding got 2 points from one and 6 from the other: DROP and KEEP.
- The average difference was 1.4 points. Twelve of the fifty findings got exactly 6, the KEEP bar, and fifteen got 5.
- The finders would have told the maintainers about 44 of 50. The separate points support 27 or 28.

So a single score near a bar is close to a coin toss, and a frozen contract makes it look firm. The [contribution guide](contribution-trial-template.md) now says how to use two scorers. This is one round with AI scorers and ten shared findings; it shows that the problem exists, not how large it is elsewhere.

## Faults found and fixed

Each was reproduced by commands on 0.2.1 and has a test that fails there. Pull requests 9, 10 and 11 found some of the same faults on the same night, independently: the over-budget win at the exact limit, the lock of another user, evidence that is a folder or the contract, part-days, and the cut receipt. This branch contains all three and keeps their versions of those.

| What happened | Now |
|---|---|
| **A finished win was lost** when a calibration file had changed by one byte (a corrected typo, line endings changed by git), or when a required file or the calibration was missing. `result` used up the attempt; without a follow-up that was a final PARK. | `result` refuses, names the file and records nothing. |
| **An over-budget win became KEEP.** At exactly 100% of the hours, `log` refused further time, but the win was accepted. | The time is logged, and the win is refused. |
| **`log 30` for half an hour** was taken as 30 hours and ended the contract. | A bare number that breaks the limit is refused: write `30m` or `30h`. |
| **v1 contracts that no command could open again,** after `extend --days 1.5` or an earlier deadline that had just been accepted. | Refused before anything is saved. |
| **v1: asking for more hours could DROP the project,** because without an hour limit the extra hours became the limit. A first deadline could also be set years ahead. | Both refused. |
| **A saved v1 KEEP became unreadable** once its evidence file moved, or in another time zone. Eight of the contracts from the earlier run were in this state. | The decision stays, with a warning. |
| **A running command of another user lost its lock,** and an entry was lost. A lock that can't be deleted made an endless loop. | The lock is respected, and a command that can't get it ends with a message. |
| **A note or question with line breaks could print a line reading KEEP** above the real verdict. | Stored text is printed on one line. |
| **`result` closed the contract without saying so,** and `check` hid a failed first trial or an earlier contract. | `result` prints the decision and the time it counted; `check` names both. |
| Empty files, folders and the contract itself were taken as evidence; `--follow-up None` allowed a follow-up; long receipts were cut for a slow reader; a failed write of the output could exit 1, which means DROP. | Fixed. |

Not one of 99 saved contracts from these three rounds changed its verdict, reason or file. The eight unreadable ones can be read again.

## Weaknesses left for the owner

These need a decision on the rules, so nothing was changed.

1. **Time logged after a winning result is refused,** so an over-budget KEEP can stand at "0% of hours". The order of two commands decides. `result` now shows the time it counted, but doesn't stop. *Proposal: refuse a result while no time is logged, and accept late time as a visible correction that doesn't change the verdict.*
2. **A mistyped score is final.** *Proposal: `result --dry-run`.*
3. **A negative result can be entered as `invalid`** for a second chance, and a question can be reopened with lower bars until it wins. *Proposal: show what the numbers would have meant, and carry the whole chain's spend and count.*
4. **Two people on one contract in git.** One logs while the other scores; git merges cleanly and the file is refused afterwards. An older commit turns a DROP back into an open contract. *Advice now in the README; the tool can't prevent the second.*
5. **A withdrawn KEEP still exits 0.** An `audit` note is only a warning. *Proposal: `check --strict`.*
6. **Exactly the approved money closes a contract** (a $5 credit on a $5 limit), and a paid tool against a free baseline has infinite overhead unless `--max-trial-usd` was frozen.
7. **Ten tries show little.** With a true rate of 4 in 10, set 2's contract would still reach KEEP in more than a third of the cases. TrialFuse doesn't say so.
8. **A wrong clock:** one `check` with the clock a month ahead saves a final PARK.
9. **Plain `init` still makes a v1 contract,** and most of the serious faults were in v1. *Proposal: make v2 the default in the next minor version.*
10. **Containers:** the lock can't see a process in another container. Use one at a time.

## What Fetchproof can give

Fetchproof stopped because its last measured gain, +3.75 points for about 1.4 to 1.6 times the time, didn't pay for it, and because the comparison came at the very end, after it had grown to more than 46,000 lines. TrialFuse is small, but it has the same gap: **nobody has compared deciding with TrialFuse and deciding with four written lines.** That comparison is the next thing worth doing, before any feature.

Taken over now, as rules and not as code: a process of another user counts as alive, and what would spoil a record is looked for before the attempt is paid for. The scoring recipe in the guide comes from there too. Worth considering later: `init` stating in one sentence what the frozen numbers will do; a folder as evidence, hashed file by file; tests that hold the README to the code. Deliberately left behind: the hash chain, commit hooks, a `doctor` command, quote markers and grader statistics.

## The fifty

Points are out of 10. Set 3 shows both scorers. Set 1 recorded 1 for 6 points or more and 0 otherwise. 9625 reached the bar and was still parked, because the guide's time ratio punished a report that was quick to read; the guide is corrected.

| Set | Blood issue | Points | Decision | The new fact |
|---:|---:|---:|---|---|
| 1 | 9625 | 6 | PARK | Returning the local from one arm of an `if` is accepted and silently copies the whole buffer. |
| 1 | 11376 | 6 | KEEP | Marking the receiving parameter `move` makes the refused call compile. |
| 1 | 11154 | 5 | DROP | Accepting these labels is documented behaviour, and a std test requires it. |
| 1 | 7565 | 7 | KEEP | The printing half is fixed in 0.0.28; the `quote` half remains. |
| 1 | 4031 | 5 | DROP | The hint's reason is false: with the outer `?`, the failures can be caught and listed. |
| 1 | 9079 | 6 | KEEP | The same mistake gives other wrong messages on an enum and on a generic type. |
| 1 | 6752 | 7 | KEEP | The clean message already exists for type parameters, but there it refuses a call that isn't ambiguous. |
| 1 | 12191 | 7 | KEEP | In a shared library the function is never visible to C, with or without the prefix. |
| 1 | 9191 | 6 | KEEP | The message the report asks for advises `.clone()`, which leads back to the wrong message. |
| 1 | 9360 | 7 | KEEP | Seven more kinds of item hide the missing brace, without `pub` or `priv`. |
| 2 | 11254 | 6 | (one contract) | The pointer read brings the trap firewall in; a null object returns 0, which means success. |
| 2 | 3568 | 5 | (one contract) | All of 0.0.28's new advice that could be tried is refused as well. |
| 2 | 13174 | 7 | (one contract) | The trigger is `values[0] = x` with a value from a borrowed `Option`; `.set()` works. |
| 2 | 9002 | 7 | (one contract) | Two string literals are accepted, two numbers are not; one extra arm avoids it. |
| 2 | 10044 | 5 | (one contract) | An assert after a bare `return` still counts as a check. |
| 2 | 9531 | 5 | (one contract) | `n * 0.5` with a variable gives the same message. |
| 2 | 9602 | 6 | (one contract) | The hint the report wants copied is refused inside a trait. |
| 2 | 7826 | 8 | (one contract) | The range proof works in 0.0.28; what remains has another cause. |
| 2 | 9680 | 6 | (one contract) | The lint half is fixed in 0.0.28; the note about defaults is still wrong. |
| 2 | 10345 | 5 | (one contract) | The second step now has a text, and it misleads. |
| 3 | 10793 | 7 / 5 | KEEP | No call is needed: lending the whole matched struct is refused. |
| 3 | 2831 | 6 / 5 | KEEP | Only a direct `push` or `s[i] = x` triggers it; a helper passes. |
| 3 | 11955 | 5 / 5 | PARK | The 0.0.28 message already names the suffix. |
| 3 | 11958 | 2 / 6 | PARK | The guide's list of number types leaves out `f16`, which works. One side claim was wrong. |
| 3 | 9470 | 7 / 8 | KEEP | The documented signature is refused for `Option`, `Vec`, `Map` and `Box` fields. |
| 3 | 12346 | 7 / 5 | KEEP | The tail expression is the exception, not `return`. Worded too widely. |
| 3 | 9134 | 0 / 1 | PARK | Nothing new; the race can't be tested on this computer. |
| 3 | 9578 | 7 / 6 | KEEP | The printed `rerun:` command and `--failed` pass, and hide the failure. |
| 3 | 7918 | 5 / 6 | KEEP | The report's own loop now also gets a false "no `break`" message. |
| 3 | 8651 | 8 / 7 | KEEP | `test`, `run` and `build` already refuse the package; `check` and `lint` don't. |
| 4 | 9255 | 6 | KEEP | Wrong variants and fields in `catch` arms are also reported at the arm's body. |
| 4 | 8284 | 5 | PARK | No branch is needed: `let p = (a, 0.0)` alone is refused. |
| 4 | 9905 | 6 | KEEP | Following the "did you mean" passes `check` and then recurses until the stack overflows. |
| 4 | 11944 | 4 | PARK | The message now prints a working header; only its class name is wrong. |
| 4 | 9099 | 5 | PARK | If nothing calls the overlapping code, `build`, `run` and `test` succeed. |
| 4 | 7734 | 8 | KEEP | With a shadowed name, the debugger shows a wrong value instead of none. |
| 4 | 3567 | 4 | PARK | No struct is needed; passing only the changed field avoids it. |
| 4 | 9423 | 8 | KEEP | A helper in a test file redirects production code, but only under `blood test`. |
| 4 | 10750 | 6 | KEEP | The clock read needn't run, and an atomic load alone is refused. |
| 4 | 5859 | 5 | PARK | Only a direct callback call after the `defer` triggers it. |
| 5 | 11205 | 5 | PARK | Matching on a field access is the trigger; a typed local avoids it. |
| 5 | 9463 | 4 | PARK | The right message exists, but only appears inside a function value. |
| 5 | 9189 | 7 | KEEP | The advice the report calls good gives 0 instead of 25. |
| 5 | 7204 | 6 | KEEP | In expressions the message is wrong, not just bare. |
| 5 | 7337 | 5 | PARK | Flags of two sections are merged, so splitting the files doesn't help. |
| 5 | 5667 | 5 | PARK | For a tuple no direct spelling is left; a generic helper works. |
| 5 | 9412 | 4 | PARK | From `&mut u64 = n`, following the hints compiles and returns 1 instead of 5. |
| 5 | 6746 | 5 | PARK | Ordinary bit masks are refused too. |
| 5 | 11206 | 4 | PARK | Both arguments must come from the same struct; a slice parameter works. |
| 5 | 11952 | 7 | KEEP | A test titled "Option" breaks a correct function in another file. |

## What this doesn't show

AI agents did the finding and the scoring, on one computer (Linux x86_64) and one Blood release. The points say that a fact is new and useful to the scorer, not that Blood's maintainers agree. There was again no arm without TrialFuse.
