import { join } from 'node:path';

import PDFDocument from 'pdfkit';

import { LABELS, NOTE_WORDS, PROVENANCE_WORDS, SECTION_TITLES, label, note, type LabelKey } from './report-labels.js';
import { LIMITS, PROVENANCE_LABELS, type Block, type ChartSpec, type ProvenanceLabel, type ReportModel, type ReportLanguage } from './report-model.js';

const FONTS = join(import.meta.dirname, '../../../assets/fonts');
type Script = 'latin' | 'hi' | 'te' | 'kn';
const SCRIPT_OF = (code: number): Script | null => (code >= 0x0900 && code <= 0x097f ? 'hi' : code >= 0x0c00 && code <= 0x0c7f ? 'te' : code >= 0x0c80 && code <= 0x0cff ? 'kn' : null);
const TAG: Record<ProvenanceLabel, string> = { ENTERED_BY_HER: 'E', FROM_DOCUMENT: 'D', IMPORTED: 'I', CLINICIAN_CONFIRMED: 'C', SYSTEM_GENERATED: 'S' };
const INK = '#1a1a1a';
const GREY = '#666666';
const LIGHT = '#d9d9d9';
const ACCENT = '#7a2a52';

export class ReportTooLong extends Error {
  constructor() { super('REPORT_TOO_LONG'); }
}

