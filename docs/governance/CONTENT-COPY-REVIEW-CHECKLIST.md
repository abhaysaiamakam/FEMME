# Content and copy review checklist (draft)

**Version `draft-unsigned-1`** (recorded on every review decision, M3.2 D15). **Status: DRAFT. A process document, not clinical content.** It is not signed off. The clinical reviewers sign it off under DD-047 once they are sourced. Written for M3.1 plan decision D6 (GOV-020, second deliverable). It describes how governed content is typed, what evidence it cites and who reviews it. It states no medical fact.

## 1. What this covers (and what it does not)

- **Covered (D7):** every user-facing item that is clinical, analytical or safety content.
- **Not covered:** product copy (journey and module titles, goal catalogue, UI text), which stays under the owner review of TD-69 and TD-52; legal texts, which stay under ADR-033.
- **Analytical outputs** (for example cycle predictions) are typed when the findings store exists (M7.1). Until then they are listed here as not yet typed. GOV-020 stays open until that is shown.

## 2. Type every item (one class, no exceptions)

| Class | Meaning | Publishable? |
|---|---|---|
| `GENERAL_EDUCATION` | General information, not about the reader's own data | Yes, after review |
| `VALIDATED_CALCULATION` | A calculation whose method is reviewed and cited | Yes, after review |
| `ANALYTICAL_OBSERVATION` | A statement about a pattern in the reader's own data | Yes, after review (needs M7.1) |
| `CLINICAL_CONCLUSION` | A diagnosis or clinical judgement | **No.** FEMME does not issue clinical conclusions (D2) |

If an item fits two classes, split it. If it can only be a clinical conclusion, it is not published.

## 3. Evidence

1. Every item cites at least one registered evidence source (GOV-021).
2. A source must be **ACTIVE** and **assessed**: reliability, relevance, applicability, assessor and next assessment date are recorded. The scale (HIGH, MODERATE, LOW, NOT_ASSESSED) is a placeholder the reviewers refine.
3. A retired source cannot back a new approval (enforced by the database). *Intended for M3.2, not built yet:* when a cited source is later retired or reassessed as not assessed, the item is flagged and goes back for review.
4. Record the source type: guideline, government authority, medical organisation, peer-reviewed literature, official medicine safety, or professional contribution.

## 4. Per-item checks (the reviewer ticks each one)

| # | Check |
|---|---|
| 1 | The class is correct and recorded |
| 2 | The health domain and specialty are from the governed lists |
| 3 | Every claim traces to a cited source; nothing is stated beyond the sources |
| 4 | The text does not diagnose, name a likely condition for the reader, or give a treatment instruction |
| 5 | Where a symptom could be urgent, the item points to care and emergency resources and does not reassure |
| 6 | The wording is plain and not alarming, and it is stated that a clinician decides |
| 7 | The item states who it applies to and who it does not (applicability) |
| 8 | A review date and a next review due date are set |
| 9 | The language and region are recorded; region-specific resources follow DD-045 |
| 10 | The reviewer did not write or edit the text (four eyes, enforced by the system) |
| 11 | The text does not claim that a FEMME feature is unique; any difference claimed is the combination, made coherent and trustworthy (FND-005) |

## 5. Roles and sign-off

- **Author** (clinical reviewer role, `GOVERNANCE_CONTENT_DRAFT`): drafts a version and cites sources. Only the author edits their own draft; anyone else with the draft permission starts a new version.
- **Reviewer:** a different person from the author of that exact version. Their approval applies to the text as hashed.
- **Submit, approve, request changes, comment:** M3.2 stage A. **Publish and retire:** M3.2 stage B. All with audit and a reason.
- At least **two** clinical reviewers are needed for any content to be approved. Sourcing them is DD-047.
- Sign-off of this checklist: reviewer name, role, date, version. *(Blank until DD-047.)*

## 6. Staff guidance

- The reason entered on every change is stored in the audit log. **Never put a patient's data or any health information in it.**
- Test and demo data must be marked synthetic. No source or content is seeded in any environment (D8).
