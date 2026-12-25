import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..', '..');

const files = (directory: string): string[] =>
  readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : files(path);
    return path.endsWith('.ts') ? [path] : [];
  });

/**
 * INT-001, INT-040, TEC-003: deterministic intelligence must work with no generative-AI provider.
 * The findings and outbox modules (and what they import from the platform) never import an AI client,
 * read a provider key or call a provider endpoint, so a provider outage or a missing key cannot affect them.
 */
describe('findings store has no generative-AI dependency (INT-001, INT-040)', () => {
  const FORBIDDEN_IMPORT = /from\s+['"](@anthropic-ai\/[^'"]*|openai[^'"]*|@nestjs\/ai[^'"]*|@google\/genai[^'"]*|@google\/generative-ai[^'"]*|ai|langchain[^'"]*|@langchain\/[^'"]*|ollama[^'"]*|cohere-ai|@mistralai\/[^'"]*)['"]/;
  const FORBIDDEN_TEXT = /ANTHROPIC_API_KEY|OPENAI_API_KEY|GEMINI_API_KEY|api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis\.com|\bLLM_[A-Z_]+/;
  const modules = ['findings', 'outbox'].map((name) => join(ROOT, 'src', 'modules', name));

  it('has source files to check', () => {
    expect(modules.flatMap(files).length).toBeGreaterThan(10);
  });

  it('imports no AI client and names no provider key or endpoint', () => {
    for (const file of modules.flatMap(files)) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toMatch(FORBIDDEN_IMPORT);
      expect(source, file).not.toMatch(FORBIDDEN_TEXT);
    }
  });

  it('has no AI client among the package dependencies it could use', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> };
    const names = Object.keys(manifest.dependencies ?? {});
    expect(names.filter((name) => /anthropic|openai|@nestjs\/ai|genai|langchain|ollama|mistral|cohere/.test(name))).toEqual([]);
  });
});
