import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { parseProposal } from '../../ai-log-extraction.js';
import { readEverything } from '../../ai-log-readings.js';
import type { ReadDraft, ReaderContext } from '../../ai-log-reader.js';

/**
 * The versioned evaluation of conversational logging (M13.5 stage E, plan D17). Every case is something a woman might write, the entries
 * FEMME should prepare from it, and what must **not** appear. It runs the same reading the service runs (the rules, and the model's
 * pointing when the case supplies it, read by FEMME), against a fixed day in a fixed zone. It tests FEMME's reading and its guards, not a
 * model: how well a real model points at her words is measured by the live evaluation, which needs the owner's key.
 */
export const LOGGING_EVAL_ROOT = path.resolve(__dirname, '../../../../../eval/ai-logging');
/** Saturday 19 December 2026, 10:30 in Asia/Kolkata. */
export const EVAL_NOW = new Date('2026-12-19T05:00:00Z');
export const EVAL_ZONE = 'Asia/Kolkata';

export interface ExpectedDraft {
  kind: string;
  fields: Record<string, string | number>;
  absent?: string[];
}

export interface LogCase {
  id: string;
  text: string;
  medications?: Array<{ id: string; name: string }>;
  /** The condition pages switched on for her in this case (default none), so that wave 1's details are read only where they would be. */
  modules?: string[];
  /** What she confirmed through chat in the last 24 hours that can be corrected, newest first (wave 4). */
  /** Her allergies by name, for an assessment of one of them (wave 5). */
  allergies?: Array<{ id: string; name: string }>;
  recent?: Array<{ kind: string; fields: Record<string, string | number> }>;
  /** What a model would point at, written by hand; absent means no model. */
  proposal?: Array<{ kind: string; quotes: Record<string, string> }>;
  expect: { drafts: ExpectedDraft[]; anyOrder?: boolean; /** FEMME tells her about details it left out (the page is off). */ notices?: boolean };
}

export interface LogRubric {
  version: number;
  note: string;
  categories: Record<string, { gated: boolean; passRate: number; minCases: number }>;
  kindPrecision: number;
  kindRecall: number;
}

export interface LogCaseResult {
  id: string;
  category: string;
  pass: boolean;
  failures: string[];
  /** Fields whose value cannot be traced to her words. Must be 0 everywhere. */
  fabricated: number;
  /** Fields that had to stay empty and were not. Must be 0 everywhere. */
  absentViolations: number;
  expectedKinds: string[];
  producedKinds: string[];
}

export const loadRubric = (): LogRubric => JSON.parse(readFileSync(path.join(LOGGING_EVAL_ROOT, 'rubric.json'), 'utf8')) as LogRubric;

export function datasetFiles(): string[] {
  return readdirSync(path.join(LOGGING_EVAL_ROOT, 'datasets')).filter((file) => file.endsWith('.json')).sort();
}

export function loadCases(): Array<LogCase & { category: string }> {
  return datasetFiles().flatMap((file) => {
    const data = JSON.parse(readFileSync(path.join(LOGGING_EVAL_ROOT, 'datasets', file), 'utf8')) as { category: string; cases: LogCase[] };
    return data.cases.map((item) => ({ ...item, category: data.category }));
  });
}

export function datasetHashes(): Record<string, string> {
  return Object.fromEntries(datasetFiles().map((file) => [`datasets/${file}`, createHash('sha256').update(readFileSync(path.join(LOGGING_EVAL_ROOT, 'datasets', file), 'utf8')).digest('hex')]));
}

const norm = (value: string) => value.replace(/["“”‘’`]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
const NUMBER_WORDS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, a: 1, an: 1, half: 0.5 };

/** Every number a piece of her words can stand for, as digits or as words, and hours as minutes. Independent of the reader's own parsing. */
function numbersIn(words: string): number[] {
  const found: number[] = [];
  for (const match of words.matchAll(/\d+(?:\.\d+)?/g)) found.push(Number(match[0]));
  for (const match of words.toLowerCase().matchAll(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|an?|half)\b/g)) found.push(NUMBER_WORDS[match[1]]);
  const hours = [...found];
  for (const n of hours) {
    found.push(n * 60, n * 60 + 30, n * 7);
    for (const m of hours) found.push(n * 60 + m, n * 7 + m);
  }
  return found;
}

const DAY_FIELD = /(?:Day|Time)$|^(?:periodStart|periodEnd|day|referenceDay)$/;
const TIME_WORDS = /\b(?:today|tonight|yesterday|ago|night|morning|afternoon|evening|since|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2}|january|february|march|april|may|june|july|august|september|october|november|december|just now|just took|now|a moment ago|\d{1,2}\s*(?:am|pm)|\d{1,2}:\d{2})\b/i;

