# M13.4 Assistant v1: acceptance record

**Decided by the owner on 2026-12-19:** "Accept M13.4", in reply to "Do you accept M13.4 as described in the acceptance request, applying the proposed requirement statuses and moving ADR-101 and ADR-102 to Accepted?". The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched. No key was used and no real model was contacted.

[Acceptance request](M13.4-ACCEPTANCE-REQUEST.md), frozen [plan](M13.4-PLAN.md) SHA-256 `94e05ccdf24b9cc0066eff82ea1ca67ff13ae1742c1e92449af45983a6580ee1`, unchanged. Code-tree fingerprint `e8547c3aa7e4fb4b84d8cc3952feeb13a8384fa01b6ec4563164cca9a5d04104` (unit 2749, end-to-end 2708 passed with 1 skipped, Python 1487).

## Decided
| Item | Now |
|---|---|
| M13.4 | **Accepted as built**: the assistant's backend, synthetic data, stand-in model, no screens. Tracker **Tested** with this note |
| ADR-101 | **Accepted**: no agent loop and no graph framework in v1; reopened by M13.6 |
| ADR-102 | **Accepted**: conversation routes, reviewed explanations, honest model-free answers, the visit sheet, structured reading of reports under their own consent, feedback by code |
| AI-001, AI-005, AI-009, AI-040, AI-093, INT-035, INT-036 | **AC within scope** |
| AI-002, AI-022, AI-024, AI-003, AI-004, AI-006, AI-008, CXI-042, CXI-043, CXI-044, MED-054, AI-039 | **TS** |
| AI-097, AI-025 | unchanged (AI-097 covers voice, images and actions) |

## Stays open
No real model tested (the live evaluation needs the owner's key); no reviewed explanations or glossary published (DD-047); real OCR output untested; the new consent kind's text and the AI consent policies are drafts, so no woman can switch AI on yet; English only; voice, logging and tools are M13.8, M13.5 and M13.6; work since commit `1210c16` is uncommitted and not in a backup. DD-016, DD-055, DD-022b and DD-047 stay OPEN.
