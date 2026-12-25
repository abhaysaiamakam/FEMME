# Acceptance review: M3.1 Evidence sources and content model (2026-12-06)

Prepared for the owner's decision. **M3.1 is not Accepted by this document, and no status is changed.** Acceptance is recorded only by the owner.

**Recommendation: do not accept yet.** The review found three gaps in the database rules (F1 to F3) that let a reviewed version be changed or a clinical conclusion be published by direct database access. Nothing in the current API reaches them, and no data exists. They are small, additive fixes. Per the standing rule, **nothing was changed**; this document reports them for your decision.

## 1. Evidence re-checked for this review

| Check | Result |
|---|---|
| Code-tree fingerprint | `e6117f5c086c731f…` identical to the last full verification (05:13–05:17Z, every step exit 0: unit 799/799, e2e 890/890, tsc, build, OpenAPI, lint 11 warnings, schema diff none, ruff, pytest 70, trace 0 problems, gitleaks clean) |
| Frozen plan | SHA-256 `b1b18a2e…c13d9`, unchanged |
| Independent probes | Six probes run on `femme_test` inside a transaction that was rolled back; synthetic rows only; zero rows left (checked after) |
| Seeding (D8) | The migration has no `INSERT`; no source file seeds either registry; both tables empty in `femme_test` |
| Classification | All four tables are `NON_HEALTH` in the record registry (conformance test passes) |
| Scope | Changed outside the plan's file list: `staff-cleanup.ts` (test helper, disclosed) and the three `staff-permissions.spec.ts` assertions (D5, disclosed). No patient API, record, consent or frontend change |

## 2. Findings

| ID | Severity | Finding | Evidence (probe) | Reachable today? |
|---|---|---|---|---|
| **F1** | **High (integrity)** | **A reviewed version can be changed and re-approved without a new review.** The rules do not constrain how `status` moves. An `APPROVED` version can be set back to `DRAFT`, its text and hash edited, and set to `APPROVED` again. The old reviewer and approval fields are still there, so every check passes | Probe 1: status `APPROVED`, body `CHANGED AFTER REVIEW`, old reviewer kept | Only by direct database access or a future M3.2 bug; no route moves status |
| **F2** | **High (D2)** | **A clinical conclusion can be published.** `contentClass` on the item can be changed. Change it to `GENERAL_EDUCATION`, publish, change it back: the version is `PUBLISHED` on a `CLINICAL_CONCLUSION` item. The D2 rule checks the class only at the moment of publishing | Probe 2: `PUBLISHED` with class `CLINICAL_CONCLUSION` | Same as F1 |
| **F3** | Medium | The item's class, health domain and specialty can change after a version was approved or published, so the reviewed metadata (GOV-022) is not frozen | Probe 3: domain and specialty changed | Same as F1 |
| F4 | Medium (M3.2) | The database does not check that a reviewer holds the clinical reviewer role (`reviewerId` is any staff account). It cannot, without role data in the rule; M3.2 must enforce it in the review action | Probe 4: a reviewer with 0 roles was accepted | Not reachable: no review route |
| F5 | Medium (M3.2) | An evidence source is edited in place. A source can be reassessed to `NOT_ASSESSED`, or its title changed, after approved content cited it; approved content stays approved, and the audit records changed field names, not old values, so what was cited at approval cannot be reconstructed | Probes 5 and 6 | Yes, through the API (`PATCH`), for sources; content states are not reached |
| F6 | Low | The review checklist says a cited source that is later retired "sends the item back for review". That behaviour does not exist (M3.2). The wording describes the intended process but reads as present behaviour | Checklist §3, item 3 | Documentation |

Considered and found acceptable: reads are not audited (no patient data in these tables); body text has no sanitising (staff-authored; output encoding belongs to M3.2 serving); `PATCH` on a retired source is refused; a missing source and a retired source return the same 409 (does not reveal existence).

## 3. Requirement by requirement

| Req | Acceptance criterion met? | Note |
|---|---|---|
| GOV-021 | **Yes**, subject to F5 for M3.2 | Registry with type, assessment (reliability, relevance, applicability, assessor, dates), retirement with reason, citations by content versions; API tested role by role, with audit |
| GOV-022 | **Not until F1 to F3 are fixed** | Every field exists and the schema enforces them before approval and publication, but F1 and F2 let a reviewed version be altered or a clinical conclusion published at database level |
| GOV-020 | **No, as agreed** (stays open) | The four classes are required on every item, and the draft checklist exists but is not signed off (DD-047). Existing user-facing items are not typed and analytical outputs wait for M7.1 |

