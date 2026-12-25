# FEMME Master Execution Roadmap

Built from the complete FEMME vision ([FEMME.md](../../FEMME.md)), the requirement specs ([product/](../product/README.md)), the architecture ([architecture/](../architecture/README.md)), the 2026-12-04 audit and the risk register. It supersedes the provisional roadmap in [AUDIT-2026-12-04 §15](../engineering/AUDIT-2026-12-04.md), which is kept for history.

Companion files:
- [MILESTONE-TRACKER.md](MILESTONE-TRACKER.md): status, milestone detail and exit gates.
- [PHASE-DEPENDENCIES.md](PHASE-DEPENDENCIES.md): dependency graph and parallel tracks.
- [DEFERRED-DECISIONS.md](DEFERRED-DECISIONS.md): OPEN decisions, ambiguities and deferrals.
- [COVERAGE-REPORT.md](COVERAGE-REPORT.md): generated proof that every requirement is assigned.

## 1. Sequencing principles

1. **Correctness and safety nets first.** A green build, CI and version control come before any feature (P0).
2. **Foundations before features.** Identity, consent, provenance, revisions and data rights (P1–P2) are prerequisites for every domain. Retrofitting them later would mean migrating every module.
3. **Governance before medical content.** No education, condition module, safety guidance or AI ships without the review machinery (P3).
4. **Real data only after readiness.** Gate G2 requires security assessment, backups/DR, incident response and DPDP review (P6). Security is never left to the end.
5. **Deterministic before AI.** Findings, predictions and cross-condition analysis (P7, P11) exist before FEMME AI explains them (P13). AI depends on intelligence, never the reverse (INT-040).
6. **Records before analytics.** Lifestyle and condition records (P10) come before the cross-condition engine (P11) that analyses them.
7. **ML last and gated.** ML needs accumulated real data, evaluation and governance (P19).
8. **Each phase ends with working end-to-end capability.** Every phase covers API + persistence + authorisation + tests + (where applicable) UI. No layer-only deliveries.

## 2. Release gates

| Gate | Meaning | Required |
|---|---|---|
| **G1** Internal alpha | Team use with synthetic data only | P0, P1 (M1.1–M1.3), M2.1, M2.6, P4 |
| **G2** Private beta, real health data | First real users | G1 + all of P1, M2.2, M2.7, M3.4, M5.1, all of P6 |
| **G3** Public launch | General availability | G2 + launch feature scope (DD-054) + M20.1, M20.2, M20.5 for launched capabilities |

## 3. Phase overview

| Phase | Name | Main outcome | Gate |
|---|---|---|---|
| P0 | Engineering baseline | Green build, CI, versioned repo, docs & governance | — |
| P1 | Identity, account security & consent | Complete auth lifecycle, consent bootstrap, staff RBAC, profile, onboarding | G1 (part) |
| P2 | Health data foundation & data rights | Provenance, revisions, standards, duplicates, timeline, OpenAPI, export/deletion | G1/G2 (part) |
| P3 | Clinical governance & safety | Content/rule/relationship registries, review workflow, safety engine, packs | G2 (part) |
| P4 | Web application v1 | Next.js app over existing APIs | **G1** |
| P5 | Secure documents & lab intelligence | Encrypted storage, extraction quality, review UI, lab trends | G2 (part) |
| P6 | Real-data readiness | Threat model, assessment, DR, incident response, DPDP, observability | **G2** |
| P7 | Deterministic intelligence & reproductive | Findings store, predictions, cycle analytics, fertility/TTC | — |
| P8 | Notifications & follow-ups | Notification infra, medication reminders, check-ins, safety separation | — |
| P9 | Clinical connection | Sharing API, six-digit codes, PDF reports, directory, nearby | — |
| P10 | Lifestyle records & condition modules | Wellness records; migraine, PCOS, thyroid, endometriosis, adenomyosis, PMDD, menopause | — |
| P11 | Cross-Condition Intelligence Engine | Approved relationships, evidence-aware insights | — |
| P12 | Life stages | Pregnancy, postpartum, feeding, dependents & baby records | — |
| P13 | FEMME AI | Orchestrated, permission-aware, evaluated assistant with confirmed logging & actions | — |
| P14 | PAHE & proactive intelligence | Adaptive experience, record-supported proactive support | — |
| P15 | Mobile, offline & multimodal | Expo apps, offline sync, voice, image | — |
| P16 | Integrations & interoperability | HealthKit, Health Connect, wearables, labs/FHIR, ABDM | — |
| P17 | Behaviour & wellness intelligence | Permissioned device signals, baselines, wellness content | — |
| P18 | Community | FEMME Friends, communities, messaging, partner/trusted sharing | — |
| P19 | Validated machine learning | Governed, evaluated ML models | — |
| P20 | Scale, continuous assurance & expansion | Performance, DR drills, analytics, languages, production validation | **G3** |

## 4. Phase specifications

Each phase lists all 21 required fields. Field 4 ("Requirements") is an indicative summary of requirement families. The **authoritative** assignment is the Milestone column of each requirement in the product specs, compiled per milestone in [COVERAGE-REPORT.md](COVERAGE-REPORT.md). If they differ, the spec wins and this field is corrected. Tests always include the standard suites (unit beside code, NestJS e2e on `femme_test`, pytest, and Playwright once P4 exists).

