import { NothingToKeep, type AnalysisRunInput, type AnalysisRunOutput, type JsonObject, type ServiceAnalysisDefinition } from '../../findings/analysis-definition.js';
import type { Contributor, ServiceTrace } from '../../findings/evidence/types.js';
import { RELATIONSHIP_ANALYSIS_KEY } from '../../findings/findings.constants.js';
import { readColumns, recordedAt, type CrossConditionDataLayer } from '../cross-condition-data-layer.service.js';
import { DATASET_PURPOSE } from '../cross-condition.constants.js';
import type { CxiDataset, SourceRow } from '../dataset.types.js';
import { READABLE_DOMAINS } from '../domain-registry.js';
import { dayInterval } from '../time-alignment.js';
import { exclusionFor } from '../trust-filter.js';
import { assess } from './eligibility.js';
import { computeFeatures, eventsOf } from './features.js';
import type { CrossConditionFeatureEngine } from './feature-engine.service.js';
import type { RelationshipCatalog } from './relationship-catalog.service.js';
import { parseInput, type RelationshipSpec } from './relationship-contract.js';

export const RELATIONSHIP_FINDING_TYPE = 'relationship';

/**
 * The first day anything this relationship is about was recorded: its window starts there and ends on the evaluation
 * date, so that days before she recorded any of it are not counted as days observed.
 */
export function firstRecordedDay(spec: RelationshipSpec, dataset: CxiDataset): string | null {
  const days = spec.inputs.flatMap((input) =>
    input.domain === 'cycles'
      ? dataset.spans.flatMap((span) => (span.domain === 'cycles' && span.start ? [dayInterval(span.start).first] : []))
      : eventsOf(input, dataset).map((event) => event.first),
  );
  return days.sort()[0] ?? null;
}

/** The domains whose recorded starts an analysis divides or compares at. */
function changeDomains(spec: RelationshipSpec): string[] {
  return spec.analyses.flatMap((analysis) => (analysis.type === 'before-after' ? [analysis.change] : analysis.type === 'recurrence' ? (analysis.changes ?? []) : []));
}

/** Which records the features counted, and which of the relationship's records they did not, with why. */
export function relationshipTrace(spec: RelationshipSpec, dataset: CxiDataset, rows: ReadonlyMap<string, readonly SourceRow[]>, window: { from: string; to: string }): ServiceTrace {
  const counted: ServiceTrace['counted'] = [];
  const excluded: ServiceTrace['excluded'] = [];
  const used = new Set<string>();
  const granted = new Set(READABLE_DOMAINS.filter((domain) => rows.has(domain.table)).flatMap((domain) => [...domain.scopes]));
  const inputDomains = READABLE_DOMAINS.filter((domain) => spec.inputs.some((input) => input.domain === domain.key));

  for (const input of spec.inputs) {
    const table = READABLE_DOMAINS.find((domain) => domain.key === input.domain)!.table;
    // the same events, window and order that the engine's own input counts use
    for (const event of eventsOf(input, dataset)) {
      if (event.last < window.from || event.first > window.to) continue;
      counted.push({ table, recordId: event.id, count: input.name, unit: counted.length + 1 });
      used.add(`${table}:${event.id}`);
      for (const other of event.also ?? []) {
        counted.push({ table, recordId: other, count: 'linking', unit: 0 });
        used.add(`${table}:${other}`);
      }
    }
  }
  // periods, pregnancies and contraception place the events in her cycle; they add to no number
  for (const span of dataset.spans) {
    if (!['cycles', 'pregnancy', 'contraception'].includes(span.domain) || used.has(`${span.source.table}:${span.source.id}`)) continue;
    counted.push({ table: span.source.table, recordId: span.source.id, count: 'linking', unit: 0 });
    used.add(`${span.source.table}:${span.source.id}`);
  }
  // what a finding counts beside its inputs, or divides at, is shown too: it adds to no number
  for (const name of spec.analyses.flatMap((analysis) => ('alsoRecorded' in analysis ? (analysis.alsoRecorded ?? []) : []))) {
    const named = parseInput(name);
    if ('problem' in named) continue;
    const table = READABLE_DOMAINS.find((domain) => domain.key === named.domain)!.table;
    for (const event of eventsOf(named, dataset)) {
      if (event.last < window.from || event.first > window.to || used.has(`${table}:${event.id}`)) continue;
      counted.push({ table, recordId: event.id, count: 'linking', unit: 0 });
      used.add(`${table}:${event.id}`);
    }
  }
  const changes = changeDomains(spec);
  for (const span of dataset.spans) {
    if (!changes.includes(span.domain) || used.has(`${span.source.table}:${span.source.id}`)) continue;
    counted.push({ table: span.source.table, recordId: span.source.id, count: 'linking', unit: 0 });
    used.add(`${span.source.table}:${span.source.id}`);
  }
  for (const domain of inputDomains) {
    for (const row of rows.get(domain.table) ?? []) {
      const id = row.id as string;
      if (used.has(`${domain.table}:${id}`)) continue;
      excluded.push({ table: domain.table, recordId: id, reason: exclusionFor(domain.table, row, granted) ?? 'NOT_THIS_INPUT' });
    }
  }
  // a set-aside record matters only where it could have been an input, or could have placed an event
  const tables = READABLE_DOMAINS.filter((domain) => inputDomains.includes(domain) || domain.key === 'cycles').map((domain) => domain.table);
  return { counted, excluded, tables };
}

