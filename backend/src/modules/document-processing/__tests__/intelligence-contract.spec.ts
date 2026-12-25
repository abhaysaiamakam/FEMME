import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DocumentExtractionProcessor, SUPPORTED_MIME_TYPES } from '../document-extraction.processor.js';

/**
 * Contract between the backend and the intelligence service (M2.6, NFR-005).
 * The same files are checked by `intelligence/tests/test_backend_contract.py`:
 * the Python side proves `openapi.json` is its current schema and that the
 * response fixture is its real output for the fixture PDF; this side proves
 * the backend sends what the contract says and accepts what Python returns.
 */
const CONTRACT = join(import.meta.dirname, '../../../../../contracts/intelligence');
const read = (file: string) => readFileSync(join(CONTRACT, file));
const json = <T>(file: string) => JSON.parse(read(file).toString('utf8')) as T;

interface RequestContract {
  method: string;
  pathTemplate: string;
  tokenHeader: string;
  mediaTypes: string[];
}
type Schema = { required?: string[]; properties?: Record<string, { anyOf?: Array<{ type?: string }>; type?: string }> };
interface OpenApi {
  paths: Record<string, Record<string, unknown>>;
  components: { schemas: Record<string, Schema> };
}
interface ExtractionResponse {
  extractionId: string;
  sha256: string;
  extractedData: { laboratoryResults: unknown[]; pages: Array<Record<string, unknown>> };
}

type Internals = { callIntelligenceService: (context: unknown) => Promise<{ laboratoryResults: unknown[]; processingVersion: string }> };

/** Every field the backend's validator requires, by Python schema name. */
const BACKEND_REQUIRES: Record<string, { required: string[]; nullable: string[] }> = {
  IntelligenceResponse: { required: ['extractionId', 'processingVersion', 'sha256', 'confidence', 'extractedData'], nullable: ['confidence'] },
  ExtractionPayload: { required: ['pageCount', 'pages', 'laboratoryResults', 'warnings'], nullable: [] },
  PageMetadata: { required: ['pageNumber', 'extractionMethod', 'characterCount', 'ocrConfidence'], nullable: ['ocrConfidence'] },
  LaboratoryObservation: { required: ['testName', 'originalValue', 'evidence', 'sourcePage'], nullable: [] },
};
/** Fields the backend reads only when present (null or absent both mean "none"). */
const BACKEND_OPTIONAL: Record<string, string[]> = {
  LaboratoryObservation: ['unit', 'referenceRange', 'reportedFlag'],
  ExtractionPayload: ['typeSuggestion'],
};

