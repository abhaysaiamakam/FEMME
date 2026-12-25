# W40 to W42: Pregnancy home, week and body changes, kick counter

Designed, built and wired 2026-12-26 on the owner's request, in one go. **Waiting for review.** No milestone, requirement or rule status changed. No backend route, rule or migration changed: these screens use what was already there.

## Built
- **40 Pregnancy home** (`components/Pregnancy.jsx`, `Today.jsx`): was built earlier. Now it opens the two screens below, says "Counting" while a count is running, and a pregnant woman without a due date is asked for it on Today.
- **41 Week by week** (`components/Weeks.jsx`, `lib/weeks.js` with tests, `app/weeks.css`): weeks 5 to 40 on a slider, with a body that grows. She taps where something changed and writes it in her own words; she can change, delete and undo. Below: the weekly reading, when to call, and her dates (see where the week comes from, add or delete a date). She can also say that the pregnancy has ended.
- **42 Kick counter** (`components/Kicks.jsx`, `lib/kicks.js` with tests): "Moving less than usual, or not at all?" comes first and says who to call instead of counting. The ring is one hour, with a dot for each movement. A count goes on when she leaves the screen and comes back. Earlier counts can be opened, deleted and undone. Quick log opens the same counter.

## Safety choices
- FEMME never says that a count is normal, low or high, and sets no number to reach.
- Saying she is worried always shows the call guidance and 112, and can be written down without a count.
- After an ended pregnancy, Today stops showing weeks and a baby. What she wrote is kept.
- The reading is demonstration wording from the NHS and the WHO, **not clinically reviewed**.

## Sample data
Priya has six notes in different weeks, and her counts are now in the evening instead of half past one at night (`demo-priya.ts`, `demo-women.ts`).

## GitHub checks
The end-to-end job now installs `ffmpeg`. The voice tests need it and the GitHub machine did not have it. No test was changed.
