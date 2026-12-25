# 05 — Frontend (Web & Mobile), Integrations and Offline Synchronisation

Legend: **[V]** verified · **[P]** proposed · **[O]** open. **No client code exists today [V].** Requirements: [09](../product/09-input-channels.md), [16](../product/16-integrations-platform.md), [13](../product/13-behaviour-intelligence.md).

## 2. Frontend architecture

### Web (Next.js, React, TypeScript, Tailwind) [P]

| Aspect | Detail |
|---|---|
| Location | `frontend/web` (new). The repository becomes a pnpm workspace (ADR-014 [O]: workspace layout). |
| Rendering | App Router. Server components for static and content pages. Authenticated health data is fetched client-side or by server components using the user's token. Health data is never put in a CDN cache or ISR (`Cache-Control: no-store` on health routes). |
| Auth | Access token in memory. The refresh token stays in the httpOnly SameSite=strict cookie scoped to `/auth` [V backend]. Silent refresh on 401. |
| API client | Generated from OpenAPI (M2.6); shared `packages/api-client`. |
| Design system | Tailwind + accessible component library (shared `packages/ui`). WCAG 2.2 AA tokens (contrast, focus, motion) (PLT-020..026). Charts have table alternatives (PLT-021). |
| i18n | Message catalogues from M4.1. Clinical strings come from the content registry with per-language review (PLT-031). |
| State | Server-state cache (e.g. query library). No persistence of health data in localStorage. |
| Security | CSP, no third-party trackers or ads (SEC-061), privacy-safe error reporting (no PII/health in breadcrumbs). |
| Testing | Component tests, Playwright e2e against the seeded API, axe accessibility in CI, visual regression for charts. |

### Mobile (React Native + Expo) [P]

| Aspect | Detail |
|---|---|
| Location | `mobile/` (new), sharing `packages/api-client`, domain types and validation schemas with web. |
| Auth | Refresh token in platform secure storage. The transport needs a backend change (ADR-012 [O]). Biometric unlock optional. |
| Native capabilities | Push (DD-034), camera for documents and images, microphone for voice (M15.4), HealthKit/Health Connect (M16.2), usage stats (Android, M17.1). Each is behind its own consent and runtime permission. |
| Offline | See §18. |

## 17. Integration architecture [P]

```mermaid
flowchart LR
  SRC["Source (HealthKit · Health Connect · wearable API · lab · FHIR · ABDM)"] --> CON["Connector (per source)<br/>auth · scopes · cursor"]
  CON --> RAW[("Import staging: raw payload (encrypted, short retention)")]
  RAW --> MAP["Mapper → FEMME record types<br/>units (HDF-031) · terminology (HDF-030)"]
  MAP --> PROV["Import provenance<br/>source system · original id · import date · event date ·<br/>original value/unit · transformation · sync status"]
  PROV --> DUP{"Duplicate / conflict check (HDF-050)"}
  DUP -->|new| REC[("Records: provenance IMPORTED")]
  DUP -->|candidate| QUEUE["Reconciliation queue (user decides)"]
  CON --> HIST[("Import history · failures · retries")]
```

Rules:

- One connector module per source.
- Consent is per source and data type (IOP-023).
- Revoking consent stops the connector and applies her keep/remove choice (IOP-044).
- Imports never set CLINICIAN_CONFIRMED (IOP-031).
- Device-side sources (HealthKit, Health Connect) are read on the device and uploaded through the same mapper API.
- ABDM is blocked until eligibility is confirmed (DD-041).

## 18. Offline and synchronisation architecture [P]

```mermaid
sequenceDiagram
  participant App as Mobile app (offline)
  participant LS as Encrypted local store
  participant API as Sync API
  participant DB as PostgreSQL
  App->>LS: create entry with client UUID + idempotency key + device clock
  Note over LS: pending queue visible to user (PLT-012)
  App->>API: when online: POST /sync/batch (ordered ops, idempotency keys, base versions)
  API->>DB: per op: authorise → validate → upsert by idempotency key (no duplicates)
  alt server version changed since base
    API-->>App: conflict {op, server state}
    App->>App: user resolves (keep mine / keep server / merge)
  else ok
    API-->>App: applied {server ids, versions}
  end
```

- **Supported offline types:** per DD-043.
- **Rejected operations:** an op rejected by validation stays in the queue with a reason.
- **Clock skew:** handled using server receive time plus her stated event time.
- **Sign-out:** wipes the local store (PLT-016).
