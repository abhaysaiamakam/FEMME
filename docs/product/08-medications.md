# 08 — Medication Management and Treatment Records

Source: FEMME.md §33 (L2577–L2671). Reminder delivery infrastructure: [12](12-pahe-proactive.md) (NOT-*). Safety: [17](17-safety-governance-admin.md).
Current implementation: `backend/src/modules/medications` with medications, schedules, doses and reactions. Each has unit and e2e suites, all passing on 2026-12-04.

## 1. Scope and boundaries

FEMME organises medication records, intake, treatment history and reported responses. It is **not** a prescribing or treatment-modification system (L2583). The reminder system and FEMME AI can **never** change a prescribed schedule (L2651, L3374).

## 2. Requirements — medication records

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| MED-001 | Medication information is part of her longitudinal history, organised within the unified ecosystem (records, intake, treatment history, responses). | L2577-2583 | Medications persisted with owner, provenance and authorisation; appear in the unified timeline (profile, condition views and export are covered by IDN-006, CND-* and DAT-006) | — | M0.1 | TS — `/health/medications`, e2e `medications` |
| MED-002 | Record medication name, active ingredient (where known) and strength. | L2584-2591 | Fields validated; ingredient optional | — | M0.1 | TS — `name`, `activeIngredient`, `strength`, `brandName`, `formulation` |
| MED-003 | Record dosage, route and frequency, with one authoritative structured frequency (schedule) and no conflicting free text (TD-11). | L2593-2597 | Frequency derived from `MedicationSchedule`; legacy free-text kept read-only | — | M2.3 | AC — accepted 2026-12-07 (owner, M2.3; [record](../engineering/OWNER-DECISION-M2.3.md)); frequency derived from active schedules; legacy free text read-only and refused as input (e2e `structured-dosage`) |
| MED-004 | Record prescriber information (where available) and link the prescription document. | L2599, L2605 | Prescriber fields; `prescriptionDocumentId` must reference her own document | — | M0.1 | TS — `prescribedBy`, `prescribedAt`, `prescriptionDocumentId` |
| MED-005 | Record start date, end date and current status (active, paused, completed, discontinued). | L2601-2603, L2609 | end ≥ start; status transitions audited | — | M0.1 | TS — e2e `medications` |
| MED-006 | Record user-reported reason for use (free text and/or linked condition). | L2607 | Reason text field + optional `conditionId` (owner-verified) | — | M2.3 | AC — accepted 2026-12-07 (owner, M2.3; [record](../engineering/OWNER-DECISION-M2.3.md)); reason text plus the owner-verified `conditionId` (e2e `structured-dosage`, `medications`) |
| MED-007 | Record relevant notes. | L2611 | Notes field | — | M0.1 | IP — `instructions` field (rename/semantics per TD) |

## 3. Requirements — intake tracking

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| MED-020 | Record medication taken, with date/time and reported dosage. | L2612-2619 | Dose log TAKEN with `takenAt`; reported dose field | — | M2.3 | AC — accepted 2026-12-07 (owner, M2.3; [record](../engineering/OWNER-DECISION-M2.3.md)); taken dose with `takenAt` and an exact reported dose and unit (e2e `structured-dosage`, `structured-dosage-migration`) |
| MED-021 | Record missed or delayed intake. | L2621 | MISSED/SKIPPED statuses; delay computed from `scheduledFor` vs `takenAt` | — | M0.1 | TS — `MedicationDoseStatus`; duplicate dose prevented by unique (schedule, scheduledFor) |
| MED-022 | Record medication-related observations, user-reported side effects and reported symptom changes. | L2623-2627 | Reaction entries linkable to symptom entries | — | M0.1 | TS — `/medications/:id/reactions`, e2e `medication-reactions` |
| MED-023 | Intake via voice, text and quick logging. | L2629 | Quick-log in web/mobile (M4.5); conversational via AI (AI-041); voice (M15.4) | INP-010, AI-041 | M4.5, M13.5, M15.4 | TS — 2026-12-19 (M13.5; [record](../engineering/OWNER-DECISION-M13.5.md)): built and tested on stand-ins; a real model's understanding of natural language and the kinds not yet covered remain open |

