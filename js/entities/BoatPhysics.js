// Speedboats: buoyancy and water handling on top of the shared vehicle collision code.
import { VehiclePhysics } from './VehiclePhysics.js';

const MIN_DEPTH = 0.55;
const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

export class BoatPhysics extends VehiclePhysics {
  place(x, z, yaw) {
    this.time = 0;
    super.place(x, z, yaw, this.world.waterLevel);
  }

  step(dt, input, colliders) {
    super.step(dt, input, colliders);
    this.asleep = false; // Moored boats keep bobbing.
  }

  depthAt(x, z) {
    return this.world.waterLevel - this.world.getTerrainHeightAt(x, z);
  }

  updateWater() {
    this.inWater = false; // Boats never flood.
  }

  // Rides a gentle swell. The bow lifts with speed and the hull banks into turns.
  updateSuspension(dt) {
    this.time += dt;
    const t = this.time;
    const swell = Math.sin(t * 1.3 + this.x * 0.12) * 0.06 + Math.sin(t * 2.1 + this.z * 0.17) * 0.04;
    const plane = Math.min(1, Math.abs(this.speed) / this.spec.topSpeed);
    const targetY = this.world.waterLevel + swell + plane * 0.16;
    const chop = plane * Math.sin(t * 9) * 0.02;
    const pitch = Math.sin(t * 1.1 + this.z * 0.1) * 0.02 - Math.min(0.13, plane * 0.3) * (1 - plane * 0.5) + chop;
    const roll = Math.sin(t * 0.9 + this.x * 0.1) * 0.025 - this.yawRate * plane * 0.28;
    this.vy = (targetY - this.y) * 5;
    this.y += this.vy * dt;
    this.pitch += (pitch - this.pitch) * Math.min(1, 4 * dt);
    this.roll += (roll - this.roll) * Math.min(1, 4 * dt);
    this.grounded = 4;
  }

  updateDrive(dt, input) {
    const { spec } = this;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    let forward = this.vx * fx + this.vz * fz;
    const before = forward;
    let side = this.vx * fz - this.vz * fx;
    this.steer = approach(this.steer, input.steer + this.pull * 0.5, 3 * dt);
    if (input.throttle) forward += spec.accel * this.power * Math.max(0, 1 - forward / spec.topSpeed) * dt;
    if (input.brake) forward = Math.max(-spec.reverseSpeed, forward - (forward > 0 ? spec.brake : spec.accel * 0.5) * dt);
    forward *= Math.exp(-(input.throttle ? 0.08 : 0.45) * dt);
    side = approach(side, 0, Math.max(1.5, Math.abs(side) * 1.6) * dt);
    // The rudder needs water moving past it, but the prop gives some bite at low speed.
    const bite = Math.min(1, Math.abs(forward) / 7 + (input.throttle ? 0.35 : 0)) * (forward < -0.5 ? -1 : 1);
    this.yawRate += (this.steer * spec.turnRate * bite - this.yawRate) * Math.min(1, 3 * dt);
    this.vx = fx * forward + fz * side;
    this.vz = fz * forward - fx * side;
    this.speed = forward;
    this.surge = (forward - before) / dt;
  }

  // Adds the shoreline to the usual wall checks.
  collide(colliders) {
    super.collide(colliders);
    const { box, spec } = this;
    for (const end of [0.9, 0, -0.9]) {
      const px = this.x + box.s * spec.halfLength * end;
      const pz = this.z + box.c * spec.halfLength * end;
      const depth = this.depthAt(px, pz);
      if (depth >= MIN_DEPTH) continue;
      const gx = this.depthAt(px + 3, pz) - this.depthAt(px - 3, pz);
      const gz = this.depthAt(px, pz + 3) - this.depthAt(px, pz - 3);
      const l = Math.hypot(gx, gz);
      if (l < 1e-3) continue;
      const push = Math.min(0.5, (MIN_DEPTH - depth) * 3);
      this.x += (gx / l) * push;
      this.z += (gz / l) * push;
      this.bounce(gx / l, gz / l, 0, 0, 0);
      this.syncBox();
    }
  }

  syncBox() {
    super.syncBox();
    this.box.y0 = this.y - this.spec.draft;
  }
}
