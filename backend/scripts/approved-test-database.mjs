// Approved test databases for schema checks (TD-57).
//
// Schema checks may run only against a database named here. Adding a name is
// a governance change: it needs the owner's approval and a test. The
// development database is never approved. Messages name the database only,
// never the URL, because the URL carries a password.

export const APPROVED_TEST_DATABASES = Object.freeze(['femme_test']);

/**
 * The database name in a PostgreSQL URL. Throws (naming no part of the URL,
 * which carries a password) when the value is missing or not a PostgreSQL URL.
 * There is no fallback to .env or to any default.
 *
 * @param {string | undefined} url
 * @returns {string}
 */
export function databaseNameOf(url) {
  if (typeof url !== 'string' || url.trim() === '') {
    throw new Error(
      `DATABASE_URL is not set. There is no fallback to .env; set it to an approved test database (${APPROVED_TEST_DATABASES.join(', ')}).`,
    );
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL.');
  }
  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error('DATABASE_URL is not a PostgreSQL URL.');
  }
  return decodeURIComponent(parsed.pathname.replace(/^\//, ''));
}

/**
 * Returns the database name from a PostgreSQL URL when it is an approved test
 * database; throws otherwise.
 *
 * @param {string | undefined} url
 * @returns {string}
 */
export function approvedTestDatabase(url) {
  const name = databaseNameOf(url);
  if (!APPROVED_TEST_DATABASES.includes(name)) {
    throw new Error(
      `Database "${name || '(none)'}" is not an approved test database (approved: ${APPROVED_TEST_DATABASES.join(', ')}).`,
    );
  }
  return name;
}
