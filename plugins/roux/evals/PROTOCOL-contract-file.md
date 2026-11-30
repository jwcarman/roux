# Eval protocol: is the contract file cheaper for an agent than 0.12.0's way?

Written and committed before the measured run, so nothing below is chosen after seeing results.

## Question

Does an agent build a feature on roux at main (contract files, `make generate`) in fewer turns,
less time and less money than on roux 0.12.0 (cqrs endpoints and types written in Go), each with
its own skill, at least as often successfully?

## Design (the cheap version)

- **Case:** `app-locations-cqrs` only: a Locations page, query and two commands on a new app made
  from roux's template. Its prompt pins the endpoints' names and shapes, which are the same in both
  versions.
- **Arms:** two fixtures (`eval-fixture.sh`), each with the plugin at its own commit:
  `v0.12.0`, and main at the commit this file is added on. Only the arm with the plugin is run
  (`run-evals.sh --ablation none`).
- **Model:** Sonnet. **Runs:** 3 per arm, 6 in all. Every run is reported; none is rerun or
  dropped. A run that errors or times out is a failure, with whatever it spent.

## Scoring (by script)

A run **succeeds** when both pass on its work:

1. **Acceptance:** the case's 8 hidden API tests (`eval-acceptance.sh`), over HTTP against the
   running app. No browser tests, to keep the run cheap: the screen is judged by the build alone.
2. **Build:** `check-roux-way.sh`'s `build` (the app's own `make check` and front-end gates).

Reported per arm: successes out of 3; mean and range of turns, time and cost (as
`claude plugin eval` reports them).

## What would support the claim

Main succeeds at least as often as 0.12.0, at a lower mean cost and a lower mean number of turns.
Anything else is reported as not supported. With 3 runs per arm this is a signal, not proof; a
supported result is followed by more runs before a wider claim.

## Caveats

- The author of the contract file wrote the case and its tests.
- One case, a new feature. The contract's other claimed gain (a change that reaches Go, TypeScript
  and permissions from one edit) is not measured here.

## Result of the measured run (2026-11-30)

Fixtures: `v0.12.0` (8287f66) and main (b5648f5), each with its own plugin; Sonnet, 3 runs each.

| Arm | Successes | Turns (mean, range) | Time (mean, range) | Cost (mean, range) |
|---|---|---|---|---|
| 0.12.0 | 3 of 3 (8/8 accept, build) | 17.0 (13–22) | 183 s (181–185) | $0.502 ($0.468–0.522) |
| main | 3 of 3 (8/8 accept, build) | 20.0 (17–23) | 177 s (161–189) | $0.507 ($0.469–0.539) |

**The claim is not supported.** Main succeeds as often, but its mean cost is no lower ($0.507
against $0.502) and it takes more turns (20 against 17). Time is 3% lower, inside the noise. On
this case the two ways cost the same.

Hand-written lines per run (generated files left out) are about equal: 597 on 0.12.0, 588 on main.
0.12.0's `cqrs.go` (105 lines) became main's `locations.contract.json` (45) and `handlers.go`
(54). Every run passed both gates, so this case no longer tells the arms apart by success.

Found while preparing the run, in both versions: `npm run surfaces` fails on a new app with no
surface yet (`src/**/*.surface.json: file not found`), so the skill's `check.sh` fails on an
untouched app. The fixture's preflight failed on it; both arms add a surface, so the runs were not
affected.

## Second case: a change to an existing feature (written before its run, 2026-11-30)

The first case measured a new feature, where both ways write about the same lines. The contract
file's claimed gain is in a change: one edit to the contract reaches the Go types, the TypeScript
types and the permissions, where 0.12.0 changes each by hand. This case measures that.

- **Case:** `rtd-item-priority`: Roux The Day (roux's example app) gets a priority on every item
  (low, normal, high), in the list (sortable, in rank order), the lookup, and both commands. The
  prompt pins the API; 8 hidden API tests check it.
- **Arms:** Roux The Day as it was at each commit, with that commit's roux and plugin
  (`eval-fixture.sh --example roux-the-day`): `v0.12.0` (8287f66; hand-written `cqrs.go`, row,
  input) and main (0286696; `items.contract.json`). Each arm's app is its own version's: that
  difference is what is measured.
- **Model, runs, scoring, and what would support the claim:** as for the first case. Sonnet, 3 runs
  per arm; success is all 8 acceptance tests and `build`; the claim is supported when main succeeds
  at least as often at a lower mean cost and a lower mean number of turns.
- **Caveat beyond the first case's:** sorting an enum in rank order needs SQL either way, so part of
  the work is the same in both arms.

### Result of the second case (2026-11-30)

Fixtures: Roux The Day at `v0.12.0` (8287f66) and at main (0286696), each with its own plugin;
Sonnet, 3 runs each.

| Arm | Successes | Turns (mean, range) | Time (mean, range) | Cost (mean, range) |
|---|---|---|---|---|
| 0.12.0 | 3 of 3 (8/8 accept, build) | 32.3 (25–41) | 197 s (143–272) | $0.688 ($0.649–0.728) |
| main | 3 of 3 (8/8 accept, build) | 33.0 (29–39) | 161 s (143–172) | $0.662 ($0.609–0.714) |

0.12.0's first run is recorded by `claude plugin eval` as 1 turn and $0.687: the session ended,
then took one more turn to answer a background task's notice. Its trace has both results: 40 turns
and 270 s, then 1 turn and 2 s; the table counts 41 turns and 272 s.

**The claim is not supported.** Main is 4% cheaper and 18% faster on average, but takes as many
turns (33.0 against 32.3), and the ranges overlap: inside the noise of 3 runs.

The endpoints' code did shrink. 0.12.0's runs wrote 29 to 42 lines into `cqrs.go` and `input.go`;
main's wrote 15 or 16 into `items.contract.json`, `handlers.go` and `input.go`. But that is a small
part of a run: both arms wrote the same migration (about 30 lines), the same surface and binding
changes, and the same edit to the hand-written front-end client (`items.ts`, 8 or 9 lines), and main's
runs wrote more Go tests (94 to 98 lines against 58 to 66). Hand-written lines per run, generated
files left out: 232 on 0.12.0, 250 on main.
