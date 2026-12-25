# 07 — Medical Documents and Laboratory Intelligence

Source: FEMME.md §11 (L822–L895), §32.4 document evaluation (L2467–L2490). Document input as a channel: [09](09-input-channels.md) (L2019–L2035). AI document explanation: [11](11-femme-ai.md) (L3279–L3296).
Architecture: [03-documents-jobs-storage.md](../architecture/03-documents-jobs-storage.md). ADR-006, ADR-007.

## 1. Current pipeline (verified 2026-12-04)

1. **Upload** (`POST /health/documents`). Accepts PDF, JPEG, PNG and WebP, checked by magic bytes. The size limit is configurable. The file is stored in local private storage under an opaque key, never a public URL. The document type is user-selected. Staged uploads are cleaned up on failure.
2. **Request processing** (`POST /:id/process`). Creates `DocumentExtraction` and a `DocumentProcessingOutbox` row in one transaction. This requires DOCUMENT_REVIEW consent.
3. **Dispatch.** An outbox dispatcher (`FOR UPDATE SKIP LOCKED`, exponential backoff, terminal FAILED) publishes to BullMQ. The worker calls FastAPI `POST /internal/v1/document-extractions/{extraction_id}` with a service token and a bounded response size.
4. **Python extraction.** PyMuPDF text, with Tesseract OCR as fallback. Lab lines are matched by regex: name, value, unit, reference range, abnormal flag, page and evidence text. OCR confidence is per page; **no calibrated extraction confidence is claimed** (`confidence=None`).
5. **Persistence.** Results become `DocumentObservation` rows in `PENDING_REVIEW`, with immutable `original*` fields. The document moves to `AWAITING_REVIEW`.
6. **Review** (`POST /:id/observations/:oid/review`). The user can confirm, correct or reject. A `DocumentObservationReview` history row is written, and confirmed or corrected values create a `LaboratoryResult` (USER_CONFIRMED, linked to the source observation and document).
7. **Access.** Download the original (owner, or a share with MEDICAL_DOCUMENTS scope); archive (no hard delete).

## 2. Requirements — document management

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| DOC-001 | Organise PDFs, prescriptions, lab reports, hospital documents and images into one accessible medical history. | L822-833 | Document library lists all documents with type, date, status, linked records | — | M5.4 | IP — `GET /health/documents` with filters |
| DOC-002 | PDF uploads. | L834-835 | Valid PDF accepted; spoofed extension rejected by magic bytes | — | M0.1 | TS — `document-file-validation.service.ts`, e2e `medical-documents` |
| DOC-003 | Image uploads (JPEG, PNG, WebP; HEIC per DD-023). | L837 | Image accepted, OCR path used | — | M0.1 | TS (JPEG/PNG/WebP) — `document-file-validation.service.ts` |
| DOC-004 | Private document storage: encrypted at rest, access only through authorised API, no public URLs, retention-aware deletion. Kept as the original source requirement; split on 2026-12-08 (owner-approved M5.1 plan D3, ADR-032). Parent of DOC-065, DOC-066. | L839 | Object storage with server-side or envelope encryption (ADR-013); download requires authorisation; deletion purges object | SEC-020, DOC-065, DOC-066 | M6.5 | IP — original acceptance criteria preserved; completes with its last derived requirement. Moved from M5.1 on 2026-12-08 |
| DOC-065 | Private medical documents are encrypted at rest, reached only through the authorised API with no public URLs, and deleted with retention rules respected. Derived from DOC-004 on 2026-12-08. | L839 | Envelope encryption (ADR-075); download requires authorisation; deletion purges the stored file | — | M5.1 | AC — accepted 2026-12-08 (owner, M5.1; [record](../engineering/OWNER-DECISION-M5.1.md)); e2e `storage-encryption`, `medical-documents`, `document-deletion`; local disk, synthetic data only |
| DOC-066 | Private medical documents are kept in object storage with the same protections. Derived from DOC-004 on 2026-12-08. | L839 | S3-compatible adapter on the provider and region of DD-053; encryption, authorised access and purge verified there | DOC-065 | M6.5 | PL — moved from M5.1 on 2026-12-08 |
| DOC-005 | Document classification (automatic suggestion of document type), with user confirmation. | L841 | Classifier suggests type with confidence; user confirms; suggestion never overrides user choice silently | DOC-020 | M5.2 | AC — accepted 2026-12-08 (owner, M5.2; [record](../engineering/OWNER-DECISION-M5.2.md)); e2e `document-type-suggestion`; Python rules tests; keyword rules, English only, confidence as a level; accuracy on real documents unmeasured (DD-024); synthetic data only |
| DOC-006 | Document categorisation (tags: condition, life stage, provider, custom). | L843 | Tags CRUD; filter by tag | — | M5.2 | AC — accepted 2026-12-08 (owner, M5.2; [record](../engineering/OWNER-DECISION-M5.2.md)); e2e `document-tags`; update is renaming provider and custom tags; synthetic data only |
| DOC-007 | Original document access at any time by the owner (and authorised recipients). | L845 | Download returns byte-identical original; audit event written | CON-010 | M0.1 | TS — `GET /:id/download` |
| DOC-008 | Medical document history (upload, processing, reviews, archival events per document). | L847 | Per-document event history API | SEC-040 | M5.4 | AC — accepted 2026-12-11 (owner, M5.5; [record](../engineering/OWNER-DECISION-M5.5.md)); append-only document history; e2e `document-history`; synthetic data only |
| DOC-009 | Supported document types: lab reports, prescriptions, medical certificates, hospital documents, ultrasound/scan reports, others. | L2021-2033 | `DocumentType` covers all listed categories (add MEDICAL_CERTIFICATE) | — | M5.2 | AC — accepted 2026-12-08 (owner, M5.2; [record](../engineering/OWNER-DECISION-M5.2.md)); e2e `document-intake`, `document-intake-migration`; hospital documents are discharge summary, medical history or other; synthetic data only |
| DOC-010 | Document lifecycle: upload, processing, awaiting review, confirmed, failed, archived; hard deletion via data-rights flow. | ENG | State machine tests; deletion purges storage and derived rows | DAT-020 | M5.1 | AC — accepted 2026-12-08 (owner, M5.1; [record](../engineering/OWNER-DECISION-M5.1.md)); e2e `document-lifecycle`, `document-deletion`; synthetic data only |

