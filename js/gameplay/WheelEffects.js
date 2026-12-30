// What vehicles leave behind: tyre smoke, skidmarks, ruts and dirt off-road, and the wakes of boats.
// Reads the physics, never changes it.
import { Trails } from '../world/Trails.js';

const NEAR = 85;
const deck = { road: null, height: 0 };
const clamp = (v) => Math.max(0, Math.min(1, v));

export class WheelEffects {
  constructor({ world, vehicles, particles, trails }) {
    Object.assign(this, { world, vehicles, particles, trails });
    this.kept = new WeakMap(); // vehicle -> { pens, due }
  }

  step(dt, view) {
    for (const v of this.vehicles.vehicles) {
      if (!v.active || Math.abs(v.physics.x - view.x) + Math.abs(v.physics.z - view.z) > NEAR) continue;
      let k = this.kept.get(v);
      if (!k) this.kept.set(v, k = { pens: Array.from({ length: 4 }, Trails.pen), due: 0, spray: 0 });
      if (v.isBoat) this.boat(v.physics, k, dt);
      else this.car(v, k, dt);
    }
  }

  car({ physics: p, wrecked }, k, dt) {
    const speed = Math.abs(p.speed);
    const { c, s } = p.box;
    const slide = Math.abs(p.vx * c - p.vz * s);
    const hot = p.throttle > 0.85 && speed < 7 ? 0.9 * (1 - speed / 9) : 0; // Wheels spin on a full-throttle start.
    const locked = p.handbrake && speed > 4 ? 0.75 : 0;
    const rear = Math.max(clamp((slide - 2.2) / 5), hot, locked);
    const front = Math.max(clamp((slide - 5) / 6), p.surge < -13 && speed > 8 ? 0.4 : 0);
    const paved = p.surface === 'asphalt';
    const loose = !paved && p.surface !== 'water';
    if (wrecked || p.grounded < 2 || (rear < 0.06 && front < 0.06 && !(loose && speed > 3))) {
      for (const pen of k.pens) pen.on = false;
      return;
    }
    p.wheels.forEach((w, i) => {
      const pen = k.pens[i];
      const slip = i < 2 ? front : rear;
      const x = p.x + w.x * c + w.z * s;
      const z = p.z - w.x * s + w.z * c;
      const y = this.world.getGroundHeightAt(x, z, p.y + 0.6) + (paved && !this.world.roads.deckAt(x, z, p.y + 0.6, deck).road ? 0.075 : 0.035); // Sidewalks lie a little higher.
      if (paved) {
        if (slip < 0.06) pen.on = false;
        else {
          this.trails.lay(pen, 'rubber', x, y, z, 0.12, 0.35 + slip * 0.5);
          if (Math.random() < slip * 52 * dt) this.particles.emit('tyre', 1, x, y + 0.12, z, p.vx * 0.22, 0.1, p.vz * 0.22, 0.65 + slip * 0.6);
        }
        return;
      }
      if (!loose) return;
      this.trails.lay(pen, 'rut', x, y, z, 0.14, Math.min(0.6, 0.18 + slip * 0.4 + speed * 0.008));
      if (i < 2) return;
      // Rooster tails: thrown back and up off the driven wheels.
      const dig = Math.max(slip, clamp((speed - 5) / 18) * (p.throttle > 0.1 ? 1 : 0.35));
      const kind = p.surface === 'sand' ? 'sand' : 'dirt';
      const back = 1.5 + speed * 0.14;
      if (Math.random() < dig * 40 * dt) this.particles.emit(kind, 1, x, y + 0.1, z, p.vx * 0.3 - s * back, speed * 0.07, p.vz * 0.3 - c * back, 0.6 + dig * 0.6);
      if (Math.random() < dig * 16 * dt) this.particles.emit('clod', 1, x, y + 0.1, z, p.vx * 0.2 - s * back * 2, speed * 0.08, p.vz * 0.2 - c * back * 2);
    });
  }

  // Foam ribbons off both quarters, churned water between them, a plume behind the outboards, spray off the bow.
  boat(p, k, dt) {
    const speed = Math.abs(p.speed);
    if (speed < 2.5) {
      for (const pen of k.pens) pen.on = false;
      return;
    }
    const { waterLevel } = this.world;
    const { spec } = p;
    const { c, s } = p.box;
    const at = (side, along) => [p.x + c * side + s * along, p.z - s * side + c * along];
    const power = clamp(speed / 20);
    const lines = [[spec.halfWidth * 0.95, -spec.halfLength * 0.55, 0.3], [-spec.halfWidth * 0.95, -spec.halfLength * 0.55, 0.3], [0, -spec.halfLength * 1.02, 0.62]];
    lines.forEach(([side, along, half], i) => {
      const [x, z] = at(side, along);
      this.trails.lay(k.pens[i], 'foam', x, waterLevel + 0.04, z, half, (i < 2 ? 0.75 : 0.9) * (0.3 + power * 0.7));
    });
    k.due += dt * Math.min(46, speed * 2.4);
    for (; k.due >= 1; k.due--) {
      const [x, z] = at((Math.random() - 0.5) * 1.2, -spec.halfLength);
      const plume = Math.random() < 0.5;
      this.particles.emit(plume ? 'spray' : 'wake', 1, x, waterLevel + 0.1, z, -p.vx * 0.12, speed * (plume ? 0.2 : 0.09), -p.vz * 0.12, plume ? 1 + power * 0.6 : 0.8);
    }
    // The bow throws more water the faster it goes, and most of it to the outside of a turn.
    k.spray += dt * Math.max(0, speed - 5) * 2.2;
    for (; k.spray >= 1; k.spray--) {
      const side = Math.random() < 0.5 + p.yawRate * 0.35 ? -1 : 1;
      const [x, z] = at(side * 0.75, spec.halfLength * (0.15 + Math.random() * 0.45));
      this.particles.emit('spray', 1, x, waterLevel + 0.12, z, c * side * (1.6 + power * 2) + p.vx * 0.35, power * 1.6, -s * side * (1.6 + power * 2) + p.vz * 0.35);
      if (Math.random() < 0.35) this.particles.emit('mist', 1, x, waterLevel + 0.3, z, c * side * 1.5 + p.vx * 0.3, 0.4, -s * side * 1.5 + p.vz * 0.3, 0.5);
    }
  }
}
