// Shortest drivable route between two points, over the road graph's junctions.
// Used by the GPS line and by police cars. No Three.js dependency.
export class RouteFinder {
  constructor(graph) {
    this.graph = graph;
    this.edges = new Map(); // junction node -> [{ to, road, i, j, dir, cost }]
    for (const node of graph.nodes) this.edges.set(node, []);
    for (const road of graph.roads) {
      const { joints, closed, count } = road;
      for (let k = 0; k < joints.length - (closed ? 0 : 1); k++) {
        const a = joints[k];
        const b = joints[(k + 1) % joints.length];
        if (a.node === b.node) continue;
        const cost = (b.i - a.i + (closed ? count : 0)) % (closed ? count : Infinity) || 1;
        this.edges.get(a.node).push({ to: b.node, road, i: a.i, j: b.i, dir: 1, cost });
        this.edges.get(b.node).push({ to: a.node, road, i: b.i, j: a.i, dir: -1, cost });
      }
    }
  }

  // Nearest point on the drivable network: { road, i, d }.
  locate(x, z) {
    let best = null;
    for (const road of this.graph.roads) {
      for (let i = 0; i <= road.count; i++) {
        const s = road.samples[i];
        const d = (s.x - x) ** 2 + (s.z - z) ** 2;
        if (!best || d < best.d) best = { road, i, d };
      }
    }
    best.d = Math.sqrt(best.d);
    return best;
  }

  // The first junction along the road in each direction: [{ node, i, dir, cost }].
  exits({ road, i }) {
    const out = [];
    for (const dir of [1, -1]) {
      let best = null;
      for (const j of road.joints) {
        let cost = (j.i - i) * dir;
        if (road.closed && cost < 0) cost += road.count;
        if (cost >= 0 && (!best || cost < best.cost)) best = { node: j.node, i: j.i, dir, cost };
      }
      if (best) out.push(best);
    }
    return out;
  }

  // Returns [{ x, z }, ...] along road centre lines, or null if the points are not connected.
  route(ax, az, bx, bz) {
    const from = this.locate(ax, az);
    const to = this.locate(bx, bz);
    const points = [];
    const walk = (road, i, j, dir) => {
      for (let guard = 0; guard <= road.count; guard++) {
        const s = road.samples[i];
        points.push({ x: s.x, z: s.z });
        if (i === j) return;
        i += dir;
        if (road.closed) i = (i + road.count) % road.count;
        else if (i < 0 || i > road.count) return;
      }
    };
    if (from.road === to.road) {
      const { closed, count } = from.road;
      let gap = to.i - from.i;
      if (closed && Math.abs(gap) > count / 2) gap -= Math.sign(gap) * count;
      if (Math.abs(gap) < 40) {
        walk(from.road, from.i, to.i, gap < 0 ? -1 : 1);
        return points;
      }
    }

    const cost = new Map();
    const came = new Map();
    const open = new Set();
    for (const e of this.exits(from)) {
      if (e.cost < (cost.get(e.node) ?? Infinity)) {
        cost.set(e.node, e.cost);
        came.set(e.node, { road: from.road, i: from.i, j: e.i, dir: e.dir, prev: null });
        open.add(e.node);
      }
    }
    const goals = new Map(this.exits(to).map((e) => [e.node, e]));
    let best = null;
    while (open.size) {
      let node = null;
      for (const n of open) if (!node || cost.get(n) < cost.get(node)) node = n;
      open.delete(node);
      const c = cost.get(node);
      if (best && c >= best.total) break;
      const goal = goals.get(node);
      if (goal && (!best || c + goal.cost < best.total)) best = { node, goal, total: c + goal.cost };
      for (const e of this.edges.get(node)) {
        if (c + e.cost >= (cost.get(e.to) ?? Infinity)) continue;
        cost.set(e.to, c + e.cost);
        came.set(e.to, { road: e.road, i: e.i, j: e.j, dir: e.dir, prev: node });
        open.add(e.to);
      }
    }
    if (!best) return null;
    const legs = [];
    for (let node = best.node; node; node = came.get(node).prev) legs.unshift(came.get(node));
    for (const leg of legs) walk(leg.road, leg.i, leg.j, leg.dir);
    walk(to.road, best.goal.i, to.i, -best.goal.dir);
    return points;
  }
}
