// The living city: owns traffic, pedestrians, damage, breakables and effects, and passes
// events between them. main.js only talks to this class.
import { honk } from '../core/Sfx.js';
import { DebrisPool } from '../entities/DebrisPool.js';
import { Particles } from '../entities/Particles.js';
import { PedestrianPool } from '../entities/PedestrianPool.js';
import { TrafficPool } from '../entities/TrafficPool.js';
import { RoadGraph } from '../world/RoadGraph.js';
import { DamageSystem } from './DamageSystem.js';

export class City {
  // onBlast(x, z, vehicle) lets the caller shake the camera and throw the player.
  constructor({ scene, assets, world, bubble, colliders, vehicles, population, onBlast }) {
    Object.assign(this, { world, vehicles, onBlast });
    const graph = new RoadGraph(world);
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
      hooks: { explode: (v) => this.explode(v, population.damage), impact: (v, amount) => this.impact(v, amount) },
    });
    this.sensed = [];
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
    honk(Math.hypot(x - this.view.x, z - this.view.z));
    // Hazard flash on all four corners.
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const lx = sx * spec.halfWidth;
      const lz = sz * spec.halfLength;
      this.particles.emit('lamp', 1, x + lx * box.c + lz * box.s, y + 0.65, z - lx * box.s + lz * box.c);
    }
  }

  impact(vehicle, amount) {
    const { x, z } = vehicle.physics;
    if (vehicle.driver) vehicle.driver.onRails = false;
    if (amount < 6) return;
    if (vehicle.driver) vehicle.driver.panic = 7;
    this.pedestrians.scare(x, z, 14);
  }

  explode(vehicle, { blastRadius, blastPush }) {
    const { x, z } = vehicle.physics;
    this.pedestrians.blast(x, z, blastRadius, blastPush);
    this.pedestrians.scare(x, z, 45);
    this.traffic.scare(x, z, 45);
    this.onBlast(x, z, vehicle);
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

  // Empties a traffic car for the player. The driver ends up on the pavement.
  carJack(vehicle, x, z) {
    if (!vehicle.driver) return;
    this.traffic.detach(vehicle);
    this.pedestrians.eject(vehicle, x, z);
  }

  // --- Update ----------------------------------------------------------------

  // Before vehicle physics: drivers decide.
  stepTraffic(dt, player) {
    const { sensed } = this;
    sensed.length = 0;
    if (!player.vehicle) sensed.push(player);
    for (const o of this.pedestrians.people) if (o.state !== 'down') sensed.push(o);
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
