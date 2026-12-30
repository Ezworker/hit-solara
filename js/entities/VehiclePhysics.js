// Arcade vehicle simulation for one car. No Three.js dependency.
// Heading: forward = (sin yaw, cos yaw), left = (cos yaw, -sin yaw). Origin sits at ground level.
import { boxVsBox, makeBox } from '../core/Collision.js';

const GRAVITY = 18; // Heavier than real life, so jumps feel snappy.
const SURFACE = {
  asphalt: { grip: 1, power: 1, drag: 0 },
  dirt: { grip: 0.6, power: 0.85, drag: 0.6 },
  sand: { grip: 0.5, power: 0.7, drag: 1.6 },
  water: { grip: 0.3, power: 0.3, drag: 4 },
};
const RIMS = { grip: 0.42, power: 0.6, drag: 3 };
const DROWN_TIME = 2;
const WHEELS = [[1, 1], [-1, 1], [1, -1], [-1, -1]]; // FL, FR, RL, RR
const BREAK_SPEED = 3;
const IDLE = { throttle: 0, brake: 0, steer: 0, handbrake: true };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

const hit = { nx: 0, nz: 0, depth: 0 };
const nearby = [];

export class VehiclePhysics {
  constructor(spec, x, z, yaw, world) {
    this.spec = spec;
    this.world = world;
    this.wheels = WHEELS.map(([sx, sz]) => ({
      x: (sx * spec.track) / 2, z: (sz * spec.wheelBase) / 2, comp: spec.sag, drop: 0,
    }));
    this.box = makeBox(x, z, spec.halfWidth, spec.halfLength, 0, 1);
    this.prev = {};
    this.hit = { speed: 0, scrape: 0, front: false, rear: false, x: 0, z: 0, from: null }; // Hardest contact since last read.
    this.pull = 0; // Steering drift from damage.
    this.power = 1;
    this.tuneAccel = 1; // Garage upgrades.
    this.tuneTop = 1;
    this.flat = false; // Tyres popped by a spike strip.
    this.agility = 1; // Raised in Focus Mode, so steering stays quick while time is slow.
    this.throttle = 0; // What the driver last asked for, and the change of speed it made. For effects only.
    this.handbrake = false;
    this.surge = 0;
    this.onBreak = null; // Called with (collider, this) when a breakable prop snaps.
    this.place(x, z, yaw);
  }

  // Sets the car upright and at rest.
  place(x, z, yaw, y = this.world.getGroundHeightAt(x, z)) {
    Object.assign(this, {
      x, y, z, yaw, vx: 0, vy: 0, vz: 0, yawRate: 0,
      pitch: 0, roll: 0, pitchRate: 0, rollRate: 0,
      steer: 0, spin: 0, speed: 0, grounded: 4, surface: 'asphalt',
      waterTime: 0, dead: false, flooded: false, inWater: false, drifting: false, impact: 0, asleep: false,
    });
    for (const w of this.wheels) { w.comp = this.spec.sag; w.drop = 0; }
    this.hit.speed = 0;
    this.hit.scrape = 0;
    this.syncBox();
    this.savePrevious();
  }

  savePrevious() {
    const { x, y, z, yaw, pitch, roll } = this;
    Object.assign(this.prev, { x, y, z, yaw, pitch, roll });
  }

  syncBox() {
    const { box } = this;
    box.x = this.x;
    box.z = this.z;
    box.c = Math.cos(this.yaw);
    box.s = Math.sin(this.yaw);
    box.y0 = this.y + 0.25;
    box.y1 = this.y + this.spec.height;
  }

  // input: { throttle 0..1, brake 0..1, steer -1..1 (+ is left), handbrake }
  step(dt, input, colliders) {
    this.savePrevious();
    const controls = input && !this.dead ? input : IDLE;
    this.throttle = controls.throttle;
    this.handbrake = Boolean(controls.handbrake && input);
    this.updateWater(dt);
    this.updateSuspension(dt);
    this.updateDrive(dt, controls);

    // Two half steps at speed, so thin rails are never skipped.
    const steps = Math.hypot(this.vx, this.vz) > 25 ? 2 : 1;
    for (let i = 0; i < steps; i++) {
      this.x += (this.vx * dt) / steps;
      this.z += (this.vz * dt) / steps;
      this.yaw += (this.yawRate * dt) / steps;
      this.collide(colliders);
    }
    this.syncBox();
    this.asleep = !input && this.grounded === 4 && Math.abs(this.vy) < 0.05
      && Math.hypot(this.vx, this.vz) < 0.05 && Math.abs(this.yawRate) < 0.02;
  }

  updateWater(dt) {
    const { waterLevel } = this.world;
    const depth = waterLevel - this.world.getTerrainHeightAt(this.x, this.z);
    this.inWater = depth > 0.8 && this.y < waterLevel - 0.1;
    if (!this.inWater) {
      this.waterTime = 0;
      return;
    }
    this.waterTime += dt;
    if (this.waterTime >= DROWN_TIME) this.dead = this.flooded = true;
    const drag = Math.exp(-2.2 * dt);
    this.vx *= drag;
    this.vz *= drag;
    this.yawRate *= drag;
    // Bobs at first, then sinks once the engine is dead.
    const target = this.flooded ? -1.1 : (waterLevel - 0.5 - this.y) * 1.5;
    this.vy += (target - this.vy) * Math.min(1, 5 * dt) + GRAVITY * dt;
  }

