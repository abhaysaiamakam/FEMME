# H0: the demonstration foundation (plan, 2026-12-20)

Owner, 2026-12-20: "approve, start H0, don't build the screens" (scope of [HACKATHON-COMPLETE-PLAN](HACKATHON-COMPLETE-PLAN.md) approved; screens deferred to the owner; clinical connection beyond the PDF deferred). Hackathon mode and the [demonstration approvals decision](OWNER-DECISION-DEMO-APPROVALS.md) apply. Unanswered questions take my recommended answers (D8, D9, D10 below); say so if you want another.

## What H0 delivers
One command sequence that makes a **demonstration database** in which FEMME's governed content is approved **by made-up reviewers**, so the cross-condition engine, safety rules, fertility and cycle methods and pattern search work. Nothing in the repository is marked reviewed; the application refuses to run in this mode in production or against any other database.

## What the audit found must be approved for the app to function
| Governed thing | Where it lives | Used by | Draft source |
|---|---|---|---|
| Relationships (10) | rule registry, kind RELATIONSHIP, with assessed evidence sources | cross-condition engine, findings, FEMME AI | `M11.5-DRAFT-RELATIONSHIPS.json` |
| Safety rules (6) and their guidance texts | rule registry SAFETY_RULE; governed content | safety notices after a record is written, FEMME AI input screen | `M3.4-draft-rules.json` |
| `fertility-method-parameters` | registry CALCULATION_METHOD | fertile window, ovulation estimates | numbers in the fertility tests, marked demonstration |
| `cycle-variability-threshold` | registry THRESHOLD | cycle variability analytics | numbers in the cycle analytics tests |
| `pattern-discovery` | registry CALCULATION_METHOD | personal pattern search | definition in the discovery tests |
| A verified help resource | help resources | crisis guidance, PMDD release | made-up, clearly fake listing |
| Consent policies | consent | every consent-gated feature | development bootstrap (not legally reviewed) |
| Switches | environment | content publishing and serving, condition modules preview | `.env.demo.example` |
Condition packs cannot be approved yet (they need the signed store of M3.5); the seven modules run in **preview**, which is working and labelled "not clinically reviewed". Education pages are authored per module in later waves (H3, H4); H0 builds the loader that publishes them.

## Decisions (recommended answer first)
D1 **A demonstration mode** `FEMME_DEMO=on`: refuses to start unless NODE_ENV is development or test and the database is named `femme_demo`, `femme_test` or `femme_demo_<suffix>`; adds the header `X-Femme-Demonstration: not-clinically-reviewed` to every response; `GET /demo/status` says so.
D2 **Reviewers** are three made-up staff accounts named "Demo author (not a clinician)", "Demo reviewer 1 (not a clinician)", "Demo reviewer 2 (not a clinician)", created by the loader in the demonstration database only; the author drafts, reviewer 1 approves; reviewer 2 confirms where a second person is required. Audit shows these names. No real clinician is named or implied.
D3 **The loader calls the real governance services** (so validation, the two-person rule and audit are the real ones), not SQL.
D4 **Idempotent**: running it again changes nothing that exists; `demo:reset` drops, recreates, migrates and loads.
D5 **Database creation** on the existing test server (port 5434) as `femme_demo`, never on the development server (port 5433); migrations through the existing guarded command with the explicit approval variable.
D6 **A readiness check** (`demo:check`) lists every gate and fails if one is closed.
D7 **Proof** on a scratch database: a synthetic woman with cycle and headache records gets a **real cross-condition finding** from an approved relationship; with the loader not run, she gets none.
D8 Help resource: a plainly fake listing ("Demonstration helpline, not a real service") rather than a real number, so nothing in a demonstration could be mistaken for real crisis help.
D9 Skin relationship (DD-027): not loaded now; decided with H1.
D10 Condition packs stay unapproved (M3.5 later); modules in preview.

## Stages
A. Demonstration mode, environment example, database commands, reviewers. B. Evidence sources, relationships, parameter rules. C. Safety rules with guidance texts, help resource, consent bootstrap, switches, readiness check. D. The proof (D7), removals, full verification, records.

## Honest limits
Everything approved is **draft** content approved by invented reviewers: fit to demonstrate, not to use with a real woman (R-08, DD-047, G2 unchanged).