### P0 — Engineering baseline and delivery pipeline

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P0 Engineering baseline |
| 2 | Objective | A buildable, versioned, continuously tested codebase with complete documentation and governance. |
| 3 | Capabilities | Build integrity, calendar-date contract, repo hygiene, CI/CD, reproducible environments, docs & traceability, operational baseline. |
| 4 | Requirements | REP-002 (contract), SEC-013, SEC-015, SEC-016, OPS-001, OPS-003, OPS-005, OPS-007, FND-0xx principles, TEC-*, NFR-002 |
| 5 | Components | backend, intelligence, docker-compose, GitHub Actions, docs/tools/trace.py |
| 6 | Dependencies | none |
| 7 | Sequence | M0.1 → M0.2 → M0.3 → M0.5; M0.4 in parallel |
| 8 | DB changes | none (M0.5 may add a generic outbox table: additive) |
| 9 | API changes | health/readiness endpoints; error envelope |
| 10 | Frontend | none |
| 11 | Intelligence | add service to compose + CI; pin deps |
| 12 | Security/privacy | ignore private storage, `.env.example`, secret & dependency scanning |
| 13 | Clinical governance | governance process defined (GOVERNANCE.md) |
| 14 | Unit tests | maintain 419+ passing |
| 15 | Integration tests | NestJS ↔ FastAPI document extraction in CI |
| 16 | E2E tests | 442+ e2e in CI with service containers |
| 17 | Perf/reliability | timeline benchmark baseline recorded |
| 18 | Acceptance | M0.1–M0.5 specific criteria in the tracker |
| 19 | Exit | CI required on default branch; `trace.py --check` passes |
| 20 | Risks | R-01 (uncommitted code), R-02, R-12, TD-16 |
| 21 | DoD | Standard exit gate + baseline evidence recorded in engineering README |

### P1 — Identity, account security and consent completion

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P1 Identity, account security & consent |
| 2 | Objective | Complete, secure account lifecycle and a usable consent system on a fresh environment; staff access model. |
| 3 | Capabilities | Logout/sessions, rate limiting, headers/CORS, password reset, MFA, recovery, consent bootstrap & centre, RBAC & break-glass, structured profile, adaptive onboarding |
| 4 | Requirements | IDN-001..023, IDN-030..040, IDN-070..077, CON-001..008, CON-040, SEC-001, SEC-003, SEC-010..012, SEC-018, SEC-040, SEC-042, GOV-001, GOV-002, GOV-014, GOV-019, PAH-026, PAH-041, NFR-001 |
| 5 | Components | identity, authentication, consent, access-control, audit, health-profile; new sessions, mfa, admin, onboarding |
| 6 | Dependencies | P0 (M0.3) |
| 7 | Sequence | M1.1 → M1.2 → M1.4; M1.3 after M1.1 (activation via M1.4 or audited CLI); M1.5 after M2.1 and M2.2; M1.6 after M1.5 |
| 8 | DB changes | PasswordResetToken, MfaFactor, RecoveryCode, StaffRole/assignments, BreakGlassGrant; typed profile tables; consent policy seed; TD-12 backfill |
| 9 | API changes | `/auth/logout`, `/auth/sessions`, `/auth/password-reset/*`, `/auth/mfa/*`, `/admin/*`, `/consent/history`, `/onboarding/*`, typed profile endpoints |
| 10 | Frontend | consumed in P4 |
| 11 | Intelligence | none |
| 12 | Security/privacy | closes R-03, R-04, R-05, R-07, R-08; step-up MFA for sensitive actions |
| 13 | Clinical governance | none (policy texts reviewed by legal in M6.4) |
| 14 | Unit tests | token/MFA logic, policy evaluation, role guard |
| 15 | Integration tests | consent seed on fresh DB |
| 16 | E2E tests | logout, reset, MFA, lockdown, consent centre, onboarding journeys |
| 17 | Perf/reliability | argon2 cost vs latency check; rate-limit store in Redis |
| 18 | Acceptance | requirement ACs; fresh-environment consent demo |
| 19 | Exit | R-03/04/07/08 closed in risk register |
| 20 | Risks | breaking existing clients (none yet); consent text legal review lag |
| 21 | DoD | Standard exit gate |

### P2 — Health data foundation, provenance and data rights

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P2 Health data foundation & data rights |
| 2 | Objective | Every record is provenance-classified, revision-tracked, standardised, de-duplicable, visible in a complete timeline, exportable and deletable. |
| 3 | Capabilities | Provenance taxonomy, revisions, standards, duplicates, timeline completion, OpenAPI/idempotency, export/deletion/retention/closure |
| 4 | Requirements | HDF-*, TML-*, CON-007, DAT-001, DAT-003..006, DAT-020..025, DAT-030, DAT-031, DAT-040, SEC-060, OPS-002, GOV-015..017, IDN-038..040, IDN-075, IDN-076, NFR-005, NFR-006, MED-003, MED-006, MED-020, MED-040 |
| 5 | Components | all record modules, health-timeline, new data-rights module, export/deletion workers |
| 6 | Dependencies | P0; M1.1 (for M2.6) |
| 7 | Sequence | M2.1 → (M2.2, M2.3, M2.4, M2.5 in parallel) → M2.6 → M2.7 |
| 8 | DB changes | provenance columns; `RecordRevision` (or per-table history); `Measurement.updatedAt`; BP pairing; vocab/unit tables; duplicate candidates; export/deletion job tables; retention registry. All additive, with backfills |
| 9 | API changes | provenance fields in responses; `/health/*/history`; timeline filters; `/data-rights/export`, `/data-rights/deletion`; OpenAPI published |
| 10 | Frontend | consumed in P4 (M4.6) |
| 11 | Intelligence | units/terminology normalisation helpers shared with Python (contract) |
| 12 | Security/privacy | export links expiring & audited; deletion verification; data inventory |
| 13 | Clinical governance | vocabularies reviewed (M2.3 uses GOV process once P3 exists; interim reviewed list) |
| 14 | Unit tests | revision writer, unit conversions, duplicate rules |
| 15 | Integration tests | deletion across DB + storage + queues |
| 16 | E2E tests | correction history per record type; export completeness; deletion leaves zero rows; timeline filters |
| 17 | Perf/reliability | timeline benchmark after new branches; export job on 10k-record fixture |
| 18 | Acceptance | requirement ACs; "delete account" demo leaves no residue |
| 19 | Exit | TD-09, TD-10, TD-11, TD-12 closed |
| 20 | Risks | migration on existing dev data; DD-022 delay (mitigate: start with unit registry) |
| 21 | DoD | Standard exit gate |