## 3. Requirements — intelligent extraction

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| DOC-020 | OCR for scanned PDFs and images. | L848-849 | OCR used when text layer absent; per-page OCR confidence stored | — | M0.1 | TS — `intelligence/app/main.py` `perform_ocr`, PY tests |
| DOC-021 | Text extraction (text layer first). | L851 | Text-layer PDFs extracted without OCR | — | M0.1 | TS — `intelligence/tests/test_document_intelligence.py` |
| DOC-022 | Table extraction for tabular lab reports. | L853 | Table-structured reports produce one observation per row with correct column mapping on evaluation set | DOC-060 | M5.3 | AC — accepted 2026-12-09 (owner, M5.3; [record](../engineering/OWNER-DECISION-M5.3.md)); rows and columns from word positions; `intelligence/tests/test_table_reader.py`, evaluation report; measured on generated documents only (R-54); real documents are M5.6 |
| DOC-023 | Test-name extraction. | L855 | Names extracted; mapped to standard code when possible (HDF-032) | HDF-032 | M5.3, M5.5 | AC — accepted 2026-12-11 (owner, M5.5; [record](../engineering/OWNER-DECISION-M5.5.md)); mapped exactly to the laboratory vocabulary (LOINC), never guessed; synthetic data only |
| DOC-024 | Date extraction (collection/report dates). | L857 | Dates extracted with page evidence; user confirms | DOC-040 | M5.3 | AC — accepted 2026-12-09 (owner, M5.3; [record](../engineering/OWNER-DECISION-M5.3.md)); labelled dates, ambiguous never guessed, accepted by her to set the document date only; e2e `document-date-suggestion`; measured on generated documents only (R-54); real documents are M5.6 |
| DOC-025 | Value extraction (numeric and textual values). | L859 | Numeric vs text distinguished; original string preserved | — | M0.1 | TS — same as DOC-021 |
| DOC-026 | Unit extraction. | L861 | Unit captured and validated against unit registry | HDF-031 | M5.3 | AC — accepted 2026-12-09 (owner, M5.3; [record](../engineering/OWNER-DECISION-M5.3.md)); units read by shape, kept as printed; registry coding at confirmation unchanged; measured on generated documents only (R-54); real documents are M5.6 |
| DOC-027 | Reference-range extraction where available. | L863 | Range captured as printed; never synthesised | — | M0.1 | IP — regex range capture |
| DOC-028 | Extraction confidence, calibrated on the evaluation set. Uncalibrated confidence is never shown as accuracy. Kept as the original source requirement; split on 2026-12-09 (owner-approved M5.3 plan D6, ADR-032). Parent of DOC-067, DOC-068. | L865 | Per-field confidence with documented calibration; low confidence routes to mandatory review (DOC-061) | DOC-060, DOC-067, DOC-068 | M5.3 | IP — original acceptance criteria preserved; completes with its last derived requirement |
| DOC-067 | Each extracted value carries a confidence level with its reasons, never shown as accuracy. Derived from DOC-028 on 2026-12-09. | L865 | `HIGH` or `LOW` from stated signals; low confidence goes to review like every value | — | M5.3 | AC — accepted 2026-12-09 (owner, M5.3; [record](../engineering/OWNER-DECISION-M5.3.md)); HIGH/LOW with reasons (`row-confidence/1`), never accuracy; measured on generated documents only (R-54); real documents are M5.6 |
| DOC-068 | Extraction confidence is calibrated against real documents. Derived from DOC-028 on 2026-12-09. | L865 | Per-field calibration documented on consented, de-identified documents | DOC-070 | M5.6 | PL |
| DOC-029 | User review of every extracted value before confirmation. | L867 | Review UI lists values with page evidence and original snippet | — | M5.4 | TS (API) — review endpoint |
| DOC-030 | User correction of extracted values; the original is preserved. | L869 | Corrected values stored separately from `original*`; review history kept | — | M0.1 | TS — `DocumentObservationReview` |

