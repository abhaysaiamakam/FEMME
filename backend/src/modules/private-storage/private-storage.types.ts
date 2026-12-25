import type { Readable } from 'node:stream';

export type SupportedDocumentMimeType =
  | 'application/pdf'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp';

export interface StoredPrivateDocument {
  storageKey: string;
  checksum: string;
  size: number;
  mimeType: SupportedDocumentMimeType;
}

export interface PrivateDocumentStorage {
  store(
    sourcePath: string,
    mimeType: SupportedDocumentMimeType,
  ): Promise<StoredPrivateDocument>;

  openReadStream(storageKey: string): Promise<Readable>;

  delete(storageKey: string): Promise<void>;
}