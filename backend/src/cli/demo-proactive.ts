/**
 * Loads the demonstration woman of the proactive engine (M14.4 stage G).
 *
 *   node --env-file=<file naming a demonstration, test or scratch database> dist/cli/demo-proactive.js
 *
 * Refuses to run against any other database, including the development one. Prints the made-up sign-in once; nothing else about her.
 */
import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module.js';
import { assertDemoDatabase, seedProactiveDemo } from './proactive-demo-seed.js';

async function main(): Promise<void> {
  const name = assertDemoDatabase(process.env.DATABASE_URL);
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  try {
    await app.listen(0, '127.0.0.1');
    const result = await seedProactiveDemo(app, (await app.getUrl()).replace('[::1]', '127.0.0.1'));
    process.stdout.write(`Demonstration woman loaded into ${name}.\nSign in: ${result.email}\nPassword: ${result.password}\nPointed out: ${result.items.map((item) => item.kind).join(', ')}\nReport: ${result.artefactId ? 'ready' : 'not made'}\nMade-up data, demonstration only, not clinically reviewed.\n`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'demo failed'}\n`);
  process.exit(1);
});
