// Every police unit: who gets dispatched, how they drive, what officers do on foot, and who sees the player.
import { gunshot, loudness, setLoop } from '../core/Sfx.js';
import { Helicopter } from '../entities/Helicopter.js';
import { Roadblocks } from './Roadblocks.js';

const RECYCLE = 185;
const UNIFORMS = {
  cop: { shirts: ['#2f4570'], pants: ['#1c2333'] },
  swat: { shirts: ['#23262b'], pants: ['#1b1d21'] },
  fed: { shirts: ['#4a4a38'], pants: ['#22241f'] },
};
const SHOT = { pistol: { tone: 1900, decay: 0.15, gain: 0.4, thump: 150 }, rifle: { tone: 1500, decay: 0.17, gain: 0.42, thump: 110 } };
const angleTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const between = ([a, b]) => a + Math.random() * (b - a);

export class PoliceForce {
  // events: { bust(), hurtPlayer(amount), bark(tag), roadblock: {...} }
  constructor({ scene, assets, world, colliders, vehicles, city, wanted, routes, config, events, tracers }) {
    Object.assign(this, { world, colliders, vehicles, city, wanted, routes, config, events, tracers });
    this.people = city.pedestrians;
    this.units = [];
    this.officers = [];
    this.choppers = [0, 1].map(() => new Helicopter(scene, assets, world, colliders, config.chopper));
    this.roadblocks = new Roadblocks({
      scene, assets, world, graph: city.graph, vehicles, police: this, config: config.roadblock, events: events.roadblock,
    });
    Object.assign(this, { cap: 7, dispatch: 0, look: 0, seen: false, bust: 0, shotAt: false, flash: 0, patience: 1 }); // patience: scales the time an arrest takes.
    this.goal = { x: 0, z: 0 };
  }

  // --- Sight -----------------------------------------------------------------

  // Can someone at (x, y, z) see the target? facing limits the view to a forward cone.
  sees(x, y, z, reach, facing) {
    const { target: t } = this;
    const dx = t.x - x;
    const dz = t.z - z;
    const d = Math.hypot(dx, dz);
    if (d > reach) return false;
    if (facing !== undefined && d > 7 && Math.abs(angleTo(facing, Math.atan2(dx, dz))) > this.config.sight.patrolCone) return false;
    const eye = t.y + (t.crouching ? 0.75 : 1.3);
    return this.colliders.raycast(x, y, z, dx, eye - y, dz) > 0.98;
  }

  // Overpasses hide the player from the air.
  chopperSees(c) {
    if (c.gone || c.falling || c.leaving || !this.sees(c.x, c.y, c.z, this.config.sight.chopper * (this.wanted.override.sight ?? 1))) return false;
    const { road, height } = this.world.roads.deckAt(this.target.x, this.target.z, Infinity, this.world.deck);
    return !road || height < this.target.y + 2;
  }

  // Asked a few times a second. Patrol cars only see ahead. In a search, everyone looks less far.
  updateSight() {
    const { sight } = this.config;
    const hunting = this.wanted.state === 'pursuit';
    const scale = (hunting ? 1 : sight.searchScale) * (this.wanted.override.sight ?? 1);
    const cone = (yaw) => (hunting ? undefined : yaw);
    this.seen = this.choppers.some((c) => this.chopperSees(c));
    for (const o of this.officers) {
      o.sees = this.sees(o.x, o.y + 1.6, o.z, sight.foot * scale, cone(o.yaw));
      this.seen ||= o.sees;
    }
    for (const car of this.patrolCars()) {
      const { x, y, z, yaw } = car.physics;
      const sees = this.sees(x, y + 1.3, z, sight.car * scale, cone(yaw));
      if (car.unit) car.unit.sees = sees;
      this.seen ||= sees;
    }
  }

  // Manned police cars, on duty or in ordinary traffic.
  * patrolCars() {
    for (const v of this.vehicles.vehicles) if (v.active && v.spec.police && v.driver && !v.driver.empty && !v.wrecked) yield v;
  }

  // Would police notice something at this spot?
  near(x, z, radius) {
    for (const o of this.officers) if (Math.hypot(o.x - x, o.z - z) < radius) return true;
    for (const { physics: p } of this.patrolCars()) if (Math.hypot(p.x - x, p.z - z) < radius) return true;
    return this.choppers.some((c) => !c.gone && Math.hypot(c.x - x, c.z - z) < radius);
  }

