/**
 * OpenAPI contract (M2.6, NFR-005, ADR-055).
 *
 *   node --env-file=.env.e2e dist/cli/openapi.js generate   writes the documents
 *   node --env-file=.env.e2e dist/cli/openapi.js check      exits 1 if they differ
 *
 * Runs on the `nest build` output, where the @nestjs/swagger CLI plugin has
 * added DTO metadata. The application is created in preview mode: no
 * provider is instantiated and nothing connects to PostgreSQL or Redis; the
 * environment file only satisfies configuration read at import time.
 *
 * Two documents: the patient and authentication API (`openapi.json`) and the
 * staff API (`openapi-staff.json`). Each keeps only the schemas it references.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { RequestMethod, type INestApplication } from '@nestjs/common';
import { ModulesContainer, NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';

import { AppModule } from '../app.module.js';
import { JwtAuthGuard } from '../modules/authentication/guards/jwt-auth.guard.js';
import { StaffAuthGuard } from '../modules/staff/staff-auth.guard.js';

const OUTPUT_DIR = join(import.meta.dirname, '../../../docs/api');
const STAFF_PREFIX = '/staff/';

type Json = Record<string, unknown>;

function referencedSchemas(value: unknown, found: Set<string>, schemas: Json): void {
  if (Array.isArray(value)) {
    for (const item of value) referencedSchemas(item, found, schemas);
    return;
  }
  if (value === null || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (key === '$ref' && typeof child === 'string' && child.startsWith('#/components/schemas/')) {
      const name = child.slice('#/components/schemas/'.length);
      if (!found.has(name)) {
        found.add(name);
        referencedSchemas(schemas[name], found, schemas);
      }
    } else {
      referencedSchemas(child, found, schemas);
    }
  }
}

function subset(document: OpenAPIObject, title: string, keep: (path: string) => boolean): OpenAPIObject {
  const paths = Object.fromEntries(Object.entries(document.paths).filter(([path]) => keep(path)));
  const schemas = document.components?.schemas ?? {};
  const used = new Set<string>();
  referencedSchemas(paths, used, schemas as Json);
  const keptSchemas = Object.fromEntries(Object.keys(schemas).sort().filter((name) => used.has(name)).map((name) => [name, schemas[name]]));
  return {
    ...document,
    info: { ...document.info, title },
    paths,
    components: { ...document.components, schemas: keptSchemas },
  };
}

const METHOD_NAMES: Record<number, string> = {
  [RequestMethod.GET]: 'get',
  [RequestMethod.POST]: 'post',
  [RequestMethod.PUT]: 'put',
  [RequestMethod.DELETE]: 'delete',
  [RequestMethod.PATCH]: 'patch',
};

/**
 * Which routes need which sign-in, read from the route's own guards, so the documents cannot drift from the code
 * (M6.1 F-08). A route with no guard is public and says so with an empty security list.
 */
function declareSecurity(app: INestApplication, document: OpenAPIObject): void {
  const guarded = new Map<string, 'patient' | 'staff'>();
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as (new (...args: never[]) => unknown) | undefined;
      if (!controller) continue;
      const base = String(Reflect.getMetadata('path', controller) ?? '');
      const classGuards = (Reflect.getMetadata('__guards__', controller) as unknown[]) ?? [];
      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = controller.prototype[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const method = Reflect.getMetadata('method', handler) as number | undefined;
        const path = Reflect.getMetadata('path', handler) as string | undefined;
        if (method === undefined || path === undefined) continue;
        const guards = [...classGuards, ...((Reflect.getMetadata('__guards__', handler) as unknown[]) ?? [])];
        const scheme = guards.includes(StaffAuthGuard) ? 'staff' : guards.includes(JwtAuthGuard) ? 'patient' : undefined;
        const full = `/${[base, path].filter((part) => part && part !== '/').join('/')}`.replace(/\/+/g, '/').replace(/:([A-Za-z]+)/g, '{$1}');
        if (scheme) guarded.set(`${METHOD_NAMES[method]} ${full}`, scheme);
      }
    }
  }
  for (const [path, item] of Object.entries(document.paths)) {
    for (const method of Object.keys(item)) {
      const scheme = guarded.get(`${method} ${path}`);
      (item as unknown as Record<string, { security?: unknown[] }>)[method].security = scheme ? [{ [scheme]: [] }] : [];
    }
  }
}

export async function buildDocuments(): Promise<Record<string, OpenAPIObject>> {
  const app = await NestFactory.create(AppModule, { preview: true, logger: false, abortOnError: false });
  try {
    const config = new DocumentBuilder()
      .setTitle('FEMME API')
      .setDescription('Generated from the backend source (M2.6). Do not edit by hand.')
      .setVersion('0')
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'A patient access token (POST /auth/login)' }, 'patient')
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'A staff access token (POST /staff/auth/login)' }, 'staff')
      .build();
    const document = SwaggerModule.createDocument(app, config);
    declareSecurity(app, document);
    return {
      'openapi.json': subset(document, 'FEMME patient and authentication API', (path) => !path.startsWith(STAFF_PREFIX)),
      'openapi-staff.json': subset(document, 'FEMME staff API', (path) => path.startsWith(STAFF_PREFIX)),
    };
  } finally {
    await app.close();
  }
}

const serialise = (document: OpenAPIObject) => `${JSON.stringify(document, null, 2)}\n`;

async function main(command: string | undefined): Promise<number> {
  if (command !== 'generate' && command !== 'check') {
    console.error('Usage: openapi.js generate|check');
    return 2;
  }
  const documents = await buildDocuments();
  let stale = 0;
  for (const [file, document] of Object.entries(documents)) {
    const path = join(OUTPUT_DIR, file);
    const text = serialise(document);
    if (command === 'generate') {
      writeFileSync(path, text);
      console.log(`wrote docs/api/${file} (${Object.keys(document.paths).length} paths)`);
      continue;
    }
    let committed = '';
    try {
      committed = readFileSync(path, 'utf8');
    } catch {
      // A missing document counts as stale.
    }
    if (committed !== text) {
      stale += 1;
      console.error(`docs/api/${file} is out of date: run the generate command and review the diff`);
    }
  }
  if (command === 'check' && stale === 0) console.log('OpenAPI documents are up to date');
  return stale === 0 ? 0 : 1;
}

process.exitCode = await main(process.argv[2]);
