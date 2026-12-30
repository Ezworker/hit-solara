// Police roadblocks: two cars across the road, officers behind them, and a spike strip in front.
const KEEP = 230;

export class Roadblocks {
  // events: { warn(), placed() }
  constructor({ scene, assets, world, graph, vehicles, police, config, events }) {
    Object.assign(this, { scene, assets, world, graph, vehicles, police, config, events });
    this.active = [];
    this.wait = 6;
    this.warning = 0;
  }

  // body: what the player is driving.
  step(dt, enabled, body, driving) {
    this.checkSpikes(body, driving);
    this.cleanUp(body);
    if (!enabled) {
      this.warning = 0;
      this.wait = Math.max(this.wait, 6);
      return;
    }
    if (this.warning > 0) {
      this.warning -= dt;
      if (this.warning <= 0) this.place(body);
      return;
    }
    if (!driving || Math.abs(body.speed) < 9) return;
    this.wait -= dt;
    if (this.wait > 0 || !this.findSpot(body)) return;
    const [min, max] = this.config.every;
    this.wait = min + Math.random() * (max - min);
    this.warning = this.config.warning;
    this.events.warn();
  }

  // Follows the player's road for the configured distance. Null when it ends or bends into a junction.
  findSpot(body) {
    let best = null;
    let bestD = 14;
    for (const { road, i } of this.graph.laneSpots.get(this.graph.chunkKey(body.x, body.z)) ?? []) {
      const s = road.samples[i];
      const d = Math.hypot(s.x - body.x, s.z - body.z);
      if (d < bestD && Math.abs(s.y - body.y) < 2) { bestD = d; best = { road, i, s }; }
    }
    if (!best) return null;
    const { road, s } = best;
    const dir = body.vx * -s.nz + body.vz * s.nx > 0 ? 1 : -1;
    let { i } = best;
    let left = this.config.ahead;
    while (left > 0) {
      const next = road.closed ? (i + dir + road.count) % road.count : i + dir;
      if (!road.samples[next] || (!road.closed && (next < 2 || next > road.count - 2))) break;
      left -= Math.hypot(road.samples[next].x - road.samples[i].x, road.samples[next].z - road.samples[i].z);
      i = next;
    }
    // A shorter road still works if there is time to react.
    if (left > this.config.ahead * 0.45) return null;
    const at = road.samples[i];
    if (this.graph.nodes.some((n) => Math.hypot(n.x - at.x, n.z - at.z) < n.radius + 8)) {
      i = road.closed ? (i - dir * 4 + road.count) % road.count : Math.max(1, Math.min(road.count - 1, i - dir * 4));
    }
    return { road, s: road.samples[i], dir };
  }

  place(body) {
    const spot = this.findSpot(body);
    if (!spot) return;
    const { road, s, dir } = spot;
    const y = s.y + road.lift;
    const yaw = Math.atan2(-s.nz * dir, s.nx * dir); // The way the player is travelling.
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const block = { x: s.x, z: s.z, yaw, half: road.half, cars: [], officers: [], y };
    for (const side of [-1, 1]) {
      const off = side * Math.min(road.half - 2.4, 3.4);
      const car = this.vehicles.acquire('police_cruiser', undefined, s.x + s.nx * off, s.z + s.nz * off, yaw + Math.PI / 2 + side * 0.25, null, y);
      car.driver = this.police.idleDriver();
      block.cars.push(car);
      block.officers.push(this.police.addOfficer('cop', s.x + s.nx * off * 1.2 + fx * 3.4, y, s.z + s.nz * off * 1.2 + fz * 3.4, yaw + Math.PI, { post: true }));
    }
    const strip = this.assets.getModel('spike_strip');
    strip.position.set(s.x - fx * 13, this.world.getGroundHeightAt(s.x - fx * 13, s.z - fz * 13, y + 1) + 0.02, s.z - fz * 13);
    strip.rotation.y = yaw;
    strip.scale.x = (road.half * 2) / 14;
    this.scene.add(strip);
    Object.assign(block, { strip, spikeX: strip.position.x, spikeZ: strip.position.z, sprung: false });
    this.active.push(block);
    this.events.placed();
  }

  checkSpikes(body, driving) {
    for (const b of this.active) {
      if (b.sprung || !driving || body.flat || body.spec.solidTyres || Math.abs(body.y - b.y) > 2) continue;
      const dx = body.x - b.spikeX;
      const dz = body.z - b.spikeZ;
      const along = Math.abs(dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw));
      const side = Math.abs(dx * Math.cos(b.yaw) - dz * Math.sin(b.yaw));
      if (along > body.spec.halfLength || side > b.half) continue;
      b.sprung = true;
      body.flat = true;
      this.events.spiked();
    }
  }

  cleanUp(body) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const b = this.active[i];
      if (Math.hypot(b.x - body.x, b.z - body.z) > KEEP || (this.standingDown && Math.hypot(b.x - body.x, b.z - body.z) > 70)) this.remove(i);
    }
  }

  remove(i) {
    const [b] = this.active.splice(i, 1);
    this.scene.remove(b.strip);
    for (const car of b.cars) if (this.vehicles.vehicles.includes(car) && car.driver?.idle) this.vehicles.release(car);
    for (const o of b.officers) if (o) o.gone = true;
  }

  clear() {
    while (this.active.length) this.remove(0);
    this.warning = 0;
    this.wait = 6;
  }
}
