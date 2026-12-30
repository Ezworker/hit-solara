// Palms, pines and street trees. They use the foliage material, which sways them in the wind.
const wobble = (n) => { const s = Math.sin(n * 91.7) * 43758.5453; return s - Math.floor(s); };

// A leafy skirt or ball: rings of points around an axis. rings: [[radius, y], ...]. rough: how ragged the edge is.
function crown(w, x, z, rings, sides, rough, color, seed) {
  const rows = rings.map(([r, y], i) => Array.from({ length: sides + 1 }, (_, k) => {
    const at = k % sides;
    const a = (at / sides) * Math.PI * 2 + seed;
    const jag = r > 0.1 ? 1 + (at % 2 ? rough : -rough) * (i === 0 ? 0.3 : 1) + (wobble(seed + at * 3.1 + i * 7.7) - 0.5) * rough : 1;
    return [x + Math.cos(a) * r * jag, y - (at % 2 ? rough * r * 0.35 : 0), z + Math.sin(a) * r * jag];
  }));
  const middle = [x, rings.reduce((s, [, y]) => s + y, 0) / rings.length, z];
  w.sheet(rows, () => color, middle, (i, k) => [(k / sides) * Math.max(1, Math.round(rings[1][0] * 2.4)), i * 0.62 + seed]);
}

function palm(w) {
  // The trunk leans out and straightens up again.
  const spine = Array.from({ length: 5 }, (_, i) => { const t = i / 4; return [Math.sin(t * 1.9) * 0.42 - 0.3 * t, -0.3 + t * 7.2, Math.sin(t * 2.6) * 0.16]; });
  w.pipe(spine.flatMap((p, i) => [[...p, 0.27 - i * 0.032], [p[0], p[1] + 0.05, p[2], 0.235 - i * 0.027]]), (i) => (i % 4 < 2 ? '#8c7150' : '#7d6446'), { sides: 6, skin: 'bark', cap: false });
  const [x, y, z] = spine[4];
  w.tube([x, y - 0.35, z], [x, y + 0.28, z], 0.27, 0.12, '#6d7a3c', { sides: 7 });
  for (let k = 0; k < 3; k++) { const a = k * 2.1; w.box(x + Math.sin(a) * 0.24, y - 0.42, z + Math.cos(a) * 0.24, 0.22, 0.24, 0.22, '#6b4a2a', { bevel: 0.07 }); }
  const fronds = 9;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + (f % 2) * 0.2;
    const [s, c] = [Math.sin(a), Math.cos(a)];
    const [length, lift] = [2.9 + wobble(f) * 0.7, f % 3 === 0 ? 1.25 : f % 3 === 1 ? 0.8 : 0.35];
    const rows = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const out = length * (t - 0.12 * t * t);
      const rise = lift * Math.sin(t * 2.2) * 1.1 - 2.1 * t * t;
      const wide = (0.12 + Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI) * 0.42) * (i % 2 ? 1.16 : 0.8) * (i === 6 ? 0.1 : 1);
      const droop = 0.14 + wide * 0.62;
      rows.push([-1, 0, 1].map((e) => [x + s * out + c * e * wide, y + 0.12 + rise - Math.abs(e) * droop, z + c * out - s * e * wide]));
    }
    const color = f % 3 === 0 ? '#5a9348' : f % 3 === 1 ? '#4a8340' : '#3f7539';
    const uv = (i, j) => [j * 0.3 + f * 0.37, i * 0.24];
    w.sheet(rows, () => color, [x, y - 60, z], uv);
    w.sheet(rows, () => '#35632f', [x, y + 60, z], uv);
  }
}

function pine(w) {
  w.tube([0, -0.3, 0], [0.06, 3.2, 0.03], 0.3, 0.2, '#5e4632', { sides: 7, caps: false, skin: 'bark' });
  w.tube([0.06, 3.2, 0.03], [0, 7, 0], 0.2, 0.06, '#5e4632', { sides: 5, caps: false, skin: 'bark' });
  w.wear('leaf');
  const layers = [[1.75, 1.95, 1.5, '#2c4a29'], [1.6, 2.95, 1.45, '#315230'], [1.32, 3.95, 1.4, '#365a31'], [1, 4.95, 1.35, '#3b6336'], [0.66, 5.9, 1.5, '#44703b']];
  layers.forEach(([r, y, h, color], i) => crown(w, 0, 0, [[0.05, y + h], [r * 0.62, y + h * 0.42], [r, y], [r * 0.3, y + 0.2]], 10, 0.17, color, i * 1.3));
  w.wear(null);
}

function tree(w) {
  w.tube([0, -0.3, 0], [0.08, 2.2, 0], 0.26, 0.17, '#5e4632', { sides: 7, caps: false, skin: 'bark' });
  for (const [x, y, z] of [[0.9, 3.4, 0.3], [-0.8, 3.5, 0.5], [0.1, 3.7, -0.9]]) w.tube([0.08, 2, 0], [x, y, z], 0.12, 0.05, '#5e4632', { sides: 5, caps: false, skin: 'bark' });
  w.wear('leaf');
  const lumps = [[0, 3.9, 0, 1.55, '#4f7038'], [1, 3.3, 0.4, 1.05, '#466633'], [-0.95, 3.45, 0.55, 1.1, '#567a3d'], [0.15, 3.35, -1.05, 1.1, '#4a6b36']];
  lumps.forEach(([x, y, z, r, color], i) => crown(w, x, z, [[0.02, y + r * 0.95], [r * 0.72, y + r * 0.62], [r, y], [r * 0.72, y - r * 0.55], [0.02, y - r * 0.7]], 9, 0.09, color, i * 2.1));
  w.wear(null);
}

export const PLANTS = { palm, pine, tree };
