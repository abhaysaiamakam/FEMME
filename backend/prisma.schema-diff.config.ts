// Prisma config for the guarded schema diff (TD-57; scripts/schema-diff.mjs).
// Unlike prisma7.config.ts it loads no .env file: the datasource comes only
// from DATABASE_URL in the environment, and only an approved test database is
// accepted, so running Prisma with this config directly is refused too.
import { defineConfig } from 'prisma/config';

import { approvedTestDatabase } from './scripts/approved-test-database.mjs';

const url = process.env['DATABASE_URL'];
approvedTestDatabase(url);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url },
});
