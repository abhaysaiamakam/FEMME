export type StoredFileFault =
  /** The bytes are not in the encrypted format at all. */
  | 'NOT_ENCRYPTED'
  | 'UNSUPPORTED_VERSION'
  | 'HEADER_INVALID'
  /** No configured master key has the id the header names. */
  | 'UNKNOWN_KEY'
  /** The data key does not open: wrong master key, altered header, or a header of another file. */
  | 'KEY_UNWRAP_FAILED'
  /** The content was altered, cut short, extended, reordered or belongs to another file. */
  | 'INTEGRITY_FAILED';

/** Whether the stored bytes themselves are wrong, which trying again cannot fix (unlike a key that is not configured). */
export function isDamagedFile(error: unknown): boolean {
  return error instanceof StoredFileError && ['NOT_ENCRYPTED', 'HEADER_INVALID', 'INTEGRITY_FAILED'].includes(error.fault);
}

/** Why a stored file cannot be opened. The message is the code only: no paths, ids or key material. */
export class StoredFileError extends Error {
  constructor(readonly fault: StoredFileFault) {
    super(`STORED_FILE_${fault}`);
    this.name = 'StoredFileError';
  }
}
