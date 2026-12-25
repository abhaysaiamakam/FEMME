import { Injectable } from '@nestjs/common';

import { MedicalDocumentsService } from '../../medical-documents/medical-documents.service.js';
import type { Candidate, SupportRef } from '../candidate.js';
import type { RefState } from '../policy/support.js';
import type { ProactiveProvider, ProviderContext } from '../provider.js';
import { dayOf, daysBetween, statesFromList, tryBuild } from './util.js';

interface DocRow { id: string; status?: string; updatedAt?: unknown; uploadedAt?: unknown }

/**
 * A document waiting for her review (M14.4 D17; PRO-040): only that it is waiting and for how long, never its type, its name or a value in it.
 * Reads through the documents service she already uses; withdrawn the moment she confirms it (its status leaves "awaiting review").
 */
@Injectable()
export class DocumentsProvider implements ProactiveProvider {
  readonly id = 'documents';
  readonly domain = 'DOCUMENTS' as const;
  readonly kinds = ['DOCUMENT_REVIEW_PENDING'] as const;

  constructor(private readonly documents: MedicalDocumentsService) {}

  private async waiting(userId: string): Promise<DocRow[]> {
    const page = (await this.documents.listMyDocuments(userId, { status: 'AWAITING_REVIEW', limit: 50 } as never)) as unknown as { data: DocRow[] };
    return page.data;
  }

  async detect(ctx: ProviderContext): Promise<Candidate[]> {
    const out: Candidate[] = [];
    for (const row of await this.waiting(ctx.userId)) {
      const since = dayOf(row.updatedAt ?? row.uploadedAt);
      if (!since) continue;
      const days = daysBetween(since, ctx.now);
      if (days < ctx.cfg.thresholds.documentReviewPendingDays) continue;
      const candidate = tryBuild({
        kind: 'DOCUMENT_REVIEW_PENDING', subjectKey: `document:${row.id}`, supportClass: 'OPEN_RECORD', support: [{ type: 'DOCUMENT', id: row.id }],
        validFrom: ctx.now, validUntil: new Date(ctx.now.getTime() + 14 * 86_400_000), whyCode: 'DOCUMENT_WAITING', params: { days: Math.min(days, 365) },
        signals: { strength: 70, novelty: 60, actionability: 90, ageDays: days }, inputKey: `${row.id}:${Math.floor(days / 7)}`,
      });
      if (candidate) out.push(candidate);
    }
    return out;
  }

  async states(userId: string, support: readonly SupportRef[]): Promise<Map<string, RefState>> {
    if (!support.some((ref) => ref.type === 'DOCUMENT')) return new Map();
    return statesFromList(support, 'DOCUMENT', new Map((await this.waiting(userId)).map((row) => [row.id, { open: true }])), true);
  }
}
