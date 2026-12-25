# Owner decision package — M2.1 and M2.2 (2026-12-05)

Report only. **No milestone, ADR or requirement status is changed by this document.**

- M2.1 and M2.2 remain **Tested**.
- ADR-041..ADR-044 remain **Proposed**.
- No code, database, migration, Git staging or commit was touched in preparing it.

**Two new findings** affect the CI question (§2.3):
1. the CI typecheck step fails today on 15 pre-existing test-file type errors (TD-45);
2. the CI secret scan would fail on three pre-existing synthetic fixtures once they are committed.

The earlier tracker wording "CI green by the local equivalent" is therefore **overstated** for the typecheck step (see §2.3).

## 1. ADR review

Each ADR is reproduced verbatim, followed by an explanation.

The ADR table has no "Alternatives" column. The alternatives below are those recorded in the owner decisions and plans for the milestone, or are directly evident from what the ADR rules out. Where an alternative was not explicitly discussed, it is marked as such.

### 1.1 ADR-041 — Provenance taxonomy and input channel

| Field | Recorded text (verbatim from DECISIONS.md) |
|---|---|
| ID | ADR-041 |
| Date | 2026-12-05 |
| Status | Proposed (owner-approved P1–P3) |
| Decision | Provenance taxonomy (HDF-010): the information class is **derived** from stored `source` + `verification` by one exhaustive mapping, never stored. Health-record kinds and their valid combinations: RECORD and LAB_RESULT — USER_ENTERED+UNVERIFIED → USER_REPORTED; USER_ENTERED+CLINICIAN_CONFIRMED, AI_EXTRACTED+CLINICIAN_CONFIRMED, DEVICE_IMPORTED+CLINICIAN_CONFIRMED, CLINICIAN_ENTERED+CLINICIAN_CONFIRMED → CLINICIAN_CONFIRMED; AI_EXTRACTED+USER_CONFIRMED, DEVICE_IMPORTED+USER_CONFIRMED → USER_CONFIRMED; DEVICE_IMPORTED+UNVERIFIED → IMPORTED; SYSTEM_GENERATED+UNVERIFIED → SYSTEM_CALCULATED. DOCUMENT — USER_ENTERED+UNVERIFIED (USER_REPORTED), DEVICE_IMPORTED+UNVERIFIED (IMPORTED). PREDICTION — SYSTEM_GENERATED+UNVERIFIED only. Every other combination (including any REJECTED, USER_ENTERED+USER_CONFIRMED, unconfirmed AI_EXTRACTED) is invalid and refused by a CHECK on `femme_provenance_valid(kind, source, verification, channel)`. Unconfirmed AI extractions exist only as document evidence (`DocumentObservation`, class derived from its review state, never called verification). AI-generated explanations have no stored representation as a health record. A new `inputChannel` (FORM, QUICK_LOG, VOICE, TEXT, DOCUMENT, IMAGE, CONNECTED_DATA, SYSTEM, UNRECORDED) is set only by server workflows; allowed channels depend on the source; UNRECORDED is for pre-M2.1 rows only (insert trigger). Source and channel are immutable; verification only moves UNVERIFIED → USER_CONFIRMED/CLINICIAN_CONFIRMED or USER_CONFIRMED → CLINICIAN_CONFIRMED (trigger). Schema defaults for provenance are removed, so every create must state its workflow |
| Rationale | Owner decisions P1–P3; HDF-010, HDF-011, FND-029; clients cannot claim or overwrite provenance |
| Consequences | Clinician confirmation (M9.2) and import source systems (M16) are representable but have no workflow yet |

- **Decision:**
  - The seven information classes (HDF-010) are *computed* from two stored fields, `source` and `verification`, through one exhaustive table that the database enforces with a CHECK (`femme_provenance_valid`).
  - A new required `inputChannel` records how the data arrived, set only by server workflows.
  - Source and channel can never change; verification can only move forward.
  - Schema defaults were removed, so no record can be created without stating its workflow.
- **Why it was necessary:**
  - Before M2.1, provenance was incomplete (no channel, no class mapping, none on schedules, predictions or documents), and schema defaults silently filled it.
  - That made "where did this come from and who confirmed it" unreliable, and nothing stopped an invalid or client-claimed combination.
- **Alternatives:**
  - *(a)* Store the class as its own column. Rejected: two sources of truth that can disagree.
  - *(b)* Keep defaults. Rejected: hides missing workflow decisions.
  - *(c)* Backfill historical channels by best guess (e.g. FORM). Rejected by owner decision P2: history gets `UNRECORDED` unless proven.
  - *(d)* Let clients send provenance. Rejected: clients cannot claim or overwrite it.
- **Consequences and trade-offs:**
  - Every create site must name a workflow (`WORKFLOW_PROVENANCE`).
  - Invalid pairs fail loudly instead of defaulting.
  - Historical patient records are permanently `UNRECORDED` for channel (TD-40).
  - Clinician confirmation (M9.2) and import sources (M16) are representable but have no workflow yet.
  - `UNRECORDED` is refused on insert.
