# Eval protocol: does main's skill keep Haiku cheaper and under 100K, against 0.13.0?

Written and committed before the measured runs, so nothing below is chosen after seeing results.

## Why

Fabio's builder runs Haiku. On roux 0.13.0 its server session crossed 100K tokens of context per
request, where Haiku's long-prompt price applies: $0.166 a build against $0.068 on 0.12.0. Since
0.13.0, main added `roux new surface` (pages written from the contract) and split the skill by side
(a server session reads only server references; commit 5400899). This measures where main stands
against 0.13.0, and is the baseline each later change to the skill is measured against.

## Design

- **Arms:**
  - **0.13.0:** the fixture app made from the template at `v0.13.0` (ef087e8), with the skill at
    `v0.13.0`. What Fabio's builders have today.
  - **main:** the fixture at 5400899, with the skill at 5400899.
  - A later change to the skill alone is run as another arm on main's fixture, with `--plugin` at
    its commit, against these two.
- **Model:** Haiku (`--model haiku`), both arms. `--ablation none`: both arms have the skill.
- **Cases:**
  - `app-locations-cqrs`: one simple record, a list, add and edit (unchanged since 2026-11-30).
  - `app-customers-jobs` (new, this commit): customers with a list, search, a record page, add and
    edit from a version; their jobs with a date, money and a status, add and complete. The shape of
    a business app for a small company, which is what Fabio's builders make.
- **Runs:** 3 per case per arm, 12 in all. Every run is reported; none is rerun or dropped. A run
  that errors or times out is a failure, with the turns, time and cost it used.
- **Pilot:** before the measured runs, one run of `app-customers-jobs` on main's arm, to check that
  the new hidden tests and the currency setting (`ORG_CURRENCY=USD`, now set by
  `eval-acceptance.sh` for every case) are right. It is not counted. A test found wrong is fixed and
  the fix committed, saying what was wrong, before the measured runs.

## Scoring (by script, no LLM judge)

A run **succeeds** when every hidden acceptance test passes (`eval-acceptance.sh`) and the app's own
gates pass (`check-roux-way.sh`).

Reported per arm and case: successes out of 3; turns, time (s) and cost (USD, API-equivalent, as
`claude plugin eval` reports it), mean and range; and from each run's trace, the **peak context of a
request** (its input, cached or not) and **how many requests went over 100K**
(`run-evals.sh` prints both).

## What would support the claim

"Main's skill lets Haiku build roux features at least as well as 0.13.0's, for less, and under
Haiku's 100K line":

- per case, main succeeds at least as often as 0.13.0; and
- main's mean cost is lower on `app-customers-jobs`; and
- no main run has a request over 100K on either case.

Anything else is reported as not supported, with what was seen. With 3 runs per arm the result is a
signal, not proof.

## Caveats

- The person who wrote the skill wrote both cases and their hidden tests.
- The prompts pin the API so the tests can check it, which may make the task easier for both arms.
- Each run is one session, server and pages together. Fabio runs a server session and then a pages
  session, so its context per request is lower than one session's; a run under 100K here would be
  under it there.
- The runs are billed to the Claude plan's usage, not an API key; the costs are API-equivalent.