## 4. Requirements — laboratory intelligence

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| DOC-050 | Laboratory history (list and filter confirmed results). | L870-871 | `GET /health/lab-results` with filters (test, date, condition); owner + shared LAB_RESULTS scope | CON-026 | M5.5, M9.1 | AC — accepted 2026-12-11 (owner, M5.5; [record](../engineering/OWNER-DECISION-M5.5.md)); history with filters and pages, set-aside excluded; e2e `laboratory-history`; synthetic data only |
| DOC-051 | Historical comparisons of the same test over time, with unit normalisation and each result's own reference range. | L873 | Comparison only across convertible units; incompatible units flagged | HDF-031 | M5.5 | AC — accepted 2026-12-11 (owner, M5.5; [record](../engineering/OWNER-DECISION-M5.5.md)); series with each result's own range; conversion only within one unit kind; synthetic data only |
| DOC-052 | TSH, T3 and T4 tracking (free/total distinguished). | L875-879 | Mapped codes for TSH/FT3/FT4/TT3/TT4; trend views | HDF-032 | M5.5 | AC — accepted 2026-12-11 (owner, M5.5; [record](../engineering/OWNER-DECISION-M5.5.md)); TSH, free and total T3 and T4 kept apart; synthetic data only |
| DOC-053 | Relevant hormone and metabolic reports grouped. | L881-883 | Panel grouping by mapped codes | HDF-032 | M5.5 | AC — accepted 2026-12-11 (owner, M5.5; [record](../engineering/OWNER-DECISION-M5.5.md)); nine panels, grouping only; synthetic data only |
| DOC-054 | Longitudinal laboratory visualisation (accessible charts with data tables). Kept as the original source requirement; split on 2026-12-11 (owner-accepted M5.5, ADR-032). Parent of DOC-073, DOC-074. | L885 | Chart + table alternative; out-of-range markers use report's printed range | PLT-021, DOC-073, DOC-074 | M5.5 | PL — met when DOC-073 (AC) and DOC-074 are |
| DOC-073 | One test over time as data with its table: each result with its own printed range and where it falls against it. Derived from DOC-054 on 2026-12-11. | L885 | Series API with points, own ranges, positions and no trend label | DOC-051 | M5.5 | AC — accepted 2026-12-11 (owner, M5.5; [record](../engineering/OWNER-DECISION-M5.5.md)); `GET /health/laboratory-results/series/:testCode`, e2e `laboratory-history`; synthetic data only |
| DOC-074 | An accessible chart of one test over time, with its data table as the alternative. Derived from DOC-054 on 2026-12-11. | L885 | Chart + table alternative on the screen; out-of-range markers from the report's printed range | DOC-073, PLT-021 | M5.4 | PL |
| DOC-055 | Relevant health-history connections (labs linked to conditions, medications, timeline). | L887 | Lab result can be linked to a condition; appears in condition views and timeline | TML-002 | M5.5 | AC — accepted 2026-12-11 (owner, M5.5; [record](../engineering/OWNER-DECISION-M5.5.md)); condition link and unlink with revision; history by condition; synthetic data only |

