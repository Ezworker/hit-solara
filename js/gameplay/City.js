// The living city: owns traffic, pedestrians, damage, breakables and effects, and passes
// events between them. main.js only talks to this class.
import { boom, honk, shout, thud } from '../core/Sfx.js';
import { DebrisPool } from '../entities/DebrisPool.js';
import { Particles } from '../entities/Particles.js';
import { PedestrianPool } from '../entities/PedestrianPool.js';
import { TrafficPool } from '../entities/TrafficPool.js';
import { RoadGraph } from '../world/RoadGraph.js';
import { DamageSystem } from './DamageSystem.js';

export class City {
  constructor({ scene, assets, world, bubble, colliders, vehicles, population }) {
    Object.assign(this, { world, vehicles, population });
    // Set by ActionLayer: crime(type, x, z), blast(x, z, blast, vehicle).
    this.events = { crime() {}, blast() {} };
    this.graph = new RoadGraph(world);
    const { graph } = this;
    this.particles = new Particles(scene);
    this.debris = new DebrisPool(scene, assets, world);
    this.geysers = [];
    this.wake = 0;
    this.view = { x: 0, z: 0, dirX: 0, dirZ: 1 };
    this.pedestrians = new PedestrianPool({ scene, assets, world, graph, bubble, colliders, vehicles, config: population.pedestrians });
    this.traffic = new TrafficPool({
      world, graph, vehicles, bubble, config: population.traffic,
      hooks: {
        honk: (car) => this.honk(car),
        bail: (car) => this.pedestrians.eject(car, car.physics.x + car.physics.box.c * -2, car.physics.z + car.physics.box.s * 2),
      },
    });
    this.damage = new DamageSystem({
      vehicles, particles: this.particles, debris: this.debris, config: population.damage,
      hooks: { explode: (v) => this.explode(v), impact: (v, amount) => this.impact(v, amount), ram: (x, z) => this.events.crime('ramPolice', x, z) },
    });
    this.sensed = [];
    this.pedestrians.onHit = (o, v, killed) => this.runOver(o, v, killed);
    vehicles.onBreak = (box, physics) => this.breakProp(box, physics);
  }

  setQuality({ traffic, pedestrians }) {
    this.traffic.cap = traffic;
    this.pedestrians.cap = pedestrians;
  }

  // Where the camera is and which way it looks, so nothing appears on screen.
  setView(camera, yaw) {
    Object.assign(this.view, { x: camera.position.x, z: camera.position.z, dirX: Math.sin(yaw), dirZ: Math.cos(yaw) });
  }

  // Fresh streets after a teleport.
  reset(x, z) {
    this.view.x = x;
    this.view.z = z;
    for (const car of [...this.traffic.cars]) this.traffic.recycle(car);
    this.pedestrians.clear();
    this.debris.clear();
    this.geysers.length = 0;
    this.traffic.prime(this.view);
    this.pedestrians.prime(this.view);
  }

  // --- Events ----------------------------------------------------------------

