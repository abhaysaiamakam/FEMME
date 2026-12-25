import { Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { contentFlags, isServable, type ContentFlag } from './content-flags.js';
import { ContentRuleLinks } from './rules/content-rule-links.service.js';

/** The warnings a reader is given (G3, D6, D7). Codes only: no wording is authored here. */
const READER_WARNINGS: readonly ContentFlag[] = ['REVIEW_OVERDUE', 'SOURCE_ASSESSMENT_LAPSED', 'SOURCE_CHANGED_SINCE_REVIEW'];

const SOURCE_FIELDS = ['type', 'title', 'publisher', 'edition', 'reference', 'publicationYear'] as const;

const day = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

const include = {
  contentItem: { select: { key: true, language: true, healthDomain: true, contentClass: true } },
  evidence: { select: { evidenceSource: true } },
  reviews: { where: { decision: 'APPROVED' as const }, select: { bodySha256: true, sources: true } },
};

/**
 * Published content for a signed-in reader (M3.2 stage C; GOV-010, GOV-023/036; D10, D11). Only a published version with
 * an approving review record of exactly its text, no retired source and no retired rule is ever returned. Nothing about
 * what she reads is stored, audited or logged, nothing is personalised, and no other language is substituted.
 */
@Injectable()
export class ContentServingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: ContentRuleLinks,
  ) {}

  async list(query: { language: string; healthDomain?: string; limit?: number; cursor?: string }) {
    const limit = query.limit ?? 20;
    const rows = await this.prisma.contentVersion.findMany({
      where: this.servableWhere({ language: query.language, ...(query.healthDomain ? { healthDomain: query.healthDomain } : {}), ...(query.cursor ? { key: { gt: query.cursor } } : {}) }),
      orderBy: { contentItem: { key: 'asc' } },
      take: limit + 1,
      include,
    });
    const page = rows.slice(0, limit);
    const items = await this.present(page);
    return {
      data: items.map(({ body: _body, sources: _sources, ...summary }) => summary),
      nextCursor: rows.length > limit ? page[page.length - 1].contentItem.key : null,
    };
  }

  async get(key: string, language: string) {
    const row = await this.prisma.contentVersion.findFirst({ where: this.servableWhere({ key, language }), include });
    const [item] = row ? await this.present([row]) : [];
    if (!item) throw new NotFoundException('Content not found');
    return item;
  }

  /** A short, named set of published items, such as the help resources of one region (M3.4). */
  async byKeyPrefix(prefix: string, language: string) {
    const rows = await this.prisma.contentVersion.findMany({
      where: this.servableWhere({ key: { startsWith: prefix }, language }),
      orderBy: { contentItem: { key: 'asc' } },
      take: 50,
      include,
    });
    return this.present(rows);
  }

  private servableWhere(item: Prisma.ContentItemWhereInput): Prisma.ContentVersionWhereInput {
    return {
      status: 'PUBLISHED',
      contentItem: { ...item, contentClass: { not: 'CLINICAL_CONCLUSION' } },
      evidence: { none: { evidenceSource: { status: 'RETIRED' } } },
      reviews: { some: { decision: 'APPROVED' } },
      rules: this.rules.noneRetired(),
    };
  }

  private async present(rows: Array<Prisma.ContentVersionGetPayload<{ include: typeof include }>>) {
    const standing = await this.rules.standing(this.prisma, rows.map((row) => row.id));
    return rows.flatMap((row) => {
      // GOV-036: the label exists only through a review record of exactly this text; no column sets it
      const approval = row.reviews.find((review) => review.bodySha256 === row.bodySha256);
      const reviewed = (approval?.sources ?? []) as Array<Record<string, unknown>>;
      const flags = contentFlags({ nextReviewDueOn: row.nextReviewDueOn, sources: row.evidence.map((cite) => cite.evidenceSource), reviewed, rules: standing.get(row.id) ?? [] });
      if (!approval || !isServable(flags)) return [];
      return [{
        ...row.contentItem,
        version: row.number,
        title: row.title,
        body: row.body,
        publishedAt: row.publishedAt,
        review: { clinicallyReviewed: true, lastReviewedOn: day(row.lastReviewedOn), nextReviewDueOn: day(row.nextReviewDueOn) },
        // as the reviewer read them, so that a later edit of a source reaches no reader unreviewed
        sources: reviewed.map((source) => Object.fromEntries(SOURCE_FIELDS.map((field) => [field, source[field] ?? null]))),
        warnings: flags.filter((flag) => READER_WARNINGS.includes(flag)),
      }];
    });
  }
}
