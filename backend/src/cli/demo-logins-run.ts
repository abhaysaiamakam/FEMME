/**
 * Gives the demonstration women who already exist their fixed sign-ins, so that nobody needs a reset email to show FEMME.
 *
 *   node --env-file=.env.demo dist/cli/demo-logins-run.js
 *
 * Refuses any database that is not a demonstration, test or scratch one, and touches only the five made-up accounts. The passwords are in
 * `.env.demo-logins` and are never printed. How anyone else signs up, confirms an email or resets a password is unchanged.
 */
import { NestFactory } from '@nestjs/core';
import * as argon2 from 'argon2';

import { AppModule } from '../app.module.js';
import { PrismaService } from '../database/prisma/prisma.service.js';
import { assertDemoDatabase } from '../modules/demo/demo-mode.js';
import { PASSWORD_HASH_OPTIONS } from '../modules/identity/password-hashing.js';
import { DEMO_LOGIN_EMAILS, DEMO_LOGINS_FILE, demoPasswords, type DemoLoginKey } from './demo-logins.js';

async function main(): Promise<void> {
  const name = assertDemoDatabase(process.env.DATABASE_URL);
  const passwords = demoPasswords();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const prisma = app.get(PrismaService);
    for (const [key, email] of Object.entries(DEMO_LOGIN_EMAILS)) {
      const { count } = await prisma.user.updateMany({ where: { email, status: 'ACTIVE' }, data: { passwordHash: await argon2.hash(passwords[key as DemoLoginKey], PASSWORD_HASH_OPTIONS), passwordChangedAt: new Date() } });
      process.stdout.write(`${email}: ${count ? 'ready' : 'not in this database'}\n`);
    }
    process.stdout.write(`Sign-ins for ${name} are in ${DEMO_LOGINS_FILE}.\n`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'demo failed'}\n`);
  process.exit(1);
});
