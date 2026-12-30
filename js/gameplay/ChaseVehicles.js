// Syndicate cars and boats that hunt the player. When they lose sight, they follow the trail the player
// left behind, so they can go anywhere the player went without needing a road map.
const SPACING = 4; // Metres between trail points.
const KEEP = 160;
const RETURN = 48; // How far behind a stuck chaser comes back.
const SHOT = { tone: 2200, decay: 0.12, gain: 0.38, thump: 160 };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const angleTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const between = ([a, b]) => a + Math.random() * (b - a);

export class ChaseVehicles {
  // config: the "chasers" section of data/missions.json.
  constructor({ vehicles, colliders, police, city, config }) {
    Object.assign(this, { vehicles, colliders, police, city, config });
    this.cars = [];
    this.trail = [];
    this.first = 0; // Number of the oldest trail point still kept.
  }

  // def: { type, paint, at: [x, z, yaw], band }. band: how hard it keeps up (1 = never lets go).
  add(group, { type, paint, at: [x, z, yaw], band = 1 }) {
    const v = this.vehicles.acquire(type, paint, x, z, yaw);
    v.driver = { gang: true, onRails: false, speed: 0, controls: { throttle: 0, brake: 0, steer: 0, handbrake: false } };
    v.mission = true;
    v.toughness = this.config.toughness;
    this.cars.push({ v, group, band, at: this.first + this.trail.length, cool: 2, stuck: 0, backing: 0, side: Math.random() < 0.5 ? -1 : 1, look: 0, sees: false, d: 0 });
  }

  get active() { return this.cars.map((c) => c.v); }

  alive(groups) {
    return this.cars.filter((c) => groups.includes(c.group));
  }

  // Everyone in the group is wrecked or far behind.
  lost(group) {
    return this.alive([group]).every((c) => c.d > this.config.lostAt[c.sees ? 1 : 0]);
  }

  // target: ActionLayer.target.
  step(dt, target) {
    const last = this.trail[this.trail.length - 1];
    if (!last || Math.hypot(last.x - target.x, last.z - target.z) > SPACING) this.trail.push({ x: target.x, z: target.z, y: target.y });
    if (this.trail.length > KEEP) {
      this.trail.shift();
      this.first++;
    }
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      const { v } = c;
      if (v.wrecked || v.physics.dead || !v.driver?.gang) { // Destroyed, sunk or stolen.
        if (v.driver?.gang) v.driver = null;
        v.mission = false;
        this.cars.splice(i, 1);
      } else this.drive(c, target, dt);
    }
  }

  drive(c, t, dt) {
    const { v } = c;
    const { physics: p } = v;
    const { controls } = v.driver;
    c.d = Math.hypot(t.x - p.x, t.z - p.z);
    c.look -= dt;
    if (c.look <= 0) {
      c.look = 0.3;
      c.sees = c.d < 90 && this.colliders.raycast(p.x, p.y + 1.3, p.z, t.x - p.x, t.y - p.y, t.z - p.z) > 0.97;
    }
    const far = c.d > 60 ? 1.3 : c.d > 30 ? 1.1 : 1;
    p.tuneTop = p.tuneAccel = far * c.band;
    let aim = c.sees && c.d < 45 ? this.beside(c, t) : this.followTrail(c, p, t);
    aim = this.police.avoid(v, aim, p);
    const error = angleTo(p.yaw, Math.atan2(aim.x - p.x, aim.z - p.z));
    let want = Math.min(p.spec.topSpeed * p.tuneTop, Math.max(8, 46 - Math.abs(error) * 34));
    if (c.sees && c.d < 14) want = Math.min(want, t.speed + 4);
    c.stuck = Math.abs(p.speed) < 1.2 && c.d > 9 ? c.stuck + dt : Math.max(0, c.stuck - dt);
    if (c.stuck > 1.4 && c.backing <= 0) c.backing = 1.3;
    c.backing = Math.max(0, c.backing - dt);
    if ((c.stuck > 6 || c.d > 150) && c.band >= 1 && this.comeBack(c, t)) return;
    const back = c.backing > 0;
    if (v.isBoat) controls.steer = clamp(back ? -error : error * 2.2, -1, 1);
    else {
      const reach = Math.max(4, Math.hypot(aim.x - p.x, aim.z - p.z));
      controls.steer = clamp(back ? -Math.sign(error || 1) : (Math.atan((2 * p.spec.wheelBase * Math.sin(error)) / Math.min(reach, 18)) / p.spec.maxSteer) * 1.7, -1, 1);
    }
    controls.throttle = !back && p.speed < want ? 1 : 0;
    controls.brake = back || p.speed > want + 2 ? 1 : 0;
    controls.handbrake = !v.isBoat && !back && Math.abs(error) > 1.1 && p.speed > 11;
    this.shoot(c, p, dt);
  }

  // Alongside the back wheel, taking turns nudging.
  beside(c, t) {
    const lead = Math.min(0.9, c.d / 34);
    const yaw = t.vehicle?.physics.yaw ?? Math.atan2(t.vx, t.vz);
    const off = c.side * (c.d < 9 && !c.v.isBoat ? 1 : 3.4);
    const back = c.v.isBoat ? 7 : 2.5;
    return {
      x: t.x + t.vx * lead - Math.sin(yaw) * back + Math.cos(yaw) * off, z: t.z + t.vz * lead - Math.cos(yaw) * back - Math.sin(yaw) * off,
    };
  }

  followTrail(c, p, t) {
    c.at = Math.max(c.at, this.first);
    const reach = 7 + Math.abs(p.speed) * 0.3;
    // Joins the trail at its nearest point, then only moves forward along it.
    let point = this.trail[c.at - this.first];
    while (point && Math.hypot(point.x - p.x, point.z - p.z) < reach) point = this.trail[++c.at - this.first];
    return point ?? t;
  }

  // Back on the trail, out of sight behind the player.
  comeBack(c, t) {
    const { view } = this.city;
    for (let i = this.trail.length - 1; i > 1; i--) {
      const a = this.trail[i];
      const d = Math.hypot(a.x - t.x, a.z - t.z);
      if (d < RETURN || (a.x - view.x) * view.dirX + (a.z - view.z) * view.dirZ > 0) continue;
      const next = this.trail[i + 1] ?? t;
      const yaw = Math.atan2(next.x - a.x, next.z - a.z);
      c.v.physics.place(a.x, a.z, yaw, a.y);
      Object.assign(c.v.physics, { vx: Math.sin(yaw) * 18, vz: Math.cos(yaw) * 18 });
      Object.assign(c, { at: this.first + i, stuck: 0, backing: 0 });
      return true;
    }
    return false;
  }

  shoot(c, p, dt) {
    c.cool -= dt;
    const { gun } = this.config;
    if (c.cool > 0 || !c.sees || c.d > gun.range) return;
    c.cool = between(gun.rate);
    this.police.fireAt(p.x + p.box.c * 0.9, p.y + 1.1, p.z - p.box.s * 0.9, c.d / gun.range, gun, SHOT);
  }

  clear() {
    for (const { v } of this.cars) {
      v.driver = null;
      v.mission = false;
      if (this.vehicles.vehicles.includes(v)) this.vehicles.release(v);
    }
    this.cars.length = 0;
    this.trail.length = 0;
    this.first = 0;
  }
}
