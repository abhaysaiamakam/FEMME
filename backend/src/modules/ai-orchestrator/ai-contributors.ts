import { Injectable } from '@nestjs/common';

import { AiMemoryService } from '../ai-platform/ai-memory.service.js';
import { PregnancyDatingService } from '../pregnancy-dating/pregnancy-dating.service.js';
import { cyclePositionFact } from './ai-cycle-position.js';
import { dataText, type AiFact } from './ai-facts.js';
import type { AiContextContributor, ContributorInput, ContributorResult } from './ai-contributor.js';
import { seriesFacts } from './ai-series.js';

/** What she asked FEMME AI to remember: only while memory is on and consented, the newest {@link MEMORY_FACTS}. */
export const MEMORY_FACTS = 20;

@Injectable()
export class MemoryContributor implements AiContextContributor {
  readonly id = 'memory';
  readonly origin = 'MEMORY' as const;
  readonly categories = null;
  constructor(private readonly memory: AiMemoryService) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    const remembered = await this.memory.list(input.userId);
    if (!remembered.inUse) return { facts: [] };
    return {
      facts: remembered.data.slice(-MEMORY_FACTS).map((item) => ({
        category: null,
        origin: 'MEMORY' as const,
        rank: 0 as const,
        domain: 'memory',
        kind: item.kind,
        text: `Memory (${item.kind.toLowerCase()}): '${dataText(item.text)}' (she asked FEMME AI to remember this)`,
        when: null,
        ref: { table: 'AiMemoryItem', id: item.id, revision: null },
        provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM' },
        flags: [],
      })),
    };
  }
}

/** The week, trimester and due date of each ongoing pregnancy, from the dating she entered: an estimate with its draft rules named. */
@Injectable()
export class PregnancyDatingContributor implements AiContextContributor {
  readonly id = 'pregnancy-dating';
  readonly origin = 'DERIVED' as const;
  readonly categories = ['PREGNANCY'] as const;
  constructor(private readonly pregnancies: PregnancyDatingService) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    const out: Array<Omit<AiFact, 'token'>> = [];
    const ongoing = input.raw.facts.filter((fact) => fact.ref.table === 'Pregnancy' && fact.flags.includes('OPEN_ENDED'));
    for (const record of ongoing) {
      const summary = await this.pregnancies.summary(input.userId, record.ref.id);
      if (summary.state === 'ENDED') continue;
      const rules = [summary.rules.version];
      if (summary.state === 'NO_BASIS') {
        out.push({ category: 'PREGNANCY', origin: 'DERIVED', rank: 0, domain: 'pregnancy-dating', kind: 'DATING', text: 'Pregnancy dating: no dating basis has been entered, so no week or due date is known', when: null, ref: record.ref, provenance: record.provenance, rules, flags: [] });
        continue;
      }
      const age = summary.gestationalAge!;
      out.push({
        category: 'PREGNANCY',
        origin: 'DERIVED',
        rank: 0,
        domain: 'pregnancy-dating',
        kind: 'DATING',
        text: `Pregnancy dating: week ${age.weeks} day ${age.days}, trimester ${summary.trimester}, estimated due date ${summary.estimatedDueDate} (an estimate from ${dataText(summary.method)}; the dating rules are a draft that no clinician has reviewed)`,
        when: null,
        ref: { table: 'PregnancyDating', id: summary.governing!.id, revision: null },
        provenance: { source: 'SYSTEM', verification: 'UNVERIFIED', inputChannel: 'SYSTEM' },
        rules,
        flags: [],
      });
    }
    return { facts: out };
  }
}

/** Descriptive series over her laboratory results, measurements and cycle lengths (amendment 1, D18). */
@Injectable()
export class SeriesContributor implements AiContextContributor {
  readonly id = 'series';
  readonly origin = 'SERIES' as const;
  readonly categories = ['LABS_AND_DOCUMENTS', 'MEASUREMENTS', 'REPRODUCTIVE'] as const;

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    if (!input.wide) return { facts: [] };
    return { facts: seriesFacts({ observations: input.wide.observations, spans: input.wide.spans, used: new Set(input.raw.used), question: input.question }) };
  }
}

/** Where she is in her cycle today, by the calendar's own rules (amendment 1, D19). */
@Injectable()
export class CyclePositionContributor implements AiContextContributor {
  readonly id = 'cycle-position';
  readonly origin = 'DERIVED' as const;
  readonly categories = ['REPRODUCTIVE'] as const;

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    if (!input.wide || !input.raw.used.includes('REPRODUCTIVE')) return { facts: [] };
    const pregnant = input.raw.used.includes('PREGNANCY') ? input.raw.facts.find((fact) => fact.ref.table === 'Pregnancy' && fact.flags.includes('OPEN_ENDED')) : undefined;
    const position = cyclePositionFact({
      today: input.raw.today,
      cycles: input.wide.spans,
      pregnancyOngoing: input.raw.used.includes('PREGNANCY') ? pregnant !== undefined : null,
      ...(pregnant ? { pregnancyRef: pregnant.ref } : {}),
      estimates: input.findings.estimates,
    });
    return { facts: position ? [position] : [] };
  }
}
