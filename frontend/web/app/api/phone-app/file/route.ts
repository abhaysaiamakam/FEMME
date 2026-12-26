import { readFile } from 'node:fs/promises';

const DIR = process.env.FEMME_PHONE_APP_DIR ?? '/phone-app';

/** The phone app itself. The phone checks it against version.json, and Android checks who signed it. */
export async function GET() {
  try {
    const file = await readFile(`${DIR}/FEMME.apk`);
    return new Response(new Uint8Array(file), { headers: { 'content-type': 'application/vnd.android.package-archive', 'content-length': String(file.length), 'content-disposition': 'attachment; filename="FEMME.apk"', 'cache-control': 'no-store' } });
  } catch { return new Response(null, { status: 404 }); }
}
