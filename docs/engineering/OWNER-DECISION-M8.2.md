# M8.2 Medication reminders: acceptance record

**Decided by the owner on 2026-12-09.** The M8.2 work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched.

Milestone: M8.2 (P8, wave W3). Plan: [M8.2-PLAN](M8.2-PLAN.md) (SHA-256 `e6c6439cf90ad31ba7a2023c93cce1f8e52eca9fd93a298583e95573abd6cedc`). Stage records [A](M8.2-STAGE-A.md), [B](M8.2-STAGE-B.md), [C](M8.2-STAGE-C.md), [D](M8.2-STAGE-D.md). Design: [ADR-078](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`, after `20ee618`. Code-tree fingerprint `37633cb621c4efd9c243ad2b1fd2c0dde29bea5c9758ce400c6da116f669225b`.

## 1. Owner decision
**"Accept M8.2"**, in answer to the recommendation of [M8.2-STAGE-D](M8.2-STAGE-D.md) section 8, with the three interpretations put to the owner: quiet hours hold the email only; "missed" is written only if she switches it on; the wording review covered backend text only.

## 2. Status changes
| Item | Now |
|---|---|
| M8.2 | **Accepted** |
| ADR-078 | **Accepted** |
| MED-030 to MED-035, MED-053, NOT-018 | **AC** |
| NOT-013 (parent) | **AC**, completed with NOT-017 and NOT-018 |
| R-51, TD-113, TD-114 | recorded, open |

## 3. What this acceptance does not mean
No push, screen or real email provider; not a dependable medication alarm; wording and rules not clinically or legally reviewed; not tested on real devices or under load. Synthetic data only: **not ready for real use**.

## 4. Not decided by this acceptance
R-47, R-51, TD-113, TD-114, DD-034, and committing this work.

## 5. Evidence
[M8.2-STAGE-D](M8.2-STAGE-D.md) section 4: unit 1482/1482, end-to-end 2045/2045, Python 1163/1163; secret scan clean.