  // Four springs push on height, pitch and roll. Load transfer adds dive, squat and lean.
  updateSuspension(dt) {
    const { spec, world } = this;
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    const k = GRAVITY / (4 * spec.sag);
    const damp = (2 * Math.sqrt(4 * k) * spec.damping) / 4;
    let lift = 0;
    let pitchForce = 0;
    let rollForce = 0;
    let push = 0;
    this.grounded = 0;
    for (const w of this.wheels) {
      const y = this.y - this.pitch * w.z + this.roll * w.x;
      const g = world.getGroundHeightAt(this.x + w.x * c + w.z * s, this.z - w.x * s + w.z * c, this.y + 0.4);
      const comp = g + spec.sag - y;
      w.drop = clamp(g - y, -spec.sag, 0.22);
      if (comp > 0) {
        this.grounded++;
        const f = Math.max(0, k * comp + damp * clamp((comp - Math.max(0, w.comp)) / dt, -5, 5));
        lift += f;
        pitchForce -= f * w.z;
        rollForce += f * w.x;
        push = Math.max(push, comp - spec.sag - 0.25);
      }
      w.comp = comp;
    }
    this.vy = clamp(this.vy + (lift - GRAVITY) * dt, -45, 12);
    this.y += this.vy * dt;
    if (push > 0) { // Bump stop.
      this.y += push * 0.5;
      this.vy = Math.max(this.vy, 0);
    }
    const settle = this.grounded ? 0 : 1.5; // Levels out in the air.
    this.pitchRate += (pitchForce / 1.9 - this.pitch * settle * 4) * dt;
    this.rollRate += (rollForce / 0.7 - this.roll * settle * 4) * dt;
    this.pitchRate *= Math.exp(-1.2 * dt);
    this.rollRate *= Math.exp(-1.2 * dt);
    this.pitch = clamp(this.pitch + this.pitchRate * dt, -0.6, 0.6);
    this.roll = clamp(this.roll + this.rollRate * dt, -0.5, 0.5);
  }

  updateDrive(dt, input) {
    const { spec } = this;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    let forward = this.vx * fx + this.vz * fz;
    let side = this.vx * fz - this.vz * fx;
    const steerLimit = spec.maxSteer / (1 + Math.abs(forward) * spec.steerFalloff);
    const steerTarget = (input.steer + (Math.abs(forward) > 4 ? this.pull : 0)) * steerLimit;
    this.steer = approach(this.steer, steerTarget, (Math.abs(steerTarget) < Math.abs(this.steer) ? 4 : 2.4) * this.agility * dt);

    if (this.grounded >= 2) {
      this.surface = this.world.getSurfaceTypeAt(this.x, this.z, this.y + 0.4);
      const ground = this.flat ? RIMS : SURFACE[this.surface];
      const before = forward;

      if (input.throttle > 0) {
        if (forward < -0.5) forward += spec.brake * input.throttle * dt;
        else forward += spec.accel * this.power * this.tuneAccel * input.throttle * ground.power * Math.max(0, 1 - (forward / (spec.topSpeed * this.tuneTop)) ** 2) * dt;
      }
      if (input.brake > 0) {
        if (forward > 0.5) forward = Math.max(0, forward - spec.brake * input.brake * Math.max(0.6, ground.grip) * dt);
        else forward = Math.max(-spec.reverseSpeed, forward - spec.accel * 0.7 * input.brake * dt);
      }
      let drag = 0.6 + ground.drag + (input.throttle || input.brake ? 0 : 1.6);
      if (input.handbrake) drag += 7;
      forward = approach(forward, 0, drag * dt);

      // Grip limits how fast the car can turn and how fast it stops sliding.
      const grip = (input.handbrake ? spec.handbrakeGrip : spec.grip) * ground.grip;
      let yawTarget = (forward * Math.tan(this.steer)) / spec.wheelBase;
      const limit = (spec.grip * ground.grip * (input.handbrake ? 1.5 : 1.05)) / Math.max(3, Math.abs(forward));
      yawTarget = clamp(yawTarget, -limit, limit);
      this.yawRate += (yawTarget - this.yawRate) * Math.min(1, (input.handbrake ? 5 : 9) * dt);
      side = approach(side, 0, Math.max(grip, Math.abs(side) * grip * 0.12) * dt);
      this.drifting = Math.abs(side) > 3;

      this.surge = (forward - before) / dt;
      this.pitchRate -= clamp(this.surge, -22, 14) * 0.3 * dt;
      this.rollRate += clamp(forward * this.yawRate, -16, 16) * 0.75 * dt;
      this.vx = fx * forward + fz * side;
      this.vz = fz * forward - fx * side;
    }
    this.speed = forward;
    this.spin += (forward / spec.wheelRadius) * dt;
  }

