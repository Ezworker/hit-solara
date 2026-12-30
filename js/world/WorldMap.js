// Deterministic layout of Solara Coast: terrain, districts, surfaces and chunk contents.
// Units are metres. North is -Z, east is +X. No Three.js dependency.
import { landmarkBlocks, quarterTurn } from './Landmarks.js';
import { RoadNetwork } from './RoadNetwork.js';
import { buildStreetProps } from './StreetProps.js';

const GRID = 5; // Terrain cell size.
const EXTENT = 800;
const N = (EXTENT * 2) / GRID + 1;

function segmentDistance(x, z, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}

function lineDistance(x, z, line) {
  let d = Infinity;
  for (let i = 0; i < line.length - 1; i++) d = Math.min(d, segmentDistance(x, z, line[i], line[i + 1]));
  return d;
}

// Signed distance to a polygon edge: positive inside.
function insideDistance(x, z, poly) {
  let inside = false;
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i], poly[j]];
    d = Math.min(d, segmentDistance(x, z, a, b));
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside ? d : -d;
}

const smooth = (t) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

// Small seeded generator, so every chunk is identical on every visit.
function seeded(ix, iz) {
  let a = (Math.imul(ix + 101, 73856093) ^ Math.imul(iz + 211, 19349663)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class WorldMap {
  constructor(data, propSpecs) {
    this.data = data;
    this.propSpecs = propSpecs;
    this.waterLevel = data.waterLevel;
    this.districts = Object.entries(data.districts).map(([id, d]) => ({ id, ...d }));
    this.heights = new Float32Array(N * N);
    this.owners = new Uint8Array(N * N); // Per grid point: district number + 1, or 0 for the mainland. 128 more on a beach.
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) this.heights[j * N + i] = this.shapeTerrain(i * GRID - EXTENT, j * GRID - EXTENT, j * N + i);
    }
    const terrainAt = (x, z) => this.getTerrainHeightAt(x, z);
    this.roads = new RoadNetwork(data, terrainAt);
    this.deck = { road: null, height: 0 };
    this.vehicleSpawns = data.vehicleSpawns.map((s, id) => this.placeSpawn(s, id));
    this.landmarks = data.landmarks.map((l) => ({ ...l, blocks: landmarkBlocks(l) }));
    this.roadProps = buildStreetProps(this);
    this.chunks = new Map();
    this.time = 0; // Simulation seconds, advanced by the main loop.
  }

  // --- Terrain and districts -------------------------------------------------

  landDistance(x, z) {
    let best = insideDistance(x, z, this.data.mainland.polygon);
    let owner = null;
    for (const d of this.districts) {
      const s = insideDistance(x, z, d.polygon);
      if (s > best) { best = s; owner = d; }
    }
    return { distance: best, owner };
  }

  shapeTerrain(x, z, index) {
    const { waterLevel, seabed, river, beaches } = this.data;
    const river0 = lineDistance(x, z, river.line) - river.halfWidth;
    const { distance, owner } = this.landDistance(x, z);
    const d = Math.min(distance, river0);
    this.owners[index] = (owner ? this.districts.indexOf(owner) + 1 : 0) + (this.isBeach(x, z) ? 128 : 0);
    if (d < 0) return waterLevel + Math.max(-1, d / 14) * (waterLevel - seabed);
    let width = 8;
    for (const b of beaches) {
      width = Math.max(width, b.width * smooth(1 - (lineDistance(x, z, b.line) - b.width) / 20));
    }
    return waterLevel * (1 - Math.min(1, d / width));
  }

  // Interpolates the same triangles the terrain mesh draws, so wheels never sink or float.
  getTerrainHeightAt(x, z) {
    const gx = (x + EXTENT) / GRID;
    const gz = (z + EXTENT) / GRID;
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    if (!(i >= 0 && j >= 0 && i < N - 1 && j < N - 1)) return this.data.seabed;
    const u = gx - i;
    const v = gz - j;
    const k = j * N + i;
    const h10 = this.heights[k + 1];
    const h01 = this.heights[k + N];
    if (u + v <= 1) {
      const h00 = this.heights[k];
      return h00 + (h10 - h00) * u + (h01 - h00) * v;
    }
    const h11 = this.heights[k + N + 1];
    return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  }

  // Highest walkable surface. Pass y to stay below overpasses that are above you.
  getGroundHeightAt(x, z, y = Infinity) {
    return Math.max(this.getTerrainHeightAt(x, z), this.roads.deckAt(x, z, y, this.deck).height);
  }

  // Returns the district ({ id, name, ... }), or null out at sea.
  getDistrictAt(x, z) {
    const { distance, owner } = this.landDistance(x, z);
    return distance > -12 ? owner : null;
  }

  // 'asphalt' | 'dirt' | 'sand' | 'water'
  getSurfaceTypeAt(x, z, y = Infinity) {
    const { road, height } = this.roads.deckAt(x, z, y, this.deck);
    const terrain = this.getTerrainHeightAt(x, z);
    if (road && height >= terrain) return road.surface;
    if (terrain < this.waterLevel) return 'water';
    if (terrain < -0.05 && this.isBeach(x, z)) return 'sand';
    return this.getDistrictAt(x, z)?.surface ?? 'dirt';
  }

  isBeach(x, z) {
    return this.data.beaches.some((b) => lineDistance(x, z, b.line) < b.width);
  }

  // Colours for distant land. Up close the shader paints the shore itself, see LAND in Surfaces.js.
  groundColor(h, { land, beach }) {
    if (h < this.waterLevel - 0.6) return '#6f8f86';
    if (h < -0.12) return beach ? '#ead7a4' : '#9c8c6c';
    return land.ground;
  }

  // The same for points of the terrain grid, without measuring anything: { land, beach }.
  gridLandAt(x, z, out) {
    const i = Math.min(N - 1, Math.max(0, Math.round((x + EXTENT) / GRID)));
    const j = Math.min(N - 1, Math.max(0, Math.round((z + EXTENT) / GRID)));
    const code = this.owners[j * N + i];
    out.land = this.districts[(code & 127) - 1] ?? this.data.mainland;
    out.beach = code > 127;
    return out;
  }

  // The ground's owner: { ground (colour), blend: [grass, paving, gravel], the rest is sand }.
  getLandAt(x, z) {
    return this.landDistance(x, z).owner ?? this.data.mainland;
  }

  // --- Placement -------------------------------------------------------------

  placeSpawn(spawn, index) {
    const id = spawn.id ?? index;
    if (spawn.exact) return { ...spawn, id };
    const r = this.roads.nearestSample(spawn.x, spawn.z);
    const off = r.half + 1.7; // Parked on the verge, facing along the road.
    return { ...spawn, id, x: r.x - r.nx * off, z: r.z - r.nz * off, yaw: r.yaw };
  }

  nearSpawn(x, z, r) {
    return this.vehicleSpawns.some((s) => Math.hypot(s.x - x, s.z - z) < r);
  }

  inReserve(x, z, pad) {
    return this.landmarks.some((l) =>
      Math.abs(x - l.x) < l.reserve[0] + pad && Math.abs(z - l.z) < l.reserve[1] + pad)
      || this.data.clearings.some(([cx, cz, hw, hd]) => Math.abs(x - cx) < hw + pad && Math.abs(z - cz) < hd + pad);
  }

  // True when a rectangle sits on flat dry land, clear of roads, landmarks and parked cars.
  isClear(x, z, hw, hd, gap) {
    if (this.inReserve(x, z, Math.max(hw, hd)) || this.nearSpawn(x, z, Math.hypot(hw, hd) + 5)) return false;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const px = x + i * hw;
        const pz = z + j * hd;
        if (this.getTerrainHeightAt(px, pz) < -0.01 || this.roads.edgeDistance(px, pz) < gap) return false;
      }
    }
    return true;
  }

  // --- Chunk data ------------------------------------------------------------

  // Returns { blocks, props, vents }. Blocks are axis-aligned boxes; solid ones collide.
  getChunkData(ix, iz) {
    const key = `${ix},${iz}`;
    if (!this.chunks.has(key)) this.chunks.set(key, this.generateChunk(ix, iz));
    return this.chunks.get(key);
  }

  generateChunk(ix, iz) {
    const size = this.data.chunkSize;
    const x0 = ix * size;
    const z0 = iz * size;
    const inChunk = (o) => Math.floor(o.x / size) === ix && Math.floor(o.z / size) === iz;
    const out = { blocks: [], props: this.roadProps.filter(inChunk), vents: [] };
    for (const l of this.landmarks) if (inChunk(l)) out.blocks.push(...l.blocks);

    const rand = seeded(ix, iz);
    this.fillLots(out, x0, z0, size, rand);
    this.fillTrees(out, x0, z0, size, rand);
    for (const b of out.blocks) { // Chimneys that smoke, see Ambience.js.
      if (!b.dress?.vent) continue;
      const [across, up, out0] = b.dress.vent;
      const [w, d] = b.front % 2 ? [b.d, b.w] : [b.w, b.d];
      const [dx, dz] = quarterTurn(across * w, out0 * d, b.front);
      out.vents.push({ x: b.x + dx, y: b.y + b.h + up, z: b.z + dz });
    }
    return out;
  }

  fillLots(out, x0, z0, size, rand) {
    const cells = 4;
    const cell = size / cells;
    for (let i = 0; i < cells; i++) {
      for (let j = 0; j < cells; j++) {
        const cx = x0 + (i + 0.5) * cell;
        const cz = z0 + (j + 0.5) * cell;
        const { distance, owner } = this.landDistance(cx, cz);
        const r = [rand(), rand(), rand(), rand(), rand(), rand()];
        if (!owner || distance < 4) continue;
        // Try the full lot, then smaller and shifted footprints until one fits.
        for (const shrink of [1, 0.75, 0.55]) {
          const w = cell * (0.68 + r[0] * 0.2) * shrink;
          const d = cell * (0.68 + r[1] * 0.2) * shrink;
          const slack = [(cell - w) / 2, (cell - d) / 2];
          const spot = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]
            .map(([sx, sz]) => [cx + sx * slack[0], cz + sz * slack[1]])
            .find(([x, z]) => this.isClear(x, z, w / 2, d / 2, 2.6));
          if (!spot) continue;
          const from = out.blocks.length;
          LOTS[owner.id](out, owner, spot[0], spot[1], w, d, r);
          const [first] = out.blocks.slice(from);
          if (first?.dress && first.dress.style !== 'container') first.front = this.streetSide(first);
          break;
        }
      }
    }
  }

  // Which side of a block faces the nearest road: 0 south, 1 east, 2 north, 3 west.
  streetSide({ x, z, w, d }) {
    const far = [[0, d / 2], [w / 2, 0], [0, -d / 2], [-w / 2, 0]].map(([dx, dz]) => this.roads.edgeDistance(x + dx * 1.2, z + dz * 1.2));
    return far.indexOf(Math.min(...far));
  }

  fillTrees(out, x0, z0, size, rand) {
    const cells = 8;
    const cell = size / cells;
    const solids = out.blocks.filter((b) => b.solid);
    for (let i = 0; i < cells; i++) {
      for (let j = 0; j < cells; j++) {
        const x = x0 + (i + 0.15 + rand() * 0.7) * cell;
        const z = z0 + (j + 0.15 + rand() * 0.7) * cell;
        const [roll, yaw, scale] = [rand(), rand() * 6.28, 0.8 + rand() * 0.5];
        const { distance, owner } = this.landDistance(x, z);
        const chance = { riverbend: 0.8, driftwood: 0.12, coral: 0.14, bayview: 0.06 }[owner?.id] ?? 0;
        if (roll > chance || distance < 3 || this.getTerrainHeightAt(x, z) < -0.9) continue;
        if (this.roads.edgeDistance(x, z) < 2.4 || this.inReserve(x, z, 2) || this.nearSpawn(x, z, 5)) continue;
        if (solids.some((b) => Math.abs(b.x - x) < b.w / 2 + 1.5 && Math.abs(b.z - z) < b.d / 2 + 1.5)) continue;
        const type = { riverbend: 'pine', bayview: 'tree' }[owner.id] ?? 'palm';
        out.props.push({ type, x, z, y: this.getTerrainHeightAt(x, z), yaw, scale });
      }
    }
  }
}

