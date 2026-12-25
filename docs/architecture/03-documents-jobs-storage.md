# 03 — Document Processing, Background Jobs & Events, Notifications, Storage and Reports

Legend: **[V]** verified · **[P]** proposed · **[O]** open. Requirements: [07](../product/07-documents-labs.md), [08](../product/08-medications.md), [12](../product/12-pahe-proactive.md), [15](../product/15-clinical-connection.md), [18](../product/18-security-privacy-operations.md).

## 14. Document processing pipeline

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant API as NestJS medical-documents
  participant ST as Private storage
  participant DB as PostgreSQL
  participant OD as Outbox dispatcher (1.5s poll)
  participant Q as BullMQ femme-document-processing
  participant W as DocumentExtractionProcessor (concurrency 2)
  participant PY as FastAPI /internal/v1/document-extractions/{id}
  U->>API: POST /health/documents (multipart)
  API->>API: magic-byte + size validation (PDF/JPEG/PNG/WebP)
  API->>ST: write under opaque storageKey (staged, cleaned on failure)
  API->>DB: MedicalDocument UPLOADED (+ audit)
  U->>API: POST /health/documents/:id/process
  API->>DB: tx: DOCUMENT_REVIEW consent check, DocumentExtraction PENDING + Outbox PENDING
  OD->>DB: claim batch (≤20) FOR UPDATE SKIP LOCKED, lease 90s, attempts+1
  OD->>Q: add job {extractionId}, attempts 5, backoff
  OD->>DB: Outbox PUBLISHED (or backoff / FAILED after 12)
  Q->>W: job
  W->>DB: tx: re-check consent, extraction PROCESSING, document PROCESSING
  W->>ST: read bytes
  W->>PY: POST bytes + X-FEMME-Service-Token (bounded response 5 MiB)
  PY->>PY: text layer → OCR fallback → lab-line parsing → evidence per page
  PY-->>W: observations (name, value, unit, range, flag, page, evidence), OCR confidence
  W->>DB: tx: DocumentObservation PENDING_REVIEW (immutable original*), extraction NEEDS_REVIEW, document AWAITING_REVIEW
  U->>API: review observation (confirm / correct / reject)
  API->>DB: tx: DocumentObservationReview + LaboratoryResult (USER_CONFIRMED) when confirmed/corrected
```

| Aspect | Detail |
|---|---|
| Status | [V] implemented and tested (unit specs, e2e `medical-documents`, real-integration e2e `document-processing` with FastAPI on :8010). |
| Failure handling [V] | Outbox exponential backoff (cap) → FAILED after 12 attempts and the extraction/document marked FAILED. Worker retries 5 with backoff; final failure marks FAILED with a reason code; consent withdrawn mid-flight → FAILED `DOCUMENT_REVIEW_CONSENT_NOT_ACTIVE`. |
| Security | Service token compared in constant time [V]; Python never touches DB [V]; storage keys never public [V]; encryption at rest [P M5.1]; malware scan [P][O DD-048]; text treated as data in all downstream AI [P DOC-064]. |
| Planned [P] | classification stage, table extraction, date extraction, calibrated confidence, evaluation harness (M5.2–M5.3); document tags; MEDICAL_CERTIFICATE type; hard deletion via data-rights flow. |
| Known gaps | Dispatcher runs inside every API process (TD-07; safe thanks to SKIP LOCKED). |

## 15. Background jobs and event architecture

| Aspect | Detail |
|---|---|
| Transport | Redis 7 + BullMQ via `@nestjs/bullmq` [V]. Queue: `femme-document-processing` [V]. |
| Pattern | **Transactional outbox** for any job whose trigger is a DB change (ADR-006) [V]. Generalise into an `outbox` table with event type + payload of IDs only [P M7.1]. |
| Planned queues [P] | `prediction` (reproductive analysis), `recalculation` (staleness → recompute), `findings` (CXI), `notifications` (scheduling + delivery), `reminders`, `export`, `deletion`, `import:<source>`, `reports` (PDF), `retention-purge`, `ai-evals` (offline). |
| Job rules | Payloads contain IDs only, never health content (DAT-025); document jobs carry `extractionId` and optional `correlationId` (request ID) [V M0.5]. Handlers are idempotent (re-check state in a tx), use bounded retries with backoff and a dead-letter path, and emit metrics (OPS-021). A user's pending jobs are purged on account deletion. |
| Worker topology [P] | Separate worker entrypoint (same codebase) so API and workers scale independently; schedulers run under a distributed lock. |
| Internal events [P] | Domain events (`record.changed`, `consent.withdrawn`, `share.revoked`, `lifeStage.changed`) are emitted after commit through the outbox. Consumers: recalculation, notification cancellation, cache purge. |

## 16. Notification architecture [P]

```mermaid
flowchart LR
  SRC["Producers: reminders, check-ins, proactive engine,<br/>security events, report-ready"] --> PLAN["Notification planner<br/>category · user prefs · quiet hours · caps · dedupe key"]
  PLAN -->|suppressed| HIST[("Delivery history")]
  PLAN --> SCHED["BullMQ delayed jobs"]
  SCHED --> DISP{"Channel"}
  DISP --> INAPP["In-app inbox (Socket.IO where needed)"]
  DISP --> PUSH["Push (APNs/FCM) [O DD-034]"]
  DISP --> EMAIL["Email (SMTP provider)"]
  INAPP & PUSH & EMAIL --> HIST
  SAFETY["Safety rule engine"] -. separate path, not subject to engagement caps .-> INAPP
```

The rules come from NOT-001..NOT-013 and PRO-011:

- Categories carry mandatory/optional flags.
- Quiet hours are evaluated in her timezone.
- Frequency caps apply per category and globally.
- A dedupe key is computed per (user, category, subject, window).
- Content templates are privacy-safe by default.
- Ending a life stage or revoking consent cancels its pending jobs.
- Reminders have no write path to medication schedules (MED-035).

## 19. Storage architecture

| Aspect | Detail |
|---|---|
| Current [V] | `LocalPrivateStorageService` under `FEMME_PRIVATE_STORAGE_ROOT`, with path-traversal protection (`path.relative` check) and opaque keys. Not encrypted. Default root inside `backend/` is not git-ignored (R-02). |
| Target [P M5.1] | S3-compatible private object storage behind the existing `PRIVATE_DOCUMENT_STORAGE` provider token. Server-side encryption with KMS or envelope encryption (ADR-013 [O]); versioning for recovery (OPS-043); lifecycle rules for retention; signed short-lived download URLs **or** streaming through the API after authorisation (streaming preferred for audit). |
| Classes | medical documents, pregnancy photos, image observations, voice recordings, generated reports, exports, temporary processing files. Each has its own prefix, retention policy and deletion hook. |
| Deletion | Object removal + verification job; backups age out per DAT-027. |

## PDF generation (doctor-ready reports, exports) [P]

A `reports` worker renders report templates (CLN-021) to PDF from data snapshots assembled under the requester's authorisation. The renderer is OPEN (DD-052: server-side HTML-to-PDF vs a PDF library). Output is stored as a private object with an expiry and shared only via shares or codes. Each report embeds its generation time, the data range, a provenance legend and the "not a diagnosis" statement.
