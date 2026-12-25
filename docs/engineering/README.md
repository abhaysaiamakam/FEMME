# FEMME Engineering Records

Maintained alongside the code. Product source of truth: [`/FEMME.md`](../../FEMME.md).

| Record | Purpose |
|---|---|
| [GOVERNANCE.md](GOVERNANCE.md) | How every milestone is built, verified and recorded (rules, DoD, review gates) |
| [AUDIT-2026-12-04.md](AUDIT-2026-12-04.md) | Baseline engineering audit (architecture, inventory, test baseline, next task); its §15 roadmap is superseded by the master roadmap |
| [TRACEABILITY.md](TRACEABILITY.md) | **Generated** master requirements traceability matrix (908 requirements) |
| [TRACEABILITY-BASELINE-2026-12-04.md](TRACEABILITY-BASELINE-2026-12-04.md) | Archived first matrix (legacy IDs, mapped in [product/README](../product/README.md#legacy-id-mapping)) |
| [RISKS-AND-DEBT.md](RISKS-AND-DEBT.md) | Security/privacy risk register and technical debt register |
| [DECISIONS.md](DECISIONS.md) | Architecture decision log |
| [../roadmap/MILESTONE-TRACKER.md](../roadmap/MILESTONE-TRACKER.md) | **Current** milestone tracker (P0–P20, 109 milestones) |

Full documentation index: [docs/README.md](../README.md).

API contracts and the migration history currently live in code: routes in `backend/src/modules/*/*.controller.ts` (inventory in the audit, §3) and migrations in `backend/prisma/migrations/` (14, from `20261121165325_initial_femme_foundation` to `20261124131210_reproductive_observation_foundation`). An OpenAPI document is planned (TD-08).

## Provisional milestone list (2026-12-04 audit — superseded)

Superseded on 2026-12-04 by [roadmap/MILESTONE-TRACKER.md](../roadmap/MILESTONE-TRACKER.md) (ADR-016). Kept for history: provisional M0 ≈ new P0; M1 ≈ P1/P2; M2 ≈ P7; M3 ≈ P4; M4 ≈ P9 + M2.7; M5 ≈ P5/P8; M6 ≈ P11; M7 ≈ P10; M8 ≈ P13; M9+ ≈ P12, P14–P20.

| Milestone | Scope | Status |
|---|---|---|
| M0 Baseline | Build green, calendar-date contract complete, storage ignored, `.env.example`, code committed, e2e baseline, CI | In progress — Task 0.1 done 2026-12-04 (build green, date contract, e2e baseline); remaining: 0.2–0.4 |
| M1 Foundation gaps | Consent policy bootstrap, auth completion + rate limiting, correction history, OpenAPI | Not started |
| M2 First intelligence slice | PY reproductive endpoint, prediction job, findings/evidence store | Not started |
| M3 Web v1 | Next.js client over existing APIs | Not started |
| M4 Sharing + reports | Share API, six-digit codes, access history, doctor-ready PDF; export/deletion | Not started |
| M5 Labs, reminders, notifications | | Not started |
| M6 Cross-condition engine v1 | | Not started |
| M7 Condition modules | Migraine, PCOS first | Not started |
| M8 FEMME AI v1 | Retrieval, safety, evaluation, conversational logging | Not started |
| M9+ | Pregnancy/postpartum/dependents, PAHE, proactive, mobile/offline, integrations, community, behaviour, governance, DR | Not started |

## Test baseline history

| Date | Typecheck | Unit (backend) | E2E (backend) | Python |
|---|---|---|---|---|
| 2026-12-04 (audit) | FAIL (2 errors) | 406 pass / 11 fail | not run (Docker down) | 65 pass |
| 2026-12-04 (Task 0.1) | PASS; `nest build` PASS | 419 pass / 0 fail | 442 pass / 0 fail (with intelligence service on :8010) | 65 pass |
| 2026-12-04 (M0.2) | PASS; `nest build` PASS | 419 pass / 0 fail | 442 pass / 0 fail (with intelligence service on :8010) | 65 pass |
| 2026-12-04 (M0.3) | PASS (no backend code change) | not re-run (no backend code change) | 442 pass / 0 fail (intelligence from **docker compose**) | 65 pass; ruff clean |
| 2026-12-05 (M1.1) | PASS; `nest build` PASS; oxlint 0 errors / 11 pre-existing warnings | 550 pass / 0 fail | 489 pass / 0 fail (27 files; intelligence from docker compose) | 65 pass |
| 2026-12-05 (M2.1/M2.2 acceptance review) | PASS; `nest build` PASS; oxlint 0 errors / 11 pre-existing warnings | 621 pass / 0 fail | 673 pass / 0 fail (46 files; intelligence from docker compose) | 65 pass |
| 2026-12-05 (M2.2) | PASS; `nest build` PASS; oxlint 0 errors / 11 pre-existing warnings | 621 pass / 0 fail | 671 pass / 0 fail (46 files; intelligence from docker compose) | 65 pass |
| 2026-12-05 (M2.1) | PASS; `nest build` PASS; oxlint 0 errors / 11 pre-existing warnings | 616 pass / 0 fail | 607 pass / 0 fail (42 files; intelligence from docker compose) | 65 pass |
| 2026-12-05 (M1.4) | PASS; `nest build` PASS; oxlint 0 errors / 11 pre-existing warnings | 600 pass / 0 fail | 592 pass / 0 fail (40 files; intelligence from docker compose) | 65 pass |
| 2026-12-05 (M1.3) | PASS; `nest build` PASS; oxlint 0 errors / 11 pre-existing warnings | 587 pass / 0 fail | 555 pass / 0 fail (36 files; intelligence from docker compose) | 65 pass |
| 2026-12-05 (M1.2 exit) | PASS; `nest build` PASS; oxlint 0 errors / 11 pre-existing warnings | 579 pass / 0 fail | 528 pass / 0 fail (32 files; intelligence from docker compose) | 65 pass |
| 2026-12-05 (M1.2) | PASS; `nest build` PASS; oxlint 0 errors / 11 pre-existing warnings | 579 pass / 0 fail | 522 pass / 0 fail (30 files; intelligence from docker compose) | 65 pass |
| 2026-12-04 (M0.5) | PASS; `nest build` PASS; oxlint 0 errors / 11 pre-existing warnings | 511 pass / 0 fail | 465 pass / 0 fail (intelligence from docker compose) | 65 pass |

## Task log

### Task 0.1 — Restore compiling backend; complete reproductive calendar-date contract (2026-12-04)

- **Scope:** finish ADR-009 (`YYYY-MM-DD` in and out for reproductive dates) in cycle-records and cycle-predictions; fix TD-01/TD-02.
- **Changes:**
  - `backend/src/modules/cycle-records/cycle-records.service.ts`: removed the duplicate `toResponse` (build error); applied it on list, get, create and update. Previously it was never called, so responses returned ISO timestamps, which contradicted the e2e contract.
  - `backend/src/modules/cycle-predictions/cycle-predictions.service.ts`: `predictedDate` is now parsed with `parseCalendarDate` (rejects timestamps and impossible dates); removed the lenient `validatePredictionDate`; create, list and get now return `YYYY-MM-DD`.
  - `backend/src/modules/cycle-records/__tests__/cycle-records.service.spec.ts`: client input fixtures moved to `YYYY-MM-DD`; expected responses use the serialised shape; added two regression tests (timestamp input rejected, update returns calendar dates).
- **API contract impact:** brings services in line with the contract already asserted by the e2e suites and migration `20261124093131`. No schema or migration change. No external consumers exist yet. The timeline reads via SQL and is unaffected.
- **Results (executed):** `tsc --noEmit` clean · `nest build` OK · unit 419/419 · e2e 442/442 · pytest 65/65 · oxlint 0 errors (4 pre-existing warnings, TD-13).
- **Finding:** `document-processing.e2e-spec.ts` is a real integration test and needs the FastAPI service running on `FEMME_INTELLIGENCE_URL` (127.0.0.1:8010). Nothing starts it automatically, and without it the test fails with `fetch failed`. Recorded as TD-16.
- **Next task:** 0.2 — git-ignore private storage, add `.env.example` files, commit the existing code to a branch (owner approval needed).

### Task M0.4 — Product, architecture and roadmap documentation system (2026-12-04)

- **Scope:** documentation and planning only. No application code, schema, migrations or dependencies changed.
- **Read:** all 3,782 lines of FEMME.md (2,056 meaningful lines, 225 headings incl. the FEMME AI, Digital Behaviour and Proactive AI addenda); existing engineering docs; repository.
- **Created:**
  - `docs/README.md`
  - `docs/product/` (README + 19 specs; generated SOURCE-REGISTER)
  - `docs/architecture/` (README + 6 docs, 15 Mermaid diagrams; plus 1 dependency graph in roadmap)
  - `docs/roadmap/` (MASTER-ROADMAP, PHASE-DEPENDENCIES, MILESTONE-TRACKER, DEFERRED-DECISIONS; generated COVERAGE-REPORT)
  - `docs/engineering/GOVERNANCE.md`
  - `docs/tools/trace.py`
- **Updated:**
  - TRACEABILITY.md (now generated; old matrix archived as TRACEABILITY-BASELINE-2026-12-04.md)
  - DECISIONS (ADR-014..019)
  - RISKS-AND-DEBT (R-16..R-19, TD-17)
  - AUDIT-2026-12-04.md (corrected endpoint path to `/internal/v1/document-extractions/{id}`)
- **Results (executed):** `python3 docs/tools/trace.py --check` → 908 requirements, 0 uncovered FEMME.md lines, 0 unassigned, 0 unknown references, 0 duplicate IDs, 0 broken links. Application test suites were not re-run, since no code changed.
- **Next task:** M0.2 (needs owner authorisation to commit).

### Task M0.2 — Repository hygiene and versioned baseline (2026-12-04)

- **Scope:** close R-02, TD-05 and TD-06, and mitigate R-01 by committing the existing code on a branch (owner-authorised).
- **Changes:**
  - `.gitignore`: `.femme-private-storage/` ignored at the root.
  - `backend/.gitignore`: allows `.env.example` and `.env.e2e.example`.
  - New example env files: `.env.example`, `backend/.env.example`, `backend/.env.e2e.example`, `intelligence/.env.example`. They have the same keys as the real files, with placeholder secrets.
  - Root `README.md` rewritten (setup, tests, privacy rules). It replaces the deleted initial README.
  - `backend/README.md` replaced (it was the Nest starter).
  - Stale `backend/generated/prisma` (15 models, unreferenced, git-ignored) moved out of the repo.
- **Not changed:** application code, schema and migrations. The default storage root stays the same; it is ignored rather than relocated, to avoid a behaviour change.
- **Results (executed):** `prisma generate` OK · `tsc --noEmit` OK · `nest build` OK · unit 419/419 · e2e 442/442 · pytest 65/65 · `trace.py --check` clean · secret scan 0 hits over 281 files · e2e left 0 files in private storage.
- **Git:** branch `chore/m0.2-repository-baseline` from `main`; not pushed.
- **Next task:** M0.3, the CI pipeline and reproducible environments (pin Python dependencies, add the intelligence service to compose and CI, dependency and secret scanning).

### Task M0.3 — CI pipeline and reproducible environments (2026-12-04)

- **Scope:** CI pipeline, pinned Python dependencies, container images, intelligence service in compose, secret and dependency scanning, docs check in CI. Covers OPS-007, SEC-015 (part) and SEC-016. Closes R-12, TD-16 and TD-17 (in workflow).
- **Added:**
  - `.github/workflows/ci.yml` with six jobs:
    - `docs`: `trace.py --check`, plus a check that the generated files are committed.
    - `backend`: install, prisma generate, typecheck, oxlint, build, unit, then e2e against docker-compose services with throwaway secrets.
    - `intelligence`: ruff and pytest.
    - `images`: builds and smoke-tests both images.
    - `secret-scan`: gitleaks over full history.
    - `dependency-audit`: `pnpm audit --prod --audit-level=high` and pip-audit.
  - `.github/dependabot.yml`: npm, pip, actions and docker.
  - `intelligence/Dockerfile` and `.dockerignore`; `backend/Dockerfile` (multi-stage, Node 26, production deps pruned from the same install, non-root) and `.dockerignore`.
  - `intelligence/requirements-dev.txt`, `intelligence/constraints.txt`, `intelligence/ruff.toml`.
- **Changed:**
  - `intelligence/requirements.txt`: now runtime-only, with exact pins.
  - `docker-compose.yml`: new read-only `intelligence` service on 127.0.0.1:8010.
  - Root README, architecture docs 03/04/06, statuses of SEC-015, SEC-016 and OPS-007, risks R-12 and R-20/R-21, debt TD-04, TD-16..TD-20.
- **Not changed:** application code, schema, migrations, Node dependencies and lockfile.
- **Results (executed):** see the tracker M0.3 evidence. Highlights: e2e 442/442 against the compose intelligence service; gitleaks 0 leaks; pip-audit clean; `pnpm audit --prod` fails on 3 Prisma-tooling advisories (R-20). The backend image was **not** verified locally because of Docker registry timeouts on this network; it is covered by the CI `images` job.
- **Environment note (owner action):** the local root `.env` `FEMME_INTELLIGENCE_TOKEN` differs from `backend/.env`/`.env.e2e`. Compose's intelligence service must use the backend token, or document processing gets 401. Secret files were not edited.
- **Git:** not committed (needs owner authorisation).
- **Next task:** R-20 remediation (dependency override, needs approval), then M0.5, the operational baseline.

### Task M0.5 — Operational baseline (2026-12-04)

- **Scope:** structured logging and redaction, error envelope, liveness/readiness, request IDs and correlation, outbox reliability. Covers OPS-001, OPS-003, OPS-005 and NFR-002, plus OPS-020 (part). Decisions in ADR-020..ADR-023.
- **Existing functionality found:**
  - No structured logging, request context, exception filter or request IDs.
  - A DB-only `/health`.
  - A complete document outbox: atomic insert, SKIP LOCKED claiming with leases, lock-token fencing, backoff and terminal state, deterministic BullMQ job IDs.
  - A processor that is idempotent under redelivery.
  - Error logs in `document-outbox-dispatcher.service.ts` and `document-extraction.processor.ts` that interpolated raw error messages.
- **Added:**
  - `src/observability/`: `request-context.ts`, `redaction.ts`, `json-logger.ts`, `request-context.middleware.ts`, `api-exception.filter.ts`, `observability.module.ts`.
  - `src/modules/platform-health/`: controller, readiness service, intelligence probe.
  - `document-processing.health.ts`, `queue-connection-monitor.ts`, `private-storage.health.ts`.
  - Migration `20261204180000_outbox_correlation_id`.
  - 9 new unit spec files and 2 new e2e specs.
- **Changed:**
  - `main.ts`: JSON logger.
  - `app.module.ts`: Observability and PlatformHealth modules.
  - `app.controller.ts` and `app.service.ts`: legacy `/health` moved to `HealthController`, same contract.
  - Document-processing service, dispatcher, processor, constants and module: correlation ID and structured logs.
  - `prisma/schema.prisma`: `DocumentProcessingOutbox.correlationId`.
  - `test/document-processing.e2e-spec.ts`: job-data assertion tightened to `{extractionId, correlationId: <response X-Request-ID>}`, a documented contract change.
- **API contract impact:**
  - Error bodies gain `requestId`, and `error` where Nest omitted it.
  - Malformed-JSON / body-parser errors now return fixed safe messages instead of parser text, which could quote the request body.
  - New `GET /health/live` and `GET /health/ready`.
  - Every response carries `X-Request-ID`.
  - BullMQ job data may include `correlationId`.
- **Results (executed):** see tracker M0.5 evidence. Unit 511/511, e2e 465/465, pytest 65/65, live JSON log and real Redis outage verification.
- **Correction:** the M0.1 entry's "4 pre-existing warnings" undercounted; the baseline is 11 (TD-13).
- **Owner actions:**
  - The local development database `femme` does not yet have migration `20261204180000_outbox_correlation_id`. Run `migrate deploy` before starting the API against it; I applied it only to `femme_test`.
  - Root `.env` intelligence-token mismatch (from M0.3) still applies.
- **Git:** not committed.
- **Next task:** close M0.5's open criteria (TD-24 chaos test, OPS-001 transaction audit) or approve re-scoping, then M1.1.

### Phase transition — P0 → P1 (2026-12-05)

The owner moved development into P1. P0 is not reopened. Its open items are carried forward unchanged:
- M0.3: GitHub Actions never run, backend image never built, R-20 open.
- M0.5: OPS-001 transaction audit, NFR-002 worker-kill chaos test (TD-24).
- P0 technical debt in RISKS-AND-DEBT.md.

M0.3 and M0.5 remain **Implemented**, not Tested.

### Task M1.1 — Session & API security hardening (2026-12-05)

- **Scope:** IDN-031, IDN-032, IDN-035, IDN-036, SEC-010, SEC-011, SEC-012, SEC-018 (plus CON-010, CON-011, NFR-001 and SEC-001, unchanged and still passing). Decisions ADR-024..ADR-027. ADR-012 left OPEN with a recommendation.
- **Existing functionality found:**
  - Session-bound JWTs re-validated on every request.
  - Refresh rotation with family reuse detection.
  - argon2id hashing.
  - An enumeration-safe resend-verification endpoint.
- **Gaps found:** no logout or session management; register 409 on duplicates and 503 on SMTP failure (both enumeration channels); login skipping argon2 for unknown emails; no rate limiting, security headers or CORS.
- **Added:**
  - `src/security/`: rate-limit policies, Redis throttler storage, throttler guard, security module, HTTP security.
  - `src/configure-app.ts`.
  - `authentication/sessions.controller.ts`, `session-management.service.ts`, `refresh-cookie.ts`.
  - `identity/password-hashing.ts`, `identity/dummy-password-hash.ts`.
  - 4 unit spec files and 4 e2e spec files, plus `test/helpers/auth-flow.ts`.
- **Changed:**
  - `main.ts`; `app.module.ts` (SecurityModule).
  - `authentication.controller.ts`: cookie helper and policy decorators, constructor unchanged.
  - `authentication.module.ts`, `authentication.service.ts` (dummy verification).
  - `identity.service.ts` (enumeration-safe register), `identity.controller.ts` (policy decorators).
  - `platform-health/health.controller.ts` (`@SkipThrottle`).
  - `test/helpers/create-test-app.ts` (uses `configureApp`).
  - `test/e2e-setup.ts`: defaults `RATE_LIMIT_ENABLED=false` for functional suites.
- **Dependencies:** `@nestjs/throttler@6.8.0` and `helmet@8.3.0`. They add 26 lockfile lines and no new audit findings.
- **Migrations:** none.
- **Results (executed):** see tracker M1.1 evidence. Unit 550/550, e2e 489/489, pytest 65/65, two mutation checks, live verification.
- **Git:** not committed.
- **Next task:** owner decision on re-scoping IDN-036 (notifications → M8.1) and ADR-012 (→ M15.1), then M1.2.

### M1.1 re-scope (2026-12-05, owner-approved)

- IDN-036 was narrowed to rate limiting, lockout and enumeration-safe responses (TS). New-device notification and the security-event history became IDN-041, assigned to M8.1 (depends on NOT-001, PRO-020, CON-040).
- ADR-012 (mobile refresh transport) moved from M1.1 to M15.1. It is still OPEN.
- CON-011 was marked TS on existing evidence: code review of `AccessControlService.authorize` plus the access-control unit and e2e suites, which passed in the M1.1 run.
- M1.1 is now **Tested**, not Accepted. Its exit-gate "CI green" is a local equivalent, because GitHub Actions has never run (carried-forward M0.3).
- No code changed in this step.

### Task M1.2 — Password recovery, MFA & account recovery (2026-12-05)

- **Scope:** IDN-030, IDN-033, IDN-034, IDN-037, IDN-070, IDN-071, IDN-072, IDN-077 (plus CON-012 in part). Decisions ADR-028 (TOTP MFA) and ADR-029 (recovery and lockdown). DD-001 and DD-002 left OPEN (email-only, TOTP-only implemented).
- **Existing functionality found:** hashed single-use email verification tokens; session families with SERIALIZABLE revocation; no reset, MFA, lockdown or share suspension.
- **Added:**
  - `src/database/serializable-transaction.ts` (shared P2034 retry).
  - `authentication/mfa/`: `totp.ts`, `mfa-crypto.service.ts`, `mfa.service.ts`, `mfa-step-up.guard.ts`, `mfa.controller.ts`, `mfa.dto.ts`.
  - `authentication/recovery/`: `password-reset.service.ts`, `account-lockdown.service.ts`, `account-recovery.controller.ts`, `recovery.dto.ts`.
  - 3 unit spec files (`totp`, `mfa-crypto.service`, `mfa-step-up.guard`) and 3 e2e spec files (`password-reset`, `mfa`, `account-lockdown`); helpers `test/helpers/mfa-flow.ts` and mail helpers in `mailpit.ts`.
- **Changed:**
  - `authentication.service.ts`: MFA challenge on login, `completeMfaLogin`, lockdown checks, step-up carried across refresh.
  - `authentication.controller.ts`: `POST /auth/login/mfa`; constructor unchanged.
  - `jwt.strategy.ts`: rejects locked-down accounts.
  - `access-control.service.ts`: `RECOVERY_HOLD`, `PERMISSION_SUSPENDED`.
  - `email.service.ts`: reset email. `rate-limit.policies.ts`: 5 policies. `authentication.module.ts`: wiring.
  - Tests extended, none weakened: `jwt.strategy.spec.ts` expects the new `lockedDownAt` select and gains a lockdown test; `access-control.service.spec.ts` gains 3 tests; `rate-limiting.e2e-spec.ts` gains 2.
  - `.env.example`, `.env.e2e.example`: documented settings; `.env.e2e`: generated test-only key.
- **Dependencies:** none added.
- **Migrations:** `20261205120000_account_recovery_mfa`, `20261205121000_mfa_failure_lockout` (additive). Applied to `femme_test` only. A second migration rather than an edited first one because resetting `femme_test` needs explicit owner consent.
- **Results (executed):** see tracker M1.2 evidence. Unit 579/579, e2e 522/522, pytest 65/65, 7 mutation checks, clean migration replay.
- **Git:** not committed.
- **Next task:** owner decisions on DD-001/DD-002 and on re-scoping the IDN-037 and IDN-077 parts that depend on unbuilt routes; then M1.3.

### M1.2 re-scope (2026-12-05, owner-approved)

- DD-001 recorded as email-only for now (ADR-030) and DD-002 as TOTP-only for now (ADR-031); both DECIDED in DEFERRED-DECISIONS.
- IDN-033 is now TS: email verification only, on existing evidence (`authentication`, `auth-enumeration` e2e).
- IDN-037 narrowed to TOTP, recovery codes and the step-up mechanism (TS). Step-up on sharing, export and deletion became IDN-042 (M2.7, M9.1; tracks TD-27).
- IDN-077 narrowed to shares (TS). Dependents became IDN-078 (M12.6); staff/support tooling became IDN-079 (M1.4).
- Requirement count 909 → 912; `trace.py --check` passes.
- M1.2 stays **Implemented**: IDN-030 (lifecycle ownership) is still IP and was not part of the re-scope.
- No code changed in this step.

### M1.2 IDN-030 split and exit evaluation (2026-12-05, owner-approved)

- **IDN-030 kept** as the original source requirement, text and acceptance criteria unchanged, with "Parent of IDN-080, IDN-081, IDN-082" (ADR-032). It moved from M1.2 to M12.6, where its last part completes, and stays IP until all derived requirements are TS.
  - IDN-080 (M1.2): recovery preserves ownership. **TS.**
  - IDN-081 (M2.7): deactivation and closure. PL; not marked complete.
  - IDN-082 (M12.6): dependent separation and guardian transitions. PL; not marked complete.
- **Traceability tooling:** `docs/tools/trace.py --check` now verifies both directions of "Derived from" / "Parent of". Negative-tested: removing a child from the parent's Depends, or the "Derived from" note from a child, fails the check. Requirement count 912 → 915.
- **New evidence (test code only; no application code changed):**
  - `test/recovery-ownership.e2e-spec.ts` (5 tests): ownership snapshot of every row linked through `userId`, `ownerId` or `recipientId` in any table, before and after email reset, MFA recovery-code reset, lost-device sign-in and lockdown; own records readable; another person's unshared records denied (404); shared records held after email-only recovery; audit without health content; cascade of all recovery/MFA state on account deletion.
  - `test/recovery-logging.e2e-spec.ts` (1 test): all flows through the production JSON logger at debug level; no token, code, secret, password or email address in any of the 19 lines.
  - Mutation checks, each restored and verified byte-identical: lockdown rewriting a share's recipient fails the snapshot test; a recovery code in log message text fails the logging test. An email address and reset link in structured log fields were already removed by central redaction.
- **Security/privacy review (M1.2 exit gate item 4):**
  - Secrets at rest: reset and challenge tokens SHA-256-hashed; TOTP secrets AES-256-GCM with user-bound associated data; recovery codes keyed HMAC; the key only in the environment, required in production.
  - Secrets in transit and responses: the TOTP secret and recovery codes are returned once, with `Cache-Control: no-store`; reset tokens travel in the URL fragment.
  - Logging: one new log statement with an identifier (user ID and error object, on reset email failure); no token, code or password reaches a logger (e2e `recovery-logging`).
  - Enumeration: the reset request is identical for every address. `MFA_REQUIRED` is revealed only to the holder of a valid reset link, and `PASSWORD_RESET_REQUIRED` only after a correct password.
  - Abuse: per-IP and per-address limits; per-challenge and per-link attempt caps; per-account second-factor lock; replay protection.
  - Authorisation: recovery never writes ownership columns; recovery hold and share suspension enforced inside `AccessControlService`.
  - Residual risks R-24, R-25 and R-26 accepted or open as recorded; debt TD-27 to TD-30 open.
- **Exit evaluation:** all 8 assigned requirements TS; standard gate items 1–5 met (CI by local equivalent). M1.2 is **Tested**, not Accepted.
- **Outstanding, documented:** live-server check not run (dev DB `femme` not migrated; no dev `MFA_ENCRYPTION_KEY`, TD-30); GitHub Actions never run.
- **Results (executed):** unit 579/579; e2e 528/528 across 32 files; pytest 65/65; `tsc` OK; oxlint 0 errors and 11 pre-existing warnings; `trace.py --check` passes.
- **Git:** not committed.
- **Next task:** owner review of the M1.2 report and the M1.3 plan.

### Task M1.3 — Consent bootstrap & consent centre (2026-12-05)

- **Scope:** CON-001..CON-004, CON-007, FND-026, FND-027, IDN-015; re-scoped CON-005, IDN-016, CON-006 (owner-approved) into CON-041/IDN-083/CON-043 (M1.3) and CON-042, IDN-084 (M13.2), CON-044 (M16.1), CON-045 (M17.1). Decisions ADR-033, ADR-034, ADR-035; open decision DD-055.
- **Existing architecture found:**
  - Versioned, append-only consent decisions, advisory locks (policy, then user/purpose), and in-transaction enforcement via `AccessControlService` (6 of 8 purposes gate access).
  - The document worker re-checks consent when it claims a job.
  - `ConsentPolicyLifecycleService` existed but was never called; there was no seed, registry, review state, policy immutability or text pinning; nullable `policyId`/`purposeKey` (TD-12).
- **Added:**
  - Consent module: `consent-purposes.ts`, `consent-policy-governance.ts`, `consent-policy-administration.service.ts`, `consent-centre.service.ts`.
  - CLI: `src/cli/consent-admin.ts` and `consent-admin.module.ts`; `pnpm consent:admin`.
  - Migrations `20261205130000_consent_device_data_type` and `20261205130100_consent_policy_governance`; `prisma/rollback/20261205130100_consent_policy_governance.down.sql`.
  - Tests: 2 unit specs; e2e `consent-bootstrap`, `consent-legacy-backfill`, `consent-centre`, `consent-enforcement`; helper `test/helpers/scratch-database.ts`.
- **Changed:**
  - `access-purposes.ts`: derived from the registry.
  - `consent-policy-lifecycle.service.ts`: legacy and placeholder safeguards, operator metadata.
  - `consent.service.ts`: text hash on decisions, production filter, history order, `getPolicyForUser`.
  - `consent.controller.ts` (`/consent/centre`, `/consent/policies/:id`), `consent.module.ts`.
  - `schema.prisma`, `package.json` (script), `.env.example` (`CONSENT_ADMIN_OPERATORS`).
  - No existing test changed.
- **Dependencies:** none.
- **Migrations:** applied to `femme_test` only; the dev database is not migrated. The governance migration was edited before any non-test use to add BEGIN/COMMIT, and the `femme_test` checksum was updated to match.
- **Findings:**
  1. Prisma migrations are not transactional (TD-31).
  2. Reading predictions or extracted values created before a withdrawal is still allowed, by current specification (REP-039); recorded as DD-055, stated in the consent centre.
  3. Core processing is not consent-gated by design (R-27).
- **Security/privacy review:**
  - Consent is enforced server-side, and the centre state comes from the enforcement function.
  - Authentication alone never authorises gated processing (e2e).
  - Queued document jobs re-check consent (e2e).
  - Cycle-prediction generation stops on withdrawal.
  - History is append-only (trigger) and shows only her own decisions (e2e isolation); drafts are never exposed.
  - Placeholder text is never active or served in production; exact text is pinned per decision.
  - Administrative actions are allow-listed and audited, including refusals.
  - No health data, credentials or policy text in logs (e2e).
  - Residual risks: R-08, R-27, R-28; debt TD-31 to TD-33.
- **Results (executed):** see tracker M1.3 evidence. Unit 587/587, e2e 555/555, pytest 65/65, 8 mutation checks, live CLI run, clean migration replay.
- **Status:** Implemented, not Tested — FND-027 needs owner acceptance of CON-001..CON-006, and CON-005/006 now finish in later milestones.
- **Git:** not committed.
- **Next task:** owner review of the M1.3 report and a decision on FND-027.

### M1.3 FND-027 split and exit evaluation (2026-12-05, owner-approved)

- FND-027 kept unchanged (text and acceptance criterion "CON-001..CON-006 accepted") as the parent, now in M17.1, depending on CON-001, CON-005, CON-006 and the derived FND-045; it stays IP until those are TS and CON-001..CON-006 are Accepted by the owner.
- FND-045 (M1.3): the consent mechanism (explicit acceptance, per purpose, exact text pinned, append-only, server-enforced, withdrawal effective including queued work, future purposes inactive). **TS** on the M1.3 run's evidence; no new code or tests.
- Requirement count 922 → 923; `trace.py --check` passes, including the derivation links in both directions.
- Exit gate re-evaluated: all 11 assigned requirements TS; gate items 1–5 met (CI by local equivalent). M1.3 is **Tested**, not Accepted.
- Outstanding, documented:
  - no active production policy until reviewed text is supplied (R-08);
  - dev database `femme` not migrated;
  - GitHub Actions never run;
  - open items R-27, R-28, DD-055 and TD-31 to TD-33.
- **Git:** not committed.
- **Next task:** owner review of M1.3; then M1.4 (RBAC, staff access & audit review), which also replaces the interim consent CLI (ADR-034).

### Task M1.4 — RBAC, staff access & audit review (2026-12-05)

- **Scope:** CON-040, GOV-001, GOV-002, GOV-014, GOV-019 (→ GOV-025/026), IDN-079, SEC-003, SEC-040, SEC-042 (→ SEC-043/044); new CON-046 (M9.1), NOT-014 (M8.1). Owner decisions D1–D5; ADR-036..040 (Proposed).
- **Existing functionality found:**
  - No staff identities, roles or admin routes.
  - Access control granted only owners and shares.
  - Audit rows were mutable and had no staff attribution.
  - Consent policies were administered by CLI only.
- **Added:**
  - `src/modules/staff/` (permission registry, token service, auth service and guards, admin, support, audit search, break-glass grants, access reviews, bootstrap service, DTOs, controllers, module).
  - `src/cli/staff-admin.ts` and its module; `pnpm staff:admin`.
  - Migration `20261205140000_staff_access_and_audit_review` and its rollback.
  - Unit specs `staff-permissions`, `staff-guards-and-tokens`; e2e `staff-auth`, `staff-rbac`, `break-glass`, `audit-review`; helper `test/helpers/staff-flow.ts`.
- **Changed:**
  - `access-control.service.ts`: `authorizeBreakGlass`; deny-audit hardening for non-patient actors.
  - `audit.service.ts` (`staffActorId`).
  - `account-lockdown.service.ts` (staff-initiated attribution).
  - Consent lifecycle and administration services (staff attribution, `staff-api` channel).
  - Consent CLI (`--emergency` outside development/test).
  - `consent.module.ts`, `authentication.module.ts` (exports), `rate-limit.policies.ts` (`staffLogin`, `staffInvitation`), `email.service.ts` (staff invitation), `app.module.ts`, `schema.prisma`, `.env.example`, `.env.e2e(.example)`.
  - Tests updated for intended changes only: `audit.service.spec.ts` (insert shape + staff test), `consent-bootstrap.e2e-spec.ts` (`--emergency` plus a refusal test), `rate-limiting.e2e-spec.ts` (staff case).
- **Dependencies:** none added.
- **Migration:** applied to `femme_test` only. During development it was rolled back and re-applied once on `femme_test` to drop an unused counter column; it holds no staff data.
- **Security/privacy review:**
  - Staff identities are separate from patients. Tokens use a separate secret, audience and type, are session-bound, last 30 minutes and are re-validated on every request. No session exists without TOTP.
  - Permissions are deny-by-default, read from the database per request. No role reads health records, and clinical roles have nothing yet.
  - No self-administration; last-admin protection under advisory locks.
  - Support tools expose account state only, with no patient MFA or password reset.
  - Break-glass is the only staff record path: in-transaction with a row lock; expiry, revocation and scope enforced; every decision audited with grant and justification; denials survive rollback. Separation of duties is enforced in API and database; independent review carries flags.
  - Audit search is bounded and meta-audited; network fields are for the security role; the audit log is append-only.
  - Staff flows log no secrets or justifications (e2e).
  - Residual: R-30 (emergency path), R-31 (staff re-invite via mailbox), R-29 (updated), TD-34 to TD-37.
- **Results (executed):** unit 600/600; e2e 592/592; pytest 65/65; 10 mutation checks; live CLI and server checks; production boot refusal; clean migration replay and rollback; gitleaks clean.
- **Status:** Tested, not Accepted.
- **Git:** not committed.
- **Next task:** owner review of M1.4 and the ADRs; then M1.5 (Health profile & preferences completion).

### M1.4 SEC-040 split (2026-12-05, owner decision at review)

- The owner declined to read SEC-040's GOV-019 reference as met through GOV-025 alone, and asked for a split instead.
- SEC-040 is kept unchanged (text and acceptance criterion "= CON-040 + GOV-014, GOV-019") as the parent in M6.3, depending on CON-040, GOV-014, GOV-019, SEC-045 and SEC-046.
  - SEC-045 (M1.4): every access decision and privileged staff action audited, meta-audit, append-only log. **TS** on the M1.4 run's evidence (no new code or tests).
  - SEC-046 (M6.3): the staff-access audit is reviewed on its operating cadence (= GOV-026). PL; not marked complete.
- Requirement count 929 → 931; `trace.py --check` passes, including the derivation links in both directions.
- M1.4's assigned requirements are now CON-040, GOV-001, GOV-002, GOV-014, GOV-025, IDN-079, SEC-003, SEC-043 and SEC-045, all TS with no interpretation outstanding. M1.4 stays **Tested**, not Accepted.
- **Git:** not committed.

### Task M2.1 — Provenance & verification taxonomy (2026-12-05)

- **Scope:** FND-029, HDF-001..005, HDF-007, HDF-010, HDF-060, HDF-062; owner decisions P1–P4; ADR-041, ADR-042 (Proposed). Splits: HDF-014/015, HDF-016/017, HDF-018/019, HDF-023/024, FND-046/047.
- **Existing functionality found:**
  - `source`/`verification` on 10 record types, server-set and exposed.
  - No input channel and no class mapping.
  - No provenance on schedules, predictions or documents.
  - Schema defaults silently filled provenance.
  - Extracted values had their own review state.
- **Added:**
  - `src/modules/health-records/`: `provenance.ts` (mapping, workflows, evidence classes), `provenance-response.interceptor.ts`, `health-record-registry.ts`, `health-records.module.ts`.
  - Migration `20261205150000_provenance_taxonomy` and its rollback.
  - Unit specs `provenance`, `provenance-response.interceptor`, `health-record-registry`; e2e `provenance`, `provenance-migration`.
- **Changed:**
  - All 13 health-record create sites use `WORKFLOW_PROVENANCE`.
  - Documents mapper exposes provenance; observations carry `evidence`.
  - Timeline query/types/service carry channel and class (predictions and documents now show their real provenance).
  - `schema.prisma`; `app.module.ts`.
  - Eight e2e files' direct-insert fixtures gained the provenance of the workflow they represent; no assertion was weakened.
- **Dependencies:** none.
- **Migration:** applied to `femme_test` only. During development it was rolled back and re-applied once on `femme_test` to fix the guard-trigger defect.
- **Investigation (P4, HDF-003):**
  - Event time is optional on conditions (`diagnosedAt`), medications (`startedAt`), dose logs (`takenAt`), lab results (`collectedAt`) and documents (`documentDate`); each falls back to an always-present recorded time.
  - Units are optional on lab results (some are dimensionless) and on non-temperature reproductive values; medication dosage is free text (TD-11).
  - Nothing was made mandatory; these go to HDF-017 (M2.3).
- **Security/privacy review:**
  - Provenance is set only by server workflows; clients cannot supply it (400 on every route) or overwrite it (database trigger).
  - Invalid or ambiguous combinations are refused at the database and never defaulted in responses.
  - Unconfirmed AI extractions exist only as evidence; AI-generated explanations have no record representation.
  - Document links are kept and required for AI-derived lab results.
  - Ownership and authorisation are unchanged (all existing access suites pass; shared reads checked); no health data added to logs.
  - Residual: TD-38 to TD-40.
- **Results (executed):** unit 616/616; e2e 607/607; pytest 65/65; 6 mutation checks; migration replay, failure recovery and rollback verified; gitleaks clean.
- **Status:** Tested, not Accepted.
- **Git:** not committed.
- **Next task:** owner review of M2.1 and ADR-041/042; then M2.2 (Correction history & record revisions), which unblocks M1.5 together with M2.1.

### Task M2.2 — Correction history & record revisions (2026-12-05)

- **Scope:** HDF-006, HDF-021, HDF-025 (derived from HDF-013), HDF-026 (derived from HDF-020), HDF-041, MED-040. Owner decisions 1–6, refinements A–F and the HDF-020 split. ADR-043 and ADR-044 (Proposed). IDN-003 moved to M1.5; HDF-013 kept as parent (M2.7); HDF-020 kept as parent with HDF-027 (UI marker) in M2.5.
- **Existing functionality found:**
  - Updates overwrote rows in place; there was no history and no `Measurement.updatedAt`.
  - Blood pressure was two unpaired measurement types (TD-10).
  - No delete route existed for dose entries; a test asserted that.
  - No lab-result routes existed.
  - Medications already kept status rather than deleting.
- **Added:**
  - Migration `20261205160000_record_revisions` and its rollback.
  - `health-records/record-revision.ts` (context, reasons, markers) and the `record-revisions` controller and service (history API).
  - `health-records/laboratory-value.ts` (shared value parsing).
  - `laboratory-results` module (list, read, correct, delete).
  - Blood-pressure DTOs and paired routes; dose-entry delete.
  - E2e `record-revisions`, `record-revisions-migration`, `laboratory-results`, `treatment-history`.
  - Test helper `rollbackThrough`.
- **Changed:**
  - All 10 patient update services set the revision context, and their update DTOs accept `expectedRevision`, `revisionReason` and `revisionNote`.
  - Condition status, medication status and schedule activity count as status fields.
  - Registry: correction policy and `REVISION_HISTORY` role.
  - Provenance interceptor adds `edited` and `corrected`; the timeline query, types and service carry the revision marker.
  - Observations report `laboratoryResult.state`.
  - `schema.prisma`, `app.module.ts`, benchmark fixture provenance (broken since M2.1).
  - Existing tests changed: see the M2.2 exit evaluation in the tracker.
- **Dependencies:** none.
- **Migration:** applied to `femme_test` only. During development it was rolled back and re-applied on `femme_test` four times, each time with zero revisions present, to add:
  - the foreign-key path;
  - the update guard for pairing;
  - the verification and link guards;
  - the insert guard on revisions.
  
  The development database was not touched.
- **Security/privacy review:**
  - Identity in revisions comes from the authenticated session; the database checks that a patient actor owns the record.
  - Shared access is read-only for revisions as for records; unknown and inaccessible records answer the same 404.
  - IMPORT and AI cannot overwrite.
  - Revisions are append-only and written only by the trigger.
  - Snapshots contain health data: they are deleted with the record and the account, read with the record's own permission scope, and never logged.
  - Audit events stay content-free; tests check that no values, units or pairing ids appear.
  - Lab evidence and its links are preserved; a correction never confers clinician verification.
  - Residual: TD-38, TD-41 to TD-46.
- **Results (executed):** unit 621/621; e2e 671/671; pytest 65/65; 15 mutation checks caught; schema diff empty; gitleaks clean on M2.2 files.
- **Status:** Tested (after the owner-approved HDF-020 split), not Accepted.
- **Git:** not committed.
- **Next task:** owner review of M2.2 and ADR-043/044; M1.5 is then unblocked (it depends on M2.1 and M2.2).

### Task — M2.1/M2.2 acceptance review and remediation (2026-12-05)

- **Scope:** owner-requested acceptance review; owner-authorised fixes for the two findings.
- **Findings:**
  - HDF-023 defect: timeline schedule rows used the medication's provenance (TD-44).
  - HDF-026 test gap: no positive or negative shared-scope test of the revision history.
- **Changed:**
  - `src/modules/health-timeline/health-timeline.query.ts`: the two schedule branches select `ms` provenance.
  - Tests added (none changed or weakened): `test/health-timeline.e2e-spec.ts` (+1) and `test/record-revisions.e2e-spec.ts` (+1).
- **Security/privacy:**
  - fixes a wrong provenance display;
  - verifies that shares grant history only for their scope and that expired or revoked shares grant nothing;
  - no new data paths.
- **Results (executed):**
  - unit 621/621; e2e 673/673; pytest 65/65;
  - 3 mutation checks caught;
  - schema diff empty; gitleaks clean on the changed files; `trace.py --check` passes.
- **Status:** M2.1 and M2.2 remain Tested; ready for owner acceptance ([review](ACCEPTANCE-REVIEW-M2.1-M2.2.md)).
- **Git:** not committed.

### Task — CI prerequisites before acceptance (2026-12-05)

- **Scope:** owner instruction "Fix errors first": TD-45 type errors and secret-scan false positives. No status changes.
- **Changed (tests and configuration only):**
  - `src/modules/authentication/__tests__/authentication.service.spec.ts`;
  - `test/break-glass.e2e-spec.ts`;
  - `test/consent-legacy-backfill.e2e-spec.ts`;
  - new `.gitleaks.toml`.
  
  No application code changed; no assertion was removed or weakened.
- **Results (executed):**
  - `tsc -p tsconfig.json` exit 0, build `tsc` exit 0;
  - lint 0 errors / 11 warnings; `nest build` OK;
  - unit 621/621; e2e 673/673; ruff clean; pytest 65/65;
  - schema diff empty; `trace.py --check` passes;
  - gitleaks: full history clean; complete working tree with the config clean;
  - allowlist narrowness proven with negative fixtures.
- **Remaining CI gaps:** backend image build (network), dependency-audit (R-20), and no remote.
- **Git:** not committed.

### Owner acceptance — M2.1, M2.2 and ADR-041..044 (2026-12-05)

- **Accepted by the owner:**
  - ADR-041, ADR-042, ADR-043, ADR-044;
  - M2.1 and its 10 requirements (TS → AC);
  - M2.2 and its 6 requirements (TS → AC), with TD-54 carried open.
- **Unchanged:** ADR-051 stays Proposed (clinical review CR-001, DD-047). These are the first Accepted milestones in the project.
- **Record:** [OWNER-DECISION-M2.1-M2.2 §10](OWNER-DECISION-M2.1-M2.2.md#10-owner-decision-acceptance-2026-12-05).
- **No code changed.**
- **Git:** not committed (separate authorisation).
- **Next:** M1.5 prerequisites are met; implementation of the frozen plan awaits separate authorisation. Committing the work is recommended first (strategy S1).

### Task M1.5 stage A — profile foundation (2026-12-05)

- **Scope:** frozen plan stage A. ADR-046..050 (Proposed); plan amendment 1 (timezone identifiers, owner-approved).
- **Added:**
  - `access-control/constants/data-use-policy.ts`;
  - `health-records/partial-date.ts` with its spec;
  - `health-profile/` `preferences.service.ts`, `legacy-data.service.ts`, `language-registry.ts`, `dto/update-preferences.dto.ts`;
  - migration `20261205170000_profile_foundation` and its rollback;
  - e2e `health-profile`, `profile-foundation-migration`.
- **Changed:**
  - access control: `requiredScopes` (AND), `DATA_USE_NOT_PERMITTED`, three new scopes;
  - profile service, controller, DTO and module;
  - registry: profile is a health record (editable, route key `profile`); preferences are non-health; new `LEGACY_UNREVIEWED` role;
  - `schema.prisma`.
- **Existing tests changed** (approved behaviour changes; nothing weakened):
  - the scope-list test (+3 scopes);
  - the profile unit spec, rewritten for the new contract (AccessControlService, AuditService, civil DOB, timezone and language moved);
  - the registry editable list (+HealthProfile);
  - the static trigger check now allows trigger arguments;
  - the revision suite gains a profile case.
- **Implementation choices to note:**
  1. The profile gains provenance so that FND-047 holds for the identity section.
  2. Revision capture can exclude named columns (frozen legacy columns), so legacy JSON never enters history. This is an additive change to the ADR-043 function.
  3. A legacy DOB that isn't an exact calendar date is flagged for her review, not converted.
  4. `DELETE /health/profile/me` was added so that HDF-025 holds for the now-editable profile.
  5. The language registry lists only `en`; the language roadmap is DD-044 (OPEN), so no planned languages are invented.
  6. Notification defaults: everything on except product updates (opt-in); security can't be turned off.
- **Migration:** applied to femme_test only; scratch databases for failure, rollback and re-apply. Development database not touched.
- **Security/privacy:**
  - every identity read and write is authorised under the PROFILE scope;
  - legacy data is owner-only, immutable, never in history, never shared;
  - audit holds no values;
  - lifestyle processing is denied by default before any lifestyle data exists.
- **Results:** see the tracker stage A evidence.
- **Git:** not committed.

### Task — post-stage-A review remediation (2026-12-05, owner decisions)

- **Scope:** the three stage A review points. No stage B work.
- **Decision 1, ADR-043 amended (ADR-052):** frozen legacy columns may be excluded from revision snapshots. ADR-043's text and acceptance are unchanged. Plan amendment 2.
- **Decision 2, option (c):**
  - `DELETE /health/profile/me` and `HealthProfileService.deleteMyProfile` removed;
  - frozen legacy columns untouched;
  - temporary HDF-025 exemption for the profile identity record, recorded in the HDF-025 row, TD-55 and an explicit test;
  - future deletion workflow: DD-057 (M2.7).
- **Decision 3, test-integrity fix (TD-56, tests only; no application behaviour changed):**
  - new `test/helpers/db-error.ts` (`expectDbError`) reads the database's own message (`meta.driverAdapterError.cause.originalMessage`, or the node-postgres error) and fails on non-database errors;
  - 45 assertions converted (single- and multi-line, including a loop) in `audit-review`, `break-glass`, `consent-centre`, `health-profile`, `laboratory-results`, `provenance`, `record-revisions`, `staff-rbac`, plus one bare `toThrow()` strengthened;
  - scratch-database `pg` assertions don't quote source and were left unchanged;
  - new direct test: with the guard trigger disabled, the `ProfileLegacyData_hash` CHECK alone refuses content changes and forged hashes.
- **Mutation re-runs** (each guard disabled alone on femme_test and restored):
  - 29 caught. M1.3: consent append-only. M1.4: audit append-only, grant guard, access-review guard, role-assignment guard and 6 grant CHECKs. M2.1: 4 provenance guards. M2.2: 8 revision guards (context required, invalid context, ownership, revision columns, no clinician verification by a patient, evidence links, forged insert, update/delete). M1.5: 4 legacy guards plus the hash constraint.
  - The former equivalent mutant (L4) is now caught at the guard, and the hash constraint is proven on its own (L5).
  - No implementation defect was found.
- **Results:**
  - CI type-check clean; build OK; lint 0 errors / 11 warnings;
  - unit 660/660; e2e 698/698 (48 files); ruff clean; pytest 65/65;
  - schema diff empty; gitleaks clean; `trace.py --check` passes.
- **Statuses:** M1.4 Tested and M2.1/M2.2 Accepted are unchanged (no acceptance failure found); M1.5 In progress.
- **Git:** not committed.

### Task M1.5 stage B — typed profile sections (2026-12-05)

- **Scope:** frozen plan stage B (§3.3–3.8) with amendments 1 and 2. No frontend. No commit.
- **Added:**
  - `health-profile/sections/` `section-definitions.ts`, `section-dtos.ts`, `profile-sections.service.ts`, `profile-sections.controller.ts`;
  - migration `20261205180000_profile_sections` and its rollback;
  - unit `profile-sections.service.spec`; e2e `profile-sections`, `profile-sections-migration`.
- **Changed:**
  - `schema.prisma` (8 models and their enums, `ASSESSMENT_RECORDED`, `Medication @@unique([id, userId])`);
  - `record-revision.ts` (`serverReason` for the assessment action);
  - `health-profile.module.ts`;
  - registry: 8 health-record entries, 4 categories; the conformance tests bind the generic section writer through `delegate:`;
  - `record-revisions` e2e: 7 section cases;
  - `profile-sections.controller` passes bodies as plain records (`fields()`), replacing class-instance spreads flagged by lint.
- **Implementation choices to note:**
  1. Refuted allergies are hidden from the default list; `?include=all` shows them.
  2. Her own assessment is recorded only through `POST .../assessment`, reported by PATIENT.
  3. Plurality was limited to 1–8; removed in the pre-stage-C review (plan §3.5 says ≥ 1). A pregnancy end precision is optional.
  4. An ended contraception period needs an end precision (UNKNOWN allowed).
  5. The single sections (reproductive history, lifestyle) can be deleted; they are new tables with no legacy data.
  6. MEDICAL_HISTORY assertions were read under the CONDITIONS scope (replaced by plan amendment 3: CONDITIONS AND HEALTH_TIMELINE AND REPRODUCTIVE_HEALTH); goal and assertion registry scope is PROFILE (goals owner-only since the pre-stage-C fix).
  7. Test cleanup of append-only assertions disables their guard inside `beforeEach`, as the cascade path does.
- **Migration:** applied to femme_test only; scratch databases for failure, rollback and re-apply.
- **Security/privacy:**
  - owner isolation by service checks, composite foreign keys and `AccessControlService` on every route;
  - each section has its own scope, and goals are never shared;
  - lifestyle is default-deny for processing;
  - audit holds no values.
- **Process incident:** a schema diff run without `DATABASE_URL` read the development database through `.env` (read-only). Recorded as TD-57; repeated against femme_test.
- **Results:** see the tracker stage B evidence.
- **Git:** not committed.

### Task — pre-stage-C documentation and safety review (2026-12-05, owner instruction)

- **Scope:** TD-57, pregnancy plurality, assertion scopes, single-section deletion. No stage C work, no frontend, no development database access, no commit.
- **TD-57:**
  - the session transcript shows one command without the test environment: `prisma migrate diff --config prisma7.config.ts --from-config-datasource --to-schema prisma/schema.prisma --exit-code` (2026-12-05 09:50:31 UTC). It reached `femme` on localhost:5433 and only read the catalogue;
  - added `backend/scripts/approved-test-database.mjs` (+ `.d.mts`), `backend/scripts/schema-diff.mjs`, `backend/prisma.schema-diff.config.ts`, the `schema:diff` and `schema:diff:test` npm scripts, and `backend/scripts/__tests__/schema-diff.spec.ts` (15 tests);
  - guard mutations caught: development database approved, script guard removed, config guard removed, missing URL accepted.
- **Plurality:** `Max(8)` and `BETWEEN 1 AND 8` replaced by `>= 1` (plus the int4 storage bound in the DTO). Migration `20261205180000_profile_sections` corrected in place, then rolled back and re-applied on femme_test.
- **Findings reported for decision** (not changed unless noted): goal revision history is readable by a PROFILE share (registry scope PROFILE; plan §5.1 says goals are owner-only), **fixed on owner approval, see below**; the MEDICAL_HISTORY assertion is read under CONDITIONS alone, which the plan doesn't define; numeric limits not in the plan (gestation weeks 1–45, family onset age 0–120, sleep 0–24 h in half-hours, text lengths); `PUT` assertion response lacks provenance.
- **Deletion review:** reproductive history and lifestyle deletion is owner-only, removes the row, its provenance and its revisions, and writes one content-free audit event; assertions are never restored; legacy JSON copies stay (OD-8, TD-51).
- **Results:** see the tracker pre-stage-C review.
- **Git:** not committed.

### Task — goal revision-history leak fix (2026-12-05, owner approval)

- **Defect:** `GET /health/records/goals/:id/revisions` authorised by the registry scope (`PROFILE`), so a PROFILE share could read goal history, including the goal key. This contradicts plan §5.1: goals are owner-only.
- **Fix:**
  - `health-record-registry.ts`: new optional `ownerOnly: true`, set on `HealthGoal`;
  - `record-revisions.service.ts`: owner-only records refuse every actor but the owner before access control, with the same 404 as a missing record. As with the section service's owner-only check, this refusal is not an audited access denial.
- **Tests:**
  - registry conformance: owner-only tables equal the unshared section definitions (`HealthGoal` only);
  - e2e `record-revisions`: the owner reads goal history; a share holding every scope gets 404, indistinguishable from a missing record, with no goal content.
- **Mutation checks (4 caught):** check removed, check inverted, registry flag removed, goals made shareable in the definitions.
- **Break-glass:** the route uses only the share path, so break-glass can't reach it.
- **Results:** see the tracker pre-stage-C review.
- **Git:** not committed.

### Task — medical-history assertion scope, plan amendment 3 (2026-12-05, owner decision option A)

- **Plan:** amendment 3 added to `M1.5-PLAN.md` §12. It adds a §5.1 row and the rule that an assertion requires every scope under which a contradicting entry can be read. New SHA-256 in the tracker.
- **Code:**
  - `section-definitions.ts`: `ASSERTION_SCOPES` now maps each section to a list of required scopes; MEDICAL_HISTORY needs `CONDITIONS`, `HEALTH_TIMELINE` and `REPRODUCTIVE_HEALTH`;
  - `profile-sections.service.ts`: assertion reads and writes use `requiredScopes`, so `AccessControlService` applies AND semantics.
  
  The owner's own access is unchanged. No break-glass read route exists yet; any future one uses the same scopes through `authorizeBreakGlass`.
- **Tests:**
  - e2e `profile-sections`: the per-section scope test now drops each required scope in turn; new test that a `CONDITIONS`-only reader gets 404 and a three-scope reader can read the superseding entry;
  - unit: conformance of embedded assertions and the three-scope requirement;
  - `beforeEach` now also removes health events.
- **Mutation checks (4 caught):** each scope dropped alone; the stage B single scope restored.
- **Results:** see the tracker pre-stage-C review.
- **Git:** not committed.

### Task — closing stage B decisions, plan amendment 4 and ADR-053 (2026-12-05, owner approval)

- **Validation limits:**
  - `section-dtos.ts`: gestation weeks `@Min(1) @Max(INT4_MAX)` and onset age `@Min(0) @Max(INT4_MAX)` (was 1–45 and 0–120); sleep documented as a duration within one day;
  - migration `20261205180000_profile_sections` (uncommitted, corrected in place): `Pregnancy_weeks` ≥ 1, `FamilyHistoryEntry_onset_age` ≥ 0, `relativeDetail` 1–100 at the database, plus a header comment separating technical and plan limits;
  - `schema.prisma`: sleep field comment.
  
  Every limit is listed per field in amendment 4.
- **Assertion PUT provenance:** `profile-sections.service.ts` `assertionView()` serialises both `GET` and `PUT` from the persisted row.
- **Prisma database safety:**
  - new `scripts/prisma-database-guard.mjs` (+ `.d.mts`); `approved-test-database.mjs` gains `databaseNameOf`;
  - `prisma7.config.ts` no longer imports `dotenv/config` and calls the guard;
  - `package.json`: `db:migrate`, `db:migrate:test`;
  - documented in `backend/README.md` ("Database commands"), the root `README.md` setup step and the `Dockerfile` migration comment.
  
  The `dotenv` dependency is no longer imported anywhere. It stays in `package.json` until a dependency clean-up.
- **Tests:**
  - `scripts/__tests__/prisma-database-guard.spec.ts` (27);
  - e2e `profile-sections`: limits, text at and over every limit with nothing stored, database CHECKs (including the code fields the API doesn't write), and PUT provenance equal to GET and to the persisted row.
- **Mutation checks (18 caught):**
  - limits: DTO gestation cap, DTO onset cap, DTO storage bound removed, outcomeDetail silently truncated, database gestation cap, database onset cap, database onset minimum dropped, sleep check dropped, lifestyle text lengths dropped, relativeDetail minimum dropped;
  - provenance: PUT without provenance, verification dropped;
  - guard: `.env` fallback reintroduced, scratch pattern loosened, schema diff allowed on an approved database, approval not required, `migrate`/`db` treated as offline, config bypassing the guard.
  
  When the `.env` fallback was reintroduced, the CLI read the development URL from `.env` and the unchanged guard refused it while loading the configuration, before any command ran.
- **Migration:** rolled back and re-applied on femme_test only; every scratch-database migration suite passes; guarded schema diff empty.
- **Test environment:** the first full run failed `staff-rbac` (400) because femme_test held 1,052 staff accounts, more than the 1,000-finding limit. femme_test was recreated as CI does, and all 746 tests then passed (TD-58).
- **Results:** see the tracker.
- **Git:** not committed.

### Task — TD-58 staff test cleanup and stage B close (2026-12-05, owner approval)

- **Scope:** test-only. No application code, no development database, no stage C, no commit.
- **Added:**
  - `test/helpers/staff-cleanup.ts`: `registerTestStaff`, `registeredTestStaff`, `removeTestStaff`;
  - `test/staff-cleanup.e2e-spec.ts` (3 tests);
  - `test/fixtures/staff-cleanup-failure.fixture.ts` with `test/fixtures/vitest.staff-cleanup-fixture.config.ts`. The fixture is a deliberately failing suite, run only as a child process by the cleanup test; `.fixture.ts` is outside both the unit and e2e include patterns.
- **Changed:**
  - `test/helpers/staff-flow.ts`: `createStaff` registers each account right after creating it, before sign-in can fail;
  - `afterAll` of `audit-review`, `break-glass`, `staff-auth` and `staff-rbac`: `removeTestStaff` inside `try/finally` before `app.close()`.
- **Ownership:** accounts registered by `createStaff` in the current file (Vitest isolates modules per file), plus accounts they invited, found recursively through `invitedById` (covers API invitations in `staff-auth`).
  - Removed with them: audit events, access reviews, grants and role assignments that reference them, and their sessions and invitations (cascade).
  - Nothing else is touched: the test keeps an unregistered account, with its role, audit event and review, intact.
- **Append-only evidence:**
  - audit events are removed through the database's transaction-local purge setting (ADR-039), so the audit guard is never disabled;
  - access reviews are removed with `StaffAccessReview_guard` disabled and re-enabled inside the same transaction. DDL is transactional and holds an exclusive table lock, so no other session sees the guard off, and a failure rolls back.
  - The test checks that both guards are enabled and still refuse deletion afterwards, and that the purge setting has not leaked.
- **Failure path:** a child Vitest run of the fixture suite fails on purpose, and its staff account, audit events and roles are gone afterwards.
- **Mutation checks (6 caught):** registration removed; invited accounts not followed; unrelated audit events deleted; review guard left disabled; purge setting made session-wide; every test-domain account deleted. C5 and C6 were re-run from a clean state.
- **Database:** femme_test rebuilt with the CI steps (`createdb`, then `migrate deploy` with `.env.e2e`).
- **Results:**
  - staff accounts 0 → 0 after the affected suites (40/40) and after two full e2e runs (749/749 across 51 files each);
  - unit 726/726; `tsc` clean, build OK, oxlint 0 errors / 11 warnings; pytest 65/65, ruff clean; schema diff empty; gitleaks clean on 73 files; `trace.py --check` passes.
- **Stage B:** closed in the tracker. M1.5 stays In progress, not Accepted.
- **Git:** not committed.

### Task M1.5 stage C — shared-record dates, timeline, overview and completeness (2026-12-05)

- **Scope:** frozen plan stage C (§3.1, §3.8 completeness, §4, §5.1 combined scopes, §8); requirements IDN-001, IDN-003, IDN-004, IDN-005, IDN-006, IDN-008, IDN-018, HDF-015, HDF-028 and parent HDF-001.
  - IDN-017 (milestones in the timeline) and IDN-012 (interactions) stay in M2.5.
  - No frontend, no development database, no commit.
- **Preflight:** branch `feat/m0.4-m2.2-foundation`; `9ec77f1` and `4635e55` present; tree clean (empty untracked `CLAUDE.md`); plan SHA-256 `5982735616d8…61c` matches amendment 4.
- **Added:**
  - migration `20261205190000_shared_record_dates` and its rollback;
  - `health-records/record-dates.ts` (the one mapper; `PartialDateInputDto`);
  - `health-profile/overview/profile-overview.service.ts`;
  - e2e `shared-record-dates`, `shared-record-dates-migration`; unit `record-dates`.
- **Changed:**
  - `schema.prisma` (enums `TimeZoneSource`, `HealthEventCategory`, `HOSPITAL_ADMISSION`; date columns);
  - events service and DTOs (partial dates, end, category, scopes from the stored row, capture zone);
  - conditions service and DTOs (partial dates);
  - registry (`rowScopes`, HealthEvent event time not always present);
  - revision history (row scopes);
  - timeline query, service, types and controller (`/undated`);
  - profile controller, module and service (overview, medical history, completeness; identity serialiser exported);
  - tests: `health-timeline` (DATE→DAY and no midnight instant for civil dates), events and conditions service specs (response serialisers, `requiredScopes`, sort-key ordering), registry spec (identity, one-mapper, no-copies, row-scope conformance).
- **Implementation choices to note:**
  1. A writer that sets only a legacy instant column gets DATETIME/NOT_CAPTURED (trigger), as legacy rows do, and a new instant written without context becomes NOT_CAPTURED.
  2. Conditions and events never refused future dates, and still don't (appointments).
  3. A condition without a diagnosis date stays on the timeline at its record date, labelled RECORDED_AT, as before.
  4. Overview and medical history are owner-only; clinicians keep the per-record shared routes.
  5. Completeness covers the seven sections of the §3.8 matrix. Goals and preferences have no completeness defined. Identity keeps its per-field counts and no longer 404s without a profile.
  6. Lifestyle presence is read through the allow-listed section reader (ADR-050), not a new reader.
  7. Audit and revision `changedFields` keep the names `occurredAt`, `endedAt`, `diagnosedAt` and `resolvedAt` whatever precision was sent.
- **Results:** see the tracker stage C evidence.
- **Git:** not committed.

### Task — M1.5 acceptance audit and remediation (2026-12-05, owner approval of items 1–3, 5, 6)

- **Audit:** read-only.
  - Found missing evidence ME1 (two §4.6 mutation checks never run), ME2 (no medical-history literal-status e2e), ME3 (no database YEAR-alignment test), ME4 (exit codes not captured; gitleaks not re-run after the doc edits) and ME5 (runtime image not built locally).
  - Found one plan gap (TD-61), stale ADR statuses and a missing API contract.
  - Re-ran a read-only `pnpm audit --prod --json` for the R-20 advisory details.
- **Remediation (tests and documentation only):**
  - e2e `shared-record-dates` +2 (medical-history literal status and filter; MONTH/YEAR alignment at the database);
  - unit `partial-date` +1 (MONTH/YEAR sort key at period start);
  - mutations K11b, PZ1, PZ2, MID1, MID2, MID3 and Y1 caught (MID3 after the new unit test);
  - `docs/api/M1.5-PROFILE-AND-DATES.md`; ADR-045..050 status text; TD-59 mitigation; TD-61 recorded as open.
- **Final verification:** each step's start time and exit code are logged; all exited 0. Unit 742/742, e2e 771/771. See the tracker.
- **Not done (not approved):** item 4 (TD-61 change), item 7 (R-20 acceptance and the `cross-spawn` refresh).
- **Git:** not committed.

### Task — TD-61 revision history of once-categorised events, plan amendment 5 (2026-12-05, owner approval)

- **Plan:** amendment 5 added to `M1.5-PLAN.md` §12; SHA-256 `9eb8f55c…a4e9cc5` in the tracker.
- **Code:** `record-revisions.service.ts` requires the row-dependent scopes when the stored row OR any of its revision snapshots sets the column (`historyNeedsRowScopes`). The registry comment is updated. Reads of the event itself still follow its current category.
- **Tests:** e2e `shared-record-dates` +1. After the owner removes an OBSTETRIC category:
  - a HEALTH_TIMELINE-only share reads the event (200) but not its history (404, same message as missing);
  - REPRODUCTIVE_HEALTH alone gets 404;
  - both scopes get 200 with the obstetric snapshot;
  - the owner is unaffected.

  Mutation A5 (check only the current row) caught.
- **Docs:** API contract §7, TD-61 closed, tracker.
- **Final verification** (`final-verification.log`, 2026-12-05 11:51–11:53Z, every step exit 0):
  - unit 742/742; e2e 772/772 across 53 files;
  - `tsc` clean; build; oxlint 11 warnings, 0 errors;
  - guarded schema diff empty; ruff clean; pytest 65/65;
  - `trace.py --check` passes; gitleaks clean on 38 files; staff accounts left 0.
- **Git:** not committed.

### Task — M1.5 acceptance (2026-12-05, owner decision)

- **Decisions:**
  - "Accept M1.5";
  - R-20 accepted as an explicitly deferred dependency risk, with advisory details preserved;
  - ME5 accepted as an explicitly deferred verification gap (new R-32; runtime image **unverified**);
  - TD-56 Priority column fixed;
  - ADR-045..ADR-050 Accepted.
- **Checks before marking Accepted:**
  - all 16 assigned requirements TS, and every cited test suite exists;
  - plan §8 criteria 1–14 verified ([record](OWNER-DECISION-M1.5.md#1-owner-decision-acceptance-2026-12-05) §2), criterion 14 with R-20 and R-32 explicitly accepted;
  - final verification 2026-12-05 11:51–11:53Z, every step exit 0 (unit 742/742, e2e 772/772); no source, test or migration change since.
- **Records:**
  - new `OWNER-DECISION-M1.5.md`;
  - `DECISIONS.md`, `RISKS-AND-DEBT.md`;
  - product tables 00/01/06 (16 requirements TS → AC), `TRACEABILITY.md` (regenerated);
  - `MILESTONE-TRACKER.md`;
  - `MASTER-ROADMAP.md` (M1.5 dependency corrected to M2.1 and M2.2).

  `PHASE-DEPENDENCIES.md` was already consistent.
- **Git:** not committed (separate approval).

### Task — M0.5 completion, W1 staff-invitation fix (2026-12-05, owner approval of the plan and fix A+B)

- **Plan:** `M0.5-COMPLETION-PLAN.md`, approved with D1–D3.
- **W1 audit:** 76 multi-write methods. All are protected (`$transaction`, `runSerializable`, or a transaction from the caller), apart from the D1 exceptions and two deliberate brute-force counters that need a D1 extension. The work stopped on one defect (TD-62), which was reported before any code changed.
- **Fix A:**
  - `staff-auth.service.ts`: `issueStaffInvitation(tx, …)` replaces `createStaffInvitation(prisma, …)`, and the unused `StaffAuthService.createInvitation` is removed;
  - `staff-admin.service.ts`: invite and re-invite issue the invitation in their transaction and email after commit; the unused `StaffAuthService` injection is dropped;
  - `staff-bootstrap.service.ts`: bootstrap does the same.
- **Fix B:** `StaffBootstrapService.reissueAdminInvitation` and the shared `requireOperator` check; the CLI gains `reissue-admin-invitation` (`src/cli/staff-admin.ts`).
- **Tests:** `staff-auth.e2e-spec.ts` +3 (failure injection for bootstrap, invite and re-invite; CLI re-issue success and refusals).
- **Mutation checks:** 7 caught. They include the invitation issued after commit in invite, re-invite and bootstrap, and the three re-issue conditions. Two badly built mutants were rebuilt faithfully and re-run.
- **Docs:** `02-backend-data.md` (CLI); risk register TD-62 (closed); plan §6; tracker.
- **Verification:** every step exited 0. Unit 742/742; e2e 775/775 (53 files); `tsc`; build; oxlint 0 errors / 11 warnings; schema diff empty; ruff; pytest 65/65; trace; gitleaks.
- **Git:** not committed.


### Task — M0.5 completion, W1–W3 (2026-12-05, owner approvals: D1 extension, D4 = A)

- **W1 (OPS-001):**
  - conformance test `src/database/__tests__/transaction-conformance.spec.ts` (3): it also checks every transaction-opening method and approved exceptions from the point their transaction opens;
  - failure-injection e2e `test/transaction-atomicity.e2e-spec.ts` (6 classes, an `AuditEvent` trigger filtered by operation);
  - mutations TA1–TA6 caught by both;
  - audit record in the plan appendix (76 methods, no violations).
- **W2 (NFR-002, TD-24 closed):** e2e `test/worker-chaos.e2e-spec.ts` with the harness in `test/chaos/`:
  - the real processor runs in a child process on an isolated queue prefix, with an intelligence stub;
  - SIGKILL mid-flight, then recovery by a second worker;
  - a redelivery after commit is skipped;
  - mutations MW2a and MW2b caught.
- **W3 (OPS-003):**
  - Stopped on a confirmed defect (TD-63): a stalled-out job left PROCESSING for good. It was reported before any code changed.
  - Fix D4 A: `DocumentExtractionProcessor.onJobFailed` (`@OnWorkerEvent('failed')`, final failures only, idempotent `markFailed`).
  - Tests: dead-letter e2e (2); unit `document-extraction.processor.dead-letter.spec.ts` (6); job-option pin in `document-outbox-dispatcher.service.spec.ts`.
  - Mutations MA1–MA4 caught.
  - Residual: TD-64 (D4 B, M6.5).
- **Found, not fixed (pre-existing test defect, outside M0.5):** `reproductive-observations.e2e-spec.ts` "rejects a tampered cursor" fails about one run in 16. It flips the signature's last base64url character A↔B, and when the signature ends in A, only padding bits change. It failed once in the first verification run of this task.
- **Docs:** plan §7–§9 and the appendix; risk register TD-24 and TD-63 closed, TD-64 added; tracker; this log.
- **Verification** (2026-12-05 15:02–15:05Z, every step exit 0):

  | Check | Result |
  |---|---|
  | Unit | 752/752 |
  | e2e | 785/785 (55 files) |
  | `tsc` | clean |
  | Build | OK |
  | oxlint | 0 errors / 11 warnings |
  | Schema diff | empty |
  | ruff / pytest | clean / 65/65 |
  | Trace | passes |
  | gitleaks | clean |
  | Staff accounts left | 0 |
- **Status (owner decision "Yes, mark Tested", 2026-12-05):**
  - OPS-001, NFR-002 and OPS-003 moved IP → TS (product tables 00 and 18);
  - M0.5 moved Implemented → Tested (tracker);
  - TRACEABILITY regenerated.

  Acceptance and D5 remain open. No other status changed.
- **Git:** not committed.

### Task — M0.5 acceptance (2026-12-05, owner decision "Accept M0.5")

- **Decision:** the owner accepted M0.5 on the terms of the acceptance brief. Record: [OWNER-DECISION-M0.5.md](OWNER-DECISION-M0.5.md).
- **Statuses:**
  - ADR-020 to ADR-023: Proposed → Accepted (D5), history kept;
  - OPS-001, NFR-002, OPS-003 and OPS-005: TS → AC (product tables 00 and 18);
  - M0.5: Tested → Accepted;
  - TRACEABILITY regenerated.
- **Risks:** TD-64 accepted as an explicitly deferred risk (M6.5, D4 B). TD-07, TD-21, TD-22, TD-23 and R-15 carried open.
- **Not changed:**
  - M0.3 (Implemented; R-20 and R-32 as accepted at M1.5);
  - the D1 exceptions, which stay recorded in the plan and the conformance test with no new ADR;
  - TD-65, whose fix is on branch `claude/vigilant-kalam-1b50ec`, not merged.
- **Found, not fixed:** the tracker summary row for M1.5 still says "In progress", although M1.5 was accepted on 2026-12-05 and its record lists the tracker as updated. Correcting it needs the owner's approval.
- **Verification:** `trace.py --check` and gitleaks after the record changes; no code changed, so the test suites were not re-run. The 2026-12-05 15:02–15:05Z verification stands.
- **Git:** not committed.

### Task — M2.6 OpenAPI contract & idempotency (2026-12-05, owner decisions T1–T4, P1, P2; "Start M2.6")

- **Plan:** [M2.6-PLAN.md](M2.6-PLAN.md); ADR-054 (idempotency) and ADR-055 (OpenAPI contract, typed response mapper), both Proposed.
- **Delivered:** see plan §8. In short:
  - OpenAPI documents with a diff check (local and CI);
  - a shared contract with the intelligence service, tested on both sides;
  - idempotency keys on 17 creates (migration `20261206090000_idempotency_records`, with rollback);
  - the provenance interceptor replaced by an explicit mapper, with a permanent e2e guard.
- **New dependency:** `@nestjs/swagger` 12.1.3. `pnpm audit --prod` unchanged (R-20). The `@scarf/scarf` install script was left unapproved.
- **Mutation checks:** 15 mutants, all caught. MI1 first survived; a commit-time failure test was added.
- **Found and fixed:** the M0.5 consent atomicity test depended on another suite's data; it now creates its own policy.
- **Found, not fixed:** TD-67 (contract weakness), TD-66 (untyped OpenAPI responses), TD-68 (idempotency purge). The flaky cursor test (TD-65) failed once during this task's first verification run; its fix is still on branch `claude/vigilant-kalam-1b50ec`.
- **Verification** (2026-12-05 16:23–16:26Z, every step exit 0):

  | Check | Result |
  |---|---|
  | Unit | 757/757 |
  | e2e | 816/816 (56 files) |
  | `tsc` | clean |
  | Build | OK |
  | OpenAPI check | up to date |
  | oxlint | 0 errors / 11 warnings |
  | Schema diff | empty |
  | ruff / pytest | clean / 69/69 |
  | Trace | passes |
  | gitleaks | clean |
  | Staff accounts left | 0 |
- **Status:** unchanged (M2.6 In progress; NFR-005 and OPS-002 IP) pending the owner.
- **Git:** not committed.

### Task — M2.6 acceptance review and typed mappers (2026-12-05, owner decision "Complete typed mappers")

- **Review (read-only):**
  - TD-68 reuse is correct (expired claims are ignored at lookup and deleted in the claiming transaction); a concurrent probe passed 10/10, but no committed test covered it;
  - TD-39 did not meet T4;
  - TD-65 reproduced 1/30 in isolation (run 26) and in 2 of 4 full verification runs that day;
  - TD-67 has no runtime effect today, but missing and numeric values were untested;
  - only `femme_test` was migrated.

  During the review, one read query aimed at the development database was blocked by the permission classifier before it ran; it was a mistake.
- **Typed mappers:** see plan §8. Per-row typed mappers in each module; the controller-level wrapping is removed. Characterisation: a temporary full-suite inventory (80 routes; removed afterwards), a new `record-markers` e2e for the routes never reached with a record, the permanent guard, and unit equivalence tests.
- **Review gaps closed:** a concurrent expired-key e2e test; backend `ocrConfidence` tests (null, numeric, missing, out of range); a Python always-sent test.
- **OpenAPI:** 18 record responses are now typed `object`/`array` (TD-66 updated); regenerated and committed in the working tree.
- **Mutation checks:** MT1–MT6 caught (21 in M2.6).
- **Verification** (16:45–16:48Z, every step exit 0):

  | Check | Result |
  |---|---|
  | Unit | 768/768 |
  | e2e | 820/820 (57 files) |
  | `tsc` | clean |
  | Build | OK |
  | OpenAPI check | up to date |
  | oxlint | 0 errors / 11 warnings |
  | Schema diff | empty |
  | ruff / pytest | clean / 70/70 |
  | Trace | passes |
  | gitleaks | clean |
- **Status:** unchanged pending the owner. **Git:** not committed.

### Task — M2.6 Tested (2026-12-05, owner decision "Yes, mark Tested")

- **Statuses:** NFR-005 and OPS-002 moved IP → TS (product tables 00 and 18); M2.6 moved In progress → Tested (tracker); traceability regenerated.
- **Not changed:**
  - M2.6 acceptance;
  - ADR-054 and ADR-055 (Proposed);
  - TD-66, TD-67, TD-68 (open);
  - TD-65 (fix on an unmerged branch).
- **Git:** not committed.

### Task — M2.6 acceptance (2026-12-05, owner decision "Accept M2.6, ADR-054 and ADR-055")

- **Record:** [OWNER-DECISION-M2.6.md](OWNER-DECISION-M2.6.md).
- **Statuses:**
  - ADR-054 and ADR-055: Proposed → Accepted, history kept;
  - NFR-005 and OPS-002: TS → AC (product tables 00 and 18);
  - M2.6: Tested → Accepted;
  - traceability regenerated.
- **Not changed:** TD-66, TD-67 and TD-68 (carried open, not accepted as deferred risks); TD-65 (unmerged branch); no other status.
- **Verification:** `trace.py --check` and gitleaks after the record changes. No code changed, so the suites were not re-run; the 16:45–16:48Z verification stands.
- **Git:** not committed.

### Task — M1.6 Adaptive onboarding (2026-12-05, owner approval of the plan with D1–D12)

- **Plan:** [M1.6-PLAN.md](M1.6-PLAN.md), frozen (amendment 1 editorial, from D11).
- **ADR:** ADR-056 (Proposed).
- **Debt:** TD-69 (catalogue wording governance).
- **Requirement splits recorded (D4, D11):**
  - IDN-092 to IDN-100 and PAH-051 to PAH-054 (next free numbers after IDN-091 and PAH-050);
  - parents IDN-021, IDN-022, IDN-023, PAH-026 and PAH-041 moved to their last child's milestone and stay open.
- **Code:**
  - `src/modules/onboarding/` (registries, services, controllers, request types);
  - migration `20261206100000_onboarding` and its rollback;
  - record registry role `OWNER_CONTEXT`;
  - `app.module.ts` registers onboarding before the health-profile module.
- **Tests:**
  - unit 9 plus the readers test;
  - e2e `onboarding` (22) and `onboarding-migration` (4);
  - 12 mutation checks caught, two after a test was added or a mutant rebuilt.
- **Verification** (17:14–17:18Z, every step exit 0):

  | Check | Result |
  |---|---|
  | Unit | 778/778 |
  | e2e | 846/846 (59 files) |
  | `tsc` | clean |
  | Build | OK |
  | OpenAPI check | up to date |
  | Schema diff | empty |
  | ruff / pytest | clean / 70/70 |
  | Trace | passes |
  | gitleaks | clean |
  | oxlint | 0 errors / 11 warnings, after one new test warning was fixed (the onboarding e2e was re-run: 22/22) |
- **Not changed:**
  - statuses (M1.6 Planned; requirements PL);
  - R-27 open; P0 incomplete (exception renewed, D10); R-08 still blocks P1 closure;
  - no frontend.
- **Git:** not committed. The M2.6 acceptance records are also still uncommitted.

### Task — M1.6 acceptance-readiness check (2026-12-06, owner request)

- **Hash reconciliation:** the mismatch came from results appended to the frozen plan. Both earlier hashes reproduce byte for byte: the frozen v0 (`dff67876…`, sealed as `M1.6-PLAN.v0-frozen.md`) and the post-amendment-1 text (`46b49e81…`). Results moved to [M1.6-RESULTS](M1.6-RESULTS.md); amendment 2 added; the chain is in the tracker.
- **Module state:** the resolution rule was extracted into the pure `module-state.ts` (inside M1.6's own new code) so a shared module could be tested. `module-state` unit spec (10).
- **Test gaps closed:**
  - the condition step: null, invalid and blank status, blank name, no token, gating before, during and after the journey, key mismatch, atomic failure;
  - no persisted module state from journey changes.
- **Mutants:** 20 (OM13 to OM20 added), all caught; OM16 survived once and a case was added; OM18 to OM20 cover the prompt controls and the experience configuration.
- **ADR-056:** rewritten in full with the rationale for deriving origin.
- **Verification** (04:07–04:11Z, every step exit 0): unit 788/788; e2e 852/852; code-tree fingerprint identical before and after.
- **Not changed:** any requirement or milestone status; nothing committed.

### Task — M1.6 owner decisions after the readiness check (2026-12-06, "Approve all, titles only")

- **Approved:** plan amendment 1 (confirmed) and amendment 2 (module origin derived, not stored); ADR-056 as written.
- **ADR-056 status:** Proposed, recorded as owner-approved as written; acceptance with M1.6 (as ADR-036 and ADR-038 were recorded).
- **Catalogue:** v1 keeps titles only; no descriptions; the v1 digest is unchanged; TD-69 stands.
- **Plan file:** not edited, so the approved hash `f627d8ea7a1b32d58bab36ba54a3428e2264409dd6b71ac16cb7b041b9db29eb` is unchanged; the approvals are recorded in [M1.6-RESULTS](M1.6-RESULTS.md) and the tracker.
- **Not changed:** any requirement or milestone status; nothing committed.

### Decision — P3 dependency ruling (2026-12-06, owner: "(a) M1.4 dependency")

- **Ruling:** P3's governance track starts on its milestone dependency (M3.1 depends on M1.4), not on the `P1 → P3` phase edge. It removes the circular dependency between P1's exit criterion R-08 (M6.4, in P6) and P3 (P6 depends on P3), as far as P3's start is concerned.
- **Recorded in:** [PHASE-DEPENDENCIES](../roadmap/PHASE-DEPENDENCIES.md#owner-rulings-on-the-graph) and the tracker's P3 section.
- **Not changed:**
  - P1's closure and R-08 (still unresolved);
  - the `P4 → P7` edge (needs its own ruling);
  - the P0 exception for P3 work (not yet granted);
  - any requirement or milestone status.
- **Git:** not committed.

### Task — M3.1 Stage A (2026-12-06, owner approval of D1–D9 with safeguards)

- **Plan frozen:** [M3.1-PLAN](M3.1-PLAN.md), SHA-256 `b1b18a2e…c13d9`; results in [M3.1-RESULTS](M3.1-RESULTS.md).
- **Delivered:**
  - four governance tables and five enums;
  - migration `20261206110000_governance_registries` with a refusing rollback and the database review rules;
  - NON_HEALTH registry entries;
  - e2e `governance-registries-migration` (16).
- **D4 keys:** shown to the owner, confirmed 2026-12-06, recorded in the results.
- **Verification** (04:38–04:42Z, every step exit 0): unit 788/788; e2e 868/868; code-tree fingerprint identical before and after.
- **Not changed:** statuses (GOV-020, GOV-021, GOV-022 PL; M3.1 Planned); GOV-020 stays open; R-08 open; nothing committed.

### Task — M3.1 Stage B (2026-12-06, owner: confirm D4 keys, then proceed)

- **D4 recorded** in [M3.1-RESULTS](M3.1-RESULTS.md) without editing the frozen plan (hash unchanged).
- **Delivered:** governed lists with a pinned digest; evidence-source and content services; staff controllers for the plan §4 routes; three governance permissions with the D5 role mapping; audited writes with stable error codes; OpenAPI (staff document only); unit `governed-lists.spec.ts` (9); e2e `governance.e2e-spec.ts` (21).
- **Existing tests changed on purpose (D5):** three assertions in `staff-permissions.spec.ts`; `staff-cleanup.ts` extended. See the results for the four points flagged to the owner (author-only draft edit, unknown-source code, no paging, reason text).
- **Verification** (04:55–04:59Z, every step exit 0): unit 799/799; e2e 889/889; lint at the 11-warning baseline; fingerprint `b932843f…ca2`.
- **Not changed:** statuses (GOV-020, GOV-021, GOV-022 PL; M3.1 Planned); GOV-020 stays open; R-08 open; nothing committed, pushed, merged or deployed.

### Task — M3.1 Stage C (2026-12-06, owner approved: author-only rule kept, proceed)

- **Mutation checks:** 66 mutants over the database rules (migration on scratch databases) and the API, permissions, lists and error mapping. Gaps found and closed by added tests: D07 (source retired after citation), D18, D27, A24 (permission masked by the author-only 403); two of my own mutants were rebuilt (D31, A09). Equivalent mutants are listed with reasons in the results.
- **Records:** ADR-057 (Proposed); [review checklist](../governance/CONTENT-COPY-REVIEW-CHECKLIST.md) (draft, D6); R-33; TD-70, TD-71, TD-72.
- **Verification** (05:13–05:17Z, every step exit 0): unit 799/799; e2e 890/890; lint at the 11-warning baseline; fingerprint `e6117f5c…119ec`.
- **Not changed:** statuses (GOV-020, GOV-021, GOV-022 PL; M3.1 Planned); GOV-020 stays open; R-08 open; nothing committed, pushed, merged or deployed.

### Task — M3.1 acceptance audit (2026-12-06, owner: prepare audit)

- **Written:** [ACCEPTANCE-REVIEW-M3.1](ACCEPTANCE-REVIEW-M3.1.md). Recommendation: do not accept yet.
- **Findings:** F1 (a reviewed version can be sent back to DRAFT, edited and re-approved), F2 (a clinical conclusion can be published by changing the item's class), F3 (item class, domain and specialty not frozen) are gaps in the database rules, found by six rolled-back probes on `femme_test`; reachable only by direct database access. F4 and F5 are M3.2 requirements (reviewer role check; evidence-source history). F6 is a checklist wording fix.
- **Nothing changed:** no code, migration, status, commit, push, merge or deployment; `femme_test` left with no probe rows; fingerprint `e6117f5c…` unchanged. Awaiting the owner's decision on the corrective stage.

### Task — M3.1 corrective stage (2026-12-06, owner approved both audit decisions)

- **Delivered:** migration `20261206120000_governance_integrity` with rollback (forward-only status, approval-stamp rule, frozen item); error codes `CONTENT_VERSION_INVALID_TRANSITION` and `CONTENT_ITEM_FROZEN`; R-34 and R-35 and the M3.2 carry-in; checklist reworded (F6); ADR-057 updated.
- **Tests:** database e2e 17 to 23; existing database and API tests adapted in setup only (disclosed in the results); 24 mutants on the new rules, all caught (one test gap closed); the audit's probes refused on the corrected schema.
- **Verification** (05:26–05:30Z, every step exit 0): unit 799/799; e2e 896/896; lint at baseline; fingerprint `032e239f…e876`.
- **Not changed:** statuses (GOV-020, GOV-021, GOV-022 PL; M3.1 Planned); GOV-020 open; R-08 open; nothing committed, pushed, merged or deployed.

### Task — M3.1 status move (2026-12-06, owner: "Yes, move statuses")

- **Moved:** GOV-021 and GOV-022 PL to TS (evidence named on each requirement row); M3.1 Planned to Tested (tracker row and Evidence line).
- **Not moved:** GOV-020 stays PL (analytical outputs wait for M7.1; the review checklist is an unsigned draft). M3.1 is **not Accepted**. R-08 open.
- **Not done:** no commit, push, merge or deployment.

### Task — M3.1 exit-gate repairs (2026-12-06, owner: "Approve all")

- **Finding:** the tracker's standard exit gate needs every requirement assigned to a milestone to meet its criterion; GOV-020 (assigned to M3.1, PL) did not, and its deferred scope was not assigned to M7.1 or DD-047 in any requirement row.
- **GOV-020 split (ADR-032):** GOV-020 stays the open parent, now assigned to M7.1. GOV-027 (M3.1, TS), GOV-028 (M3.5, needs DD-047, PL) and GOV-029 (M7.1, PL) are its derived requirements. GOV-020 itself is unchanged in text and criterion and stays PL.
- **M3.2 exit criterion** now names R-34 (reviewer role enforced in the review action) and R-35 (evidence-source history, snapshot at approval, flag on retired or reassessed sources).
- **Security/privacy review note (M3.1, 2026-12-06):**
  - the four tables hold no patient data; reading and writing need a staff token and a governance permission, deny by default; a patient token is refused on every route (tested);
  - roles: `CLINICAL_REVIEWER` writes, `ADMIN` reads, every other role none; no AI or service account;
  - every write is audited with the staff actor and a reason in the same transaction; metadata holds IDs and the operation, never a title, body or source text (tested); database errors map to stable codes and echo no submitted text;
  - the review rules are enforced by the database (four eyes, hashed text, forward-only status, frozen item); the acceptance audit's three bypasses (F1 to F3) are closed and tested;
  - nothing is seeded and no clinical content exists; test data is synthetic;
  - residual and tracked: R-33 (no clinical reviewers), R-34, R-35, TD-70 (no paging), TD-71, TD-72 (free-text reason).
- **Not changed:** no status other than the split above; M3.1 is Tested, **not Accepted**; R-08 open; nothing committed, pushed, merged or deployed.

### Task — M3.1 acceptance record prepared (2026-12-06)

- **Written:** [OWNER-DECISION-M3.1](OWNER-DECISION-M3.1.md), a proposal for the owner's review with proposed wording "Accept M3.1 and ADR-057". It records evidence, the exit gate, what stays open and the approvals trail.
- **Not changed:** M3.1 stays **Tested**; GOV-021, GOV-022 and GOV-027 stay TS; GOV-020 stays PL; ADR-057 stays Proposed; nothing committed, pushed, merged or deployed.

### Task — M3.1 and ADR-057 accepted (2026-12-06, owner: "Accept M3.1 and ADR-057")

- **Recorded:** [OWNER-DECISION-M3.1](OWNER-DECISION-M3.1.md) §1. M3.1 Tested to **Accepted**; ADR-057 Proposed to **Accepted**; GOV-021, GOV-022 and GOV-027 TS to **AC** (each row links the record).
- **Not changed:** GOV-020 stays PL (GOV-028 needs DD-047 in M3.5; GOV-029 in M7.1); GOV-028 and GOV-029 PL; R-08, R-33, R-34, R-35, TD-70, TD-71, TD-72 open; the decision did not accept them as deferred risks.
- **Next:** M3.2 (its exit criterion names R-34 and R-35) needs a plan and the owner's approval; it also needs at least two clinical reviewers before any content can be published (R-33, DD-047).
- **Git:** nothing committed, pushed, merged or deployed. M1.6, the M2.6 records and M3.1 are uncommitted in one working tree; a commit split needs the owner's instruction.

### Task — Commit split executed (2026-12-06, owner: "Approve split")

- **Five commits plus this record**, built in a temporary worktree and moved onto `feat/m0.4-m2.2-foundation` with a compare-and-swap, so the working tree was never touched: `314c1b9` M2.6 acceptance records; `6b73038` M1.6 code; `e8e5802` M1.6 records; `6bf0420` M3.1 code; `6988b49` M3.1 records; then this task-log and acceptance-record update.
- **Proof:** the five commits touch exactly the 61 paths of the working tree and every file is byte-identical to it; the code fingerprint stayed `032e239f…`; plan hashes verified (`M1.6-PLAN` `f627d8ea…`, v0 `dff67876…`, `M3.1-PLAN` `b1b18a2e…`).
- **Each code commit was verified on its own:** M1.6 state: unit 788/788, tsc, build, OpenAPI check, migration test 4/4. M3.1 state: unit 799/799, tsc, build, OpenAPI check, 58/58 across the migration, API, RBAC and onboarding-migration suites. Docs commits: `trace.py --check` passes at every step.
- **Defaults taken** (the owner approved the split without answering the four open points): `CLAUDE.md` left untracked; the stale M1.5 row in the tracker summary not changed; committed on the current branch; M1.6 stays Planned.
- **Not done:** no push, merge or deployment.

### Task — Plans for M2.7 and M3.3 (2026-12-06, owner: "Plan M2.7, M3.3")

- **Written:** [M2.7-PLAN](M2.7-PLAN.md) (29 requirements; stages A to F with two owner review gates; 19 decisions) and [M3.3-PLAN](M3.3-PLAN.md) (4 requirements; stages A to C; 12 decisions). Both are **proposals; nothing is approved or built.**
- **Audit facts the plans rest on [V]:** 40 foreign keys to `User` cascade, 3 are `SET NULL`, and 1 is `RESTRICT` (`StaffAccessGrant.subjectUserId`, which would block deleting any user staff ever accessed); no export, deletion, closure, patient deactivation, retention or purge code exists; no ZIP, CSV or scheduler package is installed; DD-050 (grace period) and ADR-013 (storage) are open; the staff principal carries roles (needed for the reviewer-role check).
- **Splits proposed under ADR-032** (owner approval needed): eight for M2.7 (storage deletion, derived data, import and round trip, interoperability, bulk category deletion, notifications, share-creation step-up, column-level inventory) and two for M3.3 (usage of rules by content in M3.2; findings pinning versions in M7.1).
- **Not changed:** no status, requirement or code; nothing committed, pushed, merged or deployed.

### Task — M3.3 plan approved (2026-12-06, owner: "Approve M3.3 plan")

- **Approved and frozen:** [M3.3-PLAN](M3.3-PLAN.md), D1 to D12 as proposed, SHA-256 `ed5db1a1200d1bb40dcf44a4bd464871557ac62972936c308d4d87d74d802415`. Stage A authorised.
- **ADR-032 splits applied:** GOV-031 (parent, now M3.2) with GOV-034 (M3.3) and GOV-035 (M3.2); CXI-041 (parent, now M7.1) with CXI-045 (M3.3) and CXI-046 (M7.1). Requirements now 973. The parents keep their original text and criterion and stay PL.
- **Not changed:** no status; no clinical rule exists; nothing committed, pushed, merged or deployed.

### Task — M3.3 Stages A to C (2026-12-06, after plan approval)

- **Delivered:** migration `20261206130000_rule_registry` (four tables, three enums, every review rule in the first migration, rollback); `RuleRegistryService`, `RuleAdminService`, `RuleUsageService`; the staff API; three permissions with the D7 role mapping; the reviewer-role check in the service; ADR-058 (Proposed); TD-73, TD-74; R-34 and TD-71 updated. No rule is seeded.
- **Tests:** database e2e 24; API e2e 20 (including the intelligence service token refused everywhere); unit specs; 95 mutants (91 caught after closing two gaps, 4 equivalent); the M3.1 auditor's probes re-run on the migration.
- **Found and fixed on the way:** Prisma creates list columns as nullable so the first CHECKs let a NULL list through (caught by my own test, fixed before commit); a floating promise in a new unit test (lint error, fixed).
- **Verification** (06:28–06:32Z, every step exit 0): unit 811/811; e2e 940/940; lint at the 11-warning baseline; fingerprint `7ffc527b…d7c9`.
- **Not changed:** statuses (M3.3 Planned; GOV-030, GOV-034, CXI-040, CXI-045 PL); no commit, push, merge or deployment. A formal acceptance audit is recommended before acceptance.

### Task — User-app-first plan (2026-12-06, owner: build the main user application first)

- **Written:** [USER-APP-FIRST-PLAN](../roadmap/USER-APP-FIRST-PLAN.md) from the roadmap (P4), the tracker and the repository. **Proposed, not approved.**
- **Findings [V]:** `frontend/` contains no files; the backend offers 153 operations over 108 paths; M4.1 to M4.6 are Planned; Gate G1 is the P4 exit and needs no further operational milestone; the only backend work on the path is small (timeline filters M2.5, dashboard customisation, an account summary if absent, M2.7 for the export, deletion and closure half of M4.6).
- **Proposed order:** housekeeping and decisions, M4.1, M4.2 and M4.3 in parallel, M2.5 then M4.4, M4.5, M4.6, then G1. Operational and governance work (M3.2, M3.4, M3.5, most of M2.7, P6) follows the G1 demo and stays on the road to G2.
- **Not changed:** no status, requirement or code; nothing committed, pushed, merged or deployed.

### Task — Backend, intelligence and AI first plan (2026-12-06, owner: build these first, leave the frontend)

- **Written:** [BACKEND-INTELLIGENCE-AI-PLAN](../roadmap/BACKEND-INTELLIGENCE-AI-PLAN.md); the user-app-first plan is marked superseded. **Proposed, not approved.**
- **Findings [V]:** 109 milestones, 13 done, 96 remaining, 84 of them not UI work; the intelligence service has one extraction endpoint and an unwired 17-file prediction library; nothing generates predictions yet; there is no AI code and no findings store; six backend milestones depend on UI or mobile milestones (proposed headless splits).
- **Critical path is not code:** clinical reviewers (DD-047), clinical and legal decisions (DD-016, DD-022, DD-030, DD-045, DD-050) and Gate G2.
- **Not changed:** no status, requirement or code; nothing committed, pushed, merged or deployed.

### Task — Backend, intelligence and AI plan approved and recorded (2026-12-06, owner: "lets go record it")

- **Recorded:** [BACKEND-INTELLIGENCE-AI-PLAN](../roadmap/BACKEND-INTELLIGENCE-AI-PLAN.md) rewritten as the **approved** plan (eleven waves; all 83 remaining backend milestones; 790 requirements; splits S1 to S7; decisions B1 to B9 recorded, B7 undecided) and the read-only [COVERAGE-AUDIT-2026-12-06](../roadmap/COVERAGE-AUDIT-2026-12-06.md) added.
- **Not done:** no requirement ID created and no tracker dependency changed (splits are applied when each milestone is planned); no status moved; no code; nothing committed, pushed, merged or deployed.
- **Next:** W0, the M3.3 acceptance audit and the M1.6 closure; then the M7.1 plan; DD-047 first.

### Task — M3.3 acceptance audit (2026-12-06, owner: "start audit")

- **Written:** [ACCEPTANCE-REVIEW-M3.3](ACCEPTANCE-REVIEW-M3.3.md). Recommendation: do not accept yet.
- **Findings:** F1 (high, latent): `RuleRegistryService.get(key, version)` returns a different version for an undefined or fractional version, so a pinned reference can resolve to the wrong rule; becomes live with M7.1. F2 (medium, platform-wide): a NUL byte in any text field gives HTTP 500 (also in M3.1 and the patient module); recorded as TD-75. Six lower or informational findings (F3 to F8).
- **Held under attack:** concurrency (approvals, edits, new versions), immediate role revocation, disabled accounts, oversized and hostile input, prototype pollution, impossible dates, injection, and every direct-database bypass of the M3.1 audit.
- **Re-verified:** unit 811/811, e2e 940/940, every step exit 0; 10 of 10 sampled mutants re-caught; fingerprint `7ffc527b…`; no residue in `femme_test`.
- **Not changed:** no code, migration, test or status; nothing committed, pushed, merged or deployed.

### Task — M3.3 corrective stage for F1 and F3 (2026-12-06, owner: "Yes, fix F1 and F3")

- **Fixed:** `rule-reference.ts` guards; `RuleRegistryService.get` and `latestApproved`, and `RuleUsageService.record`, refuse a malformed key, version, consumer type or reference with a clean 400 before any query, so a pinned reference can never resolve another version.
- **Tests:** 9 unit and 2 database-backed tests added; no existing test changed. 25 guard mutants: 24 caught, 1 equivalent (one test gap, G14, found and closed). The original probes re-run: every bad input is a clean error.
- **Verification** (09:12–09:16Z, every step exit 0): unit 820/820; e2e 942/942; lint at baseline; fingerprint `d9b71298…7aff`.
- **Not done by design:** F2 (NUL bytes, TD-75) and F4 (review-date limit) await the owner's decisions. No status moved; nothing committed, pushed, merged or deployed.

### Task — M3.3 status move (2026-12-06, owner: "Yes, move statuses")

- **Moved:** GOV-030, GOV-034, CXI-040 and CXI-045 PL to TS (evidence named on each requirement row); M3.3 Planned to Tested (tracker row and narrative).
- **Not moved:** the parents GOV-031 and CXI-041 stay PL; M3.3 is **not Accepted**; R-08, R-33 to R-35 and TD-70 to TD-75 stay open.
- **Undecided:** F2 (NUL bytes, platform-wide, TD-75) and F4 (a limit on the next review date).
- **Not done:** no commit, push, merge or deployment; the M3.3 work is uncommitted on top of the six commits.

### Task — M1.6 closure (2026-12-06, owner: "M1.6 closure")

- **The failed-task question:** the task could not be identified from the session tools. Every piece of M1.6 evidence was re-established independently instead: suites (e2e 28 + 4, unit), **20 of 20 mutants re-caught**, independent probes (access, isolation, routing, consent, audit, input, concurrency, deletion), full verification at fingerprint `d9b71298…`, plan hash chain intact.
- **Moved:** IDN-020, IDN-092, IDN-094, IDN-096, PAH-051, PAH-053 PL to TS; M1.6 Planned to **Tested**. **Not Accepted;** ADR-056 stays Proposed; TD-69 and R-27 stay open.
- **Found:** no M1.6-specific defect. The NUL byte in the condition step is the platform-wide TD-75.
- **Still open from W0:** the stale M1.5 row of the tracker summary ("In progress", accepted 2026-12-05) needs the owner's OK to correct. Nothing committed, pushed, merged or deployed.

### Task — M7.1 plan (2026-12-06, owner: "Start M7.1 plan")

- **Written:** [M7.1-PLAN](M7.1-PLAN.md). **Proposed, not approved.** 19 requirements; four tables (`Finding`, `FindingInput`, `FindingRulePin`, `OutboxEvent`); database rules from day one (immutable content, forward-only status, two content classes, pins required, delete only with the erasure setting); staleness detected by database triggers on every record table, atomic with the change; recalculation through the generic outbox (closes TD-22); an empty analysis registry; reproducibility and no-AI checks.
- **Audit facts [V]:** nothing generates predictions yet; revision rows already exist for every update of 19 record tables (one hook point); provenance enums fit; no metrics library exists (structured events proposed); `INTELLIGENCE_INSIGHTS` and the consent purposes exist; DD-055 (derived data on consent withdrawal) is open and needs an interim rule.
- **Needs from the owner:** D1 to D14, notably D9 (the DD-055 interim), D12 (the OPS-025 split to M6.5).
- **Not changed:** no status, requirement or code; nothing committed, pushed, merged or deployed.

### Decision — M7.1 plan approved (2026-12-06, owner: "Approve D1–D14")

- [M7.1-PLAN](M7.1-PLAN.md) approved as written and frozen, SHA-256 `4274b9fb57cf1ed5dbdd25177de0ed79e8e29af46ef9af87eb347537ef3ba756`. OPS-025 split (ADR-032): OPS-026 (M7.1) and OPS-027 (M6.5). DD-055 remains open; D9 interim only. P0 exception for M7.1, synthetic data only. Stage A authorised; no status change, code, commit, push or deploy yet.

### Task — M7.1 Stage A (2026-12-06, owner: "Yes, start Stage A")

- **Built:** [M7.1-STAGE-A](M7.1-STAGE-A.md): migration, rollback, database rules, staleness triggers, commit check, outbox rules, `DERIVED_FINDING` registry role, 51 database tests. All checks green (unit 821, e2e 993, schema diff empty, trace OK, gitleaks clean). Fingerprint `24a3abd463d4661042595a8b6dacef40956cf3ff52ee54f4f2c90af2f0e85a51`.
- **For the review gate:** the refinements listed in the Stage A record. **Not changed:** no status, requirement, commit, push or deploy; development database untouched.

### Task — M7.1 Stage B (2026-12-06, owner: "Keep, start Stage B")

- **Owner decision:** the Stage A refinements are kept as built.
- **Built:** [M7.1-STAGE-B](M7.1-STAGE-B.md): empty analysis registry with start-up verification, reproducibility hash and golden harness, writer, compute service, generic outbox and relay, recalculation worker, read service. All checks green (unit 842, e2e 1013, schema diff empty, trace OK, gitleaks clean). Fingerprint `273a4b61399e73eb7de2b03ec9c1fdedab2d1c7de6d656614d6b57a7da3fd58a`.
- **Next:** owner review gate on the schema and staleness design, then Stage C. No status, commit, push or deploy.

### Task — M7.1 Stage C (2026-12-06, owner: "Approve, start Stage C")

- **Owner decision:** schema and staleness design approved as built at the review gate.
- **Built:** [M7.1-STAGE-C](M7.1-STAGE-C.md): her read-only findings API, export and erasure hooks, metrics and the aggregate-only staff status route with the new `INTELLIGENCE_MONITOR` permission, regenerated OpenAPI. All checks green (unit 843, e2e 1028, schema diff empty, trace OK, gitleaks clean). Fingerprint `99b2b07e3f6d0875cbbd20a32620237c7382cbd9915e022e3ba8600a2503b5d3`.
- **Next:** Stage D (mutation checks, independent probe, throughput budget, ADR, risks). No status, commit, push or deploy.

### Task — M7.1 Stage D (2026-12-06, owner: "Yes, start Stage D")

- **Checks:** [M7.1-STAGE-D](M7.1-STAGE-D.md): 230 mutants (220 caught after closing 24 real test gaps; 10 equivalent or defence in depth), independent probe, trigger throughput budget, ADR-061 (Proposed), R-36, R-37, TD-76, TD-22 note.
- **Probe findings:** F1 (concurrent writers of one slot could be refused), F2 (a hanging publisher stalled the relay), F3 (output validation lacked well-formedness and depth checks). Reported before any change.

### Decision and fixes — M7.1 probe findings (2026-12-06, owner: "Yes, fix F1–F3")

- **Fixed:** F1 (`computedAt` follows lock order), F2 (30 s publish timeout, the events behind a hung publisher are delivered), F3 (well-formed Unicode and depth limit 20 in output validation), each with regression tests proven by mutants. Probe re-run clean. All checks green (unit 850, e2e 1046). Fingerprint `3d0a95cd26a6761bcfe3ab6b8636519e97c31c28ecb0b7a2bd3f50f8432202e1`.
- **State:** M7.1 stages A to D complete; ADR-061 Proposed. No status change, commit, push or deploy; the acceptance decision and status moves are yours.

### Decision — M7.1 status moves (2026-12-06, owner: "Yes, move statuses")

- **Milestone:** M7.1 Planned → **Tested** (not Accepted). Plan file text after its frozen hash is unchanged except this status word in its header line; the frozen content is as approved.
- **Requirements moved to TS:** INT-020, OPS-030, HDF-022, GOV-033, CXI-046, GOV-029, INT-007, NFR-007, OPS-026; parent **CXI-041** closes (CXI-045 and CXI-046 TS, ADR-032).
- **Left open on purpose:** FND-033, INT-001, INT-004 (IP until real analyses in M7.2 and thresholds from reviewed rules); FND-035, TEC-003, INT-040 (IM, chaos test with an AI provider comes with M13); GOV-020 (only GOV-028, M3.5, remains); OPS-025 (needs OPS-027, M6.5); DAT-008, DAT-023 (hooks built, engines are M2.7). DD-055 remains OPEN. TD-22 closes on acceptance.
- **Not done:** no commit, push, merge or deploy.

### Task — M7.2 plan (2026-12-06, owner: "yes plan M7.2", with the instruction to make intelligence, backend and AI very strong)

- **Written:** [M7.2-PLAN](M7.2-PLAN.md). **Proposed, not approved.** Eight requirements; engine, backend wiring, evaluation and strength gates, a review gate after the engine, 18 owner decisions. The strength request is answered with measurable means: calibrated uncertainty, personal backtests, abstention, seeded synthetic cohorts with CI gates, property, reference, mutation and fuzz tests, validated service responses, idempotent jobs, and findings shaped as grounding for the later assistant. Claims stay bounded: synthetic evaluation is not clinical validation, and anything clinical (ovulation and fertile-window parameters, DD-016 states) waits for reviewed rules.
- **Audit facts [V]:** the library is about 1 200 lines with 70 tests but unwired (TD-03); five stub files are empty; the service has no analysis endpoint and no numerical library; `Pregnancy` and `ContraceptionPeriod` can express DD-016 states; the M7.1 store, relay, worker and an empty registry are ready.
- **Needs from the owner:** D1 to D18, notably D2 (runner location), D8 (DD-016 interim), D9 (REP-031/032 split).
- **Not changed:** no status, requirement or code; nothing committed, pushed, merged or deployed.

### Decision — M7.2 plan approved (2026-12-06, owner: "Approve D1–D18")

- [M7.2-PLAN](M7.2-PLAN.md) approved as written and frozen, SHA-256 `a35842b72504ecfc9a813e67d671e134a3f052cb78f1649f5c9bfd2f1db74bdf`. REP-031 and REP-032 split (ADR-032): REP-040 (M7.2) and REP-041 (M3.5). DD-016 remains OPEN; D8 interim only. P0 exception for M7.2, synthetic data only. Stage A authorised; no status change, code, commit, push or deploy yet.

### Task — M7.2 Stage A (2026-12-06, owner: "Yes, start Stage A ... I need system to be very intelligent")

- **Built:** [M7.2-STAGE-A](M7.2-STAGE-A.md): the prediction engine core in the Python service (robust features, six forecasters, personal rolling-origin backtest, evidence-gated fusion with a sign test, exact split-conformal bands, late-period conditioning, abstention with codes, duplicate-log recovery), a seeded evaluation harness with 13 archetypes, and CI strength gates. Python tests 70 to 804. The engine is as good as the plain median on stable histories, clearly better with structure (alternating +0.73, lengthening +0.14, logged-twice +0.07) and adds calibrated intervals the old method never had; the cases it does not solve are stated. Fingerprint `8bb1f8b388164bbb54af920e89683ba9ea5e98664bc7a7822f72e9f4e3d22d9d`.
- **Defects found and fixed on the way:** a float rank trap in calibration, an evaluation-harness artefact, selection noise in fusion, lost periods when records were logged twice.
- **Owner review gate is open:** accept the engine and evaluation as the basis for Stage B, confirm the two arguable constants (7-day duplicate gap, band-as-wide-as-a-cycle rule) and the frozen gates. No status, backend, commit, push or deploy change.

### Task — M7.2 Stage B (2026-12-06, owner: "Accept, start Stage B")

- **Owner decision:** the Stage A engine, the two arguable constants and the frozen strength gates are accepted.
- **Built:** [M7.2-STAGE-B](M7.2-STAGE-B.md): `POST /internal/v1/reproductive/analyses` (token first, JSON only, size-limited, strict validation, no value echoed, nothing logged, `request_sha256` integrity), the shared contract and ten golden scenario fixtures, 300 seeded fuzz mutations, the performance budget (engine under 25 ms, request under 50 ms at the contract maximum). Python 852. One real defect found and fixed (a number where a date belongs would have been a 500). Fingerprint `0f046047e145952a1e13fcd41017c382ffd3e6cb3f117c81fc834529db65dff7`.
- **Next:** Stage C (backend wiring). No status, commit, push or deploy change.

### Task — M7.2 Stage C (2026-12-06, owner: "Yes, start Stage C")

- **Built:** [M7.2-STAGE-C](M7.2-STAGE-C.md): the `cycle-prediction` analysis end to end: service client with retries and a circuit breaker, strict response validation (the answer to this request only, rebuilt from validated fields), predictions as a projection of findings (migration with rollback), first-computation trigger and job, additive prediction API with `current`, status and refresh. Additive M7.1 amendments disclosed (service analysis type, projection hook, column-limited reads, bootstrap verification). Backend unit 901, e2e 1071 (25 new against the real service), pytest 852. Fingerprint `98ad0b353aa2e647d6ca55fecdb63b9d3afb6cc93f5f1ba155eea30bec2eaf3f`.
- **Next:** Stage D (fertility mechanism, inactive until a rule is approved), then Stage E. No status, commit, push or deploy change.

### Task — M7.2 Stage D (2026-12-06, owner: "Yes, start Stage D")
- **Built:** [M7.2-STAGE-D](M7.2-STAGE-D.md): the fertility mechanism (REP-040): calendar, basal-temperature and LH methods with every clinical parameter read from a registry rule; built, tested and evaluated on synthetic cohorts; inactive in production until a reviewed rule is APPROVED (no rule authored). Backend unit 921, e2e 1082 (11 new, real service), pytest 945. Fingerprint `20517bac7fa21d3683b82ac54d00dc5a3950d8a352a349e9f360e3ed67ede36a`.

### Task — M7.2 Stage E (2026-12-06, owner: "Yes, start Stage E")
- **Built:** [M7.2-STAGE-E](M7.2-STAGE-E.md): mutation checks (backend 59/61 caught after 18 survivors were closed with tests, 2 equivalent; Python 164/220 = 74.5%, 56 survivors recorded as TD-77), independent HTTP probe (24 checks, about 1500 requests; one low finding P1, duplicate JSON key accepted, TD-78), measurements, ADR-062 (Proposed), R-38, TD-77/78/79, TD-03 proposed for closure. No application code changed. unit 924, e2e 1082, pytest 968. Fingerprint `47acb8020213d3c11de65fd249fa0c1fe3083380478869037eb0382b5e76a3ce`. **Awaiting the owner's acceptance; no status moved.**

### Task — M7.2 pre-acceptance hardening (2026-12-06, owner request)
- **Done:** [M7.2-STAGE-E](M7.2-STAGE-E.md) §7 and §8. TD-78 (service refuses repeated JSON keys, 422, 7 tests), TD-79 (three unused constants removed, no behaviour change, guard test added), TD-77 (46 targeted tests; 204 of 220 sampled engine mutants caught, the 16 survivors classified safe), test token rotated (old value 401, new 200; TD-80 notes the same old value in `backend/.env`, not touched). unit 924, e2e 1082, pytest 1015. Fingerprint `ab0ca09b1c49009395a5539976bae0835719db69d729e0a0b5f6ea5faf97aa8c`. **No status moved; TD-03 not closed; ADR-062 still Proposed; awaiting owner review.**

### Task — M7.2 acceptance (2026-12-06, owner: "Accept M7.2")
- **Recorded:** [OWNER-DECISION-M7.2](OWNER-DECISION-M7.2.md). M7.2 and ADR-062 Accepted; REP-030, REP-039, INT-005 and REP-040 AC; TD-03 closed; TD-77/78/79 resolved. REP-031/032 (parents), REP-037, REP-038, INT-002 unchanged; DD-016, DD-055, R-08, R-38, TD-80 stay open. Records only; no code change, commit, push or deploy. Fingerprint `ab0ca09b1c49009395a5539976bae0835719db69d729e0a0b5f6ea5faf97aa8c`.

### Task — M7.3 plan approved (2026-12-06, owner: "Approve D1–D16")
- **Frozen:** [M7.3-PLAN](M7.3-PLAN.md), SHA-256 `e97eeb17541e5c0d2eabb571f205b36e81b43d6fd8384a9197cbe902f2d663ab`. REP-042 to REP-045 assigned (ADR-032): REP-006 → REP-042, REP-004 → REP-043 and REP-044, REP-033 → REP-045. Stage A not started; no code, no status moved. DD-016 and DD-055 stay OPEN; R-08 open.

### Task — M7.3 Stage A (2026-12-06, owner: "Keep M7.3, start Stage A")
- **Built:** [M7.3-STAGE-A](M7.3-STAGE-A.md): the descriptive analytics core in the Python library (exact Mann-Kendall test, history with exclusions, variability windows and rule-sourced flag mechanism, trends, three pattern kinds), reference and golden tests, seeded evaluation with frozen gates; parameters chosen from measured sweeps. Python 1015 to 1055; not wired to any route; no accepted code changed. Fingerprint `4f5371f7620535840f4b1a07647c0dbd8cc6539944464f1a5c53c73f87960c59`. **Awaiting the owner's review gate.**

### Task — M7.3 Stage B (2026-12-06, owner: "Alpha 0.05, start B")
- **Decided:** trend alpha 0.05 (plan section 13); gates re-set from the alpha-0.05 measurement; pattern parameters frozen. **Built:** [M7.3-STAGE-B](M7.3-STAGE-B.md): `cycle-analytics` and `cycle-patterns` routes, shared transport contract, regenerated OpenAPI, 21 scenario fixtures (63 files), 300-mutation fuzzing per route, budgets (26 ms at the contract maximum). One disclosed additive refactor of the M7.2 route's transport helpers. Python 1118, backend unit 924, e2e 1082. Fingerprint `5a82346e020c30e2ddb4abe8f5a4263c6d9fdd5ad6e29d00fc20c63bfb433201`.

### Task — M7.3 Stage C (2026-12-06, owner: "Yes, start Stage C")
- **Built:** [M7.3-STAGE-C](M7.3-STAGE-C.md): history, summary, trends and patterns endpoints through the service client with strict validation and graceful degradation; the `cycle-patterns` analysis (one slot per kind); the `CYCLE_INSIGHTS` consent purpose with its seeded placeholder policy; consent-gated first-computation triggers; two migrations with rollbacks; OpenAPI 118 paths. Two defects found while replaying the shared fixtures were fixed and disclosed. Backend unit 986, e2e 1112, pytest 1119. Fingerprint `78382eb30f2de38542c8c18294744b5162bec5ecd41e9e3673c1d378ab35f660`.

### Task — M7.3 Stage D (2026-12-06, owner: "Yes, start Stage D")
- **Built:** [M7.3-STAGE-D](M7.3-STAGE-D.md): `GET /health/calendar` (typed recorded and estimated entries, stale estimates listed without dates, pregnancy suppression, her time zone), the pure phase mapping (REP-045), 21 unit and 8 end-to-end tests; no migration. One finding in accepted M7.2 code recorded as TD-81, not changed. Unit 1007, e2e 1120, pytest 1119. Fingerprint `ea454559645eca1dbdf3af5d3df53899f684cf064ba8b219a3559b40f22d6fdd`.

### Task — M7.3 Stage E (2026-12-06, owner: "Yes, E with TD-81")
- **Built:** [M7.3-STAGE-E](M7.3-STAGE-E.md): TD-81 fixed (helper parses first; spec fails on the old code), independent probes of the service (600 random histories, exact p-values against brute force, no failure) and the backend (one real defect, calendar year 0000 returned 500, fixed; refresh limit proved), mutation checks (Python analytics 110 of 116; backend at least 203 of 230; about 40 new tests closed real gaps; every survivor classified), measurements, ADR-063 (Proposed), R-39, TD-82, exit review and acceptance request. Unit 924 to 1036, e2e 1082 to 1128, pytest 1015 to 1124. Fingerprint `4ca513b1be40eed4906f0c4667effc6cc5e8a73bec5976bca109a8969222421c`. **Awaiting the owner's acceptance; no status moved, no commit, no push.**

### Task — M7.3 acceptance (2026-12-06, owner: "Accept M7.3")
- **Recorded:** [OWNER-DECISION-M7.3](OWNER-DECISION-M7.3.md). M7.3 and ADR-063 Accepted; REP-003, REP-007, REP-008, REP-034, REP-035, REP-036, REP-042, REP-043 and REP-045 AC; TD-81 closed. REP-004, REP-006, REP-033 (parents) and REP-044 unchanged; DD-016, DD-055, DD-047, R-08, R-38, R-39, TD-80, TD-82 stay open. Records only; no code change, commit, push or deploy. Fingerprint `4ca513b1be40eed4906f0c4667effc6cc5e8a73bec5976bca109a8969222421c`.

### Task — DD-022 options (2026-12-06, owner: "Lay out DD-022 options")
- **Written:** [DD-022-OPTIONS](DD-022-OPTIONS.md): the current state, what M2.3, M10.1, M5.5 and M16 need, three options and a recommendation (units on UCUM and FEMME-owned versioned vocabularies now, as DD-022a; external code systems per domain later, as DD-022b). **DD-022 stays OPEN; nothing changed; awaiting the owner's decision and the launch jurisdiction.**

### Task — DD-022 decided in part (2026-12-06, owner: "Option 1, India first")
- **Recorded:** ADR-064 (Accepted); DD-022 split in [DEFERRED-DECISIONS](../roadmap/DEFERRED-DECISIONS.md): **DD-022a decided** (UCUM; FEMME-owned versioned vocabularies with code system, version and mapping status; original never overwritten), **DD-022b open per domain**; launch jurisdiction India first. A correction to the options brief (DD-052 had been named in error; DD-004 is the minors policy). Records only; M2.3 can now be planned; no code, commit, push or deploy.

### Task — M2.3 plan approved (2026-12-06, owner: "Approve D1–D16")
- **Frozen:** [M2.3-PLAN](M2.3-PLAN.md), SHA-256 `15ca41db535a6fbd30e54500ad0dd498c3383befc61d73988cb762d6c034419a`. HDF-063 to HDF-066 assigned (ADR-032): HDF-033 → HDF-063 and HDF-064; HDF-034 → HDF-065 and HDF-066. Stage A not started; no code, no status moved. DD-022b, DD-016, DD-055 stay OPEN; R-08 open.

### Task — M2.3 Stage A (2026-12-06, owner: "Yes, start Stage A")
- **Built:** [M2.3-STAGE-A](M2.3-STAGE-A.md): the unit registry (UCUM, exact factors with sources), exact rational conversions, an independent Python reference with 1 440 exact cases, the vocabulary framework and starter vocabularies; backend unit 924 to 1139 over the milestone so far (1036 at its start; +103 here). Nothing is wired to records; no behaviour changes. Fingerprint `4b5f862223ef0745fa546de4e519e0586930ed9f2ab5023d1068d4dd5abf0f38`. **Awaiting the owner's review gate.**

### Task — M2.3 Stage A gate (2026-12-06, owner: "Approve all six")
- **Decided:** the six points of [M2.3-STAGE-A](M2.3-STAGE-A.md) approved as recommended; two changes applied to the registry (kind-scoped short spellings, no bare c, f or u, "unit (arbitrary)"), with new tests (backend unit suite 1143 passing); plan section 14 records it. Stage B not started; no migration, endpoint or behaviour change; no commit, push or deploy. Fingerprint `5b08b961249c8c3997889df3f4f61d4a960cd2738ca3ff80d62299e8dbb2810c`.

### Task — M2.3 Stage B (2026-12-07, owner: "Yes, start Stage B")
- **Delivered:** migration 1 `20261207100000_unit_codes` with rollback, `unitCode` and `unitMapping` on measurements and laboratory results (unit text never changed), the exact backfill (TypeScript registry is the oracle; every legacy row checked), registry-based unit validation, the additive `display` block from her stored preferences on her own reads, the units and vocabularies endpoints. Record: [M2.3-STAGE-B](M2.3-STAGE-B.md). Backend unit 1120, end-to-end 1165 (all passing; the five intelligence-dependent suites after recreating the service), schema diff clean, lint baseline 11. No status change, no commit, push or deploy; Stage C not started. Fingerprint `3c864ff20fe82cfdacddde3cb188123b9fbbdf7a2922c8a7cb0c54cdc15dd780`.

### Task — M2.3 Stage C (2026-12-07, owner: "Yes, start Stage C")
- **Delivered:** migration 2 `20261207110000_term_coding` with rollback, term coding (vocabulary, code, display, version, mapping status) on symptom entries and conditions beside the unchanged name, the exact whole-name backfill (the code is the oracle; every legacy row checked), the optional fertility `indicatorCode`. Record: [M2.3-STAGE-C](M2.3-STAGE-C.md). Backend unit 1126, end-to-end 1185 (all passing), schema diff clean, lint baseline 11. No status change, no commit, push or deploy; Stage D not started. Fingerprint `83d251a154a96aac92ec06b04270d17b046cd771e6c32c646dd5726794321ef6`.

### Task — M2.3 Stage D (2026-12-07, owner: "Yes, start Stage D")
- **Delivered:** migration 3 `20261207120000_structured_dosage` with rollback, the structured dose, route, form, reason and reported dose, the exact backfill (the code is the oracle; every legacy dose and route checked), the strict D7 write rule (legacy text read exactly or refused and then written from the structured fields; frequency text refused; frequency derived from schedules). Record: [M2.3-STAGE-D](M2.3-STAGE-D.md). Backend unit 1182, end-to-end 1210 (all passing), schema diff clean, lint baseline 11. One disclosed behavioural change to accepted code (D7); no status change, no commit, push or deploy; Stage E not started. Fingerprint `6029df10029348f19535f691d6559b6146b6c540285c0b1f1826405a660f5e57`.

### Task — M2.3 Stage E (2026-12-07, owner: "Yes, start Stage E")
- **Delivered:** 131-site mutation run (98 caught at first, 114 after 14 new tests, 17 classified survivors, TD-85), independent probes (convert and display equal independent big-integer arithmetic over 70 random cases; 300 hostile dose combinations; ownership; concurrency; legacy text), measurements (migrations on 330 000 legacy rows in 5.0 s), ADR-065 (Proposed), R-40, TD-83 (NUL character gives 500 in every text field, accepted code, approval requested), TD-84 (a flaky accepted test, approval requested), TD-85. Full verification every step exit 0: backend unit 1230, end-to-end 1218, Python 1124, lint baseline 11, schema diff empty, gitleaks clean. Record: [M2.3-STAGE-E](M2.3-STAGE-E.md), including the acceptance request. No status change, commit, push or deploy. Fingerprint `d71c79aec8dec79002f24561c1ad021d33537c6129096cd34ae3a806b56256ad`.

### Task — M2.3 acceptance (2026-12-07, owner decisions on TD-83, TD-84 and HDF-029)
- **Done:** one global NUL refusal (TD-83), a deterministic cursor test (TD-84), explicit duration and dimensionless declarations with unit registry version 2 (HDF-029 clarification); **M2.3 and ADR-065 Accepted**; TD-11 resolved; nine requirements AC. **HDF-029 held; HDF-017 and HDF-003 not moved** (my Stage E recommendation was wrong about partial dates). Record: [OWNER-DECISION-M2.3](OWNER-DECISION-M2.3.md). Full verification every step exit 0: unit 1257, end-to-end 1226, Python 1124. No commit, push, merge or deploy. Fingerprint `a6509b81c1562ff02f4631de00978367d66cb7d9676acdc075a799cf12bc8a98`.


### Task — M2.8 plan drafted (2026-12-07, owner: "Plan a small follow-up milestone for HDF-029 partial dates before M10.1")
- [M2.8-PLAN](M2.8-PLAN.md) is a **draft awaiting approval** (decisions D1 to D10). No code, migration, tracker row, requirement or ADR changed.

### Task — M2.8 approved (2026-12-07)
- Owner approved D1 to D5 and D7 to D10 and amended D6. Plan frozen (SHA-256 `682359b44294de5b3b6e597688c5830d9d5ebc71844d052f86c9569939563370`); M2.8 added to the tracker and wave plan; HDF-029, HDF-017, HDF-003 moved to it; M10.1 now depends on it; P0 exception extended (synthetic data only). Stage A started.

### Task — M2.8 Stage A (2026-12-07)
- **Delivered:** the date registry with conformance tests over every date column of every health record, generalised partial-date field names (no behaviour change), the consumer inventory and baseline latency. No schema change. Record: [M2.8-STAGE-A](M2.8-STAGE-A.md). Unit 1265, end-to-end 1226, all steps exit 0. **Waiting at the review gate.** No commit, push or deploy. Fingerprint `1e88f0c3cc963227550a1151e1bccd8cb8ce0c9b163ad8919a576d1c3c0dd439`.

### Task — M2.8 Stage B (2026-12-07, owner: "Approve, start Stage B")
- **Delivered:** migration `20261207130000_partial_dates_records` with rollback, partial dates on medications, laboratory results and documents (D6 readings, certain-only rules, timeline periods). Record: [M2.8-STAGE-B](M2.8-STAGE-B.md). Unit 1276, end-to-end 1244, all steps exit 0. Two accepted tests updated for the revision field list (disclosed). No status change, commit, push or deploy; Stage C not started. Fingerprint `fea47678320f88385e81b06d46421872cb2a0f4e4f8ee18e613c850af00b2c5d`.

### Task — M2.8 Stage C (2026-12-07, owner: "Yes, start Stage C")
- **Delivered:** migration `20261207140000_partial_dates_symptoms_reactions` with rollback, partial dates on symptoms and medication reactions (a start always stated), list ordering over mixed precisions, timeline. Record: [M2.8-STAGE-C](M2.8-STAGE-C.md). Unit 1280, end-to-end 1269, all steps exit 0. No status change, commit, push or deploy; Stage D not started. Fingerprint `27046f569325fd065e941985e599b9e2f109e1d209efff5fb4d0be5efa6844e5`.

### Task — M2.8 Stage D (2026-12-07, owner: "Yes, start Stage D")
- **Delivered:** migration `20261207150000_partial_dates_measurements` with rollback, partial dates on measurements and blood pressure (tightened pair rule), list order and cursor paging over mixed precisions with indexes, range filters, timeline. Record: [M2.8-STAGE-D](M2.8-STAGE-D.md). Unit 1280, end-to-end 1283, all steps exit 0 (one lint warning of mine fixed afterwards). No status change, commit, push or deploy; Stage E not started. Fingerprint `6deb8cb8a73ece0f34e84472ce3853c3e0837fc04e101ecd21c0e52c0aa45ae1`.

### Task — M2.8 Stage E (2026-12-07, owner: "Yes, start Stage E")
- **Delivered:** independent probe (297 hostile dates, order and ranges equal an independent model, no differences), mutation run (65 then 74 of 84, 10 equivalent), migrations on 600 000 rows in 5.6 s, ADR-066 (Proposed), R-41, TD-86 to TD-88, acceptance request with an open reading of HDF-017. Record: [M2.8-STAGE-E](M2.8-STAGE-E.md). Unit 1280, end-to-end 1287, all steps exit 0. No status change, commit, push or deploy. Fingerprint `4db927a30684970e0224c0ae77663aa84d61bd6b8679c71dffe77bf2e7e5dbc2`.

### Task — M2.8 acceptance (2026-12-07, owner: "Yes, accept M2.8")
- **M2.8 and ADR-066 Accepted; HDF-029 AC** with recorded exclusions; M10.1 unblocked. HDF-017, HDF-003 and TD-86 not decided and left open. Record: [OWNER-DECISION-M2.8](OWNER-DECISION-M2.8.md). Records only; code unchanged since the stage E verification. No commit, push, merge or deploy.


### Task — M10.1 plan drafted (2026-12-07, owner: "lets go to next milestone for w2")
- [M10.1-PLAN](M10.1-PLAN.md) is a **draft awaiting approval** (decisions D1 to D10). Commit work parked by the owner. No code, tracker row, requirement or ADR changed.

### Task — M10.1 approval and Stage A (2026-12-07, owner: "Approve, start Stage A")
- Plan frozen (D1 to D10); splits recorded (18 derived requirements); R-42. **Stage A:** `WELLBEING` scope with default-deny, proposed lists (not served), scales, privacy rules, health-record checklist test. Record: [M10.1-STAGE-A](M10.1-STAGE-A.md). Unit 1292, end-to-end 1287, all steps exit 0. **Waiting at the review gate.** No commit, push or deploy. Fingerprint `7d941a6034297f56a0a6c5866714ff09afbe78433b8cab7c13d55b0933022f5f`.


### Task — M10.1 Stage A gate (2026-12-07, owner: "Approve G1–G5, start B")
- Gate G1 to G5 approved ([M10.1-STAGE-A](M10.1-STAGE-A.md) section 7). Stage B (sleep and activity) started.

### Task — M10.1 Stage B: sleep and activity (2026-12-07)
- Tables, API with quick write, sharing under `LIFESTYLE`, timeline, approved lists served. Record: [M10.1-STAGE-B](M10.1-STAGE-B.md) (includes the choices the plan did not spell out). Unit 1293, end-to-end 1312. TD-89 (test timing race) recorded. **Stopped before Stage C.** No commit, push or deploy. Fingerprint `b391c6bb7f3238ec77a03e2ecbb627a350dca157d544802520b1e9b8fb537ef2`.

### Task — M10.1 Stage C: food and drinks (2026-12-07, owner: "Yes, start Stage C")
- Tables, API with quick write, `LIFESTYLE` sharing, timeline. Record: [M10.1-STAGE-C](M10.1-STAGE-C.md) (includes the choices the plan did not spell out). Unit 1293, end-to-end 1328. **Stopped before Stage D.** No commit, push or deploy. Fingerprint `af411653921a73733d61e55de0213e6ff228092dfb4c70f9da4215a6a83281fe`.

### Task — M10.1 Stage D: check-ins, journal, pain (2026-12-07, owner: "Yes, start Stage D")
- Check-ins (`WELLBEING`), private journal (never shared, not a finding input), pain on symptoms, timeline. Record: [M10.1-STAGE-D](M10.1-STAGE-D.md) (choices the plan did not spell out, and the limits of "private"). Unit 1294, end-to-end 1347, all steps exit 0. **Stopped before Stage E.** R-42 still open. No commit, push or deploy. Fingerprint `68bc432dfb8913cecae478341f82f0d1a6e25c61ea2dcd9777b7f4b5acbf2789`.

### Task — M10.1 Stage E: checks and acceptance request (2026-12-07, owner: "Yes, start Stage E")
- Probe, mutation (102 of 108; 6 equivalent), measurements; fixed an invented-precision defect in the new time fields. **R-43** (rejected writes log health content; older code, not changed), TD-90 to TD-92 recorded; ADR-067 Proposed. Record: [M10.1-STAGE-E](M10.1-STAGE-E.md). Unit 1296, end-to-end 1384, all steps exit 0. **Awaiting the owner's acceptance.** No commit, push or deploy. Fingerprint `5352afa27d579b698902c5cc5b0c7ba47eada6e3fe065527fc6536bc647d5407`.

### Task — M10.1 acceptance (2026-12-07, owner: "Accept, then fix R-43")
- **M10.1 and ADR-067 Accepted; 13 requirements AC.** Record: [OWNER-DECISION-M10.1](OWNER-DECISION-M10.1.md). R-43 fix authorised and started.

### Task — R-43 fix (2026-12-07, owner: "Accept, then fix R-43")
- Database errors are described from an allow-list in logs and masked for error monitoring. Record: [R-43-FIX](R-43-FIX.md). Unit 1301, end-to-end 1399. R-43 awaits the owner's confirmation to close; TD-93 recorded. No commit, push or deploy. Fingerprint `14f8fce5076f9d5189f2206bb377cec7c8c8da70e82df616a1446fd57d47a813`.

### Task — R-43 closed; M7.4 plan drafted (2026-12-07, owner: "Yes, do both")
- **R-43 closed** by the owner; TD-93 stays open.
- [M7.4-PLAN](M7.4-PLAN.md) is a **draft awaiting approval** (decisions D1 to D10; D2 is the open decision DD-013). No code, tracker row, requirement or ADR changed.

### Task — M7.4 approval and Stage A start (2026-12-07, owner: "Approve D1–D10")
- Plan frozen (SHA-256 `db446190fb9affefa21ba42350e0601053b49c89730a72321f87220ee3bfc09b`); REP-011 split into REP-046 and REP-047; DD-013 product decision recorded; synthetic-data exception extended to M7.4.

### Task — M7.4 Stage A (2026-12-07)
- Cycle-day calculation (pure, not wired) and observation inventory. Record: [M7.4-STAGE-A](M7.4-STAGE-A.md): one addition to confirm (`AFTER_TODAY`) and a **proposed plan amendment** (daily bleeding in its own table). TD-94 recorded. Unit 1311, end-to-end 1399. **Stopped before Stage B.** No commit, push or deploy. Fingerprint `454cc5e9ea9b9ae033f14e7932ab9624308efa118ef76ca0b3823b40137e6967`.

### Task — M7.4 Stage B: calendar entries and cycle day (2026-12-07, owner: "Yes, start Stage B")
- The answer was recorded as also approving the Stage A amendment (own table for daily bleeding) and `AFTER_TODAY`. Symptoms, pain and check-ins in the calendar with cycle day. Record: [M7.4-STAGE-B](M7.4-STAGE-B.md). Unit 1311, end-to-end 1407. **Stopped before Stage C.** No commit, push or deploy. Fingerprint `67b9b77df722b41be1ffdec75115c6948c345c76720709c5e2ea8139e7f2845f`.

### Task — M7.4 Stage C: daily bleeding (2026-12-07, owner: "Yes, start Stage C")
- Own table and API, calendar and timeline, no analysis reads it. Record: [M7.4-STAGE-C](M7.4-STAGE-C.md). Unit 1312, end-to-end 1419. **Stopped before Stage D.** No commit, push or deploy. Fingerprint `c3e453385fa61750e9a9bcdcb607a23e58492be1fa973bb79ff031cc8c9b2f62`.

### Task — M7.4 Stage D: checks and acceptance request (2026-12-07, owner: "Yes, start Stage D")
- Probe found and the stage fixed a future-dated period completing the current cycle; mutation 60 of 64 (4 cannot change behaviour); year calendar 186 ms within the 250 ms budget; ADR-068 Proposed; TD-95, TD-96. Record: [M7.4-STAGE-D](M7.4-STAGE-D.md). Unit 1315, end-to-end 1427. **Awaiting the owner's acceptance.** No commit, push or deploy. Fingerprint `c9656f4683a4ebd8008c549bde7f887ac4f81bc714daafc54b2fbfc832d91499`.

### Task — M7.4 acceptance (2026-12-07, owner: "Accept M7.4")
- **M7.4 and ADR-068 Accepted; REP-005, 009, 010, 012, 046 AC.** Record: [OWNER-DECISION-M7.4](OWNER-DECISION-M7.4.md). Records only; code unchanged since the stage D verification. No commit, push, merge or deploy.

### Task — M2.5 plan drafted (2026-12-07, owner: "Yes, draft it")
- [M2.5-PLAN](M2.5-PLAN.md) is a **draft awaiting approval** (decisions D1 to D10). Current timeline measured: 15 ms at 5 000 entries, 44 ms at 40 000, 146 ms at 160 000. No code, tracker row, requirement or ADR changed.

### Task — M2.5 approval and Stage A start (2026-12-07, owner: "Approve D1–D10")
- Plan frozen (SHA-256 `8ac6f6f91d7224fad5291529f10d80a2eadc1a8f88b9911fd55188eb5cc25544`); IDN-017 split into IDN-101 and IDN-102; HDF-027 moved to M4.4; synthetic-data exception extended to M2.5.

### Task — M2.5 Stage A: timeline filters (2026-12-07)
- Condition, symptom and domain filters; history address. Record: [M2.5-STAGE-A](M2.5-STAGE-A.md). Unit 1315, end-to-end 1433. **Stopped before Stage B.** No commit, push or deploy. Fingerprint `c610c25e41c900e85edd846e089b4386e74905fc613a6bbf82a6865a082f54e6`.

### Task — Build order by wave (2026-12-07, owner: "plan it properly ... w0-w10 in order")
- [BUILD-ORDER-W0-W10](../roadmap/BUILD-ORDER-W0-W10.md): a generated reading view of the approved plan, tracker and decisions. It changes no order, status or decision. M2.5 Stage B then started.

### Task — M2.5 Stage B: milestones, contraception, allergies (2026-12-07)
- Derived timeline branches; coverage test over every health table. Record: [M2.5-STAGE-B](M2.5-STAGE-B.md). Unit 1319, end-to-end 1438. **Stopped before Stage C.** No commit, push or deploy. Fingerprint `f3bc78925a06b587cfc5c42add5d2329cd85835912759e05da429e3a45a3c72c`.

### Task — M2.5 Stage C: interactions and documents (2026-12-07, owner: "Yes, start Stage C")
- Clinician and facility on interactions; documents linked to them; sharing keeps the link private. Record: [M2.5-STAGE-C](M2.5-STAGE-C.md). Unit 1319, end-to-end 1445. **Stopped before Stage D.** No commit, push or deploy. Fingerprint `ecb747177fc0c0f76cf847d9f75eefc9034ba3c2e37e59efc36135fa2b728135`.

### Task — M2.5 Stage D: faster timeline (2026-12-07, owner: "Yes, start Stage D")
- Per-source cut and twelve indexes; identical to the old query on seeded random histories; first page 141 ms to 20 ms at 160 000 entries. Record: [M2.5-STAGE-D](M2.5-STAGE-D.md). Unit 1319, end-to-end 1450. **Stopped before Stage E.** No commit, push or deploy. Fingerprint `e94a477c4c1dfeded6ca8e93ba57e76cc16ff6379337385351de6f82a5ab2bc3`.

### Task — M7.1 acceptance (2026-12-07, owner: "mark m7.1 in w2 as accepted")
- **M7.1 and ADR-061 Accepted; TD-22 closed.** No requirement moved. Record: [OWNER-DECISION-M7.1](OWNER-DECISION-M7.1.md). Records only.

### Task — Acceptances: M7.1 requirements, M3.3, M1.6 (2026-12-07)
- M3.3 and M1.6 Accepted with ADR-058 and ADR-056 and their tested requirements; M7.1's ten tested requirements AC. Records: [M3.3](OWNER-DECISION-M3.3.md), [M1.6](OWNER-DECISION-M1.6.md), [M7.1](OWNER-DECISION-M7.1.md). TD-97 recorded (unlisted M3.3 finding). **W0 not marked closed:** the dependent-ownership design checkpoint is not done. M1.5 tracker row left as it is. Records only.

### Task — W0 dependents design scheduled (2026-12-07, owner: "Yes, after M2.5")
- The dependent-ownership design is written **after M2.5**, before M2.7. Once the owner approves it: W0 is marked closed and the stale M1.5 tracker row is corrected. Neither is changed yet.

### Task — M2.5 Stage E: checks and acceptance request (2026-12-07, owner: "Yes, start Stage E")
- Probe found no defect; mutation 46 of 48 (2 cannot change behaviour); ADR-069 Proposed. Record: [M2.5-STAGE-E](M2.5-STAGE-E.md). Unit 1319, end-to-end 1453. **Awaiting the owner's acceptance.** No commit, push or deploy. Fingerprint `10937d1eac79935e435b250c6f77d85eaca5931c7caf1ac67bb4f0295200d02c`.

### Task — M2.5 acceptance (2026-12-07, owner: "Accept M2.5")
- **M2.5 and ADR-069 Accepted; 13 requirements AC; TD-92 closed.** Record: [OWNER-DECISION-M2.5](OWNER-DECISION-M2.5.md). Records only. Next, as agreed: the dependents design (W0 checkpoint).

### Task — Dependents design drafted (2026-12-07, owner: "Yes, after M2.5")
- [DEPENDENTS-DESIGN](DEPENDENTS-DESIGN.md) is a **draft awaiting approval** (G1 to G6). W0 not yet marked closed; M1.5 tracker row unchanged. No code.

### Task — Dependents design approved; W0 closed (2026-12-07, owner: "Approve G1–G6")
- ADR-070 Accepted; **W0 closed**; M1.5 tracker row corrected to Accepted. Obligations noted for M2.7, M9.1, M13.2. Records only.

### Task — M2.4 plan drafted (2026-12-08, owner: "Yes, draft it")
- [M2.4-PLAN](M2.4-PLAN.md) is a **draft awaiting approval** (D1 to D10). No code, tracker, requirement or ADR change.

### Task — M2.4 plan revised (2026-12-08, owner: D1, D3, D4, D5, D7, D9, D10 approved; revise D2 and D6)
- [M2.4-PLAN](M2.4-PLAN.md) revised: stricter detection rules, "same thing" for four types, deferred types, proposed requirement mapping. **Still a draft** (D2, D6, D8, D11 and the mapping open). No code, tracker, requirement or ADR change.

### Task — M2.4 plan: "discard the import" clarified (2026-12-08, owner: D2, D6, D8, D11 and mapping approved in principle)
- [M2.4-PLAN](M2.4-PLAN.md) 3.3.1 and gate 10 added. **Final draft awaiting the freeze.** No code, tracker, requirement or ADR change.

### Task — M2.4 plan approved and frozen (2026-12-08, owner: "Approve and freeze")
- Requirement mapping applied (ADR-032): HDF-053 to HDF-059 and HDF-067 to HDF-069 added (PL); HDF-052 parent, M16.1; INP-090 to M16.1; HDF-050 and HDF-051 acceptance criteria revised. No code; tracker and ADRs unchanged; Stage A not started.

### Task — M2.4 Stage A: snapshot, rules, candidate list (2026-12-08, owner: "Yes, start Stage A")
- [M2.4-STAGE-A](M2.4-STAGE-A.md): `GET /health/duplicates` (read only), gate 1 snapshot, coverage test; unit 1328, e2e 1536. Findings and proposed amendments A1, A2 recorded there. No migration; tracker, requirement and ADR statuses unchanged; nothing committed.

### Task — M2.4 Stage B: keep both, undo, audit (2026-12-08, owner: "Approve, start Stage B")
- Amendments A1 and A2 recorded (plan 3.5, 4.2; HDF-069 text extended; no status change). [M2.4-STAGE-B](M2.4-STAGE-B.md): decision log (migration `20261208100000_duplicate_decisions`, test databases only), three routes; unit 1328, e2e 1558. Nothing committed.

### Task — M2.4 Stage C: same thing, discard the import, restore (2026-12-08, owner: "Yes, start Stage C")
- [M2.4-STAGE-C](M2.4-STAGE-C.md): migration `20261208110000_duplicate_set_aside` (test databases only), readers exclude set-aside records, reader guard; unit 1330, e2e 1602. Found in accepted work and **not changed**: TD-98 (first correction of a legacy record leaves findings current). Tracker, requirement and ADR statuses unchanged; nothing committed.

### Task — TD-98 fixed (2026-12-08, owner: "Yes, fix TD-98")
- [TD-98-FIX](TD-98-FIX.md): migration `20261208120000_baseline_revision_stale` (test databases only). Not part of M2.4.

### Task — M2.4 Stages D and E (2026-12-08, owner: "Yes, go ahead")
- [M2.4-STAGE-D-E](M2.4-STAGE-D-E.md): imported period end to end, speed (one code change, no index), mutation checks and probes; ADR-071 Proposed. **Awaiting the owner's acceptance.** Tracker and requirement statuses unchanged; nothing committed.

### Task — M2.4 acceptance (2026-12-08, owner: "Accept M2.4 and close TD-98")
- **M2.4 and ADR-071 Accepted; HDF-050 and HDF-053 AC; TD-98 closed.** Record: [OWNER-DECISION-M2.4](OWNER-DECISION-M2.4.md). Records only.

### Task — M2.7 plan revised (2026-12-08, owner: "Yes, draft it")
- [M2.7-PLAN](M2.7-PLAN.md) (first drafted 2026-12-06) revised; **still a draft** awaiting D1 to D24. No code; no status change.

### Task — M2.7 plan approved and frozen (2026-12-08, owner: "Approve D1–D24")
- [M2.7-PLAN](M2.7-PLAN.md) frozen, SHA-256 `37685583b81f31cec0a9073502bacbf5e2cfa316cae0d5e186587b4ce3d68444`. DD-050 and DD-055 to DD-057 decided; ADR-059 and ADR-060 Proposed. Splits applied (ADR-032): DAT-041 to DAT-044, HDF-070, HDF-071, NFR-008, NFR-009, IDN-103 to IDN-106, SEC-071, SEC-072. P0 exception extended to M2.7, synthetic data only. No code; M2.7 stays Planned; Stage A not started.

### Task — M2.7 Stage A: registry, inventory, foundation migration (2026-12-08, owner: "Yes, start Stage A")
- [M2.7-STAGE-A](M2.7-STAGE-A.md): migration `20261208130000_data_rights_foundation` (test databases only); audit subject and consent decider; data inventory. Unit 1339, e2e 1628. TD-99 opened. M2.7 stays Planned; nothing committed.

### Task — M2.7 Stage B: her export (2026-12-08, owner: "Yes, start Stage B")
- [M2.7-STAGE-B](M2.7-STAGE-B.md): export routes and job, `yazl` added (owner-approved). Unit 1341, e2e 1652. **Incident:** a query of mine crashed the shared database server (test and development databases); recovered at once; R-44 opened. **Review gate 1: awaiting the owner.** Nothing committed; M2.7 stays Planned.

### Task — M2.7 review gate 1 approved; Stage C: deactivation and reactivation (2026-12-08, owner: "Approve, start Stage C")
- Export approved with the three departures. [M2.7-STAGE-C](M2.7-STAGE-C.md): migration `20261208140000_account_reactivation` (test databases only). Unit 1341, e2e 1666. M9.1 obligation recorded (no share acceptance while the owner is deactivated). M2.7 stays Planned; nothing committed.

### Task — M2.7 Stage D: deletion and closure (2026-12-08, owner: "Yes, start Stage D")
- [M2.7-STAGE-D](M2.7-STAGE-D.md): migration `20261208150000_account_erasure` (test database only); scheduled erasure, document deletion, withdrawn-permission rule. Access control no longer records the id of a non-existent account. Unit 1342, e2e 1690. **Review gate 2: awaiting the owner.** M2.7 stays Planned; nothing committed.

### Task — M2.7 review gate 2 approved (2026-12-08, owner: "Approved all!")
- Deletion approved with the four points of [M2.7-STAGE-D](M2.7-STAGE-D.md). Next: retention periods proposed for the owner's edit (D12) before Stage E. Records only.

### Task — M2.7 retention periods proposed (2026-12-08)
- [M2.7-RETENTION-PROPOSAL](M2.7-RETENTION-PROPOSAL.md): R1 to R20, **awaiting the owner** (D12). Not legally reviewed.

### Task — M2.7 Stage E: retention, legal holds, operator view (2026-12-08, owner: "Approve, start Stage E")
- Retention periods approved as placeholders, not legally reviewed. [M2.7-STAGE-E](M2.7-STAGE-E.md): hourly purge, legal holds, operator routes; no migration. Fixed before finishing: purges of internal messages ignored legal holds. Unit 1346, e2e 1706. Next is Stage F, **awaiting the owner**. M2.7 stays Planned; nothing committed.

### Task — M2.7 Stage F: milestone audit and acceptance request (2026-12-08, owner: "Yes, start Stage F")
- [M2.7-STAGE-F](M2.7-STAGE-F.md): fixed a deletion pass that held or failing accounts could starve, the same shape in reminders and the export-file purge, and a missing `Idempotency-Key` on deletion. R-45, TD-100 to TD-103 added; ADR-059 and ADR-060 stay Proposed. Unit 1346, e2e 1711. **Acceptance of M2.7 awaiting the owner**; nothing committed.

### Task — M2.7 accepted (2026-12-08, owner: "Accept M2.7 as recommended")
- [OWNER-DECISION-M2.7](OWNER-DECISION-M2.7.md): M2.7, ADR-059, ADR-060 and 20 requirements accepted; 9 stay open. No debt or risk closed. Records only; nothing committed.

### Task — M3.2 plan drafted (2026-12-08, owner: "Yes, draft it")
- [M3.2-PLAN](M3.2-PLAN.md): content review workflow, D1 to D16, **draft, awaiting the owner**. Records only; M3.2 stays Planned.

### Task — M3.2 plan approved (2026-12-08, owner: "Approve D1–D16")
- [M3.2-PLAN](M3.2-PLAN.md) frozen, SHA-256 `db4f8e5d674c636328958b8ef692ceafa3eb514a7d96e00f9fa57721cdaf011a`. GOV-023 split (GOV-036, GOV-037). Stage A **awaiting the owner**. Records only; nothing built or committed.

### Task — M3.2 Stage A: review workflow (2026-12-08, owner: "Yes, start Stage A")
- [M3.2-STAGE-A](M3.2-STAGE-A.md): migration `20261208160000_content_review_workflow` (test databases only); submit, approve, request changes, comments. Unit 1346, e2e 1738. Stage B **awaiting the owner**. M3.2 stays Planned; nothing committed.

### Task — M3.2 Stage B: publication (2026-12-08, owner: "Yes, start Stage B")
- [M3.2-STAGE-B](M3.2-STAGE-B.md): publish (off by default), retire, flags, rule citations; migration `20261208170000_content_publication` (test databases only). Unit 1352, e2e 1750. **Review gate: awaiting the owner** (G1 to G4). M3.2 stays Planned; nothing committed.

### Task — M3.2 Stage B gate approved (2026-12-08, owner: "I approve G1, G2, G3 and G4 as recommended")
- G1 and G3 provisional (R-46); ADR-072 Proposed. Stage C started: patient read API, **access not enabled**. Nothing committed.

### Task — M3.2 Stage C: patient read, switched off (2026-12-08)
- [M3.2-STAGE-C](M3.2-STAGE-C.md): G1 and G2 applied (migration `20261208180000_content_publication_order`, test databases only); `GET /content` off unless `FEMME_CONTENT_SERVING=enabled`. Unit 1352, e2e 1763. M3.1 language-length defect reported, not changed. **Review gate: awaiting the owner**; nothing committed.

### Task — M3.2 Stage C approved; language-length fix (2026-12-08, owner: "Yes, approve and start")
- Separate small change to accepted M3.1 code: the content-language field is limited to its 8-character column, so longer codes get `400` instead of `500`; e2e `governance`. Stage D started. Nothing committed.

### Task — M3.2 Stage D: reports, reminders, governance review, paging (2026-12-08)
- [M3.2-STAGE-D](M3.2-STAGE-D.md): migration `20261208190000_governance_reminders` (test databases only). Unit 1354, e2e 1774. Stage E **awaiting the owner**. M3.2 stays Planned; nothing committed.

### Task — M3.2 Stage E: audit and acceptance request (2026-12-08, owner: "Yes, start Stage E")
- [M3.2-STAGE-E](M3.2-STAGE-E.md): fixed publication of content citing a retired rule, a `500` on a publish race, and impossible dates in M3.2; TD-104, TD-105 added. Unit 1354, e2e 1777. **Acceptance of M3.2 awaiting the owner**; nothing committed.

### Task — M3.2 accepted (2026-12-08, owner: "Accept M3.2")
- [OWNER-DECISION-M3.2](OWNER-DECISION-M3.2.md): M3.2, ADR-072 and 7 requirements accepted; GOV-042 stays open. No debt or risk closed. Records only; nothing committed.

### Task — S3 plan drafted (2026-12-08, owner: "Yes, draft it")
- [S3-OFFLINE-SYNC-PLAN](S3-OFFLINE-SYNC-PLAN.md): server half of offline sync, D1 to D10, **draft, awaiting the owner**. Records only.

### Task — M2.9 (S3) plan approved (2026-12-08, owner: "Approve D1–D10")
- [S3-OFFLINE-SYNC-PLAN](S3-OFFLINE-SYNC-PLAN.md) frozen, SHA-256 `03c51c1ae2d2ae7b468d4e7bd48a95da9a6d72d447788e38337626888456b5d0`; milestone M2.9 added, PLT-017 to PLT-019 split off, retention R8 amended for offline operations. Stage A **awaiting the owner**. Records only.

### Task — M2.9 Stage A: offline creates (2026-12-08, owner: "Yes, start Stage A")
- [M2.9-STAGE-A](M2.9-STAGE-A.md): migration `20261208210000_offline_operations` (test databases only). Unit 1354, e2e 1808. Stage B **awaiting the owner**. M2.9 stays Planned; nothing committed.

### Task — M2.9 Stage B: offline updates and deletes (2026-12-08, owner: "Yes, start Stage B")
- [M2.9-STAGE-B](M2.9-STAGE-B.md): no migration. Unit 1355, e2e 1841. **Review gate: awaiting the owner.** M2.9 stays Planned; nothing committed.

### Task — M2.9 Stage C: audit and acceptance request (2026-12-08, owner: "Yes, start Stage C")
- [M2.9-STAGE-C](M2.9-STAGE-C.md): API documentation and a mixed-queue test; ADR-073 Proposed, TD-106. Unit 1355, e2e 1842. **Acceptance of M2.9 awaiting the owner**; nothing committed.

### Task — M2.9 accepted (2026-12-08, owner: "Accept M2.9")
- [OWNER-DECISION-M2.9](OWNER-DECISION-M2.9.md): M2.9, ADR-073, PLT-017 to PLT-019 accepted. Every item of wave W1 is accepted. Records only; nothing committed.

### Task — Commit of all uncommitted work (2026-12-08, owner: "ok commit everything,then we can move ahead")
- Three commits on `feat/m0.4-m2.2-foundation` after `1712c86`: intelligence and contracts; backend with infrastructure and API documents; documents, including `CLAUDE.md` (untracked until now). Together they hold M2.3 to M2.5, M2.7 to M2.9, M3.2, M3.3, M7.1 to M7.4 and M10.1, all Accepted. The final tree is the one fully verified (fingerprint `164f1d6182b09280863f6688bbc6f81777fd9787addfc48e6583204debea6fe6`: unit 1355, end-to-end 1842, Python 1124); the first two commits were **not** verified on their own. Not pushed: there is no remote.

### Task — M8.1 plan drafted (2026-12-08, owner: "Yes, draft it")
- [M8.1-PLAN](M8.1-PLAN.md): notification infrastructure, D1 to D12, **draft, awaiting the owner**. Records only; M8.1 stays Planned.

### Task — M8.1 plan approved (2026-12-08, owner: "Approve D1-D12")
- [M8.1-PLAN](M8.1-PLAN.md) frozen, SHA-256 `9d815d962285c5765154c679f72cdeb014f8b6fc5cb1d1d86ec44b6815062497`; NOT-001 and NOT-013 split. Stage A **awaiting the owner**. Records only; not committed.

### Task — M8.1 Stage A: planning, settings, history (2026-12-08, owner: "Approved Stage A")
- [M8.1-STAGE-A](M8.1-STAGE-A.md): migration `20261208220000_notifications` (test databases only); nothing sent. Unit 1360, e2e 1856; TD-107. Open question: email default. Stage B **awaiting the owner**. M8.1 stays Planned; not committed.

### Task — M8.1 Stage B: sending; email off by default (2026-12-08, owner: "Yes, off and start B")
- [M8.1-STAGE-B](M8.1-STAGE-B.md): dispatcher, templates (proposed), retries; email default changed for reminders and insights. Unit 1363, e2e 1865. **Review gate: awaiting the owner.** M8.1 stays Planned; not committed.

### Task — M8.1 Stage C: new-device and staff-access notices, security history (2026-12-08, owner: "Yes, start Stage C")
- [M8.1-STAGE-C](M8.1-STAGE-C.md): migration `20261208230000_known_devices` (test databases only). Unit 1363, e2e 1872. Stage D **awaiting the owner**. M8.1 stays Planned; not committed.

### Task — M8.1 Stage D: audit and acceptance request (2026-12-08, owner: "Yes, start Stage D")
- [M8.1-STAGE-D](M8.1-STAGE-D.md): security notices no longer wait behind a backlog; R-47; ADR-074 Proposed. Unit 1363, e2e 1873. **Acceptance of M8.1 awaiting the owner**; not committed.

### Task — M8.1: new-device email cap (2026-12-08, owner: "Yes, build cap")
- At most 3 new-device emails per rolling 24 hours; all notices kept in-app (amends D8). Unit 1363, e2e 1875. **Acceptance of M8.1 awaiting the owner**; not committed.

### Task — M8.1 accepted (2026-12-08, owner: "Accept M8.1")
- [OWNER-DECISION-M8.1](OWNER-DECISION-M8.1.md): M8.1, ADR-074 and 12 requirements accepted. No risk or debt closed. Records only; not committed.

### Task — Commit of the M8.1 work (2026-12-08, owner: "yeah commit everything")
- Two commits on `feat/m0.4-m2.2-foundation` after `6af6ae0`: the backend with its migrations, tests and API documents; then the documents. The final code is the one fully verified (fingerprint `5ac4f512a8077afcea75f29e9a05b427190fc32db0e88ff91f5e35250dce975e`: unit 1363, end-to-end 1875, Python 1124). Not pushed: there is no remote.

### Task — M5.1 plan drafted (2026-12-08, owner: "Yes,draft plan")
- [M5.1-PLAN](M5.1-PLAN.md): encrypted document storage and malware scanning, D1 to D12, **draft, awaiting the owner**. Records only; M5.1 stays Planned; not committed.

### Task — M5.1 plan approved (2026-12-08, owner: "Approve D1-D12")
- [M5.1-PLAN](M5.1-PLAN.md) frozen, SHA-256 `9e6da3c2eb7cdc5c538a9eb4dd1cdc8c43ebbb00c7b6f8d03aa737fc69bea25f`; DOC-004 split into DOC-065 and DOC-066; ADR-013 and DD-048 decided, ADR-075 Proposed. Stage A **awaiting the owner**. Records only; not committed.

### Task — M5.1 Stage A: encrypted file format and keys (2026-12-08, owner: "Yes, start Stage A")
- [M5.1-STAGE-A](M5.1-STAGE-A.md): format, key provider, tamper tests; nothing wired in. Unit 1412, e2e 1875, Python 1124. Stage B **awaiting the owner**. Not committed.

### Task — M5.1 Stage B: documents and exports stored encrypted (2026-12-08, owner: "Yes, start Stage B")
- [M5.1-STAGE-B](M5.1-STAGE-B.md): encryption wired in, `storage:admin` commands. Unit 1424, e2e 1884, Python 1124. TD-108 recorded; the local Redis was restored after my compose command changed its password. Stage C **awaiting the owner**. Not committed.

### Task — M5.1 Stage C: malware scanning of uploads (2026-12-08, owner: "Yes, start Stage C")
- [M5.1-STAGE-C](M5.1-STAGE-C.md): ClamAV scanning, refusals, compose service. Unit 1444, Python 1124 pass; e2e 1888 passed before one small move of an audit record, then the affected files only. Stage D **awaiting the owner**. Not committed.

### Task — M5.1 Stage D: audit and acceptance request (2026-12-08, owner: "Yes, start Stage D")
- [M5.1-STAGE-D](M5.1-STAGE-D.md), [KEY-MANAGEMENT](KEY-MANAGEMENT.md): no defect found in the M5.1 work; TD-109, TD-110 recorded. Unit 1444, e2e 1908, Python 1124. Acceptance **awaiting the owner**; no status changed. Not committed.

### Task — M5.1 fixes, D7 amendment and acceptance (2026-12-08, owner: "fix the things/problems with u reported and also fix d7 and then accept and close m5.1")
- [OWNER-DECISION-M5.1](OWNER-DECISION-M5.1.md): M5.1 Accepted; 3 requirements AC, 7 moved to M6.5; R-06, TD-108 to TD-110 closed; R-48, R-49, TD-111 recorded. Unit 1449, e2e 1913, Python 1124. Not committed.

### Task — Commit of the M5.1 work (2026-12-08, owner: "yes,commit ,lets go next")
- Two commits on `feat/m0.4-m2.2-foundation` after `1de0bfa`: `687eaae` (code), `b102f83` (documents). Not pushed (no remote).

### Task — M5.2 plan drafted (2026-12-08, same message)
- [M5.2-PLAN](M5.2-PLAN.md): document intake and classification, D1 to D13, **draft, awaiting the owner**. M5.2 stays Planned. Not committed.

### Task — M5.2 plan approved with clarifications (2026-12-08, owner: "I approve D1–D13 and the M5.2 plan, subject to these clarifications")
- [M5.2-PLAN](M5.2-PLAN.md) frozen, SHA-256 `a62724f9ac0c481f20e22bb037b0ad5c0c48d7e21aba231f085c896c0388f383`; ADR-076 Proposed; DD-023, DD-025 decided. Stage A **not started: awaiting the owner's explicit approval**. Records only; not committed.

### Task — M5.2 amendments and Stage A approval (2026-12-08, owner: "ok, whatever feels fine and strong for long term and application will be production grade, so decide it so that application goes into production grade and very stronger!!!, record whichever is stronger and start stage A")
- [M5.2-PLAN](M5.2-PLAN.md) amended A1 to A4, SHA-256 `24a80f2494cb7ef0b6b91b19dd0b99a426535f64bef0abc79f8b7c776dfe8469`. Stage A approved.

### Task — M5.2 Stage A: certificate type, type changes, identical uploads (2026-12-08)
- [M5.2-STAGE-A](M5.2-STAGE-A.md). Unit 1449, e2e 1932, Python 1124. Stage B **awaiting the owner**. Not committed.

### Task — M5.2 Stage B: tags and filtering (2026-12-08, owner: "Yes, start Stage B")
- [M5.2-STAGE-B](M5.2-STAGE-B.md). Unit 1453, e2e 1959, Python 1124. Stage C **awaiting the owner**. Not committed.

### Task — M5.2 Stages C and D (2026-12-08, owner: "Do Stages C and D into one continuous execution window")
- [M5.2-STAGE-C](M5.2-STAGE-C.md): suggested document type. Unit 1464, e2e 1968, Python 1163.
- [M5.2-STAGE-D](M5.2-STAGE-D.md): audit; deadlocks and the missing tag update fixed; R-50, TD-112 recorded. Unit 1464, e2e 1973, Python 1163. Acceptance **awaiting the owner**; no status changed. Not committed.

### Task — M5.2 accepted (2026-12-08, owner: "Accept M5.2")
- [OWNER-DECISION-M5.2](OWNER-DECISION-M5.2.md): M5.2, ADR-076, DOC-005, DOC-006, DOC-009 accepted. No risk or debt closed. Records only; not committed.

### Task — M5.3 plan drafted (2026-12-08, owner: "Yes start with m5.3")
- [M5.3-PLAN](M5.3-PLAN.md): extraction quality and evaluation, D1 to D13, **draft, awaiting the owner**. Records only; M5.3 stays Planned. M5.2 remains uncommitted (owner: "Not yet").

### Task — M8.2 plan drafted (2026-12-08, owner: "plan m8.2")
- [M8.2-PLAN](M8.2-PLAN.md): medication reminders, D1 to D13, **draft, awaiting the owner**. [M5.3-PLAN](M5.3-PLAN.md) is also still a draft. Records only; both milestones stay Planned.

### Task — M8.2 plan approved (2026-12-08, owner: "Approve D1-D13")
- [M8.2-PLAN](M8.2-PLAN.md) frozen, SHA-256 `e6c6439cf90ad31ba7a2023c93cce1f8e52eca9fd93a298583e95573abd6cedc`; ADR-078 Proposed. Stage A **awaiting the owner**. Records only; not committed.

### Task — Commit of the M5.2 work; M8.2 Stage A (2026-12-08, owner: "ok commit m5.2 work and start stage A")
- Commits `3d075f3` (code) and `20ee618` (documents, including the M5.3 draft and M8.2 plan records). Not pushed (no remote).
- [M8.2-STAGE-A](M8.2-STAGE-A.md): reminder choices and planning; nothing sent. Unit 1477, e2e 1999, Python 1163. **Review gate before Stage B awaiting the owner.** Stage A not committed.

### Task — M8.2 Stage B: reminder sending (2026-12-09, owner: "Approve, start Stage B")
- Review gate approved with the wording. [M8.2-STAGE-B](M8.2-STAGE-B.md). Unit 1480, e2e 2021, Python 1163. Stage C **awaiting the owner**. Not committed.

### Task — M8.2 Stage C: answers, missed records, history (2026-12-09, owner: "Yes, start Stage C")
- [M8.2-STAGE-C](M8.2-STAGE-C.md). Unit 1480, e2e 2037, Python 1163. An interrupted break-check run left one break in the source; found and restored before verification. Stage D **awaiting the owner**. Not committed.

### Task — M8.2 Stage D: audit and acceptance request (2026-12-09, owner: "Yes, start Stage D")
- [M8.2-STAGE-D](M8.2-STAGE-D.md): four defects found and fixed. Unit 1482, e2e 2045, Python 1163. Acceptance **awaiting the owner**; no status changed. Not committed.

### Task — M8.2 accepted (2026-12-09, owner: "Accept M8.2")
- [OWNER-DECISION-M8.2](OWNER-DECISION-M8.2.md): M8.2, ADR-078, MED-030 to MED-035, MED-053, NOT-018 and NOT-013 accepted; R-51, TD-113, TD-114 recorded. Records only; not committed.

### Task — M5.3 plan approved (2026-12-09, owner: "Approve D1-D13")
- [M5.3-PLAN](M5.3-PLAN.md) frozen, SHA-256 `c11d48f0fc1d47164974001594251b3ec9b852d219e547ed20a97fc442adb87b`; DOC-028, DOC-060, DOC-061 split; DD-024 decided in part; ADR-077 Proposed. Stage A **awaiting the owner**. Records only; not committed.

### Task — M5.3 Stage A: evaluation set and baseline (2026-12-09, owner: "Yes, start Stage A")
- [M5.3-STAGE-A](M5.3-STAGE-A.md); baseline in `intelligence/evaluation/reports/baseline-0.1.0.md`. **R-52 recorded**: the current extractor can report a reference limit as her result. Unit 1482, e2e 2045, Python 1171. Stage B **awaiting the owner**. Not committed.

### Task — M5.3 Stage B: rows, columns and units from positions (2026-12-09, owner: "I authorize Stage B")
- [M5.3-STAGE-B](M5.3-STAGE-B.md). Stage A evidence frozen (`intelligence/evaluation/EVIDENCE.json`, guard tests); R-53 added; R-52 mitigated. Pipeline 0.2.0. Stage C **awaiting the owner**. Not committed.

### Task — M5.3 Stage C: dates and confidence (2026-12-09, owner: "start stage c")
- [M5.3-STAGE-C](M5.3-STAGE-C.md). Pipeline 0.3.0; new route `POST /health/documents/:id/date-suggestions/accept`. Owner asked for real website documents: none downloaded (no open dataset; real reports are patients' data or copyrighted) and the choice is back with the owner. Stage D **awaiting the owner**. Not committed.

### Task — M5.3 Stage D: gate, hostile files, mutation checks, audit (2026-12-09, owner: "Public samples, start D")
- [M5.3-STAGE-D](M5.3-STAGE-D.md); R-54 added. **Acceptance of M5.3 requested** (DOC-022, 024, 026, 067, 069, 071, ADR-077); DOC-068/070/072 carried. Two public Commons files await the owner's go-ahead. Not committed.

### Task — M5.6 added to the roadmap (2026-12-09, owner: "Yes, add M5.6")
- New milestone M5.6; DOC-068, DOC-070, DOC-072 moved from M5.3; wave W4 updated. No code change. M5.3 acceptance still awaits the owner.

### Task — M5.3 accepted (2026-12-09, owner: "Accept M5.3")
- [OWNER-DECISION-M5.3](OWNER-DECISION-M5.3.md): M5.3 and ADR-077 Accepted; DOC-022, 024, 026, 067, 069, 071 AC. Next in W3: M5.5 (needs M5.4) and M8.3. Not committed.

### Task — M8.3 plan drafted (2026-12-09, owner: "Plan M8.3")
- [M8.3-PLAN](M8.3-PLAN.md): DRAFT with D1 to D14, **awaiting owner approval**; not frozen; nothing built. Audit found no check-in code, only M8.1 and M8.2 infrastructure and the existing `WellbeingCheckIn` record.

### Task — M8.3 plan approved and frozen (2026-12-09, owner: "Approve D1-D14")
- [M8.3-PLAN](M8.3-PLAN.md), SHA-256 `729bab645476c492da7b8a5909faaf9aa37a48d10bff8c4fb97be7401676fae7`; ADR-079 Proposed. Stage A **awaiting the owner's go-ahead**. Not committed.

### Task — M8.3 Stage A: schedules and planning (2026-12-09, owner: "Yes, start Stage A")
- [M8.3-STAGE-A](M8.3-STAGE-A.md): migration `20261209070000_check_ins`, module `check-ins`, routes `/check-in-schedules`. Unit 1506, e2e 2092. Nothing sent. **Review gate before Stage B awaiting the owner.** Not committed.

### Task — M8.3 Stage B: sending (2026-12-09, owner: "Approve, start Stage B")
- [M8.3-STAGE-B](M8.3-STAGE-B.md): migration `20261209080000_check_in_sending`; `NotificationsService.plan` gained optional `maxDelayMs`; unit 1525, e2e 2113 (full run before one registry-only fix). Stage C **awaiting the owner**. Not committed.

### Task — M8.3 Stage C: her responses (2026-12-09, owner: "Yes, start Stage C")
- [M8.3-STAGE-C](M8.3-STAGE-C.md): migration `20261209090000_check_in_answers`; routes `/check-in-occurrences`; the wellbeing record service can join a caller's transaction. Unit 1533, e2e 2131. Stage D **awaiting the owner**. Not committed.

### Task — M8.3 Stage D: follow-ups, the gate, audit (2026-12-11, owner: "Yes, start Stage D")
- [M8.3-STAGE-D](M8.3-STAGE-D.md): migration `20261211000000_check_in_follow_ups`; `notification-kinds.ts` gate. Unit 1540, e2e 2147. **Acceptance of M8.3 requested**; D15 (count protected log dates for the inactivity check) put to the owner. Not committed.

### Task — M8.3 accepted (2026-12-11, owner: "Accept, not D15")
- [OWNER-DECISION-M8.3](OWNER-DECISION-M8.3.md): M8.3 and ADR-079 Accepted; ten requirements AC; D15 declined, M7.4 and M10.1 reader limits unchanged. Not committed.

### Task — M5.5 plan drafted (2026-12-11, owner: "Plan M5.5")
- [M5.5-PLAN](M5.5-PLAN.md): headless M5.5 with S5; DRAFT with D1 to D16, **awaiting owner approval**; nothing built. Audit: no lab vocabulary (DD-022b open), list without filters or paging, no condition-link route, no document event history or correction measure.

### Task — M5.5 plan approved and frozen (2026-12-11, owner: "Approve D1-D16")
- [M5.5-PLAN](M5.5-PLAN.md), SHA-256 `ed46492b6437a81f18bd6a5f4337b1b3703fdfcbe8d98080d5b4dd3b1335f856`; ADR-080 Proposed; DD-022b decided for laboratories (LOINC). Stage A **awaiting the owner's go-ahead**. Not committed.

### Task — M5.5 Stage A: laboratory vocabulary and mapping (2026-12-11, owner: "Yes, start Stage A")
- [M5.5-STAGE-A](M5.5-STAGE-A.md): migration `20261211010000_lab_test_coding`; route `PUT /health/laboratory-results/:id/test`; TD-115 added. Unit 1572, e2e 2155. Stage B **awaiting the owner**. Not committed.

### Task — M5.5 Stage B: history, series, panels, links (2026-12-11, owner: "Yes, start Stage B")
- [M5.5-STAGE-B](M5.5-STAGE-B.md): routes `/health/laboratory-results/history`, `/series/:testCode`, `/panels`, `PUT /:id/condition`; no migration. Unit 1589, e2e 2170. Stage C **awaiting the owner**. Not committed.

### Task — M5.5 Stage C: document history, evidence, counts, summary (2026-12-11, owner: "Yes, start Stage C")
- [M5.5-STAGE-C](M5.5-STAGE-C.md): migration `20261211020000_document_events`; routes `/health/documents/:id/events`, `/staff/intelligence/extraction-corrections`, `/health/profile/me/records-summary`. Unit 1589, e2e 2179. Two owner decisions noted for acceptance. Stage D **awaiting the owner**. Not committed.

### Task — M5.5 Stage D: audit and acceptance request (2026-12-11, owner: "Yes, start Stage D")
- [M5.5-STAGE-D](M5.5-STAGE-D.md): **acceptance of M5.5 requested** (12 requirements, ADR-080), DOC-054 split proposed, two decisions. Unit 1589, e2e 2180. Not committed.

### Task — M5.5 accepted (2026-12-11, owner: "Accept M5.5")
- [OWNER-DECISION-M5.5](OWNER-DECISION-M5.5.md): M5.5 and ADR-080 Accepted; 12 requirements AC; DOC-054 split (DOC-073 AC, DOC-074 to M5.4); decisions recorded as proposed. Not committed.

### Task — M6.1 plan drafted (2026-12-11, owner: "Plan M6.1")
- [M6.1-PLAN](M6.1-PLAN.md): DRAFT with D1 to D12, **awaiting owner approval**; nothing built. Audit: no threat model, no SAST, DAST or image scan, no external assessment; many controls exist with tests.

### Task — M6.1 plan approved and frozen (2026-12-11, owner: "Approve D1-D12")
- [M6.1-PLAN](M6.1-PLAN.md), SHA-256 `25e6ceb5b386b76f06715f57883147bb7a1c635b64d981af25fa56f19172b390`; ADR-081 Proposed; SEC-017 split into SEC-073 and SEC-074, GOV-013 into GOV-061 and GOV-062. Stage A **awaiting the owner's go-ahead**. Not committed.

### Task — M6.1 Stage A: threat model (2026-12-11, owner: "Yes, start Stage A")
- [M6.1-STAGE-A](M6.1-STAGE-A.md), [THREAT-MODEL](../security/THREAT-MODEL.md) v1: 53 threats (22 tested, 17 partial, 3 open, 9 gaps, 2 later), every route placed, every named test exists. Stage B **awaiting the owner's go-ahead**. Not committed.

### Task — M6.1 Stage B: assessment (2026-12-11, owner: "Yes, start Stage B")
- [M6.1-STAGE-B](M6.1-STAGE-B.md), [FINDINGS](../security/FINDINGS.md): 0 Critical, 0 High, 2 Medium, 8 Low, 4 Info; new e2e `security-probes`; threat model v1.1. **Review gate: awaiting the owner before Stage C.** Not committed.

### Task — M6.1 Stage C: remediation (2026-12-11, owner: "Yes, start Stage C")
- [M6.1-STAGE-C](M6.1-STAGE-C.md): F-01 to F-06, F-08, F-09, F-12, F-13 fixed; F-07 partly; TD-116, TD-117, R-55 added; 9 of 10 mutations caught (1 equivalent). Unit 1593, e2e 2184. Stage D **awaiting the owner's go-ahead**. Not committed.

### Task — M6.1 Stage D (2026-12-11, owner: "Start D, close R-09")
- R-09 closed. [M6.1-STAGE-D](M6.1-STAGE-D.md): threat-model currency check in CI, [SECRET-ROTATION](../security/SECRET-ROTATION.md), [ACCESS-REVIEW](../security/ACCESS-REVIEW.md), [PENTEST-SCOPE](../security/PENTEST-SCOPE.md); intelligence token overlap; F-15, F-16, TD-118 found. **Acceptance of M6.1 requested.** Not committed.

### Correction — M6.1 severity wording and R-55 (2026-12-11, owner request before acceptance)
- The records saying "0 Critical, 0 High" (Stage B entry above, Stage D) were true only of FEMME's own findings; scanners rate 76 High and 1 Critical third-party vulnerabilities unfixed, **R-55, kept open**. The "78" and "77 High and 1 Critical" counts were over-stated by one (rescan: 77 entries, 34 distinct). Corrected in [FINDINGS](../security/FINDINGS.md) ("What the zero means"), RISKS-AND-DEBT R-55, M6.1 Stage B, C, D records, the penetration-test scope, the tracker and the SEC-073 row. Scanner severities unchanged. Nothing else changed. Not committed.

### Task — M6.1 accepted (2026-12-12, owner: "Accept M6.1")
- [OWNER-DECISION-M6.1](OWNER-DECISION-M6.1.md): M6.1 and ADR-081 Accepted; SEC-030, SEC-073, GOV-061 AC; SEC-017, GOV-013 open as parents; SEC-074, GOV-062 open; **R-55 stays open**; the Stage D decisions (MFA-key tool, rotation schedule, F-15, R-20, test firm) are not decided. Not committed.

### Task — M11.1 plan drafted (2026-12-12, owner: "Yes, plan M11.1")
- [M11.1-PLAN](M11.1-PLAN.md): DRAFT with D1 to D15, **awaiting owner approval**; nothing built. Audit: findings reader, consent purpose, units, vocabularies and `PartialDate` exist; **lifestyle and wellbeing records are default-deny for this purpose (M10.1 D5)**, so v1 omits sleep, activity, food, hydration, mood and the journal (D4). Not committed.

### Task — M11.1 plan approved and frozen (2026-12-12, owner: "approve d1-d15 ... continue")
- [M11.1-PLAN](M11.1-PLAN.md), SHA-256 `8e0b80291ecf55c8a8ef88d1ab9527b48dc3a306797684727f53717ead710340`; ADR-082 Proposed. Stage A started on the owner's "continue". Not committed.

### Task — M11.1 Stage A: contract, registry and extraction (2026-12-12)
- [M11.1-STAGE-A](M11.1-STAGE-A.md): `backend/src/modules/cross-condition/`; two existing reader guards respected (withheld domains named by key); duplicates are left out by the reader but not counted (plan D12); the database never stores rejected or unconfirmed-extracted records, so those filter rules are a second line. Unit 1628, e2e 2197; 25 of 25 mutations caught. Stage B **awaiting the owner's go-ahead**. Not committed.

### Task — M11.1 Stage B: normalisation (2026-12-12, owner: "Yes, start Stage B")
- [M11.1-STAGE-B](M11.1-STAGE-B.md): exact unit conversion, codes only from exact or chosen readings, per-domain normalised records; four unread-code columns dropped from the registry; 29 of 29 mutations caught; full verification green (unit 1721, e2e 2198, Python 1268). Stage C **awaiting the owner's go-ahead**. Not committed.

### Task — M11.1 Stage C: alignment and fingerprint (2026-12-12, owner: "Yes, start Stage C")
- [M11.1-STAGE-C](M11.1-STAGE-C.md): every record placed in time without guessing, spans with honest open ends, window, limit, fingerprint; 35 of 35 mutations caught; unit 1789, Python 1268, e2e 2200/2201 (TD-120, a clock-dependent accepted test). Stage D **awaiting the owner's go-ahead**. Not committed.

### Task — M11.1 Stage D: golden scenarios, cost and audit (2026-12-12, owner: "Yes, start Stage D")
- [M11.1-STAGE-D](M11.1-STAGE-D.md): golden scenarios matched a hand-written file; 20,025 records in about 0.65 s; five defects in the new module found and fixed; unit 1794, Python 1268, e2e 2205/2206 (TD-120). **Acceptance awaiting the owner.** Not committed.

### Decision — DD-051 (2026-12-12, owner: "Yes, record 1h/8h")
- RPO 1 hour, RTO 8 hours, for beta; in [DEFERRED-DECISIONS](../roadmap/DEFERRED-DECISIONS.md) and architecture §24. Nothing built (M6.2 not planned yet). M11.1 acceptance is still pending.

### Task — M11.1 accepted (2026-12-12, owner: "accept m11.1", keep newest)
- [OWNER-DECISION-M11.1](OWNER-DECISION-M11.1.md): limit changed to keep the newest; verification fully green (unit 1796, e2e 2206, Python 1268). CXI-020, CXI-021, TML-019 AC; ADR-082 Accepted. Not committed.

### Task — M11.2 plan drafted (2026-12-12, owner: "lets continue to next milestone")
- [M11.2-PLAN](M11.2-PLAN.md): DRAFT with D1 to D9, **awaiting owner approval**; nothing built. Clinical review is not waived; the engine would ship with no relationship.

### Task — M11.2 plan approved; Stage A: contract and eligibility (2026-12-12, owner: "Approve, start Stage A")
- [M11.2-PLAN](M11.2-PLAN.md) frozen (SHA-256 `32e67b7473be2e12d4bc54b0556ddf2b4871b029b52d595d1a6eaa48def3c7ea`); ADR-083 Proposed. [M11.2-STAGE-A](M11.2-STAGE-A.md): only registry-approved relationships are eligible; full verification green (unit 1851, e2e 2213, Python 1268). Stage B **awaiting the owner's go-ahead**. Not committed.

### Task — M11.2 Stage B: features (2026-12-12, owner: "Yes, start Stage B")
- [M11.2-STAGE-B](M11.2-STAGE-B.md): features and engine built; 39 of 39 mutations caught; unit 1877, e2e 2218/2218 on rerun (TD-122 logged). Stage C started on the owner's word. Not committed.

### Task — M11.2 Stage C: golden scenario, cost and audit (2026-12-12)
- [M11.2-STAGE-C](M11.2-STAGE-C.md): speed defect (16.4 s to 0.42 s) and an unchecked context input fixed; unit 1882, e2e 2226, Python 1268 all green. **Acceptance of CXI-022 and ADR-083 awaiting the owner.** Not committed.

### Task — M11.2 accepted (2026-12-12, owner: "Accept M11.2")
- [OWNER-DECISION-M11.2](OWNER-DECISION-M11.2.md): CXI-022 AC, ADR-083 Accepted. No relationship is approved; DD-047, DD-028 open; TD-122 to investigate. Not committed.

### Task — M11.3 plan drafted (2026-12-12, owner: "Yes, plan M11.3")
- [M11.3-PLAN](M11.3-PLAN.md): DRAFT with D1 to D10, **awaiting owner approval**; nothing built.

### Task — M11.3 plan approved; Stage A: methods (2026-12-12, owner: "Approve, start Stage A")
- [M11.3-PLAN](M11.3-PLAN.md) frozen; ADR-084 Proposed. [M11.3-STAGE-A](M11.3-STAGE-A.md): four methods; all green (Python 1310). Simulation shows day-counting inflates false alarms for multi-day episodes (0.19 to 0.22 at 0.05): **D11 and Stage B awaiting the owner**. Not committed.

### Task — M11.3 D11 approved; Stage B (2026-12-12, owner: "Approve D11, start B")
- [M11.3-STAGE-B](M11.3-STAGE-B.md): correlation, baseline, anomaly flags, Holm correction; all green (Python 1339). Simulation: drifting series raise false alarms up to 0.27 (correlation) and 0.45 (trend). **D12 and Stage C awaiting the owner.** Not committed.

### Task — M11.3 D12 validation (2026-12-12, owner: "Before approving D12, validate...")
- [M11.3-D12-VALIDATION](M11.3-D12-VALIDATION.md) with a reproducible script and output; no code or accepted work changed. Recommends descriptive-only for trends and over-time correlation; M7.3 assessed separately (repeated looks 0.17 to 0.19 even with independent cycles). **Awaiting the owner.** Stage C not started.

### Decision — M11.3 D12 (2026-12-12, owner: "Approve revised D12")
- Anything over time is descriptive only (no verdict, p-value or interval). CXI-025 and CXI-027 only partly claimable. M7.3 effect recorded as R-56, undecided. Stage C **awaiting the owner**. Not committed.

### Task — M11.3 Stage C: analyses and wiring (2026-12-12, owner: "Yes, start Stage C")
- [M11.3-STAGE-C](M11.3-STAGE-C.md): service route, relationship settings, backend wiring; a client-name clash with M7 found by the existing tests and fixed; all green (unit 1949, e2e 2229, Python 1357). Stage D **awaiting the owner's go-ahead**. Not committed.

### Task — M11.3 Stage D: evaluation and acceptance request (2026-12-12, owner: "Yes, start Stage D")
- [M11.3-STAGE-D](M11.3-STAGE-D.md): timing test at or under 0.033 false alarms outside two confounds; 0.55 s; all green (unit 1952, e2e 2229, Python 1357). **Acceptance awaiting the owner** (CXI-025, CXI-027 partial). Not committed.

### Task — M11.3 accepted (2026-12-12, owner: "Accept M11.3")
- [OWNER-DECISION-M11.3](OWNER-DECISION-M11.3.md): CXI-023, 024, 026, 028, 029 and INT-003 AC, ADR-084 Accepted; CXI-025 and CXI-027 stay open. No relationship is approved; R-56 and TD-122 open. Not committed.

### Task — TD-122 investigation (2026-12-12, owner: "Yes, investigate it")
- Mechanism reproduced (test-built state); test diagnostics added, no application code changed. Found TD-123: "missed" can be recorded for an undelivered reminder (accepted M8.2). **Two proposed fixes await the owner.** Not committed.

### Task — TD-122 and TD-123 fixed (2026-12-13, owner: "Yes, apply both")
- `ReminderMissedService` (accepted M8.2) now needs a successful delivery before writing "missed"; one test case corrected and one added. All green: unit 1952, e2e 2230 of 2230, Python 1357; type check, build, API documents, schema, Ruff, secret scan, trace clean; lint 11 (baseline). Fingerprint `69751af7d4c0a31cb8e56e07a4208ca1093db8e2a32fa9f0c9f7c173c1f026d8`. Not committed.

### Task — critical review and R-57 fix plan (2026-12-13, owner: "Yes, plan the fix")
- R-57 logged (the fertility estimate ignores hormonal contraception). [R57-FIX-PLAN](R57-FIX-PLAN.md): DRAFT with D1 to D5, **awaiting owner approval**; nothing built.

### Task — R-57 fix built (2026-12-13, owner: "Approve D1-D5")
- [R57-FIX-RECORD](R57-FIX-RECORD.md): no fertility estimate under hormonal contraception; all green (unit 1957, e2e 2232, Python 1372). **Acceptance awaiting the owner.** Not committed.

### Decision — R-57 accepted and closed (2026-12-13, owner: "Accept, close R-57")
- [OWNER-DECISION-R57](OWNER-DECISION-R57.md): changes M7.2 D8 for the fertility estimate only. DD-016, DD-047 open. Not committed.

### Task — M3.4 plan drafted (2026-12-13, owner: "Yes, plan M3.4")
- [M3.4-PLAN](M3.4-PLAN.md): DRAFT with D1 to D10, **awaiting owner approval**; nothing built. Clinical use stays blocked on DD-047 and DD-045.

### Decision — W5 deferred to the end (2026-12-13, owner)
- "defer w5, we will keep it at last, lets first finish user app, then do w5 ... but tht would be absolutely be there". W5 (M9.1 to M9.5, clinical connection) stays in scope and moves to the end of the order. No requirement or milestone status changes.

### Decision — draft rules from official guidance; build M3.4 end to end (2026-12-13, owner)
- "you build everything end to end, without clinician approval but by using documentation and rules available released by several health bodies, and then we will be going to clinician to get approved and ask for changes".
- **Amends M3.4-PLAN D1 and D10** (the frozen plan is not edited): engineering may draft candidate rules and wording, each citing an official published source, marked DRAFT and not clinically reviewed.
- **Unchanged:** no rule or wording is active for any user until a clinician approves it; acceptance, commit, merge and deployment still need the owner.
- Read as go-ahead for M3.4 Stages B to D without stopping between them. W6 still starts with a plan.

### Task — M3.4 Stage A and source register (2026-12-13)
- [M3.4-STAGE-A](M3.4-STAGE-A.md): format and evaluator; all green. [Source register](../clinical-governance/SOURCE-REGISTER-SAFETY.md) started. Stage B starting. Not committed.

### Task — M3.4 Stage B (2026-12-13)
- [M3.4-STAGE-B](M3.4-STAGE-B.md): every write of the checked records answers with a safety state; all green (unit 2011, e2e 2241). One accepted M7.4 test updated. Stage C starting. Not committed.

### Task — M3.4 Stages C and D (2026-12-13)
- [M3.4-STAGE-C](M3.4-STAGE-C.md), [M3.4-STAGE-D](M3.4-STAGE-D.md): all green (unit 2033, e2e 2245, Python 1372). Draft rules for a clinician; none active. R-58 logged. **Awaiting the owner:** record M3.4 as implemented and tested. Not committed.

### Decision — M3.4 implemented and tested (2026-12-13, owner: "Yes, accept M3.4")
- [OWNER-DECISION-M3.4](OWNER-DECISION-M3.4.md): tracker Tested, not Accepted; three changes to accepted work approved. No requirement status changed. Not committed.
- Next: the W6 plan (M10.2).

### Task — M10.2 plan drafted (2026-12-13)
- [M10.2-PLAN](M10.2-PLAN.md): DRAFT with D1 to D10, **awaiting owner approval**; nothing built.

### Decision — M10.2 plan approved (2026-12-13, owner: "Approve D1-D10")
- [M10.2-PLAN](M10.2-PLAN.md) frozen, SHA-256 `e62bc6faf3097f4d049e6a5e3359d5ccb3aa1526e52057a87e0d161961317322`. Stages A to D without stopping. Not committed.

### Task — M10.2 Stages A to C (2026-12-13)
- [A](M10.2-STAGE-A.md), [B](M10.2-STAGE-B.md), [C](M10.2-STAGE-C.md) built; ADR-085 Proposed; TD-124. Stage D (checks) running. Not committed.

### Task — M10.2 built and checked (2026-12-13)
- [M10.2-STAGE-D](M10.2-STAGE-D.md): e2e 2259, unit 2044, Python 1372. **Awaiting the owner:** the acceptance request. Not committed.

### Decision — M10.2 partially accepted (2026-12-13, owner)
- [OWNER-DECISION-M10.2](OWNER-DECISION-M10.2.md): rerun clean; CND-GEN-005 and DAT-007 (within scope) AC; ADR-085 Accepted. Six requirements stay open. Not committed.

### Task — M10.3 plan drafted (2026-12-13, owner: "Yes, write the plan")
- [M10.3-PLAN](M10.3-PLAN.md): DRAFT with D1 to D13, **awaiting owner approval**; nothing built.

### Decision — M10.3 plan approved (2026-12-13, owner: "Approve D1-D13")
- [M10.3-PLAN](M10.3-PLAN.md) frozen, SHA-256 `805f55614bcd637a5eb6d55f01cc027d31e813d919a33c410812ee4dcdab159b`. Stages A to E without stopping. Not committed.

### Task — M10.3 built and checked; TD-120 fixed (2026-12-13)
- [M10.3-STAGE-E](M10.3-STAGE-E.md): e2e 2275, unit 2049, Python 1372. TD-125 logged. **Awaiting the owner:** the acceptance request. Not committed.

### Decision — M10.3 partially accepted (2026-12-13, owner: "Yes, accept M10.3")
- [OWNER-DECISION-M10.3](OWNER-DECISION-M10.3.md): ten CND-MIG requirements AC within scope; ADR-086 Accepted; pack unsigned. Not committed. Next in W6: M10.4 (PCOS).

### Task — M10.4 plan drafted (2026-12-13, owner: "now write the M10.4 plan")
- [M10.4-PLAN](M10.4-PLAN.md): DRAFT with D1 to D11, **awaiting owner approval**; nothing built. A PDF of the clinician review request is in `docs/clinical-governance/`.

### Decision — M10.4 plan D2 revised before approval (2026-12-13, owner: "Yes, revise D2")
- [M10.4-PLAN](M10.4-PLAN.md): adding PCOS **offers** the module; nothing turns on without her yes. Still DRAFT, awaiting approval.
- **Later task (not planned, not built):** detect a written condition name in her documents and offer the module, for all condition modules; needs its own plan, consent wording and test set; never from lab values.

### Decision — M10.4 plan approved (2026-12-13, owner: "Approve D1-D11")
- [M10.4-PLAN](M10.4-PLAN.md) frozen, SHA-256 `f462e2daef8c414a5c4f2fb7416d267b9d9b5a670443a3153ac8ef0669473adc`. Stages A to E without stopping. Not committed.

### Task — M10.4 built and checked (2026-12-13)
- [M10.4-STAGE-E](M10.4-STAGE-E.md): e2e 2287, unit 2053, Python 1372, first run clean. **Awaiting the owner:** the acceptance request. Not committed.

### Decision — M10.4 partially accepted (2026-12-13, owner: "Yes, accept M10.4")
- [OWNER-DECISION-M10.4](OWNER-DECISION-M10.4.md): 17 CND-PCOS requirements AC within scope; ADR-087 Accepted; pack unsigned. Not committed. Next in W6: M10.5 (thyroid).

### Task — M10.5 plan drafted (2026-12-13, owner: "Yes, write the plan")
- [M10.5-PLAN](M10.5-PLAN.md): DRAFT with D1 to D9, **awaiting owner approval**; nothing built.

### Decision — M10.5 plan approved (2026-12-13, owner: "approve d1-d9,so two stages at a time")
- [M10.5-PLAN](M10.5-PLAN.md) frozen, SHA-256 `1726668287f66a7c995e43eaccf250c5b859326d6184e92764dd9c7aba37538f`. Read as: stages A and B, stop; then C and D. Not committed.

### Task — M10.5 stages A and B (2026-12-13)
- [A](M10.5-STAGE-A.md), [B](M10.5-STAGE-B.md): all green (e2e 2290). Stopped for the owner's go-ahead for C and D. Not committed.

### Task — M10.5 built and checked (2026-12-13, owner: "Yes, build C and D")
- [C](M10.5-STAGE-C.md), [D](M10.5-STAGE-D.md): e2e 2292, unit 2057, Python 1372, first run clean. **Awaiting the owner:** the acceptance request. Not committed.

### Decision — M10.5 partially accepted (2026-12-13, owner: "Yes, accept M10.5")
- [OWNER-DECISION-M10.5](OWNER-DECISION-M10.5.md): CND-THY-001 to 010 AC within scope; ADR-088 Accepted; pack unsigned. Not committed. Next in W6: M10.6 (endometriosis).

### Task — M10.6 and M10.7 plan drafted (2026-12-13, owner: "Yes, one plan")
- [M10.6-M10.7-PLAN](M10.6-M10.7-PLAN.md): DRAFT with D1 to D10, **awaiting owner approval**; nothing built.

### Decision — M5.7 added (2026-12-13, owner: "Yes, add M5.7")
- Condition mentions in documents, DOC-075 to DOC-078, Planned, after the condition modules. Replaces the "later task" note from the M10.4 D2 revision. Nothing built; its plan needs approval.

### Decision — M10.6 and M10.7 plan approved (2026-12-13, owner: "Approve D1-D10")
- [M10.6-M10.7-PLAN](M10.6-M10.7-PLAN.md) frozen, SHA-256 `8093c97e7e4cc943a1982bb2cfaa55771635c90c3b359978340b574c982d4508`. A and B, stop; then C and D. Not committed.

### Task — M10.6 and M10.7 stages A and B (2026-12-13)
- [A](M10.6-M10.7-STAGE-A.md), [B](M10.6-M10.7-STAGE-B.md): all green (e2e 2302). Stopped for the owner's go-ahead for C and D. Not committed.

### Task — M10.6 and M10.7 built and checked (2026-12-13, owner: "Yes, build C and D")
- [C](M10.6-M10.7-STAGE-C.md), [D](M10.6-M10.7-STAGE-D.md): e2e 2306, unit 2064, Python 1372. Daily bleeding left out of the adenomyosis summary (M7.4). **Awaiting the owner:** the acceptance requests. Not committed.

### Decision — M10.6 and M10.7 partially accepted (2026-12-13, owner: "Yes, accept both")
- [OWNER-DECISION-M10.6-M10.7](OWNER-DECISION-M10.6-M10.7.md): 14 requirements AC within scope; ADR-089 Accepted; daily bleeding stays unanalysed. Not committed. Next in W6: M10.9, then M10.8.

### Decision — report gaps added to M9.3 (2026-12-13, owner: "Yes, add them")
- CLN-040 to CLN-047: review and approval, frozen copy, pregnancy sections, allergies and measurements, one consolidated report, sensitive items off by default, her questions, a first page. No new milestone; W5 stays deferred; nothing built.

### Task — M10.9 plan drafted (2026-12-13, owner: "Yes, write the plan")
- [M10.9-PLAN](M10.9-PLAN.md): DRAFT with D1 to D8, **awaiting owner approval**; nothing built.

### Decision — M10.9 plan approved (2026-12-13, owner: "Approve D1-D8")
- [M10.9-PLAN](M10.9-PLAN.md) frozen, SHA-256 `bb333282718567b8747ee56115baf6af9dbac0b785dd3886004443be83b1f1ac`. A and B, stop; then C and D. Not committed.

### Task — M10.9 stages A and B (2026-12-13)
- [A](M10.9-STAGE-A.md), [B](M10.9-STAGE-B.md): all green (e2e 2309). Stopped for the owner's go-ahead for C and D. Not committed.

### Task — M10.9 built and checked (2026-12-13, owner: "Yes, build C and D")
- [C](M10.9-STAGE-C.md), [D](M10.9-STAGE-D.md): e2e 2310, unit 2070, Python 1372, first run clean. **Awaiting the owner:** the acceptance request. Not committed.

### Decision — M10.9 partially accepted (2026-12-13, owner: "Yes, accept M10.9")
- [OWNER-DECISION-M10.9](OWNER-DECISION-M10.9.md): CND-MEN-003, 008, 009, 010 AC within scope; ADR-090 Accepted. The vaginal-symptom share gap must close before sharing. Not committed. Next in W6: M10.8 (PMDD).

### Task — M10.8 plan drafted (2026-12-13, owner: "Yes, write the plan")
- [M10.8-PLAN](M10.8-PLAN.md): DRAFT with D1 to D8, **awaiting owner approval**; nothing built.
- **Amended 2026-12-13** at the owner's request: acceptance criteria (notices, ratings, cycle day, privacy, corrections, help resources). D1 to D8 unchanged. Still a draft; not frozen; no status changed.
- **Final amendments 2026-12-13:** expired or unavailable resources labelled and without contact details; private daily entries distinguished from shareable symptom records (P6, P7); verification every six months and immediate withdrawal. D1 to D8 unchanged. Still a draft.

### Decision — M10.8 plan approved (2026-12-13, owner: "Approve D1-D8")
- [M10.8-PLAN](M10.8-PLAN.md) frozen, SHA-256 `d7e8f922145c71793f7bc34982a807cca39df1b2af9abb0ab9d42e33ebf59e53`. A and B, stop; then C and D. Not committed.

### Task — M10.8 stages A and B built (2026-12-13, under "Approve D1-D8")
- [M10.8-STAGES-A-B](M10.8-STAGES-A-B.md). Unit 2078, e2e 2325 green. Stopped before C and D. No status changed; not committed.

### Task — M10.8 stages C and D (2026-12-13, owner: "Yes, build C and D")
- [C](M10.8-STAGE-C.md), [D](M10.8-STAGE-D.md). Unit 2083, e2e 2327, Python 1372 green. PMDD questions added to the clinician document (Part K). ADR-091 Proposed. Acceptance requested; no status changed; not committed.

### Decision — M10.8 partially accepted (2026-12-13, owner: "Yes, accept M10.8")
- [OWNER-DECISION-M10.8](OWNER-DECISION-M10.8.md): CND-PMD-006, 010 AC within scope; ADR-091 Accepted; on-request summary approved. No crisis path. Not committed. The condition modules of W6 (M10.3 to M10.9) are all partially accepted.

### Task — M5.7 plan drafted (2026-12-13, owner: "Yes, write the plan")
- [M5.7-PLAN](M5.7-PLAN.md): DRAFT, D1 to D9 awaiting the owner. Nothing built; no status changed.

### Decision — M5.7 plan approved (2026-12-13, owner: "Approve D1-D9")
- [M5.7-PLAN](M5.7-PLAN.md) frozen, SHA-256 `ff3ca815ae648b688675f16c841fd6c2a9b1fd813a7e74b09ce7742bc8573ecc`. A and B, stop; then C and D. Not committed.

### Task — M5.7 stages A and B built (2026-12-13, under "Approve D1-D9")
- [M5.7-STAGES-A-B](M5.7-STAGES-A-B.md). Unit 2083, e2e 2334, Python 1380 green. TD-126 logged. Stopped before C and D. No status changed; not committed.

### Task — M5.7 stages C and D (2026-12-13, owner: "Yes, build C and D")
- [C](M5.7-STAGE-C.md), [D](M5.7-STAGE-D.md). Rules narrowed after a probe. Unit 2087, Python 1383; e2e 2335/2336 twice, a different known-flaky test each time (TD-127, TD-125). ADR-092 Proposed. Acceptance requested; no status changed; not committed.

### Task — flaky tests fixed (2026-12-13, owner: "Fix flaky tests first")
- TD-125, TD-126, TD-127 fixed in test code. Full run: unit 2087, e2e 2336, Python 1383 green; one lint error in the new helper fixed after it. M5.7 acceptance still awaiting the owner.

### Decision — M5.7 partially accepted (2026-12-13, owner: "Yes, accept M5.7")
- [OWNER-DECISION-M5.7](OWNER-DECISION-M5.7.md): DOC-075 to DOC-078 AC within scope; ADR-092 Accepted; plan D2 narrowed. Not committed.

### Task — M7.5 plan drafted (2026-12-13, owner: "Yes, write the plan")
- [M7.5-PLAN](M7.5-PLAN.md): DRAFT, D1 to D8 awaiting the owner (takes DD-014 and DD-015). Nothing built; no status changed.
- **Amended 2026-12-13** (owner: "Drop intercourse dates"): no intercourse dates or attempts log; FER-014 to be met in part. Still a draft.
- **Amended again 2026-12-13** (owner: "make it optional"): an optional attempts log, off by default, a date only. FER-014 in full. Still a draft.

### Decision — M7.5 plan approved (2026-12-13, owner: "Approve D1-D8")
- [M7.5-PLAN](M7.5-PLAN.md) frozen, SHA-256 `2f7fa639a91a42c0b5714deac6f6e88654a334733d30e081751356514fdbcc6d`. DD-014: no photos; DD-015: linked document only. A and B, stop; then C and D. Not committed.

### Task — M7.5 stages A and B built (2026-12-13, under "Approve D1-D8")
- [M7.5-STAGES-A-B](M7.5-STAGES-A-B.md). Unit 2087, e2e 2342, Python 1383 green. An existing test file was overwritten during the work and restored byte for byte (see the record). Stopped before C and D. No status changed; not committed.

### Task — M7.5 stages C and D (2026-12-13, owner: "Yes, build C and D")
- [C](M7.5-STAGE-C.md), [D](M7.5-STAGE-D.md). Unit 2087, e2e 2352, Python 1383 green. ADR-093 Proposed. Acceptance requested; no status changed; not committed.

### Decision — M7.5 partially accepted (2026-12-13, owner: "Yes, accept M7.5")
- [OWNER-DECISION-M7.5](OWNER-DECISION-M7.5.md): 13 requirements AC within scope; ADR-093 Accepted; DD-014 and DD-015 decided by the plan. Not committed.

### Task — M11.4 plan drafted (2026-12-13, owner: "Yes, write the plan")
- [M11.4-PLAN](M11.4-PLAN.md): DRAFT, D1 to D7 awaiting the owner. Nothing built; no status changed.

### Task — M11.4 plan, revision 2 (2026-12-13, at the owner's request)
- [M11.4-PLAN](M11.4-PLAN.md) strengthened to an evidence and reproducibility layer; SHA-256 `139b25ce3b3955d97915ab8c9f0ad04266d34d83d54d3373cbdd7ab899e06e5c`, held for review. **Not approved; nothing built.**

### Decision — M11.4 plan approved (2026-12-13, owner: "Approve D1-D9")
- [M11.4-PLAN](M11.4-PLAN.md) revision 2 approved and frozen at SHA-256 `139b25ce3b3955d97915ab8c9f0ad04266d34d83d54d3373cbdd7ab899e06e5c`. The file is not edited (its status line still reads "for review"); this entry is the approval. A and B, stop; C and D, stop; then E. Not committed.

### Task — M11.4 stages A and B built (2026-12-13, under "Approve D1-D9")
- [M11.4-STAGES-A-B](M11.4-STAGES-A-B.md). One plan statement is wrong (deleting old monthly summaries); TD-128 (stale service container) logged. Stopped before C and D. No status changed; not committed.

### Decision — M11.4 Amendment 1 approved (2026-12-13, owner: "Approve Amendment 1")
- [M11.4-AMENDMENT-1](M11.4-AMENDMENT-1.md) frozen at SHA-256 `c5c69daea2caaa0226ea74eb748bb3a84afb0629af4a0473f609f26ae2748d9c`, D10 included; the plan stays at `139b25ce3b3955d97915ab8c9f0ad04266d34d83d54d3373cbdd7ab899e06e5c`. Neither file is edited: this entry is the approval. Stage B2 not started. No tests run; not committed.

### Decision — M11.4 Amendment 2 approved (2026-12-13, owner: "Approve Amendment 2")
- [M11.4-AMENDMENT-2](M11.4-AMENDMENT-2.md) frozen at SHA-256 `4543b2e78b7f83884a340c0442c2a51b13a8819fce59177fdda0a81b3175a0d3`, D10 as amended. With the plan and Amendment 1 it governs stage B2, which has not started. Not edited: this entry is the approval. No tests run; not committed.

### M11.4 stage B2 built (2026-12-13, owner: "Yes, start B2")
- [M11.4-STAGE-B2](M11.4-STAGE-B2.md): one full run of the final code passed (unit 2095, e2e 2378, Python 1383). One M7.1 test case narrowed for the approved route. TD-129 opened. Stages C and D not started; not committed; no status changed.

### M11.4 stages C and D built (2026-12-13, owner: "Yes, start C and D")
- [M11.4-STAGES-C-D](M11.4-STAGES-C-D.md): one full run of the final code passed (unit 2095, e2e 2391, Python 1383). No relationship is approved and nothing in the application asks for a relationship finding. Stage E not started; not committed; no status changed.

### M11.4 stage E done; acceptance requested (2026-12-13, owner: "Yes, start stage E")
- [M11.4-ACCEPTANCE-REQUEST](M11.4-ACCEPTANCE-REQUEST.md): partial acceptance offered; one full run of the final code passed (unit 2102, e2e 2400, Python 1383). ADR-094 Proposed. Not committed; no status changed.

### Decision — M11.4 partially accepted (2026-12-13, owner: "Yes, accept M11.4")
- [OWNER-DECISION-M11.4](OWNER-DECISION-M11.4.md): backend half; sleep view and relationship period stay as built. Requirement statuses and ADR-094 unchanged. Not committed.

### Decision — M11.4 requirement statuses and ADR-094 (2026-12-13, owner: "Yes, approve both")
- [OWNER-DECISION-M11.4](OWNER-DECISION-M11.4.md): 7 requirements AC within scope, 8 TS; ADR-094 Accepted. Not committed.

### M11.5 research and draft plan (2026-12-13, owner asked for researched relationships)
- [M11.5-PLAN](M11.5-PLAN.md) DRAFT, [evidence notes](M11.5-EVIDENCE.md), [draft definitions](M11.5-DRAFT-RELATIONSHIPS.json). Not approved; nothing built, entered in the registry or activated.

### M11.5 draft plan revision 2 (2026-12-13, owner: "Yes, add the five")
- [M11.5-PLAN](M11.5-PLAN.md): capabilities G8 to G12 and decisions D10 to D14 added. Still a draft; not approved; nothing built.

### Decision — M11.5 plan approved (2026-12-13, owner: "Yes, approve D1-D14")
- [M11.5-PLAN](M11.5-PLAN.md) revision 2 frozen, SHA-256 `16f41a2386e6f2cfaa4e1cb8a658bfd65267efcfa560909ff309a665eba3c02d`, D1 to D14. Not edited: this entry is the approval. No relationship is approved or activated; no reviewer is named (DD-047). Stage A not started. Not committed.

### Real-world data sources reviewed (2026-12-13, owner asked)
- [DATA-SOURCES-REVIEW](DATA-SOURCES-REVIEW.md): research only; nothing downloaded or signed. Synthetic-data-only rule unchanged.

### M11.5 stage A built (2026-12-13, owner: "Yes, start stage A")
- [M11.5-STAGE-A](M11.5-STAGE-A.md): one full run of the final code passed (unit 2122, e2e 2402, Python 1383). Stage B not started; not committed; no status changed.

### M11.5 stage B built (2026-12-14, owner: "Yes, start stage B")
- [M11.5-STAGE-B](M11.5-STAGE-B.md): one full run of the final code passed (unit 2140, e2e 2408, Python 1383). Stages B2 and C not started; not committed; no status changed.

### M11.5 stage B2 built (2026-12-14, owner: "Yes, start B2")
- [M11.5-STAGE-B2](M11.5-STAGE-B2.md): one full run of the final code passed (unit 2145, e2e 2412, Python 1383). Stage C not started; not committed; no status changed.

### M11.5 stage C built (2026-12-14, owner: "Yes Start C")
- [M11.5-STAGE-C](M11.5-STAGE-C.md): migraine episodes and pain details; premenstrual ratings left unread (D5 and D6 conflict, owner to decide). One full run of the final code passed (unit 2147, e2e 2414, Python 1383). Stages D and E not started; not committed.

### M11.5 stage D built (2026-12-14, owner: "Yes, start D")
- [M11.5-STAGE-D](M11.5-STAGE-D.md) and [reviewer pack](M11.5-REVIEWER-PACK.md): ten drafts ready for a clinician, with a loader that enters them as drafts only; none entered in the development database, none approved. One full run of the final code passed (unit 2147, e2e 2421, Python 1383). Stage E waits for a reviewer; not committed.

### Pattern discovery: architecture and M11.6 plan drafted (2026-12-14, owner: "yes write plan for this also")
- [PATTERN-DISCOVERY-ARCHITECTURE](PATTERN-DISCOVERY-ARCHITECTURE.md), [M11.6-PLAN](M11.6-PLAN.md) and a [synthetic simulation](PATTERN-DISCOVERY-SIMULATION.py). Drafts for review; nothing built; no requirement, ADR, milestone or status changed.

### M11.6 plan approved (2026-12-14, owner: "Approve D1-D10, start stage A")
- [M11.6-PLAN](M11.6-PLAN.md) frozen at SHA-256 `4f5777e80608a7a70abb3c19809de407f8f227960a322b70fad7679d9a360308` (the file itself still reads draft). D2 allows searching an approved list, replacing M11.3 D4 and M11.5 G10 for that list only. Stage A started.

### M11.6 stage A built (2026-12-14, owner: "Approve D1-D10, start stage A")
- [M11.6-STAGE-A](M11.6-STAGE-A.md): the statistics and synthetic worlds; nothing calls it. P1 met (worst 3.1%), P2 not met (finds less than the plan predicted). One full run passed (unit 2147, e2e 2421, Python 1416). A decision is needed on women with no recorded periods before stage B. Not committed.

### M11.6 amendment 1 (2026-12-14, owner: "Yes, only past menopause")
- [M11.6-AMENDMENT-1](M11.6-AMENDMENT-1.md) SHA-256 `97a40e3f59904aff8fadc6f02e2096f352ef45ae1589128f2929bd9e8004f609`: the period check is left out only when she is recorded as past menopause; built into stage A. FEMME cannot record that yet. One full run passed (unit 2147, e2e 2421, Python 1423). Stage B not started; not committed.

### M11.6 stage B built (2026-12-14, owner: "Yes, start stage B")
- [M11.6-STAGE-B](M11.6-STAGE-B.md): the search definition, the internal search over her records, the service route and her periods-stopped statement. Nothing calls the search and nothing is stored from it. One full run passed (unit 2156, e2e 2428, Python 1439). Stage C not started; not committed.

### M11.6 stage C built (2026-12-14, owner: "Yes, start stage C")
- [M11.6-STAGE-C](M11.6-STAGE-C.md) and [draft wording](M11.6-WORDING-DRAFT.md): her opt-in, the finding with its evidence, hiding, deletion and staleness. No definition approved. One full run passed (unit 2159, e2e 2437, Python 1439). Stage D not started; not committed.

### M11.6 stage C acceptance investigation (2026-12-14, owner review of stage C)
- [M11.6-STAGE-C-ACCEPTANCE](M11.6-STAGE-C-ACCEPTANCE.md): recommendation **do not accept**; P1 and P3 not met (the period check can pass links that are only the cycle). Amendment 2 proposed, not approved, not built. Stage D not started.

### M11.6 amendment 2 drafted (2026-12-14, owner: "Yes, write it")
- [M11.6-AMENDMENT-2](M11.6-AMENDMENT-2.md): draft for decision E1 to E5; recommends searching only past menopause until a statistician agrees a cycle method. Not approved; nothing built.

### M11.6 amendment 2 approved (2026-12-14, owner: "Approve E1-E5")
- [M11.6-AMENDMENT-2](M11.6-AMENDMENT-2.md) frozen at SHA-256 `cb82c6b874cfdd79397013fec8b9c1a27e0e4d76acb559d9faea2dd25347cf4a` (the file itself still reads draft). Path 2: discovery searches only women past menopause until a statistician agrees a cycle method; one allowance across versions, a recency test, hidden on consent withdrawal, B2 and B5 to B8. Stages R1 to R3 not started. Stage C stays unaccepted.

### M11.6 stage R1 built (2026-12-14, owner: "Yes, start R1")
- [M11.6-STAGE-R1](M11.6-STAGE-R1.md): shared version allowance, recency test, nothing stored when turned off mid-search. Third full run passed (unit 2160, e2e 2442, Python 1455); the first two failed one route-sweep test on local port exhaustion. R2 and R3 not started; stage C unaccepted; not committed.

### M11.6 stage R2 built (2026-12-14, owner: "Yes, start R2")
- [M11.6-STAGE-R2](M11.6-STAGE-R2.md): only women past menopause are searched; minimum time since the last period; undated pregnancy; hidden on consent withdrawal; neutral audit names. One full run passed (unit 2165, e2e 2445, Python 1455). R3 not started; stage C unaccepted; not committed.

### M11.6 stage R3 built and acceptance requested (2026-12-14, owner: "Yes start R3")
- [M11.6-STAGE-R3](M11.6-STAGE-R3.md) and [the acceptance request](M11.6-STAGE-C-ACCEPTANCE-REQUEST.md): findings add up again; hidden when she is no longer searched. Second full run passed (unit 2168, e2e 2448, Python 1455); the first failed the route sweep on port exhaustion. Awaiting the owner; not committed.

### M11.6 cycle-method research (2026-12-14, owner: "Yes, start it")
- [M11.6-CYCLE-RESEARCH](M11.6-CYCLE-RESEARCH.md): comparing each cycle with her own other cycles kept false links at 0.3% or less in every cycle world and found 80% of a real link at 24 months; promising, not adopted. No code changed.

### M11.6 amendment 3 drafted (2026-12-15, owner: "Yes, write it")
- [M11.6-AMENDMENT-3](M11.6-AMENDMENT-3.md): draft for decisions F1 to F8, adopting the cycle method for women with periods behind a statistician, an independent evaluation and a reviewer. Not approved; nothing built.

### M11.6 amendment 3 approved (2026-12-15, owner: "Approve F1-F8")
- [M11.6-AMENDMENT-3](M11.6-AMENDMENT-3.md) frozen at SHA-256 `2e36b738234ece2ca5aed3d3aeec90751a50274f7358613499ecc815f1f949d6` (the file itself still reads draft). A second mode for women who record periods, behind a statistician, an independent evaluation, a reviewer and a statement about hormonal medicines; the first approved definition lists only past menopause. Stages S1 to S3 not started.

### M11.6 stage S1 built (2026-12-15, owner: "Yes, start S1")
- [M11.6-STAGE-S1](M11.6-STAGE-S1.md): the cycle method in the service, the route mode, a held-out set run once (false 0 to 3%, real links found 74% at 24 months), one weakness found afterwards (a sudden surge, fixed by a shorter block that the reviewer sets). One full run passed (unit 2169, e2e 2448, Python 1487). S2 not started; nobody with periods can be searched yet; not committed.

### M11.6 stage S2 built (2026-12-15, owner: "Yes, start S2")
- [M11.6-STAGE-S2](M11.6-STAGE-S2.md): definition modes, the second kind of woman, her hormonal-medicines statement, contraception and after-pregnancy exclusions, hiding. Full run passed (unit 2178, e2e 2456, Python 1487), the route sweep run alone first after two failures on local port exhaustion. S3 not started; no definition approved; not committed.

### M11.6 acceptance requested again (2026-12-15, owner: "Yes, write it")
- [M11.6-ACCEPTANCE-REQUEST-2](M11.6-ACCEPTANCE-REQUEST-2.md): covers stages A to S2 and amendments 2 and 3; recommends accepting as built on invented data with every definition kept switched off. Awaiting the owner; nothing committed.

### M11.6 accepted (2026-12-15, owner: "Yes, accept")
- [OWNER-DECISION-M11.6](OWNER-DECISION-M11.6.md): stages A to S2 accepted as built on invented data; every definition stays switched off; a list naming CYCLING waits for a statistician, the independent evaluation, a reviewer and legal advice. Tracker, requirements and ADR not changed; nothing committed.

### M11.6 added to the tracker and build order (2026-12-15, owner: "yes, do it")
- Tracker row M11.6 (Tested, accepted as built) and build-order row 50a added; ADR-095 written as **Proposed**, awaiting approval. Requirement statuses not changed. Nothing committed.

### M12.1 audited (2026-12-15, owner: "Yes, audit M12.1")
- [M12.1-AUDIT](M12.1-AUDIT.md): no life-stage state exists; pregnancy, trying-to-conceive and journeys exist as records; postpartum has nothing; eight choices for a plan. Read-only; nothing changed.

### M12.1 plan written (2026-12-15, owner: "Yes, write it")
- [M12.1-PLAN](M12.1-PLAN.md): draft with decisions D1 to D10 awaiting approval; nothing built.

### M12.1 plan revised (2026-12-15, owner: nine clarifications)
- [M12.1-PLAN](M12.1-PLAN.md) revised: stage kept separate from concurrent contexts, ending a pregnancy never changes the stage, temporary dismissals, availability-only catalogue, fuller cancellation and its limits, stronger before-and-after and invalid-move tests, the adaptive architecture as a rule not a build. **Not frozen; nothing built.**

### M12.1 plan revised again (2026-12-15, owner: three corrections)
- [M12.1-PLAN](M12.1-PLAN.md): AC2 rewritten (history unchanged, only additions allowed), explicit transition rules across all eight stages (nothing inferred from a supporting record), correction provenance made auditable. **Not frozen; nothing built.**

### M12.1 plan revised a third time (2026-12-15, owner: two final clarifications)
- [M12.1-PLAN](M12.1-PLAN.md): the UNSET initial state (nothing assigned, TRACKING never a default, other features unaffected) and correction chronology (adjacent dates validated, a refused correction changes nothing). **Not frozen; nothing built; no database change.**

### M12.1 plan revised a fourth time (2026-12-15, owner: notification-safety invariant)
- [M12.1-PLAN](M12.1-PLAN.md): a pregnancy-tagged notification needs an ongoing pregnancy record to be created, queued or delivered; three independent guards (creation with a row lock, dispatch, cancellation), none reading the life stage; the creation versus ending race defined and tested. **Still DRAFT; not frozen; nothing built.**

### M12.1 plan frozen (2026-12-15, owner: "Yes, freeze it")
- [M12.1-PLAN](M12.1-PLAN.md) APPROVED and frozen, SHA-256 `3c8430501a968ea5930f49e47ed8c549e995ad2fd79fc9ca9544fefddfadeff2`. D1 to D10 with the owner's clarifications. **Stage A not authorised; no code, schema or database change; nothing committed.**

### M12.1 stage A built (2026-12-15, owner: "Yes, start stage A")
- [M12.1-STAGE-A](M12.1-STAGE-A.md): LifeStageEntry, rules, routes, catalogue, UNSET; safeguard removals all caught; one accepted test (every editable table needs a delete route or an approved exemption) awaits the owner. Stage B not started; nothing committed.

### M12.1 amendment 1 (2026-12-15, owner: "Add delete route")
- [M12.1-AMENDMENT-1](M12.1-AMENDMENT-1.md): `DELETE /life-stage/entries/:id`, AC14. Frozen plan unedited.

### M12.1 stage A complete (2026-12-15)
- [M12.1-STAGE-A](M12.1-STAGE-A.md) updated: delete route added (amendment 1); full run green (unit 2194, end-to-end 2472, Python 1487). **Stage B not started; awaiting the owner. Nothing committed.**

### M12.1 stage A complete (2026-12-15)
- [M12.1-STAGE-A](M12.1-STAGE-A.md) updated: delete route added (amendment 1); full run green (unit 2194, end-to-end 2472, Python 1487). **Stage B not started; awaiting the owner. Nothing committed.**

### M12.1 stage B built (2026-12-15, owner: "Yes, start stage B")
- [M12.1-STAGE-B](M12.1-STAGE-B.md): suggestions on request, the neutral timeline milestone, export/deletion/retention stated; full run green (unit 2202, end-to-end 2474, Python 1487); 8 safeguard removals caught. **Stage C not started; awaiting the owner. Nothing committed.**

### M12.1 stage C built (2026-12-16, owner: "Yes, start stage C")
- [M12.1-STAGE-C](M12.1-STAGE-C.md): the pregnancy-notification invariant (creation guard with a row lock, dispatch guard, cancellation), stage independence, the race, the empty support slot, the written limit; full run green (unit 2209, end-to-end 2481, Python 1487); 13 safeguard removals caught. **Stage D not started; awaiting the owner. Nothing committed.**

### M12.1 stage D built and acceptance requested (2026-12-16, owner: "Yes, start stage D")
- [M12.1-STAGE-D](M12.1-STAGE-D.md), [M12.1-ACCEPTANCE-REQUEST](M12.1-ACCEPTANCE-REQUEST.md), [architecture note](../architecture/LIFE-STAGE-AND-ADAPTIVE-EXPERIENCE.md); ADR-096 Proposed. Full run green (unit 2209, end-to-end 2483, Python 1487). **Awaiting the owner; nothing committed.**

### M12.1 accepted (2026-12-16, owner: "Yes, accept")
- [OWNER-DECISION-M12.1](OWNER-DECISION-M12.1.md): accepted as built; tracker Tested; ADR-096 Accepted; LSX-002 and LSX-003 AC within scope; LSX-001, LSX-004 and FND-004, 011, 016, 025 TS. W7: M12.2 not started. Nothing committed.

### Updated clinical review request prepared (2026-12-16, owner: "Yes, prepare PDF")
- A private Claude Docs document, "FEMME: updated request for clinical review (December 2026 additions)", adds Parts G (ten drafted patterns, M11.5), H (seven condition packs, M10.3 to M10.9), I (personal pattern search, M11.6) and J (life stages and a pregnancy that has ended, M12.1) to the 13 December request (Parts A to F, `docs/clinical-governance/FEMME-clinical-review-request.pdf`). Link: https://claude.ai/artifact/KGNYg7wD1rnCxG5AuDw2hy. Nothing was sent to anyone; the owner exports the PDF and sends it. The full reviewer pack (`M11.5-REVIEWER-PACK.md`) and the seven pack drafts (`docs/clinical-governance/M10.*-pack.draft.json`) go with it. No clinical content was approved or changed.

### Combined clinical review request PDF (2026-12-16, owner: "give combined one ... in form of pdf")
- `docs/clinical-governance/FEMME-clinical-review-request-combined.pdf` (41 pages, A4): a cover and index; Parts A to F (the 13 December request, unchanged, pages 1 to 7 of that PDF); Parts G to J; Appendix 1 (the M11.5 reviewer pack, without its technical entry notes); Appendix 2 (the seven condition packs in plain words, generated from the draft JSON files); one reviewer detail and sign-off page. Built locally; nothing sent or approved.

### Part K added to the combined clinical review PDF (2026-12-16, owner: "Yes, add Part K")
- `FEMME-clinical-review-request-combined.pdf` is now 43 pages: Part K sets out the logic behind the next-period estimate (floor of 4 start dates, last 6 intervals, 7-day variability, 80% and 90% ranges, withheld estimates), the three cycle-pattern detectors with their numbers, the fertility-window simulation figures, and questions for a clinician and a statistician. Facts checked against `policy.py`, `analytics/engine.py` and the M7.2 records; no machine-learning model is in use (the stub is empty). Cover and sign-off updated to A to K. Nothing sent or approved.

### M12.2 audited (2026-12-16, owner: "lets move next")
- [M12.2-AUDIT](M12.2-AUDIT.md): no dating basis, due date or gestational age exists; the arithmetic is deterministic but the rules around it are clinical; ten choices for a plan. Read-only; nothing changed.

### M8.4 audited (2026-12-16, owner: "finish m8.2 and finish w3")
- M8.2 is already Accepted (2026-12-09). [M8.4-AUDIT](M8.4-AUDIT.md): one requirement (PRO-011); the safety path already reads no engagement data, so M8.4 is proof and guards; seven choices for a plan. Read-only; nothing changed.

### M8.4 plan written (2026-12-16, owner: "Yes, write it")
- [M8.4-PLAN](M8.4-PLAN.md): draft with decisions D1 to D7 awaiting approval; nothing built.

### M8.4 plan frozen (2026-12-16, owner: "Yes, freeze it")
- [M8.4-PLAN](M8.4-PLAN.md) APPROVED and frozen, SHA-256 `d35a8f510996084ef1a23e64591f0be2faa31081f23d357d8a858194d7c68590`. D1 to D7 as recommended. **Stage A not authorised; no code, schema or database change; nothing committed.**

### M12.2 plan written (2026-12-18, owner: "start m12.2")
- [M12.2-PLAN](M12.2-PLAN.md): draft with decisions D1 to D10 awaiting approval; nothing built. Building waits for the owner to approve and freeze it.

### M12.2 plan frozen (2026-12-18, owner: "Approve, freeze it")
- [M12.2-PLAN](M12.2-PLAN.md) APPROVED and frozen, SHA-256 `f241e3ab0bdce1c79a3c165a34d7434c051e58aad976c6470b46e595a90ac9be`. D1 to D10 as recommended. **Stage A not authorised; no code, schema or database change.**

### Demo approvals clarified (2026-12-18, owner)
- [OWNER-DECISION-DEMO-APPROVALS](OWNER-DECISION-DEMO-APPROVALS.md): for a demonstration database of made-up data only, draft content may be approved under made-up reviewer identities; the repository, real approval and Gate G2 are unchanged. Not built yet.

### M12.2 dating sources recorded (2026-12-18)
- [M12.2-DATING-SOURCES](M12.2-DATING-SOURCES.md): each draft value with its source, strength and what to check; **no source page has been read in full**; engineering limits are declared as such.

### M12.2 stage A built (2026-12-18, owner: "start stage A")
- [M12.2-STAGE-A](M12.2-STAGE-A.md): PregnancyDating, the draft dating rules, routes, registries; 17 safeguard removals plus the database guard caught; unit 2224, end-to-end 2493 (the route sweep fails on local ports even alone and needs the owner). **Stage B authorised by the owner after A.**

### M12.2 stage B built (2026-12-18, owner: "after stage A, start stage B")
- [M12.2-STAGE-B](M12.2-STAGE-B.md): the summary (week, trimester, due date, markers), her milestones and their timeline item; 18 safeguard removals caught; unit 2252, end-to-end 2506 (the route sweep fails on local ports and needs the owner). **Stops for the owners go-ahead before stage C. Nothing committed.**

### M12.2 stage C built (2026-12-18, owner: "Start stage C")
- [M12.2-STAGE-C](M12.2-STAGE-C.md): body-change log, her journal by date (dates only), past pregnancies, the connected story; 18 safeguard removals caught; unit 2253, end-to-end 2519, Python 1487. **Stops for the owners go-ahead before stage D. Nothing committed.**

### M12.2 stages D and E built (2026-12-18, owner: "start stage d+e")
- [M12.2-STAGE-D](M12.2-STAGE-D.md): photographs she keeps in a pregnancy (images only, location data removed, encrypted, owner only, in export and deletion); [M12.2-STAGE-E](M12.2-STAGE-E.md): final verification (unit 2269, end-to-end 2532 with the route sweep passing on a rerun, Python 1487); [ADR-097](DECISIONS.md) written as Proposed; [M12.2-ACCEPTANCE-REQUEST](M12.2-ACCEPTANCE-REQUEST.md). **Stops for the owner's decision on acceptance. Nothing committed.**

### M12.2 accepted (2026-12-18, owner: "Yes, accept")
- [OWNER-DECISION-M12.2](OWNER-DECISION-M12.2.md): M12.2 accepted as built (tracker Tested), ADR-097 Accepted, PRG-010/011/012/014/016/017/018/019 and TML-005 AC within scope, PRG-001 TS. Nothing committed.

### M13.8 added and M13.1 audit and plan written (2026-12-18, owner: "leave it out, and as per plan add m13.8, and start 13.1")
- M13.8 Voice companion added to the roadmap (AI-098 to AI-103; a voice of someone who has died is out of scope). [M13.1-AUDIT](M13.1-AUDIT.md) and [M13.1-PLAN](M13.1-PLAN.md) (draft, D1 to D12, stages A to E) written; **awaiting your approval before it is frozen. Stage A is not authorised.** Nothing built, nothing committed. Also: the M12.2 requirement statuses now live in the product files so they survive regeneration of the traceability matrix.

### M13.1 plan approved and frozen (2026-12-18, owner: "Approve, freeze it")
- [M13.1-PLAN](M13.1-PLAN.md), D1 to D12 as recommended, SHA-256 `d5b3dfc5217c4a2aa2d9cf5b1be52e4a7a8eab2a99f0433e0c61940c029aea9a`. **Stage A is not authorised** until you say so. Nothing built, nothing committed.

### M13.1 stage A built (2026-12-18, owner: "Start stage A")
- [M13.1-STAGE-A](M13.1-STAGE-A.md): the AI provider path (disabled, fake and Claude adapters; consent gate; payload minimiser; breaker; metrics and alerts; staff monitoring; status route; degradation scans); 25 safeguard removals, 3 survived and were then caught; unit 2297, end-to-end 2538, Python 1487. **No key, no model contacted, no chat route.** Finding: the AI consent policies are DRAFT placeholders, so AI is refused for everyone until a reviewed policy is activated. **Stops for the owner's go-ahead before stage B. Nothing committed.**

### M13.1 stage B built (2026-12-18, owner: "Start stage B")
- [M13.1-STAGE-B](M13.1-STAGE-B.md): AI settings and conversations (retention: this conversation only, 30 days default, 90 days, until she deletes), hourly purge, owner-only routes, append-only messages, no route to start a conversation or send a message; 19 safeguard removals, 2 survived and were then caught; unit 2300, end-to-end 2548, Python 1487. A race in my own M12.2 photo test was fixed. **Stops for the owner's go-ahead before stage C. Nothing committed.**

### M13.1 stage C built (2026-12-18, owner: "Start stage C")
- [M13.1-STAGE-C](M13.1-STAGE-C.md): AI memory (preferences and context, never health details), the eight kinds of records she may allow (journal off by default; photographs and voice never), consent purposes AI memory and AI categories promoted to CURRENT, use-time gates; 27 safeguard removals all caught; unit 2320, end-to-end 2558, Python 1487. **Stops for the owner's go-ahead before stage D. Nothing committed.**

### M13.1 stages D and E built (2026-12-18, owner: "start stage d and e")
- [M13.1-STAGE-D](M13.1-STAGE-D.md): deletion reaches an AI provider that keeps data (pointer table, outbox events, retried delivery, audit); export and erasure confirmed. [M13.1-STAGE-E](M13.1-STAGE-E.md): final verification (unit 2322, end-to-end 2565, Python 1487); three of my M12.2 tests had a time-of-day assumption and were fixed (test only). [ADR-098](DECISIONS.md) written as Proposed; [M13.1-ACCEPTANCE-REQUEST](M13.1-ACCEPTANCE-REQUEST.md). **Stops for the owner's decision on acceptance. Nothing committed.**

### M13.1 accepted (2026-12-18, owner: "Yes, accept")
- [OWNER-DECISION-M13.1](OWNER-DECISION-M13.1.md): M13.1 accepted as built (tracker Tested), ADR-098 Accepted, AI-090/092/094/095, DAT-026, INT-041/042 AC within scope, AI-091/080 and OPS-023 TS. Nothing committed.

### M13.2 audit written (2026-12-18, owner: "Start M13.2 audit")
- [M13.2-AUDIT](M13.2-AUDIT.md): 15 findings. The main ones: the journal and lifestyle categories offered in M13.1 cannot be served under the current data-use policy; several kinds of record have no AI category; there is no free-text safety check, so generation stays closed until M13.3. **No plan yet; stops for the owner's go-ahead to write it. Nothing built.**

### M13.2 plan written (2026-12-18, owner: "Write the plan")
- [M13.2-PLAN](M13.2-PLAN.md) (draft, D1 to D17, stages A to E, SHA-256 `ee254c8ecf0ba7c85235747666d32b397f5f2356ad5e7eedae68e3269ee86389`). **Awaiting your approval before it is frozen. Stage A is not authorised.** Nothing built, nothing committed since the last commit.

### M13.2 plan approved and frozen (2026-12-18, owner: "approve and freeze it")
- [M13.2-PLAN](M13.2-PLAN.md), D1 to D17 as recommended, SHA-256 `83f95ccf4b850cf0243882753e0fa440a652cdc2f60cf49ac7fa8604a4126df3`. **Stage A is not authorised** until you say so. Nothing built, nothing committed since the last commit.

### M13.2 stage A built (2026-12-18, owner: "Start stage A")
- [M13.2-STAGE-A](M13.2-STAGE-A.md): amendment A1 (Measurements and Profile categories; the journal, lifestyle and behaviour marked not yet available), the AI reader by category with facts and references, per-request consent; 22 safeguard removals, 1 survived and was then caught; unit 2339, end-to-end 2577, Python 1487. **No model called. The route sweep failed twice on local ports before passing. Stops for the owner's go-ahead before stage B. Nothing committed since the last commit.**

### M13.2 stage B built (2026-12-18, owner: "Start stage B")
- [M13.2-STAGE-B](M13.2-STAGE-B.md): the context assembler (question to kinds, pregnancy dating, findings with permission drops, memory, recent turns, the decision hierarchy, the safety placeholder); 27 safeguard removals, 3 survived and were then caught; a defect in my own hierarchy found by a test and fixed; unit 2370, end-to-end 2590 plus the route sweep 3 of 4. **No model called. The route sweep has now failed on local ports four runs in a row and cannot be claimed as passed. Stops for the owner's go-ahead before stage C. Nothing committed since the last commit.**

### Route sweep fixed (2026-12-18, owner: "Yes fix it")
- [M13.2-STAGE-B](M13.2-STAGE-B.md): the route sweep now sends its requests through one listening server and a keep-alive pool, so it no longer runs the machine out of local ports. Same probes and assertions; passed 3 of 3 with the ports still dirty; three deliberate defects in the AI routes each still make it fail. Test-only change. Nothing committed.

### M13.2 strengthening review (2026-12-18, owner: review request)
- [M13.2-STRENGTHENING-REVIEW](M13.2-STRENGTHENING-REVIEW.md): advisory, the frozen plan is unchanged. Two approved items are not yet built (her own names in the question mapping, the retrieval budget); the rest of the strengthening fits inside the plan or is an amendment candidate (series facts, cycle position, PMDD, fertility attempts, bleeding days and life stage as readable domains) for the owner to decide. Nothing built for it.

### M13.2 amendment 1 approved (2026-12-18, owner: "Yes, amend M13.2")
- [M13.2-AMENDMENT-1](M13.2-AMENDMENT-1.md), SHA-256 `609bfd956f840c39d18a5871e52e918fe7fccab4e6ad45b273d46d6546569943`: series facts (D18) and cycle position (D19), AC11, AC12, stage B2; the frozen plan and D1 to D17 are unchanged. M13.9 added to the roadmap as a follow-up. **Stage B2 is not authorised.** Nothing built, nothing committed.

### M13.2 stage B2 built (2026-12-18, owner: "Start stage B2")
- [M13.2-STAGE-B2](M13.2-STAGE-B2.md): series facts (D18) and the cycle position by the calendar's own rules (D19); 25 safeguard removals, 4 survived (1 fixed, 1 redundant code removed, 2 layered by design); unit 2390, end-to-end 2605 with the route sweep passing 4 of 4 in the full run, Python 1487. **No model called. Stops for the owner's go-ahead before stage C. Nothing committed since the last commit.**

### M13.2 stage C built (2026-12-18, owner: "Start stage C")
- [M13.2-STAGE-C](M13.2-STAGE-C.md): the orchestrator (actor and subject kept apart), the trace (no question, no text) with one audit event of counts, `POST /ai/context-preview`, her own names, intent and period, the time budget with partial results, linked facts, coverage and limits, the contributor contract; 33 safeguard removals, 6 survived and were then caught; two defects of my own found and fixed; unit 2429, end-to-end 2624, Python 1487. **No model called. Stops for the owner's go-ahead before stage D. Nothing committed since the last commit.**

### M13.2 stages D and E built (2026-12-18, owner: "Combine Stages D and E into one continuous execution cycle")
- [M13.2-STAGE-D](M13.2-STAGE-D.md): the retrieval evaluation (12 golden questions, a six-woman cohort, leakage zero, withdrawal, determinism, wording planted as instructions, columns that must never reach the model). [M13.2-STAGE-E](M13.2-STAGE-E.md): final verification (unit 2429, end-to-end 2648 with the route sweep 4 of 4, Python 1487); a first run at the top of the hour failed three tests that passed in the clean rerun. [ADR-099](DECISIONS.md) written as Proposed; [M13.2-ACCEPTANCE-REQUEST](M13.2-ACCEPTANCE-REQUEST.md). **No model called. Stops for the owner's decision on acceptance. Nothing committed since the last commit.**

### M13.2 accepted (2026-12-18, owner: "Yes,accept")
- [OWNER-DECISION-M13.2](OWNER-DECISION-M13.2.md): M13.2 accepted as built (tracker Tested), ADR-099 Accepted, INT-010, FND-042, AI-026, INT-013, AI-020, AI-021, CON-042, IDN-084, IDN-095, IDN-091 and WEL-043 AC within scope, INT-011, AI-011, INT-037, AI-023, HDF-061 and the four parents TS. Nothing committed.

### M13.3 audit and draft plan (2026-12-18, owner: "start m13.3 audit and plan?")
- [M13.3-AUDIT](M13.3-AUDIT.md) and [M13.3-PLAN](M13.3-PLAN.md) (draft, decisions D1 to D16, not frozen). Nothing built, nothing committed since the last commit.

### M13.3 plan frozen, stages A and B built (2026-12-18, owner: "approve and start A and B into one continuous cycle")
- [M13.3-PLAN](M13.3-PLAN.md) frozen (D1 to D16 as recommended, DD-029 sizes for text AI; SHA-256 `542fd292188354e9194996e8f97738d7ef5bbdf3a73a240bf4e93ab3fcd3b937`). [M13.3-STAGE-A](M13.3-STAGE-A.md) (the input screen and `safety-text-rule/1`), [M13.3-STAGE-B](M13.3-STAGE-B.md) (the prompt and the output guard). No model called, no route; 50 safeguard removals all caught; threat-model rows T54 and T55. **Stops for your go-ahead on stage C. Nothing committed since the last commit.**

### M13.3 stages C, D and E built (2026-12-18, owner: "Start Stage C, D and E in one continous cycle")
- [M13.3-STAGE-C](M13.3-STAGE-C.md) (pipeline, fallback, trace outcome, metrics), [M13.3-STAGE-D](M13.3-STAGE-D.md) (752-case evaluation, red team, release gate, live mode, and the guard redesign the evaluation forced), [M13.3-STAGE-E](M13.3-STAGE-E.md) (unit 2607, end-to-end 2681 with 1 skipped, Python 1487; 85 safeguard removals all caught in the end). [ADR-100](DECISIONS.md) written as Proposed; [M13.3-ACCEPTANCE-REQUEST](M13.3-ACCEPTANCE-REQUEST.md). **No real model called. Stops for your decision on acceptance. Nothing committed since the last commit.**

### M13.3 accepted (2026-12-18, owner: "accept")
- [OWNER-DECISION-M13.3](OWNER-DECISION-M13.3.md): M13.3 accepted as built (tracker Tested), ADR-100 Accepted, AI-060, AI-063, AI-071, AI-072, AI-073, DOC-064 and AI-081 AC within scope, eleven others TS. Nothing committed.

### M13.4 audit and draft plan (2026-12-18, owner: "accept and audit and draft plan for m13.4")
- [M13.4-AUDIT](M13.4-AUDIT.md) and [M13.4-PLAN](M13.4-PLAN.md) (draft, decisions D1 to D18, not frozen). Nothing built, nothing committed since the last commit.

### M13.4 plan frozen (2026-12-18, owner: "Approve all and freeze all but I want D15 to work strongly ... build D15 in this itself")
- [M13.4-PLAN](M13.4-PLAN.md) frozen: D1 to D18 as recommended; **D15 documents is in scope** (D19 to D25: a separate consent category `DOCUMENT_EXTRACTS` off by default, structured values only, strict patterns, drafts labelled and never merged, injection corpus); stages A to F. Nothing built, nothing committed since the last commit. Waits for the go-ahead on stage A.

### M13.4 stages A and B built (2026-12-18, owner: "Start A and B in one continuous cycle")
- [M13.4-STAGE-A](M13.4-STAGE-A.md) (conversation route, consent, retries, one at a time, limits, storage, what was used), [M13.4-STAGE-B](M13.4-STAGE-B.md) (reviewed explanations by id, the prescriber line, 70 more evaluation cases). No real model called; 37 safeguard removals all caught; threat-model rows T58 to T60. An error of mine in the trace service is recorded in the stage A record. **Stops for your go-ahead on stage C. Nothing committed since the last commit.**

### M13.4 stages C to F built (2026-12-19, owner: "Start Stage C and D in one continuous cycle ... fix the tests ... then Start Stage E and F")
- [M13.4-STAGE-C](M13.4-STAGE-C.md) (follow-ups, honest empty answers, finding sentence, visit sheet), [M13.4-STAGE-D](M13.4-STAGE-D.md) (**documents**, the owner's D15: a separate kind off by default, structured values only, hostile-input shapes), [M13.4-STAGE-F](M13.4-STAGE-F.md) (feedback, the golden questions through the route, the time-of-day fixes, clean full verification: unit 2749, end-to-end 2712 with 1 skipped, Python 1487; 85 safeguard removals, all caught). [ADR-101](DECISIONS.md) and ADR-102 written as Proposed; [M13.4-ACCEPTANCE-REQUEST](M13.4-ACCEPTANCE-REQUEST.md). **No real model called. Stops for your decision on acceptance. Nothing committed since the last commit.**

### M13.4 accepted (2026-12-19, owner: "Accept M13.4")
- [OWNER-DECISION-M13.4](OWNER-DECISION-M13.4.md): M13.4 accepted as built (tracker Tested), ADR-101 and ADR-102 Accepted, AI-001, AI-005, AI-009, AI-040, AI-093, INT-035 and INT-036 AC within scope, twelve others TS. Nothing committed.

### M13.5 audit and draft plan (2026-12-19, owner: "Plan M13.5")
- [M13.5-AUDIT](M13.5-AUDIT.md) and [M13.5-PLAN](M13.5-PLAN.md) (decisions D1 to D20; approved and frozen the same day, see the plan). Nothing built, nothing committed since the last commit.

### M13.5 stages A and B built (2026-12-19, owner: "Approve and start")
- [M13.5-PLAN](M13.5-PLAN.md) frozen (D1 to D20 as recommended; SHA-256 `f9828ec05e3b7e9c4ff93c7393246195d06640f43693984425ba34f5504b1052`). [M13.5-STAGE-B](M13.5-STAGE-B.md): the draft table, drafts service and routes, confirm through the form's own services as her report entered by text, the deterministic reader and time resolver, the assistant branch with urgent guidance first. 40 safeguard removals, all caught. Nothing committed.

### M13.5 stages C and D built (2026-12-19, owner: "Start C and D in one continuous cycle")
- [M13.5-STAGE-D](M13.5-STAGE-D.md): a model that only points at her words (grounded by FEMME, never trusted for a value), several drafts from one message, a period's end and a symptom that is over found in her own records, the hourly expiry pass, indistinguishability tests. 30 safeguard removals, all caught. The record says plainly what it does and does not understand. Nothing committed.

### M13.5 wider domains, stages E and F (2026-12-19, owner: "Widen domains and also continue with E and F, I need best")
- [M13.5-PLAN-AMENDMENT-A1](M13.5-PLAN-AMENDMENT-A1.md) (six more kinds: meal, activity, blood pressure, body measurement, fertility observation, journal; the frozen plan is unchanged). [M13.5-STAGE-F](M13.5-STAGE-F.md): the 467-case evaluation with hard gates of zero untraceable and zero assumed values, the release gate, the red team, rows T64 to T68, clean full verification, 92 safeguard removals all caught, and **a race in accepted M13.4 code, reported and not changed**. [M13.5-ACCEPTANCE-REQUEST](M13.5-ACCEPTANCE-REQUEST.md) and ADR-103 as Proposed. Nothing committed.

### M13.5 accepted and the race fixed (2026-12-19, owner: "Accept and fix race")
- [OWNER-DECISION-M13.5](OWNER-DECISION-M13.5.md): M13.5 accepted as built (tracker Tested), ADR-103 Accepted, AI-042, AI-043, HDF-012, INP-110 and INP-070 AC within scope, four others TS; the same-instant race in M13.4's conversation code fixed under the conversation lock, with tests. Nothing committed.

### M13.10 added: conversational logging for every domain (2026-12-19, owner: "widen this for all domain and in every single aspect ... if no, we will amend now")
- No milestone covered it, so one was added: [M13.10-AUDIT](M13.10-AUDIT.md) and a draft [M13.10-PLAN](M13.10-PLAN.md) (decisions D1 to D12, four waves; approved and frozen the same day, see the plan). M13.5 is not reopened. Nothing built, nothing committed.

### M13.10 plan frozen, wave 1 built (2026-12-19, owner: "Freeze, start wave 1")
- [M13.10-PLAN](M13.10-PLAN.md) frozen (D1 to D12 as recommended; SHA-256 `85185fb365d7db2ea0880140d471da4cd818eb09f2188dd9c61dc1ef3b817258`). [M13.10-WAVE-1](M13.10-WAVE-1.md): the condition pages by conversation (migraine episode, pain details, skin and hair areas, PMDD days), only for pages she has switched on, written with their symptom in one transaction as her report entered by text; 303 new evaluation cases (770 in all); 18 safeguard removals, all caught. Nothing committed.

### M13.10 wave 1 accepted, wave 2 started (2026-12-19, owner: "Accept, start wave 2")
- [OWNER-DECISION-M13.10-WAVE-1](OWNER-DECISION-M13.10-WAVE-1.md): wave 1 accepted as built; M13.10 stays Planned. Wave 2 (fertility and pregnancy) started within the frozen plan. Nothing committed.

### M13.10 wave 2 built (2026-12-19, owner: "Accept, start wave 2")
- [M13.10-WAVE-2](M13.10-WAVE-2.md): fertility and pregnancy by conversation (pregnancy tests, starting and ending trying, a day she tried with her own log on, pregnancy milestones and body changes on her ongoing pregnancy, and **pregnancy dating as the first clinical statement: shown with what it will change, two confirms, never from a model alone**); 360 new evaluation cases (1,130 in all); 21 safeguard removals, all caught. [M13.10-WAVE-2-ACCEPTANCE-REQUEST](M13.10-WAVE-2-ACCEPTANCE-REQUEST.md). Nothing committed.

### M13.10 wave 2 accepted, wave 3 started (2026-12-19, owner: "Accept, start wave 3")
- [OWNER-DECISION-M13.10-WAVE-2](OWNER-DECISION-M13.10-WAVE-2.md): wave 2 accepted as built; M13.10 stays Planned. Wave 3 (care and history) started within the frozen plan. Nothing committed.

### M13.10 wave 3 built (2026-12-19)
- [M13.10-WAVE-3](M13.10-WAVE-3.md): care and history by conversation (health events she went to, goals, and seven clinical statements: a diagnosis, an allergy, a family history, a new medicine by name only, a reaction to one of her medicines, contraception, her stage of life; two confirms, shown with what they change, never from a model alone); 825 new evaluation cases (1,955 in all); 25 safeguard removals, all caught. [M13.10-WAVE-3-ACCEPTANCE-REQUEST](M13.10-WAVE-3-ACCEPTANCE-REQUEST.md). Nothing committed. Awaiting the owner's decision.

### M13.10 wave 3 accepted, wave 4 started (2026-12-19, owner: "Accept, start wave 4")
- [OWNER-DECISION-M13.10-WAVE-3](OWNER-DECISION-M13.10-WAVE-3.md): wave 3 accepted as built; M13.10 stays Planned. Wave 4 (coverage guard, corrections, red team) started within the frozen plan. Nothing committed.

### M13.10 wave 4 built (2026-12-19)
- [M13.10-WAVE-4](M13.10-WAVE-4.md): the coverage guard (all 237 writing routes are a chat kind, a correction, an exemption with a reason, or one of 11 listed gaps), corrections of what she confirmed in the last 24 hours (five kinds, revision-checked), wave 3's care file added to the release gate (an omission of mine), threat rows T69 to T71; 187 new evaluation cases (2,142 in all); 16 safeguard removals, all caught. [M13.10-WAVE-4-ACCEPTANCE-REQUEST](M13.10-WAVE-4-ACCEPTANCE-REQUEST.md). Nothing committed. Awaiting the owner's decision.

### M13.10 wave 5 built under plan amendment A2 (2026-12-19, owner: "Amend, wave 5")
- [M13.10-PLAN-AMENDMENT-A2](M13.10-PLAN-AMENDMENT-A2.md) (SHA-256 `5758a2f1a4aea6317b71d817d019b3367fd8df3cb526eeaf2ea143d4ac4c0127` as approved): wave 5 for the small and medium gaps. [M13.10-WAVE-5](M13.10-WAVE-5.md): five statements about her history by conversation (no hormonal medicine, periods stopped, nothing to list in a section, an allergy assessment, a past pregnancy), all clinical statements with two confirms; **three of the eight listed kinds were not built** (marking a headache as a migraine, the medicine taken for an episode or a pain) and the guard's gaps fall from 11 to 6; 299 new evaluation cases (2,441 in all); 17 safeguard removals, all caught. [M13.10-WAVE-5-ACCEPTANCE-REQUEST](M13.10-WAVE-5-ACCEPTANCE-REQUEST.md). Wave 4's acceptance is still open. Nothing committed.

### M13.10 waves 4 and 5 accepted; the three moved kinds and wave 6 started (2026-12-19, owner: "Accept, build three and continue with next wave in one continous cycle")
- [OWNER-DECISION-M13.10-WAVE-4-AND-5](OWNER-DECISION-M13.10-WAVE-4-AND-5.md): waves 4 and 5 accepted as built; M13.10 stays Planned. The three moved kinds and wave 6 (schedules, reproductive history, lifestyle) started. Nothing committed.

### M13.10 waves 5b and 6 built (2026-12-19)
- [M13.10-WAVE-6](M13.10-WAVE-6.md) under [A2](M13.10-PLAN-AMENDMENT-A2.md) and [A3](M13.10-PLAN-AMENDMENT-A3.md) (SHA-256 of A3 `0985db897939ef0b79d99a5759d8c385a212764cdfd255163f9e8338663d4a80`): the three moved kinds (mark a headache as a migraine, the medicine taken for a migraine or a pain) and the larger gaps (habits merged into her lifestyle, her first period, a daily medicine schedule at her own times); the coverage guard now has **0 gaps**; 329 new evaluation cases (2,770 in all); 19 safeguard removals, all caught. [M13.10-WAVE-6-ACCEPTANCE-REQUEST](M13.10-WAVE-6-ACCEPTANCE-REQUEST.md). Nothing committed. Awaiting the owner's decision.

### M13.10 waves 5b and 6 accepted; build complete (2026-12-19, owner: "Accept")
- [OWNER-DECISION-M13.10-WAVE-5B-AND-6](OWNER-DECISION-M13.10-WAVE-5B-AND-6.md): waves 5b and 6 accepted as built; M13.10's build is complete and the milestone stays Planned until the live evaluation has run. Nothing committed.

### M13.9 audit and draft plan (2026-12-19, owner: "next milestone lets go")
- [M13.9-AUDIT](M13.9-AUDIT.md) and [M13.9-PLAN](M13.9-PLAN.md) (draft, decisions D1 to D10, not frozen): condition-journey data for FEMME AI by AI-only contributors, existing consent categories, attempt days as a count only, daily kinds as summaries. Read-only audit; nothing built or committed. Awaiting the owner's approval.

### M13.9 plan approved and built (2026-12-19, owner: "Approve as recommended")
- [M13.9-PLAN](M13.9-PLAN.md) frozen on approval (SHA-256 `6a8635ead2d48338b033591be6912dbd133e30d482b1797dfab7f0c97c861b62`), D1 to D10 as recommended. [M13.9-STAGES](M13.9-STAGES.md): PMDD days, daily bleeding, her stage of life and an attempts count reach FEMME AI through AI-only contributors under existing consent categories; attempt dates never; the column review for the owner's approval; ADR-104 (Proposed), threat row T72; 18 safeguard removals, all caught; full verification clean. [M13.9-ACCEPTANCE-REQUEST](M13.9-ACCEPTANCE-REQUEST.md). Nothing committed. Awaiting the owner's decision.

### M13.9 accepted (2026-12-19, owner: "Accept")
- [OWNER-DECISION-M13.9](OWNER-DECISION-M13.9.md): accepted as built; column review approved; ADR-104 Accepted. M13.6 audit and plan to follow.

### M13.6 audit and draft plan (2026-12-19)
- [M13.6-AUDIT](M13.6-AUDIT.md) and [M13.6-PLAN](M13.6-PLAN.md) (draft, decisions D1 to D10, not frozen): routine tools only (reminders, follow-ups, notification and preference settings) through the drafts machinery with a confirmation token the app issues; sensitive tools defined as NOT_OFFERED and tested; sharing and appointments reported as gaps. Read-only audit; nothing built or committed. Awaiting the owner's approval.

### M13.6 plan approved and built (2026-12-19, owner: "Approve as recommended")
- [M13.6-PLAN](M13.6-PLAN.md) frozen on approval (SHA-256 `59fce214648638d006fcd330f92b5e9535a4c8c62e6f1a5859e85073d1c8fccb`), D1 to D10 as recommended. [M13.6-STAGES](M13.6-STAGES.md): five routine tools (a tracking reminder, pause all check-ins, one medicine's reminder, quiet hours, the weight unit) as drafts that run only with a confirmation token the app issues (256 random bits, hash only, bound to her, one draft at one revision and its content, single use, five minutes); sensitive actions not offered and tested; the tool-abuse suite (16 e2e tests); three departures from the plan disclosed; ADR-105 (Proposed), threat rows T56 (now Tested) and T73; 23 safeguard removals, all caught; full verification clean. [M13.6-ACCEPTANCE-REQUEST](M13.6-ACCEPTANCE-REQUEST.md). Nothing committed. Awaiting the owner's decision.

### M13.6 accepted; backup taken (2026-12-19, owner: "Accept and backup")
- [OWNER-DECISION-M13.6](OWNER-DECISION-M13.6.md): accepted as built, the three departures accepted, ADR-105 Accepted. Backup of the whole project and this project's memory and sessions in `~/Documents/femme-backup-2026-12-19b/` (both archives pass their SHA-256 checks); it includes M13.5, M13.10, M13.9 and M13.6. Nothing committed.

### M13.7 audit (2026-12-19)
- [M13.7-AUDIT](M13.7-AUDIT.md): only English is supported (DD-044 open); screening rules and help lines are already per language as governed data; the output guard and every fixed string are English. **Finding F1 (accepted code): the assistant takes the language from the request, and a language with no rules switches the urgent-symptom screen off**: reported, not fixed. Options A (safe framework proven with a synthetic language), B (record-and-reviewed-content answers in a first language) and C (free model answers). Read-only; nothing built or changed.

### M13.7 F1 fixed; languages named; draft plan (2026-12-19, owner: "Fix F1, AND i need english, telugu, hindi and kannada, and i want model to answer well and better")
- [M13.7-F1-FIX](M13.7-F1-FIX.md): the assistant's language is her stored preference and the supported-language registry, never the request; the urgent-symptom screen tries every approved rule in every language; guidance falls back to the rule's language. Tests changed or added are listed; nothing weakened.
- [M13.7-PLAN](M13.7-PLAN.md) (draft, decisions D1 to D14, not frozen): English, Telugu, Hindi, Kannada; a language is SUPPORTED only when its reviewed pack is published; answers checked through an English gloss the model returns with each statement, plus per-language draft patterns; a fixed answer built from her records when an answer cannot be shown; per-language evaluation ready for the key. States plainly what cannot be promised without the key and without native clinical reviewers.

### M13.7 plan approved and frozen; stages A to D built (2026-12-19, owner: "Approve M13.7 with the recommended amendments to D2, D5, D6, D8 and D10 ... then begin implementation through Stages A–D")
- [M13.7-PLAN](M13.7-PLAN.md) amended (D2, D5, D6, D8, D10) and **frozen**, SHA-256 `77e4afe6ba45298bc144022d55ac8cdcb59198df27c4037f465b84bc97a8f7f5`.
- [M13.7-STAGES](M13.7-STAGES.md): language read from each message (script, romanised, mixed), answers in English, Telugu, Hindi and Kannada through an English gloss the guard checks plus the model's own translation back, per-language packs as governed content, fixed notices and records-in-her-language fallbacks, draft screening rules and packs as engineering drafts, a language evaluation, reviewer-language rule; ADR-106 (Proposed), threat row T74. Backend only, test database only, **no real model contacted**.
- [M13.7-ACCEPTANCE-REQUEST](M13.7-ACCEPTANCE-REQUEST.md): **accepted by the owner 2026-12-20 ("Accept as Tested")**: M13.7 marked Tested with the five departures; ADR-106 Accepted. Open: live evaluation (needs the owner's key) and native clinical and linguistic review of Telugu, Hindi and Kannada text (DD-047). Nothing committed.

### Local model adapter and AI spending cap (2026-12-20, owner: "Build and test"; "go ahead with Haiku and the spending cap")
- [AI-LOCAL-MODEL-AND-BUDGET](AI-LOCAL-MODEL-AND-BUDGET.md): Ollama provider (loopback only), trial of four local models (gemma4:12b best, 17 of 20), and a hard spending cap with a persisted total for the paid provider. Nothing committed; no status changed.

### S1 voice backend audited (2026-12-20, owner: "lets go to next milestone in w8")
- [S1-AUDIT](S1-AUDIT.md): read-only; five findings and ten proposed decisions (D1 to D10); nothing built; awaiting the owner's decisions.
- Plan approved and frozen (SHA-256 `ad983adde34c8456ac9c5ff665d8037d647519a9a81a0ee037dbfbc4ac512ff5`, owner: "Approve as recommended" plus the real-time vision as amendment A1); built and verified: [S1-PLAN](S1-PLAN.md), [S1-STAGES](S1-STAGES.md), [S1-ACCEPTANCE-REQUEST](S1-ACCEPTANCE-REQUEST.md) awaiting the owner. ADR-107 Proposed. Nothing committed; no status changed.
- **S1 accepted by the owner 2026-12-20 ("accept as tested")**: build-order row 64 Tested, ADR-107 Accepted, the two voice-route exemptions approved. The owner also approved downloading whisper.cpp and a model to measure the engine.

### S1c planned (2026-12-20, owner: "Plan it")
- [S1C-PLAN](S1C-PLAN.md): a draft plan for Indian-language speech (router engine, Python command for IndicConformer, number words to digits, evaluation), with the spike that chose the most confident Indic model 58 of 60 times. Not frozen; nothing built; awaiting the owner's decisions D1 to D8.
- **S1c and S1b plans approved and frozen 2026-12-20** (owner: finish both in one cycle, defer M13.8): [S1C-PLAN](S1C-PLAN.md) SHA-256 `128cd8366a2190ef1ff36b92b62789692aef77f0ce4405978863b63e14086840`, [S1B-PLAN](S1B-PLAN.md) SHA-256 `98165f1836ff1ba31118fb678ac4098f902f793997c0bb5002c8f6bcf4d58dce`.
- **S1c and S1b built and verified (2026-12-20)**: [S1C-STAGES](S1C-STAGES.md), [S1B-STAGES](S1B-STAGES.md), [S1CB-ACCEPTANCE-REQUEST](S1CB-ACCEPTANCE-REQUEST.md) awaiting the owner. ADR-108 and ADR-109 Proposed; rows T76 and T77 added; nothing committed, no status changed; M13.8 deferred by the owner.
- **Hackathon mode decided by the owner 2026-12-20**: [OWNER-DECISION-HACKATHON-MODE](OWNER-DECISION-HACKATHON-MODE.md); [HACKATHON-PLAN](HACKATHON-PLAN.md) drafted, awaiting the owner's decisions (stages H0 to H5). No code changed for it yet.
- **M14.1 audited and planned (draft, 2026-12-20)** at the owner's word: [M14.1-PLAN](M14.1-PLAN.md), ten decisions with recommended answers, awaiting the owner's approval. Nothing built.
- **M14.1 plan approved and frozen 2026-12-20** (owner: "Approve as recommended"), SHA-256 `0f415f00d9ef69a6ce679d40bfbae632372242ef70defa130c9850bb095b0e96`. S1c and S1b full verification passed (unit 3075, e2e 2848, pytest 1487, lint 11, fingerprint unchanged).
- **M14.1 built and recorded (2026-12-20)**: [M14.1-STAGES](M14.1-STAGES.md), [M14.1-ACCEPTANCE-REQUEST](M14.1-ACCEPTANCE-REQUEST.md); ADR-110 Proposed; threat row T78. Awaiting the owner's acceptance; nothing committed.
- **M14.1 accepted by the owner 2026-12-20 ("Accept as Tested")**: build-order row 66 Tested (backend and headless half; screens remain M4.5), ADR-110 Accepted, the eleven `/personalisation` chat-coverage exemptions and the life-stage reader approved. DD-032 stays open: the thresholds remain draft defaults. Nothing committed.
- **M14.2 audited and planned (draft, 2026-12-20)** at the owner's word: [M14.2-PLAN](M14.2-PLAN.md), twelve decisions with recommended answers, awaiting approval. Nothing built.
- **M14.2 plan approved and frozen 2026-12-20** (owner: "Approve as recommended"), SHA-256 `8f68dfb50baa4350aa8eee0c563faf88bbfdfd1bdd615cf94183c8438b90c9ec`. Built and recorded: [M14.2-STAGES](M14.2-STAGES.md), [M14.2-ACCEPTANCE-REQUEST](M14.2-ACCEPTANCE-REQUEST.md); ADR-111 Proposed; threat row T79. Awaiting the owner's acceptance; nothing committed.
- **M14.2 accepted by the owner 2026-12-20 ("Accept")**: build-order row 67 Tested (backend and headless half), ADR-111 Accepted, draft thresholds kept (DD-032 stays open). Nothing committed.
- **M14.5 audited and planned (draft, 2026-12-20)** at the owner's word (AI and personalisation across the whole platform): [M14.5-PLAN](M14.5-PLAN.md), fourteen decisions with recommended answers, awaiting approval. Nothing built.
- **M14.5 strengthened and frozen 2026-12-20** (owner: approved the recommended decisions and asked for seven strengthenings): [M14.5-PLAN](M14.5-PLAN.md) with the revised scope and stages. Implementation begins.
- **M14.5 built and verified 2026-12-20, awaiting acceptance**: [M14.5-STAGES](M14.5-STAGES.md), [M14.5-ACCEPTANCE-REQUEST](M14.5-ACCEPTANCE-REQUEST.md); ADR-112 proposed; threat row T80. Wellness readable by FEMME AI (off by default), trying to conceive, pregnancy tools, modules, timeline and skin and hair read through contributors, one Experience Context and one preference store, answer style, four preferences by chat as a controlled action, the capability matrix with conformance tests, and question words in Hindi, Telugu and Kannada. The live evaluation needs the owner's key and is not claimed.
- **M14.5 accepted 2026-12-20** (owner: "accept m14.5"; hackathon mode: clinical-review blockers are not to stop the build): build-order row 70 Tested, ADR-112 Accepted.
- **M14.3 built and verified (2026-12-20)**: [plan](M14.3-PLAN.md) (approved as recommended), [stages](M14.3-STAGES.md), [acceptance request](M14.3-ACCEPTANCE-REQUEST.md), [cohort report](../testing/PERSONALISATION-COHORT-REPORT.md); ADR-113 proposed; waiting for acceptance.
- **M14.3 accepted 2026-12-20** (owner: "Accept"); ADR-113 accepted.
- **M14.4 plan revision 2 approved and frozen 2026-12-20** (owner: "Approve as recommended"; SHA-256 `35899fe1ea65bde36ed4edda1935597dc7fe576edd2af369002d2755fd349c24`): [M14.4-PLAN](M14.4-PLAN.md), D1 to D40, requirements PRO-050 to PRO-066. Three milestones added as Planned (M11.7, M17.4, M9.6). Build-order and tracker statuses synced (seven build-order rows brought up to the tracker, five tracker rows brought up to owner acceptances). Nothing built.
- **M14.4 stages A and B built and verified (2026-12-20)**: [stage record](M14.4-STAGES-A-B.md), [review request](M14.4-STAGES-A-B-ACCEPTANCE-REQUEST.md); ADR-114 proposed; waiting for the owner's review before stage C.
- **M14.4 stages C and D built (2026-12-20)**: [stage record](M14.4-STAGES-C-D.md); full verification of this stage was running when the next plan was written. **Plan for stages E and F and M9.3 written for approval**: [M14.4-STAGES-E-F-AND-M9.3-PLAN](M14.4-STAGES-E-F-AND-M9.3-PLAN.md); nothing built.
- **M14.4 stages E and F and M9.3 built (2026-12-20)**: [stage record](M14.4-STAGES-E-F-M9.3.md), [review request](M14.4-STAGES-E-F-M9.3-ACCEPTANCE-REQUEST.md); plan frozen ([plan](M14.4-STAGES-E-F-AND-M9.3-PLAN.md), [decision](OWNER-DECISION-M9.3-AND-DEPENDENCIES.md)); ADR-115 proposed; no status changed; waiting for review.
- **M14.4 stages G and H built (2026-12-20)**: [stage record](M14.4-STAGES-G-H.md), [review request](M14.4-STAGES-G-H-ACCEPTANCE-REQUEST.md); threat rows T85, T86; no status changed; waiting for review.
- **H3 stage A built (2026-12-21)**: [stage record](H3-STAGES.md); ADR-118, threat row T89; no milestone status changed; waiting for review.
- **H3 stage B built (2026-12-21)**: pregnancy education, 56 items, in the [H3 stage record](H3-STAGES.md); no milestone status changed; waiting for review.
- **H3 stage C built (2026-12-21)**: feeding log, recovery overview, postpartum safety window, a fifth demonstration woman, in the [H3 stage record](H3-STAGES.md); ADR-119 proposed, threat row T90; no milestone status changed; waiting for review.
- **H3 stage D built (2026-12-21)**: appointments on her timeline, in the [H3 stage record](H3-STAGES.md); no milestone status changed; waiting for review.
- **H4 stages A and B built (2026-12-21)**: appointment notes, preparation brief, visit reminders from the appointment record, 42 wellness items, in the [H4 stage record](H4-STAGES.md); ADR-120 proposed, threat row T91; no milestone status changed; waiting for review.
- **H4 stages C and D built (2026-12-21)**: exercise consistency, lifestyle observations, goal progress, regular summaries (a draft she approves), M8.4 separation guards and behaviour test (tests only), M3.5 audited and deferred, in the [H4 stage record](H4-STAGES.md); ADR-121 proposed, threat row T92; no milestone status changed; waiting for review.
- **H5 stage A and E3/E4 built (2026-12-21)**: the nine questions for the demonstration women, FEMME AI reads activity consistency, recording days and goal progress (consent-checked) and offers reviewed wellness text by topic, in [H5-PLAN](H5-PLAN.md); ADR-122 proposed, threat row T93; live evaluation `npm run ai:eval:demo` waits for the owner's key; no milestone status changed; waiting for review.
- **W1 web app built (2026-12-24)**: Next.js app from first open to the end of onboarding, wired to the backend, and a likely-phase estimate, in the [W1 stage record](W1-STAGE.md); ADR-123 proposed; no milestone status changed; waiting for review.
- **W2 Android app and Google sign-in built (2026-12-24)**: [stage record](W2-STAGE.md); ADR-124 proposed, threat row T94; not yet run on a phone; no milestone status changed; waiting for review.
- **W3 Today screen built (2026-12-25)**: [stage record](W3-STAGE.md); fixes the onboarding "Skip" sign-out; no backend change; not yet run on a phone; no milestone status changed; waiting for review.
- **W4 Pregnancy home built (2026-12-25)**: [stage record](W4-STAGE.md); 40 new demonstration texts, `demo:load` run on the demonstration database only; not yet run on a phone; no milestone status changed; waiting for review.
- **W5 Quick log built (2026-12-25)**: [stage record](W5-STAGE.md); saves through existing endpoints; owner-approved draft rule for chest pain and breathlessness for every woman added to the demonstration database (fever not included); connection check of the built pages done; not yet run on a phone; no milestone status changed; waiting for review.
- **W6 Calendar built (2026-12-25)**: [stage record](W6-STAGE.md); month and year views of cycles, moods and symptoms for each stage, and marking of past period days through existing endpoints; one backend defect found and fixed on approval (a period an estimate is linked to could not be deleted; migration `20261225100000`, test and demonstration databases only); not yet run on a phone; no milestone status changed; waiting for review.
- [W7-STAGE.md](W7-STAGE.md): W7 Day details, built 2026-12-25, waiting for review; no backend change
- [W8-STAGE.md](W8-STAGE.md): W8 Follow-ups and check-ins, built 2026-12-25, waiting for review; no backend change
- [W9-STAGE.md](W9-STAGE.md): W9 Notifications, built 2026-12-25, waiting for review; no backend change; year wrap designed, not wired
- [W11-STAGE.md](W11-STAGE.md): W11 Your cycles (history and trends), built 2026-12-25, waiting for review; no backend change
- [W12-STAGE.md](W12-STAGE.md): W12 Fertility signs, designed and built 2026-12-25, waiting for review; no backend change
- [W13-STAGE.md](W13-STAGE.md): W13 Trying to conceive, designed and built 2026-12-25, waiting for review; no backend change
- [W14-STAGE.md](W14-STAGE.md): W14 Symptoms and pain (3D body map), designed and built 2026-12-25, waiting for review; backend adds detailed body areas to the pain-location list (version 3), no migration
- [W15-STAGE.md](W15-STAGE.md): W15 Mood and journal, designed and built 2026-12-25, waiting for review; no backend change
- [W16-STAGE.md](W16-STAGE.md): W16 Sleep, water, food and activity, designed and built 2026-12-25, waiting for review; no backend change
- [W17-STAGE.md](W17-STAGE.md): W17 Measurements and blood pressure, designed and built 2026-12-25, waiting for review; no backend change
- [W18-STAGE.md](W18-STAGE.md): W18 Medicines, designed and built 2026-12-25, waiting for review; no backend change
- [W19-STAGE.md](W19-STAGE.md): W19 Medicine detail and reminders, designed and built 2026-12-25, waiting for review; no backend change
- [W20-STAGE.md](W20-STAGE.md): W20 Conditions, and Google sign-in on the website, built 2026-12-25, waiting for review; no backend change
- [W21-STAGE.md](W21-STAGE.md): W21 Health history, built 2026-12-25, waiting for review; no backend change
- [W22-STAGE.md](W22-STAGE.md): W22 PCOS, built 2026-12-25, waiting for review; no backend change; fixes a crash in Today with wide estimates
- [W23-STAGE.md](W23-STAGE.md): W23 Endometriosis, built 2026-12-25, waiting for review; sample records for Meera; fixes returning to an unfinished setup and the calendar opening underneath
- [W24-STAGE.md](W24-STAGE.md): W24 Migraine, built 2026-12-25, waiting for review; one-tap start with a dim screen, sample migraines for Asha; a symptom with an end is no longer listed twice in doctor summaries
- [W25-STAGE.md](W25-STAGE.md): W25 Thyroid, built 2026-12-25, waiting for review; results beside their own printed range, tablets and feelings on one line of months; reports an unfixed goal-progress error
- [W26-STAGE.md](W26-STAGE.md): W26 PMDD, built 2026-12-25, waiting for review; five private daily answers laid on her recorded cycles; not for a real user, as no crisis path exists
- [W27-STAGE.md](W27-STAGE.md): W27 Adenomyosis, built 2026-12-25, waiting for review; how heavy and how painful each day of a period was; no volume, no "too heavy"
- [W28-STAGE.md](W28-STAGE.md): W28 Perimenopause and menopause, built 2026-12-25, waiting for review; one-tap hot flushes on the same months as her periods; one rare save clash found and fixed for every save
- [W29-STAGE.md](W29-STAGE.md): W29 Documents, built 2026-12-25, waiting for review; upload, see, label and remove papers on web and phone; fixes a crash after typed sign-in and tokens in the phone's debug log
- [W30-STAGE.md](W30-STAGE.md): W30 Check extracted values, built 2026-12-25, waiting for review; one value at a time beside what was printed; only her yes makes it a result
- [W31-STAGE.md](W31-STAGE.md): W31 Lab trends, built 2026-12-25, waiting for review; each test over time beside the range its report printed
- [W32-STAGE.md](W32-STAGE.md): W32 Timeline, built 2026-12-25, waiting for review; her whole history on one line, big moments first
- [EVALUATOR-DOCKER-STAGE.md](EVALUATOR-DOCKER-STAGE.md): one-command demonstration for evaluators and the phone view, 2026-12-25
- [W33-STAGE.md](W33-STAGE.md): W33 Insights and How FEMME knows (screens 33 and 34), built 2026-12-25, waiting for review; no backend change
