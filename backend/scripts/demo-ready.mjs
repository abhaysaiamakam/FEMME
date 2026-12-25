// Says that FEMME is up and how to sign in as the made-up women (docker-compose.yml, service `ready`).
// Made-up accounts in a database on this computer only: the reader is the one person these sign-ins are for.
import { readFileSync } from 'node:fs';

const text = readFileSync('.env.demo-logins', 'utf8');
const value = (key) => new RegExp(`^${key}=(\\S+)$`, 'm').exec(text)?.[1] ?? '';
const about = {
  ASHA: 'PCOS and migraines',
  MEERA: 'endometriosis, trying to conceive',
  PRIYA: 'pregnant, about week 30',
  LAKSHMI: 'perimenopause and thyroid',
  KAVYA: 'six weeks after a birth',
};
const women = Object.entries(about).map(([key, words]) => `    ${value(`${key}_EMAIL`).padEnd(27)}${value(`${key}_PASSWORD`).padEnd(22)}${words}`);

process.stdout.write(`
  FEMME is ready:  ${process.env.SITE}
  As on a phone:   ${process.env.SITE}/phone

  Choose "I already have an account" and sign in as a made-up woman:
${women.join('\n')}

  Or make your own account. Its email arrives at ${process.env.INBOX}
  To see this again:  docker compose logs ready

  A demonstration with made-up data. Not clinically reviewed. Please do not enter real health information.

`);