### P3 — Clinical governance and safety foundation

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P3 Clinical governance & safety |
| 2 | Objective | Nothing medical reaches users without a reviewed, versioned source; deterministic safety rules exist before any condition, pregnancy or AI feature. |
| 3 | Capabilities | Evidence sources, content model & CMS, review workflow, rule/relationship registry, safety engine & emergency guidance, governance packs |
| 4 | Requirements | GOV-010, GOV-011, GOV-020..024, GOV-030, GOV-031, GOV-040..042, SAF-001, SAF-002, SAF-004..007, SAF-010..013, CXI-040, CXI-041, CND-GEN-004, condition governance rows (CND-*-024/015/016/011/013/014, ADN-011), PRG-059, FND-005, INT-039 |
| 5 | Components | new content, rules-registry, safety modules; admin console (minimal) |
| 6 | Dependencies | M1.4 (roles) |
| 7 | Sequence | M3.1 → M3.2 → M3.3 → M3.4 → M3.5 (packs continue per module) |
| 8 | DB changes | EvidenceSource, ContentItem(+versions, reviews), Rule(+versions), Relationship(+versions), SafetyRule, GovernancePack |
| 9 | API changes | `/content/*` (published only), `/admin/content/*`, `/admin/rules/*`, internal rule lookup |
| 10 | Frontend | admin console screens |
| 11 | Intelligence | Python reads rule versions from payloads (no direct DB) |
| 12 | Security/privacy | reviewer roles; no AI service account write access |
| 13 | Clinical governance | **core of the phase**: reviewer sourcing (DD-047), review cadence |
| 14 | Unit tests | lifecycle state machine, rule evaluation |
| 15 | Integration tests | services resolve rules by id@version |
| 16 | E2E tests | publish blocked without review; retire hides content; safety rule fires and shows guidance |
| 17 | Perf/reliability | rule evaluation latency budget on write paths |
| 18 | Acceptance | first packs (migraine, PCOS, reproductive estimates) signed |
| 19 | Exit | safety engine live on existing entry types |
| 20 | Risks | clinical reviewer availability (DD-047) is the critical path for P7–P13 |
| 21 | DoD | Standard exit gate + signed governance records |

### P4 — Web application v1

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P4 Web application v1 |
| 2 | Objective | A real, accessible Next.js application over the existing APIs. Every screen is backed by working endpoints. |
| 3 | Capabilities | Auth, onboarding, profile, consent centre, records, timeline, dashboard & quick log, data rights, security centre |
| 4 | Requirements | FND-020, REP-001, INP-001, INP-010..014, INP-030, INP-031, TML-015, TML-017, PAH-022, PLT-001, PLT-020..026, NFR-004, CON-008, MED-023 |
| 5 | Components | `frontend/web`, `packages/ui`, `packages/api-client` |
| 6 | Dependencies | M1.1, M2.6 (contract), M1.3, M1.6, M2.5, M2.7 |
| 7 | Sequence | M4.1 → (M4.2, M4.3) → M4.4 → M4.5 → M4.6 |
| 8 | DB changes | dashboard customisation table (PAH-022) |
| 9 | API changes | `/experience` basic (defaults + customisation) |
| 10 | Frontend | **core of the phase** |
| 11 | Intelligence | none |
| 12 | Security/privacy | no-store caching, CSP, no trackers, privacy-safe error reporting |
| 13 | Clinical governance | UI copy review for estimates and disclaimers |
| 14 | Unit tests | component tests |
| 15 | Integration tests | client ↔ API contract tests |
| 16 | E2E tests | Playwright journeys J1–J4, J9; axe checks |
| 17 | Perf/reliability | Core Web Vitals budget |
| 18 | Acceptance | journeys demonstrable on synthetic data |
| 19 | Exit | **Gate G1** |
| 20 | Risks | scope creep into later-phase features; keep strictly to existing APIs |
| 21 | DoD | Standard exit gate + accessibility audit |

