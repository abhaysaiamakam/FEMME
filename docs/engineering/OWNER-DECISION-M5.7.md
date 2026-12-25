# M5.7 Condition mentions in documents: partial acceptance record

**Decided by the owner on 2026-12-13:** "Yes, accept M5.7", answering "Do you accept M5.7 in part on those terms, including the stricter rules, the module offer and ADR-092?". The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched.

Plan: [M5.7-PLAN](M5.7-PLAN.md) (frozen; amended by this decision as below). Records: [A and B](M5.7-STAGES-A-B.md), [C](M5.7-STAGE-C.md), [D](M5.7-STAGE-D.md). Code-tree fingerprint `a5dbbfdddef132b8b7fa2d6a44df731cab3e113743ddfae2abebc5e37d35472d` (unit 2087, e2e 2336, Python 1383; the last change, one word in a test helper, was checked by lint, tsc and the three affected files).

## Decided
| Item | Now |
|---|---|
| M5.7 | **Partially accepted**: built and tested on made-up documents. The tracker shows Tested with this note |
| DOC-075, 076, 077, 078 | **AC within scope**: synthetic documents, English, the accepted wordings |
| **Amendment to plan D2** | **Approved**: after a diagnosis label, only condition names and a few harmless words may follow |
| Module offered for any condition after a yes from a document | **Approved** |
| ADR-092 | **Accepted** |

## Stays open
Not measured on real documents (R-08, M5.6); no screens (M5.4); wordings with anything beside the condition are missed ("PCOS and diabetes", "Left ovarian endometriosis", "Polycystic ovary syndrome"); the consent text is a placeholder, not legally reviewed; no log-capture test for the sentence; the CI gate has not run (no remote).

Synthetic data only; nothing is clinically reviewed.