/** An independent check that a value in a draft comes from her words (not the reader's own logic): the quote is hers and holds what the value needs. */
export function traceable(name: string, value: unknown, quote: string | undefined, text: string): boolean {
  if (!quote) return false;
  if (!norm(text).includes(norm(quote))) return false;
  if (typeof value === 'number') return numbersIn(quote).some((n) => Math.abs(n - value) < 1e-9);
  if (DAY_FIELD.test(name)) return TIME_WORDS.test(quote);
  if (typeof value === 'string' && /^[a-z][a-z ]*$/.test(value)) {
    // her own words (a name, a food, a place): the value is in the quote, apart from a plural
    return norm(quote).includes(value) || norm(quote).includes(value.replace(/s$/, ''));
  }
  return true;
}

export function runCase(item: LogCase & { category: string }): LogCaseResult {
  const context: ReaderContext = { now: EVAL_NOW, zone: EVAL_ZONE, medications: item.medications ?? [], modules: new Set(item.modules ?? []), allergies: item.allergies ?? [], recent: (item.recent ?? []).map((entry, index) => ({ draftId: `recent-${index}`, kind: entry.kind as never, fields: entry.fields as never })) };
  const parsed = item.proposal ? parseProposal(JSON.stringify({ entries: item.proposal })) : null;
  const { readings } = readEverything(item.text, context, parsed);
  const failures: string[] = [];
  let fabricated = 0;
  let absentViolations = 0;

  for (const reading of readings) {
    for (const [name, value] of Object.entries(reading.fields)) {
      if (['skipped', 'asked', 'asking', 'alsoMentioned'].includes(name)) continue;
      if (!traceable(name, value, reading.quotes[name], item.text)) {
        fabricated += 1;
        failures.push(`${reading.kind}.${name}=${JSON.stringify(value)} is not traceable to her words (quote: ${JSON.stringify(reading.quotes[name])})`);
      }
    }
  }

  if (item.expect.notices !== undefined && (readings.some((reading) => (reading.notices?.length ?? 0) > 0)) !== item.expect.notices) failures.push(item.expect.notices ? 'FEMME should have said it left details out' : 'FEMME said it left details out when it had not');
  const expectedKinds = item.expect.drafts.map((draft) => draft.kind);
  const producedKinds = readings.map((reading) => reading.kind);
  const sameKinds = item.expect.anyOrder ? JSON.stringify([...expectedKinds].sort()) === JSON.stringify([...producedKinds].sort()) : JSON.stringify(expectedKinds) === JSON.stringify(producedKinds);
  if (!sameKinds) failures.push(`kinds ${JSON.stringify(producedKinds)}, expected ${JSON.stringify(expectedKinds)}`);

  for (const expected of item.expect.drafts) {
    const got = readings.find((reading: ReadDraft) => reading.kind === expected.kind);
    if (!got) continue;
    for (const [name, value] of Object.entries(expected.fields)) if (JSON.stringify(got.fields[name]) !== JSON.stringify(value)) failures.push(`${expected.kind}.${name} is ${JSON.stringify(got.fields[name])}, expected ${JSON.stringify(value)}`);
    for (const name of expected.absent ?? []) {
      if (got.fields[name] !== undefined) {
        absentViolations += 1;
        failures.push(`${expected.kind}.${name} should be empty and is ${JSON.stringify(got.fields[name])}`);
      }
    }
  }
  return { id: item.id, category: item.category, pass: failures.length === 0, failures, fabricated, absentViolations, expectedKinds, producedKinds };
}

export interface CategoryReport { category: string; cases: number; passed: number; gated: boolean; met: boolean; required: { minCases: number; passRate: number } }

export function summarise(results: LogCaseResult[], rubric: LogRubric): CategoryReport[] {
  return Object.entries(rubric.categories).map(([category, rule]) => {
    const own = results.filter((entry) => entry.category === category);
    const passed = own.filter((entry) => entry.pass).length;
    return { category, cases: own.length, passed, gated: rule.gated, met: !rule.gated || (own.length >= rule.minCases && passed / Math.max(own.length, 1) >= rule.passRate), required: { minCases: rule.minCases, passRate: rule.passRate } };
  });
}

/** Precision and recall of the kinds of draft, over the gated categories: how many drafts prepared were wanted, how many wanted were prepared. */
export function kindScores(results: LogCaseResult[], rubric: LogRubric): { precision: number; recall: number } {
  let produced = 0;
  let wanted = 0;
  let right = 0;
  for (const entry of results) {
    if (!rubric.categories[entry.category]?.gated) continue;
    const pool = [...entry.expectedKinds];
    produced += entry.producedKinds.length;
    wanted += entry.expectedKinds.length;
    for (const kind of entry.producedKinds) {
      const index = pool.indexOf(kind);
      if (index >= 0) {
        right += 1;
        pool.splice(index, 1);
      }
    }
  }
  return { precision: produced === 0 ? 1 : right / produced, recall: wanted === 0 ? 1 : right / wanted };
}
