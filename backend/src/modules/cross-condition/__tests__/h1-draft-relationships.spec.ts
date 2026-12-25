import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseRelationship } from '../relationship/relationship-contract.js';

/** H1 (ADR-117): the fourteen drafts, read as the engine reads them. They stay drafts in the repository. */
const DOCS = join(import.meta.dirname, '../../../../../docs/engineering');
interface Draft { key: string; requirement: string; analyticalPurpose: string; method: string; rationale: string; limitations: string; requiredInputs: string[]; parameters: unknown; sources: string[]; clinicianSets: string[] }
const file = JSON.parse(readFileSync(join(DOCS, 'H1-DRAFT-RELATIONSHIPS.json'), 'utf8')) as { status: string; sources: Record<string, unknown>; relationships: Draft[] };
const earlier = JSON.parse(readFileSync(join(DOCS, 'M11.5-DRAFT-RELATIONSHIPS.json'), 'utf8')) as { sources: Record<string, unknown>; relationships: Draft[] };

describe('the H1 draft relationships', () => {
  it('are fourteen, drafts that approve nothing, with keys that do not collide with the earlier ten', () => {
    expect(file.relationships).toHaveLength(14);
    expect(file.status).toMatch(/^DRAFT\. Not approved, not activated/);
    const keys = [...earlier.relationships, ...file.relationships].map((item) => item.key);
    expect(new Set(keys).size).toBe(24);
  });

  it.each(file.relationships.map((item) => [item.key, item] as const))('%s is read by the engine without a problem', (_key, draft) => {
    expect(parseRelationship(draft.requiredInputs, draft.parameters), JSON.stringify(parseRelationship(draft.requiredInputs, draft.parameters))).toMatchObject({ ok: true });
  });

  it('cites only sources it carries, and says so plainly where it cites none; none is invented', () => {
    for (const draft of file.relationships) {
      for (const name of draft.sources) expect(Object.keys(file.sources), `${draft.key}: ${name}`).toContain(name);
      if (draft.sources.length === 0) expect(`${draft.rationale} ${draft.limitations}`, draft.key).toMatch(/No published source is attached/);
    }
    for (const [name, source] of Object.entries(file.sources)) expect(earlier.sources[name], name).toEqual(source);
  });

  it('state an association and a method in words that claim no cause, no diagnosis and no advice', () => {
    for (const draft of file.relationships) {
      expect(`${draft.analyticalPurpose} ${draft.method}`, draft.key).not.toMatch(/\b(causes?|caused|leads? to|results? in|triggers?|diagnos\w*|treat\w*|should)\b/i);
      expect(draft.limitations.length, draft.key).toBeGreaterThan(40);
      expect(['CXI-050', 'CXI-052', 'CXI-054', 'CXI-055']).toContain(draft.requirement);
    }
  });

  it('name every number a clinician must set, and each one exists in the draft', () => {
    for (const draft of file.relationships) {
      for (const path of draft.clinicianSets) expect(draft.limitations, `${draft.key}: ${path}`).toContain(path);
    }
  });
});
