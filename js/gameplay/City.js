// The living city: owns traffic, pedestrians, damage, breakables and effects, and passes
// events between them. main.js only talks to this class.
import { boom, honk, shout, thud } from '../core/Sfx.js';
import { ParticleSystem } from '../core/ParticleSystem.js';
import { DebrisPool } from '../entities/DebrisPool.js';
import { PedestrianPool } from '../entities/PedestrianPool.js';
import { TrafficPool } from '../entities/TrafficPool.js';
import { Ambience } from '../world/Ambience.js';
import { RoadGraph } from '../world/RoadGraph.js';
import { Trails } from '../world/Trails.js';
import { DamageSystem } from './DamageSystem.js';
import { WheelEffects } from './WheelEffects.js';

export class City {
  constructor({ scene, assets, world, bubble, colliders, vehicles, population, effects }) {
    Object.assign(this, { world, vehicles, population });
    // Set by ActionLayer: crime(type, x, z), blast(x, z, blast, vehicle), smash(physics, prop).
    this.events = { crime() {}, blast() {}, smash() {} };
    this.graph = new RoadGraph(world);
    const { graph } = this;
    this.particles = new ParticleSystem(scene, effects, (x, z, y) => Math.max(world.getGroundHeightAt(x, z, y), world.waterLevel));
    this.trails = new Trails(scene);
    this.wheels = new WheelEffects({ world, vehicles, particles: this.particles, trails: this.trails });
    this.ambience = new Ambience({ world, particles: this.particles, data: effects });
    this.debris = new DebrisPool(scene, assets, world);
    this.geysers = [];
    this.plumes = []; // Smoke that keeps rising where something blew up.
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

  setQuality({ traffic, pedestrians, particles }) {
    this.particles.setBudget(particles);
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
    this.geysers.length = this.plumes.length = 0;
    this.particles.clear();
    this.trails.clear();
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
    const size = blast.radius / 11 + 0.35;
    this.damage.blastEffect(x, y, z, size);
    this.plumes.push({ x, y: y + 1, z, left: 3.4, size, due: 0 });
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
    this.events.smash(physics, prop);
    if (prop.splinters) this.particles.emit('splinter', 12, prop.x, prop.y + 0.7, prop.z, vx * 0.4, 0, vz * 0.4);
    else this.particles.emit('spark', 8, prop.x, prop.y + 0.4, prop.z, vx * 0.3, 0, vz * 0.3);
    this.particles.emit('dust', 3, prop.x, prop.y + 0.2, prop.z, vx * 0.15, 0, vz * 0.15, 1.4);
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
      g.due += dt * 130;
      const n = Math.floor(g.due);
      g.due -= n;
      this.gush(g, n);
      if (g.left <= 0) this.geysers.splice(i, 1);
    }
    for (let i = this.plumes.length - 1; i >= 0; i--) {
      const p = this.plumes[i];
      p.left -= dt;
      for (p.due += dt * 9; p.due >= 1; p.due--) {
        this.particles.emit('plume', 1, p.x, p.y, p.z, 0, 0, 0, p.size * (0.4 + p.left * 0.16));
        if (Math.random() < 0.5) this.particles.emit('ember', 1, p.x, p.y, p.z, 0, -2, 0, 0.8);
      }
      if (p.left <= 0) this.plumes.splice(i, 1);
    }
    this.wheels.step(dt, this.view);
  }

  // A burst hydrant: a column of water, thin arcs falling all around it, and splashes where they land.
  gush({ x, y, z }, n) {
    const { particles } = this;
    for (let k = 0; k < n; k++) {
      const roll = Math.random();
      const a = Math.random() * Math.PI * 2;
      const [s, c] = [Math.sin(a), Math.cos(a)];
      if (roll < 0.42) particles.emit('geyser', 1, x, y + 0.2, z);
      else if (roll < 0.84) particles.emit('arc', 1, x, y + 0.3, z, s * 2.7, 0, c * 2.7);
      else if (roll < 0.95) particles.emit('splash', 1, x + s * (2.2 + Math.random()), y + 0.1, z + c * (2.2 + Math.random()));
      else particles.emit('mist', 1, x, y + 2 + Math.random() * 2, z);
    }
  }

  render(alpha, dt, camera, pixelHeight) {
    this.pedestrians.render(alpha, dt);
    this.ambience.update(dt, camera, Math.atan2(this.view.dirX, this.view.dirZ));
    this.trails.render();
    this.particles.update(dt, camera, pixelHeight);
  }
}
