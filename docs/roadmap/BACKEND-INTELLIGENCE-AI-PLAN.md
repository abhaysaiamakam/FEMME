# FEMME backend, intelligence and AI first: plan

Status: **APPROVED 2026-12-06** by the owner ("lets go record it", after the coverage audit and the corrected sequence). Supersedes the earlier version of this document (nine decisions B1 to B9) and the [user-app-first plan](USER-APP-FIRST-PLAN.md), which is kept as a record. Nothing is built by this document: each milestone still has its own plan, owner decisions, review gates and acceptance.

**Owner direction (2026-12-06):** build the whole backend, intelligence and AI first, strongly and without missing anything, so the application can be finished on top of it. **The frontend is deferred.** The standing "no frontend" constraint stays in force, and nothing below touches `frontend/`.

Evidence: [COVERAGE-AUDIT-2026-12-06](COVERAGE-AUDIT-2026-12-06.md) (every capability with its exact requirement IDs by milestone). Sources: [MASTER-ROADMAP](MASTER-ROADMAP.md), [MILESTONE-TRACKER](MILESTONE-TRACKER.md), [PHASE-DEPENDENCIES](PHASE-DEPENDENCIES.md), [DEFERRED-DECISIONS](DEFERRED-DECISIONS.md), `FEMME.md`, `docs/architecture/`.

## 1. What this plan does and does not claim

