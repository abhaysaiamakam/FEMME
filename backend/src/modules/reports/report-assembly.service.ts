import { Injectable } from '@nestjs/common';

import { ConditionRecordsService } from '../condition-modules/condition-records.service.js';
import { CycleRecordsService } from '../cycle-records/cycle-records.service.js';
import { ExperienceContextService } from '../experience/experience-context.service.js';
import { FertilityRecordsService } from '../fertility/fertility-records.service.js';
import { FindingsReadService } from '../findings/findings-read.service.js';
import { HealthEventsService } from '../health-events/health-events.service.js';
import { HealthProfileService } from '../health-profile/health-profile.service.js';
import { ProfileSectionsService } from '../health-profile/sections/profile-sections.service.js';
import { LabHistoryService } from '../laboratory-results/lab-history.service.js';
import { MeasurementsService } from '../measurements/measurements.service.js';
import { MedicalConditionsService } from '../medical-conditions/medical-conditions.service.js';
import { MedicalDocumentsService } from '../medical-documents/medical-documents.service.js';
import { MedicationsService } from '../medications/medications.service.js';
import { PregnancyDatingService } from '../pregnancy-dating/pregnancy-dating.service.js';
import { todayIn } from '../pregnancy-dating/pregnancy-dating-summary.js';
import { SymptomEntriesService } from '../symptom-entries/symptom-entries.service.js';
import {
  LIMITS, MODEL_VERSION, SECTION_KEYS, SECTION_CATALOGUE, plainWords, provenanceLabel,
  type Block, type ChartSpec, type Line, type Point, type ProvenanceLabel, type Purpose, type ReportLanguage, type ReportModel, type ReportSection, type Row, type SectionKey, type Source,
} from './report-model.js';
import { UNTESTED } from './report-layout.js';

export interface Selection {
  purpose: Purpose;
  sections: SectionKey[];
  range: { from: string | null; to: string | null };
  language: ReportLanguage;
  includeIdentity: boolean;
  /** Pregnancy records that ended otherwise than in a birth appear only if she chose them (CLN-042). */
  includeLoss: boolean;
  reason: string | null;
  questions: string[];
  appointmentDate: string | null;
  /** Item keys and `section:KEY` she removed in the preview. */
  removed: string[];
}

type Rec = Record<string, unknown>;
const day = (value: unknown): string | null => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (value && typeof value === 'object' && typeof (value as Rec).value === 'string') return day((value as Rec).value);
  return null;
};
const text = (value: unknown, max = 80): string => (typeof value === 'string' ? plainWords(value, max) : typeof value === 'number' || typeof value === 'boolean' ? plainWords(String(value), max) : '');
const prov = (row: Rec) => provenanceLabel({ source: row.source as string, verification: row.verification as string, inputChannel: row.inputChannel as string });
const inRange = (value: string | null, range: Selection['range']): boolean => value === null || ((range.from === null || value >= range.from) && (range.to === null || value <= range.to));
const IGNORED = new Set(['id', 'userId', 'revision', 'source', 'verification', 'inputChannel', 'createdAt', 'updatedAt', 'lastCorrectedAt', 'revisionMarker', 'revisionBaselineLegacy', 'customTextNormalized', 'assessment']);
/** The plain values of a record, for a table cell: only short text, in the order it has them. Never a note, never a long free text. */
const summarise = (row: Rec, take = 3): string => Object.entries(row).filter(([key, value]) => !IGNORED.has(key) && typeof value === 'string' && value.length > 0 && value.length <= 60 && !/^\d{4}-\d{2}-\d{2}T/.test(value) && !/^c[a-z0-9]{20,}$/.test(value) && !key.endsWith('Id') && !/notes?|description|text/i.test(key)).slice(0, take).map(([, value]) => plainWords(value as string, 60)).join(' · ');

/** A stored number as she wrote it: the database gives an exact decimal object, not a plain number. */
const amount = (value: unknown): string => (value && typeof value === 'object' ? plainWords(String(value as { toString(): string }), 40) : text(value, 40));
/** What a measurement line says: always the number with its unit. */
export const measurementText = (m: Rec): string => [amount(m.value), m.systolic && m.diastolic ? `${amount(m.systolic)}/${amount(m.diastolic)}` : '', text(m.unit)].filter(Boolean).join(' ');
/** What a family history line says: who, and what they had. Her note is never in it. */
export const familyText = (f: Rec): string => {
  const who = text(f.relativeDetail) || text(f.relative).toLowerCase().replace(/_/g, ' ');
  return `${who}: ${text(f.conditionText)}${typeof f.onsetAgeYears === 'number' ? `, from age ${f.onsetAgeYears}` : ''}`;
};

