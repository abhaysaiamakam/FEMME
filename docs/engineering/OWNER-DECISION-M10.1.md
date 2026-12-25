# M10.1 Lifestyle and wellbeing records (headless backend half): acceptance record

**Decided by the owner on 2026-12-07.** No commit, push, merge or deployment has been made; the development database was not touched.

Milestone: M10.1 (P10, wave W2). Plan: [M10.1-PLAN](M10.1-PLAN.md) (frozen 2026-12-07). Stage records [A](M10.1-STAGE-A.md), [B](M10.1-STAGE-B.md), [C](M10.1-STAGE-C.md), [D](M10.1-STAGE-D.md), [E](M10.1-STAGE-E.md). Design: [ADR-067](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`. Code-tree fingerprint, identical to the one verified in stage E: `5352afa27d579b698902c5cc5b0c7ba47eada6e3fe065527fc6536bc647d5407`.

## 1. Owner decision
**"Accept, then fix R-43"**, answering the stage E request (accept M10.1, with R-43 fixed next). The request asked to confirm the reading of WEL-042 and listed it among the requirements to move; the acceptance is recorded as confirming that reading. **Correct me if you meant otherwise.**

## 2. Status changes
| Item | Before | Now |
|---|---|---|
| M10.1 | Planned | **Accepted** |
| ADR-067 | Proposed | **Accepted** |
| WEL-001, 002, 031, 038, 040, 042, 044; TML-004; INP-111, 113, 115, 117, 119 | PL | **AC** |
| CND-GEN-003, FER-013, WEL-009, 010, 020, 030, INP-012, 015 to 018 | PL | PL (open) |
| R-43 | open | fix authorised (separate record) |

**WEL-042 reading:** "owner-only" means written only by her; mood, energy and fatigue entries are readable by others only through her explicit `WELLBEING` share (D5). The journal is hers alone.

## 3. Not decided by this acceptance (unchanged)
R-08, R-42 (**release blocker for real users until M3.4**), TD-80, TD-86, TD-89, TD-90, TD-91, TD-92, DD-016, DD-022b, DD-037, DD-047, DD-055, the HDF-017 and HDF-003 choice, and the commit plan for all uncommitted work.

## 4. Evidence
[M10.1-STAGE-E](M10.1-STAGE-E.md) section 5: unit 1296/1296, end-to-end 1384/1384, Python 1124/1124, every step exit 0; probe, mutation checks (102 of 108; 6 equivalent) and measurements.
