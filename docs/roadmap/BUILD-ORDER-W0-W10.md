# Build order by wave (W0 to W10)

A reading view of the approved [backend, intelligence and AI plan](BACKEND-INTELLIGENCE-AI-PLAN.md), generated 2026-12-08 from that plan, the [milestone tracker](MILESTONE-TRACKER.md) and the [deferred decisions](DEFERRED-DECISIONS.md). **It changes nothing:** the plan decides the order, the tracker decides status. Rows are numbered in the order the plan lists them.

**89 items (M11.6 added 2026-12-15; the counts below were not regenerated):** 68 Planned, 19 Accepted, 1 Blocked.

Per the plan: after W0, the waves W1, W2 and W5 may run side by side; W6 to W9 can be built but not released without clinical reviewers (DD-047) and the real-data gate G2; the AI wave stays after G2 unless you decide otherwise (B7).

## Next up

1. **M10.8** PMDD with a self-harm path (W6, plan first). **M10.2** to **M10.7** and **M10.9** are partially accepted; **M3.4** is implemented and tested, waiting for clinical review
2. The rest of W3 (**M5.1** and **M5.2** accepted 2026-12-08; **M5.3** accepted 2026-12-09; **M5.5** and **M8.3** accepted 2026-12-11; then M8.4; **M8.2** accepted 2026-12-09)

**W0 is closed** (both milestones accepted; dependents design approved, ADR-070). **W1:** all seven items accepted (S3 as M2.9). **W2:** all five milestones accepted.


## W0 Close and prepare
Onboarding closed; rule registry audited; the dependent-ownership model designed before M2.7, M9.1 and M13.2.

Wave decisions named by the plan: none.

| # | Milestone | What it is | Status | Depends on | Open decisions listed against it |
|---|---|---|---|---|---|
| 1 | M1.6 | Adaptive onboarding | Accepted | M1.5 | — |
| 2 | M3.3 | Rule & relationship registry | Accepted | M3.1 | — |

## W1 Foundation
Timeline filters, duplicate detection, vocabularies, **data rights**, content workflow API, server half of offline sync.

Wave decisions named by the plan: DD-022, DD-050, DD-055 to DD-057.

| # | Milestone | What it is | Status | Depends on | Open decisions listed against it |
|---|---|---|---|---|---|
| 3 | M2.5 | Timeline completion | Accepted | M2.1 | — |
| 4 | M2.4 | Duplicate detection & reconciliation | Accepted | M2.1 | — |
| 5 | M2.3 | Standardisation & controlled vocabularies | Accepted | M2.1, DD-022 | — |
| 6 | M2.8 | Partial dates on the remaining record types | Accepted | M2.3 | — |
| 7 | M2.7 | Data rights v1 (export, deletion, retention, closure) | Accepted | M2.1 | — |
| 8 | M3.2 | Content review workflow & CMS | Accepted | M3.1 | — |
| 9 | S3 | Offline sync, server half (M2.9) | Accepted | M2.4, M2.6 | — |

## W2 Intelligence core
Findings and evidence store, cycle prediction jobs (wiring the existing library), lifestyle records, cycle analytics APIs.

Wave decisions named by the plan: DD-016, DD-013, DD-037.

| # | Milestone | What it is | Status | Depends on | Open decisions listed against it |
|---|---|---|---|---|---|
| 10 | M7.1 | Findings & evidence store with recalculation | Accepted | M2.1, M3.3 | — |
| 11 | M7.2 | Reproductive analysis service & prediction jobs | Accepted | M7.1, M1.3 | DD-016 |
| 12 | M10.1 | Lifestyle & wellbeing records | Accepted | M2.3, M2.8 | DD-037 |
| 13 | M7.3 | Cycle analytics & calendar | Accepted | M7.2, M4.3 | — |
| 14 | M7.4 | Cycle-linked symptom & wellbeing logging | Accepted | M7.3, M10.1 | — |

## W3 Safety, notifications, documents
Notifications, safety rules and emergency guidance, encrypted storage, extraction quality, lab intelligence, medication reminders and check-ins.

Wave decisions named by the plan: ADR-013, DD-045, DD-048, DD-049, DD-022 to DD-026, DD-034.

