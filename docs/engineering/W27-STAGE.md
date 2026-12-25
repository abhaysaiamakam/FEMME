# W27: Adenomyosis

Designed, built and wired 2026-12-25 on the owner's request, in one go with W28. **Waiting for review.** Nothing committed. No backend rule or migration changed. No milestone status changed.

Screens built: 27 of 65 (counted as in W13). It opens from Conditions.

## Built
- `components/Adeno.jsx`, `app/adeno.css`, `lib/adeno.js` with tests; wired in `components/Today.jsx` and `Conditions.jsx`.
- One day at a time: how heavy (spotting, light, medium, heavy) with one tap, pain on the body map, what it stopped her doing, bloated, tired. Earlier days can be filled in.
- Her periods, day by day: a bar for how heavy, her pain score beneath. A day she did not answer is drawn as not said, never as none.
- Days between periods, medicines, energy, good to know, help, and a doctor summary.
- `backend/src/cli/demo-changes.ts` with a test, used by `demo-meera.ts` and `demo-lakshmi.ts`.

## Rules kept (M10.7)
- No pads, volume or total, and no "too heavy". No cause or pattern is named, and medicine answers are not added up.
- Pain with sex, opening bowels or passing urine stays out of the summary unless she adds it.
- Pain is the same record as in Endometriosis; it is logged once.

## Checked
- Live as Meera: setting, changing and taking back how heavy, with Undo; bloated; an earlier day; what it stopped her doing; every sheet; the summary. At 390, 320 and 1440 wide, day and night. Test entries were undone.
- The body map opens on the lower tummy; a pain was not saved from it in this round.
- A failed save, the off state and a woman with nothing logged were checked with stand-in answers, not on a new account.
- Not checked: a real phone, the print window, a screen reader, a pregnant account. Wording is not clinically reviewed.
