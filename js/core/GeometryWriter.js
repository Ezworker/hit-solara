// Collects coloured quads, boxes, cylinders and shells, then bakes them into one BufferGeometry.
import * as THREE from 'three';
import { METRES } from './TextureFactory.js';
import { finishOf, MATTE, OWN_UV, PAINT, PLAIN_SKIN, skinFor, skinOf } from './Surfaces.js';

const colors = new Map();
export function rgb(hex) {
  if (!colors.has(hex)) colors.set(hex, new THREE.Color(hex).toArray());
  return colors.get(hex);
}

const BAY = [3.8, 3.5]; // A window bay in metres. Walls get a whole number of them.
const FACES = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]; // [axis, sign]
const SIGNS = [-1, 1];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// A plain loop: Uint8Array.from() is many times slower, and chunks are built while driving.
function bytes(list, scale) {
  const out = new Uint8Array(list.length);
  for (let i = 0; i < out.length; i++) out[i] = list[i] * scale + 0.5;
  return out;
}

export class GeometryWriter {
  constructor() {
    this.position = [];
    this.normal = [];
    this.color = [];
    this.uv = []; // Window bays along a wall, or lanes across a road.
    this.finish = []; // [roughness, metalness, glow, window seed], see Surfaces.js.
    this.surface = []; // [texture, window style, tile size, ground floor style], see Surfaces.js.
    this.indices = [];
    this.base = MATTE;
    this.skin = null; // Texture for everything that follows. null: whatever suits the colour.
    this.bevel = 0; // Default width of chamfered edges.
    this.round = 0;
    this.seed = 0;
  }

  // From here on: car paint, on sheet metal that is never quite flat.
  polish() {
    this.base = PAINT;
    this.round = 0.14;
  }

  // name: a layer in TextureFactory, or null to go by colour again.
  wear(name) {
    this.skin = name && skinOf(name);
    return this;
  }

  get empty() { return this.indices.length === 0; }

  vertex(x, y, z, nx, ny, nz, color, shade = 1, u = 0, v = 0) {
    const named = typeof color === 'string';
    const c = named ? rgb(color) : color;
    const f = named ? finishOf(color, this.base) : this.base;
    const s = this.skin ?? (named ? skinFor(color) : PLAIN_SKIN);
    this.position.push(x, y, z);
    this.normal.push(nx, ny, nz);
    this.color.push(c[0] * shade, c[1] * shade, c[2] * shade);
    this.uv.push(u, v);
    this.finish.push(f[0], f[1], f[2], this.seed);
    this.surface.push(s[0], s[1], s[2], s[3]);
    return this.position.length / 3 - 1;
  }

