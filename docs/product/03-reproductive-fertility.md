# 03 — Menstrual, Reproductive Health and Fertility (including Trying to Conceive)

Source: FEMME.md §2 (L65–L132), §4 (L347–L392), §28.2 deterministic responsibilities (cross-ref [10](10-intelligence.md)), §30.7 transitions (cross-ref [12](12-pahe-proactive.md)).
Architecture: [04-intelligence.md](../architecture/04-intelligence.md), [02-backend-data.md](../architecture/02-backend-data.md). ADR-009 (calendar dates), ADR-010 (deterministic reproductive intelligence).

## 1. Scope

This is one of FEMME's foundational domains. It covers recording periods and reproductive observations, deterministic estimates (next period, ovulation, fertile window, phases) that are always presented as estimates with their limitations, and the fertility / trying-to-conceive (TTC) experience. That experience reuses the same history: she never starts from zero (L390–L392).

## 2. Data requirements

| Data | Fields | Current state |
|---|---|---|
| Cycle record | period start (calendar date), period end (optional, ongoing allowed), bleeding intensity, notes, source, verification | `CycleRecord` (`@db.Date`), CRUD `/health/cycles` |
| Reproductive observation | type (BBT, cervical mucus, cervical observation, ovulation test, spotting, intermenstrual bleeding, fertility indicator, other), observed date (+ optional time), value code, numeric value, temperature unit, measurement method, details, notes, optional cycle link (same owner, enforced by composite FK) | `ReproductiveObservation`, CRUD `/health/reproductive-observations` |
| Cycle-day wellbeing | mood, energy, cramps/pain intensity, physical symptoms on a date | Partial: generic `SymptomEntry`; no mood/energy model |
| Prediction | type (NEXT_PERIOD, OVULATION, FERTILE_WINDOW_START/END), predicted date, confidence (optional), algorithm version, evidence record IDs, limitations, generated-at, superseded-at | `CyclePrediction` (no supersession, no evidence field) |
| TTC journey | journey start/end, goal, conception attempts / intercourse log (optional, sensitive), tests, outcomes | Not modelled |

## 3. Calculation rules (deterministic, versioned)

The current implementation (`intelligence/app/reproductive`, verified 2026-12-04) works as follows:

- **Evidence assessment** excludes rejected, invalid-order, overlapping, future-dated and duplicate cycle records, each with a reason code.
- **Eligibility** needs at least 4 accepted period starts (3 intervals). It uses at most the 6 most recent intervals. If the interval range exceeds 7 days, the cycle is flagged *high variability*, ovulation and fertile-window estimates are withheld, and the next-period estimate is still produced but flagged as uncertain.
- **Next period** = latest accepted start + round(median of selected intervals). An estimate that falls on or before the analysis date yields NOT_APPLICABLE.
- **Empirical probabilistic model** needs ≥ 6 intervals.
- **Fertile window and ovulation**: calendar constants exist (luteal estimate 14 days; window −5/+1 days around ovulation) but are not exposed. Using them requires clinical-governance approval (GOV-030) before exposure.
- **Outputs** are always one of GENERATED / INSUFFICIENT_DATA / NOT_APPLICABLE, with limitations text.

Any change to thresholds is a new algorithm version, reviewed under [17 §Clinical governance](17-safety-governance-admin.md). Historical predictions keep the version that produced them (GOV-033).