- **Depends on it today:**
  - Migration `20261205150000_provenance_taxonomy` (CHECKs, guard triggers, lab evidence trigger), with its rollback.
  - `provenance.ts`.
  - All 13 health-record create sites: services for conditions, events, symptoms, cycle records, predictions, reproductive observations, medications, schedules, doses, reactions, measurements and documents, plus document review → lab results.
  - The provenance response interceptor; the timeline query and service.
  - ADR-043's rule that a patient edit can't confer `CLINICIAN_CONFIRMED`.
  - Tests: e2e `provenance`, `provenance-migration`; unit `provenance`, `provenance-response.interceptor`.
- **Awaiting owner approval:** owner decisions P1–P3 approved the taxonomy, the channel and the historical backfill rule. Formal acceptance of the ADR as a whole is still pending.

### 1.2 ADR-042 — Health-record registry and provenance exposure

| Field | Recorded text (verbatim from DECISIONS.md) |
|---|---|
| ID | ADR-042 |
| Date | 2026-12-05 |
| Status | Proposed |
| Decision | Health-record registry (`health-record-registry.ts`) classifies every database table: HEALTH_RECORD (category, domain, permission scope, provenance kind, event-time field and whether it is always present, quantity/unit pairs, owning service), EXTRACTION_EVIDENCE, PROFILE (deferred to M1.5), NON_HEALTH. Conformance tests read the live schema and source code: every table classified; every health record has owner FK, NOT NULL provenance columns without defaults, the provenance CHECK and guard trigger; the database validity function equals the code mapping for all 180 combinations; writes to health tables happen only in their registered services. Every API object carrying provenance gains a derived `provenance` object (class, source, verification, channel, source links) through one response interceptor; an invalid combination fails the request instead of being defaulted. Historical channel backfill only where the table or link proves it: predictions → SYSTEM, documents → DOCUMENT, lab results with a source observation → DOCUMENT; all other existing rows → UNRECORDED |
| Rationale | One authoritative registry so a future table cannot silently bypass provenance (HDF-001/002/007/060/062) |
| Consequences | New tables must be registered; the interceptor adds a field to existing responses (additive) |

- **Decision:**
  - One registry file classifies every database table and declares, for each health record, its scope, category, domain, provenance kind, time anchors, quantities and the only files allowed to write it.
  - Conformance tests compare the registry with the live schema and the source code.
  - One app-wide interceptor adds a derived `provenance` object to every API object that stores provenance.
- **Why it was necessary:** without a single authoritative list, a new table or service could bypass provenance, ownership or scope rules unnoticed (HDF-001/002/007/060/062).
- **Alternatives:**
  - *(a)* Per-module conventions without a registry. Rejected: not checkable.
  - *(b)* Typed response mappers per module instead of an interceptor. Deferred to M2.6 with OpenAPI (TD-39).
  - *(c)* Backfill all historical channels. Rejected (ADR-041 P2).
- **Consequences and trade-offs:**
  - Adding a table requires a registry entry, or the tests fail.
  - The interceptor walks every response body up to 8 levels deep: implicit behaviour, with a cost on large responses (TD-39).
  - Responses gain an additive `provenance` field.
  - The "180 combinations" in the ADR are per kind; the conformance test checks 4 × 180 = 720.
- **Depends on it today:**
  - `health-record-registry.ts` and its spec.
  - M2.2's correction policy and `REVISION_HISTORY` role, and the revision-history endpoint's route keys and scopes (`record-revisions.service.ts`).
  - The interceptor's provenance and revision markers.
  - e2e `provenance` and `record-revisions` (coverage check against the registry).
  - The frozen M1.5 plan extends it (data-use policy, new roles).
- **Awaiting owner approval:** formal acceptance; no separately flagged sub-point.

### 1.3 ADR-043 — Record revisions

| Field | Recorded text (verbatim from DECISIONS.md) |
|---|---|
| ID | ADR-043 |
| Date | 2026-12-05 |
| Status | Proposed (owner-approved R1, R2, refinements A, B, D, E, F) |
| Decision | Record revisions are captured by the database. Every editable health table carries `revision` (starting at 1), `lastCorrectedAt` and `revisionBaselineLegacy`; a BEFORE UPDATE trigger snapshots the previous row into append-only `RecordRevision` (unique per table, record and revision; prior-state or migration-baseline kind; changed fields; actor kind, actor, workflow, controlled reason code, optional note) and increments `revision` in the same statement, so the update and its revision commit or roll back together, and the row lock orders concurrent updates. The context is transaction-local (`set_config(..., true)`, safe with pooled connections) and required: an update without valid context fails. The trigger refuses IMPORT and AI actors (they create new records or proposals and reconcile explicitly, never overwrite), requires a PATIENT actor to be the record owner, and accepts only allow-listed (actor kind, workflow) pairs, so new system workflows are added by migration rather than made impossible. Reason codes: USER_EDIT (default), USER_CORRECTION (she says she is correcting a mistake), STATUS_CHANGE (set by the server when only status fields change); the optional note is stored separately. Markers come only from the database-maintained columns, never from `updatedAt`: `edited` is true when a previous revision exists; `corrected` is true only when a previous revision exists **and** she stated a correction (USER_CORRECTION), so status changes and plain edits are never labelled corrections; `lastCorrectedAt` is the time of the latest USER_CORRECTION; history before M2.2 is a migration baseline (`revisionBaselineLegacy`, first snapshot MIGRATION_BASELINE), never presented as verified prior values. Implementation safeguards (2026-12-05): revisions can be inserted only by the capture trigger (a direct insert is refused); a patient edit never confers CLINICIAN_CONFIRMED and never changes a lab result's document or observation link; a no-op update creates no revision; an ON DELETE SET NULL from a deleted linked record is recorded as a SYSTEM revision (LINKED_RECORD_REMOVED) keeping the removed link, a path applications cannot claim. History is read with the record's own permission scope at `GET /health/records/:type/:id/revisions`. Deleting a record deletes its revisions in the same transaction (user deletion and account cascade); the content-free audit event remains; revisions cannot be updated or deleted directly. Retention exceptions and legal holds stay with M2.7. Updates accept `expectedRevision` (409 when stale) |
| Rationale | HDF-006, HDF-020, HDF-021; no write path can skip history |
| Consequences | Documents (file and processing state), predictions (recalculated, M7.1) and extracted evidence (immutable originals) are not revision-tracked; recorded in the registry |

