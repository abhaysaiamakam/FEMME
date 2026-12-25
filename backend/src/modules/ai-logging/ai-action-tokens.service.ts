import { createHash, randomBytes } from 'node:crypto';

import { ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { AI_TOOLS } from '../ai-safety/ai-tools.js';
import { ACTION_KINDS, stillNeeded, type DraftFields, type DraftKind } from './ai-log-kinds.js';

/** How long a confirmation token lasts (plan D4). Engineering value. */
export const TOKEN_MINUTES = 5;

const sha = (value: string) => createHash('sha256').update(value).digest('hex');

/** The fields an action is made of, in a fixed order: what the token is bound to. Her words, flags and questions are not part of it. */
const IGNORED = new Set(['reviewed', 'asked', 'asking', 'notices', 'alsoMentioned', 'skipped', 'candidates']);
export function actionContentHash(kind: DraftKind, fields: DraftFields): string {
  const content = Object.fromEntries(Object.entries(fields).filter(([name, value]) => !IGNORED.has(name) && value !== undefined && value !== null).sort(([a], [b]) => a.localeCompare(b)));
  return sha(JSON.stringify({ kind, content }));
}

const refused = () => new ForbiddenException({ statusCode: 403, error: 'ACTION_TOKEN_INVALID', message: 'This action needs a valid confirmation from you. Confirm it again in the app.' });

/**
 * The confirmation token that lets one of FEMME AI's actions run (M13.6 D4, AI-070). It is issued only to her own signed-in request, to
 * a route the assistant does not reach; it is **bound to her, to one draft at one revision and to its exact content**; it is **single
 * use** (consumed in one atomic statement) and lasts five minutes. Only its hash is stored. Every way of failing answers the same, so
 * that nothing says which part was wrong; nothing here is ever given to a model, a trace or a log.
 */
@Injectable()
export class AiActionTokens {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
  ) {}

  now = () => new Date();

  /** Issued for a draft that is hers, pending, complete and at the revision she saw; any earlier token for it stops working. */
  async issue(userId: string, draftId: string, expectedRevision: number): Promise<{ token: string; expiresAt: string; minutes: number }> {
    const draft = await this.prisma.aiRecordDraft.findFirst({ where: { id: draftId, userId } });
    if (!draft) throw new NotFoundException('Draft not found');
    const policy = AI_TOOLS.find((tool) => tool.name === draft.kind);
    if (!policy || !ACTION_KINDS.has(draft.kind)) throw new UnprocessableEntityException({ statusCode: 422, error: 'ACTION_NOT_OFFERED', message: 'FEMME AI does not do this action.' });
    // a sensitive tool needs a step-up as well; none is built, so none is ever issued a token here
    if (policy.class !== 'ROUTINE' || policy.requiresStepUp) throw new ForbiddenException({ statusCode: 403, error: 'ACTION_NOT_OFFERED', message: 'FEMME AI does not do this action.' });
    if (draft.status !== 'PENDING' || draft.expiresAt <= this.now()) throw new UnprocessableEntityException({ statusCode: 422, error: 'DRAFT_NOT_PENDING', message: 'This entry is no longer waiting.' });
    if (draft.revision !== expectedRevision) throw new UnprocessableEntityException({ statusCode: 409, error: 'DRAFT_CHANGED', message: 'This entry changed since you saw it.' });
    const missing = stillNeeded(draft.kind, draft.fields as DraftFields);
    if (missing.length > 0) throw new UnprocessableEntityException({ statusCode: 422, error: 'DRAFT_INCOMPLETE', message: 'This entry is not complete yet.', missing });
    const token = randomBytes(32).toString('base64url');
    const created = this.now();
    await this.prisma.$transaction(async (tx) => {
      await tx.aiActionToken.deleteMany({ where: { draftId, usedAt: null } });
      await tx.aiActionToken.create({
        data: {
          userId, draftId, draftRevision: draft.revision, actionKind: draft.kind, actionClass: policy.class, createdAt: created,
          contentHash: actionContentHash(draft.kind, draft.fields as DraftFields), tokenHash: sha(token), expiresAt: new Date(created.getTime() + TOKEN_MINUTES * 60_000),
        },
      });
      await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.CREATE, resourceType: 'AI_ACTION_TOKEN', resourceId: draftId, metadata: { operation: 'ai_action_token_issued', kind: draft.kind } }, tx);
    });
    return { token, expiresAt: new Date(created.getTime() + TOKEN_MINUTES * 60_000).toISOString(), minutes: TOKEN_MINUTES };
  }

  /** Consumes the token for exactly this draft, at this revision, with exactly this content, for her. One atomic statement: a second use finds nothing. */
  async consume(userId: string, draft: { id: string; revision: number; kind: DraftKind; fields: DraftFields }, token: string | undefined): Promise<void> {
    const ok = typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);
    const used = ok
      ? await this.prisma.aiActionToken.updateMany({
          where: { tokenHash: sha(token), userId, draftId: draft.id, draftRevision: draft.revision, actionKind: draft.kind, contentHash: actionContentHash(draft.kind, draft.fields), usedAt: null, expiresAt: { gt: this.now() } },
          data: { usedAt: this.now() },
        })
      : { count: 0 };
    if (used.count !== 1) {
      await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'AI_ACTION_TOKEN', resourceId: draft.id, metadata: { operation: 'ai_action_token_refused', kind: draft.kind } });
      throw refused();
    }
    await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'AI_ACTION_TOKEN', resourceId: draft.id, metadata: { operation: 'ai_action_token_used', kind: draft.kind } });
  }

  /** Tokens past their time and a day more; the hourly pass calls it. */
  async purge(): Promise<number> {
    return (await this.prisma.aiActionToken.deleteMany({ where: { expiresAt: { lt: new Date(this.now().getTime() - 24 * 60 * 60_000) } } })).count;
  }
}
