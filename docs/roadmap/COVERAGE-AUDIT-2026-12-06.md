# FEMME coverage audit: backend, intelligence, AI, data, privacy, clinical and operational capability

Read-only audit, 2026-12-06, recorded in the repository with the approved [backend, intelligence and AI plan](BACKEND-INTELLIGENCE-AI-PLAN.md). **The audit itself changed no file, status, plan or code.** Sources: `FEMME.md` (3,782 lines, 225 headings), `docs/product/*.md` (973 requirements), `SOURCE-REGISTER.md`, `MASTER-ROADMAP.md`, `MILESTONE-TRACKER.md` (109 milestones), `DEFERRED-DECISIONS.md`, `docs/architecture/01 to 06`.

## 1. Verdict at requirement level

- **973 of 973 requirements have at least one milestone**; no milestone is empty; no requirement names an unknown milestone.
- **225 of 225 FEMME.md headings** map to at least one requirement (the source register has no heading without IDs).
- **1,054 list items in FEMME.md** were tested against the requirements mapped to their section: 48 fell below the lexical threshold and every one was read by hand. All are covered in meaning by a neighbouring broader requirement; three ("Incorrect transcription", "Forgotten credentials", "Transparent about why FEMME is bringing something up") match no wording but are AI-064, IDN-070 to IDN-073 and PRO-044 to PRO-046.
- A keyword audit of 100 focus-area terms found two terms in FEMME.md with no requirement wording: "speech" (covered by AI-036, AI-064, INP-002) and "fitness" (a section heading covered by WEL-xxx).
- **So no capability in the vision text is unmapped.** The gaps are structural: who owns the backend half, and what order.

## 2. Capability matrix (exact IDs by owning milestone)

### 1 Unified multimodal input and structured-record pipeline
**Verdict: Partially Covered.** 44 requirements; status {'PL': 33, 'TS': 1, 'IM': 1, 'IP': 9}. UI or mobile only: INP-001–002, INP-010–011, INP-013–014, INP-030–031, INP-050.

All 44 requirements are owned. Gaps: voice (INP-002) and image (INP-050) input are owned only by mobile milestones M15.4 and M15.5, so their backend halves (speech-to-text, assistive vision, consent, drafts) have no backend owner; quick-log and forms (INP-001, 010–014, 030–031) are UI milestones over APIs that already exist; INP-080–084 (interactive analytics) and INP-100–105 (preferred input) sit behind UI-gated milestones M11.4 and M14.1/M14.2. The channel-agnostic draft-and-confirm service (HDF-012, INP-070, INP-110) is owned inside the AI milestone M13.5 but must serve every channel.

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M2.4 | Duplicate detection & reconciliation | Planned | HDF-050–052, INP-090 |
| M4.3 | Core record UIs | Planned | INP-030–031 |
| M4.5 | Dashboard v1 & quick logging | Planned | INP-001, INP-010–011, INP-013–014 |
| M5.2 | Document intake & classification | Planned | DOC-009, INP-040 |
| M5.4 | Document review & history UI | Planned | INP-040–041 |
| M5.5 | Laboratory intelligence | Planned | INP-041 |
| M8.1 | Notification infrastructure | Planned | INP-104 |
| M9.2 | Six-digit access codes | Planned | HDF-010, HDF-024 |
| M10.1 | Lifestyle & wellbeing records | Planned | INP-012, INP-015–018 |
| M10.3 | Migraine module | Planned | INP-020 |
| M11.4 | Evidence-aware insights & interactive analytics | Planned | INP-080–084 |
| M12.3 | Maternal tracking & pregnancy tools | Planned | INP-019 |
| M13.5 | Conversational text logging | Planned | HDF-012, INP-003, INP-070, INP-110 |
| M14.1 | Preference store & transparency | Planned | INP-100 |
| M14.2 | Adaptive experience & stability | Planned | INP-021, INP-101–103, INP-105 |
| M15.4 | Voice interaction | Planned | INP-002 |
| M15.5 | Image-based observations | Planned | INP-050 |
| M16.1 | Integration framework | Planned | HDF-004, HDF-019, HDF-051, INP-060 |

### 2 Medication and treatment management
**Verdict: Covered.** 41 requirements; status {'IM': 2, 'TS': 8, 'IP': 8, 'AC': 1, 'PL': 22}. UI or mobile only: AI-036, INP-014.

MED-001 to MED-054 are all owned: records and dosage history (M0.1, done), side effects and missed doses (MED-021, 022), treatment history (MED-040, M2.2 Accepted), reminders (M8.2), prescription links (MED-004, DOC-009), and the safety boundaries (MED-050 to MED-054, M13.3 to M13.6). Only INP-014 and AI-036 are UI or mobile only. Decision-gated: DD-022 (vocabulary), DD-026 (travel time zones).

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M0.1 | Build integrity & calendar-date contract | Tested | HDF-042, MED-001–002, MED-004–005, MED-007, MED-021–022 |
| M2.2 | Correction history & record revisions | Accepted | MED-040 |
| M2.3 | Standardisation & controlled vocabularies | Planned | HDF-017, HDF-033, MED-003, MED-006, MED-020 |
| M2.5 | Timeline completion | Planned | TML-002 |
| M4.5 | Dashboard v1 & quick logging | Planned | INP-014, MED-023 |
| M5.2 | Document intake & classification | Planned | INP-040 |
| M5.4 | Document review & history UI | Planned | INP-040 |
| M5.5 | Laboratory intelligence | Planned | DOC-055 |
| M8.2 | Medication reminders | Planned | MED-030–035, MED-053 |
| M11.5 | Approved relationship set v1 | Planned | MED-041 |
| M12.4 | Pregnancy education & safety | Planned | PRG-054 |
| M13.2 | Orchestrator & permission-aware retrieval | Planned | AI-021, AI-023 |
| M13.3 | AI safety layer & evaluation harness | Planned | AI-012, AI-052, AI-061–062, MED-050, MED-052, PRG-054 |
| M13.4 | Assistant v1 | Planned | MED-054 |
| M13.5 | Conversational text logging | Planned | AI-041, MED-023 |
| M13.6 | Controlled AI actions | Planned | AI-050, MED-051 |
| M15.4 | Voice interaction | Planned | AI-036, MED-023 |

