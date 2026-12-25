# M7.2 Reproductive analysis service and prediction jobs: acceptance record

**Decided by the owner on 2026-12-06.** The decision is in §1. No commit, push, merge or deployment has been made.

Milestone: M7.2 (P7). Plan: [M7.2-PLAN](M7.2-PLAN.md) (frozen, SHA-256 `a35842b72504ecfc9a813e67d671e134a3f052cb78f1649f5c9bfd2f1db74bdf`), owner decisions D1–D18 (2026-12-06).

Evidence trail: [milestone tracker](../roadmap/MILESTONE-TRACKER.md); [task log](README.md); stage records [A](M7.2-STAGE-A.md), [B](M7.2-STAGE-B.md), [C](M7.2-STAGE-C.md), [D](M7.2-STAGE-D.md), [E](M7.2-STAGE-E.md) (with the pre-acceptance hardening follow-up and the acceptance recommendation); [risk register](RISKS-AND-DEBT.md); [decision log](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation` (nothing committed or pushed). Code-tree fingerprint (SHA-256 over `backend`, `intelligence`, `contracts`, `.github`): `ab0ca09b1c49009395a5539976bae0835719db69d729e0a0b5f6ea5faf97aa8c`.

## 1. Owner decision: acceptance (2026-12-06)

**Decision (owner, 2026-12-06):** "Accept M7.2."

Applied as the acceptance of the milestone and of the requirements whose stated criterion is verified below, on the pattern of the M3.1 acceptance. Anything the decision did not name, and anything whose criterion is not met, is left as it was.

| Item | Status before | Status now |
|---|---|---|
| M7.2 Reproductive analysis service and prediction jobs | Planned | **Accepted** |
| ADR-062 Reproductive analysis service, first real analysis, fertility mechanism | Proposed (owner-approved as written) | **Accepted** |
| REP-030 Estimated next period | IP | **AC** |
| REP-039 Consent-gated, superseded and recomputed predictions | IP | **AC** |
| INT-005 Permission and eligibility before analysis | IP | **AC** |
| REP-040 Ovulation and fertile-window mechanism (inactive until a reviewed rule) | PL | **AC** |
| TD-03 Prediction generator missing | Open | **Closed** |
| TD-77, TD-78, TD-79 | Resolved, owner acceptance pending | **Resolved (confirmed)** |
| **REP-031, REP-032** (parents) | PL | **PL, unchanged** |
| REP-037, REP-038, INT-002 | IP, PL, IP | **Unchanged** |

Not changed by acceptance, and not accepted as deferred risks: REP-041 (PL, M3.5, needs DD-047); **DD-016** and **DD-055** (open); **R-08** (open, blocks P1's closure); **R-38** (synthetic evaluation is not clinical validation); **TD-80** (the same old test token is still written in `backend/.env`, the owner's development file; owner action); the two synthetic staff accounts left in `femme_test`; the commit plan for the uncommitted work. No milestone other than M7.2 and no phase changed status.

## 2. Acceptance evidence

| Requirement | Criterion | Evidence | Result |
|---|---|---|---|
| REP-030 | Analysis job produces NEXT_PERIOD with evidence IDs, version, limitations; INSUFFICIENT_DATA when <3 intervals | First-computation job fed by a database-written outbox event; strict validation of the service's answer (hash of the exact request, dates, codes, intervals, evidence subset, disclaimers); prediction rows linked to the finding; withheld answers carry codes. e2e `reproductive-analysis` (25 tests against the real service); 10 shared contract fixtures; pytest 1015 | Met |
| REP-039 | Consent purpose before generation; recomputed and superseded when records change; superseded never shown as current | Consent checked before any read and nothing sent without it; a correction makes the finding STALE and the prediction `current: false`, a recalculation supersedes it with exactly one current; service down keeps stale stale. e2e `reproductive-analysis`, `findings` | Met |
| INT-005 | Analysis jobs check consent purpose before reading data | Same tests: not authorised means no read and no call to the service | Met |
| REP-040 | Methods built and tested with synthetic rules; no clinical parameter in code; inactive in production while no approved rule exists | 13 parameters read from rule `fertility-method-parameters`; no module defines a luteal, fertile-window or offset constant (guard test); production registry holds only `cycle-prediction`; status `fertility: INACTIVE`; no request queued before approval; e2e `fertility` (11 tests incl. five fixtures against the real service); seeded synthetic evaluation with CI gates | Met |
| REP-031, REP-032 | Original criterion: methods from an approved set, withheld with explanation when ineligible | Parents. Met only when REP-040 and REP-041 are TS; REP-041 needs clinical reviewers (DD-047) | **Not met; stay open** |
| REP-037 | Limitations in UI and API; copy review | API carries limitations and both disclaimer codes; UI and copy review belong to M7.3 | **Not met; unchanged** |
| REP-038 | Copy review; assistant safety-rule test | Disclaimer code present on every estimate; the copy review and assistant test belong to later milestones | **Not met; unchanged** |

Verification at acceptance (2026-12-06): unit 924/924, e2e 1082/1082 against a rebuilt service, pytest 1015/1015, tsc, build, OpenAPI up to date, lint at the 11-warning baseline, schema diff none, ruff, traceability 977 requirements 0 problems, gitleaks clean (196 files). Mutation: backend 59 of 61 caught (2 equivalent), Python engine 204 of 220 sampled (92.7%), every survivor classified. Independent probe: all checks pass. Details: [M7.2-STAGE-E](M7.2-STAGE-E.md).

## 3. Next
Open owner items: TD-80 (rotate `FEMME_INTELLIGENCE_TOKEN` in `backend/.env`), DD-047 (clinical reviewers, to activate any fertility estimate), DD-016, DD-055, the commit plan. The next milestone on the roadmap is M7.3 (cycle analytics and calendar), which needs its own plan and the owner's approval before any work starts.
