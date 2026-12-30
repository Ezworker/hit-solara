// Drives a capped number of cars around the road graph inside the active bubble.
// Undisturbed cars glide along their lane. After a crash they run on full physics until settled.
const SPAWN_TRIES = 6;
const RECYCLE = 185;
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const angleTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class TrafficPool {
  // hooks: { honk(vehicle), bail(vehicle) }
  constructor({ world, graph, vehicles, bubble, config, hooks }) {
    Object.assign(this, { world, graph, vehicles, bubble, config, hooks });
    this.cars = [];
    this.cap = 0;
    this.patrol = true;
    this.timer = 0;
  }

  // --- Spawning --------------------------------------------------------------

  // Finds a lane spot in a loaded chunk. near: closest allowed distance to the player.
  findSpot(view, near, anywhere) {
    const chunks = [...this.bubble.chunks.values()].filter((c) => c.tier === 0);
    if (!chunks.length) return null;
    const chunk = pick(chunks);
    const spots = this.graph.laneSpots.get(`${chunk.ix},${chunk.iz}`);
    if (!spots) return null;
    const { road, i } = pick(spots);
    const s = road.samples[i];
    const dx = s.x - view.x;
    const dz = s.z - view.z;
    const d = Math.hypot(dx, dz);
    if (d < near || d > RECYCLE - 25 || !this.bubble.isActive(s.x, s.z)) return null;
    const ahead = (dx * view.dirX + dz * view.dirZ) / d;
    if (!anywhere && ahead > 0.3 && d < 130) return null; // Would pop in on screen.
    const dirs = [1, -1].filter((dir) => this.graph.canContinue(road, i, dir));
    const dir = pick(dirs);
    const lane = Math.random() < 0.5 ? 1 : 0;
    const p = this.graph.lanePoint(road, i, dir, lane);
    for (const v of this.vehicles.vehicles) {
      if (v.active && Math.hypot(v.physics.x - p.x, v.physics.z - p.z) < 17) return null;
    }
    return { road, i, dir, lane, p, y: s.y + road.lift, yaw: Math.atan2(-s.nz * dir, s.nx * dir) };
  }

  // Any type and paint while the pool is filling, then only models that already exist.
  pickModel() {
    // One patrol car mixes with the traffic while the player is not wanted.
    if (this.patrol && !this.cars.some((c) => c.spec.police)) return ['police_cruiser', undefined];
    const { free, vehicles } = this.vehicles;
    const idle = [...free].filter(([key, list]) => list.length && key.includes('#'));
    const total = vehicles.length + idle.reduce((sum, [, list]) => sum + list.length, 0);
    if (idle.length && total > this.cap * 2 + 8) return pick(idle)[0].split('|');
    return [pick(this.config.types), pick(this.config.paints)];
  }

  spawn(view, near, anywhere) {
    const spot = this.findSpot(view, near, anywhere);
    if (!spot) return false;
    const { p, y, yaw } = spot;
    const vehicle = this.vehicles.acquire(...this.pickModel(), p.x, p.z, yaw, null, y);
    this.employ(vehicle, spot, true);
    return true;
  }

  // Turns a car that is already on the street into ordinary traffic. Used for police going off duty.
  adopt(vehicle) {
    const { physics: p } = vehicle;
    let best = null;
    let bestD = 40;
    for (const { road, i } of this.graph.laneSpots.get(this.graph.chunkKey(p.x, p.z)) ?? []) {
      const s = road.samples[i];
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < bestD) { bestD = d; best = { road, i, s }; }
    }
    if (!best) return false;
    const { road, i, s } = best;
    const along = Math.sin(p.yaw) * -s.nz + Math.cos(p.yaw) * s.nx > 0 ? 1 : -1;
    const dir = this.graph.canContinue(road, i, along) ? along : -along;
    this.employ(vehicle, { road, i, dir, lane: 1, p: { x: p.x, z: p.z } }, false);
    return true;
  }

  employ(vehicle, { road, i, dir, lane, p }, onRails) {
    vehicle.driver = {
      road, i, dir, lane, route: [], from: { x: p.x, z: p.z }, lastNode: null, passing: 0, lost: false,
      node: null, onRails, speed: this.config.cruise[road.type] * 0.7, mood: 0.85 + Math.random() * 0.3,
      panic: 0, ignore: null, ignoreFor: 0, blocked: 0, stuck: 0, backing: 0, honk: 0, wobble: Math.random() * 6,
      controls: { throttle: 0, brake: 0, steer: 0, handbrake: false },
    };
    this.cars.push(vehicle);
  }

  // Hands the car over: to the player, or to nobody after a bail-out.
  detach(vehicle) {
    if (!vehicle.driver) return;
    this.leaveNode(vehicle.driver);
    vehicle.driver = null;
    vehicle.physics.asleep = false;
    this.cars.splice(this.cars.indexOf(vehicle), 1);
  }

  recycle(vehicle) {
    this.detach(vehicle);
    this.vehicles.release(vehicle);
  }

  // Refills the pool at once, for boot, teleports and quality changes.
  prime(view) {
    for (let k = 0; k < this.cap * 30 && this.cars.length < this.cap; k++) this.spawn(view, 24, true);
  }

  // Every car near a point panics.
  scare(x, z, radius) {
    for (const { driver, physics } of this.cars) {
      if (Math.hypot(physics.x - x, physics.z - z) < radius) driver.panic = Math.max(driver.panic, 6);
    }
  }

  // --- Update ----------------------------------------------------------------

  // people: [{ x, y, z }] for the forward sensor.
  step(dt, view, people) {
    this.timer += dt;
    if (this.timer > 0.2) {
      this.timer = 0;
      this.manage(view);
    }
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      if (car.burn >= 0) {
        this.detach(car);
        this.hooks.bail(car);
      } else if (car.physics.dead || car.driver.lost) {
        if (car.physics.dead) this.detach(car);
        else this.recycle(car);
      } else if (car.active) this.drive(car, dt, people);
    }
  }

  manage(view) {
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      const dx = car.physics.x - view.x;
      const dz = car.physics.z - view.z;
      const d = Math.hypot(dx, dz);
      const hidden = dx * view.dirX + dz * view.dirZ < 0 && d > 40;
      const surplus = this.cars.length > this.cap && hidden;
      const jammed = (car.driver.blocked > 20 || car.driver.stuck > 10) && (hidden || d > 90);
      if (d > RECYCLE || !this.bubble.isActive(car.physics.x, car.physics.z) || surplus || jammed) this.recycle(car);
    }
    for (let k = 0; k < SPAWN_TRIES && this.cars.length < this.cap; k++) this.spawn(view, 55, false);
  }

  // Moves the aim point along the route and returns { x, z, bend }.
  aim(car) {
    const { driver: d, physics: p } = car;
    while (d.route.length < 4 && !d.lost) this.graph.extend(d);
    let t = 0;
    let ax = 0;
    let az = 0;
    let len = 1;
    for (let guard = 0; guard < 6 && d.route.length; guard++) {
      const to = d.route[0];
      ax = to.x - d.from.x;
      az = to.z - d.from.z;
      len = Math.hypot(ax, az) || 1;
      t = ((p.x - d.from.x) * ax + (p.z - d.from.z) * az) / (len * len);
      if (t < 1) break;
      d.from = d.route.shift();
      while (d.route.length < 4 && !d.lost) this.graph.extend(d);
    }
    d.offLane = Math.abs((p.x - d.from.x) * az - (p.z - d.from.z) * ax) / len;
    // Walk ahead from the projected position.
    let left = 4.5 + p.speed * 0.35 + Math.max(0, t) * len;
    let from = d.from;
    let out = d.route[0] ?? d.from;
    for (const to of d.route) {
      const l = Math.hypot(to.x - from.x, to.z - from.z) || 1;
      out = to;
      if (left <= l) {
        out = { x: from.x + ((to.x - from.x) * left) / l, z: from.z + ((to.z - from.z) * left) / l };
        break;
      }
      left -= l;
      from = to;
    }
    return out;
  }

  drive(car, dt, people) {
    const { driver: d, physics: p } = car;
    const { cruise, panicBoost, junctionSpeed } = this.config;
    d.panic = Math.max(0, d.panic - dt);
    const target = this.aim(car);
    const dist = Math.max(2, Math.hypot(target.x - p.x, target.z - p.z));
    const error = angleTo(p.yaw, Math.atan2(target.x - p.x, target.z - p.z));

    let want = cruise[d.road.type] * d.mood * (d.panic ? panicBoost : 1);
    const far = d.route[1] ?? target;
    const bend = Math.abs(angleTo(p.yaw, Math.atan2(far.x - p.x, far.z - p.z)));
    want = Math.min(want, Math.max(4.5, want * (1 - bend * 0.9)));
    if (!d.panic) want = Math.min(want, this.junctionLimit(car, junctionSpeed));
    const gap = this.sense(car, people, error, bend);
    if (gap < Infinity) want = Math.min(want, Math.sqrt(2 * 4.5 * Math.max(0, gap - (d.obstacle?.still ? 4 : 2.2))));

    this.updatePatience(car, dt, want, gap);
    if (d.onRails) {
      const rate = want < d.speed ? (gap < 5 ? 16 : 7) : 3.5;
      d.speed += clamp(want - d.speed, -rate * dt, rate * dt);
      p.glide(dt, d.speed, clamp((2 * d.speed * Math.sin(error)) / dist, -2.2, 2.2));
      return;
    }
    this.driveFree(car, dt, want, error, dist);
  }

  // Full physics: the same steering idea, through pedals and wheel.
  driveFree(car, dt, want, error, dist) {
    const { driver: d, physics: p } = car;
    const { controls } = d;
    d.wobble += dt * 5;
    const sway = d.panic > 3 ? Math.sin(d.wobble) * 0.45 : 0;
    const curve = Math.atan((2 * p.spec.wheelBase * Math.sin(error)) / dist) / p.spec.maxSteer;
    d.stuck = want > 2 && Math.abs(p.speed) < 0.8 ? d.stuck + dt : Math.max(0, d.stuck - dt * 2);
    if (d.stuck > 2 && d.backing <= 0) d.backing = 1.6;
    d.backing = Math.max(0, d.backing - dt);
    const back = d.backing > 0;
    controls.steer = clamp(back ? -Math.sign(error || 1) : curve * 1.6 + sway, -1, 1);
    controls.throttle = !back && p.speed < want ? 1 : 0;
    controls.brake = back || p.speed > want + 1.5 ? 1 : 0;
    controls.handbrake = !back && want < 0.3 && Math.abs(p.speed) < 1;
    d.speed = Math.max(0, p.speed);

    if (d.offLane > 28) d.lost = true;
    const settled = !d.panic && d.offLane < 0.9 && Math.abs(error) < 0.25 && p.grounded === 4
      && Math.abs(p.vx * Math.cos(p.yaw) - p.vz * Math.sin(p.yaw)) < 0.8 && p.speed > 0;
    if (settled) d.onRails = true;
  }

  // Honks when held up, then pulls around anything that is not going to move.
  updatePatience(car, dt, want, gap) {
    const { driver: d } = car;
    const held = want < 0.6 && gap < 12;
    d.blocked = held ? d.blocked + dt : Math.max(0, d.blocked - dt * 3);
    d.honk -= dt;
    if (d.blocked > this.config.honkAfter && d.honk <= 0) {
      d.honk = 2.5 + Math.random() * 3;
      this.hooks.honk(car);
    }
    if (d.blocked > this.config.passAfter && d.obstacle?.still && !d.passing) {
      d.passing = 6;
      d.blocked = 0;
      d.ignore = d.obstacle.source;
      d.ignoreFor = 7;
      d.route.length = Math.min(d.route.length, 1);
      const [next] = d.route;
      if (next && !next.node) d.route.length = 0;
      else d.passing = 0;
    }
    // Two drivers waiting for each other: whoever loses patience first goes.
    const other = d.obstacle?.source;
    if (d.blocked > 1.5 && other?.driver && other.driver.speed < 0.5 && other.driver.ignore !== car
      && Math.cos(other.physics.yaw - car.physics.yaw) < 0.5) {
      d.ignore = other;
      d.ignoreFor = 3;
    }
    d.ignoreFor -= dt;
    if (d.ignoreFor <= 0) d.ignore = null;
  }

  // One car at a time takes a junction. The rest slow down and wait at the line.
  junctionLimit(car, slow) {
    const { driver: d, physics: p } = car;
    const now = this.world.time;
    if (d.node) {
      const away = Math.hypot(d.node.x - p.x, d.node.z - p.z);
      if (!d.route.some((w) => w.node === d.node) && away > d.node.radius) this.leaveNode(d);
    }
    const point = d.route.find((w) => w.node);
    if (!point) return Infinity;
    const { node } = point;
    const away = Math.hypot(node.x - p.x, node.z - p.z);
    const line = away - node.radius - 3;
    if (line > 18) return Infinity;
    const straight = d.road.type === 'highway' && !point.turning;
    // Cars going straight along the same road do not cross, so they share the junction.
    const shared = !point.turning && node.straightOn === d.road;
    if (node.holder && node.holder !== d && !shared && now - node.since < 5) {
      return Math.sqrt(2 * 4 * Math.max(0, line));
    }
    if (line < 6) {
      node.since = node.holder === d ? node.since : now;
      node.holder = d;
      node.straightOn = point.turning ? null : d.road;
      d.node = node;
    }
    return straight ? Infinity : slow + Math.max(0, line) * 0.4;
  }

  leaveNode(d) {
    if (d.node?.holder === d) d.node.holder = null;
    d.node = null;
  }

  // Distance to the nearest thing in the way. Sets driver.obstacle = { source, still }.
  sense(car, people, error, bend) {
    const { driver: d, physics: p } = car;
    // Looks where the car is about to go, and not far across a junction while turning.
    const c = Math.cos(p.yaw + error * 0.7);
    const s = Math.sin(p.yaw + error * 0.7);
    const reach = bend > 0.45 ? 3 + p.speed * 0.5 : 9 + (p.speed * p.speed) / 7;
    let best = Infinity;
    d.obstacle = null;
    const test = (source, x, z, rx, rz, still, oncoming) => {
      const dx = x - p.x;
      const dz = z - p.z;
      const ahead = dx * s + dz * c;
      if (ahead <= 0 || ahead > reach + rz + 3) return;
      const side = Math.abs(dx * c - dz * s);
      if (side > p.spec.halfWidth + rx + 0.35 || (oncoming && side > 1.5)) return;
      const gap = ahead - p.spec.halfLength - rz;
      if (gap < best) {
        best = gap;
        d.obstacle = { source, still };
      }
    };
    for (const v of this.vehicles.vehicles) {
      if (v === car || !v.active || v === d.ignore || v.isBoat) continue;
      const q = v.physics;
      if (Math.abs(q.y - p.y) > 2.5 || Math.abs(q.x - p.x) + Math.abs(q.z - p.z) > 60) continue;
      const cos = Math.cos(q.yaw - p.yaw);
      const sin = Math.abs(Math.sin(q.yaw - p.yaw));
      const a = Math.abs(cos);
      test(v, q.x, q.z, sin * q.spec.halfLength + a * q.spec.halfWidth, a * q.spec.halfLength + sin * q.spec.halfWidth,
        !v.driver && Math.hypot(q.vx, q.vz) < 0.5, cos < -0.7);
    }
    if (!d.panic) for (const o of people) if (Math.abs(o.y - p.y) < 2) test(o, o.x, o.z, 0.4, 0.4, false, false);
    return best;
  }
}