const AROUND: Record<string, string> = { 'cycle-headache': 'headaches around her period', 'cycle-migraine-episodes': 'migraine attacks around her period', 'cycle-pelvic-pain': 'pelvic pain around her period', 'low-mood-late-luteal': 'low mood before her period', 'headache-period-with-sleep-and-water': 'headaches around her period, next to sleep and water' };
/** What was compared, in words, and what was counted when it was. A comparison that was only laid side by side says so. */
export function findingText(f: { subjectKey: string; analysisKey: string; computedAt: string; result: unknown }): string {
  const subject = AROUND[f.subjectKey] ?? text(f.subjectKey || f.analysisKey, 70).replace(/[-_]+/g, ' ').replace(/\b(pcos|pmdd|tsh)\b/g, (w) => w.toUpperCase());
  const name = subject ? subject[0]!.toUpperCase() + subject.slice(1) : '';
  const analyses = ((f.result as { analyses?: unknown } | null)?.analyses ?? []) as Array<{ analysis?: { type?: string; window?: { daysBefore?: number; daysAfter?: number } }; status?: string; result?: { withEvent?: number; cycles?: number; verdict?: string } | null }>;
  const again = Array.isArray(analyses) ? analyses.find((a) => a.analysis?.type === 'recurrence' && a.status === 'DONE') : undefined;
  const on = `Counted on ${f.computedAt.slice(0, 10)}.`;
  if (again?.result && typeof again.result.withEvent === 'number' && typeof again.result.cycles === 'number') {
    const w = again.analysis?.window;
    const span = w && typeof w.daysBefore === 'number' && typeof w.daysAfter === 'number' ? `, from ${w.daysBefore} days before to ${w.daysAfter} days after the first day of the period` : '';
    const more = analyses.some((a) => a.analysis?.type === 'exposure' && a.result?.verdict === 'MORE_THAN_EXPECTED');
    return `${name}: seen in ${again.result.withEvent} of ${again.result.cycles} cycles${span}.${more ? ' That is more often than chance alone would give.' : ''} ${on}`;
  }
  return `${name}: ${UNTESTED} ${on}`;
}

const MONTH = (isoDay: string) => isoDay.slice(0, 7);
const PRINTED = /^\s*([\d.]+)\s*[-–to]+\s*([\d.]+)/i;

/**
 * Assembles the report as data (M9.3 R2; CLN-020 to CLN-026, CLN-040 to CLN-047). Every section reads only through the service that already checks
 * her permission; each line keeps its source and where it came from; nothing is interpreted; a record appears once, in its home section; what is
 * not recorded says so. The date and the time zone come from outside, so the same records and choices always give the same model.
 */
@Injectable()
export class ReportAssemblyService {
  constructor(
    private readonly experience: ExperienceContextService,
    private readonly profile: HealthProfileService,
    private readonly sections: ProfileSectionsService,
    private readonly cycles: CycleRecordsService,
    private readonly conditions: MedicalConditionsService,
    private readonly modules: ConditionRecordsService,
    private readonly symptoms: SymptomEntriesService,
    private readonly medications: MedicationsService,
    private readonly labs: LabHistoryService,
    private readonly measurements: MeasurementsService,
    private readonly documents: MedicalDocumentsService,
    private readonly findings: FindingsReadService,
    private readonly events: HealthEventsService,
    private readonly fertility: FertilityRecordsService,
    private readonly dating: PregnancyDatingService,
  ) {}

