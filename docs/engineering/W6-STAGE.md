# W6: Calendar

Built 2026-12-25 on the owner's "Build Calendar", from the approved design row on the canvas. **Waiting for review.** Nothing committed. One database migration (a defect fix, below); no API change. No milestone status changed.

Screens built: 7 of 65 (screen 6). It opens from the Calendar tab on Today and the pregnancy view, and from "Add" beside "more period dates needed", which opens it ready for marking.

## Built
- `components/Calendar.jsx`, `app/calendar.css`, `lib/calendar.js` (pure) with `lib/calendar.test.js` (13 tests). It lies over Today; Quick log opens over it, set to the chosen day.
- Views: her stage's own (Cycle, Weeks, Bleeding, Hot flushes; perimenopause has Cycle and Flushes), Mood, Symptoms. Month and year for each.
- Records are read a calendar year at a time from `GET /health/calendar`; period days come from `/health/cycles`.
- **Period days**: marked on the calendar and saved with `POST`, `PATCH` and `DELETE /health/cycles`. An untouched period is never written; a changed one keeps its record and notes; one with no days left is removed, and the tray says so before saving. Repeated sends are not saved twice.
- After a change it looks for the new estimate for up to about 18 seconds and refreshes Today.

## Rules it follows
- An estimate is dashed or tinted, named "estimate" in words, and shown only when Today has a cycle card for her stage. An estimate that has passed is told, not drawn.
- With no estimate from her history, the first guess from what she told FEMME is drawn and called a guess.
- A period without an end covers its first day and the bleeding logged directly after it. Bleeding outside a period is a small drop, never a period.
- Counts are plain counts of her records. No cause is claimed and no clinical rule was added.

## Different from the design
- The symptom count covers the last 6 months (or the shown year), not "since October".
- Weeks run Sunday to Saturday.

## Defect found and fixed (owner: "Fix the bug", 2026-12-25)
- **A period that an estimate is linked to could not be deleted**: `DELETE /health/cycles/:id` answered 500. The foreign key clears `CyclePrediction.cycleRecordId`, and the guard `femme_cycle_prediction_projection_guard` refused every update of a projected prediction. Quick log's "Undo" after "Period started" uses the same delete.
- Fix: migration `20261225100000_prediction_link_cleared_on_delete` with its rollback script. The guard accepts only that one change: the link becomes null, nothing else differs, and the period is already gone. No data or schema change.
- Test in `reproductive-analysis.e2e-spec.ts`, seen failing with 500 before the fix: the delete works, the estimate is otherwise unchanged and goes stale, and every other change is still refused.
- Applied to `femme_test` and `femme_demo` only. The development database still needs it.
- Also fixed on Today: any bleeding was called her period, so late bleeding read "Day 20 of your period". Now only a recorded period, or bleeding in the first 10 days after a start with no end recorded, is; spotting is not.
- Checks: related e2e suites pass (31 files; five migration files failed until the rollback script existed, then passed when run again), related unit tests 227 passed. Not the whole backend suite.

## Checked
- `npm test` 45 passed; type check, website build and phone (static) build clean.
- Built-in browser, real API, demonstration accounts: cycle, new user, pregnancy, after birth, menopause; month, year, mood, symptoms; three past periods added and a real estimate appearing; a period lengthened and shortened; a day logged through Quick log; back button; arrow keys; no connection while saving; 320, 390 and 1440 wide; night colours on one screen.
- Not checked: a real phone, a screen reader, swiping by finger, perimenopause (no demonstration account), end-to-end tests.
- "See the day", "Prepare", "Add a visit", Insights and FEMME AI still say "coming soon".