| # | Milestone | What it is | Status | Depends on | Open decisions listed against it |
|---|---|---|---|---|---|
| 15 | M8.1 | Notification infrastructure | Accepted | M0.5 | DD-034 |
| 16 | M3.4 | Safety rules & emergency guidance | Tested | M3.3 | DD-045 |
| 17 | M5.1 | Encrypted private object storage | Accepted | ADR-013 | DD-049 |
| 18 | M5.2 | Document intake & classification | Accepted | M5.1 | — |
| 19 | M5.3 | Extraction quality & evaluation | Accepted | M5.2 | — |
| 20 | M5.5 | Laboratory intelligence | Accepted | M2.3, M5.4 | — |
| 21 | M8.2 | Medication reminders | Accepted | M8.1 | DD-026 |
| 22 | M8.3 | Check-ins & tracking reminders | Accepted | M8.1 | — |
| 23 | M8.4 | Clinical-escalation separation | Planned | M8.1, M3.4 | — |

## W4 Real-data readiness (Gate G2)
Backups, observability, privacy-conscious metrics before beta, threat model, DPDP review, incident response, real-world extraction hardening.

Wave decisions named by the plan: DD-051, DD-053, DD-005.

| # | Milestone | What it is | Status | Depends on | Open decisions listed against it |
|---|---|---|---|---|---|
| 24 | M6.2 | Backup, restore & DR baseline | Planned | M0.5 | DD-051 |
| 25 | M6.5 | Production observability & deployment | Planned | M0.5 | DD-053 |
| 26 | M20.3 | Product & intelligence analytics | Planned | M1.3 | — |
| 27 | M6.1 | Threat model & security assessment | Accepted | P1, P2, M5.1 | — |
| 28 | M6.4 | Compliance (DPDP) & third-party review | Planned | M2.7 | — |
| 29 | M6.3 | Incident response | Planned | M6.1, M6.4 | DD-005 |
| 30 | M5.6 | Real-world extraction hardening | Planned | M5.4, M6.4 | — |

## W5 Clinical connection
Sharing and access history, six-digit codes, doctor-ready PDF reports, specialist verification, nearby discovery.

Wave decisions named by the plan: DD-006 to DD-010, DD-038, DD-052.

| # | Milestone | What it is | Status | Depends on | Open decisions listed against it |
|---|---|---|---|---|---|
| 31 | M9.1 | Sharing API & access history | Planned | M1.3, M2.6 | DD-007, DD-009, DD-010 |
| 32 | M9.2 | Six-digit access codes | Planned | M9.1, DD-006, DD-008 | DD-006, DD-008 |
| 33 | M9.3 | Doctor-ready reports & PDF generation | Tested | M9.1 | DD-052 |
| 34 | M9.4 | Specialist directory & credential verification | Planned | M1.4, DD-038 | DD-038 |
| 35 | M9.5 | Nearby discovery | Planned | M9.4 | — |
| 35a | M9.6 | Appointments and visit preparation | Planned | M2.5, M9.1 | proposed 2026-12-20 (G7) |

## W6 Conditions and cross-condition intelligence
Governance packs, seven condition modules, fertility and TTC, the cross-condition engine with approved relationships.

Wave decisions named by the plan: DD-047, DD-014, DD-015, DD-017, DD-018, DD-027, DD-028.

