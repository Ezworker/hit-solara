// People: the articulated heroes and story characters, and the body parts the crowd is drawn from.
// Everyone faces +Z. A hero's joints are named nodes, which PlayerController and Figure pose.
import * as THREE from 'three';
import { part, pivot } from './GeometryWriter.js';

const TURN = Math.PI * 2;
const mirrored = (step) => { for (const side of [1, -1]) step(side); };

// A smooth, slightly squared body section by section. rings: [[y, half width, half depth, z shift], ...] going up.
// Column 0 is the front middle. color: a hex, or (row, column) => hex or null to leave a patch out.
function shape(w, rings, color, { sides = 14, square = 0.82, y = 0, cloth = false } = {}) {
  const round = (v) => Math.sign(v) * Math.abs(v) ** square;
  const rows = rings.map(([h, hw, hd, shift = 0]) => Array.from({ length: sides + 1 }, (_, k) => {
    const a = (k / sides) * TURN;
    return [round(Math.sin(a)) * hw, y + h, round(Math.cos(a)) * hd + shift];
  }));
  if (cloth) w.wear('cloth');
  const middle = [0, y + (rings[0][0] + rings[rings.length - 1][0]) / 2, 0];
  w.sheet(rows, typeof color === 'function' ? (i, k) => color(i, k, sides) : () => color, middle, cloth ? (i, k) => [(k / sides) * 3, rings[i][0] * 2] : null);
  w.wear(null);
}
const front = (k, sides, n) => k < n || k >= sides - n;

// Neck, face and hair. y: where the neck starts. style: how the hair is worn. hat: colour of a cap.
function head(w, { y = 0, skin, hair, style = 'short', hat = null, brow = hair, sides = 14, eyes = '#2a211c', full = true }) {
  w.pipe([[0, y - 0.03, -0.005, 0.062], [0, y + 0.1, 0.005, 0.056]], skin, { sides: 8, cap: false });
  shape(w, [[0.058, 0.03, 0.04, 0.03], [0.07, 0.062, 0.07, 0.022], [0.115, 0.088, 0.1, 0.01], [0.17, 0.098, 0.112, 0.005], [0.225, 0.097, 0.112, 0], [0.275, 0.082, 0.094, -0.004], [0.305, 0.02, 0.03, -0.005]], skin, { sides, square: 0.86, y });
  w.box(0, y + 0.15, 0.118, 0.028, 0.045, 0.026, skin, { taper: 0.6, bevel: 0.008 }); // Nose.
  mirrored((side) => {
    if (full) {
      w.box(side * 0.099, y + 0.145, -0.004, 0.018, 0.05, 0.036, skin, { bevel: 0.008 });
      w.box(side * 0.041, y + 0.183, 0.107, 0.036, 0.02, 0.012, '#f3efe8', { bevel: 0.004 });
    }
    w.box(side * 0.041, y + 0.181, full ? 0.112 : 0.108, full ? 0.017 : 0.03, 0.022, 0.012, eyes, { bevel: 0.003 });
    w.box(side * 0.042, y + 0.212, 0.107, 0.05, 0.012, 0.014, brow, { bevel: 0.003 });
  });
  if (full) w.box(0, y + 0.108, 0.108, 0.05, 0.009, 0.01, '#8a4a40', { bevel: 0 });

  if (hat) {
    shape(w, [[0.235, 0.11, 0.125, -0.004], [0.285, 0.108, 0.122, -0.006], [0.325, 0.07, 0.085, -0.01], [0.335, 0.01, 0.01, -0.01]], hat, { sides, y });
    w.box(0, y + 0.232, 0.155, 0.17, 0.016, 0.12, hat, { slope: -0.012, bevel: 0.006, bottom: true });
    shape(w, [[0.13, 0.099, 0.06, -0.06], [0.24, 0.106, 0.075, -0.05]], (i, k, n) => (front(k, n, 4) ? null : hair), { sides, y });
    return;
  }
  if (style === 'bald') return;
  const puff = { buzz: 0.004, slick: 0.012, short: 0.018, wave: 0.024 }[style] ?? 0.018;
  // Hairline high over the forehead, low at the back.
  const rows = [[0.105, 0.09, 0.1, -0.012], [0.2, 0.1, 0.112, -0.006], [0.248, 0.099, 0.112, -0.004], [0.285, 0.086, 0.098, -0.006], [0.312, 0.05, 0.06, -0.01], [0.32, 0.005, 0.005, -0.01]];
  shape(w, rows.map(([h, hw, hd, z]) => [h + (h > 0.25 ? puff : 0), hw + puff, hd + puff, z]), (i, k, n) => (i === 0 && front(k, n, 5) ? null : i === 1 && front(k, n, 3) ? null : hair), { sides, y });
  if (style === 'short' || style === 'wave') {
    w.box(0.022, y + 0.265, 0.086, 0.13, 0.055, 0.06, hair, { taper: 0.8, bevel: 0.02, yaw: 0.12 }); // Quiff.
    w.box(-0.05, y + 0.272, 0.07, 0.07, 0.05, 0.07, hair, { taper: 0.7, bevel: 0.02, yaw: -0.3 });
  } else if (style === 'slick') w.box(0, y + 0.1, -0.106, 0.16, 0.12, 0.05, hair, { taper: 1.15, bevel: 0.02 });
  else if (style === 'pony') {
    w.tube([0, y + 0.26, -0.1], [0, y + 0.27, -0.165], 0.035, 0.03, '#17181a', { sides: 7 });
    w.pipe([[0, y + 0.31, -0.15, 0.022], [0, y + 0.27, -0.19, 0.045], [0, y + 0.18, -0.222, 0.05], [0, y + 0.04, -0.225, 0.042], [0, y - 0.07, -0.21, 0.014]], hair, { sides: 7 });
    mirrored((side) => w.box(side * 0.09, y + 0.14, 0.055, 0.018, 0.12, 0.03, hair, { bevel: 0.007 })); // Loose strands.
  }
}

