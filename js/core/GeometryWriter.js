// Collects coloured quads and boxes, then bakes them into one BufferGeometry.
import * as THREE from 'three';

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
    this.indices = [];
  }

  get empty() { return this.indices.length === 0; }

  vertex(x, y, z, nx, ny, nz, color, shade = 1, u = 0, v = 0) {
    const c = typeof color === 'string' ? rgb(color) : color;
    this.position.push(x, y, z);
    this.normal.push(nx, ny, nz);
    this.color.push(c[0] * shade, c[1] * shade, c[2] * shade);
    this.uv.push(u, v);
    return this.position.length / 3 - 1;
  }

  // Corners run counter-clockwise when seen from the front.
  quad(a, b, c, d, n, color, tilesU = 0, tilesV = 0) {
    const i = this.vertex(...a, ...n, color, 1, 0, 0);
    this.vertex(...b, ...n, color, 1, tilesU, 0);
    this.vertex(...c, ...n, color, 1, tilesU, tilesV);
    this.vertex(...d, ...n, color, 1, 0, tilesV);
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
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
    this.quad(p(-X, 0, Z), p(X, 0, Z), p(tx, h, tz), p(-tx, h, tz), n(0, 1), color, tw, tv);
    this.quad(p(X, 0, -Z), p(-X, 0, -Z), p(-tx, h, -tz), p(tx, h, -tz), n(0, -1), color, tw, tv);
    this.quad(p(X, 0, Z), p(X, 0, -Z), p(tx, h, -tz), p(tx, h, tz), n(1, 0), color, td, tv);
    this.quad(p(-X, 0, -Z), p(-X, 0, Z), p(-tx, h, tz), p(-tx, h, -tz), n(-1, 0), color, td, tv);
    this.quad(p(-tx, h, tz), p(tx, h, tz), p(tx, h, -tz), p(-tx, h, -tz), [0, 1, 0], color);
    if (bottom) this.quad(p(-X, 0, -Z), p(X, 0, -Z), p(X, 0, Z), p(-X, 0, Z), [0, -1, 0], color);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.indices);
    g.computeBoundingSphere();
    return g;
  }
}
