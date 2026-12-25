# W1: the web app, first open to the end of onboarding

Built 2026-12-24. **Waiting for the owner's review.** Nothing committed. No milestone status changed.

Owner decisions (2026-12-24): the web app is Next.js in `frontend/web`; the backend gains a likely-phase estimate, so the calendar can say what phase she may be in (ADR-123).

## Built
- `frontend/web`: Next.js, React, Tailwind installed. The screens approved in the design canvas, ported by a one-time script: 3D intro, account screens, onboarding, age-responsive figure, phase on the calendar.
- `components/LiveFlow.jsx`: the design's simulated answers replaced by backend calls (register, verify, sign in, second factor, password reset, sign out; profile, preferences, consents, cycle, cycle length, pregnancy, life stage, conditions, goals, reminder, journeys; first and phase estimates; returning-user summary).
- `app/api/[...path]`: same-origin doorway to the backend. No backend cross-origin change. The refresh cookie is re-scoped from `/auth` to `/api/auth`. The access token is held in memory only.
- Backend: `GET /health/cycle-predictions/phase-estimate`.

## What her answers become
- A condition is recorded only if she says a doctor confirmed it (active) or it is being checked. "Not sure" records nothing.
- Permissions are granted only for the switches she turns on.
- "Something else", "when was your last period" (periods stopped) and the "bring what you have" choices are not saved yet.

## Checked
- `next build` and `tsc --noEmit` clean. Backend: first and phase estimate e2e 6 passed; unit 3622 passed, 1 skipped, plus the registry spec fixed afterwards; `openapi:check` clean. Full e2e suite not run.
- In the built-in browser against `femme_demo` with a made-up account: register, emailed verification link, password reset, sign in, onboarding, saved to the backend, sign in again and see it.

## Not done
- "Open my day" has no screen yet.
- No Google sign-in in the backend; the button says it is not available.
- Saving happens at the last onboarding screen; leaving before then saves nothing.
- Not tried: second-factor sign-in, the pregnancy, birth and menopause paths against the backend, a real phone.
- The session is not restored on page reload; she signs in again.
- Parental consent for under-18s is not designed.
- Found, not fixed: `POST /health/profile/me/contraception` without `startedOn` answers 500, not 400.

## Run
`femme-api` and `femme-web` in `.claude/launch.json`; test database, Redis and mailpit containers running. The API is started with `APP_BASE_URL=http://127.0.0.1:3000` so emailed links open the web app.
