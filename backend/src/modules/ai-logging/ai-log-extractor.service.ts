import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AiGateway } from '../ai-platform/ai-gateway.service.js';
import { extractionRequest, groundProposals, parseProposal } from './ai-log-extraction.js';
import type { ReadDraft, ReaderContext } from './ai-log-reader.js';
import { findTimes } from './ai-log-time.js';

export type ExtractionOutcome = 'OK' | 'UNAVAILABLE' | 'REJECTED';

/**
 * Asks a model to point at the words of a statement (M13.5 stage C). The model is told only her one message and the list of kinds: no
 * record, no earlier answer, no name (the gateway removes what names her and checks again). Its reply must be the closed format and every
 * part must be her own words, read by FEMME; otherwise it counts for nothing. When the model cannot answer, FEMME's own reader has
 * already done what it can: logging does not depend on a model.
 */
@Injectable()
export class AiLogExtractor {
  private readonly logger = new Logger(AiLogExtractor.name);

  constructor(
    private readonly gateway: AiGateway,
    private readonly prisma: PrismaService,
  ) {}

  async propose(userId: string, conversationId: string, text: string, context: ReaderContext): Promise<{ entries: ReadDraft[]; outcome: ExtractionOutcome; dropped: number }> {
    const request = extractionRequest(text);
    let raw: string;
    try {
      const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } }).catch(() => null);
      raw = (await this.gateway.complete(userId, { ...request, conversationId, knownIdentifiers: [userId, user?.email].filter((value): value is string => typeof value === 'string' && value.length > 1) })).text;
    } catch (error) {
      this.logger.warn({ msg: 'ai logging: the model could not read the statement', error: error instanceof Error ? error.name : 'unknown' });
      return { entries: [], outcome: 'UNAVAILABLE', dropped: 0 };
    }
    const proposals = parseProposal(raw);
    if (!proposals) return { entries: [], outcome: 'REJECTED', dropped: 0 };
    const today = findTimes('today', context.now, context.zone)[0]?.date;
    const entries = groundProposals(proposals, text, context, today);
    return { entries, outcome: 'OK', dropped: proposals.length - entries.length };
  }
}