const beard = (w, y, color, long = 0) => shape(w, [[0.045 - long, 0.03, 0.045, 0.034], [0.066, 0.068, 0.077, 0.024], [0.118, 0.092, 0.105, 0.012]], (i, k, n) => (front(k, n, 5) ? color : null), { y });
const shades = (w, y, color = '#14161a') => {
  mirrored((side) => {
    w.box(side * 0.043, y + 0.165, 0.112, 0.062, 0.042, 0.018, color, { bevel: 0.01 });
    w.box(side * 0.1, y + 0.188, 0.05, 0.008, 0.012, 0.13, color, { bevel: 0 });
  });
  w.box(0, y + 0.19, 0.115, 0.03, 0.01, 0.012, color, { bevel: 0 });
};

// Trunk of the body. open: how many columns of the front show the shirt.
function trunk(w, { jacket, shirt, pants, width = 1, belly = 0, open = 1, belt = '#1b1d20', buckle = '#c9ced3', collar = jacket, sides = 14 }) {
  shape(w, [[-0.05, 0.15 * width, 0.1], [0.04, 0.178 * width, 0.115 + belly * 0.4], [0.13, 0.172 * width, 0.112 + belly * 0.7]], pants, { sides, cloth: true });
  shape(w, [[0.098, 0.18 * width, 0.12 + belly * 0.7], [0.145, 0.18 * width, 0.12 + belly * 0.8]], belt, { sides });
  w.box(0, 0.1, 0.122 + belly * 0.8, 0.05, 0.042, 0.012, buckle, { bevel: 0.006 });
  const rings = [[0.09, 0.19 * width, 0.127 + belly * 0.7], [0.13, 0.187 * width, 0.126 + belly], [0.26, 0.196 * width, 0.128 + belly], [0.42, 0.226 * width, 0.139 + belly * 0.3], [0.5, 0.228 * width, 0.13], [0.555, 0.19 * width, 0.108], [0.6, 0.085, 0.078]];
  shape(w, rings, (i, k, n) => (open && front(k, n, open) && i < 6 ? shirt : jacket), { sides, cloth: true });
  mirrored((side) => {
    w.box(side * 0.06, 0.55, 0.055, 0.06, 0.085, 0.05, collar, { yaw: side * 0.5, taper: 0.7, bevel: 0.012 }); // Collar.
    if (open) w.box(side * 0.095 * open ** 0.8, 0.34, 0.132 + belly * 0.4, 0.045, 0.2, 0.016, collar, { yaw: side * 0.35, taper: 0.7, bevel: 0.006 }); // Lapel.
  });
  w.box(0, 0.56, -0.07, 0.15, 0.07, 0.05, collar, { bevel: 0.015 });
}

