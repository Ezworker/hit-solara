// The playable character on foot: walking, sprinting, jumping, swimming, and getting in and out of cars.
import { circleVsBox } from '../core/Collision.js';
import { Spring } from '../core/Spring.js';

const RADIUS = 0.35;
const HEIGHT = 1.8;
const WALK = 4.6;
const SPRINT = 8.2;
const AIM_WALK = 3.3;
const CROUCH = 2.3;
const STRUCK = 5.5; // A car moving at the player faster than this knocks them down.
const SWIM = 2.8;
const SWIM_FAST = 4.4;
const JUMP = 6.4;
const GRAVITY = 18;
const FLOAT = 1.35; // How far below the surface the feet hang while swimming.
const STEP_UP = 0.5;

const hit = { nx: 0, nz: 0, depth: 0 };
const nearby = [];
const turnTo = (from, to, t) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * t;

export class PlayerController {
  constructor(scene, assets, world, colliders, vehicles) {
    Object.assign(this, { world, colliders, vehicles });
    Object.assign(this, { scene, assets });
    this.setCharacter('mathew');
    this.vehicle = null;
    this.crouching = false;
    this.frozen = false; // Held in place by a car-jack or an arrest.
    this.aimYaw = null; // Faces this way instead of the way he walks.
    this.pose = null; // 'gun' raises both arms, 'talk' gestures with one.
    this.swing = 0; // Seconds left of a punch or throw.
    this.haste = 1; // Raised in Focus Mode.
    this.onLand = null; // (downward speed) => void
    this.onStruck = null; // (speed, nx, nz) => void, when a car hits him.
    this.phase = 0;
    this.recoil = 0; // Set by CombatSystem when a shot goes off, 0 to 1.
    this.reload = 0; // How far through a reload, 0 to 1. 0 when not reloading.
    this.stretch = new Spring(19, 0.36); // Squash and stretch: jumps and landings.
    this.lean = new Spring(12, 0.6);
    this.hips = new Spring(17, 0.5); // Height of the hips below standing.
    this.heading = 0;
    this.prev = {};
    this.place(0, 0, 0);
  }

  // Changes who is on screen. sprint: speed multiplier.
  setCharacter(name, sprint = 1) {
    if (this.model) this.scene.remove(this.model);
    this.model = this.assets.getModel(name);
    this.model.rotation.order = 'YXZ';
    this.scene.add(this.model);
    this.bones = {};
    for (const bone of ['hips', 'torso', 'arm_L', 'arm_R', 'forearm_L', 'forearm_R', 'leg_L', 'leg_R', 'shin_L', 'shin_R']) {
      this.bones[bone] = this.model.getObjectByName(bone);
    }
    this.hipHeight = this.bones.hips?.position.y ?? 0;
    this.sprintScale = sprint;
  }

  place(x, z, yaw, y = this.world.getGroundHeightAt(x, z)) {
    Object.assign(this, { x, y, z, yaw, vx: 0, vy: 0, vz: 0, grounded: true, swimming: false, stun: 0 });
    this.savePrevious();
    this.settle();
  }

  settle() {
    for (const s of [this.stretch, this.lean, this.hips]) s.reset();
    this.heading = this.yaw;
    this.recoil = 0;
  }

  savePrevious() {
    const { x, y, z, yaw } = this;
    Object.assign(this.prev, { x, y, z, yaw });
  }

  // move: camera-relative stick { x: right, y: forward }.
  step(dt, move, sprint, jump, cameraYaw) {
    this.savePrevious();
    if (this.vehicle || this.frozen) return;
    if (this.stun > 0) {
      this.fall(dt);
      return;
    }
    const tilt = Math.min(1, Math.hypot(move.x, move.y));
    const sin = Math.sin(cameraYaw);
    const cos = Math.cos(cameraYaw);
    const dirX = sin * move.y - cos * move.x;
    const dirZ = cos * move.y + sin * move.x;
    const aiming = this.aimYaw !== null && !this.swimming;
    if (sprint && !aiming) this.crouching = false;
    const run = sprint && !aiming;
    const ground = aiming ? AIM_WALK : this.crouching ? CROUCH : run ? SPRINT * this.sprintScale : WALK;
    const top = (this.swimming ? (sprint ? SWIM_FAST : SWIM) : ground) * this.haste;
    const scale = run && tilt > 0.1 ? top / tilt : top;
    const response = Math.min(1, (this.swimming ? 4 : this.grounded ? 12 : 3) * this.haste * dt);
    this.vx += (dirX * scale - this.vx) * response;
    this.vz += (dirZ * scale - this.vz) * response;
    if (aiming) this.yaw = turnTo(this.yaw, this.aimYaw, Math.min(1, 22 * dt));
    else if (tilt > 0.1) this.yaw = turnTo(this.yaw, Math.atan2(dirX, dirZ), Math.min(1, 12 * this.haste * dt));

    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.collide();
    this.updateHeight(dt, jump);
  }