/** Splits a string into runs of one script, so each is set in a font that has its letters (her words may mix English with her own language). */
export function runsOf(value: string): Array<{ script: Script; text: string }> {
  const runs: Array<{ script: Script; text: string }> = [];
  let current: Script = 'latin';
  for (const ch of value) {
    const own = SCRIPT_OF(ch.codePointAt(0) as number);
    const script: Script = own ?? (/\s|[.,;:!?()'"\-–—/\d%·•]/.test(ch) ? current : 'latin');
    const last = runs[runs.length - 1];
    if (last && last.script === script) last.text += ch;
    else { runs.push({ script, text: ch }); current = script; }
  }
  return runs;
}

export interface RenderOptions { reportId: string; hash: string; draft: boolean }
export interface Rendered { buffer: Buffer; pageCount: number }

/**
 * Draws the approved model as a PDF (M9.3 R4; CLN-021, CLN-051, CLN-052). Vector charts, fonts for four scripts, provenance tags on every line, a legend,
 * the report id and hash on every page, and the honest footer. It draws what the model says and nothing else: no record is read here.
 */
export function renderReport(model: ReportModel, options: RenderOptions): Promise<Rendered> {
  return new Promise((resolve, reject) => {
    const language: ReportLanguage = model.language;
    const doc = new PDFDocument({
      size: 'A4', margins: { top: 56, bottom: 64, left: 48, right: 48 }, bufferPages: true, lang: language, displayTitle: true,
      info: { Title: LABELS[language].title, Author: 'FEMME: prepared by the patient', Subject: 'Health summary', Creator: 'FEMME', Producer: 'FEMME report engine', CreationDate: new Date(`${model.generatedOn}T00:00:00.000Z`) },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve({ buffer: Buffer.concat(chunks), pageCount }));
    let pageCount = 0;
    try {
      for (const [name, file] of [['latin', 'NotoSans-Regular.ttf'], ['latin-bold', 'NotoSans-Bold.ttf'], ['hi', 'NotoSansDevanagari-Regular.ttf'], ['hi-bold', 'NotoSansDevanagari-Bold.ttf'], ['te', 'NotoSansTelugu-Regular.ttf'], ['te-bold', 'NotoSansTelugu-Bold.ttf'], ['kn', 'NotoSansKannada-Regular.ttf'], ['kn-bold', 'NotoSansKannada-Bold.ttf']] as const) doc.registerFont(name, join(FONTS, file));
      const width = doc.page.width - 96;
      const left = 48;
      const write = (value: string, opts: { size?: number; bold?: boolean; color?: string; x?: number; y?: number; width?: number; align?: 'left' | 'center' | 'right' } = {}): void => {
        const runs = runsOf(value);
        const size = opts.size ?? 10;
        doc.fillColor(opts.color ?? INK).fontSize(size);
        runs.forEach((run, index) => {
          doc.font(opts.bold ? `${run.script}-bold` : run.script);
          const last = index === runs.length - 1;
          const textOptions = { width: opts.width ?? width, continued: !last, align: opts.align ?? 'left', lineGap: 2 };
          if (index === 0 && opts.x !== undefined) doc.text(run.text, opts.x, opts.y ?? doc.y, textOptions);
          else doc.text(run.text, textOptions);
        });
        if (runs.length === 0) doc.text('', {});
      };
      const heightOf = (value: string, w: number, size: number, bold = false): number => {
        let total = 0;
        for (const run of runsOf(value)) { doc.font(bold ? `${run.script}-bold` : run.script).fontSize(size); total = Math.max(total, doc.heightOfString(run.text, { width: w, lineGap: 2 })); }
        return total || size + 2;
      };
      const room = (needed: number): void => { if (doc.y + needed > doc.page.height - 64) { doc.addPage(); pageCount += 1; if (pageCount > LIMITS.pages) throw new ReportTooLong(); } };
      pageCount = 1;

      // title block
      write(label(language, 'title'), { size: 19, bold: true, color: ACCENT });
      doc.moveDown(0.2);
      if (model.identity?.name || model.identity?.dateOfBirth) write([model.identity.name ? `${label(language, 'name')}: ${model.identity.name}` : null, model.identity.dateOfBirth ? `${label(language, 'dateOfBirth')}: ${model.identity.dateOfBirth}` : null].filter(Boolean).join('    '), { size: 11 });
      write(`${label(language, 'generated')} ${model.generatedOn} (${model.timeZone})${model.range.from || model.range.to ? `    ${label(language, 'period')}: ${model.range.from ?? '…'} ${label(language, 'to')} ${model.range.to ?? '…'}` : ''}`, { size: 9, color: GREY });
      write(label(language, 'notRecord'), { size: 9, color: GREY });
      doc.moveDown(0.6);

      const legendY = doc.y;
      void legendY;
      const section = (key: string, relatesTo: string[]): void => {
        room(60);
        doc.moveDown(0.5);
        write(SECTION_TITLES[language][key as keyof (typeof SECTION_TITLES)['en']] ?? key, { size: 13, bold: true, color: ACCENT });
        if (relatesTo.length) write(relatesTo.slice(0, 6).join(' · '), { size: 8, color: GREY });
        doc.moveTo(left, doc.y + 1).lineTo(left + width, doc.y + 1).strokeColor(LIGHT).lineWidth(0.7).stroke();
        doc.moveDown(0.4);
      };

      const chart = (spec: ChartSpec): void => {
        const h = 120;
        room(h + 34);
        const title = spec.title === 'cycleLength' ? label(language, 'cycleLength') : spec.title === 'symptomsPerMonth' ? SECTION_TITLES[language].SYMPTOMS : spec.title;
        write(`${title}${spec.unit ? ` (${spec.unit === 'days' ? label(language, 'days') : spec.unit})` : ''}`, { size: 9, bold: true });
        const x0 = left + 28;
        const w = width - 40;
        const y0 = doc.y + 6;
        doc.strokeColor(GREY).lineWidth(0.6).moveTo(x0, y0).lineTo(x0, y0 + h).lineTo(x0 + w, y0 + h).stroke();
        if (spec.kind === 'BARS') {
          const max = Math.max(1, ...spec.points.map((p) => p.value), spec.meanLine ?? 0);
          const slot = w / Math.max(1, spec.points.length);
          spec.points.forEach((p, i) => {
            const bh = (p.value / max) * (h - 14);
            doc.rect(x0 + i * slot + slot * 0.18, y0 + h - bh, slot * 0.64, bh).fillColor(ACCENT).fill();
            doc.fillColor(INK).font('latin').fontSize(7).text(String(p.value), x0 + i * slot, y0 + h - bh - 9, { width: slot, align: 'center' });
            doc.fillColor(GREY).fontSize(6).text(p.label, x0 + i * slot, y0 + h + 3, { width: slot, align: 'center' });
          });
          if (spec.meanLine !== null) {
            const ym = y0 + h - (spec.meanLine / max) * (h - 14);
            doc.strokeColor(INK).lineWidth(0.7).dash(3, { space: 2 }).moveTo(x0, ym).lineTo(x0 + w, ym).stroke().undash();
            doc.fillColor(INK).font('latin').fontSize(7).text(`${label(language, 'average')} ${spec.meanLine}`, x0 + 2, ym - 9, { width: 120 });
          }
        } else {
          const values = spec.points.map((p) => p.value);
          const low = Math.min(...values, spec.band?.low ?? Infinity);
          const high = Math.max(...values, spec.band?.high ?? -Infinity);
          const span = high - low || 1;
          const yOf = (v: number) => y0 + h - 8 - ((v - low) / span) * (h - 24);
          if (spec.band) doc.rect(x0, yOf(spec.band.high), w, Math.max(1, yOf(spec.band.low) - yOf(spec.band.high))).fillColor('#ece3ea').fill();
          const n = spec.points.length;
          spec.points.forEach((p, i) => { const x = x0 + 6 + (i / Math.max(1, n - 1)) * (w - 12); if (i === 0) doc.moveTo(x, yOf(p.value)); else doc.lineTo(x, yOf(p.value)); });
          doc.strokeColor(ACCENT).lineWidth(1.3).stroke();
          spec.points.forEach((p, i) => { const x = x0 + 6 + (i / Math.max(1, n - 1)) * (w - 12); doc.circle(x, yOf(p.value), 2).fillColor(ACCENT).fill(); });
          doc.fillColor(GREY).font('latin').fontSize(7).text(String(low), left, y0 + h - 8, { width: 26, align: 'right' }).text(String(high), left, y0, { width: 26, align: 'right' });
          doc.text(spec.points[0]?.date ?? '', x0, y0 + h + 3, { width: 90 }).text(spec.points.at(-1)?.date ?? '', x0 + w - 90, y0 + h + 3, { width: 90, align: 'right' });
          if (spec.band) doc.fillColor(GREY).text(`${label(language, 'printedRange')}: ${spec.band.low}–${spec.band.high}`, x0 + 100, y0 + h + 3, { width: w - 200, align: 'center' });
        }
        doc.y = y0 + h + 16;
        doc.x = left;
      };

      const block = (b: Block): void => {
        if (b.type === 'note') { room(18); write(note(language, b.code, { ...b.params, ...(b.params?.section ? { section: SECTION_TITLES[language][String(b.params.section) as keyof (typeof SECTION_TITLES)['en']] ?? String(b.params.section) } : {}) }), { size: 8.5, color: GREY }); doc.moveDown(0.2); return; }
        if (b.type === 'chart') { chart(b.chart); return; }
        if (b.type === 'lines') {
          for (const line of b.lines) {
            const body = `${line.text}${line.date ? `  ·  ${line.date}` : ''}  [${TAG[line.provenance]}]`;
            room(heightOf(body, width - 12, 10) + 4);
            const y = doc.y;
            doc.circle(left + 3, y + 6, 1.5).fillColor(ACCENT).fill();
            write(body, { x: left + 12, y, width: width - 12 });
            doc.x = left;
          }
          doc.moveDown(0.2);
          return;
        }
        const cols = b.columns.length;
        const widths = b.columns.map((_, i) => (cols === 1 ? width - 24 : i === 0 ? (width - 24) * 0.38 : ((width - 24) * 0.62) / (cols - 1)));
        const header = () => {
          const y = doc.y;
          doc.rect(left, y - 1, width, 14).fillColor('#f1e8ef').fill();
          let x = left + 2;
          b.columns.forEach((c, i) => { write(LABELS[language][c as LabelKey] ?? c, { size: 8, bold: true, x, y: y + 2, width: widths[i] }); x += widths[i] as number; });
          write('', {});
          doc.y = y + 16; doc.x = left;
        };
        room(40);
        header();
        for (const row of b.rows) {
          const cellHeights = row.cells.map((cell, i) => heightOf(cell, (widths[i] as number) - 4, 8.5));
          const h = Math.max(...cellHeights, 10) + 3;
          if (doc.y + h > doc.page.height - 64) { doc.addPage(); pageCount += 1; if (pageCount > LIMITS.pages) throw new ReportTooLong(); header(); }
          const y = doc.y;
          let x = left + 2;
          row.cells.forEach((cell, i) => { write(cell, { size: 8.5, x, y, width: (widths[i] as number) - 4 }); x += widths[i] as number; });
          write(`[${TAG[row.provenance]}]`, { size: 7, color: GREY, x: left + width - 20, y: y + 1, width: 20 });
          doc.y = y + h; doc.x = left;
          doc.moveTo(left, doc.y - 1).lineTo(left + width, doc.y - 1).strokeColor('#eeeeee').lineWidth(0.4).stroke();
        }
        doc.moveDown(0.3);
      };

      if (model.appointment) write(`${label(language, 'appointment')}: ${model.appointment.date}`, { size: 9, color: GREY });
      for (const s of model.sections) {
        section(s.key, s.relatesTo);
        if (s.key === 'HER_WORDS') write(label(language, 'herOwnWords'), { size: 8, color: GREY });
        for (const b of s.blocks) block(b);
      }
      if (model.aiSummary) {
        section('FINDINGS', []);
        write(label(language, 'aiLabel'), { size: 8.5, color: ACCENT, bold: true });
        write(model.aiSummary.text, { size: 10 });
      }

      // the legend, once, at the end of the content
      room(70);
      doc.moveDown(0.8);
      write(label(language, 'legend'), { size: 9, bold: true });
      for (const p of PROVENANCE_LABELS) write(`[${TAG[p]}]  ${PROVENANCE_WORDS[language][p]}`, { size: 8, color: GREY });
      void NOTE_WORDS;

      // every page: the honest footer, the report id and hash, and page x of n; a draft is marked
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i += 1) {
        doc.switchToPage(i);
        doc.page.margins.bottom = 0;
        doc.moveTo(left, doc.page.height - 56).lineTo(left + width, doc.page.height - 56).strokeColor(LIGHT).lineWidth(0.5).stroke();
        write(label(language, 'preparedBy'), { size: 7, color: GREY, x: left, y: doc.page.height - 52, width });
        write(`${label(language, 'reportId')} ${options.reportId.slice(0, 10)} · ${options.hash.slice(0, 12)} · ${label(language, 'page')} ${i + 1} ${label(language, 'of')} ${range.count}`, { size: 7, color: GREY, x: left, y: doc.page.height - 30, width, align: 'right' });
        if (options.draft) {
          doc.save().rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] });
          doc.font('latin-bold').fontSize(54).fillColor('#e8d6e0').opacity(0.55).text(LABELS[language].draftMark, 60, doc.page.height / 2 - 30, { width: doc.page.width - 120, align: 'center', lineBreak: false });
          doc.restore();
        }
      }
      pageCount = range.count;
      if (pageCount > LIMITS.pages) throw new ReportTooLong();
      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}