### 3 Dependents, guardians and baby records
**Verdict: Covered, decision-gated and concentrated.** 38 requirements; status {'PL': 36, 'IP': 1, 'TS': 1}. UI or mobile only: none.

IDN-050 to IDN-060, IDN-074, IDN-078, IDN-082, IDN-030 and PPM-030 to PPM-035 (baby vaccination, growth, development, history, mother-and-child view) are all owned, but 21 requirements sit in one late milestone M12.6, gated by DD-003, DD-004, DD-020 and DD-021 (all OPEN). The dependent-as-owner model touches M2.7, M9.1 and M13.2, which come earlier.

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M1.2 | Password recovery, MFA & account recovery | Tested | IDN-077 |
| M12.1 | Life-stage transitions | Planned | LSX-004 |
| M12.5 | Postpartum recovery & feeding | Planned | PPM-001–002, PPM-010–016, PPM-020–023, PPM-036 |
| M12.6 | Dependents, guardians & baby records | Planned | IDN-030, IDN-050–060, IDN-074, IDN-078, IDN-082, PPM-030–035 |
| M13.3 | AI safety layer & evaluation harness | Planned | FND-034 |

### 4 Full multimodal FEMME AI
**Verdict: Partially Covered.** 65 requirements; status {'PL': 65}. UI or mobile only: AI-030–033, AI-035–038, AI-064, INP-002, INP-050.

Text, documents, memory, retention, actions, multilingual and the full authorised context (AI-020, 021, 023, 024, 026) are owned by M13.1 to M13.7. Voice (AI-035 to AI-038, AI-064) and image (AI-030 to AI-033) are owned only by mobile milestones M15.4 and M15.5. AI-027 sits in M20.5.

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M13.1 | AI platform foundation & privacy controls | Planned | AI-080, AI-090–092, AI-094–095 |
| M13.2 | Orchestrator & permission-aware retrieval | Planned | AI-011, AI-020–021, AI-023, AI-026, INT-037 |
| M13.3 | AI safety layer & evaluation harness | Planned | AI-012, AI-052, AI-060–063, AI-071–074, AI-081, AI-096 |
| M13.4 | Assistant v1 | Planned | AI-001–006, AI-008–009, AI-022, AI-024–025, AI-039–040, AI-093, AI-097, INT-035–036 |
| M13.5 | Conversational text logging | Planned | AI-007, AI-041–043, INP-003, INP-110 |
| M13.6 | Controlled AI actions | Planned | AI-025, AI-050–051, AI-070, AI-074 |
| M13.7 | Multilingual assistance | Planned | AI-010 |
| M14.1 | Preference store & transparency | Planned | INP-100 |
| M14.2 | Adaptive experience & stability | Planned | INP-101 |
| M15.4 | Voice interaction | Planned | AI-035–038, AI-064, INP-002 |
| M15.5 | Image-based observations | Planned | AI-030–033, AI-038, INP-050 |
| M20.5 | Production validation programme | Planned | AI-027 |

### 5 Lifestyle and wellness intelligence
**Verdict: Covered.** 28 requirements; status {'PL': 28}. UI or mobile only: none.

WEL-001 to WEL-037 and LSX-001 to LSX-004: records in M10.1, experiences in M17.3 (needs M3.2 reviewed content), life-stage items in M12.1 and M12.4. Decision-gated: DD-037 (nutrition depth, eating-disorder safeguards).

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M8.3 | Check-ins & tracking reminders | Planned | WEL-036 |
| M10.1 | Lifestyle & wellbeing records | Planned | INP-017, WEL-001–002, WEL-009–010, WEL-020, WEL-030–031 |
| M12.1 | Life-stage transitions | Planned | LSX-001–004 |
| M12.4 | Pregnancy education & safety | Planned | WEL-006, WEL-023 |
| M17.3 | Wellness experiences | Planned | WEL-003–005, WEL-007, WEL-021–022, WEL-024–025, WEL-032–035, WEL-037 |

### 6 Doctor verification, clinical sharing and reports
**Verdict: Covered.** 30 requirements; status {'PL': 20, 'TS': 6, 'IP': 4}. UI or mobile only: none.

CLN-001 to CLN-032, CON-010 to CON-012 and CON-020 to CON-027, CON-046, IDN-077, IDN-078, GOV-060 are owned by P9 (M9.1 to M9.5). CLN-026 depends on M11.4. Decision-gated: DD-006, 007, 008, 009, 010, 038, 052.

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M1.1 | Session & API security hardening | Tested | CON-010–011 |
| M1.2 | Password recovery, MFA & account recovery | Tested | IDN-077 |
| M9.1 | Sharing API & access history | Planned | CON-012, CON-020, CON-023–027, CON-046 |
| M9.2 | Six-digit access codes | Planned | CON-021–022 |
| M9.3 | Doctor-ready reports & PDF generation | Planned | CLN-001, CLN-020–025 |
| M9.4 | Specialist directory & credential verification | Planned | CLN-002, CLN-010–012, GOV-060 |
| M9.5 | Nearby discovery | Planned | CLN-030–032 |
| M11.4 | Evidence-aware insights & interactive analytics | Planned | CLN-026 |
| M12.6 | Dependents, guardians & baby records | Planned | IDN-078 |

### 7 Offline sync and healthcare interoperability
**Verdict: Partially Covered; one item Blocked.** 38 requirements; status {'PL': 36, 'BL': 1, 'IP': 1}. UI or mobile only: PLT-001, PLT-010–016.

