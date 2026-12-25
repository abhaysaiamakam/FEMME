# 02 — Backend, Database, Health-Record Model, Identity, Consent, Audit and Timeline

Legend: **[V]** verified · **[P]** proposed · **[O]** open. Requirements: [01](../product/01-identity-account.md), [02](../product/02-consent-access-sharing.md), [06](../product/06-health-data-foundation.md), [08](../product/08-medications.md).

## 3. Backend modular architecture

| Aspect | Detail |
|---|---|
| Purpose | Single authority for APIs, authentication, authorisation, consent, business workflows, persistence and orchestration (TEC-002). |
| Style | NestJS modular monolith, one module per domain under `backend/src/modules` [V]. No microservices without an ADR. |
| Existing modules [V] | identity, authentication, consent, access-control, audit, health-profile, medical-conditions, health-events, symptom-entries, cycle-records, cycle-predictions, reproductive-observations, medications (+schedules, doses, reactions), measurements, medical-documents, document-processing, private-storage, health-timeline, email |
| Planned modules [P] | sessions/mfa, sharing (+access codes), lab-results, findings, prediction-jobs, wellness, conditions/<name>, life-stage, pregnancy, postpartum, dependents, notifications, check-ins, reports, directory, pahe, ai-orchestrator, ai-tools, integrations/<source>, behaviour, community, moderation, admin, content (CMS), rules-registry, data-rights (export/deletion/retention) |
| Module rules | A module owns its tables; cross-module reads go through exported services, never raw queries into another module's tables. The timeline query is the documented exception (read-only SQL view, ADR-008). Every service method that touches health data opens `prisma.$transaction` and calls `AccessControlService.authorize(tx, …)` first. |
| Interfaces | REST/JSON under `/auth`, `/consent`, `/health/*` [V]; OpenAPI generated from the build (`docs/api/openapi.json`, `openapi-staff.json`; diff check `npm run openapi:check`) [V M2.6]; optional `Idempotency-Key` on the 17 health-record creates (ADR-054) [V M2.6]; adaptive onboarding `/onboarding/*`, `/health/profile/me/modules` and `/experience` with code registries for journeys and modules and owner-only choice tables (ADR-056) [V M1.6]; internal HTTP to Python with service token [V]; BullMQ jobs [V]. |
| Failure handling | Typed Nest exceptions; transactions roll back on error; denial audits written outside the rolled-back transaction [V]. Global `ApiExceptionFilter` returns `{statusCode, error, message, requestId}`; unknown errors become generic 500s with details only in redacted logs [V M0.5]. Request context (`X-Request-ID`) via `AsyncLocalStorage` [V M0.5]. |
| Security | JWT bearer access token bound to `AuthSession`; refresh rotation via httpOnly SameSite=strict cookie scoped to `/auth` [V]; rate limiting, headers, CORS [V M1.1]; password reset, TOTP MFA, step-up and lockdown [V M1.2]. |
| Testing | Unit (Vitest, mocked Prisma) beside code; e2e against `femme_test` DB with a safety guard that refuses any other database [V]. |
| Status | Implemented & tested for the modules listed [V]; build green since M0.1. |

## 4. Database architecture

| Aspect | Detail |
|---|---|
| Engine | PostgreSQL 17 via Prisma 7 with `@prisma/adapter-pg` (pool max 10) [V]. |
| Schema | Single schema `public`, 26 models, 30 enums [V]. Migrations are forward-only, timestamped, in `backend/prisma/migrations` [V]. |
| Conventions | cuid IDs; `userId` owner FK with `onDelete: Cascade` on every health model [V]; composite `(id, userId)` FK where cross-record links must stay same-owner [V for ReproductiveObservation→CycleRecord; P for others, R-14]. |
| Migration policy [P] | Expand → backfill → contract; no destructive migration without an approved ADR and a backup; every migration is tested on a copy of the staging data volume; the migration history is recorded in the milestone evidence. |
| Planned additions [P] | revision/history tables (HDF-020), provenance class & channel columns (HDF-010), findings store (INT-020), rule/relationship registry (GOV-030), content registry (GOV-010), access codes (CON-021), notification tables (NOT-*), import provenance (IOP-030), dependents (IDN-050), condition-module tables, behaviour observations (BEH-048, separate tables), community schema (separate schema `social` [P] to keep health data apart). |
| Data classification [P] | Each table is tagged as health / personal / operational / social (GOV-015). This drives export, deletion, retention and AI eligibility. |

## 5. Health-record data model

