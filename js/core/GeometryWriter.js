// Collects coloured quads and boxes, then bakes them into one BufferGeometry.
import * as THREE from 'three';
import { finishOf, MATTE, PAINT } from './Surfaces.js';

const colors = new Map();
function rgb(hex) {
  if (!colors.has(hex)) colors.set(hex, new THREE.Color(hex).toArray());
  return colors.get(hex);
}

// Facade tile size in metres. UV (0,0) is plain wall, used wherever windows are off.
const TILE = [3.8, 3.5];

export class GeometryWriter {
  constructor() {
    this.position = [];
    this.normal = [];
    this.color = [];
    this.uv = [];
    this.finish = []; // [roughness, metalness, glow, window seed], see Surfaces.js.
    this.indices = [];
    this.base = MATTE;
    this.round = 0;
    this.seed = 0;
  }

  // From here on: car paint, with box edges that catch the light as if they were curved.
  polish() {
    this.base = PAINT;
    this.round = 0.32;
  }

  get empty() { return this.indices.length === 0; }

  vertex(x, y, z, nx, ny, nz, color, shade = 1, u = 0, v = 0) {
    const c = typeof color === 'string' ? rgb(color) : color;
    this.position.push(x, y, z);
    this.normal.push(nx, ny, nz);
    this.color.push(c[0] * shade, c[1] * shade, c[2] * shade);
    this.uv.push(u, v);
    const [rough, metal, glow] = typeof color === 'string' ? finishOf(color, this.base) : this.base;
    this.finish.push(rough, metal, glow, this.seed);
    return this.position.length / 3 - 1;
  }

  // Corners run counter-clockwise when seen from the front. middle: centre of a polished box, or nothing.
  quad(a, b, c, d, n, color, tilesU = 0, tilesV = 0, middle = null) {
    const facing = middle ? (p) => this.bend(p, n, middle) : () => n;
    const i = this.vertex(...a, ...facing(a), color, 1, 0, 0);
    this.vertex(...b, ...facing(b), color, 1, tilesU, 0);
    this.vertex(...c, ...facing(c), color, 1, tilesU, tilesV);
    this.vertex(...d, ...facing(d), color, 1, 0, tilesV);
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  // The face direction, leaning out toward this corner.
  bend(p, n, middle) {
    const out = p.map((v, k) => v - middle[k]);
    const l = Math.hypot(...out) || 1;
    const lean = n.map((v, k) => v + (out[k] / l) * this.round);
    const m = Math.hypot(...lean);
    return lean.map((v) => v / m);
  }

  // Box standing on y. taper shrinks the top (1 = straight). slope raises the +Z end by that many metres.
  box(x, y, z, w, h, d, color, { yaw = 0, windows = false, taper = 1, taperZ = taper, slope = 0, bottom = false } = {}) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const p = (lx, ly, lz) => [x + lx * c + lz * s, y + ly + (lz / d) * slope, z - lx * s + lz * c];
    const n = (lx, lz) => [lx * c + lz * s, 0, -lx * s + lz * c];
    const X = w / 2;
    const Z = d / 2;
    const tx = X * taper;
    const tz = Z * taperZ;
    const tv = windows ? Math.max(1, Math.round(h / TILE[1])) : 0;
    const tw = windows ? Math.max(1, Math.round(w / TILE[0])) : 0;
    const td = windows ? Math.max(1, Math.round(d / TILE[0])) : 0;
    const middle = this.round ? [x, y + h / 2, z] : null;
    // Every building lights its own windows.
    const spot = Math.sin(x * 12.9898 + z * 78.233 + y * 3.7) * 43758.5453;
    this.seed = windows ? 0.02 + (spot - Math.floor(spot)) * 0.98 : 0;
    this.quad(p(-X, 0, Z), p(X, 0, Z), p(tx, h, tz), p(-tx, h, tz), n(0, 1), color, tw, tv, middle);
    this.quad(p(X, 0, -Z), p(-X, 0, -Z), p(-tx, h, -tz), p(tx, h, -tz), n(0, -1), color, tw, tv, middle);
    this.quad(p(X, 0, Z), p(X, 0, -Z), p(tx, h, -tz), p(tx, h, tz), n(1, 0), color, td, tv, middle);
    this.quad(p(-X, 0, -Z), p(-X, 0, Z), p(-tx, h, tz), p(-tx, h, -tz), n(-1, 0), color, td, tv, middle);
    this.quad(p(-tx, h, tz), p(tx, h, tz), p(tx, h, -tz), p(-tx, h, -tz), [0, 1, 0], color, 0, 0, middle);
    if (bottom) this.quad(p(-X, 0, -Z), p(X, 0, -Z), p(X, 0, Z), p(-X, 0, Z), [0, -1, 0], color, 0, 0, middle);
    this.seed = 0;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('finish', new THREE.BufferAttribute(Uint8Array.from(this.finish, (v) => Math.round(v * 255)), 4, true));
    g.setIndex(this.indices);
    g.computeBoundingSphere();
    return g;
  }
}
