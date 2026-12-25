# One-command demonstration for evaluators

Built 2026-12-25 on the owner's request, and pushed to `main` of github.com/abhaysaiamakam/FEMME, which is public.

- `docker-compose.yml` now starts all of FEMME. The development stack moved to `docker-compose.dev.yml`; CI, the README and the comments point to it.
- `secrets` makes random secrets once, `prepare` creates the database and fills it with five made-up women, and `ready` prints the address and sign-ins. Only the website and the pretend inbox are published, on this computer only.
- `/phone` shows the website at phone size on a computer.
- Checked from a fresh clone, from zero: all five sign-ins, their main records, a new account through the inbox. A second start adds nothing. The start was tested on a Mac only.
- The repository has one clean commit on top of its first one. The old local history is not in it.

## New accounts and guide (2026-12-25, later the same day)
- `backend/src/cli/demo-newcomers.ts` keeps three unused accounts (`new1` to `new3@example.com`) with one public password, so an evaluator can begin at the opening and the setup. A used account is left alone and another number is added at the next start. It refuses any database that is not a demonstration one.
- `docs/EVALUATOR-GUIDE.md` is a 15-minute walk: first as a new woman, then as the five women. The ready message and the README point to it.
- Walked in the browser: `new1` tracking a cycle, `new2` pregnant, `new3` in menopause, `new4` with every permission off, and a new account confirmed through the inbox.
- Fixed on the way: Today told her to turn on cycle predictions but had no way to do it. It now has "Estimate my next period", which asks first. Today in menopause no longer says "You logged 0" to someone who has not started.
- GitHub's checks: the e2e job had empty `MFA_ENCRYPTION_KEY` and `STAFF_JWT_SECRET` values (now made for each run), the dependency audit reported `mysql2` (now 3.25.0; it comes with Prisma's CLI and FEMME does not use it), and threat row T94 had a status word the checker does not accept.

## One password, and FEMME AI (2026-12-25, evening)
- On the owner's request every account in this copy has one public password, written in the README. `FEMME_DEMO_WOMEN_PASSWORD` in `docker-compose.yml` sets it for the five women, also in copies started before. Outside Docker nothing changed: their passwords are made once and stay in a private file.
- FEMME AI runs without a key: it finds records, prepares entries, keeps chats and memory, and says that it can't write its own answers. The README explains how it works and why no key is included. An evaluator can add a Claude key with `FEMME_AI_API_KEY`; this was not tried with a real key.
- Voice says it is not connected: the speech model is not part of the copy.
- The website opens in the light look. A button at the top right changes it.

## Decided by the owner on 2026-12-26
- Five exact values are allowed in the secret scan: one file checksum and four names of pregnancy articles (`.gitleaks.toml`). Any other value in those files is still reported.
- The two Google sign-in addresses (ADR-124) are on the list of public addresses in `test/security-probes.e2e-spec.ts`.
- The warning on `pillow` 13.0.0 (GHSA-rr9w-vmjp-9cg9, in ImageMath, which FEMME does not use) is left out of the audit. **Remove that exception in `ci.yml` and update Pillow when a fixed version is released.**
- The end-to-end tests run on GitHub in four parts, because in one piece they went over the 30-minute limit. The same tests run.

## Corrected on 2026-12-26
- The first version of `demo-newcomers.ts` read the setup table directly and broke the rule that only the setup service may (the backend unit tests failed on GitHub after the push of 2026-12-25). It now asks that service. The test was not changed.
- `docs/api/openapi.json` had not been regenerated since the Google sign-in, the phase estimate and the voice status were added. It is now.
