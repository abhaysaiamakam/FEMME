# Deferred Decisions, Open Questions and Source Ambiguities

Every item is **OPEN** until a decision is recorded in [engineering/DECISIONS.md](../engineering/DECISIONS.md) as an ADR. Open items never block the documentation: requirements stay assigned to milestones, and the milestone cannot exit until its blocking decisions are closed. "Owner" names the role that must decide; it isn't an assignment to a person.

## 1. Open decisions

| ID | Decision needed | Options considered | Blocks | Owner | Status |
|---|---|---|---|---|---|
| DD-001 | Phone verification in addition to email | email only · SMS OTP · WhatsApp OTP | M1.2 (IDN-033) | Product + Security | DECIDED 2026-12-05 (owner): email only for now → ADR-030 |
| DD-002 | Passkeys / WebAuthn | TOTP only · TOTP + passkeys | M1.2 (IDN-037) | Security | DECIDED 2026-12-05 (owner): TOTP only for now → ADR-031 |
| DD-003 | Evidence standard for guardian relationships | self-declared + audit · document upload · verified via provider | M12.6 | Legal + Product | OPEN |
| DD-004 | Minors policy: age thresholds, guardian access over time, minimum user age | per jurisdiction matrix | M12.6, IDN-060 | Legal | OPEN |
| DD-005 | Identity proofing for support-assisted recovery | KYC vendor · video call · denied | M6.3 (IDN-073) | Security + Legal | OPEN |
| DD-006 | Clinician identity model for shares/codes | FEMME clinician accounts · code-only guest session · both | M9.2 | Product + Security | OPEN |
| DD-007 | Action-level permissions for recipients (anything beyond read) | read-only forever · annotate · request records | post-M9.1 | Product | OPEN |
| DD-008 | Six-digit code TTL, attempt limits, lockout | e.g. 10 min, 5 attempts | M9.2 | Security | OPEN |
| DD-009 | Share scope granularity (date ranges, specific documents) | domain-only · domain + date · item-level | M9.1 | Product | OPEN |
| DD-010 | Precedence when several shares exist for owner/recipient/purpose | newest wins · any-active wins · forbid duplicates | M9.1 | Security | OPEN |
| DD-011 | (reserved, unused) | — | — | — | — |
| DD-012 | Performance targets (API p95, timeline p95, job latency) | to be set from beta usage | M20.1 (NFR-003) | Engineering | OPEN |
| DD-013 | Per-day bleeding intensity and product counts | per-period only · per-day entries | M7.4 | Product + Clinical | **Product decision 2026-12-07** (owner: M7.4 D2): optional per-day intensity with the same four levels, **no product counts**. Clinical review outstanding (no reviewers, DD-047): stored and shown, never interpreted |
| DD-014 | LH test photo capture | none · photo stored · photo + reading assist | M7.5 | Product | **DECIDED** 2026-12-13 (M7.5 D5): none; she records the result |
| DD-015 | Partner data (e.g. semen analysis) inside her fertility records | exclude · attach as document only · partner-owned record | M7.5 | Product + Legal | **DECIDED** 2026-12-13 (M7.5 D4): a linked document only, never read into her records; no legal review yet |
| DD-016 | States that suppress/annotate cycle predictions (pregnancy, postpartum, breastfeeding, hormonal contraception, menopause) | list + behaviour per state | M7.2 | Clinical | OPEN |
| DD-017 | Hirsutism scoring method | modified Ferriman–Gallwey · simplified self-assessment | M10.4 | Clinical | OPEN |
| DD-018 | Automatic weather data for migraine | manual only · weather API with coarse location consent | M10.3 | Product + Privacy | OPEN |
| DD-019 | Postpartum mental-wellbeing screening tool | validated questionnaire (licensing) · non-diagnostic check-in | M12.5 | Clinical | OPEN |
| DD-020 | Infant vaccination schedule source per jurisdiction | national schedule · clinician-entered only | M12.6 | Clinical | OPEN |
| DD-021 | Infant growth standard | WHO standards · national charts | M12.6 | Clinical | OPEN |
| DD-022 | Terminology/code systems (symptoms, diagnoses, labs, units, medications) | SNOMED CT / ICD / LOINC / UCUM / national formularies, per licensing & jurisdiction | M2.3, M5.5 | Clinical + Engineering | **Split 2026-12-06 (owner: Option 1, India first) → ADR-064.** **DD-022a DECIDED:** units use UCUM; vocabularies are FEMME-owned, versioned and governed, each coded entry keeps code, display, code system, version and mapping status, and the original text or unit is never overwritten (unblocks M2.3 and M10.1). **DD-022b, per domain: laboratories DECIDED 2026-12-11** (owner, M5.5 D2 → ADR-080): LOINC inside a FEMME-owned versioned vocabulary, with the LOINC notice; **still OPEN:** external code systems for, conditions and symptoms (SNOMED CT or ICD, M16 or when a clinical reviewer exists) and medications (jurisdiction formulary), each by its own ADR |
| DD-023 | HEIC image support | convert on device · server conversion · unsupported | M5.2 | Engineering | **DECIDED 2026-12-08** (owner, M5.2 D8): not supported in M5.2; conversion on the device with the mobile app (M15) → ADR-076 |
| DD-024 | Extraction quality thresholds for release | per-field precision/recall targets | M5.3 | Engineering + Clinical | **DECIDED IN PART 2026-12-09** (owner, M5.3 D3): provisional thresholds on the synthetic set, not clinically reviewed → ADR-077. Real-document thresholds (now M5.6) and clinical review OPEN |
| DD-025 | Duplicate upload and wrong-patient document handling | warn · block · name-matching | M5.2 | Product | **DECIDED 2026-12-08** (owner, M5.2 D9, D10, C1): store and tell her, within her own documents only; no wrong-person check → ADR-076 |
| DD-026 | Reminder behaviour when travelling across timezones | schedule tz · device tz · ask | M8.2 | Product + Clinical | OPEN |
| DD-027 | Approve "reproductive cycle + recurring skin observations" relationship (appears in FEMME AI §6 L3394, absent from §8.1 table) | approve via review · drop | M11.5 (CXI-062) | Clinical | OPEN |
| DD-028 | Statistical standards per relationship (minimum n, windows, correction for multiple comparisons) | per relationship in registry | M11.3 | Clinical + Data science | OPEN |
| DD-029 | AI/image evaluation dataset sizes and pass thresholds | per category | M13.3, M15.5 | AI + Clinical | OPEN |
| DD-030 | LLM provider, hosting and data residency (India/DPDP) | hosted API with DPA · regional hosting · self-hosted | M13.1 | Engineering + Legal | OPEN |
| DD-031 | AI conversation retention defaults | none by default · 30 days · user-chosen | M13.1 | Privacy | OPEN |
| DD-032 | PAHE stability thresholds | minimum evidence + cooldown periods | M14.2 | Product | OPEN |
| DD-033 | Proactive message caps | per week / per category | M14.4 | Product | OPEN |
| DD-034 | Push provider | FCM/APNs direct · Expo push | M8.1, M15.1 | Engineering | OPEN |
| DD-035 | Raw vs aggregated behaviour signals | daily aggregates only · hourly · raw with short retention | M17.1 | Privacy | OPEN |
| DD-036 | iOS Screen Time / DeviceActivity feasibility | entitlement application · exclude on iOS | M17.1 | Engineering | OPEN |
| DD-037 | Nutrition depth and eating-disorder safeguards | simple logs · food database with macros | M10.1, M17.3 | Product + Clinical | OPEN |
| DD-038 | Directory data source, listing and ranking policy | registry partnership · curated · user-submitted with verification; no undisclosed paid ranking | M9.4 | Product + Legal | OPEN |
| DD-039 | HealthKit/Health Connect data types (incl. cycle data import) | minimal set · extended | M16.2 | Product | OPEN |
| DD-040 | Wearable providers | per market share/API terms | M16.3 | Product | OPEN |
| DD-041 | ABDM eligibility and approval route | apply as PHR app · defer | M16.5 | Legal | OPEN (blocks M16.5) |
| DD-042 | Supported devices and browsers | matrix | M4.1 | Engineering | OPEN |
| DD-043 | Offline-capable entry types | list | M15.3 | Product | OPEN |
| DD-044 | Language roadmap | English first, then regional languages by demand | M13.7, M20.4 | Product | OPEN |
| DD-045 | Region-specific emergency numbers and crisis resources | maintained directory | M3.4 | Clinical + Ops | OPEN |
| DD-046 | Moderation SLAs and policies | per severity | M18.2 | Trust & Safety | OPEN |
| DD-047 | Clinical reviewer sourcing and contracts (who signs packs) | in-house · advisory panel · partner institution | M3.5 (critical path) | Founders | OPEN |
| DD-048 | Malware scanning engine for uploads | ClamAV sidecar · cloud scanning | M5.1 | Security | **DECIDED 2026-12-08** (owner, M5.1 D5 to D7): ClamAV beside the application; an upload that cannot be scanned is refused → ADR-075 |
| DD-049 | Field-level encryption scope | journals, vaginal-symptom entries, TTC intimate logs, … | M5.1 | Security + Privacy | OPEN — left out of M5.1 (owner, 2026-12-08, M5.1 D8); decide when journals and intimate logs are built |
| DD-050 | Deletion grace period | immediate · 7 days · 30 days | M2.7 | Privacy + Legal | **DECIDED 2026-12-08** (owner): 7 days, cancellable throughout (M2.7 D8) → ADR-060. Legal review still due (M6.4) |
| DD-051 | RPO/RTO targets | e.g. RPO ≤ 15 min, RTO ≤ 4 h | M6.2 | Engineering | **DECIDED 2026-12-12** (owner: "Yes, record 1h/8h"): **RPO 1 hour, RTO 8 hours, for beta.** Not yet built or drilled (M6.2). Backup retention (DAT-027) is not decided |
| DD-052 | PDF rendering approach | headless browser HTML→PDF · PDF library | M9.3 | Engineering | OPEN |
| DD-053 | Cloud provider and region | India region managed services | M6.5 | Engineering + Legal | OPEN |
| DD-054 | Launch (G3) feature scope | which phases' capabilities are in public launch | G3 | Founders | OPEN |
| DD-055 | What happens to data already derived under a purpose when she withdraws consent (e.g. existing cycle predictions, extracted document values): keep visible, hide, or delete | keep (current) · hide until re-consent · delete with notice | M2.7 (CON-002, DAT-020) | Privacy + Legal | **DECIDED 2026-12-08** (owner): derived data stays visible to her and marked; nothing new is made; she can delete it (M2.7 D20) → ADR-060. Legal review still due (M6.4) |
| DD-056 | Consent and access evidence on account deletion: what is kept, in what form, for how long and on which legal basis | delete everything (current raw cascade) · keep a minimal pseudonymised consent ledger (purpose, policy version + text hash, decision, timestamps) under a retention period · keep identified evidence under legal hold only | M2.7 (DAT-020, DAT-028, DAT-030) | Privacy + Legal | **DECIDED 2026-12-08** (owner): a minimal pseudonymised consent ledger, no name, email or health content; period a placeholder until legal review (M2.7 D21) → ADR-060. Legal review still due (M6.4) |
| DD-057 | Deletion workflow for her profile and health data (added 2026-12-05, owner decision): how a profile deletion or account closure treats legacy copies (`ProfileLegacyData`, frozen `HealthProfile` legacy columns), health records, their revision history (`RecordRevision`), audit retention, backups (including point-in-time recovery windows) and the eventual purge, with the export that must precede it | delete immediately with a content-free audit · soft-delete with a purge after a retention window and backup expiry · export first, then purge | M2.7 (DAT-020, DAT-030, HDF-013; temporary HDF-025 exemption for the profile identity record, ADR-048, OD-8) | Privacy + Legal + Engineering | **DECIDED 2026-12-08** (owner): offer the export, wait the grace period, erase everything including revision history and legacy copies; no soft-deleted copy (M2.7 D22) → ADR-060. Legal review still due (M6.4) |
| ADR-012 | Mobile refresh-token transport | body + secure storage · cookie via webview | M15.1 (moved from M1.1, owner-approved 2026-12-05) | Security | OPEN — recommendation recorded in DECISIONS.md |
| ADR-013 | Document storage target & encryption | S3-compatible SSE-KMS · envelope encryption | M5.1 | Security | **DECIDED 2026-12-08** (owner, M5.1 D2, D3): envelope encryption in the application; object storage when the provider is chosen (DD-053) → ADR-075 |
| ADR-014 | Repository workspace layout for web/mobile/shared packages | pnpm workspace at root · separate repos | M4.1 | Engineering | OPEN |

