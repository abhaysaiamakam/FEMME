# 04 — Condition-Specific Health Intelligence

Source: FEMME.md §3 (L133–L346) and §31.5 condition-specific governance (L2362–L2381).
Related: shared records [06](06-health-data-foundation.md), cross-condition analysis [10](10-intelligence.md), governance [17](17-safety-governance-admin.md), reports [15](15-clinical-connection.md).

## 1. Shared framework

Conditions are **not** ordinary symptom entries (L142). Each condition module provides:

- **Condition profile.** A link to a `MedicalCondition` record with a diagnosis status: diagnosed / suspected / under investigation. FEMME never assumes a condition (L2256).
- **Specialised tracking models.** These are typed, per condition. Conditions do **not** share one generic tracking form (e.g. a migraine episode ≠ a hot flash ≠ a hirsutism score).
- **Shared building blocks** reused, never duplicated: pain model, symptom vocabulary, measurements, medications, labs, lifestyle records, cycle records.
- **Analytics.** Deterministic trends and condition-specific findings, stored as evidence-linked findings (INT-020).
- **Education.** Only published, clinically reviewed content (GOV-010).
- **Reports.** Condition-specific doctor-ready reports (CLN-021).
- **Timeline.** Every entry appears in the unified timeline with a condition tag.
- **Governance pack** (GOV-040): approved scope, terminology, tracking categories, validated calculations, safety and escalation rules, and qualified reviewer sign-off. The pack must exist **before** the module ships.

Shared pain model (CND-GEN-003): intensity on a numeric rating scale 0–10 (scale per governance pack), body location(s) from a body-map vocabulary, start/end, character (optional), impact on activities, relation to period (derived from cycle data, never asked as a fact).

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| CND-GEN-001 | Conditions get specialised experiences (tracking fields, measurements, analytics, education, reports), not generic symptom entries. | L133-144 | Module framework supports typed per-condition entities, dashboards, report templates and content slots | CND-GEN-007 | M10.2 | PL |
| CND-GEN-002 | Condition information connects to the same identity and unified timeline. No condition-private stores. | L346 | Every condition entity has owner FK and timeline branch; included in export/deletion | TML-001, DAT-001 | M10.2 | PL |
| CND-GEN-003 | Shared pain model reused by endometriosis, adenomyosis, migraine, cycle cramps and pelvic pain. | ENG | Single pain entity/value object; condition modules reference it | HDF-030 | M10.1 | PL |
| CND-GEN-004 | Each condition module maintains its own approved scope and content requirements. Shared information may be reused, but guidance stays context-appropriate. | L2362-2365, L2381 | Governance pack (GOV-040) approved before module release; content tagged per condition context | GOV-040 | M3.5 | PL |
| CND-GEN-005 | Condition activation by the user only, with diagnosis status. Engagement or symptoms never auto-assign a condition. | ENG; L1069, L2256 | No code path creates `MedicalCondition` without user or clinician action (test) | — | M10.2 | AC — accepted 2026-12-13 (owner, M10.2 partial; [record](../engineering/OWNER-DECISION-M10.2.md)); unit `condition-modules.conformance`: conditions are created only from her own requests |
| CND-GEN-006 | Condition-specific report framework (template per condition, evidence-linked sections, provenance). | ENG; L196, L224, L254, L318 | Report renders only owner-authorised data; includes data-quality notes | CLN-021 | M10.2 | PL |
| CND-GEN-007 | Generic condition records (name, code, status, diagnosed/resolved dates, source, verification) as the base for modules. | ENG | CRUD with ownership and provenance | — | M0.1 | TS — `/health/conditions`, e2e `medical-conditions` |

## 2. PCOS intelligence

