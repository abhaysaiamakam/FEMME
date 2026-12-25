/** A data key as stored in a file's header: which master key wrapped it, and the wrapped bytes. */
export interface WrappedDataKey {
  keyId: string;
  wrapped: Buffer;
}

/**
 * Holds the master keys (ADR-075). The master key never leaves the provider, so a cloud key service
 * can replace the environment-variable one without changing the file format.
 */
export interface StorageKeyProvider {
  /** The master key new files are wrapped with. */
  readonly activeKeyId: string;
  /** `context` is authenticated, not stored: unwrapping needs the same bytes. */
  wrap(dataKey: Buffer, context: (keyId: string) => Buffer): Promise<WrappedDataKey>;
  unwrap(key: WrappedDataKey, context: Buffer): Promise<Buffer>;
}