## 2. Source ambiguities and reconciliations

These come from the section-by-section reading of FEMME.md. None was silently resolved: each has a requirement that preserves the source text and, where needed, a decision above.

| ID | Source | Observation | Handling |
|---|---|---|---|
| AMB-001 | FEMME AI §6 L3394 vs §8.1 L641–L657 | Extra relationship "cycle + skin observations" not in approved table | CXI-062 **Blocked** on DD-027 |
| AMB-002 | §9 (three layers, L726–L753) vs §28 (five layers, L1713–L1848) | Different layer counts | Reconciled: §28 extends §9 with PAHE and clinical-safety layers; specs use five (INT-*) |
| AMB-003 | §31.5 L2365–L2379 lists governance for PCOS, migraine, endometriosis, thyroid, PMDD, pregnancy, menopause, not adenomyosis | Gap in the example list | CND-ADN-011 applies §22 clinical governance (L1421–L1435) to adenomyosis; confirm with clinical owner |
| AMB-004 | §17 "Stress monitoring" (L1263) vs behaviour rule "stress is reported, not concluded" (L3609) | Monitoring could imply inference | WEL-031 defines stress monitoring as self-reported only; confirm wording |
| AMB-005 | §34.2 "Email or phone verification" (L2684) | Unclear whether both are required | IDN-033 + DD-001 |
| AMB-006 | §12 "Doctor-requested six-digit access codes" (L963) | How a doctor requests without a defined clinician identity | CON-022 + DD-006 |
| AMB-007 | §24 testing "Jest, Vitest" (L1560) vs repository (Vitest only) | Tool choice | Backend standard is Vitest (verified); web/mobile test runner decided in ADR-014 scope; not a conflict in capability |
| AMB-008 | §24 "Socket.IO where needed" (L1559) | "Where needed" undefined | Proposed only for in-app notification inbox / live AI streaming (architecture 03); decide per milestone |
| AMB-009 | §2/§4 estimates (L132) | FEMME.md is silent on contraception use of fertile-window estimates | REP-038 adds an explicit engineering safety rule (estimates are not contraception); confirm with clinical owner |
| AMB-010 | Proactive AI closing line "That's the capability you're describing, bro" (L3780) | Conversational artefact of the source document | Preserved and cited under AI-027; carries no additional requirement |
| AMB-011 | §8.1 "Stress + symptoms" (L651), AI §6 (L3390), AI §7 example (L3430) | Same relationship stated three times | One relationship requirement CXI-056 (cites L651, L3390); the behaviour example is BEH-004 (L3430), which depends on approved relationships |
| AMB-012 | §5.1 "Pregnancy photographs" (L422) and image-based input (L2037–L2043) | Different purposes for images | Photos = private storage (PRG-018); analysis requires separate image-analysis consent (AI-030) |
| AMB-013 | §13.1 "Engagement" dimension (L1006) vs L1069 "never treat engagement as proof of a health condition" | Engagement data use | PAH-007 limits engagement to UX; PAH-012 forbids health inference |
| AMB-014 | §12 "Supporting analytical evidence" in doctor reports (L959) | Findings shared with clinicians need a scope | Uses existing `INTELLIGENCE_INSIGHTS` scope (CON-026) |
| AMB-015 | §19 "eventually connect" (L1307) and §35.3 "potential future integrations" (L2775) | Integrations are aspirational, not committed | Scheduled in P16 with an intake checklist (IOP-018); ABDM blocked on eligibility |
