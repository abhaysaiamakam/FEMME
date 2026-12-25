import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { pathToFileURL } from 'node:url';

import { StorageMaintenanceService } from '../modules/private-storage/maintenance/storage-maintenance.service.js';
import { StorageAdminModule } from './storage-admin.module.js';

/**
 * Maintenance of encrypted private storage (M5.1, ADR-075), run on the host that holds the files.
 *
 *   pnpm storage:admin <command> [--confirm-production]
 *
 * Commands:
 *   status             how many files each master key encrypts, and how many are not encrypted
 *   encrypt-existing   encrypt files stored before encryption, checked against their checksums
 *   rewrap             move files to the active master key (rotation)
 *   orphans            count stored files that no record points to
 *   remove-orphans     remove those older than a day; refused under a legal hold or a wrong database
 *
 * The commands that change files need --confirm-production in production. Output is counts and key
 * ids only. Exit codes: 0 done, 1 something
 * failed or mismatched, 2 refused.
 */
export interface CliIo {
  out: (line: string) => void;
  err: (line: string) => void;
}

const USAGE = 'Usage: storage:admin <status|encrypt-existing|rewrap|orphans|remove-orphans> [--confirm-production]';
const COMMANDS = ['status', 'encrypt-existing', 'rewrap', 'orphans', 'remove-orphans'];
const READ_ONLY = ['status', 'orphans'];

export async function runStorageAdmin(
  argv: string[],
  io: CliIo = { out: (line) => process.stdout.write(`${line}\n`), err: (line) => process.stderr.write(`${line}\n`) },
  createContext: () => Promise<INestApplicationContext> = () =>
    NestFactory.createApplicationContext(StorageAdminModule, { logger: ['error', 'warn'] }),
): Promise<number> {
  const [command, ...flags] = argv;
  if (!COMMANDS.includes(command ?? '') || flags.some((flag) => flag !== '--confirm-production')) {
    io.err(USAGE);
    return 2;
  }
  if (!READ_ONLY.includes(command) && process.env.NODE_ENV === 'production' && !flags.includes('--confirm-production')) {
    io.err('Refused: add --confirm-production to change files in production.');
    return 2;
  }

  const context = await createContext();
  try {
    const maintenance = context.get(StorageMaintenanceService);
    if (command === 'status') {
      io.out(JSON.stringify(await maintenance.status()));
      return 0;
    }
    if (command === 'orphans' || command === 'remove-orphans') {
      const orphans = await maintenance.orphans(command === 'remove-orphans');
      io.out(JSON.stringify(orphans));
      return orphans.refused ? 2 : orphans.failed ? 1 : 0;
    }
    const result = command === 'rewrap' ? await maintenance.rewrap() : await maintenance.encryptExisting();
    io.out(JSON.stringify(result));
    return result.failed || result.mismatched ? 1 : 0;
  } finally {
    await context.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runStorageAdmin(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(`Failed: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
