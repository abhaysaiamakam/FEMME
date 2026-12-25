// The baby: one body described by formulas, reshaped for every day of pregnancy. A typical baby, drawn from published descriptions; never hers.
const mix = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const ease = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const keys = (w, list) => { if (w <= list[0][0]) return list[0][1]; for (let i = 1; i < list.length; i++) if (w <= list[i][0]) { const [a, p] = list[i - 1], [b, q] = list[i], t = (w - a) / (b - a), s = t * t * (3 - 2 * t); return Array.isArray(p) ? p.map((v, k) => mix(v, q[k], s)) : mix(p, q, s); } return list[list.length - 1][1]; };
// every shape is [type, ax,ay,az, bx,by,bz, r1, r2, blend]; sagittal plane is x (front) and y (up), z is left-right
export function pose(w) {
  const K = (...l) => keys(w, l), S = [], J = {};
  const cap = (a, b, r1, r2, k) => S.push([0, ...a, ...b, r1, r2, k]), ell = (c, r, k) => S.push([1, ...c, ...r, 0, 0, k]);
  // spine, from the nape to the tail: tightly curled at first, straighter by the middle weeks
  const head = K([5, .30], [6, .34], [8, .47], [10, .50], [12, .49], [16, .435], [20, .40], [28, .39], [40, .40]);
  const hc = K([5, [.20, .42]], [6, [.22, .40]], [8, [.20, .46]], [10, [.14, .56]], [12, [.10, .60]], [20, [.12, .66]], [40, [.15, .64]]);
  const nape = K([5, [-.16, .30]], [8, [-.16, .18]], [12, [-.15, .20]], [20, [-.19, .30]], [40, [-.17, .29]]);
  const chest = K([5, [-.30, -.02]], [8, [-.20, -.10]], [12, [-.20, -.10]], [20, [-.30, -.03]], [40, [-.27, -.01]]);
  const belly = K([5, [-.22, -.32]], [8, [-.10, -.34]], [12, [-.10, -.38]], [20, [-.22, -.38]], [40, [-.16, -.35]]);
  const rump = K([5, [.02, -.46]], [8, [.02, -.50]], [12, [.08, -.57]], [20, [.03, -.64]], [40, [.08, -.60]]);
  const rc = K([5, .15], [6, .19], [8, .235], [12, .235], [16, .215], [20, .225], [28, .245], [40, .315]), rb = K([5, .13], [6, .18], [8, .25], [12, .245], [20, .22], [28, .255], [40, .345]), rr = K([5, .10], [6, .12], [8, .16], [12, .18], [20, .19], [28, .22], [40, .285]);
  const v = (p, z = 0) => [p[0], p[1], z];
  // head: skull, face and jaw
  const tilt = K([5, -.75], [8, -.55], [12, -.42], [20, -.46], [40, -.44]), ct = Math.cos(tilt), st = Math.sin(tilt);
  const H = (x, y, z) => [hc[0] + (x * ct - y * st) * head, hc[1] + (x * st + y * ct) * head, z * head]; J.H = H; J.head = { c: hc, r: head, ct, st };
  const form = ease(8, 13, w), full = ease(26, 38, w), thin = ease(14, 20, w) * (1 - ease(26, 36, w));
  ell(H(-.10, .10, 0), [head * mix(.94, 1.0, form), head * .93, head * .83], .05);
  ell(H(.38, .16, 0), [head * .60, head * .66, head * .70], .10); // forehead
  if (w > 7) { ell(H(.42, -.40, 0), [head * mix(.36, .47, form), head * mix(.34, .43, form), head * mix(.44, .52, form)], .13); }
  const cheek = mix(.20, .315, full) - thin * .02;
  if (w > 9) for (const z of [-1, 1]) ell(H(.54, -.43, z * .30), [head * cheek * 1.05, head * cheek, head * cheek], .10);
  if (w > 10) {
    const n = form * head;
    cap(H(.83, -.05, 0), H(.985, -.265, 0), n * .05, n * .082, .045 * form + .005);
    for (const z of [-1, 1]) ell(H(.94, -.285, z * .075), [n * .062, n * .052, n * .058], .022);
    ell(H(.905, -.455, 0), [n * .095, n * .05, n * .165], .026); ell(H(.875, -.565, 0), [n * .09, n * .056, n * .14], .024); ell(H(.75, -.735, 0), [n * .16, n * .125, n * .19], .05);
    for (const z of [-1, 1]) ell(H(.775, -.115, z * .335), [n * .125, n * .115, n * .165], .028); // closed eyelids
  } else for (const z of [-1, 1]) ell(H(.52, -.04, z * .62), [head * .17, head * .17, head * .12], .04);
  if (w > 8.5) { const e = ease(8.5, 16, w) * head; for (const z of [-1, 1]) { const y = mix(-.42, -.20, form); S.push([2, ...H(-.06, y, z * .825), e * .185, z, 0, e * .042, 0, .02]); ell(H(-.02, y - .15, z * .80), [e * .07, e * .085, e * .055], .03); } }
  // body
  cap(v(nape), v(hc.map((c, i) => c * .55 + nape[i] * .45)), rc * .60, head * .52, .12);
  cap(v(nape), v(chest), rc * .72, rc, .14); cap(v(chest), v(belly), rc, rb, .13); cap(v(belly), v(rump), rb, rr, .13);
  ell([mix(chest[0], belly[0], .4) + rc * .40, mix(chest[1], belly[1], .45), 0], [rc * .92, rc * 1.05, rc * .98], .12);
  if (w > 12) for (const z of [-1, 1]) ell([rump[0] - rr * .28, rump[1] - .01, z * rr * .46], [rr * .80, rr * .86, rr * .66], .05);
  const tail = 1 - ease(6.5, 9.5, w); if (tail > .02) { const a = [rump[0] + .10, rump[1] - .02], b = [rump[0] + .10 + .16 * tail, rump[1] + .13 * tail]; cap(v(rump), v(a), rr * .8, .055, .06); cap(v(a), v(b), .055, .018 + .01 * tail, .03); }
  // limbs: buds, then paddles, then arms and legs with fingers and toes
  const grow = K([5, 0], [5.6, .06], [7, .26], [8, .42], [10, .70], [12, .86], [16, 1], [40, 1]), leg = K([5.4, 0], [6, .08], [7, .22], [8, .34], [10, .60], [12, .78], [16, .95], [20, 1], [40, 1]);
  const fat = K([5, .062], [8, .068], [12, .058], [18, .058], [24, .064], [30, .084], [40, .122]), sh = [chest[0] * .4 + nape[0] * .6 + .05, chest[1] * .42 + nape[1] * .58];
  const sz = rc * .86, go = (a, b, t) => a.map((c, i) => mix(c, b[i], t)), D = (p, q) => { const d = q.map((c, i) => c - p[i]), l = Math.hypot(...d) || 1; return d.map((c) => c / l); }, add = (p, d, s) => p.map((c, i) => c + d[i] * s);
  J.hands = []; J.feet = [];
  const limb = (z, el, wr, hd, spread) => {
    const s0 = [sh[0], sh[1], z * sz], e1 = go(s0, el, grow), w1 = go(e1, wr, clamp(grow * 1.5 - .5, 0, 1));
    if (grow <= .03) return; cap(s0, e1, fat * 1.10, fat * .88, .10); if (grow > .34) cap(e1, w1, fat * .90, fat * .60, .035);
    const hs = K([6, .05], [8, .075], [10, .075], [12, .070], [20, .078], [40, .092]) * clamp(grow * 1.6), u = D(wr, hd), end = grow > .34 ? w1 : e1, pc = add(end, u, hs * .75);
    let across = [u[1] * 0 - u[2] * 1, 0, u[0]]; const al = Math.hypot(...across) || 1; across = across.map((c) => c / al); if (Math.abs(u[1]) > .92) across = [0, 0, 1];
    const lift = [across[1] * u[2] - across[2] * u[1], across[2] * u[0] - across[0] * u[2], across[0] * u[1] - across[1] * u[0]];
    cap(add(end, u, hs * .2), pc, hs * .50, hs * .60, .03); cap(add(pc, across, hs * .30), add(pc, across, -hs * .30), hs * .46, hs * .46, .02); J.hands.push(pc);
    const f = ease(7.6, 11, w); if (f > .05) for (let i = 0; i < 4; i++) { const o = (i - 1.5) * .40, b = add(add(pc, across, o * hs), u, hs * .42), L = hs * f * [.78, .92, .86, .68][i], d = D([0, 0, 0], u.map((c, k) => c + across[k] * (i - 1.5) * .10 + lift[k] * spread)), m = add(b, d, L * .62), d2 = D([0, 0, 0], d.map((c, k) => c + lift[k] * spread * 1.5)); cap(b, m, hs * .205, hs * .19, .010); cap(m, add(m, d2, L * .52), hs * .19, hs * .155, .006); }
    if (f > .05) { const b = add(add(pc, across, -z * hs * .52), u, -hs * .12), d = D([0, 0, 0], u.map((c, k) => c * .8 - across[k] * z * .75 + lift[k] * spread * .6)); cap(b, add(b, d, hs * .72 * f), hs * .235, hs * .17, .014); }
  };
  const E = K([8, [.20, -.02]], [12, [.20, .0]], [20, [.02, -.17]], [40, [.10, -.15]]), W = K([8, [.40, .06]], [12, [.40, .12]], [20, [.35, .06]], [40, [.42, .06]]);
  limb(1, [E[0], E[1], sz * 1.16], [W[0], W[1] + .02, .15], [W[0] + .13, W[1] + .20, .10], .55);
  limb(-1, [E[0] + .04, E[1] - .07, -sz * 1.14], [W[0] + .05, W[1] - .12, -.12], [W[0] + .19, W[1] - .03, -.02], .75);
  const hip = [rump[0] + .02, rump[1] + .03], hz = rr * .62, KN = K([8, [.32, -.40]], [12, [.42, -.27]], [20, [.42, -.17]], [40, [.47, -.17]]), AN = K([8, [.42, -.54]], [12, [.47, -.56]], [20, [.50, -.62]], [40, [.52, -.60]]);
  for (const z of [1, -1]) {
    const o = z > 0 ? 0 : .06, s0 = [hip[0], hip[1], z * hz], kn = [KN[0] - o * .6, KN[1] + o * .5, z * hz * 1.35], an = [AN[0] + (z > 0 ? .02 : .10), AN[1] + (z > 0 ? 0 : .04), z * .085], k1 = go(s0, kn, leg), a1 = go(k1, an, clamp(leg * 1.5 - .5, 0, 1)); if (leg <= .03) continue;
    const t = fat * 1.42; cap(s0, k1, t * 1.14, t * .72, .09); if (leg > .34) cap(k1, a1, t * .72, t * .46, .035);
    const fl = K([7, .05], [10, .085], [12, .09], [20, .135], [40, .155]) * clamp(leg * 1.5), end = leg > .34 ? a1 : k1, d = D([0, 0, 0], [.86, -.36, z * -.12]); const heel = add(end, d, -fl * .22), toe = add(end, d, fl * .92); heel[1] -= fl * .18; toe[1] -= fl * .12;
    cap(heel, toe, fl * .30, fl * .27, .03); ell(add(toe, d, -fl * .10), [fl * .30, fl * .19, fl * .34], .02); J.feet.push(toe);
    const f = ease(9, 12.5, w); if (f > .05) for (let i = 0; i < 5; i++) { const zz = (i - 2) * fl * .135 * z, r = fl * [.125, .10, .095, .088, .08][i], b = add(toe, d, fl * (.20 - i * .028)); b[2] -= zz; cap(b, add(b, d, fl * .15 * f), r, r * .92, .008); }
  }
  J.navel = [belly[0] + rb * .98, belly[1] + .05, 0]; J.shape = { chest, belly, rump, nape, rc, rb, rr, sh, E, W, KN, AN, fat };
  // where each developing part sits, for the glow and its marker: [a, b, radius]
  const mid = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
  J.parts = {
    whole: [v(hc), v(rump), .5], heart: [[chest[0] + rc * .42, chest[1] + .02, .03], [chest[0] + rc * .42, chest[1] + .02, .03], .12], brain: [H(-.18, .30, 0), H(.20, .30, 0), .30], spine: [v(nape.map((c, i) => c - (i ? 0 : rc * .5))), [rump[0] - rr * .6, rump[1], 0], .10], lungs: [[chest[0] + .04, chest[1] - .02, .12], [chest[0] + .04, chest[1] - .02, -.12], .17],
    ears: [H(-.06, -.2, .85), H(-.06, -.2, .85), .12], eyes: [H(.80, -.10, .34), H(.80, -.10, -.34), .10], hands: [J.hands[0] || v(sh), J.hands[1] || v(sh), .11], arms: [[sh[0], sh[1], sz], J.hands[0] || v(sh), .11], legs: [[hip[0], hip[1], hz], [KN[0], KN[1], hz * 1.3], .14], feet: [J.feet[0] || v(hip), J.feet[1] || v(hip), .12], mouth: [H(.90, -.50, 0), H(.90, -.50, 0), .10], skin: [v(chest), v(rump), .45], organs: [v(chest), v(belly), .20], bones: [v(hc), v(rump), .30], muscles: [[KN[0], KN[1], hz], [E[0], E[1], sz], .16], body: [v(chest), v(rump), .42],
  };
  return { S, J };
}
function field(S) {
  const n = S.length;
  return (x, y, z) => {
    let d = 9;
    for (let i = 0; i < n; i++) {
      const s = S[i]; let e;
      if (s[0] === 0) { const bx = s[4] - s[1], by = s[5] - s[2], bz = s[6] - s[3], px = x - s[1], py = y - s[2], pz = z - s[3], h = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz + 1e-9))), qx = px - bx * h, qy = py - by * h, qz = pz - bz * h; e = Math.sqrt(qx * qx + qy * qy + qz * qz) - (s[7] + (s[8] - s[7]) * h); }
      else if (s[0] === 1) { const px = (x - s[1]), py = (y - s[2]), pz = (z - s[3]), a = px / s[4], b = py / s[5], c = pz / s[6], k = Math.sqrt(a * a + b * b + c * c), m = Math.sqrt((a / s[4]) ** 2 + (b / s[5]) ** 2 + (c / s[6]) ** 2); e = m > 1e-6 ? k * (k - 1) / m : -Math.min(s[4], s[5], s[6]); }
      else { const px = x - s[1], py = (y - s[2]) * .72, pz = z - s[3], R = s[4], q = Math.sqrt(px * px + py * py) - R * .78, out = pz * s[5] - R * .12 - q * .35; e = Math.sqrt(q * q + out * out) - s[7]; const dish = Math.sqrt(px * px + py * py + (pz * 3.4) ** 2) - R * .74; e = Math.min(e, dish * .5); }
      const k = s[9]; if (e - d > k) continue; if (d - e > k) { d = e; continue; } const h = .5 + .5 * (d - e) / k; d = d + (e - d) * h - k * h * (1 - h);
    }
    return d;
  };
}
// surface nets, looking closely only where the skin can be
export function skin(S, N) {
  const f = field(S), lo = [-1.0, -1.05, -.62], size = 2.3, h = size / N, B = 8, nz = Math.ceil(1.24 / h / B) * B, nx = Math.ceil(N * .98 / B) * B, ny = Math.ceil(N * 1.02 / B) * B, X = nx + 1, Y = ny + 1, Z = nz + 1, g = new Float32Array(X * Y * Z).fill(1), id = (i, j, k) => (k * Y + j) * X + i, blocks = [];
  const walk = (i, j, k, b) => { const c = b / 2, d = f(lo[0] + (i + c) * h, lo[1] + (j + c) * h, lo[2] + (k + c) * h); if (Math.abs(d) > b * h * 1.15) { if (d < 0) for (let c2 = k; c2 <= k + b; c2++) for (let b2 = j; b2 <= j + b; b2++) for (let a2 = i; a2 <= i + b; a2++) { const q = id(a2, b2, c2); if (g[q] === 1) g[q] = -1; } return; } if (b <= 4) { blocks.push([i, j, k, b]); return; } const m = b / 2; for (let q = 0; q < 8; q++) walk(i + (q & 1) * m, j + (q >> 1 & 1) * m, k + (q >> 2) * m, m); };
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) walk(i, j, k, B);
  const seen = new Uint8Array(g.length);
  for (const [i, j, k, b] of blocks) for (let c = k; c <= k + b; c++) for (let q = j; q <= j + b; q++) for (let a = i; a <= i + b; a++) { const p = id(a, q, c); if (!seen[p]) { seen[p] = 1; g[p] = f(lo[0] + a * h, lo[1] + q * h, lo[2] + c * h); } }
  const at = new Int32Array(g.length).fill(-1), P = [], I = [];
  for (const [i0, j0, k0, b] of blocks) for (let k = k0; k < k0 + b; k++) for (let j = j0; j < j0 + b; j++) for (let i = i0; i < i0 + b; i++) {
    let m = 0; const c = []; for (let q = 0; q < 8; q++) { const v = g[id(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))]; c.push(v); if (v < 0) m |= 1 << q; } if (m === 0 || m === 255) continue;
    let x = 0, y = 0, z = 0, n = 0; for (let q = 0; q < 8; q++) for (let e = 0; e < 3; e++) { if (q >> e & 1) continue; const r = q | 1 << e, a = c[q], d = c[r]; if (a < 0 === d < 0) continue; const t = a / (a - d); x += (q & 1) + (e === 0 ? t : 0); y += (q >> 1 & 1) + (e === 1 ? t : 0); z += (q >> 2) + (e === 2 ? t : 0); n++; }
    at[id(i, j, k)] = P.length / 3; P.push(lo[0] + (i + x / n) * h, lo[1] + (j + y / n) * h, lo[2] + (k + z / n) * h);
  }
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) I.push(a, c, b, a, d, c); else I.push(a, b, c, a, c, d); };
  for (const [i0, j0, k0, b] of blocks) for (let k = k0; k < k0 + b; k++) for (let j = j0; j < j0 + b; j++) for (let i = i0; i < i0 + b; i++) {
    const s = g[id(i, j, k)] < 0; if (j && k && s !== g[id(i + 1, j, k)] < 0) quad(at[id(i, j, k)], at[id(i, j - 1, k)], at[id(i, j - 1, k - 1)], at[id(i, j, k - 1)], s); if (i && k && s !== g[id(i, j + 1, k)] < 0) quad(at[id(i, j, k)], at[id(i, j, k - 1)], at[id(i - 1, j, k - 1)], at[id(i - 1, j, k)], s); if (i && j && s !== g[id(i, j, k + 1)] < 0) quad(at[id(i, j, k)], at[id(i - 1, j, k)], at[id(i - 1, j - 1, k)], at[id(i, j - 1, k)], s);
  }
  const V = new Float32Array(P), n = new Float32Array(P.length), e = h * .55; // normals and soft shadow from the formula itself
  const ao = new Float32Array(P.length / 3);
  for (let q = 0; q < V.length; q += 3) { const x = V[q], y = V[q + 1], z = V[q + 2], a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e); let u = a - b - c + d, v = -a - b + c + d, w = -a + b - c + d; const l = Math.hypot(u, v, w) || 1; u /= l; v /= l; w /= l; n[q] = u; n[q + 1] = v; n[q + 2] = w; let o = 0; for (let s = 1; s <= 3; s++) { const r = .045 * s; o += (r - f(x + u * r, y + v * r, z + w * r)) / r / s; } ao[q / 3] = clamp(1 - o * .42); }
  return { V, n, ao, I: new Uint32Array(I) };
}

