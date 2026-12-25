# M8.1 Notification infrastructure: acceptance record

**Decided by the owner on 2026-12-08.** The M8.1 work was uncommitted at the decision (committed afterwards, see the task log); nothing was pushed, merged or deployed; the development database was not touched.

Milestone: M8.1 (P8, wave W3). Plan: [M8.1-PLAN](M8.1-PLAN.md). Stage records [A](M8.1-STAGE-A.md), [B](M8.1-STAGE-B.md), [C](M8.1-STAGE-C.md), [D](M8.1-STAGE-D.md). Design: [ADR-074](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`, after `6af6ae0`. Code-tree fingerprint `5ac4f512a8077afcea75f29e9a05b427190fc32db0e88ff91f5e35250dce975e`.

## 1. Owner decision
**"Accept M8.1"**, in answer to the recommendation of [M8.1-STAGE-D](M8.1-STAGE-D.md) section 7.

## 2. Status changes
| Item | Now |
|---|---|
| M8.1 | **Accepted** |
| ADR-074 | **Accepted** |
| NOT-002, NOT-010, NOT-011, NOT-012, NOT-014, NOT-015, NOT-017, PRO-020, INT-006, INP-104, IDN-041, IDN-104 (12) | **AC** |
| NOT-001, NOT-013 (parents) | unchanged, open |

Owner decisions during the build: email off by default for reminders and health insights; the wording approved without a support line; at most 3 new-device emails in 24 hours (amends D8).

## 3. What this acceptance does not mean
No real email provider, bounce handling or alerting; no screen; no reminders yet (M8.2, M8.3); wording not legally reviewed; at rollout every existing account gets one new-device notice. Synthetic data only.

## 4. Not decided by this acceptance (unchanged)
R-08, R-10, R-47, TD-107, DD-034, and committing this work.

## 5. Evidence
[M8.1-STAGE-D](M8.1-STAGE-D.md) section 6: unit 1363/1363, end-to-end 1875/1875, Python 1124/1124, every step exit 0.
