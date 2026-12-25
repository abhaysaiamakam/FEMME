import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Patch,
  Query,
  Req,
  Res,
  Body,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  StreamableFile,
} from '@nestjs/common';
import {
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ReviewDocumentObservationDto,
} from './dto/review-document-observation.dto.js';
import {
  DocumentProcessingService,
} from '../document-processing/document-processing.service.js';
import type {
  Request,
  Response,
} from 'express';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { IdempotencyService, IdempotentCreate, idempotentRequest } from '../idempotency/idempotency.service.js';

import { JwtAuthGuard } from '../authentication/guards/jwt-auth.guard.js';

import {
  MedicalDocumentUploadInterceptor,
} from '../private-storage/document-upload.config.js';

import {
  StagedUploadCleanupInterceptor,
} from '../private-storage/staged-upload-cleanup.interceptor.js';

import {
  CreateMedicalDocumentDto,
} from './dto/create-medical-document.dto.js';

import {
  ListMedicalDocumentsDto,
} from './dto/list-medical-documents.dto.js';
import { AcceptDateSuggestionDto } from './dto/accept-date-suggestion.dto.js';
import { AcceptTypeSuggestionDto } from './dto/accept-type-suggestion.dto.js';
import { ChangeDocumentTypeDto } from './dto/change-document-type.dto.js';
import { LinkInteractionDto } from './dto/link-interaction.dto.js';

import {
  MedicalDocumentsService,
} from './medical-documents.service.js';

interface AuthenticatedRequest extends Request {
  user: {
    userId: string;
    email: string;
    sessionId: string;
  };
}

@Controller('health/documents')
@UseGuards(JwtAuthGuard)
export class MedicalDocumentsController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly documentProcessingService: DocumentProcessingService,
    private readonly medicalDocumentsService: MedicalDocumentsService,
  ) {}

  @Post()
  @IdempotentCreate()
  @UseInterceptors(
    MedicalDocumentUploadInterceptor,
    StagedUploadCleanupInterceptor,
  )
  async uploadDocument(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateMedicalDocumentDto,
    @UploadedFile() file: Express.Multer.File,
  ) {
    // The request hash covers the form fields and the file's digest, size
    // and type (ADR-054); it is computed only when a key is sent.
    const upload = req.headers['idempotency-key'] === undefined || !file?.path
      ? undefined
      : { sha256: await sha256OfFile(file.path), size: file.size, mimeType: file.mimetype };
    return this.idempotency.run(
      idempotentRequest(req, 'POST /health/documents', 'MedicalDocument', {}, { fields: dto, file: upload }),
      (claim) => this.medicalDocumentsService.createDocument(req.user.userId, dto, file, claim),
      (id) => this.medicalDocumentsService.getDocument(req.user.userId, id),
    );
  }
  @Post(':id/process')
@HttpCode(HttpStatus.ACCEPTED)
requestDocumentProcessing(
  @Req() req: AuthenticatedRequest,
  @Param('id') documentId: string,
) {
  return this.documentProcessingService.requestProcessing(
    req.user.userId,
    documentId,
  );
}
  @Get()
  listMyDocuments(
    @Req() req: AuthenticatedRequest,
    @Query() filters: ListMedicalDocumentsDto,
  ) {
    return this.medicalDocumentsService.listMyDocuments(
      req.user.userId,
      filters,
    );
  }

  @Get('shared/:ownerId')
  listSharedDocuments(
    @Req() req: AuthenticatedRequest,
    @Param('ownerId') ownerId: string,
    @Query() filters: ListMedicalDocumentsDto,
  ) {
    return this.medicalDocumentsService.listSharedDocuments(
      req.user.userId,
      ownerId,
      filters,
    );
  }

  @Get(':id/download')
  async downloadDocument(
    @Req() req: AuthenticatedRequest,
    @Param('id') documentId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result =
      await this.medicalDocumentsService.getDocumentDownload(
        req.user.userId,
        documentId,
      );

    response.set({
      'Content-Type': result.mimeType,
      'Content-Length': result.fileSize,
      'Content-Disposition':
        `attachment; filename="${result.downloadFilename}"`,
      'Cache-Control': 'private, no-store, max-age=0',
      Pragma: 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });

    return new StreamableFile(result.stream);
  }

  /** Permanent: the document, what was read from it and the file (M2.7, D23). Confirmed results stay. */
  @Delete(':id')
  deleteDocument(@Req() req: AuthenticatedRequest, @Param('id') documentId: string) {
    return this.medicalDocumentsService.deleteDocument(req.user.userId, documentId);
  }

  @Get(':id')
  getDocument(
    @Req() req: AuthenticatedRequest,
    @Param('id') documentId: string,
  ) {
    return this.medicalDocumentsService.getDocument(
      req.user.userId,
      documentId,
    );
  }

  /** M5.5 (DOC-008): the history of this document, oldest first. Owner only. */
  @Get(':id/events')
  getDocumentEvents(@Req() req: AuthenticatedRequest, @Param('id') documentId: string) {
    return this.medicalDocumentsService.getDocumentEvents(req.user.userId, documentId);
  }

  @Get(':id/observations')
