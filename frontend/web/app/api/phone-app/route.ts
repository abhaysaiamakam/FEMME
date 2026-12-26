import { readFile } from 'node:fs/promises';

const DIR = process.env.FEMME_PHONE_APP_DIR ?? '/phone-app';

/** Which phone app this laptop offers, so that an older one can say there is an update. Nothing about anyone. */
export async function GET() {
  try { return Response.json(JSON.parse(await readFile(`${DIR}/version.json`, 'utf8')), { headers: { 'cache-control': 'no-store' } }); } catch { return Response.json({ message: 'No phone app is offered here.' }, { status: 404, headers: { 'cache-control': 'no-store' } }); }
}
