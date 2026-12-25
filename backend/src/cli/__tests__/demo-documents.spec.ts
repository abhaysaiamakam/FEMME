import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { ASHA_DOCUMENTS, addDocuments } from '../demo-documents.js';

const dir = 'src/cli/demo-data/reports';
/** A stand-in for the application: it keeps what it is sent and reads a file on the second look. */
function app(have: string[] = []) {
  const calls: string[] = [], forms: FormData[] = []; let looks = 0;
  const send = async (method: string, path: string, body?: unknown) => {
    calls.push(`${method} ${path}`);
    if (path.startsWith('/health/documents?')) return { data: have.map((originalFilename) => ({ originalFilename })) };
    if (method === 'POST' && path === '/health/documents') { forms.push(body as FormData); return { id: `d${forms.length}` }; }
    if (method === 'GET') return { status: (looks += 1) % 2 ? 'PROCESSING' : 'AWAITING_REVIEW' };
    return {};
  };
  return { send, calls, forms };
}

describe('sample documents', () => {
  it('has every file it names', () => { for (const file of ASHA_DOCUMENTS) expect(existsSync(`${dir}/${file.name}`), file.name).toBe(true); });
  it('adds each once, reads only the ones it should, and never checks a value for her', async () => {
    const { send, calls, forms } = app(), did: string[] = [];
    await addDocuments({ send, documents: ASHA_DOCUMENTS, dir, waitSeconds: 5, did });
    expect(forms.map((f) => [f.get('type'), f.get('documentOn[value]')])).toEqual([['PRESCRIPTION', '2026-03-12'], ['SCAN_REPORT', '2026-03-18'], ['LAB_REPORT', null]]);
    expect(calls.filter((c) => c.endsWith('/process'))).toEqual(['POST /health/documents/d2/process', 'POST /health/documents/d3/process']);
    expect(calls.some((c) => c.includes('/review'))).toBe(false);
    expect(did).toEqual(['asha-prescription.jpg: kept', 'asha-ultrasound.pdf: read, left for her to check', 'asha-december.pdf: read, left for her to check']);
  }, 15_000);
  it('changes nothing when she has them', async () => {
    const { send, calls } = app(ASHA_DOCUMENTS.map((f) => f.name)), did: string[] = [];
    await addDocuments({ send, documents: ASHA_DOCUMENTS, dir, waitSeconds: 1, did });
    expect(calls).toEqual(['GET /health/documents?limit=100']);
    expect(did).toEqual([]);
  });
});
