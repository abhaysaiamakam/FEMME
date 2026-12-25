/** DD-050 (D8). */
export const GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;
export const REMINDER_BEFORE_MS = 24 * 60 * 60 * 1000;
export const CONFIRMATION_PHRASE = 'DELETE MY ACCOUNT';
export const DELETION_QUEUE = 'data-rights-sweep';
export const SWEEP_JOB = 'sweep';
export const SWEEP_EVERY_MS = 60_000;
export const OPEN_STATUSES = ['REQUESTED', 'SCHEDULED', 'BLOCKED', 'EXECUTING', 'FAILED'] as const;
export const STORAGE_DELETE_EVENT = 'storage.delete';
