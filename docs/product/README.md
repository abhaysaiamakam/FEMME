# FEMME Product Requirements

These specs translate [FEMME.md](../../FEMME.md) into individually identifiable, testable requirements. They define **what** must be built. **How** is in [architecture/](../architecture/README.md). **When, and how far it has got**, is in [roadmap/](../roadmap/MASTER-ROADMAP.md) and the [traceability matrix](../engineering/TRACEABILITY.md).

## Three sources of truth

| Source | Role | Never used for |
|---|---|---|
| `FEMME.md` | Product vision and intended capabilities (authoritative intent) | implementation status |
| `docs/product` + `docs/architecture` | Detailed specification and design | proof that something is built |
| `docs/engineering` + `docs/roadmap` | Actual status, evidence, dependencies, milestones | redefining product intent |

## Structure and rationale

The structure is grouped by **product domain**, not by the prompt's 22 topics. Several topics share one data model and one acceptance surface (e.g. timeline + provenance; PAHE + notifications + proactive). Splitting them would duplicate rules; grouping keeps each rule in one place, and other documents cross-reference it.

| File | Domain | FEMME.md sections |
|---|---|---|
| [00-foundation.md](00-foundation.md) | Definition, users, journeys, objectives, boundaries, permanent principles, NFRs, technology | intro, §23–§27, §40, ultimate vision |
| [01-identity-account.md](01-identity-account.md) | Identity, profile, onboarding, account lifecycle, dependents, recovery | §1, §34.1–34.2, §34.4–34.6 |
| [02-consent-access-sharing.md](02-consent-access-sharing.md) | Consent, permissions, access control, sharing, six-digit codes, audit | §12 secure sharing, §16 rule, §22 privacy items, §34.3, AI §10 |
| [03-reproductive-fertility.md](03-reproductive-fertility.md) | Cycles, observations, estimates, fertility & TTC | §2, §4 |
| [04-conditions.md](04-conditions.md) | PCOS, endometriosis, migraine, thyroid, PMDD, adenomyosis, peri/menopause | §3, §31.5 |
| [05-life-stages.md](05-life-stages.md) | Transitions, pregnancy, maternal health, postpartum, feeding, baby records | §5, §6, §30.7 |
| [06-health-data-foundation.md](06-health-data-foundation.md) | Structured records, provenance, corrections, standards, duplicates, timeline | §7, §29.4–29.5, §29.7–29.8, §35.1–35.2, §37.3 |
| [07-documents-labs.md](07-documents-labs.md) | Documents, extraction, review, laboratory intelligence, evaluation | §11, §32.4 |
| [08-medications.md](08-medications.md) | Medication records, intake, reminders, treatment history, safety boundaries | §33 |
| [09-input-channels.md](09-input-channels.md) | Seven input channels, quick logging, forms, interactive analytics, ambiguity | §15, §29.1–29.3, §29.6 |
| [10-intelligence.md](10-intelligence.md) | Hybrid intelligence layers, orchestration, degradation, cross-condition engine | §8, §9, §28, §31.6, AI §6 |
| [11-femme-ai.md](11-femme-ai.md) | FEMME AI assistant, modalities, recording, actions, safety evaluation, AI privacy | §10, §32 (excl. 32.4), AI §1–5, §10–11, Proactive §1, §3–5 |
| [12-pahe-proactive.md](12-pahe-proactive.md) | PAHE, notifications, proactive follow-ups | §13, §14, §30.1–30.6, AI §8–9, Proactive §2, §6 |
| [13-behaviour-intelligence.md](13-behaviour-intelligence.md) | Digital behaviour & device intelligence | AI §7, Digital Behaviour addendum |
| [14-community-wellness.md](14-community-wellness.md) | FEMME Friends community, lifestyle & wellness | §16, §17 |
| [15-clinical-connection.md](15-clinical-connection.md) | Doctor-ready reports, specialist & nearby discovery | §12 (excl. sharing), §18 |
| [16-integrations-platform.md](16-integrations-platform.md) | Integrations & interoperability; offline, accessibility, multilingual | §19, §20, §35.3–35.5 |
| [17-safety-governance-admin.md](17-safety-governance-admin.md) | Safety, administration, clinical knowledge governance | §21, §22 admin & clinical, §31.1–31.4, §31.7 |
| [18-security-privacy-operations.md](18-security-privacy-operations.md) | Security, privacy, data rights, reliability, DR, observability, analytics | §22 privacy, §36–§39 |
| [SOURCE-REGISTER.md](SOURCE-REGISTER.md) | **Generated**: every FEMME.md heading → requirement IDs; reverse audit | all |

