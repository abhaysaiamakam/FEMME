# 09 — Unified Health Input: Channels, Quick Logging, Forms and Interactive Analytics

Source: FEMME.md §15 (L1124–L1169), §29.1–29.3 (L1945–L2071), §29.6 (L2120–L2131). Voice and image AI behaviour: [11](11-femme-ai.md). Provenance and duplicates: [06](06-health-data-foundation.md).
Architecture: [01-system-overview.md §Unified input flow](../architecture/01-system-overview.md).

## 1. Principle

**Many input methods, one unified health data foundation** (L1955). Every channel produces a *draft structured record*. Drafts become authoritative only through the same domain services and validation as manual entry. Each record carries its channel and provenance class (HDF-010). Low-risk quick logs save directly. Anything inferred by AI (voice, text, image, document) requires her confirmation (HDF-012, DOC-042).

## 2. Channel processing matrix

| Step | Voice (1) | Text (2) | Quick log (3) | Forms (4) | Document (5) | Image (6) | Connected data (7) |
|---|---|---|---|---|---|---|---|
| Processing | speech-to-text → NLU intent + entity extraction | NLU intent + entities | direct typed payload | direct typed payload | OCR/extraction pipeline ([07](07-documents-labs.md)) | assistive vision model, observation draft | import adapter maps source schema |
| Validation | domain-service validation on draft | same | DTO + domain validation | DTO + domain validation | per-field plausibility + unit registry | none clinical; descriptive only | source schema + unit + plausibility |
| Missing info | ask follow-up; never invent (INP-110) | same | optional fields left null | required fields enforced | marked missing | ask contextual questions | left null, flagged |
| Ambiguity | clarification question; transcript shown | clarification question | n/a | inline help | low-confidence → review | uncertainty statement | mapping review queue |
| Confirmation | required before save | required before save | not required (user-authored) | not required (user-authored) | required per value | required; never a diagnosis | per-source policy: auto-import as IMPORTED (unconfirmed) |
| Provenance | USER_REPORTED via VOICE (+ transcript ref) | USER_REPORTED via TEXT | USER_REPORTED | USER_REPORTED | AI_EXTRACTED → USER_CONFIRMED | USER_REPORTED observation + AI description (not stored as fact) | IMPORTED (source system, original id) |
| Duplicates | HDF-050 candidate check | same | same | same | checksum + value check | n/a | HDF-051 |
| Corrections | edit draft or record (revision kept) | same | same | same | correction keeps original | edit observation | correction creates user override, source kept |

