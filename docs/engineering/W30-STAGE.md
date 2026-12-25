# W30: Check extracted values

Designed, built and wired 2026-12-25 on the owner's request, in one go with W29. **Waiting for review.** Nothing committed. No backend rule or migration changed. No milestone status changed.

It opens from Documents.

## Built
- `components/CheckValues.jsx`, with styles and rules shared with W29.
- First the day the sample was taken. A date that can be read two ways is offered both ways; FEMME does not choose.
- Then one value at a time under the line as printed: "Yes, it matches", "Fix it" or "Not a result". She can jump between them and leave at any time.
- A value with something missing says so ("no unit was printed"). No accuracy figure is shown.
- At the end: what she kept, fixed and left out. She can change the date, edit a result or remove it.
- On a wide screen the paper stays beside the value.

## Rules kept
- Only her yes makes a value a result. There is no "yes to all".
- The report's own range and mark are shown as printed. FEMME never says what a value means.
- An answer is final on the server, so there is no Undo; a kept result can still be edited or removed.

## Checked
- Live as Asha: both date readings, "I don't know" and adding the date later, yes, fix, leave out, jumping, editing, removing, changing the date for all results. At 390, 320 and 1440 wide, day and night.
- Not checked: a real phone, a screen reader, a new account. Checking values was not run in the emulator.

## Tests for W29 and W30 together
- `lib` tests: 251 passed. Type checks clean. Website and phone builds succeed, made in a separate copy; the Android app file was rebuilt.
- Backend unit tests: 3652 passed, 1 skipped, 1 timed out while other builds ran (`proactive-cohort.spec.ts`; run again alone, its 11 pass).
- Full server run: 3169 passed, 2 failed, 1 skipped. The 2 are the public address list described in W29. Demo and document server tests, run again at the end: 65 passed.
