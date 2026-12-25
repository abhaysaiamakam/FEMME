export const OUTBOX_POLL_INTERVAL_MS = 1_500;
export const OUTBOX_BATCH_SIZE = 20;
export const OUTBOX_LEASE_MS = 90_000;
export const OUTBOX_MAX_ATTEMPTS = 12;
/** A publisher that has not finished by then counts as failed (retry with backoff); one hung publisher must not stall the relay. */
export const OUTBOX_PUBLISH_TIMEOUT_MS = 30_000;

export const OUTBOX_TYPE_PATTERN = /^[a-z][a-z0-9_.-]{0,63}$/;
export const OUTBOX_KEY_PATTERN = /^[A-Za-z0-9_.:@-]{1,200}$/;
export const OUTBOX_FIELD_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