## 4. Requirements — menstrual cycle tracking

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| REP-001 | Menstrual and reproductive health is a foundational domain, available to every user from day one. | L65-74 | Domain enabled in default experience; reachable within one tap from home | — | M4.3 | IP — backend APIs exist; no client |
| REP-002 | Record period start and end dates as calendar dates; an ongoing period has no end; end ≥ start. | L76 | `YYYY-MM-DD` in/out; reject end < start; reject timestamps | — | M0.1 | TS — `cycle-records.service.ts`, e2e `cycle-records` (442/442 2026-12-04) |
| REP-003 | Cycle length computed start-to-start from accepted records. It is never user-entered as a substitute fact. | L78 | Computed lengths match golden fixtures; excluded records reported with reasons | INT-001 | M7.3 | AC — accepted 2026-12-06 (owner, M7.3); computed start-to-start lengths and exclusion reasons returned by the history API; hand-worked fixtures (leap year, year end); naive reference on 60 random histories (e2e `cycle-analytics`, pytest `test_analytics_engine`, probe) |
| REP-004 | Cycle regularity and variability (range and median of recent intervals, variability flag). Kept as the original source requirement; split on 2026-12-06 (ADR-032). Parent of REP-043, REP-044. | L80 | Variability metrics with version and data-quality fields returned by the analysis API | REP-003, REP-043, REP-044 | M7.3 | PL — original acceptance criterion unchanged: met only when REP-043 (M7.3) and REP-044 (M3.5, needs DD-047) are TS. Split on 2026-12-06 (owner-approved, ADR-032). Parent of REP-043, REP-044. A 7-day constant in legacy `policy.py` is not the flag (M7.3 D6) |
| REP-005 | Bleeding intensity per period (spotting, light, medium, heavy), with optional per-day intensity (DD-013). | L82 | Enum validated; per-day model per DD-013 | — | M7.4 | AC — accepted 2026-12-07 (owner, M7.4; [record](../engineering/OWNER-DECISION-M7.4.md)); bleeding intensity per period and optionally per day (DD-013 product decision, no product counts); **no clinical review** (e2e `bleeding-days`) |
| REP-006 | Period calendar view showing recorded periods, observations, estimates (visually distinct) and today. Kept as the original source requirement; split on 2026-12-06 (ADR-032). Parent of REP-042. | L84 | Estimated days never styled like recorded days; screen-reader labels distinguish them | REP-030, REP-042 | M7.3 | PL — original acceptance criterion unchanged: the view is UI-gated (frontend deferred); the data contract is REP-042. Split on 2026-12-06 (owner-approved, ADR-032). Parent of REP-042 |
| REP-007 | Cycle history: complete list of recorded cycles with lengths, durations and provenance. | L86 | History API returns ordered cycles with computed lengths and exclusion reasons | REP-003 | M7.3 | AC — accepted 2026-12-06 (owner, M7.3); ordered history with computed lengths, durations, exclusion reasons and provenance; records still returned when the service is down (e2e `cycle-analytics`) |
| REP-008 | Historical trends of cycle and period length over time. | L88 | Trend output with method, period and data-quality fields | INT-001 | M7.3 | AC — accepted 2026-12-06 (owner, M7.3); trend output with method, window, exact p-value, slope and data quality; false-alarm rate 3 to 5 in 100 at alpha 0.05 on seeded cohorts (pytest gates, e2e) |
| REP-009 | Record mood and energy, linkable to cycle day. | L90 | Mood/energy entries on a date appear in cycle view and timeline | WEL-010 | M7.4 | AC — accepted 2026-12-07 (owner, M7.4; [record](../engineering/OWNER-DECISION-M7.4.md)); mood and energy check-ins in the calendar with the cycle day, and on the timeline (e2e `cycle-calendar-wellbeing`, `wellbeing`) |
| REP-010 | Record cramps and pain (intensity, location, duration), linkable to cycle day. | L92 | Pain entry uses the shared pain model (CND-GEN-003) | CND-GEN-003 | M7.4 | AC — accepted 2026-12-07 (owner, M7.4; [record](../engineering/OWNER-DECISION-M7.4.md)); pain score, places and recorded span in the calendar with the cycle day, on the shared pain record (e2e `cycle-calendar-wellbeing`) |
| REP-011 | Record physical symptoms with cycle-day context. Kept as the original source requirement; split on 2026-12-07 (owner-approved M7.4 plan, ADR-032). Parent of REP-046, REP-047. | L94 | Symptom quick-log from cycle view; shared symptom vocabulary (HDF-030) | HDF-030, REP-046, REP-047 | M7.4 | PL — original acceptance criterion unchanged: met only when REP-046, REP-047 are TS. Was IP before the split |
| REP-046 | Symptoms recorded with the shared vocabulary appear in the calendar data with their cycle day, and can be recorded for a calendar day in one request (server). Derived from REP-011 on 2026-12-07. | L94 | Calendar entries with cycle day; single-request write | REP-042, HDF-030 | M7.4 | AC — accepted 2026-12-07 (owner, M7.4; [record](../engineering/OWNER-DECISION-M7.4.md)); symptoms with cycle day in the calendar; recordable for a day in one request (e2e `cycle-calendar-wellbeing`) |
| REP-047 | Symptom quick-log from the cycle view (screen). Derived from REP-011 on 2026-12-07. | L94 | Symptom quick-log from cycle view | REP-046 | M4.5 | PL |
| REP-012 | Record spotting and bleeding observations outside the period. | L96 | Spotting/IMB entries visible in calendar and timeline | REP-024 | M7.4 | AC — accepted 2026-12-07 (owner, M7.4; [record](../engineering/OWNER-DECISION-M7.4.md)); spotting and intermenstrual bleeding in calendar and timeline (e2e `cycle-calendar-wellbeing`) |