/** A relationship trace as contributors: a `linking` record adds to no number. */
export function relationshipContributors(trace: ServiceTrace): Contributor[] {
  return [
    ...trace.counted.map((item): Contributor => ({ table: item.table, recordId: item.recordId, role: 'COUNTED', reason: null, count: item.count, unit: item.count === 'linking' ? null : item.unit })),
    ...trace.excluded.map((item): Contributor => ({ table: item.table, recordId: item.recordId, role: 'LEFT_OUT', reason: item.reason, count: null, unit: null })),
  ];
}

/**
 * A stored relationship finding (M11.4, stage C; plan §4.3). The subject is the relationship's key. Every gate is checked
 * when it is computed: an approved version in effect with its evidence not retired, her consent for cross-condition
 * analysis, permission to read every input, and the relationship's own minimum. If any is not met nothing is written.
 * The numbers are the engine's own, under the M11.3 restrictions; this adds no method.
 */
export function createRelationshipFindingAnalysis(layer: CrossConditionDataLayer, catalog: RelationshipCatalog, engine: CrossConditionFeatureEngine): ServiceAnalysisDefinition {
  const eligible = async (key: string, reports: Parameters<typeof assess>[1], evaluationDate: string) =>
    (await catalog.eligible(reports, evaluationDate)).find((item) => item.relationship.key === key);

  return {
    key: RELATIONSHIP_ANALYSIS_KEY,
    version: 1,
    runner: 'SERVICE',
    contentClass: 'ANALYTICAL_OBSERVATION',
    findingTypes: [RELATIONSHIP_FINDING_TYPE],
    purpose: DATASET_PURPOSE,
    scopes: ['INTELLIGENCE_INSIGHTS'],
    rules: [],
    contractFixtures: ['cross-condition'],

    async plan(userId, { subjectKey }, evaluationDate) {
      if (!subjectKey) return null;
      const access = await layer.permitted(userId);
      if (!access) return null;
      const item = await eligible(subjectKey, access.reports, evaluationDate);
      if (item?.status !== 'RUNNABLE') return null;
      return {
        rules: [{ key: item.relationship.key, version: item.relationship.version }],
        collect: async (context) => {
          for (const domain of access.domains) await context.readTable(domain.table, { columns: readColumns(domain) });
        },
      };
    },

    collect: async () => {
      throw new Error('A relationship finding is collected from its plan');
    },

    async runAsync(input: AnalysisRunInput, trace): Promise<AnalysisRunOutput> {
      const rows = new Map(input.tables.map((table) => [table.table as string, table.rows as SourceRow[]]));
      const window = { from: '1900-01-01', to: input.evaluationDate };
      const dataset = layer.assemble(rows, window, input.evaluationDate);
      const item = await eligible(input.subjectKey, dataset.quality.domains, input.evaluationDate);
      if (item?.status !== 'RUNNABLE' || item.relationship.version !== input.rules[0]?.version) throw new NothingToKeep();
      const from = firstRecordedDay(item.spec, dataset);
      if (from === null) throw new NothingToKeep();
      const covered = { from, to: input.evaluationDate };
      // below the relationship's own minimum, nothing is asked of the service and nothing is kept
      if (computeFeatures(item.spec, dataset, covered, input.evaluationDate).status !== 'COMPUTED') throw new NothingToKeep();
      const ran = await engine.one(item, dataset, covered, input.evaluationDate, recordedAt(rows));
      // a result with a part missing is not stored: the job is tried again
      if (ran.analyses.some((analysis) => analysis.status === 'UNAVAILABLE')) throw new Error('CROSS_CONDITION_ANALYSES_UNAVAILABLE');
      trace?.(relationshipTrace(item.spec, dataset, rows, covered));

      const coarse = ran.features.inputs.some((counts) => counts.coarseDate > 0);
      return {
        outcome: 'RESULT',
        // the record-by-record features are not copied: the records are in the evidence
        result: JSON.parse(JSON.stringify({ relationship: ran.relationship, window: covered, inputs: ran.features.inputs, completeCycles: ran.features.completeCycles, analyses: ran.analyses, recordedOnTime: ran.recordedOnTime })) as JsonObject,
        dataQuality: { completeCycles: ran.features.completeCycles, reviewOverdue: ran.reviewOverdue },
        missingInformation: [...(coarse ? ['DATES_ONLY_TO_MONTH_OR_YEAR'] : []), ...new Set(ran.analyses.flatMap((analysis) => analysis.reason ?? []))],
        limitations: [...new Set(['COUNTS_ONLY_WHAT_SHE_RECORDED', ...ran.analyses.flatMap((analysis) => analysis.limitations)])],
        uncertainty: { level: 'UNKNOWN' },
      };
    },
  };
}
