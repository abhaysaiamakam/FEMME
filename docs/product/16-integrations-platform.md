# 16 — Integrations & Interoperability; Offline, Accessibility and Multilingual Platform

Source: FEMME.md §19 (L1298–L1337), §20 (L1338–L1369), §35.3–35.5 (L2774–L2831). Standards (§35.1–35.2) are in [06](06-health-data-foundation.md). The behaviour signals that come through health platforms are in [13](13-behaviour-intelligence.md).
Architecture: [05-clients-integrations-offline.md](../architecture/05-clients-integrations-offline.md).

## 1. Integrations

Every source is a **connected source** with:

- its own consent;
- a sync cursor and sync status;
- an import history;
- a revocation path.

Imported data is stored as **IMPORTED** records with full provenance. It never overwrites user-entered records (HDF-021), and it is never shown as clinician-confirmed (L2813). Reconciliation with manual entries uses HDF-050..052.

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| IOP-001 | FEMME connects with the health information users already collect elsewhere. | L1298-1307 | Integration framework supports pluggable sources | — | M16.1 | PL |
| IOP-010 | Apple Health / HealthKit, where supported. | L1309, L2777 | iOS read of approved types (sleep, activity, weight, cycle per DD-039) with per-type permission | M15.1 | M16.2 | PL |
| IOP-011 | Android Health Connect, where supported. | L1311, L2779 | Android read of approved types | M15.1 | M16.2 | PL |
| IOP-012 | Supported wearables / wearable providers. | L1313, L2781 | Provider list per DD-040; OAuth with minimal scopes | IOP-040 | M16.3 | PL |
| IOP-013 | Relevant activity and sleep sources. | L1315 | Sleep/activity mapped to WEL records with provenance | WEL-030 | M16.2 | PL |
| IOP-014 | Laboratory partnerships / laboratory systems. | L1317, L2783 | Partner lab results imported as IMPORTED, reviewable | DOC-050 | M16.4 | PL |
| IOP-015 | Healthcare integrations, healthcare providers and approved medical record systems. | L1319, L2785-2787 | Provider integration via FHIR where available | IOP-017 | M16.4 | PL |
| IOP-016 | ABDM-compatible integration where eligible and approved. | L1321, L2789 | Eligibility and approval documented before build; consent artefacts per ABDM | DD-041 | M16.5 | BL — blocked on eligibility/approval (DD-041) |
| IOP-017 | Supported FHIR-based integrations where appropriate. | L2791 | FHIR resource mapping for supported types; round-trip tests | HDF-034 | M16.4 | PL |
| IOP-018 | Interoperability scope lists potential future integrations; each requires a decision before build. | L2774-2775 | Integration intake checklist (security, consent, provenance, value) | SEC-051 | M16.1 | PL |
| IOP-020 | Connected capabilities: imported measurements, sleep, activity and relevant health observations. | L1322-1329 | Mappers for each type into existing record models | IOP-030 | M16.2 | PL |
| IOP-021 | Imports become part of the unified health history. | L1331 | Imported records appear in timeline with IMPORTED badge | TML-016 | M16.2 | PL |
| IOP-022 | Source-aware records. | L1333 | Source system shown everywhere the record appears | IOP-030 | M16.2 | PL |
| IOP-023 | User-controlled permissions per source and data type. | L1335 | Toggle per source/type; revoke stops sync | CON-006 | M16.1 | PL |
| IOP-024 | Imported records keep their source and are never confused with manual or clinician-confirmed information. | L1337 | Provenance class IMPORTED immutable unless she confirms (→ USER_CONFIRMED) | HDF-010 | M16.1 | PL |
| IOP-030 | Imported records preserve source system, original identifier, import date, event date, units, original value, transformation details, verification status and synchronisation status. | L2792-2811 | All fields required on import provenance table | HDF-004 | M16.1 | PL |
| IOP-031 | Imported information never automatically becomes clinician-confirmed. | L2813 | No code path sets CLINICIAN_CONFIRMED from import (test) | IOP-024 | M16.1 | PL |
| IOP-040 | Controlled imports (explicit start, scoped types, rate-limited). | L2814-2817 | Import jobs require active consent; per-source quotas | OPS-001 | M16.1 | PL |
| IOP-041 | Duplicate detection on import. | L2819 | = HDF-050/051 for imported data | HDF-051 | M16.1 | PL |
| IOP-042 | Updates from source (changed/deleted upstream records). | L2821 | Upstream change updates the IMPORTED record version; user overrides preserved | HDF-020 | M16.1 | PL |
| IOP-043 | Conflict handling between source and user edits. | L2823 | Conflict queue; user decides; never silent overwrite | HDF-052 | M16.1 | PL |
| IOP-044 | Revoked integration permissions stop sync and (per her choice) remove or keep imported data. | L2825 | Revocation e2e with both choices | DAT-020 | M16.1 | PL |
| IOP-045 | Failed synchronisation recovery (retries, resumable cursors, alerts). | L2827 | Retry with backoff; resume from cursor; failure metric (OPS-020) | OPS-020 | M16.1 | PL |
| IOP-046 | Import history. | L2829 | Per-source import log visible to her | IOP-040 | M16.1 | PL |
| IOP-047 | She can review and manage connected data sources. | L2831 | Connected-sources settings page | IOP-023 | M16.1 | PL |

