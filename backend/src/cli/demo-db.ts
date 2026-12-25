/**
 * The demonstration database (H0, D5).
 *
 *   node --env-file=.env.demo dist/cli/demo-db.js create    makes the database named in DATABASE_URL (empty)
 *   node --env-file=.env.demo dist/cli/demo-db.js drop      removes it (only a database named femme_demo or femme_demo_<suffix>)
 *
 * It connects to the server's maintenance database (`postgres`, or DEMO_ADMIN_DATABASE_URL) with the same role. The database it makes or
 * removes is always the one named in DATABASE_URL, and only a demonstration database: never femme_test and never the development database.
 * Migrations are applied with `npm run demo:db:migrate`; `npm run demo:reset` does all four steps.
 */
import { Pool } from 'pg';

import { assertDemoDatabase } from '../modules/demo/demo-mode.js';

const DROPPABLE = /^femme_demo(_[a-z0-9]+)?$/;

export function adminUrl(databaseUrl: string, override: string | undefined): string {
  if (override) return override;
  const url = new URL(databaseUrl);
  url.pathname = '/postgres';
  url.search = '';
  return url.toString();
}

export async function runDemoDb(command: string, env: Record<string, string | undefined> = process.env, out: (line: string) => void = (line) => process.stdout.write(`${line}\n`)): Promise<void> {
  if (env.FEMME_DEMO !== 'on') throw new Error('DEMO_REFUSED: set FEMME_DEMO=on (see .env.demo.example)');
  const name = assertDemoDatabase(env.DATABASE_URL);
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error('DEMO_REFUSED: unsafe database name');
  if (command !== 'create' && command !== 'drop') throw new Error('Usage: demo-db <create|drop>');
  if (!DROPPABLE.test(name)) throw new Error(`DEMO_REFUSED: "${name}" is not a database this command may ${command}; use femme_demo`);
  const pool = new Pool({ connectionString: adminUrl(env.DATABASE_URL as string, env.DEMO_ADMIN_DATABASE_URL), max: 1 });
  try {
    const exists = (await pool.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])).rowCount === 1;
    if (command === 'create') {
      if (exists) out(`${name} already exists; nothing changed.`);
      else { await pool.query(`CREATE DATABASE "${name}"`); out(`${name} created. Next: npm run demo:db:migrate, then npm run demo:load.`); }
    } else if (exists) {
      await pool.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      out(`${name} removed.`);
    } else out(`${name} does not exist; nothing changed.`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  runDemoDb(process.argv[2] ?? '').catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'demo database command failed'}\n`);
    process.exit(1);
  });
}
