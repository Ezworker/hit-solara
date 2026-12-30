// Turns road polylines into evenly sampled, height-aware strips with fast lookup.
const STEP = 6;
const CELL = 25;
const REACH = 8; // How far beyond a road's edge distance queries stay accurate.

const cellKey = (cx, cz) => (cx + 512) * 1024 + cz + 512;

function sampleRoad(points, closed) {
  const n = points.length;
  const at = (i) => (closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
  const dense = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const l0 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || len;
    const l2 = Math.hypot(p3[0] - p2[0], p3[1] - p2[1]) || len;
    const tangent = (a, b, total, k) => ((b[k] - a[k]) / total) * len;
    const y1 = p1[2] ?? 0;
    const y2 = p2[2] ?? 0;
    const steps = Math.ceil(len);
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const h = [0, 1].map((k) =>
        (2 * t3 - 3 * t2 + 1) * p1[k] + (t3 - 2 * t2 + t) * tangent(p0, p2, l0 + len, k)
        + (3 * t2 - 2 * t3) * p2[k] + (t3 - t2) * tangent(p1, p3, len + l2, k));
      dense.push([h[0], h[1], y1 + (y2 - y1) * (3 * t2 - 2 * t3)]);
    }
  }
  const end = at(closed ? 0 : n - 1);
  dense.push([end[0], end[1], end[2] ?? 0]);

  const lengths = [0];
  for (let i = 1; i < dense.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  }
  const total = lengths[lengths.length - 1];
  const count = Math.max(1, Math.round(total / STEP));
  const samples = [];
  for (let i = 0, k = 0; i <= count; i++) {
    const s = (i / count) * total;
    while (k < dense.length - 2 && lengths[k + 1] < s) k++;
    const f = (s - lengths[k]) / (lengths[k + 1] - lengths[k] || 1);
    const [a, b] = [dense[k], dense[k + 1]];
    samples.push({ x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, y: a[2] + (b[2] - a[2]) * f, s });
  }
  // Left-hand unit normal at each sample.
  for (let i = 0; i <= count; i++) {
    const a = samples[i > 0 ? i - 1 : closed ? count - 1 : 0];
    const b = samples[i < count ? i + 1 : closed ? 1 : count];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    samples[i].nx = (b.z - a.z) / l;
    samples[i].nz = -(b.x - a.x) / l;
  }
  return samples;
}

export class RoadNetwork {
  constructor(data, terrainAt) {
    this.cells = new Map();
    this.segments = [];
    this.roads = data.roads.map((def) => {
      const type = data.roadTypes[def.type];
      const road = { ...def, ...type, half: type.width / 2, samples: sampleRoad(def.points, def.closed) };
      return road;
    });
    for (const road of this.roads) if (!road.flat) this.archOverWater(road, terrainAt);
    for (const road of this.roads) {
      this.findSlopes(road);
      this.index(road);
    }
  }

  // Slope at each sample, so heights follow one smooth curve instead of straight 6 m pieces.
  findSlopes({ samples, closed }) {
    const last = samples.length - 1;
    samples.forEach((s, i) => {
      const a = samples[i > 0 ? i - 1 : closed ? last - 1 : 0];
      const b = samples[i < last ? i + 1 : closed ? 1 : last];
      const run = Math.hypot(b.x - s.x, b.z - s.z) + Math.hypot(s.x - a.x, s.z - a.z);
      s.slope = (b.y - a.y) / run;
    });
  }

  // Road height at fraction t of a segment. The road mesh uses this too, so wheels match what you see.
  static heightOn({ a, b, len2 }, t) {
    const len = Math.sqrt(len2);
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * a.y + (t3 - 2 * t2 + t) * a.slope * len
      + (3 * t2 - 2 * t3) * b.y + (t3 - t2) * b.slope * len;
  }

