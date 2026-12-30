// Paints every surface texture into an offscreen canvas when the game starts. There are no image files.
// All of them live in two texture arrays, so one mesh can mix many materials and still be a single draw call:
//   detail: RGB = tint around mid grey (the vertex colour gives the hue), A = roughness. Window layers: A = 1 - glass.
//   relief: RG = slope of the surface (the normal map), B = how deep it sits, A = light it lets through at night.
import * as THREE from 'three';

const SIZE = 256;
const AREA = SIZE * SIZE;

// --- Noise ----------------------------------------------------------------------

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth noise that repeats without a seam. cellsX, cellsY: bumps across the texture. Around 0, -0.5 to 0.5.
const fields = new Map();
function noise(cellsX, cellsY = cellsX, seed = 1) {
  const key = `${cellsX},${cellsY},${seed}`;
  if (fields.has(key)) return fields.get(key);
  const rand = random(seed * 7919 + cellsX * 31 + cellsY);
  const grid = Float32Array.from({ length: cellsX * cellsY }, () => rand() - 0.5);
  const out = new Float32Array(AREA);
  const ease = (t) => t * t * (3 - 2 * t);
  for (let j = 0; j < SIZE; j++) {
    const y = (j / SIZE) * cellsY;
    const y0 = Math.floor(y);
    const v = ease(y - y0);
    const [a, b] = [y0 * cellsX, ((y0 + 1) % cellsY) * cellsX];
    for (let i = 0; i < SIZE; i++) {
      const x = (i / SIZE) * cellsX;
      const x0 = Math.floor(x);
      const x1 = (x0 + 1) % cellsX;
      const u = ease(x - x0);
      out[j * SIZE + i] = (grid[a + x0] * (1 - u) + grid[a + x1] * u) * (1 - v) + (grid[b + x0] * (1 - u) + grid[b + x1] * u) * v;
    }
  }
  fields.set(key, out);
  return out;
}

// --- Painting -------------------------------------------------------------------

const grey = (v) => { const b = Math.max(0, Math.min(255, Math.round(v * 255))); return `rgb(${b},${b},${b})`; };
const canvasContext = () => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  return canvas.getContext('2d', { willReadFrequently: true });
};

// Three sheets painted together: tone (1 = the vertex colour as it is), height (0 to 1) and roughness (0 to 1).
class Sheet {
  constructor() {
    [this.tone, this.height, this.rough] = [canvasContext(), canvasContext(), canvasContext()];
  }

  start(seed, rough) {
    this.rand = random(seed);
    this.layers = [];
    this.fill(0, 0, SIZE, SIZE, 1, 0.5, rough);
  }

  // Runs a drawing step on each sheet that has a value. tone may be a number or [r, g, b].
  draw(tone, height, rough, step) {
    for (const [ctx, value] of [[this.tone, tone], [this.height, height], [this.rough, rough]]) {
      if (value === null || value === undefined) continue;
      const scale = ctx === this.tone ? 0.5 : 1;
      ctx.fillStyle = ctx.strokeStyle = Array.isArray(value) ? `rgb(${value.map((v) => Math.min(255, Math.round(v * 127.5))).join()})` : grey(value * scale);
      step(ctx);
    }
  }

  // Shapes that cross an edge are drawn again on the far side, so tiles meet.
  fill(x, y, w, h, tone, height, rough) {
    this.draw(tone, height, rough, (ctx) => {
      for (const dx of x + w > SIZE ? [0, -SIZE] : x < 0 ? [0, SIZE] : [0]) {
        for (const dy of y + h > SIZE ? [0, -SIZE] : y < 0 ? [0, SIZE] : [0]) ctx.fillRect(x + dx, y + dy, w, h);
      }
    });
  }