## 5. Requirements — reproductive observations

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| REP-020 | Record basal body temperature with unit (°C/°F), method (oral, vaginal, rectal, wearable, other) and time. Raw values and units are preserved. | L97-100 | Plausibility bounds per unit; unit stored with value; conversion only for display | — | M0.1 | TS — `reproductive-observation.validator.ts`, e2e `reproductive-observations` |
| REP-021 | Record cervical mucus (dry, sticky, creamy, watery, egg-white). | L102 | Value code restricted to mucus codes | — | M0.1 | TS — `reproductive-observation.validator.ts`, e2e `reproductive-observations` |
| REP-022 | Record cervical observations (position low/medium/high, firmness, openness). | L104 | Codes restricted per observation type | — | M0.1 | TS — same as REP-021 |
| REP-023 | Record LH / ovulation test results (positive, negative, invalid, inconclusive), optionally with brand/photo (photo per DD-014). | L106 | Codes validated; optional details | — | M0.1 | TS — same as REP-021 |
| REP-024 | Record spotting. | L108 | Type SPOTTING with bleeding code | — | M0.1 | TS — same as REP-021 |
| REP-025 | Record intermenstrual bleeding. | L110 | Type INTERMENSTRUAL_BLEEDING | — | M0.1 | TS — same as REP-021 |
| REP-026 | Record other fertility indicators (e.g. ovulation pain, libido, breast tenderness) via controlled vocabulary. | L112 | FERTILITY_INDICATOR with vocabulary per HDF-030 | HDF-030 | M2.3 | AC — accepted 2026-12-07 (owner, M2.3; [record](../engineering/OWNER-DECISION-M2.3.md)); `FERTILITY_INDICATOR` with an optional vocabulary `indicatorCode` and version (e2e `term-coding`) |
| REP-027 | Record other reproductive observations (free category with notes) without loss. | L114 | OTHER type with notes up to 2000 chars | — | M0.1 | TS — same as REP-021 |
| REP-028 | Observations link to the owner's own cycle only; cross-user linkage impossible at DB level. | ENG | Composite FK `(cycleRecordId, userId)` test | — | M0.1 | TS — migration `20261124131210_reproductive_observation_foundation` |