  // Thrown by a blast, or by bailing out at speed. Gets up again when the stun runs out.
  knock(vx, vy, vz, time) {
    if (this.vehicle) return;
    Object.assign(this, { vx, vy, vz, stun: time, grounded: false });
  }

  fall(dt) {
    this.stun -= dt;
    const slow = this.grounded || this.swimming ? Math.exp(-5 * dt) : 1;
    this.vx *= slow;
    this.vz *= slow;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.collide();
    this.updateHeight(dt, false);
  }

  updateHeight(dt, jump) {
    const { waterLevel } = this.world;
    const ground = this.world.getGroundHeightAt(this.x, this.z, this.y + (this.grounded ? 0 : -0.4));
    const floatY = waterLevel - FLOAT;
    this.swimming = ground < floatY && this.y <= floatY + 0.15;
    if (this.swimming) {
      this.vy += ((floatY - this.y) * 6 - this.vy) * Math.min(1, 6 * dt);
      this.y += this.vy * dt;
      this.grounded = false;
      return;
    }
    if (jump && this.grounded) {
      this.vy = JUMP;
      this.grounded = false;
      this.stretch.kick(3.4);
    }
    if (this.grounded && ground > this.y - STEP_UP) {
      this.y = ground;
      this.vy = 0;
      return;
    }
    this.vy = Math.max(-45, this.vy - GRAVITY * dt);
    this.y += this.vy * dt;
    this.grounded = this.vy <= 0 && this.y <= ground;
    if (this.grounded) {
      const speed = -this.vy;
      this.y = ground;
      this.vy = 0;
      if (speed > 2) this.stretch.kick(-Math.min(5.2, speed * 0.62));
      if (speed > 8) this.onLand?.(speed);
    }
  }

  collide() {
    this.colliders.query(this.x, this.z, 1, nearby);
    for (const v of this.vehicles.vehicles) {
      if (!v.active) continue;
      nearby.push(v.physics.box);
      this.checkStruck(v.physics);
    }
    for (const b of nearby) {
      if (b.soft || b.y0 > this.y + HEIGHT || b.y1 < this.y + STEP_UP) continue;
      if (!circleVsBox(this.x, this.z, RADIUS, b, hit)) continue;
      this.x += hit.nx * hit.depth;
      this.z += hit.nz * hit.depth;
      const into = this.vx * hit.nx + this.vz * hit.nz;
      if (into < 0) {
        this.vx -= hit.nx * into;
        this.vz -= hit.nz * into;
      }
    }
  }

  checkStruck(p) {
    if (this.stun > 0 || Math.abs(p.vx) + Math.abs(p.vz) < STRUCK || Math.abs(p.y - this.y) > 1.6) return;
    if (!circleVsBox(this.x, this.z, RADIUS, p.box, hit)) return;
    const speed = p.vx * hit.nx + p.vz * hit.nz;
    if (speed > STRUCK) this.onStruck?.(speed, hit.nx, hit.nz);
  }

  enter(vehicle) {
    this.vehicle = vehicle;
    this.crouching = false;
    this.stun = 0;
    vehicle.manned = true; // The player is at the wheel.
    this.model.visible = Boolean(vehicle.spec.seat); // Only open boats show the driver.
    vehicle.physics.asleep = false;
  }

  // Steps out at the first free spot around the car, driver's side first.
  exit() {
    const { physics: p } = this.vehicle;
    const { box, spec } = p;
    const w = spec.halfWidth + 0.7;
    const l = spec.halfLength + 0.7;
    const spots = [[w, 0], [-w, 0], [0, -l], [0, l], [w, -l], [-w, -l], [w, l], [-w, l]];
    const at = ([lx, lz]) => [p.x + lx * box.c + lz * box.s, p.z - lx * box.s + lz * box.c];
    const spot = this.vehicle.isBoat
      ? this.boatExit(p, at) ?? spots.map(at).find(([x, z]) => this.isFree(x, z, p.y - FLOAT))
      : spots.map(at).find(([x, z]) => this.isFree(x, z, p.y));
    const [x, z] = spot ?? at([0, 0]);
    const ground = this.world.getGroundHeightAt(x, z, p.y + (this.vehicle.isBoat ? 1.2 : 0.5));
    this.vehicle.manned = false;
    this.vehicle = null;
    this.model.visible = true;
    const y = spot ? Math.max(ground, this.world.waterLevel - FLOAT) : p.box.y1;
    this.place(x, z, p.yaw, y);
    this.grounded = y <= ground + 0.01;
  }

