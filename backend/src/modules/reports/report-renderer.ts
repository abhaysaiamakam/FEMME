import { join } from 'node:path';

import PDFDocument from 'pdfkit';

import { LABELS, PROVENANCE_WORDS, SECTION_TITLES, label, type LabelKey } from './report-labels.js';
import { dayWords, layOut, type PrintBlock } from './report-layout.js';
import { LIMITS, PROVENANCE_LABELS, type ChartSpec, type ProvenanceLabel, type ReportModel, type ReportLanguage } from './report-model.js';

const FONTS = join(import.meta.dirname, '../../../assets/fonts');
type Script = 'latin' | 'hi' | 'te' | 'kn';
const SCRIPT_OF = (code: number): Script | null => (code >= 0x0900 && code <= 0x097f ? 'hi' : code >= 0x0c00 && code <= 0x0c7f ? 'te' : code >= 0x0c80 && code <= 0x0cff ? 'kn' : null);
const TAG: Record<ProvenanceLabel, string> = { ENTERED_BY_HER: 'E', FROM_DOCUMENT: 'D', IMPORTED: 'I', CLINICIAN_CONFIRMED: 'C', SYSTEM_GENERATED: 'S' };
const INK = '#1a1a1a';
const GREY = '#666666';
const LIGHT = '#d9d9d9';
const ACCENT = '#7a2a52';
const TINT = '#f7f0f4';
/** Where the content of a page ends; the footer stands below it. */
const FOOT = 74;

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
    const print = layOut(model);
    const doc = new PDFDocument({
      size: 'A4', margins: { top: 60, bottom: 48, left: 48, right: 48 }, bufferPages: true, lang: language, displayTitle: true,
      info: { Title: print.title, Author: 'FEMME: prepared by the patient', Subject: 'Health summary', Creator: 'FEMME', Producer: 'FEMME report engine', CreationDate: new Date(`${model.generatedOn}T00:00:00.000Z`) },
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
      const room = (needed: number): void => { if (doc.y + needed > doc.page.height - FOOT) { doc.addPage(); pageCount += 1; if (pageCount > LIMITS.pages) throw new ReportTooLong(); } };
      pageCount = 1;

      // who it is about, what it covers, and what kind of paper this is
      doc.rect(0, 0, doc.page.width, 8).fillColor(ACCENT).fill();
      write('FEMME', { size: 9, bold: true, color: ACCENT, x: left, y: 34 });
      write(print.title, { size: 20, bold: true, color: INK, x: left, y: 48 });
      doc.moveDown(0.35);
      {
        const cols = 3, w = (width - 24) / cols, rows = Math.ceil(print.about.length / cols), y = doc.y;
        const rowHeights = Array.from({ length: rows }, (_, k) => Math.max(...print.about.slice(k * cols, k * cols + cols).map((a) => heightOf(a.text, w - 12, 10, true))) + 17);
        const tall = rowHeights.reduce((a, b) => a + b, 0) + 12;
        doc.roundedRect(left, y, width, tall, 6).fillColor(TINT).fill();
        print.about.forEach((a, i) => {
          const at = y + 9 + rowHeights.slice(0, Math.floor(i / cols)).reduce((m, b) => m + b, 0), x = left + 12 + (i % cols) * w;
          write(a.label, { size: 7.5, color: GREY, x, y: at, width: w - 12 });
          write(a.text, { size: 10, bold: true, x, y: at + 11, width: w - 12 });
        });
        doc.x = left; doc.y = y + tall + 7;
      }
      write(label(language, 'notRecord'), { size: 8.5, color: GREY, x: left, y: doc.y });
      const tags = (from: ProvenanceLabel[]): string => `[${from.map((p) => TAG[p]).join(', ')}]`;

      const section = (key: string, needed: number): void => {
        room(needed);
        doc.moveDown(0.75);
        write(SECTION_TITLES[language][key as keyof (typeof SECTION_TITLES)['en']] ?? key, { size: 13, bold: true, color: ACCENT, x: left, y: doc.y });
        doc.moveTo(left, doc.y + 1).lineTo(left + width, doc.y + 1).strokeColor(ACCENT).lineWidth(0.7).stroke();
        doc.y += 7; doc.x = left;
      };

      const chart = (spec: ChartSpec, title: string): void => {
        const h = spec.kind === 'BARS' ? 88 : 96;
        room(h + 44);
        doc.y += 4;
        write(title, { size: 9, bold: true, x: left, y: doc.y });
        const x0 = left + 28;
        const w = width - 40;
        const y0 = doc.y + 6;
        doc.strokeColor(GREY).lineWidth(0.6).moveTo(x0, y0).lineTo(x0, y0 + h).lineTo(x0 + w, y0 + h).stroke();
        if (spec.kind === 'BARS') {
          const max = Math.max(1, ...spec.points.map((p) => p.value), spec.meanLine ?? 0);
          const slot = w / Math.max(1, spec.points.length);
          spec.points.forEach((p, i) => {
            const bh = (p.value / max) * (h - 14);
            doc.rect(x0 + i * slot + (slot - Math.min(46, slot * 0.6)) / 2, y0 + h - bh, Math.min(46, slot * 0.6), bh).fillColor(ACCENT).fill();
            doc.fillColor(INK).font('latin').fontSize(7).text(String(p.value), x0 + i * slot, y0 + h - bh - 9, { width: slot, align: 'center' });
            write(p.label, { size: spec.points.length > 8 ? 6 : 7, color: GREY, x: x0 + i * slot, y: y0 + h + 3, width: slot, align: 'center' });
          });
          if (spec.meanLine !== null) {
            const ym = y0 + h - (spec.meanLine / max) * (h - 14);
            doc.strokeColor(INK).lineWidth(0.7).dash(3, { space: 2 }).moveTo(x0, ym).lineTo(x0 + w, ym).stroke().undash();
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
          write(dayWords(language, spec.points[0]?.date ?? ''), { size: 7, color: GREY, x: x0, y: y0 + h + 3, width: 90 });
          write(dayWords(language, spec.points.at(-1)?.date ?? ''), { size: 7, color: GREY, x: x0 + w - 90, y: y0 + h + 3, width: 90, align: 'right' });
          if (spec.band) write(`${label(language, 'printedRange')}: ${spec.band.low}–${spec.band.high}`, { size: 7, color: GREY, x: x0 + 100, y: y0 + h + 3, width: w - 200, align: 'center' });
        }
        doc.y = y0 + h + 20;
        doc.x = left;
      };

      const bullets = (lines: Array<{ text: string; from: ProvenanceLabel[] }>, x0: number, w: number): void => {
        for (const line of lines) {
          const body = `${line.text}  ${tags(line.from)}`;
          room(heightOf(body, w - 12, 10) + 4);
          const y = doc.y;
          doc.circle(x0 + 3, y + 7, 1.5).fillColor(ACCENT).fill();
          write(body, { x: x0 + 12, y, width: w - 12 });
          doc.x = left;
        }
      };
      const block = (b: PrintBlock): void => {
        if (b.type === 'small') { room(18); write(b.text, { size: 8.5, color: GREY, x: left, y: doc.y }); doc.moveDown(0.2); return; }
        if (b.type === 'chart') { chart(b.chart, b.title); return; }
        if (b.type === 'lines') { bullets(b.lines, left, width); doc.moveDown(0.2); return; }
        if (b.type === 'numbered') {
          room(40);
          doc.y += 3;
          write(b.label, { size: 9, bold: true, x: left, y: doc.y });
          b.items.forEach((item, i) => { room(heightOf(item, width - 18, 10) + 4); const y = doc.y; write(`${i + 1}.`, { x: left, y, width: 16 }); write(item, { x: left + 18, y, width: width - 18 }); doc.x = left; });
          doc.moveDown(0.2);
          return;
        }
        if (b.type === 'pairs') {
          for (const pair of b.pairs) {
            room(Math.max(heightOf(pair.label, 122, 9.5, true), pair.items.reduce((n, l) => n + heightOf(`${l.text}  ${tags(l.from)}`, width - 142, 10), 0)) + 6);
            const y = doc.y;
            write(pair.label, { size: 9.5, bold: true, x: left, y, width: 122 });
            const under = doc.y;
            doc.y = y;
            bullets(pair.items, left + 130, width - 130);
            doc.y = Math.max(doc.y, under) + 3; doc.x = left;
            doc.moveTo(left, doc.y).lineTo(left + width, doc.y).strokeColor('#eeeeee').lineWidth(0.5).stroke();
            doc.y += 4;
          }
          return;
        }
        const cols = b.columns.length;
        const widths = b.columns.map((_, i) => (cols === 1 ? width - 24 : i === 0 ? (width - 24) * 0.38 : ((width - 24) * 0.62) / (cols - 1)));
        const header = () => {
          const y = doc.y;
          doc.rect(left, y - 1, width, 15).fillColor('#f1e8ef').fill();
          let x = left + 2;
          b.columns.forEach((c, i) => { write(LABELS[language][c as LabelKey] ?? c, { size: 8, bold: true, x, y: y + 2, width: widths[i] }); x += widths[i] as number; });
          doc.y = y + 17; doc.x = left;
        };
        room(40);
        header();
        for (const row of b.rows) {
          const cellHeights = row.cells.map((cell, i) => heightOf(cell, (widths[i] as number) - 4, 8.5));
          const h = Math.max(...cellHeights, 10) + 3;
          if (doc.y + h > doc.page.height - FOOT) { doc.addPage(); pageCount += 1; if (pageCount > LIMITS.pages) throw new ReportTooLong(); header(); }
          const y = doc.y;
          let x = left + 2;
          row.cells.forEach((cell, i) => { write(cell, { size: 8.5, x, y, width: (widths[i] as number) - 4 }); x += widths[i] as number; });
          write(tags(row.from), { size: 7, color: GREY, x: left + width - 24, y: y + 1, width: 24, align: 'right' });
          doc.y = y + h; doc.x = left;
          doc.moveTo(left, doc.y - 1).lineTo(left + width, doc.y - 1).strokeColor('#eeeeee').lineWidth(0.4).stroke();
        }
        doc.moveDown(0.3);
      };

      for (const s of print.sections) {
        const first = s.blocks[0];
        section(s.key, first?.type === 'table' ? 96 : first?.type === 'chart' ? 190 : 74);
        for (const b of s.blocks) block(b);
      }
      if (print.nothing) { doc.moveDown(0.6); room(heightOf(print.nothing, width, 9) + 6); write(print.nothing, { size: 9, color: GREY, x: left, y: doc.y }); }
      if (model.aiSummary) {
        section('FINDINGS', 74);
        write(label(language, 'aiLabel'), { size: 8.5, color: ACCENT, bold: true });
        write(model.aiSummary.text, { size: 10 });
      }

      const used = new Set<ProvenanceLabel>(print.sections.flatMap((s) => s.blocks.flatMap((b) => (b.type === 'pairs' ? b.pairs.flatMap((p) => p.items.flatMap((i) => i.from)) : b.type === 'lines' ? b.lines.flatMap((l) => l.from) : b.type === 'table' ? b.rows.flatMap((x) => x.from) : b.type === 'numbered' ? ['ENTERED_BY_HER' as const] : []))));
      // the legend, once, at the end of the content
      room(70);
      doc.moveDown(0.8);
      write(label(language, 'legend'), { size: 9, bold: true });
      write(PROVENANCE_LABELS.filter((p) => used.has(p)).map((p) => `[${TAG[p]}] ${PROVENANCE_WORDS[language][p]}`).join('     '), { size: 8, color: GREY });

      // every page: the honest footer, the report id and hash, and page x of n; a draft is marked
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i += 1) {
        doc.switchToPage(i);
        doc.page.margins.bottom = 0;
        if (i > range.start) write([print.title, model.identity?.name].filter(Boolean).join(' · '), { size: 8, color: GREY, x: left, y: 32, width });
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
