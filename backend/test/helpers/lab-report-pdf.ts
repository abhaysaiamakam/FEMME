function escapePdfText(value: string): string {
  return value.replace(/[\\()]/g, '\\$&');
}

export function createLabReportPdf(): Buffer {
  return createTextPdf([
    'FEMME LABORATORY REPORT',
    'Patient: Synthetic Integration Test',
    'Document: Synthetic laboratory report for software testing',
    'Reference Range',
    'Hemoglobin 13.5 g/dL 12.0 - 16.0',
    'Ferritin 18 ng/mL 15 - 150 LOW',
    'Vitamin D 24 ng/mL 20 - 50',
    'This document contains synthetic data only.',
  ]);
}

/** A one-page PDF with a real text layer holding these lines (ASCII). */
export function createTextPdf(lines: readonly string[]): Buffer {

  const textStream = [
    'BT',
    '/F1 11 Tf',
    '50 760 Td',
    ...lines.flatMap((line, index) => [
      ...(index === 0 ? [] : ['0 -18 Td']),
      `(${escapePdfText(line)}) Tj`,
    ]),
    'ET',
    '',
  ].join('\n');

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    [
      '<< /Type /Page',
      '/Parent 2 0 R',
      '/MediaBox [0 0 612 792]',
      '/Resources << /Font << /F1 4 0 R >> >>',
      '/Contents 5 0 R >>',
    ].join(' '),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    [
      `<< /Length ${Buffer.byteLength(textStream, 'ascii')} >>`,
      'stream',
      textStream,
      'endstream',
    ].join('\n'),
  ];

  const chunks: Buffer[] = [];
  let offset = 0;

  function append(value: string): void {
    const chunk = Buffer.from(value, 'ascii');
    chunks.push(chunk);
    offset += chunk.length;
  }

  append('%PDF-1.4\n');

  const objectOffsets: number[] = [];

  objects.forEach((body, index) => {
    objectOffsets.push(offset);
    append(`${index + 1} 0 obj\n${body}\nendobj\n`);
  });

  const xrefOffset = offset;

  append(`xref\n0 ${objects.length + 1}\n`);
  append('0000000000 65535 f \n');

  for (const objectOffset of objectOffsets) {
    append(
      `${String(objectOffset).padStart(10, '0')} 00000 n \n`,
    );
  }

  append(
    [
      'trailer',
      `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
      'startxref',
      String(xrefOffset),
      '%%EOF',
      '',
    ].join('\n'),
  );

  return Buffer.concat(chunks);
}
