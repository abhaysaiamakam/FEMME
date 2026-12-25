# M6.1 Threat model and security assessment: acceptance record

**Decided by the owner on 2026-12-12.** The M6.1 work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database and files were not touched.

Milestone: M6.1 (P6, wave W4), built on the local stack with synthetic data. Plan: [M6.1-PLAN](M6.1-PLAN.md) (SHA-256 `25e6ceb5b386b76f06715f57883147bb7a1c635b64d981af25fa56f19172b390`). Stage records [A](M6.1-STAGE-A.md), [B](M6.1-STAGE-B.md), [C](M6.1-STAGE-C.md), [D](M6.1-STAGE-D.md). Design: [ADR-081](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`, after `1059c15`. Code-tree fingerprint (backend, intelligence, contracts, CI, compose) `18998a522f245cba88d2498f7df8f7de43422b6e324f4d33d18253727b04cd3d`, identical to the fingerprint of the clean verification run (unit 1593, e2e 2187, Python 1268).

## 1. Owner decision
**"Accept M6.1"**, in answer to the presentation that said, in plain words: no Critical or High finding in what we built; **76 High and 1 Critical scanner findings in third-party operating-system packages remain open as R-55**; the P6 criterion "no open critical/high" is therefore not met as worded; accepting M6.1 does **not** accept R-55.

## 2. Status changes
| Item | Now |
|---|---|
| M6.1 | **Accepted** (local stack, synthetic data) |
| ADR-081 | **Accepted** |
| SEC-030 (threat model, kept current by a CI check) | **AC** |
| SEC-073 (internal security assessment) | **AC** |
| GOV-061 (rotation and access-review runbooks, rehearsed) | **AC** |
| SEC-017, GOV-013 | remain open as parents |
| SEC-074 (independent penetration test) | **open**; before real data; blocks Gate G2 |
| GOV-062 (incident tooling) | open; M6.3 |
| R-09 | **Closed** (by the owner on 2026-12-11, with Stage D) |
| **R-55** | **stays Open** (by the owner's instruction); scanner severities unchanged: 76 High, 1 Critical |

## 3. Not decided by this acceptance
The owner's acceptance did not answer these, so they are **not** treated as approved or declined:
- **R-55 and Gate G2:** whether to accept R-55 explicitly as a residual risk for the gate, or to clear it; and the Medium rating of its residual risk.
- **F-16 / TD-118:** building a re-encryption command for `MFA_ENCRYPTION_KEY` with a previous-key overlap before real data (recommended in Stage D). Not started.
- **The rotation schedule** (at least yearly, on suspected exposure, when a holder leaves): a proposal, not a policy.
- **F-15:** enforcing that a reviewer cannot be the only decider of their own access-review line (proposed for M6.3).
- **R-20:** closing it, now that its named fix is applied. Stays as it was.
- **Engaging the independent test firm** (SEC-074) and whether a CERT-In-empanelled auditor is required.
- **TD-119** (two tests that race the background workers), TD-116, TD-117, TD-18 and the rest of F-07.
- Committing this work.

## 4. What this acceptance does not mean
No independent test has been done (SEC-074). Nothing has run on a deployed system (none exists, DD-053). The assessment was written by the people who built the system. Secret rotation was rehearsed locally only, and the second-factor key cannot be rotated (F-16). The document-reading image still has unfixed High and Critical scanner findings (R-55). Synthetic data only: **not ready for real health data**.

## 5. Evidence
[M6.1-STAGE-D](M6.1-STAGE-D.md) (audit, correction of the R-55 wording, verification); [THREAT-MODEL](../security/THREAT-MODEL.md) v1.3 (48 threats and 6 privacy threats; 29 Tested, 19 Partial, 4 Open, 2 Later); [FINDINGS](../security/FINDINGS.md) (16 findings; Critical 0, High 0 in our own code); [SECRET-ROTATION](../security/SECRET-ROTATION.md), [ACCESS-REVIEW](../security/ACCESS-REVIEW.md), [PENTEST-SCOPE](../security/PENTEST-SCOPE.md). Mutation checks: Stage C 10 (9 caught, 1 equivalent); Stage D 17 (15 caught, 2 equivalent, 0 non-equivalent survivors).
