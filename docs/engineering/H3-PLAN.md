# H3 plan: pregnancy and motherhood (M12.3, M12.4, M12.5, mother-and-baby timeline)

Status: **approved 2026-12-20 by the owner ("Approve as recommended"), all ten decisions as recommended.** Frozen SHA-256 is recorded in `H3-STAGES.md`. Backend only; no screens. Product vision sections 6 and 7.

## What already exists (audited, reused)
Pregnancy record, dating, EDD, week, milestones, journal, body changes and photos (M12.1, M12.2); life-stage transitions; measurements (weight, blood pressure pairs, glucose), symptoms, sleep, activity, check-ins; the safety rule engine with `whilePregnancyRecorded` and six demonstration-approved rules including maternal warning signs; governed content (items, versions, reviews) served after approval; notifications with quiet hours and limits; documents with `SCAN_REPORT` and laboratory history. **Nothing for kick counts, contractions, appointments, checklists, birth plans, delivery, recovery or feeding exists.**

## Scope, in four stages
| Stage | Builds | Requirements |
|---|---|---|
| A. Pregnancy tools | Baby movement counter (sessions, counts; a concern always shows urgent guidance, never "normal"); contraction timer (duration and interval to the second, pattern summary, "contact your maternity unit" guidance from an approved rule); hospital bag checklist (default list, editable); birth plan organiser (structured sections, PDF export through the existing report renderer); antenatal appointments; **pregnancy calendar** (appointments, milestones, scans, reminders in one view); **pregnancy overview** (weight, blood pressure, glucose, sleep, activity, nausea, fatigue, medicines and supplements, scans and lab reports filtered to the pregnancy, from existing records, no copies) | PRG-015, 020 to 032, 040 to 048 |
| B. Pregnancy education | Week-by-week (weeks 4 to 40), trimester, nutrition, exercise, food safety, medication safety (educational only, never says a medicine is safe for her), breastfeeding preparation, FAQs: short plain texts from existing real sources (NHS, ICMR, CDC Hear Her), published only in the demonstration database as "demonstration, not clinically reviewed" | PRG-013, 050 to 058 |
| C. Delivery and postpartum | Delivery record (date, mode, outcome, complications) linking pregnancy to postpartum and moving her to postpartum; recovery entries (bleeding, wound, pain); postpartum symptom diary with urgent rules (heavy bleeding, fever, chest pain); wellbeing check-ins with the crisis path; postpartum appointments (same appointment record); feeding logs (breast side, duration, time; expressed and formula amounts; units kept), history and daily totals; mastitis-type observations point to guidance | PPM-001, 002, 010 to 016, 020 to 023 |
| D. Mother-and-baby timeline | Pregnancy, delivery, recovery and feeding events appear in her one timeline and stay navigable pregnancy to delivery to postpartum | PPM-036 |

## Decisions for you (recommended first)
1. **One shared appointment record** built here (kind: antenatal, postpartum, other; optional link to pregnancy, document, doctor name and place; reminders). H4's appointments (M9.6) then reuse it. *Recommended.* Alternative: separate pregnancy-only appointments, then rebuild in H4.
2. **Baby is not an account.** Feeding and birth details live in the mother's own records. Dependents, guardian permissions, vaccination and growth stay M12.6 (out of scope, as you decided). *Recommended.*
3. **Urgent paths reuse the safety engine, plus one small extension**: postpartum rules (`whilePostpartum`, mirror of `whilePregnancyRecorded`). Kick-counter concern and contraction thresholds return approved guidance text directly, not a new rule subject. Pregnancy and postpartum guidance never reassure. *Recommended.*
4. **Postpartum mental wellbeing uses her ordinary check-ins and the existing crisis route, not a screening questionnaire.** DD-019 (which instrument) stays open. *Recommended.* Alternative: wait for your choice of instrument.
5. **Education is drafted by me from existing real sources, in short plain sentences, no numbers about medicines**, approved only in `femme_demo` by the made-up reviewers (same as H0). Week-by-week for every week 4 to 40. *Recommended.* Alternative: only trimester items (about 40% of the writing).
6. **A fifth demonstration woman, postpartum (about 6 weeks after delivery)** with delivery record, recovery, feeding history and one scan report; Priya (week 24) gets kick sessions, appointments, supplements, a bag checklist and a birth plan started. *Recommended.* Alternative: Priya only.
7. **New tables (seven):** appointment, movement session, contraction, checklist item, birth plan, delivery, feeding entry; each with ownership, provenance, revisions, deletion, export and the every-table checks. Recovery uses existing symptoms and measurements. **Cut line if credits run short:** drop birth plan and checklist (PRG-045, 046) first; they are the least demonstrable.
8. **Pregnancy reminders** (appointments, supplements) use the existing notification kinds and controls and stop when the pregnancy ends. A new kind only if none fits. *Recommended.*
9. **Proof:** unit tests for rules and calculations; one e2e per stage on a scratch database; safeguard-removal checks on the urgent paths (concern never reassures, thresholds fire, pregnancy end stops reminders, no other woman reads any of it); targeted AI-safety cases for pregnancy medicines; one full verification at the end of H6, not per stage. Statuses move to Tested with evidence only; **you accept.** *Recommended.*
10. **Stops for you:** after stage A and after stage C (each with a short acceptance record), so you can redirect before more credits are spent.

## Not in H3
Screens; dependents, guardians, vaccination, baby growth (M12.6); clinical review of content (R-08, DD-047 stay open); a validated postpartum screening instrument (DD-019); real data of any kind.

## Honest size
About the size of H1 and H2 together: roughly 7 migrations and tables, 5 to 6 services with routes, one content set of about 55 short items, a generator extension, and 6 to 8 test files. Stages A and C are the heavy ones.
