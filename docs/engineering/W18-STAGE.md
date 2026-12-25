# W18: Medicines

Designed and built 2026-12-25 on the owner's "Build it". **Waiting for review.** Nothing committed. No backend change, no database migration. No milestone status changed.

Screens built: 18 of 65 (counted as in W13). It opens from "Medicines" on Today, "All my medicines" in Log, and "Look at my list" on a follow-up about her medicine list.

## Built
- `components/Meds.jsx`, `app/meds.css`, `lib/meds.js`, with tests in `lib/meds.test.js`.
- A pill box for one day: morning, afternoon, evening and night. Each medicine is drawn as what it is (tablet, drops and so on). Up to 30 days back.
- "I took it", "Skip", "Took all of these", each with Undo.
- "When you need it", her full list, and "Not taking now".
- Adding and changing: name, strength, form, then every day, some days, every few days or when needed.

## Backend used (all existing)
- `/health/medications`, its `/schedules` and its `/doses`. Log and this screen use the same records.

## Rules it follows
- FEMME never tells her to start, stop or change a medicine. No score, no streak. A dose she did not mark is "not marked", never "missed".
- Changing times never rewrites earlier days: the old times end and new ones begin. If she already marked a dose today, the new times begin tomorrow, and she is told so.
- Stopping a medicine keeps everything she marked. Its times end that moment.
- A dose to come cannot be skipped. Taken early, it is saved at the time she tapped.
- A dose marked over an hour late is saved at its planned time, so no exact time is claimed.
- If the name saves but the times do not, she is told which, and trying again does not add it twice.
- Urgent guidance the backend returns for a new medicine is shown at once.

## Limits
- No reminders on this screen yet (screen 19). Phone push notifications do not exist.
- No check for interactions between medicines, or for pregnancy: there is no clinician-approved rule for either.
- "Every few days" starts counting again from the day she takes a medicine up again.
- The wording is not clinically reviewed.

## Also fixed
- Log no longer lists a medicine as "when needed" on days after an old plan ended.

## Checked
- Frontend: `npm test` passed (150); type check, website build and phone (static) build clean. The backend was not changed, so its tests were not run again.
- Built-in browser, real API, new-user test account: each kind of plan, mark, skip, unmark, take all, undo, an early dose, as needed, a double tap, changing name and times, stopping, undoing that, taking again, failed save and retry, a clash with a change made elsewhere, back button and Escape, ways in from Today and Log. Everything created was removed.
- Asha's account and the pregnancy account: opened. 320, 390 and 1440 wide, and night colours.
- During testing a refused sign-in left the browser on the pregnancy account, and one test medicine was added there. It was deleted by its exact id; the list is empty again, as before. The audit log keeps the entries.
- W17's screen was also opened on the pregnancy account.
- Not checked: marking doses on an earlier day in the browser, the follow-up button, the urgent guidance sheet, after-birth and menopause accounts, a real phone, a screen reader.
