# 02 — Consent, Permissions, Access Control, Sharing and Audit

Source: FEMME.md §12 *Secure sharing* (L960–L979), §16 trusted-person rule (L1221), §22 privacy items (L1443–L1453), §27 principles 6–8, §34.3 (L2699–L2702), FEMME AI §10 (L3504–L3520).
Architecture: [02-backend-data.md §Identity/Consent](../architecture/02-backend-data.md). Existing ADRs: ADR-002, ADR-003, ADR-004 in [DECISIONS.md](../engineering/DECISIONS.md).

## 1. Scope

This spec covers who may access which of her records, for what purpose, under which consent, for how long, and with what record of it. It includes patient-controlled clinical sharing (six-digit codes), consent versioning, AI and device permissions, and the invariant that social relationships never confer medical access.

## 2. Security invariants (non-negotiable)

These describe the current implementation and must hold for every future module:

1. **The owner is resolved server-side.** `ownerId` comes from a database lookup of the resource, never from the client (`access-control.service.ts` contract).
2. **Authorisation runs inside the same transaction** as the protected read or write (ADR-002).
3. **Consent and share rows are locked** (`SELECT … FOR UPDATE`) during authorisation. A concurrent revocation or withdrawal waits and then takes effect, so there is no time-of-check/time-of-use gap.
4. **Purpose, scope, status, acceptance, expiry, revocation and consent** are all checked. Any failure denies the request.
5. **Denials do not reveal that a record exists.** Services return 404.
6. **Every grant is audited inside the transaction.** Every denial is audited on an independent connection, so it survives rollback.
7. **Shared access is read-only** until action-level permissions are explicitly designed (DD-007).
8. **Only an explicit `SharePermission`** (or a future dependent/guardian grant) authorises a non-owner patient account; staff are authorised only by a break-glass `StaffAccessGrant` through `AccessControlService.authorizeBreakGlass` (M1.4, ADR-038), never through a share or a patient session. Friend, follow, partner, family and community links never do.
9. **Consent decisions are append-only.** Withdrawal is a new decision, never an update.
10. **AI, analytics, research and device-signal purposes** each require their own consent.

## 3. Key workflows

1. **Consent centre.** She sees every purpose with its policy version, current decision, and the date each decision was made. She can grant or withdraw, and must re-consent when a new policy version is published.
2. **Patient-initiated share.** She chooses a recipient (by code or account), a purpose, scopes (from the scope registry) and an expiry. The share becomes active, and she can revoke it at any time.
3. **Six-digit code, patient-generated.** She generates a code bound to a share draft (purpose, scopes, expiry). The clinician redeems it within its time window and gains read access to that scope only.
4. **Six-digit code, doctor-requested.** The clinician requests access and gets a code. She approves in-app, choosing or adjusting scopes and expiry. Codes never grant access without her approval.
5. **Access history.** She sees who accessed what, when, and under which share.