## 6. Requirements — reproductive intelligence

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| REP-030 | Estimated next period, calculated deterministically from recorded history. | L115-118 | Analysis job produces NEXT_PERIOD with evidence IDs, version, limitations; INSUFFICIENT_DATA when <3 intervals | INT-001, CON-001 | M7.2 | AC — accepted 2026-12-06 (owner, M7.2); first-computation job, strict service validation, finding-linked prediction rows, withheld with codes below three intervals (e2e `reproductive-analysis`, 25 tests against the real service; TD-03 closed) |
| REP-031 | Estimated ovulation from calendar and, where available, BBT shift and LH results (method set approved in the rule registry). Kept as the original source requirement; split on 2026-12-06 (ADR-032). Parent of REP-040, REP-041. | L120 | Ovulation estimate cites the method used; withheld when variability is high | REP-040, REP-041 | M7.2 | PL — original acceptance criterion unchanged: met only when REP-040 (M7.2) and REP-041 (M3.5, needs DD-047) are TS. Split on 2026-12-06 (owner-approved, ADR-032). Parent of REP-040, REP-041 |
| REP-032 | Estimated fertile window (start/end). Kept as the original source requirement; split on 2026-12-06 (ADR-032). Parent of REP-040, REP-041. | L122 | Window derived from approved method; withheld with explanation when ineligible | REP-040, REP-041 | M7.2 | PL — original acceptance criterion unchanged: met only when REP-040 (M7.2) and REP-041 (M3.5) are TS. Split on 2026-12-06 (owner-approved, ADR-032). Parent of REP-040, REP-041. Constants in `statistical.py` not exposed |
| REP-040 | Ovulation and fertile-window mechanism: calendar, basal-body-temperature-shift and LH-surge methods fused with uncertainty, every clinical parameter (luteal length, survival span, shift definition) read from a registry rule, evaluated on synthetic cohorts; the analysis is registered only when its rule version is APPROVED. Derived from REP-031 on 2026-12-06. Derived from REP-032 on 2026-12-06. | L120-122 | Methods built and tested with synthetic rules; no clinical parameter in code; inactive in production while no approved rule exists | GOV-030, REP-030 | M7.2 | AC — accepted 2026-12-06 (owner, M7.2); methods built and tested against synthetic rules, no clinical parameter in code, inactive in production while no approved rule exists (e2e `fertility` 11 tests; pytest 1015) |
| REP-041 | Ovulation and fertile-window estimates are activated only on a reviewed, approved method set (clinical review of methods and parameters, wording reviewed). Derived from REP-031 on 2026-12-06. Derived from REP-032 on 2026-12-06. | L120-122 | Approved rule versions exist; activation recorded; reviewed wording | REP-040, GOV-030 | M3.5 | PL — needs clinical reviewers (DD-047, OPEN) |
| REP-042 | Calendar data contract (headless): per-day entries in which recorded periods and observations and estimates are different types with their own label codes, estimates appear only while their finding is current, today comes from her time zone; no styling. Derived from REP-006 on 2026-12-06. | L84 | Calendar API returns typed RECORDED and ESTIMATED entries; stale estimates never shown as future dates; label codes distinguish them for assistive technology | REP-030, REP-045 | M7.3 | AC — accepted 2026-12-06 (owner, M7.3); typed recorded and estimated calendar entries with disjoint label codes, stale estimates listed without dates, her time zone (e2e `cycle-calendar`, 21 unit tests) |
| REP-043 | Variability metrics (range, median, median absolute deviation, coefficient of variation per window, data quality) and the variability-flag mechanism whose threshold is read from a registry rule; inactive until a rule is approved. Derived from REP-004 on 2026-12-06. | L80 | Metrics returned with version and data-quality fields; flag absent with status FLAG_INACTIVE while no approved rule exists; no threshold in code | REP-003, GOV-030 | M7.3 | AC — accepted 2026-12-06 (owner, M7.3); variability metrics always; the flag only from an approved rule, `FLAG_INACTIVE` otherwise (e2e with a synthetic rule retired afterwards) |
| REP-044 | The variability flag is activated only on a reviewed, approved rule (clinical review of the threshold and the wording). Derived from REP-004 on 2026-12-06. | L80 | Approved rule version exists; activation recorded; reviewed wording | REP-043, GOV-030 | M3.5 | PL — needs clinical reviewers (DD-047, OPEN) |
| REP-045 | Cycle-phase mapping: MENSTRUAL from recorded periods; FOLLICULAR, OVULATORY and LUTEAL as estimated labels only while a current ovulation estimate exists, never from a fixed cycle day; every label carries an estimated flag, the finding it rests on and a method version. Derived from REP-033 on 2026-12-06. | L124 | Labels carry basis RECORDED or ESTIMATED and a version; no estimated label without a current ovulation estimate; pregnancy suppresses estimated labels | REP-030, REP-040 | M7.3 | AC — accepted 2026-12-06 (owner, M7.3); MENSTRUAL from recorded periods; other phases only with current estimates, never from a fixed cycle day; estimated flag and version on every label; pregnancy suppression (unit and e2e) |
| REP-033 | Cycle phases (menstrual, follicular, ovulatory, luteal) as estimated labels per day. Kept as the original source requirement; split on 2026-12-06 (ADR-032). Parent of REP-045. | L124 | Phase labels carry "estimated" flag and method version | REP-031, REP-045 | M7.3 | PL — original acceptance criterion unchanged: met only when REP-045 (M7.3) is TS and REP-041 (M3.5, needs DD-047) has activated a current ovulation estimate. Split on 2026-12-06 (owner-approved, ADR-032). Parent of REP-045 |
| REP-034 | Cycle length trends. | L126 | = REP-008 with change-over-time output | REP-008 | M7.3 | AC — accepted 2026-12-06 (owner, M7.3); cycle-length and period-length trends with change over the window and half medians (e2e `cycle-analytics`) |
| REP-035 | Historical cycle variability. | L128 | = REP-004 across full history windows | REP-004 | M7.3 | AC — accepted 2026-12-06 (owner, M7.3); variability for the last 6, 12 and 24 cycles and the whole history, against a naive reference (pytest, probe) |
| REP-036 | Relevant reproductive patterns, e.g. recurring short/long cycles or recurring spotting timing. Each pattern is evidence-linked. | L130 | Patterns stored as findings (INT-020) with supporting records | INT-020 | M7.3 | AC — accepted 2026-12-06 (owner, M7.3); recurring short and long cycles and recurring spotting stored as findings with evidence, under the CYCLE_INSIGHTS consent (e2e `cycle-analytics`, 94 to 99.8% recall on planted patterns) |
| REP-037 | Every prediction is presented as an estimate, never a guarantee, with reliability explained by data quantity and quality. | L132 | UI and API always include limitations; copy review; no "guaranteed/safe days" wording | SAF-010 | M7.2 | IP — Python outputs carry limitations |
| REP-038 | Estimates are not contraception and must never be presented as a contraceptive method. | ENG | Copy review; safety-rule test on assistant answers (AI-060) | SAF-010 | M7.2 | PL |
| REP-039 | Predictions are generated only under the CYCLE_PREDICTION consent purpose, and are superseded and recomputed when underlying records change. Superseded predictions are never shown as current. | ENG; L3086-3090 | Changing a cycle enqueues recalculation; old prediction marked superseded | OPS-030 | M7.2 | AC — accepted 2026-12-06 (owner, M7.2); purpose enforced before any read, a corrected record makes the prediction stale and it is never current, recalculation supersedes it (e2e `reproductive-analysis`, `findings`) |

