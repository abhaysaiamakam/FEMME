# FEMME

One Platform. Every Stage of Women's Health.

FEMME is a privacy-first Women's Health Intelligence Platform: one health identity, one authoritative health-data foundation and one unified timeline, with specialised condition and life-stage experiences and coordinated intelligence systems. The complete product vision is in [FEMME.md](FEMME.md).

## Try it

### 1. Start

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) open and running (on Linux, Docker Engine with Compose 2.24 or newer), about 6 GB of free disk and an internet connection the first time. Nothing else: no keys, no settings.

```bash
git clone https://github.com/abhaysaiamakam/FEMME.git
```

```bash
cd FEMME
```

```bash
docker compose up --build
```

The first start takes several minutes. It is ready when it prints **FEMME is ready**.

### 2. Open

| Open | What it is |
|---|---|
| **http://localhost:3000** | FEMME. It changes to fit a phone, a tablet or a computer |
| http://localhost:3000/phone | The same website at phone size, to see the mobile design on a computer |

### 3. Sign in

Choose **I already have an account**. Every account has the same password:

```text
Hello-FEMME-2026
```

| Email | Who she is | What to see |
|---|---|---|
| `new1@example.com` | nobody yet | Begin here: the opening, the questions, an empty Today that fits her answers |
| `new2@example.com` | nobody yet | The same, answered as a pregnant woman |
| `new3@example.com` | nobody yet | The same, answered as a woman in menopause |
| `asha.menon@example.com` | PCOS and migraines | A full year: insights, patterns, lab reports, FEMME AI |
| `meera.iyer@example.com` | Endometriosis, trying to conceive | Where it hurts, on a 3D body |
| `priya.nair@example.com` | Pregnant, about week 30 | A 3D baby for each week, movement counter |
| `lakshmi.rao@example.com` | Perimenopause and thyroid | Four thyroid reports, hot flushes |
| `kavya.pillai@example.com` | Six weeks after a birth | Feeding log and recovery |

The password of every account in this copy is Hello-FEMME-2026

You can also choose **Create my account** with any made-up email and a password of 12 characters or more. It opens at once; nothing is sent.

These people are made up, and the accounts exist only on your own computer. The setup questions of a new account can be answered once; run the start command again for more new accounts.

**[See FEMME in 15 minutes](docs/EVALUATOR-GUIDE.md)** takes you through it step by step. The welcome is always dark. Inside, FEMME starts light, and the button at the top right changes the look.

### The phone app

FEMME is also an Android app. `./start.sh` starts everything with one command and prints an address to type into the app. **[The FEMME phone app](docs/PHONE-APP.md)** explains installing it, a permanent address and building it.

### FEMME AI

Open the **FEMME AI** tab and ask, or tell it what to write down. As Asha, try "When do my headaches come?" and "I have had a headache since morning".

**This copy contains no LLM API key, so FEMME AI does not write its own answers here.** It says so on the screen. A key is private and paid for, so it cannot be put in a public repository. Everything around the language model does run:

| Works without a key | Needs a key |
|---|---|
| Finding the records that fit a question, with their dates and where they came from | An answer in FEMME AI's own words |
| Writing down what you tell it: it prepares an entry, asks what is missing, and saves only when you say so | Understanding unusual ways of saying things |
| A sheet to take to a doctor ("What should I tell my gynaecologist?") | |
| Chat history, memory, and choosing which records it may read | |

**How it works.** A question goes through these steps:

1. **Permission.** Nothing is read unless she allowed FEMME AI, and only the kinds of records she switched on.
2. **Safety first.** Her words are checked for urgent symptoms by fixed rules, not by a model. These rules still need a clinician's approval, so in this copy the check reports that it could not run.
3. **Her records.** FEMME picks the records that fit the question, and adds what its own calculations found.
4. **The language model** gets only those records, without her name or contact details, and writes an answer that must name the record behind each statement.
5. **A second check.** FEMME compares the answer with the records. A number that is not in them, a diagnosis or advice to change a medicine makes it throw the answer away.
6. **No model, or a rejected answer?** She gets her own records, in plain words, instead. That is what you see here.

**To try it with your own key** (a [Claude API](https://platform.claude.com/) key, which costs money), stop FEMME and start it like this. In Windows PowerShell, set `$env:FEMME_AI_API_KEY` first.

```bash
FEMME_AI_API_KEY=your-key docker compose up --build
```

Then what she asks and the records chosen for it are sent to Anthropic. FEMME stops at 3 US dollars. This way has been tested with stand-ins, not yet with a real key.

**Speaking** to FEMME AI needs a speech model, a file of about 488 MB that this copy does not include. The screen says so, and typing does the same. To turn it on, see [Speaking to FEMME AI](docs/PHONE-APP.md#speaking-to-femme-ai).

### If you need it

- **See the sign-ins again:** `docker compose logs ready`
- **Stop:** `docker compose down`. FEMME keeps running after the start command ends, until you stop it. What you entered is kept.
- **Start over:** `docker compose down -v`, then the start command.
- **Get the latest version:** `git pull`, then the start command.
- **"port is already allocated":** another program uses port 3000. Stop it and run the start command again, or set `FEMME_PORT` first, for example `FEMME_PORT=3100 docker compose up --build`. In Windows PowerShell: `$env:FEMME_PORT=3100; docker compose up --build`.

**Please use made-up data only.** This is a demonstration under development. Its health content is not clinically reviewed, and it must not hold real health information. Without a key of your own, everything stays on your computer. Google sign-in also needs a key and is off without it; some screens say "coming soon". More detail on each made-up woman is in [docs/deployment/DEMO-RUNBOOK.md](docs/deployment/DEMO-RUNBOOK.md).

## Repository layout

| Path | What it is | Status |
|---|---|---|
| `backend/` | NestJS modular monolith (TypeScript, ESM), Prisma + PostgreSQL, BullMQ + Redis | implemented: identity, consent, access control, audit, health records, documents, timeline |
| `intelligence/` | Python FastAPI service: document extraction, reproductive analytics library | implemented (document extraction wired; reproductive library not yet exposed) |
| `docs/` | Product requirements, architecture, roadmap, engineering records | see [docs/README.md](docs/README.md) |
| `docker-compose.yml` | All of FEMME with one command, for trying it out | see above |
| `docker-compose.dev.yml` | For working on the code: PostgreSQL 17 (development and test servers), Redis 7, Mailpit and the intelligence service | — |
| `.github/` | CI workflow (docs, backend, intelligence, secret scan, dependency audit) and Dependabot | runs on every push |
| `frontend/web/` | The website (Next.js), also packed as the Android app (Capacitor) | in progress: 55 of 65 planned screens |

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