  dot(x, y, rx, ry, turn, tone, height, rough) {
    const r = Math.max(rx, ry);
    this.draw(tone, height, rough, (ctx) => {
      for (const dx of x + r > SIZE ? [0, -SIZE] : x < r ? [0, SIZE] : [0]) {
        for (const dy of y + r > SIZE ? [0, -SIZE] : y < r ? [0, SIZE] : [0]) {
          ctx.beginPath();
          ctx.ellipse(x + dx, y + dy, rx, ry, turn, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });
  }

  stroke(x0, y0, x1, y1, width, tone, height, rough) {
    this.draw(tone, height, rough, (ctx) => {
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      for (const dx of [0, -SIZE, SIZE]) {
        for (const dy of [0, -SIZE, SIZE]) {
          if (Math.max(x0, x1) + dx < -4 || Math.min(x0, x1) + dx > SIZE + 4 || Math.max(y0, y1) + dy < -4 || Math.min(y0, y1) + dy > SIZE + 4) continue;
          ctx.beginPath();
          ctx.moveTo(x0 + dx, y0 + dy);
          ctx.lineTo(x1 + dx, y1 + dy);
          ctx.stroke();
        }
      }
    });
  }

  // Adds noise once the shapes are down. amounts: how much it changes tone, height and roughness.
  noise(field, tone = 0, height = 0, rough = 0) {
    this.layers.push({ field, tone, height, rough });
  }

  scatter(count, step) {
    for (let i = 0; i < count; i++) step(this.rand() * SIZE, this.rand() * SIZE, this.rand(), this.rand());
  }
}

// --- What each layer looks like ---------------------------------------------------
// metres: size of one tile in the world. bump: strength of the relief. Window layers cover one window bay instead.

const PLAIN = {
  asphalt: { metres: 2.2, bump: 1.1, paint(s) {
    s.scatter(2600, (x, y, a, b) => s.dot(x, y, 0.6 + a * 1.3, 0.6 + a, b * 3, 0.72 + b * 0.62, 0.35 + b * 0.35, 0.72 + a * 0.2));
    s.noise(noise(128), 0.22, 0.2, 0.1);
    s.noise(noise(9), 0.14, 0, 0.12);
  } },
  concrete: { metres: 4, bump: 0.9, rough: 0.84, paint(s) {
    s.scatter(260, (x, y, a, b) => s.dot(x, y, 0.8 + a, 0.8 + a, 0, 0.9 - b * 0.16, 0.38, null));
    for (const k of [0, 128]) {
      s.fill(k - 1.5, 0, 3, SIZE, 0.68, 0.1, 0.95);
      s.fill(0, k - 1.5, SIZE, 3, 0.68, 0.1, 0.95);
    }
    s.stroke(40, 150, 78, 196, 1.2, 0.72, 0.3);
    s.stroke(78, 196, 92, 236, 1, 0.76, 0.34);
    s.noise(noise(5), 0.2, 0, 0.1);
    s.noise(noise(24, 24, 2), 0.1, 0.05, 0.06);
    s.noise(noise(128, 16, 3), 0.07, 0.06, 0.14); // Brush marks.
  } },
  sidewalk: { metres: 3.2, bump: 1, rough: 0.82, paint(s) {
    for (const [x, y, t] of [[0, 0, 1.05], [128, 0, 0.95], [0, 128, 0.97], [128, 128, 1.03]]) {
      s.fill(x, y, 128, 128, t, 0.55);
      s.fill(x + 7, y + 7, 114, 114, t * 1.02, 0.56);
    }
    for (const k of [0, 128]) {
      s.fill(k - 2, 0, 4, SIZE, 0.58, 0.08, 0.95);
      s.fill(0, k - 2, SIZE, 4, 0.58, 0.08, 0.95);
    }
    s.scatter(60, (x, y, a) => s.dot(x, y, 1 + a * 1.6, 1 + a * 1.2, 0, 0.78, null, 0.7)); // Old gum.
    s.noise(noise(6, 6, 4), 0.16, 0, 0.08);
    s.noise(noise(96, 96, 5), 0.1, 0.12, 0.1);
  } },
  tile: { metres: 2.4, bump: 1, rough: 0.5, paint(s) {
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i < 4; i++) {
        const tint = (i + j) % 2 ? [1.12, 1.08, 1] : (i * 2 + j) % 4 === 0 ? [1.02, 0.9, 0.82] : [0.96, 0.96, 0.95];
        const shade = 0.96 + s.rand() * 0.08;
        s.fill(i * 64, j * 64, 64, 64, 0.7, 0.2, 0.9);
        s.fill(i * 64 + 1.5, j * 64 + 1.5, 61, 61, tint.map((v) => v * shade), 0.6, 0.42 + s.rand() * 0.14);
      }
    }
    s.noise(noise(7, 7, 6), 0.1, 0, 0.14);
    s.noise(noise(80, 80, 7), 0.06, 0.05, 0.1);
  } },
  stucco: { metres: 2.6, bump: 1.3, rough: 0.9, paint(s) {
    s.scatter(420, (x, y, a, b) => s.dot(x, y, 2 + a * 5, 1 + b * 2.4, b * 3, 0.97 + b * 0.06, 0.45 + a * 0.12));
    s.noise(noise(64, 64, 8), 0.05, 0.34);
    s.noise(noise(20, 20, 9), 0.035, 0.2);
    s.noise(noise(14, 2, 10), 0.07); // Rain streaks.
  } },
  flutes: { metres: 1.6, bump: 1.6, rough: 0.72, paint(s) {
    for (let i = 0; i < SIZE; i++) {
      const h = Math.sin(((i % 64) / 64) * Math.PI);
      s.fill(i, 0, 1, SIZE, 0.74 + h * 0.4, h * 0.9, 0.72);
    }
    s.noise(noise(48, 48, 11), 0.05, 0.05, 0.08);
    s.noise(noise(12, 2, 12), 0.08);
  } },
  panel: { metres: 3, bump: 0.8, rough: 0.34, paint(s) {
    for (const [x, y, t] of [[0, 0, 1.03], [128, 0, 0.98], [0, 128, 0.97], [128, 128, 1.02]]) s.fill(x, y, 128, 128, t, 0.6, 0.3 + s.rand() * 0.1);
    for (const k of [0, 128]) {
      s.fill(k - 2, 0, 4, SIZE, 0.5, 0.1, 0.8);
      s.fill(0, k - 2, SIZE, 4, 0.5, 0.1, 0.8);
      for (const [x, y] of [[10, 10], [118, 10], [10, 118], [118, 118]]) for (const m of [0, 128]) s.dot(k + x, m + y, 2, 2, 0, 0.8, 0.8, 0.4);
    }
    s.noise(noise(64, 4, 13), 0.05, 0.03, 0.14);
    s.noise(noise(5, 5, 14), 0.08, 0.05, 0.1);
  } },
  corrugated: { metres: 1.8, bump: 1.9, rough: 0.55, paint(s) {
    for (let i = 0; i < SIZE; i++) {
      const h = 0.5 + 0.5 * Math.sin((i / 32) * Math.PI * 2);
      s.fill(i, 0, 1, SIZE, 0.7 + h * 0.46, h, 0.5);
    }
    s.scatter(26, (x, y, a, b) => { // Rust runs down from the fixings.
      const length = 20 + a * 70;
      for (let k = 0; k < 5; k++) s.fill(x + k - 2, y, 1, length * (1 - Math.abs(k - 2) * 0.3), [1.02 - b * 0.12, 0.76, 0.6], null, 0.85);
    });
    s.fill(0, 0, SIZE, 3, 0.62, 0.2, 0.8);
    for (let i = 0; i < 8; i++) s.dot(i * 32 + 8, 9, 2.4, 2.4, 0, 0.62, 1, 0.7);
    s.noise(noise(18, 3, 15), 0.16, 0, 0.18);
    s.noise(noise(6, 6, 16), 0.12, 0, 0.12);
  } },
  container: { metres: 2.6, bump: 2, rough: 0.5, paint(s) {
    for (let i = 0; i < 10; i++) { // Folded steel.
      const x = i * 25.6;
      s.fill(x, 0, 25.6, SIZE, 1.06, 0.85, 0.46);
      s.fill(x + 12, 0, 3.4, SIZE, 0.72, 0.5);
      s.fill(x + 15.4, 0, 7, SIZE, 0.88, 0.2);
      s.fill(x + 22.4, 0, 3.2, SIZE, 1.28, 0.5);
    }
    for (const y of [0, 243]) {
      s.fill(0, y, SIZE, 13, 0.94, 0.95, 0.5);
      s.fill(0, y ? y - 2 : 13, SIZE, 2, 0.5, 0.2);
      for (let i = 0; i < 16; i++) s.dot(i * 16 + 8, y + 6.5, 1.8, 1.8, 0, 0.72, 0.6, 0.6);
    }
    s.scatter(34, (x, y, a, b) => s.dot(x, y, 1 + a * 5, 1 + b * 3, 0, [0.92, 0.62, 0.46], null, 0.9));
    s.scatter(20, (x, y, a) => s.stroke(x, y, x + 8 + a * 24, y + a * 4, 0.8, 1.34, null, 0.6));
    s.noise(noise(24, 3, 17), 0.14, 0, 0.12);
    s.noise(noise(5, 5, 18), 0.12, 0, 0.1);
  } },
  siding: { metres: 2.2, bump: 1.3, rough: 0.78, paint(s) {
    for (let j = 0; j < 8; j++) {
      const t = 0.94 + s.rand() * 0.12;
      for (let k = 0; k < 8; k++) s.fill(0, j * 32 + k * 4, SIZE, 4, t * (0.94 + k * 0.014), 0.3 + k * 0.08, 0.76);
      s.fill(0, j * 32, SIZE, 3, 0.5, 0.04, 0.9);
      s.fill((j * 97) % SIZE, j * 32, 2, 32, 0.6, 0.1);
    }
    s.noise(noise(4, 96, 19), 0.12, 0.08, 0.1);
    s.noise(noise(7, 7, 20), 0.18, 0, 0.1); // Bleached patches.
  } },
  planks: { metres: 2, bump: 1.4, rough: 0.86, paint(s) {
    for (let i = 0; i < 8; i++) {
      const t = 0.84 + s.rand() * 0.32;
      s.fill(i * 32, 0, 32, SIZE, [t * 1.02, t, t * 0.96], 0.6);
      s.fill(i * 32 - 1.5, 0, 3, SIZE, 0.36, 0.02, 0.95);
      s.fill(i * 32, (i * 113) % SIZE, 32, 2, 0.45, 0.15);
      for (const y of [14, 142]) for (const x of [7, 25]) s.dot(i * 32 + x, y, 1.6, 1.6, 0, [0.6, 0.5, 0.44], 0.3, 0.6);
    }
    s.scatter(16, (x, y, a) => s.dot(x, y, 2 + a * 2, 4 + a * 5, 0, 0.62, 0.4)); // Knots.
    s.noise(noise(96, 5, 21), 0.26, 0.2, 0.1);
    s.noise(noise(5, 5, 22), 0.14);
  } },
  sand: { metres: 5, bump: 0.9, rough: 0.94, paint(s) {
    s.ripples = true;
    s.noise(noise(128, 128, 23), 0.09, 0.08);
    s.noise(noise(6, 6, 24), 0.08);
    s.scatter(70, (x, y, a, b) => s.dot(x, y, 0.8 + a * 1.2, 0.8 + a, 0, b > 0.6 ? 1.25 : 0.72, 0.7)); // Shell bits.
  } },
  gravel: { metres: 3, bump: 1.5, rough: 0.9, paint(s) {
    s.fill(0, 0, SIZE, SIZE, 0.8, 0.25);
    s.scatter(1500, (x, y, a, b) => {
      const [r, t] = [1.2 + a * a * 4, 0.78 + b * 0.5];
      s.dot(x, y, r, r * 0.8, b * 3, t * 0.82, 0.45);
      s.dot(x - r * 0.15, y - r * 0.2, r * 0.7, r * 0.55, b * 3, t * 1.08, 0.8);
    });
    s.noise(noise(5, 5, 25), 0.2);
  } },
  grass: { metres: 3.4, bump: 1.2, rough: 0.92, paint(s) {
    s.fill(0, 0, SIZE, SIZE, [0.72, 0.8, 0.66], 0.2);
    s.scatter(5200, (x, y, a, b) => {
      const [turn, l, t] = [a * 6.28, 4 + b * 7, 0.6 + s.rand() * 0.8];
      s.stroke(x, y, x + Math.cos(turn) * l, y + Math.sin(turn) * l, 1.5, [t * 0.95, t * 1.04, t * 0.78], 0.3 + t * 0.4);
    });
    s.scatter(150, (x, y, a) => { // Clover.
      for (const k of [0, 2.1, 4.2]) s.dot(x + Math.cos(k + a) * 2, y + Math.sin(k + a) * 2, 1.7, 1.7, 0, [0.72, 1.2 + a * 0.2, 0.72], 0.85);
    });
    s.noise(noise(4, 4, 26), 0.24);
    s.noise(noise(12, 12, 27), 0.16, 0.1);
  } },
  roof: { metres: 4, bump: 1, rough: 0.92, paint(s) {
    s.scatter(1700, (x, y, a, b) => s.dot(x, y, 0.8 + a, 0.8 + a, 0, 0.74 + b * 0.55, 0.4 + b * 0.25));
    for (const y of [0, 86, 171]) s.fill(0, y - 1.5, SIZE, 3, 0.6, 0.7, 0.5);
    s.fill(150, 100, 64, 46, 0.78, 0.6, 0.6);
    s.noise(noise(5, 5, 28), 0.26, 0, 0.1);
  } },
  brick: { metres: 1.8, bump: 1.4, rough: 0.88, paint(s) {
    s.fill(0, 0, SIZE, SIZE, 1.12, 0.2, 0.95);
    for (let j = 0; j < 8; j++) {
      for (let i = 0; i < 4; i++) {
        const t = 0.82 + s.rand() * 0.34;
        s.fill(i * 64 + (j % 2) * 32 + 2, j * 32 + 2, 60, 28, [t * 1.04, t * 0.98, t * 0.95], 0.65 + s.rand() * 0.12);
      }
    }
    s.noise(noise(80, 80, 29), 0.14, 0.12);
    s.noise(noise(6, 6, 30), 0.12);
  } },
  stone: { metres: 2.8, bump: 1.2, rough: 0.7, paint(s) {
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i < 2; i++) {
        const x = i * 128 + (j % 2) * 64;
        s.fill(x, j * 64, 128, 64, 0.62, 0.15, 0.9);
        s.fill(x + 2, j * 64 + 2, 124, 60, 1 + s.rand() * 0.1, 0.65);
        s.fill(x + 6, j * 64 + 6, 116, 52, 1.03 + s.rand() * 0.06, 0.72);
      }
    }
    s.noise(noise(12, 40, 31), 0.09, 0.05, 0.12);
    s.noise(noise(5, 5, 32), 0.08);
  } },
  leaf: { metres: 1.7, bump: 2.1, rough: 0.78, paint(s) {
    s.fill(0, 0, SIZE, SIZE, 0.42, 0.05);
    for (const [n, low, high, t0, t1] of [[260, 7, 13, 0.55, 0.8], [330, 5, 10, 0.8, 1.15], [260, 3, 7, 1.1, 1.65]]) {
      s.scatter(n, (x, y, a, b) => {
        const t = t0 + (t1 - t0) * b;
        s.dot(x, y, low + (high - low) * a, (low + (high - low) * a) * 0.42, b * 9, [t * 0.96, t * 1.04, t * 0.8], 0.15 + t * 0.45);
      });
    }
    s.noise(noise(6, 6, 33), 0.2);
  } },
  bark: { metres: 1.1, bump: 1.8, rough: 0.95, paint(s) {
    s.scatter(240, (x, y, a, b) => s.fill(x, y, 3 + a * 7, 18 + b * 40, 0.76 + b * 0.5, 0.3 + a * 0.5));
    s.scatter(70, (x, y, a, b) => s.fill(x, y, 2, 20 + b * 50, 0.45, 0.02));
    s.noise(noise(48, 10, 34), 0.24, 0.2);
  } },
  cloth: { metres: 0.5, bump: 0.5, rough: 0.92, paint(s) {
    for (let k = 0; k < 64; k++) {
      s.fill(k * 4, 0, 2, SIZE, 1.04, 0.62);
      s.fill(k * 4 + 2, 0, 2, SIZE, 0.95, 0.4);
    }
    s.noise(noise(64, 64, 35), 0.08, 0.1);
    s.noise(noise(5, 4, 36), 0.12, 0.5); // Folds.
  } },
  paint: { metres: 1.6, bump: 0.7, rough: 0.55, paint(s) { // Road paint, worn through in places.
    s.scatter(420, (x, y, a, b) => s.dot(x, y, 0.8 + a * a * 5, 0.8 + a * 2.4, b * 3, 0.5 + b * 0.3, 0.3, 0.85));
    s.noise(noise(64, 64, 37), 0.16, 0.16, 0.12);
    s.noise(noise(7, 7, 38), 0.24);
  } },
};

