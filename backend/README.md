# FEMME backend

NestJS 12 modular monolith (TypeScript, ESM) with Prisma 7 on PostgreSQL and BullMQ on Redis. It owns authentication, consent, authorisation, audit, all health-record persistence and orchestration. The Python intelligence service is stateless and never writes to the database.

- Setup and test commands: [root README](../README.md).
- Module inventory and API routes: [docs/engineering/AUDIT-2026-12-04.md §3](../docs/engineering/AUDIT-2026-12-04.md).
- Architecture: [docs/architecture/02-backend-data.md](../docs/architecture/02-backend-data.md).
- Agent and framework notes: [AGENTS.md](AGENTS.md).

## Layout

| Path | Contents |
|---|---|
| `src/modules/*` | one module per domain (controller, service, DTOs, `__tests__/` unit specs) |
| `src/database/prisma` | `PrismaService` (pg adapter) |
| `src/generated/prisma` | generated Prisma client (git-ignored; run `prisma generate`) |
| `prisma/schema.prisma`, `prisma/migrations` | schema and forward-only migrations |
| `test/*.e2e-spec.ts` | e2e suites (run only against `femme_test`) |
| `benchmarks/` | timeline benchmarks |

## Invariants

Every health-data read or write runs inside `prisma.$transaction` and calls `AccessControlService.authorize(tx, …)` with an owner resolved server-side. Provenance (`source`, `verification`) is set by the backend, never by the client. Reproductive dates are `YYYY-MM-DD` calendar dates.

## Database commands

Prisma never loads `.env` by itself here (TD-57, ADR-053). Every Prisma command loads `prisma7.config.ts`, with or without `--config`, and `scripts/prisma-database-guard.mjs` checks the database before anything connects.

**Commands that need no database run without one:** `prisma generate`, `format`, `validate`, `version`.

**Every other command fails closed** unless `DATABASE_URL` is set in the environment of that run and names an approved database:

| Database | Approved for | How |
|---|---|---|
| `femme_test` | every command | `pnpm db:migrate:test`, `pnpm test:e2e` (both read `.env.e2e` explicitly) |
| scratch databases `femme_<purpose>_<8 hex>` | every command | created and dropped by `test/helpers/scratch-database.ts` |
| any other database (for example the development database `femme`) | `migrate deploy`, `migrate status`, `migrate resolve` only | `FEMME_PRISMA_APPROVED_DATABASE=<name>` must name it exactly for that run |

**Never against a non-test database, even with approval:** schema diffs, `migrate dev`, `migrate reset`, `db push`, `db pull`, `db execute` and Studio.

**Supported workflow:**

- **Schema drift check:** `pnpm schema:diff:test`. This compares `prisma/schema.prisma` with `femme_test` only; `scripts/schema-diff.mjs` refuses any other database before Prisma starts.
- **Migrate the test database:** `pnpm db:migrate:test`.
- **E2E tests:** `pnpm test:e2e`. They refuse any database except `femme_test`, and any server that also holds `femme`.
- **Test server (R-44):** `femme_test` and the scratch databases live in the compose service `postgres-test` (127.0.0.1:5434, its own volume, 1 GiB memory limit), apart from the development server on 5433. Start it with `docker compose -f docker-compose.dev.yml up -d --wait postgres-test` from the repository root. A test that exceeds the limit disturbs only this server.
- **Migrate your own development database:** a deliberate step, and only with the owner's authorisation for shared environments: `FEMME_PRISMA_APPROVED_DATABASE=femme pnpm db:migrate`. `db:migrate` reads `.env` explicitly; without the approval variable it is refused.
- **Production or any deployed database:** run `migrate deploy` with `DATABASE_URL` and `FEMME_PRISMA_APPROVED_DATABASE` supplied by the deployment environment. Never put `FEMME_PRISMA_APPROVED_DATABASE` in an `.env` file: the approval must be given for the run.

Refusals name the database, never the URL or its credentials. The guard is covered by `scripts/__tests__/prisma-database-guard.spec.ts`.