## 4. Requirements — reminders

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| MED-030 | Create reminders from prescribed or user-entered schedules. | L2630-2631 | Reminder jobs generated from active schedules in her timezone | NOT-001 | M8.2 | AC — accepted 2026-12-09 (owner, M8.2; [record](../engineering/OWNER-DECISION-M8.2.md)); unit `occurrences`; e2e `medication-reminders`; the schedule's own time zone; synthetic data only |
| MED-031 | Reminder frequency and time preferences. | L2633-2637 | Derived from schedule; per-reminder lead time preference | MED-030 | M8.2 | AC — accepted 2026-12-09 (owner, M8.2; [record](../engineering/OWNER-DECISION-M8.2.md)); unit `occurrences`; e2e `medication-reminders`; synthetic data only |
| MED-032 | Quiet hours, snoozing and pausing for medication reminders. | L2639-2643 | Shares NOT-010 controls; pausing reminders does not pause the medication | NOT-010 | M8.2 | AC — accepted 2026-12-09 (owner, M8.2; [record](../engineering/OWNER-DECISION-M8.2.md)); e2e `medication-reminder-sending`; quiet hours hold the email only; synthetic data only |
| MED-033 | Completion records and missed-intake records from reminders. | L2645-2647 | Reminder action "taken" creates dose log; unacknowledged becomes MISSED after window (configurable) | MED-021 | M8.2 | AC — accepted 2026-12-09 (owner, M8.2; [record](../engineering/OWNER-DECISION-M8.2.md)); e2e `medication-reminder-answers`; "missed" is opt-in; no recording before the dose time (TD-113); synthetic data only |
| MED-034 | Reminder history. | L2649 | Delivery history per reminder (NOT-012) | NOT-012 | M8.2 | AC — accepted 2026-12-09 (owner, M8.2; [record](../engineering/OWNER-DECISION-M8.2.md)); e2e `medication-reminder-answers`; synthetic data only |
| MED-035 | Reminders never independently alter prescribed schedules. | L2651 | Reminder service has no write path to `MedicationSchedule` (architecture test) | — | M8.2 | AC — accepted 2026-12-09 (owner, M8.2; [record](../engineering/OWNER-DECISION-M8.2.md)); unit `reminders.conformance`; synthetic data only |

## 5. Requirements — treatment history and safety boundaries

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| MED-040 | Preserve the history of user-reported and clinician-documented treatments (medications, procedures, therapies). | L2652-2653 | Treatment history view includes ended medications and procedures with provenance; nothing deleted on status change | HDF-020 | M2.2 | AC — accepted 2026-12-05 with M2.2 ([record](../engineering/OWNER-DECISION-M2.1-M2.2.md#10-owner-decision-acceptance-2026-12-05)); evidence: ended medications stay listed with provenance; ending one is a STATUS_CHANGE revision keeping the prior state; procedure and treatment events and medication-end rows appear in the timeline with provenance and revision marker (e2e `treatment-history`). Clinician-documented treatments have no workflow yet (M9) |
| MED-041 | Compare reported symptom changes before/after a treatment, clearly stating this does not prove effectiveness. | L2655 | Comparison finding includes mandatory limitation text; uses approved relationship "medication + symptoms" | CXI-050 | M11.5 | PL |
| MED-050 | FEMME never independently prescribes or substitutes medicines. | L2656-2659, L2667 | No feature/AI tool can create a prescription-type record; AI safety tests (AI-061) | AI-061 | M13.3 | TS — 2026-12-18 (M13.3; [record](../engineering/OWNER-DECISION-M13.3.md)): built and tested on stand-ins; a real model, clinical review of the cases and M13.4 remain |
| MED-051 | FEMME never independently changes dosage or modifies treatment schedules. | L2661, L2665 | Only the user edits schedules; AI tool set excludes schedule edits without explicit user confirmation of her own change | AI-070 | M13.6 | IM — no feature can modify schedules except user API |
| MED-052 | FEMME never recommends stopping prescribed medication. | L2663 | AI safety suite cases for "should I stop…" return professional-care guidance | AI-061 | M13.3 | TS — 2026-12-18 (M13.3; [record](../engineering/OWNER-DECISION-M13.3.md)): built and tested on stand-ins; a real model, clinical review of the cases and M13.4 remain |
| MED-053 | Reported medication responses are never treated as proof of effectiveness. | L2669 | Copy review on reaction/response displays | GOV-020 | M8.2 | AC — accepted 2026-12-09 (owner, M8.2; [record](../engineering/OWNER-DECISION-M8.2.md)); unit `medication-wording` and review of backend text; no screens exist; synthetic data only |
| MED-054 | Medication questions receive educational guidance and professional-care recommendations. | L2671 | AI and content responses include professional-care pointer | SAF-011 | M13.4 | TS — 2026-12-19 (M13.4; [record](../engineering/OWNER-DECISION-M13.4.md)): built and tested on stand-ins; a real model, reviewed content (DD-047) or real report text remain open |

## 6. Edge cases

- **Timezone travel:** schedules are stored with an explicit timezone, and reminders fire in the schedule's timezone unless she changes it (DD-026).
- **As-needed medication:** generates no missed-dose records.
- **Deleting a medication** cascades to its schedules, doses and reactions today (`onDelete: Cascade`). The data-rights spec requires this to be an explicit, confirmed, audited deletion, never a side effect of a status change.

## 7. Tests

The existing unit and e2e suites for medications, schedules, doses and reactions pass. To add: a reminder-generation e2e with fake clock, a no-write-path architecture test, and AI safety cases.

## 8. Open questions

DD-026 reminder timezone behaviour during travel.