  // Corners run counter-clockwise when seen from the front. uv: [u0, v0, u1, v1], from corner a to corner c.
  quad(a, b, c, d, n, color, [u0, v0, u1, v1] = [0, 0, 0, 0], shade = 1) {
    const i = this.vertex(...a, ...n, color, shade, u0, v0);
    this.vertex(...b, ...n, color, shade, u1, v0);
    this.vertex(...c, ...n, color, shade, u1, v1);
    this.vertex(...d, ...n, color, shade, u0, v1);
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  // A triangle or quad between existing vertices, turned to face the way their normals do.
  join(...ids) {
    const at = (list, i) => [list[i * 3], list[i * 3 + 1], list[i * 3 + 2]];
    const [a, b, c, d] = ids.map((i) => at(this.position, i));
    const facing = ids.reduce((sum, i) => { const n = at(this.normal, i); return [sum[0] + n[0], sum[1] + n[1], sum[2] + n[2]]; }, [0, 0, 0]);
    const way = dot(d ? cross(minus(c, a), minus(d, b)) : cross(minus(b, a), minus(c, a)), facing);
    const [p, q, r, s] = way < 0 ? [...ids].reverse() : ids;
    this.indices.push(p, q, r);
    if (s !== undefined) this.indices.push(p, r, s);
  }

  // Box standing on y. taper shrinks the top (1 = straight). slope raises the +Z end by that many metres.
  // windows: style of the window bays, shop: style of the ground floor. bevel: width of the chamfered edges.
  box(x, y, z, w, h, d, color, { yaw = 0, windows = null, shop = windows, skin, taper = 1, taperZ = taper, slope = 0, bottom = false, bevel = this.bevel, top = color } = {}) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const turn = ([lx, ly, lz]) => [lx * c + lz * s, ly, -lx * s + lz * c];
    const half = [w / 2, h, d / 2];
    const b = Math.min(bevel, w * 0.3, h * 0.3, d * 0.3);
    const rows = windows ? Math.max(1, Math.round(h / BAY[1])) : 0;
    const before = this.skin;
    if (windows) {
      const spot = Math.sin(x * 12.9898 + z * 78.233 + y * 3.7) * 43758.5453; // Every building lights its own windows.
      this.seed = 0.02 + (spot - Math.floor(spot)) * 0.98;
    }
    const plain = skin ? skinOf(skin) : before;
    const walls = windows ? skinOf(skin, windows, shop) : plain;
    if (b <= 0 && !this.round) {
      this.block(x, y, z, half[0], h, half[2], c, s, color, top, walls, windows ? skinOf('roof') : plain, windows ? [w, d].map((v) => Math.max(1, Math.round(v / BAY[0]))) : null, rows, taper, taperZ, slope, bottom);
      this.skin = before;
      this.seed = 0;
      return;
    }
    const ids = new Map();
    for (const [axis, sign] of FACES) {
      if (axis === 1 && sign < 0 && !bottom) continue;
      this.skin = axis === 1 ? (windows ? skinOf('roof') : plain) : walls;
      const [across, up] = axis === 0 ? [2, 1] : axis === 1 ? [0, 2] : [0, 1];
      const bays = windows && axis !== 1 ? Math.max(1, Math.round((half[across] * 2) / BAY[0])) : 0;
      const face = [];
      for (const [sa, su] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const at = [0, 0, 0];
        at[axis] = sign;
        at[across] = sa;
        at[up] = su;
        const inset = (k) => (k === axis ? 0 : b);
        const ly = at[1] > 0 ? h - inset(1) : bottom ? inset(1) : 0;
        const t = ly / h;
        const lx = at[0] * (half[0] * (1 + (taper - 1) * t) - inset(0));
        const lz = at[2] * (half[2] * (1 + (taperZ - 1) * t) - inset(2));
        const [px, py, pz] = turn([lx, ly + (lz / d) * slope, lz]);
        const n = [0, 0, 0];
        n[axis] = sign;
        if (this.round) for (const k of [0, 1, 2]) if (k !== axis) n[k] = at[k] * this.round;
        const right = (axis === 0 ? -sign : sign) * sa > 0; // Bays count from left to right as seen from outside.
        const id = this.vertex(x + px, y + py, z + pz, ...turn(unit(n)), axis === 1 ? top : color, 1, right ? bays : 0, su > 0 && bays ? rows : 0);
        face.push(id);
        ids.set(`${axis}${sign}|${at}`, id);
      }
      this.join(...face);
    }
    if (b > 0) this.chamfer(ids);
    this.skin = before;
    this.seed = 0;
  }