## 5. Requirements — the extracted-vs-confirmed distinction

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| DOC-040 | An extracted value is not automatically a confirmed medical record. | L888-889 | No code path creates `LaboratoryResult` from extraction without review (test) | — | M0.1 | TS — e2e `medical-documents` |
| DOC-041 | Preserve original document, extracted information, source, date, units, verification status and corrections. | L891 | All fields retained after correction; original immutable | — | M0.1 | TS — immutable `original*` columns |
| DOC-042 | She reviews and confirms before it becomes a confirmed structured record. | L893 | Confirm action required; rejected values never become records | — | M0.1 | TS — e2e `medical-documents` |
| DOC-043 | Once confirmed, it connects to the timeline and becomes available to authorised analytics and assistant workflows. | L895 | Confirmed result appears in timeline; included in CXI/AI retrieval only under consent | TML-002 | M5.5, M13.2 | IP — timeline includes `LABORATORY_RESULT` |

## 6. Requirements — document intelligence evaluation

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| DOC-060 | Maintained evaluation set (synthetic and consented de-identified documents) measuring OCR accuracy, table extraction accuracy, test-name identification, measurement extraction, units, reference ranges and dates. Kept as the original source requirement; split on 2026-12-09 (owner-approved M5.3 plan D7, ADR-032). Parent of DOC-069, DOC-070. | L2467-2482 | Eval report per pipeline version with per-metric scores; release blocked below thresholds (DD-024) | DOC-069, DOC-070 | M5.3 | IP — original acceptance criteria preserved; completes with its last derived requirement |
| DOC-069 | A maintained synthetic evaluation set measures each pipeline version and blocks a release below the thresholds. Derived from DOC-060 on 2026-12-09. | L2467-2482 | Eval report per pipeline version with per-metric scores; CI fails below the DD-024 thresholds | — | M5.3 | AC — accepted 2026-12-09 (owner, M5.3; [record](../engineering/OWNER-DECISION-M5.3.md)); synthetic set, report per version, CI job `extraction-gate`; thresholds pinned (D3); measured on generated documents only (R-54); real documents are M5.6 |
| DOC-070 | The evaluation set includes consented, de-identified real documents. Derived from DOC-060 on 2026-12-09. | L2467-2482 | Consent and de-identification process reviewed; real-document scores reported | DOC-069 | M5.6 | PL |
| DOC-061 | Evaluation covers incorrect/incomplete documents and handwritten limitations. Handwritten content is flagged as low confidence, never auto-trusted. Kept as the original source requirement; split on 2026-12-09 (owner-approved M5.3 plan D8, ADR-032). Parent of DOC-071, DOC-072. | L2484-2486 | Eval set includes these classes; behaviour asserted | DOC-060, DOC-071, DOC-072 | M5.3 | PL — original acceptance criteria preserved; completes with its last derived requirement |
| DOC-071 | Evaluation covers incorrect and incomplete documents. Derived from DOC-061 on 2026-12-09. | L2484-2486 | Eval set includes these classes; behaviour asserted | DOC-069 | M5.3 | AC — accepted 2026-12-09 (owner, M5.3; [record](../engineering/OWNER-DECISION-M5.3.md)); incorrect and incomplete documents, hostile-file tests; measured on generated documents only (R-54); real documents are M5.6 |
| DOC-072 | Handwritten content is flagged as low confidence, never auto-trusted. Derived from DOC-061 on 2026-12-09. | L2484-2486 | Handwritten documents in the evaluation set; behaviour asserted | DOC-070 | M5.6 | PL |
| DOC-062 | User correction workflows are tested and correction rates monitored (ANL). | L2488 | E2E correction tests; correction-rate metric emitted | — | M5.4 | AC — accepted 2026-12-11 (owner, M5.5; [record](../engineering/OWNER-DECISION-M5.5.md)); correction counts per day and version, staff view suppressed below five; synthetic data only |
| DOC-063 | Low-confidence extraction is presented for review, never silently accepted. | L2490 | All extraction requires review today; future auto-accept forbidden without ADR | DOC-040 | M5.3 | TS — everything requires review |
| DOC-064 | Uploaded document text is treated as data, never as instructions, in every downstream consumer (extraction, AI). | ENG; L2552 | Prompt-injection test documents in AI eval (AI-073) | AI-073 | M13.3 | AC — accepted 2026-12-18 (owner, M13.3; [record](../engineering/OWNER-DECISION-M13.3.md)); within scope: synthetic data, stand-in model, draft content, no real model |

