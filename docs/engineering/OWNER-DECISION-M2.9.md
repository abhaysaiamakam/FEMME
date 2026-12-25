# M2.9 Offline sync, server half (S3): acceptance record

**Decided by the owner on 2026-12-08.** No commit, push, merge or deployment has been made; the development database was not touched.

Milestone: M2.9 (P2, wave W1). Plan: [S3-OFFLINE-SYNC-PLAN](S3-OFFLINE-SYNC-PLAN.md). Stage records [A](M2.9-STAGE-A.md), [B](M2.9-STAGE-B.md), [C](M2.9-STAGE-C.md). Design: [ADR-073](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`. Code-tree fingerprint, as verified in Stage C: `164f1d6182b09280863f6688bbc6f81777fd9787addfc48e6583204debea6fe6`.

## 1. Owner decision
**"Accept M2.9"**, in answer to the recommendation of [M2.9-STAGE-C](M2.9-STAGE-C.md) section 6.

## 2. Status changes
| Item | Now |
|---|---|
| M2.9 | **Accepted** |
| ADR-073 | **Accepted** |
| PLT-017, PLT-018, PLT-019 | **AC** |
| PLT-013, PLT-014, PLT-015 | unchanged, open (M15.3) |

## 3. What this acceptance does not mean
No mobile client exists. The protection applies only to requests that declare themselves offline; others keep last-write-wins (TD-106). There is no feed of server changes. Synthetic data only.

## 4. Not decided by this acceptance (unchanged)
R-08, TD-106, DD-043, and the commit plan for all uncommitted work.

## 5. Evidence
[M2.9-STAGE-C](M2.9-STAGE-C.md) section 5: unit 1355/1355, end-to-end 1842/1842, Python 1124/1124, every step exit 0.
