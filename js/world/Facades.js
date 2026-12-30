// Gives plain building blocks a silhouette: cornices, parapets, balconies, awnings and whatever stands on the roof.
// Purely visual. The solid blocks from WorldMap and Landmarks still decide what you can bump into.
// Everything is written into the chunk's own mesh, so none of it costs a draw call.
import { quarterTurn } from './Landmarks.js';

const STEEL = '#6a7177';
const DARK = '#2b2f34';

// The same building gets the same details on every visit.
function chances(x, z) {
  let a = (Math.imul(Math.round(x * 10) + 7919, 73856093) ^ Math.imul(Math.round(z * 10) + 104729, 19349663)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Writes parts in a building's own space: x along the front, z out of it, y up from its base.
class Site {
  constructor(out, block) {
    const { x, y, z, w, h, d, front = 0 } = block;
    Object.assign(this, { out, x, y, z, h, turn: front, rand: chances(x, z), w: front % 2 ? d : w, d: front % 2 ? w : d });
  }

  at(lx, y, lz) {
    const [ox, oz] = quarterTurn(lx, lz, this.turn);
    return [this.x + ox, this.y + y, this.z + oz];
  }

  box(lx, y, lz, w, h, d, color, options) {
    const { turn, out } = this;
    const [x, py, z] = this.at(lx, y, lz);
    out.box(x, py, z, turn % 2 ? d : w, h, turn % 2 ? w : d, color, options);
  }

  tube(a, b, r0, r1, color, options) {
    this.out.tube(this.at(...a), this.at(...b), r0, r1, color, options);
  }

  // Four corners in local space, seen from the front.
  slab(a, b, c, d, color, skin) {
    const p = [a, b, c, d].map((v) => this.at(...v));
    const [u, v] = [[0, 1, 2].map((k) => p[2][k] - p[0][k]), [0, 1, 2].map((k) => p[3][k] - p[1][k])];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    this.out.wear(skin ?? null);
    this.out.quad(...p, n.map((k) => k / l), color);
    this.out.wear(null);
  }

  // Pitched roof with the ridge running along the front. over: how far the eaves stick out.
  gable(y, w, d, rise, over, color, skin, wall) {
    const [X, Z] = [w / 2 + over, d / 2 + over];
    const low = y - (rise * over) / (d / 2);
    const t = 0.16;
    this.slab([-X, low, Z], [X, low, Z], [X, y + rise, 0], [-X, y + rise, 0], color, skin);
    this.slab([X, low, -Z], [-X, low, -Z], [-X, y + rise, 0], [X, y + rise, 0], color, skin);
    this.box(0, low - t, Z - 0.05, X * 2, t + 0.04, 0.1, DARK, { skin: 'planks' });
    this.box(0, low - t, -Z + 0.05, X * 2, t + 0.04, 0.1, DARK, { skin: 'planks' });
    this.box(0, y + rise - 0.06, 0, X * 2, 0.14, 0.3, color, { skin });
    for (const s of [1, -1]) {
      const x = (w / 2) * s;
      const e = d / 2;
      // Gable ends: the wall going up to the ridge, then the underside of the overhang.
      if (s > 0) this.slab([x, y, e], [x, y, -e], [x, y + rise, 0], [x, y + rise, 0], wall, 'planks');
      else this.slab([x, y, -e], [x, y, e], [x, y + rise, 0], [x, y + rise, 0], wall, 'planks');
    }
  }

  // Folded canvas over a shop front.
  awning(lx, y, lz, w, depth, color, stripe) {
    const bands = Math.max(2, Math.round(w / 0.9));
    for (let k = 0; k < bands; k++) {
      const [x0, x1] = [k, k + 1].map((n) => lx - w / 2 + (n / bands) * w);
      const c = k % 2 ? stripe : color;
      this.slab([x0, y - 0.55, lz + depth], [x1, y - 0.55, lz + depth], [x1, y, lz], [x0, y, lz], c);
      this.slab([x0, y - 0.78, lz + depth], [x1, y - 0.78, lz + depth], [x1, y - 0.55, lz + depth], [x0, y - 0.55, lz + depth], c);
    }
    this.slab([lx + w / 2, y - 0.57, lz + depth], [lx - w / 2, y - 0.57, lz + depth], [lx - w / 2, y - 0.02, lz], [lx + w / 2, y - 0.02, lz], stripe);
  }

  balcony(lx, y, lz, w, depth, color, rail) {
    this.box(lx, y - 0.16, lz + depth / 2, w, 0.16, depth, color);
    this.box(lx, y + 0.86, lz + depth - 0.05, w, 0.07, 0.07, rail);
    this.box(lx, y + 0.1, lz + depth - 0.05, w, 0.62, 0.035, '#5d7f96');
    for (const s of [-1, 1]) this.box(lx + s * (w / 2 - 0.04), y, lz + depth / 2, 0.06, 0.93, depth - 0.04, rail);
  }

  airUnit(lx, y, lz, size = 1) {
    this.box(lx, y, lz, 1.7 * size, 0.18, 1.5 * size, DARK);
    this.box(lx, y + 0.18, lz, 1.5 * size, 1.05 * size, 1.3 * size, '#b4b9bc', { skin: 'panel' });
    this.tube([lx, y + 0.18 + 1.05 * size, lz], [lx, y + 0.3 + 1.05 * size, lz], 0.48 * size, 0.44 * size, '#33383d', { sides: 8 });
  }

  vent(lx, y, lz, h = 1.2) {
    this.tube([lx, y, lz], [lx, y + h, lz], 0.2, 0.2, '#9aa1a8', { sides: 7 });
    this.tube([lx, y + h, lz], [lx, y + h + 0.24, lz], 0.36, 0.14, '#7f868c', { sides: 7 });
  }

  waterTower(lx, y, lz, tank) {
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) this.box(lx + sx * 0.95, y, lz + sz * 0.95, 0.16, 2.6, 0.16, STEEL);
    this.box(lx, y + 1.2, lz, 2, 0.1, 0.1, STEEL);
    this.box(lx, y + 2.5, lz, 2.5, 0.16, 2.5, STEEL);
    this.tube([lx, y + 2.66, lz], [lx, y + 5.1, lz], 1.32, 1.25, tank, { sides: 10, skin: 'planks', caps: false });
    this.tube([lx, y + 5.1, lz], [lx, y + 6.2, lz], 1.48, 0.06, '#5f4a40', { sides: 10, caps: false });
  }

  // A low wall around the roof.
  parapet(y, w, d, h, color, skin, t = 0.3) {
    for (const s of [-1, 1]) {
      this.box(0, y, s * (d / 2 - t / 2), w, h, t, color, { skin });
      this.box(s * (w / 2 - t / 2), y, 0, t, h, d - t * 2, color, { skin });
    }
  }

  // Somewhere free on a roof that is w by d.
  spot(w, d, edge = 1.6) {
    return [(this.rand() - 0.5) * Math.max(0, w - edge * 2), (this.rand() - 0.5) * Math.max(0, d - edge * 2)];
  }
}

// full: everything. Otherwise only what shows from far away.
const STYLES = {
  // Coral Strip: stepped crowns, sun-shade ledges, a neon fin, balconies and striped awnings.
  deco(s, { h, wall, structure, accent }, full) {
    const { w, d, rand } = s;
    const front = d / 2;
    s.box(0, 0, front + 0.22, 1.5, h + 2.6, 0.5, structure, { skin: 'flutes' });
    for (const x of [-0.95, 0.95]) s.box(x, 4.4, front + 0.16, 0.16, h - 2.4, 0.34, accent);
    for (const [k, share] of [[0, 0.62], [1, 0.42], [2, 0.22]]) {
      for (const side of full ? [1, -1] : [1]) s.box(0, h + 0.7 + k * 0.8, side * (front - 0.3), w * share, 0.8, 0.5, k % 2 ? structure : wall, { skin: 'stucco' });
    }
    s.box(0, h + 3.1, front - 0.3, w * 0.24, 0.16, 0.6, accent);
    if (!full) return;
    s.parapet(h + 0.7, w, d, 0.75, wall, 'stucco');
    const floors = Math.floor(h / 3.5);
    for (let f = 2; f < floors; f += floors > 8 ? 3 : 2) {
      const y = (f * h) / floors;
      s.box(0, y - 0.06, 0, w + 0.7, 0.2, d + 0.7, structure, { skin: 'stucco', bottom: true });
    }
    for (const side of [-1, 1]) { // Rounded shoulders.
      s.tube([side * (w / 2 - 0.2), 4, front - 0.2], [side * (w / 2 - 0.2), h + 1.3, front - 0.2], 0.62, 0.62, wall, { sides: 8, skin: 'flutes' });
      const at = side * (w * 0.32);
      for (let f = 1; f < Math.min(floors, 7); f++) if ((f + (side > 0 ? 1 : 0)) % 2) s.balcony(at, (f * h) / floors + 0.02, front, Math.min(3.2, w * 0.24), 1.1, structure, wall);
    }
    s.awning(-w * 0.28, 3.55, front, w * 0.34, 1.5, accent, '#faf5ec');
    s.awning(w * 0.28, 3.55, front, w * 0.34, 1.5, accent, '#faf5ec');
    const [px, pz] = s.spot(w * 0.3, d * 0.3);
    s.vent(w * 0.38, h + 0.7, pz);
    s.airUnit(-w * 0.38, h + 0.7, d * 0.28, 0.9);
    s.airUnit(w * 0.4, h + 0.7, -d * 0.36, 0.8);
    if (rand() < 0.35) s.waterTower(px * 0.4, h * 1.22 + 1.2, 0, structure);
  },

  // Bayview Core: steel fins, a stone base with a gold canopy, plant rooms and masts.
  tower(s, { h, base, wall, structure, accent, upper, crown }, full) {
    const { w, d, rand } = s;
    const [bw, bd] = [w * 0.88, d * 0.88];
    const [uw, ud] = [w * 0.66, d * 0.66];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box(sx * (bw / 2 - 0.1), base, sz * (bd / 2 - 0.1), 0.9, upper - base + 1.4, 0.9, structure, { skin: 'panel' });
    s.box(0, crown, 0, uw + 0.6, 0.6, ud + 0.6, structure, { skin: 'panel' });
    const mast = 7 + rand() * 9;
    s.tube([uw * 0.1, crown + 3, 0], [uw * 0.1, crown + 3 + mast, 0], 0.2, 0.05, STEEL, { sides: 5 });
    s.box(uw * 0.1, crown + 3 + mast, 0, 0.22, 0.22, 0.22, '#d7281f');
    if (!full) return;
    s.box(0, base - 0.5, 0, w + 0.6, 0.6, d + 0.6, structure, { skin: 'stone', bottom: true });
    s.parapet(base + 0.1, w, d, 0.8, structure, 'stone', 0.4);
    s.parapet(upper, bw, bd, 1.1, structure, 'panel', 0.24);
    const ribs = Math.max(2, Math.round(bw / 5));
    for (let k = 1; k < ribs; k++) for (const sz of [-1, 1]) s.box(-bw / 2 + (k / ribs) * bw, base, sz * (bd / 2 + 0.08), 0.22, upper - base, 0.34, structure);
    const deep = Math.max(2, Math.round(bd / 5));
    for (let k = 1; k < deep; k++) for (const sx of [-1, 1]) s.box(sx * (bw / 2 + 0.08), base, -bd / 2 + (k / deep) * bd, 0.34, upper - base, 0.22, structure);
    // Entrance.
    s.box(0, 3.5, d / 2 + 1, Math.min(9, w * 0.5), 0.28, 2.4, structure, { bottom: true });
    s.box(0, 3.5, d / 2 + 2.2, Math.min(9, w * 0.5) + 0.06, 0.3, 0.08, accent);
    s.box(0, base - 1.3, d / 2 + 0.06, Math.min(7, w * 0.4), 0.7, 0.14, accent);
    for (const sx of [-1, 1]) {
      const [x, z] = s.spot(uw * 0.4, ud * 0.6, 1);
      s.airUnit(sx * uw * 0.27 + x * 0.2, crown + 0.6, z, 1.15);
      s.airUnit(sx * (bw / 2 - 1.3), upper, z * 1.2, 0.95);
    }
    s.tube([0, upper, bd / 2 - 1.5], [0, upper + 2, bd / 2 - 1.5], 1.05, 0.9, '#9aa1a8', { sides: 10 });
  },

  // Port warehouses: ridge vents, roller doors, downpipes and hazard paint.
  shed(s, { h, structure, accent, vent }, full) {
    const { w, d, rand } = s;
    s.box(0, h + 1.05, 0, w * 0.7, 0.55, Math.min(2, d * 0.14), structure, { skin: 'corrugated' });
    if (!full) return;
    s.box(0, h - 0.1, 0, w + 0.5, 0.26, d + 0.5, structure, { bottom: true });
    const doors = Math.max(1, Math.floor(w / 6.5));
    for (let k = 0; k < doors; k++) {
      const x = ((k + 0.5) / doors - 0.5) * w;
      s.box(x, 0, d / 2 + 0.05, 3.9, 4.1, 0.16, structure);
      s.box(x, 0, d / 2 + 0.12, 3.5, 3.8, 0.12, '#8f979e', { skin: 'siding' });
      s.box(x, 4.1, d / 2 + 0.5, 4.2, 0.12, 1.1, accent, { bottom: true });
      for (const sx of [-1.95, 1.95]) s.box(x + sx, 0, d / 2 + 0.3, 0.24, 1, 0.24, accent);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.tube([sx * (w / 2 - 0.3), 0, sz * (d / 2 + 0.12)], [sx * (w / 2 - 0.3), h, sz * (d / 2 + 0.12)], 0.09, 0.09, STEEL, { sides: 5, caps: false });
    for (let k = 0; k < 3; k++) s.vent((k - 1) * w * 0.3, h, d * 0.36, 1 + rand() * 0.6);
    s.airUnit(w * 0.3, h, -d * 0.38);
    if (vent) {
      s.tube([-w * 0.34, h, -d * 0.36], [-w * 0.34, h + 5, -d * 0.36], 0.42, 0.34, '#5b4a40', { sides: 9, skin: 'corrugated' });
      s.tube([-w * 0.34, h + 4.2, -d * 0.36], [-w * 0.34, h + 4.6, -d * 0.36], 0.46, 0.46, accent, { sides: 9 });
    }
  },

  // A shipping container: corner posts, and doors with locking bars at one end.
  container(s, { h }, full) {
    if (!full) return;
    const { w, d } = s;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box(sx * (w / 2 - 0.08), 0, sz * (d / 2 - 0.08), 0.2, h, 0.2, '#3b3e43');
    for (const z of [-0.5, 0.5]) s.box(w / 2 + 0.03, 0.12, z, 0.05, h - 0.24, 0.05, '#c9ced3');
    s.box(w / 2 + 0.01, 0.1, 0, 0.03, h - 0.2, 0.05, '#1b1d20');
  },

  // Driftwood Key: flat eaves, a shaded porch, a painted door and a sun-faded sign.
  motel(s, { h, structure, accent }, full) {
    const { w, d, rand } = s;
    if (!full) return;
    const front = d / 2;
    const bright = accent[rand() < 0.65 ? 0 : 1];
    s.box(0, h + 0.33, 0, w * 0.96, 0.22, d * 0.96, structure, { skin: 'stucco' });
    s.box(0, h - 0.02, front + 0.2, w * 1.06, 0.18, 0.12, bright);
    s.box(0, 2.72, front + 0.85, w * 1.02, 0.14, 1.7, structure, { skin: 'planks', bottom: true });
    const posts = Math.max(2, Math.round(w / 4));
    for (let k = 0; k <= posts; k++) s.box(((k / posts) - 0.5) * w * 0.98, 0, front + 1.6, 0.13, 2.74, 0.13, '#f1ece2');
    s.box(w * 0.04, 0, front + 0.05, 1.05, 2.2, 0.1, bright);
    s.box(w * 0.04, 2.2, front + 0.06, 1.25, 0.12, 0.12, '#f1ece2');
    if (h > 4) for (let k = 0; k < 2; k++) s.balcony((k - 0.5) * w * 0.5, h - 2.55, front, w * 0.4, 1.3, structure, '#f1ece2');
    s.box(-w / 2 - 0.25, 1.3, -d * 0.2, 0.5, 0.42, 0.7, '#b4b9bc'); // Window air conditioner.
    s.vent(w * 0.3, h + 0.5, -d * 0.2, 0.7);
    s.airUnit(-w * 0.26, h + 0.5, -d * 0.14, 0.8);
    if (rand() < 0.3) s.waterTower(w * 0.2, h + 0.5, d * 0.12, structure);
    else if (rand() < 0.5) {
      for (const x of [-1.2, 1.2]) s.box(x, h + 0.5, front - 0.5, 0.1, 1.5, 0.1, STEEL);
      s.box(0, h + 1.1, front - 0.45, 3.4, 1.1, 0.14, bright);
      s.box(0, h + 1.5, front - 0.36, 2.6, 0.24, 0.04, '#faf5ec');
    }
  },

  // Riverbend cabins: pitched roofs, a porch with a lantern, a stone chimney.
  cabin(s, { h, structure, accent, roof }, full) {
    const { w, d, rand } = s;
    const red = rand() < 0.4;
    s.gable(h, w, d, 1.9 + d * 0.08, 0.6, red ? accent : roof, red ? 'corrugated' : 'planks', structure);
    s.box(w * 0.3, h, -d * 0.18, 0.9, 3.1, 0.8, '#8b847a', { skin: 'stone' });
    if (!full) return;
    s.box(w * 0.3, h + 3.1, -d * 0.18, 1.1, 0.16, 1, '#5f5a54');
    const front = d / 2;
    s.box(0, 0, front + 1, w * 0.9, 0.16, 2, structure, { skin: 'planks' });
    s.slab([-w * 0.5, 2.35, front + 2.2], [w * 0.5, 2.35, front + 2.2], [w * 0.5, 2.85, front], [-w * 0.5, 2.85, front], roof, 'planks');
    s.slab([w * 0.5, 2.31, front + 2.2], [-w * 0.5, 2.31, front + 2.2], [-w * 0.5, 2.81, front], [w * 0.5, 2.81, front], structure, 'planks');
    for (const x of [-0.46, -0.16, 0.16, 0.46]) s.box(x * w, 0.1, front + 1.95, 0.16, 2.3, 0.16, structure, { skin: 'bark' });
    s.box(0, 0.12, front + 0.05, 1, 2.05, 0.1, accent, { skin: 'planks' });
    s.box(0.85, 1.75, front + 0.14, 0.16, 0.26, 0.16, '#fff0c4');
    s.box(0.85, 2.01, front + 0.14, 0.22, 0.06, 0.22, DARK);
    for (const side of [-1, 1]) for (const z of [-1, 1]) s.box(side * (w / 2), 0, z * (d / 2), 0.3, h, 0.3, structure, { skin: 'bark' });
  },

  // Everything else that is hand-placed: just a tidy edge and something on the roof.
  roofline(s, { h, structure, edge }, full) {
    if (!full) return;
    const { w, d } = s;
    if (edge) s.parapet(h, w, d, 0.6, structure, 'concrete', 0.26);
    const [x, z] = s.spot(w * 0.7, d * 0.7);
    s.airUnit(x, h, z);
    s.vent(-x * 0.7, h, -z);
  },
};

// block.dress = { style, ...colours and heights }
export function dressBlock(out, block, full) {
  const { style, ...look } = block.dress;
  STYLES[style](new Site(out, block), { h: block.h, ...look }, full);
}

// --- Piers and docks ---------------------------------------------------------------

const TIMBER = '#6b5136';

// Pilings, rails, bumpers and cleats along one stretch of a timber pier. mx, my, mz: middle of its deck.
export function dressPier(out, { road, a, b }, mx, my, mz, bed, yaw, length) {
  const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
  const at = (side, along, y) => [mx + fz * side + fx * along, y, mz - fx * side + fz * along];
  const half = road.half;
  const wide = half > 3;
  const index = road.samples.indexOf(a);
  for (const side of [-1, 1]) {
    const edge = side * (half - 0.05);
    out.tube(at(edge, 0, bed - 0.5), at(edge, 0, my + (wide ? 0.75 : 0.5)), 0.24, 0.2, TIMBER, { sides: 8, skin: 'bark' });
    out.tube(at(edge, 0, my + (wide ? 0.75 : 0.5)), at(edge, 0, my + (wide ? 0.82 : 0.57)), 0.23, 0.12, '#4a3a2a', { sides: 8 });
    out.box(...at(edge, 0, my - 0.32), 0.16, 0.34, length, TIMBER, { yaw, skin: 'planks', bottom: true }); // Stringer.
    if (wide) out.box(...at(side * (half - 0.2), 0, my + road.lift), 0.26, 0.2, length, '#7d5f3f', { yaw, skin: 'planks' }); // Curb rail.
    if (index % 3 === 1) { // A cleat, and an old tyre to come alongside against.
      const c = at(side * (half - 0.45), length * 0.3, my + road.lift);
      out.box(...c, 0.16, 0.16, 0.16, '#3b3e43');
      out.box(c[0], c[1] + 0.14, c[2], 0.1, 0.07, 0.52, '#3b3e43', { yaw });
      out.tube(at(edge + side * 0.1, -length * 0.25, my - 0.62), at(edge + side * 0.28, -length * 0.25, my - 0.62), 0.36, 0.36, '#1b1c1e', { sides: 9 });
    }
  }
  if (index % 2 === 0) {
    out.tube(at(0, 0, bed - 0.5), at(0, 0, my - 0.2), 0.26, 0.26, TIMBER, { sides: 7, skin: 'bark', caps: false });
    out.box(...at(0, 0, my - 0.5), road.width, 0.22, 0.24, TIMBER, { yaw, skin: 'planks', bottom: true });
  }
  if (!b.end && road.samples.indexOf(b) === road.samples.length - 1) { // Corner bumpers at the far end.
    for (const side of [-1, 1]) {
      const p = at(side * (half - 0.1), length / 2, 0);
      out.tube([p[0], bed - 0.5, p[2]], [p[0], my + 1.05, p[2]], 0.34, 0.3, TIMBER, { sides: 9, skin: 'bark' });
      out.tube([p[0], my + 0.45, p[2]], [p[0], my + 0.7, p[2]], 0.38, 0.38, '#e6ab2c', { sides: 9, caps: false });
    }
  }
}
