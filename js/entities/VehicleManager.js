// Owns every car: spawns parked ones inside the active bubble, steps physics, poses models.
import { VehiclePhysics } from './VehiclePhysics.js';

const WHEEL_NAMES = ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'];

export class VehicleManager {
  constructor(scene, assets, world, bubble, colliders, specs) {
    Object.assign(this, { scene, assets, world, bubble, colliders, specs });
    this.vehicles = [];
  }

  spawn(def) {
    const spec = this.specs[def.type];
    const model = this.assets.getModel(def.type);
    model.rotation.order = 'YXZ';
    const wheels = WHEEL_NAMES.map((name) => model.getObjectByName(name)).filter(Boolean);
    const vehicle = {
      def, model, name: spec.name,
      physics: new VehiclePhysics(spec, def.x, def.z, def.yaw, this.world),
      wheels: wheels.map((node) => ({ node, y: node.position.y })),
    };
    for (const { node } of vehicle.wheels) node.rotation.order = 'YXZ';
    this.scene.add(model);
    this.vehicles.push(vehicle);
    return vehicle;
  }

  // Cars left outside the bubble return to their parking spot. "keep" cars stay where you left
  // them, unless they were lost to the water.
  stream(driven) {
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      const { physics, def } = v;
      const active = v === driven || this.bubble.isActive(physics.x, physics.z);
      v.active = active;
      v.model.visible = active;
      if (active) continue;
      if (def.keep) {
        if (physics.dead) physics.place(def.x, def.z, def.yaw);
        continue;
      }
      this.scene.remove(v.model);
      this.vehicles.splice(i, 1);
    }
    for (const def of this.world.vehicleSpawns) {
      if (this.vehicles.some((v) => v.def === def)) continue;
      if (def.keep || this.bubble.isActive(def.x, def.z)) this.spawn(def).active = true;
    }
  }

  step(dt, driven, input) {
    for (const v of this.vehicles) {
      if (!v.active) continue;
      if (v === driven || !v.physics.asleep) v.physics.step(dt, v === driven ? input : null, this.colliders);
      else v.physics.savePrevious();
    }
    for (let i = 0; i < this.vehicles.length; i++) {
      for (let j = i + 1; j < this.vehicles.length; j++) {
        const [a, b] = [this.vehicles[i], this.vehicles[j]];
        if (!a.active || !b.active || (a.physics.asleep && b.physics.asleep)) continue;
        if (Math.abs(a.physics.x - b.physics.x) + Math.abs(a.physics.z - b.physics.z) < 9) a.physics.collideWith(b.physics);
      }
    }
  }

  // Closest usable car within reach of a point.
  nearest(x, y, z, reach) {
    let best = null;
    let bestD = reach;
    for (const v of this.vehicles) {
      const { box, dead } = v.physics;
      if (!v.active || dead || Math.abs(v.physics.y - y) > 2) continue;
      const dx = x - box.x;
      const dz = z - box.z;
      const ex = Math.max(0, Math.abs(dx * box.c - dz * box.s) - box.hw);
      const ez = Math.max(0, Math.abs(dx * box.s + dz * box.c) - box.hd);
      const d = Math.hypot(ex, ez);
      if (d < bestD) { bestD = d; best = v; }
    }
    return best;
  }

  // Poses models between the last two physics steps.
  render(alpha) {
    for (const v of this.vehicles) {
      if (!v.active) continue;
      const { physics: p, model } = v;
      const mix = (key) => p.prev[key] + (p[key] - p.prev[key]) * alpha;
      model.position.set(mix('x'), mix('y'), mix('z'));
      model.rotation.set(mix('pitch'), mix('yaw'), mix('roll'));
      v.wheels.forEach(({ node, y }, i) => {
        node.position.y = y + p.wheels[i].drop;
        node.rotation.set(p.spin, i < 2 ? p.steer : 0, 0);
      });
    }
  }
}
