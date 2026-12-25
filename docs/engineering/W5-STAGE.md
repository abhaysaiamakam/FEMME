# W5: Quick log

Built 2026-12-25 on the owner's "build quick log ... check backend related to all of it". **Waiting for review.** Nothing committed. No milestone status changed. No backend, API or database change.

Screens built: 6 of 65 (screen 5). It opens from the Log button, and from every "log" button on Today and on the pregnancy view.

## Built
- `components/QuickLog.jsx`, `app/log.css`, `lib/log.js` (pure) with `lib/log.test.js`. `Face` moved to `components/parts.jsx`; the old list of tiles on Today was replaced.
- Each tap is saved at once, in order, through the existing endpoints: symptoms, check-ins, bleeding days, cycles, hydration, sleep, food, medicines with schedules and doses, feeding, movement sessions. Every save can be undone. A record from an earlier visit is removed only from the "See all" list, never by a stray tap.
- **Add a medicine**: name, strength, every day / some days / only when needed, times. It sets no reminder and gives no advice.
- Order and first symptoms follow her stage and what she logs most (90 days). Usual food and usual sleep come from her own records or are not shown.

## Backend facts it follows
- A bleeding day never starts or ends a period, so she is asked: "Did your period start today?", "Is this still the same period?", "Was this the last day?", or "My period has ended". Not asked after a birth or in menopause.
- A dose can be skipped only at a scheduled time that has come. A dose taken before its time is stored as taken now, without that time. A dose with no time on an earlier day is kept as 12 noon, and she is told.
- "Earlier today" and earlier days are stored as a day, without an invented time.
- One bleeding entry a day: a second tap changes it.

## Safety
- Warnings come only from the approved safety rules in the answer to each save, with their governed text. The screen has no clinical rule of its own. A line to get help now is always under logged symptoms.
- **Chest pain and breathlessness rule, for every woman** (owner approved 2026-12-25): `chest-pain-breathlessness`, EMERGENCY_NOW, the existing `safety-chest-breathing` text, any strength. DRAFT, demonstration database only, not clinically reviewed; wider than its two NHS sources, because FEMME cannot tell which pain is serious. Fever still has a rule only in pregnancy and after a birth; that was not part of the approval.

## Different from the design
- No microphone: voice is off on the server and needs consent. Typed words are read on the device against FEMME's symptom list and her medicines; nothing is sent to an AI. English only.
- Time choices are Now, Earlier today, Yesterday, Another day.
- Body map, blood pressure, weight, activity, cycle signs and reports still say "coming soon".

## Checked
- `npm test` 31 passed; type check, website build and phone (static) build clean.
- Built-in browser against the real API with synthetic accounts: cycle, pregnancy, after birth, menopause; save, change, undo, reload, yesterday, back button, no connection, warnings; 320, 390 and 1440 wide; day and night colours.
- Not checked: a real phone, a screen reader, end-to-end tests.

## Connection check, 2026-12-25
- Every button on Today was pressed for a cycle, a pregnant and a postpartum account; for the menopause account the buttons were listed and the server calls checked, not pressed one by one. Every server call the built pages make on opening answered.
- Fixed: sleep saved in Quick log did not show on Today after a birth (its length was not sent); "Log sleep" opened too far down; Quick log's pain action was not linked; with FEMME unreachable at start-up a signed-in woman saw the welcome screens, and now sees "FEMME can't be reached" with Try again.
- Still "coming soon", each waiting for its own screen: Calendar and adding past periods, Insights, FEMME AI and "Look at it together", Notifications, visits and preparing for one, contraction timer, birth bag, journal, reports, body map, measurements, activity, cycle signs, profile, privacy, changing the order.
- One column on small laptops (960 to 1279 px).
- Tests: backend unit 3,632 passed, 1 skipped; safety, postpartum and demonstration e2e 71 passed (six files, not the whole e2e suite); frontend 31 passed; both builds compile. The counts in `demo-foundation.e2e-spec.ts` were already out of date (content 110 to 150, pregnancy items 56 to 96) and were corrected with the new rule count (45 to 46, safety 14 to 15).