export function cord(J, w) { // the cord leaves the tummy, passes the knees and drifts away, two strands wound together
    const nv = J.navel, k = keys(w, [[5, .030], [8, .040], [20, .042], [40, .046]]), P = [[nv[0] - .10, nv[1], 0], [nv[0] - .02, nv[1], .02], [nv[0] + .03, nv[1] + .06, .26], [nv[0] + .12, nv[1] + .03, .52], [nv[0] + .10, nv[1] - .32, .66], [nv[0] - .20, nv[1] - .66, .56], [nv[0] - .52, nv[1] - .92, .30], [nv[0] - .62, nv[1] - 1.7, .05]];
    const at = (t) => { const s = t * (P.length - 3), i = Math.min(P.length - 4, Math.floor(s)), f = s - i; return [0, 1, 2].map((c) => { const [a, b, d, e] = [P[i][c], P[i + 1][c], P[i + 2][c], P[i + 3][c]]; return .5 * (2 * b + (d - a) * f + (2 * a - 5 * b + 4 * d - e) * f * f + (3 * b - a - 3 * d + e) * f * f * f); }); };
    const V = [], n = [], ao = [], I = [], L = 150, R = 12; let up = [0, 0, 1];
    for (let q = 0; q < 2; q++) for (let i = 0; i <= L; i++) { const t = i / L, c = at(t), a = at(Math.min(1, t + .004)), b = at(Math.max(0, t - .004)); let T = a.map((x, j) => x - b[j]); let l = Math.hypot(...T); T = T.map((x) => x / l); let U = [T[1] * up[2] - T[2] * up[1], T[2] * up[0] - T[0] * up[2], T[0] * up[1] - T[1] * up[0]]; l = Math.hypot(...U) || 1; U = U.map((x) => x / l); const W = [T[1] * U[2] - T[2] * U[1], T[2] * U[0] - T[0] * U[2], T[0] * U[1] - T[1] * U[0]], w0 = t * 26 + q * Math.PI, o = [0, 1, 2].map((j) => c[j] + (U[j] * Math.cos(w0) + W[j] * Math.sin(w0)) * k * .48);
      for (let j = 0; j < R; j++) { const s = j / R * Math.PI * 2, d = [0, 1, 2].map((m) => U[m] * Math.cos(s) + W[m] * Math.sin(s)); V.push(...d.map((x, m) => o[m] + x * k * .62)); n.push(...d); ao.push(.92); if (i < L) { const A = (q * (L + 1) + i) * R + j, B = (q * (L + 1) + i) * R + (j + 1) % R; I.push(A, A + R, B, B, A + R, B + R); } } }
    return { V: new Float32Array(V), n: new Float32Array(n), ao: new Float32Array(ao), I: new Uint32Array(I) };
  }