## 4. Requirements

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| CON-001 | Explicit consent per purpose, tied to a versioned policy. Decisions are append-only. | L1443 | Grant creates a decision row linked to the active policy version; prior decisions never mutate | — | M1.3 | TS — `consent.service.ts`, e2e `consent`, `consent-locking` |
| CON-002 | Consent withdrawal takes effect immediately for all subsequent processing, including in-flight transactions that acquire the lock after withdrawal. | L1443; ENG | Concurrent withdraw-vs-authorise test denies post-withdrawal access | CON-001 | M1.3 | TS — e2e `consent-locking` |
| CON-003 | Consent policy bootstrap: initial policies are created by a reviewed, versioned migration or seed and activated by an authorised admin. A fresh environment has every required purpose ACTIVE. | ENG | Fresh DB after migrations lists ACTIVE policies for all registered purposes; activation is audited | GOV-001 | M1.3 | TS — owner-approved interpretation (2026-12-05, ADR-033/034): migration `20261205130100` seeds a DRAFT placeholder policy (NOT LEGALLY REVIEWED) for every registered purpose; the audited `consent:admin bootstrap` activates every CURRENT purpose in development/test (PLANNED purposes stay DRAFT by design); production activation requires legally reviewed text via `import-reviewed` + `activate`; interim CLI stands in for the GOV-001 admin role until M1.4. Evidence: e2e `consent-bootstrap` (fresh database from empty, audited activation/retirement, operator allow-list, production refusal, concurrent bootstrap) and a live run of the built CLI (M1.3) |
| CON-004 | Consent centre: list purposes, policy text and version, current decision and full decision history; re-consent prompt on new version. | L1443, L1453 | API returns history ordered by time; new policy version yields RECONSENT_REQUIRED until re-granted | CON-001 | M1.3 | TS — `GET /consent/centre` (every purpose: description, current policy text/version/review state, decision state from `checkConsent`, history newest first, grant/withdraw actions, unavailable features), `GET /consent/policies/:id` (exact text she saw); new version yields RECONSENT_REQUIRED until re-granted; e2e `consent-centre` (M1.3) |
| CON-005 | User-controlled AI access: separate consent for AI assistance, AI memory retention and per-category inclusion (reproductive, conditions, documents, behaviour…). Kept as the original source requirement; split on 2026-12-05 (owner-approved, ADR-032). Parent of CON-041, CON-042. | L1447, L3504-3506 | AI retrieval excludes categories without consent (AI-020 test) | CON-001, CON-041, CON-042 | M13.2 | TS — 2026-12-18 (M13.2; [record](../engineering/OWNER-DECISION-M13.2.md)): built and tested as far as the milestone goes; the parts named in the acceptance request remain (safety layer M13.3, assistant M13.4) |
| CON-041 | AI consent purposes exist as separate, versioned, revocable permissions: AI health assistance and cross-condition intelligence (CURRENT), AI memory retention and per-category AI access (PLANNED, DRAFT until their features ship). Derived from CON-005 on 2026-12-05. | L1447, L3504-3506 | Registry lists the four AI purposes; CURRENT ones can be granted, withdrawn and re-consented through the consent centre with enforcement agreeing; PLANNED ones keep DRAFT policies and administration refuses to activate them | CON-001, CON-004 | M1.3 | TS — `consent-purposes.ts` (unit `consent-purposes`), e2e `consent-centre` (grant/withdraw/re-consent, AI_HEALTH_ASSISTANCE production path, agreement with `AccessControlService`), e2e `consent-bootstrap` (PLANNED activation refused) (M1.3) |
| CON-042 | AI retrieval and AI context exclude every purpose and data category without current consent, and withdrawal removes it from subsequent AI context. Derived from CON-005 on 2026-12-05. | L1447, L3504-3506 | AI retrieval excludes categories without consent (AI-020 test); withdrawal mid-conversation removes the category from the next turn's context | CON-041, AI-020 | M13.2 | AC — accepted 2026-12-18 (owner, M13.2; [record](../engineering/OWNER-DECISION-M13.2.md)); within scope: synthetic data, no model, no screens |
| CON-006 | Separate permissions for wearable, device-usage and behavioural information. Kept as the original source requirement; split on 2026-12-05 (owner-approved, ADR-032). Parent of CON-043, CON-044, CON-045. | L3518 | Distinct purposes; revoking one stops only that collection and removes it from AI context | CON-001, CON-043, CON-044, CON-045 | M17.1 | IP — original acceptance criteria unchanged; met when CON-043 (M1.3, TS), CON-044 (M16.1, PL) and CON-045 (M17.1, PL) are all TS. Was assigned to M1.3 until 2026-12-05 |
| CON-043 | Wearable data, device usage and behavioural signals are three distinct consent purposes under their own consent type (DEVICE_DATA_PROCESSING), registered now and DRAFT until their collection features ship. Derived from CON-006 on 2026-12-05. | L3518 | Three distinct purposes with DRAFT placeholder policies after migration; administration refuses to activate them; consent centre shows them as not yet available | CON-001 | M1.3 | TS — registry + migrations `20261205130000`/`20261205130100`; unit `consent-purposes`; e2e `consent-bootstrap` (seeded DRAFT, PLANNED activation refused) and `consent-centre` (NOT_YET_AVAILABLE) (M1.3) |
| CON-044 | Revoking wearable-data consent stops wearable collection only, and removes wearable data from AI context. Derived from CON-006 on 2026-12-05. | L3518 | Revocation e2e: wearable sync stops; other purposes unaffected; wearable data excluded from AI context | CON-043, IOP-044 | M16.1 | PL |
| CON-045 | Revoking device-usage or behavioural-signal consent stops only that collection, and removes it from AI context. Derived from CON-006 on 2026-12-05. | L3518 | Revocation e2e per signal type: collection stops; other purposes unaffected; data excluded from AI context | CON-043 | M17.1 | PL |
| CON-007 | Granular permissions: a registry of permission scopes per health domain, validated centrally. Scopes are never free-form. | L1445 | Unknown scope rejected; scopes cover every domain introduced (registry check in CI) | — | M1.3 | TS — `permission-scopes.ts`, unit spec |
| CON-008 | Transparent explanation of what each consent covers, why it is needed and the consequence of refusal. | L3514 | Each policy has summary + full text; UI shows impact of withdrawal before confirming | CON-004 | M4.2 | IP — `ConsentPolicy.summary/policyText` |
| CON-010 | Ownership-based access control, enforced in-transaction for every health record read or write. | L1451 | Cross-user read/write returns 404 for every `/health/*` route (generated test matrix) | — | M1.1 | TS — `AccessControlService.authorize`, e2e `access-control` |
| CON-011 | Each woman has a clearly defined health-data ownership boundary. Friends, partners or family never gain access merely by being connected. | L2699-2702 | Authorisation code paths accept only owner, share or guardian grants (code review + test) | CON-010 | M1.1 | TS — `AccessControlService.authorize` grants only RESOURCE_OWNER or SHARED_PERMISSION (code review 2026-12-05); every other path denied in `access-control.service.spec.ts` and `test/access-control.e2e-spec.ts` (passing in the M1.1 run); guardian grants do not exist yet (M12.6) |
| CON-012 | Share lifecycle includes suspension: deactivation, compromise lockdown and dependent transfers suspend shares without deleting them. | ENG | Suspended share denies access; resumable by owner; audited | CON-020 | M9.1 | IP — `SUSPENDED` status (denied as `PERMISSION_SUSPENDED`) applied by account lockdown (M1.2, e2e `account-lockdown`); owner resume and deactivation/transfer suspension not built |
| CON-020 | Patient-controlled sharing: the owner creates, views, edits (narrow only) and ends shares. The recipient accepts before use. | L960, L977 | Share create/accept/list/revoke API e2e; only owner can create; recipient cannot widen | CON-010 | M9.1 | IP — `SharePermission` model + authorisation + `PermissionLifecycleService.revokePermission`; no HTTP API |
| CON-021 | Patient-generated six-digit access code bound to purpose, scopes and expiry. Single use, short TTL, attempt-limited, stored hashed. | L961 | Code redemption e2e; brute-force lockout after N attempts (N in DD-008); expired/used codes fail | CON-020 | M9.2 | PL |
| CON-022 | Doctor-requested six-digit access code. Access requires explicit patient approval in-app. | L963 | Request without approval grants nothing; approval creates scoped share | CON-021 | M9.2 | PL |
| CON-023 | Time-limited access with automatic expiry. | L969-971 | Expired share denies (clock-controlled test); expiry job marks status EXPIRED | CON-020 | M9.1 | TS (enforcement) — expiry check in `authorize`; e2e `access-control` |
| CON-024 | Revocation takes effect immediately and coordinates with in-flight reads via row lock. | L973 | Revoke-during-read test: reads after revoke denied | CON-020 | M9.1 | TS — `permission-lifecycle.service.ts`, e2e `permission-locking` |
| CON-025 | Purpose-specific permissions (e.g. CLINICAL_CARE). A share is valid only for its purpose. | L965 | Purpose mismatch denies | CON-020 | M9.1 | TS — purpose check in `authorize` |
| CON-026 | Selected record scope: she picks the domains (and optionally date ranges / specific documents) to share. | L967 | Out-of-scope reads denied; date-range and document-level scoping per DD-009 | CON-007 | M9.1 | IP — domain scopes enforced; date/document granularity PL |
| CON-027 | Access history shown to the owner: who, what scope, which records, when, under which share. | L975 | Owner-facing access-log API returns entries from `AuditEvent` filtered to her resources | SEC-040 | M9.1 | IP — audit rows exist; no owner-facing API |
| CON-046 | Staff break-glass access to her records appears in her own access history: who, when, which grant and justification, which records. | ENG; L1419 | Access-log API lists break-glass reads of her records from audit events (grant ID, kind, staff identity per policy, justification), and nothing about other people | CON-027, GOV-025 | M9.1 | PL |
| CON-028 | The patient remains in control: she can revoke at any time; recipients cannot re-share, export or act on her behalf. | L977 | Recipient re-share/export endpoints return 403; revoke always available | CON-024 | M9.1 | IP — shared access read-only (`INSUFFICIENT_ACTION_PERMISSION`) |
| CON-029 | Scope boundary: clinician access is patient-controlled viewing, not a hospital- or doctor-side patient-management system. | L979 | No clinician-side record-editing or patient-roster features in roadmap without a new ADR | — | M9.1 | IM — documented boundary |
| CON-030 | A friendship, follow, relationship or community membership never grants medical-record access. All health sharing requires separate explicit permission. | L1221 | Regression suite: every social edge type yields denial for every scope | CON-011 | M18.1 | IM — by construction |
| CON-031 | Explicit approval before sensitive health information is shared, including when FEMME AI performs the action. | L3520 | AI share action requires a confirmation step the AI cannot complete itself (AI-070) | AI-070 | M13.6 | PL |
| CON-040 | Every access decision (grant and deny) is audited with actor, resource, purpose, scope and reason, without storing raw health data. | L1453 | Audit rows for all decisions; metadata excludes free-text health content (privacy test) | — | M1.4 | TS — `audit.service.ts`, `access-control.service.ts`; break-glass allow/deny audited with grant and justification, staff actions with `staffActorId` (M1.4, e2e `break-glass`) |

