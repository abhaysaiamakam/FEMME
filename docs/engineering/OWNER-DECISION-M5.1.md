# M5.1 Encrypted private storage: acceptance record

**Decided by the owner on 2026-12-08.** The M5.1 work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database and files were not touched.

Milestone: M5.1 (P5, wave W3). Plan: [M5.1-PLAN](M5.1-PLAN.md), amended A1 to A4 (SHA-256 after amendment `f742464989ba25dd9b3290bdd7280abd5090a9d9750dd13ddeee87668a63c341`). Stage records [A](M5.1-STAGE-A.md), [B](M5.1-STAGE-B.md), [C](M5.1-STAGE-C.md), [D](M5.1-STAGE-D.md). Design: [ADR-075](DECISIONS.md). Runbook: [KEY-MANAGEMENT](KEY-MANAGEMENT.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`, after `1de0bfa`. Code-tree fingerprint `4bf28cfdfe82a8001c042e1294209c9e3fb404418e7c4a19788c2cec23079482`.

## 1. Owner decision
**"fix the things/problems with u reported and also fix d7 and then accept and close m5.1"**, in answer to the recommendation of [M5.1-STAGE-D](M5.1-STAGE-D.md), then these choices: scan in development too; merge the Redis fix; keep accepting password-protected PDFs; move the open requirements to M6.5.

## 2. Status changes
| Item | Now |
|---|---|
| M5.1 | **Accepted** (closed) |
| ADR-075 | **Accepted** |
| DOC-065, SEC-014, DOC-010 (3) | **AC** |
| DOC-004, SEC-021, DOC-066, DAT-022, DAT-042, SEC-020, SEC-022 (7) | open, **moved to M6.5** |
| R-06, TD-108, TD-109, TD-110 | **Closed** |
| R-48, R-49, TD-111 | recorded, open |

## 3. What this acceptance does not mean
No object storage, cloud key service or production deployment; no external cryptographic review; no load test; the real scanner is not part of CI; documents travel unencrypted between the application, the scanner and the intelligence service. **Not ready for real health data.**

## 4. Not decided by this acceptance
DD-049, DD-053, TD-111, and committing this work.

## 5. Evidence
[M5.1-STAGE-D](M5.1-STAGE-D.md) section 8: unit 1449/1449, end-to-end 1913/1913, Python 1124/1124; secret scan clean.