The empty topic folders under `docs/` (`api/`, `clinical-governance/`, `database/`, `decisions/`, `deployment/`, `frontend/`, `integrations/`, `intelligence/`, `privacy/`, `security/`, `testing/`) pre-existed. They were left untouched. Their topics are covered by the files above and by [architecture/](../architecture/README.md), and they can hold future deep-dive documents that link back here.

## Requirement table format

Every requirement row has exactly seven cells and is parsed by [`docs/tools/trace.py`](../tools/trace.py):

`| ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |`

- **ID:** `AREA-NNN` or `AREA-SUB-NNN`. IDs are stable: never renumber, never reuse. Retired requirements keep their ID with status and a note.
- **Source:** FEMME.md line ranges (`L76-96`, comma-separated) against the file version recorded in the generated reports (sha256 prefix). `ENG` marks an explicitly engineering-identified requirement, e.g. a security control or an existing capability that the vision implies but does not state. When FEMME.md changes, re-run the tool; line drift shows up as uncovered lines or out-of-range citations.
- **Acceptance criteria:** observable and testable.
- **Depends:** requirement IDs (validated by the tool), milestones, or DD-/ADR- decisions.
- **Milestone:** one or more `Mx.y` from [MILESTONE-TRACKER](../roadmap/MILESTONE-TRACKER.md), or `DEFER` with a DD reference.
- **Status:** code + evidence (see below).

### Status codes

| Code | Meaning | Evidence required |
|---|---|---|
| PL | Planned (designed, not started) | — |
| RD | Ready (dependencies met) | — |
| IP | In progress / partially implemented | file references for what exists |
| BL | Blocked | blocking decision ID |
| IM | Implemented (code exists, or the requirement is satisfied by construction) | file/module reference |
| TS | Tested (automated tests executed and passing) | test file + date of passing run |
| AC | Accepted (acceptance criteria verified and agreed) | acceptance record |
| PV | Production validated | production evidence |

## Area prefixes

FND foundation & principles · NFR non-functional · TEC technology · IDN identity & account · CON consent/access/sharing · REP reproductive · FER fertility · CND conditions (GEN, PCOS, END, MIG, THY, PMD, ADN, MEN) · LSX life-stage transitions · PRG pregnancy · PPM postpartum & motherhood · HDF health data foundation · TML timeline · DOC documents & labs · MED medications · INP input channels · INT hybrid intelligence · CXI cross-condition · AI FEMME AI · PAH PAHE · NOT notifications · PRO proactive · BEH behaviour · COM community · WEL wellness · CLN clinical connection · IOP integrations · PLT offline/a11y/i18n · SAF safety · GOV governance & admin · SEC security · DAT data rights · OPS operations · ANL analytics.

## Adding or changing a requirement

1. Edit the spec row (never delete; mark retired).
2. Run `python3 docs/tools/trace.py --check`. It must report 0 uncovered lines, 0 unassigned, 0 unknown references and 0 broken links.
3. Commit the regenerated TRACEABILITY, SOURCE-REGISTER and COVERAGE-REPORT together with the spec change.

## Legacy ID mapping

These are the IDs from the archived [2026-12-04 baseline matrix](../engineering/TRACEABILITY-BASELINE-2026-12-04.md), mapped to their current IDs.

