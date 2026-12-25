import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { statedRegion } from '../health-profile/stated-region.js';
import { CONTENT_SERVING_SETTING } from '../governance/content-serving.guard.js';
import { ContentServingService } from '../governance/content-serving.service.js';
import { HELP_KEY_PREFIX, isCurrent, parseHelpResource } from './help-resource.js';

export const DEFAULT_REGION = 'in';
const EXPIRING_WITHIN_DAYS = 30;

export interface HelpAnswer {
  notice: 'FEMME_IS_NOT_AN_EMERGENCY_SERVICE';
  region: string;
  language: string;
  state: 'VERIFIED' | 'NONE_VERIFIED';
  resources: Array<{ key: string; review: unknown; service: string; contact: string; hours: string | null; officialPage: string; checkedOn: string; expiresOn: string }>;
  /** Named so she knows it is not being offered. Never with a number, link or address (H4). */
  unavailable: Array<{ service: string; status: 'EXPIRED' | 'UNAVAILABLE' }>;
}

/**
 * Help resources as they stand now (M3.4 D8; M10.8 H1 to H11). Only approved, published content that passes `help-resource/1`
 * and whose check has not expired is offered. Nothing is cached, so a withdrawn resource is gone at the next request (H8).
 */
@Injectable()
export class HelpResourcesService {
  constructor(
    private readonly content: ContentServingService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  protected today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  async answer(region: string, language: string): Promise<HelpAnswer> {
    const empty: HelpAnswer = { notice: 'FEMME_IS_NOT_AN_EMERGENCY_SERVICE', region, language, state: 'NONE_VERIFIED', resources: [], unavailable: [] };
    if (this.config.get<string>(CONTENT_SERVING_SETTING) !== 'enabled') return empty;
    const prefix = `${HELP_KEY_PREFIX}${region}-`;
    const today = this.today();
    const served = new Set<string>();
    for (const item of await this.content.byKeyPrefix(prefix, language)) {
      const parsed = parseHelpResource(item.key, item.body, today);
      if (!parsed.ok || parsed.resource.language !== language) continue;
      served.add(item.key);
      const { service, contact, hours, officialPage, checkedOn, expiresOn } = parsed.resource;
      if (isCurrent(parsed.resource, today)) empty.resources.push({ key: item.key, review: item.review, service, contact, hours: hours ?? null, officialPage, checkedOn, expiresOn });
      else empty.unavailable.push({ service, status: 'EXPIRED' });
    }
    for (const item of await this.published(prefix, language)) {
      if (served.has(item.key)) continue;
      const parsed = parseHelpResource(item.key, item.body, today);
      if (parsed.ok) empty.unavailable.push({ service: parsed.resource.service, status: 'UNAVAILABLE' });
    }
    return { ...empty, state: empty.resources.length ? 'VERIFIED' : 'NONE_VERIFIED' };
  }

  /** Whether any resource for the region is verified now, in any language it was published in (H10). */
  async hasVerified(region: string = DEFAULT_REGION): Promise<boolean> {
    const languages = await this.prisma.contentItem.findMany({
      where: { key: { startsWith: `${HELP_KEY_PREFIX}${region}-` } },
      select: { language: true },
      distinct: ['language'],
    });
    for (const { language } of languages) if ((await this.answer(region, language)).state === 'VERIFIED') return true;
    return false;
  }

  /** What every PMDD answer carries (S1). Her stated country (India by default) and her chosen language; never guessed. */
  async noticeFor(userId: string) {
    const [stated, preference] = await Promise.all([
      statedRegion(this.prisma, userId),
      this.prisma.userPreferences.findUnique({ where: { userId }, select: { language: true } }),
    ]);
    const region = stated ?? DEFAULT_REGION;
    const helpState = preference?.language ? (await this.answer(region, preference.language)).state : ('NONE_VERIFIED' as const);
    return { notice: 'FEMME_IS_NOT_AN_EMERGENCY_SERVICE' as const, region, helpState, help: '/health/safety/help' as const };
  }

  /** For staff (H7): published resources whose check ends within 30 days, or has ended. */
  async expiring() {
    const today = this.today();
    const limit = new Date(Date.parse(`${today}T00:00:00Z`) + EXPIRING_WITHIN_DAYS * 86_400_000).toISOString().slice(0, 10);
    const rows = await this.prisma.contentVersion.findMany({
      where: { status: 'PUBLISHED', contentItem: { key: { startsWith: HELP_KEY_PREFIX } } },
      select: { body: true, contentItem: { select: { key: true, language: true } } },
    });
    return rows
      .flatMap((row) => {
        const parsed = parseHelpResource(row.contentItem.key, row.body, today);
        if (!parsed.ok || parsed.resource.expiresOn > limit) return [];
        const { service, region, checkedOn, expiresOn } = parsed.resource;
        return [{ key: row.contentItem.key, region, language: row.contentItem.language, service, checkedOn, expiresOn, expired: expiresOn < today }];
      })
      .sort((a, b) => (a.expiresOn < b.expiresOn ? -1 : 1));
  }

  /** The last version of each help key that was ever published, so that a withdrawn one can be named. */
  private async published(prefix: string, language: string) {
    const rows = await this.prisma.contentVersion.findMany({
      where: { publishedAt: { not: null }, contentItem: { key: { startsWith: prefix }, language } },
      orderBy: { number: 'desc' },
      select: { body: true, contentItem: { select: { key: true } } },
      take: 200,
    });
    const latest = new Map<string, string>();
    for (const row of rows) if (!latest.has(row.contentItem.key)) latest.set(row.contentItem.key, row.body);
    return [...latest].map(([key, body]) => ({ key, body }));
  }
}