## 7. Requirements — fertility and trying to conceive

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| FER-001 | Support women who want to understand fertility or plan conception with a dedicated fertility experience. | L347-356 | Fertility journey can be enabled from onboarding or later | IDN-021 | M7.5 | AC — accepted 2026-12-13 (owner, M7.5 partial; [record](../engineering/OWNER-DECISION-M7.5.md)); within scope: preview only, synthetic data, no screens; e2e `fertility-journey` |
| FER-002 | Ovulation estimates in the fertility view (= REP-031). | L358 | = REP-031 | REP-031 | M7.5 | PL |
| FER-003 | Fertile-window estimates (= REP-032). | L360 | = REP-032 | REP-032 | M7.5 | PL |
| FER-004 | Cycle history reused from the same records. | L362 | Fertility view reads existing `CycleRecord`; no copy | REP-007 | M7.5 | AC — accepted 2026-12-13 (owner, M7.5 partial; [record](../engineering/OWNER-DECISION-M7.5.md)); within scope: preview only, synthetic data, no screens; e2e `fertility-journey` |
| FER-005 | Basal body temperature charting with thermal-shift marking (method per GOV-030). | L364 | Chart renders raw values in chosen unit; shift marked only if approved method criteria met | REP-020 | M7.5 | AC — accepted 2026-12-13 (owner, M7.5 partial; [record](../engineering/OWNER-DECISION-M7.5.md)); within scope: preview only, synthetic data, no screens; raw values, no shift marked; e2e `fertility-journey` |
| FER-006 | Cervical mucus observations in fertility view. | L366 | Reuses REP-021 data | REP-021 | M7.5 | AC — accepted 2026-12-13 (owner, M7.5 partial; [record](../engineering/OWNER-DECISION-M7.5.md)); within scope: preview only, synthetic data, no screens; e2e `fertility-journey` |
| FER-007 | Ovulation test records in fertility view. | L368 | Reuses REP-023 data | REP-023 | M7.5 | AC — accepted 2026-12-13 (owner, M7.5 partial; [record](../engineering/OWNER-DECISION-M7.5.md)); within scope: preview only, synthetic data, no screens; e2e `fertility-journey` |
| FER-008 | Other fertility observations in fertility view. | L370 | Reuses REP-026 data | REP-026 | M7.5 | AC — accepted 2026-12-13 (owner, M7.5 partial; [record](../engineering/OWNER-DECISION-M7.5.md)); within scope: preview only, synthetic data, no screens; e2e `fertility-journey` |
| FER-009 | Fertility education, clinically reviewed and versioned. | L372 | Only published, reviewed content (GOV-010) is shown | GOV-010 | M7.5 | PL |
| FER-010 | Personalised fertility calendar combining periods, observations and estimates. | L373-374 | Calendar shows estimate vs recorded distinction; per-user | REP-006 | M7.5 | AC — accepted 2026-12-13 (owner, M7.5 partial; [record](../engineering/OWNER-DECISION-M7.5.md)); within scope: preview only, synthetic data, no screens; e2e `fertility-journey` |
| FER-011 | Ovulation test history list and chart. | L376 | History sorted by date with cycle-day context | REP-023 | M7.5 | AC — accepted 2026-12-13 (owner, M7.5 partial; [record](../engineering/OWNER-DECISION-M7.5.md)); within scope: preview only, synthetic data, no screens; e2e `fertility-journey` |
| FER-012 | Fertility reminders (e.g. test-day, BBT measurement) under notification controls. | L378 | Reminders respect quiet hours, limits, snooze (PRO-010) | NOT-001 | M8.3 | AC — accepted 2026-12-11 (owner, M8.3; [record](../engineering/OWNER-DECISION-M8.3.md)); fixed-time tracking reminders under notification controls; cycle-aware timing waits for the fertility milestone; synthetic data only |
| FER-013 | Health and lifestyle tracking within the TTC journey (sleep, stress, activity, nutrition, supplements). | L380 | Reuses lifestyle records (WEL-001); no TTC-only copies | WEL-001 | M7.5, M10.1 | AC — accepted 2026-12-13 (owner, M7.5 partial; [record](../engineering/OWNER-DECISION-M7.5.md)); within scope: preview only, synthetic data, no screens; e2e `fertility-journey` |
| FER-014 | Conception journey records (start, attempts log, tests, outcomes), with sensitive-data handling. | L382 | Journey entity with optional sensitive fields excluded from AI context unless separately consented | CON-005 | M7.5 | AC — accepted 2026-12-13 (owner, M7.5 partial; [record](../engineering/OWNER-DECISION-M7.5.md)); within scope: preview only, synthetic data, no screens; no AI exists to exclude it from; e2e `fertility-records` |
| FER-015 | Doctor-appointment preparation for fertility (summary of cycles, observations, tests, questions). | L384 | Generates prep summary from records; evidence-linked | CLN-020 | M9.3 | PL |
| FER-016 | Fertility reports (PDF/shareable) from recorded data. | L386 | Report contains only selected data; provenance shown | CLN-021 | M9.3 | PL |
| FER-017 | Link relevant medical documents (e.g. hormone tests, semen analysis for partner per DD-015) to the fertility journey. | L388 | Documents tagged to journey appear in its view | DOC-001 | M7.5 | AC — accepted 2026-12-13 (owner, M7.5 partial; [record](../engineering/OWNER-DECISION-M7.5.md)); within scope: preview only, synthetic data, no screens; e2e `fertility-records` |
| FER-018 | The fertility journey reuses existing cycle history and observations. Moving from cycle tracking to TTC requires no re-entry. | L390-392 | Switching journey retains all records; no migration step | REP-007 | M7.5 | AC — accepted 2026-12-13 (owner, M7.5 partial; [record](../engineering/OWNER-DECISION-M7.5.md)); within scope: preview only, synthetic data, no screens; e2e `fertility-journey` |

