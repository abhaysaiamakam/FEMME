# One-command demonstration for evaluators

Built 2026-12-25 on the owner's request, and pushed to `main` of github.com/abhaysaiamakam/FEMME, which is public.

- `docker-compose.yml` now starts all of FEMME. The development stack moved to `docker-compose.dev.yml`; CI, the README and the comments point to it.
- `secrets` makes random secrets once, `prepare` creates the database and fills it with five made-up women, and `ready` prints the address and sign-ins. Each computer gets its own passwords. Only the website and the pretend inbox are published, on this computer only.
- `/phone` shows the website at phone size on a computer.
- Checked from a fresh clone, from zero: all five sign-ins, their main records, a new account through the inbox. A second start adds nothing. The start was tested on a Mac only.
- The repository has one clean commit on top of its first one. The old local history is not in it.

## Left for the owner
- The secret scan in CI reports 5 lines. Each was read and is a file checksum or a plain label, not a secret. `.gitleaks.toml` asks for the owner's review before an exception is added, so none was added.
- `test/security-probes.e2e-spec.ts` has 2 failures (see W29), so CI is not green.
