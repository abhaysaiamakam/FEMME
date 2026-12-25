# 15 — Clinical Connection: Doctor-Ready Information, Specialist and Nearby Discovery

Source: FEMME.md §12 discovery, profiles and doctor-ready information (L896–L959), §18 nearby discovery (L1278–L1297). Secure sharing (L960–L979) is in [02](02-consent-access-sharing.md). Credential-verification operations are in [17](17-safety-governance-admin.md).
Architecture: [03-documents-jobs-storage.md §PDF generation](../architecture/03-documents-jobs-storage.md).

## 1. Scope

This spec helps women move from understanding their information to preparing for professional care. It covers doctor-ready summaries and reports (PDF), a specialist directory with **evidence-based** credential verification, and privacy-conscious nearby discovery. It is **not** a booking engine or a clinician workspace (L979). Bookings use external links (L935).

## 2. Requirements — doctor-ready information and reports

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| CLN-001 | Help women move from understanding their health information to preparing for professional healthcare. | L896-905 | Appointment-prep entry point from timeline, conditions and AI | — | M9.3 | PL |
| CLN-020 | Generate health summaries and appointment-preparation summaries from records and findings (deterministic assembly; optional AI narrative labelled as AI-generated). | L942-945 | Summary content traceable to records; AI text optional and labelled | INT-020 | M9.3 | PL |
| CLN-021 | Generate and share doctor-ready reports as PDF, with selected sections, date range, provenance labels and generation timestamp. Sharing uses CON-020/CON-021. | L942-943 | PDF generated in background job; stored privately; shared only via share/code; includes provenance legend | CON-020 | M9.3 | PL |
| CLN-022 | Report sections: cycle history and condition history. | L947-949 | Sections render from REP/CND data | REP-007 | M9.3 | PL |
| CLN-023 | Report section: symptom trends. | L951 | Trend charts + tables | INT-020 | M9.3 | PL |
| CLN-024 | Report sections: medication records and laboratory history. | L953-955 | Current/past medications; lab table with each result's printed reference range | DOC-050 | M9.3 | PL |
| CLN-025 | Report section: relevant medical documents (list + optional attachments). | L957 | Selected originals attached or listed | DOC-007 | M9.3 | PL |
| CLN-026 | Report section: supporting analytical evidence (findings with method, records, limitations). | L959 | Findings section reproduces CXI-030 elements | CXI-030 | M11.4 | TS — 2026-12-13 (M11.4): section data ready; the report is not built (M9.3) ([record](../engineering/OWNER-DECISION-M11.4.md)) |

