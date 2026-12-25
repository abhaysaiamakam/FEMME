# Secret rotation runbook (GOV-061, SEC-022)

Version 1, 2026-12-11, M6.1 Stage D. Covers every secret FEMME uses. Each procedure was **rehearsed on the local stack** on 2026-12-11; the evidence is named under each secret. Nothing here has been run on any deployed system (there is none yet, DD-053).

## Rules for every rotation
- **Who:** only the people who deploy the application (the same people as in [KEY-MANAGEMENT](../engineering/KEY-MANAGEMENT.md)). Two people for a staff or signing secret, so that one can check the other's steps.
- **Generate** with `openssl rand`, as named below. Never reuse a value across two secrets; never type one into a chat, ticket or log.
- **Store** only in the deployment's secret store (today: the host's `.env`, which is not a secret store; M6.5). Never in the repository, an image, or a log line.
- **Record** each rotation in [ROTATION-LOG](ROTATION-LOG.md): date, secret name, who, why. Never the value.
- **When:** a proposed schedule, **not yet an approved policy** (owner decision at acceptance): at least yearly for every secret below; at once if a value may have been seen; and whenever someone who could read it leaves.
- **Restart together:** where a step says "restart every instance", do all instances within the same minute. Instances that disagree about a secret refuse each other's tokens.

## Summary
| Secret | Protects | What happens when it changes | Interruption |
|---|---|---|---|
| `JWT_ACCESS_SECRET` | patient access tokens; also the signing of timeline and observation page cursors | Every access token is refused at once (they last 10 minutes anyway); sessions survive and renew by refresh; half-read lists restart | None she notices beyond one refresh |
| `STAFF_JWT_SECRET` | staff access tokens | Every staff session ends; staff sign in again with password and second factor | Staff only |
| `FEMME_INTELLIGENCE_TOKEN` | calls from the backend to the document-reading and analysis service | **No interruption** if the overlap steps are followed; a refused call is never retried, so doing it without them can fail a document for good | None with the overlap |
| `FEMME_STORAGE_MASTER_KEYS` | every stored document and export | Files are re-wrapped under the new key | None |
| `MFA_ENCRYPTION_KEY` | stored second-factor secrets (patients **and staff**) and the keyed hashes of recovery codes | **Cannot be rotated today** (below) | — |
| Database role password | the application's database connection | New connections need the new password | Brief; see below |
| `REDIS_PASSWORD` | queues, rate limits | Open connections keep working; reconnects need the new password | Brief; rate limits fail open while Redis is unreachable (R-23) |
| SMTP credentials | outgoing mail | Mail fails until updated | Mail only |
| Observability keys | the monitoring service | Telemetry stops until updated | None |

## `JWT_ACCESS_SECRET`
1. `openssl rand -base64 48`. It must differ from `STAFF_JWT_SECRET`, which the staff service refuses to start without (that one must also be at least 32 characters).
2. Put it in the secret store. Restart every instance together.
3. **Check:** an access token issued before the change gets 401; a refresh with a pre-change refresh cookie gets a new access token; a new sign-in works; a timeline cursor issued before the change gets 400 and a fresh list works.
4. **Roll back:** restore the old value and restart; tokens signed under it that are still inside their 10 minutes work again.

**Rehearsed:** e2e `secret-rotation` runs exactly these checks against the same database with the application restarted on a new secret; it fails if the secret is not actually changed.

## `STAFF_JWT_SECRET`
1. `openssl rand -base64 48`, different from `JWT_ACCESS_SECRET`.
2. Secret store, then restart every instance together.
3. **Check:** a staff token issued before the change gets 401 on `GET /staff/auth/me`; a staff member signs in again with password and TOTP and gets 200; a patient token is still refused by the staff routes.
4. Tell staff beforehand: every staff session ends.

**Rehearsed:** e2e `secret-rotation`.

## `FEMME_INTELLIGENCE_TOKEN` (with the overlap)
The backend sends the token with every call; the service compares it. A refused call (401) is **not retried** and fails that document or analysis permanently, so the two sides must never disagree. The service therefore accepts the old token as well while you switch.
1. Generate the new token: `openssl rand -hex 32`.
2. **Service first:** set `FEMME_INTELLIGENCE_TOKEN` to the new value and `FEMME_INTELLIGENCE_TOKEN_PREVIOUS` to the old one. Restart the service. Both tokens are accepted.
3. **Backend:** set `FEMME_INTELLIGENCE_TOKEN` to the new value. Restart every backend instance.
4. **Check** that document processing still works (upload a synthetic document and see it read), then **remove** `FEMME_INTELLIGENCE_TOKEN_PREVIOUS` from the service and restart it. The old token is then refused.
5. Never leave `FEMME_INTELLIGENCE_TOKEN_PREVIOUS` set. The previous token alone is never accepted: with no current token the service answers 503.

