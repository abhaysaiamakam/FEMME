# W11: Your cycles (history and trends)

Built 2026-12-25 on the owner's "Build it", from the design row on the canvas. **Waiting for review.** Nothing committed. No backend, API or database change. No milestone status changed. (There is no W10 record: the year wrap, screen 10, is designed but not wired.)

Screens built: 11 of 65 (this is screen 11; the count includes Pregnancy home, screen 40, and not the unwired year wrap). "Your cycles over time" on the Calendar opens it, and it lies over the Calendar.

## Built
- `components/Cycles.jsx`, `app/cycles.css` (it shares the Follow-ups styles), `lib/cycles.js` (pure) with `lib/cycles.test.js` (8 tests).
- One strand for each period, newest first (`/health/cycles/history`), her range from the last six (`/health/cycles/summary`), what changed (`/health/cycles/trends`) and what repeats (`/health/cycles/patterns`, asked for once with `/patterns/refresh` when none is there).
- Any symptom she logged, spotting or a low mood, laid over every cycle, read from `/health/calendar`.
- One cycle: length, period, how it compares, what was logged; then to that day on the Calendar, or to marking period days around it. "Add the missing period" opens the Calendar in the middle of the gap.

## Rules it follows
- "Usually" is said only when the approved variability rule looked and found little difference. Otherwise the numbers are stated as they are ("Your last 5 cycles were 29 to 30 days").
- A change is named only when the server's own test found one. With fewer than six it says it is too early.
- A gap is called a possibly missing period only when the server set it aside.
- Looking for what repeats needs her `CYCLE_INSIGHTS` permission. This screen asks in plain words, with the full text and "Not now".
- During pregnancy, and after a birth until a period is logged, nothing is counted and older cycles are kept as they were.
- If the calculation service is away, her periods still show with plain day counts, and the screen says changes can't be worked out.

## Different from the design
- "Show my doctor" and "Prepare for a visit" say they are not built yet.
- A cycle longer than 120 days is cut at the edge; its number is still right.

## Checked
- `npm test` 78 passed; type check, website build and phone (static) build clean.
- Built-in browser, real API, demonstration accounts. Cycle: real records. New user with sample periods: cycles that vary, steady cycles with a missing period, older years, a symptom laid over, permission given and patterns worked out, every sheet, the three ways back to the Calendar, Log on top, failures, back button, Escape. After birth, pregnancy and menopause: no periods recorded, so only the empty words.
- 320, 390 and 1440 wide, and night colours.
- A crash found while testing (opening an explanation) was fixed and every explanation opened again.
- Sample periods and symptoms were removed and the permission withdrawn.
- Not checked live: older cycles kept during a pregnancy or after a birth, a clear trend, a repeating pattern that is present, and the service being away (tests cover the words). Also a real phone and a screen reader.
