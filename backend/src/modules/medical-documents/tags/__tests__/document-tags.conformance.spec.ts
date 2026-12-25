import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DOCUMENT_LIFE_STAGES } from '../document-tag.constants.js';

const ROOT = process.cwd();

const sources = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === 'generated' || entry.name === '__tests__' ? [] : sources(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });

/**
 * M5.2 plan C3 and A1: tags drive nothing. Only her tag management reads or writes them; her listing asks it for a
 * filter, her export and deletion handle them by table name from their registries. Every way of reaching the rows from
 * code is looked for, relations included.
 */
describe('who may touch document tags (M5.2, A1)', () => {
  const REACHES = /\.documentTag(Link)?\b|\btagLinks\b|\bdocumentTags\s*:|"DocumentTag(Link)?"|DocumentTag(Link)?GetPayload|DocumentTag(Link)?WhereInput/;

  it('is the tag service alone', () => {
    const readers = sources(join(ROOT, 'src'))
      .filter((file) => REACHES.test(readFileSync(file, 'utf8')))
      .map((file) => relative(ROOT, file))
      .sort();

    expect(readers).toEqual(['src/modules/medical-documents/tags/document-tags.service.ts']);
  });

  it('finds each way of reaching them', () => {
    for (const code of [
      'await tx.documentTag.findMany()',
      'await prisma.documentTagLink.count()',
      'include: { tagLinks: true }',
      'select: { documentTags : true }',
      'SELECT * FROM "DocumentTag"',
      'where: Prisma.DocumentTagWhereInput',
    ]) {
      expect(code).toMatch(REACHES);
    }
  });

  it('is used by nothing but her own document listing outside its own folder', () => {
    const users = sources(join(ROOT, 'src'))
      .filter((file) => !file.includes('/medical-documents/tags/') && /DocumentTagsService/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(ROOT, file))
      .sort();

    expect(users).toEqual(['src/modules/medical-documents/medical-documents.module.ts', 'src/modules/medical-documents/medical-documents.service.ts']);
    // and the listing asks it for a filter, nothing more
    const calls = readFileSync(join(ROOT, 'src/modules/medical-documents/medical-documents.service.ts'), 'utf8').match(/this\.tags\.\w+/g);
    expect(calls).toEqual(['this.tags.listFilter']);
  });

  it('keeps the database list of life stages and the application list the same', () => {
    const sql = readFileSync(join(ROOT, 'prisma/migrations/20261209010000_document_tags/migration.sql'), 'utf8');
    const listed = /"lifeStage" IN \(([^)]*)\)/.exec(sql)![1].match(/[A-Z_]+/g);
    expect(listed).toEqual([...DOCUMENT_LIFE_STAGES]);
  });
});
