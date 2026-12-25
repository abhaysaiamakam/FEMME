import { LABELS, SECTION_TITLES, label, note, type LabelKey } from './report-labels.js';
import type { Block, ChartSpec, ProvenanceLabel, ReportLanguage, ReportModel, Row, SectionKey } from './report-model.js';

/**
 * How the approved report is laid out for somebody with little time to read it. Pure: it only arranges what the model already says. Long lists
 * are grouped and counted, dates are written out, stored codes become words, and parts with nothing in them are named once. It adds no record
 * and judges none.
 */
export interface PrintRow { cells: string[]; from: ProvenanceLabel[] }
export type PrintBlock =
  | { type: 'pairs'; pairs: Array<{ label: string; items: Array<{ text: string; from: ProvenanceLabel[] }> }> }
  | { type: 'lines'; lines: Array<{ text: string; from: ProvenanceLabel[] }> }
  | { type: 'numbered'; label: string; items: string[] }
  | { type: 'table'; columns: string[]; rows: PrintRow[] }
  | { type: 'chart'; chart: ChartSpec; title: string }
  | { type: 'small'; text: string };
export interface PrintSection { key: SectionKey; blocks: PrintBlock[] }
export interface PrintLayout { title: string; about: Array<{ label: string; text: string }>; sections: PrintSection[]; nothing: string | null }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** A day as people write it: 19 Dec 2026. */
export function dayWords(language: ReportLanguage, iso: string): string {
  if (!ISO.test(iso)) return iso;
  if (language === 'en') return `${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
  return new Intl.DateTimeFormat(`${language}-IN-u-nu-latn`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00.000Z`));
}
const monthWords = (language: ReportLanguage, month: string): string => dayWords(language, `${month}-01`).replace(/^\D*1\s+/, '');
const up = (value: string): string => (value ? value[0]!.toUpperCase() + value.slice(1) : '');
/** A stored code as words: HEART_RATE is Heart rate. Anything she typed is left alone. */
export const codeWords = (value: string): string => (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/.test(value) && value.length > 4 ? up(value.toLowerCase().replace(/_/g, ' ')) : value);
const NAMES: Record<string, string> = { pcos: 'PCOS', pmdd: 'PMDD' };
const days = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const fill = (language: ReportLanguage, key: LabelKey, params: Record<string, string | number>): string => LABELS[language][key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ''));
const kinds = (rows: Array<{ provenance: ProvenanceLabel }>): ProvenanceLabel[] => [...new Set(rows.map((r) => r.provenance))];

/** What a finding says when its records were only put next to each other. */
export const UNTESTED = 'her records were laid side by side. No link was tested.';
/** Above this many entries a list is grouped: a doctor needs how often and how strong, not every line. */
export const GROUP_ABOVE = 12;
export const READINGS_SHOWN = 8;
const STRENGTH = ['mild', 'moderate', 'severe'];

function symptoms(language: ReportLanguage, rows: Row[]): PrintBlock[] {
  const dated = (v: string) => dayWords(language, v);
  if (rows.length <= GROUP_ABOVE) return [{ type: 'table', columns: ['colName', 'colStarted', 'colEnded', 'colStrength'], rows: rows.map((r) => ({ cells: [r.cells[0] ?? '', dated(r.cells[1] ?? ''), dated(r.cells[2] ?? ''), up(r.cells[3] ?? '')], from: [r.provenance] })) }];
  const groups = new Map<string, Row[]>();
  for (const r of rows) groups.set(r.cells[0] ?? '', [...(groups.get(r.cells[0] ?? '') ?? []), r]);
  const list = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const strongest = (items: Row[]) => STRENGTH[Math.max(...items.map((r) => STRENGTH.indexOf(r.cells[3] ?? '')))] ?? '';
  const last = (items: Row[]) => items.map((r) => r.cells[1] ?? '').sort().at(-1) ?? '';
  const severe = list.flatMap(([name, items]) => {
    const on = items.filter((r) => r.cells[3] === 'severe' && r.cells[1]).map((r) => r.cells[1] as string).sort().reverse();
    return on.length ? [{ text: `${fill(language, 'severeOn', { name })} ${on.slice(0, 8).map(dated).join(', ')}${on.length > 8 ? ` (+${on.length - 8})` : ''}`, from: kinds(items) }] : [];
  });
  return [
    { type: 'table', columns: ['colName', 'colSeen', 'colStrongest', 'colLast'], rows: list.map(([name, items]) => ({ cells: [name, String(items.length), up(strongest(items)), dated(last(items))], from: kinds(items) })) },
    ...(severe.length ? [{ type: 'lines' as const, lines: severe }] : []),
    { type: 'small', text: fill(language, 'grouped', { n: rows.length }) },
  ];
}

