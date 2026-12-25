# W36: My daily rhythms

Designed, built and wired 2026-12-25 on the owner's request, in one go with W35. **Waiting for review.** No backend rule or migration changed. No milestone status changed.

It opens from Insights ("Look further").

## Built
- `components/Rhythms.jsx`, `lib/rhythms.js` with tests, `lib/phone.js`, `app/rhythms.css`.
- Five weeks of days for one thing, the last seven strong, with her own usual as a line. The one that differs most from her usual comes first. Touching the picture or the arrows gives a day's number. A day without a number is a gap, not a zero.
- Her other phone numbers, time by kind of app, and how many days she wrote down sleep, movement, drinks, food and mood, beside the 30 days before.
- A switch for each thing, turning it all off (this also takes the permission back), and deleting the days already kept.
- Its own words before permission, before any day has come, while her usual is being learned, on the website, and on a phone too old for it.

## The phone app
- `PhoneDaysPlugin.java` and `PhoneDayCounter.java`: Android's own record of use becomes one number a day for late-night use, screen time, pickups and kind of app. App names are used on the phone only to find the kind, and never leave it.
- Android needs her to allow this on its own settings page, which FEMME opens. The new manifest permission does nothing until then.
- Only finished, wholly covered days of things she switched on are sent, when the app opens. A website can't read any of this.
- For a public release, the app store will ask why this permission is needed.

## Rules kept
- Phone use is never turned into a statement about health or mood. The comparing is the server's.

## Sample data
- `backend/src/cli/demo-patterns.ts` gives Asha 40 made-up phone days with later nights in the last week, and adds the newest days each time `npm run demo:women` runs.

## Checked
- Website, live as Asha and Lakshmi: choosing days, one switch off, all off, on again, the delete question, failure and Try again. At 320, 390 and 1440 wide, day and night: nothing overflows, no button is too small.
- Android emulator: refused without permission, opened Android's page for FEMME, and carried on after it was allowed.
- The day counting has 3 tests in `PhoneDayCounterTest.java`. JUnit is not on this computer, so they were run with a small stand-in for it.
- Not checked: numbers from a real phone (the emulator had no whole day of use), pressing "Delete them all" on the screen, a new account live, a screen reader.

## Tests for W35 and W36 together
- `lib` tests: 282 passed. Backend demonstration-data tests: 61 passed. Both type checks clean. Website and Android app build. The backend's other tests were not run again, as only the sample data changed.
