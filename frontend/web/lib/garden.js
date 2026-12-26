// The garden of her year, painted from numbers: six plants, each at three sizes, in an evening that is always beautiful. Nothing in it ever wilts.
// The scene is 1000 by 620; a phone shows the middle 440. A plant is a list of groups; a group may move by itself (its class) around a point.
const CREAM = '#fff0dc', GOLD = '#ffc85c', CORAL = '#ff7f6b', ROSE = '#ff5f8a', PINK = '#ffa9c0', LILAC = '#c9a6ff', VIOLET = '#8f6bff', DARK = '#123c3a', GREEN = ['#1f6b57', '#35936a', '#69c184', '#a8e08f'];
const r1 = (n) => Math.round(n * 10) / 10, fill = (d, f, o = 1) => ({ d, f, s: 'none', w: 0, o }), line = (d, s, w, o = 1) => ({ d, f: 'none', s, w, o });
const oval = (x, y, a, b = a) => `M${r1(x - a)} ${r1(y)}a${r1(a)} ${r1(b)} 0 1 0 ${r1(2 * a)} 0a${r1(a)} ${r1(b)} 0 1 0 ${r1(-2 * a)} 0z`;
const leaf = (x, y, len, deg, fat = .3) => { const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t), w = len * fat, p = (u, v) => `${r1(x + u * c - v * s)} ${r1(y + u * s + v * c)}`; return `M${p(0, 0)}Q${p(len * .45, -w)} ${p(len, 0)}Q${p(len * .45, w)} ${p(0, 0)}z`; };
const some = (i, k = 1) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); }; // the same "random" every time, so her garden never changes by itself
const group = (list, c = '', at = [0, 0], wait = 0) => ({ c, at, wait, list });
/** Two rings of petals and a lit heart. */
const flower = (x, y, r, n, out, mid, turn = 0) => [
  ...Array.from({ length: n }, (_, i) => fill(leaf(x, y, r, turn + (i * 360) / n, .46), out)),
  ...Array.from({ length: n }, (_, i) => fill(leaf(x, y, r * .66, turn + 180 / n + (i * 360) / n, .4), mid, .9)), fill(oval(x, y, r * .2), GOLD), fill(oval(x - r * .05, y - r * .06, r * .09), CREAM)];
