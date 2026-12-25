import { existsSync, readFileSync } from 'node:fs';

import type { Row, Send } from './demo-reports.js';

/** What the demonstration women keep under Documents besides their checked reports. The files are made up and say so. */
export interface DemoDocument { name: string; type: string; mimeType: string; /** The date she gives it; none when FEMME is left to find it. */ on?: string; /** Whether FEMME reads it. What it reads is left for her to check. */ read: boolean; label?: string }
export const ASHA_DOCUMENTS: readonly DemoDocument[] = [
  { name: 'asha-prescription.jpg', type: 'PRESCRIPTION', mimeType: 'image/jpeg', on: '2026-03-12', read: false, label: 'Dr. S. Iyer' },
  { name: 'asha-ultrasound.pdf', type: 'SCAN_REPORT', mimeType: 'application/pdf', on: '2026-03-18', read: true, label: 'Dr. S. Iyer' },
  { name: 'asha-december.pdf', type: 'LAB_REPORT', mimeType: 'application/pdf', read: true },
];

/** Adds each file she does not have yet, and waits until FEMME has read the ones it may read. A second run adds nothing. */
export async function addDocuments({ send, documents, dir, waitSeconds, did }: { send: Send; documents: readonly DemoDocument[]; dir: string; waitSeconds: number; did: string[] }): Promise<void> {
  const has = new Set(((await send('GET', '/health/documents?limit=100')).data as Row[]).map((d) => d.originalFilename as string));
  for (const file of documents) {
    if (has.has(file.name)) continue;
    const path = `${dir}/${file.name}`;
    if (!existsSync(path)) { did.push(`${file.name} not found`); continue; }
    const form = new FormData();
    form.set('type', file.type);
    if (file.on) { form.set('documentOn[value]', file.on); form.set('documentOn[precision]', 'DAY'); }
    form.set('file', new Blob([readFileSync(path)], { type: file.mimeType }), file.name);
    const doc: Row = await send('POST', '/health/documents', form);
    if (file.label) await send('POST', `/health/documents/${doc.id}/tags`, { kind: 'PROVIDER', label: file.label });
    let status = 'UPLOADED';
    if (file.read) {
      await send('POST', `/health/documents/${doc.id}/process`);
      status = 'PROCESSING';
      for (let i = 0; i < waitSeconds && status === 'PROCESSING'; i += 1) { await new Promise((done) => setTimeout(done, 1000)); status = (await send('GET', `/health/documents/${doc.id}`)).status as string; }
    }
    did.push(`${file.name}: ${status === 'AWAITING_REVIEW' ? 'read, left for her to check' : status === 'UPLOADED' ? 'kept' : 'not read, is the intelligence service running?'}`);
  }
}