// look: colours, plus width scale, sleeves and extra(w) details in the torso's space. Hats and glasses use HEAD.
const HEAD = 0.585;
function hero(m, { jacket, shirt, pants, shoes, skin, hair, width = 1, cuff = jacket, gloves = skin, bare = false, extra, ...look }) {
  const limb = (name, joint, x, y, upper, build, lower) => pivot(name, x, y, 0, part(m, `${name}_mesh`, build), pivot(joint, 0, -upper, 0, part(m, `${joint}_mesh`, lower)));
  const sleeve = bare ? skin : jacket;
  const arm = (side) => limb(side > 0 ? 'arm_L' : 'arm_R', side > 0 ? 'forearm_L' : 'forearm_R', side * 0.264 * width, 0.53, 0.28, (w) => {
    const s = side;
    w.pipe([[s * -0.05, 0.062, 0, 0.012], [s * -0.034, 0.05, 0, 0.05], [s * -0.012, 0.01, 0, 0.068], [0, -0.06, 0, 0.069], [0, -0.17, 0, 0.063]], jacket, { skin: 'cloth', cap: false });
    w.pipe([[0, -0.15, 0, bare ? 0.052 : 0.067], [0, -0.24, 0, bare ? 0.049 : 0.06], [0, -0.3, 0, bare ? 0.046 : 0.057]], sleeve, { skin: bare ? null : 'cloth' });
  }, (w) => {
    const [a, b, c] = bare ? [0.044, 0.046, 0.034] : [0.055, 0.057, 0.047];
    w.pipe([[0, 0.05, 0, a * 0.6], [0, 0.028, 0, a], [0, -0.09, 0, b], [0, -0.235, 0, c]], sleeve, { skin: bare ? null : 'cloth' });
    if (!bare) w.pipe([[0, -0.218, 0, 0.05], [0, -0.252, 0, 0.049]], cuff);
    w.pipe([[0, -0.23, 0, 0.032], [0, -0.275, 0, 0.034]], gloves, { sides: 7 });
    w.box(0, -0.345, 0.004, 0.05, 0.085, 0.086, gloves, { bevel: 0.016, bottom: true }); // Hand, fingers, thumb.
    w.box(0, -0.385, 0.012, 0.044, 0.05, 0.07, gloves, { bevel: 0.014, bottom: true });
    w.box(side * -0.03, -0.335, 0.04, 0.026, 0.06, 0.028, gloves, { bevel: 0.009, bottom: true });
  });
  const leg = (side) => limb(side > 0 ? 'leg_L' : 'leg_R', side > 0 ? 'shin_L' : 'shin_R', side * 0.092 * width, 0.02, 0.42, (w) => {
    w.pipe([[side * -0.004, 0.06, 0, 0.07], [side * 0.004, 0, 0, 0.096], [0, -0.2, 0.004, 0.085], [0, -0.38, 0, 0.073], [0, -0.45, 0, 0.066]], pants, { sides: 10, skin: 'cloth' });
  }, (w) => {
    w.pipe([[0, 0.055, 0, 0.048], [0, 0.02, 0.002, 0.072], [0, -0.12, -0.006, 0.072], [0, -0.3, -0.002, 0.063], [0, -0.415, 0, 0.066]], pants, { sides: 10, skin: 'cloth' });
    w.pipe([[0, -0.36, 0, 0.05], [0, -0.45, 0.004, 0.056]], shoes, { cap: false });
    w.box(0, -0.475, 0.045, 0.105, 0.085, 0.27, shoes, { taper: 0.82, taperZ: 0.84, bevel: 0.022 });
    w.box(0, -0.5, 0.045, 0.112, 0.032, 0.285, '#1a1a1b', { bevel: 0.008, bottom: true });
  });
  const torso = part(m, 'torso_mesh', (w) => {
    trunk(w, { jacket, shirt, pants, width, ...look });
    head(w, { y: HEAD, skin, hair, ...look });
    extra?.(w);
  });
  const root = new THREE.Group();
  root.add(pivot('hips', 0, 0.9, 0, pivot('torso', 0, 0, 0, torso, arm(1), arm(-1)), leg(1), leg(-1)));
  return root;
}

// --- Details several people share -------------------------------------------------

const holster = (w, x, y = -0.12) => {
  w.box(x, y, 0.01, 0.05, 0.16, 0.085, '#111214', { bevel: 0.012 });
  w.box(x, y + 0.13, 0.0, 0.032, 0.07, 0.05, '#2b2e33', { bevel: 0.008 });
};
const badge = (w, x, y, z, color = '#e2b23c') => {
  w.box(x, y, z, 0.05, 0.062, 0.012, color, { taper: 0.75, bevel: 0.008, bottom: true });
  w.box(x, y + 0.02, z + 0.006, 0.02, 0.02, 0.01, '#23407a', { bevel: 0 });
};
// Plate carrier with pouches.
const vest = (w, color, pouch, width = 1) => {
  shape(w, [[0.16, 0.202 * width, 0.15], [0.3, 0.212 * width, 0.158], [0.44, 0.214 * width, 0.16], [0.5, 0.19 * width, 0.14]], color, { square: 0.62 });
  for (const x of [-0.105, 0, 0.105]) w.box(x * width, 0.17, 0.168, 0.085, 0.12, 0.045, pouch, { bevel: 0.012 });
  mirrored((side) => w.box(side * 0.11 * width, 0.49, 0, 0.06, 0.09, 0.2, color, { bevel: 0.02 })); // Shoulder straps.
};
const cap = (color) => ({ hat: color });

