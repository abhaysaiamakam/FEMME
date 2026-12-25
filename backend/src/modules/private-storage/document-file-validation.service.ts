import {
  BadRequestException,
  Inject,
  Injectable,
} from '@nestjs/common';

import {
  open,
  rm,
  stat,
} from 'node:fs/promises';

import {
  PRIVATE_DOCUMENT_STORAGE,
  getMaximumDocumentSizeBytes,
} from './private-storage.constants.js';

import type {
  PrivateDocumentStorage,
  StoredPrivateDocument,
  SupportedDocumentMimeType,
} from './private-storage.types.js';

import { MalwareScanner } from './scanning/malware-scanner.service.js';

@Injectable()
export class DocumentFileValidationService {
  constructor(
    @Inject(PRIVATE_DOCUMENT_STORAGE)
    private readonly storage: PrivateDocumentStorage,
    private readonly scanner: MalwareScanner = new MalwareScanner(),
  ) {}

  private async detectMimeType(
    filePath: string,
  ): Promise<SupportedDocumentMimeType> {
    const file = await open(filePath, 'r');

    try {
      const header = Buffer.alloc(12);

      const { bytesRead } = await file.read(
        header,
        0,
        header.length,
        0,
      );

      const bytes = header.subarray(0, bytesRead);

      // PDF: %PDF-
      if (
        bytes.length >= 5 &&
        bytes.subarray(0, 5).toString('ascii') === '%PDF-'
      ) {
        return 'application/pdf';
      }

      // JPEG: FF D8 FF
      if (
        bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
      ) {
        return 'image/jpeg';
      }

      // PNG: 89 50 4E 47 0D 0A 1A 0A
      const pngSignature = Buffer.from([
        0x89, 0x50, 0x4e, 0x47,
        0x0d, 0x0a, 0x1a, 0x0a,
      ]);

      if (
        bytes.length >= 8 &&
        bytes.subarray(0, 8).equals(pngSignature)
      ) {
        return 'image/png';
      }

      // WebP: RIFF .... WEBP
      if (
        bytes.length >= 12 &&
        bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
        bytes.subarray(8, 12).toString('ascii') === 'WEBP'
      ) {
        return 'image/webp';
      }

      throw new BadRequestException(
        'Unsupported document format. Upload a valid PDF, JPEG, PNG or WebP file.',
      );
    } finally {
      await file.close();
    }
  }

  /** `allowed` narrows what is accepted (M12.2: a photograph is only ever an image); without it any supported document is. */
  async validateAndStore(
    uploadedFile: Express.Multer.File,
    allowed?: readonly SupportedDocumentMimeType[],
  ): Promise<StoredPrivateDocument> {
    if (!uploadedFile?.path) {
      throw new BadRequestException(
        'A document file is required',
      );
    }

    try {
      const fileInfo = await stat(uploadedFile.path);

      if (!fileInfo.isFile() || fileInfo.size <= 0) {
        throw new BadRequestException(
          'The uploaded document is empty or invalid',
        );
      }

      if (
        fileInfo.size > getMaximumDocumentSizeBytes()
      ) {
        throw new BadRequestException(
          'The uploaded document exceeds the permitted size',
        );
      }

      const mimeType =
        await this.detectMimeType(uploadedFile.path);

      if (allowed && !allowed.includes(mimeType)) {
        throw new BadRequestException('This kind of file is not accepted here');
      }

      // Before anything is stored (M5.1).
      await this.scanner.assertAcceptable(uploadedFile.path);

      return await this.storage.store(
        uploadedFile.path,
        mimeType,
      );
    } finally {
      // The storage adapter moves successful uploads into
      // private storage. This removes rejected or leftover
      // staging files.
      await rm(uploadedFile.path, {
        force: true,
      }).catch(() => undefined);
    }
  }
}