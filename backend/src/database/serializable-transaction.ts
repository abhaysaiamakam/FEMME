import { ServiceUnavailableException } from '@nestjs/common';

import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from './prisma/prisma.service.js';

const MAX_ATTEMPTS = 3;

/**
 * Runs `operation` in a SERIALIZABLE transaction, retrying serialization
 * conflicts (P2034) up to three times before answering 503 (ADR-024).
 * Use it for security state changes that must not interleave with a
 * concurrent refresh, sign-in or authorisation.
 */
export async function runSerializable<T>(
  prisma: PrismaService,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
  conflictMessage = 'The change could not be completed. Please retry.',
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      const conflict =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2034';

      if (!conflict) {
        throw error;
      }

      if (attempt >= MAX_ATTEMPTS) {
        throw new ServiceUnavailableException(conflictMessage);
      }
    }
  }
}
