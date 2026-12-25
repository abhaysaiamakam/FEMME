# H2 stages: the demonstration women

Plan: [H1-H2-PLAN](H1-H2-PLAN.md) (D6 to D9). Status: built and tested; owner acceptance pending.

| Stage | What was built |
|---|---|
| A | `backend/src/cli/demo-data/life-generator.ts`: a deterministic, seeded 14 to 16 month life for four women (Asha: PCOS and migraines; Meera: trying to conceive; Priya: about week 24; Lakshmi: perimenopause). Patterns are planted as probabilities, never as results. Irregular logging, free-text notes, ordinary small symptoms, no deliberate flaws |
| B | `backend/src/cli/demo-women.ts` and `demo-women-run.ts` (`npm run demo:women`, also in `demo:reset`): registers, signs in and grants consents (including cross-condition and lifestyle) through the real routes, then writes every record through the real services (cycles, symptoms, migraine episodes, sleep, check-ins, activity, observations, measurements, condition, medication, life stage). Refuses any database that is not a demonstration, test or scratch one. Prints the sign-in cheat sheet once |
| C | [Document extraction check](../testing/DOCUMENT-EXTRACTION-CHECK.md): 28 of 28 values from six PDF reports, 5 of 8 from two blurred scans with each doubtful row marked LOW |

## Proof
- E2E `demo-women` (5, scratch database): four women created; generator deterministic; the engine's own result for Asha's headaches around her period has no "not enough data" analysis; sleep and stress relationships produce results only through her separate choice; a matrix of all 24 relationships per woman.
- Her results: Asha 15 of 24 relationships give a result (including migraine by cycle), the others 17 to 18. The remainder are NOT_APPLICABLE because they need records not yet present: TSH lab history (comes from confirmed reports), medicine-day and disturbed-sleep inputs, and symptoms the draft relationship expects in a different form.
- `tsc` and `oxlint` clean.

## Not done yet
Lakshmi's TSH series enters only through confirmed uploaded reports (lab results have no direct entry route by design); loading the sample reports through the upload path is a demonstration step for H6. Mother-and-baby and pregnancy tools: H3.