  // The nearest dry spot beside a boat: a dock, a pier or the bank.
  boatExit(p, at) {
    for (let r = 0.8; r <= 3.5; r += 0.9) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const spot = at([Math.sin(a) * (p.spec.halfWidth + r), Math.cos(a) * (p.spec.halfLength + r)]);
        const ground = this.world.getGroundHeightAt(...spot, p.y + 1.2);
        if (ground > this.world.waterLevel - 0.2 && this.isFree(...spot, ground)) return spot;
      }
    }
    return null;
  }

  isFree(x, z, y) {
    if (Math.abs(this.world.getGroundHeightAt(x, z, y + 0.5) - y) > 1.2 && y > this.world.waterLevel) return false;
    this.colliders.query(x, z, 1, nearby);
    for (const v of this.vehicles.vehicles) if (v.active) nearby.push(v.physics.box);
    return !nearby.some((b) => !b.soft && b.y0 < y + HEIGHT && b.y1 > y + STEP_UP && circleVsBox(x, z, RADIUS, b, hit));
  }

  render(alpha, dt) {
    if (this.vehicle) {
      if (this.vehicle.spec.seat) this.sit();
      return;
    }
    const { prev, model } = this;
    model.position.set(
      prev.x + (this.x - prev.x) * alpha, prev.y + (this.y - prev.y) * alpha, prev.z + (this.z - prev.z) * alpha);
    model.rotation.y = turnTo(prev.yaw, this.yaw, alpha);
    this.animate(dt);
  }

  sit() {
    const { root } = this.vehicle.view.current;
    const [x, y, z] = this.vehicle.spec.seat;
    const b = this.bones;
    root.updateMatrix();
    this.model.position.set(x, y - (this.hipHeight - 0.32), z).applyMatrix4(root.matrix);
    this.model.rotation.copy(root.rotation);
    this.model.scale.setScalar(1);
    if (!b.hips) return;
    b.hips.position.y = this.hipHeight;
    b.hips.rotation.set(0, 0, 0);
    b.torso?.rotation.set(0, 0, 0);
    for (const n of ['leg_L', 'leg_R']) b[n]?.rotation.set(-1.45, 0, 0);
    for (const n of ['shin_L', 'shin_R']) b[n]?.rotation.set(1.3, 0, 0);
    for (const n of ['arm_L', 'arm_R']) b[n]?.rotation.set(-1, 0, 0);
    for (const n of ['forearm_L', 'forearm_R']) b[n]?.rotation.set(-0.3, 0, 0);
  }

  animate(dt) {
    const b = this.bones;
    if (!b.hips) return;
    const speed = Math.hypot(this.vx, this.vz);
    const ease = Math.min(1, 12 * dt);
    const set = (bone, x) => { if (bone) bone.rotation.x += (x - bone.rotation.x) * ease; };
    this.phase += (this.swimming ? 4 : 2.2 + speed * 1.45) * dt;
    const swing = Math.sin(this.phase);
    this.recoil *= Math.exp(-13 * dt);
    // Taller while rising, squat on landing. The width makes up for it, so the volume stays the same.
    const tall = Math.max(-0.2, Math.min(0.16, this.stretch.update(0, dt)));
    this.model.scale.set(1 - tall * 0.5, 1 + tall, 1 - tall * 0.5);
    // Leans into turns, more at speed.
    const turn = Math.atan2(Math.sin(this.yaw - this.heading), Math.cos(this.yaw - this.heading)) / Math.max(dt, 0.004);
    this.heading = this.yaw;
    const upright = this.swimming || this.stun > 0 || this.pose === 'gun';
    b.hips.rotation.z = this.lean.update(upright ? 0 : Math.max(-0.26, Math.min(0.26, -turn * speed * 0.0062)), dt);
    if (b.torso) {
      b.torso.rotation.y += ((upright || !this.grounded ? 0 : swing * Math.min(0.2, speed * 0.026)) - b.torso.rotation.y) * ease;
      b.torso.rotation.x = -this.recoil * 0.16;
    }

    if (this.stun > 0.35) { // Flat on his back.
      set(b.hips, -1.5);
      b.hips.position.y += (0.22 - b.hips.position.y) * ease;
      this.hips.x = b.hips.position.y - this.hipHeight; // Gets up from here.
      this.hips.v = 0;
      for (const n of ['arm_L', 'arm_R', 'leg_L', 'leg_R']) set(b[n], -0.4);
      return;
    }
    if (this.swimming) {
      set(b.hips, speed > 0.5 ? 1.1 : 0.25);
      set(b.arm_L, -1.6 + swing * 1.2);
      set(b.arm_R, -1.6 - swing * 1.2);
      set(b.leg_L, swing * 0.5);
      set(b.leg_R, -swing * 0.5);
      set(b.shin_L, 0.3);
      set(b.shin_R, 0.3);
      return;
    }
    const air = !this.grounded;
    const stride = air ? 0.5 : Math.min(1, speed / 7) * 0.95;
    const s = air ? 1 : swing;
    const low = this.crouching && !air;
    set(b.hips, low ? 0.35 : speed > 6 ? 0.1 + Math.min(0.18, (speed - 6) * 0.05) : speed * 0.018); // Sprinters lean in.
    set(b.leg_L, -s * stride);
    set(b.leg_R, s * stride);
    set(b.shin_L, stride * (0.55 + 0.55 * Math.cos(this.phase)));
    set(b.shin_R, stride * (0.55 - 0.55 * Math.cos(this.phase)));
    set(b.arm_L, s * stride * 0.9);
    set(b.arm_R, -s * stride * 0.9);
    set(b.forearm_L, -0.15 - stride * 0.9);
    set(b.forearm_R, -0.15 - stride * 0.9);
    if (low) { // One knee forward, one back.
      set(b.leg_L, -1.35 - s * stride * 0.4);
      set(b.leg_R, -0.55 + s * stride * 0.4);
      set(b.shin_L, 1.35);
      set(b.shin_R, 1.5);
    }
    if (this.pose === 'gun') {
      const level = -1.52 - (low ? 0.35 : 0);
      // Recoil throws the arms up and folds the elbows.
      for (const n of ['arm_L', 'arm_R']) if (b[n]) b[n].rotation.x = level - this.recoil * 0.2;
      for (const n of ['forearm_L', 'forearm_R']) if (b[n]) b[n].rotation.x = -this.recoil * 0.24;
    } else if (this.pose === 'talk') {
      set(b.arm_R, -0.55 + Math.sin(this.phase * 2.3) * 0.25);
      set(b.forearm_R, -1.1 + Math.sin(this.phase * 3.1) * 0.35);
    } else if (this.swing > 0) {
      if (b.arm_R) b.arm_R.rotation.x = -1.9 + this.swing * 2;
      if (b.forearm_R) b.forearm_R.rotation.x = -this.swing * 3;
    }
    // The free hand reaches across to steady the gun.
    if (b.arm_L) b.arm_L.rotation.z += ((this.pose === 'gun' ? -0.66 : 0) - b.arm_L.rotation.z) * ease;
    if (this.reload > 0) this.reloadPose(b, low);
    // Dropping into a crouch, the hips sink past the mark and settle.
    b.hips.position.y = this.hipHeight + this.hips.update((low ? -0.36 : 0) - (air ? 0 : Math.abs(swing) * stride * 0.05), dt);
  }

  // The gun dips, the free hand goes to the magazine and back, and the gun comes up again.
  reloadPose(b, low) {
    const t = this.reload;
    const dip = Math.sin(Math.min(1, t * 1.08) * Math.PI) ** 0.6;
    const raised = this.pose === 'gun';
    const from = raised ? -1.52 - (low ? 0.35 : 0) : -0.5;
    const mix = (a, c) => a + (c - a) * dip;
    if (b.arm_R) b.arm_R.rotation.x = mix(from, -0.92);
    if (b.forearm_R) b.forearm_R.rotation.x = mix(raised ? 0 : -0.5, -0.95);
    if (b.arm_L) b.arm_L.rotation.x = mix(from, -0.62 + Math.sin(t * Math.PI * 3) * 0.16);
    if (b.forearm_L) b.forearm_L.rotation.x = mix(raised ? 0 : -0.5, -1.35 + Math.sin(t * Math.PI * 3) * 0.25);
    if (b.torso) b.torso.rotation.x += dip * 0.1;
  }
}
