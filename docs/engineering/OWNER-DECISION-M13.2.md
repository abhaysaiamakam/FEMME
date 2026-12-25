# M13.2 Orchestrator and permission-aware retrieval: acceptance record

**Decided by the owner on 2026-12-18:** "Yes,accept", answering "Do you accept M13.2 as described in the acceptance request, applying the proposed requirement statuses and moving ADR-099 to Accepted?". The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched. No key was used and no model was contacted.

[Acceptance request](M13.2-ACCEPTANCE-REQUEST.md), SHA-256 `e46012405dcb74334c7e24597d73bb425eaafd0ffa1bc76948bfef1b0b7803c5`. Frozen plan SHA-256 `83f95ccf4b850cf0243882753e0fa440a652cdc2f60cf49ac7fa8604a4126df3` and amendment 1 SHA-256 `609bfd956f840c39d18a5871e52e918fe7fccab4e6ad45b273d46d6546569943`, both unchanged. Code-tree fingerprint `a712125b99e0683587f3ddc8dea0ffcf09d2ec95ab0e52267b523c1880a75f8f` (unit 2429, end-to-end 2648, Python 1487, all green on the clean rerun).

## Decided
| Item | Now |
|---|---|
| M13.2 | **Accepted as built**: the headless orchestration and retrieval layer of FEMME AI, synthetic data, no model, no screens. The tracker shows **Tested** with this note |
| ADR-099 | **Accepted** |
| INT-010, FND-042, AI-026, INT-013, AI-020, AI-021, CON-042, IDN-084, IDN-095, IDN-091, WEL-043 | **AC within scope** |
| INT-011, AI-011, INT-037, AI-023, HDF-061 | **TS**: the safety and evidence checks, the explanation and uncertainty wording and calculation routing are M13.3 and M13.4 |
| CON-005, IDN-016, IDN-007, IDN-023 (parents) | **TS**: both children of each are now at least TS |
| AI-095 | stays **AC** (now also covers each retrieval) |

## Stays open
No model, no assistant, no chat route; no woman can use AI until reviewed AI consent policies are activated; lifestyle, mood, sleep and the journal stay withheld (D1); PMDD days, fertility attempts, bleeding days and life stage are not readable (M13.9); the drafts are English engineering drafts; the assistant's loop framework is undecided; two accepted tests wobble at the top of the hour; work since commit `1210c16` is uncommitted and not in a backup. DD-016, DD-055, DD-022b and DD-047 stay OPEN; DD-030 and DD-031 stay OPEN in the register; DD-029 (evaluation sizes and thresholds, M13.3) is OPEN.
