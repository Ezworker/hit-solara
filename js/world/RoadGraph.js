// Navigation built from the road splines: lanes and junctions for traffic, walkways for pedestrians.
// No Three.js dependency.
const WALK_OFFSET = 1.5;

const wrap = (road, i) => (road.closed ? (i + road.count) % road.count : i);

export class RoadGraph {
  constructor(world) {
    this.world = world;
    this.nodes = [];
    this.roads = world.roads.roads.filter((r) => !r.flat && r.type !== 'runway' && r.name !== 'Airstrip Access');
    for (const road of this.roads) {
      road.count = road.samples.length - 1;
      road.joints = [];
    }
    this.findJunctions();
    this.laneSpots = new Map(); // chunk key -> [{ road, i }]
    this.walkSpots = new Map(); // chunk key -> [{ path, i }]
    this.indexLanes();
    this.paths = this.buildWalkways();
  }

  chunkKey(x, z) {
    const { chunkSize } = this.world.data;
    return `${Math.floor(x / chunkSize)},${Math.floor(z / chunkSize)}`;
  }

  // --- Junctions -------------------------------------------------------------

  findJunctions() {
    for (let a = 0; a < this.roads.length; a++) {
      for (let b = a + 1; b < this.roads.length; b++) this.joinRoads(this.roads[a], this.roads[b]);
    }
    for (const road of this.roads) road.joints.sort((p, q) => p.i - q.i);
  }

  joinRoads(a, b) {
    const reach = (r, i) => (!r.closed && (i === 0 || i === r.count) ? 6 : 0);
    const found = [];
    for (let i = 0; i <= a.count; i++) {
      const p = a.samples[i];
      let best = null;
      for (let j = 0; j <= b.count; j++) {
        const q = b.samples[j];
        if (Math.abs(p.y - q.y) > 1) continue;
        const d = Math.hypot(p.x - q.x, p.z - q.z);
        const limit = 4.8 + Math.max(reach(a, i), reach(b, j));
        if (d < limit && (!best || d < best.d)) best = { i, j, d };
      }
      if (!best) continue;
      const same = found.find((f) => Math.abs(f.i - best.i) < 5 || (a.closed && a.count - Math.abs(f.i - best.i) < 5));
      if (!same) found.push(best);
      else if (best.d < same.d) Object.assign(same, best);
    }
    for (const { i, j } of found) {
      const [p, q] = [a.samples[i], b.samples[j]];
      const node = this.nodeAt((p.x + q.x) / 2, (p.z + q.z) / 2, Math.max(a.half, b.half));
      a.joints.push({ i: wrap(a, i), other: b, j: wrap(b, j), node });
      b.joints.push({ i: wrap(b, j), other: a, j: wrap(a, i), node });
    }
  }

  nodeAt(x, z, half) {
    let node = this.nodes.find((n) => Math.hypot(n.x - x, n.z - z) < 12);
    if (!node) {
      node = { x, z, radius: 0, holder: null, since: 0, straightOn: null };
      this.nodes.push(node);
    }
    node.radius = Math.max(node.radius, half + 3);
    return node;
  }

  // True if traffic heading dir from i can still reach a junction (always true on loops).
  canContinue(road, i, dir) {
    return Boolean(road.closed) || road.joints.some((j) => (j.i - i) * dir > 0);
  }

  // --- Lanes -----------------------------------------------------------------

  indexLanes() {
    for (const road of this.roads) {
      for (let i = 1; i < road.count; i++) {
        if (!this.canContinue(road, i, 1) && !this.canContinue(road, i, -1)) continue;
        this.push(this.laneSpots, road.samples[i], { road, i });
      }
    }
  }

  push(map, { x, z }, item) {
    const key = this.chunkKey(x, z);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }

  laneOffset(road, lane) {
    if (road.type === 'highway') return lane ? 5.6 : 2.1;
    return road.half / 2;
  }

  // Point on the right-hand lane for travel direction dir. passing moves to the opposite lane.
  lanePoint(road, i, dir, lane, passing = false) {
    const s = road.samples[wrap(road, i)];
    const off = -dir * this.laneOffset(road, lane) * (passing ? -1 : 1);
    return { x: s.x + s.nx * off, z: s.z + s.nz * off, node: null };
  }

