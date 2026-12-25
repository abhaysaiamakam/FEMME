# W32: Timeline

Designed, built and wired 2026-12-25 on the owner's request, in one go with W31. **Waiting for review.** No backend rule or migration changed. No milestone status changed.

It opens from Today ("Timeline").

## Built
- `components/Timeline.jsx`, `lib/timeline.js` with tests, `app/timeline.css`.
- One line, newest first, by month. It starts with the big moments (conditions, medicines, reports, results, visits, periods). "Everything" and five other views are one tap away.
- Many small things on one day become one line, such as "7 glasses of water" or "8 test results". Opening it shows each one.
- Dates only partly known say so. Things still to come are apart. Things without a date are at the end.
- Search by condition, symptom or time. FEMME's estimates are off unless she asks, and are marked.
- One moment: when, where it came from, what it said before a change, copies put aside, the whole day, and the screen where it can be changed.
- Older entries are read as she scrolls.

## Rules kept
- It is a view of her records. Nothing is stored or changed here.

## Checked
- Live as Asha (about 2,190 entries) and Lakshmi: every view except Medicines and Sleep, food and mood was opened; condition, symptom and time search, wrong dates, estimates, earlier versions, day details, results, tabs, Back. The empty page and failures with stand-in answers. At 320, 390 and 1440 wide, day and night.
- Not checked: a new account live, the phone app, a screen reader.

## Tests for W31 and W32 together
- `lib` tests: 267 passed. Type check clean. Website build succeeds. No backend code changed, so its tests were not run again.