### 2.1 Report review and completeness (added 2026-12-13, owner: "Yes, add them")

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| CLN-040 | She previews the finished report, can remove items, and explicitly approves it before it can be shared or downloaded for sharing. | ENG | E2E: nothing shareable without approval of that exact report; a change after approval needs a new approval | CLN-021 | M9.3 | PL |
| CLN-041 | The approved report is kept exactly as approved. Sharing serves only that copy, and later corrections never change it. | ENG | Stored copy with checksum; correcting a record leaves it unchanged and a new report shows the correction | CLN-040 | M9.3 | PL |
| CLN-042 | Pregnancy and postpartum report sections: dating and status, maternal measurements, antenatal and postpartum appointments, scans and pregnancy laboratory results. A pregnancy loss is included only if she selects it. | ENG | Sections render from the pregnancy and postpartum records once M12 provides them | PRG-044 | M9.3 | PL |
| CLN-043 | Report sections for allergies, measurements such as blood pressure and weight, and family history. | ENG | Sections render from the shared records; an empty section says nothing is recorded, never "none" | CLN-021 | M9.3 | PL |
| CLN-044 | One consolidated report across all her conditions and life stages, in which each record appears once. | ENG | E2E with several conditions: no record repeated; each section says which conditions it relates to | CND-GEN-006 | M9.3 | PL |
| CLN-045 | Private answers (for example pain during sex), mood and wellbeing notes and other sensitive items are left out unless she selects them. The journal is never included. | ENG | Default report holds none of them; e2e per item kind | CLN-040 | M9.3 | PL |
| CLN-046 | She can add why she is visiting and the questions she wants to ask, shown as her own words. | ENG | Entered text appears labelled as hers and is not analysed | CLN-021 | M9.3 | PL |
| CLN-047 | A short first page shows what matters most: reason for visit, current conditions, allergies, current medicines and recent changes, all traceable and without interpretation. | ENG | Each line links to a record; no line without a source; clinician review of the layout | CLN-020 | M9.3 | PL |
| CLN-050 | The report can carry her name and date of birth, on by default and removable in the preview. | ENG | E2E: present by default; absent when she removes it; shown in the preview before approval | CLN-040 | M9.3 | PL |
| CLN-051 | Report headings and labels exist in English, Hindi, Telugu and Kannada, and her own words appear in any of those scripts; English is the labelled fallback. | ENG | Label dictionary complete in four languages (test); rendered pages and extracted text show each script | CLN-021 | M9.3 | PL |
| CLN-052 | Charts are drawn in the report from her records: cycle length with her own average, a trend line per laboratory test with the printed range, symptom frequency by month. | ENG | Chart geometry unit-tested; rendered pages inspected; a chart never states normal or abnormal | CLN-023 | M9.3 | PL |
| CLN-053 | An appointment, a pattern worth discussing or a regular summary she asked for can open a prefilled draft report; nothing is approved or shared by that. | ENG | E2E: each action creates only a draft with the expected sections and her appointment | CLN-001 | M9.3 | PL |
| CLN-054 | A report has stated limits: at most 60 pages and 200 items a section, a line saying how many were left out, and a render that fails with a code and leaves no partial file. | ENG | Limit and failure tests; no partial artefact on failure | CLN-021 | M9.3 | PL |
| CLN-055 | An optional summary written by FEMME AI from the approved content is shown before approval, labelled as AI-generated and not part of her records, and is absent unless she asks. | ENG | Off by default; label present; passes the answer check; the report is complete without it | CLN-020 | M9.3 | PL |
| CLN-056 | FEMME AI can prepare a draft report on her request through a controlled action; it can never approve or share one. | ENG | Action creates a draft only; confirmation token; no approve or share path from chat (test) | CLN-053 | M9.3 | PL |

## 3. Requirements — specialist discovery and doctor profiles

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| CLN-002 | Specialist discovery: gynaecologists, endocrinologists, neurologists, obstetricians, fertility specialists and other relevant specialists. | L906-917 | Directory search by specialty, location and language | CLN-010 | M9.4 | PL |
| CLN-010 | Doctor profile: name, qualifications, medical registration information, specialisation, experience, clinic/hospital, location, contact information, external booking links. | L918-935 | Profile schema; data source and update policy per DD-038 | DD-038 | M9.4 | PL |
| CLN-011 | Credential verification status, with verification source and date. | L937-939 | Status enum (UNVERIFIED, VERIFIED, EXPIRED, REVOKED) + source + verifiedAt + verifier | GOV-060 | M9.4 | PL |
| CLN-012 | Verification relies on official or otherwise reliable evidence (e.g. medical council registry). A profile is never labelled verified merely because it exists. | L941 | Verified status requires evidence record and verifier action; default UNVERIFIED (test) | GOV-060 | M9.4 | PL |

## 4. Requirements — nearby discovery

| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |
|---|---|---|---|---|---|---|
| CLN-030 | Nearby discovery of gynaecologists, other specialists, clinics, hospitals, healthcare and wellness resources, and relevant support services. | L1278-1293 | Search returns categorised results with distance | DD-038 | M9.5 | PL |
| CLN-031 | Search resources and view location and contact information where available. | L1295 | Result detail shows address, contact, source | CLN-030 | M9.5 | PL |
| CLN-032 | Location access is optional and privacy-conscious. FEMME doesn't collect precise location continuously when approximate or one-time location suffices. | L1297 | Manual city/pincode search works without location permission; one-time coarse location only; no location stored with health records | CON-001 | M9.5 | PL |

## 5. Open questions

DD-038 directory data source (registry partnerships vs curated), listing and ranking policy (no paid placement without disclosure).