const HEROES = {
  mathew: { // Denim jacket over a grey hoodie, dark jeans, brown boots.
    jacket: '#4a6f9c', shirt: '#9a9ea3', pants: '#3a3d42', shoes: '#5a4030', skin: '#c9966f', hair: '#4a3323', style: 'short', collar: '#5d83b0', cuff: '#5d83b0',
    extra(w) {
      shape(w, [[0.5, 0.13, 0.09, -0.07], [0.58, 0.12, 0.08, -0.085], [0.64, 0.07, 0.05, -0.1]], (i, k, n) => (front(k, n, 4) ? null : '#8a8f95')); // Hood hanging down the back.
      beard(w, HEAD - 0.002, '#8f6a4e');
      mirrored((side) => {
        w.box(side * 0.12, 0.33, 0.136, 0.085, 0.085, 0.012, '#436592', { bevel: 0.005 }); // Chest pockets.
        w.box(side * 0.12, 0.4, 0.14, 0.09, 0.03, 0.014, '#5d83b0', { bevel: 0.005 });
        w.box(side * 0.03, 0.42, 0.137, 0.008, 0.11, 0.008, '#e9ebed', { bevel: 0 }); // Drawstrings.
      });
    },
  },
  ellie: { // Olive field jacket, black top, high ponytail, small backpack.
    jacket: '#5b6742', shirt: '#1c1d20', pants: '#2b2e33', shoes: '#1f2124', skin: '#dcae8a', hair: '#4a3020', style: 'pony', width: 0.88, collar: '#6b784f', gloves: '#1f2124', eyes: '#3c5a3a',
    extra(w) {
      w.box(0, 0.16, -0.175, 0.25, 0.32, 0.11, '#444d33', { bevel: 0.035 });
      w.box(0, 0.2, -0.24, 0.18, 0.15, 0.05, '#39412b', { bevel: 0.02 });
      mirrored((side) => {
        w.box(side * 0.1, 0.24, 0.13, 0.034, 0.3, 0.02, '#17181a', { bevel: 0.006 }); // Straps.
        w.box(side * 0.15, 0.14, 0.12, 0.08, 0.09, 0.02, '#4d5838', { bevel: 0.008 });
      });
      w.box(0, 0.47, 0.112, 0.012, 0.05, 0.01, '#d8b04a', { bevel: 0.003 }); // Pendant.
      holster(w, -0.18);
    },
  },
  ray: { // Navy flannel, khaki work trousers, grey hair and beard.
    jacket: '#26385c', shirt: '#b49a72', pants: '#a58a5e', shoes: '#4a3424', skin: '#cf9f80', hair: '#a7a9ab', style: 'slick', width: 1.1, belly: 0.012, collar: '#3f5887', cuff: '#3f5887', belt: '#4a3424', buckle: '#d8b04a',
    extra(w) {
      beard(w, HEAD, '#a7a9ab', 0.012);
      for (const y of [0.2, 0.32, 0.44]) shape(w, [[y, 0.21 + (y - 0.2) * 0.14, 0.142], [y + 0.026, 0.213 + (y - 0.2) * 0.14, 0.144]], (i, k, n) => (front(k, n, 1) ? null : '#3f5887')); // Plaid.
      mirrored((side) => w.box(side * 0.15, 0.12, 0.13, 0.018, 0.42, 0.01, '#3f5887', { bevel: 0 }));
      w.box(0.13, 0.36, 0.146, 0.08, 0.09, 0.014, '#2d426b', { bevel: 0.006 });
      w.box(0.15, 0.42, 0.156, 0.012, 0.06, 0.012, '#d8d3c4', { bevel: 0.003 }); // Pencil.
    },
  },
  halvorsen: { // Casino mogul: navy blazer, open white shirt, cream trousers, aviators, slicked-back hair.
    jacket: '#1f2f52', shirt: '#f5f1e8', pants: '#e6dcc2', shoes: '#6b4630', skin: '#d8a27c', hair: '#c9b88e', style: 'slick', width: 1.02, collar: '#2a3d68', cuff: '#f5f1e8', belt: '#6b4630', buckle: '#d8b04a',
    extra(w) {
      shades(w, HEAD);
      mirrored((side) => w.box(side * 0.05, 0.52, 0.1, 0.055, 0.07, 0.03, '#f5f1e8', { yaw: side * 0.5, taper: 0.5, bevel: 0.008 })); // Open shirt collar.
      w.box(0.15, 0.4, 0.143, 0.06, 0.028, 0.014, '#d8b04a', { bevel: 0.005 }); // Pocket square.
      for (const y of [0.19, 0.27]) mirrored((side) => w.box(side * 0.075, y, 0.142, 0.018, 0.018, 0.01, '#d8b04a', { bevel: 0.004 }));
      w.box(0, 0.06, -0.02, 0.4, 0.09, 0.24, '#1f2f52', { taper: 0.96, bevel: 0.03, bottom: true }); // Skirt of the blazer.
    },
  },
  hale: { // Federal task force: black jacket, vest, gold badge, buzzed hair, thigh holster.
    jacket: '#1a1d22', shirt: '#2b3036', pants: '#1c1f24', shoes: '#111214', skin: '#b98766', hair: '#4b4a48', style: 'buzz', width: 1.1, open: 0, collar: '#2b3036', gloves: '#111214',
    extra(w) {
      vest(w, '#2a2f36', '#20242a', 1.08);
      badge(w, 0.13, 0.37, 0.176);
      w.box(-0.08, 0.42, 0.17, 0.17, 0.045, 0.012, '#e9ebed', { bevel: 0.004 }); // TASK FORCE strip.
      w.box(0, 0.4, -0.172, 0.3, 0.07, 0.012, '#e9ebed', { bevel: 0.004 });
      holster(w, -0.21, -0.14);
      w.box(0.108, HEAD + 0.145, 0.0, 0.018, 0.05, 0.04, '#0f1113', { bevel: 0.006 }); // Earpiece.
      w.tube([0.105, HEAD + 0.14, -0.03], [0.07, HEAD - 0.04, -0.06], 0.006, 0.006, '#0f1113', { sides: 4, caps: false });
      w.box(0.066, HEAD + 0.1, 0.1, 0.008, 0.075, 0.012, '#8a5a44', { bevel: 0, yaw: 0.4 }); // Scar.
    },
  },
  viktor: { // Runs the coast's drug money: long plum coat, gold chain, shaved head, dark beard.
    jacket: '#43203f', shirt: '#121216', pants: '#1d1e24', shoes: '#111214', skin: '#d3a183', hair: '#8d6a55', style: 'bald', brow: '#2a211d', width: 1.14, collar: '#5a2c55', buckle: '#d8b04a',
    extra(w) {
      beard(w, HEAD, '#2a211d', 0.02);
      shape(w, [[-0.42, 0.25, 0.17, -0.02], [-0.1, 0.225, 0.155, -0.01], [0.14, 0.215, 0.145]], (i, k, n) => (front(k, n, 2) ? null : '#43203f'), { cloth: true }); // Coat tails.
      shape(w, [[0.5, 0.115, 0.1, 0.03], [0.515, 0.118, 0.103, 0.03]], '#d8b04a'); // Chain.
      w.box(0, 0.44, 0.146, 0.045, 0.05, 0.014, '#d8b04a', { bevel: 0.01 });
      shape(w, [[0.56, 0.15, 0.11, -0.02], [0.63, 0.135, 0.105, -0.03]], (i, k, n) => (front(k, n, 3) ? null : '#5a2c55')); // High collar.
    },
  },
  lou: { // Big Lou: red cap, heavy work shirt, grease-stained apron.
    jacket: '#7a3b2a', shirt: '#d9d2c2', pants: '#39424d', shoes: '#3b2c22', skin: '#cf9a72', hair: '#2b2b2b', ...cap('#a5312a'), width: 1.2, belly: 0.07, collar: '#8f4a36', bare: true,
    extra(w) {
      w.box(0, HEAD + 0.105, 0.112, 0.11, 0.032, 0.03, '#2b2b2b', { taper: 0.8, bevel: 0.01 }); // Moustache.
      shape(w, [[-0.28, 0.2, 0.2], [0.1, 0.215, 0.2], [0.26, 0.2, 0.205], [0.42, 0.12, 0.16]], (i, k, n) => (front(k, n, 3) ? '#4a4f55' : null), { cloth: true });
      w.box(0.05, 0.12, 0.202, 0.15, 0.1, 0.012, '#3f444a', { bevel: 0.005 });
      w.box(-0.06, 0.24, 0.2, 0.07, 0.05, 0.01, '#23262b', { bevel: 0.004 }); // Grease.
      w.box(0.1, 0.14, 0.215, 0.02, 0.15, 0.02, '#9aa1a8', { bevel: 0.005 }); // Wrench in the pocket.
    },
  },
  dex: { // The pro hacker: dark hoodie with the hood up, lit glasses, laptop backpack.
    jacket: '#23262c', shirt: '#30353d', pants: '#2b3038', shoes: '#d8dbe0', skin: '#b98a68', hair: '#23262c', style: 'bald', brow: '#1b1714', width: 0.92, open: 0,
    extra(w) {
      shape(w, [[0.53, 0.13, 0.12, -0.02], [0.64, 0.12, 0.135, -0.015], [0.76, 0.127, 0.142, -0.012], [0.86, 0.11, 0.122, -0.016], [0.92, 0.05, 0.06, -0.03], [0.93, 0.005, 0.005, -0.03]], (i, k, n) => (i < 3 && front(k, n, 3) ? null : '#2b2f36'), { cloth: true });
      mirrored((side) => {
        w.box(side * 0.043, HEAD + 0.165, 0.114, 0.066, 0.045, 0.012, '#7fd3e8', { bevel: 0.008 });
        w.box(side * 0.03, 0.4, 0.136, 0.008, 0.13, 0.008, '#e9ebed', { bevel: 0 });
      });
      w.box(0, 0.12, -0.2, 0.3, 0.42, 0.14, '#3d4a56', { bevel: 0.04 });
      w.box(0, 0.2, -0.275, 0.2, 0.18, 0.02, '#7fd3e8', { bevel: 0.01 });
      w.box(0, 0.12, 0.136, 0.22, 0.1, 0.02, '#1d2025', { taper: 0.75, bevel: 0.01 }); // Front pocket.
    },
  },
  rookie: { // The cheap hacker: baseball cap, green jacket, round glasses.
    jacket: '#4d7a5a', shirt: '#e6e2d8', pants: '#5a6b84', shoes: '#c9ccd0', skin: '#dbb08e', hair: '#7a4b2c', ...cap('#b8433a'), width: 0.9,
    extra(w) { mirrored((side) => w.box(side * 0.043, HEAD + 0.163, 0.112, 0.058, 0.05, 0.012, '#1b1d20', { bevel: 0.014 })); },
  },
  // Hired hands. Drivers wear caps, gunmen wear vests.
  nico: {
    jacket: '#7a2f2a', shirt: '#17181a', pants: '#23262c', shoes: '#c9ccd0', skin: '#c48f68', hair: '#17181a', style: 'slick', width: 0.98, collar: '#e9ebed',
    extra(w) {
      shape(w, [[0.34, 0.222, 0.142], [0.375, 0.226, 0.144]], (i, k, n) => (front(k, n, 1) ? null : '#e9ebed'));
      shades(w, HEAD);
    },
  },
  junior: {
    jacket: '#3f7fae', shirt: '#f1ece2', pants: '#8a7a5c', shoes: '#a5312a', skin: '#dbb08e', hair: '#b5813f', style: 'wave', width: 0.9, bare: true,
    extra(w) { // Cap worn backwards.
      shape(w, [[0.235, 0.115, 0.13, -0.004], [0.295, 0.112, 0.126, -0.006], [0.35, 0.05, 0.06, -0.01], [0.355, 0.01, 0.01, -0.01]], '#e8b43a', { y: HEAD });
      w.box(0, HEAD + 0.235, -0.16, 0.16, 0.016, 0.11, '#e8b43a', { bevel: 0.006, bottom: true });
    },
  },
  vega: {
    jacket: '#3a4038', shirt: '#23262b', pants: '#2b2e28', shoes: '#111214', skin: '#a87552', hair: '#17181a', style: 'buzz', width: 1.12, open: 0, gloves: '#17181a',
    extra(w) {
      vest(w, '#22261f', '#4a5142', 1.1);
      holster(w, -0.21);
    },
  },
  cobb: {
    jacket: '#8a6a3c', shirt: '#d9d2c2', pants: '#4a5a72', shoes: '#4a3424', skin: '#e0b596', hair: '#8a4a25', style: 'wave', width: 1.04,
    extra(w) {
      beard(w, HEAD, '#8a4a25', 0.01);
      vest(w, '#5b6b52', '#4d5c45', 1);
    },
  },
  officer: { // A police officer for cutscenes. On the street, officers use the crowd's body.
    jacket: '#2f4570', shirt: '#1c2333', pants: '#1c2333', shoes: '#111214', skin: '#c48f68', hair: '#2b241f', style: 'buzz', width: 1.06, open: 0, collar: '#1c2333', belt: '#111214',
    extra: (w) => policeKit(w, HEAD),
  },
};

