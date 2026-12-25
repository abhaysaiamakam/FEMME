// Writes backend/.env.demo from .env.demo.example with fresh random secrets (H0). It never overwrites an existing file and never reads
// any other .env file. Left for you to fill in: the database and Redis passwords (the ones of your test containers), and the AI key if you
// want a real model. Nothing is printed except what was left to do.
//
//   node scripts/make-demo-env.mjs
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const target = new URL('../.env.demo', import.meta.url);
const example = new URL('../.env.demo.example', import.meta.url);
if (existsSync(target)) {
  process.stdout.write('.env.demo already exists; nothing changed.\n');
  process.exit(0);
}
const b64 = (bytes) => randomBytes(bytes).toString('base64');
const fill = {
  JWT_ACCESS_SECRET: b64(48),
  STAFF_JWT_SECRET: b64(48),
  MFA_ENCRYPTION_KEY: b64(32),
  FEMME_INTELLIGENCE_TOKEN: b64(24).replace(/[^A-Za-z0-9]/g, 'x'),
  FEMME_STORAGE_MASTER_KEYS: `demo:${b64(32)}`,
};
const text = readFileSync(example, 'utf8')
  .split('\n')
  .map((line) => {
    const [key] = line.split('=');
    return Object.hasOwn(fill, key ?? '') ? `${key}=${fill[key]}` : line;
  })
  .join('\n');
writeFileSync(target, text, { mode: 0o600 });
process.stdout.write('Wrote backend/.env.demo with fresh secrets. Still to fill in: the passwords in DATABASE_URL and REDIS_PASSWORD (those of your test containers), and FEMME_AI_API_KEY if you want a real model. Start the intelligence service with the same FEMME_INTELLIGENCE_TOKEN.\n');