  honk(car) {
    const { x, y, z, box, spec } = car.physics;
    honk(this.distance(x, z));
    // Hazard flash on all four corners.
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const lx = sx * spec.halfWidth;
      const lz = sz * spec.halfLength;
      this.particles.emit('lamp', 1, x + lx * box.c + lz * box.s, y + 0.65, z - lx * box.s + lz * box.c);
    }
  }

  impact(vehicle, amount) {
    const { x, z } = vehicle.physics;
    thud(amount / 30, this.distance(x, z));
    if (vehicle.driver) vehicle.driver.onRails = false;
    if (amount < 6) return;
    if (vehicle.driver) vehicle.driver.panic = 7;
    this.pedestrians.scare(x, z, 14);
  }

  explode(vehicle) {
    const { x, y, z } = vehicle.physics;
    const { blastRadius: radius, blastPush: push, blastDamage: damage, blastHurt: hurt } = this.population.damage;
    this.blast(x, y, z, { radius, push, damage, hurt }, vehicle.byPlayer, vehicle);
  }

  // Any explosion. blast: { radius, push, damage (vehicles), hurt (people) }.
  blast(x, y, z, blast, byPlayer, source = null) {
    this.damage.blastEffect(x, y, z, blast.radius / 11 + 0.35);
    boom(this.distance(x, z));
    this.damage.pushVehicles(x, z, blast, source, byPlayer);
    this.pedestrians.blast(x, z, blast);
    this.scare(x, z, 45);
    this.events.blast(x, z, blast, source);
    if (byPlayer) this.events.crime('explosion', x, z);
  }

  runOver(o, vehicle, killed) {
    thud(0.5, this.distance(o.x, o.z));
    this.particles.emit('dust', 4, o.x, o.y + 0.5, o.z);
    if (o.role === 'civ' && Math.random() < 0.6) shout(this.distance(o.x, o.z), 130 + Math.random() * 110);
    if (vehicle.manned && o.role !== 'gang') this.events.crime(o.role === 'civ' ? (killed ? 'murder' : 'hitPed') : (killed ? 'copKilled' : 'copHurt'), o.x, o.z);
  }

  // Gunfire, crashes and blasts send people and drivers running.
  scare(x, z, radius) {
    this.pedestrians.scare(x, z, radius);
    this.traffic.scare(x, z, radius);
  }

  distance(x, z) {
    return Math.hypot(x - this.view.x, z - this.view.z);
  }

  breakProp(box, physics) {
    const { prop } = box;
    box.off = true;
    prop.hide();
    const { vx, vz } = physics;
    this.debris.spawn(prop.type, prop.x, prop.y + 0.15, prop.z, prop.yaw, vx * 0.75, 2.5 + Math.hypot(vx, vz) * 0.13, vz * 0.75, prop.scale);
    if (prop.splinters) this.particles.emit('splinter', 12, prop.x, prop.y + 0.7, prop.z, vx * 0.4, 0, vz * 0.4);
    else this.particles.emit('spark', 5, prop.x, prop.y + 0.4, prop.z, vx * 0.3, 0, vz * 0.3);
    if (prop.geyser) this.geysers.push({ x: prop.x, y: prop.y, z: prop.z, left: prop.geyser, due: 0 });
  }

  // Throws the driver of a traffic car onto the road. Returns the driver.
  ejectDriver(vehicle, x, z) {
    this.traffic.detach(vehicle);
    return this.pedestrians.eject(vehicle, x, z, true);
  }

  // --- Update ----------------------------------------------------------------

  // Before vehicle physics: drivers decide.
  stepTraffic(dt, player) {
    const { sensed } = this;
    sensed.length = 0;
    if (!player.vehicle) sensed.push(player);
    for (const o of this.pedestrians.people) if (o.state !== 'down' && !o.seat) sensed.push(o);
    this.traffic.step(dt, this.view, sensed);
  }

  // After vehicle physics: consequences.
  step(dt) {
    this.damage.step(dt, this.view);
    this.pedestrians.step(dt, this.view);
    this.debris.update(dt);
    for (let i = this.geysers.length - 1; i >= 0; i--) {
      const g = this.geysers[i];
      g.left -= dt;
      g.due += dt * 60;
      const n = Math.floor(g.due);
      g.due -= n;
      this.particles.emit('geyser', n, g.x, g.y + 0.2, g.z);
      if (g.left <= 0) this.geysers.splice(i, 1);
    }
    for (const v of this.vehicles.vehicles) if (v.isBoat && v.active) this.boatWake(v.physics, dt);
  }

  // Rooster tail from the outboards, plus spray off both sides of the bow.
  boatWake(p, dt) {
    const speed = Math.abs(p.speed);
    if (speed < 3) return;
    this.wake += dt * Math.min(70, speed * 3);
    const n = Math.floor(this.wake);
    this.wake -= n;
    const { waterLevel } = this.world;
    const { box, spec } = p;
    const sx = p.x - box.s * spec.halfLength;
    const sz = p.z - box.c * spec.halfLength;
    this.particles.emit('wake', n, sx, waterLevel + 0.1, sz, -p.vx * 0.12, speed * 0.13, -p.vz * 0.12);
    if (Math.random() > speed / 40) return;
    for (const side of [1, -1]) {
      this.particles.emit('wake', 1, p.x + box.s * 1.6 + box.c * side, waterLevel, p.z + box.c * 1.6 - box.s * side,
        box.c * side * 2 + p.vx * 0.3, 0, -box.s * side * 2 + p.vz * 0.3, 0.6);
    }
  }

  render(alpha, dt, camera, pixelHeight) {
    this.pedestrians.render(alpha, dt);
    this.particles.update(dt, camera, pixelHeight);
  }
}
