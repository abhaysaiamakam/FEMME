# Acceptance review — M2.1 and M2.2 (2026-12-05)

Prepared for the owner's decision. **Neither milestone is Accepted by this document.** Acceptance is recorded only by the owner (governance: "AC needs a recorded acceptance").

## 1. Evidence re-run for this review (2026-12-05)

The current working tree contains both milestones. The intelligence service was started from docker compose and removed afterwards.

| Check | Command | Result |
|---|---|---|
| Unit | `npx vitest run` | 621/621 |
| E2E | `npm run test:e2e` | 671/671, 46 files |
| Python | `pytest -q` | 65/65 |
| Typecheck (build) | `tsc --noEmit -p tsconfig.build.json` | clean |
| Build | `nest build` | OK |
| Lint | `oxlint --type-aware src/ test/` | 0 errors, 11 pre-existing warnings |
| Schema | `prisma migrate diff` (migrated `femme_test` vs `schema.prisma`) | no difference |
| Traceability | `trace.py --check` | 0 problems |

## 2. Requirement-by-requirement

| Req | Acceptance criterion met? | Evidence / note |
|---|---|---|
| FND-046 | Yes | Taxonomy on every registered record and on predictions; evidence labelled separately (e2e `provenance`) |
| HDF-002 | Yes | Registry: owner FK, category, domain (`health-record-registry` spec) |
| HDF-005 | Yes | Verification NOT NULL, forward-only (e2e `provenance`, `provenance-migration`) |
| HDF-007 | Yes | Scope per record type in the registry |
| HDF-014 | Yes | Every table classified; conformance test |
| HDF-016 | Yes | Event and recorded time, quantity/unit pairs, checked against the live schema |
| HDF-018 | Yes | NOT NULL provenance without defaults; lab evidence links required and exposed in responses and timeline |
| **HDF-023** | **No — one defect** | "class and channel in every … timeline row" is violated for **medication-schedule rows**: the timeline selects the parent medication's `source`, `verification` and `inputChannel`, not the schedule's own (`health-timeline.query.ts`, both schedule branches; TD-44). It shows a **wrong** class or channel whenever they differ. Example: a medication created before M2.1 (`UNRECORDED`) with a schedule created after (`FORM`). No test covers a divergent pair. |
| HDF-060 | Yes | One domain service per type; no channel-specific tables |
| HDF-062 | Yes | Conformance test "no channel-specific writers" |
| HDF-006 | Yes | Revisions on all 11 editable tables (e2e `record-revisions`) |
| HDF-021 | Yes | Context required; IMPORT/AI refused; mutation-checked |
| HDF-025 | Yes | Update and delete on every editable type; content-free deletion audit; no orphans |
| **HDF-026** | **Yes, with a test gap** | Prior state, actor, reason and markers are tested. "History endpoint under the record's permission scope" is tested only negatively (other users get 404). **No test shows an authorised clinician with the matching scope reading the history, or being refused without that scope.** |
| HDF-041 | Yes | Paired workflow; lossless legacy pairing (scratch-DB test) |
| MED-040 | Yes | Ended medications, procedures and treatments with provenance (e2e `treatment-history`). No clinician-documented workflow exists yet (M9) |

## 3. Items needing an owner decision before acceptance

1. **HDF-023 defect (M2.1).**
   - Recommended: fix before accepting M2.1. In the two schedule timeline branches, select `ms."source"`, `ms."verification"`, `ms."inputChannel"`.
   - Add an e2e test where medication and schedule provenance differ, plus a mutation check.
   - This is a small, contained change to M2.1 scope; M2.1 would then be re-verified.
   - The alternative, accepting with a documented exception, is **not recommended**, because the AC says "every timeline row".
2. **HDF-026 test gap (M2.2).**
   - Recommended: before accepting, add e2e tests for the revision history:
     - a clinician share with the record's scope can read it;
     - without that scope gets 404;
     - a break-glass grant with and without the scope.
   - Tests only, unless they expose a defect.
