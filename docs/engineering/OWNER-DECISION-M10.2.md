# M10.2 Condition module framework: partial acceptance record

**Decided by the owner on 2026-12-13:** "M10.2 is approved in principle for partial acceptance. Rerun full E2E and Python tests on the final code tree and share results with the fingerprint." and "If verification is clean, record M10.2 as partially accepted, CND-GEN-005 and DAT-007 within scope, and ADR-085 as accepted." The verification was clean, so this records it. Nothing was committed, pushed, merged or deployed; the development database was not touched.

Plan: [M10.2-PLAN](M10.2-PLAN.md) (SHA-256 `e62bc6faf3097f4d049e6a5e3359d5ccb3aa1526e52057a87e0d161961317322`). Records: [A](M10.2-STAGE-A.md), [B](M10.2-STAGE-B.md), [C](M10.2-STAGE-C.md), [D](M10.2-STAGE-D.md).

## Verification the decision rests on
Full run of 2026-12-13 05:42 to 05:53 UTC on the final code tree: unit 2044/2044 (145 files), end to end 2259/2259 (165 files), Python 1372 passed; tsc, build, OpenAPI check, schema diff, ruff, trace and gitleaks clean; lint at the 11-warning baseline. Code-tree fingerprint, identical before and after the run: `1d32bb8106007bded5d92af8a05f73f888d101eeaf3366e1929baf5323bb4b7d`.

## Decided
| Item | Now |
|---|---|
| M10.2 | **Partially accepted**, as the framework only. The tracker has no such status, so it shows Tested with this note |
| CND-GEN-005 | **AC**: conditions are created only from her own requests (test) |
| DAT-007 | **AC within scope**: the framework's condition report export, proven with a synthetic definition; no real module's report exists yet |
| ADR-085 | **Accepted** |

## Stays as it was
- **Open:** CND-GEN-001, CND-GEN-002, CND-GEN-006, TML-003, FND-010, FND-024.
- A condition written in words the vocabulary does not know ("Chronic migraine") is not recognised (TD-124).
- A report answer holds at most 500 items per section; her export holds all.
- **Clinical:** no condition definition, content, rule or pack ships or is approved; preview runs only in development and test and is marked not clinically reviewed (R-58, DD-047).
- **Sharing:** the page and report are for her only; doctor sharing and PDF wait for W5.

Synthetic data only; nothing is clinically reviewed.