  // Raises a gentle hump on every stretch that crosses water.
  archOverWater(road, terrainAt) {
    const { samples } = road;
    for (let i = 0; i < samples.length; i++) {
      if (terrainAt(samples[i].x, samples[i].z) > -0.5) continue;
      let end = i;
      while (end + 1 < samples.length && terrainAt(samples[end + 1].x, samples[end + 1].z) <= -0.5) end++;
      const shore = end;
      // Start climbing on land, so bridges are long and gentle. Junctions and bends must stay flat.
      const straight = (a, b) => a.nx * b.nx + a.nz * b.nz > 0.992;
      const free = (k) => samples[k] && samples[k - 1] && samples[k + 1]
        && straight(samples[k - 1], samples[k + 1]) && !this.nearOtherRoad(road, samples[k]);
      for (let k = 0; k < 3 && free(i - 1) && free(i - 2); k++) i--;
      for (let k = 0; k < 3 && free(end + 1) && free(end + 2); k++) end++;
      const length = samples[end].s - samples[i].s;
      // Short river bridges are steeper, so boats fit underneath.
      const height = Math.min(4, Math.max(length * 0.035, Math.min(1.8, length * 0.05)));
      for (let k = i; k <= end && length > 0; k++) {
        samples[k].y += height * Math.sin((Math.PI * (samples[k].s - samples[i].s)) / length) ** 2;
      }
      i = Math.max(end, shore);
    }
  }

  nearOtherRoad(road, { x, z }) {
    return this.roads.some((r) => r !== road && !r.flat
      && r.samples.some((s) => Math.hypot(s.x - x, s.z - z) < r.half + road.half));
  }

  index(road) {
    for (let i = 0; i < road.samples.length - 1; i++) {
      const a = road.samples[i];
      const b = road.samples[i + 1];
      const seg = { road, a, b, dx: b.x - a.x, dz: b.z - a.z };
      seg.len2 = seg.dx ** 2 + seg.dz ** 2;
      this.segments.push(seg);
      const pad = road.half + REACH;
      for (let cx = Math.floor((Math.min(a.x, b.x) - pad) / CELL); cx <= Math.floor((Math.max(a.x, b.x) + pad) / CELL); cx++) {
        for (let cz = Math.floor((Math.min(a.z, b.z) - pad) / CELL); cz <= Math.floor((Math.max(a.z, b.z) + pad) / CELL); cz++) {
          const key = cellKey(cx, cz);
          if (!this.cells.has(key)) this.cells.set(key, []);
          this.cells.get(key).push(seg);
        }
      }
    }
  }

  near(x, z) {
    return this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
  }

  // Highest road deck at or just above height y. Writes height and road to out.
  deckAt(x, z, y, out) {
    out.road = null;
    out.height = -Infinity;
    const segs = this.near(x, z);
    if (!segs) return out;
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      const { road, a, b, dx, dz } = seg;
      // Each segment covers the ground between the cross-lines at its two ends. Neighbours share
      // those lines, so height is continuous along the road, on curves as well.
      const fromA = (a.nx * (z - a.z) - a.nz * (x - a.x));
      const toB = (b.nx * (b.z - z) - b.nz * (b.x - x));
      if (fromA < -1e-6 || toB < -1e-6) continue;
      const t = fromA / (fromA + toB || 1);
      const ex = x - a.x - dx * t;
      const ez = z - a.z - dz * t;
      if (ex * ex + ez * ez > road.half * road.half) continue;
      const h = RoadNetwork.heightOn(seg, t) + road.lift;
      if (h > out.height && h <= y + 0.6) {
        out.height = h;
        out.road = road;
      }
    }
    return out;
  }

  // Distance to the nearest road edge (negative on a road). Infinity if far away.
  edgeDistance(x, z, accept) {
    let best = Infinity;
    for (const seg of this.near(x, z) ?? []) {
      const t = Math.max(0, Math.min(1, ((x - seg.a.x) * seg.dx + (z - seg.a.z) * seg.dz) / seg.len2));
      if (accept && !accept(seg.road, seg.a.y + (seg.b.y - seg.a.y) * t)) continue;
      best = Math.min(best, Math.hypot(x - seg.a.x - seg.dx * t, z - seg.a.z - seg.dz * t) - seg.road.half);
    }
    return best;
  }

  // Closest centre-line sample on any drivable road.
  nearestSample(x, z) {
    let best = null;
    let bestD = Infinity;
    for (const road of this.roads) {
      if (road.flat) continue;
      for (const s of road.samples) {
        const d = (s.x - x) ** 2 + (s.z - z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = { x: s.x, z: s.z, y: s.y + road.lift, yaw: Math.atan2(-s.nz, s.nx), nx: s.nx, nz: s.nz, half: road.half };
        }
      }
    }
    return best;
  }
}