function readings(language: ReportLanguage, rows: Row[]): PrintBlock[] {
  const out: Array<{ kind: string; value: string; day: string; from: ProvenanceLabel[] }> = [];
  const top = 'BLOOD_PRESSURE_SYSTOLIC', low = 'BLOOD_PRESSURE_DIASTOLIC', used = new Set<string>();
  for (const r of rows) {
    if (used.has(r.key)) continue;
    const [type = '', value = '', on = ''] = r.cells;
    if (type === top || type === low) {
      // the two numbers of one reading are one line, only when that day has exactly one of each
      const same = rows.filter((x) => x.cells[2] === on && (x.cells[0] === top || x.cells[0] === low));
      const a = same.filter((x) => x.cells[0] === top), b = same.filter((x) => x.cells[0] === low);
      if (a.length === 1 && b.length === 1) {
        used.add(a[0]!.key); used.add(b[0]!.key);
        out.push({ kind: label(language, 'bloodPressure'), value: `${(a[0]!.cells[1] ?? '').split(' ')[0]}/${b[0]!.cells[1] ?? ''}`, day: on, from: kinds([a[0]!, b[0]!]) });
        continue;
      }
    }
    out.push({ kind: type === 'WEIGHT' ? label(language, 'weight') : codeWords(type), value, day: on, from: [r.provenance] });
  }
  const long = out.length > GROUP_ABOVE;
  const blocks: PrintBlock[] = [{ type: 'table', columns: ['colType', 'colValue', 'colDate'], rows: (long ? out.slice(0, READINGS_SHOWN) : out).map((r) => ({ cells: [r.kind, r.value, dayWords(language, r.day)], from: r.from })) }];
  if (long) blocks.push({ type: 'small', text: fill(language, 'earlier', { n: out.length - READINGS_SHOWN }) });
  const weights = rows.filter((r) => r.cells[0] === 'WEIGHT').flatMap((r) => { const [n, unit = ''] = (r.cells[1] ?? '').split(' '); return r.cells[2] && Number.isFinite(Number(n)) && n ? [{ date: r.cells[2], value: Number(n), unit, source: r.source }] : []; }).sort((a, b) => a.date.localeCompare(b.date));
  if (weights.length >= 3 && new Set(weights.map((w) => w.unit)).size === 1) blocks.push({ type: 'chart', title: `${label(language, 'weight')} (${weights[0]!.unit})`, chart: { kind: 'TREND', title: 'weight', unit: weights[0]!.unit, points: weights.map(({ date, value }) => ({ date, value })), band: null, sources: weights.map((w) => w.source) } });
  return blocks;
}

function chartTitle(language: ReportLanguage, spec: ChartSpec): string {
  if (spec.title === 'cycleLength') return `${label(language, 'cycleLength')} (${label(language, 'days')})${spec.kind === 'BARS' && spec.meanLine !== null ? `, ${label(language, 'average')} ${spec.meanLine}` : ''}`;
  if (spec.title === 'symptomsPerMonth') return label(language, 'perMonth');
  return `${spec.title}${spec.unit ? ` (${spec.unit})` : ''}`;
}
const chartOf = (language: ReportLanguage, spec: ChartSpec): PrintBlock => ({
  type: 'chart', title: chartTitle(language, spec),
  chart: spec.kind === 'BARS' ? { ...spec, points: spec.points.map((p) => ({ value: p.value, label: spec.title === 'cycleLength' && /^\d{2}-\d{2}-\d{2}$/.test(p.label) ? dayWords(language, `20${p.label}`) : /^\d{4}-\d{2}$/.test(p.label) ? monthWords(language, p.label) : p.label })) } : spec,
});

const HEADS: Array<[string, LabelKey]> = [['conditions', 'conditionsNow'], ['medicines', 'medicinesNow'], ['allergies', 'allergies'], ['change', 'recentChanges']];

