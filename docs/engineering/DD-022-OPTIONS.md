# DD-022 options: terminology and code systems

Status: **decided 2026-12-06 (owner: "Option 1, India first"): DD-022a decided, DD-022b stays OPEN per domain; see [ADR-064](DECISIONS.md).** Originally an options brief. Nothing is built or changed by this document. Licence and jurisdiction statements below are from general knowledge and **must be confirmed** (with the code-system owners and, for India, with ABDM and the national release centre) before any commitment.

DD-022 (from [DEFERRED-DECISIONS](../roadmap/DEFERRED-DECISIONS.md)): which code systems FEMME uses for symptoms, diagnoses, labs, units and medications. It gates **M2.3** (standardisation and vocabularies) and later **M5.5** (laboratory intelligence). Requirements: HDF-030 (controlled, versioned vocabularies for terminology, diagnoses, symptoms), HDF-031 (units: UCUM-style, original unit retained, conversions tested), HDF-032 (lab test names mapped to a code system, M5.5), HDF-033 (medication information, observation codes, document categories), HDF-034 ("standards selected according to actual integration requirements and applicable jurisdiction", one ADR per standard with its rationale).

## 1. What exists today [V]
- **Units:** small fixed lists (weight kg or lb, height cm or ft-in, temperature, plus a free text unit of at most 32 characters for "other" measurements); lab results carry a free unit string.
- **Names:** symptoms, lab test names and medication names are free text; conditions and lab results have an optional free `code` or `testCode` field with no code system named; no vocabulary registry; no unit conversion library.
- **Governance machinery that can carry vocabularies:** the governed content registries (M3.1: versioned items, evidence, review metadata) and the rule registry (M3.3).
- **Default time zone Asia/Kolkata and ABDM planned (DD-041 Blocked):** the first jurisdiction is likely India, but no decision is recorded.

## 2. What the next milestones actually need
- **M2.3** (HDF-030 to HDF-034): a unit registry with conversions, and versioned vocabularies in which an entry carries a code, a display text and the code system and version, with free text allowed and flagged.
- **M10.1** (sleep, mood, energy, stress, food, hydration, activity, pain): units (hours, millilitres, minutes, intensity scales) and **FEMME-owned categories**; it does **not** need SNOMED, ICD or LOINC.
- **M5.5** (labs): a test-name mapping, normally LOINC.
- **M16** (FHIR, ABDM): the code systems the national exchange requires.

## 3. Options
| | Option 1: phased, open standards first (recommended) | Option 2: standards first, all domains now | Option 3: FEMME-only vocabularies |
|---|---|---|---|
| Units | **UCUM** now (free, widely used, no licence issue) | UCUM | FEMME's own list |
| Symptoms, conditions, lifestyle | **FEMME-owned versioned vocabularies**, each entry with an optional external mapping (code system, code, version, mapping status); external systems chosen later | SNOMED CT for symptoms and findings, ICD-10 or ICD-11 for diagnoses, now | FEMME codes only, no external mapping field |
| Labs | LOINC chosen at M5.5, when lab extraction exists | LOINC now | FEMME test list |
| Medications | Chosen with jurisdiction at M5.5 or M16 (a national drug list, RxNorm or ATC are candidates) | One drug code system now | Free text plus FEMME categories |
| Licence and review burden now | Low: UCUM is free; no clinical mapping to review yet | **High:** SNOMED CT licence terms, mapping review by clinical reviewers (DD-047, not yet appointed), jurisdiction uncertainty | None, but rework later |
| Unblocks | M2.3 and M10.1 immediately | M2.3 only after licences and reviewers | M2.3 and M10.1 immediately |
| Cost of a wrong early choice | Small: original text, unit and mapping status are kept; mappings can be added or replaced | Large: re-mapping every record | Large: all data lacks any standard code |
| Fits HDF-034 ("select by actual integration need and jurisdiction") | **Yes** | Only if the jurisdiction and integration need are already known | No |

## 4. Recommendation
**Option 1**, recorded as a split so the open part stays visible:
- **DD-022a (decide now): units use UCUM; vocabularies are FEMME-owned, versioned, governed by the M3.1 registries, and every coded entry stores code, display, code system, version and mapping status; the original text or unit is never overwritten.**
- **DD-022b (stays OPEN, per domain):** the external code systems for labs (expected LOINC, at M5.5), conditions and symptoms (SNOMED CT or ICD, at M16 or when a clinical reviewer exists), and medications (with the jurisdiction). Each chosen by its own ADR with licence and jurisdiction rationale, as HDF-034 asks.
Effect on the plan: M2.3 can be planned immediately (unit registry and conversions, vocabulary framework, document categories, medication field structure), then M10.1, then M7.4; M5.5's mapping stays blocked on DD-022b until it is reached.

## 5. What I need from you
1. Option 1 (with the DD-022a and DD-022b split), Option 2, or Option 3.
2. The **launch jurisdiction** (India first?), which fixes the licensing question for DD-022b and is also needed for DD-041 (ABDM), DD-020 (vaccination schedule) and DD-004 (minors policy).
3. If Option 2: confirmation that you accept the SNOMED CT licensing and the clinical-reviewer dependency before M2.3 can start.
