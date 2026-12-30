# killswitch

Decide early whether a project is worth continuing. Freeze keep/drop criteria on day one, log spend, then get a KEEP / DROP / INCONCLUSIVE / TESTING verdict.

## Why

Set kill criteria before you build. Tiny gains plus high overhead means drop. A project that drags on for weeks before being dropped has already spent the budget the rule was meant to save.

## 30-second quickstart

```sh
npx --yes github:StepenkoAnatoli/killswitch init \
  --project Demo \
  --question "Does the tool beat baseline by 15 points at <=1.5x overhead?" \
  --proof "Gain of at least 15 points with overhead at most 1.5x" \
  --test "Run the cheap paired check" \
  --metric points \
  --min-gain 15 \
  --too-small 5 \
  --max-overhead 1.5 \
  --max-score 100 \
  --deadline 2027-01-13 \
  --max-hours 16 \
  --max-usd 5 \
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
node bin/killswitch.js init --project Demo ...
node bin/killswitch.js log 2 --usd 1 --note "cheap test"
node bin/killswitch.js result --baseline 70 --with-it 88 --baseline-time 10 --with-it-time 12 --used yes --note "paired cheap test"
node bin/killswitch.js check
```

`check` prints the original question, a verdict, the reason, budget used, and how far the budget grew from the original. Exit codes: `0` KEEP, `1` DROP, `2` TESTING, `3` INCONCLUSIVE.

`killswitch init` with no flags asks the same questions interactively.

## Commands

- `init` writes `killswitch.json` and stores a SHA-256 of the criteria.
- `log <hours> [--usd N] [--note ...]` appends spend.
- `result` records baseline vs with-it scores, whether the thing was actually used, and an optional evidence file hash. `result fail` records the drop condition.
- `check` computes gain and overhead, then prints the verdict.
- `extend --reason ...` is the only way to raise time or money. One extension by default.

KEEP needs gain at least the minimum **and** overhead at most the max. DROP is a too-small gain with overhead over the max, the drop condition, a second INCONCLUSIVE, or a used-up deadline/budget without proof. INCONCLUSIVE is the middle; it allows one finite follow-up. TESTING means no counted result yet, still within budget.

## Lessons from Fetchproof

These rules come from the [Fetchproof keep/drop benchmark](https://github.com/StepenkoAnatoli/Fetchproof/pull/457):

- Freeze a hash of the criteria. Hard round v5 preregistered the keep/drop rule before scoring; later edits after results are moved goalposts.
- Compare baseline vs with-it, including overhead. The last round gained only +3.75 points at about 1.4–1.6x time, below a 15-point keep bar and around a 1.5x drop line.
- Allow INCONCLUSIVE, then one finite follow-up. A close result is not a win, and a second inconclusive round is a drop.
- Cap budget extensions. The earlier run raised the money cap from $5 to $15 mid-project.
- Treat a ceilinged baseline, unused tooling, and changed evidence as non-proof. Early rounds scored 100% vs 100%, a cheap model ignored the tool in 0/6 runs, and published files were SHA-256 hashed.

## License

PolyForm Shield License 1.0.0. See [LICENSE](LICENSE).
