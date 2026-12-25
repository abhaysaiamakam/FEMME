// Builds the woman's figure once, on the computer, so no phone has to. Run after changing her shape in lib/scene.js.
import { writeFileSync } from 'node:fs';
import { Lotus } from '../lib/scene.js';

let seed = 7;
const stage = Object.create(Lotus.prototype);
Object.assign(stage, { N: 14000, shapes: [], skins: [], rnd: () => (seed = (seed * 16807) % 2147483647) / 2147483647 });
// keep the numbers instead of handing them to a graphics chip
stage.buffer = (data) => new Float32Array(data);
stage.vao = (parts, index) => ({ parts: parts.map(([loc, size, data]) => [loc, size, new Float32Array(data)]), index: new Uint16Array(index) });

const run = (job) => { while (!job.next().done); };
run(stage.heading());
for (let i = 0; i < 6; i++) { run(stage.shaping(i)); run(stage.skinning(i)); }

const chunks = [];
let at = 0;
const keep = (array) => {
  const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  const entry = [at, array.length];
  const pad = (4 - (bytes.length % 4)) % 4;
  chunks.push(bytes, Buffer.alloc(pad));
  at += bytes.length + pad;
  return entry;
};
const mesh = (m) => ({ n: m.n, parts: m.v.parts.map(([loc, size, data]) => [loc, size, ...keep(data)]), index: keep(m.v.index) });
const header = Buffer.from(JSON.stringify({ N: stage.N, face: mesh(stage.face), skins: stage.skins.map(mesh), shapes: stage.shapes.map((s) => ({ p: keep(s.p), n: keep(s.n) })) }));
const start = Buffer.alloc(4);
start.writeUInt32LE(header.length);
const out = Buffer.concat([start, header, Buffer.alloc((4 - (header.length % 4)) % 4), ...chunks]);
writeFileSync(new URL('../public/figure.bin', import.meta.url), out);
console.log(`figure.bin ${(out.length / 1e6).toFixed(1)} MB`);