| Legacy | Current |
|---|---|
| ID-01 | IDN-031, IDN-033 |
| ID-02 | IDN-032, IDN-035 |
| ID-03 | IDN-034 |
| ID-04 | IDN-037 |
| ID-05 | IDN-038, IDN-039, DAT-020, DAT-040 |
| ID-06 | IDN-001..IDN-018 |
| ID-07 | IDN-020..IDN-023, PAH-041 |
| ID-08 | IDN-050..IDN-060 |
| ID-09 | IDN-070..IDN-077 |
| CA-01 | CON-001..CON-004 |
| CA-02 | CON-010, CON-025 |
| CA-03 | CON-040, SEC-040 |
| SH-01 | CON-020, CON-023, CON-024, CON-026 |
| SH-02 | CON-021, CON-022 |
| SH-03 | CON-027 |
| SH-04 | CON-030 |
| RP-01 | REP-002, REP-005 |
| RP-02 | REP-020..REP-028 |
| RP-03 | REP-030..REP-032, REP-037..REP-039 |
| RP-04 | REP-003, REP-004, REP-033..REP-036 |
| RP-05 | REP-009..REP-011 |
| FT-01 | FER-001..FER-018 |
| CO-00 | CND-GEN-007 |
| CO-01 … CO-07 | CND-PCOS-*, CND-END-*, CND-MIG-*, CND-THY-*, CND-PMD-*, CND-ADN-*, CND-MEN-* |
| CO-08 | CND-GEN-004, GOV-040 |
| PG-01 / PG-02 / PG-03 / PG-04 | PRG-001..019 / PRG-020..032 / PRG-040..048 / PRG-050..059 |
| PP-01 / PP-02 / PP-03 | PPM-001..016 / PPM-020..023 / PPM-030..036 |
| TL-01, TL-02 | TML-001..TML-021 |
| HE-01, SY-01, MS-01 | HDF-042, HDF-043, HDF-040 + HDF-041 |
| DC-01, DC-02, DC-03 | DOC-001..010, DOC-020..028, DOC-029..030 + DOC-040..043 |
| LB-01, LB-02 | DOC-050, DOC-051..055 + HDF-032 |
| MD-01, MD-02, MD-03, MD-04 | MED-001..007, MED-020..023, MED-030..035, MED-050..054 |
| IN-01, IN-02, IN-03 | INP-*, HDF-050..052, HDF-020..021 |
| IL-01, IL-02 | INT-001..007, INT-020 |
| CX-01 … CX-04 | CXI-020..021, CXI-040..041 + CXI-050, CXI-022..029, OPS-030 + CXI-063 |
| ML-01 | INT-030..032 |
| AI-01 … AI-07 | AI-001..027, AI-041..043, AI-035..037, AI-030..033, INT-010..014, INT-040..042, AI-060..081 |
| PA-01, PA-02, PF-01 | PAH-*, PRO-* |
| BH-01 | BEH-* |
| GV-01, GV-02 | GOV-010..042, GOV-030 + GOV-033 |
| NT-01 | NOT-* |
| DR-01, RE-01, ND-01 | CLN-002 + CLN-010..012, CLN-020..026, CLN-030..032 |
| CM-01, CM-02, CM-03 | COM-010..014, COM-020..026 + COM-042, COM-030..040 |
| WL-01 | WEL-* |
| IG-01 | IOP-* |
| OF-01, AX-01, I18N-01 | PLT-010..016, PLT-020..026, PLT-030..031 |
| FE-01, MB-01 | FND-020 + P4 milestones, PLT-026 + P15 milestones |
| SF-01 | SAF-* |
| AD-01 | GOV-001..019 |
| SC-01 … SC-05 | CON-010 + SEC-003, SEC-012, SEC-020 + DOC-004, SEC-018, SEC-015 |
| PR-01, PR-04, PR-05, PR-06 | SEC-060 + SEC-061, DAT-001..008, DAT-020..028, DAT-030..031 |
| OP-01 … OP-06 | OPS-007, TEC-001 (M0.3), OPS-005, OPS-020..025, OPS-040..044, ANL-* |