```mermaid
erDiagram
  User ||--o| HealthProfile : has
  User ||--o{ MedicalCondition : owns
  User ||--o{ SymptomEntry : owns
  User ||--o{ HealthEvent : owns
  User ||--o{ CycleRecord : owns
  CycleRecord ||--o{ ReproductiveObservation : "same-owner FK"
  CycleRecord ||--o{ CyclePrediction : "source cycle"
  User ||--o{ Medication : owns
  Medication ||--o{ MedicationSchedule : has
  Medication ||--o{ MedicationDoseLog : has
  Medication ||--o{ MedicationReaction : has
  User ||--o{ Measurement : owns
  User ||--o{ MedicalDocument : owns
  MedicalDocument ||--o{ DocumentExtraction : has
  DocumentExtraction ||--o{ DocumentObservation : yields
  DocumentObservation ||--o{ DocumentObservationReview : "review history"
  DocumentObservation ||--o| LaboratoryResult : "confirmed into"
  MedicalCondition ||--o{ SymptomEntry : tags
  MedicalCondition ||--o{ Medication : tags
  MedicalCondition ||--o{ LaboratoryResult : tags
  User ||--o{ HealthConsent : decides
  ConsentPolicy ||--o{ HealthConsent : versions
  User ||--o{ SharePermission : "owner / recipient"
  User ||--o{ AuditEvent : actor
```

All entities above are [V]. Common record envelope [V partial → P complete]: `id`, `userId`, `source`, `verification`, `createdAt`, `updatedAt`, plus domain fields. The planned envelope adds `channel`, `provenanceClass`, `domain`, revision linkage and import provenance (HDF-002..HDF-006, IOP-030).

## 6. Identity and permission architecture

| Aspect | Detail |
|---|---|
| Components [V] | `IdentityService` (register, verify, resend), `EmailVerificationService` (hashed single-use tokens), `AuthenticationService` (login, refresh rotation, family reuse detection), `JwtStrategy` (validates session not revoked/rotated/expired, account ACTIVE + verified, email match). |
| Token model [V] | Access JWT (issuer/audience checked) carrying `sub`, `email`, `sid`; refresh token random 48 bytes, SHA-256 hashed in `AuthSession`, rotated on each refresh; reuse of a rotated token revokes the family. |
| Implemented [V M1.1] | `POST /auth/logout`, `GET /auth/sessions`, `DELETE /auth/sessions[/:id]` (session = token family, SERIALIZABLE revocation, ADR-024); enumeration-safe register/login (ADR-025); Redis-backed rate limiting (ADR-026). |
| Implemented [V M1.2] | `POST /auth/password-reset/request|confirm` (`PasswordResetToken`, hashed, 30 min, single use; reset revokes all sessions; MFA accounts also need a second factor; email-only reset starts a recovery hold, ADR-029); `GET /auth/mfa`, `POST /auth/mfa/totp/setup|confirm`, `/auth/mfa/step-up`, `/auth/mfa/recovery-codes`, `/auth/mfa/disable` (`MfaTotpFactor` encrypted secret, `MfaRecoveryCode` keyed hashes, ADR-028); `POST /auth/login` returns `{mfaRequired, mfaToken}` for enrolled accounts and `POST /auth/login/mfa` completes it (`MfaLoginChallenge`); `AuthSession.mfaVerifiedAt` for step-up; `POST /auth/lockdown` (`User.lockedDownAt`, share `SUSPENDED`). Migrations `20261205120000_account_recovery_mfa`, `20261205121000_mfa_failure_lockout` (additive) |
| Consent [V M1.3] | One purpose registry (`consent-purposes.ts`: 8 CURRENT, 5 PLANNED) feeding access purposes; DRAFT placeholder policies seeded per purpose (NOT LEGALLY REVIEWED); `ConsentPolicy.reviewStatus`/attestation/`isLegacy`/`contentSha256` with immutability trigger; `HealthConsent.policyContentSha256` pins the text shown; append-only decision trigger; NOT NULL `policyId`/`purposeKey` after legacy backfill (ADR-033, ADR-035). `GET /consent/centre`, `GET /consent/policies/:id`. Interim audited `consent:admin` CLI (ADR-034). Migrations `20261205130000_consent_device_data_type`, `20261205130100_consent_policy_governance` (+ rollback in `prisma/rollback/`) |
| Staff [V M1.4] | `StaffAccount` (separate identity, encrypted TOTP), `StaffInvitation`, `StaffSession` (30 min), `StaffRoleAssignment` (immutable, revoke once), `StaffAccessGrant` (break-glass: constraints for limits and separation of duties, write-once trigger), `StaffAccessReview` (append-only), `AuditEvent.staffActorId` + append-only audit trigger. Module `src/modules/staff/` (`/staff/auth`, `/staff/admin/staff`, `/staff/support/accounts`, `/staff/audit-events`, `/staff/access-grants`, `/staff/access-reviews`, `/staff/consent-policies`); CLI `pnpm staff:admin bootstrap-admin`, and `reissue-admin-invitation` to recover a lost first-administrator invitation (only while that administrator is the sole one, still invited and never enrolled; M0.5). An invitation is always issued in the same transaction as the account it belongs to. Migration `20261205140000_staff_access_and_audit_review` (+ rollback) |
| Provenance [V M2.1] | Information class derived from `source` + `verification` (`health-records/provenance.ts`, ADR-041), mirrored by `femme_provenance_valid()` with a CHECK per health table; `InputChannel` set only by server workflows (`WORKFLOW_PROVENANCE`); guard trigger keeps source/channel immutable and verification forward-only; no provenance defaults. `health-record-registry.ts` classifies every table (ADR-042). Responses carry a derived `provenance` object; timeline rows carry class and channel; extracted document values carry `evidence` with their review state. Migration `20261205150000_provenance_taxonomy` (+ rollback) |
| Proposed [P] | mobile refresh transport (ADR-012 [O]); dependent/guardian authorisation (IDN-053). |
| Failure handling | Refresh races serialised; concurrent refresh returns 503 retryable [V]. |
| Testing | 3 unit specs + `authentication.e2e-spec.ts` [V]; enumeration timing tests [P]. |

