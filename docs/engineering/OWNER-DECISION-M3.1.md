# M3.1 Evidence sources and content model: acceptance record

**Decided by the owner on 2026-12-06.** The decision is in §1. No commit, push, merge or deployment has been made.

Milestone: M3.1 (P3). Plan: [M3.1-PLAN](M3.1-PLAN.md) (frozen, SHA-256 `b1b18a2e058c6472c856559031e48dfa9b0dcd988d2ff729e2bd9f66531c13d9`), owner decisions D1–D9 with safeguards (2026-12-06).

Evidence trail:
- the [milestone tracker](../roadmap/MILESTONE-TRACKER.md);
- the [task log](README.md);
- [M3.1-RESULTS](M3.1-RESULTS.md);
- the [acceptance audit](ACCEPTANCE-REVIEW-M3.1.md);
- the [risk register](RISKS-AND-DEBT.md);
- the [decision log](DECISIONS.md).

Code at acceptance: commit `6bf0420` (M3.1 code and tests, on `6b73038` for M1.6) and commit `6988b49` (these records) on `feat/m0.4-m2.2-foundation`, not pushed. Code-tree fingerprint (SHA-256 over `backend`, `intelligence`, `contracts`, `.github`): `032e239fc20d188c5e10bcf8ea0c5d794394c9b83b046af8ed7e3197418ee876`, identical before and after the commit split.

## 1. Owner decision: acceptance (2026-12-06)

**Decision (owner, 2026-12-06):** "Accept M3.1 and ADR-057."

| Item | Status before | Status now |
|---|---|---|
| ADR-057 Governed content registries | Proposed (owner-approved as written) | **Accepted** |
| M3.1 Evidence sources and content model | Tested | **Accepted** |
| GOV-021 Evidence-source registry | TS | **AC** |
| GOV-022 Review metadata enforced before publish | TS | **AC** |
| GOV-027 Content typed in four classes; draft checklist | TS | **AC** |
| **GOV-020** (parent) | PL | **PL, unchanged** |

No other requirement, milestone, phase or risk status changed. Not changed by acceptance: GOV-020 (open until GOV-027, GOV-028 and GOV-029 are TS); GOV-028 and GOV-029 (PL); R-08 (open, blocks P1's closure); R-33, R-34, R-35, TD-70, TD-71, TD-72 (open, §4). The decision does not accept any of them as deferred risks.

## 2. Acceptance evidence

| Requirement | Criterion | Evidence | Result |
|---|---|---|---|
| GOV-021 | Evidence-source registry with assessment fields; content cites registry entries | `EvidenceSource` with type, assessment (reliability, relevance, applicability, assessor, dates), retirement with who, when and why; `ContentVersionEvidence` citations to ACTIVE sources only. e2e `governance` (21: register, assess, reassess, retire, role matrix, audit, rollback on audit failure) and `governance-registries-migration` (23) | Met |
| GOV-022 | Schema enforces all fields before publish | Database rules: reviewer, approval date, last and next review dates required past IN_REVIEW; reviewer is not the author; approval needs a cited, ACTIVE, assessed source; reviewed text and hash immutable; forward-only status; approval stamp only once approved; item frozen once reviewed; a clinical conclusion is never published. 23 database tests; 90 mutants caught; the acceptance audit's three bypasses (F1 to F3) closed and re-checked | Met |
| GOV-027 | Class required on every content item; draft checklist exists | `contentClass` NOT NULL and enum-checked; all four classes accepted as drafts; [CONTENT-COPY-REVIEW-CHECKLIST](../governance/CONTENT-COPY-REVIEW-CHECKLIST.md) (draft, unsigned) | Met |
| GOV-020 | Each user-facing item typed; copy review checklist | Parent. Open by design: GOV-028 (checklist signed off, DD-047, M3.5) and GOV-029 (analytical outputs typed, M7.1) | **Not met; stays open** |

**Final verification** (2026-12-06 05:26–05:30Z, every step exit 0):

| Check | Result |
|---|---|
| Unit | 799/799 |
| e2e | 896/896 across 61 files |
| `tsc` | clean |
| Build | OK |
| OpenAPI check | up to date |
| oxlint | 0 errors / 11 warnings (baseline) |
| Guarded schema diff (femme_test) | empty |
| ruff / pytest | clean / 70/70 |
| `trace.py --check` | passes (969 requirements after the split, 0 problems) |
| gitleaks | clean |
| Staff accounts left | 0 |

Only `femme_test` and scratch databases were migrated; the development database was not touched. The acceptance audit's six probes ran inside rolled-back transactions on `femme_test`.

## 3. Standard exit gate

1. **Requirements:** GOV-021, GOV-022 and GOV-027 meet their criteria (§2). GOV-020 is the open parent by ADR-032, with its deferred parts assigned (GOV-028 to M3.5 and DD-047, GOV-029 to M7.1).
2. **CI:** the local equivalent of every CI step is green. GitHub Actions has never run (M0.3, exception P1).
3. **FND-040:** the four tables hold no patient data and no health record. All are `NON_HEALTH` in the record registry (conformance test passes). Staff accounts are disabled, never deleted.
4. **Security and privacy review:** recorded in the [task log](README.md) (M3.1 review note). Staff-only routes, deny by default; a patient token is refused on every route (tested); every write audited with the staff actor and a reason, content-free; database errors echo no submitted text; nothing is seeded; test data is synthetic.
5. **Records:** traceability, risks, decisions and the tracker are updated.

## 4. Carried open

| Item | Status |
|---|---|
| GOV-020 | Parent stays PL until GOV-027 (TS), GOV-028 and GOV-029 are TS |
| GOV-028 | Checklist sign-off needs clinical reviewers (DD-047, OPEN); M3.5 |
| GOV-029 | Analytical outputs typed once the findings store exists; M7.1 |
| R-33 | No clinical reviewers sourced; four eyes needs at least two; the rating scale and the two lists are placeholders |
| R-34 | The database cannot check the reviewer's clinical role; M3.2's exit criterion requires it in the review action |
| R-35 | Evidence sources are edited in place without history; M3.2's exit criterion requires history, a snapshot at approval and a flag |
| TD-70 | Governance lists return at most 200 rows, no paging (M3.2) |
| TD-71 | The audit `tx` argument is unobservable by test today (M3.2) |
| TD-72 | The free-text reason could hold patient data; staff guidance in the checklist (M3.2) |
| R-08 | P1 exit criterion; open |

## 5. Owner approvals recorded during M3.1 (for the trail)

- D1–D9 approved as proposed, with safeguards; D4 keys confirmed from the approved list (2026-12-06).
- Author-only draft editing kept; Stage C started (2026-12-06).
- Corrective stage for audit findings F1 to F3 approved; F4 and F5 recorded as M3.2 requirements (2026-12-06).
- Status moves GOV-021, GOV-022 and M3.1 to Tested approved; GOV-020 left open (2026-12-06).
- GOV-020 split (ADR-032), M3.2 exit criterion, review note and CI statement approved (2026-12-06).

## 6. Commits and what is not implied

Committed locally on 2026-12-06 with the owner's approval of the split, in order: `314c1b9` (M2.6 acceptance records), `6b73038` and `e8e5802` (M1.6 code, then records), `6bf0420` and `6988b49` (M3.1 code, then records), and the commit that records these IDs. Not pushed, merged or deployed.

Not implied: M1.6 stays Planned (its status move is undecided); the root `CLAUDE.md` is untracked and left out; the M1.5 row of the tracker summary was not touched.
