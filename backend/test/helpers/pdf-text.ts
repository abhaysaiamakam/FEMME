import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

/** What a PDF says, page by page, read back with an independent library, so a test can prove what is and is not in the file. */
export async function readPdf(buffer: Buffer): Promise<{ pages: string[]; text: string; pageCount: number; title: string | null }> {
  const doc = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: false, verbosity: 0 }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i += 1) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' ').replace(/\s+/g, ' '));
  }
  const meta = (await doc.getMetadata().catch(() => null)) as { info?: { Title?: string } } | null;
  const result = { pages, text: pages.join('\n'), pageCount: doc.numPages, title: meta?.info?.Title ?? null };
  return result;
}