function peakedCap(w, y, color = '#1c2333') {
  shape(w, [[0.235, 0.112, 0.126], [0.262, 0.112, 0.126], [0.3, 0.145, 0.155, -0.004], [0.318, 0.135, 0.146, -0.006], [0.326, 0.01, 0.01]], (i) => (i === 0 ? '#111214' : color), { y });
  w.box(0, y + 0.226, 0.146, 0.17, 0.014, 0.08, '#111214', { slope: -0.014, bevel: 0.005, bottom: true });
  badge(w, 0, y + 0.258, 0.13, '#d8b04a');
}
// Everything an officer wears over the shirt. y: where the neck starts.
function policeKit(w, y) {
  const o = y - HEAD;
  badge(w, 0.115, 0.38 + o, 0.142);
  w.box(-0.115, 0.42 + o, 0.142, 0.075, 0.02, 0.01, '#d8b04a', { bevel: 0.003 }); // Name plate.
  w.box(0, 0.24 + o, 0.139, 0.032, 0.28, 0.012, '#111214', { taper: 0.7, bevel: 0.004 }); // Tie.
  w.box(-0.16, 0.44 + o, 0.1, 0.045, 0.1, 0.04, '#1b1d20', { bevel: 0.01 }); // Radio.
  w.tube([-0.16, 0.54 + o, 0.1], [-0.16, 0.62 + o, 0.09], 0.006, 0.005, '#1b1d20', { sides: 4 });
  mirrored((side) => w.box(side * 0.19, 0.535 + o, 0, 0.085, 0.016, 0.12, '#d8b04a', { bevel: 0.004 })); // Shoulder boards.
  for (const x of [-0.1, -0.05, 0.09, 0.14]) w.box(x, 0.08 + o, 0.122, 0.036, 0.06, 0.03, '#111214', { bevel: 0.008 }); // Belt pouches.
  holster(w, -0.2, -0.07 + o);
  peakedCap(w, y);
}

