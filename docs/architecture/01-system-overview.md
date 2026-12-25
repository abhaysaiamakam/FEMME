# 01 — System Context and Architecture Overview

Legend: **[V]** verified in the repository (2026-12-04) · **[P]** proposed, not implemented · **[O]** OPEN decision (see [DEFERRED-DECISIONS](../roadmap/DEFERRED-DECISIONS.md)).
Requirements: [product/](../product/README.md). Decisions: [DECISIONS.md](../engineering/DECISIONS.md).

## 1. System context

FEMME serves one primary actor, the woman (account owner), through web and mobile clients. Secondary actors only ever act under her explicit permissions or operator roles:

- clinicians (via shares or codes);
- partners, trusted people and guardians (via shares);
- community members (social domain only);
- operators: admins, clinical reviewers, moderators, credential verifiers.

External systems:

- email (and later push/SMS) providers;
- an LLM provider [P][O DD-030];
- HealthKit / Health Connect / wearables / labs / ABDM / FHIR endpoints [P];
- object storage and KMS [P][O ADR-013];
- maps/directory sources [P][O DD-038].

## 2. Overall architecture

```mermaid
flowchart TB
  subgraph Clients
    WEB["Next.js web app [P]"]
    MOB["Expo mobile app (iOS/Android) [P]"]
    ADM["Admin & clinical-governance console [P]"]
  end

  subgraph Core["NestJS modular monolith [V]"]
    API["HTTP API + validation + auth guard [V]"]
    IAM["identity · authentication [V]"]
    CAC["consent · access-control · audit [V]"]
    REC["health records modules [V]<br/>cycles · observations · symptoms · measurements<br/>medications · conditions · events · documents"]
    TL["health-timeline view [V]"]
    NEW["future modules [P]<br/>sharing · lab-results · conditions/* · pregnancy · dependents<br/>notifications · findings · pahe · ai-orchestrator · integrations · community · admin"]
    OUTBOX["transactional outbox dispatcher [V]"]
  end

  subgraph Async["Redis + BullMQ [V]"]
    Q1["femme-document-processing [V]"]
    QN["prediction · recalculation · notifications · export/deletion · import queues [P]"]
  end

  subgraph Intel["Python FastAPI intelligence service [V partial]"]
    DOCX["document extraction endpoint [V]"]
    REPRO["reproductive library [V] · endpoint [P]"]
    CXI["cross-condition analytics [P]"]
    BEHE["behaviour baseline/change engine [P]"]
  end

  subgraph Data
    PG[("PostgreSQL 17 [V]<br/>authoritative health data")]
    OBJ[("Private storage<br/>local fs [V] → encrypted object storage [P]")]
    RDS[("Redis 7 [V]")]
  end

  LLM["LLM provider [P][O]"]
  EXT["Integrations [P]"]
  MAIL["SMTP / Mailpit (dev) [V]"]

  WEB & MOB --> API
  ADM --> API
  API --> IAM & CAC & REC & TL & NEW
  REC --> PG
  TL --> PG
  CAC --> PG
  REC --> OBJ
  REC --> OUTBOX --> Q1
  Q1 -->|worker, service token| DOCX
  NEW --> QN
  QN --> REPRO & CXI & BEHE
  NEW -->|orchestrator only, minimised context| LLM
  NEW <-->|connectors| EXT
  IAM --> MAIL
  Q1 & QN --- RDS
```

**Invariants** (from TEC-002, ADR-001, ADR-002, ADR-006):

- PostgreSQL is the only authoritative store of health facts.
- Only NestJS authorises, persists and talks to the LLM.
- Python is stateless: it computes and returns results, and never writes the database.
- Every read and write of health data passes `AccessControlService` inside the transaction.

## 3. Verified component inventory

