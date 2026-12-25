# H0 stages A to D: the demonstration foundation (2026-12-20)

Built to [H0-PLAN](H0-PLAN.md) (SHA-256 `d7f61ee7975bce066eefe7c4e4715db4fb4abd157887e7673e0713efa4d5f55d`), after the owner said "approve, start H0, don't build the screens". Backend only, synthetic data only, development database untouched. **No milestone status changed** (H0 is a hackathon wave, not a tracker milestone). The decisions D8 to D10 took my recommended answers because the owner had not answered them.

## Built
| Stage | What |
|---|---|
| A | Demonstration mode (`FEMME_DEMO=on`): refuses to start unless NODE_ENV is development or test and the database is named femme_demo, femme_test or femme_scratch (optional suffix); header `X-Femme-Demonstration: not-clinically-reviewed` on every response; signed-in `GET /demo/status`. `.env.demo.example`, `npm run demo:env` (fresh random secrets, never overwrites), database commands (`demo:db:create`, `demo:db:drop`, `demo:db:migrate`, `demo:reset`) that act only on the database named in the environment and drop only a femme_demo one |
| B | Loader: three made-up reviewers (no password, no second factor, named "not a clinician"); assessed evidence sources marked as demonstration assessments; ten relationships, three parameter rules (fertility methods, cycle variability, pattern search) drafted by the author and approved by reviewer 1 through the real rule service |
| C | Six safety rules and their three guidance texts (drafted, reviewed, published by different made-up reviewers), one help listing that cannot be mistaken for a real service, the placeholder consent policies activated as the development bootstrap does; readiness check `demo:check` (every gate, never prints a key) |
| D | The proof: on a scratch database, after the loader a synthetic woman gets a current `cycle-headache` finding from an approved relationship, with its rule, its records and its limits; before the loader nothing was approved so nothing could run |

## Proof
- Unit: `demo-mode` (19), `demo-check` (21), `make-demo-env` (4). End to end: `demo-foundation` (20, on a scratch database, never femme_test).
- **Twenty safeguard removals, one at a time**, all caught: any database allowed, production allowed, the database not checked at start (first survived; its unit test now covers it), on for any value, no header, status says not a demonstration, loader runs with the mode off, reviewers made administrators, names that hide what they are, the author approving, approval repeated on every run, evidence not assessed, an assessment that sounds clinical, a help listing that looks real, consent bootstrapped every time, the database command without the mode, the check never closing on relationships or safety rules, the check printing a key. One mutation I had planned (letting the drop command act on femme_test) was **not run** because, if it survived, it would have dropped the test database; the refusal is tested directly.
- Auto mode blocked, rightly, two things: running the proactive demo loader with the development database URL as a refusal check, and that mutation run. Neither was done.

## Full verification (2026-12-20, fingerprint `c9031262…` unchanged)
Unit 3478 passed, route sweep 4, OpenAPI up to date (315 paths, staff 74), lint 11 (baseline), schema no difference, ruff, pytest 1487, threat model 0 problems, gitleaks clean. The run found three things, all fixed: a type error in my new test (a readonly list), one end-to-end failure and one broken link (this file did not exist yet). **The end-to-end failure was a test problem, not a product problem**: the analysis-request budget (300 a day for everyone) is counted in the database, and the shared test database had used it up over a long day of runs, so a test that expects a request got none. The tests that expect a request now give the pass an ample budget (the budget has its own test, which still passes). After the fixes: the learning spec 15 of 15 twice, `src/cli` unit 21 of 21, tsc clean. I did not repeat the 18-minute run for these test-only changes.

## Not done in H0
The real `femme_demo` database is **not created** (needs the passwords in `.env.demo`, which only you can fill in). Condition packs stay unapproved (M3.5), the seven modules run in preview. No education content yet (H3, H4). The skin relationship (DD-027) is not loaded.
