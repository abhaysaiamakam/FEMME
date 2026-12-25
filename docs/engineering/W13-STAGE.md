# W13: Trying to conceive

Designed and built 2026-12-25 on the owner's "Design it" and "Build it". **Waiting for review.** Nothing committed. No backend, API or database change. No milestone status changed.

Screens built: 13 of 65 (counted as in W12). It opens from "Planning a pregnancy?" on the Calendar, and from Today and the Calendar once she is trying.

## Built
- `components/Conceive.jsx`, `app/conceive.css`, `lib/conceive.js` (pure) with `lib/conceive.test.js` (7 tests). It shares the Fertility signs styles.
- One petal for each estimated fertile day, a gold dot on the days she may ovulate, and a line from her period to her fertile days to her next period.
- A headline for each moment: not started, before, during, waiting for a period, period late, no estimate, positive test, paused.
- Her log: fertility signs (screen 12, opened on top), pregnancy tests, days she had sex, and the start date with pause and stop.
- "Explain this", "When to see a doctor" and three things that are good to do now.

## What it changes on the server
- Start: turns on the `fertility` module, saves a trying period, and records the CONCEIVING stage. Only on her tap.
- Pause keeps her stage. Stop returns it to TRACKING. Resuming on the same day removes the pause; on a later day it starts a new period of trying.
- A positive test only saves the test. "Start my pregnancy" makes the pregnancy, dates it from her last period or a due date, records the PREGNANT stage, then ends the trying period. If a step fails, trying again continues and makes no second pregnancy, as long as the screen stays open.

## Rules it follows
- Fertile, ovulation and period days are only the server's own estimates. No chance score and no best day (M7.5 D2, V3): every petal is the same size.
- The sex log is off until she turns it on, stores only the date, and is used by no estimate.
- A positive test is set aside after her next period, after 60 days, or by a later negative.

## Health wording
Checked against NHS pages: when to see a doctor (after a year; sooner from 36 or with a known reason), timing and reliability of tests, folic acid, medicines, alcohol and smoking, sex every two or three days. General education, **not clinically reviewed**.

## Limits
- If the app is closed between a failed step and trying again, a pregnancy could already exist. Starting again would then meet the server's own rule on ongoing pregnancies; this was not tried.
- Fertility reports and a partner's documents wait for the Documents screen. Preparing for a visit waits for its own screen.
- She can only mark sex on the last seven days here.

## Checked
- `npm test` passed (96); type check, website build and phone (static) build clean.
- Built-in browser, real API, new-user demonstration account: start, no estimate with irregular periods, fertile days with regular periods, a future date refused, save, change, failed save, signs on top and back, start date, pause, resume, sex log, positive test, and pregnancy with one step made to fail.
- Demonstration Asha: opens from the Calendar and goes back. Her account was not started on this journey.
- 320, 390 and 1440 wide, and night colours.
- Seen only in tests, not live: before, waiting, late, and stop.
- Not checked: a real phone, a screen reader.
