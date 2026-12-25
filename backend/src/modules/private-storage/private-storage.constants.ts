import path from 'node:path';

export const PRIVATE_DOCUMENT_STORAGE = Symbol(
  'PRIVATE_DOCUMENT_STORAGE',
);

export function getPrivateStorageRoot(): string {
  const configuredRoot =
    process.env.FEMME_PRIVATE_STORAGE_ROOT?.trim();

  return path.resolve(
    process.cwd(),
    configuredRoot || '.femme-private-storage',
  );
}

export function getPrivateStorageStagingDirectory(): string {
  return path.join(getPrivateStorageRoot(), '.staging');
}

export function getMaximumDocumentSizeBytes(): number {
  const configuredValue =
    process.env.FEMME_MAX_DOCUMENT_SIZE_BYTES;

  const value = configuredValue
    ? Number(configuredValue)
    : 25 * 1024 * 1024;

  if (
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > 100 * 1024 * 1024
  ) {
    throw new Error(
      'FEMME_MAX_DOCUMENT_SIZE_BYTES must be between 1 byte and 100 MiB',
    );
  }

  return value;
}