IOP-001 to IOP-047 and HDF-050 to HDF-052 are owned (M2.4, M16.1 to M16.5). PLT-010 to PLT-016 (offline) are owned only by mobile milestone M15.3, so the server half (idempotent sync, conflict detection) has no backend owner. IOP-016 (ABDM) is Blocked by DD-041. M16.2 is gated by the mobile foundation M15.1 and M16.4 by M5.5.

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M2.4 | Duplicate detection & reconciliation | Planned | HDF-050–052 |
| M4.1 | Web foundation | Planned | PLT-001 |
| M15.3 | Offline logging & sync | Planned | PLT-010–016 |
| M16.1 | Integration framework | Planned | HDF-051, IOP-001, IOP-018, IOP-023–024, IOP-030–031, IOP-040–047 |
| M16.2 | HealthKit & Health Connect | Planned | IOP-010–011, IOP-013, IOP-020–022 |
| M16.3 | Wearables | Planned | IOP-012 |
| M16.4 | Labs, providers & FHIR | Planned | IOP-014–015, IOP-017 |
| M16.5 | ABDM-compatible integration | Blocked | IOP-016 |
| M20.4 | Regional languages & translation review | Planned | PLT-030–031 |

### 8 Community and trusted-person permissions
**Verdict: Covered.** 28 requirements; status {'PL': 23, 'IM': 2, 'TS': 3}. UI or mobile only: none.

COM-001 to COM-042, FND-028 and CON-030 (friendship never grants access), CON-040 to CON-046 (trusted persons) are owned (M18.1 to M18.4, M1.3, M1.4, M13.2). Decision-gated: DD-046.

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M1.3 | Consent bootstrap & consent centre | Tested | CON-041, CON-043 |
| M1.4 | RBAC, staff access & audit review | Tested | CON-040 |
| M13.2 | Orchestrator & permission-aware retrieval | Planned | CON-042 |
| M16.1 | Integration framework | Planned | CON-044 |
| M17.1 | Behaviour signal collection | Planned | CON-045 |
| M18.1 | Social profiles & graph | Planned | COM-001, COM-010–014, CON-030, FND-028 |
| M18.2 | Communities & moderation | Planned | COM-020–025, COM-042 |
| M18.3 | Messaging | Planned | COM-026 |
| M18.4 | Partner mode & trusted-person sharing | Planned | COM-030–034, COM-040 |

### 9 Digital behaviour intelligence and PAHE
**Verdict: Partially Covered.** 94 requirements; status {'PL': 91, 'IP': 1, 'IM': 2}. UI or mobile only: PAH-022, PAH-026, PAH-041, PAH-052, PAH-054.

All 94 requirements are owned, but the whole of P14 (M14.1 to M14.5) is gated by the UI milestone M4.5, and the device-side behaviour signals (M17.1, M17.2) by the mobile foundation M15.1. PAH-022 (dashboard customisation) is owned only by the UI milestone M4.5 although it needs a table and endpoints. PAHE safeguards PAH-012, PAH-031, PAH-033 and BEH-004 are specified.

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M1.6 | Adaptive onboarding | Planned | PAH-051, PAH-053 |
| M4.2 | Profile, onboarding & consent UI | Planned | PAH-041, PAH-054 |
| M4.5 | Dashboard v1 & quick logging | Planned | PAH-022, PAH-026, PAH-052 |
| M8.1 | Notification infrastructure | Planned | NOT-001–002, NOT-010–014, PRO-020 |
| M8.3 | Check-ins & tracking reminders | Planned | PRO-001–002, PRO-004–005, PRO-010, PRO-030 |
| M8.4 | Clinical-escalation separation | Planned | PRO-011 |
| M14.1 | Preference store & transparency | Planned | PAH-001–008, PAH-010, PAH-012, PAH-030 |
| M14.2 | Adaptive experience & stability | Planned | PAH-011, PAH-013–014, PAH-020–021, PAH-023, PAH-031, PAH-033 |
| M14.3 | Personalisation evaluation | Planned | PAH-024–025 |
| M14.4 | Proactive observations & follow-ups | Planned | PRO-003, PRO-040–047 |
| M14.5 | AI–PAHE integration | Planned | PAH-040, PAH-050 |
| M16.2 | HealthKit & Health Connect | Planned | BEH-053 |
| M17.1 | Behaviour signal collection | Planned | BEH-002, BEH-010–021, BEH-040, BEH-048, BEH-050–052, BEH-054 |
| M17.2 | Behaviour baseline & change engine | Planned | BEH-001, BEH-003–006, BEH-022, BEH-030–034, BEH-041–047, BEH-060–061 |

### 10 Product analytics, evaluation and operational quality
**Verdict: Partially Covered.** 37 requirements; status {'PL': 27, 'IP': 4, 'AC': 4, 'TS': 1, 'IM': 1}. UI or mobile only: AI-064, DOC-062.

Evaluation and quality are owned (DOC-060 to DOC-063 in M5.3; AI-060 to AI-063, AI-080, AI-081 in M13.1 and M13.3; INT-050 in M14.3), operations (M0.5 Accepted; M6.2, M6.5). Product analytics ANL-001, ANL-002, ANL-030 and ANL-040 are owned only by M20.3, the last phase, so no privacy-conscious product or quality metrics exist before beta. AI-064 and DOC-062 are UI or mobile only.

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M0.3 | CI pipeline & reproducible environments | Implemented | OPS-007 |
| M0.5 | Operational baseline | Accepted | OPS-001, OPS-003, OPS-005 |
| M2.6 | OpenAPI contract & idempotency | Accepted | OPS-002 |
| M4.1 | Web foundation | Planned | ANL-040 |
| M5.3 | Extraction quality & evaluation | Planned | DOC-060–061, DOC-063 |
| M5.4 | Document review & history UI | Planned | DOC-062 |
| M6.2 | Backup, restore & DR baseline | Planned | OPS-040–044 |
| M6.5 | Production observability & deployment | Planned | OPS-004, OPS-006, OPS-020–022 |
| M7.1 | Findings & evidence store with recalculation | Planned | INT-020, OPS-025, OPS-030 |
| M13.1 | AI platform foundation & privacy controls | Planned | AI-080, OPS-023 |
| M13.3 | AI safety layer & evaluation harness | Planned | AI-060–063, AI-081 |
| M14.3 | Personalisation evaluation | Planned | ANL-020 |
| M15.4 | Voice interaction | Planned | AI-064 |
| M16.1 | Integration framework | Planned | OPS-024 |
| M20.1 | Scale & performance | Planned | OPS-010 |
| M20.2 | DR drills & continuous security | Planned | OPS-042 |
| M20.3 | Product & intelligence analytics | Planned | ANL-001–002, ANL-030, ANL-040 |