  // --- Update ----------------------------------------------------------------

  // target: { x, y, z, vx, vz, speed, vehicle, crouching, body }
  step(dt, target, view) {
    this.target = target;
    this.view = view;
    this.city.traffic.patrol = !this.wanted.stars;
    this.look -= dt;
    if (this.look <= 0) {
      this.look = 0.2;
      this.updateSight();
    }
    this.officers = this.officers.filter((o) => !o.gone && !o.dead);
    this.wanted.step(dt, this.seen, target.x, target.z);
    const { stars } = this.wanted;
    if (stars) this.manage(dt, stars);
    for (let i = this.units.length - 1; i >= 0; i--) this.stepUnit(this.units[i], dt);
    this.stepChoppers(dt, stars);
    const plan = this.config.force[stars - 1];
    this.roadblocks.standingDown = !stars;
    this.roadblocks.step(dt, Boolean(plan?.roadblocks) && this.wanted.state === 'pursuit', target.body, Boolean(target.vehicle) && !target.vehicle.isBoat);
    this.stepBust(dt, stars);
    this.lightsAndSound(dt);
  }

  manage(dt, stars) {
    this.dispatch -= dt;
    if (this.dispatch > 0) return;
    this.dispatch = this.config.dispatchEvery;
    const plan = this.config.force[stars - 1];
    for (const type of ['fed_suv', 'bearcat', 'police_cruiser']) {
      const have = this.units.filter((u) => u.type === type).length;
      if (have >= (plan[type] ?? 0) || this.units.length >= Math.min(this.cap, this.wanted.override.units ?? Infinity)) continue;
      if (this.enlistPatrol(type) || this.sendUnit(type)) return;
    }
    const wanted = plan.chopper ?? 0;
    const flying = this.choppers.filter((c) => !c.gone && !c.falling).length;
    if (flying < wanted) {
      const c = this.choppers.find((h) => h.gone);
      const angle = Math.random() * 6.28;
      c?.launch(this.target.x + Math.sin(angle) * 130, this.target.z + Math.cos(angle) * 130, flying ? this.choppers.find((h) => !h.gone).phase + Math.PI : angle);
    }
  }

  // A patrol car already in traffic answers first.
  enlistPatrol(type) {
    if (type !== 'police_cruiser') return false;
    const car = this.city.traffic.cars.find((c) => c.spec.police);
    if (!car) return false;
    this.city.traffic.detach(car);
    this.addUnit(type, car);
    return true;
  }

  // Arrives by road, out of view, from as close as possible.
  sendUnit(type) {
    let best = null;
    let bestD = Infinity;
    for (let k = 0; k < 14; k++) {
      const spot = this.city.traffic.findSpot(this.view, 55, false);
      const d = spot && Math.hypot(spot.p.x - this.target.x, spot.p.z - this.target.z);
      if (spot && d < bestD) { bestD = d; best = spot; }
    }
    if (!best) return false;
    const { p, y } = best;
    const yaw = Math.abs(angleTo(best.yaw, Math.atan2(this.target.x - p.x, this.target.z - p.z))) > 1.6 ? best.yaw + Math.PI : best.yaw;
    this.addUnit(type, this.vehicles.acquire(type, undefined, p.x, p.z, yaw, null, y));
    return true;
  }

  idleDriver() {
    return { police: true, idle: true, onRails: false, speed: 0, controls: { throttle: 0, brake: 0, steer: 0, handbrake: true } };
  }

  addUnit(type, vehicle) {
    const { crew, role } = this.config.units[type];
    const unit = {
      type, vehicle, role, crew, out: [], state: 'drive', sees: false, route: [], replan: Math.random(), timer: 0,
      stuck: 0, backing: 0, side: Math.random() < 0.5 ? -1 : 1, search: null, blink: Math.random(),
    };
    vehicle.driver = { ...this.idleDriver(), idle: false, empty: false };
    vehicle.unit = unit;
    this.units.push(unit);
  }

