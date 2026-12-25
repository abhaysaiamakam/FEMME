# M8.3 Check-ins and tracking reminders: acceptance record

**Decided by the owner on 2026-12-11.** The M8.3 work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database and files were not touched. The accepted M8.2, M5.3 and M8.3 work is uncommitted.

Milestone: M8.3 (P8, wave W3). Plan: [M8.3-PLAN](M8.3-PLAN.md) (SHA-256 `729bab645476c492da7b8a5909faaf9aa37a48d10bff8c4fb97be7401676fae7`). Stage records [A](M8.3-STAGE-A.md), [B](M8.3-STAGE-B.md), [C](M8.3-STAGE-C.md), [D](M8.3-STAGE-D.md). Design: [ADR-079](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`, after `20ee618`. Code-tree fingerprint `0d338d92c0891cfda86b0ee44f3dd4e1769cc201967d3a94046ab69844397263`.

## 1. Owner decision
**"Accept, not D15"**, in answer to [M8.3-STAGE-D](M8.3-STAGE-D.md) section 5: M8.3 is accepted, and the new decision D15 (letting the inactivity check count the dates of sleep, activity, food, drinks, wellbeing and daily-bleeding records) is **declined**. The reader limits set by M7.4 and M10.1 G4 stand unchanged.

## 2. Status changes
| Item | Now |
|---|---|
| M8.3 | **Accepted** |
| ADR-079 | **Accepted** |
| PRO-001, PRO-002, PRO-004, PRO-005, PRO-010, PRO-030, WEL-036, FER-012, FND-037, IDN-093 | **AC** |
| IDN-022 | unchanged (parent; completes with IDN-092) |
| D15 | **declined**: the inactivity check counts only symptom, cycle, reproductive-observation, measurement and dose records, answered check-ins and changes to an active check-in |

## 3. What this acceptance does not mean
No push and no mobile app (M15.1): check-ins are not a dependable alarm. No screen. The wording is not legally or clinically reviewed. FER-012 has fixed-time reminders only; cycle-aware timing waits for the fertility milestone. **Known limit, accepted with D15 declined:** someone who only logs sleep, activity, food, drinks, wellbeing or daily bleeding, and answers no check-in, can receive the inactivity message (at most once in 30 days) though she is logging. No load test; no production deployment. Synthetic data only: **not ready for real health data**.

## 4. Not decided by this acceptance
Committing this work; push (DD-034); the wording review; the profile prompts of IDN-093 (they will meet the gate).

## 5. Evidence
[M8.3-STAGE-D](M8.3-STAGE-D.md) section 4: unit 1540/1540, end-to-end 2147/2147, Python 1262/1262; secret scan clean; 79 mutation checks across the stages, one equivalent mutant remaining.
