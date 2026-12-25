# FEMME Requirements Traceability Matrix — 2026-12-04 baseline (archived, superseded by TRACEABILITY.md)

Baseline: 2026-12-04 audit ([AUDIT-2026-12-04.md](AUDIT-2026-12-04.md)). Update this file whenever implementation changes.

Status: **D** Designed · **IP** In progress · **I** Implemented · **T** Tested (executed + passing) · **A** Accepted · **PV** Production validated.
"T*" = tests written; the 2026-12-04 Task 0.1 run executed and passed all e2e suites (442/442), so T* rows are now effectively T. Acceptance (A) still requires agreed criteria and a client.
Paths: `BE` = `backend/src/modules`, `PY` = `intelligence/app`, `E2E` = `backend/test`.
No frontend or mobile exists, so the Frontend column is "—" everywhere and omitted for brevity; every row's frontend status is **D**.

Requirements planned for later phases are kept here deliberately; nothing is removed for being out of current scope.

## A. Identity, profile and account lifecycle (FEMME.md §1, §34)

| ID | Requirement | Backend | Models | API | Tests | Status | Gaps | Depends on | Acceptance criteria |
|---|---|---|---|---|---|---|---|---|---|
| ID-01 | Secure registration + email verification | `BE/identity` | User, EmailVerificationToken | `POST /auth/register`, `/verify-email`, `/resend-verification` | E2E authentication | I, T* | Register discloses existing accounts (409); no phone verification | — | New account PENDING until verified; tokens hashed, single-use, expiring |
| ID-02 | Login/session management | `BE/authentication` | AuthSession | `POST /auth/login`, `/auth/refresh` | 3 unit specs, E2E | I, T | No logout, session list, device revoke; timing enumeration; refresh only via cookie (mobile) | — | Rotation, reuse revokes family, revoked session invalidates access token |
| ID-03 | Password recovery | — | — | — | — | D | Not built | ID-02 | Enumeration-safe, single-use, short TTL, revokes sessions |
| ID-04 | MFA | — | — | — | — | D | | ID-02 | |
| ID-05 | Account deactivation/deletion + export before deletion | — | `AccountStatus.DELETED`, `deletedAt` fields only | — | — | D | No workflow | PR-04, PR-05 | §37.4 checklist covered |
| ID-06 | Single health profile | `BE/health-profile` | HealthProfile | `GET/PUT /health/profile/me`, `/me/completeness` | unit spec | I, T | Allergies, lifestyle, goals, preferences, AI permissions not structured | — | |
| ID-07 | Adaptive onboarding by chosen journey | — | — | — | — | D | | ID-06, FE | |
| ID-08 | Dependents / guardian model, age-appropriate access | — | — | — | — | D | | SH-01 | §34.4 fields |
| ID-09 | Lost-device / compromised-account recovery | — | — | — | — | D | | ID-03, ID-04 | |

## B. Consent, access control, audit, sharing (§12, §16, §22, §27.7–8, §36)

| ID | Requirement | Backend | Models | API | Tests | Status | Gaps | Depends on | Acceptance criteria |
|---|---|---|---|---|---|---|---|---|---|
| CA-01 | Explicit, versioned, revocable consent | `BE/consent` | ConsentPolicy, HealthConsent | `/consent/*` | E2E consent, consent-locking, consent-policy-locking | I, T* | No policy creation API or seed → fresh DB has no ACTIVE policies | — | Append-only decisions; reconsent on new version; withdrawal effective immediately |
| CA-02 | Purpose-specific authorisation in-transaction | `BE/access-control` | SharePermission | (internal) | 2 unit specs, E2E access-control, permission-locking | I, T | Shared access read-only by design | CA-01 | Owner, purpose, scope, consent, expiry, revocation all enforced under lock |
| CA-03 | Audit of access and changes | `BE/audit` | AuditEvent | — | unit spec | I, T | No audit review UI/API; no retention policy; no IP/UA captured on most events | — | Grants in-tx, denials survive rollback, no raw health data in metadata |
| SH-01 | Patient-controlled sharing: create/accept/scope/expire/revoke | `BE/access-control/permission-lifecycle.service.ts` (revoke only) | SharePermission | none | permission-locking E2E | IP | No HTTP API; `GET shared/:ownerId` routes unreachable without DB writes | CA-02 | Owner creates scoped, time-limited share; recipient accepts; revoke immediate |
| SH-02 | Six-digit access codes (patient- and doctor-initiated) | — | — | — | — | D | | SH-01 | Codes hashed, short TTL, attempt-limited |
| SH-03 | Access history visible to owner | AuditEvent data exists | AuditEvent | none | — | IP | No owner-facing query | CA-03 | |
| SH-04 | Friendship/partner/community never grants medical access | Enforced implicitly (only SharePermission grants) | — | — | access-control E2E (indirect) | I (by construction) | Needs explicit test once social graph exists | CM-* | Regression test: social edge ≠ access |

