# 05 — Life Stages: Pregnancy, Maternal Health, Postpartum, Motherhood and Transitions

Source: FEMME.md §5 (L393–L486), §6 (L487–L534), §30.7 life-stage adaptation (L2291–L2306), §31.5 pregnancy safety (L2377).
Related: dependents and guardian model [01 §6](01-identity-account.md), measurements and medications [06](06-health-data-foundation.md) and [08](08-medications.md), safety [17](17-safety-governance-admin.md), personalisation [12](12-pahe-proactive.md).

## 1. Scope and principles

- When she enters pregnancy, the app makes pregnancy the **primary experience** while keeping her full prior history available (L404).
- Pregnancy, delivery, postpartum and motherhood records are **connected**, not scattered (L534).
- Baby records belong to a **dependent identity** under the guardian model (L532, IDN-050..060). They are never stored as part of the mother's records.
- All pregnancy content is **clinically reviewed**. FEMME never gives false reassurance about urgent symptoms (L486). Pregnancy safety information is governed (L2377).
- **Pregnancy loss** and other non-live-birth outcomes are first-class, compassionate state changes (ENG). They stop pregnancy reminders and content immediately and never assume a baby record.

## 2. Life-stage state model

`CYCLE_TRACKING → TRYING_TO_CONCEIVE → PREGNANT → POSTPARTUM → (MOTHERHOOD, parallel with cycle return) → PERIMENOPAUSE → MENOPAUSE`, plus `PREGNANCY_ENDED` (loss/termination) and user-initiated changes in any direction. A transition:

1. is initiated or confirmed by her (never inferred from engagement);
2. changes dashboard emphasis, content, reminders and prediction behaviour (e.g. suppress cycle predictions during pregnancy, DD-016);
3. never deletes or hides history.

## 3. Requirements — transitions

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| LSX-001 | Personalisation accounts for life-stage transitions: menstrual tracking → conception planning → pregnancy → postpartum → motherhood → perimenopause/menopause. | L2291-2304 | State model implemented; each transition changes dashboard, content, reminders per configuration; transition audited | PAH-022 | M12.1 | TS — 2026-12-16 (M12.1): the stage, its history and its availability exist; what the dashboard, content and reminders do for each stage is M14 ([record](../engineering/OWNER-DECISION-M12.1.md)) |
| LSX-002 | Previous health information remains accessible and relevant historical context is never discarded when the experience changes. | L2306, L404 | After each transition, timeline, records and AI context still include prior data (test across all transitions) | TML-001 | M12.1 | AC — accepted 2026-12-16 (owner, M12.1; [record](../engineering/OWNER-DECISION-M12.1.md)); within scope: synthetic data, no screens |
| LSX-003 | Transitions are user-initiated or user-confirmed, never inferred from behaviour or engagement. | ENG; L1069 | No automatic transition code path; suggestions require confirmation | — | M12.1 | AC — accepted 2026-12-16 (owner, M12.1; [record](../engineering/OWNER-DECISION-M12.1.md)); within scope: synthetic data, no screens |
| LSX-004 | Pregnancy-ended (loss/termination) state with compassionate handling: immediate stop of pregnancy notifications/content, optional support resources, no baby record. | ENG | Ending a pregnancy cancels pending pregnancy jobs within one scheduler cycle; support content reviewed | NOT-001, GOV-010 | M12.1 | TS — 2026-12-16 (M12.1): notices stop and no baby record is made (tested); the support content waits for a clinical reviewer (DD-047) ([record](../engineering/OWNER-DECISION-M12.1.md)) |

