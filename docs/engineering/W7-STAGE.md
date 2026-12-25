# W7: Day details

Built 2026-12-25 on the owner's "Build Day details", from the design row on the canvas. **Waiting for review.** Nothing committed. No backend, API or database change. No milestone status changed.

Screens built: 8 of 65 (screen 7). It opens from "See the day" on the Calendar and lies over it.

## Built
- `components/Day.jsx`, `app/day.css`, `lib/daybook.js` (pure) with `lib/daybook.test.js` (11 tests). Small changes in `Calendar.jsx` and `Today.jsx` to open it, and to open Quick log at one part for a chosen day.
- One day is read from `GET /health/timeline`, then the whole record is read for symptoms, sleep, check-ins, journal and activities. Feeds and baby movements are private logs that are not on the timeline, so they are read from their own addresses.
- Her mood face, her own words, a strip of sky from 9 pm the evening before to midnight, every record by part of the day, and the same day of earlier cycles (or the three days before).
- An entry shows its time, details, where it came from and its earlier versions (`GET /health/records/:type/:id/revisions`). Symptom strength is changed in place; mood, sleep, water, medicine, bleeding and feeds are changed in Quick log; period dates on the Calendar.
- "Write about it" saves to her private journal (`/health/journal`).
- A day to come shows her visit and what `GET /health/appointments/:id/preparation` returns.

## Rules it follows
- A night belongs to the day she woke up. A record without a time is listed under "Through the day", never given one.
- Plans, reviews and the moment a condition or medicine was typed in are not shown as things that happened that day.
- Remove waits 5 seconds, so Undo keeps the very same record and its history. Leaving the screen, the day or the app finishes the removal; a failed removal is told and the record returns.
- The approved safety rules run when a symptom's strength changes, and their own words are shown.
- Days are shown side by side only. No cause is claimed and no clinical rule was added.

## Different from the design
- The first version of an entry is told with every later change ("It said “mild” until you changed it today at 1:05 pm").
- Marks of the same kind within 45 minutes share one mark on the strip; a very full time of day moves marks slightly along. The list holds the exact times.
- "The same day" is hidden when none of those days has anything logged.
- "Prepare for this visit", "Add a visit" and opening a past visit say they are not built yet (screens 48 and 49).

## Not covered
- Contractions, and private daily PMDD entries, are not shown. Measurements, laboratory results, documents and medicines themselves can be read here but not changed; their own screens come later.
- Food, activity and sleep notes: food and activity can be removed here, not edited.
- Not checked: a real phone, a finger swipe, a screen reader, a day with a laboratory result or document, and the safety message after a strength change (the demonstration accounts gave no match).

## Found
- **The ready-made demonstration accounts had no saved time zone**, so the Calendar placed entries by UTC while Day details uses the device's time. On the owner's word (2026-12-25), Asia/Kolkata was saved on the six that lacked it, in the demonstration database only, through `PATCH /health/profile/me/preferences`; each Calendar reply now says Asia/Kolkata. `npm run demo:reset` rebuilds that database, so it would have to be saved again.
- Not fixed: with nothing saved, the preferences address answers Asia/Kolkata as the default while the Calendar uses UTC. Women who finish onboarding have a saved zone.

## Checked
- `npm test` 56 passed; type check, website build and phone (static) build clean.
- Built-in browser, real API, demonstration accounts: cycle, new user, pregnancy, after birth, menopause; log from the day, change a strength, earlier versions, remove, undo, remove and leave at once, write, change and remove words, no connection while saving and removing, back button, period dates from the day, a visit to come; 320, 390 and 1440 wide; night colours on one screen.
