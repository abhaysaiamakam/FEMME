# M2.7 Data rights v1 (backend): acceptance record

**Decided by the owner on 2026-12-08.** No commit, push, merge or deployment has been made; the development database was not touched.

Milestone: M2.7 (P2, wave W1). Plan: [M2.7-PLAN](M2.7-PLAN.md). Stage records [A](M2.7-STAGE-A.md), [B](M2.7-STAGE-B.md), [C](M2.7-STAGE-C.md), [D](M2.7-STAGE-D.md), [E](M2.7-STAGE-E.md), [F](M2.7-STAGE-F.md). Design: [ADR-059 and ADR-060](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`. Code-tree fingerprint, as verified in Stage F: `dc9c769826d7dd974abfa8946a7f95b83d02a2e764a5f632b4ab0db05dbd63f2`.

## 1. Owner decision
**"Accept M2.7 as recommended."** The recommendation is [M2.7-STAGE-F](M2.7-STAGE-F.md) sections 4 and 5.

## 2. Status changes
| Item | Now |
|---|---|
| M2.7 | **Accepted**, as a backend milestone |
| ADR-059, ADR-060 | **Accepted** |
| DAT-003, 004, 005, 006, 021, 023, 024, 025, 030, 031, 041, 043; IDN-076, 081, 103, 105; NFR-008; HDF-070; SEC-071; GOV-016 (20) | **AC** |
| GOV-015, GOV-017 | stay open: data owners to be named; staff screen |
| DAT-001, DAT-040, IDN-039, IDN-040, IDN-075, FND-019, HDF-013 | stay open |

## 3. What this acceptance does not mean
No real patient data: storage and export archives are unencrypted (R-06) and Gate G2 is not passed (R-08). Retention periods and legal bases are not legally reviewed (R-27). There is no screen. **A legal hold does not stop her deleting single records or documents** (R-45). The other differences from the plan are in [Stage F](M2.7-STAGE-F.md) section 2.

## 4. Not decided by this acceptance (unchanged)
R-06, R-08, R-10, R-27, R-29, R-42, R-44, R-45; TD-25, TD-29, TD-55, TD-68, TD-80, TD-86, TD-89 to TD-91, TD-93 to TD-97, TD-99 to TD-103; DD-016, DD-022b, DD-047; DAT-008; the commit plan for all uncommitted work.

## 5. Evidence
[M2.7-STAGE-F](M2.7-STAGE-F.md) section 3: unit 1346/1346, end-to-end 1711/1711, Python 1124/1124, every step exit 0 once the Stage F record existed (its link was the one earlier failure).
