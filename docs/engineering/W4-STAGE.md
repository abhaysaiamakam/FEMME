# W4: Pregnancy home

Built 2026-12-25 on the owner's "Build Pregnancy home". **Waiting for review.** Nothing committed. No milestone status changed. No API or database schema change.

Screens built: 5 of 65. This one also covers the week-by-week reading of screen 41.

## Built
- `components/Pregnancy.jsx`, `app/pregnancy.css`, `lib/pregnancy.js` (records and reviewed text to screen, pure), `lib/plates.js`, `components/parts.jsx` (menu and help, now shared with Today).
- The 3D baby is drawn from a formula for every day of weeks 5 to 40 (`lib/baby.js`), shaped off the main thread (`lib/baby.worker.js`) and drawn by `lib/womb.js`. No model file, no download. It is labelled a typical baby, not hers, and can be turned off.
- **It is part of Today** (owner, 2026-12-25: "replace the lotus flower with baby", no separate button). While a pregnancy is ongoing and dated, the baby stands where the lotus does, and the weekly reading, mood, food, care, visits and warning signs follow on the same page. There is no separate screen. Every other stage keeps the lotus.
- From her records: pregnancy dates, visits, quick actions she chose, diet, allergies. Diet can be set here and is saved in her health profile.
- From reviewed content: size, what is growing, what she may notice, what to keep in mind, food ideas, foods to take care with.

## Content
- 40 demonstration items in `demo-data/pregnancy-home.ts`, loaded by `demo:load` (additive). Written from the NHS week pages, the WHO, and National Institute of Nutrition guidance as given by Vikaspedia; the original NIN document could not be opened. **Not clinically reviewed.**

## Safety behaviour
- When her pregnancy has ended Today goes back to the lotus, any open sheet about the baby closes, and no word about a baby remains. Checked when Today opens and each time she returns to the app after 30 seconds.
- Warning signs are part of the app, follow her real week even while she looks at other weeks, and show without any content loaded.
- Food: a dish is left out if it contains something she is allergic to. An allergy FEMME cannot place is said on screen. If allergies cannot be read, no food is suggested. Without a diet choice, only vegetarian ideas without egg.
- Below 5 weeks no baby is drawn.

## Changed in earlier work
- Today: during pregnancy the baby and four stage buttons replace the lotus and its two buttons; "Movements" is offered from 20 weeks only.
- `authentication.controller.spec.ts` did not pass the third constructor argument added with Google sign-in; the type check failed on it. Test set-up corrected, no assertion changed.

## Checked
- `npm test` in `frontend/web`: 24 passed. Every week's shape is closed and finite, and moves without a jump from day to day.
- Backend unit tests: 3,628 passed, 1 skipped. Type checks, website build and phone (static) build clean.
- Built-in browser, synthetic accounts in the demonstration database: 24 weeks, 4 weeks, and a pregnancy ended while the screen was open. Diet, allergy, slider, 3D off and on, help, mood saved and undone, Today button. A woman tracking her cycle still sees the lotus. Sizes 320, 390 and 1440 wide, day and night. No button under 44 pixels, nothing cut off sideways.

## Not checked
- On a phone: speed and heat of the 3D baby, the installed app. No new APK was made.
- Past 40 weeks in the browser, and twins (one typical baby is drawn). Screen reader by ear. Backend end-to-end tests were not run again.

## Open, for the owner
- Movements, Contractions, Birth bag, Journal, Visits, Medicine and "Prepare" say they are not built yet.
- There is no button to call her care team, because FEMME stores no number for them.
- A planned antenatal visit still shows on Today after a pregnancy ends, under the neutral words "Your visit". Whether it should be hidden is a decision to make.