| Component | Location | Notes |
|---|---|---|
| API bootstrap | `backend/src/main.ts` | global `ValidationPipe` (whitelist, forbidNonWhitelisted, transform), cookie-parser, port `PORT` or 4000 |
| Root module | `backend/src/app.module.ts` | Config, Observe (production only), BullMQ root, 17 feature modules |
| Prisma | `backend/prisma/schema.prisma`, 14 migrations | 26 models; client generated to `backend/src/generated/prisma` |
| Intelligence | `intelligence/app/main.py`, `intelligence/app/reproductive/` | FastAPI `/health`, `POST /internal/v1/document-extractions/{extraction_id}`; reproductive library |
| Local infra | `docker-compose.dev.yml` | postgres:17 (127.0.0.1:5433; a separate test server with a 1 GiB limit on 127.0.0.1:5434, R-44), redis:7 with password + AOF (127.0.0.1:6380), mailpit (1025/8025) |
| Tests | `backend/**/__tests__`, `backend/test/*.e2e-spec.ts`, `intelligence/tests` | unit 419, e2e 442, python 65 (pass 2026-12-04) |

## 4. Unified input flow

```mermaid
flowchart LR
  V["Voice [P]"] --> STT["Speech-to-text [P]"] --> NLU
  T["Text chat [P]"] --> NLU["AI intent & entity extraction<br/>(orchestrator) [P]"]
  Q["Quick log [P UI / V API]"] --> SVC
  F["Structured forms [P UI / V API]"] --> SVC
  D["Document upload [V]"] --> EXTR["Extraction pipeline [V]"] --> REVIEW
  I["Image [P]"] --> VIS["Assistive vision [P]"] --> DRAFT
  C["Connected data [P]"] --> MAP["Import mapper + provenance [P]"] --> DUP
  NLU --> DRAFT["Draft structured record<br/>(missing values kept null) [P]"]
  DRAFT --> CONFIRM{"User confirms?"}
  REVIEW{"User reviews values [V]"} -->|confirm/correct| SVC
  CONFIRM -->|yes| SVC
  CONFIRM -->|no| DISCARD["Discard / edit"]
  SVC["Domain service<br/>validation + AccessControl + audit [V]"] --> DUP{"Duplicate candidate? [P]"}
  DUP -->|no| PG[("Authoritative records [V]")]
  DUP -->|possible| REC["Reconciliation queue [P]"] --> PG
  PG --> TLV["Unified timeline view [V]"]
  PG --> STALE["Staleness → recalculation [P]"]
```

Rules: AI-inferred inputs (voice, text, image, document) always pass through a confirmation or review step (HDF-011, HDF-012). User-authored inputs (quick log, forms) save directly. Imports save as IMPORTED and are never treated as confirmed (IOP-024).

## 5. Cross-cutting conventions [V unless marked]

- ESM TypeScript; relative imports end in `.js`; Vitest for tests.
- Provenance on records: `source` + `verification` (taxonomy extension planned [P], HDF-010).
- Reproductive day-level dates are `@db.Date` with `YYYY-MM-DD` in the API (ADR-009).
- Denials return 404 so record existence is never revealed. Collection-level denials return 403.
- Audit metadata never contains raw health content.
- An OpenAPI contract [P] (M2.6) will be the single source for web and mobile client types.

## 6. Where each subsystem is documented

| # | Subsystem | Document |
|---|---|---|
| 1 | System context & overview | this file |
| 2 | Frontend (web, mobile) | [05](05-clients-integrations-offline.md) |
| 3–8 | Backend modules, database, health-record model, identity & permissions, consent & audit, timeline | [02](02-backend-data.md) |
| 9–13 | Intelligence service, hybrid orchestration, FEMME AI, PAHE, cross-condition engine (+ behaviour engine) | [04](04-intelligence.md) |
| 14–16, 19 | Document pipeline, jobs & events, notifications, storage, PDF reports | [03](03-documents-jobs-storage.md) |
| 17–18 | Integrations, offline & sync | [05](05-clients-integrations-offline.md) |
| 20–25 | Security, clinical governance, observability, deployment, backup/DR, scalability | [06](06-security-governance-operations.md) |
