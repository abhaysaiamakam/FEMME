export const EXPORT_QUEUE = 'data-export';
export const EXPORT_JOB = 'build-export';
export const EXPORT_REQUESTED_EVENT = 'export.requested';
/** D6. */
export const EXPORT_LIFETIME_MS = 24 * 60 * 60 * 1000;
export const EXPORT_SCHEMA_VERSION = 1;
export const EXPORT_ATTEMPTS = 3;
export const EXPORT_PAGE = 2_000;
/** The whole export reads one snapshot of the database, so its files agree with each other. */
export const EXPORT_TRANSACTION_TIMEOUT_MS = 15 * 60 * 1000;