### P5 — Secure documents and laboratory intelligence

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P5 Secure documents & lab intelligence |
| 2 | Objective | Production-grade document storage and extraction quality; labs become trendable confirmed history. |
| 3 | Capabilities | Encrypted object storage, AV scanning, classification, tables/dates, calibrated confidence, evaluation, review UI, lab history & trends |
| 4 | Requirements | DOC-001, DOC-004..010, DOC-022..029, DOC-050..055, DOC-060..063, SEC-014, SEC-020..022, INP-040, INP-041, IDN-010, IDN-011, HDF-032, FND-013 |
| 5 | Components | private-storage adapter, medical-documents, document-processing, new lab-results, FastAPI extraction |
| 6 | Dependencies | ADR-013, M2.3, M4.1 |
| 7 | Sequence | M5.1 → M5.2 → M5.3 → M5.4 → M5.5; M5.6 (real-world extraction hardening, added 2026-12-09) after M5.4 and M6.4; M5.7 (condition mentions in documents, added 2026-12-13) after the condition modules M10.3 to M10.9 |
| 8 | DB changes | document tags, MEDICAL_CERTIFICATE, lab test code mapping, document event log, extraction confidence fields |
| 9 | API changes | `/health/lab-results*`, document tags, document history |
| 10 | Frontend | upload, review with page evidence, lab charts |
| 11 | Intelligence | table/date extraction, classifier, calibration, evaluation harness |
| 12 | Security/privacy | closes R-06; KMS; AV scan |
| 13 | Clinical governance | lab terminology mapping reviewed |
| 14 | Unit tests | parsers, unit mapping |
| 15 | Integration tests | storage adapter against real object store (local emulator) |
| 16 | E2E tests | upload → extract → review → confirm → trend |
| 17 | Perf/reliability | extraction throughput; retry/failure states |
| 18 | Acceptance | eval thresholds met (DD-024) |
| 19 | Exit | R-06 closed |
| 20 | Risks | OCR quality on regional lab formats; handwritten docs |
| 21 | DoD | Standard exit gate + eval report |

### P6 — Real-data readiness

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P6 Real-data readiness |
| 2 | Objective | Meet security, recovery, incident and legal prerequisites before any real health data. |
| 3 | Capabilities | Threat model, external assessment, backups/PITR/restore, incident response, DPDP review, vendor assessment, observability & deployment |
| 4 | Requirements | SEC-017, SEC-030, SEC-041, SEC-050, SEC-051, SEC-070, OPS-004, OPS-006, OPS-020..022, OPS-040..044, DAT-027, DAT-028, GOV-013, GOV-018, IDN-073 |
| 5 | Components | infrastructure, CI/CD, monitoring stack |
| 6 | Dependencies | P1, P2 (M2.7), M3.4, M5.1, M0.5 |
| 7 | Sequence | M6.1 ∥ M6.2 ∥ M6.4 → M6.3 → M6.5 |
| 8 | DB changes | audit partitioning (R-10) if needed |
| 9 | API changes | none |
| 10 | Frontend | privacy notice, consent texts (legal-reviewed) |
| 11 | Intelligence | service hardening, network isolation |
| 12 | Security/privacy | **core of the phase** |
| 13 | Clinical governance | safety content reviewed for launch scope |
| 14 | Unit tests | n/a |
| 15 | Integration tests | restore drill into isolated env |
| 16 | E2E tests | smoke suite against staging |
| 17 | Perf/reliability | baseline load test; alert tests |
| 18 | Acceptance | assessment report with no open critical/high; restore drill passed; legal sign-off |
| 19 | Exit | **Gate G2** |
| 20 | Risks | legal review lead time; cloud/region decision (DD-053) |
| 21 | DoD | Standard exit gate + signed G2 checklist |

### P7 — Deterministic intelligence and reproductive health completion

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P7 Deterministic intelligence & reproductive |
| 2 | Objective | Evidence-linked findings infrastructure; reproductive predictions actually generated; complete cycle & fertility experience. |
| 3 | Capabilities | Findings store, recalculation, intelligence monitoring, prediction jobs, cycle analytics, cycle-day logging, fertility/TTC |
| 4 | Requirements | INT-001..007, INT-020, INT-040, REP-003..012, REP-030..039, FER-*, OPS-025, OPS-030, GOV-033, HDF-022, DAT-008, FND-033, FND-035, NFR-007, TEC-003 |
| 5 | Components | new findings module, prediction-jobs worker, cycle-predictions, FastAPI reproductive endpoint |
| 6 | Dependencies | M2.1, M3.3 (approved methods), M1.3 (consent), M4.3 |
| 7 | Sequence | M7.1 → M7.2 → M7.3 → M7.4 (needs M10.1) → M7.5 |
| 8 | DB changes | Finding table; CyclePrediction supersession + evidence; outbox event types; TTC journey tables |
| 9 | API changes | `/health/findings`, `/health/cycles/analysis`, `/health/fertility/*` |
| 10 | Frontend | calendar, trends, fertility views, BBT chart |
| 11 | Intelligence | fill `engine.py`; endpoint; golden tests; method approval |
| 12 | Security/privacy | CYCLE_PREDICTION consent; TTC sensitive fields |
| 13 | Clinical governance | ovulation/fertile-window methods approved (GOV-030) |
| 14 | Unit tests | findings writer, supersession |
| 15 | Integration tests | NestJS ↔ Python contract |
| 16 | E2E tests | cycle edit → recalculation → new prediction; consent off → none |
| 17 | Perf/reliability | job latency; LLM-off chaos test |
| 18 | Acceptance | REP/FER ACs |
| 19 | Exit | TD-03 closed |
| 20 | Risks | method approval timing |
| 21 | DoD | Standard exit gate |

