# M7.1 Findings and evidence store with recalculation: acceptance record

**Decided by the owner on 2026-12-07.** No commit, push, merge or deployment has been made; the development database was not touched.

Milestone: M7.1 (P7, wave W2). Plan: [M7.1-PLAN](M7.1-PLAN.md) (frozen 2026-12-06). Stage records [A](M7.1-STAGE-A.md), [B](M7.1-STAGE-B.md), [C](M7.1-STAGE-C.md), [D](M7.1-STAGE-D.md). Design: [ADR-061](DECISIONS.md).

## 1. Owner decision
**"you can actually mark m7.1 in w2 as accepted, as it is done and tested."**

## 2. Status changes
| Item | Before | Now |
|---|---|---|
| M7.1 | Tested | **Accepted** |
| ADR-061 | Proposed (acceptance with M7.1) | **Accepted** |
| TD-22 (generic outbox) | built, closes on acceptance | **Closed** |

## 3. Later the same day: requirements
Owner: **"yes mark its tested requirements accepted too."** INT-020, INT-007, OPS-030, OPS-026, HDF-022, GOV-029, GOV-033, CXI-046, CXI-041 and NFR-007 are **AC**. FND-033, INT-001 and INT-004 (in progress), FND-035, TEC-003 and INT-040 (implemented, not marked tested), DAT-008, DAT-023, OPS-025, OPS-027 and GOV-020 are unchanged. Section 4 below states what the first instruction had left alone.

## 4. Not changed by the first instruction
The instruction names the milestone only.
- **No requirement moved.** The stage D review said these need your decision at acceptance: INT-020, INT-007, OPS-030, OPS-026, HDF-022, GOV-029, GOV-033, CXI-046, CXI-041, NFR-007 (marked Tested); FND-033, INT-001, INT-004 (in progress). DAT-008 and DAT-023 are only partly delivered (M2.7), as is alerting (OPS-027, M6.5).
- DD-055 stays open; so do the M2.7 export and deletion hand-offs, R-36, R-37 and TD-76.

## 5. Evidence
Stage D (2026-12-06): 236 mutants (226 caught, 10 equivalent), independent probe with three defects fixed on approval; unit 850/850, end-to-end 1046/1046. The findings suites are part of every later full run, most recently 2026-12-07 17:17Z (end-to-end 1450/1450). That run is of the whole current code, not of M7.1 alone; TD-89 records one timing-sensitive test in the findings suite.
