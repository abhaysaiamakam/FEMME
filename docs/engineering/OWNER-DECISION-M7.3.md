# M7.3 Cycle analytics and calendar (headless backend half): acceptance record

**Decided by the owner on 2026-12-06.** The decision is in section 1. No commit, push, merge or deployment has been made.

Milestone: M7.3 (P7). Plan: [M7.3-PLAN](M7.3-PLAN.md) (frozen; amendments in its section 13: the order of M7.3 before M10.1, trend alpha 0.05, the legacy constant left until M3.5), owner decisions D1 to D16 (2026-12-06).

Evidence trail: [milestone tracker](../roadmap/MILESTONE-TRACKER.md); [task log](README.md); stage records [A](M7.3-STAGE-A.md), [B](M7.3-STAGE-B.md), [C](M7.3-STAGE-C.md), [D](M7.3-STAGE-D.md), [E](M7.3-STAGE-E.md) (probes, mutation checks, measurements, exit review); [risk register](RISKS-AND-DEBT.md); [decision log](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation` (nothing committed or pushed). Code-tree fingerprint (SHA-256 over `backend`, `intelligence`, `contracts`, `.github`): `4ca513b1be40eed4906f0c4667effc6cc5e8a73bec5976bca109a8969222421c`.

## 1. Owner decision: acceptance (2026-12-06)

**Decision (owner, 2026-12-06):** "Accept M7.3."

Applied as the acceptance of the milestone and of the requirements whose stated criterion is verified below, on the pattern of the M3.1 and M7.2 acceptances. Anything the decision did not name, and anything whose criterion is not met, is left as it was.

| Item | Status before | Status now |
|---|---|---|
| M7.3 Cycle analytics and calendar | Planned | **Accepted** |
| ADR-063 Cycle analytics, patterns and calendar | Proposed (owner-approved as written) | **Accepted** |
| REP-003 Cycle length from accepted records | IP | **AC** |
| REP-007 Cycle history | IP | **AC** |
| REP-008 Historical trends | PL | **AC** |
| REP-034 Cycle length trends | PL | **AC** |
| REP-035 Historical variability | IP | **AC** |
| REP-036 Reproductive patterns, evidence-linked | PL | **AC** |
| REP-042 Calendar data contract | PL | **AC** |
| REP-043 Variability metrics and flag mechanism | PL | **AC** |
| REP-045 Phase mapping | PL | **AC** |
| TD-81 Date helper of M7.2 | Resolved | **Closed** |
| **REP-004, REP-006, REP-033** (parents) | IP, PL, PL | **Unchanged** |
| REP-044 Flag activation (M3.5) | PL | **PL, unchanged** |

Not changed by acceptance, and not accepted as deferred risks: **DD-016** and **DD-055** (open); **DD-047** (clinical reviewers: the variability flag, estimated phases and every estimate stay inactive without a reviewed rule); **R-08**; **R-38** (synthetic evaluation is not clinical validation); **R-39** (patterns and trend directions can be over-read); **TD-80** (the exposed test token's twin in `backend/.env`, the owner's file); **TD-82** (two row caps not exercised at their exact edge end to end); the legacy 7-day constant in `policy.py` (until M3.5); the four synthetic staff accounts left in `femme_test`; the commit plan for the uncommitted work. No milestone other than M7.3 and no phase changed status.

## 2. Acceptance evidence

| Requirement | Criterion | Evidence | Result |
|---|---|---|---|
| REP-003 | Computed lengths match golden fixtures; excluded records reported with reasons | Hand-worked fixtures (leap year, year end, a 604-day gap) shared by the service and the backend; every exclusion reason; naive reference on 60 random histories; independent probe over 600 | Met |
| REP-007 | History API returns ordered cycles with computed lengths and exclusion reasons | `GET /health/cycles/history` with provenance, graceful degradation when the service is down (e2e `cycle-analytics`) | Met |
| REP-008, REP-034 | Trend output with method, period and data-quality fields; change over time | `GET /health/cycles/trends`: Theil-Sen slope, exact Mann-Kendall p-value (checked against brute force), alpha 0.05, change over the window, half medians; false alarms 3 to 5 in 100 on seeded cohorts | Met |
| REP-035 | Variability across full history windows | Windows of 6, 12, 24 cycles and all history against a naive reference | Met |
| REP-036 | Patterns stored as findings with supporting records | `cycle-patterns` analysis, one finding per kind with evidence IDs, under the new `CYCLE_INSIGHTS` consent, consent-gated first computation, stale never current | Met |
| REP-042 | Estimated days never styled like recorded days; labels distinguish them | Recorded and estimated entries are different types with disjoint label codes; stale estimates listed without dates; her time zone (the UI itself is REP-006) | Met |
| REP-043 | Metrics with version and data-quality fields; flag only from a rule | Always the metrics; `FLAG_INACTIVE` without an approved rule, evaluated with one (synthetic rule in tests, retired afterwards) | Met |
| REP-045 | Labels carry an estimated flag and a method version | MENSTRUAL from recorded periods; other phases only with current estimates; never from a fixed cycle day; pregnancy suppresses | Met |
| REP-004 | Variability flag | Parent: needs REP-044 (M3.5, DD-047) | **Not met; stays open** |
| REP-006 | Calendar view, visually distinct, screen-reader labels | Parent: the view is UI-gated (frontend deferred); the data contract is REP-042 | **Not met; stays open** |
| REP-033 | Cycle phases as estimated labels per day | Parent: estimated phases need REP-041 (M3.5) and a reviewed fertility rule | **Not met; stays open** |

Verification at acceptance (2026-12-06): unit 1036/1036, e2e 1128/1128 against the rebuilt service, pytest 1124/1124, tsc, build, OpenAPI up to date (119 paths), lint at the 11-warning baseline, schema diff none, ruff, traceability 981 requirements 0 problems, gitleaks clean (301 files). Mutation: Python analytics 110 of 116, backend at least 203 of 230, every survivor classified. Independent probes pass. Details: [M7.3-STAGE-E](M7.3-STAGE-E.md).

## 3. Next
Open owner items: TD-80 (rotate `FEMME_INTELLIGENCE_TOKEN` in `backend/.env`), DD-047, DD-016, DD-055, DD-022 (needed for M2.3, then M10.1, then M7.4), the commit plan. M7.4 needs M10.1, which needs M2.3. The next W2 milestone is therefore blocked on a decision, not on work: the options are to decide DD-022 and plan M2.3, or to take a different unblocked milestone from the backend, intelligence and AI plan, each needing its own plan and your approval before any work starts.
