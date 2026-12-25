# W24: Migraine

Designed, built and wired 2026-12-25 on the owner's request, in one go. **Waiting for review.** Nothing committed. No backend rule or database migration changed. No milestone status changed.

Screens built: 24 of 65 (counted as in W13). It opens from Conditions, or from Today while a migraine is going on.

## Built
- `components/Migraine.jsx`, `app/migraine.css`, `lib/migraine.js` with tests; wired in `components/Today.jsx` and `Conditions.jsx`.
- "One is starting now": one tap keeps the time, with Undo. A dim, quiet screen stays up while it lasts, with three large buttons: it is over, I took something, how it feels.
- Today shows "Migraine since …" while one is going on (exact start, no end, under 72 hours). After that she is asked when it stopped.
- "It already happened" opens the head on the body map, with "add it to my migraines" already chosen and the time not set to now.
- Month by month: a bar for each migraine day, taller when stronger, with her period as a line beneath. The 3D head shows where.
- Each migraine: times, how it felt, what she thinks played a part, weather, medicines and replies, and her own sleep, stress, drinks, meals and period from around that day.
- Headaches she never marked can be gone through; only she says which were migraines.
- A summary for her doctor (3 months, 6 months, everything), and help with warning signs.
- `backend/src/cli/demo-asha.ts`: the migraine condition, a tablet for when needed, and her ten latest migraines filled in. Adds only what is missing.

## Rules kept (M10.3, D1 to D13)
- Triggers are "your guesses, not causes". What was around a migraine is shown beside it, never counted against it.
- Medicine replies are listed with dates, never totalled. There is no warning about taking painkillers too often, because no such rule is approved.
- The period link is left to Insights. The warning signs are fixed text from the draft pack and are not clinically reviewed.

## Found while testing, and fixed
- `demo:women` started the app without the server's own input checks, so `limit=10` stayed text and the request failed with a 500. It now uses `configureApp`, as the real server does. The application had no fault.
- The doctor summary listed a symptom with an end twice and counted it twice. Fixed in `lib/pcos.js`, so the PCOS and Endometriosis summaries gain it too.

## Checked
- `npm test`: 212 passed. Type check clean. Backend `src/cli`: 50 passed. `demo-women` server test: 9 passed. Phone and website builds succeed; the Android app file was rebuilt, not installed.
- Live as Asha: times (and a wrong time refused), unmark and Undo, start, medicine, end, delete, a past migraine from the head map, months, summary, help, back button. Her records were put back as they were.
- Live on the test account "Ananya", before the owner asked for no more new-account tests: adding the condition, opening the space, a whole attack, a medicine and a reply.
- At 390, 320 and 1440 wide; day at 390 and night at all three.
- Not checked: a real phone, the print window, a screen reader, a pregnant account, the button on Today in pregnancy, going through unmarked headaches, "When did it stop?" for an old one, and turning the space on from its own page.

## Design boards
Seven boards were added to the canvas after the build, taken from the finished screen. They are pictures of it: they scroll, but the buttons do nothing.

## Left behind
- "Ananya" has a migraine condition, one two-minute migraine, a tablet, one night and one drink. All made up.

## Limits
- Light, sound and sickness are yes or not said; there is no "no".
- A migraine written with only a day has no length until she adds the times.
- More than 500 migraines are not all read.