## 7. Consent and audit architecture

| Aspect | Detail |
|---|---|
| Consent [V] | `ConsentPolicy` (type, purposeKey, version, status DRAFT/ACTIVE/RETIRED) and append-only `HealthConsent` decisions. `ConsentService.checkConsent(owner, type, purposeKey, tx)` coordinates via row locks (`consent-locks.ts`). |
| Purposes [V] | PERSONAL_HEALTH_MANAGEMENT, CLINICAL_CARE, CYCLE_PREDICTION, DOCUMENT_REVIEW, AI_HEALTH_ASSISTANCE, CROSS_CONDITION_INTELLIGENCE, ANALYTICS, RESEARCH (`access-purposes.ts`). Planned [P]: AI_MEMORY, IMAGE_ANALYSIS, VOICE_PROCESSING, DEVICE_SIGNALS_*, WEARABLE_IMPORT_*, PERSONALISATION_SIGNALS, NOTIFICATIONS_MARKETING (none planned), COMMUNITY. |
| Scopes [V] | PROFILE, REPRODUCTIVE_HEALTH, CONDITIONS, SYMPTOMS, MEDICATIONS, MEASUREMENTS, LAB_RESULTS, MEDICAL_DOCUMENTS, PREGNANCY, HEALTH_TIMELINE, INTELLIGENCE_INSIGHTS (`permission-scopes.ts`). Planned [P]: WELLNESS, CONDITION_<X>, DEPENDENT_<scope>, BEHAVIOUR. |
| Audit [V] | `AuditService.record(input, tx?)`; grants written in the protected transaction; denials written on an independent connection. Metadata excludes raw health data. |
| Bootstrap gap | No policy creation path → R-08 → CON-003 (M1.3). |

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant G as JwtAuthGuard
  participant S as Domain service
  participant DB as PostgreSQL (tx)
  participant AC as AccessControlService
  participant CS as ConsentService
  participant AU as AuditService
  C->>G: request + Bearer token
  G->>DB: load AuthSession (not revoked/rotated/expired) + user ACTIVE/verified
  G-->>S: actorId
  S->>DB: BEGIN; load resource → ownerId (server-side)
  S->>AC: authorize(tx, actor, owner, scope, purpose, action)
  alt actor == owner
    AC->>CS: checkConsent if purpose requires (row lock)
  else non-owner
    AC->>DB: SELECT SharePermission FOR UPDATE (purpose, status, accepted, expiry, scope)
    AC->>CS: checkConsent if purpose requires (row lock)
  end
  alt granted
    AC->>AU: record ACCESS_GRANTED (same tx)
    S->>DB: perform read/write; COMMIT
    S-->>C: 200/201
  else denied
    AC->>AU: record ACCESS_DENIED (independent connection)
    S->>DB: ROLLBACK
    S-->>C: 404 (resource) / 403 (collection)
  end
```

## 8. Unified timeline architecture

| Aspect | Detail |
|---|---|
| Purpose | Shared chronological view over all source records, never a copy (ADR-008). |
| Implementation [V] | `health-timeline.query.ts`: `UNION ALL` over HealthEvent, MedicalCondition (×2), SymptomEntry (×2), CycleRecord (×2), ReproductiveObservation, CyclePrediction (opt-in), Medication (×3), MedicationSchedule (×2), MedicationDoseLog, MedicationReaction (×2), Measurement, LaboratoryResult (×2), MedicalDocument (×2), DocumentObservationReview → 23 event types. Cursor (versioned, owner- and filter-bound) pagination; supporting indexes from migration `20261123231529`. |
| Filters | date range, types [V]; condition, symptom, domain [P M2.5]. |
| Extension rule | Each new record type adds a branch, an index and an e2e assertion in the same milestone. |
| Sharing [P] | Recipient timeline filtered by scopes per branch (TML-021). |
| Performance | Benchmarks in `backend/benchmarks/` [V]. If a derived index table is introduced for scale, it must be rebuildable, deletable with the user, and never authoritative. |

## Core health-record flow

```mermaid
flowchart LR
  A[Client request] --> B[DTO validation whitelist]
  B --> C[JwtAuthGuard + session check]
  C --> D[Service: tx begin]
  D --> E[Resolve owner from DB]
  E --> F[AccessControl.authorize + consent]
  F -->|deny| X[Audit deny · 404/403]
  F -->|grant| G[Domain validation e.g. calendar dates, same-owner links]
  G --> H[Write record with server-set provenance]
  H --> I[Audit event in tx]
  I --> J[Outbox / staleness event in tx P]
  J --> K[Commit]
  K --> L[Response serialised e.g. YYYY-MM-DD]
  K -.-> M[Async: recalculation, notifications P]
```
