# W43 to W45: Contraction timer, birth bag and plan, journal and photos

Designed, built and wired 2026-12-26 on the owner's request, in one go. **Waiting for review.** No milestone, requirement or rule status changed. No backend route, rule or migration changed.

## Built
- **43 Contraction timer** (`components/Pains.jsx`, `lib/pains.js` with tests): one large button starts and stops. The time goes on when she leaves the screen. The last half hour is drawn as waves; below are the last hour and the last 24 hours. Without a connection each one is kept and sent later.
- **44 Birth bag and plan** (`components/Bag.jsx`, `lib/bag.js` with tests): a bag that fills as she packs. FEMME's list is only a start; she can add, change, move, delete and undo. The birth plan has seven parts, each with a few neutral lines to start from, and can be shown large or printed.
- **45 Journal and photos** (`components/Book.jsx`, `lib/book.js` with tests): words, pictures and moments, grouped by week, with her first and latest picture side by side. A picture is made smaller on her device first. Deleting a picture cannot be undone, and the screen says so.
- **Welcome always dark** (owner's request, `lib/theme.js`): the welcome and setting-up screens have one dark look and no theme button. Inside, FEMME is light at every hour until she chooses dark, and her choice is kept.

## Safety choices
- "Regular and painful, before 37 weeks?" comes before the timer and says to call, not to time.
- FEMME never says that a pattern means she can wait, or that labour has or has not started.
- The birth plan is her own words. It says that it is not medical advice.
- FEMME AI and shared summaries do not read the journal or the pictures.
- The wording is **not clinically reviewed**.

## Sample data
Priya has two more moments and three pictures. The pictures are drawn from FEMME's own 3D figure; they are nobody's photograph.

## Not checked
A real phone camera, a paper print, and a screen reader.
