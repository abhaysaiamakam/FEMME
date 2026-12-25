# W17: Measurements and blood pressure

Designed and built 2026-12-25 on the owner's "Build it". **Waiting for review.** Nothing committed. No backend change, no database migration. No milestone status changed.

Screens built: 17 of 65 (counted as in W13). It opens from "Blood pressure, weight and more" on Today, from the "log a measurement" shortcut, and from "Blood pressure" and "Weight" in Log, which open with a new reading ready to fill in.

## Built
- `components/Measures.jsx`, `app/measures.css`, `lib/measures.js`, with tests in `lib/measures.test.js`.
- Blood pressure first: her newest reading, a chart where each bar runs from the top number to the bottom number, and earlier and later arrows. Then weight, blood glucose, temperature, pulse and height.
- Each kind over a month, 3 months or a year, with every reading listed. Any reading can be changed or removed.
- Adding: a panel like a home monitor for blood pressure, with an optional pulse and arm. The others have plus and minus, a unit, and for glucose before food, after food or before bed.

## Backend used (all existing)
- `/health/measurements` and `/health/measurements/blood-pressure`. The arm is kept in `metadata.arm`, the meal in `metadata.context`.

## Rules it follows
- FEMME never says a number is high or low. No range, target, BMI or warning colour.
- A number no reading could have (368 for a temperature) is asked about once: "Is 368 right?" Saving again accepts it. Only a top number that is not above the bottom one, or a number over 400 for blood pressure, is refused.
- Each reading stays in the unit she logged. The chart uses the unit of her newest one and says so when it had to convert.
- Her last number is a faint hint, never filled in, so an old number is not saved again by accident.
- Glucose has no line through it, because before and after food do not belong on one line.
- If the pulse fails to save after the blood pressure did, she is told which one is saved.

## Limits
- No clinician-approved rule for a very high blood pressure exists, so nothing on this screen warns about one. Help is always at the top.
- Measurements of the type "other" are stored but not shown here.
- A reading with no exact day is in the list, not on the chart.

## Also fixed
- With Mood, Everyday or Measurements open, Log no longer offers choices that would have opened hidden underneath them.
- W15 and W16: after a save, keyboard focus goes back to the button that opened the sheet.

## Checked
- Frontend: `npm test` passed (138); type check, website build and phone (static) build clean. The backend was not changed, so its tests were not run again.
- Built-in browser, real API, new-user test account: adding (all but blood glucose), changing, removing, units, future and swapped numbers, failed save and retry, a pulse that failed on its own, a clash with a change made elsewhere, 156 blood pressure readings over several pages, back button and Escape, each way in. Everything created was removed.
- 320, 390 and 1440 wide, and night colours.
- Not checked: the pregnancy, after-birth and menopause accounts on this screen (the link is the same code for all of them), the W15 focus fix in the browser, a real phone, a screen reader.