### 11 Identity, account and recovery
**Verdict: Covered.** 77 requirements; status {'PL': 44, 'TS': 15, 'IP': 6, 'AC': 12}. UI or mobile only: IDN-010, IDN-013–014, IDN-086, IDN-089.

Owned across M1.1 to M1.6, M2.3, M2.5, M2.7, M6.3, M8.x, M9.1, M10.x, M12.6, M13.2. IDN-010, 013, 014, 086, 089 are UI only (APIs exist).

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M1.1 | Session & API security hardening | Tested | IDN-031–032, IDN-035–036 |
| M1.2 | Password recovery, MFA & account recovery | Tested | IDN-033–034, IDN-037, IDN-070–072, IDN-077, IDN-080 |
| M1.3 | Consent bootstrap & consent centre | Tested | IDN-015, IDN-083 |
| M1.4 | RBAC, staff access & audit review | Tested | IDN-079 |
| M1.5 | Health profile & preferences completion | In progress | IDN-001–006, IDN-008–009, IDN-018, IDN-085, IDN-087, IDN-090 |
| M1.6 | Adaptive onboarding | Planned | IDN-020, IDN-092, IDN-094, IDN-096 |
| M2.3 | Standardisation & controlled vocabularies | Planned | IDN-088 |
| M2.5 | Timeline completion | Planned | IDN-012, IDN-017 |
| M2.7 | Data rights v1 (export, deletion, retention, closure) | Planned | IDN-038–040, IDN-042, IDN-075–076, IDN-081 |
| M4.2 | Profile, onboarding & consent UI | Planned | IDN-014, IDN-089 |
| M4.5 | Dashboard v1 & quick logging | Planned | IDN-013, IDN-086 |
| M5.4 | Document review & history UI | Planned | IDN-010 |
| M5.5 | Laboratory intelligence | Planned | IDN-011 |
| M6.3 | Incident response | Planned | IDN-073 |
| M7.5 | Fertility & TTC journey | Planned | IDN-097 |
| M8.1 | Notification infrastructure | Planned | IDN-041 |
| M8.3 | Check-ins & tracking reminders | Planned | IDN-022, IDN-093 |
| M9.1 | Sharing API & access history | Planned | IDN-038, IDN-042, IDN-072 |
| M10.3 | Migraine module | Planned | IDN-099 |
| M10.4 | PCOS module | Planned | IDN-098 |
| M10.9 | Perimenopause & menopause module | Planned | IDN-021, IDN-100 |
| M12.6 | Dependents, guardians & baby records | Planned | IDN-030, IDN-050–060, IDN-074, IDN-078, IDN-082 |
| M13.2 | Orchestrator & permission-aware retrieval | Planned | IDN-007, IDN-016, IDN-023, IDN-084, IDN-091, IDN-095 |

### 12 Consent, access control and sharing core
**Verdict: Covered.** 30 requirements; status {'TS': 13, 'IM': 2, 'IP': 8, 'PL': 7}. UI or mobile only: CON-008.

Owned across M1.1 to M1.4, M9.1, M9.2, M13.2, M13.6, M16.1, M17.1, M18.1. CON-008 is UI only (the policy text exists).

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M1.1 | Session & API security hardening | Tested | CON-010–011 |
| M1.3 | Consent bootstrap & consent centre | Tested | CON-001–004, CON-007, CON-041, CON-043 |
| M1.4 | RBAC, staff access & audit review | Tested | CON-040 |
| M4.2 | Profile, onboarding & consent UI | Planned | CON-008 |
| M9.1 | Sharing API & access history | Planned | CON-012, CON-020, CON-023–029, CON-046 |
| M9.2 | Six-digit access codes | Planned | CON-021–022 |
| M13.2 | Orchestrator & permission-aware retrieval | Planned | CON-005, CON-042 |
| M13.6 | Controlled AI actions | Planned | CON-031 |
| M16.1 | Integration framework | Planned | CON-044 |
| M17.1 | Behaviour signal collection | Planned | CON-006, CON-045 |
| M18.1 | Social profiles & graph | Planned | CON-030 |

### 13 Reproductive, fertility and conditions
**Verdict: Covered, decision-gated.** 160 requirements; status {'PL': 128, 'IP': 19, 'TS': 12, 'IM': 1}. UI or mobile only: REP-001.

