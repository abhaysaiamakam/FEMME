# W22: PCOS

Designed and built 2026-12-25 on the owner's request. **Waiting for review.** Nothing committed. No backend change, no database migration. No milestone status changed.

Screens built: 22 of 65 (counted as in W13). It opens from Conditions, once the PCOS space is started.

## Built
- `components/Pcos.jsx`, `app/pcos.css`, `lib/pcos.js` with tests; wired in `components/Today.jsx`, `Conditions.jsx` and `Symptoms.jsx`.
- The 3D body shows where spots, extra hair or thinning hair were logged, with the number of days for each place.
- Each cycle is a line from one period to the next, with the days she logged skin or hair changes on it.
- "Same today" logs her last entry again in one tap, with Undo. "Something different" opens the body map on the same kind.
- Medicines she says are for PCOS, blood tests the PCOS list names, weight, sleep and mood, reading, and a summary for her doctor (3 months, 6 months, everything), which prints on the website.

## Backend used (all existing)
- `/health/modules/pcos` with `/summary`, `/report` and `/symptoms/:id/areas`; `/health/profile/me/modules/pcos`; `/health/{symptoms,cycles/history,medications,conditions,laboratory-results,measurements}`; `/content`.

## Rules it follows
- It counts days, not entries. No score, no cut-off, and nothing about what caused what. The page says so.
- A gap the history sets aside is shown as "Not counted". A pregnancy pauses the last cycle.
- The longest cycle asks whether a period is missing; it does not call the cycle abnormal.
- Results show the range printed on the report and no reading of them.
- Her PCOS record is always in the summary, even when she was told before the chosen time.

## Changed in earlier screens
- **Today crashed** when an irregular cycle gave a wide estimate (for example 9 January to 18 February on day 13): the lotus dropped today's petal. Fixed in `lib/day.js`, with a test.
- Conditions said "10 periods" for 5, because the backend counts starts and ends apart. It now says "your periods".
- Measurements can open on one kind; Weight here uses that.

## Changed after loading a full year of records (2026-12-25)
- The doctor summary listed every dose and every night (97 and 149 lines). It now shows each medicine once with its doses counted, and sleep, mood and activity by kind.
- Blood test values read "5.6 %" with the printed range untouched. Conditions no longer says "100 medicines".
- Found, not changed: the laboratory vocabulary does not know "Fasting Blood Glucose", so that result is kept but not shown under PCOS.

## Limits
- Adding a report is not built (screens 29 to 31), so blood tests stay empty until then.
- The phone app has no print button.
- When a place was saved in shortened words ("and 2 more"), only the wider area is known for the rest.
- Wording not clinically reviewed.

## Checked
- `npm test`: 185 passed. Type check clean. Phone and website builds succeed; the Android app file was rebuilt, not installed.
- Live on the new-user test account: each way in and back, logging and Undo, medicines and Undo, the summary, the space off and on. At 320, 390 and 1440 wide; night at 1440.
- With made-up answers in the browser only: space off, no connection, nothing logged, ten cycles, blood tests, a failed save (nothing left behind), a current pregnancy.
- The records made for the test were removed, and the space was turned off again.
- Not checked: the print window itself, a real phone, a screen reader.
