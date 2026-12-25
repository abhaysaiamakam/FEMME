# M10.6 Endometriosis and M10.7 Adenomyosis: partial acceptance record

**Decided by the owner on 2026-12-13:** "Yes, accept both", answering "Do you accept M10.6 and M10.7 on those terms, with daily bleeding left out of the summary?". The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched.

Plan: [M10.6-M10.7-PLAN](M10.6-M10.7-PLAN.md) (SHA-256 `8093c97e7e4cc943a1982bb2cfaa55771635c90c3b359978340b574c982d4508` at freeze). Records: [A](M10.6-M10.7-STAGE-A.md), [B](M10.6-M10.7-STAGE-B.md), [C](M10.6-M10.7-STAGE-C.md), [D](M10.6-M10.7-STAGE-D.md). Code-tree fingerprint `fa75b847c1510ec6acb0b729f231ff17c11f41cd9f9989ca416c16958c28155f` (unit 2064, e2e 2306, Python 1372, all green).

## Decided
| Item | Now |
|---|---|
| M10.6, M10.7 | Each **partially accepted**: built and tested; no pack is signed. The tracker shows Tested with this note |
| CND-END-001, 004, 005, 009, 010, 014 | **AC within scope**: synthetic data, preview only |
| CND-ADN-002 to 007, 009, 010 | **AC within scope** |
| ADR-089 | **Accepted** |
| Changes to accepted work (Stage D) | **Approved** |
| Daily bleeding in the adenomyosis summary | **Left out.** The M7.4 guarantee stands: no analysis reads daily bleeding |

## Stays open
CND-END-002, 003, 006, 007, 008, 011, 012, 013, 015; CND-ADN-001, 008, 011. DD-047, R-58. No warnings for severe pain or heavy bleeding, so neither module may reach a real user. No sharing or screens.

Synthetic data only; nothing is clinically reviewed.
