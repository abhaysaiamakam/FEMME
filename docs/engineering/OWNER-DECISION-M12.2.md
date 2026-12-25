# M12.2 Pregnancy journey: acceptance record

**Decided by the owner on 2026-12-18:** "Yes, accept", answering "Do you accept M12.2 as described in the acceptance request, applying those requirement statuses and moving ADR-097 to Accepted?". The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched.

[Acceptance request](M12.2-ACCEPTANCE-REQUEST.md), SHA-256 `ff4f8735b6caf2e4b98ae78ef87323cc16f18b42cd872729237dd7e36dc30915`. Code-tree fingerprint `d28d629fcbdb45a46fa195785c5bb496e9cb5eb3a435d3734609114e8f0636d7` (unit 2269, end-to-end 2532, Python 1487; the route sweep passed on a rerun after a local-port failure).

## Decided
| Item | Now |
|---|---|
| M12.2 | **Accepted as built**: headless backend half, synthetic data, no screens. The tracker shows **Tested** with this note |
| ADR-097 | **Accepted** |
| PRG-010, PRG-011, PRG-012, PRG-014, PRG-016, PRG-017, PRG-018, PRG-019, TML-005 | **AC within scope**: synthetic data, no screens; the dating rules, markers and categories stay unreviewed drafts (DD-047) |
| PRG-001 | **TS**: the journey exists as a backend; screens and content remain |

## Stays open
Clinical review of every draft list and rule (DD-047); no screens; photo limits 50 and 200 are engineering defaults; the route sweep and local ports (needs the owner's approval to change, passed over); work since commit `90e963f` is uncommitted and not in a backup. DD-016, DD-055, DD-022b and DD-047 stay OPEN.
