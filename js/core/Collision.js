// 2D oriented-box collision with a vertical range. No Three.js dependency.
// Yaw follows Three.js: local X = (cos, -sin), local Z = (sin, cos) in world XZ.
const CELL = 25;

export function makeBox(x, z, halfW, halfD, y0, y1, yaw = 0) {
  // off: switched-off collider. soft: only blocks the camera. prop: set on breakable props.
  return { x, z, hw: halfW, hd: halfD, y0, y1, c: Math.cos(yaw), s: Math.sin(yaw), stamp: 0, off: false, soft: false, prop: null };
}

// Pushes box a out of box b. Writes the direction and depth to out.
export function boxVsBox(a, b, out) {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  let best = Infinity;
  for (let i = 0; i < 4; i++) {
    const o = i < 2 ? a : b;
    const nx = i % 2 ? o.s : o.c;
    const nz = i % 2 ? o.c : -o.s;
    const ra = a.hw * Math.abs(nx * a.c - nz * a.s) + a.hd * Math.abs(nx * a.s + nz * a.c);
    const rb = b.hw * Math.abs(nx * b.c - nz * b.s) + b.hd * Math.abs(nx * b.s + nz * b.c);
    const d = dx * nx + dz * nz;
    const overlap = ra + rb - Math.abs(d);
    if (overlap <= 0) return false;
    if (overlap < best) {
      const sign = d < 0 ? -1 : 1;
      best = overlap;
      out.nx = nx * sign;
      out.nz = nz * sign;
      out.depth = overlap;
    }
  }
  return true;
}

export function circleVsBox(x, z, r, b, out) {
  const dx = x - b.x;
  const dz = z - b.z;
  const lx = dx * b.c - dz * b.s;
  const lz = dx * b.s + dz * b.c;
  const px = Math.max(-b.hw, Math.min(b.hw, lx));
  const pz = Math.max(-b.hd, Math.min(b.hd, lz));
  let nx = lx - px;
  let nz = lz - pz;
  const dist = Math.hypot(nx, nz);
  if (dist >= r) return false;
  if (dist > 1e-6) {
    nx /= dist;
    nz /= dist;
    out.depth = r - dist;
  } else if (b.hw - Math.abs(lx) < b.hd - Math.abs(lz)) {
    nx = lx < 0 ? -1 : 1;
    nz = 0;
    out.depth = b.hw - Math.abs(lx) + r;
  } else {
    nx = 0;
    nz = lz < 0 ? -1 : 1;
    out.depth = b.hd - Math.abs(lz) + r;
  }
  out.nx = nx * b.c + nz * b.s;
  out.nz = -nx * b.s + nz * b.c;
  return true;
}

// Fraction (0..1) along a segment at which it enters the box, or 1 if it misses.
export function segmentVsBox(ox, oy, oz, dx, dy, dz, b) {
  const rx = ox - b.x;
  const rz = oz - b.z;
  let near = 0;
  let far = 1;
  for (let axis = 0; axis < 3; axis++) {
    let o, d, lo, hi;
    if (axis === 0) { o = rx * b.c - rz * b.s; d = dx * b.c - dz * b.s; lo = -b.hw; hi = b.hw; }
    else if (axis === 1) { o = oy; d = dy; lo = b.y0; hi = b.y1; }
    else { o = rx * b.s + rz * b.c; d = dx * b.s + dz * b.c; lo = -b.hd; hi = b.hd; }
    if (Math.abs(d) < 1e-8) {
      if (o < lo || o > hi) return 1;
      continue;
    }
    const t1 = (lo - o) / d;
    const t2 = (hi - o) / d;
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
    if (near > far) return 1;
  }
  return near;
}

const rayBoxes = [];
const cellKey = (cx, cz) => (cx + 512) * 1024 + cz + 512;

// Spatial hash of static boxes, added and removed per owner (one owner per chunk).
export class ColliderGrid {
  constructor() {
    this.cells = new Map();
    this.owners = new Map();
    this.stamp = 0;
  }

  add(owner, boxes) {
    this.remove(owner);
    const keys = new Set();
    for (const b of boxes) {
      const ex = b.hw * Math.abs(b.c) + b.hd * Math.abs(b.s);
      const ez = b.hw * Math.abs(b.s) + b.hd * Math.abs(b.c);
      for (let cx = Math.floor((b.x - ex) / CELL); cx <= Math.floor((b.x + ex) / CELL); cx++) {
        for (let cz = Math.floor((b.z - ez) / CELL); cz <= Math.floor((b.z + ez) / CELL); cz++) {
          const key = cellKey(cx, cz);
          if (!this.cells.has(key)) this.cells.set(key, []);
          this.cells.get(key).push({ owner, box: b });
          keys.add(key);
        }
      }
    }
    this.owners.set(owner, keys);
  }

  remove(owner) {
    for (const key of this.owners.get(owner) ?? []) {
      const kept = this.cells.get(key).filter((entry) => entry.owner !== owner);
      if (kept.length) this.cells.set(key, kept);
      else this.cells.delete(key);
    }
    this.owners.delete(owner);
  }

  // How far (0..1) a segment gets before something solid blocks it. Foliage and thin props do not count.
  raycast(ox, oy, oz, dx, dy, dz) {
    const length = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(length / 14));
    let best = 1;
    for (let k = 0; k < steps; k++) {
      const mid = (k + 0.5) / steps;
      this.query(ox + dx * mid, oz + dz * mid, length / steps / 2 + 0.5, rayBoxes);
      for (const b of rayBoxes) {
        if (b.prop || (b.soft && b.hw < 3)) continue;
        best = Math.min(best, segmentVsBox(ox, oy, oz, dx, dy, dz, b));
      }
      if (best < (k + 1) / steps) break;
    }
    return best;
  }

  // Fills out with boxes from every cell within r. The caller does the exact test.
  query(x, z, r, out) {
    out.length = 0;
    const stamp = ++this.stamp;
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
      for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
        const cell = this.cells.get(cellKey(cx, cz));
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          const { box } = cell[i];
          if (box.off || box.stamp === stamp) continue;
          box.stamp = stamp;
          out.push(box);
        }
      }
    }
    return out;
  }
}
