import { ForbiddenException, Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, type AiCategory, type AiRetention } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { ConsentService } from '../consent/consent.service.js';
import { CONSENT_PURPOSES, type ConsentPurposeDefinition } from '../consent/consent-purposes.js';
import { AI_CATEGORY_CATALOGUE, AVAILABLE_AI_CATEGORIES, DEFAULT_AI_CATEGORIES } from './ai-categories.js';
import { DEFAULT_AI_RETENTION } from './ai-retention.js';
import { AiRetentionService } from './ai-retention.service.js';

export interface AiSettingsChange {
  retention?: AiRetention;
  memoryEnabled?: boolean;
  /** The kinds of records FEMME AI may use. An empty list means none. */
  categories?: AiCategory[];
}

/**
 * Her AI choices (M13.1). How long conversations are kept; whether FEMME AI may remember (needs her memory consent to turn on); and
 * which kinds of her records it may use (needs her category consent to choose). Owner only. `allowedCategories` and `memoryAllowed` are
 * what the orchestrator will ask (M13.2): consent is checked at use, so withdrawing it stops use at once.
 */
@Injectable()
export class AiSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audits: AuditService,
    private readonly retention: AiRetentionService,
    private readonly consent: ConsentService,
  ) {}

  private async granted(userId: string, purpose: ConsentPurposeDefinition): Promise<boolean> {
    return (await this.consent.checkConsent(userId, purpose.consentType, purpose.key)).authorized;
  }

  async get(userId: string) {
    const row = await this.prisma.aiSetting.findUnique({ where: { userId } });
    return {
      retention: row?.retention ?? DEFAULT_AI_RETENTION,
      isDefault: row === null,
      memoryEnabled: row?.memoryEnabled ?? false,
      categoriesChosen: row?.categoriesChosen ?? false,
      categories: row?.categoriesChosen ? row.categories : [...DEFAULT_AI_CATEGORIES],
      catalogue: AI_CATEGORY_CATALOGUE,
    };
  }

  /** The kinds of record FEMME AI may use for her right now: none without both her AI consent and her category consent. */
  async allowedCategories(userId: string): Promise<AiCategory[]> {
    if (!(await this.granted(userId, CONSENT_PURPOSES.AI_HEALTH_ASSISTANCE)) || !(await this.granted(userId, CONSENT_PURPOSES.AI_CATEGORY_ACCESS))) return [];
    // a kind withheld from FEMME AI is never allowed, whatever she recorded
    return (await this.get(userId)).categories.filter((category) => AVAILABLE_AI_CATEGORIES.includes(category));
  }

  /** Whether FEMME AI may use what it remembers about her right now. */
  async memoryAllowed(userId: string): Promise<boolean> {
    const row = await this.prisma.aiSetting.findUnique({ where: { userId }, select: { memoryEnabled: true } });
    if (!row?.memoryEnabled) return false;
    return (await this.granted(userId, CONSENT_PURPOSES.AI_HEALTH_ASSISTANCE)) && (await this.granted(userId, CONSENT_PURPOSES.AI_MEMORY_RETENTION));
  }

  /** A shorter retention takes effect at once. Turning memory on or choosing categories needs the matching consent; turning memory off never does. */
  async update(userId: string, change: AiSettingsChange) {
    if (change.memoryEnabled === true && !(await this.granted(userId, CONSENT_PURPOSES.AI_MEMORY_RETENTION))) throw new ForbiddenException('AI memory needs your consent first');
    if (change.categories !== undefined && !(await this.granted(userId, CONSENT_PURPOSES.AI_CATEGORY_ACCESS))) throw new ForbiddenException('Choosing categories needs your consent first');
    const categories = change.categories === undefined ? undefined : [...new Set(change.categories)];
    await this.prisma.$transaction(async (tx) => {
      const data = {
        ...(change.retention !== undefined ? { retention: change.retention } : {}),
        ...(change.memoryEnabled !== undefined ? { memoryEnabled: change.memoryEnabled } : {}),
        ...(categories !== undefined ? { categories, categoriesChosen: true } : {}),
      };
      await tx.aiSetting.upsert({ where: { userId }, create: { userId, ...data }, update: data });
      const changed = [...(change.retention !== undefined ? ['retention'] : []), ...(change.memoryEnabled !== undefined ? ['memory'] : []), ...(categories !== undefined ? ['categories'] : [])];
      await this.audits.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'AI_SETTING', resourceId: null, metadata: { operation: 'ai_setting_changed', changed: changed.join(',') } }, tx);
    });
    if (change.retention !== undefined) await this.retention.purgeForUser(userId);
    return this.get(userId);
  }
}
