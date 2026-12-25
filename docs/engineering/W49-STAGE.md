# W49 to W51: Doctor summary, profile, personalisation

Designed, built and wired 2026-12-26 on the owner's request, in one go. **Waiting for review.** No milestone, requirement or rule status changed. No route, rule or migration changed.

## Built
- **49 Doctor summary** (`components/Doctor.jsx`, `lib/doctor.js` with tests): she picks what it is for, sees every line that would go in, switches parts on or off, leaves out single lines, adds her own questions, and makes a PDF from exactly what she saw. Finished ones stay in a list. A visit can start one with its questions and day filled in.
- **50 Your profile** (`components/Profile.jsx`, `lib/profile.js` with tests): name, birthday, country, where she is in life, goals, everyday life, and what FEMME knows. Allergies, family, conditions and medicines open their existing screens, so nothing is entered twice. How a pregnancy ended is still asked on its own page.
- **51 Make FEMME yours** (`components/Personal.jsx`, `lib/personal.js` with tests): a small Today that changes as she does, up to six buttons, the order of her places, how FEMME AI talks, suggestions with their reason, what changed with undo, and starting again.

Today now has "Your places" in the order she saved. Buttons that said "coming soon" for her profile, the order, a doctor summary, documents, a medical report and "Look at it together" now open real screens.

## A fault fixed in accepted code (owner's approval, 2026-12-26)
The report PDF printed measurements without their number ("WEIGHT kg") and family history without the illness ("FATHER"). `report-assembly.service.ts` now prints both; `report-lines.spec.ts` holds it. Her private notes stay out.

## Privacy choices
- Nothing is sent to anyone. Sharing by code is screen 58.
- Pregnancies that ended are left out unless she switches them on.
- What she opens is counted only with her permission: names and numbers, never what she writes. The server refuses it otherwise, and the app then stops asking.

## Sample data
Asha has her everyday life filled in. She has no ready-made suggestion: use counts may only be written by the personalisation module, and that guard was kept. FEMME suggests something after 7 days of use.

## Known limits
- PDF headings can be in four languages; her records stay in the words she used.
- The PDF still uses plain labels such as "conditions:" and dates like 2026-12-19.
- A draft is kept for 7 days.
- The wording is **not clinically reviewed**.

## Checked
As Asha and Priya at 320, 390 and 1440 wide, light and dark, on a copy built from empty: a summary made, previewed, changed, undone and deleted from a visit; a lost connection; profile, goal and stage changed and undone; buttons and order changed and seen on Today; suggestions accepted and undone (with use counts placed in the test copy only); counting switched off and on. Web tests 373, backend unit tests 3,676.
**Not tried:** a PDF that fails to be made, printing on paper, a screen reader, the Android app, the full end-to-end suite.
