#!/usr/bin/env node
// Guarded schema drift check (TD-57): compares prisma/schema.prisma with an
// approved test database and nothing else.
//
//   npm run schema:diff:test      DATABASE_URL from .env.e2e
//   npm run schema:diff           DATABASE_URL from the calling environment
//
// Refuses (exit 3) before Prisma starts when DATABASE_URL is missing or names
// a database that is not approved. It never reads .env. The Prisma config it
// uses (prisma.schema-diff.config.ts) loads no .env file and checks again.
// Exit codes otherwise follow `prisma migrate diff --exit-code`: 0 no
// difference, 2 difference, 1 error.

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { approvedTestDatabase } from './approved-test-database.mjs';

const REFUSED = 3;
const ALLOWED_ARGUMENTS = new Set(['--script']);

const backendDir = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);

for (const arg of args) {
  if (!ALLOWED_ARGUMENTS.has(arg)) {
    console.error(`schema-diff refused: unsupported argument ${arg} (allowed: ${[...ALLOWED_ARGUMENTS].join(', ')})`);
    process.exit(REFUSED);
  }
}

let database;
try {
  database = approvedTestDatabase(process.env.DATABASE_URL);
} catch (error) {
  console.error(`schema-diff refused: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(REFUSED);
}

console.error(`schema-diff: comparing prisma/schema.prisma with the approved test database "${database}"`);
const result = spawnSync(
  process.execPath,
  [
    join(backendDir, 'node_modules/prisma/build/index.js'),
    'migrate', 'diff',
    '--config', 'prisma.schema-diff.config.ts',
    '--from-config-datasource',
    '--to-schema', 'prisma/schema.prisma',
    '--exit-code',
    ...args,
  ],
  { cwd: backendDir, stdio: 'inherit', env: process.env },
);
process.exit(result.status ?? 1);
