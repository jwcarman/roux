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
