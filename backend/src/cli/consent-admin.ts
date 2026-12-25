import { HttpException, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { readFile } from 'node:fs/promises';
import { hostname, userInfo } from 'node:os';
import { pathToFileURL } from 'node:url';

import { ConsentPolicyAdministrationService } from '../modules/consent/consent-policy-administration.service.js';
import type { PolicyAdminContext } from '../modules/consent/consent-policy-governance.js';
import { ConsentAdminModule } from './consent-admin.module.js';

/**
 * Interim consent-policy administration CLI (M1.3, ADR-034). Replaced by
 * staff-authorised administration in M1.4.
 *
 *   pnpm consent:admin <command> --operator <id> --reason "<why>" [options]
 *
 * Commands:
 *   list                                   show every policy (read-only)
 *   bootstrap                              development/test only: activate the
 *                                          placeholder policy of each CURRENT purpose
 *   activate --policy <id>                 activate a policy (placeholders blocked
 *                                          outside development/test)
 *   retire --policy <id>                   retire a policy
 *   import-reviewed --file <policy.json>   record legally reviewed text as a new
 *                                          DRAFT version; JSON fields: purposeKey,
 *                                          version, title, summary, policyText,
 *                                          approvedBy, reviewReference
 *
 * Every command needs --operator (listed in CONSENT_ADMIN_OPERATORS) and
 * --reason (10+ characters); mutating commands in production also need
 * --confirm-production. Since M1.4 (ADR-040) policies are administered
 * through the staff API; outside development/test mutating CLI commands
 * also need --emergency and are audited as emergency use.
 * Exit codes: 0 done, 1 failed, 2 refused.
 */
export interface CliIo {
  out: (line: string) => void;
  err: (line: string) => void;
}

const MUTATING = new Set(['bootstrap', 'activate', 'retire', 'import-reviewed']);
const COMMANDS = new Set(['list', ...MUTATING]);

function parseArgs(argv: string[]): { command?: string; flags: Map<string, string | true> } {
  const [command, ...rest] = argv;
  const flags = new Map<string, string | true>();

  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];

    if (!token.startsWith('--')) {
      continue;
    }

    const next = rest[index + 1];

    if (next !== undefined && !next.startsWith('--')) {
      flags.set(token.slice(2), next);
      index += 1;
    } else {
      flags.set(token.slice(2), true);
    }
  }

  return { command, flags };
}

const text = (value: string | true | undefined): string => (typeof value === 'string' ? value : '');

export async function runConsentAdmin(
  argv: string[],
  io: CliIo = { out: (line) => process.stdout.write(`${line}\n`), err: (line) => process.stderr.write(`${line}\n`) },
  createContext: () => Promise<INestApplicationContext> = () =>
    NestFactory.createApplicationContext(ConsentAdminModule, { logger: ['error', 'warn'] }),
): Promise<number> {
  const { command, flags } = parseArgs(argv);

  if (!command || !COMMANDS.has(command)) {
    io.err('Usage: consent:admin <list|bootstrap|activate|retire|import-reviewed> --operator <id> --reason "<why>" [--policy <id>] [--file <path>] [--confirm-production]');
    return 2;
  }

  const context: PolicyAdminContext = {
    channel: 'cli',
    operator: text(flags.get('operator')),
    reason: text(flags.get('reason')),
    osUser: (() => {
      try {
        return userInfo().username;
      } catch {
        return 'unknown';
      }
    })(),
    host: hostname(),
    environment: process.env.NODE_ENV ?? 'unset',
  };

  const app = await createContext();

  try {
    const admin = app.get(ConsentPolicyAdministrationService);

    await admin.authorizeOperator(context, command);

    if (MUTATING.has(command) && context.environment === 'production' && flags.get('confirm-production') !== true) {
      io.err('Refused: production changes need --confirm-production.');
      await admin.recordCommand(context, command, 'FAILED', { reason: 'PRODUCTION_CONFIRMATION_MISSING' });
      return 2;
    }

    // ADR-040: outside development/test, staff APIs administer policies; the
    // CLI is an audited emergency fallback only.
    const developmentOrTest = context.environment === 'development' || context.environment === 'test';
    if (MUTATING.has(command) && !developmentOrTest && flags.get('emergency') !== true) {
      io.err('Refused: outside development and test, use the staff consent-policy API; the CLI needs --emergency.');
      await admin.recordCommand(context, command, 'FAILED', { reason: 'EMERGENCY_FLAG_MISSING' });
      return 2;
    }

    try {
      const result = await execute(admin, command, flags, context);
      if (MUTATING.has(command)) {
        await admin.recordCommand(context, command, 'SUCCEEDED', {
          ...summarise(result),
          emergency: flags.get('emergency') === true,
        });
      }
      io.out(JSON.stringify(result, null, 2));
      return 0;
    } catch (error) {
      if (MUTATING.has(command)) {
        await admin.recordCommand(context, command, 'FAILED', {
          error: error instanceof Error ? error.message.slice(0, 300) : 'unknown',
        });
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof HttpException) {
      const response = error.getResponse();
      io.err(`Refused: ${typeof response === 'string' ? response : JSON.stringify(response)}`);
      return error.getStatus() === 403 || error.getStatus() === 409 ? 2 : 1;
    }

    io.err(`Failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    await app.close();
  }
}

async function execute(
  admin: ConsentPolicyAdministrationService,
  command: string,
  flags: Map<string, string | true>,
  context: PolicyAdminContext,
): Promise<unknown> {
  switch (command) {
    case 'list':
      return admin.listPolicies();
    case 'bootstrap':
      return admin.bootstrap(context);
    case 'activate':
      return admin.activate(requireFlag(flags, 'policy'), context);
    case 'retire':
      return admin.retire(requireFlag(flags, 'policy'), context);
    case 'import-reviewed': {
      const raw = JSON.parse(await readFile(requireFlag(flags, 'file'), 'utf8')) as Record<string, unknown>;
      const field = (name: string) => (typeof raw[name] === 'string' ? (raw[name] as string) : '');
      return admin.importReviewed(
        {
          purposeKey: field('purposeKey'),
          version: field('version'),
          title: field('title'),
          summary: field('summary'),
          policyText: field('policyText'),
          approvedBy: field('approvedBy'),
          reviewReference: field('reviewReference'),
        },
        context,
      );
    }
    default:
      throw new Error(`Unknown command ${command}`);
  }
}

function requireFlag(flags: Map<string, string | true>, name: string): string {
  const value = flags.get(name);

  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`--${name} is required`);
  }

  return value;
}

function summarise(result: unknown): Record<string, string | number | boolean | null | string[]> {
  if (result && typeof result === 'object' && 'activated' in result) {
    const bootstrap = result as { activated: Array<{ purposeKey: string }>; alreadyActive: Array<{ purposeKey: string }> };
    return {
      activated: bootstrap.activated.map((entry) => entry.purposeKey),
      alreadyActive: bootstrap.alreadyActive.map((entry) => entry.purposeKey),
    };
  }

  if (result && typeof result === 'object' && 'id' in result) {
    const policy = result as { id: string; purposeKey?: string; version?: string; status?: string };
    return {
      policyId: policy.id,
      purposeKey: policy.purposeKey ?? null,
      version: policy.version ?? null,
      status: policy.status ?? null,
    };
  }

  return {};
}

// Run when executed directly (node dist/cli/consent-admin.js ...).
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runConsentAdmin(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(`Failed: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