  // Forgets a unit whose car was destroyed, stolen or recycled. Its officers carry on alone.
  dropUnit(unit) {
    this.units.splice(this.units.indexOf(unit), 1);
    unit.vehicle.unit = null;
    if (unit.vehicle.driver?.police) unit.vehicle.driver = null;
    for (const o of unit.out) o.unit = null;
  }

  // --- Driving ---------------------------------------------------------------

  stepUnit(unit, dt) {
    const { vehicle: v } = unit;
    const { physics: p } = v;
    const { target: t } = this;
    const d = Math.hypot(t.x - p.x, t.z - p.z);
    if (p.dead || v.burn >= 0) {
      if (unit.state === 'drive') this.dismount(unit);
      this.dropUnit(unit);
      return;
    }
    const hidden = (p.x - this.view.x) * this.view.dirX + (p.z - this.view.z) * this.view.dirZ < 0;
    if (!v.active || d > RECYCLE || (unit.stuck > 7 && hidden) || (d > 130 && hidden && this.wanted.stars > 1)) {
      for (const o of unit.out) o.gone = true;
      this.dropUnit(unit);
      this.vehicles.release(v);
      return;
    }
    if (unit.state === 'drive') this.drive(unit, dt, d);
    else this.waitForCrew(unit, dt, d);
  }

  drive(unit, dt, d) {
    const { vehicle: v } = unit;
    const { physics: p, driver } = v;
    const { target: t } = this;
    const { stars, state } = this.wanted;
    const chasing = state === 'pursuit';
    const goal = chasing ? t : this.searchPoint(unit, p.x, p.z);
    const gd = Math.hypot(goal.x - p.x, goal.z - p.z);
    const slowTarget = !t.vehicle || t.speed < 3.5;
    let want = p.spec.topSpeed;
    let aim;

    if (chasing && d < 45 && unit.sees) {
      unit.route.length = 0;
      if (slowTarget) {
        aim = t;
        want = d < 13 ? 0 : Math.min(18, (d - 10) * 1.4 + 3);
        if (d < 15 && Math.abs(p.speed) < 4) {
          this.dismount(unit);
          return;
        }
      } else aim = this.interceptPoint(unit, d, stars);
      if (!slowTarget) want = stars < 2 && d < 11 ? t.speed : t.speed + 5 + d * 0.5;
    } else {
      aim = this.followRoute(unit, dt, goal);
      want = chasing ? want : 13;
      if (gd < 14 && !chasing) want = 5;
    }
    aim = this.avoid(v, aim, p);
    const error = angleTo(p.yaw, Math.atan2(aim.x - p.x, aim.z - p.z));
    const reach = Math.max(4, Math.hypot(aim.x - p.x, aim.z - p.z));
    want = Math.min(want, Math.max(7, 44 - Math.abs(error) * 34));
    const c = driver.controls;
    unit.stuck = want > 2 && Math.abs(p.speed) < 1 ? unit.stuck + dt : Math.max(0, unit.stuck - dt);
    if (unit.stuck > 1.3 && unit.backing <= 0) unit.backing = 1.3;
    unit.backing = Math.max(0, unit.backing - dt);
    const back = unit.backing > 0;
    c.steer = clamp(back ? -Math.sign(error || 1) : (Math.atan((2 * p.spec.wheelBase * Math.sin(error)) / Math.min(reach, 18)) / p.spec.maxSteer) * 1.7, -1, 1);
    c.throttle = !back && p.speed < want ? 1 : 0;
    c.brake = back || p.speed > want + 2 ? 1 : 0;
    c.handbrake = !back && Math.abs(error) > 1.1 && p.speed > 11;
    driver.speed = Math.max(0, p.speed);
  }

  // One star: pull alongside. Two and up: go for the rear wheel and spin the player out.
  interceptPoint(unit, d, stars) {
    const { target: t } = this;
    const lead = Math.min(1.1, d / 32);
    const yaw = t.vehicle.physics.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const back = stars < 2 ? 5.5 : 1.7;
    const off = unit.side * (stars < 2 ? 3 : d < 9 ? 0.4 : 2.1);
    return { x: t.x + t.vx * lead - fx * back + fz * off, z: t.z + t.vz * lead - fz * back - fx * off };
  }