- **Decision:**
  - Every update to an editable health record is captured by a database trigger.
  - The trigger writes the previous state into the append-only `RecordRevision` table and increments `revision`, in the same statement and transaction as the update.
  - An update without a valid, transaction-local context (actor, workflow, reason) is refused.
  - IMPORT and AI may never overwrite; a patient may only change her own records; only allow-listed workflows are accepted.
  - Deleting a record deletes its history; a content-free audit event remains.
- **Why it was necessary:** updates overwrote rows in place, so there was no history at all (HDF-006, HDF-020, HDF-021). An application-only approach could be bypassed by any new code path.
- **Alternatives:**
  - *(a)* Application code writes revisions. Rejected by owner decision 1 (generic DB-trigger architecture): any missed call site would silently lose history.
  - *(b)* One history table per record table. The tracker allowed either; the generic table was chosen for a single query surface and a single set of invariants.
  - *(c)* Keep revisions after deletion. Rejected by owner decision 2: deletion removes the record and its revisions; retention and legal hold stay in M2.7.
  - *(d)* Infer the "corrected" flag from `revision > 1` or `updatedAt`. Rejected under refinement E (see below).
- **Consequences and trade-offs:**
  - Every write path must set a context. Any direct SQL or ORM update without one fails, which is intended but strict: tests and fixtures needed contexts.
  - New system workflows (clinician confirmation, recalculation, reconciliation) need a migration extending `femme_revision_workflow_allowed` (TD-43).
  - Snapshots copy full prior health data, which widens export and retention scope (TD-42).
  - Documents, predictions and extraction evidence are not revision-tracked.
- **Depends on it today:**
  - Migration `20261205160000_record_revisions` (triggers, guard, cleanup) and its rollback.
  - `record-revision.ts` (context, reason selection, markers).
  - All 10 patient update services and 10 update DTOs (`expectedRevision`, `revisionReason`, `revisionNote`).
  - The lab-results module; the revision-history API.
  - The interceptor's `edited`/`corrected` markers; the timeline's revision marker.
  - The frozen M1.5 plan: allergy, pregnancy, contraception and goal rules all rely on its reasons and triggers.
  - Tests: e2e `record-revisions` (38), `record-revisions-migration` (8), `laboratory-results`, `treatment-history`; 15 mutation checks.

**Edited versus corrected — exact semantics (awaiting explicit owner approval):**

| Situation | `revision` | Revision reason | `edited` | `corrected` | `lastCorrectedAt` |
|---|---|---|---|---|---|
| Never changed | 1 | — | false | false | NULL |
| No-op update (same values) | unchanged | none (no revision) | unchanged | unchanged | unchanged |
| Edit without a stated reason | +1 | `USER_EDIT` | true | false | NULL |
| Edit stating `revisionReason: USER_CORRECTION` | +1 | `USER_CORRECTION` | true | **true** | time of this correction |
| Later plain edit after a correction | +1 | `USER_EDIT` | true | **stays true** | **unchanged** (latest *correction*) |
| Status-only change (e.g. medication paused, condition resolved, schedule deactivated) | +1 | `STATUS_CHANGE` (server-chosen) | true | false | unchanged |
| Linked record deleted (FK set to NULL) | +1 | `LINKED_RECORD_REMOVED` (SYSTEM) | true | unchanged | unchanged |
| Record from before M2.2, first edit | 1 → 2 | as above; snapshot kind `MIGRATION_BASELINE` | true | per reason | per reason |

Trade-offs to approve:
- **`corrected` depends on the client stating a correction.** A client that never sends `revisionReason` shows `edited` but never `corrected`.
- **`corrected` stays true** for the life of the record once any correction was stated.
- **A status change** makes `edited` true but never `corrected`.
- **The alternative** (`corrected = revision > 1`) would label status changes and plain edits as corrections, which refinement D forbids.
- **Markers come only from database-maintained columns**, never from `updatedAt`.

### 1.4 ADR-044 — Paired blood pressure

