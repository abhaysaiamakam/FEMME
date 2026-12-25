# W28: Perimenopause and menopause

Designed, built and wired 2026-12-25 on the owner's request, in one go with W27. **Waiting for review.** Nothing committed. No backend rule or migration changed. No milestone status changed.

Screens built: 28 of 65 (counted as in W13). It opens from Conditions.

## Built
- `components/Meno.jsx`, `app/meno.css`, `lib/meno.js` with tests; wired in `components/Today.jsx` and `Conditions.jsx`.
- One tap logs a hot flush with its time; how strong is asked after and can be skipped. Night sweats, sleep and mood are one tap each.
- Twelve months: one symptom at a time under the day each period began. Tapping a month lists what she logged in it.
- When hot flushes come, in four parts of the day. Entries without a time are counted apart.
- Days from one period to the next; vaginal and bladder symptoms in their own place; medicines, weight, good to know, help, and a doctor summary with the time of each flush.
- `components/space.jsx`, used by the condition screens: after a server error, Undo stays on offer.

## Rules kept (M10.9)
- It never says which stage she is in, and never says better, worse, more or fewer.
- Bleeding after menopause is said in the same static text for everyone; nothing is judged from her records.
- Vaginal and bladder symptoms stay out of the summary unless she adds them. The screen says they are still part of a symptom share.

## Found while testing, and fixed (approved by the owner 2026-12-25)
- An edit or delete could fail with a 500 when it landed in the same moment as the background findings calculation: PostgreSQL ended the deadlock (40P01) by cancelling one of the two.
- `src/database/retry-deadlock.ts`, used by `PrismaService` for every callback transaction that states no isolation level of its own: after a deadlock it runs again, at most three times in all. Any other error is passed on at once. Sign-in, the findings writer and exports state their own level and keep their own handling.
- All callback transactions were read for anything that a second run could double. One list of names in `personalisation.service.ts` is now emptied at the start of each run.
- `test/symptom-entries.e2e-spec.ts` makes a real deadlock. It answered 500 before the change and 200 after, with one audit record. `src/database/__tests__/retry-deadlock.spec.ts` covers the limits.

## Stays open
- Not for a real user until the safety rules exist (M10.9). Wording is not clinically reviewed.

## Checked
- Live as Lakshmi: flushes, strength, night sweats and Undo, a month, the private place, every sheet, the summary with and without the private ones. At 390, 320 and 1440 wide, day and night. Test entries were removed.
- Failed saves, no connection, the off state and a woman with nothing logged were checked with stand-in answers, not on a new account.
- Not checked: a real phone, the print window, a screen reader.

## Tests for W27 and W28 together
- `lib` tests: 239 passed. Type checks clean. Backend `src/cli` and `lifestyle-summary`: 64 passed. Server tests `demo-women` and `lifestyle-summary`: 16 passed. Phone and website builds succeed, made in a separate copy; the Android app file was rebuilt, not installed.
- Running `demo:women` again changes nothing.
