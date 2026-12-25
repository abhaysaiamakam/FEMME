# M2.4 Duplicate detection and reconciliation (backend): acceptance record

**Decided by the owner on 2026-12-08.** No commit, push, merge or deployment has been made; the development database was not touched.

Milestone: M2.4 (P2, wave W1). Plan: [M2.4-PLAN](M2.4-PLAN.md). Stage records [A](M2.4-STAGE-A.md), [B](M2.4-STAGE-B.md), [C](M2.4-STAGE-C.md), [D and E](M2.4-STAGE-D-E.md). Design: [ADR-071](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`. Code-tree fingerprint, as verified in stages D and E: `20d588d63078d56bf76bcda35920ae23b88bf71ace18b3b11f30e946889128c8`.

## 1. Owner decision
**"Accept M2.4 and close TD-98."**

## 2. Status changes
| Item | Before | Now |
|---|---|---|
| M2.4 | Planned | **Accepted** |
| ADR-071 | Proposed | **Accepted** |
| HDF-050 | IP | **AC** |
| HDF-053 | PL | **AC** |
| TD-98 | open | **Closed** |
| HDF-051, HDF-052, INP-090 (real imports, M16.1) | open | open |
| HDF-054 (screen, M4.3); HDF-055 to HDF-059, HDF-067 to HDF-069 (type reviews, M16.1) | PL | unchanged |

## 3. What this acceptance does not mean
The rules have only seen synthetic data and cannot be called accurate. No part of FEMME imports records yet. There is no screen. Speed margins are small for measurements and identical records ([D and E](M2.4-STAGE-D-E.md) section 2). **M2.7 export must include set-aside records.**

## 4. Not decided by this acceptance (unchanged)
R-08, R-42, TD-80, TD-86, TD-89 to TD-91, TD-93 to TD-97, DD-016, DD-022b, DD-047, DD-050, DD-055 to DD-057, and the commit plan for all uncommitted work.

## 5. Evidence
[M2.4-STAGE-D-E](M2.4-STAGE-D-E.md) section 3: unit 1333/1333, end-to-end 1613/1613, Python 1124/1124, every step exit 0.
