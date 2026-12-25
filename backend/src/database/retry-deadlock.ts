import { describeDatabaseError } from '../observability/database-errors.js';

const DEADLOCK = '40P01';
const MAX_ATTEMPTS = 3;

/**
 * Runs a transaction again when PostgreSQL cancelled it to end a deadlock, for
 * example a delete that met the commit of a finding calculated from the same
 * record. The database has undone everything by then, so nothing is written
 * twice. Any other error is passed on at once, and so is a third deadlock.
 */
export async function retryDeadlock<T>(run: () => Promise<T>, wait: (ms: number) => Promise<unknown> = (ms) => new Promise((done) => setTimeout(done, ms))): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS || !(error instanceof Error) || describeDatabaseError(error).sqlState !== DEADLOCK) throw error;
      await wait(attempt * 25 + Math.random() * 25);
    }
  }
}