  collide(colliders) {
    const { spec, box } = this;
    this.syncBox();
    colliders.query(this.x, this.z, spec.halfLength + 0.5, nearby);
    for (const b of nearby) {
      if (b.soft || b.y0 > box.y1 || b.y1 < box.y0 || !boxVsBox(box, b, hit)) continue;
      if (b.prop && this.onBreak && Math.hypot(this.vx, this.vz) > BREAK_SPEED) {
        this.onBreak(b, this);
        this.vx *= 1 - b.prop.slow;
        this.vz *= 1 - b.prop.slow;
        continue;
      }
      this.x += hit.nx * hit.depth;
      this.z += hit.nz * hit.depth;
      this.bounce(hit.nx, hit.nz, 0, 0, 0);
      this.syncBox();
    }
  }

  // Impulse against a surface with normal n moving at (ox, oz). Returns the impulse size.
  bounce(nx, nz, ox, oz, otherInvMass) {
    const into = (this.vx - ox) * nx + (this.vz - oz) * nz;
    if (into >= 0) return 0;
    // Contact point: average of the corners that face the surface.
    const { box, spec } = this;
    const a = box.c * nx - box.s * nz; // Normal along the local X axis.
    const b = box.s * nx + box.c * nz; // Normal along the local Z axis.
    const lx = Math.abs(a) < 0.08 ? 0 : -Math.sign(a) * spec.halfWidth;
    const lz = Math.abs(b) < 0.08 ? 0 : -Math.sign(b) * spec.halfLength;
    const rx = lx * box.c + lz * box.s;
    const rz = -lx * box.s + lz * box.c;
    const arm = rz * nx - rx * nz;
    const invMass = 1 / spec.mass;
    const invInertia = invMass / 2.4;
    const j = (-into * 1.12) / (invMass + otherInvMass + arm * arm * invInertia);
    this.vx += nx * j * invMass;
    this.vz += nz * j * invMass;
    this.yawRate = clamp(this.yawRate + arm * j * invInertia, -3.5, 3.5);
    // Light scrape friction, so side-swipes keep sliding along the wall.
    const slow = 1 - Math.min(0.25, -into * 0.012);
    const along = this.vx * -nz + this.vz * nx;
    const { hit: h } = this;
    h.scrape = Math.max(h.scrape, Math.abs(along));
    if (-into > h.speed) Object.assign(h, { speed: -into, front: b < -0.5, rear: b > 0.5, x: this.x + rx, z: this.z + rz });
    this.vx -= -nz * along * (1 - slow);
    this.vz -= nx * along * (1 - slow);
    if (-into > this.impact) Object.assign(this, { impact: -into, impactX: -nx, impactZ: -nz }); // Points at what was hit.
    this.asleep = false;
    return j;
  }

  // Cheap movement for traffic that follows its lane: no springs, no wall checks.
  glide(dt, speed, yawRate) {
    this.savePrevious();
    this.surge = (speed - this.speed) / dt;
    this.throttle = 0;
    this.handbrake = false;
    this.yaw += yawRate * dt;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    this.vx = fx * speed;
    this.vz = fz * speed;
    this.vy = 0;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    const half = this.spec.wheelBase / 2;
    const front = this.world.getGroundHeightAt(this.x + fx * half, this.z + fz * half, this.y + 0.5);
    const rear = this.world.getGroundHeightAt(this.x - fx * half, this.z - fz * half, this.y + 0.5);
    this.y += ((front + rear) / 2 - this.y) * Math.min(1, 14 * dt);
    this.pitch += (Math.atan2(rear - front, half * 2) - this.pitch) * Math.min(1, 10 * dt);
    this.roll += (speed * yawRate * 0.008 - this.roll) * Math.min(1, 6 * dt);
    this.steer = Math.atan2(yawRate * half * 2, Math.max(3, speed));
    this.yawRate = yawRate;
    this.speed = speed;
    this.spin += (speed / this.spec.wheelRadius) * dt;
    this.pitchRate = this.rollRate = 0;
    this.grounded = 4;
    for (const w of this.wheels) { w.drop = 0; w.comp = this.spec.sag; }
    this.syncBox();
  }

  // Resolves this car against another. Both get pushed. Returns true on contact.
  collideWith(other) {
    if (this.box.y0 > other.box.y1 || other.box.y0 > this.box.y1) return false;
    if (!boxVsBox(this.box, other.box, hit)) return false;
    const { nx, nz, depth } = hit;
    const share = other.spec.mass / (this.spec.mass + other.spec.mass);
    this.x += nx * depth * share;
    this.z += nz * depth * share;
    other.x -= nx * depth * (1 - share);
    other.z -= nz * depth * (1 - share);
    const { vx, vz } = this;
    this.bounce(nx, nz, other.vx, other.vz, 1 / other.spec.mass);
    other.bounce(-nx, -nz, vx, vz, 1 / this.spec.mass);
    this.syncBox();
    other.syncBox();
    other.asleep = false;
    return true;
  }
}