**Rehearsed:** a throwaway container of the service image, four states: (1) old token only: old accepted, new refused; (2) new + previous: **both** accepted, any other token and no token refused; (4) previous removed: old refused, new accepted. Unit tests (`test_service_token.py`, 6) cover the same rules; 5 deliberate breaks, 4 caught, 1 equivalent.

## `FEMME_STORAGE_MASTER_KEYS`
Follow [KEY-MANAGEMENT](../engineering/KEY-MANAGEMENT.md) (add the new key, activate it, `rewrap`, check `status`, remove the old key). It is complete and tested: e2e `storage-encryption` covers re-wrapping, a second run changing nothing, and failures.

## `MFA_ENCRYPTION_KEY` — not rotatable today
This key encrypts every stored TOTP secret, **including staff second factors**, and keys the hashes of recovery codes. The service reads one key only: after a change every second-factor sign-in fails (the stored secret cannot be decrypted) and no recovery code matches. Patients would be locked out of MFA with no way back except support-assisted recovery (not yet built, IDN-073), and **administrators and security staff would lose their second factor**.

- **Do not change this key on a running system.** There is no re-encryption tool and no overlap (**TD-118**).
- A leaked key alone does not allow a sign-in (the password is still needed), but it lets someone with a copy of the database compute valid codes for anyone enrolled. If it may have leaked, treat it as an incident (M6.3) and plan the re-encryption tool before rotating.
- **Proposed, for the owner to decide:** build a re-encryption command with a previous-key overlap (like the intelligence token) as its own small item before real data. Until then the limit is recorded, not hidden.

Evidence: unit `mfa-crypto.service.spec` ("cannot decrypt with a different key"); code: `mfa.service.ts`, `staff-auth.service.ts`.

## Database role password
1. Generate: `openssl rand -hex 24`.
2. `ALTER ROLE <application role> PASSWORD '<new>'` (as an administrator). Sessions already open keep working.
3. Update `DATABASE_URL` in the secret store and **restart every instance at once**. Until an instance restarts, any **new** connection it opens uses the old password and fails, so do steps 2 and 3 within a minute, in a quiet period.
4. **Check** `/health/ready` on each instance.

**Rehearsed:** a throwaway PostgreSQL 17 container, connecting from a second container so the password is really checked: before, old works and new is refused; after `ALTER ROLE`, old refused and new works; a session opened before the change kept running. **Not rehearsed:** the application against a rotated password, and a two-role method without any gap; do not rely on it until it has been.

## `REDIS_PASSWORD`
1. Generate: `openssl rand -hex 24`.
2. `CONFIG SET requirepass <new>` on the running server (open connections stay authenticated), **and** change the server's own configuration so a restart keeps it (`--requirepass` in the compose command or `redis.conf`; `CONFIG SET` alone is lost on restart).
3. Update the secret store and restart every instance of the backend within minutes. While an instance still holds the old password, its reconnects fail, and rate limiting fails open (R-23).
4. **Check** `/health/ready`, and that a queued job is processed.
5. Redis error output can include the password (TD-108); check logs after a rotation.

**Rehearsed:** a throwaway Redis 7 container: old works and new is refused; after `CONFIG SET`, old refused and new works; a connection authenticated before the change kept answering.

## SMTP credentials, observability keys
Provider-specific: create the new credential at the provider, put it in the secret store, restart, send a test mail (or check telemetry arrives), then revoke the old one at the provider. **Not rehearsable locally** (the local mail catcher accepts any credential).

## Not secrets
`CONSENT_ADMIN_OPERATORS` and `STAFF_ADMIN_OPERATORS` are identifiers, kept current as people change. Reset, verification and refresh tokens are random values stored only as hashes; there is no key to rotate. The malware scanner has no credential.

## Open
- **TD-118:** no way to rotate `MFA_ENCRYPTION_KEY`.
- No key service and no access log for any secret (R-48, SEC-022).
- The rotation schedule is a proposal until the owner approves it.