  async assemble(userId: string, selection: Selection, now = new Date()): Promise<ReportModel> {
    const exp = await this.experience.read(userId);
    const claimed = new Map<string, SectionKey>();
    const alsoIn = new Map<SectionKey, Map<SectionKey, number>>();
    /** A record is listed once, in the first section that claims it; later sections count it and point to it (CLN-044). */
    const claim = (section: SectionKey, source: Source): boolean => {
      const key = `${source.table}:${source.id}`;
      const home = claimed.get(key);
      if (home === undefined) { claimed.set(key, section); return true; }
      if (home !== section) {
        const counts = alsoIn.get(section) ?? new Map<SectionKey, number>();
        counts.set(home, (counts.get(home) ?? 0) + 1);
        alsoIn.set(section, counts);
      }
      return false;
    };
    const cap = <T>(items: T[]): { shown: T[]; more: number } => ({ shown: items.slice(0, LIMITS.sectionItems), more: Math.max(0, items.length - LIMITS.sectionItems) });
    const truncated = (more: number): Block[] => (more > 0 ? [{ type: 'note', code: 'TRUNCATED', params: { n: more } }] : []);
    const empty = (): Block[] => [{ type: 'note', code: 'NOTHING_RECORDED' }];

    const wanted = new Set<SectionKey>(selection.sections.filter((key) => (SECTION_KEYS as readonly string[]).includes(key)));
    // a record is claimed in the order of this list, so its home is the most specific section
    const order: SectionKey[] = ['CONDITIONS', 'MEDICATIONS', 'LABS', 'ALLERGIES', 'FAMILY_HISTORY', 'CYCLES', 'SYMPTOMS', 'MEASUREMENTS', 'PREGNANCY', 'FERTILITY', 'DOCUMENTS', 'FINDINGS', 'TIMELINE'];
    const built = new Map<SectionKey, ReportSection>();
    const cache: { conditions?: Rec[]; medications?: Rec[]; allergies?: Rec[]; labs?: Rec[]; events?: Rec[] } = {};

    const load = async (): Promise<void> => {
      cache.conditions = (await this.conditions.listMyConditions(userId).catch(() => [])) as unknown as Rec[];
      cache.medications = (await this.medications.listMyMedications(userId).catch(() => [])) as unknown as Rec[];
    };
    await load();
    const conditionNames = (cache.conditions ?? []).filter((c) => c.status !== 'RESOLVED').map((c) => text(c.name)).filter(Boolean);

    for (const key of order) {
      if (!wanted.has(key)) continue;
      const blocks: Block[] = [];
      let relatesTo: string[] = [];
      switch (key) {
        case 'CONDITIONS': {
          const rows: Row[] = [];
          for (const c of cache.conditions ?? []) {
            const source: Source = { table: 'MedicalCondition', id: String(c.id), revision: typeof c.revision === 'number' ? c.revision : null };
            if (!claim(key, source)) continue;
            rows.push({ key: `${source.table}:${source.id}`, cells: [text(c.name), text(c.status).toLowerCase(), day(c.diagnosedOn) ?? ''], date: day(c.diagnosedOn), provenance: prov(c), source });
          }
          const { shown, more } = cap(rows);
          blocks.push(shown.length ? { type: 'table', columns: ['colName', 'colStatus', 'colDate'], rows: shown } : { type: 'note', code: 'NOTHING_RECORDED' }, ...truncated(more));
          // each condition page of hers: how many records sit under each of its sections (counts only; the records are in their own sections)
          const lines: Line[] = [];
          for (const moduleKey of exp.modules.filter((m) => ['pcos', 'migraine', 'thyroid', 'endometriosis', 'adenomyosis', 'pmdd', 'menopause'].includes(m))) {
            try {
              const report = (await this.modules.report(userId, moduleKey, { from: selection.range.from ?? undefined, to: selection.range.to ?? undefined })) as { sections?: Array<{ section: string; total: number }> };
              for (const section of report.sections ?? []) if (section.total > 0) lines.push({ key: `ConditionModule:${moduleKey}:${section.section}`, text: `${moduleKey} · ${section.section.toLowerCase().replace(/_/g, ' ')}: ${section.total}`, date: null, provenance: 'SYSTEM_GENERATED', source: { table: 'ConditionModule', id: `${moduleKey}:${section.section}`, revision: null } });
            } catch { /* a module that cannot report is simply not in the summary */ }
          }
          if (lines.length) blocks.push({ type: 'lines', lines });
          relatesTo = conditionNames;
          break;
        }
        case 'MEDICATIONS': {
          const rows: Row[] = [];
          for (const m of cache.medications ?? []) {
            const source: Source = { table: 'Medication', id: String(m.id), revision: typeof m.revision === 'number' ? m.revision : null };
            const started = day(m.startedOn) ?? day(m.startedAt);
            if (!inRange(started, { from: null, to: selection.range.to })) continue;
            if (!claim(key, source)) continue;
            rows.push({ key: `${source.table}:${source.id}`, cells: [text(m.name), text(m.status).toLowerCase(), started ?? '', day(m.endedOn) ?? day(m.endedAt) ?? ''], date: started, provenance: prov(m), source });
          }
          const { shown, more } = cap(rows);
          blocks.push(shown.length ? { type: 'table', columns: ['colName', 'colStatus', 'colStarted', 'colEnded'], rows: shown } : { type: 'note', code: 'NOTHING_RECORDED' }, ...truncated(more));
          break;
        }
        case 'LABS': {
          const panels = ((await this.labs.panels(userId).catch(() => ({ panels: [] }))) as { panels: Array<{ tests: Array<{ code: string; display: string; latest: Rec }> }> }).panels;
          const rows: Row[] = [];
          const charts: Array<{ chart: ChartSpec; n: number }> = [];
          for (const panel of panels) for (const test of panel.tests) {
            const latest = test.latest;
            const source: Source = { table: 'LaboratoryResult', id: String(latest.id), revision: null };
            if (!claim(key, source)) continue;
            const value = [latest.value, latest.textValue, latest.unit].filter((part) => part !== null && part !== undefined && part !== '').join(' ');
            rows.push({ key: `${source.table}:${source.id}`, cells: [text(test.display), text(value, 40), text(latest.referenceRange, 40), day(latest.collectedOn) ?? ''], date: day(latest.collectedOn), provenance: prov(latest), source });
            try {
              const series = (await this.labs.series(userId, test.code)) as { points: Array<{ id: string; collected: unknown; value: string | null; referenceRange: string | null }>; referenceUnit: { unit: string | null } | null };
              const points: Point[] = series.points.flatMap((p) => { const d = day(p.collected); const v = p.value === null ? Number.NaN : Number(p.value); return d && Number.isFinite(v) ? [{ date: d, value: v }] : []; }).filter((p) => inRange(p.date, selection.range));
              if (points.length >= 3) {
                const printed = PRINTED.exec(series.points.at(-1)?.referenceRange ?? '');
                charts.push({ n: points.length, chart: { kind: 'TREND', title: text(test.display, 60), unit: text(series.referenceUnit?.unit ?? '', 16), points, band: printed ? { low: Number(printed[1]), high: Number(printed[2]) } : null, sources: series.points.map((p) => ({ table: 'LaboratoryResult', id: p.id, revision: null })) } });
              }
            } catch { /* a test whose history cannot be read has no chart */ }
          }
          const { shown, more } = cap(rows);
          blocks.push(shown.length ? { type: 'table', columns: ['colName', 'colValue', 'colRange', 'colDate'], rows: shown } : { type: 'note', code: 'NOTHING_RECORDED' }, ...truncated(more));
          for (const item of charts.sort((a, b) => b.n - a.n).slice(0, 4)) blocks.push({ type: 'chart', chart: item.chart });
          if (shown.length) blocks.push({ type: 'note', code: 'RANGE_PRINTED' });
          break;
        }
        case 'ALLERGIES':
        case 'FAMILY_HISTORY': {
          const sectionKey = key === 'ALLERGIES' ? 'allergies' : 'family-history';
          const items = (((await this.sections.list(userId, userId, sectionKey).catch(() => ({ items: [] }))) as { items: Rec[] }).items ?? []).filter((item) => !(key === 'ALLERGIES' && item.assessment === 'REFUTED'));
          const table = key === 'ALLERGIES' ? 'Allergy' : 'FamilyHistoryEntry';
          const rows: Row[] = [];
          for (const item of items) {
            const source: Source = { table, id: String(item.id), revision: typeof item.revision === 'number' ? item.revision : null };
            if (!claim(key, source)) continue;
            rows.push({ key: `${table}:${String(item.id)}`, cells: [key === 'ALLERGIES' ? summarise(item, 3) : familyText(item)], date: day(item.createdAt), provenance: prov(item), source });
          }
          const { shown, more } = cap(rows);
          blocks.push(shown.length ? { type: 'table', columns: ['colName'], rows: shown } : { type: 'note', code: 'NOTHING_RECORDED' }, ...truncated(more));
          break;
        }
        case 'CYCLES': {
          const all = ((await this.cycles.listMyCycleRecords(userId).catch(() => [])) as unknown as Rec[]).filter((c) => inRange(day(c.periodStart), selection.range));
          const sorted = [...all].sort((a, b) => String(day(a.periodStart)).localeCompare(String(day(b.periodStart))));
          const rows: Row[] = [];
          for (const c of [...sorted].reverse()) {
            const source: Source = { table: 'CycleRecord', id: String(c.id), revision: typeof c.revision === 'number' ? c.revision : null };
            if (!claim(key, source)) continue;
            rows.push({ key: `${source.table}:${source.id}`, cells: [day(c.periodStart) ?? '', day(c.periodEnd) ?? ''], date: day(c.periodStart), provenance: prov(c), source });
          }
          const { shown, more } = cap(rows);
          blocks.push(shown.length ? { type: 'table', columns: ['colStarted', 'colEnded'], rows: shown } : { type: 'note', code: 'NOTHING_RECORDED' }, ...truncated(more));
          const lengths: Array<{ label: string; value: number; id: string }> = [];
          for (let i = 0; i + 1 < sorted.length; i += 1) {
            const a = day(sorted[i]?.periodStart);
            const b = day(sorted[i + 1]?.periodStart);
            if (a && b) lengths.push({ label: a, value: Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000), id: String(sorted[i]?.id) });
          }
          const last = lengths.slice(-12);
          if (last.length >= 2) {
            const mean = Math.round((last.reduce((sum, item) => sum + item.value, 0) / last.length) * 10) / 10;
            blocks.push({ type: 'chart', chart: { kind: 'BARS', title: 'cycleLength', unit: 'days', points: last.map((item) => ({ label: item.label.slice(2), value: item.value })), meanLine: mean, sources: last.map((item) => ({ table: 'CycleRecord', id: item.id, revision: null })) } });
          }
          break;
        }
        case 'SYMPTOMS': {
          const all = ((await this.symptoms.listMySymptoms(userId).catch(() => [])) as unknown as Rec[]).filter((s) => inRange(day(s.startedOn), selection.range));
          const rows: Row[] = [];
          const byMonth = new Map<string, number>();
          for (const s of all) {
            const started = day(s.startedOn);
            if (started) byMonth.set(MONTH(started), (byMonth.get(MONTH(started)) ?? 0) + 1);
            const source: Source = { table: 'SymptomEntry', id: String(s.id), revision: typeof s.revision === 'number' ? s.revision : null };
            if (!claim(key, source)) continue;
            rows.push({ key: `${source.table}:${source.id}`, cells: [text(s.name), started ?? '', day(s.endedOn) ?? '', text(s.severity).toLowerCase()], date: started, provenance: prov(s), source });
          }
          const { shown, more } = cap(rows);
          blocks.push(shown.length ? { type: 'table', columns: ['colName', 'colStarted', 'colEnded', 'colStatus'], rows: shown } : { type: 'note', code: 'NOTHING_RECORDED' }, ...truncated(more));
          const months = [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-12);
          if (months.length >= 2) blocks.push({ type: 'chart', chart: { kind: 'BARS', title: 'symptomsPerMonth', unit: '', points: months.map(([label, value]) => ({ label, value })), meanLine: null, sources: all.slice(0, 50).map((s) => ({ table: 'SymptomEntry', id: String(s.id), revision: null })) } });
          break;
        }
        case 'MEASUREMENTS': {
          const page = (await this.measurements.listMyMeasurements(userId, { limit: 100 } as never).catch(() => ({ data: [] }))) as { data: Rec[] };
          const rows: Row[] = [];
          for (const m of page.data) {
            const when = day(m.measuredOn) ?? day(m.measuredAt) ?? day(m.recordedOn);
            if (!inRange(when, selection.range)) continue;
            const source: Source = { table: 'Measurement', id: String(m.id), revision: typeof m.revision === 'number' ? m.revision : null };
            if (!claim(key, source)) continue;
            rows.push({ key: `${source.table}:${source.id}`, cells: [text(m.type ?? m.kind ?? m.name), measurementText(m), when ?? ''], date: when, provenance: prov(m), source });
          }
          const { shown, more } = cap(rows);
          blocks.push(shown.length ? { type: 'table', columns: ['colType', 'colValue', 'colDate'], rows: shown } : { type: 'note', code: 'NOTHING_RECORDED' }, ...truncated(more));
          break;
        }
        case 'DOCUMENTS': {
          const page = (await this.documents.listMyDocuments(userId, { limit: 50 } as never).catch(() => ({ data: [] }))) as { data: Rec[] };
          const rows: Row[] = [];
          for (const d of page.data) {
            const source: Source = { table: 'MedicalDocument', id: String(d.id), revision: null };
            const when = day(d.documentOn) ?? day(d.uploadedAt);
            if (!inRange(when, selection.range)) continue;
            if (!claim(key, source)) continue;
            // the file name can hold her name or a clinic's: only the kind, the date and where it stands
            rows.push({ key: `${source.table}:${source.id}`, cells: [text(d.type).toLowerCase().replace(/_/g, ' '), when ?? '', text(d.status).toLowerCase().replace(/_/g, ' ')], date: when, provenance: prov(d), source });
          }
          const { shown, more } = cap(rows);
          blocks.push(shown.length ? { type: 'table', columns: ['colType', 'colDate', 'colStatus'], rows: shown } : { type: 'note', code: 'NOTHING_RECORDED' }, ...truncated(more));
          break;
        }
        case 'FINDINGS': {
          const list = await this.findings.list(userId, { status: 'CURRENT', take: 60 }).catch(() => []);
          const lines: Line[] = [];
          let withheld = false;
          for (const f of list) {
            if (f.outcome !== 'RESULT' || !f.current) continue;
            // her cycle lengths and estimates are not a link between two things; they stand under her cycle history
            if (f.analysisKey !== 'cross-condition-relationship') continue;
            if (f.permissionWithdrawn) { withheld = true; continue; }
            const source: Source = { table: 'Finding', id: f.id, revision: null };
            if (!claim(key, source)) continue;
            lines.push({ key: `Finding:${f.id}`, text: findingText(f), date: null, provenance: 'SYSTEM_GENERATED', source });
          }
          // what was counted comes first, and what was tested before that
          const weight = (l: Line) => (l.text.includes('chance alone') ? 0 : l.text.includes(UNTESTED) ? 2 : 1);
          lines.sort((a, b) => weight(a) - weight(b));
          blocks.push(lines.length ? { type: 'lines', lines } : { type: 'note', code: withheld ? 'WITHHELD_CONSENT' : 'NOTHING_RECORDED' });
          if (lines.length) blocks.push({ type: 'note', code: 'ASSOCIATION_NOT_CAUSE' });
          break;
        }
        case 'PREGNANCY': {
          const items = ((await this.sections.list(userId, userId, 'pregnancies').catch(() => ({ items: [] }))) as { items: Rec[] }).items ?? [];
          const rows: Row[] = [];
          const lines: Line[] = [];
          for (const p of items) {
            const loss = p.status === 'ENDED' && p.outcome !== 'LIVE_BIRTH' && p.outcome !== undefined && p.outcome !== null;
            if (loss && !selection.includeLoss) continue;
            const source: Source = { table: 'Pregnancy', id: String(p.id), revision: typeof p.revision === 'number' ? p.revision : null };
            if (!claim(key, source)) continue;
            rows.push({ key: `${source.table}:${source.id}`, cells: [text(p.status).toLowerCase(), day(p.startedOn) ?? '', day(p.endedOn) ?? '', loss || p.outcome ? text(p.outcome).toLowerCase().replace(/_/g, ' ') : ''], date: day(p.startedOn), provenance: prov(p), source });
            if (p.status !== 'ONGOING') continue;
            // how far along and the due date, exactly as the pregnancy page works them out from the date she gave
            const at = (await this.dating.summary(userId, String(p.id)).catch(() => null)) as { gestationalAge?: { weeks: number; days: number } | null; estimatedDueDate?: string | null } | null;
            if (at?.gestationalAge && at.gestationalAge.weeks >= 0) lines.push({ key: `Pregnancy:${source.id}:age`, text: `${at.gestationalAge.weeks} weeks and ${at.gestationalAge.days} ${at.gestationalAge.days === 1 ? 'day' : 'days'} pregnant on ${todayIn(now, exp.timeZone)}`, date: null, provenance: 'SYSTEM_GENERATED', source });
            if (at?.estimatedDueDate) lines.push({ key: `Pregnancy:${source.id}:due`, text: `Estimated due date: ${at.estimatedDueDate}`, date: null, provenance: 'SYSTEM_GENERATED', source });
          }
          if (lines.length) blocks.push({ type: 'lines', lines });
          blocks.push(rows.length ? { type: 'table', columns: ['colStatus', 'colStarted', 'colEnded', 'colType'], rows } : { type: 'note', code: 'NOTHING_RECORDED' }, { type: 'note', code: 'NOT_RECORDED_YET' });
          break;
        }
        case 'FERTILITY': {
          const trying = ((await this.fertility.listTrying(userId).catch(() => ({ data: [] }))) as unknown as { data?: Rec[] }).data ?? [];
          const rows: Row[] = [];
          for (const t of trying) {
            const source: Source = { table: 'TryingPeriod', id: String(t.id), revision: typeof t.revision === 'number' ? t.revision : null };
            if (!claim(key, source)) continue;
            rows.push({ key: `${source.table}:${source.id}`, cells: [day(t.startedOn) ?? '', day(t.endedOn) ?? '', text(t.ending).toLowerCase()], date: day(t.startedOn), provenance: prov(t), source });
          }
          blocks.push(rows.length ? { type: 'table', columns: ['colStarted', 'colEnded', 'colStatus'], rows } : { type: 'note', code: 'NOTHING_RECORDED' });
          break;
        }
        case 'TIMELINE': {
          const events = ((await this.events.listMyEvents(userId).catch(() => [])) as unknown as Rec[]).filter((e) => ['DIAGNOSIS', 'PROCEDURE', 'APPOINTMENT', 'HOSPITAL_ADMISSION', 'TREATMENT'].includes(String(e.type)) && inRange(day(e.occurredOn), selection.range));
          const rows: Row[] = [];
          for (const e of events.slice(0, 60)) {
            const source: Source = { table: 'HealthEvent', id: String(e.id), revision: typeof e.revision === 'number' ? e.revision : null };
            if (!claim(key, source)) continue;
            rows.push({ key: `${source.table}:${source.id}`, cells: [text(e.type).toLowerCase().replace(/_/g, ' '), text(e.title, 60), day(e.occurredOn) ?? ''], date: day(e.occurredOn), provenance: prov(e), source });
          }
          blocks.push(rows.length ? { type: 'table', columns: ['colType', 'colName', 'colDate'], rows } : { type: 'note', code: 'NOTHING_RECORDED' });
          break;
        }
        default: break;
      }
      const counts = alsoIn.get(key);
      if (counts) for (const [home, n] of counts) blocks.push({ type: 'note', code: 'ALSO_LISTED_UNDER', params: { n, section: home } });
      built.set(key, { key, relatesTo, blocks });
    }