describe('intelligence service contract (NFR-005)', () => {
  const request = json<RequestContract>('document-extraction.request.json');
  const openapi = json<OpenApi>('openapi.json');
  const response = json<ExtractionResponse>('fixtures/lab-report.response.json');
  const pdf = read('fixtures/lab-report.pdf');
  let captured: { url: URL; init: RequestInit; body: Buffer } | undefined;

  beforeEach(() => {
    process.env.FEMME_INTELLIGENCE_URL = 'http://127.0.0.1:8010';
    process.env.FEMME_INTELLIGENCE_TOKEN = 'contract-service-token';
    captured = undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: URL, init: RequestInit) => {
        // Consume the streamed document as the service would.
        const chunks: Buffer[] = [];
        for await (const chunk of Readable.fromWeb(init.body as never)) chunks.push(Buffer.from(chunk as Uint8Array));
        captured = { url, init, body: Buffer.concat(chunks) };
        return new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const call = (mimeType = 'application/pdf') => {
    const storage = { openReadStream: vi.fn(async () => Readable.from([pdf])) };
    const processor = new DocumentExtractionProcessor({} as never, {} as never, {} as never, storage as never);
    return (processor as unknown as Internals).callIntelligenceService({
      extractionId: response.extractionId,
      documentId: 'document-1',
      ownerId: 'owner-1',
      storageKey: 'documents/contract.pdf',
      checksum: response.sha256,
      mimeType,
    });
  };

  it('sends the request the contract describes', async () => {
    await call();

    const path = request.pathTemplate.replace('{extraction_id}', encodeURIComponent(response.extractionId));
    expect(captured?.url.pathname).toBe(path);
    expect(captured?.init.method).toBe(request.method);
    const headers = (captured?.init.headers ?? {}) as Record<string, string>;
    expect(headers[request.tokenHeader]).toBe('contract-service-token');
    expect(headers['Content-Type']).toBe('application/pdf');
    expect(captured?.body.equals(pdf)).toBe(true);
    expect(openapi.paths[request.pathTemplate]?.[request.method.toLowerCase()]).toBeDefined();
  });

  it('asks for condition mentions only when her consent was found (M5.7, DOC-078)', async () => {
    const header = (request as RequestContract & { findConditionsHeader: string }).findConditionsHeader;
    await call();
    expect((captured?.init.headers ?? {}) as Record<string, string>).not.toHaveProperty(header);
    const storage = { openReadStream: vi.fn(async () => Readable.from([pdf])) };
    const processor = new DocumentExtractionProcessor({} as never, {} as never, {} as never, storage as never);
    await (processor as unknown as Internals).callIntelligenceService({ extractionId: response.extractionId, documentId: 'd', ownerId: 'o', storageKey: 'documents/c.pdf', checksum: response.sha256, mimeType: 'application/pdf', findConditions: true });
    expect((captured?.init.headers ?? {}) as Record<string, string>).toMatchObject({ [header]: 'yes' });
  });

  it('sends exactly the media types the service accepts', () => {
    expect([...SUPPORTED_MIME_TYPES].sort()).toEqual([...request.mediaTypes].sort());
  });

  it("accepts the service's real response for the fixture document", async () => {
    const result = await call();

    expect(result.laboratoryResults).toHaveLength(response.extractedData.laboratoryResults.length);
    expect(result.laboratoryResults.length).toBeGreaterThan(0);
  });

  it('requires only fields the service always sends', () => {
    const schemas = openapi.components.schemas;
    for (const [name, rule] of Object.entries(BACKEND_REQUIRES)) {
      const schema = schemas[name];
      expect(schema, name).toBeDefined();
      for (const field of rule.required) {
        const property = schema.properties?.[field];
        expect(property, `${name}.${field}`).toBeDefined();
        // A field Python marks optional must still be sent: FastAPI
        // serialises defaults, and the real-output fixture shows it.
        if (!schema.required?.includes(field)) {
          expect(name === 'PageMetadata' ? response.extractedData.pages[0] : undefined, `${name}.${field} sent`).toHaveProperty(field);
        }
      }
      for (const field of rule.nullable) {
        const types = schema.properties?.[field]?.anyOf?.map((option) => option.type) ?? [schema.properties?.[field]?.type];
        expect(types, `${name}.${field} nullable`).toContain('null');
      }
    }
    for (const [name, fields] of Object.entries(BACKEND_OPTIONAL)) {
      for (const field of fields) expect(schemas[name].properties?.[field], `${name}.${field}`).toBeDefined();
    }
  });

  const respondWith = (body: unknown) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: URL, init: RequestInit) => {
        for await (const _chunk of Readable.fromWeb(init.body as never)) void _chunk;
        return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }),
    );

  describe('pages[].ocrConfidence (TD-67)', () => {
    const withPage = (page: Record<string, unknown>) => {
      const body = structuredClone(response);
      body.extractedData.pages[0] = page;
      return body;
    };

    it('accepts null (text pages, as in the real fixture)', async () => {
      expect(response.extractedData.pages[0]).toHaveProperty('ocrConfidence', null);
      await expect(call()).resolves.toBeDefined();
    });

    it('accepts a confidence between 0 and 1 (OCR pages)', async () => {
      respondWith(withPage({ ...response.extractedData.pages[0], extractionMethod: 'ocr', ocrConfidence: 0.87 }));
      await expect(call()).resolves.toBeDefined();
    });

    it('refuses a missing value: the backend requires the field (Python marks it optional)', async () => {
      const { ocrConfidence: _omitted, ...page } = response.extractedData.pages[0];
      void _omitted;
      respondWith(withPage(page));
      await expect(call()).rejects.toThrow('INVALID_EXTRACTION_PAGE');
    });

    it('refuses a value outside 0 to 1', async () => {
      respondWith(withPage({ ...response.extractedData.pages[0], ocrConfidence: 1.5 }));
      await expect(call()).rejects.toThrow('INVALID_EXTRACTION_PAGE');
    });
  });

  it('refuses a response missing a field the backend requires', async () => {
    const broken = structuredClone(response) as ExtractionResponse & { extractedData: { pageCount?: number } };
    delete broken.extractedData.pageCount;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: URL, init: RequestInit) => {
        for await (const _chunk of Readable.fromWeb(init.body as never)) void _chunk;
        return new Response(JSON.stringify(broken), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }),
    );

    await expect(call()).rejects.toThrow('INVALID_EXTRACTION_STRUCTURE');
  });
});
