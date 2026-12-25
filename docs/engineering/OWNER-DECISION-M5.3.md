# M5.3 Extraction quality and evaluation: acceptance record

**Decided by the owner on 2026-12-09.** The M5.3 work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database and files were not touched. The accepted M8.2 work and M5.3 work are both still uncommitted.

Milestone: M5.3 (P5, wave W3). Plan: [M5.3-PLAN](M5.3-PLAN.md) (SHA-256 `c11d48f0fc1d47164974001594251b3ec9b852d219e547ed20a97fc442adb87b`). Stage records [A](M5.3-STAGE-A.md), [B](M5.3-STAGE-B.md), [C](M5.3-STAGE-C.md), [D](M5.3-STAGE-D.md). Design: [ADR-077](DECISIONS.md). Pipeline `femme-local-doc-intelligence/0.3.0`.

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`, after `20ee618`. Code-tree fingerprint `69cbdf3a0f5edf21e5f59d888c4d16dd3bcc765859c56162c30e8530176726c3`.

## 1. Owner decision
**"Accept M5.3"**, in answer to the question of [M5.3-STAGE-D](M5.3-STAGE-D.md) section 7 as restated after M5.6 was added: accepted **on documents we generated, with R-54 open**, and with DOC-068, DOC-070 and DOC-072 moved to M5.6.

## 2. Status changes
| Item | Now |
|---|---|
| M5.3 | **Accepted** |
| ADR-077 | **Accepted** |
| DOC-022, DOC-024, DOC-026, DOC-067, DOC-069, DOC-071 | **AC** |
| DOC-068, DOC-070, DOC-072 | moved to **M5.6** (planned) |
| DOC-023 | unchanged: names as printed; code mapping stays M5.5 |
| DOC-028, DOC-060, DOC-061 | kept as original source requirements (split parents, ADR-032) |
| DD-024 | decided in part (synthetic set); real-document thresholds are M5.6 |
| R-52, R-53 | open (mitigated); closure not decided here |
| R-54 | open |

## 3. What this acceptance does not mean
Not ready for real reports: every figure is on generated documents, by the author of the reader. Unstructured, photographed, handwritten, stamped, multi-column and non-English reports are unmeasured or unsupported; extraction is a first draft she must check. HIGH is a count of checks passed, not a probability. The CI gate job has not run on a CI server. No screen, no load test, no production deployment. Synthetic data only: **not ready for real health data**.

## 4. Not decided by this acceptance
Committing this work; the two public Commons files (folded into M5.6 step 1; nothing downloaded); R-48 to R-54, TD-111 to TD-114, DD-016, DD-022b, DD-047; M5.6's plan.

## 5. Evidence
[M5.3-STAGE-D](M5.3-STAGE-D.md) section 6: unit 1493/1493, end-to-end 2053/2053, Python 1262/1262; gate exit 0 in the service image; 38 mutation checks with no survivors; secret scan clean.
