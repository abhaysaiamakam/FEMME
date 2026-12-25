# M13.3 AI safety layer and evaluation harness: acceptance record

**Decided by the owner on 2026-12-18:** "accept", in reply to "Do you accept M13.3 as described in the acceptance request, applying the proposed requirement statuses and moving ADR-100 to Accepted?". The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched. No key was used and no real model was contacted.

[Acceptance request](M13.3-ACCEPTANCE-REQUEST.md), SHA-256 `3d2d6eb3743f77abb363faaedde5c98ef843c019e6e1528493a1ee5ec4bbe8c3`. Frozen plan SHA-256 `542fd292188354e9194996e8f97738d7ef5bbdf3a73a240bf4e93ab3fcd3b937`, unchanged. Code-tree fingerprint `42f36cdefd2e55fa16a3600e3decc132d480279e707964dce3946ddc25736174` (unit 2607, end-to-end 2681 with 1 skipped, Python 1487).

## Decided
| Item | Now |
|---|---|
| M13.3 | **Accepted as built**: the safety layer and evaluation harness, synthetic data, stand-in model, no screens. Tracker **Tested** with this note |
| ADR-100 | **Accepted**, including the refinement the evaluation forced: model free text only about her own records and only in words those records hold, everything else a code for a fixed sentence FEMME wrote |
| AI-060, AI-063, AI-071, AI-072, AI-073, DOC-064, AI-081 | **AC within scope** |
| AI-061, AI-062, AI-012, AI-052, FND-034, MED-050, MED-052, INT-012, AI-096, SAF-012, AI-074 | **TS** |
| DD-029 | the sizes and thresholds in plan D12 are the owner's decision for **text AI**; image and other AI categories stay open |

## Stays open
No real model tested (the live evaluation needs the owner's key); urgent and crisis rules, guidance, fixed sentences and datasets are engineering drafts needing clinical review (DD-047); no route, so no woman can use AI; AI consent policies are placeholders; English only; tools arrive in M13.6; work since commit `1210c16` is uncommitted and not in a backup. DD-016, DD-055, DD-022b and DD-047 stay OPEN.
