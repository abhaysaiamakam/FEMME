
import { beforeAll } from 'vitest';
import pg from 'pg';

const EXPECTED_DATABASE = 'femme_test';
// Tests never share a server with this database (R-44).
const DEVELOPMENT_DATABASE = 'femme';

// Functional suites register and log in many accounts from 127.0.0.1;
// rate limiting is exercised by test/rate-limiting.e2e-spec.ts, which enables
// it explicitly with small limits and an isolated Redis key prefix.
process.env.RATE_LIMIT_ENABLED ??= 'false';

beforeAll(async () => {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error(
      'E2E safety check: DATABASE_URL is missing.',
    );
  }

  const parsedUrl = new URL(connectionString);
  const configuredDatabase = decodeURIComponent(
    parsedUrl.pathname.slice(1),
  );

  if (configuredDatabase !== EXPECTED_DATABASE) {
    throw new Error(
      `E2E refused to run. Expected ${EXPECTED_DATABASE}, received ${configuredDatabase}.`,
    );
  }

  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 5000,
  });

  try {
    await client.connect();

    const result = await client.query(
      'SELECT current_database() AS database',
    );

    if (result.rows[0]?.database !== EXPECTED_DATABASE) {
      throw new Error(
        'E2E connected to an unexpected database.',
      );
    }

    const shared = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [DEVELOPMENT_DATABASE],
    );

    if (shared.rows.length > 0) {
      throw new Error(
        `E2E refused to run: this server also holds the development database "${DEVELOPMENT_DATABASE}". ` +
          'Point DATABASE_URL in .env.e2e at the test server (docker compose service postgres-test, port 5434).',
      );
    }
  } finally {
    await client.end().catch(() => undefined);
  }
});
