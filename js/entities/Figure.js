// A full articulated character for someone in the crowd who has a name: crew members riding along,
// Halvorsen, Agent Hale. PedestrianPool moves the person. This class only poses the model.
const BONES = ['hips', 'torso', 'arm_L', 'arm_R', 'forearm_L', 'forearm_R', 'leg_L', 'leg_R', 'shin_L', 'shin_R'];
const WAIST = 0.16; // Height of the hips above the ground when lying down.

export class Figure {
  constructor(scene, assets, name) {
    Object.assign(this, { scene, assets, name });
    this.model = assets.getModel(name);
    this.model.rotation.order = 'YXZ';
    this.bones = Object.fromEntries(BONES.map((n) => [n, this.model.getObjectByName(n)]));
    this.hipHeight = this.bones.hips?.position.y ?? 0;
    this.gun = null;
    this.held = null;
    scene.add(this.model);
  }

  remove() {
    this.scene.remove(this.model);
  }

  setGun(gun) {
    if (gun === this.gun) return;
    this.gun = gun;
    this.held?.removeFromParent();
    this.held = gun && this.assets.getModel(`weapon_${gun}`);
    if (!this.held) return;
    this.held.position.set(0, -0.31, 0);
    this.held.rotation.x = Math.PI / 2;
    this.bones.forearm_R?.add(this.held);
  }

  // o: a person from PedestrianPool. dt: game time.
  pose(o, alpha, dt) {
    this.setGun(o.gun);
    const { model, bones: b } = this;
    if (o.seat) {
      this.sit(o.seat);
      return;
    }
    model.visible = true;
    model.position.set(o.px + (o.x - o.px) * alpha, o.py + (o.y - o.py) * alpha, o.pz + (o.z - o.pz) * alpha);
    model.rotation.set(0, o.yaw, 0);
    if (!b.hips) return;
    const down = o.state === 'down';
    const ease = Math.min(1, 12 * dt);
    const set = (name, x) => { if (b[name]) b[name].rotation.x += (x - b[name].rotation.x) * ease; };
    if (down) {
      const tilt = Math.min(1, Math.abs(Math.sin(o.pitch)));
      b.hips.rotation.x = o.pitch;
      b.hips.position.y = this.hipHeight * (1 - tilt) + WAIST * tilt;
      for (const n of ['arm_L', 'arm_R', 'leg_L', 'leg_R']) set(n, -0.4);
      return;
    }
    const swing = Math.sin(o.phase);
    const stride = Math.min(0.95, o.speed * 0.16);
    b.hips.position.y = this.hipHeight - (o.low ? 0.36 : Math.abs(swing) * stride * 0.05);
    set('hips', o.low ? 0.35 : Math.min(0.24, o.speed * 0.024));
    b.hips.rotation.z = o.lean;
    if (b.torso) b.torso.rotation.y = o.aim ? 0 : swing * Math.min(0.2, o.speed * 0.026);
    set('leg_L', o.low ? -1.35 : -swing * stride);
    set('leg_R', o.low ? -0.55 : swing * stride);
    set('shin_L', o.low ? 1.35 : stride * (0.55 + 0.55 * Math.cos(o.phase)));
    set('shin_R', o.low ? 1.5 : stride * (0.55 - 0.55 * Math.cos(o.phase)));
    if (b.arm_L) b.arm_L.rotation.z += ((o.aim && !o.handsUp ? -0.66 : 0) - b.arm_L.rotation.z) * ease; // Steadies the gun.
    if (o.handsUp) {
      set('arm_L', -2.5);
      set('arm_R', -2.5);
      set('forearm_L', -0.7);
      set('forearm_R', -0.7);
    } else if (o.aim) {
      set('arm_L', o.low ? -1.87 : -1.52);
      set('arm_R', o.low ? -1.87 : -1.52);
      set('forearm_L', 0);
      set('forearm_R', 0);
    } else if (o.talk) { // One hand makes the point.
      set('arm_L', -0.1);
      set('arm_R', -0.55 + Math.sin(o.phase * 2.3) * 0.25);
      set('forearm_L', -0.2);
      set('forearm_R', -1.1 + Math.sin(o.phase * 3.1) * 0.35);
    } else {
      set('arm_L', swing * stride * 0.9);
      set('arm_R', -swing * stride * 0.9);
      set('forearm_L', -0.15 - stride * 0.9);
      set('forearm_R', -0.15 - stride * 0.9);
    }
  }

  // Cars hide whoever is inside. Open boats show them on the seats in data/vehicles.json.
  sit({ vehicle, index }) {
    const place = vehicle.spec.seats?.[index];
    const { model, bones: b } = this;
    model.visible = Boolean(place) && vehicle.view.current.root.visible;
    if (!model.visible) return;
    const { root } = vehicle.view.current;
    root.updateMatrix();
    model.position.set(place[0], place[1] - (this.hipHeight - 0.32), place[2]).applyMatrix4(root.matrix);
    model.rotation.copy(root.rotation);
    if (!b.hips) return;
    b.hips.position.y = this.hipHeight;
    b.hips.rotation.set(0, 0, 0);
    b.torso?.rotation.set(0, 0, 0);
    for (const n of ['leg_L', 'leg_R']) b[n]?.rotation.set(-1.45, 0, 0);
    for (const n of ['shin_L', 'shin_R']) b[n]?.rotation.set(1.3, 0, 0);
    for (const n of ['arm_L', 'arm_R']) b[n]?.rotation.set(-1, 0, 0);
    for (const n of ['forearm_L', 'forearm_R']) b[n]?.rotation.set(-0.3, 0, 0);
  }
}