- **Claims:** every one of the 973 requirements has a milestone; every one of the 225 FEMME.md sections maps to requirements; all **83 remaining backend milestones** are scheduled exactly once below, in dependency order (checked by script, no violations); the backend halves of the 55 requirements owned only by deferred UI or mobile milestones are scheduled as split milestones.
- **Does not claim:** that mapping makes the app strong (strength is earned by each milestone's tests, mutation checks, independent audits and your acceptance); that the vision is delivered without the **deferred frontend and mobile work** (12 milestones, 55 requirements); that clinical content can be released without **clinical reviewers (DD-047)** or real data used before **Gate G2**; or that the requirement texts match your intent beyond what the audit could check (the requirements were derived from the same vision).

## 2. The ordered sequence

Requirement counts are per wave where the requirement completes. Built or accepted before this plan: 128 (including the 16 of M1.5). Deferred with the frontend: 55. In the waves: **790**. Total 973.

| Wave | Milestones | Delivers | Reqs | Open decisions it needs |
|---|---|---|---|---|
| **W0 Close and prepare** | M1.6, M3.3 | Onboarding closed; rule registry audited; the dependent-ownership model designed before M2.7, M9.1 and M13.2 | 10 | none |
| **W1 Foundation** | M2.5, M2.4, M2.3, **M2.8** (added 2026-12-07, before M10.1), M2.7, M3.2, **S3** | Timeline filters, duplicate detection, vocabularies, **data rights**, content workflow API, server half of offline sync | 63 | DD-022, DD-050, DD-055 to DD-057 |
| **W2 Intelligence core** | **M7.1**, M7.2, M10.1, M7.3, M7.4 | Findings and evidence store, cycle prediction jobs (wiring the existing library), lifestyle records, cycle analytics APIs | 55 | DD-016, DD-013, DD-037 |
| **W3 Safety, notifications, documents** | M8.1, M3.4, M5.1, M5.2, M5.3, M5.5, M8.2, M8.3, M8.4 | Notifications, safety rules and emergency guidance, encrypted storage, extraction quality, lab intelligence, medication reminders and check-ins | 64 | ADR-013, DD-045, DD-048, DD-049, DD-022 to DD-026, DD-034 |
| **W4 Real-data readiness (Gate G2)** | M6.2, M6.5, **M20.3 (moved earlier)**, M6.1, M6.4, M6.3, **M5.6** (added 2026-12-09) | Backups, observability, privacy-conscious metrics before beta, threat model, DPDP review, incident response, real-world extraction hardening | 32 | DD-051, DD-053, DD-005 |
| **W5 Clinical connection** | M9.1, M9.2, M9.3, M9.4, M9.5 | Sharing and access history, six-digit codes, doctor-ready PDF reports, specialist verification, nearby discovery | 40 | DD-006 to DD-010, DD-038, DD-052 |
| **W6 Conditions and cross-condition intelligence** | M3.5, M10.2 to M10.9, M7.5, M11.1 to M11.5 | Governance packs, seven condition modules, fertility and TTC, the cross-condition engine with approved relationships | 181 | **DD-047**, DD-014, DD-015, DD-017, DD-018, DD-027, DD-028 |
| **W7 Life stages** | M12.1 to M12.6 | Pregnancy, postpartum, feeding, dependents, guardians, baby records | 89 | DD-003, DD-004, DD-019 to DD-021 |
| **W8 FEMME AI** | M13.1 to M13.7, **S1, S2** | Platform and privacy, orchestrator over her whole authorised context, safety layer and evaluation gate, assistant, conversational logging, controlled actions, multilingual, voice and image backends | 86 | DD-030, DD-031, DD-029, DD-044 |
| **W9 Adaptive experience and behaviour** | M14.1 to M14.5, M17.1 to M17.3 | Preferences and adaptation with stability and safety pinning, proactive support, device signals and baselines, wellness experiences | 102 | DD-032, DD-033, DD-035, DD-036 |
| **W10 Ecosystem, ML and scale** | M16.1 to M16.5, M18.1 to M18.4, M19.1, M19.2, M20.1, M20.2, M20.4, M20.5 | Integrations and FHIR (ABDM Blocked, DD-041), community and partner sharing, validated ML, scale, production validation | 68 | DD-039 to DD-041, DD-046, DD-012 |

**Parallel starts.** After W0, W1, W2 and W5 can run side by side: their dependencies are all met. W3's M8.1, M3.4 and M5.1 depend only on finished work. W6 to W9 can be built but not released without reviewers and G2.

## 3. The splits and fixes this plan includes (ADR-032, applied milestone by milestone)

No requirement ID is created and no tracker dependency is changed by this record. Each split is made, with its derived IDs, **when its milestone's plan is approved** (the way GOV-034 and CXI-045 were created for M3.3).

| Ref | Split or fix | Requirements involved | Lands in |
|---|---|---|---|
| S1 | Voice backend: speech-to-text and spoken responses, voice sessions, transcripts, voice evaluation (device capture stays mobile) | INP-002, AI-035 to AI-038, AI-064 | W8, after M13.5 |
| S2 | Image backend: consent, encrypted storage, vision adapter, evaluation (camera stays mobile) | INP-050, AI-030 to AI-033, AI-038 | W8, after M13.3 |
| S3 | Offline sync server: idempotent client IDs, conflict detection, duplicate protection (client store stays mobile) | PLT-013, PLT-014, PLT-015 | W1, after M2.4 |
| S4 | Dashboard customisation and experience resolver API | PAH-022, PAH-026, PAH-052, INP-021 | M14.1, headless |
| S5 | Document history, evidence snippet and correction-rate APIs | DOC-008, DOC-029, DOC-062, IDN-010 | with M5.3 and M5.5 |
| S6 | Headless backend halves of the six UI-gated roots, unblocking 20 milestones and 214 requirements | M5.5, M7.3, M11.4, M14.1, M16.2, M17.1 | their own waves |
| S7 | Behaviour signals: ingestion, per-signal consent, aggregation and baseline engine apart from device collectors | BEH-002, BEH-010 to BEH-021, BEH-040, BEH-048, BEH-050 to BEH-054 | M17.1 |
| C1 to C3 | Fix three real dependency conflicts | HDF-019 and IOP-020; GOV-013 and SEC-040; AI-090 and CON-005 | when each milestone is planned |
| Seq | Metrics foundation before beta; dependent-ownership design checkpoint before M2.7, M9.1, M13.2 | ANL-001, 002, 030, 040; IDN-030, IDN-050 to IDN-060, IDN-082 | W4; W0 |

Not in FEMME.md and **not added** (owner decision if wanted): drift monitoring for predictions and ML, fairness evaluation across ages, regions and languages, a controlled-experiment framework for personalisation.

## 4. The quality bar for every milestone

Read-only audit first; a plan with owner decisions, frozen on approval; database rules and tests built into the first migration; staged build with owner review gates for heavy milestones (M2.7, M10.4, M12.3, M12.6, M13.4, M17.1); mutation checks; an independent bypass probe of the kind the M3.1 audit used; full verification with the code-tree fingerprint; records; **no status move, commit, push, merge or deploy without your approval**. Findings and AI answers pin `key@version` and are never rewritten (GOV-033); no machine creates or approves a rule or relationship (CXI-040); the AI explains approved findings only and works from her whole authorised context (AI-020 to AI-026); PAHE never infers a condition from engagement (PAH-012, PAH-033); consent-gated assembly; deletion and withdrawal reach derived data (DAT-023, DD-055); INT-040 chaos test: AI off, everything else works.

## 5. Owner decisions recorded

| # | Decision | Recorded |
|---|---|---|
| B1 | Adopt this order; frontend deferred; "no frontend" stays | **Approved** |
| B2 | The splits S1 to S7, with IDs assigned milestone by milestone | **Approved in principle** |
| B3 | M3.3 acceptance audit and M1.6 closure first, then commit | **Approved** |
| B4 | Start the clinical reviewer decision (DD-047) first | **Yes: the first decision to take**; still OPEN |
| B5 | Next plans in order: M7.1, M2.7 decisions (D4, D8, D12), M7.2 with DD-016, M3.4 with DD-045 | **Approved** |
| B6 | W1, W2 and W5 may overlap; W6 to W9 wait for signed packs and G2 | **Approved** |
| B7 | AI exception (build the AI platform on synthetic data before P6 ends) | **Not decided.** Default stays strict: AI after Gate G2 |
| B8 | Open decisions are decided in the order needed, each brought with a recommendation | **Approved** |
| B9 | Synthetic data only until G2 (the standing P0 exception) continues | **Continues** |

## 6. What happens next

1. **W0:** the M3.3 acceptance audit (independent probes, as for M3.1) and the M1.6 closure; bring the status decisions to you; commit the finished work. The stale M1.5 row of the tracker ("In progress", accepted 2026-12-05) is a record correction that needs your OK.
2. Write the **M7.1 plan** (findings and evidence store): it formally waits for M3.3's status.
3. Take **DD-047** (clinical reviewers) and settle M2.7's D4, D8 and D12.
4. The dependent-ownership design checkpoint.
