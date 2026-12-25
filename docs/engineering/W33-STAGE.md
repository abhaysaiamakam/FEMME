# W33: Insights and How FEMME knows (screens 33 and 34)

Designed and built 2026-12-25 on the owner's request ("Build both"). **Waiting for review.** Nothing committed. No backend change, no database migration. No milestone status changed.

Screens built: 24 of 65 (counted as in W13; screen 10 is designed but not wired). It opens from the Insights tab, which now works on every screen that has the bar.

## Built
- `components/Insights.jsx`, `app/insights.css`, `lib/insights.js` with 10 tests; wired in `components/Today.jsx`, `Calendar.jsx`, `Cycles.jsx`, `Day.jsx`, `QuickLog.jsx` and the tab bar of the other screens.
- **Insights:** the strongest finding first, with a picture of the days around the period; then "What goes with what", threads between two things she logged. A thick thread keeps coming back, a thin one is only side by side, a dotted one is too early.
- **How FEMME knows:** one line per period with its headaches, a comparison with luck, what was used, what it does not tell her. A line opens that period, and from there the calendar on that day.
- Other states: permission not given, fewer than 6 cycles, too few ordinary days, nothing logged, no clear pattern, and waiting during pregnancy and after birth.
- When a record changes, a banner says so and FEMME counts again by itself.

## Backend used (all existing)
- `/health/findings` with its evidence and recount, `/consent/centre` and `/consent/grant`, `/health/{cycles/history,symptoms,laboratory-results,sleep,hydration,check-ins,activities,medications}`.

## Rules it follows
- "Keeps coming back" only when the server says the pattern is stated and above what luck would give. Only headaches around the period can reach that today.
- Pairs are drawn side by side with no conclusion either way. Nothing says one thing causes another.
- A picture is drawn only if it adds up to the server's own count.
- A month in which nothing of a kind was written down is named, so a 0 is not read as "none".
- The journal is never read. Permission can be read in full before she says yes.

## Different from the design
- With no pattern the heading is "No clear pattern around your period so far", because only headaches are tested.
- Threads were added for low energy, hot flushes, poor sleep and irritability. Tiredness is given for a usual month.
- Medicine counts say "Days with a dose written down".

## Limits
- "Prepare for my visit" says it is not built yet.
- Lines on the demonstration accounts come from made-up records.
- The method and the wording are not clinically reviewed.

## Checked
- `npm test`: 195 passed. Type check clean. Phone and website builds succeed; the Android app file was rebuilt, not installed.
- Live as Asha: every thread, both screens, the ways in and back, "Count again". 13 of 14 periods, the one without a headache is 8 May 2026.
- Live as Meera, Lakshmi, Priya and Kavya, and on test accounts for permission (taken away, given again), 5 of 6 cycles, a changed record, and nothing logged.
- Asha at 320, 390 and 1440 wide; night at 390 (night colours switched on by hand).
- Left behind on one test account: the lifestyle permission is now on. The test headache on another was deleted.
- Not checked live: too few ordinary days (tests only), a lost connection, a real phone, a screen reader.

## Priya's account (2026-12-25)
- The owner found that Priya did not look pregnant. Her record had no dating basis, so her week could not be worked out and the pregnancy home never opened. The earlier check of her Insights had missed it.
- `src/cli/demo-priya.ts` adds what is missing through the application's own routes, and `demo:women` runs it, so a reset keeps it. Visit titles now fit their weeks.
- The Journal button under the baby opens the journal; it said "not built yet".
- Checked live: her home, calendar, log, medicines, measurements, history and Insights. `test/demo-women.e2e-spec.ts`: 9 passed with the calculation service on 8011. The spec does not cover `demo-priya.ts` itself; running the loader again added nothing.