## C. Menstrual, reproductive and fertility (§2, §4)

| ID | Requirement | Backend | Models | API | Tests | Status | Gaps | Depends on | Acceptance criteria |
|---|---|---|---|---|---|---|---|---|---|
| RP-01 | Period start/end, intensity, notes | `BE/cycle-records` | CycleRecord (`@db.Date`) | CRUD `/health/cycles` | unit spec, E2E cycle-records | I, T (2026-12-04: unit + e2e pass) | — | — | Compiles; `YYYY-MM-DD` in/out; overlap rules |
| RP-02 | BBT, mucus, cervix, LH, spotting, IMB, fertility indicators | `BE/reproductive-observations` | ReproductiveObservation | CRUD `/health/reproductive-observations` | validator spec, E2E | I, T* | | RP-01 | Type-specific value validation; same-owner cycle link enforced by FK |
| RP-03 | Next period / ovulation / fertile window estimates | `BE/cycle-predictions` (read only); `PY/reproductive/*` (library) | CyclePrediction | `GET /health/cycle-predictions[/:id]` | unit, PY 65 passed, E2E (all pass 2026-12-04) | IP | No generator, no PY endpoint, engine/fusion empty, no staleness | RP-01, CA-01, IN-01 | Estimates labelled, evidence ids stored, insufficient-data returned honestly |
| RP-04 | Cycle phases, variability, trends | `PY/reproductive/evidence`, `policy.py` (partial) | — | — | PY tests | IP | Not exposed | RP-03 | |
| RP-05 | Mood/energy/cramps per cycle | Generic symptoms only | SymptomEntry | `/health/symptoms` | E2E | IP | No cycle-day linkage or quick-log taxonomy | RP-01 | |
| FT-01 | TTC journey, fertility calendar, reminders, reports | — | — | — | — | D | | RP-03, NT-01, RE-01 | Reuses existing cycle history |

## D. Conditions (§3)

| ID | Requirement | Status | Notes |
|---|---|---|---|
| CO-00 | Generic condition records | I, T* — `BE/medical-conditions`, CRUD `/health/conditions` | Foundation for all condition modules |
| CO-01 | PCOS intelligence | D | |
| CO-02 | Endometriosis support (pain mapping etc.) | D | |
| CO-03 | Migraine intelligence (episodes, triggers, menstrual association) | D | Recommended first condition module (Phase 7) |
| CO-04 | Thyroid (TSH/T3/T4 trends) | D | Depends on LB-02 |
| CO-05 | PMDD | D | Requires mental-wellbeing safety rules (SF-*) |
| CO-06 | Adenomyosis | D | |
| CO-07 | Perimenopause/menopause | D | |
| CO-08 | Condition governance (scope, terminology, review) | D | Depends on GV-* |

## E. Pregnancy, postpartum, motherhood (§5, §6)

| ID | Requirement | Status | Notes |
|---|---|---|---|
| PG-01 | Pregnancy journey (week, trimester, EDD, milestones, journal, photos) | D | `PREGNANCY` permission scope already registered |
| PG-02 | Maternal tracking (BP, glucose, weight…) | IP | Measurement types exist; no pregnancy context |
| PG-03 | Tools (kick counter, contraction timer, scans, checklists, birth plan) | D | |
| PG-04 | Clinically reviewed pregnancy education, no false reassurance | D | Depends on GV-*, SF-* |
| PP-01 | Postpartum recovery, wellbeing check-ins | D | |
| PP-02 | Breastfeeding/feeding logs | D | |
| PP-03 | Baby records under dependent model | D | Depends on ID-08 |