## 4. Requirements — pregnancy journey

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| PRG-001 | Pregnancy is a major life-stage experience. On entry it becomes primary while prior medical and reproductive history stays accessible. | L393-404 | Pregnancy dashboard default after confirmation; previous history views reachable | LSX-001 | M12.2 | TS — 2026-12-18 (M12.2; [record](../engineering/OWNER-DECISION-M12.2.md)): the pregnancy journey exists as a backend; screens and content remain |
| PRG-010 | Pregnancy week (gestational age), computed from the governing date (LMP, ultrasound or clinician-provided EDD). | L406 | Week computed deterministically from stored dating basis; method shown | GOV-030 | M12.2 | AC — accepted 2026-12-18 (owner, M12.2; [record](../engineering/OWNER-DECISION-M12.2.md)); within scope: synthetic data, no screens; draft rules and lists unreviewed (DD-047) |
| PRG-011 | Trimester. | L408 | Derived from gestational age per approved boundaries | PRG-010 | M12.2 | AC — accepted 2026-12-18 (owner, M12.2; [record](../engineering/OWNER-DECISION-M12.2.md)); within scope: synthetic data, no screens; draft rules and lists unreviewed (DD-047) |
| PRG-012 | Estimated due date with dating basis; a clinician-provided EDD overrides the calculated one and is labelled. | L410 | EDD record keeps basis (LMP/US/IVF/clinician) and history of changes | GOV-030 | M12.2 | AC — accepted 2026-12-18 (owner, M12.2; [record](../engineering/OWNER-DECISION-M12.2.md)); within scope: synthetic data, no screens; draft rules and lists unreviewed (DD-047) |
| PRG-013 | Week-by-week baby development education (reviewed). | L412 | Content keyed by gestational week from registry | GOV-010 | M12.4 | PL |
| PRG-014 | Pregnancy milestones (user and standard, standard list reviewed). | L414 | Milestones appear in timeline | TML-001 | M12.2 | AC — accepted 2026-12-18 (owner, M12.2; [record](../engineering/OWNER-DECISION-M12.2.md)); within scope: synthetic data, no screens; draft rules and lists unreviewed (DD-047) |
| PRG-015 | Pregnancy calendar (appointments, milestones, scans, reminders). | L416 | Calendar view aggregates pregnancy-tagged items | PRG-032 | M12.3 | PL |
| PRG-016 | Maternal body changes log. | L418 | Dated entries with optional photo | GOV-040 | M12.2 | AC — accepted 2026-12-18 (owner, M12.2; [record](../engineering/OWNER-DECISION-M12.2.md)); within scope: synthetic data, no screens; draft rules and lists unreviewed (DD-047) |
| PRG-017 | Pregnancy journal (private). | L420 | Journal excluded from shares/AI unless consented | CON-005 | M12.2 | AC — accepted 2026-12-18 (owner, M12.2; [record](../engineering/OWNER-DECISION-M12.2.md)); within scope: synthetic data, no screens; draft rules and lists unreviewed (DD-047) |
| PRG-018 | Pregnancy photographs in private encrypted storage. | L422 | Photos stored via private storage; never public URLs | DOC-002 | M12.2 | AC — accepted 2026-12-18 (owner, M12.2; [record](../engineering/OWNER-DECISION-M12.2.md)); within scope: synthetic data, no screens; draft rules and lists unreviewed (DD-047) |
| PRG-019 | Pregnancy history (past pregnancies, outcomes, complications) shared with reproductive history. | L424 | Pregnancy entities persist after end; appear in reproductive history (IDN-004) | IDN-004 | M12.2 | AC — accepted 2026-12-18 (owner, M12.2; [record](../engineering/OWNER-DECISION-M12.2.md)); within scope: synthetic data, no screens; draft rules and lists unreviewed (DD-047) |

## 5. Requirements — maternal health tracking

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| PRG-020 | Weight. | L425-426 | Measurement WEIGHT tagged to pregnancy | HDF-040 | M12.3 | IP — measurements exist |
| PRG-021 | Blood pressure, paired systolic/diastolic, with hypertensive-range safety guidance from approved thresholds. | L428 | Paired BP reading; safety rule SAF-003 fires on approved thresholds | HDF-041, SAF-003 | M12.3 | IP — unpaired BP types exist (TD-10) |
| PRG-022 | Blood glucose with context (fasting/post-meal). | L430 | Measurement with context field; units preserved | HDF-040 | M12.3 | IP — `MeasurementType.BLOOD_GLUCOSE` |
| PRG-023 | Sleep. | L432 | WEL sleep | WEL-030 | M12.3 | PL |
| PRG-024 | Physical activity. | L434 | WEL activity | WEL-020 | M12.3 | PL |
| PRG-025 | Nutrition. | L436 | WEL food log | WEL-001 | M12.3 | PL |
| PRG-026 | Hydration. | L438 | WEL hydration | WEL-002 | M12.3 | PL |
| PRG-027 | Nausea (severity, frequency; severe/persistent vomiting safety rule). | L440 | Entry + SAF-001 rule | SAF-001 | M12.3 | PL |
| PRG-028 | Fatigue. | L442 | WEL energy | WEL-010 | M12.3 | PL |
| PRG-029 | Other pregnancy symptoms with urgent-symptom screening (bleeding, severe pain, reduced movements, headache with visual change…, list per governance). | L444 | Symptom entry triggers SAF-003 where listed | SAF-003 | M12.3 | PL |
| PRG-030 | Medication records (pregnancy context). | L446 | Medications view filtered to pregnancy period | MED-001 | M12.3 | IP — `/health/medications` |
| PRG-031 | Supplement records (e.g. folic acid, iron). | L448 | Supplements as medication type SUPPLEMENT | MED-001 | M12.3 | PL |
| PRG-032 | Antenatal appointments. | L450 | Appointment entity linked to pregnancy and documents | IDN-012 | M12.3 | PL |