  // A box without chamfers, written out straight: chunks hold thousands of these and are built while driving.
  block(x, y, z, X, h, Z, c, s, color, top, walls, roof, bays, rows, taper, taperZ, slope, bottom) {
    const [tx, tz] = [X * taper, Z * taperZ];
    const put = (lx, ly, lz, nx, ny, nz, tone, u, v) => this.vertex(x + lx * c + lz * s, y + ly + (lz / (Z * 2)) * slope, z - lx * s + lz * c, nx, ny, nz, tone, 1, u, v);
    const face = (i) => this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
    this.skin = walls;
    for (let k = 0; k < 4; k++) {
      // Front, back, left, right. (ax, az): bottom corner on the left as seen from outside, (bx, bz) on the right.
      const front = k < 2;
      const sign = k % 2 ? -1 : 1;
      const [ax, az, bx, bz] = front ? [-sign * X, sign * Z, sign * X, sign * Z] : [sign * X, sign * Z, sign * X, -sign * Z];
      const [kx, kz] = [tx / X, tz / Z];
      const [nx, nz] = front ? [sign * s, sign * c] : [sign * c, -sign * s];
      const u = bays ? bays[front ? 0 : 1] : 0;
      const i = put(ax, 0, az, nx, 0, nz, color, 0, 0);
      put(bx, 0, bz, nx, 0, nz, color, u, 0);
      put(bx * kx, h, bz * kz, nx, 0, nz, color, u, rows);
      put(ax * kx, h, az * kz, nx, 0, nz, color, 0, rows);
      face(i);
    }
    this.skin = roof;
    const i = put(-tx, h, tz, 0, 1, 0, top, 0, 0);
    put(tx, h, tz, 0, 1, 0, top, 0, 0);
    put(tx, h, -tz, 0, 1, 0, top, 0, 0);
    put(-tx, h, -tz, 0, 1, 0, top, 0, 0);
    face(i);
    if (!bottom) return;
    const j = put(-X, 0, -Z, 0, -1, 0, color, 0, 0);
    put(X, 0, -Z, 0, -1, 0, color, 0, 0);
    put(X, 0, Z, 0, -1, 0, color, 0, 0);
    put(-X, 0, Z, 0, -1, 0, color, 0, 0);
    face(j);
  }

  // Joins the inset faces of a box with sloping strips. They share the faces' corners, so they cost no vertices.
  chamfer(ids) {
    const at = (axis, corner) => ids.get(`${axis}${corner[axis]}|${corner}`);
    for (const [a, b, along] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) {
      for (const sa of SIGNS) for (const sb of SIGNS) {
        const [one, two] = SIGNS.map((side) => { const k = [0, 0, 0]; k[a] = sa; k[b] = sb; k[along] = side; return k; });
        const strip = [at(a, one), at(a, two), at(b, two), at(b, one)];
        if (!strip.includes(undefined)) this.join(...strip);
      }
    }
    for (const sx of SIGNS) for (const sy of SIGNS) for (const sz of SIGNS) {
      const corner = [0, 1, 2].map((axis) => at(axis, [sx, sy, sz]));
      if (!corner.includes(undefined)) this.join(...corner);
    }
  }

