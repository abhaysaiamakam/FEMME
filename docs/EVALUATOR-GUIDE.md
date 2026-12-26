# See FEMME in 15 minutes

FEMME is one health companion for every stage of a woman's life: cycles, conditions such as PCOS, endometriosis and migraine, trying to conceive, pregnancy, after birth, and menopause. She keeps one health record, and every part of FEMME uses it.

Start it first ([README, "Try it"](../README.md#try-it)). When **FEMME is ready** appears, open http://localhost:3000, or http://localhost:3000/phone to see it at phone size.

Everything here is made up and stays on your computer. Please don't enter real health information.

<img src="images/opening.jpg" width="160" alt="The opening: a closed lotus and Press and hold"> <img src="images/setup.jpg" width="160" alt="The setup begins: Good to see you"> <img src="images/pregnant.jpg" width="160" alt="Today for a pregnant woman, with a 3D baby at 30 weeks"> <img src="images/patterns.jpg" width="160" alt="Find my patterns: headaches that came with night sweats"> <img src="images/rhythms.jpg" width="160" alt="My daily rhythms: late-night phone use beside her usual"> <img src="images/femme-ai.jpg" width="160" alt="FEMME AI: headaches found in her own records">

## 1. Begin as a new woman (5 minutes)

Sign in as `new1@example.com`, `new2@example.com` or `new3@example.com`. The password of every account in this copy is `Hello-FEMME-2026`.

1. Watch the opening. "Skip" is always there.
2. Choose **I already have an account** and sign in with the first email.
3. Answer the setup. Every question can be skipped. At **What may FEMME do?** everything is off: switch on what you want to see, such as the estimate of the next period.
4. You arrive on **Today**, shaped by your answers. Log a mood, a symptom or a period, and see it in the Calendar.

There are three accounts so that you can answer differently: say you are tracking your cycle in one, **pregnant** in the next (choose a due date) and in **menopause** in the third (offered when no date of birth is given, or one that makes her 30 or older). Today changes each time.

An account's setup can be done once. Run the start command again to get new ones; `docker compose logs ready` lists those that are unused.

To see the very first step too, choose **Create my account** with any made-up email and a password of 12 characters or more. It opens at once; nothing is sent.

## 2. See what a full year looks like (10 minutes)

A new account is empty, so FEMME has little to say yet. These five made-up women have months of records. The password is the same, `Hello-FEMME-2026`.

| Email | Who she is |
|---|---|
| `asha.menon@example.com` | PCOS and migraines |
| `meera.iyer@example.com` | Endometriosis, trying to conceive |
| `priya.nair@example.com` | Pregnant, about week 30 |
| `lakshmi.rao@example.com` | Perimenopause and thyroid |
| `kavya.pillai@example.com` | Six weeks after a birth |

To change person: tap the round letter at the top of Today, then sign out.

### Asha: PCOS and migraines. Start with her
1. **Insights:** headaches came around 13 of 14 periods. Tap **How does FEMME know?** for every period behind that number, and a comparison with luck.
2. **Insights, Find my patterns:** answer "Yes, or now and then" and "No", then Start looking. FEMME searches her days for things that keep coming together.
3. **Insights, My daily rhythms:** her late-night phone use this week, beside her own usual.
4. **Today, Documents:** FEMME has read her lab report. Nothing counts until she checks each value.
5. **Today, Lab results:** tap HbA1c for two reports on one line.
6. **Today, Timeline:** her whole history in one place, with where each thing came from.
7. **Today, Conditions, PCOS** and **Migraine**.
8. **FEMME AI:** ask "When do my headaches come?". Then type "I have had a headache since morning": it prepares an entry, asks how strong it was, and saves only when you say so.
9. **FEMME AI, the clock button:** her chats, what FEMME AI remembers, and which records it may read. Switch one off and ask again.
10. **The "A" at the top left:** *Doctor summary* makes a PDF from her records, and she leaves out what she likes. *Make FEMME yours* changes the buttons and the order of Today.
11. **The "A", Privacy and security:** each petal is one permission; switch one off and the flower changes. *Security* adds a second lock with an authenticator app. *Your data* makes a real file of everything she recorded.
12. **The "A", Reminders, Settings, Help and learn:** her day as a ring with every reminder on it; three sizes for the words; short articles chosen for her, each saying why.

FEMME AI has no LLM API key in this copy, so it shows her records instead of writing its own answers. [How it works](../README.md#femme-ai).

### The others
- **Priya, pregnant:** a 3D baby for each week, Week by week (a body that grows, and what she noticed), a kick counter, a contraction timer, a hospital bag and birth plan, a book of words and pictures, food for this week.
- **Meera, endometriosis, trying to conceive:** Conditions, Endometriosis: where it hurts, on a 3D body.
- **Lakshmi, perimenopause and thyroid:** Conditions, Thyroid: each result beside the range on its own report.
- **Kavya, six weeks after a birth:** Your recovery (bleeding day by day, mood), the feeding log with its two-sided timer, and her visits: questions before, what was said after.

## What to notice
- **It says how it knows.** Findings open to the days behind them, and say what they do not prove.
- **It says when it doesn't know.** Look for patterns as Meera ("Nothing stood out") or Lakshmi ("needs more cycles").
- **It never diagnoses**, and never tells her to change a medicine.
- **She decides.** Permissions are asked one by one and can be taken back, and what FEMME worked out can be deleted. Deleting an account waits 7 days.
- **It works without an AI service.** The findings are calculations on her own records.
- **Light or dark:** the welcome is always dark. Inside, FEMME starts light at every hour; the button at the top right changes it.

## Sentences FEMME AI understands
**To write something down.** FEMME AI shows a card with what it understood. Nothing is saved until she turns on "Yes, this is right" and presses Save. As Asha:

| Say | It becomes |
|---|---|
| I had a severe migraine yesterday at 9:30 am, pain 7/10 behind my head | a symptom |
| I have had a headache since morning | a symptom; it first asks how strong |
| I have cramps today, pain 6 out of 10 | a symptom |
| My period started on 19 December, heavy flow | a period |
| I slept 6 hours last night | sleep |
| I drank 500 ml of water today | water |
| I feel happy today / I am very stressed today | a mood, a stress level |
| I took Paracetamol at 8:30 am today | a dose; the medicine must be on her list |
| I weigh 68 kg today / My blood pressure is 118 over 76 today | a measurement |
| I had rice and dal for lunch today | food |
| I walked for 30 minutes today | activity |
| My mother has diabetes | family history |
| Remind me every day at 8 pm to log my mood | a reminder |
| Set quiet hours from 10 pm to 7 am | a setting |

**To ask.** When do my headaches come? Summarise my PCOS history. What changes have I recorded over the last three months? When is my next period? What medicines do I take? Explain my last blood test. How have I been sleeping? What should I discuss with my gynaecologist? As Priya: How many weeks pregnant am I? What is left in my hospital bag?

Without an LLM key it answers with her own records and their dates. General questions ("What is PCOS?") and other languages need the key.

## Papers to upload
Made-up lab reports, photos, a prescription, a scan and a discharge summary are in [docs/sample-reports](sample-reports/README.md), with what FEMME should do with each.

## Not there yet
- 55 of 65 planned screens are built. Not built yet, among others: sharing with a doctor by code, finding doctors, communities, and the baby’s own record.
- This copy sends no email, so changing a password and locking an account are left out here. Everything else on Security works.
- FEMME AI writes its own answers only with an LLM API key, which this copy does not include. Speaking to it needs a speech model, also not included ([how to add it](PHONE-APP.md#speaking-to-femme-ai)).
- Google sign-in needs a key of your own.
- The health content is not clinically reviewed.

## If something goes wrong
- **It stops while building:** check that Docker Desktop is running and has about 6 GB of free disk, then run the start command again.
- **"Too many attempts" when signing in:** wait 15 minutes, or use another account.
- **Start over:** `docker compose down -v`, then the start command.
