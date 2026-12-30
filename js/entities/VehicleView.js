// The visible side of one vehicle: detail swapping, wheels, body movement and damage looks.
import { Spring } from '../core/Spring.js';

const WHEEL_NAMES = ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'];
const FAR = 42; // Beyond this a car is drawn as one merged mesh.

// The body rides on its own springs, on top of what the physics does with the whole car: it dives, squats, leans into
// drifts, shudders at idle and gives way for a moment in a crash. Only for show.
class Ride {
  constructor() {
    this.dive = new Spring(13, 0.42);
    this.lean = new Spring(11, 0.45);
    this.heave = new Spring(17, 0.34);
    this.crush = new Spring(24, 0.5);
    this.last = null;
  }

  reset() {
    for (const s of [this.dive, this.lean, this.heave, this.crush]) s.reset();
    this.last = null;
  }

  update(p, dt, time, running) {
    if (dt <= 0) return;
    const { last } = this;
    if (last && !p.asleep) {
      const hit = Math.hypot(p.vx - last.vx, p.vz - last.vz); // Far more than brakes or an engine could do in one frame.
      if (hit > 3 + 40 * dt) this.crush.kick(Math.min(26, hit * 1.3));
      if (last.vy < -3.5 && p.vy > last.vy * 0.4) this.heave.kick(Math.max(-1.7, last.vy * 0.13)); // Landed.
    }
    this.last = { vx: p.vx, vy: p.vy, vz: p.vz };
    const heavy = Math.min(1, 1.6 / (p.spec.mass ?? 1.6)); // Trucks move less.
    this.dive.update(clamp(-p.surge * 0.0052, -0.06, 0.085) * heavy, dt);
    this.lean.update(clamp(p.speed * p.yawRate * 0.0055, -0.085, 0.085) * heavy, dt);
    this.heave.update(0, dt);
    this.crush.update(0, dt);
    const idle = running ? Math.max(0.25, 1 - Math.abs(p.speed) / 9) : 0;
    this.shudder = Math.sin(time * 71) * 0.0022 * idle;
    this.rock = Math.sin(time * 53) * 0.0011 * idle;
  }

  pose(body) {
    body.rotation.set(this.dive.x, 0, this.lean.x + (this.rock ?? 0));
    body.position.y = clamp(this.heave.x, -0.1, 0.08) + (this.shudder ?? 0);
    const crush = clamp(this.crush.x, -0.6, 1);
    body.scale.set(1 + crush * 0.025, 1 + crush * 0.06, 1 - crush * 0.085);
  }
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class VehicleView {
  constructor(scene, assets, type, paint) {
    Object.assign(this, { scene, assets, type, paint });
    this.clean = this.build(false);
    this.damaged = null; // Built the first time it is needed.
    this.ride = new Ride();
    this.far = assets.getMergedModel(type, { paint, damaged: false });
    if (this.far) {
      this.far.rotation.order = 'YXZ';
      this.farMaterial = this.far.material;
      scene.add(this.far);
    }
    this.reset();
  }

  build(damaged) {
    const root = this.assets.getModel(this.type, { paint: this.paint, damaged });
    root.rotation.order = 'YXZ';
    const wheels = WHEEL_NAMES.map((n) => root.getObjectByName(n)).filter(Boolean);
    for (const w of wheels) {
      w.rotation.order = 'YXZ';
      w.traverse((o) => { o.castShadow = false; }); // The body shadow already covers them.
    }
    root.visible = false;
    this.scene.add(root);
    const meshes = [];
    root.traverse((o) => { if (o.isMesh) meshes.push({ mesh: o, material: o.material }); });
    const node = (n) => root.getObjectByName(n);
    return {
      root, meshes, body: node('body') ?? node('speedboat'), wheels: wheels.map((w) => ({ node: w, y: w.position.y })),
      hood: node('hood'), bumper_F: node('bumper_F'), bumper_R: node('bumper_R'), lamp: node('lamp_L'), brakes: node('brake_lights'), scuffs: node('scuffs'), dents: node('dents'),
    };
  }

  reset() {
    this.tier = 1;
    this.lost = null; // Which bumper fell off.
    this.braking = 0; // Set by GroundEffects, which works out who is slowing down.
    this.setCharred(false);
    this.ride.reset();
    this.current = this.clean;
  }

  // tier 1..4. lost: 'bumper_F' or 'bumper_R' once one has dropped.
  setTier(tier, lost) {
    this.tier = tier;
    this.lost = lost;
    if (tier === 1) {
      this.current = this.clean;
      return;
    }
    this.clean.root.visible = false;
    this.damaged ??= this.build(true);
    this.current = this.damaged;
    const d = this.damaged;
    if (d.dents) d.dents.visible = tier >= 3;
    if (d.hood) d.hood.rotation.set(tier >= 3 ? -0.42 : 0, 0, tier >= 3 ? 0.07 : 0);
    if (d.bumper_F) {
      d.bumper_F.rotation.z = 0.08;
      d.bumper_F.visible = lost !== 'bumper_F';
    }
    if (d.bumper_R) {
      d.bumper_R.rotation.z = tier >= 3 ? -0.1 : 0;
      d.bumper_R.visible = lost !== 'bumper_R';
    }
  }

  setCharred(on) {
    const { charred } = this.assets.materials;
    for (const set of [this.clean, this.damaged]) {
      for (const m of set?.meshes ?? []) m.mesh.material = on ? charred : m.material;
    }
    if (this.far) this.far.material = on ? charred : this.farMaterial;
  }

  hide() {
    this.clean.root.visible = false;
    if (this.damaged) this.damaged.root.visible = false;
    if (this.far) this.far.visible = false;
  }

  // Poses the model between the last two physics steps.
  render(p, alpha, camera, time, dt, running) {
    const { prev } = p;
    const x = prev.x + (p.x - prev.x) * alpha;
    const y = prev.y + (p.y - prev.y) * alpha;
    const z = prev.z + (p.z - prev.z) * alpha;
    const distant = this.far && Math.hypot(x - camera.position.x, z - camera.position.z) > FAR;
    const shown = distant ? this.far : this.current.root;
    this.current.root.visible = !distant;
    if (this.far) this.far.visible = Boolean(distant);
    shown.position.set(x, y, z);
    shown.rotation.set(
      prev.pitch + (p.pitch - prev.pitch) * alpha, prev.yaw + (p.yaw - prev.yaw) * alpha, prev.roll + (p.roll - prev.roll) * alpha);
    if (distant) return;
    if (this.current.body) {
      this.ride.update(p, dt, time, running);
      this.ride.pose(this.current.body);
    }
    this.current.wheels.forEach(({ node, y: rest }, i) => {
      node.position.y = rest + p.wheels[i].drop;
      node.rotation.set(p.spin, i < 2 ? p.steer : 0, 0);
    });
    const { lamp, brakes } = this.current;
    if (brakes) brakes.visible = this.braking > 0.3 && !p.dead;
    if (lamp && this.tier >= 2) lamp.visible = this.tier === 2 && !p.dead && Math.sin(time * 23) + Math.sin(time * 7.3) > 0.2;
  }
}
