# M13.1 AI platform foundation and privacy controls: acceptance record

**Decided by the owner on 2026-12-18:** "Yes, accept", answering "Do you accept M13.1 as described in the acceptance request, applying the proposed requirement statuses and moving ADR-098 to Accepted?". The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched. No key was used and no model was contacted.

[Acceptance request](M13.1-ACCEPTANCE-REQUEST.md), SHA-256 `a6702c69d0eb6fec6ec717334fae449d473623a4827aaef01d82c6d177d409df`. Code-tree fingerprint `6fef0c1012117b736f3634ddc44ff8ff4ba418514ce3e709717d8f603e6dc2a0` (unit 2322, end-to-end 2565, Python 1487; three of my M12.2 tests were fixed after the full run and passed).

## Decided
| Item | Now |
|---|---|
| M13.1 | **Accepted as built**: the headless foundation of FEMME AI, synthetic data, stand-in provider, no chat route, no screens. The tracker shows **Tested** with this note |
| ADR-098 | **Accepted** |
| AI-090, AI-092, AI-094, AI-095, DAT-026, INT-041, INT-042 | **AC within scope** |
| AI-091, AI-080, OPS-023 | **TS**: the signed provider terms, persistent metrics and alert delivery remain |
| CON-005, IDN-016 (parents) | **unchanged**: they are met when their children are, and IDN-084 and CON-042 (M13.2) are still planned; IDN-083 was already TS |
| IDN-084, AI-020 | stay **PL** (M13.2) |

## Stays open
No woman can use AI until reviewed AI consent policies are activated (they are placeholders); the Claude adapter has not run against the real service (needs your key); the provider's declared terms, data residency and the agreement are legal and open (DD-030); the memory guard is a draft; category defaults; retention periods are placeholders; conversations are plain text; the route sweep and local ports; work since commit `90e963f` is uncommitted and not in a backup. DD-016, DD-055, DD-022b and DD-047 stay OPEN, and DD-030 and DD-031 stay OPEN in the register: the plan's choices are answers for the build only.