// --- The crowd ----------------------------------------------------------------------------
// PedestrianPool draws one instanced mesh per part. White is tinted: clothes on limbs and torso, skin on heads.
// The torso starts at the waist. Heads start at the neck.

const kit = (parts) => (m) => {
  const root = new THREE.Group();
  for (const [name, build] of Object.entries(parts)) root.add(part(m, name, build));
  return root;
};
const LITE = { sides: 10 };
const neck = 0.55; // Where PedestrianPool puts the head on the torso.
const crowdTorso = (w, { jacket, shirt, pants, open = 1, width = 1, collar = jacket, belt = '#2a2624' }) => {
  shape(w, [[-0.02, 0.16 * width, 0.105], [0.1, 0.17 * width, 0.112]], pants, LITE);
  shape(w, [[0.075, 0.177 * width, 0.118], [0.11, 0.177 * width, 0.118]], belt, LITE);
  shape(w, [[0.08, 0.185 * width, 0.124], [0.24, 0.192 * width, 0.126], [0.4, 0.222 * width, 0.135], [0.48, 0.222 * width, 0.126], [0.53, 0.18 * width, 0.105], [0.565, 0.075, 0.07]], (i, k, n) => (open && front(k, n, open) && i < 5 ? shirt : jacket), { ...LITE, cloth: true });
  mirrored((side) => {
    w.box(side * 0.055, 0.525, 0.05, 0.055, 0.07, 0.045, collar, { yaw: side * 0.5, taper: 0.7, bevel: 0.01 });
    w.pipe([[side * 0.2, 0.53, 0, 0.02], [side * 0.212, 0.515, 0, 0.05], [side * 0.238, 0.47, 0, 0.07], [side * 0.25, 0.4, 0, 0.068]], jacket, { sides: 8 }); // Shoulders.
  });
};