## 5. Edge cases

- Several shares exist for the same owner, recipient and purpose: the most recent ACTIVE one applies. A REVOKED newest share with an older ACTIVE share must deny, so revocation is never undone by mistake. This needs a dedicated test (DD-010).
- Consent policy retired with no successor: the purpose returns `NO_ACTIVE_POLICY` and gated features show a clear state, never a silent failure.
- A clock-skewed expiry is evaluated on the database server time.
- The recipient's account is deleted: the share is revoked automatically.
- Code redemption racing two clinicians: the first wins and the code is invalidated.

## 6. Layer responsibilities

| Layer | Responsibility |
|---|---|
| Backend | `consent`, `access-control`, `audit` (existing); new `sharing` controller/service (create, accept, codes, list, revoke, access log) |
| Database | `ConsentPolicy`, `HealthConsent`, `SharePermission`, `AuditEvent` (existing); new `AccessCode` (hashed, ttl, attempts), share scope granularity columns; backfill and NOT NULL for `purposeKey`/`policyId` (TD-12) |
| API | `/consent/*` (existing); `/sharing/*` (new); `/sharing/access-log` |
| Frontend | consent centre, share wizard, active shares list, access log, code entry page for clinicians |
| Privacy/safety | rate limits on code redemption; MFA step-up for creating shares when MFA enrolled |

## 7. Tests

The existing e2e suites `consent`, `consent-locking`, `consent-policy-locking`, `access-control` and `permission-locking` pass (2026-12-04). To add: code brute-force tests, share lifecycle e2e, social-edge regression suite, an access-log privacy test, and a generated cross-user matrix over all routes.

## 8. Open questions

DD-006 clinician identity (account vs guest code session) · DD-007 action-level permissions for recipients · DD-008 code length/attempt policy · DD-009 date-range/document-level scope granularity · DD-010 multi-share precedence rule.
