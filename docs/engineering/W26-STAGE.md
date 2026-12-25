# W26: PMDD

Designed, built and wired 2026-12-25 on the owner's request, in one go. **Waiting for review.** Nothing committed. No backend rule or migration changed. No milestone status changed.

Screens built: 26 of 65 (counted as in W13). It opens from Conditions.

## Built
- `components/Pmdd.jsx`, `app/pmdd.css`, `lib/pmdd.js` with tests; wired in `components/Today.jsx` and `Conditions.jsx`.
- Five questions a day in plain words, saved as she taps. Tapping an answer again takes it back; with nothing left, the day's entry is deleted. Earlier days can be filled in.
- Through her cycle: one question at a time, a bar for each day, her period beneath. A switch lines cycles up on the next recorded period.
- Tapping a cycle counts the days at each level and lists each day; tapping a day opens it.
- Symptoms, medicines, sleep and mood, what is private, a doctor summary, and one text to read.
- `backend/src/cli/demo-pmdd.ts` with a test, used by `demo-meera.ts`: the condition and 95 made-up days.

## Rules kept (M10.8, D1 to D8)
- No score, total, average, trend or pattern is named. A day without an answer is never counted as none. No period is estimated.
- The daily answers stay out of the doctor summary unless she turns them on there.
- The help notice is always shown and is the same whatever she answers. No question asks about self-harm.

## Stays open
- **No crisis path exists, so this must not reach a real user** (M10.8 acceptance record).
- Tele-MANAS 14416 and 112 are written in the app, as in W15. A real release should take them from verified, dated content.

## Checked
- Live as Meera: quick taps on all five questions, taking back, deleting the day, an earlier day, cycles, medicine linking and Undo, summary with and without daily answers, help. At 390, 320 and 1440 wide, day and night.
- Failed saves, a clash with another device, the off state and no periods were checked with stand-in answers, not on a new account.
- Not checked: a real phone, the print window, a screen reader, a pregnant account.

## Tests for W25 and W26 together
- `npm test`: 227 passed. Type check clean. Backend `src/cli` and `pmdd`: 66 passed. `demo-women` server test: 9 passed. Phone and website builds succeed; the Android app file was rebuilt, not installed.
- Running `demo:women` again changes nothing.