const lotus = (x, y, r, out, mid) => [[-168, 1], [-12, 1], [-146, 1], [-34, 1], [-120, 1.02], [-60, 1.02]].map(([a, k]) => fill(leaf(x, y, r * k, a, .3), out)).concat([[-132, .84], [-48, .84], [-108, .92], [-72, .92], [-90, .96]].map(([a, k]) => fill(leaf(x, y, r * k, a, .34), mid)), [fill(oval(x, y - r * .16, r * .16, r * .1), GOLD)]);
const DRAW = {
  TREE(n) {
    const x = 628, y = 462, k = [.34, .66, 1][n - 1], trunk = [line(`M${x} ${y}C${r1(x - 14 * k)} ${r1(y - 70 * k)} ${r1(x + 12 * k)} ${r1(y - 110 * k)} ${x - 2} ${r1(y - 190 * k)}`, '#5a2f3e', 24 * k), line(`M${x} ${r1(y - 96 * k)}q${r1(34 * k)} ${r1(-26 * k)} ${r1(62 * k)} ${r1(-82 * k)}M${x} ${r1(y - 120 * k)}q${r1(-30 * k)} ${r1(-16 * k)} ${r1(-60 * k)} ${r1(-66 * k)}`, '#5a2f3e', 11 * k), line(`M${r1(x - 5 * k)} ${y - 4}C${r1(x - 18 * k)} ${r1(y - 70 * k)} ${r1(x + 6 * k)} ${r1(y - 110 * k)} ${r1(x - 7 * k)} ${r1(y - 180 * k)}`, '#9a5a5f', 4 * k, .8)];
    const blobs = [[-62, -196, 50], [62, -200, 52], [0, -236, 62], [-34, -168, 40], [38, -166, 42], [-88, -168, 32], [92, -172, 32], [-2, -190, 54], [-44, -246, 38], [46, -250, 38]];
    const crown = [fill(oval(x, y - 210 * k, 150 * k), 'url(#g-pink)', .55), ...blobs.map(([a, b, r]) => fill(oval(x + a * k, y + (b + 8) * k, r * k, r * k * .92), n > 1 ? '#a83a68' : GREEN[0])), ...blobs.map(([a, b, r]) => fill(oval(x + (a - 4) * k, y + (b - 3) * k, r * k * .86, r * k * .78), n > 1 ? '#dd5f86' : GREEN[1])), ...blobs.map(([a, b, r]) => fill(oval(x + (a - 10) * k, y + (b - 12) * k, r * k * .55, r * k * .46), n > 1 ? '#ff9db4' : GREEN[2], .85))];
    if (n > 1) for (let i = 0; i < (n === 3 ? 46 : 16); i += 1) { const [a, b, r] = blobs[i % 10], t = some(i) * 6.28, q = some(i, 2) * r * .95; crown.push(...(i % 4 ? [fill(oval(x + (a + Math.cos(t) * q) * k, y + (b + Math.sin(t) * q * .85) * k, 3.4 * k + 1), i % 3 ? '#ffd9e2' : CREAM)] : flower(x + (a + Math.cos(t) * q) * k, y + (b + Math.sin(t) * q * .85) * k, 13 * k, 5, '#fff', PINK, i * 31))); }
    const out = [group(trunk), group(crown, 'sway', [x, y - 90 * k])];
    if (n === 3) out.push(...[[-78, -140, 34], [82, -142, 40], [22, -138, 52]].map(([a, b, l], i) => group([line(`M${x + a} ${y + b}v${l}`, '#ffd9b0', 1.4, .7), fill(oval(x + a, y + b + l + 9, 30), 'url(#g-gold)', .9), fill(oval(x + a, y + b + l + 9, 8, 10.5), '#ffd977'), fill(oval(x + a, y + b + l + 9, 4, 6), '#fff7de')], 'swing', [x + a, y + b], i * .7)), ...Array.from({ length: 7 }, (_, i) => group([fill(leaf(x - 90 + i * 28, y - 120 + some(i) * 60, 9, i * 50, .5), PINK)], 'fall', [x, y], i * 1.3)));
    return out;
  },
  VINE(n) {
    const x = 374, y = 462, w = 62, h = 118, k = [.34, .7, 1][n - 1], arch = [line(`M${x - w} ${y}V${y - h}a${w} ${w + 6} 0 0 1 ${2 * w} 0V${y}`, '#e6b196', 7), line(`M${x - w + 12} ${y}V${y - h}a${w - 12} ${w - 6} 0 0 1 ${2 * w - 24} 0V${y}`, '#a8695f', 3.5), line(`M${x - w} ${y - 34}h12M${x - w} ${y - 72}h12M${x - w} ${y - 110}h12M${x + w} ${y - 34}h-12M${x + w} ${y - 72}h-12M${x + w} ${y - 110}h-12`, '#e6b196', 3)];
    const whole = 2 * h + Math.PI * w, at = (t) => { const q = t * whole; if (q < h) return [x - w, y - q]; if (q < h + Math.PI * w) { const a = (q - h) / w; return [x - w * Math.cos(a), y - h - (w + 6) * Math.sin(a)]; } return [x + w, y - h + (q - h - Math.PI * w)]; };
    const count = Math.round(64 * k), pts = Array.from({ length: count }, (_, i) => at((i / 64) * .97)), green = [line(`M${pts.map(([a, b], i) => `${r1(a + Math.sin(i * 1.3) * 6)} ${r1(b)}`).join('L')}`, DARK, 6)];
    pts.forEach(([a, b], i) => [0, 1, 2].forEach((j) => green.push(fill(leaf(a, b, 17 + some(i, j) * 11, some(i, j + 5) * 360, .42), GREEN[(i + j) % 4]))));
    const blooms = n > 1 ? pts.filter((_, i) => i % (n === 3 ? 4 : 7) === 2).flatMap(([a, b], i) => flower(a + 5 * Math.sin(i * 2), b, n === 3 ? 15 : 12, 6, [ROSE, CORAL, PINK][i % 3], i % 2 ? '#ffd3c2' : '#fff0ea', i * 25)) : [];
    const lights = n === 3 ? pts.filter((_, i) => i % 6 === 5).map(([a, b], i) => group([fill(oval(a - 6, b + 6, 15), 'url(#g-gold)', .9), fill(oval(a - 6, b + 6, 3), '#fff3c9')], 'wink', [a, b], i * .4)) : [];
    return [group([fill(oval(x, y - 70, 100), 'url(#g-gold)', n === 3 ? .45 : 0), ...arch]), group(green), group(blooms), ...lights];
  },
  POND(n) {
    const x = 498, y = 520, a = [56, 92, 132][n - 1], b = [13, 23, 34][n - 1], stones = Array.from({ length: 6 + n * 5 }, (_, i) => { const t = (i / (6 + n * 5)) * 6.283; return fill(oval(x + Math.cos(t) * (a + 5), y + Math.sin(t) * (b + 4), 8 + some(i) * 7, 5 + some(i, 2) * 3), ['#5c4f6e', '#77658a', '#443a58'][i % 3]); });
    const water = [fill(oval(x, y, a, b), 'url(#g-water)'), fill(oval(x + a * .12, y - b * .1, a * .34, b * .3), '#ffe9c4', .5)];
    const waves = group([line(`M${r1(x - a * .62)} ${r1(y + b * .3)}h${r1(a * .42)}M${r1(x + a * .02)} ${r1(y + b * .56)}h${r1(a * .44)}M${r1(x - a * .2)} ${r1(y - b * .52)}h${r1(a * .5)}`, '#fff', 2.2, .7)], 'wave', [x, y]);
    const pads = [[-.52, .06], [.52, .2], ...(n === 3 ? [[-.1, .52], [.24, -.42], [-.76, -.16]] : [])].slice(0, n === 1 ? 0 : 9).map(([u, v], i) => { const px = x + a * u, py = y + b * v; return group([fill(oval(px, py, 21, 7), GREEN[1]), fill(oval(px - 3, py - 1.4, 14, 4), GREEN[2], .8), ...(n === 3 || i === 0 ? (i % 2 && n < 3 ? [] : lotus(px + 1, py - 1, i ? 21 : 27, i % 2 ? '#e9d2ff' : '#ff9ab5', i % 2 ? '#fff' : '#ffe1e6')) : [])], 'bob', [px, py], i * .6); });
    const reeds = n === 3 ? [-1, 1].map((k, j) => group([0, 1, 2, 3].flatMap((i) => { const bx = x + k * (a + 2 + i * 7), t = 62 + some(i, j) * 34; return [line(`M${bx} ${y + 6}q${k * 3} ${-t / 2} ${k * (5 + i * 5)} ${-t}`, GREEN[i % 3], 3.4), fill(oval(bx + k * (5 + i * 5), y + 2 - t, 3.6, 11), '#c98352')]; }), 'sway', [x + k * a, y + 8], j)) : [];
    return [group([...stones, ...water]), waves, ...pads, ...reeds];
  },
  NIGHT_FLOWERS(n) {
    const all = [[354, 580, 118], [322, 588, 92], [390, 590, 88], [340, 600, 62], [372, 604, 56], [306, 598, 126], [410, 598, 112], [420, 606, 60], [300, 608, 58]].slice(0, [2, 5, 9][n - 1]), k = [.42, .75, 1][n - 1], hue = [[LILAC, '#f1e4ff'], [ROSE, '#ffd0db'], [CREAM, '#ffd9a8'], [VIOLET, '#d9c8ff'], [CORAL, '#ffe0c9']];
    return all.map(([x, y, h], i) => {
      const t = y - h * k, q = x + (i % 2 ? 11 : -9), [out, mid] = hue[i % 5], r = [0, 21, 29][n - 1] * (h > 80 ? 1 : .8), stem = [line(`M${x} ${y}Q${x} ${r1(y - h * k * .5)} ${q} ${r1(t)}`, GREEN[0], 4.5), fill(leaf(x, y - h * k * .22, 40 * k + 6, -38, .26), GREEN[1]), fill(leaf(x, y - h * k * .36, 36 * k + 6, 214, .26), GREEN[2])];
      return group(n === 1 ? [...stem, fill(leaf(q, t + 5, 22, -90, .36), out), fill(leaf(q, t + 5, 16, -90, .2), mid)] : [...stem, fill(oval(q, t, r * 1.9), 'url(#g-lilac)', .7), ...flower(q, t, r, i % 2 ? 7 : 8, out, mid, i * 17)], 'sway', [x, y], i * .5);
    });
  },
  HERBS(n) {
    const all = [[628, 580], [668, 586], [594, 592], [696, 594], [646, 602], [612, 608], [680, 610]].slice(0, [2, 4, 7][n - 1]), k = [.5, .78, 1][n - 1];
    return all.map(([x, y], i) => group([-30, -17, -5, 8, 20, 33].flatMap((a, j) => {
      const len = (74 + some(i, j) * 30) * k, t = ((a - 90) * Math.PI) / 180, ex = x + Math.cos(t) * len, ey = y + Math.sin(t) * len, col = i % 3 === 1 ? ['#ffb1d0', '#ff7fae'] : [LILAC, VIOLET];
      return [line(`M${x} ${y}Q${r1(x + (ex - x) * .3)} ${r1(y - len * .6)} ${r1(ex)} ${r1(ey)}`, GREEN[(i + j) % 3], 3.2), ...(n === 1 ? [fill(leaf(ex, ey, 13, a - 90, .5), GREEN[3])] : [0, 1, 2, 3, 4, 5].flatMap((m) => { const px = ex - Math.cos(t) * m * 6.4 * k, py = ey - Math.sin(t) * m * 6.4 * k, s = (2.6 + m * .55) * k + .6; return [fill(oval(px - s * .8, py, s), col[1]), fill(oval(px + s * .8, py, s), col[0])]; }))];
    }).concat([-70, -48, 50, 72].map((a, j) => fill(leaf(x, y, (34 + j * 3) * k, a - 90, .22), GREEN[j % 3]))), 'sway', [x, y], i * .4));
  },
  BUTTERFLIES(n) {
    return [[462, 372, 1.15, -12, 0], [552, 328, 1, 16, 1], [420, 262, .8, 22, 2], [520, 424, .85, -18, 3], [574, 258, .7, 12, 4], [470, 300, .65, -8, 5], [400, 402, .6, 20, 1]].slice(0, [1, 4, 7][n - 1]).map(([x, y, k, a, h], i) => {
      const [up, low] = [[CORAL, GOLD], ['#7fd6e8', '#d9f7ff'], [ROSE, PINK], [GOLD, CREAM], [LILAC, '#fff'], [CORAL, PINK]][h];
      const wing = (m) => [fill(leaf(x, y, 40 * k, m > 0 ? a - 42 : a - 138, .56), up), fill(leaf(x, y, 27 * k, m > 0 ? a - 42 : a - 138, .4), low, .85), fill(leaf(x, y, 28 * k, m > 0 ? a + 36 : a + 144, .58), up), fill(leaf(x, y, 17 * k, m > 0 ? a + 36 : a + 144, .42), low, .9)];
      return { ...group([fill(oval(x, y, 34 * k), 'url(#g-gold)', .5), ...wing(1), ...wing(-1), line(`M${x} ${r1(y - 12 * k)}V${r1(y + 14 * k)}`, '#3d0c1c', 4 * k), line(`M${x} ${r1(y - 12 * k)}q${-4 * k} ${-9 * k} ${-9 * k} ${-11 * k}M${x} ${r1(y - 12 * k)}q${4 * k} ${-9 * k} ${9 * k} ${-11 * k}`, '#3d0c1c', 1.4)], 'flit', [x, y], i * .8), flap: true };
    });
  },
};
export const FOOT = { TREE: [628, 462], VINE: [374, 462], POND: [498, 524], NIGHT_FLOWERS: [336, 606], HERBS: [660, 612], BUTTERFLIES: [490, 350] };
/** From the back of the scene to the front. */
const BACK = ['TREE', 'VINE', 'POND', 'NIGHT_FLOWERS', 'HERBS', 'BUTTERFLIES'], SIZE = { SEED: 1, SPROUT: 2, BLOOM: 3 };
/** The order in which they grow as she turns the pages. */
export const GROWS = ['NIGHT_FLOWERS', 'HERBS', 'POND', 'VINE', 'TREE', 'BUTTERFLIES'];
/** Light that is mixed once and used all over. */
export const LIGHT = [['g-gold', [['0', '#ffe08a', .95], ['.35', '#ffbf5e', .4], ['1', '#ffbf5e', 0]]], ['g-pink', [['0', '#ff8fb0', .8], ['1', '#ff8fb0', 0]]], ['g-lilac', [['0', '#cdb0ff', .8], ['1', '#cdb0ff', 0]]], ['g-moon', [['0', '#fff3d6', .85], ['.3', '#ffd9b0', .35], ['1', '#ffb9a0', 0]]], ['g-water', [['0', '#ffb7a0', 1], ['.45', '#9a6cc4', 1], ['1', '#3a3278', 1]]]];
export const STARS = Array.from({ length: 120 }, (_, i) => group([fill(oval(some(i) * 1000, some(i, 2) * 620 - 340, i % 6 ? 1.1 : 2.3), CREAM, r1(.4 + some(i, 3) * .55))], i % 6 ? '' : 'wink', [0, 0], i * .3));
const MX = 506, MY = 326;
export const MOON = [fill(oval(MX, MY, 135), 'url(#g-moon)'), fill(oval(MX, MY, 54), '#fff1d3'), fill(oval(MX - 17, MY - 14, 12, 10), '#f3d9b4', .6), fill(oval(MX + 17, MY + 6, 15, 12), '#f3d9b4', .5), fill(oval(MX + 8, MY - 28, 7), '#f3d9b4', .5)];
const pines = (y, h, colour, from) => fill(Array.from({ length: 27 }, (_, i) => { const x = i * 39 + from, t = h * (.6 + some(i, from) * .6); return `M${r1(x - 15)} ${y}L${x} ${r1(y - t)}L${r1(x + 15)} ${y}z`; }).join(''), colour);
const tufts = Array.from({ length: 74 }, (_, i) => { const x = some(i, 4) * 1000, y = 470 + some(i, 5) * 150, h = 10 + (y - 460) * .13; return line(`M${r1(x)} ${r1(y)}q-1 ${r1(-h * .6)} -6 ${r1(-h)}M${r1(x)} ${r1(y)}q1 ${r1(-h * .7)} 1 ${r1(-h * 1.2)}M${r1(x)} ${r1(y)}q2 ${r1(-h * .5)} 7 ${r1(-h * .9)}`, GREEN[i % 3], 2.2, .75); });
const daisies = Array.from({ length: 40 }, (_, i) => { const x = some(i, 7) * 1000, y = 478 + some(i, 8) * 136; return fill(oval(x, y, 1.8 + (y - 470) * .014), [CREAM, PINK, GOLD, LILAC][i % 4], .85); });
export const LAND = [
  fill('M0 366Q140 286 300 350T620 322T1000 356V620H0z', '#8a3f6b'), pines(384, 54, '#5a2f5e', 0), fill('M0 392Q220 344 430 386T800 372T1000 392V620H0z', '#46305a'), pines(424, 44, '#2f2c4e', 14),
  fill('M0 430Q230 398 480 424T1000 424V620H0z', '#1d4a4c'), fill('M0 470Q250 436 520 462T1000 456V620H0z', '#1b5a50'), fill('M470 620C420 580 560 560 512 520S456 470 492 446L506 446C486 472 566 492 566 526S500 580 590 620z', '#e8a982', .32), fill('M0 546Q240 514 520 548T1000 536V620H0z', '#164a45', .8), ...tufts, ...daisies];
