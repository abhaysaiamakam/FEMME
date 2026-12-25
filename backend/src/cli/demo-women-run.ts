/**
 * Creates the five demonstration women (H2, H3) in a demonstration database, after `demo:load`.
 *
 *   node --env-file=.env.demo dist/cli/demo-women-run.js
 *
 * Refuses any database that is not a demonstration, test or scratch one. The sign-ins are the fixed ones in `.env.demo-logins` (made on the
 * first run, ignored by git) and are not printed. Women who already exist are left alone, except that Asha, Meera,
 * Priya and Lakshmi get whatever their screens still miss (`demo-asha.ts`, `demo-meera.ts`, `demo-priya.ts`, `demo-lakshmi.ts`).
 */
import { writeFileSync } from 'node:fs';

import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module.js';
import { configureApp } from '../configure-app.js';
import { PrismaService } from '../database/prisma/prisma.service.js';
import { assertDemoDatabase } from '../modules/demo/demo-mode.js';
import { completeAsha } from './demo-asha.js';
import { completeLakshmi } from './demo-lakshmi.js';
import { completeKavya } from './demo-kavya.js';
import { completeMeera } from './demo-meera.js';
import { completePriya } from './demo-priya.js';
import { OnboardingService } from '../modules/onboarding/onboarding.service.js';
import { ensureNewcomers } from './demo-newcomers.js';
import { DEMO_LOGINS_FILE, DEMO_LOGIN_EMAILS, demoPasswords, sharePassword } from './demo-logins.js';
import { seedDemoWomen, seedPostpartumWoman } from './demo-women.js';

const ABOUT: Record<string, string> = {
  asha: 'PCOS and migraines: headaches gather around her period and after short nights',
  meera: 'trying to conceive with endometriosis: pain in and between periods, ovulation tests and temperature readings',
  priya: 'pregnant, about week 30: visits, tablets, weight and blood pressure',
  lakshmi: 'perimenopause and an underactive thyroid: widening cycles, hot flushes, poor nights, four thyroid reports',
  kavya: 'about six weeks after a birth: her feeding log, two postnatal visits, recovery',
};

/** This program's own sign-ins must not stand in her list of devices. A browser she signed in with stays signed in. */
async function signOutScripts(baseUrl: string, token: string): Promise<void> {
  const call = (method: string, path: string) => fetch(`${baseUrl}${path}`, { method, headers: { authorization: `Bearer ${token}` } });
  const { data } = (await (await call('GET', '/auth/sessions')).json()) as { data: { id: string; current: boolean; userAgent: string | null }[] };
  for (const { id } of data.filter((d) => d.userAgent === 'node').sort((x, y) => Number(x.current) - Number(y.current))) await call('DELETE', `/auth/sessions/${id}`);
}

async function main(): Promise<void> {
  const name = assertDemoDatabase(process.env.DATABASE_URL);
  const passwords = demoPasswords();
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  configureApp(app); // the same checks and conversions as the real server
  try {
    await app.listen(0, '127.0.0.1');
    const baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    const shared = process.env.FEMME_DEMO_WOMEN_PASSWORD;
    if (shared) await sharePassword(app.get(PrismaService).user as unknown as Parameters<typeof sharePassword>[0], shared);
    const women = await seedDemoWomen(app, baseUrl, { passwords });
    const kavya = await seedPostpartumWoman(app, baseUrl, { password: passwords.kavya });
    if (kavya) women.push(kavya);
    // what their screens need beyond their generated lives; adds only what is missing
    for (const [key, complete] of [['asha', completeAsha], ['meera', completeMeera], ['priya', completePriya], ['lakshmi', completeLakshmi], ['kavya', completeKavya]] as const) {
      const login = await fetch(`${baseUrl}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: DEMO_LOGIN_EMAILS[key], password: passwords[key] }) });
      if (!login.ok) { process.stdout.write(`${key}: her sign-in did not work, run demo:logins first\n`); continue; }
      const { accessToken: token } = (await login.json()) as { accessToken: string };
      const added = await complete({ baseUrl, token, lastDay: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10) });
      process.stdout.write(`${key}: ${added.length ? `added ${added.join('; ')}` : 'nothing was missing'}\n`);
      await signOutScripts(baseUrl, token);
    }
    // the evaluators' copy (docker-compose.yml) also gets accounts nobody has used, to begin from the first page
    const newcomerPassword = process.env.FEMME_DEMO_NEW_PASSWORD;
    if (newcomerPassword) {
      const emails = await ensureNewcomers(app.get(PrismaService), (id) => app.get(OnboardingService).getMine(id), (path, body) => fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), newcomerPassword);
      writeFileSync(`${DEMO_LOGINS_FILE}.new`, `${emails.join('\n')}\n`, { mode: 0o600 });
      process.stdout.write(`${emails.length} new accounts are waiting\n`);
    }
    if (women.length === 0) process.stdout.write(`The demonstration women already exist in ${name}.\n`);
    for (const woman of women) process.stdout.write(`${woman.key}: ${woman.email}  (${ABOUT[woman.key]}; ${Object.entries(woman.records).map(([kind, n]) => `${n} ${kind}`).join(', ')})\n`);
    process.stdout.write(`Sign-ins are in ${DEMO_LOGINS_FILE}.\n`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'demo failed'}\n`);
  process.exit(1);
});