    // sections in the order a clinician reads them
    const readingOrder: SectionKey[] = ['FIRST_PAGE', 'HER_WORDS', 'FINDINGS', 'CYCLES', 'CONDITIONS', 'SYMPTOMS', 'MEDICATIONS', 'LABS', 'ALLERGIES', 'MEASUREMENTS', 'FAMILY_HISTORY', 'DOCUMENTS', 'PREGNANCY', 'FERTILITY', 'TIMELINE'];
    const reason = selection.reason ? plainWords(selection.reason, LIMITS.herWords) : null;
    const questions = selection.questions.map((q) => plainWords(q, LIMITS.questionChars)).filter(Boolean).slice(0, LIMITS.questions);
    // a summary about her pregnancy opens with it
    if (selection.purpose === 'PREGNANCY') { readingOrder.splice(readingOrder.indexOf('PREGNANCY'), 1); readingOrder.splice(1, 0, 'PREGNANCY'); }
    const out: ReportSection[] = [];
    for (const key of readingOrder) {
      if (!wanted.has(key)) continue;
      if (key === 'FIRST_PAGE') {
        const lines: Line[] = [];
        const mine = (source: Source, textValue: string, date: string | null, provenance: ProvenanceLabel = 'ENTERED_BY_HER') => lines.push({ key: `first:${source.table}:${source.id}`, text: textValue, date, provenance, source });
        for (const c of (cache.conditions ?? []).filter((x) => x.status !== 'RESOLVED').slice(0, 10)) mine({ table: 'MedicalCondition', id: String(c.id), revision: null }, `conditions: ${text(c.name)}`, day(c.diagnosedOn), prov(c));
        for (const m of (cache.medications ?? []).filter((x) => x.status === 'ACTIVE').slice(0, 15)) mine({ table: 'Medication', id: String(m.id), revision: null }, `medicines: ${text(m.name)}`, day(m.startedOn), prov(m));
        const allergies = ((await this.sections.list(userId, userId, 'allergies').catch(() => ({ items: [] }))) as { items: Rec[] }).items.filter((a) => a.assessment !== 'REFUTED').slice(0, 10);
        for (const a of allergies) mine({ table: 'Allergy', id: String(a.id), revision: null }, `allergies: ${summarise(a, 2)}`, null, prov(a));
        const since = new Date(now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
        for (const m of cache.medications ?? []) {
          const started = day(m.startedOn);
          const ended = day(m.endedOn);
          if (started && started >= since) mine({ table: 'Medication', id: String(m.id), revision: null }, `change: medicine started: ${text(m.name)}`, started, prov(m));
          if (ended && ended >= since) mine({ table: 'Medication', id: String(m.id), revision: null }, `change: medicine ended: ${text(m.name)}`, ended, prov(m));
        }
        for (const c of cache.conditions ?? []) { const d = day(c.diagnosedOn); if (d && d >= since) mine({ table: 'MedicalCondition', id: String(c.id), revision: null }, `change: condition recorded: ${text(c.name)}`, d, prov(c)); }
        out.push({ key, relatesTo: [], blocks: lines.length ? [{ type: 'lines', lines }] : empty() });
        continue;
      }
      if (key === 'HER_WORDS') {
        const lines: Line[] = [];
        const source: Source = { table: 'ReportDraft', id: 'selection', revision: null };
        if (reason) lines.push({ key: 'words:reason', text: reason, date: null, provenance: 'ENTERED_BY_HER', source });
        questions.forEach((q, i) => lines.push({ key: `words:question:${i}`, text: q, date: null, provenance: 'ENTERED_BY_HER', source }));
        if (lines.length) out.push({ key, relatesTo: [], blocks: [{ type: 'lines', lines }] });
        continue;
      }
      const section = built.get(key);
      if (section) out.push(section);
    }

    // what she removed in the preview
    const removed = new Set(selection.removed);
    const kept: ReportSection[] = [];
    for (const section of out) {
      if (removed.has(`section:${section.key}`)) continue;
      const blocks: Block[] = [];
      for (const block of section.blocks) {
        if (block.type === 'lines') { const lines = block.lines.filter((l) => !removed.has(l.key)); if (lines.length) blocks.push({ ...block, lines }); }
        else if (block.type === 'table') { const rows = block.rows.filter((r) => !removed.has(r.key)); if (rows.length) blocks.push({ ...block, rows }); }
        else if (block.type === 'chart') { if (!block.chart.sources.some((s) => removed.has(`${s.table}:${s.id}`))) blocks.push(block); }
        else blocks.push(block);
      }
      if (blocks.some((b) => b.type !== 'note') || blocks.every((b) => b.type === 'note')) kept.push({ ...section, blocks });
    }

    let identity: ReportModel['identity'] = null;
    if (selection.includeIdentity) {
      const p = (await this.profile.getMyProfile(userId).catch(() => null)) as Rec | null;
      identity = { name: p && typeof p.displayName === 'string' ? plainWords(p.displayName, 80) : null, dateOfBirth: p ? day(p.dateOfBirth) : null };
    }
    return {
      version: MODEL_VERSION, purpose: selection.purpose, language: selection.language, generatedOn: todayIn(now, exp.timeZone), timeZone: exp.timeZone, range: selection.range,
      identity, herWords: { reason, questions }, appointment: selection.appointmentDate ? { date: selection.appointmentDate } : null, sections: kept, aiSummary: null,
    };
  }
}

/** Whether a section needs her to choose it (CLN-045). */
export const needsChoice = (key: SectionKey): boolean => SECTION_CATALOGUE[key].optIn;