  followRoute(unit, dt, goal) {
    const { physics: p } = unit.vehicle;
    unit.replan -= dt;
    if (unit.replan <= 0 || !unit.route.length) {
      unit.replan = 1.6 + Math.random() * 0.6;
      unit.route = this.routes.route(p.x, p.z, goal.x, goal.z) ?? [];
      // Skip points already behind the car.
      while (unit.route.length > 2 && Math.hypot(unit.route[0].x - p.x, unit.route[0].z - p.z) < 10) unit.route.shift();
    }
    const reach = 9 + Math.abs(p.speed) * 0.3;
    while (unit.route.length > 1 && Math.hypot(unit.route[0].x - p.x, unit.route[0].z - p.z) < reach) unit.route.shift();
    return unit.route[0] ?? goal;
  }

  // Steers around whatever is just ahead, except the player.
  avoid(self, aim, p) {
    const c = Math.cos(p.yaw);
    const s = Math.sin(p.yaw);
    const reach = 6 + Math.abs(p.speed) * 0.7;
    for (const v of this.vehicles.vehicles) {
      if (v === self || !v.active || v === this.target.vehicle) continue;
      const dx = v.physics.x - p.x;
      const dz = v.physics.z - p.z;
      const ahead = dx * s + dz * c;
      const side = dx * c - dz * s;
      if (ahead < 1 || ahead > reach || Math.abs(side) > 2.3 || Math.abs(v.physics.y - p.y) > 2) continue;
      const dodge = side > 0 ? -3.4 : 3.4;
      return { x: p.x + s * ahead + c * (side + dodge), z: p.z + c * ahead - s * (side + dodge) };
    }
    return aim;
  }

  // Somewhere around the last known position, wider as time passes.
  searchPoint(seeker, x, z) {
    const { lastKnown, cooldown, timer } = this.wanted;
    const point = seeker.search;
    if (point && (seeker.searchUntil -= 1 / 60) > 0 && Math.hypot(point.x - x, point.z - z) > 8) return point;
    const spent = Number.isFinite(cooldown) ? 1 - timer / cooldown : 0.7;
    const r = 8 + spent * 70;
    const angle = Math.random() * 6.28;
    seeker.searchUntil = 9;
    seeker.search = { x: lastKnown.x + Math.sin(angle) * r, z: lastKnown.z + Math.cos(angle) * r };
    return seeker.search;
  }

  // --- Officers --------------------------------------------------------------

  dismount(unit) {
    const { physics: p } = unit.vehicle;
    unit.state = 'out';
    unit.timer = 0;
    unit.vehicle.driver.empty = true;
    Object.assign(unit.vehicle.driver.controls, { throttle: 0, brake: 0, steer: 0, handbrake: true });
    for (let k = 0; k < unit.crew; k++) {
      const side = k % 2 ? -1 : 1;
      const lx = side * (p.spec.halfWidth + 0.8);
      const lz = 0.6 - Math.floor(k / 2) * 1.6;
      const o = this.addOfficer(unit.role, p.x + lx * p.box.c + lz * p.box.s, p.y, p.z - lx * p.box.s + lz * p.box.c, p.yaw, { unit });
      if (o) unit.out.push(o);
    }
  }

  addOfficer(role, x, y, z, yaw, extra) {
    const r = this.config.roles[role];
    this.people.makeRoom();
    const o = this.people.create(x, y, z, yaw, {
      role, outfit: UNIFORMS[role], health: r.health, gun: r.weapon, cool: 0.6 + Math.random(), sees: false, home: { x, z }, ...extra,
    });
    if (!o) return null;
    o.health = r.health;
    o.brain = (person, dt) => this.think(person, dt);
    this.officers.push(o);
    return o;
  }

  // Parked with the crew out. When the player drives off, they pile back in.
  waitForCrew(unit, dt, d) {
    const { target: t } = this;
    unit.out = unit.out.filter((o) => !o.dead && !o.gone);
    if (!unit.out.length) {
      this.dropUnit(unit);
      return;
    }
    const leaving = d > 42 || (t.vehicle && t.speed > 7 && d > 13);
    unit.timer = leaving ? unit.timer + dt : 0;
    unit.recall = leaving;
    if (!leaving) return;
    const { physics: p } = unit.vehicle;
    for (const o of unit.out) if (Math.hypot(o.x - p.x, o.z - p.z) < 2.6 && o.state !== 'down') o.gone = true;
    unit.out = unit.out.filter((o) => !o.gone);
    if (unit.out.length && unit.timer < 3.5) return;
    for (const o of unit.out) o.unit = null; // Stragglers stay behind on foot.
    unit.out = [];
    unit.state = 'drive';
    unit.recall = false;
    unit.stuck = 0;
    unit.vehicle.driver.empty = false;
  }