### P8 — Notifications, reminders and follow-ups

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P8 Notifications & follow-ups |
| 2 | Objective | Respectful, user-controlled reminders and check-ins with a separate safety path. |
| 3 | Capabilities | Notification infra, medication reminders, check-ins, inactivity handling, safety separation |
| 4 | Requirements | NOT-*, PRO-001, PRO-002, PRO-004, PRO-005, PRO-010, PRO-011, PRO-020, PRO-030, MED-030..035, MED-053, FER-012, WEL-036, INT-006, INP-104 |
| 5 | Components | notifications module, scheduler workers, email/push adapters |
| 6 | Dependencies | M0.5, M3.4 |
| 7 | Sequence | M8.1 → (M8.2, M8.3) → M8.4 |
| 8 | DB changes | NotificationPreference, NotificationJob, DeliveryLog, CheckInSchedule |
| 9 | API changes | `/notifications/*`, `/check-ins/*` |
| 10 | Frontend | inbox, settings, reminder actions |
| 11 | Intelligence | none |
| 12 | Security/privacy | privacy-safe templates; push token handling |
| 13 | Clinical governance | safety escalation content reviewed |
| 14 | Unit tests | quiet hours, caps, dedupe with fake clock |
| 15 | Integration tests | delivery adapters |
| 16 | E2E tests | schedule → remind → mark taken → dose log |
| 17 | Perf/reliability | scheduler under load; exactly-once-ish delivery |
| 18 | Acceptance | NOT/MED/PRO ACs |
| 19 | Exit | architecture test: no write path to schedules |
| 20 | Risks | push provider choice (DD-034) |
| 21 | DoD | Standard exit gate |

### P9 — Clinical connection: sharing, reports and discovery

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P9 Clinical connection |
| 2 | Objective | Patient-controlled clinician access, doctor-ready reports and trustworthy discovery. |
| 3 | Capabilities | Share API, access log, six-digit codes, PDF reports, directory & verification, nearby discovery |
| 4 | Requirements | CON-012, CON-020..029, TML-021, CLN-*, GOV-060, DAT-002, FER-015, FER-016, FND-014, FND-015 |
| 5 | Components | sharing, reports worker, directory, verification ops |
| 6 | Dependencies | M1.3, M2.6, M1.4; DD-006, DD-008, DD-038, DD-052 |
| 7 | Sequence | M9.1 → M9.2 → M9.3 → M9.4 → M9.5 |
| 8 | DB changes | AccessCode, share scope granularity, Report, DoctorProfile, Verification |
| 9 | API changes | `/sharing/*`, `/sharing/codes/*`, `/reports/*`, `/directory/*` |
| 10 | Frontend | share wizard, access log, clinician code page, report builder, directory |
| 11 | Intelligence | report sections from findings |
| 12 | Security/privacy | code brute-force protection; MFA step-up; minimal location |
| 13 | Clinical governance | credential evidence standards |
| 14 | Unit tests | code generation/hashing, scope evaluation |
| 15 | Integration tests | PDF rendering |
| 16 | E2E tests | share → access → revoke → denied; code flows |
| 17 | Perf/reliability | PDF job timing |
| 18 | Acceptance | CON/CLN ACs |
| 19 | Exit | shared routes reachable through API (closes audit finding) |
| 20 | Risks | clinician identity model (DD-006) |
| 21 | DoD | Standard exit gate |