## 6. Requirements — pregnancy tools

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| PRG-040 | Baby movement counter, with a reduced-movement concern always linked to urgent guidance (never "normal" reassurance). | L451-452 | Session counts stored; concern path shows SAF-003 guidance | SAF-003 | M12.3 | PL |
| PRG-041 | Contraction timer (duration, interval); pattern thresholds per governance trigger "contact your maternity unit" guidance. | L454 | Timer accuracy to 1s; threshold guidance from approved rule | SAF-003 | M12.3 | PL |
| PRG-042 | Ultrasound history. | L456 | Scan entries linked to documents | DOC-001 | M12.3 | PL |
| PRG-043 | Scan history (all scan reports). | L458 | Document type SCAN_REPORT filtered | DOC-010 | M12.3 | IP — `DocumentType.SCAN_REPORT` |
| PRG-044 | Laboratory reports during pregnancy. | L460 | Lab history filtered to pregnancy | DOC-051 | M12.3 | PL |
| PRG-045 | Hospital bag checklist (editable, default list reviewed). | L462 | Checklist CRUD | — | M12.3 | PL |
| PRG-046 | Birth plan organiser (exportable/shareable with care team). | L464 | Birth plan document; exportable PDF | CLN-021 | M12.3 | PL |
| PRG-047 | Appointment calendar. | L466 | = PRG-015 appointments | PRG-032 | M12.3 | PL |
| PRG-048 | Pregnancy reminders (appointments, tests, supplements) under notification controls. | L468 | Reminders obey PRO-010 controls; stop on pregnancy end | NOT-001 | M12.3 | PL |

## 7. Requirements — pregnancy education and safety

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| PRG-050 | Trimester-specific education. | L469-470 | Reviewed content keyed by trimester | GOV-010 | M12.4 | PL |
| PRG-051 | Pregnancy nutrition. | L472 | Reviewed content | GOV-010 | M12.4 | PL |
| PRG-052 | Exercise and activity education. | L474 | Reviewed content | GOV-010 | M12.4 | PL |
| PRG-053 | Food safety information. | L476 | Reviewed content, region-aware | GOV-010 | M12.4 | PL |
| PRG-054 | Medication safety information: educational only, always directing to a clinician. Never states a specific medicine is safe for her. | L478 | Content reviewed; AI safety tests cover pregnancy medication questions (AI-062) | AI-062 | M12.4, M13.3 | PL |
| PRG-055 | Breastfeeding preparation. | L480 | Reviewed content | GOV-010 | M12.4 | PL |
| PRG-056 | Pregnancy FAQs. | L482 | Reviewed content | GOV-010 | M12.4 | PL |
| PRG-057 | Baby development information. | L484 | = PRG-013 | PRG-013 | M12.4 | PL |
| PRG-058 | All pregnancy content is clinically reviewed, and FEMME never provides false reassurance about urgent symptoms. | L486 | Publication blocked without review record; urgent-symptom tests in SAF suite | GOV-011, SAF-003 | M12.4 | PL |
| PRG-059 | Governance: pregnancy safety information approved and versioned. | L2377 | Pregnancy governance pack signed off | GOV-040 | M3.5 | PL |