| # | Milestone | What it is | Status | Depends on | Open decisions listed against it |
|---|---|---|---|---|---|
| 36 | M3.5 | Condition & life-stage governance packs | Planned | M3.2, DD-047 | DD-047 |
| 37 | M10.2 | Condition module framework | Tested | M3.5, M7.1 | — |
| 38 | M10.3 | Migraine module | Tested | M10.2 | DD-018 |
| 39 | M10.4 | PCOS module | Tested | M10.2, M5.5 | DD-017 |
| 40 | M10.5 | Thyroid module | Tested | M10.2, M5.5 | — |
| 41 | M10.6 | Endometriosis module | Tested | M10.2 | — |
| 42 | M10.7 | Adenomyosis module | Tested | M10.2 | — |
| 43 | M10.8 | PMDD module | Tested | M10.2, M3.4 | — |
| 44 | M10.9 | Perimenopause & menopause module | Tested | M10.2 | — |
| 44a | M5.7 | Condition mentions in documents (added 2026-12-13) | Planned | M5.3, M10.9 | — |
| 45 | M7.5 | Fertility & TTC journey | Tested | M7.3, M3.5, M10.1 | DD-014, DD-015 |
| 46 | M11.1 | CXI data layer, normalisation & alignment | Accepted | M7.1, M2.3 | — |
| 47 | M11.2 | Relationship & feature engine | Accepted | M11.1, M3.3 | — |
| 48 | M11.3 | Analytical methods library | Accepted | M11.2 | DD-028 |
| 49 | M11.4 | Evidence-aware insights & interactive analytics | Tested | M11.3, M4.4 | — |
| 50 | M11.5 | Approved relationship set v1 | Planned | M11.4, M10.3, M10.4 | DD-027 |
| 50a | M11.7 | Lifestyle domains in cross-condition intelligence | Planned | M11.5, M10.1 | proposed 2026-12-20 (G1) |
| 50a | M11.6 | Personal pattern discovery (added 2026-12-15) | Planned | M11.4, M7.1 | DD-047 |

## W7 Life stages
Pregnancy, postpartum, feeding, dependents, guardians, baby records.

Wave decisions named by the plan: DD-003, DD-004, DD-019 to DD-021.

| # | Milestone | What it is | Status | Depends on | Open decisions listed against it |
|---|---|---|---|---|---|
| 51 | M12.1 | Life-stage transitions | Tested | M1.6, M8.1 | — |
| 52 | M12.2 | Pregnancy journey | Tested | M12.1, M3.5 | — |
| 53 | M12.3 | Maternal tracking & pregnancy tools | Planned | M12.2, M3.4 | — |
| 54 | M12.4 | Pregnancy education & safety | Planned | M12.2, M3.2 | — |
| 55 | M12.5 | Postpartum recovery & feeding | Planned | M12.1 | DD-019 |
| 56 | M12.6 | Dependents, guardians & baby records | Planned | M12.5, DD-003, DD-004 | DD-003, DD-004, DD-020, DD-021 |

## W8 FEMME AI
Platform and privacy, orchestrator over her whole authorised context, safety layer and evaluation gate, assistant, conversational logging, controlled actions, multilingual, voice and image backends.

Wave decisions named by the plan: DD-030, DD-031, DD-029, DD-044.

| # | Milestone | What it is | Status | Depends on | Open decisions listed against it |
|---|---|---|---|---|---|
| 57 | M13.1 | AI platform foundation & privacy controls | Tested | P6, DD-030 | DD-030, DD-031 |
| 58 | M13.2 | Orchestrator & permission-aware retrieval | Tested | M13.1, M7.1 | — |
| 59 | M13.3 | AI safety layer & evaluation harness | Tested | M13.2, M3.4 | DD-029 |
| 60 | M13.4 | Assistant v1 | Tested | M13.3 | — |
| 61 | M13.5 | Conversational text logging | Tested | M13.3 | — |
| 62 | M13.6 | Controlled AI actions | Tested | M13.5 | — |
| 62a | M13.10 | Conversational logging for every domain | Planned | M13.5 | DD-047 |
| 63 | M13.7 | Multilingual assistance | Tested | M13.4, M3.2 | DD-044 |
| 63a | M13.8 | Voice companion: calm voice and a consented loved one's voice (added 2026-12-18) | Planned | M13.4, S1 | DD-030, DD-031 |
| 63b | M13.9 | Condition-journey data for FEMME AI (PMDD days, fertility attempts, bleeding days, life stage; added 2026-12-18) | Tested | M13.2 | — |
| 64 | S1 | Voice backend (speech to text, spoken answers) | Tested | M13.5 | accepted by the owner 2026-12-20 as Tested; no engine measured yet, real speech review open |
| 65 | S2 | Image backend (consent, storage, vision adapter) | Planned | M13.3 | — |

## W9 Adaptive experience and behaviour
Preferences and adaptation with stability and safety pinning, proactive support, device signals and baselines, wellness experiences.

Wave decisions named by the plan: DD-032, DD-033, DD-035, DD-036.