## 2. Offline, accessibility and multilingual

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| PLT-001 | Usable across devices, connectivity conditions and accessibility needs. | L1338-1339 | Supported device/browser matrix (DD-042); a11y and offline criteria below | — | M4.1 | PL |
| PLT-010 | Offline symptom logging. | L1340-1341 | Symptom quick-log works in airplane mode on mobile | M15.1 | M15.3 | PL |
| PLT-011 | Offline recording of supported health entries (cycle, observations, mood, medication intake, pain, sleep). | L1343 | Supported-type list per DD-043 works offline | PLT-010 | M15.3 | PL |
| PLT-012 | Local pending changes, visible to her, stored encrypted on device. | L1345 | Pending queue UI; device storage encrypted (PLT-016) | PLT-016 | M15.3 | PL |
| PLT-013 | Synchronisation when connectivity returns, using idempotent client-generated IDs. Kept as the original source requirement; server half split off on 2026-12-08 (owner-approved M2.9 plan D1, ADR-032) as PLT-017. Parent of PLT-017. | L1347 | Replayed sync creates no duplicates (idempotency key test) | OPS-002, PLT-017 | M15.3 | PL — original acceptance criterion preserved; the client half stays here (M15.3) |
| PLT-017 | A replayed offline create, update or delete changes nothing twice, for the whole offline window. Derived from PLT-013 on 2026-12-08. | L1347 | e2e: each supported type replayed, also at the same moment; no duplicate and no second change | OPS-002 | M2.9 | AC — accepted 2026-12-08 (owner, M2.9; [record](../engineering/OWNER-DECISION-M2.9.md)); e2e `offline-create`, `offline-change`, `offline-queue`; day-to-day entries only; synthetic data only |
| PLT-014 | Conflict handling (server changed while offline). Kept as the original source requirement; server half split off on 2026-12-08 (owner-approved M2.9 plan D1, ADR-032) as PLT-018. Parent of PLT-018. | L1349 | Conflict surfaced to user; no silent overwrite | HDF-021, PLT-018 | M15.3 | PL — original acceptance criterion preserved; the client half stays here (M15.3) |
| PLT-018 | An offline change to a record changed meanwhile is refused with a named conflict; nothing is overwritten. Derived from PLT-014 on 2026-12-08. | L1349 | e2e: missing or stale base revision refused for update and delete; a deleted record is not recreated | HDF-021 | M2.9 | AC — accepted 2026-12-08 (owner, M2.9; [record](../engineering/OWNER-DECISION-M2.9.md)); e2e `offline-change`, `offline-queue`; requests that declare themselves offline; the app shows the conflict (M15.3); synthetic data only |
| PLT-015 | Protection against duplicate records. Kept as the original source requirement; server half split off on 2026-12-08 (owner-approved M2.9 plan D1, ADR-032) as PLT-019. Parent of PLT-019. | L1351 | = PLT-013 + HDF-050 | HDF-050, PLT-019 | M15.3 | PL — original acceptance criterion preserved; the client half stays here (M15.3) |
| PLT-019 | Replayed offline operations create no duplicate records, and the existing duplicate detection covers entries made twice. Derived from PLT-015 on 2026-12-08. | L1351 | = PLT-017 + HDF-050 | PLT-017, HDF-050 | M2.9 | AC — accepted 2026-12-08 (owner, M2.9; [record](../engineering/OWNER-DECISION-M2.9.md)); PLT-017 and HDF-050; entries made twice by hand are detected for four types; synthetic data only |
| PLT-016 | Offline data at rest on device is encrypted and cleared on sign-out. | ENG | Secure storage; sign-out wipes cache | — | M15.3 | PL |
| PLT-020 | Accessible navigation (keyboard, focus order, landmarks). | L1352-1353 | WCAG 2.2 AA checks pass (NFR-004) | — | M4.1 | PL |
| PLT-021 | Accessible charts (text alternatives, data tables, non-colour encodings). | L1355 | Every chart has table alternative + aria description | — | M4.4 | PL |
| PLT-022 | Readable typography (scalable text, minimum sizes). | L1357 | Supports 200% zoom / OS font scaling | — | M4.1 | PL |
| PLT-023 | Appropriate contrast. | L1359 | AA contrast ratios in both themes | — | M4.1 | PL |
| PLT-024 | Screen-reader support (VoiceOver, TalkBack, NVDA). | L1361 | Manual SR audit per release | — | M4.1 | PL |
| PLT-025 | Inclusive interaction patterns (large tap targets, no time-limited interactions, plain language). | L1363 | Design-system checklist | — | M4.1 | PL |
| PLT-026 | Responsive mobile experience (web) and native mobile apps. | L1365 | Responsive web breakpoints; Expo apps (M15) | — | M4.1, M15.1 | PL |
| PLT-030 | Multilingual health education and user interactions, with regional languages added as the platform expands. | L1366-1367 | i18n framework from M4.1; languages per DD-044 | — | M20.4 | PL — `preferredLanguage` field only |
| PLT-031 | Medical translations preserve meaning and are reviewed appropriately. | L1369 | Translated clinical content requires reviewer sign-off per language (GOV-011) | GOV-011 | M20.4 | PL |

## 3. Open questions

DD-039 HealthKit data types incl. cycle data · DD-040 wearable providers · DD-041 ABDM eligibility · DD-042 supported devices/browsers · DD-043 offline-capable entry types · DD-044 language roadmap.
