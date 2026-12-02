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
- The runs are billed to an API key (the login keychain's `anthropic-api-key`, read by `run-evals.sh`),
  so the costs are what the API charged. (Written before the runs as the Claude plan's usage; the plan's
  sign-in expired before the pilot.)

## Results (2026-12-01, 19:09 to 19:49)

Every run is here; none was rerun or dropped. Time is the session's, in seconds.

| Arm | Case | Succeeded | Turns (mean, range) | Time | Cost USD | Peak context | Requests over 100K |
|---|---|---|---|---|---|---|---|
| 0.13.0 | locations | 1 of 3 | 37 (26–44) | 306 (240–365) | 0.222 (0.147–0.353) | 121K–165K | 50 of 102 |
| main | locations | 1 of 3 | 23 (21–26) | 178 (165–190) | 0.034 (0.032–0.035) | 89K–96K | 0 of 58 |
| 0.13.0 | customers and jobs | 2 of 3 | 58 (55–59) | 441 (417–478) | 0.517 (0.498–0.552) | 196K–208K | 98 of 124 |
| main | customers and jobs | 1 of 3 | 73 (52–106) | 466 (398–559) | 0.606 (0.400–0.896) | 173K–235K | 128 of 157 |

What failed:

- **The agent's own Go tests, never run.** The eval's sandbox has no database, so the skill's `check.sh`
  skips the Go tests and the agent stops without seeing them fail; the scorer has one. 0.13.0
  locations 1 and 3 (a test listing as someone without the permission: 403), 0.13.0 customers 2 (a
  search test expecting only "Bea" for `be`; "Mabel" matches too), main locations 1. In each of these
  the app passed every hidden test. Fabio's builders have a database, so there these would most
  likely have been found and fixed.
- **A date scanned into a string (a 500), main customers 1 and 3.** Both runs added a `job` lookup
  that scans `scheduled_on` (a `date`) into the contract's string; pgx refuses it. Both built that
  lookup because a table row action types its `context` as strings, so "complete" can't send a job's
  `version` from the jobs table, and the agent made a job page to get it (the pilot did the same).
  Run 3 also failed two hidden tests through it.
- **main locations 3:** its list left out `version`, so the edit test's update was refused.

**The claim is not supported.** main succeeded less often on customers and jobs (1 of 3 against 2),
cost more on it (0.606 against 0.517), and every main customers run went over 100K.

What was seen besides:

- **On one simple record, main's skill does what it was built for:** no request over 100K, 85% less
  cost (0.034 against 0.222), 40% fewer turns, 42% less time.
- **A whole feature in one session still crosses 100K on main** (peaks 173K to 235K), as the pilot
  found. The extra cost on main comes with its extra turns; the row-action workaround (a job page, a
  lookup, its tests) is a share of them.
- Success here partly measures whether Haiku writes correct Go tests it cannot run. The next arm
  should give the sandbox a database, as Fabio does, and rerun main with it.