getDocumentObservations(
  @Req() req: AuthenticatedRequest,
  @Param('id') documentId: string,
) {
  return this.medicalDocumentsService.getDocumentObservations(
    req.user.userId,
    documentId,
  );
}

@Post(':id/observations/:observationId/review')
@HttpCode(HttpStatus.OK)
reviewDocumentObservation(
  @Req() req: AuthenticatedRequest,
  @Param('id') documentId: string,
  @Param('observationId') observationId: string,
  @Body() dto: ReviewDocumentObservationDto,
) {
  return this.medicalDocumentsService.reviewDocumentObservation(
    req.user.userId,
    documentId,
    observationId,
    dto,
  );
}
  @Patch(':id/interaction')
  linkInteraction(
    @Req() req: AuthenticatedRequest,
    @Param('id') documentId: string,
    @Body() dto: LinkInteractionDto,
  ) {
    return this.medicalDocumentsService.linkInteraction(req.user.userId, documentId, dto.healthEventId);
  }

  /** Owner only (M5.2). The type is hers: nothing else changes it. */
  @Patch(':id/type')
  changeType(
    @Req() req: AuthenticatedRequest,
    @Param('id') documentId: string,
    @Body() dto: ChangeDocumentTypeDto,
  ) {
    return this.medicalDocumentsService.changeType(req.user.userId, documentId, dto);
  }

  /** Owner only (M5.2): the one way a suggestion changes a type. */
  @Post(':id/type-suggestion/accept')
  @HttpCode(HttpStatus.OK)
  acceptTypeSuggestion(
    @Req() req: AuthenticatedRequest,
    @Param('id') documentId: string,
    @Body() dto: AcceptTypeSuggestionDto,
  ) {
    return this.medicalDocumentsService.acceptTypeSuggestion(req.user.userId, documentId, dto.type);
  }

  /** Owner only (M5.3): the one way a printed date becomes the document's date. Sets that date and nothing else. */
  @Post(':id/date-suggestions/accept')
  @HttpCode(HttpStatus.OK)
  acceptDateSuggestion(
    @Req() req: AuthenticatedRequest,
    @Param('id') documentId: string,
    @Body() dto: AcceptDateSuggestionDto,
  ) {
    return this.medicalDocumentsService.acceptDateSuggestion(req.user.userId, documentId, dto);
  }

  @Delete(':id/type-suggestion')
  dismissTypeSuggestion(
    @Req() req: AuthenticatedRequest,
    @Param('id') documentId: string,
  ) {
    return this.medicalDocumentsService.dismissTypeSuggestion(req.user.userId, documentId);
  }

  @Patch(':id/archive')
  archiveDocument(
    @Req() req: AuthenticatedRequest,
    @Param('id') documentId: string,
  ) {
    return this.medicalDocumentsService.archiveDocument(
      req.user.userId,
      documentId,
    );
  }
}

async function sha256OfFile(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}