  think(o, dt) {
    const r = this.config.roles[o.role];
    const { target: t } = this;
    const { stars, state } = this.wanted;
    o.aim = false;
    if (!stars) { // Off duty: stroll away like anyone else.
      o.brain = null;
      o.gun = null;
      o.state = 'walk';
      return;
    }
    if (o.unit?.recall) {
      const { physics: p } = o.unit.vehicle;
      this.people.moveTo(o, p.x, p.z, r.run, dt);
      return;
    }
    if (state !== 'pursuit') {
      if (o.post) this.people.advance(o, o.yaw, 0, 1, dt);
      else {
        const s = this.searchPoint(o, o.x, o.z);
        this.people.moveTo(o, s.x, s.z, 2.6, dt);
      }
      return;
    }
    const d = Math.hypot(t.x - o.x, t.z - o.z);
    const lethal = stars > 2 || this.shotAt || (stars === 2 && !(d < 7 && t.speed < 3));
    o.arresting = !lethal;
    if (!lethal) {
      if (d > 1.5) this.people.moveTo(o, t.x, t.z, r.run + 0.5, dt);
      else this.people.advance(o, Math.atan2(t.x - o.x, t.z - o.z), 0, 12, dt);
      if (d < 9 && Math.random() < 0.01) this.events.bark('cop_arrest');
      return;
    }
    if ((d > r.keep || !o.sees) && !o.post) this.people.moveTo(o, t.x, t.z, r.run, dt);
    else this.people.advance(o, Math.atan2(t.x - o.x, t.z - o.z), 0, 12, dt);
    if (!o.sees || d > r.range) return;
    o.aim = true;
    if (o.speed < 1) o.yaw = Math.atan2(t.x - o.x, t.z - o.z);
    o.cool -= dt;
    if (o.cool > 0) return;
    o.cool = between(r.rate);
    this.fireAt(o.x + Math.sin(o.yaw) * 0.7, o.y + 1.4, o.z + Math.cos(o.yaw) * 0.7, d / r.range, r, SHOT[r.weapon]);
    if (Math.random() < 0.05) this.events.bark('cop_shoot');
  }

  // Odds, not ballistics: fair and cheap. far is 0 (close) to 1 (at maximum range).
  fireAt(x, y, z, far, { accuracy, damage }, sound) {
    const { target: t } = this;
    const odds = accuracy * (1 - far * 0.55) * (t.speed > 6 ? 0.6 : 1) * (t.crouching ? 0.55 : 1);
    const hit = Math.random() < odds;
    const miss = () => (hit ? 0.2 : 1.6) * (Math.random() - 0.5) * 2;
    const tx = t.x + miss();
    const ty = t.y + 1.1 + miss() * 0.4;
    const tz = t.z + miss();
    this.tracers.add(x, y, z, tx, ty, tz);
    this.city.particles.emit('muzzle', 1, x, y, z);
    gunshot(sound, Math.hypot(x - this.view.x, z - this.view.z));
    if (!hit) return;
    if (t.vehicle) {
      this.city.particles.emit('spark', 3, tx, ty, tz);
      this.city.damage.hurt(t.vehicle, damage * 0.3);
      if (Math.random() < 0.28) this.events.hurtPlayer(damage);
    } else this.events.hurtPlayer(damage);
  }

  // Close officers at one or two stars, and a player who is not getting away.
  stepBust(dt, stars) {
    const { target: t } = this;
    const reach = t.vehicle ? 3.4 : 2;
    const cuffing = stars > 0 && stars <= 2 && t.speed < (t.vehicle ? 2.5 : 3) && !t.stunned
      && this.officers.some((o) => o.arresting && o.state !== 'down' && Math.hypot(o.x - t.x, o.z - t.z) < reach);
    this.bust = cuffing ? this.bust + dt : Math.max(0, this.bust - dt * 2);
    if (this.bust < this.config.bustTime * this.patience) return;
    this.bust = 0;
    this.events.bust();
  }

