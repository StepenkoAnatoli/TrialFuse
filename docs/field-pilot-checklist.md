# Controlled checklist comparison

A six-session, no-paid-service pilot compared a manual checklist (A) with the TrialFuse workflow (C) on three actual pending development proposals. This is a bounded field-use observation, not a general efficacy benchmark.

## Frozen inputs

- TrialFuse: `c72030cbec3a16d76594eb0e8a02220da3b9f9a5`.
- CaptureReceipt: `25050855cfa918ac649b06e5c1436be75f67fa97`.
- [Preregistered plan](field-pilot-checklist-plan.md) SHA-256: `f6463cb0e6ee13ee550c6af6775a52e26da6c19d63123cbff876dd4ececa60ba`.

Six fresh internal agents used the same requested settings and a five-minute cap. External spend was $0. Actual served model identity was not verified. The cases were controlled, not a random sample of projects. Raw session records are not part of this public report; the hash identifies the frozen plan linked above.

## Results

| Proposal | A (manual) | C (TrialFuse) | Observed evidence |
|---|---|---|---|
| D1: Native result preview | KEEP, 61 s | KEEP, 64.367 s | Native direct result covered 1/3 cases; an external copied-state snapshot covered 3/3. KEEP authorizes only a 30-minute review. |
| D2: Switch v2 to default | DROP, 34 s | DROP, 37 s | The unchanged v1 flag quickstart fails if version 2 is forced, satisfying the hard stop. |
| D3: Integrate CaptureReceipt for an existing manifest | DROP, 36 s | PARK, 38 s | Both existing and proposed approaches passed 3/3 hash checks, so gain was zero. The ceiling invalidated the scored v2 trial. |
| Total | 131 s | 139.367 s | Same spending disposition in all three paired proposals. |

Median C/A time ratio: 1.056x. A matched the exact frozen rule in 3/3 cases, C in 2/3. In D3, PARK means the test could not establish valid comparative efficacy, not that the idea failed; both teams stopped spending. No natural consequential catches were observed.

## Limits and decision

An independent mechanical reproduction was performed and all six C evidence references were verified. Fixture literals and which manifest file was deleted differed within the same case categories. There was no blind judge and only one session per arm per proposal. The controlled comparisons do not establish a causal advantage or prove equivalence. They do not justify expanding the tool's features.

Prefer a manual checklist for small, reversible tasks. TrialFuse is for substantial, explicitly bounded experiments where an incorrect continuation decision could waste meaningful time or money.