| # | Milestone | What it is | Status | Depends on | Open decisions listed against it |
|---|---|---|---|---|---|
| 66 | M14.1 | Preference store & transparency | Tested | M4.5 | — |
| 67 | M14.2 | Adaptive experience & stability | Tested | M14.1 | DD-032 |
| 68 | M14.3 | Personalisation evaluation | Tested | M14.2 | — |
| 69 | M14.4 | Proactive observations & follow-ups | Tested | M8.1, M11.4 | DD-033 |
| 70 | M14.5 | AI–PAHE integration | Tested | M13.4, M14.2 | — |
| 71 | M17.1 | Behaviour signal collection | Planned | M15.1, M1.3 | DD-035, DD-036 |
| 72 | M17.2 | Behaviour baseline & change engine | Planned | M17.1, M11.3 | — |
| 73 | M17.3 | Wellness experiences | Planned | M10.1, M3.2 | DD-037 |
| 73a | M17.4 | Environmental context signals | Planned | M17.1, M9.5 | proposed 2026-12-20 (G5); provider decision needed |

## W10 Ecosystem, ML and scale
Integrations and FHIR (ABDM Blocked, DD-041), community and partner sharing, validated ML, scale, production validation.

Wave decisions named by the plan: DD-039 to DD-041, DD-046, DD-012.

| # | Milestone | What it is | Status | Depends on | Open decisions listed against it |
|---|---|---|---|---|---|
| 74 | M16.1 | Integration framework | Planned | M2.4, M2.1 | — |
| 75 | M16.2 | HealthKit & Health Connect | Planned | M16.1, M15.1 | DD-039 |
| 76 | M16.3 | Wearables | Planned | M16.1, DD-040 | DD-040 |
| 77 | M16.4 | Labs, providers & FHIR | Planned | M16.1, M5.5 | — |
| 78 | M16.5 | ABDM-compatible integration | Blocked | M16.4, DD-041 | DD-041 |
| 79 | M18.1 | Social profiles & graph | Planned | M1.4 | — |
| 80 | M18.2 | Communities & moderation | Planned | M18.1, M3.4 | DD-046 |
| 81 | M18.3 | Messaging | Planned | M18.2 | — |
| 82 | M18.4 | Partner mode & trusted-person sharing | Planned | M18.1, M9.1 | — |
| 83 | M19.1 | ML governance & data readiness | Planned | M11.5, M13.3 | — |
| 84 | M19.2 | Candidate model validation | Planned | M19.1 | — |
| 85 | M20.1 | Scale & performance | Planned | M6.5 | DD-012 |
| 86 | M20.2 | DR drills & continuous security | Planned | M6.2, M6.1 | — |
| 87 | M20.4 | Regional languages & translation review | Planned | M13.7, M3.2 | DD-044 |
| 88 | M20.5 | Production validation programme | Planned | Gate G2 | — |

## Where a dependency is not earlier in this order

| Milestone | Depends on | Note |
|---|---|---|
| M7.2 (W2) | M1.3 | built before this plan, not yet accepted; status Tested |
| M7.3 (W2) | M4.3 | deferred screen or mobile work; status Planned |
| M5.5 (W3) | M5.4 | deferred screen or mobile work; status Planned |
| M20.3 (W4) | M1.3 | built before this plan, not yet accepted; status Tested |
| M5.6 (W4) | M5.4 | deferred screen or mobile work; status Planned |
| M9.1 (W5) | M1.3 | built before this plan, not yet accepted; status Tested |
| M9.4 (W5) | M1.4 | built before this plan, not yet accepted; status Tested |
| M11.4 (W6) | M4.4 | deferred screen or mobile work; status Planned |
| M14.1 (W9) | M4.5 | deferred screen or mobile work; status Planned |
| M17.1 (W9) | M15.1 | deferred screen or mobile work; status Planned |
| M17.1 (W9) | M1.3 | built before this plan, not yet accepted; status Tested |
| M16.2 (W10) | M15.1 | deferred screen or mobile work; status Planned |
| M18.1 (W10) | M1.4 | built before this plan, not yet accepted; status Tested |

Dependencies on screen milestones are met by the plan's headless splits (S6) where it names them; any other entry here is to be settled when that milestone is planned. Open-decision cells list only decisions whose "needed by" column names that milestone.
