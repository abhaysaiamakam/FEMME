# W23: Endometriosis

Designed and built 2026-12-25 on the owner's request. **Waiting for review.** Nothing committed. No backend rule or database migration changed. No milestone status changed.

Screens built: 23 of 65 (counted as in W13). It opens from Conditions, once the endometriosis space is started.

## Built
- `components/Endo.jsx`, `app/endo.css`, `lib/endo.js` with tests; wired in `components/Today.jsx` and `Conditions.jsx`. `lib/pcos.js` now makes both doctor summaries.
- The 3D body shows where pain was logged: all pain, in her period, or on other days.
- Each cycle is a line with her pain days on it; a taller bar is stronger pain.
- What pain stopped her doing, one dot a day. Days without an answer can be answered.
- What she said after a medicine, other symptoms, private answers, and a summary for her doctor (3 months, 6 months, everything).
- "Same today" logs the last pain again, with Undo. "Something different" opens the body map. In pregnancy or after birth only the body map is offered.
- `backend/src/cli/demo-meera.ts`: sample records for Meera, run by `npm run demo:women`; adds only what is missing.

## Different from the approved design
- The design counted how often a medicine helped ("15 of 18 times"). The built screen lists each answer with its date and never totals them, because rule CND-END-011 says a reply is never presented as proof that a medicine works.
- Private answers (sex, bowels, urine) are left out of the summary unless she turns them on. The backend's own report does include them; the screen removes them.

## Found while testing, and fixed
- **A new account that closed FEMME before finishing the questions was signed out on return** and shown the welcome flower. It now comes back to "Good to see you", still signed in (`Stage.tsx`, `LiveFlow.jsx`, `lib/api.ts`). Answers not yet saved are asked again.
- **The calendar opened underneath** when started from Endometriosis or PCOS, so "Add my periods" seemed to do nothing. One layer number in `calendar.css`.
- Undo after answering "what did it stop you doing" failed on a day that had no details before.
- The hint on the body map lay over the arm and could not be read at night. It now has its own line.
- The summary kept a capital letter in the middle of a line.

## Checked
- `npm test`: 201 passed. Type check clean. Backend `src/cli`: 50 passed. `demo-women` server test: 9 passed. Phone and website builds succeed; the Android app file was rebuilt, not installed.
- Live as Meera: every filter, logging, answers, medicine replies, Undo for each, cycle details, private answers, the summary with and without private answers.
- Live as a brand-new account: the setup questions, choosing endometriosis, starting the space, first pain on the body, the answer, the summary, first period, pain moving to "in your period". Registration and the email link were done by script, not by typing in the form.
- Live on a pregnant test account; its test condition was removed afterwards.
- At 390, 320 and 1440 wide, day and night.
- Not checked: a real phone, the print window, a screen reader.

## Left behind
- One extra test answer on Meera's 30 November pain ("some things"), from the Undo that failed. It is sample data.
- The new test account "Ananya", with one pain and one period.
- Asha has a period starting 25 December, entered by form at 17:45 that day, 8 days after the last one. Not from this test and not touched; it makes an 8-day cycle in the demonstration.

## Limits
- Wording not clinically reviewed.