  // --- Helicopters -----------------------------------------------------------

  stepChoppers(dt, stars) {
    const { chopper } = this.config;
    this.choppers.forEach((c, i) => {
      if (c.gone) return;
      if ((this.config.force[stars - 1]?.chopper ?? 0) <= i) c.leaving = true;
      else c.leaving = false;
      const aim = this.wanted.state === 'pursuit' ? this.target : this.sweep(c, dt);
      c.step(dt, aim, (x, y, z) => this.city.blast(x, y, z, { radius: 9, push: 12, damage: 50, hurt: 130 }, true));
      if (c.gone) return;
      if (c.health < chopper.health * 0.5) {
        c.smoke -= dt;
        if (c.smoke <= 0) {
          c.smoke = 0.12;
          this.city.particles.emit('smoke', 1, c.x, c.y + 1.5, c.z);
        }
      }
      if (stars < chopper.gunFrom || c.falling || c.leaving || this.wanted.state !== 'pursuit') return;
      c.cool -= dt;
      if (c.cool > 0 || !this.chopperSees(c)) return;
      c.cool = chopper.rate * (0.7 + Math.random() * 0.8);
      this.fireAt(c.x, c.y + 0.3, c.z, 0.4, chopper, SHOT.rifle);
    });
  }

  // Search pattern: the light circles out from the last known position.
  sweep(c) {
    const { lastKnown } = this.wanted;
    const a = this.world.time * 0.7 + c.phase;
    const r = 14 + Math.sin(this.world.time * 0.23) * 12;
    this.goal.x = lastKnown.x + Math.sin(a) * r;
    this.goal.z = lastKnown.z + Math.cos(a) * r;
    return this.goal;
  }

  // --- Lights and sound ------------------------------------------------------

  lightsAndSound(dt) {
    this.flash += dt;
    const tick = this.flash > 0.13;
    if (tick) {
      this.flash = 0;
      this.red = !this.red;
    }
    let closest = Infinity;
    const cars = [...this.units.map((u) => u.vehicle), ...this.roadblocks.active.flatMap((b) => b.cars)];
    for (const v of cars) {
      const { x, y, z, box, spec } = v.physics;
      if (!this.wanted.stars || v.wrecked) continue;
      const d = Math.hypot(x - this.view.x, z - this.view.z);
      closest = Math.min(closest, d);
      if (!tick || d > 150) continue;
      const side = this.red ? 0.42 : -0.42;
      this.city.particles.emit(this.red ? 'beacon_r' : 'beacon_b', 1, x + box.c * side, y + spec.height + 0.12, z - box.s * side);
    }
    setLoop('siren', 0.09 * loudness(closest, 150));
    const air = Math.min(...this.choppers.map((c) => (c.gone ? Infinity : Math.hypot(c.x - this.view.x, c.y, c.z - this.view.z))));
    setLoop('rotor', 0.5 * loudness(air, 170));
  }

  // --- Endings ---------------------------------------------------------------

  // Heat is off: crews drive away as ordinary traffic.
  standDown() {
    this.shotAt = false;
    this.bust = 0;
    for (const unit of [...this.units]) {
      const { vehicle } = unit;
      const manned = unit.state === 'drive';
      this.dropUnit(unit);
      if (manned) this.city.traffic.adopt(vehicle);
    }
  }

  // Everything off the streets at once, for teleports and respawns.
  removeAll() {
    for (const unit of [...this.units]) {
      this.dropUnit(unit);
      this.vehicles.release(unit.vehicle);
    }
    for (const o of this.officers) o.gone = true;
    this.officers.length = 0;
    this.roadblocks.clear();
    for (const c of this.choppers) if (!c.gone) c.remove();
    Object.assign(this, { shotAt: false, bust: 0, seen: false, dispatch: 0.5 });
  }

  // The player took this car.
  lose(vehicle) {
    if (vehicle.unit) this.dropUnit(vehicle.unit);
    else vehicle.driver = null;
  }

  render(alpha, dt) {
    for (const c of this.choppers) c.render(alpha, dt);
  }
}
