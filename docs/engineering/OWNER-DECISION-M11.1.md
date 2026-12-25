# M11.1 Cross-condition data layer: acceptance record

**Decided by the owner on 2026-12-12.** The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched.

Milestone: M11.1 (P11, wave W6). Plan: [M11.1-PLAN](M11.1-PLAN.md) (SHA-256 `8e0b80291ecf55c8a8ef88d1ab9527b48dc3a306797684727f53717ead710340`). Stage records [A](M11.1-STAGE-A.md), [B](M11.1-STAGE-B.md), [C](M11.1-STAGE-C.md), [D](M11.1-STAGE-D.md). Design: [ADR-082](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`, after `1059c15`. Code-tree fingerprint (backend, intelligence, contracts, CI, compose) `7711b49b62678a688ccbea3d6efd89d300d3ad471573a2f14bc96762766f7591`, that of the fully green verification run (unit 1796, e2e 2206, Python 1268).

## 1. Owner decision
**"accept m11.1"**. Asked which end the 50,000 limit should cut before it was recorded, the owner chose **keep newest**; the change was made and verified first.

## 2. Status changes
| Item | Now |
|---|---|
| M11.1 | **Accepted** (synthetic data) |
| CXI-020, CXI-021, TML-019 | **AC** |
| ADR-082 | **Accepted** |

## 3. Not decided by this acceptance
TD-120 (two clock or timing dependent older tests), TD-121 (the whole history is read to build any window), TD-119, committing this work, and the M6.1 items left open in [OWNER-DECISION-M6.1](OWNER-DECISION-M6.1.md). Backup retention and DD-053 are under discussion.

## 4. What this acceptance does not mean
Nothing analyses anything yet (M11.2, M11.3): the layer assembles data and draws no conclusion. It has no route, so no person can see it in the app. Lifestyle, wellbeing, journal and daily-bleeding records are not read. Lab results given only as words carry no value. Vocabularies are not clinically reviewed. Synthetic data only: **not ready for real health data**.