function glance(language: ReportLanguage, model: ReportModel, blocks: Block[]): PrintBlock[] {
  const lines = blocks.flatMap((b) => (b.type === 'lines' ? b.lines : []));
  const pairs = HEADS.flatMap(([head, name]) => {
    const items = lines.filter((l) => l.text.startsWith(`${head}: `)).map((l) => {
      const said = l.text.slice(head.length + 2), body = up(head === 'allergies' ? said.split(' · ').filter((part, i) => i === 0 || !/^[A-Z_]+$/.test(part)).join(' · ') : said);
      return { text: l.date ? `${body}, ${head === 'change' ? '' : `${label(language, 'from')} `}${dayWords(language, l.date)}` : body, from: [l.provenance] };
    });
    return items.length ? [{ label: label(language, name), items }] : [];
  });
  const cycles = model.sections.find((s) => s.key === 'CYCLES');
  const starts = cycles?.blocks.flatMap((b) => (b.type === 'table' ? b.rows : [])) ?? [];
  const bars = cycles?.blocks.flatMap((b) => (b.type === 'chart' && b.chart.kind === 'BARS' ? [b.chart] : []))[0];
  const newest = [...starts].sort((a, b) => (b.cells[0] ?? '').localeCompare(a.cells[0] ?? ''))[0];
  if (newest) {
    const items = [{ text: fill(language, 'lastPeriod', { day: dayWords(language, newest.cells[0] ?? '') }), from: [newest.provenance] }];
    if (bars && bars.meanLine !== null) { const v = bars.points.map((p) => p.value); items.push({ text: fill(language, 'cycleSpan', { a: Math.min(...v), b: Math.max(...v), mean: bars.meanLine, n: v.length }), from: ['SYSTEM_GENERATED'] }); }
    pairs.push({ label: SECTION_TITLES[language].CYCLES, items });
  }
  for (const line of model.sections.find((s) => s.key === 'PREGNANCY')?.blocks.flatMap((b) => (b.type === 'lines' ? b.lines : [])) ?? []) {
    const text = withDays(language, line.text), at = pairs.find((p) => p.label === SECTION_TITLES[language].PREGNANCY);
    if (at) at.items.push({ text, from: [line.provenance] }); else pairs.unshift({ label: SECTION_TITLES[language].PREGNANCY, items: [{ text, from: [line.provenance] }] });
  }
  const other = lines.filter((l) => !HEADS.some(([head]) => l.text.startsWith(`${head}: `)));
  return [...(pairs.length ? [{ type: 'pairs' as const, pairs }] : []), ...(other.length ? [{ type: 'lines' as const, lines: other.map((l) => ({ text: l.text, from: [l.provenance] })) }] : [])];
}
const withDays = (language: ReportLanguage, value: string): string => value.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (iso) => dayWords(language, iso));

const TITLE: Record<ReportModel['purpose'], LabelKey> = { APPOINTMENT: 'title', MY_SUMMARY: 'titleMine', CONDITION: 'titleCondition', FERTILITY: 'titleFertility', PREGNANCY: 'titlePregnancy' };

