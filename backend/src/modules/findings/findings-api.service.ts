import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { RuleRegistryService } from '../governance/rules/rule-registry.service.js';
import { DISCOVERY_ANALYSIS_KEY, RELATIONSHIP_ANALYSIS_KEY } from './findings.constants.js';
import { parseSearch } from '../pattern-discovery/discovery-contract.js';
import { searchModeNow } from '../pattern-discovery/eligibility.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import { FindingEvidenceService } from './evidence/finding-evidence.service.js';
import { FindingsReadService, type FindingView, type ListFindingsFilter } from './findings-read.service.js';

/**
 * Patient-facing reads of her own findings (plan §4, D10). Findings are derived from her records and are
 * owner-only: the owner is always the authenticated account, never a request parameter, and there is no
 * share, no staff and no write path. Reading is authorised under her own health-management consent and the
 * intelligence-insights scope. A stale finding is returned with `status: STALE` and `current: false`; it is
 * never presented as current (OPS-030).
 */
@Injectable()
export class FindingsApiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly reads: FindingsReadService,
    private readonly evidence: FindingEvidenceService,
    private readonly rules: RuleRegistryService,
  ) {}

  private async authorize(userId: string, resourceType: string, resourceId: string): Promise<void> {
    const decision = await this.prisma.$transaction((tx) =>
      this.accessControl.authorize(tx, {
        actorId: userId,
        ownerId: userId,
        resourceType,
        resourceId,
        action: 'READ',
        requiredScope: 'INTELLIGENCE_INSIGHTS',
        purpose: 'PERSONAL_HEALTH_MANAGEMENT',
      }),
    );
    if (!decision.authorized) throw new ForbiddenException('Unable to access findings');
  }

  /**
   * A relationship finding is shown only while the relationship it used is approved and its evidence stands (M11.4,
   * plan §4.3), and a discovery finding only as below. Either is kept, and is in her export; it is not listed or
   * answered for.
   */
  private async shown(userId: string, views: FindingView[]): Promise<FindingView[]> {
    const ref = (rule: { key: string; version: number }) => `${rule.key}@${rule.version}`;
    let out = views;
    if (out.some((view) => view.analysisKey === RELATIONSHIP_ANALYSIS_KEY)) {
      const standing = new Set((await this.rules.approvedRelationships()).filter((rule) => !rule.evidenceRetired).map(ref));
      out = out.filter((view) => view.analysisKey !== RELATIONSHIP_ANALYSIS_KEY || view.rules.every((rule) => standing.has(ref(rule))));
    }
    if (out.some((view) => view.analysisKey === DISCOVERY_ANALYSIS_KEY)) {
      // shown only while she has the search on, and only under the definition approved now (M11.6)
      const on = (await this.prisma.patternSearchSetting.count({ where: { userId } })) > 0;
      const definition = on ? await this.rules.approvedMethod(DISCOVERY_ANALYSIS_KEY) : null;
      // nor when she is no longer one of those searched: statement withdrawn, a later period, an undated pregnancy
      const parsed = definition && !definition.evidenceRetired ? parseSearch(definition.requiredInputs, definition.parameters) : null;
      const mode = parsed?.ok ? await searchModeNow(this.prisma, userId, parsed.spec, new Date().toISOString().slice(0, 10)) : null;
      const standing = mode !== null ? ref(definition!) : null;
      // and not while her consent for it is withdrawn (amendment 2, B9)
      out = out.filter((view) => view.analysisKey !== DISCOVERY_ANALYSIS_KEY || (!view.permissionWithdrawn && view.rules.every((rule) => ref(rule) === standing) && ((view.dataQuality as { mode?: string } | null)?.mode ?? 'PAST_MENOPAUSE') === mode));
    }
    return out;
  }

  private async one(userId: string, id: string): Promise<FindingView> {
    const [view] = await this.shown(userId, [await this.reads.get(userId, id)]);
    if (!view) throw new NotFoundException('Finding not found');
    return view;
  }

  async list(userId: string, filter: ListFindingsFilter): Promise<FindingView[]> {
    await this.authorize(userId, 'FINDING_COLLECTION', userId);
    return this.shown(userId, await this.reads.list(userId, filter));
  }

  async get(userId: string, id: string): Promise<FindingView> {
    await this.authorize(userId, 'FINDING', id);
    return this.one(userId, id);
  }

  /**
   * The data of a doctor report's section on analytical evidence (M11.4, CLN-026): the nine elements of each current
   * finding she could open herself. There is no route; the report is M9.3.
   */
  async evidenceSection(userId: string) {
    await this.authorize(userId, 'FINDING_COLLECTION', userId);
    // a pattern found by searching is no medical evidence: it is not part of what a report shares (M11.6, D8)
    const current = (await this.shown(userId, await this.reads.list(userId, { status: 'CURRENT', take: 100 }))).filter((view) => view.analysisKey !== DISCOVERY_ANALYSIS_KEY);
    const section = [];
    for (const finding of current.sort((a, b) => a.analysisKey.localeCompare(b.analysisKey) || a.subjectKey.localeCompare(b.subjectKey) || a.id.localeCompare(b.id))) {
      section.push(await this.evidence.answer(userId, finding, await this.shown(userId, await this.reads.history(userId, finding.id))));
    }
    return { findings: section };
  }

  /** M11.4: the nine elements of one finding's evidence, hers alone. */
  async evidenceOf(userId: string, id: string, after?: string) {
    await this.authorize(userId, 'FINDING', id);
    const finding = await this.one(userId, id);
    return this.evidence.answer(userId, finding, await this.shown(userId, await this.reads.history(userId, id)), after);
  }

  async history(userId: string, id: string): Promise<FindingView[]> {
    await this.authorize(userId, 'FINDING', id);
    await this.one(userId, id);
    return this.shown(userId, await this.reads.history(userId, id));
  }
}
