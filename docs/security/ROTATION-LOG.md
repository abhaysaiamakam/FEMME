# Secret rotation log

One row per rotation of any secret in [SECRET-ROTATION](SECRET-ROTATION.md): date, secret name, who did it, who checked it, why. **Never the value.** Rotations done only to rehearse the runbook on throwaway containers or the local test stack are listed as rehearsals.

| Date | Secret | Done by | Checked by | Why |
|---|---|---|---|---|
| 2026-12-11 | `JWT_ACCESS_SECRET`, `STAFF_JWT_SECRET` (test application, throwaway values) | M6.1 Stage D | — | Rehearsal: e2e `secret-rotation` |
| 2026-12-11 | `FEMME_INTELLIGENCE_TOKEN` (throwaway container) | M6.1 Stage D | — | Rehearsal of the overlap |
| 2026-12-11 | Redis and PostgreSQL passwords (throwaway containers) | M6.1 Stage D | — | Rehearsal |
