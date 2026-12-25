# W55 to W57: Reminders, settings, help and learn

Designed, built and wired 2026-12-26 on the owner's request, in one go. **Waiting for review.** No milestone, requirement or rule status changed. No route, rule, migration or health text changed.

## Built
- **55 Reminders** (`components/Reminders.jsx`, `lib/reminders.js`): one day as a ring, noon at the top, with her quiet hours and every check-in and medicine reminder of today. Below it one list with a switch each. Pause all for a day, a week or until she says so; add, change or remove a check-in; quiet hours; how many a day at most; a nudge after a report; one message after she has been away.
- **56 Settings** (`components/Settings.jsx`, `lib/device.js`, `lib/units.js`): light or dark, three sizes for the words, less movement, the small buzz (phones that have one), answers read aloud, her units and her time zone.
- **57 Help and learn** (`components/Learn.jsx`, `lib/learn.js`): the articles that were already in the backend, on shelves, with three that fit her and the reason for each; search; pregnancy week by week; eleven answers about FEMME, each with a button to the right screen.

All three open from the "You" sheet, which is now a plain list. Follow-ups, Notifications and Insights lead to them where they used to say "coming soon".

## Choices
- Size, movement and buzz stay on the device and are set before the first paint. "Less movement" answers for the device's own setting, so every screen follows it.
- Units choose what a **new** entry starts with. What she saved is never converted.
- The backend lists these articles as reviewed, by made-up reviewers. The screen never says so: it shows each text's own line that it has **not been clinically reviewed**.
- Texts shown for urgent signs and help listings are not offered as articles.
- What she reads or searches for is not stored or sent; search runs on the device.
- The suggestions use only what she recorded (stage, week, cycle day, her conditions), never what she opened.
- Turning a medicine reminder off here does not change the medicine. The screen says that reminders can come late.

## Sample data
Asha: Metformin reminders, an evening check-in, her sleep on Mondays and Saturdays. Priya: iron tablet reminders and a morning check-in. Added only when missing.

## Known limits
- FEMME is in English only; the language line says so and cannot be changed.
- Reminders arrive in the app. This evaluator copy sends no email, and there is no push to a phone yet.
- A reminder for days that a link still needs can be switched off here, but no screen switches it on yet.
- The words of the answers about FEMME are not reviewed by anyone else yet.

## Checked
On a clean copy started the evaluator's way. As Asha, Priya and one unused account, at 320, 390 and 1440 wide, light and dark: reminders switched, paused and undone; a check-in added; quiet hours changed and put back; medicines, follow-ups, the calendar and FEMME AI opened from these screens and back again; the largest words on a small phone; less movement; pounds chosen and used for the next weight; articles, search and week by week; a lost connection and trying again. All eight README accounts sign in. Backend unit tests 3,676 (1 skipped), web tests 393.
**Not tried:** a reminder arriving at its real time from these screens, changing or removing a check-in here (the same calls are used in Follow-ups), the time-zone button from another country, a body-temperature entry with the chosen unit, reading aloud with real sound, the buzz on a phone, a screen reader, the Android app.
