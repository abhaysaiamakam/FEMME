# W16: Sleep, water, food and activity ("Everyday")

Designed and built 2026-12-25 on the owner's "Build it". **Waiting for review.** Nothing committed. No backend change, no database migration. No milestone status changed.

Screens built: 16 of 65 (counted as in W13). It opens from "Sleep, water, food and activity" on Today, in the Calendar and on the day page, and from "Activity" in Log.

## Built
- `components/Everyday.jsx`, `app/everyday.css`, `lib/everyday.js`, with tests in `lib/everyday.test.js`.
- One day: a strip of sky from 9 pm the night before to midnight with her sleep, drinks, meals and activity where they happened; sleep (one or several), drinks (one tap for a glass of water), food (a plate that fills with the food groups she chose), activity. Everything can be changed or removed, on any earlier day too.
- Look back: seven days of sleep, drinks, food groups or activity, any earlier week, and one picked day in words.

## Backend used (all existing)
- `/health/sleep`, `/health/hydration`, `/health/food`, `/health/activities` (and `/quick`); `/health/behaviour/steps` and `/steps/add` for steps her phone counted.

## Rules it follows
- No calories, targets, scores or judgement. An empty day is never called missed. The only average is her own logged sleep time, from three days or more.
- A time is saved only when it is on screen or it is "now". On an earlier day, or for a repeated activity, only the day is saved, and nothing without a time is drawn on the strip.
- Sleep belongs to the day she woke up. A sleep that overlaps another, or ends in the future, is refused with the reason.
- Her own words (chai, evening walk) are kept when something else on the record changes.
- A failed save keeps what she typed and can be tried again without saving twice.

## Different from the design
- Sleep, meals and activities can be removed, after a second tap. The design had this only for drinks.
- Exact times can be typed as well as slid. Drinks, meals and activities have an optional time.
- Several sleeps show as a list, each with its own "how did you sleep".

## Checked
- Frontend: `npm test` passed (127); type check, website build and phone (static) build clean. The backend was not changed, so its tests were not run again.
- Built-in browser, real API, new-user test account: every action above, a failed save, back button and Escape, each way in, and 23 days of records across several pages. Everything created was removed.
- After-birth test account: opened and read only.
- 320, 390 and 1440 wide, and night colours.
- Phone steps: only with a pretend answer, including a refused one. Not checked with real counted steps, or with a successful add.
- Not checked: a real phone, its time picker, a screen reader.
