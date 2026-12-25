import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = join(process.cwd(), 'src/modules');
/** Where text about a medicine, or about how she responded to one, is written for her. */
const PLACES = ['medications', 'medication-reminders', 'notifications', 'health-timeline', 'data-rights'];
const CLAIM = /\b(effective(ness)?|efficacy|it works|is working|worked|helps?|helped|relief|relieved|cured?|improv(es|ed|ement)|successful(ly)? treat\w*|responded well)\b/i;

const files = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : files(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
/** The text in quotes, without comments: what could reach her. */
const literals = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').match(/'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g) ?? [];

/** MED-053: a reported response is never presented as proof that a medicine works. */
describe('wording about medicines (M8.2, MED-053)', () => {
  it('nothing the backend would show her claims a medicine worked or helped', () => {
    const found = PLACES.flatMap((place) => files(join(SRC, place))).flatMap((file) =>
      literals(readFileSync(file, 'utf8'))
        .filter((text) => CLAIM.test(text))
        .map((text) => `${relative(SRC, file)}: ${text.slice(0, 80)}`),
    );
    expect(found).toEqual([]);
  });

  it('would find such a claim', () => {
    for (const claim of ["'This medicine is working'", "'Your response shows it is effective'", "`It helped ${n} times`"]) {
      expect(literals(`const x = ${claim};`).some((text) => CLAIM.test(text))).toBe(true);
    }
  });
});
