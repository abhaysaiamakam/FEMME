# 04 — Intelligence Service, Hybrid Orchestration, FEMME AI, PAHE, Cross-Condition and Behaviour Engines

Legend: **[V]** verified · **[P]** proposed · **[O]** open. Requirements: [03](../product/03-reproductive-fertility.md), [10](../product/10-intelligence.md), [11](../product/11-femme-ai.md), [12](../product/12-pahe-proactive.md), [13](../product/13-behaviour-intelligence.md).

## 9. Intelligence service architecture

| Aspect | Detail |
|---|---|
| Purpose | Stateless, deterministic analytical computation and document extraction (TEC-002). |
| Runtime [V] | Python 3.14, FastAPI, Pydantic contracts; PyMuPDF, Pillow, pytesseract. pandas/NumPy/SciPy to be added when needed by CXI [P]. Dependencies pinned: `requirements.txt` (runtime), `requirements-dev.txt`, full lock `constraints.txt` [V]. Container image `intelligence/Dockerfile` (non-root, read-only in compose) [V]. |
| Endpoints [V] | `GET /health`; `POST /internal/v1/document-extractions/{extraction_id}` (service-token auth). |
| Packages [V] | `app/reproductive/contracts` (inputs/outputs), `evidence/assessment.py` (exclusions with reasons), `prediction/policy.py` (eligibility: ≥3 intervals, ≤6 used, variability >7 days), `models/statistical.py` (median interval), `models/probabilistic.py` (empirical distribution, ≥6 intervals), `models/base.py`. **Empty stubs:** `engine.py`, `fusion.py`, `calibration.py`, `evaluation.py`, `models/machine_learning.py`. |
| Planned endpoints [P] | `POST /internal/v1/reproductive/analyses` (M7.2), `POST /internal/v1/findings/{relationshipId}` (M11), `POST /internal/v1/behaviour/baselines` (M17). All versioned, idempotent and pure: inputs are de-identified record payloads assembled by NestJS under authorisation, and outputs carry method/version, evidence IDs, limitations and an input hash. |
| Failure handling | NestJS treats Python as an unavailable dependency → job retry, then a visible "analysis pending/failed" state. No user path blocks on Python (INT-040). |
| Security | Internal network only; service token (rotate per environment); no PII beyond what each computation needs (record IDs + values + dates). |
| Testing | pytest golden tests per method version [V for reproductive]; contract tests shared with NestJS (generated JSON Schema from Pydantic) [P]. |

## 10. Hybrid intelligence orchestration

```mermaid
flowchart TB
  REQ["User interaction<br/>(question, voice, proactive trigger)"] --> ORCH["Orchestrator (NestJS ai-orchestrator) [P]"]
  ORCH --> P1{"1. Permissions & privacy<br/>AccessControl + consent per category"}
  P1 -->|denied category| SKIP["exclude category; tell user what was not used"]
  P1 --> P2["2. Clinical safety pre-check<br/>safety rule engine on input"]
  P2 -->|urgent| ESC["Reviewed urgent-care guidance (bypasses AI)"]
  P2 --> P3["3. Deterministic layer<br/>existing findings, request new analysis"]
  P3 --> P4["4. Approved findings store"]
  P4 --> P5["5. Validated ML outputs (registry status VALIDATED only)"]
  P5 --> P6["6. Generative AI<br/>explain with minimised context + citations"]
  P6 --> POST["Safety post-check: language lint, causal claims,<br/>diagnosis/prescription detector, citation check"]
  POST -->|fail| FALLBACK["Safe fallback answer + professional-care guidance"]
  POST --> P7["7. PAHE presentation (style, length) within limits"]
  P7 --> OUT["Answer + supporting records + limitations + data used"]
```

Higher layers always win (INT-013). The orchestrator records a **trace** of steps, rule versions and finding IDs, with no health content, for audit and evaluation (INT-011).

## 11. FEMME AI architecture [P]

```mermaid
sequenceDiagram
  autonumber
  participant U as User (text/voice)
  participant UI as Client
  participant OR as Orchestrator
  participant RT as Retrieval (authorised)
  participant FS as Findings store
  participant LLM as LLM provider
  participant SF as Safety layer
  participant TL as Tool executor
  U->>UI: "Why have my migraines increased?"
  UI->>OR: message (+ conversation id)
  OR->>SF: input safety check
  OR->>RT: retrieve migraine, cycle, sleep records (consented categories only)
  OR->>FS: current findings (CXI-051, CXI-055)
  OR->>LLM: system policy + minimised context + findings (no identifiers)
  LLM-->>OR: draft explanation with citations / proposed tool call
  OR->>SF: output checks (no diagnosis, no causation, citations valid)
  alt tool call proposed (e.g. create reminder, save symptom)
    OR-->>UI: confirmation card (structured draft)
    U->>UI: confirm
    UI->>TL: execute with user confirmation token
    TL->>TL: domain service + AccessControl + audit
  end
  OR-->>UI: answer + sources + limitations + "data used"
```

