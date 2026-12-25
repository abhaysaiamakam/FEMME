/**
 * Loads the governed foundation of the demonstration database (H0).
 *
 *   node --env-file=.env.demo dist/cli/demo-load.js
 *
 * Needs FEMME_DEMO=on, NODE_ENV development or test, and a database named femme_demo, femme_test or femme_scratch (optionally with a suffix).
 * Refuses everything else before writing anything. Safe to run again.
 */
import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module.js';
import { assertDemoRuntime, demoEnabled } from '../modules/demo/demo-mode.js';
import { loadDemoFoundation } from './demo-loader.js';

async function main(): Promise<void> {
  if (!demoEnabled()) throw new Error('DEMO_REFUSED: set FEMME_DEMO=on (see .env.demo.example)');
  assertDemoRuntime();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const report = await loadDemoFoundation(app, (line) => process.stdout.write(`${line}\n`));
    process.stdout.write(`${JSON.stringify(report, null, 2)}\nMade-up reviewers, draft content, demonstration only, not clinically reviewed.\n`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'demo load failed'}\n`);
  process.exit(1);
});
