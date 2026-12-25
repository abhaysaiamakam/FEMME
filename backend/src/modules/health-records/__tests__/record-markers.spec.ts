import { InternalServerErrorException, StreamableFile } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { recordResponse, withProvenance, withRecordMarkers, withRevisionMarker } from '../record-markers.js';

// M2.6 (TD-39): the former ProvenanceResponseInterceptor's behaviour, now the
// explicit response mapper applied by every health route.
const run = (body: unknown) => recordResponse(body);

const userRow = { id: 'r1', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM', title: 'x' };

describe('record response mapper (ADR-042, ADR-055)', () => {
  it('adds the derived provenance to records, including nested lists', async () => {
    const result = (await run({ data: [userRow], nextCursor: null })) as { data: Array<Record<string, unknown>> };

    expect(result.data[0].provenance).toEqual({
      informationClass: 'USER_REPORTED',
      source: 'USER_ENTERED',
      verification: 'UNVERIFIED',
      inputChannel: 'FORM',
    });
    expect(result.data[0].title).toBe('x');
  });

  it('includes source links for evidence-backed records', async () => {
    const lab = {
      ...userRow,
      source: 'AI_EXTRACTED',
      verification: 'USER_CONFIRMED',
      inputChannel: 'DOCUMENT',
      sourceDocumentId: 'd1',
      sourceObservationId: 'o1',
      testName: 'Hb',
    };

    expect(((await run(lab)) as { provenance: unknown }).provenance).toEqual({
      informationClass: 'USER_CONFIRMED',
      source: 'AI_EXTRACTED',
      verification: 'USER_CONFIRMED',
      inputChannel: 'DOCUMENT',
      sourceDocumentId: 'd1',
      sourceObservationId: 'o1',
    });
  });

  it('fails the response for a pair outside the taxonomy rather than defaulting', async () => {
    await expect(run({ ...userRow, verification: 'REJECTED' })).rejects.toThrow(InternalServerErrorException);
  });

  it('leaves objects without complete stored provenance, existing provenance objects and non-JSON values alone', async () => {
    const partial = { source: 'USER_ENTERED', verification: 'UNVERIFIED' };
    expect(await run(partial)).toEqual(partial);

    const timelineItem = { provenance: { source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM', informationClass: 'USER_REPORTED' } };
    expect(await run(timelineItem)).toEqual(timelineItem);

    const file = new StreamableFile(Buffer.from('x'));
    expect(await run(file)).toBe(file);
    expect(await run('text')).toBe('text');
  });
});

describe('typed record mappers (TD-39, ADR-055)', () => {
  const editable = {
    id: 'r1',
    source: 'USER_ENTERED',
    verification: 'UNVERIFIED',
    inputChannel: 'FORM',
    revision: 2,
    lastCorrectedAt: new Date('2026-01-01T00:00:00.000Z'),
  } as const;
  const linked = { ...editable, source: 'AI_EXTRACTED', verification: 'PATIENT_CONFIRMED', inputChannel: 'DOCUMENT', sourceDocumentId: 'd1', sourceObservationId: null };
  const cases: Array<[string, Record<string, unknown>]> = [
    ['an edited, corrected record', editable],
    ['an unedited record', { ...editable, revision: 1, lastCorrectedAt: null }],
    ['a record with source links', linked],
    ['a record without lastCorrectedAt', { id: 'r2', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'FORM', revision: 3 }],
    ['a row without complete stored provenance', { id: 'r3', source: 'USER_ENTERED', verification: 'UNVERIFIED', revision: 2, lastCorrectedAt: null }],
    ['a row that already carries provenance', { ...editable, provenance: { informationClass: 'X' } }],
  ];

  for (const [name, row] of cases) {
    it(`withRevisionMarker matches the reference rules: ${name}`, () => {
      expect(withRevisionMarker(row as never)).toStrictEqual(withRecordMarkers(row));
      expect(Object.keys(withRevisionMarker(row as never))).toEqual(Object.keys(withRecordMarkers(row) as object));
    });
  }

  it('withProvenance adds only provenance (non-editable records)', () => {
    const document = { id: 'd1', source: 'USER_ENTERED', verification: 'UNVERIFIED', inputChannel: 'DOCUMENT' } as const;
    expect(withProvenance(document)).toStrictEqual(withRecordMarkers(document));
    expect(withProvenance(document)).not.toHaveProperty('corrected');
  });
});
