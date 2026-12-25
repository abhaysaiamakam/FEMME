import { HttpException, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { hostname, userInfo } from 'node:os';
import { pathToFileURL } from 'node:url';

import type { PolicyAdminContext } from '../modules/consent/consent-policy-governance.js';
import { StaffBootstrapService } from '../modules/staff/staff-bootstrap.service.js';
import type { CliIo } from './consent-admin.js';
import { StaffAdminCliModule } from './staff-admin.module.js';

/**
 * First-administrator bootstrap (M1.4, ADR-036/037):
 *
 *   pnpm staff:admin bootstrap-admin --email <address> --display-name <name> \
 *     --operator <id> --reason "<why>"
 *
 * Refuses unless the operator is listed in STAFF_ADMIN_OPERATORS and no
 * active or invited administrator exists. Emails a single-use invitation;
 * prints no secret.
 *
 * Recovery when that invitation was lost (M0.5, owner decision 2026-12-05):
 *
 *   pnpm staff:admin reissue-admin-invitation --email <address> \
 *     --operator <id> --reason "<why>"
 *
 * Only for the sole administrator while still invited and never enrolled;
 * spends earlier invitations and emails a new one; audited.
 *
 * Exit codes: 0 done, 1 failed, 2 refused.
 */
export async function runStaffAdmin(
  argv: string[],
  io: CliIo = { out: (line) => process.stdout.write(`${line}\n`), err: (line) => process.stderr.write(`${line}\n`) },
  createContext: () => Promise<INestApplicationContext> = () =>
    NestFactory.createApplicationContext(StaffAdminCliModule, { logger: ['error', 'warn'] }),
): Promise<number> {
  const [command, ...rest] = argv;
  const flags = new Map<string, string>();

  for (let index = 0; index < rest.length; index += 2) {
    if (rest[index]?.startsWith('--') && rest[index + 1] !== undefined) {
      flags.set(rest[index].slice(2), rest[index + 1]);
    }
  }

  const usage = [
    'Usage: staff:admin bootstrap-admin --email <address> --display-name <name> --operator <id> --reason "<why>"',
    '       staff:admin reissue-admin-invitation --email <address> --operator <id> --reason "<why>"',
  ].join('\n');
  const valid =
    (command === 'bootstrap-admin' && flags.get('email') && flags.get('display-name')) ||
    (command === 'reissue-admin-invitation' && flags.get('email'));
  if (!valid) {
    io.err(usage);
    return 2;
  }

  const context: PolicyAdminContext = {
    channel: 'cli',
    operator: flags.get('operator') ?? '',
    reason: flags.get('reason') ?? '',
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
    const bootstrap = app.get(StaffBootstrapService);
    const result =
      command === 'bootstrap-admin'
        ? await bootstrap.bootstrapAdmin(context, { email: flags.get('email')!, displayName: flags.get('display-name')! })
        : await bootstrap.reissueAdminInvitation(context, { email: flags.get('email')! });
    io.out(JSON.stringify(result, null, 2));
    return 0;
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

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runStaffAdmin(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(`Failed: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