  // Round post from point a to point b. r0, r1: radius at each end. caps: close the b end.
  tube(a, b, r0, r1, color, { sides = 8, caps = true, smooth = true, skin } = {}) {
    const before = this.skin;
    if (skin) this.wear(skin);
    const axis = unit(minus(b, a));
    const side = unit(cross(axis, Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const other = cross(axis, side);
    const around = (k) => { const t = (k / sides) * Math.PI * 2; return [0, 1, 2].map((i) => side[i] * Math.cos(t) + other[i] * Math.sin(t)); };
    const ring = [];
    const [tile, length] = [skin ? METRES[skin] : 1, Math.hypot(...minus(b, a))];
    const rows = Math.max(1, Math.round((Math.max(r0, r1) * Math.PI * 2) / tile)); // Whole tiles, so the seam never shows.
    const from = dot(a, axis) / tile;
    for (let k = 0; k < sides; k++) {
      const [n0, n1] = [around(k), around(k + 1)];
      const flat = smooth ? null : around(k + 0.5);
      const put = (p, r, n, u, v) => {
        const id = this.vertex(...p.map((q, i) => q + n[i] * r), ...(flat ?? n), color, 1, (u / sides) * rows, from + v);
        if (skin) this.surface[id * 4 + 3] = OWN_UV;
        return id;
      };
      this.join(put(a, r0, n0, k, 0), put(a, r0, n1, k + 1, 0), put(b, r1, n1, k + 1, length / tile), put(b, r1, n0, k, length / tile));
      if (caps) ring.push(this.vertex(...b.map((v, i) => v + n0[i] * r1), ...axis, color));
    }
    for (let k = 1; k < ring.length - 1; k++) this.join(ring[0], ring[k], ring[k + 1]);
    this.skin = before;
  }

  // A limb, a trunk, a ponytail: one smooth skin through points [x, y, z, radius], mostly upright. color: a hex or
  // (segment) => hex. cap: rounds off the far end.
  pipe(points, color, { sides = 9, skin = null, cap = true } = {}) {
    const end = points[points.length - 1];
    const all = cap ? [...points, [end[0], end[1], end[2], 0]] : points;
    const rows = all.map(([x, y, z, r]) => Array.from({ length: sides + 1 }, (_, k) => {
      const a = (k / sides) * Math.PI * 2;
      return [x + Math.sin(a) * r, y, z + Math.cos(a) * r];
    }));
    const before = this.skin;
    if (skin) this.wear(skin);
    const tile = skin ? METRES[skin] : 1;
    const around = Math.max(1, Math.round((Math.max(...points.map((p) => p[3])) * Math.PI * 2) / tile));
    this.sheet(rows, typeof color === 'function' ? color : () => color, (i) => {
      const [a, b] = [all[i], all[Math.min(i + 1, points.length - 1)]];
      return cap && i === points.length - 1 ? [end[0] * 2 - all[i - 1][0], end[1] * 2 - all[i - 1][1], end[2]].map((v, k) => (k === 1 ? all[i - 1][1] : v)) : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    }, skin ? (i, k) => [(k / sides) * around, all[i][1] / tile] : null);
    this.skin = before;
  }

  // Sheet metal: a grid of points, rows[i][j] = [x, y, z], with smooth normals. paint(i, j) colours the patch
  // between rows i and i + 1. Where neighbouring patches differ in colour the edge stays sharp.
  // outward: a point inside the shell, or one for each row, so every patch faces away from it. uv(i, j): where the texture goes, when
  // laying it by position would smear it over the curves.
  sheet(rows, paint, outward, uv = null) {
    const n = rows[0].length;
    const faces = [];
    const normals = rows.map((row) => row.map(() => [0, 0, 0]));
    for (let i = 0; i < rows.length - 1; i++) {
      for (let j = 0; j < n - 1; j++) {
        const at = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
        const [a, b, c, d] = at.map(([r, k]) => rows[r][k]);
        let normal = cross(minus(c, a), minus(d, b)); // Longer for bigger patches, so those decide the shading.
        const middle = [0, 1, 2].map((k) => (a[k] + b[k] + c[k] + d[k]) / 4);
        if (dot(normal, minus(middle, typeof outward === 'function' ? outward(i) : outward)) < 0) normal = normal.map((v) => -v);
        if (Math.hypot(...normal) < 1e-7) continue;
        const color = paint(i, j);
        if (!color) continue;
        faces.push({ at, color });
        for (const [r, k] of at) for (const m of [0, 1, 2]) normals[r][k][m] += normal[m];
      }
    }
    const made = new Map();
    for (const { at, color } of faces) {
      this.join(...at.map(([r, k]) => {
        const key = `${r},${k},${color}`;
        if (!made.has(key)) made.set(key, this.vertex(...rows[r][k], ...unit(normals[r][k]), color, 1, ...(uv?.(r, k) ?? [0, 0])));
        return made.get(key);
      }));
    }
    if (uv) for (const id of made.values()) this.surface[id * 4 + 3] = OWN_UV;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('finish', new THREE.BufferAttribute(bytes(this.finish, 255), 4, true));
    g.setAttribute('surface', new THREE.BufferAttribute(bytes(this.surface, 1), 4));
    g.setIndex(this.indices);
    g.computeBoundingSphere();
    return g;
  }
}

// One mesh of a model. build(writer) draws it.
export function part(material, name, build) {
  const w = new GeometryWriter();
  w.bevel = 0.025;
  build(w);
  const mesh = new THREE.Mesh(w.build(), material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function pivot(name, x, y, z, ...children) {
  const node = new THREE.Group();
  node.name = name;
  node.position.set(x, y, z);
  if (children.length) node.add(...children);
  return node;
}
