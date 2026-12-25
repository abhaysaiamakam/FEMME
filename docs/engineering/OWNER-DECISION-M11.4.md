# M11.4 Evidence and reproducibility layer: partial acceptance record

**Decided by the owner on 2026-12-13:** "Yes, accept M11.4", answering "Do you accept M11.4 as partially accepted, keeping the sleep view and the period as built?". The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched.

[Acceptance request](M11.4-ACCEPTANCE-REQUEST.md). Code-tree fingerprint `5946e48b994affc1888b281e113df8255a95381e45d689ef2183315180fd5e82` (unit 2102, e2e 2400, Python 1383, all green).

## Decided
| Item | Now |
|---|---|
| M11.4 | **Partially accepted**: backend half, synthetic data, no screens. The tracker shows Tested with this note |
| Sleep view | Stays: she sees her own durations; nothing stored or concluded |
| Period a relationship looks over | First day any of its inputs was recorded, to the day of calculation |

## Decided afterwards
**"Yes, approve both"** (2026-12-13), answering "Do you approve those requirement statuses and mark ADR-094 as Accepted?".

| Item | Now |
|---|---|
| CXI-030, CXI-031, CXI-032, CXI-063, INP-084, FND-012, FND-031 | **AC within scope**: synthetic data, no screens |
| CXI-033, FND-032 | **TS**: no safety evaluation or wording review |
| CXI-034, INP-080, INP-081, INP-082, INP-083, CLN-026 | **TS**: screens, charts or report not built |
| ADR-094 | **Accepted** |

## Stays open
Screens, charts and wording review; no approved relationship and nothing asks for relationship findings (M11.5); the doctor report (M9.3); TD-128; TD-129 (fix before any real person's data is held); R-08; R-56; legal review of deletion (M6.4).
