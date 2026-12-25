/**
 * Enters the draft relationships of M11.5 (stage D) into the rule registry of a running FEMME server, **as drafts**,
 * through the staff API, so that the ordinary sign-in, permissions, validation and audit apply. It never submits or
 * approves: two people and an assessed evidence source are still needed before the engine can see one (M3.3).
 *
 *   FEMME_STAFF_TOKEN=<session token> node scripts/enter-draft-relationships.mjs --base-url https://host [--key-prefix p-]
 *
 * Whoever runs it becomes the author of every draft and so cannot approve any of them. Sources are registered without
 * an assessment, which the reviewer makes. Safe to run again: an existing source or key is left as it is.
 * The token is read from the environment only and never printed.
 */
import { readFile } from 'node:fs/promises';

const flag = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? undefined : process.argv[at + 1];
};
const fail = (message) => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

const token = process.env.FEMME_STAFF_TOKEN;
const base = flag('base-url');
const prefix = flag('key-prefix') ?? '';
if (!token || !base) fail('Usage: FEMME_STAFF_TOKEN=<token> node scripts/enter-draft-relationships.mjs --base-url <url> [--key-prefix <prefix>]');
const url = new URL(base);
const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
if (url.protocol !== 'https:' && !local) fail('Refused: a staff token is only sent over https, or to this machine.');

const file = flag('file') ?? new URL('../../docs/engineering/M11.5-DRAFT-RELATIONSHIPS.json', import.meta.url);
const drafts = JSON.parse(await readFile(file, 'utf8'));
const reason = 'M11.5 stage D: draft for clinical review';

async function call(method, path, body) {
  const response = await fetch(new URL(path, url), {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
  });
  if (!response.ok) fail(`Refused: ${method} ${path.split('?')[0]} answered ${response.status}.`);
  return { body: await response.json(), next: response.headers.get('x-next-cursor') };
}

/** Every row of a paged governance list. */
async function all(path) {
  const rows = [];
  let cursor = null;
  do {
    const join = path.includes('?') ? '&' : '?';
    const page = await call('GET', cursor ? `${path}${join}cursor=${encodeURIComponent(cursor)}` : path);
    rows.push(...page.body);
    cursor = page.next;
  } while (cursor);
  return rows;
}

const rules = await all('/staff/governance/rules?kind=RELATIONSHIP');
const registered = await all('/staff/governance/evidence-sources?status=ACTIVE');
const wanted = drafts.relationships.filter((draft) => !rules.some((rule) => rule.key === `${prefix}${draft.key}`));

const sourceIds = new Map();
for (const key of new Set(wanted.flatMap((draft) => draft.sources))) {
  const source = drafts.sources[key];
  const existing = registered.find((row) => row.title === source.title && row.publicationYear === source.publicationYear);
  sourceIds.set(key, existing?.id ?? (await call('POST', '/staff/governance/evidence-sources', { ...source, reason })).body.id);
}

for (const draft of wanted) {
  await call('POST', '/staff/governance/rules', {
    key: `${prefix}${draft.key}`,
    kind: 'RELATIONSHIP',
    healthDomains: draft.healthDomains,
    analyticalPurpose: draft.analyticalPurpose,
    requiredInputs: draft.requiredInputs,
    method: draft.method,
    rationale: draft.rationale,
    limitations: draft.limitations,
    parameters: draft.parameters,
    evidenceSourceIds: draft.sources.map((key) => sourceIds.get(key)),
    reason,
  });
  process.stdout.write(`draft created: ${prefix}${draft.key}\n`);
}
process.stdout.write(`${wanted.length} created, ${drafts.relationships.length - wanted.length} already there.\n`);