// --- District lot recipes: (out, district, x, z, width, depth, random[6]) ---
// Every district paints by the 60-30-10 rule: mostly its base colours, a third structure, a touch of accent.

const pick = (list, r) => list[Math.floor(r * list.length)];
const wallOf = (d, r) => (r < 0.68 ? pick(d.base, r / 0.68) : pick(d.structure, (r - 0.68) / 0.32));

// windows, shop, skin: see GeometryWriter.box. dress: { style, ... } for Facades.js.
function block(out, x, y, z, w, h, d, color, options) {
  out.blocks.push({ x, y, z, w, h, d, color, solid: false, windows: null, ...options });
}

const LOTS = {
  driftwood(out, d, x, z, w, depth, r) {
    if (r[5] < 0.22) return; // Empty sandy lot.
    const h = 3.2 + Math.floor(r[2] * 2) * 2.8;
    const [structure, wall] = [pick(d.structure, r[4]), wallOf(d, r[3])];
    const skin = r[4] < 0.45 ? 'siding' : 'stucco';
    block(out, x, 0, z, w * 0.8, h, depth * 0.7, wall, { solid: true, windows: 'motel', skin, dress: { style: 'motel', structure, accent: d.accent } });
    block(out, x, h, z, w * 0.86, 0.35, depth * 0.76, structure);
  },

  coral(out, d, x, z, w, depth, r) {
    const h = 10 + r[2] ** 2 * 36;
    const accent = pick(d.accent, r[4]);
    const [wall, structure] = [wallOf(d, r[3]), pick(d.structure, r[5])];
    block(out, x, 0, z, w, h, depth, wall, { solid: true, windows: 'deco', shop: 'shop', skin: 'stucco', dress: { style: 'deco', wall, structure, accent } });
    block(out, x, h, z, w + 0.8, 0.7, depth + 0.8, structure, { skin: 'stucco' });
    block(out, x, h + 0.7, z, w * 0.62, h * 0.22, depth * 0.62, wall, { windows: 'deco', skin: 'stucco' });
    block(out, x, h * 1.22 + 0.7, z, w * 0.66, 0.5, depth * 0.66, accent);
    block(out, x, 3.6, z, w + 1, 0.4, depth + 1, accent);
  },

  bayview(out, d, x, z, w, depth, r) {
    const h = 24 + r[2] ** 1.6 * 72;
    const [wall, structure] = [pick(d.base, r[3]), pick(d.structure, r[4])];
    const upper = 7 + h * 0.72;
    block(out, x, 0, z, w, 7, depth, structure, { solid: true, windows: 'deco', shop: 'shop', skin: 'stone', dress: { style: 'tower', base: 7, upper, crown: 7 + h, wall, structure, accent: pick(d.accent, r[5]) } });
    block(out, x, 7, z, w * 0.88, h * 0.72, depth * 0.88, wall, { windows: 'curtain', skin: 'panel' });
    block(out, x, upper, z, w * 0.66, h * 0.28, depth * 0.66, wall, { windows: 'curtain', skin: 'panel' });
    block(out, x, 7 + h, z, w * 0.3, 3, depth * 0.3, structure, { skin: 'panel' });
  },

  port(out, d, x, z, w, depth, r) {
    const structure = pick(d.structure, r[4]);
    if (r[5] < 0.3) {
      const h = 7 + r[2] * 4;
      const wall = wallOf(d, r[3]);
      block(out, x, 0, z, w, h, depth, wall, { solid: true, windows: 'works', shop: null, skin: r[4] < 0.5 ? 'corrugated' : 'concrete', dress: { style: 'shed', structure, accent: d.accent[0], vent: r[1] < 0.55 ? [-0.34, 5.1, -0.36] : null } });
      block(out, x, h, z, w * 0.96, 1.1, depth * 0.5, structure, { skin: 'corrugated' });
      return;
    }
    // Rows of stacked 2.4 m wide containers.
    const rows = Math.floor(depth / 3.6);
    for (let k = 0; k < rows; k++) {
      const stack = 1 + Math.floor(((r[2] * 97 + k * 1.7) % 1) * 3);
      const cz = z - depth / 2 + 1.8 + k * 3.6;
      for (let s = 0; s < stack; s++) {
        const color = d.containers[Math.floor(r[3] * 60 + k * 5 + s * 7) % d.containers.length];
        block(out, x, s * 2.6, cz, Math.min(12, w), 2.55, 2.4, color, { solid: s === 0, skin: 'container', dress: { style: 'container' } });
      }
    }
  },

  riverbend(out, d, x, z, w, depth, r) {
    if (r[5] > 0.16) return; // Mostly forest.
    const structure = pick(d.structure, r[4]);
    block(out, x, 0, z, w * 0.5, 3, depth * 0.45, pick(d.base, r[3]), { solid: true, windows: 'cabin', skin: 'planks', dress: { style: 'cabin', structure, accent: d.accent[0], roof: d.roof, vent: [0.3, 3.4, -0.18] } });
  },
};