## 3. Requirements

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| INP-001 | Tracking is simple, not form-heavy. Multiple methods all update the same records. Traditional forms and long questionnaires are not the only option. | L1124-1127, L1945-1955 | Every high-frequency entry type has a quick-log path; channels share domain services | HDF-060 | M4.5 | IP — REST APIs only |
| INP-002 | Conversational voice input: she describes experiences naturally (e.g. "My period started today"). FEMME AI identifies the information, asks follow-ups and prepares structured records. | L1957-1975 | Voice utterance → draft record of correct type in ≥ target accuracy (AI-064) → confirmation → saved | AI-041, M15.4 | M15.4 | PL |
| INP-003 | Conversational text input with the same functionality. Voice is never required. Conversation context is kept and references to previous records are understood. | L1977-1983 | Text logging parity with voice; "the headache I logged yesterday" resolves to that record | AI-041 | M13.5 | TS — 2026-12-19 (M13.5; [record](../engineering/OWNER-DECISION-M13.5.md)): built and tested on stand-ins; a real model's understanding of natural language and the kinds not yet covered remain open |
| INP-010 | Quick manual interactions for frequently recorded information. | L1985-1989, L1134 | Quick-log entries complete in ≤ 2 interactions from home | — | M4.5 | PL |
| INP-011 | One-tap symptom logging / symptom selection. | L1135, L1993 | Symptom chips from vocabulary; one tap creates entry with now() | HDF-030 | M4.5 | PL |
| INP-012 | Mood selection. Kept as the original source requirement; split on 2026-12-07 (owner-approved M10.1 plan, ADR-032). Parent of INP-111, INP-112. | L1137, L1997 | Mood picker writes WEL mood entry | WEL-010, INP-111, INP-112 | M10.1 | PL — original acceptance criterion unchanged: met only when INP-111, INP-112 are TS |
| INP-111 | One request records a mood check-in, safe to retry (server). Derived from INP-012 on 2026-12-07. | L1137, L1997 | Single-request write with idempotency key; same record as the full form | WEL-042 | M10.1 | AC — accepted 2026-12-07 (owner, M10.1; [record](../engineering/OWNER-DECISION-M10.1.md)); quick check-in write, safe to retry (e2e `wellbeing`, `wellbeing-gaps`) |
| INP-112 | The quick interaction for a mood check-in (screen). Derived from INP-012 on 2026-12-07. | L1137, L1997 | Mood picker | INP-111 | M4.5 | PL |
| INP-013 | Cycle updates: period start and end. | L1139, L1991 | "Period started/ended today" one tap | REP-002 | M4.5 | PL |
| INP-014 | Medication tracking / intake. | L1141, L1999 | "Taken" from reminder or list creates dose log | MED-020 | M4.5 | PL |
| INP-015 | Sleep observations. Kept as the original source requirement; split on 2026-12-07 (owner-approved M10.1 plan, ADR-032). Parent of INP-113, INP-114. | L1143, L2001 | Quick sleep entry (duration/quality) | WEL-030, INP-113, INP-114 | M10.1 | PL — original acceptance criterion unchanged: met only when INP-113, INP-114 are TS |
| INP-113 | One request records a sleep entry, safe to retry (server). Derived from INP-015 on 2026-12-07. | L1143, L2001 | Single-request write with idempotency key; same record as the full form | WEL-040 | M10.1 | AC — accepted 2026-12-07 (owner, M10.1; [record](../engineering/OWNER-DECISION-M10.1.md)); quick sleep write, safe to retry (e2e `sleep-activity`) |
| INP-114 | The quick interaction for a sleep entry (screen). Derived from INP-015 on 2026-12-07. | L1143, L2001 | Quick sleep entry screen | INP-113 | M4.5 | PL |
| INP-016 | Pain intensity. Kept as the original source requirement; split on 2026-12-07 (owner-approved M10.1 plan, ADR-032). Parent of INP-115, INP-116. | L1995 | Quick pain slider → pain entry | CND-GEN-003, INP-115, INP-116 | M10.1 | PL — original acceptance criterion unchanged: met only when INP-115, INP-116 are TS |
| INP-115 | One request records a pain intensity, safe to retry (server). Derived from INP-016 on 2026-12-07. | L1995 | Single-request write with idempotency key; same record as the full form | CND-GEN-003 | M10.1 | AC — accepted 2026-12-07 (owner, M10.1; [record](../engineering/OWNER-DECISION-M10.1.md)); quick symptom write with pain score, safe to retry (e2e `wellbeing`) |
| INP-116 | The quick interaction for a pain intensity (screen). Derived from INP-016 on 2026-12-07. | L1995 | Quick pain slider | INP-115 | M4.5 | PL |
| INP-017 | Hydration. Kept as the original source requirement; split on 2026-12-07 (owner-approved M10.1 plan, ADR-032). Parent of INP-117, INP-118. | L2003 | Tap-to-add hydration | WEL-002, INP-117, INP-118 | M10.1 | PL — original acceptance criterion unchanged: met only when INP-117, INP-118 are TS |
| INP-117 | One request records a drink, safe to retry (server). Derived from INP-017 on 2026-12-07. | L2003 | Single-request write with idempotency key; same record as the full form | WEL-002 | M10.1 | AC — accepted 2026-12-07 (owner, M10.1; [record](../engineering/OWNER-DECISION-M10.1.md)); quick drink write, safe to retry (e2e `food-hydration`) |
| INP-118 | The quick interaction for a drink (screen). Derived from INP-017 on 2026-12-07. | L2003 | Tap-to-add hydration | INP-117 | M4.5 | PL |
| INP-018 | Physical activity. Kept as the original source requirement; split on 2026-12-07 (owner-approved M10.1 plan, ADR-032). Parent of INP-119, INP-120. | L2005 | Quick activity entry | WEL-020, INP-119, INP-120 | M10.1 | PL — original acceptance criterion unchanged: met only when INP-119, INP-120 are TS |
| INP-119 | One request records an activity, safe to retry (server). Derived from INP-018 on 2026-12-07. | L2005 | Single-request write with idempotency key; same record as the full form | WEL-038 | M10.1 | AC — accepted 2026-12-07 (owner, M10.1; [record](../engineering/OWNER-DECISION-M10.1.md)); quick activity write, safe to retry (e2e `sleep-activity`) |
| INP-120 | The quick interaction for an activity (screen). Derived from INP-018 on 2026-12-07. | L2005 | Quick activity screen | INP-119 | M4.5 | PL |
| INP-019 | Pregnancy measurements. | L2007 | Quick BP/weight/glucose in pregnancy mode | PRG-020 | M12.3 | PL |
| INP-020 | Migraine episodes (start now / ended now). | L2009 | Two-tap episode start/stop | CND-MIG-001 | M10.3 | PL |
| INP-021 | Other frequently used entries are configurable as quick actions. | L1145 | Quick-action set user-configurable (PAH-022) | PAH-022 | M14.2 | PL |
| INP-030 | Structured forms remain available for multi-field or precise information (medical history, condition assessments, medication information, pregnancy measurements). | L2011-2015 | Each listed form exists with full fields | — | M4.3 | IP — APIs support full fields |
| INP-031 | Forms adapt and show only relevant fields whenever possible. | L2017 | Conditional fields per type (e.g. observation value codes by type) | — | M4.3 | IP — server-side type-specific validation exists |
| INP-040 | Medical document input (lab reports, prescriptions, certificates, hospital documents, ultrasound/scan reports, others) with extraction, field identification and review/correction before confirmation. | L2019-2035 | = DOC-002..DOC-042 | DOC-029 | M5.2, M5.4 | IP — document upload/extraction/review APIs (TS) |
| INP-041 | Document-driven interaction: upload → extract → review → correct → confirm → connect to existing history. | L1156-1167 | End-to-end flow in UI; confirmed values linked to timeline | DOC-043 | M5.4, M5.5 | TS (API) — e2e `medical-documents`, `document-processing` |
| INP-050 | Image-based input: photographs of visible changes. FEMME AI describes visible characteristics within capability, asks contextual questions and gives education. Image observations never become confirmed diagnoses. | L2037-2043 | Image consent; output contains no diagnosis (AI-033 eval) | AI-030 | M15.5 | PL |
| INP-060 | Connected health data where supported and explicitly authorised (Apple Health, Health Connect, wearables, approved integrations). The original source is preserved. | L2045-2057 | Import records carry source system + original id; per-source consent | IOP-001 | M16.1 | PL |
| INP-070 | Conversational logging flow: "I've had a headache since morning" → FEMME asks about severity, duration and other details → shows the structured entry for confirmation. | L1128-1133 | Golden conversation tests; missing fields asked, not assumed | INP-110 | M13.5 | AC — accepted 2026-12-19 (owner, M13.5; [record](../engineering/OWNER-DECISION-M13.5.md)); within scope: synthetic data, stand-in model, draft content, no real model |
| INP-080 | Interactive analytics: select a date range. | L1146-1147 | Date-range control on all analytics views | — | M11.4 | TS — 2026-12-13 (M11.4): backend tested; no screens or charts ([record](../engineering/OWNER-DECISION-M11.4.md)) |
| INP-081 | Compare recorded periods (e.g. this cycle vs previous). | L1149 | Side-by-side comparison with same metric definitions | REP-008 | M11.4 | TS — 2026-12-13 (M11.4): backend tested; no screens or charts ([record](../engineering/OWNER-DECISION-M11.4.md)) |
| INP-082 | Explore trends. | L1151 | Trend explorer for supported metrics | INT-020 | M11.4 | TS — 2026-12-13 (M11.4): backend tested; no screens or charts ([record](../engineering/OWNER-DECISION-M11.4.md)) |
| INP-083 | Open supporting records from any analytic. | L1153 | Every chart point/finding links to source records | CXI-030 | M11.4 | TS — 2026-12-13 (M11.4): backend tested; no screens or charts ([record](../engineering/OWNER-DECISION-M11.4.md)) |
| INP-084 | See what data contributed to an observation (and what was excluded and why). | L1155 | Finding detail lists included/excluded records with reasons | CXI-030 | M11.4 | AC — accepted 2026-12-13 (owner, M11.4 partial; synthetic data, no screens; [record](../engineering/OWNER-DECISION-M11.4.md)) |
| INP-090 | All interactions feed the same unified record system. FEMME never creates conflicting histories for the same person. | L1169 | = HDF-060/HDF-062; duplicate reconciliation (HDF-052) | HDF-052 | M16.1 | IM — single schema; moved from M2.4 on 2026-12-08 (M2.4 plan): closes with HDF-052 |
| INP-100 | FEMME learns which input methods each woman prefers (from explicit settings and permitted usage signals). | L2058-2059 | Preferred-input profile stored and visible (PAH-010) | PAH-010 | M14.1 | PL |
| INP-101 | Frequent voice users see voice more prominently. | L2061-2063 | Adaptive placement rule with stability threshold (PAH-031) | PAH-031 | M14.2 | PL |
| INP-102 | Quick-logging users get simplified tracking interfaces. | L2065 | Simplified mode toggle/adaptation | PAH-020 | M14.2 | PL |
| INP-103 | Detailed-form users keep comprehensive entry options. | L2067 | Full forms always reachable | — | M14.2 | PL |
| INP-104 | Users who rarely want notifications can use in-app reminders instead. | L2069 | Channel preference respected (NOT-002) | NOT-002 | M8.1 | AC — accepted 2026-12-08 (owner, M8.1; [record](../engineering/OWNER-DECISION-M8.1.md)); e2e `notifications`; in-app only is respected; synthetic data only |
| INP-105 | Preferred interactions are easier to reach, but alternatives are never removed. | L2071 | No adaptation hides an input method entirely (test) | PAH-031 | M14.2 | PL |
| INP-110 | Incomplete information is handled carefully. For "I have been experiencing headaches" the assistant assumes no severity, duration or frequency, asks follow-ups, and preserves missing values instead of inventing them. | L2120-2131 | Draft records keep nulls for unknown fields; eval suite checks zero fabricated values | AI-041 | M13.5 | AC — accepted 2026-12-19 (owner, M13.5; [record](../engineering/OWNER-DECISION-M13.5.md)); within scope: synthetic data, stand-in model, draft content, no real model |

## 4. Tests

- **Channel parity:** the same fact entered via each channel yields equivalent records that differ only in provenance.
- **Fabrication eval:** zero invented values (INP-110).
- **Duplicate-candidate tests:** across channels.
- **Accessibility tests:** quick-log controls.
- **Performance:** quick-log save p95 within the target set in NFR-003.
