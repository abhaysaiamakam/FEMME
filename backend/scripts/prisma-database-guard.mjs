// Database guard for every Prisma CLI command (TD-57, ADR-053).
//
// prisma7.config.ts calls this when Prisma loads its configuration, which it
// does for every command (with or without --config). Nothing loads .env: the
// database comes only from DATABASE_URL in the environment of that run.
//
//   - Commands that need no database (generate, format, validate, version,
//     help) run without one.
//   - Every other command fails closed unless DATABASE_URL is set and names an
//     approved database:
//       * a test database: femme_test, or a scratch database created by
//         test/helpers/scratch-database.ts (femme_<purpose>_<8 hex>);
//       * any other database only when FEMME_PRISMA_APPROVED_DATABASE names it
//         exactly for that run, and only for `migrate deploy`, `migrate status`
//         and `migrate resolve`. Schema diffs, resets, pushes, raw SQL and
//         Studio never run against a non-test database.
//
// Messages name the database only, never the URL (it carries a password).

import { APPROVED_TEST_DATABASES, databaseNameOf } from './approved-test-database.mjs';

export const APPROVAL_VARIABLE = 'FEMME_PRISMA_APPROVED_DATABASE';

/** Scratch databases: `${prefix}_${randomBytes(4).toString('hex')}` with a `femme_` prefix. */
const SCRATCH_DATABASE = /^femme_[a-z0-9_]+_[0-9a-f]{8}$/;

const NO_DATABASE_COMMANDS = new Set(['generate', 'format', 'validate', 'version', 'help', '-v', '--version', '-h', '--help']);

/** The only commands allowed on an explicitly approved non-test database. */
export const APPROVED_DATABASE_COMMANDS = Object.freeze(['migrate deploy', 'migrate status', 'migrate resolve']);

/** True for femme_test and for scratch test databases. */
export function isTestDatabase(name) {
  return APPROVED_TEST_DATABASES.includes(name) || SCRATCH_DATABASE.test(name);
}

/**
 * The Prisma command in `argv` (process.argv of the Prisma CLI): the first
 * word, plus the subcommand for `migrate` and `db`. Unknown shapes are treated
 * as needing a database (fail closed).
 *
 * @param {readonly string[]} argv
 * @returns {{ name: string, needsDatabase: boolean }}
 */
export function prismaCommand(argv) {
  const args = argv.slice(2);
  const first = args[0];
  if (first === undefined) return { name: 'help', needsDatabase: false };
  if (NO_DATABASE_COMMANDS.has(first)) return { name: first, needsDatabase: false };
  if ((first === 'migrate' || first === 'db') && args[1] !== undefined && !args[1].startsWith('-')) {
    return { name: `${first} ${args[1]}`, needsDatabase: true };
  }
  return { name: first, needsDatabase: true };
}

/**
 * Returns the DATABASE_URL a Prisma command may use, or undefined for a
 * command that needs no database; throws when the command must not run.
 *
 * @param {{ argv?: readonly string[], env?: Record<string, string | undefined> }} [options]
 * @returns {string | undefined}
 */
export function guardPrismaDatabase({ argv = process.argv, env = process.env } = {}) {
  const command = prismaCommand(argv);
  if (!command.needsDatabase) return env.DATABASE_URL || undefined;

  let name;
  try {
    name = databaseNameOf(env.DATABASE_URL);
  } catch (error) {
    throw new Error(`Prisma ${command.name} refused: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (isTestDatabase(name)) return env.DATABASE_URL;

  if (env[APPROVAL_VARIABLE] !== name) {
    throw new Error(
      `Prisma ${command.name} refused: database "${name || '(none)'}" is not approved. Test databases (femme_test and scratch databases) are approved; ` +
        `any other database must be named in ${APPROVAL_VARIABLE} for that run (backend/README.md, "Database commands").`,
    );
  }
  if (!APPROVED_DATABASE_COMMANDS.includes(command.name)) {
    throw new Error(
      `Prisma ${command.name} refused: it never runs against a non-test database ("${name}"); only ${APPROVED_DATABASE_COMMANDS.join(', ')} may, with approval.`,
    );
  }
  return env.DATABASE_URL;
}