## F. Records, timeline, documents, labs, medications (§7, §11, §29, §33)

| ID | Requirement | Backend | Models | API | Tests | Status | Gaps | Acceptance criteria |
|---|---|---|---|---|---|---|---|---|
| TL-01 | Unified chronological timeline (view, not copy) | `BE/health-timeline` | 13 source tables | `GET /health/timeline` | E2E health-timeline, benchmarks | I, T* | No condition/symptom-name filter UI contract verified; owner only | Filters by date/type/condition; provenance + verification shown; links to source |
| TL-02 | See source and verification per entry | timeline row `source`, `verification` | — | — | E2E | I, T* | | |
| HE-01 | General health events | `BE/health-events` | HealthEvent | CRUD `/health/events` | unit, E2E | I, T | | |
| SY-01 | Symptom entries | `BE/symptom-entries` | SymptomEntry | CRUD `/health/symptoms` | unit, E2E | I, T | No controlled vocabulary | |
| MS-01 | Measurements | `BE/measurements` | Measurement | CRUD, `GET shared/:ownerId` | unit, E2E | I, T | No `updatedAt`/history; BP not paired | |
| DC-01 | Upload PDF/image to private storage | `BE/medical-documents`, `BE/private-storage` | MedicalDocument | `POST /health/documents`, download, archive | E2E, 2 unit specs | I, T* | Local fs, no encryption, no delete | Magic-byte validated, size-limited, owner-only download |
| DC-02 | OCR + extraction with evidence | `BE/document-processing`, `PY/main.py` | DocumentExtraction, DocumentObservation, DocumentProcessingOutbox | `POST /:id/process`, `GET /:id/observations` | 2 unit specs, E2E, PY tests | I, T (PY), T* (E2E) | Regex extraction; no table extraction; no classification; confidence `None` | Original evidence immutable; failures terminal and visible |
| DC-03 | User review/correction before confirmation | `BE/medical-documents` | DocumentObservationReview, LaboratoryResult | `POST /:id/observations/:oid/review` | E2E | I, T* | Clinician review role modelled but no clinician actor flow | Extracted ≠ confirmed; review history kept |
| LB-01 | Laboratory history list | — | LaboratoryResult | none (timeline only) | — | IP | No API | |
| LB-02 | Longitudinal lab trends, unit normalisation, test standardisation | — | — | — | — | D | | |
| MD-01 | Medication records | `BE/medications` | Medication | CRUD `/health/medications` | unit, E2E | I, T | Free-text frequency duplicates schedules | |
| MD-02 | Schedules / intake / reactions | `BE/medications` | MedicationSchedule, MedicationDoseLog, MedicationReaction | nested routes | 3 unit, 3 E2E | I, T | No dose delete (by design?) | Unique (schedule, scheduledFor) prevents duplicate doses |
| MD-03 | Reminders (quiet hours, snooze, history) | — | — | — | — | D | Depends on NT-01 | Never alters prescribed schedule |
| MD-04 | Medication safety boundaries | n/a until AI exists | — | — | — | D | Depends on SF-*, AI-* | |
| IN-01 | Multiple input channels → one foundation | REST only | — | — | — | IP | Voice, text-conversational, image, quick-log, import absent | Every channel produces confirmed structured records |
| IN-02 | Duplicate/conflict detection across channels | — | — | — | — | D | | |
| IN-03 | Correction history (original vs corrected) | document observations only | DocumentObservationReview | — | — | IP | Other records overwrite in place | |

## G. Intelligence (§8, §9, §28, §31, §32, addenda)

