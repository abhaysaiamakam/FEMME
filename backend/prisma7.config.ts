// Prisma configuration (Prisma 7). Prisma loads it for every command, with or
// without --config.
//
// It loads no .env file (TD-57, ADR-053): the database comes only from
// DATABASE_URL in the environment of the run, and scripts/prisma-database-guard.mjs
// refuses any command that needs a database unless that database is approved.
// See backend/README.md, "Database commands".
import { defineConfig } from 'prisma/config';

import { guardPrismaDatabase } from './scripts/prisma-database-guard.mjs';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: guardPrismaDatabase(),
  },
});