// One bay of a wall: glass, frames, sills. Glass is cut out of the roughness sheet.
const glass = (s, x, y, w, h, tone = 0.5, depth = 0.12) => s.fill(x, y, w, h, tone, depth, 0);
const WINDOWS = {
  motel: { bump: 2.2, paint(s) {
    for (const x of [30, 200]) { // Shutters.
      s.fill(x, 58, 27, 122, 0.62, 0.7);
      for (let y = 62; y < 176; y += 8) s.fill(x + 3, y, 21, 3, 0.86, 0.85);
    }
    s.fill(58, 50, 141, 138, 1.75, 0.95);
    glass(s, 66, 58, 125, 122);
    s.fill(125, 58, 7, 122, 1.7, 0.9, 1);
    s.fill(66, 116, 125, 5, 1.6, 0.85, 1);
    s.fill(50, 188, 157, 10, 1.6, 1);
    s.fill(50, 198, 157, 6, 0.6, 0.4);
  } },
  deco: { bump: 2.4, paint(s) {
    for (const x of [0, 8, 16, 232, 240, 248]) { // Ribbed pilasters between the bays.
      s.fill(x, 0, 5, SIZE, 1.12, 0.95);
      s.fill(x + 5, 0, 3, SIZE, 0.72, 0.5);
    }
    s.fill(40, 26, 176, 190, 1.3, 0.8);
    glass(s, 50, 36, 156, 172);
    for (const y of [78, 121, 164]) s.fill(50, y, 156, 5, 1.45, 0.75, 1);
    s.fill(126, 36, 5, 172, 1.45, 0.75, 1);
    s.fill(30, 12, 196, 12, 1.36, 1); // The eyebrow that shades the glass.
    s.fill(34, 24, 188, 9, 0.5, 0.3);
    s.fill(34, 216, 188, 7, 1.3, 0.9);
  } },
  curtain: { bump: 1.5, paint(s) {
    glass(s, 0, 0, SIZE, SIZE, 0.6, 0.4);
    s.fill(0, 206, SIZE, 50, 0.7, 0.55, 0.42); // Spandrel in front of the floor slab.
    for (const x of [0, 64, 128, 192]) s.fill(x - 2.5, 0, 5, SIZE, x ? 1.05 : 1.4, 0.95, 1);
    for (const y of [204, 252, 118]) s.fill(0, y, SIZE, 4, 1.3, 0.9, 1);
  } },
  works: { bump: 1.8, paint(s) {
    s.fill(26, 40, 204, 116, 0.6, 0.7);
    glass(s, 32, 46, 192, 104, 0.6, 0.3);
    for (let x = 64; x < 224; x += 32) s.fill(x - 2, 46, 4, 104, 0.55, 0.7, 1);
    for (const y of [80, 115]) s.fill(32, y - 2, 192, 4, 0.55, 0.7, 1);
    s.fill(70, 50, 24, 28, 1.1, 0.5, 0.75); // One pane boarded up.
    s.fill(20, 158, 216, 8, 1.15, 1);
  } },
  cabin: { bump: 2.2, paint(s) {
    s.fill(72, 62, 112, 120, 1.5, 1);
    glass(s, 83, 73, 90, 98);
    s.fill(124, 73, 7, 98, 1.45, 0.9, 1);
    s.fill(83, 118, 90, 6, 1.45, 0.9, 1);
    s.fill(66, 182, 124, 9, 1.55, 1);
    s.fill(66, 191, 124, 6, 0.55, 0.3);
  } },
  shop: { bump: 2, paint(s) {
    s.fill(8, 26, 240, 230, 0.42, 0.8);
    glass(s, 16, 50, 146, 160, 0.6, 0.3);
    s.fill(16, 212, 146, 36, 0.62, 0.9);
    s.fill(170, 50, 72, 206, 0.36, 0.9);
    glass(s, 178, 58, 56, 176, 0.6, 0.3);
    s.fill(178, 146, 56, 6, 1.5, 1, 1);
    glass(s, 16, 32, 226, 14, 0.7, 0.3);
    s.fill(4, 8, 248, 16, 1.35, 1);
  } },
};