| Field | Recorded text (verbatim from DECISIONS.md) |
|---|---|
| ID | ADR-044 |
| Date | 2026-12-05 |
| Status | Proposed (owner-approved R3, refinement C) |
| Decision | Blood pressure is written as one paired reading: `POST /health/measurements/blood-pressure` creates a systolic and a diastolic `Measurement` sharing `pairingId` in one transaction; standalone systolic or diastolic writes are refused. A deferred constraint trigger requires every pairing to hold exactly one systolic and one diastolic row with the same owner, time, unit and provenance. Paired corrections and deletes go through the paired routes (`GET/PATCH/DELETE /health/measurements/blood-pressure/:pairingId`) and update or delete both rows together; each component that changes gets a revision; the generic routes refuse paired rows. The pairing and the legacy review flag cannot be changed by an update, and a measurement cannot become or stop being a blood-pressure component. The pair's API `revision` is systolic + diastolic revision − 1 (starts at 1, grows with every correction) and is the pair's `expectedRevision`. Entry validation (2026-12-05, for owner review): both components required, 1–400 mmHg with one decimal, systolic above diastolic. Legacy rows are paired only on an unambiguous exact match (same user and time, exactly one systolic and one diastolic at that time, identical provenance, both in mmHg); every other legacy blood-pressure row stays as it is with `pairingReviewRequired` set |
| Rationale | Lossless pairing (HDF-041); no merged or guessed history |
| Consequences | Manual pairing of flagged legacy rows is future work (TD) |

- **Decision:**
  - A blood-pressure reading is created, read, corrected and deleted only as a pair (systolic and diastolic `Measurement` rows sharing a `pairingId`).
  - A deferred database trigger keeps each pair whole and consistent.
  - Standalone components and re-pairing are refused.
  - Legacy rows are paired only on exact, unambiguous matches; all others stay standalone and are flagged `pairingReviewRequired`.