const CROWD = {
  pedestrian: kit({
    torso: (w) => crowdTorso(w, { jacket: '#ffffff', shirt: '#e4e1da', pants: '#8d8d8d', collar: '#e6e6e6' }),
    head: (w) => head(w, { skin: '#ffffff', hair: '#463629', style: 'short', eyes: '#2a2320', full: false, ...LITE }),
    arm(w) {
      w.pipe([[0, 0.02, 0, 0.05], [0, -0.03, 0, 0.064], [0, -0.26, 0, 0.052], [0, -0.5, 0, 0.038]], '#ffffff', { sides: 8 });
      w.box(0, -0.6, 0.004, 0.046, 0.11, 0.075, '#f2ddd0', { bevel: 0.016, bottom: true });
    },
    thigh: (w) => w.pipe([[0, 0.05, 0, 0.066], [0, 0, 0, 0.092], [0, -0.38, 0, 0.071], [0, -0.45, 0, 0.06]], '#ffffff'),
    shin(w) {
      w.pipe([[0, 0.05, 0, 0.046], [0, 0.015, 0, 0.07], [0, -0.13, -0.006, 0.066], [0, -0.38, 0, 0.05]], '#ffffff');
      w.box(0, -0.43, 0.042, 0.1, 0.085, 0.255, '#4a423c', { taper: 0.82, taperZ: 0.84, bevel: 0.022 });
      w.box(0, -0.445, 0.042, 0.106, 0.026, 0.265, '#d8d4cc', { bevel: 0.006, bottom: true });
    },
  }),
  // Worn on top of the plain head by some strollers, tinted per person.
  headwear: kit({
    cap(w) {
      shape(w, [[0.228, 0.122, 0.137, -0.004], [0.29, 0.12, 0.134, -0.006], [0.345, 0.07, 0.085, -0.01], [0.352, 0.01, 0.01, -0.01]], '#ffffff', LITE);
      w.box(0, 0.228, 0.165, 0.17, 0.016, 0.12, '#e6e6e6', { slope: -0.012, bevel: 0.006, bottom: true });
    },
    long(w) {
      shape(w, [[-0.1, 0.1, 0.05, -0.085], [0.06, 0.122, 0.07, -0.07], [0.2, 0.124, 0.1, -0.035], [0.29, 0.112, 0.122, -0.012], [0.345, 0.06, 0.07, -0.012], [0.352, 0.01, 0.01, -0.012]], (i, k, n) => (i < 3 && front(k, n, 3) ? null : '#ffffff'), LITE);
    },
    sunhat(w) {
      shape(w, [[0.232, 0.24, 0.25], [0.245, 0.125, 0.14], [0.32, 0.112, 0.125], [0.345, 0.07, 0.08], [0.35, 0.01, 0.01]], (i) => (i === 1 ? '#7a5a48' : '#ffffff'), LITE);
      shape(w, [[0.231, 0.24, 0.25], [0.236, 0.1, 0.11]], '#d8d0c0', LITE);
    },
  }),
  // Syndicate enforcers: oxblood hoodie, black vest, gold chain, bandana and cap.
  enforcer: kit({
    torso(w) {
      crowdTorso(w, { jacket: '#5a1620', shirt: '#5a1620', pants: '#1a1a1e', open: 0, collar: '#7a2430' });
      vest(w, '#19191d', '#26262b', 0.98);
      shape(w, [[0.49, 0.1, 0.09, 0.03], [0.503, 0.103, 0.093, 0.03]], '#d8b04a', LITE);
    },
    head(w) {
      head(w, { skin: '#c08a66', hair: '#141417', hat: '#141417', full: false, ...LITE });
      shape(w, [[0.05, 0.075, 0.085, 0.016], [0.105, 0.096, 0.108, 0.012], [0.15, 0.1, 0.117, 0.008]], (i, k, n) => (front(k, n, 4) ? '#5a1620' : null), LITE);
    },
  }),
  street_cop: kit({
    torso(w) {
      crowdTorso(w, { jacket: '#2f4570', shirt: '#2f4570', pants: '#1c2333', open: 0, collar: '#1c2333', belt: '#111214' });
      w.box(0.115, 0.35, 0.134, 0.055, 0.066, 0.014, '#e2b23c', { taper: 0.75, bevel: 0.01 });
      w.box(0, 0.2, 0.132, 0.034, 0.28, 0.012, '#111214', { taper: 0.7, bevel: 0.004 });
      w.box(-0.15, 0.4, 0.1, 0.05, 0.1, 0.045, '#1b1d20', { bevel: 0.01 });
      mirrored((side) => w.box(side * 0.185, 0.502, 0, 0.09, 0.016, 0.12, '#d8b04a', { bevel: 0.004 }));
      holster(w, -0.205, -0.1);
    },
    head(w) {
      head(w, { skin: '#c48f68', hair: '#2b241f', style: 'buzz', full: false, ...LITE });
      peakedCap(w, 0);
    },
  }),
  street_swat: kit({
    torso(w) {
      crowdTorso(w, { jacket: '#23272c', shirt: '#23272c', pants: '#1d2024', open: 0, belt: '#111214' });
      vest(w, '#33383d', '#262a2f', 1.04);
      w.box(0, 0.4, 0.168, 0.2, 0.06, 0.014, '#e9ebed', { bevel: 0.004 });
      w.box(0, 0.38, -0.166, 0.28, 0.08, 0.014, '#e9ebed', { bevel: 0.004 });
      holster(w, -0.205, -0.14);
    },
    head(w) {
      head(w, { skin: '#1b1d20', hair: '#1b1d20', style: 'bald', full: false, ...LITE });
      shape(w, [[0.13, 0.115, 0.12, -0.02], [0.24, 0.13, 0.145, -0.006], [0.31, 0.118, 0.132, -0.008], [0.355, 0.07, 0.08, -0.01], [0.365, 0.01, 0.01, -0.01]], (i, k, n) => (i === 0 && front(k, n, 3) ? null : '#2f3439'), LITE);
      w.box(0, 0.152, 0.106, 0.17, 0.062, 0.035, '#1a242c', { bevel: 0.014 }); // Goggles.
    },
  }),
  street_fed: kit({
    torso(w) {
      crowdTorso(w, { jacket: '#1b1f26', shirt: '#eef0f1', pants: '#1b1f26', open: 1, collar: '#262b34' });
      w.box(0, 0.12, 0.134, 0.036, 0.36, 0.014, '#3a1f26', { taper: 0.6, bevel: 0.004 });
      badge(w, 0.12, 0.13, 0.13);
      w.box(-0.13, 0.36, 0.138, 0.05, 0.02, 0.01, '#e9ebed', { bevel: 0.003 });
    },
    head(w) {
      head(w, { skin: '#c9966f', hair: '#2b241f', style: 'slick', full: false, ...LITE });
      shades(w, 0);
    },
  }),
};

export const CHARACTERS = { ...Object.fromEntries(Object.entries(HEROES).map(([name, look]) => [name, (m) => hero(m, look)])), ...CROWD };
