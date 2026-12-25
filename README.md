# FEMME

One Platform. Every Stage of Women's Health.

FEMME is a privacy-first Women's Health Intelligence Platform: one health identity, one authoritative health-data foundation and one unified timeline, with specialised condition and life-stage experiences and coordinated intelligence systems. The complete product vision is in [FEMME.md](FEMME.md).

## Try it

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) running (on Linux, Docker Engine with Compose 2.24 or newer), about 6 GB of free disk and an internet connection the first time.

```bash
git clone https://github.com/abhaysaiamakam/FEMME.git
```

```bash
cd FEMME
```

```bash
docker compose up --build
```

The first start downloads and builds everything, makes its own secrets, and fills the database with three new accounts and five made-up women, so it takes several minutes. It is ready when it prints **FEMME is ready**.

**Begin as a new woman**, from the opening through the setup: choose "I already have an account" and sign in with `new1@example.com` and `Hello-FEMME-2026` (`new2` and `new3` are waiting too). Then sign in as one of the five made-up women, whose passwords are printed on your screen, to see a full year.

**[See FEMME in 15 minutes](docs/EVALUATOR-GUIDE.md)** takes you through it step by step.

| Open | What it is |
|---|---|
| http://localhost:3000 | FEMME. It changes to fit a phone, a tablet or a computer |
| http://localhost:3000/phone | The same website at phone size, to see the mobile design on a computer |
| http://localhost:8025 | A pretend inbox. If you make your own account, its email arrives here |

More detail on each made-up woman is in [docs/deployment/DEMO-RUNBOOK.md](docs/deployment/DEMO-RUNBOOK.md).

- **See the sign-ins again:** `docker compose logs ready`
- **Stop:** `docker compose down`. FEMME keeps running after the start command ends, until you stop it. What you entered is kept.
- **Start over:** `docker compose down -v`, then the start command.
- **Get the latest version:** `git pull`, then the start command.
- **Port 3000 or 8025 in use:** set `FEMME_PORT` or `FEMME_MAIL_PORT` first, for example `FEMME_PORT=3100 docker compose up --build`. In Windows PowerShell: `$env:FEMME_PORT=3100; docker compose up --build`.

**Please use made-up data only.** This is a demonstration under development. Its health content is not clinically reviewed, and it must not hold real health information. Everything runs on your own computer. FEMME AI and Google sign-in need keys of your own and are off without them; some screens say "coming soon".

## Repository layout

| Path | What it is | Status |
|---|---|---|
| `backend/` | NestJS modular monolith (TypeScript, ESM), Prisma + PostgreSQL, BullMQ + Redis | implemented: identity, consent, access control, audit, health records, documents, timeline |
| `intelligence/` | Python FastAPI service: document extraction, reproductive analytics library | implemented (document extraction wired; reproductive library not yet exposed) |
| `docs/` | Product requirements, architecture, roadmap, engineering records | see [docs/README.md](docs/README.md) |
| `docker-compose.yml` | All of FEMME with one command, for trying it out | see above |
| `docker-compose.dev.yml` | For working on the code: PostgreSQL 17 (development and test servers), Redis 7, Mailpit and the intelligence service | — |
| `.github/` | CI workflow (docs, backend, intelligence, secret scan, dependency audit) and Dependabot | runs on every push |
| `frontend/web/` | The website (Next.js), also packed as the Android app (Capacitor) | in progress: 34 of 65 planned screens |

## Local development

Prerequisites: Docker, Node.js with pnpm, Python 3 with a virtualenv, and Tesseract OCR (for scanned documents).

1. Environment files. Copy each example and replace every `change-me` value:

   ```bash
   cp .env.example .env
   ```

   ```bash
   cp backend/.env.example backend/.env
   ```

   ```bash
   cp backend/.env.e2e.example backend/.env.e2e
   ```

   `POSTGRES_PASSWORD`, `REDIS_PASSWORD` and `FEMME_INTELLIGENCE_TOKEN` must match across the files.

2. Infrastructure and the intelligence service (built from `intelligence/Dockerfile`):

   ```bash
   docker compose -f docker-compose.dev.yml up -d --build --wait
   ```

   This starts two PostgreSQL servers: development (`postgres`, port 5433, database `femme`) and tests (`postgres-test`, port 5434, database `femme_test`, limited to 1 GiB of memory). They share no data, and `femme_test` is created on the first start. Migrate it before the first e2e run, and again after adding a migration:

   ```bash
   cd backend && pnpm install && pnpm db:migrate:test
   ```

   A checkout set up before the test server existed needs only this: change the port in `DATABASE_URL` in `backend/.env.e2e` from 5433 to 5434, then run the two commands below.

   ```bash
   docker compose -f docker-compose.dev.yml up -d --wait postgres-test
   ```

   ```bash
   cd backend && pnpm db:migrate:test
   ```

3. Backend:

   ```bash
   cd backend && pnpm install && FEMME_PRISMA_APPROVED_DATABASE=femme pnpm db:migrate && npx prisma generate --config prisma7.config.ts && pnpm start:dev
   ```

   Prisma loads no `.env` by itself and refuses unapproved databases; see [backend/README.md, "Database commands"](backend/README.md#database-commands).

   The API listens on `PORT` (default 4000). Probes: `GET /health/live` (process up) and `GET /health/ready` (503 unless database, Redis, queue worker and storage are up; the intelligence service only degrades it). Logs are JSON on stdout/stderr; set `LOG_LEVEL` to change verbosity.

4. Intelligence service for development outside Docker (stop the compose `intelligence` container first, and export the variables in `intelligence/.env.example`):

   ```bash
   cd intelligence && python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt -c constraints.txt && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8010
   ```

## Tests

```bash
cd backend && pnpm test
```

```bash
cd backend && pnpm test:e2e
```

The e2e suite runs only against a database named `femme_test` on a server that does not hold the development database (the `postgres-test` container). `document-processing.e2e-spec.ts` calls the intelligence service on `FEMME_INTELLIGENCE_URL` (the compose service), which must use the same `FEMME_INTELLIGENCE_TOKEN` as `backend/.env.e2e`.

```bash
cd intelligence && .venv/bin/python -m pytest -q
```

```bash
python3 docs/tools/trace.py --check
```

## Privacy rules for contributors

- Never commit `.env` files, secrets or real health data. Uploaded documents go to `FEMME_PRIVATE_STORAGE_ROOT` (git-ignored; prefer a path outside the repo).
- Follow [docs/engineering/GOVERNANCE.md](docs/engineering/GOVERNANCE.md) for every change.