**Scope.** Women living with polycystic ovary syndrome (L146). **Inputs.** Cycle records, skin and hair observations, weight, lifestyle, nutrition, sleep, stress, symptoms, medications/adherence, hormone and metabolic labs. **Analytics.** Cycle-irregularity trend, symptom history, lifestyle-vs-symptom comparisons (association only), changes over time. **Safety.** No diagnosis or treatment advice; weight content handled with clinically reviewed, non-stigmatising language (governance pack). **Evidence.** Every insight cites records (CXI-030).

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| CND-PCOS-001 | Dedicated PCOS experience for women living with PCOS. | L145-146 | PCOS module enabled when the user adds PCOS (any status) | CND-GEN-001 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); read as enabled after her yes; within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-002 | Track irregular menstrual cycles using shared cycle records and variability metrics. | L148-150 | PCOS view shows cycle variability from REP-004; no duplicate cycle entry | REP-004 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-003 | Track acne and skin changes (location, severity scale per pack, optional photo under image consent). | L152 | Skin entries with scale; photo stored only with consent (AI-030) | GOV-040 | M10.4 | PL |
| CND-PCOS-004 | Track hair growth (hirsutism) using an approved scoring approach (DD-017). | L154 | Scoring method from governance pack; entries dated and trendable | GOV-040 | M10.4 | PL |
| CND-PCOS-005 | Track hair loss. | L156 | Dated entries with severity per pack | GOV-040 | M10.4 | PL |
| CND-PCOS-006 | Track weight changes using shared measurements. | L158 | Uses `Measurement` WEIGHT; trend view; neutral language | HDF-040 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-007 | Track exercise and lifestyle. | L160 | Uses WEL activity records | WEL-020 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-008 | Nutrition and dietary logs. | L162 | Uses WEL food log | WEL-001 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-009 | Sleep tracking. | L164 | Uses WEL sleep records | WEL-030 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-010 | Stress tracking. | L166 | Uses WEL stress records | WEL-031 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-011 | General symptom tracking. | L168 | Uses shared symptoms with PCOS tag | HDF-030 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-012 | Medication and treatment adherence. | L170 | Adherence derived from dose logs (MED-020) | MED-020 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-013 | Hormone reports (e.g. androgens, LH/FSH) organised under PCOS. | L172-174 | Lab results tagged to PCOS appear in PCOS records view | DOC-050 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-014 | Metabolic reports (glucose, insulin, lipids). | L176 | Same as above for metabolic panel | DOC-050 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-015 | Relevant biomarkers list defined by governance pack. | L178 | Biomarker list versioned in pack; trend per biomarker | GOV-040 | M10.4 | PL |
| CND-PCOS-016 | Laboratory history under PCOS. | L180 | Filtered lab history | DOC-051 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-017 | Treatment history. | L182 | Medication and procedure history with dates (MED-040) | MED-040 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-018 | Cycle irregularity trends. | L184-186 | Finding with method, version, evidence | REP-034 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-019 | Symptom history. | L188 | Chronological symptom view filterable by type | TML-010 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-020 | Lifestyle and symptom comparisons, presented as associations only. | L190 | Comparison output from approved relationship; no causal wording | CXI-020 | M11.5 | PL |
| CND-PCOS-021 | Changes over time across PCOS indicators. | L192 | Period-over-period comparison with data-quality notes | INT-020 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-022 | Personalised PCOS education (reviewed). | L194 | Content selection uses reviewed PCOS content only | GOV-010 | M10.4 | PL |
| CND-PCOS-023 | PCOS-specific doctor-ready reports. | L196 | PCOS report template | CND-GEN-006 | M10.4 | AC — accepted 2026-12-13 (owner, M10.4 partial; [record](../engineering/OWNER-DECISION-M10.4.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `pcos` |
| CND-PCOS-024 | Governance: PCOS terminology and tracking definitions approved. | L2367 | PCOS governance pack signed off | GOV-040 | M3.5 | PL |

## 3. Endometriosis support

**Inputs.** Pain episodes (shared pain model with body map), digestive and urinary symptoms, fatigue, medications and reported response, daily impact. **Analytics.** Pain within vs outside menstruation, cycle-phase pain patterns. **Safety.** Severe acute pain triggers safety guidance (SAF-001), not reassurance.

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| CND-END-001 | Pelvic pain tracking. | L197-198 | Pain episodes with pelvic locations | CND-GEN-003 | M10.6 | AC — accepted 2026-12-13 (owner, M10.6 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-END-002 | Pain location mapping (body map). | L200 | Body-map vocabulary from governance pack; multiple locations per episode | CND-GEN-003 | M10.6 | PL |
| CND-END-003 | Pain intensity. | L202 | 0–10 scale per pack | CND-GEN-003 | M10.6 | PL |
| CND-END-004 | Pain duration. | L204 | Start/end or duration; ongoing allowed | CND-GEN-003 | M10.6 | AC — accepted 2026-12-13 (owner, M10.6 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-END-005 | Pain during menstruation (derived from cycle data). | L206 | Derived flag computed from cycle records, not user-asserted | REP-002 | M10.6 | AC — accepted 2026-12-13 (owner, M10.6 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-END-006 | Pain outside menstruation (derived). | L208 | Derived flag; counts per cycle | REP-002 | M10.6 | PL |
| CND-END-007 | Digestive symptoms. | L210 | Vocabulary from pack | HDF-030 | M10.6 | PL |
| CND-END-008 | Urinary symptoms. | L212 | Vocabulary from pack | HDF-030 | M10.6 | PL |
| CND-END-009 | Fatigue. | L214 | Daily fatigue scale | WEL-010 | M10.6 | AC — accepted 2026-12-13 (owner, M10.6 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-END-010 | Medication history. | L216 | Filtered medication history | MED-001 | M10.6 | AC — accepted 2026-12-13 (owner, M10.6 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-END-011 | Reported medication response, never presented as proof of effectiveness. | L218 | Response entries linked to medication; disclaimer | MED-053 | M10.6 | IP — `MedicationReaction` |
| CND-END-012 | Impact on daily activities. | L220 | Functional impact scale per pack | GOV-040 | M10.6 | PL |
| CND-END-013 | Cycle-related pain patterns. | L222 | Finding: pain distribution across phases (approved relationship "cycle + pelvic pain") | CXI-050 | M11.5 | PL |
| CND-END-014 | Specialist-ready reports. | L224 | Endometriosis report template | CND-GEN-006 | M10.6 | AC — accepted 2026-12-13 (owner, M10.6 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-END-015 | Governance: endometriosis-related observations approved. | L2371 | Pack signed off | GOV-040 | M3.5 | PL |

## 4. Migraine intelligence

**Inputs.** Episodes (start/end, severity, location, nausea, photo/phonophobia), trigger observations, sleep, stress, food, hydration, weather, medication use and response. **Analytics.** Frequency and severity trends, menstrual association (approved relationship). **Safety.** Red-flag headache features (sudden severe onset, neurological deficits; list from governance pack) route to urgent-care guidance (SAF-002).

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| CND-MIG-001 | Headache start and end times (episode model; ongoing allowed). | L225-226 | Episode CRUD with timestamps and timezone | CND-GEN-001 | M10.3 | AC — accepted 2026-12-13 (owner, M10.3 partial; [record](../engineering/OWNER-DECISION-M10.3.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `migraine` |
| CND-MIG-002 | Pain severity. | L228 | Scale per pack | CND-GEN-003 | M10.3 | PL |
| CND-MIG-003 | Pain location. | L230 | Head-map vocabulary | CND-GEN-003 | M10.3 | AC — accepted 2026-12-13 (owner, M10.3 partial; [record](../engineering/OWNER-DECISION-M10.3.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `migraine` |
| CND-MIG-004 | Nausea. | L232 | Boolean/severity per episode | GOV-040 | M10.3 | PL |
| CND-MIG-005 | Light sensitivity. | L234 | Per-episode flag | GOV-040 | M10.3 | PL |
| CND-MIG-006 | Sound sensitivity. | L236 | Per-episode flag | GOV-040 | M10.3 | PL |
| CND-MIG-007 | Potential trigger observations, user-reported and labelled "potential". | L238 | Trigger vocabulary + free text; never labelled confirmed cause | GOV-040 | M10.3 | AC — accepted 2026-12-13 (owner, M10.3 partial; [record](../engineering/OWNER-DECISION-M10.3.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `migraine` |
| CND-MIG-008 | Sleep and stress context. | L240 | Linked from WEL sleep/stress | WEL-030 | M10.3 | AC — accepted 2026-12-13 (owner, M10.3 partial; [record](../engineering/OWNER-DECISION-M10.3.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `migraine` |
| CND-MIG-009 | Food and hydration context. | L242 | Linked from WEL food/hydration | WEL-002 | M10.3 | AC — accepted 2026-12-13 (owner, M10.3 partial; [record](../engineering/OWNER-DECISION-M10.3.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `migraine` |
| CND-MIG-010 | Weather observations (user-entered; automatic weather source OPEN DD-018 with location privacy). | L244 | Manual weather entry; automatic only with location consent | CLN-032 | M10.3 | AC — accepted 2026-12-13 (owner, M10.3 partial; [record](../engineering/OWNER-DECISION-M10.3.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `migraine` |
| CND-MIG-011 | Medication use per episode (acute medication). | L246 | Dose logs linked to episode | MED-020 | M10.3 | AC — accepted 2026-12-13 (owner, M10.3 partial; [record](../engineering/OWNER-DECISION-M10.3.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `migraine` |
| CND-MIG-012 | Reported medication response. | L248 | Response per dose; no effectiveness claims | MED-053 | M10.3 | AC — accepted 2026-12-13 (owner, M10.3 partial; [record](../engineering/OWNER-DECISION-M10.3.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `migraine` |
| CND-MIG-013 | Menstrual migraine associations (approved relationship "cycle + migraine"). | L250 | Finding reports observed counts within predefined window, with missing-data limits (example L719) | CXI-050 | M11.5 | PL |
| CND-MIG-014 | Frequency and severity trends. | L252 | Monthly frequency/severity with method/version | INT-020 | M10.3 | AC — accepted 2026-12-13 (owner, M10.3 partial; [record](../engineering/OWNER-DECISION-M10.3.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `migraine` |
| CND-MIG-015 | Migraine reports. | L254 | Migraine report template | CND-GEN-006 | M10.3 | AC — accepted 2026-12-13 (owner, M10.3 partial; [record](../engineering/OWNER-DECISION-M10.3.md)); within scope: preview only, unreviewed lists, synthetic data; e2e `migraine` |
| CND-MIG-016 | Governance: migraine symptom categories approved. | L2369 | Pack signed off | GOV-040 | M3.5 | PL |

## 5. Thyroid health

**Inputs.** Condition history, TSH/T3/T4 (free/total distinguished), fatigue/energy, weight, mood, sleep, medication and adherence. **Analytics.** Lab trends with unit normalisation and reference ranges *as printed on each report* (no FEMME-invented thresholds). **Safety.** Never advises dose changes (MED-050).

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| CND-THY-001 | Thyroid condition history. | L255-256 | Condition record(s) with status history | CND-GEN-007 | M10.5 | AC — accepted 2026-12-13 (owner, M10.5 partial; [record](../engineering/OWNER-DECISION-M10.5.md)); within scope: preview only, synthetic data; e2e `thyroid` |
| CND-THY-002 | TSH, T3 and T4 results (free vs total distinguished, units preserved). | L258 | Standardised test codes map TSH/FT3/FT4/TT3/TT4; original values retained | DOC-052 | M10.5 | AC — accepted 2026-12-13 (owner, M10.5 partial; [record](../engineering/OWNER-DECISION-M10.5.md)); within scope: preview only, synthetic data; e2e `thyroid` |
| CND-THY-003 | Fatigue and energy. | L260 | WEL energy entries | WEL-010 | M10.5 | AC — accepted 2026-12-13 (owner, M10.5 partial; [record](../engineering/OWNER-DECISION-M10.5.md)); within scope: preview only, synthetic data; e2e `thyroid` |
| CND-THY-004 | Weight changes. | L262 | Measurements WEIGHT | HDF-040 | M10.5 | AC — accepted 2026-12-13 (owner, M10.5 partial; [record](../engineering/OWNER-DECISION-M10.5.md)); within scope: preview only, synthetic data; e2e `thyroid` |
| CND-THY-005 | Mood changes. | L264 | WEL mood entries | WEL-010 | M10.5 | AC — accepted 2026-12-13 (owner, M10.5 partial; [record](../engineering/OWNER-DECISION-M10.5.md)); within scope: preview only, synthetic data; e2e `thyroid` |
| CND-THY-006 | Sleep. | L266 | WEL sleep | WEL-030 | M10.5 | AC — accepted 2026-12-13 (owner, M10.5 partial; [record](../engineering/OWNER-DECISION-M10.5.md)); within scope: preview only, synthetic data; e2e `thyroid` |
| CND-THY-007 | Medication history. | L268 | Filtered medication history | MED-001 | M10.5 | AC — accepted 2026-12-13 (owner, M10.5 partial; [record](../engineering/OWNER-DECISION-M10.5.md)); within scope: preview only, synthetic data; e2e `thyroid` |
| CND-THY-008 | Medication reminders and adherence. | L270 | Reminders from schedule (MED-030); adherence metric | MED-030 | M10.5 | AC — accepted 2026-12-13 (owner, M10.5 partial; [record](../engineering/OWNER-DECISION-M10.5.md)); as counts; within scope: preview only, synthetic data; e2e `thyroid` |
| CND-THY-009 | Laboratory trends. | L272 | Longitudinal chart with each report's own reference range | DOC-053 | M10.5 | AC — accepted 2026-12-13 (owner, M10.5 partial; [record](../engineering/OWNER-DECISION-M10.5.md)); as history with printed ranges, no chart; within scope: preview only, synthetic data; e2e `thyroid` |
| CND-THY-010 | Thyroid health summaries. | L274 | Summary report template | CND-GEN-006 | M10.5 | AC — accepted 2026-12-13 (owner, M10.5 partial; [record](../engineering/OWNER-DECISION-M10.5.md)); within scope: preview only, synthetic data; e2e `thyroid` |
| CND-THY-011 | Governance: thyroid laboratory terminology approved. | L2373 | Pack signed off incl. test-name mapping | GOV-040 | M3.5 | PL |

## 6. PMDD support

**Inputs.** Daily mood, irritability, anxiety, depressive symptoms, journal, physical symptoms, functioning, quality of life. **Analytics.** Symptom timing relative to cycle (luteal clustering as observation, not diagnosis). **Safety.** Mental-wellbeing safety rules (SAF-005): crisis indicators in journal or chat surface crisis resources immediately; resources and professional-support information always visible.

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| CND-PMD-001 | Daily mood tracking. | L275-276 | Daily entry ≤ 3 taps | WEL-010 | M10.8 | PL |
| CND-PMD-002 | Irritability. | L278 | Daily scale per pack | GOV-040 | M10.8 | PL |
| CND-PMD-003 | Anxiety. | L280 | Daily scale per pack | GOV-040 | M10.8 | PL |
| CND-PMD-004 | Depressive symptoms, with safety-rule screening of responses. | L282 | Items per pack; crisis rule triggers SAF-005 | SAF-005 | M10.8 | PL |
| CND-PMD-005 | Emotional wellbeing journal (private, encrypted, excluded from AI unless consented). | L284 | Journal stored with field-level protection; AI consent check | CON-005 | M10.8 | PL |
| CND-PMD-006 | Physical symptoms. | L286 | Shared symptoms | HDF-030 | M10.8 | AC — accepted 2026-12-13 (owner, M10.8 partial; [record](../engineering/OWNER-DECISION-M10.8.md)); within scope: preview only, synthetic data; e2e `pmdd` |
| CND-PMD-007 | Symptom timing relative to menstrual cycles. | L288 | Chart of symptom scores by cycle day/phase; approved relationship "cycle + symptoms" | CXI-050 | M11.5 | PL |
| CND-PMD-008 | Daily functioning. | L290 | Functioning scale per pack | GOV-040 | M10.8 | PL |
| CND-PMD-009 | Quality-of-life observations. | L292 | QoL entries per pack | GOV-040 | M10.8 | PL |
| CND-PMD-010 | Personalised history. | L294 | Multi-cycle history view | TML-010 | M10.8 | AC — accepted 2026-12-13 (owner, M10.8 partial; [record](../engineering/OWNER-DECISION-M10.8.md)); within scope: preview only, synthetic data; as data, no screen; unit and e2e `pmdd` |
| CND-PMD-011 | Mental health resources (reviewed, region-aware). | L296 | Resources from content registry, region filtered | GOV-010 | M10.8 | PL |
| CND-PMD-012 | Professional support information always reachable. | L298 | Never hidden by personalisation (PAH-033) | SAF-004 | M10.8 | PL |
| CND-PMD-013 | Governance: PMDD-related educational resources approved. | L2375 | Pack signed off | GOV-040 | M3.5 | PL |

## 7. Adenomyosis support

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| CND-ADN-001 | Heavy menstrual bleeding tracking (per-day intensity, product counts per DD-013); very heavy bleeding triggers safety guidance. | L299-300 | Heavy-bleeding entries; SAF-001 rule for flooding/dizziness signs | SAF-001, REP-005 | M10.7 | PL |
| CND-ADN-002 | Pelvic pain. | L302 | Shared pain model | CND-GEN-003 | M10.7 | AC — accepted 2026-12-13 (owner, M10.7 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-ADN-003 | Cramping. | L304 | Pain character "cramping" | CND-GEN-003 | M10.7 | AC — accepted 2026-12-13 (owner, M10.7 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-ADN-004 | Bloating. | L306 | Symptom vocabulary | HDF-030 | M10.7 | AC — accepted 2026-12-13 (owner, M10.7 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-ADN-005 | Fatigue. | L308 | WEL energy/fatigue | WEL-010 | M10.7 | AC — accepted 2026-12-13 (owner, M10.7 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-ADN-006 | Pain intensity and duration. | L310 | Shared pain model | CND-GEN-003 | M10.7 | AC — accepted 2026-12-13 (owner, M10.7 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-ADN-007 | Medication history. | L312 | Filtered medications | MED-001 | M10.7 | AC — accepted 2026-12-13 (owner, M10.7 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-ADN-008 | Cycle-related patterns. | L314 | Approved relationship findings | CXI-050 | M11.5 | PL |
| CND-ADN-009 | Treatment history. | L316 | MED-040 + procedures | MED-040 | M10.7 | AC — accepted 2026-12-13 (owner, M10.7 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-ADN-010 | Doctor-ready reports. | L318 | Adenomyosis report template | CND-GEN-006 | M10.7 | AC — accepted 2026-12-13 (owner, M10.7 partial; [record](../engineering/OWNER-DECISION-M10.6-M10.7.md)); within scope: preview only, synthetic data; e2e `pain` |
| CND-ADN-011 | Governance pack for adenomyosis (not explicitly listed in §31.5; required by L1421–L1435). | L1421-1435 | Pack signed off | GOV-040 | M3.5 | PL |

## 8. Perimenopause and menopause

**Inputs.** Vasomotor symptoms, sleep, mood, period irregularity, genitourinary symptoms, energy, weight/lifestyle. **Analytics.** Longitudinal change, symptom history, sleep association (approved relationship "menopause + sleep"). **Safety.** Postmenopausal bleeding triggers professional-care guidance (SAF-001).

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| CND-MEN-001 | Hot flashes (frequency, severity, time). | L319-320 | Event entries with time-of-day | GOV-040 | M10.9 | PL |
| CND-MEN-002 | Night sweats. | L322 | Nightly entries | GOV-040 | M10.9 | PL |
| CND-MEN-003 | Sleep changes. | L324 | WEL sleep | WEL-030 | M10.9 | AC — accepted 2026-12-13 (owner, M10.9 partial; [record](../engineering/OWNER-DECISION-M10.9.md)); within scope: preview only, synthetic data; e2e `menopause` |
| CND-MEN-004 | Mood and emotional changes. | L326 | WEL mood + SAF-005 | WEL-010 | M10.9 | PL |
| CND-MEN-005 | Period irregularity, using cycle records; postmenopausal bleeding safety rule. | L328 | Variability metrics; SAF-001 rule | REP-004 | M10.9 | PL |
| CND-MEN-006 | Vaginal symptoms (private, sensitive category). | L330 | Sensitive-category flag excluded from shares unless explicitly scoped | CON-026 | M10.9 | PL |
| CND-MEN-007 | Urinary symptoms. | L332 | Vocabulary per pack | HDF-030 | M10.9 | PL |
| CND-MEN-008 | Energy and fatigue. | L334 | WEL energy | WEL-010 | M10.9 | AC — accepted 2026-12-13 (owner, M10.9 partial; [record](../engineering/OWNER-DECISION-M10.9.md)); within scope: preview only, synthetic data; e2e `menopause` |
| CND-MEN-009 | Weight and lifestyle. | L336 | Measurements + WEL | WEL-001 | M10.9 | AC — accepted 2026-12-13 (owner, M10.9 partial; [record](../engineering/OWNER-DECISION-M10.9.md)); within scope: preview only, synthetic data; e2e `menopause` |
| CND-MEN-010 | Menopause symptom history. | L338 | History view | TML-010 | M10.9 | AC — accepted 2026-12-13 (owner, M10.9 partial; [record](../engineering/OWNER-DECISION-M10.9.md)); within scope: preview only, synthetic data; e2e `menopause` |
| CND-MEN-011 | Personalised education (reviewed). | L340 | Reviewed menopause content only | GOV-010 | M10.9 | PL |
| CND-MEN-012 | Healthcare appointment preparation. | L342 | Prep summary (CLN-020) | CLN-020 | M10.9 | PL |
| CND-MEN-013 | Longitudinal changes. | L344 | Multi-year trend findings | INT-020 | M10.9 | PL |
| CND-MEN-014 | Governance: menopause-related educational guidance approved. | L2379 | Pack signed off | GOV-040 | M3.5 | PL |

## 9. Tests (per condition module)

Every module ships with:

- **Unit:** validation of typed entries.
- **E2E:** CRUD with ownership/consent and a timeline branch.
- **Golden tests:** the condition's deterministic findings.
- **Copy/safety review:** no causal or diagnostic language.
- **Safety-rule tests:** for its red flags.
- **Report rendering tests:** report output.
- **Accessibility tests:** its screens.

**Exit gate:** the governance pack is signed off (M3.5) and the module acceptance criteria above are verified.

## 10. Open questions

DD-017 hirsutism scoring method · DD-018 automatic weather source and location consent. Condition prioritisation is set in the roadmap (migraine → PCOS → thyroid → endometriosis → adenomyosis → PMDD → menopause), rationale in [MASTER-ROADMAP §P10](../roadmap/MASTER-ROADMAP.md).