// Not surfaces, but shared by the same shader. macro: slow blotches (R), tar seams (G), puddles (B), specks (A).
// room: what is behind lit glass.
function paintMacro(out) {
  const [a, b, c, d, e] = [noise(4, 4, 40), noise(9, 9, 41), noise(23, 23, 42), noise(3, 3, 43), noise(64, 64, 44)];
  const seams = canvasContext();
  seams.fillRect(0, 0, SIZE, SIZE);
  seams.strokeStyle = '#fff';
  const rand = random(77);
  for (let k = 0; k < 9; k++) {
    let [x, y] = [rand() * SIZE, rand() * SIZE];
    let turn = rand() * 6.28;
    seams.lineWidth = 1 + rand() * 1.4;
    for (let n = 0; n < 9; n++) {
      const [nx, ny] = [x + Math.cos(turn) * 16, y + Math.sin(turn) * 16];
      for (const dx of [0, SIZE, -SIZE]) for (const dy of [0, SIZE, -SIZE]) {
        seams.beginPath();
        seams.moveTo(x + dx, y + dy);
        seams.lineTo(nx + dx, ny + dy);
        seams.stroke();
      }
      [x, y] = [nx, ny];
      turn += (rand() - 0.5) * 1.1;
    }
  }
  const lines = seams.getImageData(0, 0, SIZE, SIZE).data;
  const byte = (v) => Math.max(0, Math.min(255, 128 + v * 255));
  for (let i = 0; i < AREA; i++) {
    out[i * 4] = byte(a[i] * 0.7 + b[i] * 0.4 + c[i] * 0.2);
    out[i * 4 + 1] = lines[i * 4];
    out[i * 4 + 2] = byte(d[i] * 0.9 + c[i] * 0.45 + b[i] * 0.3);
    out[i * 4 + 3] = byte(e[i]);
  }
}