160 requirements across M7.2 to M7.5, M10.1 to M10.9, M3.5, M9.3, M11.5. M7.3, M7.4, M7.5, M10.4, M10.5 and M11.5 are UI-gated. Decisions: DD-013, 014, 015, 016, 017, 018, 047.

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M0.1 | Build integrity & calendar-date contract | Tested | CND-GEN-007, REP-002, REP-020–025, REP-027–028 |
| M2.3 | Standardisation & controlled vocabularies | Planned | REP-026 |
| M3.5 | Condition & life-stage governance packs | Planned | CND-ADN-011, CND-END-015, CND-GEN-004, CND-MEN-014, CND-MIG-016, CND-PCOS-024, CND-PMD-013, CND-THY-011 |
| M4.3 | Core record UIs | Planned | REP-001 |
| M7.2 | Reproductive analysis service & prediction jobs | Planned | REP-030–032, REP-037–039 |
| M7.3 | Cycle analytics & calendar | Planned | REP-003–004, REP-006–008, REP-033–036 |
| M7.4 | Cycle-linked symptom & wellbeing logging | Planned | REP-005, REP-009–012 |
| M7.5 | Fertility & TTC journey | Planned | FER-001–011, FER-013–014, FER-017–018 |
| M8.3 | Check-ins & tracking reminders | Planned | FER-012 |
| M9.3 | Doctor-ready reports & PDF generation | Planned | FER-015–016 |
| M10.1 | Lifestyle & wellbeing records | Planned | CND-GEN-003, FER-013 |
| M10.2 | Condition module framework | Planned | CND-GEN-001–002, CND-GEN-005–006 |
| M10.3 | Migraine module | Planned | CND-MIG-001–012, CND-MIG-014–015 |
| M10.4 | PCOS module | Planned | CND-PCOS-001–019, CND-PCOS-021–023 |
| M10.5 | Thyroid module | Planned | CND-THY-001–010 |
| M10.6 | Endometriosis module | Planned | CND-END-001–012, CND-END-014 |
| M10.7 | Adenomyosis module | Planned | CND-ADN-001–007, CND-ADN-009–010 |
| M10.8 | PMDD module | Planned | CND-PMD-001–006, CND-PMD-008–012 |
| M10.9 | Perimenopause & menopause module | Planned | CND-MEN-001–013 |
| M11.5 | Approved relationship set v1 | Planned | CND-ADN-008, CND-END-013, CND-MIG-013, CND-PCOS-020, CND-PMD-007 |

### 14 Pregnancy, postpartum and life stages
**Verdict: Covered, decision-gated.** 67 requirements; status {'PL': 62, 'IP': 5}. UI or mobile only: none.

M12.1 to M12.6 own all 67 requirements. Decisions: DD-019, 020, 021, 003, 004; clinical sign-off (M3.5, DD-047).

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M3.5 | Condition & life-stage governance packs | Planned | PRG-059 |
| M12.1 | Life-stage transitions | Planned | LSX-001–004 |
| M12.2 | Pregnancy journey | Planned | PRG-001, PRG-010–012, PRG-014, PRG-016–019 |
| M12.3 | Maternal tracking & pregnancy tools | Planned | PRG-015, PRG-020–032, PRG-040–048 |
| M12.4 | Pregnancy education & safety | Planned | PRG-013, PRG-050–058 |
| M12.5 | Postpartum recovery & feeding | Planned | PPM-001–002, PPM-010–016, PPM-020–023, PPM-036 |
| M12.6 | Dependents, guardians & baby records | Planned | PPM-030–035 |
| M13.3 | AI safety layer & evaluation harness | Planned | PRG-054 |

### 15 Health data foundation and timeline
**Verdict: Covered.** 104 requirements; status {'PL': 41, 'TS': 14, 'AC': 19, 'IP': 22, 'IM': 8}. UI or mobile only: FND-020, FND-030, HDF-011, TML-015, TML-017.

Owned across M0.1 to M2.7 (mostly done) and later milestones. FND-020, FND-030, HDF-011, TML-015, TML-017 are UI only (backend exists or is TS).

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M0.1 | Build integrity & calendar-date contract | Tested | HDF-040, HDF-042–043 |
| M0.4 | Documentation system & engineering governance | Implemented | FND-001–003, FND-021, FND-023, FND-039–041 |
| M1.3 | Consent bootstrap & consent centre | Tested | FND-026, FND-045 |
| M1.5 | Health profile & preferences completion | In progress | FND-047, HDF-001, HDF-015, HDF-028 |
| M2.1 | Provenance & verification taxonomy | Accepted | FND-046, HDF-002, HDF-005, HDF-007, HDF-014, HDF-016, HDF-018, HDF-023, HDF-060, HDF-062 |
| M2.2 | Correction history & record revisions | Accepted | HDF-006, HDF-021, HDF-025–026, HDF-041 |
| M2.3 | Standardisation & controlled vocabularies | Planned | HDF-003, HDF-017, HDF-029–031, HDF-033–034 |
| M2.4 | Duplicate detection & reconciliation | Planned | HDF-050–052 |
| M2.5 | Timeline completion | Planned | FND-022, HDF-020, HDF-027, TML-001–002, TML-006, TML-010–014, TML-016, TML-018, TML-020 |
| M2.7 | Data rights v1 (export, deletion, retention, closure) | Planned | FND-019, HDF-013, HDF-035 |
| M3.2 | Content review workflow & CMS | Planned | FND-005 |
| M4.1 | Web foundation | Planned | FND-020 |
| M4.4 | Timeline UI | Planned | TML-015, TML-017 |
| M5.4 | Document review & history UI | Planned | FND-030, HDF-011 |
| M5.5 | Laboratory intelligence | Planned | FND-013, HDF-032 |
| M7.1 | Findings & evidence store with recalculation | Planned | FND-033, FND-035, HDF-022 |
| M8.3 | Check-ins & tracking reminders | Planned | FND-037 |
| M9.1 | Sharing API & access history | Planned | TML-021 |
| M9.2 | Six-digit access codes | Planned | FND-029, HDF-010, HDF-024 |
| M9.3 | Doctor-ready reports & PDF generation | Planned | FND-014 |
| M9.4 | Specialist directory & credential verification | Planned | FND-015 |
| M10.1 | Lifestyle & wellbeing records | Planned | TML-004 |
| M10.2 | Condition module framework | Planned | FND-010, FND-024, TML-003 |
| M11.1 | CXI data layer, normalisation & alignment | Planned | TML-019 |
| M11.4 | Evidence-aware insights & interactive analytics | Planned | FND-012, FND-031–032 |
| M12.1 | Life-stage transitions | Planned | FND-004, FND-011, FND-016, FND-025 |
| M12.2 | Pregnancy journey | Planned | TML-005 |
| M13.2 | Orchestrator & permission-aware retrieval | Planned | FND-042, HDF-061 |
| M13.3 | AI safety layer & evaluation harness | Planned | FND-034 |
| M13.5 | Conversational text logging | Planned | HDF-012 |
| M14.1 | Preference store & transparency | Planned | FND-036 |
| M14.2 | Adaptive experience & stability | Planned | FND-017, FND-038 |
| M14.4 | Proactive observations & follow-ups | Planned | FND-018 |
| M14.5 | AI–PAHE integration | Planned | FND-004 |
| M15.2 | Mobile core parity | Planned | FND-020 |
| M16.1 | Integration framework | Planned | HDF-004, HDF-019, HDF-051 |
| M16.4 | Labs, providers & FHIR | Planned | HDF-035 |
| M17.1 | Behaviour signal collection | Planned | FND-027 |
| M18.1 | Social profiles & graph | Planned | FND-028 |
| M20.5 | Production validation programme | Planned | FND-043–044 |

