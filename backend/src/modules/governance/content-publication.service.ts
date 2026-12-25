import { ConflictException, ForbiddenException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, StaffRole, type Prisma } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type { StaffPrincipal } from '../staff/staff-auth.guard.js';
import { contentFlags, isServable } from './content-flags.js';
import { wordingProblems } from './content-wording.js';
import { HELP_KEY_PREFIX, isCurrent, parseHelpResource } from '../safety/help-resource.js';
import { guarded } from './governance-errors.js';
import type { RuleReferenceDto } from './governance.dto.js';
import { ContentRuleLinks } from './rules/content-rule-links.service.js';

type Tx = Prisma.TransactionClient;

/** D5: publishing is off unless this is set, until clinical reviewers exist (DD-047, R-33). */
export const CONTENT_PUBLISHING_SETTING = 'FEMME_CONTENT_PUBLISHING';

const include = { evidence: { select: { evidenceSourceId: true } } };
const conflict = (error: string, message: string) => new ConflictException({ statusCode: HttpStatus.CONFLICT, error, message });
const forbidden = (error: string, message: string) => new ForbiddenException({ statusCode: HttpStatus.FORBIDDEN, error, message });

/**
 * Publication, retirement and rule citations (M3.2 stage B; GOV-010, GOV-035, GOV-041; D4 to D8). Nothing here serves a
 * patient: that is stage C, after the owner's review gate.
 */