function paintRoom(s) {
  s.fill(0, 0, SIZE, SIZE, [1.25, 1.15, 0.98], 0.5, 1);
  s.fill(0, 0, SIZE, 26, 1.7, 0.5, 1);
  s.fill(96, 20, 64, 10, 2, 0.5, 1);
  s.fill(0, 214, SIZE, 42, [0.62, 0.5, 0.4], 0.5, 1);
  s.fill(26, 70, 54, 40, [0.5, 0.72, 0.9], 0.5, 1); // A picture.
  s.fill(31, 75, 44, 30, [1.1, 0.9, 0.7], 0.5, 1);
  s.fill(20, 160, 104, 62, [0.36, 0.3, 0.34], 0.5, 1); // Sofa.
  s.fill(28, 138, 88, 34, [0.44, 0.36, 0.42], 0.5, 1);
  s.fill(172, 64, 62, 156, [0.5, 0.4, 0.3], 0.5, 1); // Shelves.
  for (const y of [72, 104, 136, 168]) {
    s.fill(176, y, 54, 26, [0.24, 0.18, 0.14], 0.5, 1);
    for (let k = 0; k < 6; k++) s.fill(178 + k * 8.6, y + 8 + ((k * 5) % 7), 6, 18 - ((k * 5) % 7), [[1.3, 0.5, 0.4], [0.5, 0.8, 1.2], [1.3, 1.1, 0.6], [0.6, 1, 0.6]][(k + y) % 4], 0.5, 1);
  }
  s.dot(146, 118, 15, 11, 0, [2, 1.8, 1.3], 0.5, 1); // Lamp.
  s.fill(144, 126, 4, 90, 0.3, 0.5, 1);
}

