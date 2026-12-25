import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * OPS-001 (M0.5 W1): every service, processor or CLI method that writes more
 * than once runs its writes in one transaction: `prisma.$transaction`,
 * `runSerializable`, or a transaction client passed in by its caller. Inside
 * such a method, no write may go to `this.prisma` directly, and no audit
 * record may be written without the transaction.
 *
 * The only exceptions are owner-approved (M0.5 plan D1 and its extension,
 * 2026-12-05) and listed below with their reason. A new exception needs the
 * owner's approval and an entry here.
 */
const APPROVED_EXCEPTIONS: Record<string, string> = {
  'src/modules/access-control/access-control.service.ts#deny':
    'Denial audit on its own connection: it must survive the rollback of the transaction it protects (D1)',
  'src/modules/authentication/authentication.service.ts#completeMfaLogin':
    'MFA-challenge attempt counter committed before verification so a guess counts after rollback (D1 extension)',
  'src/modules/authentication/recovery/password-reset.service.ts#confirmReset':
    'Reset-token attempt counter committed before verification so a guess counts after rollback (D1 extension)',
};

const ROOT = join(import.meta.dirname, '../../..');

const WRITE =
  /\b(?:this\.prisma|tx|transaction|client|db)\.\w+\.(?:create|createMany|createManyAndReturn|update|updateMany|upsert|delete|deleteMany)\s*\(|\b(?:this\.prisma|tx|transaction|client)\.\$executeRaw(?:Unsafe)?\b|auditService\.record\(/g;
const HELPER_WITH_PRISMA = /\b(\w+)\(this\.prisma\b/g;
const DIRECT_WRITE = /\bthis\.prisma\.\w+\.(?:create|createMany|createManyAndReturn|update|updateMany|upsert|delete|deleteMany)\s*\(|\bthis\.prisma\.\$executeRaw/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'generated' || name === '__tests__' ? [] : sourceFiles(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

interface Method {
  name: string;
  signature: string;
  body: string;
}

/** Class methods and their bodies, by bracket matching (comments and strings with braces are rare here). */
function methods(source: string): Method[] {
  const found: Method[] = [];
  const header = /\n {2}(?:private |public |protected )?(?:static )?(?:async )?([a-zA-Z_]\w*)\s*(?:<[^>]*>)?\s*\(/g;
  for (let match = header.exec(source); match; match = header.exec(source)) {
    let index = header.lastIndex;
    let depth = 1;
    while (depth > 0 && index < source.length) {
      if (source[index] === '(') depth += 1;
      if (source[index] === ')') depth -= 1;
      index += 1;
    }
    const signature = source.slice(header.lastIndex, index - 1);
    let open = index;
    while (open < source.length && source[open] !== '{' && source[open] !== ';') open += 1;
    if (source[open] !== '{') continue;
    let end = open + 1;
    depth = 1;
    while (depth > 0 && end < source.length) {
      if (source[end] === '{') depth += 1;
      if (source[end] === '}') depth -= 1;
      end += 1;
    }
    found.push({ name: match[1], signature, body: source.slice(open + 1, end) });
  }
  return found;
}

/** Helper calls handed the non-transactional client, e.g. `this.delegate(this.prisma, …)`. */
function prismaHelpers(body: string): RegExpMatchArray[] {
  return [...body.matchAll(HELPER_WITH_PRISMA)].filter((m) => m[1] !== 'runSerializable');
}

/** Index where the method's own transaction opens, or -1. */
function transactionStart(body: string): number {
  const starts = [body.indexOf('$transaction('), body.search(/runSerializable\s*(?:<[^>]*>)?\(/)].filter((i) => i !== -1);
  return starts.length > 0 ? Math.min(...starts) : -1;
}

function auditCallsWithoutTransaction(body: string): number {
  let count = 0;
  for (let start = body.indexOf('auditService.record('); start !== -1; start = body.indexOf('auditService.record(', start + 1)) {
    let index = start + 'auditService.record('.length;
    let depth = 1;
    while (depth > 0 && index < body.length) {
      if (body[index] === '(') depth += 1;
      if (body[index] === ')') depth -= 1;
      index += 1;
    }
    if (!/,\s*(?:tx|transaction)\s*,?\s*\)$/.test(body.slice(start, index))) count += 1;
  }
  return count;
}

function analyse() {
  const violations: string[] = [];
  const multiWrite: string[] = [];
  for (const file of sourceFiles(join(ROOT, 'src'))) {
    const relative = file.slice(ROOT.length + 1);
    for (const method of methods(readFileSync(file, 'utf8'))) {
      const key = `${relative}#${method.name}`;
      const helpers = prismaHelpers(method.body);
      const writes = (method.body.match(WRITE) ?? []).length + helpers.length;
      const wrapStart = transactionStart(method.body);

      // Inside a transaction callback nothing may commit on its own, whatever
      // the write count: writes through private helpers (`this.delegate(tx, …)`,
      // `this.audit(tx, …)`) are not counted above, so this check does not
      // depend on the count. Approved exceptions are checked too, from the
      // point their transaction opens: only what precedes it is excepted.
      if (wrapStart !== -1) {
        const inside = method.body.slice(wrapStart);
        if ((inside.match(DIRECT_WRITE) ?? []).length > 0 || prismaHelpers(inside).length > 0) {
          violations.push(`${key}: a write commits separately from its transaction`);
        }
      }

      if (writes < 2) continue;
      multiWrite.push(key);
      if (key in APPROVED_EXCEPTIONS) continue;

      const callerTransaction = /TransactionClient|\btx\s*[:,)]/.test(method.signature);
      const wrapped = wrapStart !== -1;
      if (!callerTransaction && !wrapped) violations.push(`${key}: ${writes} writes outside a transaction`);
      const unbound = auditCallsWithoutTransaction(method.body);
      if ((wrapped || callerTransaction) && unbound > 0) violations.push(`${key}: ${unbound} audit record(s) outside the transaction`);
    }
  }
  return { violations, multiWrite };
}

describe('transaction conformance (OPS-001)', () => {
  const { violations, multiWrite } = analyse();

  it('finds the multi-write methods (the scan works)', () => {
    expect(multiWrite.length).toBeGreaterThan(50);
    expect(multiWrite).toContain('src/modules/staff/staff-bootstrap.service.ts#bootstrapAdmin');
  });

  it('runs every multi-write in one transaction, apart from owner-approved exceptions', () => {
    expect(violations).toEqual([]);
  });

  it('keeps every approved exception real: each still names a multi-write method', () => {
    for (const key of Object.keys(APPROVED_EXCEPTIONS)) expect(multiWrite, key).toContain(key);
  });
});