- **Why it was necessary:** blood pressure was stored as two unrelated measurements (TD-10), so readings could be split, half-deleted or mismatched (HDF-041).
- **Alternatives:**
  - *(a)* A new composite "BloodPressure" entity. Rejected under owner decision 3 (lossless pairing key, don't merge rows): keeps existing rows and provenance intact.
  - *(b)* Merge legacy rows heuristically (e.g. nearest time). Rejected: guessing.
  - *(c)* Keep allowing standalone components. Rejected under refinement C.
- **Consequences and trade-offs:**
  - API change: `POST /health/measurements` refuses `BLOOD_PRESSURE_SYSTOLIC/DIASTOLIC` (400); clients must use `/health/measurements/blood-pressure`.
  - Flagged legacy rows await a review workflow (TD-41).
  - The pair's revision is computed (below).
- **Depends on it today:**
  - Migration `20261205160000` (pairing columns, insert/update guard, deferred pair check, legacy pairing).
  - `measurements.service.ts`, `measurements.controller.ts`, `dto/blood-pressure.dto.ts`.
  - e2e `measurements` (10 pair tests), `record-revisions-migration`.
  - Future M12 maternal blood-pressure features (PRG-021).

**Paired revision formula (awaiting explicit owner approval):**
- Pair `revision = systolic.revision + diastolic.revision − 1`. A new pair is 1.
- Changing only one component (e.g. systolic) adds **1**.
- Changing time or metadata updates **both** rows, which adds **2**.
- So the pair revision is monotonic and detects every change, but **is not contiguous**. Clients must send back the value they received as `expectedRevision`, never assume +1.
- **Alternatives considered:**
  - `max(revisions)`: fails to detect some changes;
  - separate expected revisions per component: a clumsier API;
  - a pair table with its own revision column: a new table and a second source of truth.

**Entry validation (awaiting explicit owner approval, and a governance question):**
- Both components are required.
- Each is 1–400 mmHg with at most one decimal.
- Systolic must be strictly above diastolic.
- Unit `mmHg` only.

These are plausibility rules added during implementation, not clinical thresholds. However, GOVERNANCE §4 requires **clinical review for "any medical content, rule, threshold"** (DD-047). The owner should either:
- accept them as data-integrity rules outside that gate; or
- require clinical review of the bounds before acceptance.

Edge cases: they would refuse a reading with diastolic recorded as 0, or with systolic ≤ diastolic, which may occur in data-entry mistakes or unusual device output.

## 2. CI and the Definition of Done

### 2.1 Exact wording

[GOVERNANCE.md §3 Definition of Done](GOVERNANCE.md), item 4:

> 4. CI is green.

[MILESTONE-TRACKER standard exit gate](../roadmap/MILESTONE-TRACKER.md), item 2:

> 2. CI is green, with no reduction in tests or coverage.

### 2.2 Status of CI itself

- `.github/workflows/ci.yml` (M0.3) has **never run**: the repository has **no remote** (`git remote -v` is empty).
- M0.3 is **Implemented, not Tested**.

### 2.3 Each CI job compared with local evidence (2026-12-05)

| CI job / step | Command in the workflow | Local result | Met locally? |
|---|---|---|---|
| docs: trace check | `python3 docs/tools/trace.py --check` | 0 problems | Yes |
| docs: generated docs committed | `git diff --exit-code -- docs/` after regeneration | Outputs are current, but **uncommitted** | Only after commit |
| backend: install, `prisma generate` | `pnpm install --frozen-lockfile`, `prisma generate` | Works locally | Yes |
| **backend: typecheck** | **`pnpm exec tsc --noEmit -p tsconfig.json`** (includes tests) | **15 errors** in `authentication.service.spec.ts` (3; since M1.2 changed `LoginResult`), `break-glass.e2e-spec.ts` (5, M1.4) and `consent-legacy-backfill.e2e-spec.ts` (7, M1.3). TD-45. | **No.** Local evidence used `tsconfig.build.json` (excludes tests), which is clean. |
| backend: lint | `pnpm lint` | 0 errors, 11 warnings | Yes |
| backend: build | `pnpm build` | OK | Yes |
| backend: unit | `pnpm test` | 621/621 | Yes |
| backend: e2e | `pnpm test:e2e` (compose stack built by CI) | 673/673 with a locally running stack | Yes (stack not built from images in CI form) |
| intelligence | `ruff check app tests`, `pytest -q` | ruff clean, 65/65 | Yes (CI also installs Tesseract) |
| images | `docker build` backend and intelligence, smoke runs | Backend image **never built** (npm registry timeouts from Docker on this network, M0.3) | **No** |
| secret-scan | gitleaks over **full Git history** | History clean as of M0.3. **Once current files are committed, 3 findings**, all synthetic: a placeholder policy id in migration `20261205130100`, a synthetic `token=` value in `json-logger.spec.ts`, and a test JWT in `redaction.spec.ts`. No allowlist (`.gitleaksignore`) exists. | **No** (would fail) |
| dependency-audit | `pnpm audit --prod --audit-level=high` | Exit 1, 4 findings (R-20, Prisma CLI tooling chain) | **No** (known, expected to fail) |

**Correction needed in the records (not made, report only):** the M2.1 and M2.2 exit evaluations say "CI: green by the local equivalent". That is accurate for tests, lint, build and docs, but **not** for the CI typecheck step, images, secret scan or dependency audit.

**Coverage:** "no reduction in tests or coverage" — test counts only increased. Coverage has **never been measured** (no coverage step in CI).

### 2.4 Options for a genuine CI run (no remote created, Git configuration unchanged)

| Option | What it needs | Genuine CI? | Notes |
|---|---|---|---|
| A. GitHub repository + GitHub-hosted runners (as designed) | A GitHub account or organisation; a private repository; **owner** adds the remote and pushes a branch (authorisation); Actions enabled; branch protection later | **Yes** | No repository secrets needed (CI generates throwaway ones). Pulls `postgres:17`, Redis, Mailpit, `ghcr.io/gitleaks`, npm and PyPI, which hosted runners can reach. Fixes the local registry problem for the image build. Will be red until the issues below are resolved. |
| B. GitHub repository + self-hosted runner on this Mac | Same as A plus runner registration; workflow labels `ubuntu-latest` don't match macOS, so a workflow change is needed | Partly | Inherits the local Docker registry problem; not recommended |
| C. Run the workflow locally with `act` | `act`, Docker | **No** (emulation) | Gives better fidelity than ad-hoc commands, but doesn't satisfy "CI is green" |
| D. Another CI provider | Rewrite the workflow | Yes | Out of scope; no benefit over A |

**To make option A green** (each is separate, authorised work):
1. Fix the 15 test type errors (TD-45).
2. Add a reviewed `.gitleaksignore` (fingerprints of the 3 synthetic findings), or change the fixtures.
3. Decide R-20: remediate, or accept `dependency-audit` red with a recorded exception (M0.3 already expects it to fail).
4. Get the first image build on a hosted runner.

## 3. Version-control audit (read-only)

| Item | Value |
|---|---|
| Branch | `chore/m0.2-repository-baseline` |
| Last commit | `fd46d27` ci: add CI pipeline, container images and pinned Python deps (M0.3) |
| Previous commits | `b5ae286` docs · `eab2f80` existing backend/intelligence/vision · `c2ca8ae` M0.2 hygiene · `f196419` foundation |
| Remote | none |
| Changed paths | **240**: 102 modified (`M`), 138 untracked (`??`), **0 deleted**, nothing staged |

### 3.1 Sensitive, generated and unrelated content

- **Environment files:** `backend/.env` and `backend/.env.e2e` are git-ignored (verified with `git check-ignore`). Only the example files changed (`backend/.env.example`, `backend/.env.e2e.example`), adding `MFA_ENCRYPTION_KEY=` and `STAFF_JWT_SECRET=` with **empty** values.
- **Generated client:** `backend/src/generated/prisma/` is ignored (`backend/.gitignore:9`) and not in the change set.
- **Secrets:** the gitleaks scan of the working-tree change set gives 3 findings, all synthetic test or placeholder values (§2.3). No real secret was found.
- **No** build output, `node_modules`, private storage, logs, databases or OS files are in the change set.
- **Unrelated changes:** none identified. Every path maps to a milestone task log entry from M0.4 onward. Notable shared files:
  - `backend/pnpm-lock.yaml` and `backend/package.json` (dependencies added across M0.5–M1.4);
  - `backend/benchmarks/health-timeline-http.bench.ts` (M2.2 fix for M2.1 provenance);
  - root `README.md`.

### 3.2 Paths by milestone (path patterns plus task logs; approximate where noted)

| Group | Paths | Notes |
|---|---|---|
| M0.5 operations (observability, health, outbox correlation) | 27 | Mostly new files |
| M1.1 sessions and HTTP security | 20 | Mostly new files |
| M1.2 recovery and MFA | 23 | New files and 2 migrations |
| M1.3 consent | 20 | New and modified; 2 migrations, 1 rollback |
| M1.4 staff, break-glass, audit review | 26 | New files, 1 migration, 1 rollback |
| M2.1 provenance | 11 | New files, 1 migration, 1 rollback |
| M2.2 revisions, blood pressure, lab results | 15 code + 1 doc | New files, 1 migration, 1 rollback |
| **Shared by several milestones (code)** | **78** | `schema.prisma`, `app.module.ts`, `main.ts`, access control, audit, authentication, every record service, DTO and unit spec, timeline, several e2e specs and helpers. **Each contains changes from more than one milestone; hunks are interleaved.** |
| Docs (several milestones) | 18 modified | Product specs, tracker, traceability, ADRs, risks, task log, architecture |
| M1.5 design (docs only) | 1 | `docs/engineering/M1.5-PLAN.md` (frozen) |

Total: 240. The per-milestone grouping of new files is reliable. Modified shared files cannot be attributed to one milestone.

### 3.3 Commit strategies

| Strategy | Reviewable | Each commit builds and passes? | Recommendation |
|---|---|---|---|
| **S1. New branch from `fd46d27` with 2 commits:** (1) all code, tests and migrations (verified: unit 621, e2e 673); (2) all docs. Commit messages list the milestones and the task-log sections. | Yes, with the task log as the map | Commit 1 is the verified tree; commit 2 is docs only | **Recommended.** Truthful, because the working tree only contains the final state. |
| S2. One commit per milestone using new files only, shared files last | Looks granular | **No**: intermediate commits reference missing wiring and would not build or pass | Not recommended (misleading history, not bisectable) |
| S3. Reconstruct per-milestone hunks (`git add -p`) | Most granular | Unverified, since no intermediate state was ever tested | Not feasible safely (interactive staging unsupported here; hunks interleave) |

**Prerequisites before any commit** (owner decisions):
- Branch name: e.g. `feat/m0.4-m2.2-foundation`, rather than continuing on `chore/m0.2-repository-baseline`.
- Whether to add the `.gitleaksignore` first, so that the history stays scannable.
- Whether the docs commit includes the frozen M1.5 plan and this package.
- Nothing is staged, committed or pushed without explicit authorisation.

## 4. Final acceptance decision matrix (statuses unchanged)

| Decision | Current status | Ready? | Evidence | Open points for the owner | Options |
|---|---|---|---|---|---|
| **M2.1 acceptance** | Tested | Criteria met (HDF-023 fixed 2026-12-05) | All 10 requirements meet their criteria; unit 621, e2e 673; 6 + 2 mutation checks; [acceptance review](ACCEPTANCE-REVIEW-M2.1-M2.2.md) | Depends on ADR-041/042; the CI question; TD-38/39/40 carried | Accept · Accept with recorded CI exception · Defer until CI is green |
| **M2.2 acceptance** | Tested | Criteria met (HDF-026 test gap closed) | All 6 requirements meet their criteria; 15 + 1 mutation checks; scratch-database migration tests | Depends on M2.1 and ADR-043/044 (including the flagged points); TD-41/42/43/46 carried | Accept · Accept with recorded CI exception · Defer |
| **ADR-041** | Proposed (P1–P3 approved) | Implemented and tested | §1.1 | None beyond formal acceptance | Accept · Amend |
| **ADR-042** | Proposed | Implemented and tested | §1.2 | Interceptor approach is temporary (TD-39) | Accept · Accept with TD-39 noted |
| **ADR-043** | Proposed (R1, R2, refinements A, B, D, E, F approved) | Implemented and tested | §1.3 | **Edited vs corrected semantics** (table in §1.3) | Accept as is · Amend semantics (code and test change) |
| **ADR-044** | Proposed (R3, refinement C approved) | Implemented and tested | §1.4 | **Pair revision formula**; **entry validation bounds**, plus whether they need clinical review (GOVERNANCE §4) | Accept · Accept with bounds sent to clinical review · Amend |
| **Local verification as a CI substitute** | — | **Partial** | §2.3: tests, lint, build and docs met; **typecheck (TD-45), images, secret scan and dependency audit not met** | DoD item 4 / exit gate item 2 | Accept a recorded, scoped exception (tests, lint, build only) · Require TD-45 fix and gitleaks allowlist first · Require a genuine CI run (option A) |
| **Version-control authorisation** | Nothing committed since M0.3 | Strategy S1 available | §3 | Branch name; allowlist first; scope of the docs commit | Authorise S1 · Authorise S1 after the TD-45 and gitleaks prerequisites · Defer |

**Suggested order (for the owner's consideration; nothing done):**
1. Decide the ADR-043/044 flagged points.
2. Decide the CI substitute. If a scoped exception is chosen, record its exact scope.
3. Optionally authorise the TD-45 fix and the gitleaks allowlist.
4. Authorise commit strategy S1.
5. Record acceptance of ADR-041..044, M2.1 and M2.2.
6. Later, option A for a genuine CI run.

## 5. Update after the owner's instruction "Fix errors first" (2026-12-05)

Statuses remain unchanged: M2.1/M2.2 Tested, ADR-041..044 Proposed, M0.3 Implemented.

- **TD-45 fixed.** The 15 test type errors are resolved without removing any assertion:
  - `authentication.service.spec.ts`: asserts `mfaRequired === false` and narrows to a session result before reading tokens.
  - `break-glass.e2e-spec.ts` and `consent-legacy-backfill.e2e-spec.ts`: assert that each looked-up row or queue entry exists before reading its fields. This is stricter than before.
- **Secret-scan allowlist.** New root `.gitleaks.toml` (default rules kept), read automatically by the CI `gitleaks git` step. There are three allowlists, each scoped to one rule, one file and the exact synthetic value.
  - Proven narrow: the same value in another file is still reported, and a new realistic token in the allowlisted file is still reported.
  - I also reworded one line in this package, which had quoted a synthetic token literally.
- **Updated §2.3 (local equivalent of each CI job):**

| CI job / step | Before | Now |
|---|---|---|
| backend: typecheck (`tsc -p tsconfig.json`) | 15 errors | **exit 0** |
| secret-scan | would fail once committed (3 findings) | **no leaks**: full Git history (`gitleaks git`) and the complete working tree with the config (`gitleaks dir`) |
| docs, lint, build, unit, e2e, intelligence | met | met: lint 0 errors / 11 warnings; unit 621/621; e2e 673/673; ruff clean; pytest 65/65; schema diff empty; `trace.py --check` 0 problems |
| images | backend image never built | unchanged: still unverified (network) |
| dependency-audit | fails (R-20) | unchanged: still fails (R-20, expected) |
| docs: generated docs committed | needs commit | unchanged: needs commit |

- **Remaining for "CI is green":**
  - a genuine run (option A);
  - the first backend image build;
  - an R-20 decision (remediate, or a recorded exception for `dependency-audit`).
- **Matrix row "Local verification as a CI substitute":**
  - every job that can run locally now passes;
  - the two exceptions are images (unverified) and dependency-audit (known R-20 failure).

## 6. Owner decision: CI substitute (2026-12-05)

**Decision (owner, 2026-12-05):** "Accept local runs."

- **Scope:** satisfies Definition of Done item 4 ("CI is green") and exit-gate item 2 **for the acceptance of M2.1 and M2.2 only**. It is not a standing waiver for later milestones, and it does not change M0.3 (still Implemented, not Tested).
- **What it accepts:** the 2026-12-05 local runs of every CI job that can run locally (§5):
  - docs trace check;
  - CI type-check `tsc -p tsconfig.json`;
  - lint, build, unit 621/621, e2e 673/673;
  - ruff, pytest 65/65;
  - gitleaks over full history and the working tree.
- **Recorded exceptions (not met, accepted as known):**
  1. **images:** the backend container image has never been built (registry access from Docker on this network);
  2. **dependency-audit:** `pnpm audit --prod --audit-level=high` fails on R-20 (Prisma CLI tooling chain);
  3. **docs "generated docs committed":** can't hold until the work is committed;
  4. **coverage:** "no reduction in coverage" can't be shown, because coverage has never been measured; test counts only increased.
- **Still pending, decided separately:**
  - ADR-041..044, including the ADR-043 edited/corrected semantics and the ADR-044 revision formula, validation bounds and clinical-review question;
  - acceptance of M2.1 and M2.2;
  - commit authorisation.
- **Not changed by this decision:** any milestone, ADR or requirement status.

## 7. Owner decision: blood-pressure entry limits go to clinical review (2026-12-05)

**Decision (owner, 2026-12-05):** "Clinical review first", for the ADR-044 entry-validation limits.

- **Recorded as:**
  - clinical review request [CR-001](../clinical-governance/CR-001-blood-pressure-entry-limits.md) (OPEN);
  - debt item TD-54 (limits provisional until reviewed);
  - a note in ADR-044.
  
  The code is unchanged; the limits stay in force as provisional.
- **Blocking fact:** no clinical reviewer exists yet. Reviewer sourcing is DD-047 (OPEN, Founders, target M3.5). CR-001 can't be completed until DD-047 is decided.
- **Effect on the open decisions:**

| Item | Effect |
|---|---|
| ADR-044 | Can't be Accepted as a whole until CR-001 is complete |
| M2.2 acceptance | Depends on ADR-044, so it is **blocked on CR-001**, and therefore on DD-047, unless the owner chooses otherwise (options below) |
| M2.1 acceptance | **Not affected** (depends on ADR-041/042 only) |
| ADR-043 edited/corrected semantics | **Still awaiting the owner's decision** (not answered by this decision) |
| ADR-044 paired revision formula | **Still awaiting the owner's decision** (not answered by this decision) |

- **Options for M2.2** (owner's choice; nothing done):
  1. **Wait** for CR-001: M2.2 stays Tested until a reviewer exists (DD-047, M3.5 path).
  2. **Split ADR-044:**
     - accept the pairing model and the revision formula now;
     - move the entry limits into a separate Proposed ADR, held for CR-001.
     
     M2.2 could then be accepted with TD-54 recorded as an open condition. HDF-041's criteria ("paired entity or pairing key; migration without loss") don't depend on the limits.
  3. **Bring DD-047 forward** to obtain a reviewer earlier.

## 8. Owner decision: split ADR-044 (2026-12-05)

**Decision (owner, 2026-12-05):** "Split ADR-044" (option 2 of §7).

- **ADR-044** now covers only the pairing model:
  - the paired routes;
  - the pair integrity trigger;
  - immutability of the pairing;
  - the pair revision formula;
  - legacy pairing.
  
  Status: **Proposed**.
- **ADR-051 (new, Proposed)** holds the entry value limits (both components, 1–400, one decimal, systolic > diastolic, mmHg only). It is held for [CR-001](../clinical-governance/CR-001-blood-pressure-entry-limits.md) and can't be Accepted before a qualified review (DD-047). The limits stay enforced as provisional (TD-54).
- **Code is unchanged.** Code comments citing ADR-044 refer to the pairing model, which stays in ADR-044.
- **Effect:**

| Item | Now |
|---|---|
| ADR-044 | Proposed. Can be accepted without the clinical review. Still awaiting the owner's decision on the **pair revision formula** (§1.4) |
| ADR-051 | Proposed, held for CR-001 |
| M2.2 acceptance | No longer blocked by CR-001. Depends on ADR-043 and ADR-044; TD-54 would be carried as an open condition |
| M2.1 acceptance | Unchanged; depends on ADR-041/042 |
| ADR-043 edited/corrected | Still awaiting the owner's decision |

## 9. Owner decision: ADR-043 and ADR-044 flagged points approved (2026-12-05)

**Decision (owner, 2026-12-05):** "Approve both".

1. **ADR-043, edited versus corrected:** approved as specified in §1.3.
   - `edited` = a previous revision exists;
   - `corrected` = a previous revision exists and a `USER_CORRECTION` was stated; it stays true;
   - `lastCorrectedAt` = time of the latest stated correction;
   - status changes and plain edits are never labelled corrections;
   - markers come only from database-maintained columns.
2. **ADR-044, pair revision formula:** approved as specified in §1.4.
   - pair `revision` = systolic.revision + diastolic.revision − 1;
   - starts at 1, monotonic, detects every change, not contiguous;
   - used as the pair's `expectedRevision`.

- **Recorded** in the ADR status labels. No code changes are needed: both are implemented and tested as approved.
- **Not changed:** ADR-041..044 remain **Proposed** until the owner formally accepts them; M2.1 and M2.2 remain **Tested**.

**Remaining decisions:**

| Item | Open points |
|---|---|
| ADR-041 | Formal acceptance only |
| ADR-042 | Formal acceptance only (TD-39 noted) |
| ADR-043 | Formal acceptance only (flagged point approved) |
| ADR-044 | Formal acceptance only (flagged point approved; limits moved to ADR-051) |
| ADR-051 | Held for CR-001 / DD-047 |
| M2.1 acceptance | Ready; depends on ADR-041/042; CI substitute accepted (§6) |
| M2.2 acceptance | Ready; depends on ADR-043/044; CI substitute accepted (§6); TD-54 carried open |
| Commit | Not authorised |

## 10. Owner decision: acceptance (2026-12-05)

**Decision (owner, 2026-12-05):** "Accept all".

| Item | Status before | Status now |
|---|---|---|
| ADR-041 Provenance taxonomy and input channel | Proposed | **Accepted** |
| ADR-042 Health-record registry and provenance exposure | Proposed | **Accepted** (TD-39 noted) |
| ADR-043 Record revisions (edited/corrected approved in §9) | Proposed | **Accepted** |
| ADR-044 Paired blood pressure (pair revision formula approved in §9; limits split out in §8) | Proposed | **Accepted** |
| ADR-051 Blood-pressure entry limits | Proposed | **Proposed** (unchanged; held for CR-001) |
| M2.1 Provenance & verification taxonomy | Tested | **Accepted** |
| M2.2 Correction history & record revisions | Tested | **Accepted**, with TD-54 carried as an open condition |
| FND-046, HDF-002, HDF-005, HDF-007, HDF-014, HDF-016, HDF-018, HDF-023, HDF-060, HDF-062 (M2.1) | TS | **AC** |
| HDF-006, HDF-021, HDF-025, HDF-026, HDF-041, MED-040 (M2.2) | TS | **AC** |

**Basis:**
- **Acceptance criteria:** every assigned requirement verified (acceptance review §2; remediation §6 of that review).
- **Re-verification on 2026-12-05:**
  - unit 621/621; e2e 673/673;
  - CI type-check clean; lint 0 errors; build OK;
  - ruff clean; pytest 65/65;
  - gitleaks clean (history and working tree);
  - schema diff empty; `trace.py --check` passes.
- **Owner decisions:**
  - CI substitute (§6), with recorded exceptions: images, dependency-audit (R-20), generated-docs commit check, coverage;
  - clinical review of the limits (§7) and the ADR-044 split (§8);
  - approval of the flagged points (§9).

**Carried open, not blocking acceptance:**
- **M2.1:** TD-38 (partly mitigated), TD-39, TD-40.
- **M2.2:** TD-41, TD-42, TD-43, TD-46, TD-54.
- **Parent requirements stay as they are:** HDF-001, HDF-003, HDF-004, HDF-010, HDF-013, HDF-020 and FND-029 have children in other milestones and are not yet met.
- **M0.3** (CI) remains Implemented, not Tested. The CI substitute applies to this acceptance only.
- **Development database:** neither migration has been applied (separate authorisation).
- **Version control:** nothing since M0.3 is committed (separate authorisation; strategy S1 in §3.3).

**Effect on M1.5:** its prerequisites (M2.1, M2.2 Accepted) are met. Implementation of the frozen plan still requires the owner's separate, explicit authorisation.