## 4. Owner safeguards

| Safeguard | Held? |
|---|---|
| D4 keys exactly the approved list; frozen plan unedited | Yes |
| GOV-020 open | Yes |
| P0 exception only for M3.1, synthetic data only | Yes (no real data; test staff removed) |
| R-08 open | Yes |
| No status move, commit, push, merge or deploy | Yes (working tree only; M1.6, M2.6 and M3.1 changes are all uncommitted and mixed in one tree) |
| Dev database untouched | Yes (`femme_test` and scratch databases only) |

## 5. Why the mutation checks did not find F1 to F3

The 66 mutants changed the rules that exist. F1 to F3 are rules that are **missing**, not mutated, and my tests asserted the intended path, not every way around it. The plan's list of database rules did not include a status-transition rule or freezing the item. That is a plan omission that I should have caught when writing the rules.

## 6. Recommended corrective stage (needs your approval; nothing done)

A small **additive** migration `…_governance_integrity` with its own rollback (recommended over editing the verified file), and tests that attempt each bypass:

1. **F1, status transitions:** allowed moves only `DRAFT → IN_REVIEW`, `IN_REVIEW → DRAFT` (changes requested), `IN_REVIEW → APPROVED`, `APPROVED → PUBLISHED`, `APPROVED → RETIRED`, `PUBLISHED → RETIRED`; no move to `DRAFT` from `APPROVED` or `PUBLISHED`.
2. **F2 and F3, freeze the item:** `contentClass`, `healthDomain`, `specialty`, `language` and `key` cannot change once any version is past `DRAFT`. A new class means a new item.
3. Probe tests for each (the six probes above become permanent tests) and mutation checks on the new rules.
4. **F4, F5:** recorded as M3.2 requirements (role check in the review action; source snapshot or versioning, and old values in audit) and in the risk register; no M3.1 code.
5. **F6:** reword the checklist as an M3.2 intention.

After that, the full verification is re-run and this review is updated. If it passes, my recommendation would be: GOV-021 and GOV-022 to TS, M3.1 to Tested, **GOV-020 stays PL**; M3.1 is not Accepted until you accept it.

## 7. Decisions needed

1. Approve the corrective stage in §6 (new additive migration, not an edit of the verified one)?
2. Record F4 and F5 as M3.2 requirements and risks?

## 8. Update after the corrective stage (owner approved both decisions, 2026-12-06)

The findings above are kept as written. Their resolution:

| Finding | Resolution |
|---|---|
| F1 | **Closed.** Migration `20261206120000_governance_integrity`: forward-only status moves and an approval-stamp rule. The audit's probe 1 is refused in three variants on the corrected `femme_test`; permanent database tests; mutants caught |
| F2 | **Closed.** The item is frozen once any version is past DRAFT; probe 2 refused; permanent tests; mutants caught |
| F3 | **Closed.** Same rule; probe 3 refused |
| F4 | Recorded as **R-34** and a M3.2 requirement (the review action enforces the role) |
| F5 | Recorded as **R-35** and a M3.2 requirement (source history, snapshot at approval, flag on retired or reassessed sources). The probe still succeeds, as expected |
| F6 | **Closed.** The checklist marks the behaviour as intended for M3.2 |

**Re-verification** (05:26–05:30Z, every step exit 0): unit 799/799; e2e 896/896; lint at the 11-warning baseline; fingerprint `032e239f…e876`; the plan hash is unchanged. Details are in [M3.1-RESULTS](M3.1-RESULTS.md#corrective-stage-2026-12-06-acceptance-audit-findings-f1-to-f3).

**Open for your decision (not done):**
1. ~~Status moves~~ **Done 2026-12-06 with the owner's approval:** GOV-021 and GOV-022 to TS; M3.1 to Tested; GOV-020 stays PL.
2. ~~Acceptance of M3.1~~ **Recorded 2026-12-06 by the owner:** [OWNER-DECISION-M3.1](OWNER-DECISION-M3.1.md).
3. Committing: the working tree still mixes uncommitted M1.6, M2.6 records and M3.1.