export function layOut(model: ReportModel): PrintLayout {
  const language = model.language, dated = (v: string) => dayWords(language, v);
  const nothing: string[] = [], sections: PrintSection[] = [];
  for (const s of model.sections) {
    const blocks: PrintBlock[] = [];
    if (s.blocks.length > 0 && s.blocks.every((b) => b.type === 'note' && (b.code === 'NOTHING_RECORDED' || b.code === 'NOT_RECORDED_YET'))) { nothing.push(SECTION_TITLES[language][s.key]); continue; }
    if (s.key === 'FIRST_PAGE') { const made = glance(language, model, s.blocks); if (made.length) sections.push({ key: s.key, blocks: made }); continue; }
    for (const b of s.blocks) {
      if (b.type === 'note') { if (b.code !== 'NOT_RECORDED_YET') blocks.push({ type: 'small', text: note(language, b.code, { ...b.params, ...(b.params?.section ? { section: SECTION_TITLES[language][String(b.params.section) as SectionKey] ?? String(b.params.section) } : {}) }) }); continue; }
      if (b.type === 'chart') { blocks.push(chartOf(language, b.chart)); continue; }
      if (b.type === 'lines') {
        if (s.key === 'HER_WORDS') {
          const said = b.lines.filter((l) => !l.key.startsWith('words:question:')), asks = b.lines.filter((l) => l.key.startsWith('words:question:'));
          if (said.length) blocks.push({ type: 'lines', lines: said.map((l) => ({ text: l.text, from: [l.provenance] })) });
          if (asks.length) blocks.push({ type: 'numbered', label: label(language, 'questions'), items: asks.map((l) => l.text) });
          continue;
        }
        if (s.key === 'FINDINGS') {
          const beside = b.lines.filter((l) => l.text.includes(UNTESTED)), said = b.lines.filter((l) => !l.text.includes(UNTESTED));
          if (said.length) blocks.push({ type: 'lines', lines: said.map((l) => ({ text: withDays(language, l.text), from: [l.provenance] })) });
          if (beside.length) blocks.push({ type: 'small', text: `${label(language, 'beside')} ${beside.map((l) => { const name = l.text.slice(0, l.text.indexOf(UNTESTED)).replace(/: $/, ''); return /^[A-Z]{2}/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1); }).join('; ')}.` });
          continue;
        }
        const counts = new Map<string, string[]>(), rest: typeof b.lines = [];
        for (const l of b.lines) { const m = /^([a-z-]+) · (.+): (\d+)$/.exec(l.text); if (s.key === 'CONDITIONS' && m) counts.set(m[1]!, [...(counts.get(m[1]!) ?? []), `${m[2]} ${m[3]}`]); else rest.push(l); }
        if (rest.length && s.key !== 'PREGNANCY') blocks.push({ type: 'lines', lines: rest.map((l) => ({ text: withDays(language, l.text), from: [l.provenance] })) });
        // on a page about her pregnancy the weeks and the due date already stand at the top when there is a first page
        if (rest.length && s.key === 'PREGNANCY' && !model.sections.some((x) => x.key === 'FIRST_PAGE')) blocks.push({ type: 'lines', lines: rest.map((l) => ({ text: withDays(language, l.text), from: [l.provenance] })) });
        for (const [name, parts] of counts) blocks.push({ type: 'small', text: `${fill(language, 'recordsKept', { name: NAMES[name] ?? up(name.replace(/-/g, ' ')) })} ${parts.join(', ')}` });
        continue;
      }
      if (s.key === 'SYMPTOMS') { blocks.push(...symptoms(language, b.rows)); continue; }
      if (s.key === 'MEASUREMENTS') { blocks.push(...readings(language, b.rows)); continue; }
      if (s.key === 'CYCLES') {
        const byStart = [...b.rows].sort((x, y) => (x.cells[0] ?? '').localeCompare(y.cells[0] ?? ''));
        blocks.push({ type: 'table', columns: ['colStarted', 'colEnded', 'colBleeding', 'cycleLength'], rows: b.rows.map((r) => {
          const [start = '', end = ''] = r.cells, next = byStart[byStart.indexOf(r) + 1]?.cells[0];
          return { cells: [dated(start), dated(end), start && end ? String(days(start, end) + 1) : '', start && next ? String(days(start, next)) : ''], from: [r.provenance] };
        }) });
        continue;
      }
      // a column with nothing in any row is not printed
      const keep = b.columns.map((_, i) => i === 0 || b.rows.some((r) => (r.cells[i] ?? '') !== ''));
      blocks.push({ type: 'table', columns: b.columns.filter((_, i) => keep[i]), rows: b.rows.map((r) => ({ cells: r.cells.filter((_, i) => keep[i]).map((cell, i) => (ISO.test(cell) ? dated(cell) : s.key === 'ALLERGIES' ? cell.split(' · ').filter((part, at) => at === 0 || !/^[A-Z_]+$/.test(part)).join(' · ') : i === 0 || ['active', 'inactive'].includes(cell) || s.key !== 'LABS' ? up(cell) : cell)), from: [r.provenance] })) });
    }
    if (blocks.length) sections.push({ key: s.key, blocks });
  }
  const about = [
    model.identity?.name ? { label: label(language, 'name'), text: model.identity.name } : null,
    model.identity?.dateOfBirth ? { label: label(language, 'dateOfBirth'), text: dated(model.identity.dateOfBirth) } : null,
    model.appointment ? { label: label(language, 'appointment'), text: dated(model.appointment.date) } : null,
    { label: label(language, 'generated'), text: dated(model.generatedOn) },
    model.range.from || model.range.to ? { label: label(language, 'period'), text: `${model.range.from ? dated(model.range.from) : '…'} – ${dated(model.range.to ?? model.generatedOn)}` } : null,
  ].filter((x) => x !== null);
  return { title: label(language, TITLE[model.purpose]), about, sections, nothing: nothing.length ? `${label(language, 'nothingFor')} ${nothing.join(', ')}` : null };
}
