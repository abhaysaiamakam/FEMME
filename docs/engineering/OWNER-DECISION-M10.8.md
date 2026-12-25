# M10.8 PMDD module: partial acceptance record

**Decided by the owner on 2026-12-13:** "Yes, accept M10.8", answering "Do you accept M10.8 in part on those terms, including the on-request summary, the help route changes and ADR-091?". The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched.

Plan: [M10.8-PLAN](M10.8-PLAN.md) (frozen). Records: [A and B](M10.8-STAGES-A-B.md), [C](M10.8-STAGE-C.md), [D](M10.8-STAGE-D.md). Code-tree fingerprint `1c33a2ad8455654fef05e124206cf29c19c339e55a73e5609ad101920d7033f4` (unit 2083, e2e 2327, Python 1372, all green).

## Decided
| Item | Now |
|---|---|
| M10.8 | **Partially accepted**: built and tested; no crisis path; no pack is signed. The tracker shows Tested with this note |
| CND-PMD-006, 010 | **AC within scope**: synthetic data, preview only; 010 as data, no screen |
| Monthly summary worked out on request, not stored as a finding | **Approved** change to the plan |
| Help route and publishing check for help resources | **Confirmed** as built |
| ADR-091 | **Accepted** |

## Stays open
CND-PMD-001 to 005, 007 to 009, 011 to 013. **No crisis path: nothing detects or responds to self-harm, so the module must not reach a real user.** No help number is published or verified; someone must be named to check them every six months. DD-047.

Synthetic data only; nothing is clinically reviewed.
