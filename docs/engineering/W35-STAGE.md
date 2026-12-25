# W35: Find my patterns

Designed, built and wired 2026-12-25 on the owner's request, in one go with W36. **Waiting for review.** No backend rule or migration changed. No milestone status changed.

It opens from Insights ("Look further"). Insights and Evidence (screens 33 and 34, `W33-STAGE.md`) were already built; they were looked at again and got the links to both new screens.

## Built
- `components/Patterns.jsx`, `lib/patterns.js` with tests, `app/patterns.css`.
- She turns the search on herself, after two questions: do periods still come, and does she use hormones. If she does, FEMME says it can't look, and why. Her "yes" is not stored.
- A pattern found: one line per month with both things on it, joined where they came together. A month opens its dates, and a date opens the calendar.
- "Could it be chance?" puts her count beside what her cycle alone would give. "What this does not say" follows: not a cause, not from medical research, not a diagnosis.
- Its own words for nothing found, not enough yet (one text per reason), not one of those searched, search not running, and not on offer.
- A stored result that is out of date is counted again when she opens the screen. Her answers can be changed, and stopping has Undo.

## Backend used (all existing)
- `/health/pattern-discovery` with its search, `/health/periods-stopped`, `/health/no-hormonal-medicines`, `/health/findings/:id`, `/consent/centre` and `/consent/grant`.

## Rules kept
- The approved list of what may be searched was not changed. In the demonstration it has one pair: night sweats, then headache.
- The months are drawn only if they add up to the server's own count.
- The draft sentence on bleeding after menopause is left out: it needs a clinician.

## Sample data
- `backend/src/cli/demo-patterns.ts` (run by `npm run demo:women`) gives Asha 26 made-up nights of sweats, written through the normal routes. The search is left off so it can be shown live. It finds 20 of 29 headaches, with about 8 expected from her cycle.
- Because the sample was written to contain this pattern, it shows that the search works, not anything about real women.

## Checked
- Live, against the real search: Asha (found), Meera (nothing stood out), Lakshmi (too few cycles). Hormones "yes", a future date refused, stop, Undo, a month's dates, a day in the calendar, Back, tabs, a failed search and Try again (stand-in answer). At 320, 390 and 1440 wide, day and night: nothing overflows, no button is too small.
- Not checked: periods stopped for good with a real result, "not one of those searched" live, a new account live, a screen reader.