### 16 Documents and laboratory intelligence
**Verdict: Covered; one backend half unowned.** 36 requirements; status {'PL': 10, 'IP': 14, 'TS': 12}. UI or mobile only: DOC-001, DOC-008, DOC-029, DOC-062.

DOC-001 to DOC-064 are owned (M0.1 done, M5.1 to M5.5). DOC-001, DOC-008, DOC-029, DOC-062 are owned only by the review UI M5.4; their API halves (document history, evidence snippets, correction-rate metric) need an owner.

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M0.1 | Build integrity & calendar-date contract | Tested | DOC-002–003, DOC-007, DOC-020–021, DOC-025, DOC-027, DOC-030, DOC-040–042 |
| M5.1 | Encrypted private object storage | Planned | DOC-004, DOC-010 |
| M5.2 | Document intake & classification | Planned | DOC-005–006, DOC-009 |
| M5.3 | Extraction quality & evaluation | Planned | DOC-022–024, DOC-026, DOC-028, DOC-060–061, DOC-063 |
| M5.4 | Document review & history UI | Planned | DOC-001, DOC-008, DOC-029, DOC-062 |
| M5.5 | Laboratory intelligence | Planned | DOC-023, DOC-043, DOC-050–055 |
| M9.1 | Sharing API & access history | Planned | DOC-050 |
| M13.2 | Orchestrator & permission-aware retrieval | Planned | DOC-043 |
| M13.3 | AI safety layer & evaluation harness | Planned | DOC-064 |

### 17 Intelligence engine and cross-condition engine
**Verdict: Covered.** 65 requirements; status {'PL': 56, 'IM': 3, 'IP': 5, 'BL': 1}. UI or mobile only: none.

INT-001 to INT-051 and CXI-001 to CXI-063 are owned (M3.3, M7.1, M7.2, M11.1 to M11.5, M13.x, M14.3, M19.x). M11.4 and M11.5 are UI-gated; M19.x follow.

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M0.4 | Documentation system & engineering governance | Implemented | INT-015 |
| M3.3 | Rule & relationship registry | Planned | CXI-040, CXI-045 |
| M3.4 | Safety rules & emergency guidance | Planned | INT-039 |
| M7.1 | Findings & evidence store with recalculation | Planned | CXI-041, CXI-046, INT-001, INT-004, INT-007, INT-020, INT-040 |
| M7.2 | Reproductive analysis service & prediction jobs | Planned | INT-002, INT-005 |
| M8.1 | Notification infrastructure | Planned | INT-006 |
| M11.1 | CXI data layer, normalisation & alignment | Planned | CXI-020–021 |
| M11.2 | Relationship & feature engine | Planned | CXI-022 |
| M11.3 | Analytical methods library | Planned | CXI-023–029, INT-003 |
| M11.4 | Evidence-aware insights & interactive analytics | Planned | CXI-030–034, CXI-063 |
| M11.5 | Approved relationship set v1 | Planned | CXI-001–002, CXI-050–060, CXI-062 |
| M12.3 | Maternal tracking & pregnancy tools | Planned | CXI-061 |
| M13.1 | AI platform foundation & privacy controls | Planned | INT-041–042 |
| M13.2 | Orchestrator & permission-aware retrieval | Planned | INT-010–011, INT-013, INT-037 |
| M13.3 | AI safety layer & evaluation harness | Planned | INT-012, INT-014 |
| M13.4 | Assistant v1 | Planned | CXI-042–044, INT-035–036 |
| M13.6 | Controlled AI actions | Planned | INT-014 |
| M14.1 | Preference store & transparency | Planned | INT-038 |
| M14.3 | Personalisation evaluation | Planned | INT-050–051 |
| M19.1 | ML governance & data readiness | Planned | INT-030 |
| M19.2 | Candidate model validation | Planned | INT-031–032 |
| M20.3 | Product & intelligence analytics | Planned | INT-050 |

### 18 Safety, clinical governance and administration
**Verdict: Covered.** 42 requirements; status {'PL': 32, 'IP': 2, 'TS': 4, 'AC': 3, 'IM': 1}. UI or mobile only: none.

SAF and GOV owned by M1.4, M2.7, M3.1 to M3.5, M6.x, M7.1, M9.4, M12.3, M13.3, M18.2. Decisions: DD-045, DD-047.

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M1.4 | RBAC, staff access & audit review | Tested | GOV-001–002, GOV-014, GOV-025 |
| M2.7 | Data rights v1 (export, deletion, retention, closure) | Planned | GOV-015–017 |
| M3.1 | Evidence sources & content model | Accepted | GOV-021–022, GOV-027 |
| M3.2 | Content review workflow & CMS | Planned | GOV-010–011, GOV-023, GOV-031, GOV-035, GOV-041–042 |
| M3.3 | Rule & relationship registry | Planned | GOV-030, GOV-034 |
| M3.4 | Safety rules & emergency guidance | Planned | SAF-001, SAF-004–007, SAF-010–013 |
| M3.5 | Condition & life-stage governance packs | Planned | GOV-024, GOV-028, GOV-040, SAF-002 |
| M6.1 | Threat model & security assessment | Planned | GOV-013 |
| M6.3 | Incident response | Planned | GOV-019, GOV-026 |
| M6.5 | Production observability & deployment | Planned | GOV-018 |
| M7.1 | Findings & evidence store with recalculation | Planned | GOV-020, GOV-029, GOV-033 |
| M9.4 | Specialist directory & credential verification | Planned | GOV-060 |
| M12.3 | Maternal tracking & pregnancy tools | Planned | SAF-003 |
| M13.3 | AI safety layer & evaluation harness | Planned | SAF-012 |
| M18.2 | Communities & moderation | Planned | GOV-050 |

