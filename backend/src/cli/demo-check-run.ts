/**
 * `node --env-file=.env.demo dist/cli/demo-check-run.js`: prints every gate of the demonstration and exits 1 if one is closed.
 */
import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module.js';
import { allOpen, checkDemoReadiness } from './demo-check.js';

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const gates = await checkDemoReadiness(app);
    for (const gate of gates) process.stdout.write(`${gate.info ? 'info' : gate.ok ? ' ok ' : 'FAIL'}  ${gate.name}: ${gate.detail}\n`);
    if (!allOpen(gates)) process.exitCode = 1;
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'check failed'}\n`);
  process.exit(1);
});