@Injectable()
export class ContentPublicationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly config: ConfigService,
    private readonly rules: ContentRuleLinks,
  ) {}

  /** APPROVED to PUBLISHED. The item's currently published version is retired in the same transaction (D8). */
  publish(staff: StaffPrincipal, itemId: string, versionId: string, reason: string) {
    this.requireReviewerRole(staff);
    if (this.config.get<string>(CONTENT_PUBLISHING_SETTING) !== 'enabled') {
      throw conflict('CONTENT_PUBLISHING_DISABLED', 'Publishing is switched off in this environment.');
    }
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        // one publication of an item at a time
        await tx.$queryRaw`SELECT "id" FROM "ContentItem" WHERE "id" = ${itemId} FOR UPDATE`;
        const current = await this.lock(tx, itemId, versionId);
        if (current.status !== 'APPROVED') throw conflict('CONTENT_VERSION_INVALID_TRANSITION', 'Only an approved version can be published.');
        if (current.authorId === staff.staffId) throw forbidden('CONTENT_PUBLISHER_IS_AUTHOR', 'The author cannot publish their own text.');
        const text = await tx.contentVersion.findUniqueOrThrow({ where: { id: versionId }, select: { title: true, body: true } });
        const wording = wordingProblems(text.title, text.body);
        if (wording.length) throw conflict('CONTENT_WORDING_NOT_ALLOWED', `The text has wording that is not published (${wording.join(', ')}). Draft a new version.`);
        // M10.8 H1, H7: a help resource must name its service, official page, checker and a check of at most six months.
        const { key } = await tx.contentItem.findUniqueOrThrow({ where: { id: itemId }, select: { key: true } });
        if (key.startsWith(HELP_KEY_PREFIX)) {
          const help = parseHelpResource(key, text.body, new Date().toISOString().slice(0, 10));
          if (help.ok && !isCurrent(help.resource, new Date().toISOString().slice(0, 10))) throw conflict('CONTENT_HELP_RESOURCE_INVALID', 'The check of this help resource has expired. Verify it again and draft a new version.');
          if (!help.ok) throw conflict('CONTENT_HELP_RESOURCE_INVALID', `The text is not a help resource that can be published (${help.problems.join(', ')}). Draft a new version.`);
        }
        const retiredSources = await tx.contentVersionEvidence.count({ where: { contentVersionId: versionId, evidenceSource: { status: 'RETIRED' } } });
        if (retiredSources) throw conflict('CONTENT_SOURCE_RETIRED', 'A cited source has been retired. Draft a new version.');
        // G1: it could not be served, and publishing it would take down what is served now
        if (await this.rules.anyRetired(tx, versionId)) throw conflict('CONTENT_RULE_RETIRED', 'A cited rule has been retired. Draft a new version.');
        // G2: what has been published is never replaced by something older
        const newer = await tx.contentVersion.count({ where: { contentItemId: itemId, number: { gt: current.number }, publishedAt: { not: null } } });
        if (newer) throw conflict('CONTENT_VERSION_SUPERSEDED', 'A newer version has already been published. Draft a new version.');
        const previous = await tx.contentVersion.findFirst({ where: { contentItemId: itemId, status: 'PUBLISHED' }, select: { id: true, number: true } });
        if (previous) {
          await tx.contentVersion.update({ where: { id: previous.id }, data: { status: 'RETIRED', retiredAt: new Date(), retiredById: staff.staffId, retiredReason: `Replaced by version ${current.number}` } });
          await this.audit(tx, staff, previous.id, 'content_version_replaced', reason, { contentItemId: itemId, replacedBy: versionId });
        }
        const version = await tx.contentVersion.update({ where: { id: versionId }, data: { status: 'PUBLISHED', publishedAt: new Date(), publishedById: staff.staffId }, include });
        await this.audit(tx, staff, versionId, 'content_version_published', reason, { contentItemId: itemId });
        return version;
      }),
    );
  }

  /** APPROVED or PUBLISHED to RETIRED. Works with publishing switched off: taking content away is always possible. */
  retire(staff: StaffPrincipal, itemId: string, versionId: string, reason: string) {
    this.requireReviewerRole(staff);
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await this.lock(tx, itemId, versionId);
        if (current.status !== 'APPROVED' && current.status !== 'PUBLISHED') throw conflict('CONTENT_VERSION_INVALID_TRANSITION', 'Only an approved or published version can be retired.');
        const version = await tx.contentVersion.update({ where: { id: versionId }, data: { status: 'RETIRED', retiredAt: new Date(), retiredById: staff.staffId, retiredReason: reason }, include });
        await this.audit(tx, staff, versionId, 'content_version_retired', reason, { contentItemId: itemId });
        return version;
      }),
    );
  }

  /** GOV-035: the author names the approved rule versions a draft relies on. */
  citeRules(staff: StaffPrincipal, itemId: string, versionId: string, rules: RuleReferenceDto[], reason: string) {
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await this.lock(tx, itemId, versionId);
        if (current.status !== 'DRAFT') throw conflict('CONTENT_VERSION_NOT_DRAFT', 'Only a draft can be changed.');
        if (current.authorId !== staff.staffId) throw forbidden('CONTENT_DRAFT_AUTHOR_ONLY', 'Only the author can change this draft.');
        const ids = new Set<string>();
        for (const rule of rules) {
          const id = await this.rules.approvedId(tx, rule.key, rule.version);
          if (!id) throw conflict('CONTENT_RULE_NOT_APPROVED', 'Only an approved rule version can be cited.');
          ids.add(id);
        }
        await tx.contentVersionRule.deleteMany({ where: { contentVersionId: versionId } });
        await tx.contentVersionRule.createMany({ data: [...ids].map((ruleVersionId) => ({ contentVersionId: versionId, ruleVersionId })) });
        const version = await tx.contentVersion.update({ where: { id: versionId }, data: { updatedAt: new Date() }, include });
        await this.audit(tx, staff, versionId, 'content_rules_cited', reason, { contentItemId: itemId, count: ids.size });
        return { ...version, rules: await this.rules.cited(tx, versionId) };
      }),
    );
  }

  /**
   * Published versions with what is wrong with each today and whether it may be served (D6, D7), newest first. A page of
   * `take`; the review report passes null for all of them.
   */
  async published(now = new Date(), take: number | null = 200, cursor?: string) {
    const versions = await this.prisma.contentVersion.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      ...(take === null ? {} : { take }),
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: {
        contentItem: { select: { key: true, language: true, healthDomain: true, contentClass: true } },
        evidence: { select: { evidenceSource: true } },
        reviews: { where: { decision: 'APPROVED' }, select: { sources: true } },
      },
    });
    const standing = await this.rules.standing(this.prisma, versions.map((version) => version.id));
    return versions.map((version) => {
      const flags = contentFlags({
        nextReviewDueOn: version.nextReviewDueOn,
        sources: version.evidence.map((cite) => cite.evidenceSource),
        reviewed: (version.reviews[0]?.sources ?? []) as Array<Record<string, unknown>>,
        rules: standing.get(version.id) ?? [],
      }, now);
      return {
        contentItemId: version.contentItemId,
        versionId: version.id,
        number: version.number,
        ...version.contentItem,
        publishedAt: version.publishedAt,
        nextReviewDueOn: version.nextReviewDueOn,
        flags,
        servable: isServable(flags),
      };
    });
  }

  // ------------------------------------------------------------------ internals

  private requireReviewerRole(staff: StaffPrincipal) {
    if (!staff.roles.includes(StaffRole.CLINICAL_REVIEWER)) {
      throw forbidden('CONTENT_REVIEW_ROLE_REQUIRED', 'Only a clinical reviewer can do this.');
    }
  }

  private async lock(tx: Tx, itemId: string, versionId: string) {
    const rows = await tx.$queryRaw<Array<{ status: string; authorId: string; number: number }>>`
      SELECT "status"::text AS "status", "authorId", "number" FROM "ContentVersion"
      WHERE "id" = ${versionId} AND "contentItemId" = ${itemId} FOR UPDATE`;
    if (!rows[0]) throw new NotFoundException('Content version not found');
    return rows[0];
  }

  private audit(tx: Tx, staff: StaffPrincipal, versionId: string, operation: string, reason: string, extra: Prisma.InputJsonObject) {
    return this.auditService.record(
      { subjectId: null, staffActorId: staff.staffId, action: AuditAction.UPDATE, resourceType: 'CONTENT_VERSION', resourceId: versionId, metadata: { operation, reason, ...extra } },
      tx,
    );
  }
}
