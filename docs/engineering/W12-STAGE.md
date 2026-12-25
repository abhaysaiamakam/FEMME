# W12: Fertility signs

Designed and built 2026-12-25 on the owner's "complete 12". **Waiting for review.** Nothing committed. No backend, API or database change. No milestone status changed.

Screens built: 12 of 65 (this is screen 12; the count includes Pregnancy home, screen 40, and not the unwired year wrap). It opens from "Fertility signs" on the Calendar and from Log (it was "Cycle signs", not built yet).

## Built
- `components/Signs.jsx`, `app/signs.css` (it shares the Follow-ups styles), `lib/signs.js` (pure) with `lib/signs.test.js` (11 tests).
- One cycle as a chart that reads like a diary (redrawn after the owner said the first one was not understandable). Each day is a column with its weekday, date and cycle day; under it the temperature as a number, the test as + or −, and the mucus as a picture and a word. Red bar: period. Yellow bar: the server's estimated fertile days. A small dash: nothing logged. She taps a day, swipes, or uses the arrows.
- "Whole cycle" draws the same signs small, to show the shape of the month.
- "Explain this" opens "How to read your chart": first her own facts for the days shown, then what each mark means.
- Add, change and remove for that day: temperature (°C or °F, and how it was measured), ovulation test (more than one a day), cervical mucus, and cervix, ovulation pain and change in sex drive. All use `/health/reproductive-observations`.
- Earlier cycles, one at a time.

## Rules it follows
- FEMME marks no temperature rise and no fertile day in the app itself (M7.5 D2). The band is only the server's own estimate from `/health/calendar`, called estimated, with "do not use it to prevent pregnancy". The server can move it after a positive test or a clear temperature rise, and the screen says so.
- A positive test is called a hormone rise that can't confirm ovulation.
- A temperature is stored as she typed it, in her unit; the other unit is only for showing. A reading that is not possible for a body is refused, and a likely wrong unit is named.
- A line joins readings only from one day to the next, so gaps stay visible.
- Spotting and tender breasts stay in Log, so one fact is not kept in two places.
- During pregnancy nothing is asked for; earlier signs stay visible. After a birth, or with no periods, the last four weeks show without a cycle day.

## Limits
- It does not use `/health/fertility`, which answers only when the fertility journey is switched on (screen 13).
- The words about signs are general education and are not clinically reviewed.
- An earlier cycle shows no fertile band, because the server keeps only its current estimate.

## Checked
- `npm test` passed (89); type check, website build and phone (static) build clean.
- Built-in browser, real API, demonstration accounts. New user: every kind added, changed and removed; two tests in a day; wrong unit; the band appearing after a positive test and going after its removal; failed save and failed load; back button, Escape; Log on top; opening from Log and from the Calendar; home. Cycle: real estimate and an earlier cycle. After birth, pregnancy and menopause: nothing logged, so only those words.
- 320, 390 and 1440 wide, and night colours. All sample signs were removed.
- Not checked: a real phone, a screen reader, earlier signs shown during a pregnancy (tests cover the words), and a cycle longer than 45 days on a live account.

## Sample signs for the demonstration (owner: "Add sample signs")

- `fertilitySignsFor` in `backend/src/cli/demo-data/life-generator.ts` gives the demonstration Asha temperature, ovulation tests and mucus for her last three finished cycles and the running one, from her own periods, with its own seed so nothing else about her changes. `npm run demo:reset` now includes them.
- Added now to the demonstration database: 183 signs on the test Asha the screens are checked with, 167 on `asha.menon`. Both stop at 24 December, so the day of the demonstration is hers to log. The test Asha is not recreated by a reset.
- Today and Calendar now say the estimates come "from what you logged", because her signs count too.
- Checked: backend `src/cli` tests (48), `test/demo-women.e2e-spec.ts` (9, with the calculation service running), frontend tests (89).
- The lotus on Today looked blank in some captures just after loading. Its state and drawing were correct, and an unrelated fade was frozen in the same capture, so this points to the built-in browser showing a late frame. Not confirmed on a real screen.
