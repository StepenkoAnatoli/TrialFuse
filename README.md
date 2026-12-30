# killswitch

Decide early whether a project is worth continuing. Freeze keep/drop criteria on day one, log spend, then get a KEEP / DROP / INCONCLUSIVE / TESTING verdict.

## Why

Set kill criteria before you build. Tiny gains plus high overhead means drop. A project that drags on for weeks before being dropped has already spent the budget the rule was meant to save.

## 30-second quickstart

The numbers below are example settings, not universal defaults. `init` asks for your own bars.

```sh
npx --yes github:StepenkoAnatoli/killswitch init \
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

npx --yes github:StepenkoAnatoli/killswitch log 2 --usd 1 --note "cheap test"
npx --yes github:StepenkoAnatoli/killswitch result \
  --baseline 70 --with-it 88 \
  --baseline-time 10 --with-it-time 12 \
  --used yes --note "paired cheap test"
npx --yes github:StepenkoAnatoli/killswitch check
```

From a clone:

```sh
DEADLINE=$(node -e "const d=new Date(); d.setDate(d.getDate()+14); console.log(d.toISOString().slice(0,10))")
node bin/killswitch.js init \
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
node bin/killswitch.js log 2 --usd 1 --note "cheap test"
node bin/killswitch.js result --baseline 70 --with-it 88 --baseline-time 10 --with-it-time 12 --used yes --note "paired cheap test"
node bin/killswitch.js check
```

`check` prints the original question, a verdict, the reason, budget used, and how far the budget grew from the original. Exit codes: `0` KEEP, `1` DROP, `2` TESTING, `3` INCONCLUSIVE, `4` error.

`killswitch init` with no flags asks the same questions interactively.

## State machine

- `TESTING`: no counted result yet, and spend/deadline have not gone past the frozen budget.
- `INCONCLUSIVE`: the first completed trial is between KEEP and DROP, or the tool was not used. One follow-up is allowed, and only after `extend`.
- `KEEP`: timely proof. Gain meets the minimum, overhead is within the max, the tool was used, any supplied evidence still matches, and spend was not already over the cap. KEEP is final.
- `DROP`: drop condition, too-small gain with overhead over the max, failed follow-up, second unused trial, or budget/deadline exceeded without timely proof. DROP is final.

A KEEP or DROP reached in time stays that verdict when checked later.

## What stays manual

- You decide whether the written drop-if condition happened, then record `result fail`.
- You log hours and money yourself.
- You choose whether to attach an evidence file. If you do, a changed or missing file cannot prove KEEP.
- A local SHA-256 detects later edits to the frozen contract. It is not a tamper-proof commitment: someone who can rewrite the file can also rewrite the hash.
- Commands publish lock metadata atomically. A lock is recovered only when its pid is dead. A live pid is never stolen, even if the lock is old. An empty or unreadable lock is left alone.

## Commands

- `init` writes `killswitch.json` and stores a SHA-256 of the frozen contract, including the aggregation receipt and the maximum follow-up extension.
- `log <hours> [--usd N] [--note ...]` appends spend. Hours must convert to whole minutes and money to whole cents; extra precision such as `$1.005` is rejected.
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