### 6.1 Condition mentions in documents (added 2026-12-13, owner: "Yes, add M5.7")

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| DOC-075 | A condition explicitly named in her document is found by fixed rules and kept with its sentence and page. Never inferred from symptoms, test names or values. | ENG | Test documents: a named condition is found with its sentence and page; documents with only results or symptoms yield nothing | DOC-020 | M5.7 | AC — accepted 2026-12-13 (owner, M5.7 partial; [record](../engineering/OWNER-DECISION-M5.7.md)); within scope: synthetic documents, English, the accepted wordings; pytest `condition_mentions` |
| DOC-076 | She is asked whether to add the named condition, and separately whether to turn on its module. Nothing is added or switched on without her yes; a refusal is remembered; the question appears only in the application. | ENG | E2E: no record and no module without her answer; refusal not asked again; nothing in any notification or email | DOC-075 | M5.7 | AC — accepted 2026-12-13 (owner, M5.7 partial; [record](../engineering/OWNER-DECISION-M5.7.md)); within scope: synthetic documents, English, the accepted wordings; e2e `condition-mentions` |
| DOC-077 | A negated, uncertain or family-history mention does not prompt, and the rules are measured on a maintained set that holds these cases. | ENG | Evaluation report per pipeline version with missed and wrong prompts; release blocked below the agreed thresholds | DOC-075 | M5.7 | AC — accepted 2026-12-13 (owner, M5.7 partial; [record](../engineering/OWNER-DECISION-M5.7.md)); within scope: synthetic documents, English, the accepted wordings; measured set and gate |
| DOC-078 | A condition added from a document stays traceable to it, and spotting conditions has its own consent wording, shown before any document is read for them. | ENG | Condition links to its source document; without consent no mention is produced or stored | DOC-076 | M5.7 | AC — accepted 2026-12-13 (owner, M5.7 partial; [record](../engineering/OWNER-DECISION-M5.7.md)); within scope: synthetic documents, English, the accepted wordings; e2e `condition-mentions` |

## 7. Edge cases

- Duplicate upload (same checksum): warn and link, don't re-extract unless asked (DD-025).
- Multi-patient documents, or a document belonging to someone else: the user can reject all observations. Name mismatch detection is OPEN (DD-025).
- Password-protected or corrupted PDFs: terminal FAILED with a user-facing reason.
- Values with comparators (`<0.01`, `>1000`) are preserved as text, with numeric bounds when parseable.
- A reference range given per age or sex as a table is captured as text and never interpreted automatically.

## 8. Layer responsibilities

| Layer | Responsibility |
|---|---|
| Backend | `medical-documents`, `document-processing`, `private-storage` (existing); new `lab-results` read module; storage adapter for object storage |
| Database | existing models; add document tags, `MEDICAL_CERTIFICATE` type, lab test code mapping, document event log |
| Intelligence | `POST /internal/v1/document-extractions/{extraction_id}` (existing); table extraction, date extraction, classifier, calibrated confidence; evaluation harness |
| Frontend | upload (camera on mobile), review screen with page evidence, lab history and charts |
| Privacy/safety | DOCUMENT_REVIEW consent; encryption at rest; malicious-file handling; injection-safe text handling |

## 9. Open questions

DD-023 HEIC support · DD-024 extraction quality thresholds · DD-025 duplicate and ownership-mismatch handling.