// --- Baking -----------------------------------------------------------------------

const PLAIN_NAMES = Object.keys(PLAIN);
const WINDOW_NAMES = Object.keys(WINDOWS);
const NAMES = [...PLAIN_NAMES, ...WINDOW_NAMES, 'room', 'macro'];

// Name to number in the shader. 0 means no texture.
export const LAYER = Object.fromEntries(NAMES.map((name, i) => [name, i + 1]));
export const METRES = Object.fromEntries(PLAIN_NAMES.map((name) => [name, PLAIN[name].metres]));

function bake(name, index, sheet, detail, relief) {
  const at = index * AREA * 4;
  if (name === 'macro') {
    paintMacro(detail.subarray(at, at + AREA * 4));
    return;
  }
  const spec = PLAIN[name] ?? WINDOWS[name] ?? { bump: 0, paint: paintRoom };
  const windows = !PLAIN[name];
  sheet.ripples = false;
  sheet.start(index * 101 + 7, spec.rough ?? (windows ? 1 : 0.85));
  spec.paint(sheet);
  const [tone, height, rough] = [sheet.tone, sheet.height, sheet.rough].map((c) => c.getImageData(0, 0, SIZE, SIZE).data);
  const h = new Float32Array(AREA);
  let sum = 0;
  const colour = new Float32Array(AREA * 3);
  const warp = noise(5, 5, 50);
  for (let j = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++) {
      const from = (SIZE - 1 - j) * SIZE + i; // Canvases count rows from the top, textures from the bottom.
      const to = j * SIZE + i;
      let [t, lift, r] = [1, height[from * 4] / 255, rough[from * 4] / 255];
      for (const n of sheet.layers) {
        const v = n.field[from];
        t += v * n.tone * 2;
        lift += v * n.height;
        r += v * n.rough * 2;
      }
      if (sheet.ripples) { // Wind ripples: crests that wander and fade.
        const wave = Math.sin((j / SIZE) * Math.PI * 2 * 14 + warp[to] * 16 + Math.sin((i / SIZE) * Math.PI * 2) * 1.5);
        const strength = 0.5 + warp[(to * 7 + 991) % AREA] * 0.4;
        lift += wave * 0.26 * strength;
        t += wave * 0.07 * strength;
      }
      h[to] = lift;
      for (let k = 0; k < 3; k++) sum += colour[to * 3 + k] = tone[from * 4 + k] * t;
      detail[at + to * 4 + 3] = Math.max(0, Math.min(255, r * 255));
    }
  }
  // Plain layers average out to the vertex colour, so distant chunks without textures match.
  const level = windows ? 1 : 127.5 / (sum / AREA / 3);
  for (let i = 0; i < AREA; i++) for (let k = 0; k < 3; k++) detail[at + i * 4 + k] = Math.max(0, Math.min(255, colour[i * 3 + k] * level));
  const steep = spec.bump * 1.5;
  for (let j = 0; j < SIZE; j++) {
    const [up, down] = [((j + 1) % SIZE) * SIZE, ((j + SIZE - 1) % SIZE) * SIZE];
    for (let i = 0; i < SIZE; i++) {
      const to = j * SIZE + i;
      const o = at + to * 4;
      const dx = h[j * SIZE + ((i + 1) % SIZE)] - h[j * SIZE + ((i + SIZE - 1) % SIZE)];
      const dy = h[up + i] - h[down + i];
      relief[o] = Math.max(0, Math.min(255, 128 - dx * steep * 127));
      relief[o + 1] = Math.max(0, Math.min(255, 128 - dy * steep * 127));
      relief[o + 2] = Math.max(0, Math.min(255, h[to] * 255));
      relief[o + 3] = 255 - detail[o + 3];
    }
  }
}

function arrayTexture(data) {
  const texture = new THREE.DataArrayTexture(data, SIZE, SIZE, NAMES.length);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// Shared by every material for as long as the game runs.
let made = null;
export function surfaceTextures() {
  if (made) return made;
  const [detail, relief] = [new Uint8Array(AREA * 4 * NAMES.length), new Uint8Array(AREA * 4 * NAMES.length)];
  const sheet = new Sheet();
  NAMES.forEach((name, i) => bake(name, i, sheet, detail, relief));
  fields.clear();
  made = { detail: arrayTexture(detail), relief: arrayTexture(relief) };
  return made;
}

// sharpness: 1 to 4. Higher keeps the ground crisp toward the horizon, and costs that many lookups there.
export function sharpenSurfaces(sharpness) {
  for (const texture of Object.values(surfaceTextures())) {
    if (texture.anisotropy === sharpness) continue;
    texture.anisotropy = sharpness;
    texture.needsUpdate = true;
  }
}
