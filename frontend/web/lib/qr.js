// A QR code for text up to about 500 letters, made on the device so that the key in it is never sent anywhere (ISO 18004, bytes, level L).
const ECC = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22], BLOCKS = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6];
const total = (v) => { let n = (16 * v + 128) * v + 64; if (v > 1) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v > 6) n -= 36; } return n >> 3; };
const room = (v) => total(v) - ECC[v] * BLOCKS[v];
const mul = (a, b) => { let z = 0; for (let i = 7; i >= 0; i -= 1) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((b >>> i) & 1) * a; } return z; };
const divisor = (n) => { const out = Array(n).fill(0); out[n - 1] = 1; let root = 1; for (let i = 0; i < n; i += 1) { for (let j = 0; j < n; j += 1) { out[j] = mul(out[j], root); if (j + 1 < n) out[j] ^= out[j + 1]; } root = mul(root, 2); } return out; };
const rest = (data, div) => { const out = Array(div.length).fill(0); for (const b of data) { const f = b ^ out.shift(); out.push(0); div.forEach((c, i) => { out[i] ^= mul(c, f); }); } return out; };
const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];

function words(bytes, v) {
  const bits = [], put = (n, len) => { for (let i = len - 1; i >= 0; i -= 1) bits.push((n >>> i) & 1); }, cap = room(v) * 8;
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach((b) => put(b, 8)); put(0, Math.min(4, cap - bits.length)); put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xfd) put(pad, 8);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  const n = BLOCKS[v], raw = total(v), short = n - (raw % n), len = Math.floor(raw / n), div = divisor(ECC[v]), blocks = [];
  for (let i = 0, k = 0; i < n; i += 1) { const d = data.slice(k, k + len - ECC[v] + (i < short ? 0 : 1)); k += d.length; const e = rest(d, div); if (i < short) d.push(null); blocks.push([...d, ...e]); }
  const out = []; for (let i = 0; i < blocks[0].length; i += 1) for (const b of blocks) if (b[i] !== null) out.push(b[i]);
  return out;
}

/** Rows of true (dark) and false (light), without the quiet edge around it. */
export function qr(text) {
  const bytes = [...new TextEncoder().encode(text)]; let v = 1;
  while (v <= 15 && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > room(v) * 8) v += 1;
  if (v > 15) return null;
  const size = v * 4 + 17, m = Array.from({ length: size }, () => Array(size).fill(false)), fixed = Array.from({ length: size }, () => Array(size).fill(false));
  const set = (x, y, dark) => { if (x >= 0 && y >= 0 && x < size && y < size) { m[y][x] = !!dark; fixed[y][x] = true; } };
  for (let i = 0; i < size; i += 1) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy += 1) for (let dx = -4; dx <= 4; dx += 1) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); }
  const at = []; if (v > 1) { const n = Math.floor(v / 7) + 2, step = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2; for (let p = size - 7; at.length < n - 1; p -= step) at.unshift(p); at.unshift(6); }
  at.forEach((y, i) => at.forEach((x, j) => { if ((i === 0 && j === 0) || (i === 0 && j === at.length - 1) || (i === at.length - 1 && j === 0)) return; for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }));
  const format = (mask) => { const d = (1 << 3) | mask; let r = d; for (let i = 0; i < 10; i += 1) r = (r << 1) ^ ((r >>> 9) * 0x537); const b = ((d << 10) | r) ^ 0x5412, bit = (i) => (b >>> i) & 1; for (let i = 0; i <= 5; i += 1) set(8, i, bit(i)); set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8)); for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(i)); for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(i)); for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(i)); set(8, size - 8, true); };
  format(0);
  if (v > 6) { let r = v; for (let i = 0; i < 12; i += 1) r = (r << 1) ^ ((r >>> 11) * 0x1f25); const b = (v << 12) | r; for (let i = 0; i < 18; i += 1) { const a = size - 11 + (i % 3), c = Math.floor(i / 3); set(a, c, (b >>> i) & 1); set(c, a, (b >>> i) & 1); } }
  const data = words(bytes, v); let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let k = 0; k < size; k += 1) for (let j = 0; j < 2; j += 1) { const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - k : k; if (!fixed[y][x] && i < data.length * 8) { m[y][x] = !!((data[i >>> 3] >>> (7 - (i & 7))) & 1); i += 1; } } }
  const flip = (mask) => { for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (!fixed[y][x] && MASKS[mask](x, y) === 0) m[y][x] = !m[y][x]; };
  // long runs and full squares are what make a code hard to read
  const cost = () => { let c = 0; for (let y = 0; y < size; y += 1) for (const get of [(k) => m[y][k], (k) => m[k][y]]) { let run = 1; for (let x = 1; x < size; x += 1) { if (get(x) === get(x - 1)) { run += 1; if (run === 5) c += 3; else if (run > 5) c += 1; } else run = 1; } } for (let y = 1; y < size; y += 1) for (let x = 1; x < size; x += 1) if (m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) c += 3; return c; };
  let best = 0, least = Infinity;
  for (let mask = 0; mask < 8; mask += 1) { flip(mask); format(mask); const c = cost(); if (c < least) { least = c; best = mask; } flip(mask); }
  flip(best); format(best);
  return m;
}
/** One path for the whole code, so it stays sharp at any size. */
export const qrPath = (m) => m.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('');
