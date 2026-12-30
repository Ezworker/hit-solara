// Owns every vehicle: parked ones, traffic, and whatever the player leaves behind.
// Vehicles are reused through a free list, so driving around never allocates new models for long.
import { VehiclePhysics } from './VehiclePhysics.js';
import { BoatPhysics } from './BoatPhysics.js';
import { VehicleView } from './VehicleView.js';

const MAX_LOOSE = 6; // Abandoned traffic cars and wrecks kept around at once.

export class VehicleManager {
  constructor(scene, assets, world, bubble, colliders, specs) {
    Object.assign(this, { scene, assets, world, bubble, colliders, specs });
    this.vehicles = [];
    this.free = new Map();
    this.idleViews = new Map(); // "type|paint" -> views left over from resprays
    this.tuning = null; // data/economy.json garage section, set by EconomySystem
    this.onBreak = null; // (collider, physics) => void
  }

  // def: the parking spot this vehicle belongs to, or null for traffic.
  acquire(type, paint, x, z, yaw, def = null, y = undefined) {
    const key = `${type}|${paint ?? ''}`;
    const vehicle = this.free.get(key)?.pop() ?? this.create(key, type, paint);
    Object.assign(vehicle, { def, driver: null, active: true, mission: false }); // mission: the story still needs it.
    this.repair(vehicle);
    this.setMods(vehicle, 0, 0);
    vehicle.physics.place(x, z, yaw, y);
    this.vehicles.push(vehicle);
    return vehicle;
  }

  create(key, type, paint) {
    const spec = this.specs[type];
    const Physics = spec.kind === 'boat' ? BoatPhysics : VehiclePhysics;
    const physics = new Physics(spec, 0, 0, 0, this.world);
    physics.onBreak = (box, p) => this.onBreak?.(box, p);
    return { key, spec, name: spec.name, isBoat: spec.kind === 'boat', physics, view: new VehicleView(this.scene, this.assets, type, paint) };
  }

  // Garage upgrades, level 0 to 3.
  setMods(vehicle, armor, engine) {
    vehicle.mods = { armor, engine };
    const { physics } = vehicle;
    vehicle.toughness = this.tuning?.armor.scale[armor] ?? 1;
    physics.tuneAccel = this.tuning?.engine.accel[engine] ?? 1;
    physics.tuneTop = this.tuning?.engine.top[engine] ?? 1;
  }

  // Swaps the model for one in another colour.
  repaint(vehicle, paint) {
    const { type } = vehicle.view;
    const key = `${type}|${paint ?? ''}`;
    if (key === vehicle.key) return;
    vehicle.view.hide();
    if (!this.idleViews.has(vehicle.key)) this.idleViews.set(vehicle.key, []);
    this.idleViews.get(vehicle.key).push(vehicle.view);
    vehicle.view = this.idleViews.get(key)?.pop() ?? new VehicleView(this.scene, this.assets, type, paint);
    vehicle.key = key;
    vehicle.view.reset();
    if (vehicle.tier > 1) vehicle.view.setTier(vehicle.tier, vehicle.lost);
  }

  // A crew member's own car.
  personal(owner) {
    return this.vehicles.find((v) => v.def?.owner === owner);
  }

  release(vehicle) {
    const i = this.vehicles.indexOf(vehicle);
    if (i < 0) return; // Already released.
    this.vehicles.splice(i, 1);
    vehicle.view.hide();
    vehicle.driver = null;
    if (!this.free.has(vehicle.key)) this.free.set(vehicle.key, []);
    this.free.get(vehicle.key).push(vehicle);
  }

  // health: 100..0. burn: seconds until it explodes, or -1.
  repair(vehicle) {
    Object.assign(vehicle, { health: 100, tier: 1, burn: -1, wrecked: false, smoke: 0, lost: null });
    vehicle.physics.pull = 0;
    vehicle.physics.power = 1;
    vehicle.physics.flat = false;
    vehicle.unit = null; // Set by PoliceForce.
    vehicle.byPlayer = false; // True once the player is to blame for its condition.
    vehicle.view.reset();
    if (vehicle.view.damaged) vehicle.view.damaged.root.visible = false;
  }

  // Parked vehicles left outside the bubble return to their spot. "keep" ones stay where you left
  // them, unless they were wrecked or flooded.
  stream(driven) {
    let loose = 0;
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      const { physics, def } = v;
      v.active = v === driven || this.bubble.isActive(physics.x, physics.z);
      if (!def && !v.driver && !v.mission && v !== driven && ++loose > MAX_LOOSE) v.active = false;
      if (v.active || v.driver || v.mission) continue;
      if (def?.keep) {
        v.view.hide();
        if (physics.dead) {
          this.repair(v);
          physics.place(def.x, def.z, def.yaw);
        }
        continue;
      }
      this.release(v);
    }
    for (const def of this.world.vehicleSpawns) {
      if (this.vehicles.some((v) => v.def === def)) continue;
      if (def.keep || this.bubble.isActive(def.x, def.z)) this.acquire(def.type, def.paint, def.x, def.z, def.yaw, def);
    }
  }

  // Traffic on its lane is moved by TrafficPool, so it is skipped here until something hits it.
  step(dt, driven, input) {
    const { vehicles } = this;
    for (const v of vehicles) {
      if (!v.active || v.driver?.onRails) continue;
      if (v.staged) { // A scripted event is moving it.
        v.staged(dt);
        continue;
      }
      const controls = v === driven ? input : v.driver?.controls ?? null;
      if (controls || !v.physics.asleep) v.physics.step(dt, controls, this.colliders);
      else v.physics.savePrevious();
    }
    for (let i = 0; i < vehicles.length; i++) {
      const a = vehicles[i];
      const aIdle = a.physics.asleep || a.driver?.onRails;
      for (let j = i + 1; j < vehicles.length; j++) {
        const b = vehicles[j];
        if (!a.active || !b.active || a.staged || b.staged || (aIdle && (b.physics.asleep || b.driver?.onRails))) continue;
        if (Math.abs(a.physics.x - b.physics.x) + Math.abs(a.physics.z - b.physics.z) < 9.5 && a.physics.collideWith(b.physics)) {
          for (const v of [a, b]) if (v.driver) v.driver.onRails = false;
          a.physics.hit.from = b;
          b.physics.hit.from = a;
        }
      }
    }
  }

  // Closest vehicle you could get into. Moving ones are out of reach.
  nearest(x, y, z, reach) {
    let best = null;
    let bestD = reach;
    for (const v of this.vehicles) {
      const { box, dead } = v.physics;
      if (!v.active || dead || v.burn >= 0 || Math.abs(v.physics.y - y) > 2) continue;
      if (Math.hypot(v.physics.vx, v.physics.vz) > 5) continue;
      const dx = x - box.x;
      const dz = z - box.z;
      const ex = Math.max(0, Math.abs(dx * box.c - dz * box.s) - box.hw);
      const ez = Math.max(0, Math.abs(dx * box.s + dz * box.c) - box.hd);
      const d = Math.hypot(ex, ez);
      if (d < bestD) { bestD = d; best = v; }
    }
    return best;
  }

  render(alpha, camera, time, dt = 0) {
    for (const v of this.vehicles) {
      const running = (v.manned || (v.driver && !v.driver.empty)) && !v.wrecked && !v.physics.dead;
      if (v.active) v.view.render(v.physics, alpha, camera, time, dt, running);
      else v.view.hide();
    }
  }
}