3. **ADR-041 to ADR-044 are still Proposed.** Accepting the milestones implies accepting these decisions, including the points recorded "for owner review":
   - ADR-043: `edited` vs `corrected`;
   - ADR-044: blood-pressure entry validation (both components, 1–400 mmHg, one decimal, systolic > diastolic) and the pair revision formula.
4. **Definition of Done item 4, "CI is green".**
   - CI has never run (no remote; M0.3 is Implemented, not Tested). Both milestones meet it only by the local equivalent above.
   - Accepting means accepting that substitution, or deferring acceptance until CI runs.
5. **Version control.**
   - The last commit is M0.3 (`fd46d27`). Everything since (M0.4, M0.5, M1.1–M1.4, M2.1, M2.2 and the docs; 174 changed or untracked paths) is uncommitted.
   - Accepted work that exists only in a working tree can be lost.
   - Recommended: commit to a branch before or at acceptance. That needs explicit owner authorisation.
6. **Development database.** Neither migration has been applied there (by instruction). The M2.1 channel backfill and the M2.2 legacy blood-pressure pairing are verified on synthetic scratch data only. Applying them is a separate authorisation and isn't required for acceptance of the criteria.

## 4. Known debt carried (doesn't block the criteria)

- **M2.1:** TD-38 (partly mitigated), TD-39, TD-40.
- **M2.2:** TD-41, TD-42, TD-43, TD-46.
- **Cross-cutting:** TD-45 (15 type errors in three pre-M2 test files; the build config is clean).

## 5. Recommendation

- **M2.1:** not ready. Fix item 1, then re-verify.
- **M2.2:** ready, subject to item 2 (tests) and the ADR-043/044 decisions in item 3.
- **Both:** subject to the owner's decisions on items 4 and 5.
- **Suggested sequence:**
  1. authorise the item 1 fix and the item 2 tests;
  2. re-run the full verification;
  3. owner accepts ADR-041..044 and both milestones (recorded here, in the tracker and in the product tables as AC);
  4. separately, authorise a commit.

## 6. Remediation (2026-12-05, owner-authorised)

- **Item 1 (HDF-023) fixed.**
  - `health-timeline.query.ts`: both schedule branches now select the schedule's own `source`, `verification` and `inputChannel`.
  - New e2e test in `health-timeline`: a medication that is `CLINICIAN_CONFIRMED` via `QUICK_LOG`, with a patient-entered `FORM` schedule. The schedule start and end rows show the schedule's class and channel; the medication row shows its own.
  - Mutation checks: taking the channel or the verification from the medication fails the test.
- **Item 2 (HDF-026) closed.**
  - New e2e test in `record-revisions`:
    - a clinician share with the wrong scope gets 404, indistinguishable from a missing record;
    - the matching scope gets 200 with the history;
    - the other scope is then refused;
    - expired and revoked shares get 404.
  - Mutation check: authorising under a fixed scope fails the test.
  - **Correction to §3 item 2:** no patient-record route uses break-glass yet (staff have no record-read endpoints), so there is no break-glass path to test for the history endpoint. Break-glass authorisation itself stays covered by the M1.4 suites.
- **Re-verification:**
  - unit 621/621;
  - e2e 673/673 (46 files; +2 tests);
  - pytest 65/65;
  - `tsc` (build) clean; `nest build` OK;
  - oxlint 0 errors and the 11 pre-existing warnings;
  - schema diff: no difference;
  - gitleaks: no leaks in the changed files;
  - `trace.py --check` passes.
- **Updated recommendation:**
  - every assigned requirement of M2.1 and M2.2 now meets its acceptance criteria;
  - both milestones are ready for acceptance, subject to the owner's decisions in §3 items 3 (ADR-041..044), 4 (CI by local equivalent) and 5 (commit).