  // Appends the next waypoint(s) to driver.route, choosing a turn at each junction.
  extend(driver) {
    const { road, dir, i } = driver;
    const next = wrap(road, i + dir);
    const ended = next < 0 || next > road.count;
    const joint = road.joints.find((j) => {
      // Never decide twice at one junction, unless the road stops there.
      if (j.node === driver.lastNode && !ended) return false;
      let ahead = (j.i - i) * dir;
      if (road.closed && ahead < 0) ahead += road.count;
      return ahead >= 0 && ahead <= 2;
    });
    if (joint) {
      this.crossJunction(driver, joint);
      return;
    }
    if (ended) {
      driver.lost = true;
      return;
    }
    driver.i = next;
    if (driver.passing > 0) driver.passing--;
    driver.route.push(this.lanePoint(road, next, dir, driver.lane, driver.passing > 0));
  }

  crossJunction(driver, joint) {
    const { road, dir, lane } = driver;
    const { node } = joint;
    driver.lastNode = node;
    driver.passing = 0;
    const options = [];
    if (this.canContinue(road, joint.i, dir)) options.push(...Array(road.type === 'highway' ? 5 : 2).fill(null));
    for (const d of [1, -1]) if (this.canContinue(joint.other, joint.j, d)) options.push(d);
    const turn = options[Math.floor(Math.random() * options.length)];
    if (turn === undefined) {
      driver.lost = true;
      return;
    }
    if (turn === null) {
      driver.i = joint.i;
      driver.route.push({ ...this.lanePoint(road, joint.i, dir, lane), node });
      return;
    }
    const to = joint.other;
    driver.route.push({ ...this.cornerPoint(road, joint.i, dir, to, joint.j, turn, lane, node), node, turning: true });
    driver.road = to;
    driver.dir = turn;
    driver.i = to.closed ? wrap(to, joint.j + 2 * turn) : Math.max(0, Math.min(to.count, joint.j + 2 * turn));
    driver.route.push(this.lanePoint(to, driver.i, turn, lane));
  }

  // Where the incoming lane line meets the outgoing one, kept close to the junction.
  cornerPoint(a, i, da, b, j, db, lane, node) {
    const p = this.lanePoint(a, i, da, lane);
    const q = this.lanePoint(b, j, db, lane);
    const [sa, sb] = [a.samples[i], b.samples[j]];
    const u = [-sa.nz, sa.nx];
    const v = [-sb.nz, sb.nx];
    const det = u[0] * v[1] - u[1] * v[0];
    let x = (p.x + q.x) / 2;
    let z = (p.z + q.z) / 2;
    if (Math.abs(det) > 0.35) {
      const t = ((q.x - p.x) * v[1] - (q.z - p.z) * v[0]) / det;
      x = p.x + u[0] * t;
      z = p.z + u[1] * t;
    }
    const d = Math.hypot(x - node.x, z - node.z);
    const k = d > 9 ? 9 / d : 1;
    return { x: node.x + (x - node.x) * k, z: node.z + (z - node.z) * k };
  }

  // --- Walkways --------------------------------------------------------------

  buildWalkways() {
    const { world } = this;
    const paths = [];
    const addPath = (points) => {
      let run = [];
      const flush = () => {
        if (run.length > 3) paths.push(run);
        run = [];
      };
      for (const p of points) {
        const blocked = p.y > 0.3 || world.getTerrainHeightAt(p.x, p.z) < -0.5 || world.inReserve(p.x, p.z, -2);
        if (blocked) flush();
        else run.push(p);
      }
      flush();
    };
    for (const road of this.roads) {
      for (const side of [1, -1]) {
        const off = (road.half + WALK_OFFSET) * side;
        addPath(road.samples.map((s) => ({ x: s.x + s.nx * off, z: s.z + s.nz * off, y: s.y })));
      }
    }
    // Along the sand, just above the tide line.
    for (const { line } of world.data.beaches) {
      const points = [];
      for (let k = 0; k < line.length - 1; k++) {
        const [a, b] = [line[k], line[k + 1]];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let t = 0; t < length; t += 6) {
          const x = a[0] + ((b[0] - a[0]) * t) / length;
          const z = a[1] + ((b[1] - a[1]) * t) / length;
          const n = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
          const inland = [1, -1].map((s) => ({ x: x + n[0] * 14 * s, z: z + n[1] * 14 * s, y: 0 }))
            .sort((p, q) => world.getTerrainHeightAt(q.x, q.z) - world.getTerrainHeightAt(p.x, p.z))[0];
          points.push(inland);
        }
      }
      addPath(points);
    }
    for (const path of paths) path.forEach((p, i) => this.push(this.walkSpots, p, { path, i }));
    return paths;
  }
}
