# M11.2 Relationship and feature engine: acceptance record

**Decided by the owner on 2026-12-12:** "Accept M11.2". The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched.

Milestone: M11.2 (P11, wave W6). Plan: [M11.2-PLAN](M11.2-PLAN.md) (SHA-256 `32e67b7473be2e12d4bc54b0556ddf2b4871b029b52d595d1a6eaa48def3c7ea`). Stage records [A](M11.2-STAGE-A.md), [B](M11.2-STAGE-B.md), [C](M11.2-STAGE-C.md). Design: [ADR-083](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`, after `1059c15`. Code-tree fingerprint `32bc4339e0c989c7daa9690362707bbab1ba69c4fa9b76ca35a91d99e3f8c72f`, that of the all-green verification run (unit 1882, e2e 2226, Python 1268).

## 1. Status changes
| Item | Now |
|---|---|
| M11.2 | **Accepted** (synthetic data and synthetic relationships) |
| CXI-022 | **AC** |
| ADR-083 | **Accepted** |

## 2. Not decided by this acceptance
The reviewer points in Stage C (phase model, pregnancy cycles, contraception, missed periods, what a condition input asks); the draft relationship documents (D8, not written); DD-047, DD-016 and DD-028 stay open; TD-120, TD-121, TD-122; committing this work.

## 3. What this acceptance does not mean
**No relationship is approved**, so the engine produces nothing in production. It analyses no trend and compares nothing (M11.3) and shows nothing to anyone (M11.4, screens). Sleep, stress and food relationships cannot run (M10.1 D5). Nothing is clinically reviewed. Synthetic data only: **not ready for real health data**.