### P10 — Lifestyle records and condition intelligence modules

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P10 Lifestyle & condition modules |
| 2 | Objective | Shared wellness records plus seven specialised, governed condition experiences. |
| 3 | Capabilities | Sleep, stress, mood/energy, food, hydration, activity; migraine, PCOS, thyroid, endometriosis, adenomyosis, PMDD, menopause |
| 4 | Requirements | WEL-001, WEL-002, WEL-009, WEL-010, WEL-020, WEL-030, WEL-031, CND-* (except governance rows in P3), TML-003, TML-004, INP-015..018, INP-020, DAT-007, FND-010, FND-024 |
| 5 | Components | wellness module, conditions/* modules |
| 6 | Dependencies | M2.3, M3.5 per condition, M7.1, M5.5 (PCOS/thyroid) |
| 7 | Sequence | M10.1 → M10.2 → migraine → PCOS → thyroid → endometriosis → adenomyosis → PMDD → menopause. Rationale: migraine and PCOS exercise the most cross-condition relationships and are the vision's leading example (L1520); thyroid reuses labs; PMDD needs the mature crisis path |
| 8 | DB changes | typed tables per condition; wellness tables |
| 9 | API changes | `/health/wellness/*`, `/health/conditions/{name}/*` |
| 10 | Frontend | condition dashboards, entry forms, reports |
| 11 | Intelligence | condition trends as findings |
| 12 | Security/privacy | sensitive categories (journal, vaginal symptoms) excluded from shares/AI by default |
| 13 | Clinical governance | signed pack per module |
| 14 | Unit tests | validation per entity |
| 15 | Integration tests | findings per condition |
| 16 | E2E tests | module journeys; safety rules |
| 17 | Perf/reliability | timeline with all branches benchmark |
| 18 | Acceptance | module ACs |
| 19 | Exit | each module released only with pack |
| 20 | Risks | scope size: modules may ship incrementally |
| 21 | DoD | Standard exit gate per module |

### P11 — Cross-Condition Intelligence Engine

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P11 Cross-condition engine |
| 2 | Objective | Evidence-linked, non-causal cross-domain observations from approved relationships. |
| 3 | Capabilities | Data layer, normalisation, features, methods, insights UI, interactive analytics, approved relationship set |
| 4 | Requirements | CXI-*, INT-003, INP-080..084, TML-019, CLN-026, FND-012, FND-031, FND-032, condition association rows (CND-*-013/007/008/020), MED-041 |
| 5 | Components | findings module, Python CXI package |
| 6 | Dependencies | M7.1, M3.3, M10.3, M10.4 |
| 7 | Sequence | M11.1 → M11.2 → M11.3 → M11.4 → M11.5 |
| 8 | DB changes | finding types, relationship references |
| 9 | API changes | `/health/insights*` |
| 10 | Frontend | insight detail ("how calculated", "what this doesn't show"), date ranges, comparisons |
| 11 | Intelligence | **core of the phase** (pandas/NumPy/SciPy added) |
| 12 | Security/privacy | CROSS_CONDITION_INTELLIGENCE consent |
| 13 | Clinical governance | each relationship reviewed with statistical method (DD-028) |
| 14 | Unit tests | method golden tests |
| 15 | Integration tests | contract tests |
| 16 | E2E tests | synthetic scenario per relationship |
| 17 | Perf/reliability | recompute cost per user |
| 18 | Acceptance | CXI ACs; zero causal language |
| 19 | Exit | CXI-062 resolved or explicitly left blocked |
| 20 | Risks | small-n false patterns (mitigate: minimum data rules) |
| 21 | DoD | Standard exit gate |

### P12 — Pregnancy, postpartum, motherhood and dependents

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P12 Life stages |
| 2 | Objective | Continuous life-stage experience with safe pregnancy/postpartum support and an isolated dependent model. |
| 3 | Capabilities | Life-stage engine, pregnancy journey/tools/education, postpartum & feeding, dependents & baby records |
| 4 | Requirements | LSX-*, PRG-* (except PRG-059 in P3), PPM-*, IDN-050..060, IDN-074, SAF-003, TML-005, CXI-061, INP-019, WEL-006, WEL-023, FND-004, FND-011, FND-016, FND-025 |
| 5 | Components | life-stage, pregnancy, postpartum, dependents modules |
| 6 | Dependencies | M1.6, M3.4, M3.5, M8.1; DD-003, DD-004, DD-019..021 |
| 7 | Sequence | M12.1 → M12.2 → (M12.3, M12.4) → M12.5 → M12.6 |
| 8 | DB changes | Pregnancy, Delivery, FeedingLog, Dependent, GuardianRelationship, dependent-owned records |
| 9 | API changes | `/life-stage`, `/health/pregnancy/*`, `/health/postpartum/*`, `/dependents/*` |
| 10 | Frontend | pregnancy dashboard, tools, dependent switcher |
| 11 | Intelligence | gestational age, maternal measurement trends |
| 12 | Security/privacy | dependent isolation; journal/photo protection |
| 13 | Clinical governance | obstetric review of rules and content |
| 14 | Unit tests | gestational age golden tests |
| 15 | Integration tests | transition side-effects (jobs cancelled) |
| 16 | E2E tests | full journey TTC→pregnancy→postpartum; pregnancy-ended path; dependent isolation |
| 17 | Perf/reliability | timer accuracy on devices |
| 18 | Acceptance | LSX/PRG/PPM ACs |
| 19 | Exit | safety rules 100% tested |
| 20 | Risks | clinical liability; guardian legal model |
| 21 | DoD | Standard exit gate |

### P13 — FEMME AI and hybrid orchestration

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P13 FEMME AI |
| 2 | Objective | A permission-aware, evidence-grounded, evaluated assistant that never weakens deterministic or safety layers. |
| 3 | Capabilities | AI platform & privacy, orchestrator & retrieval, safety & evaluation, assistant, conversational logging, controlled actions, multilingual |
| 4 | Requirements | AI-001..029, AI-039..052, AI-060..063, AI-070..074, AI-080, AI-081, AI-090..097, INT-010..015, INT-035..037, INT-041, INT-042, HDF-012, HDF-061, INP-003, INP-070, INP-110, CXI-042..044, CON-031, MED-050..052, MED-054, DAT-026, OPS-023, FND-034, FND-042 |
| 5 | Components | ai-orchestrator, ai-tools, conversation/memory stores, eval harness, provider adapter |
| 6 | Dependencies | P6 (G2), M7.1, M3.4, M11.4 (for pattern explanations); DD-029..031 |
| 7 | Sequence | M13.1 → M13.2 → M13.3 → M13.4 → M13.5 → M13.6 → M13.7 |
| 8 | DB changes | Conversation, Message (retention-bound), MemoryItem, ToolInvocation, EvalRun |
| 9 | API changes | `/assistant/*` (streaming), `/assistant/memory`, `/assistant/drafts/{id}/confirm` |
| 10 | Frontend | chat, sources panel, confirmation cards, memory settings |
| 11 | Intelligence | orchestrator calls deterministic analyses; no LLM computations |
| 12 | Security/privacy | minimisation, injection defences, provider DPA (SEC-050), audit |
| 13 | Clinical governance | safety suite reviewed by clinicians; glossary content |
| 14 | Unit tests | policy, tool guards |
| 15 | Integration tests | provider adapter with fake LLM; retrieval with seeded multi-user data |
| 16 | E2E tests | AI-002 golden cases; draft→confirm→record |
| 17 | Perf/reliability | latency/cost budgets; provider-outage chaos |
| 18 | Acceptance | eval thresholds met; zero critical safety failures; zero cross-user leakage |
| 19 | Exit | eval gate enforced in CI |
| 20 | Risks | model behaviour drift; cost; residency |
| 21 | DoD | Standard exit gate + eval report |

### P14 — PAHE and proactive intelligence

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P14 PAHE & proactive |
| 2 | Objective | The experience adapts to her predictably and transparently; proactive support is record-supported and easy to dismiss. |
| 3 | Capabilities | Preference store, adaptive experience, evaluation, proactive observations, AI–PAHE integration |
| 4 | Requirements | PAH-* (except PAH-022, PAH-026, PAH-041), PRO-003, PRO-040..047, ANL-020, INT-038, INT-050, INT-051, INP-021, INP-100..103, INP-105, FND-017, FND-018, FND-036, FND-038 |
| 5 | Components | pahe module, proactive engine |
| 6 | Dependencies | M4.5, M8.1, M11.4, M13.4; DD-032, DD-033 |
| 7 | Sequence | M14.1 → M14.2 → M14.3; M14.4 after M11.4; M14.5 after M13.4 |
| 8 | DB changes | Preference(+provenance), InteractionEvent (consented), AdaptationLog |
| 9 | API changes | `/experience`, `/preferences`, `/experience/reset`, `/experience/revert/{id}` |
| 10 | Frontend | adaptive dashboard, "why this changed", controls |
| 11 | Intelligence | deterministic adaptation rules |
| 12 | Security/privacy | engagement data separated from health data |
| 13 | Clinical governance | safety pinning reviewed |
| 14 | Unit tests | stability thresholds |
| 15 | Integration tests | resolver with preferences |
| 16 | E2E tests | reset/revert; safety visible in every layout |
| 17 | Perf/reliability | resolver latency |
| 18 | Acceptance | PAH/PRO ACs |
| 19 | Exit | no proactive message without current findings |
| 20 | Risks | feeling of surveillance; mitigate by defaults off for behaviour signals |
| 21 | DoD | Standard exit gate |

### P15 — Mobile, offline and multimodal input

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P15 Mobile, offline & multimodal |
| 2 | Objective | iOS/Android apps on the same foundation, usable offline, with voice and image input. |
| 3 | Capabilities | Expo foundation, parity, offline sync, voice, image |
| 4 | Requirements | PLT-010..016, AI-030..038, AI-064, INP-002, INP-050, FND-020 (mobile) |
| 5 | Components | `mobile/`, sync API, STT/TTS and vision adapters |
| 6 | Dependencies | M2.6, ADR-012, M13.5 (voice), M13.3 (image) |
| 7 | Sequence | M15.1 → M15.2 → M15.3 → (M15.4, M15.5). **Can start in parallel after P4** if capacity allows (see PHASE-DEPENDENCIES) |
| 8 | DB changes | idempotency keys, sync versions, voice/image storage classes |
| 9 | API changes | `/sync/batch`, upload of voice/images |
| 10 | Frontend | mobile app |
| 11 | Intelligence | STT/vision through orchestrator |
| 12 | Security/privacy | secure storage, encrypted offline cache, voice/image retention |
| 13 | Clinical governance | image/voice eval reviewed |
| 14 | Unit tests | sync reducer, conflict logic |
| 15 | Integration tests | sync replay idempotency |
| 16 | E2E tests | Detox/Maestro journeys; airplane-mode tests |
| 17 | Perf/reliability | battery and data usage budgets |
| 18 | Acceptance | PLT/AI modality ACs |
| 19 | Exit | store review readiness |
| 20 | Risks | app-store health-data policies |
| 21 | DoD | Standard exit gate |

### P16 — Integrations and interoperability

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P16 Integrations |
| 2 | Objective | Source-aware imports that never overwrite or masquerade as confirmed data. |
| 3 | Capabilities | Framework, HealthKit/Health Connect, wearables, labs/providers/FHIR, ABDM |
| 4 | Requirements | IOP-*, INP-060, HDF-035, HDF-051, BEH-053, OPS-024 |
| 5 | Components | integrations/* connectors, mapper, provenance |
| 6 | Dependencies | M2.1, M2.4, M15.1; DD-039..041 |
| 7 | Sequence | M16.1 → M16.2 → M16.3 → M16.4 → M16.5 (blocked) |
| 8 | DB changes | ConnectedSource, ImportProvenance, ImportRun |
| 9 | API changes | `/integrations/*` |
| 10 | Frontend | connected sources settings |
| 11 | Intelligence | imported data in analyses with provenance weighting |
| 12 | Security/privacy | per-source consent, minimal scopes, vendor assessment |
| 13 | Clinical governance | mapping reviews (lab codes) |
| 14 | Unit tests | mappers |
| 15 | Integration tests | sandbox APIs |
| 16 | E2E tests | import → duplicate candidate → reconcile; revoke |
| 17 | Perf/reliability | sync backoff; failure recovery |
| 18 | Acceptance | IOP ACs |
| 19 | Exit | ABDM eligibility recorded (or remains blocked) |
| 20 | Risks | third-party API changes |
| 21 | DoD | Standard exit gate |

### P17 — Digital behaviour and wellness intelligence

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P17 Behaviour & wellness intelligence |
| 2 | Objective | Opt-in routine understanding that informs, never diagnoses; reviewed wellness content. |
| 3 | Capabilities | Signal collection, baseline/change engine, wellness suggestions & resources |
| 4 | Requirements | BEH-*, CON-006 (activation), WEL-003..005, WEL-007, WEL-021, WEL-022, WEL-024, WEL-025, WEL-032..035, WEL-037 |
| 5 | Components | mobile collectors, behaviour module, Python baselines |
| 6 | Dependencies | M15.1, M11.3, M3.2; DD-035..037 |
| 7 | Sequence | M17.1 → M17.2; M17.3 independent after M10.1 |
| 8 | DB changes | BehaviourObservation family (separate tables) |
| 9 | API changes | `/behaviour/*` uploads, settings |
| 10 | Frontend | permission flows, observations |
| 11 | Intelligence | baselines, change detection |
| 12 | Security/privacy | per-signal consent; aggregation; no covert monitoring |
| 13 | Clinical governance | wording reviewed; no inference rules |
| 14 | Unit tests | change detection |
| 15 | Integration tests | platform collectors |
| 16 | E2E tests | consent revoke removes from AI context |
| 17 | Perf/reliability | battery impact |
| 18 | Acceptance | BEH/WEL ACs |
| 19 | Exit | privacy review of collectors |
| 20 | Risks | iOS entitlement feasibility (DD-036) |
| 21 | DoD | Standard exit gate |

### P18 — Community and social ecosystem

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P18 Community |
| 2 | Objective | Supportive community that never leaks health data or grants medical access. |
| 3 | Capabilities | Social profiles/graph, communities & moderation, messaging, partner & trusted-person sharing |
| 4 | Requirements | COM-*, CON-030, GOV-050, FND-028 |
| 5 | Components | community module (separate schema), moderation tooling |
| 6 | Dependencies | M1.4, M3.4, M9.1; DD-046 |
| 7 | Sequence | M18.1 → M18.2 → M18.3; M18.4 after M9.1 |
| 8 | DB changes | `social` schema |
| 9 | API changes | `/community/*`, `/messages/*`, `/partners/*` |
| 10 | Frontend | feeds, communities, DMs |
| 11 | Intelligence | none (moderation ML only via P19) |
| 12 | Security/privacy | anonymity, re-identification review, CON-030 regression suite |
| 13 | Clinical governance | educational posts reviewed; crisis routing |
| 14 | Unit tests | graph permissions |
| 15 | Integration tests | moderation queue |
| 16 | E2E tests | social edge never authorises health access |
| 17 | Perf/reliability | feed performance |
| 18 | Acceptance | COM ACs |
| 19 | Exit | moderation SLA met in beta |
| 20 | Risks | harmful content; legal intermediary obligations |
| 21 | DoD | Standard exit gate |

### P19 — Validated machine learning

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P19 Validated ML |
| 2 | Objective | Introduce ML only where data, evaluation and governance support it. |
| 3 | Capabilities | ML governance, registry, candidate models |
| 4 | Requirements | INT-030..032, CXI-029 (ML part) |
| 5 | Components | model registry, training pipelines (offline), Python serving |
| 6 | Dependencies | M11.5, M13.3, sufficient consented data (RESEARCH/ANALYTICS purposes) |
| 7 | Sequence | M19.1 → M19.2 (per model) |
| 8 | DB changes | ModelVersion, EvaluationResult |
| 9 | API changes | none user-facing beyond findings provenance |
| 10 | Frontend | model provenance in finding detail |
| 11 | Intelligence | **core of the phase** |
| 12 | Security/privacy | training only on consented, de-identified data |
| 13 | Clinical governance | model sign-off |
| 14 | Unit tests | feature pipelines |
| 15 | Integration tests | serving contracts |
| 16 | E2E tests | fallback to deterministic when model unavailable |
| 17 | Perf/reliability | drift monitoring |
| 18 | Acceptance | model cards + thresholds |
| 19 | Exit | only VALIDATED models user-facing |
| 20 | Risks | bias, small datasets |
| 21 | DoD | Standard exit gate |

### P20 — Scale, continuous assurance and expansion

| # | Field | Content |
|---|---|---|
| 1 | ID / name | P20 Scale & continuous assurance |
| 2 | Objective | Launch at scale with continuously verified security, recovery, quality and language coverage. |
| 3 | Capabilities | Load/performance, DR drills, reassessments, analytics, regional languages, production validation |
| 4 | Requirements | NFR-003, OPS-010, ANL-001, ANL-002, ANL-030, ANL-040, PLT-030, PLT-031, AI-027, FND-043, FND-044 |
| 5 | Components | infra, analytics pipeline, translation workflow |
| 6 | Dependencies | G2; DD-012, DD-044, DD-054 |
| 7 | Sequence | M20.1 ∥ M20.2 ∥ M20.3 ∥ M20.4 → M20.5 |
| 8 | DB changes | partitioning, read replicas |
| 9 | API changes | none |
| 10 | Frontend | language packs |
| 11 | Intelligence | quality dashboards |
| 12 | Security/privacy | periodic pentests, key rotation drills |
| 13 | Clinical governance | translation review per language |
| 14 | Unit tests | n/a |
| 15 | Integration tests | analytics privacy tests |
| 16 | E2E tests | production smoke and synthetic monitoring |
| 17 | Perf/reliability | **core**: load, soak, chaos, DR |
| 18 | Acceptance | targets met; usability study vs journeys |
| 19 | Exit | **Gate G3** |
| 20 | Risks | cost; operational load |
| 21 | DoD | Standard exit gate + PV evidence per launched capability |

## 5. Explicit deferrals

There are no requirements without assignment (see COVERAGE-REPORT). The following are **assigned but blocked** on decisions:

- CXI-062 → DD-027
- IOP-016 / M16.5 → DD-041

Decisions that gate milestones are listed in [DEFERRED-DECISIONS.md](DEFERRED-DECISIONS.md) with the milestone each one blocks.