| Aspect | Detail |
|---|---|
| Components [P] | conversation store (retention per AI-092), memory store (user-viewable), retrieval adapters per domain (through domain services, never raw SQL), tool registry (per-tool policy: routine/confirm/sensitive), provider adapter (DD-030), safety layer, evaluation harness (offline + CI gate), voice adapters (STT/TTS, M15.4), vision adapter (M15.5). |
| Data minimisation | Context excludes direct identifiers; only categories with consent; documents enter as quoted data blocks with injection-resistant framing (AI-073). |
| Degradation | Provider down → assistant shows unavailable; nothing else is affected (INT-041). |
| Security | Tool execution requires a UI-issued confirmation token bound to the draft (AI-070); provider contract forbids training and states retention (SEC-050); all retrievals audited (AI-095). |
| Testing | Retrieval eval (cross-user leakage = 0), safety suite (AI-061), injection suite (AI-071/073), tool-abuse suite (AI-074), regression gate on any prompt/model/tool change (AI-081). |

## 12. PAHE architecture [P]

```mermaid
flowchart LR
  OBS["Observe<br/>explicit prefs · onboarding · permitted interaction events"] --> UND["Understand<br/>stable preferences with confidence"]
  UND --> ADA["Adapt<br/>layout · quick actions · content · reminders · input prominence"]
  ADA --> EVA["Evaluate<br/>accept · reject · revert · feedback · usefulness"]
  EVA --> IMP["Improve<br/>update permitted preferences"]
  IMP --> OBS
  ADA -. guarded by .-> GUARD["Invariants: safety components pinned ·<br/>no health inference · stability thresholds ·<br/>user reset/revert/disable"]
```

| Aspect | Detail |
|---|---|
| Components | preference store (explicit vs inferred, with provenance), interaction-event collector (consent PERSONALISATION_SIGNALS), experience resolver (returns dashboard/quick-action config to clients), adaptation log ("why this changed"), evaluator. |
| Rules | Deterministic rules first. A recommendation model is allowed only under INT-030 (M19). Engagement data is stored apart from health data and never joined into health findings (PAH-012). |
| Interfaces | `GET /experience` (resolved config), `GET/PUT /preferences`, `POST /experience/reset`, `POST /experience/revert/{changeId}`. |

## 13. Cross-condition engine architecture [P]

```mermaid
flowchart LR
  TRG["Trigger: schedule · record change · user request"] --> AUTH["NestJS: consent CROSS_CONDITION_INTELLIGENCE<br/>+ AccessControl per scope"]
  AUTH --> ASM["NestJS data layer (M11.1): read permitted domains → normalise units/terms → temporal alignment<br/>→ aligned dataset for each APPROVED relationship"]
  REG[("Relationship registry<br/>id · domains · method · inputs · version · status")] --> ASM
  ASM --> PY["Python: features (cycle phase, windows) → methods<br/>(frequency · temporal · trend · comparison · correlation · baseline · anomaly)"]
  PY --> RES["Result: finding · evidence IDs · method/version ·<br/>dates · data quality · missing info · limitations · uncertainty"]
  RES --> FS[("Findings store<br/>current / stale / superseded")]
  FS --> UIX["Insight UI · reports · AI orchestrator · proactive engine"]
  EDIT["Record corrected"] --> STALE["Mark dependent findings stale → recalculation queue"] --> ASM
```

**Where normalisation and alignment run (M11.1, ADR-082, owner decision 2026-12-12):** in the backend, reusing the exact unit arithmetic, the vocabularies and the partial-date rules that already live there, so the app and the engine cannot disagree about a conversion or a date; Python receives the finished dataset (`cxi-dataset/1`). **The dataset as built (M11.1):** 18 source tables read through one access decision with a column list each; no free text, no lifestyle, wellbeing, journal or daily-bleeding records (listed as not read); exact units beside the original; codes only from exact, chosen or mapped readings; a time no more precise than recorded; spans never closed by guessing; counts of what was left out and why; a fingerprint over the whole dataset. It is rebuilt on demand and never stored. Every label that is her own wording, and every unit and printed-range text, is **untrusted text**: a later step that sends any of it to a language model must treat it as data, never as instructions. The reader loads all of an owner's rows before the window is applied (TD-121).

Only APPROVED relationships run. The LLM has no write access to the registry (CXI-040). Findings keep relationship and method versions, and supersession is append-only (CXI-063).

## Behaviour engine [P]

Device signals are collected on the mobile client under per-signal consent and aggregated to daily summaries on device (DD-035), then uploaded as `BEHAVIOUR_OBSERVATION` records in a separate table family. Python computes baselines and change points. Results are findings of type `behaviour.change` and can only be *questions worth exploring*, never health conclusions (BEH-006). They feed CXI and AI only with CON-006 consent.

## Reproductive prediction flow [P, M7.2]

`CycleRecord`/observation change → outbox `record.changed` → `prediction` job → NestJS checks `CYCLE_PREDICTION` consent and assembles the history → Python `reproductive/analyses` → previous predictions superseded and new ones written via `CyclePredictionsService.createPrediction` (exists [V], no caller today) → timeline (opt-in) and calendar.