/** Fireflies: one for each week or so she showed up, so the air fills as the year does. */
export const fliesOf = (days) => Array.from({ length: Math.min(34, Math.ceil(days / 7)) }, (_, i) => { const x = 290 + some(i, 11) * 420, y = 300 + some(i, 12) * 290; return group([fill(oval(x, y, 11), 'url(#g-gold)', .9), fill(oval(x, y, 2.2), '#fff6cf')], 'fly', [x, y], i * .37); });
export const plantsOf = (garden) => BACK.flatMap((key) => { const g = garden.find((x) => x.plant === key); return g && SIZE[g.stage] ? [{ key, art: DRAW[key](SIZE[g.stage]) }] : []; });

const path = (p) => `<path d="${p.d}" fill="${p.f}" stroke="${p.s}" stroke-width="${r1(p.w)}" opacity="${p.o}"/>`, paths = (groups) => groups.flatMap((g) => g.list).map(path).join('');
/** The picture she may show: the garden alone, holding still. The words are written over it by whoever draws it. */
export const sceneSvg = (garden, days, wide, tall) => `<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${tall}" viewBox="0 0 1000 620" preserveAspectRatio="xMidYMax slice" stroke-linecap="round" stroke-linejoin="round"><defs>${LIGHT.map(([id, stops]) => `<radialGradient id="${id}">${stops.map(([at, colour, o]) => `<stop offset="${at}" stop-color="${colour}" stop-opacity="${o}"/>`).join('')}</radialGradient>`).join('')}</defs>${paths(STARS)}${MOON.map(path).join('')}${LAND.map(path).join('')}${plantsOf(garden).map((g) => paths(g.art)).join('')}${paths(fliesOf(days))}</svg>`;
