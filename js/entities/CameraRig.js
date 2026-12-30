// Third-person follow camera, shared by on-foot and driving.
import { segmentVsBox } from '../core/Collision.js';
import { Spring } from '../core/Spring.js';

const FOOT = { distance: 4.6, height: 1.55, pitch: 0.2 };
const DRIVE = { distance: 7.6, height: 1.5, pitch: 0.2 };
const BOAT = { distance: 10, height: 1.7, pitch: 0.24 };
const AIM = { distance: 2.7, height: 1.6, pitch: 0.1 };
const SHOULDER = 0.62; // Sideways offset while aiming, so the crosshair clears the player's head.
const RECENTER_DELAY = 1.1;
const CROWDED = { from: 2.2, to: 0.9, side: 0.5, lift: 0.12 }; // How the view shifts when a wall is right behind.
const MIN_ARM = 2.1; // The camera backs this far into a solid building if it must.
const SOLID = 1.6; // Half-thickness that counts as a solid building rather than a thin wall.
const GAP = 0.35; // Space kept between the camera and whatever blocks it.
const FOLLOW = { foot: 14, drive: 7.5, aim: 24 }; // How tightly the camera holds on, by situation.
const TRAIL = 0.6; // Farthest the camera drifts off when the target speeds up, brakes or gets hit, in metres.
const CUT = 45; // A change of speed no crash causes, in m/s: the target moved to another place, such as into a car.
const FAST = 31.3; // 70 mph. The view widens gently below this, and clearly above it.
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1; // Less shake for players who ask their device for it.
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
    this.hard = 1;
    this.deck = { road: null, height: 0 };
    this.idle = 0;
    this.shake = 0;
    this.punch = 0;
    this.time = 0;
    this.trail = [new Spring(FOLLOW.foot, 0.9), new Spring(FOLLOW.foot, 1), new Spring(FOLLOW.foot, 0.9)]; // x, y, z
    this.jolts = [new Spring(36, 0.3), new Spring(36, 0.3), new Spring(36, 0.3)];
    this.roll = new Spring(30, 0.3);
    this.seen = null; // Where the target was, and how fast it moved.
    this.side = 0;
    this.squeeze = 0; // 0 in the open, 1 with a wall at the player's back.
    this.lean = 1; // Which shoulder to look over when squeezed.
    this.baseFov = camera.fov;
    this.fov = camera.fov;
  }

  addShake(amount) {
    this.shake = Math.min(1, Math.max(this.shake, amount));
  }

  // A knock in one direction, in world space. The camera is thrown that way by about half the length and swings back.
  jolt(x, y, z) {
    [x, y, z].forEach((d, i) => this.jolts[i].kick(clamp(d, -0.7, 0.7) * this.jolts[i].speed * CALM));
  }

  // An explosion at distance d: felt from its direction, weaker farther away.
  blast(x, z, target) {
    const d = Math.hypot(target.x - x, target.z - z);
    const near = Math.max(0, 1 - d / 60);
    this.addShake(near * 1.1);
    this.jolt(((target.x - x) / (d || 1)) * near * 0.6, near * 0.4, ((target.z - z) / (d || 1)) * near * 0.6);
  }

  // Recoil and hits: a quick upward nudge, a shove straight back and a flick of zoom. A 9mm barely shows (0.05), a
  // shotgun (0.18) or sniper rifle (0.25) punches.
  kick(amount) {
    this.pitch = Math.max(-0.35, this.pitch - amount * 0.18);
    this.punch = Math.min(1, this.punch + amount * 3);
    const back = amount * (amount > 0.1 ? 1.5 : 0.8);
    this.jolt(-Math.sin(this.yaw) * back, back * 0.35, -Math.cos(this.yaw) * back);
    this.roll.kick((Math.random() < 0.5 ? -1 : 1) * amount * 3 * CALM);
    if (amount > 0.1) this.addShake(amount * 1.3);
  }

  snap(yaw) {
    this.yaw = yaw;
    this.pitch = FOOT.pitch;
    this.reach = 1;
    this.settle();
  }

  // Forgets all motion, after a cut or a teleport.
  settle() {
    this.seen = null;
    for (const s of [...this.trail, ...this.jolts, this.roll]) s.reset();
  }

  // The camera has some weight: when the target suddenly changes speed it lags behind, then catches up. At a steady
  // speed it does not lag at all, however fast.
  follow(dt, target, tightness) {
    if (dt <= 0) return;
    const { seen, trail } = this;
    const keys = ['x', 'y', 'z'];
    if (!seen || keys.some((k) => Math.abs(target[k] - seen[k]) > 5)) {
      this.settle();
      this.seen = { x: target.x, y: target.y, z: target.z, v: null };
      return;
    }
    const v = keys.map((k) => (target[k] - seen[k]) / dt);
    if (seen.v && v.some((s, i) => Math.abs(s - seen.v[i]) > CUT)) seen.v = null;
    keys.forEach((k, i) => {
      const spring = trail[i];
      spring.speed = tightness;
      if (seen.v) spring.kick(-(v[i] - seen.v[i]) * (i === 1 ? 0.6 : 1));
      spring.update(0, dt);
      if (Math.abs(spring.x) > TRAIL) {
        spring.x = clamp(spring.x, -TRAIL, TRAIL);
        spring.v *= 0.5;
      }
      seen[k] = target[k];
    });
    seen.v = v.some((s) => Math.abs(s) > 90) ? null : v;
  }

  // aim: null, or { zoom } (field of view while aiming, 0 for the default).
  // target: { x, y, z }. drive: { yaw, speed, boat, view (camera settings for long vehicles) } while in a vehicle, otherwise null.
  update(dt, look, target, drive, aim = null, crouching = false) {
    this.idle = look.x || look.y ? 0 : this.idle + dt;
    this.yaw -= look.x;
    this.pitch = clamp(this.pitch + look.y, -0.35, 1.25);

    const mode = aim ? AIM : !drive ? FOOT : drive.view ?? (drive.boat ? BOAT : DRIVE);
    const ease = 1 - Math.exp(-5 * dt);
    if (drive?.view && this.viewing !== drive.view) this.pitch = mode.pitch; // Long vehicles: look over the roof from the start.
    this.viewing = drive?.view;
    const speed = drive ? Math.abs(drive.speed) : 0;
    this.distance += (mode.distance + speed * 0.045 - this.distance) * ease;
    this.height += (mode.height - (crouching ? 0.5 : 0) - this.height) * ease;
    this.side += ((aim ? SHOULDER : 0) - this.side) * (1 - Math.exp(-9 * dt));
    // Only while rolling forward, so reversing never swings the view around.
    if (drive && this.idle > RECENTER_DELAY && drive.speed > 2) {
      const turn = Math.atan2(Math.sin(drive.yaw - this.yaw), Math.cos(drive.yaw - this.yaw));
      this.yaw += turn * (1 - Math.exp(-3 * dt));
      this.pitch += (mode.pitch - this.pitch) * (1 - Math.exp(-2 * dt));
    }

    this.follow(dt, target, aim ? FOLLOW.aim : drive ? FOLLOW.drive : FOLLOW.foot);
    if (!drive) this.updateSqueeze(dt, target);
    else this.squeeze = 0;
    const side = this.side + this.squeeze * CROWDED.side * this.lean * (aim ? 0.2 : 1);
    const cp = Math.cos(this.pitch);
    const dx = -Math.sin(this.yaw) * cp * this.distance;
    const dy = Math.sin(this.pitch) * this.distance;
    const dz = -Math.cos(this.yaw) * cp * this.distance;
    const [tx, ty, tz] = this.trail;
    const ox = target.x + tx.x - Math.cos(this.yaw) * side;
    const oy = target.y + ty.x + this.height + this.squeeze * CROWDED.lift;
    const oz = target.z + tz.x + Math.sin(this.yaw) * side;

    const clear = Math.max(0.12, this.springArm(ox, oy, oz, dx, dy, dz));
    // Snap in when blocked, ease back out.
    this.reach = clear < this.reach ? this.reach + (clear - this.reach) * (1 - Math.exp(-25 * dt)) : this.reach + (clear - this.reach) * ease * 0.6;
    if (this.hard < this.reach) this.reach = this.hard; // Never inside a wall, even for one frame.

    const x = ox + dx * this.reach;
    const z = oz + dz * this.reach;
    const floor = Math.max(this.world.getGroundHeightAt(x, z, target.y + (drive?.boat ? 0.4 : 1.5)), this.world.waterLevel) + 0.35;
    const y = Math.max(oy + dy * this.reach, floor);

    // Shaking is a few layered waves, not random jumps, so it reads as weight. Small shakes stay very small.
    this.time += dt;
    this.shake *= Math.exp(-5.5 * dt);
    const amp = this.shake * (0.3 + this.shake * 0.7) * CALM;
    const wave = (seed) => Math.sin(this.time * 47 + seed) * 0.6 + Math.sin(this.time * 83 + seed * 2.7) * 0.4;
    const [jx, jy, jz] = this.jolts.map((s) => s.update(0, dt));
    this.camera.position.set(x + jx + wave(0) * amp * 0.24, y + jy + wave(2) * amp * 0.24, z + jz + wave(4) * amp * 0.24);
    this.camera.lookAt(ox + jx * 0.6, oy + jy * 0.6, oz + jz * 0.6);
    this.camera.rotateZ(this.roll.update(0, dt) * 0.12 + wave(6) * amp * 0.035);
    this.punch *= Math.exp(-14 * dt);
    const over = clamp((speed - FAST) / 18, 0, 1);
    const rest = aim ? aim.zoom || 44 : this.baseFov + Math.min(6, speed * 0.17) + over * over * (3 - 2 * over) * 11;
    this.fov += (rest - this.fov) * (aim ? 1 - Math.exp(-11 * dt) : ease);
    const fov = this.fov - this.punch * 2.5;
    if (Math.abs(fov - this.camera.fov) > 0.02) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  // With a wall at the player's back the camera also moves over one shoulder, so the view ahead stays
  // open. Measured on the plain arm, so it cannot feed back on itself.
  updateSqueeze(dt, target) {
    const cp = Math.cos(this.pitch);
    const dx = -Math.sin(this.yaw) * cp;
    const dz = -Math.cos(this.yaw) * cp;
    const y = target.y + this.height;
    const reach = CROWDED.from + GAP;
    const { colliders } = this;
    const room = (x, z, rx, rz, length) => colliders.raycast(x, y, z, rx * length, 0, rz * length) * length;
    const back = room(target.x, target.z, dx, dz, reach) - GAP;
    const want = clamp((CROWDED.from - back) / (CROWDED.from - CROWDED.to), 0, 1);
    if (want > 0 && this.squeeze < 0.05) { // Pick the freer shoulder once, on the way in.
      const rx = -Math.cos(this.yaw);
      const rz = Math.sin(this.yaw);
      this.lean = room(target.x, target.z, rx, rz, 1.4) >= room(target.x, target.z, -rx, -rz, 1.4) - 0.2 ? 1 : -1;
    }
    this.squeeze += (want - this.squeeze) * (1 - Math.exp(-9 * dt));
  }

  // Fraction of the arm that is free. Walls block at once (this.hard). Foliage only eases it in.
  // Buildings are drawn one-sided, so from just inside one the camera still sees out. That keeps the
  // player in frame when he stands right against it. Thin walls would show their far side, so they always block.
  springArm(ox, oy, oz, dx, dy, dz) {
    const { world, colliders, distance } = this;
    let wall = 1;
    let building = 1;
    let leaves = 1;
    colliders.query(ox + dx / 2, oz + dz / 2, distance / 2 + 1, nearby);
    for (const b of nearby) {
      const thin = Math.min(b.hw, b.hd) < 0.5;
      // Poles, trunks and fences would only make the view jump. Bridge rails are low enough to see over.
      if (b.prop || (thin && Math.max(b.hw, b.hd) < 1.6) || (thin && oy > b.y1)) continue;
      const t = segmentVsBox(ox, oy, oz, dx, dy, dz, b);
      if (t <= 0) continue; // Already inside it, e.g. standing under a tree.
      if (b.soft && b.hw < 3) leaves = Math.min(leaves, t);
      else if (Math.min(b.hw, b.hd) >= SOLID) building = Math.min(building, t);
      else wall = Math.min(wall, t);
    }
    // Bridge decks and overpasses are not boxes, so sample them along the arm.
    for (let k = 1; k <= 6; k++) {
      const t = k / 6;
      const deck = world.roads.deckAt(ox + dx * t, oz + dz * t, Infinity, this.deck).height;
      if (deck > oy && oy + dy * t > deck - 0.9) {
        wall = Math.min(wall, t - 1 / 6);
        break;
      }
    }
    const trim = (t) => (t < 1 ? Math.max(0.12, t - GAP / distance) : 1);
    this.hard = Math.min(trim(wall), Math.max(trim(building), Math.min(1, MIN_ARM / distance)));
    return Math.min(this.hard, trim(leaves));
  }
}
