/** Offers the app just built to phones that have an older one: npm run apk:share -- "What is new, in one sentence" [folder] */
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const web = new URL('..', import.meta.url), out = 'android/app/build/outputs/apk/release/', dir = process.argv[3] ?? new URL('../../phone/latest', web).pathname;
const built = JSON.parse(readFileSync(new URL(`${out}output-metadata.json`, web), 'utf8')).elements[0], apk = new URL(`${out}${built.outputFile}`, web), file = readFileSync(apk);
mkdirSync(dir, { recursive: true });
copyFileSync(apk, `${dir}/FEMME.apk`);
writeFileSync(`${dir}/version.json`, `${JSON.stringify({ code: built.versionCode, name: built.versionName, bytes: file.length, sha256: createHash('sha256').update(file).digest('hex'), about: (process.argv[2] ?? '').slice(0, 160) }, null, 1)}\n`);
console.log(`Phones with an older FEMME are now offered ${built.versionName} (${built.versionCode}).`);
