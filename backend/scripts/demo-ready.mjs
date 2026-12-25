// Says that FEMME is up and how to sign in as the made-up women (docker-compose.yml, service `ready`).
// Made-up accounts in a database on this computer only: the reader is the one person these sign-ins are for.
import { existsSync, readFileSync } from 'node:fs';

const text = readFileSync('.env.demo-logins', 'utf8');
const value = (key) => new RegExp(`^${key}=(\\S+)$`, 'm').exec(text)?.[1] ?? '';
const about = {
  ASHA: 'PCOS and migraines',
  MEERA: 'endometriosis, trying to conceive',
  PRIYA: 'pregnant, about week 30',
  LAKSHMI: 'perimenopause and thyroid',
  KAVYA: 'six weeks after a birth',
};
const fresh = existsSync('.env.demo-logins.new') ? readFileSync('.env.demo-logins.new', 'utf8').split('\n').filter(Boolean) : [];
const women = Object.entries(about).map(([key, words]) => `    ${value(`${key}_EMAIL`).padEnd(27)}${words}`);

process.stdout.write(`
  FEMME is ready:  ${process.env.SITE}
  As on a phone:   ${process.env.SITE}/phone

  Password for every account:  ${process.env.PASSWORD}

${fresh.length ? `  1. BEGIN AS A NEW WOMAN. Watch the opening, choose "I already have an account", sign in, answer the setup:
${fresh.map((email) => `    ${email}`).join('\n')}
     Each works once for the setup. Run the start command again for more.

` : ''}  2. THEN SEE A FULL YEAR of records. Sign in as a made-up woman:
${women.join('\n')}

  FEMME AI ${process.env.FEMME_AI_PROVIDER === 'claude' && process.env.FEMME_AI_API_KEY ? 'writes its own answers with the key you gave.' : 'answers from her records. Without an LLM API key it does not write its own answers (README.md).'}

  What to look at, step by step:  docs/EVALUATOR-GUIDE.md
  Or choose "Create my account" with any made-up email. It opens at once.
  To see this again:  docker compose logs ready

  A demonstration with made-up data. Not clinically reviewed. Please do not enter real health information.

`);
