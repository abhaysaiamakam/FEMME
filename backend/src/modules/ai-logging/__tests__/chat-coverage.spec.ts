import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { CHAT_COVERAGE, EXEMPTION_CATEGORIES } from '../chat-coverage.js';
import { CONFIRMABLE, DRAFT_KINDS } from '../ai-log-kinds.js';

/**
 * The coverage guard (M13.10 wave 4, plan D7). Every route that writes (POST, PUT, PATCH, DELETE) must be in the registry with what
 * conversation does about it. A new record without a chat kind or an exemption with a reason fails the build, so that conversation cannot
 * silently fall behind the app.
 */
const MODULES = join(import.meta.dirname, '..', '..');
/** Raising this needs the owner's decision: it is the number of records she can write in the app that conversation cannot yet. */
// 1: appointments by chat, owner decision 2026-12-21 (H3 Option D); closes with the H5 chat kinds
const APPROVED_GAPS = 1;

function walk(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? walk(path) : name.endsWith('.controller.ts') ? [path] : [];
  });
}

function routesOf(): { keys: string[]; decorators: number } {
  const keys: string[] = [];
  let decorators = 0;
  for (const file of walk(MODULES)) {
    const source = readFileSync(file, 'utf8');
    decorators += (source.match(/@(?:Post|Put|Patch|Delete)\(/g) ?? []).length;
    const controller = /@Controller\(\s*(?:'([^']*)'|\{[^}]*path:\s*'([^']*)'[^}]*\})?\s*\)/.exec(source);
    const base = controller ? (controller[1] ?? controller[2] ?? '') : '';
    for (const match of source.matchAll(/@(Post|Put|Patch|Delete)\(\s*(?:'([^']*)')?\s*\)/g)) {
      const path = `/${base}/${match[2] ?? ''}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
      keys.push(`${file.slice(MODULES.length + 1).replaceAll('\\', '/')}|${match[1].toUpperCase()} ${path}`);
    }
  }
  return { keys, decorators };
}

describe('every route that writes is accounted for in conversation (M13.10 D7)', () => {
  const { keys, decorators } = routesOf();

  it('reads every writing route of every controller', () => {
    // a decorator written in a form this reader does not understand would hide a route from the guard
    expect(keys.length).toBe(decorators);
    expect(keys.length).toBeGreaterThan(200);
  });

  it('has an entry for every route, and no entry for a route that is gone', () => {
    const registry = Object.keys(CHAT_COVERAGE);
    expect(keys.filter((key) => !(key in CHAT_COVERAGE)), 'a route with no entry: add its chat kind or an exemption with a reason').toEqual([]);
    expect(registry.filter((key) => !keys.includes(key)), 'an entry for a route that no longer exists').toEqual([]);
  });

  it('gives every entry a chat kind, a correction, or a reason', () => {
    for (const [key, entry] of Object.entries(CHAT_COVERAGE)) {
      if ('chat' in entry) {
        expect(entry.chat.length, key).toBeGreaterThan(0);
        for (const kind of entry.chat) expect(CONFIRMABLE.has(kind), `${key}: ${kind} cannot be confirmed`).toBe(true);
      } else if ('corrects' in entry) {
        for (const kind of entry.corrects) expect(DRAFT_KINDS.includes(kind), key).toBe(true);
        expect(key.includes('|PATCH '), `${key}: only a change can be a correction`).toBe(true);
      } else if ('exempt' in entry) {
        expect(EXEMPTION_CATEGORIES.includes(entry.exempt), key).toBe(true);
        expect(entry.reason.trim().length, `${key}: say why`).toBeGreaterThan(15);
      } else {
        expect(entry.gap.trim().length, `${key}: say what is missing`).toBeGreaterThan(15);
      }
    }
  });

  it('never lets conversation delete, or touch consent, an account or a staff tool', () => {
    for (const [key, entry] of Object.entries(CHAT_COVERAGE)) {
      if (key.includes('|DELETE ')) expect('exempt' in entry && entry.exempt === 'DELETION', key).toBe(true);
      if (/^(?:authentication|identity|data-rights|consent|governance)\//.test(key)) expect('exempt' in entry, key).toBe(true);
    }
  });

  it('pins the records conversation cannot yet write, so that the list can only grow by the owner\'s decision', () => {
    expect(Object.values(CHAT_COVERAGE).filter((entry) => 'gap' in entry).length).toBe(APPROVED_GAPS);
  });

  it('reaches every kind of draft from some route: no kind is built that no write path names', () => {
    const named = new Set<string>();
    for (const entry of Object.values(CHAT_COVERAGE)) for (const kind of 'chat' in entry ? entry.chat : 'corrects' in entry ? entry.corrects : []) named.add(kind);
    // the updates that find their own target (a period's end, a symptom that is over, the end of trying) change a record the same routes created
    const updates = new Set(['SYMPTOM_UPDATE', 'PERIOD_END', 'TRYING_END', 'CORRECTION']);
    expect([...CONFIRMABLE].filter((kind) => !named.has(kind) && !updates.has(kind))).toEqual([]);
  });
});
