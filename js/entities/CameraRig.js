// Third-person follow camera, shared by on-foot and driving.
import { segmentVsBox } from '../core/Collision.js';

const FOOT = { distance: 4.6, height: 1.55, pitch: 0.2 };
const DRIVE = { distance: 7.6, height: 1.5, pitch: 0.2 };
const RECENTER_DELAY = 1.1;
const nearby = [];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class CameraRig {
  constructor(camera, world, colliders) {
    Object.assign(this, { camera, world, colliders });
    this.yaw = 0;
    this.pitch = FOOT.pitch;
    this.distance = FOOT.distance;
    this.height = FOOT.height;
    this.reach = 1; // Shortened when a wall is in the way.
    this.idle = 0;
    this.shake = 0;
    this.baseFov = camera.fov;
  }

  addShake(amount) {
    this.shake = Math.min(1, Math.max(this.shake, amount));
  }

  snap(yaw) {
    this.yaw = yaw;
    this.pitch = FOOT.pitch;
    this.reach = 1;
  }

  // target: { x, y, z }. drive: { yaw, speed } while in a car, otherwise null.
  update(dt, look, target, drive) {
    this.idle = look.x || look.y ? 0 : this.idle + dt;
    this.yaw -= look.x;
    this.pitch = clamp(this.pitch + look.y, -0.35, 1.25);

    const mode = drive ? DRIVE : FOOT;
    const ease = 1 - Math.exp(-5 * dt);
    const speed = drive ? Math.abs(drive.speed) : 0;
    this.distance += (mode.distance + speed * 0.045 - this.distance) * ease;
    this.height += (mode.height - this.height) * ease;
    if (drive && this.idle > RECENTER_DELAY && speed > 2) {
      const behind = drive.speed < -2 ? drive.yaw + Math.PI : drive.yaw;
      const turn = Math.atan2(Math.sin(behind - this.yaw), Math.cos(behind - this.yaw));
      this.yaw += turn * (1 - Math.exp(-3 * dt));
      this.pitch += (mode.pitch - this.pitch) * (1 - Math.exp(-2 * dt));
    }

    const cp = Math.cos(this.pitch);
    const dx = -Math.sin(this.yaw) * cp * this.distance;
    const dy = Math.sin(this.pitch) * this.distance;
    const dz = -Math.cos(this.yaw) * cp * this.distance;
    const ox = target.x;
    const oy = target.y + this.height;
    const oz = target.z;

    let clear = 1;
    this.colliders.query(ox + dx / 2, oz + dz / 2, this.distance / 2 + 1, nearby);
    for (const b of nearby) {
      // Ignore thin things like trunks, poles and rails: they would make the camera jump.
      if (Math.min(b.hw, b.hd) < 0.5) continue;
      clear = Math.min(clear, segmentVsBox(ox, oy, oz, dx, dy, dz, b));
    }
    clear = Math.max(0.12, clear * 0.92);
    this.reach = clear < this.reach ? clear : this.reach + (clear - this.reach) * ease;

    const x = ox + dx * this.reach;
    const z = oz + dz * this.reach;
    const floor = Math.max(this.world.getGroundHeightAt(x, z, target.y + 1.5), this.world.waterLevel) + 0.35;
    const y = Math.max(oy + dy * this.reach, floor);

    this.shake *= Math.exp(-6 * dt);
    const jolt = () => (Math.random() - 0.5) * this.shake * 0.7;
    this.camera.position.set(x + jolt(), y + jolt(), z + jolt());
    this.camera.lookAt(ox, oy, oz);
    const fov = this.baseFov + Math.min(14, speed * 0.28);
    if (Math.abs(fov - this.camera.fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * ease;
      this.camera.updateProjectionMatrix();
    }
  }
}
