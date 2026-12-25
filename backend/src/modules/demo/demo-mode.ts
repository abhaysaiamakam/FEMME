/**
 * Demonstration mode (H0, D1). FEMME can be run for a demonstration with its governed content approved by made-up reviewers
 * (the owner's decision of 2026-12-18 and the hackathon-mode decision). That is only ever acceptable on a database that holds made-up data,
 * so this mode **refuses to start anywhere else**: not in production, not against the development database, not against an unnamed one.
 */
export const DEMO_SETTING = 'FEMME_DEMO';
export const DEMO_HEADER = 'X-Femme-Demonstration';
export const DEMO_HEADER_VALUE = 'not-clinically-reviewed';

const ALLOWED_DATABASE = /^femme_(demo|test|scratch)(_[a-z0-9]+)?$/;

/** The one check before anything is written: the database named in the URL must be a demonstration, test or scratch database. */
export function assertDemoDatabase(databaseUrl: string | undefined): string {
  if (!databaseUrl) throw new Error('DEMO_REFUSED: no database is configured');
  let name: string;
  try { name = decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//, '')); } catch { throw new Error('DEMO_REFUSED: the database address cannot be read'); }
  if (!ALLOWED_DATABASE.test(name)) throw new Error(`DEMO_REFUSED: "${name}" is not a demonstration, test or scratch database`);
  return name;
}

export function demoEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env[DEMO_SETTING] === 'on';
}

/**
 * A demonstration copy that sends no email at all: a new account is ready at once and nothing is delivered. It counts only together with
 * demonstration mode, which refuses to start on any database that is not made for made-up data; anywhere else the setting does nothing.
 */
export const DEMO_NO_EMAIL_SETTING = 'FEMME_DEMO_NO_EMAIL';
export function demoWithoutEmail(env: Record<string, string | undefined> = process.env): boolean {
  return demoEnabled(env) && env[DEMO_NO_EMAIL_SETTING] === 'on';
}

/** Throws when demonstration mode is on and the environment is not one where it may run; does nothing when it is off. */
export function assertDemoRuntime(env: Record<string, string | undefined> = process.env): void {
  if (!demoEnabled(env)) return;
  if (env.NODE_ENV !== 'development' && env.NODE_ENV !== 'test') throw new Error(`DEMO_REFUSED: ${DEMO_SETTING}=on is allowed only when NODE_ENV is development or test`);
  assertDemoDatabase(env.DATABASE_URL);
}