### 19 Security, privacy, data rights and operations
**Verdict: Covered, decision-gated.** 78 requirements; status {'PL': 44, 'TS': 10, 'IM': 6, 'AC': 6, 'IP': 12}. UI or mobile only: NFR-004.

SEC, DAT, OPS, NFR, TEC owned by M0.x, M1.x, M2.6, M2.7, M5.1, M6.x, M7.1, M13.1, M16.1, M20.x. NFR-004 is UI only. Decisions: ADR-013, DD-048, 049, 050, 051, 053, 055, 056, 057.

| Milestone | Title | Tracker | Requirement IDs |
|---|---|---|---|
| M0.1 | Build integrity & calendar-date contract | Tested | SEC-013 |
| M0.2 | Repository hygiene & versioned baseline | Tested | SEC-015 |
| M0.3 | CI pipeline & reproducible environments | Implemented | OPS-007, SEC-016 |
| M0.4 | Documentation system & engineering governance | Implemented | SEC-002, SEC-061, TEC-001–002 |
| M0.5 | Operational baseline | Accepted | NFR-002, OPS-001, OPS-003, OPS-005 |
| M1.1 | Session & API security hardening | Tested | NFR-001, SEC-001, SEC-010–012, SEC-018 |
| M1.4 | RBAC, staff access & audit review | Tested | SEC-003, SEC-043, SEC-045 |
| M2.6 | OpenAPI contract & idempotency | Accepted | NFR-005, OPS-002 |
| M2.7 | Data rights v1 (export, deletion, retention, closure) | Planned | DAT-001, DAT-003–006, DAT-020–025, DAT-030–031, DAT-040, NFR-006, SEC-060 |
| M4.1 | Web foundation | Planned | NFR-004 |
| M4.6 | Data rights & account UI | Planned | DAT-001, DAT-020, DAT-040 |
| M5.1 | Encrypted private object storage | Planned | DAT-022, SEC-014, SEC-020–022 |
| M6.1 | Threat model & security assessment | Planned | SEC-017, SEC-030 |
| M6.2 | Backup, restore & DR baseline | Planned | DAT-027, OPS-040–044 |
| M6.3 | Incident response | Planned | SEC-040–042, SEC-044, SEC-046 |
| M6.4 | Compliance (DPDP) & third-party review | Planned | DAT-028, SEC-050–051, SEC-070 |
| M6.5 | Production observability & deployment | Planned | OPS-004, OPS-006, OPS-020–022 |
| M7.1 | Findings & evidence store with recalculation | Planned | DAT-008, DAT-023, NFR-007, OPS-025, OPS-030, TEC-003 |
| M9.3 | Doctor-ready reports & PDF generation | Planned | DAT-002 |
| M10.2 | Condition module framework | Planned | DAT-007 |
| M13.1 | AI platform foundation & privacy controls | Planned | DAT-026, OPS-023 |
| M16.1 | Integration framework | Planned | OPS-024 |
| M20.1 | Scale & performance | Planned | NFR-003, OPS-010 |
| M20.2 | DR drills & continuous security | Planned | OPS-042, SEC-017 |

## 3. Requirements owned only by UI or mobile milestones (55) and their missing backend halves

| Owning (UI or mobile) milestone | Requirement IDs | Backend half that has no backend owner |
|---|---|---|
| M4.1 Web foundation | FND-020, NFR-004, PLT-001, PLT-020, PLT-022–026 | None: presentation, accessibility and navigation only |
| M4.2 Profile, onboarding & consent UI | CON-008, IDN-014, IDN-089, PAH-041, PAH-054 | None: preference, consent-policy and module APIs exist (M1.5, M1.3, M1.6 built) |
| M4.3 Core record UIs | INP-030–031, REP-001 | None: record APIs exist; INP-031 conditional fields are server-validated today |
| M4.4 Timeline UI | PLT-021, TML-015, TML-017 | None: provenance and source fields are returned by the timeline API |
| M4.5 Dashboard v1 & quick logging | IDN-013, IDN-086, INP-001, INP-010–011, INP-013–014, PAH-022, PAH-026, PAH-052 | **PAH-022:** dashboard customise and reset endpoints and table (P4 spec rows 8 and 9); PAH-026, PAH-052: experience resolver for the first session; INP-011: symptom chips need the vocabulary API (M2.3) |
| M5.4 Document review & history UI | DOC-001, DOC-008, DOC-029, DOC-062, FND-030, HDF-011, IDN-010 | **DOC-008:** per-document event history API; **DOC-029:** page-evidence and snippet API; **DOC-062:** correction-rate metric; IDN-010 profile-to-documents link |
| M15.1 Mobile foundation | PLT-026 | None: mobile build |
| M15.2 Mobile core parity | FND-020 | None |
| M15.3 Offline logging & sync | PLT-010–016 | **PLT-013, PLT-014, PLT-015:** server-side idempotent sync, conflict detection, duplicate protection. Client store and encryption (PLT-010 to PLT-012, PLT-016) are device work |
| M15.4 Voice interaction | AI-035–038, AI-064, INP-002 | **INP-002, AI-035 to AI-038, AI-064:** speech-to-text and spoken responses (provider adapter), voice session API, transcript storage and retention (AI-091), voice NLU and multilingual evaluation |
| M15.5 Image-based observations | AI-030–033, AI-038, INP-050 | **INP-050, AI-030 to AI-033, AI-038:** image consent purpose, encrypted image storage and retention, assistive vision adapter, image evaluation harness (DD-029) |

