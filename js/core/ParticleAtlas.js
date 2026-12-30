// The sprites of the particle system, painted into one canvas when the game starts: 4 x 4 cells.
import * as THREE from 'three';

const CELL = 64;
const NAMES = ['soft', 'puff', 'star', 'streak', 'leaf', 'drop', 'foam', 'casing', 'flame', 'shard', 'ring', 'crown'];
export const CELLS = Object.fromEntries(NAMES.map((name, i) => [name, [i % 4, Math.floor(i / 4)]]));

function dice(seed) {
  let a = seed;
  return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
}

// A blob that fades from its middle to its edge.
function glow(c, x, y, r, tone, alpha, hard = 0) {
  const g = c.createRadialGradient(x, y, r * hard, x, y, r);
  g.addColorStop(0, `rgba(${tone},${tone},${tone},${alpha})`);
  g.addColorStop(1, `rgba(${tone},${tone},${tone},0)`);
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}

function polygon(c, points, tone, alpha = 1) {
  c.fillStyle = `rgba(${tone},${tone},${tone},${alpha})`;
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.fill();
}

// Every sprite is drawn around (0, 0) and stays inside 29 units. Grey sets the shading, the particle sets the colour.
const PAINT = {
  soft(c) { glow(c, 0, 0, 28, 255, 1, 0.2); },
  puff(c, rand) { // Lit from above, darker underneath.
    for (let k = 0; k < 26; k++) {
      const a = rand() * 6.28;
      const d = rand() ** 0.7 * 15;
      const [x, y] = [Math.cos(a) * d, Math.sin(a) * d];
      glow(c, x, y, 7 + rand() * 7, Math.round(205 - y * 4.5 + rand() * 20), 0.34, 0.1);
    }
  },
  star(c, rand) {
    glow(c, 0, 0, 17, 255, 0.9);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * 6.28 + rand() * 0.4;
      const [l, w] = [15 + rand() * 13, 2.2 + rand() * 1.6];
      const [s, o] = [Math.sin(a), Math.cos(a)];
      polygon(c, [[-s * w, o * w], [o * l, s * l], [s * w, -o * w]], 255, 0.95);
    }
    glow(c, 0, 0, 9, 255, 1, 0.4);
  },
  streak(c) {
    c.scale(1, 0.2);
    glow(c, 0, 0, 28, 255, 0.9);
    glow(c, 6, 0, 18, 255, 1, 0.3);
  },
  leaf(c) {
    c.fillStyle = 'rgb(225,225,225)';
    c.beginPath();
    c.moveTo(-26, 0);
    c.quadraticCurveTo(-4, -17, 25, 0);
    c.quadraticCurveTo(-4, 17, -26, 0);
    c.fill();
    c.strokeStyle = 'rgb(150,150,150)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(-28, 0);
    c.lineTo(20, 0);
    for (const x of [-12, -2, 8]) for (const s of [-1, 1]) { c.moveTo(x, 0); c.lineTo(x + 7, s * 6); }
    c.stroke();
  },
  drop(c, rand) { // A torn thread of water.
    for (let k = 0; k < 11; k++) glow(c, -22 + k * 4.4, (rand() - 0.5) * 5, 4 + rand() * 4 + (k > 6 ? 2 : 0), 255, 0.75, 0.35);
  },
  foam(c, rand) {
    glow(c, 0, 0, 26, 255, 0.3);
    for (let k = 0; k < 34; k++) {
      const a = rand() * 6.28;
      const d = Math.sqrt(rand()) * 21;
      glow(c, Math.cos(a) * d, Math.sin(a) * d, 2 + rand() * 4.6, 255, 0.75, 0.55);
    }
  },
  casing(c) {
    c.fillStyle = 'rgb(215,215,215)';
    c.fillRect(-20, -7, 38, 14);
    c.fillStyle = 'rgb(255,255,255)';
    c.fillRect(-20, -5, 38, 4);
    c.fillStyle = 'rgb(130,130,130)';
    c.fillRect(-20, 4, 38, 3);
    c.fillRect(18, -8, 5, 16);
  },
  flame(c, rand) {
    for (let k = 0; k < 24; k++) {
      const a = rand() * 6.28;
      const d = rand() * 17;
      glow(c, Math.cos(a) * d, Math.sin(a) * d, 5 + rand() * 8, Math.round(150 + (1 - d / 17) * 105), 0.55, 0.15);
    }
    glow(c, 0, 0, 14, 255, 0.8);
  },
  shard(c) {
    polygon(c, [[-22, -6], [-4, -13], [21, -3], [12, 9], [-12, 11]], 190);
    polygon(c, [[-22, -6], [-4, -13], [21, -3], [-3, 0]], 255);
  },
  ring(c) {
    const g = c.createRadialGradient(0, 0, 17, 0, 0, 28);
    for (const [at, a] of [[0, 0], [0.62, 0.35], [0.8, 1], [1, 0]]) g.addColorStop(at, `rgba(255,255,255,${a})`);
    c.fillStyle = g;
    c.fillRect(-28, -28, 56, 56);
  },
  crown(c, rand) { // Water thrown up around a hit.
    for (let k = 0; k < 9; k++) {
      const x = -20 + k * 5;
      const h = 12 + rand() * 24;
      const lean = x * 0.35;
      polygon(c, [[x * 0.55 - 2.4, 20], [x + lean, 20 - h], [x * 0.55 + 2.4, 20]], 255, 0.8);
      glow(c, x + lean, 19 - h, 3.6, 255, 0.9, 0.4);
    }
    glow(c, 0, 18, 13, 255, 0.7);
  },
};

export function particleAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELL * 4;
  const c = canvas.getContext('2d');
  NAMES.forEach((name, i) => {
    c.save();
    c.beginPath();
    c.rect((i % 4) * CELL + 1, Math.floor(i / 4) * CELL + 1, CELL - 2, CELL - 2);
    c.clip();
    c.translate((i % 4 + 0.5) * CELL, (Math.floor(i / 4) + 0.5) * CELL);
    PAINT[name](c, dice(i * 977 + 5));
    c.restore();
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false; // Point sprites count from the top, like the canvas.
  return texture;
}
