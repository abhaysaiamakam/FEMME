import { createHash, type Hash } from 'node:crypto';

/** A cell a spreadsheet would run as a formula gets a leading apostrophe (CSV only; the JSON keeps the exact value). */
const FORMULA = /^[=+\-@\t\r]/;
const NUMBER = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'string' ? value : JSON.stringify(value);
  if (typeof value === 'string' && FORMULA.test(text) && !NUMBER.test(text)) text = `'${text}`;
  return /[",\r\n']/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const csvLine = (values: readonly unknown[]): string => `${values.map(csvCell).join(',')}\r\n`;

export interface FileDigest {
  sha256: string;
  bytes: number;
}

/** Passes chunks through while hashing and counting them, and reports once the source is exhausted. */
export async function* digested(source: AsyncIterable<string | Buffer>, done: (digest: FileDigest) => void): AsyncGenerator<Buffer> {
  const hash: Hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of source) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    hash.update(buffer);
    bytes += buffer.length;
    yield buffer;
  }
  done({ sha256: hash.digest('hex'), bytes });
}

const EXTENSIONS: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const extensionFor = (mimeType: string): string => EXTENSIONS[mimeType] ?? 'bin';