| ID | Requirement | Status | Evidence / gap |
|---|---|---|---|
| IL-01 | Deterministic layer works without LLM | IP | PY reproductive library; nothing else |
| IL-02 | Findings/evidence store (finding, records, method, dates, quality, limitations, provenance, versions) | D | Keystone for CX and AI |
| CX-01 | Normalisation and temporal alignment | D | |
| CX-02 | Reviewed relationship registry (id, domains, method, rationale, review status, version, limitations) | D | §31.6 |
| CX-03 | Analytical engine (frequency, temporal, trend, baseline, anomaly) | D | |
| CX-04 | Recalculation on historical correction (§38.6) | D | |
| ML-01 | Validated ML only, with evaluation | D | `machine_learning.py` empty (correct) |
| AI-01 | FEMME AI assistant (permission-aware retrieval, evidence-grounded) | D | `AI_HEALTH_ASSISTANCE` purpose registered only |
| AI-02 | Conversational logging with confirmation before save | D | |
| AI-03 | Voice input/output | D | |
| AI-04 | Image understanding (assistive only) | D | |
| AI-05 | Orchestrator with decision priority (§28.4) | D | |
| AI-06 | Graceful degradation | I (trivially) | No AI dependency yet; must be preserved |
| AI-07 | Evaluation (retrieval, safety, prompt injection, documents, voice) | D | |
| PA-01 | PAHE preferences, dashboard, reset | D | |
| PA-02 | Adaptive lifecycle (observe→improve), stability rules | D | |
| PF-01 | Proactive follow-ups (record-supported, dismissable) | D | Depends on NT-01, IL-02 |
| BH-01 | Digital behaviour intelligence (permissioned signals, baseline, no health inference) | D | Requires mobile |
| GV-01 | Clinical content governance (authors, reviewers, versions, retirement) | D | |
| GV-02 | Rule/calculation versioning retained on findings | IP | `algorithmVersion` on CyclePrediction only |

## H. Engagement, community, wellness, discovery, integrations (§12, §14, §16–20)

| ID | Requirement | Status |
|---|---|---|
| NT-01 | Notification infrastructure (in-app, push, email, quiet hours, limits, dedupe, history) | D (email transport exists for verification only) |
| DR-01 | Specialist discovery with evidence-based credential verification | D |
| RE-01 | Doctor-ready reports (PDF) | D |
| CM-01 | Social profiles, friends, following | D |
| CM-02 | Anonymous / condition communities, moderation, messaging | D |
| CM-03 | Partner mode, trusted-person sharing | D (must use SH-01) |
| WL-01 | Nutrition, hydration, fitness, sleep, mood journal, relaxation | D |
| ND-01 | Nearby discovery with privacy-conscious location | D |
| IG-01 | HealthKit, Health Connect, wearables, labs, ABDM, FHIR with provenance + sync | D (`DEVICE_IMPORTED` source enum only) |
| OF-01 | Offline logging with sync, conflict handling, dedupe | D |
| AX-01 | Accessibility (WCAG), accessible charts | D |
| I18N-01 | Multilingual with reviewed medical translation | D (`preferredLanguage` field only) |
| FE-01 | Next.js web app | D |
| MB-01 | Expo mobile app on shared backend | D |

## I. Safety, governance, privacy, operations (§21, §22, §36–39)

| ID | Requirement | Status | Evidence / gap |
|---|---|---|---|
| SF-01 | Emergency and urgent-care guidance, reviewed safety content | D | |
| AD-01 | Admin: users, content, moderation, credential ops, audit review | D | No admin role exists |
| SC-01 | Ownership-based access control | I, T | All health routes owner-scoped through AccessControlService |
| SC-02 | Rate limiting | D | None configured |
| SC-03 | Encryption at rest for documents; key management | D | Local fs plaintext |
| SC-04 | Security headers, CORS policy | D | |
| SC-05 | Secret management (`.env.example`, no secrets in repo) | IP | Env files ignored; no examples |
| PR-01 | Data minimisation, no ad use of reproductive data | I (by absence) | No analytics/ads code |
| PR-04 | Data export (PDF, CSV, originals) | D | |
| PR-05 | Deletion across DB, files, derived data, queues, backups | D | |
| PR-06 | Retention policies per category | D | Audit table grows per read |
| OP-01 | CI/CD | D | `.github/workflows/` empty |
| OP-02 | Containerised services | IP | Infra compose only; no app Dockerfiles |
| OP-03 | Health checks (DB, Redis, queue, intelligence) | IP | DB only |
| OP-04 | Observability (logs, metrics, traces, job failures) | IP | Observe prod-only |
| OP-05 | Backups, DR, RPO/RTO, restore tests | D | |
| OP-06 | Product/intelligence quality analytics, privacy-conscious | D | |
