# Demonstration runbook (H0)

For running FEMME with **made-up data and content approved by made-up reviewers**. Not clinically reviewed, not for any real woman. The application refuses this mode in production and against any database that is not named `femme_demo` (or `femme_test` / `femme_scratch`, optionally with a suffix).

## One-time
1. The test containers must be running (the PostgreSQL on port 5434 and the Redis the e2e suite uses). The demonstration database lives on the **test** server, never on port 5433.
2. `cd backend && npm run demo:env` writes `.env.demo` with fresh random secrets. Open it and fill in the two passwords it cannot know (the `femme_app` password in `DATABASE_URL`, and `REDIS_PASSWORD`). Add `FEMME_AI_API_KEY` and `FEMME_AI_MODEL` (and set `FEMME_AI_PROVIDER=claude`) **yourself** when you want a real model; nothing writes the key for you.
3. `npm run build`

## Every time you want a clean demonstration
```
npm run demo:reset      # drops femme_demo, creates it, migrates, loads the approved foundation, checks every gate
```
Or step by step: `demo:db:create`, `demo:db:migrate`, `demo:load`, `demo:check`. `demo:load` can be run again safely; it changes nothing that exists.

## Signing in as the demonstration women
Their emails and fixed passwords are in `backend/.env.demo-logins` (git ignores it; made on the first `demo:women` or `demo:logins`). They sign in directly, with no email step, and a reset keeps the same passwords. `npm run demo:logins` puts them back if one was changed. The copy that evaluators start with Docker is separate: its one public password is in the README.

## Asha's walk-through (built screens only)
`npm run demo:women` also gives Asha what her screens need (`src/cli/demo-asha.ts`): name, skin places, Metformin doses, weight, blood pressure, two blood reports, three more papers in Documents, health history, a visit, the times and tablets of her ten latest migraines. It adds only what is missing. The intelligence service must be running for the reports to be read.

1. Today: her name, day of cycle, estimate; tap a mood.
2. Log a symptom: Show where on the body.
3. Medicines: mark this morning's Metformin.
4. Calendar, then Your cycles over time: lay Headache over her cycles.
5. Conditions, PCOS: Spots, Extra hair, Thinning hair; cycles; medicines; blood tests.
6. PCOS, Make my summary.
7. Conditions, Migraine: months with her period beneath, the head, then 18 December with what was around it. Then "One is starting now", the dim screen, and Undo within 8 seconds.
8. Insights: "Headaches come around your period", 13 of 14 periods. Tap Headaches and short nights to show two things side by side.
9. How does FEMME know?: the line for each period, 8 May without a headache, and "Could it be luck?". Say that it does not claim a cause.
10. Follow-ups: turn on "May FEMME point things out to you?".
11. Documents, from Today: six values are waiting from her December report. Tap Check them now, choose 3 December, say yes to one, then show LH/FSH Ratio, which had no unit printed. Say that nothing counts until she agrees.
12. Back in Documents: open the ultrasound report or the prescription photo with See the file.
13. Lab results, from Today: tap HbA1c. March was above the range on that report, September inside it. If "Fasting Blood Glucose" asks to be chosen, choose Fasting glucose and its two results join into a line. Lakshmi's TSH shows four results.
14. Timeline, from Today: the big moments of her history. Tap "8 test results", then "Choose a time or condition" and Migraine.
15. Insights, then "Find my patterns": answer "Yes, or now and then" and "No", tap Start looking. 20 of 29 headaches came with night sweats; tap a month for its dates. Say that the data is made up. To show it again, tap "Stop looking for patterns" first.
16. Insights, then "My daily rhythms": her late-night phone use is above her own usual this week. Tap a bar. Run `npm run demo:women` on the day, so the last days are there.

Once the six values are answered they stay answered. To show it again, remove `asha-december.pdf` in Documents and run `npm run demo:women`; results she kept stay in her records unless removed first.

## Priya's walk-through (pregnant)
The same command gives Priya what her screens need (`src/cli/demo-priya.ts`): the first day of her last period, from which her week and due date are worked out, name, diet, visits, tablets, blood pressure, meals, journal. The week moves on with the real date.

1. Today: the 3D baby and her week; drag the line to see other weeks.
2. Movements: tap to count. Then "See when to call now".
3. Good to eat now, vegetarian ideas.
4. Calendar: weeks instead of period estimates.
5. Medicines: the evening iron tablet. Blood pressure: her visits.
Contractions and Birth bag are not built yet and say so.

## Meera's walk-through (endometriosis)
The same command gives Meera what this screen needs (`src/cli/demo-meera.ts`): name, endometriosis, a pain tablet, pain days with places and answers, other symptoms.

1. Conditions, Endometriosis: the body, then In your period and Other days.
2. It hurts on other days too: tap a cycle to see its days.
3. What it stopped her doing, and what she said after a medicine. Say that FEMME does not claim the medicine works.
4. Private answers: only she sees them. Make my summary: they stay out unless she turns them on.
5. Conditions, PMDD: answer today's five questions, then Through your cycle. Turn on "Line up on the next period" and tap the cycle from 2 November. Say that FEMME does not call it a pattern.
6. Conditions, Adenomyosis: tap how heavy today is, then take it back. In Your periods, day by day, tap 4 October: one day was never answered, and FEMME says so. The pain is the same pain as in Endometriosis.

## Lakshmi's walk-through (perimenopause and thyroid)
The same command gives Lakshmi what this screen needs (`src/cli/demo-lakshmi.ts`): name, an underactive thyroid, her morning tablet with its doses, weight, how she felt, four thyroid reports. The intelligence service must be running for the reports to be read. The first run takes a minute or two: the application limits how fast doses can be added, and the script waits.

1. Conditions, Thyroid: her last TSH as the report printed it. Say that FEMME does not call it high or low.
2. Mark this morning's tablet and her energy. Undo works for 8 seconds.
3. Your last 12 months: each result beside the range on its own report, her tablets beneath, then the days she felt tired. Change TSH to Free T4.
4. Tap April: the result, the change of tablet and how she felt, in one list.
5. Good to know, biotin. Then Make my summary.
6. Conditions, Perimenopause or menopause: tap Hot flush now, say how strong, then Undo (the Undo is for the last tap only, so press it before choosing how strong). Your last 12 months: tap November. When hot flushes come: most were at night. Say that FEMME does not say which stage she is in.

Sign in before going on stage: an account allows about 10 sign-ins in 15 minutes.

## Run it
1. Start the intelligence service on port 8010 with the token from `.env.demo` (`FEMME_INTELLIGENCE_TOKEN`).
2. `npm run demo:start` (the API on port 4000). Every response carries `X-Femme-Demonstration: not-clinically-reviewed`; `GET /demo/status` (signed in) tells a screen to show a demonstration banner.
3. `npm run demo:check` at any time: every gate must say `ok`; it names the one that does not.

## What the loader approves, and who "reviewed" it
Three made-up staff accounts, named "Demo author / Demo reviewer 1 / Demo reviewer 2 (not a clinician)", with no password and no second factor (nobody can sign in as them). Through the real governance services they draft, submit and approve: ten relationships, six safety rules and their guidance texts, three parameter rules (fertility methods, cycle variability, pattern search), assessed evidence sources (each saying "demonstration assessment"), one help listing that is plainly not a real service, and the placeholder consent policies. The audit trail names them.

## What it does not do
No clinical content is real; the numbers of the three parameter rules are synthetic. Condition packs stay unapproved (the seven condition modules run in preview, labelled "not clinically reviewed"). Education pages are added in later waves. The demonstration woman of the proactive engine is loaded separately (`npm run demo:proactive`).