## 8. Edge cases

- Overlapping periods are excluded from analysis, with a reason. The user is prompted to correct them, never silently merged.
- Future-dated records are excluded from analysis.
- Records with REJECTED verification are excluded; unverified records are included with a caution (current policy).
- Pregnancy, postpartum, breastfeeding, hormonal contraception and peri/menopause context must suppress or annotate cycle predictions (DD-016), because calendar estimates are not meaningful during those states.
- BBT recorded with mixed units: values are compared only after unit normalisation (HDF-031).

## 9. Layer responsibilities

| Layer | Responsibility |
|---|---|
| Backend | `cycle-records`, `reproductive-observations`, `cycle-predictions` (existing); new prediction job processor (BullMQ), TTC journey module |
| Database | existing models; add `CyclePrediction.supersededAt`, evidence references, `inputHash`; TTC journey tables; wellbeing entries (WEL) |
| API | existing CRUD; new `GET /health/cycles/analysis` (metrics, phases), `GET /health/fertility/*` |
| Intelligence | FastAPI `/reproductive/analyse` endpoint over `assessment.py` + models; versioned contract; golden tests |
| Frontend | period calendar, quick log, cycle history/trends, fertility calendar, BBT chart, LH history |
| Privacy/safety | CYCLE_PREDICTION consent; estimates labelled; contraception disclaimer; TTC sensitive fields |

## 10. Tests

Existing: unit and e2e for cycle records, reproductive observations and cycle predictions (pass 2026-12-04), and 65 Python tests. To add: a backend↔Python contract test, a prediction job e2e (consent on/off), supersession on edit, golden fixtures per algorithm version, UI tests distinguishing estimate from record, and accessibility of charts.

## 11. Open questions

DD-013 per-day bleeding intensity · DD-014 LH test photo capture · DD-015 partner data in fertility records · DD-016 cycle-prediction suppression states.