Mixed (a UI milestone plus a backend milestone, so the backend half is owned): MED-023 (M4.5, M13.5, M15.4), INP-040 (M5.2, M5.4), INP-041 (M5.4, M5.5), DAT-001, DAT-020, DAT-040 (M2.7, M4.6), ANL-040 (M4.1, M20.3).

## 4. Dependency conflicts
### 4.1 Hard conflicts at requirement level (the dependency can only be completed after the dependent)
| Requirement | Milestone | Depends on | Milestone | Assessment |
|---|---|---|---|---|
| HDF-019 | M16.1 | IOP-020 | M16.2 | **Real:** the import-provenance requirement in the framework milestone depends on a device-import requirement in the next milestone. Move one of them |
| GOV-013 | M6.1 | SEC-040 | M6.3 | **Real:** M6.3 depends on M6.1, so SEC-040 cannot precede GOV-013 |
| AI-090 | M13.1 | CON-005 | M13.2 | **Real:** the platform milestone needs purpose-specific AI consent whose requirement completes a milestone later; derive the AI-consent part into M13.1 |
| GOV-002 | M1.4 | GOV-019 | M6.3 | Bookkeeping: M1.4 is Tested; the later dependency is administration tooling |
| HDF-040 | M0.1 | CON-010 | M1.1 | Bookkeeping: measurements were built in M0.1 (Tested) |
| DOC-007 | M0.1 | CON-010 | M1.1 | Bookkeeping: original document access built in M0.1 (Tested) |

A further 263 requirement pairs sit in milestones with no explicit ordering edge; most are earlier foundation work ordered by phase (for example M1.5 on M0.4) and were not treated as conflicts.

### 4.2 Backend milestones transitively gated by UI or mobile milestones (the frontend deferral)

Direct edges (6): M5.5 on M5.4; M7.3 on M4.3; M11.4 on M4.4; M14.1 on M4.5; M16.2 and M17.1 on M15.1.

Transitive set (**20 backend milestones, 214 requirements**): M5.5; M7.3, M7.4, M7.5; M10.4, M10.5; M11.4, M11.5; M14.1, M14.2, M14.3, M14.4, M14.5; M16.2, M16.4, M16.5; M17.1, M17.2; M19.1, M19.2. Splitting the six roots into a headless backend half frees all 20.

## 5. Milestones carrying the heaviest requirement load (single-owner concentration)
M0.1 (32, built), M2.7 (29), M12.3 (26), M10.4 (23), M17.1 (22), M12.6 (21), M13.4 (21), M13.2 (20), M13.3 (20), M16.1 (20), M11.5 (20), M17.2 (20), M7.1 (19), M2.5 (16).

## 6. Proposed additions and splits (none applied)
| # | Proposal | Kind | Requirement IDs involved | Why |
|---|---|---|---|---|
| P1 | Backend half of voice: speech-to-text, spoken responses, voice session API, transcript retention, voice evaluation | Split of existing requirements (ADR-032) | INP-002, AI-035–038, AI-064 (with AI-091, AI-092) | Only owned by mobile M15.4 |
| P2 | Backend half of image: consent, encrypted storage, vision adapter, image evaluation | Split (ADR-032) | INP-050, AI-030–033, AI-038 (with DD-029) | Only owned by mobile M15.5 |
| P3 | Server half of offline sync: idempotent client IDs, conflict detection, duplicate protection | Split (ADR-032) | PLT-013, PLT-014, PLT-015 (with HDF-050, M2.6 idempotency) | Only owned by mobile M15.3 |
| P4 | Dashboard customisation and experience resolver API (headless) | Split (ADR-032) into M14.1 | PAH-022, PAH-026, PAH-052, INP-021 | Only owned by UI M4.5 |
| P5 | Document review and history API | Split (ADR-032) of M5.4 | DOC-008, DOC-029, DOC-062, IDN-010 | Only owned by UI M5.4; M5.5 waits for M5.4 |
| P6 | Headless halves of M5.5, M7.3, M11.4, M14.1, M16.2, M17.1 so 20 milestones are not gated by deferred UI | Split (ADR-032) and re-pointed dependencies | Milestones in §4.2; INP-080–084, CLN-026, CXI-030–034 stay in M11.4 | Frontend deferral |
| P7 | Behaviour signals: backend ingestion, per-signal consent, aggregation and baseline engine apart from device collectors | Split of M17.1 | BEH-002, BEH-010–021, BEH-040, BEH-048, BEH-050–054; CON-006, CON-045 | Device collection needs mobile; the engine does not |
| P8 | Resolve the three real dependency conflicts of §4.1 (HDF-019/IOP-020, GOV-013/SEC-040, AI-090/CON-005) | Re-assignment | HDF-019, IOP-020, GOV-013, SEC-040, AI-090, CON-005 | Consistency |
| P9 | Design checkpoint: the dependent-as-owner and guardian-actor model decided before M2.7, M9.1 and M13.2 are built; take DD-003 and DD-004 early | Sequencing, no new scope | IDN-030, IDN-050–060, IDN-082, PPM-034, PPM-035 | Cross-cutting rework risk |
| P10 | Privacy-conscious product and quality metrics foundation before beta, not only in the last phase | Sequencing of existing requirements | ANL-001, ANL-002, ANL-030, ANL-040 (M20.3) | No product telemetry until P20 otherwise |
| P11 | Stage the heaviest milestones with owner review gates inside them (M12.3, M10.4, M17.1, M12.6, M13.4) | Process | See §5 | Load concentration |
| P12 | Candidates NOT in FEMME.md (owner decision, not added): drift monitoring for predictions and ML; fairness evaluation across ages, regions and languages; a controlled-experiment framework for personalisation | Possible scope additions | None exist; related: INT-030–032, AI-064, ANL-020 | Raised only because you asked for the app to be stronger |