## 8. Requirements — postpartum, feeding and baby records

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| PPM-001 | Support continues after delivery into postpartum recovery and motherhood. | L487-498 | Delivery outcome transitions to POSTPARTUM (LSX-001) | LSX-001 | M12.5 | PL |
| PPM-002 | Delivery record (date, mode, outcome, complications) links pregnancy and postpartum. | ENG; L534 | Delivery entity referenced by both stages | PRG-019 | M12.5 | PL |
| PPM-010 | Postpartum recovery tracking. | L499-500 | Recovery entries (bleeding/lochia, wound, pain) per pack | GOV-040 | M12.5 | PL |
| PPM-011 | Postpartum symptom diary with urgent-symptom rules (heavy bleeding, fever, chest pain…, per governance). | L502 | SAF-003 rules fire | SAF-003 | M12.5 | PL |
| PPM-012 | Physical wellbeing. | L504 | Wellbeing entries | WEL-010 | M12.5 | PL |
| PPM-013 | Mental wellbeing check-ins using an approved screening approach (DD-019), with crisis pathway. | L506 | Check-in scheduling under user control; SAF-005 crisis routing | SAF-005, PRO-030 | M12.5 | PL |
| PPM-014 | Sleep and recovery. | L508 | WEL sleep | WEL-030 | M12.5 | PL |
| PPM-015 | Postpartum appointments. | L510 | Appointment entity | PRG-032 | M12.5 | PL |
| PPM-016 | Postpartum education (reviewed). | L512 | Reviewed content | GOV-010 | M12.5 | PL |
| PPM-020 | Breastfeeding logs (side, duration, time). | L513-514 | Log entries; timer | — | M12.5 | PL |
| PPM-021 | Feeding records (breast, expressed, formula; amounts). | L516 | Feeding entries; units preserved | HDF-031 | M12.5 | PL |
| PPM-022 | Feeding history. | L518 | History and daily totals | PPM-021 | M12.5 | PL |
| PPM-023 | Relevant maternal observations (e.g. breast pain, mastitis signs → safety guidance). | L520 | Observation vocabulary + SAF-001 | SAF-001 | M12.5 | PL |
| PPM-030 | Baby vaccination records (under dependent identity). | L521-522 | Vaccination entity owned by dependent; schedule source OPEN (DD-020) | IDN-050 | M12.6 | PL |
| PPM-031 | Baby growth (weight, length, head circumference; growth chart standard per DD-021). | L524 | Measurements owned by dependent; chart per approved standard | IDN-050 | M12.6 | PL |
| PPM-032 | Baby development (milestones). | L526 | Milestone checklist from reviewed content | GOV-010 | M12.6 | PL |
| PPM-033 | Baby health history. | L528 | Dependent health events | IDN-050 | M12.6 | PL |
| PPM-034 | Mother-and-child timeline: a combined view built from two authorised timelines, never a merged record store. | L530 | View composes mother's and dependent's timelines with separate authorisation checks | TML-001, IDN-053 | M12.6 | PL |
| PPM-035 | Child records use the dependent-record and guardian-permission model. | L532 | All baby entities owned by `Dependent`; guardian authorisation enforced | IDN-050..IDN-060 | M12.6 | PL |
| PPM-036 | Continuity: pregnancy, delivery, postpartum and motherhood records stay connected. | L534 | Links pregnancy→delivery→postpartum→dependent navigable | PPM-002 | M12.5 | PL |

## 9. Layer responsibilities and tests

- **Backend:** `pregnancy`, `postpartum`, `dependents`, `life-stage` modules; safety-rule evaluation hooks on maternal entries.
- **Database:** Pregnancy (dating basis, EDD history, outcome), Delivery, MaternalCheckIn, FeedingLog, Dependent-owned Vaccination/Growth/Development.
- **Intelligence:** gestational-age calculation (deterministic, versioned); maternal measurement trends (approved relationship "pregnancy + maternal measurements", CXI-050).
- **Frontend:** pregnancy dashboard, tools (timers), journal, feeding timer, dependent switcher.
- **Tests:**
  - golden gestational-age tests;
  - safety-rule tests for every urgent-symptom rule;
  - transition tests (history retained);
  - pregnancy-loss path;
  - dependent isolation.

## 10. Open questions

DD-016 prediction suppression states · DD-019 postpartum mental-wellbeing screening tool · DD-020 vaccination schedule source by jurisdiction · DD-021 infant growth standard.
