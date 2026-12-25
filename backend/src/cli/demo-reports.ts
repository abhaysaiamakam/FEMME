import { existsSync, readFileSync } from 'node:fs';

/** What the demonstration women's scripts share: calling the application as she would, and adding her blood test reports. */
export type Row = Record<string, any>;
export type Send = (method: string, path: string, body?: unknown) => Promise<any>;

export const sender = (baseUrl: string, token: string): Send => {
 const call = async (method: string, path: string, body?: unknown, tries = 0): Promise<any> => {
  const form = body instanceof FormData;
  const response = await fetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : form ? body : JSON.stringify(body) });
  // a long list of doses reaches the application's own request limit: it waits as told, then goes on (a refused request changed nothing)
  if (response.status === 429 && tries < 4) { await new Promise((done) => setTimeout(done, (Math.min(Number(response.headers.get('retry-after')) || 30, 70) + 1) * 1000)); return call(method, path, body, tries + 1); }
  const text = await response.text();
  if (!response.ok) throw Object.assign(new Error(`DEMO_STEP_FAILED: ${method} ${path} answered ${response.status} ${text.slice(0, 200)}`), { status: response.status });
  return text ? JSON.parse(text) : null;
 };
 return (method, path, body) => call(method, path, body);
};

/** Uploads each report, waits until FEMME has read it, confirms every value and accepts the date printed on it. Does nothing when she has results already. */
export async function readReports({ send, reports, reportsDir, waitSeconds, did }: { send: Send; /** Each file and the collection date printed on it. */ reports: Readonly<Record<string, string>>; reportsDir: string; waitSeconds: number; did: string[] }): Promise<void> {
  const get = (path: string) => send('GET', path);
  const results: Row[] = await get('/health/laboratory-results');
  if (!results.length) {
    for (const name of Object.keys(reports)) {
      const path = `${reportsDir}/${name}`;
      if (!existsSync(path)) { did.push(`${name} not found`); continue; }
      const form = new FormData();
      form.set('type', 'LAB_REPORT');
      form.set('file', new Blob([readFileSync(path)], { type: 'application/pdf' }), name);
      const doc = await send('POST', '/health/documents', form);
      await send('POST', `/health/documents/${doc.id}/process`);
      let found: Row[] = [];
      for (let i = 0; i < waitSeconds && !found.length; i += 1) { await new Promise((done) => setTimeout(done, 1000)); const got = await get(`/health/documents/${doc.id}/observations`); found = got.data ?? got.observations ?? got; }
      for (const o of found) await send('POST', `/health/documents/${doc.id}/observations/${o.id}/review`, { action: 'CONFIRMED' });
      did.push(found.length ? `${name}: ${found.length} values confirmed` : `${name}: not read, is the intelligence service running?`);
    }
  }
  // the date printed on each report, which she also has to accept
  const undated = ((await get('/health/laboratory-results')) as Row[]).filter((r) => !r.collectedOn?.value && r.sourceDocumentId);
  for (const id of new Set(undated.map((r) => r.sourceDocumentId as string))) {
    const doc = await get(`/health/documents/${id}`), date = reports[doc.originalFilename as string];
    if (!date) continue;
    if (!doc.documentOn?.value) await send('POST', `/health/documents/${id}/date-suggestions/accept`, { kind: 'COLLECTED', date });
    for (const r of undated.filter((x) => x.sourceDocumentId === id)) await send('PATCH', `/health/laboratory-results/${r.id}`, { collectedOn: { value: date, precision: 'DAY' }, expectedRevision: r.revision });
    did.push(`${doc.originalFilename as string}: dated`);
  }
}
