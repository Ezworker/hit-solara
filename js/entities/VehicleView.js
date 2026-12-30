// The visible side of one vehicle: detail swapping, wheels, and damage looks.
const WHEEL_NAMES = ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'];
const FAR = 42; // Beyond this a car is drawn as one merged mesh.

export class VehicleView {
  constructor(scene, assets, type, paint) {
    Object.assign(this, { scene, assets, type, paint });
    this.clean = this.build(false);
    this.damaged = null; // Built the first time it is needed.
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
      root, meshes, wheels: wheels.map((w) => ({ node: w, y: w.position.y })),
      hood: node('hood'), bumper_F: node('bumper_F'), bumper_R: node('bumper_R'), lamp: node('lamp_L'), scuffs: node('scuffs'), dents: node('dents'),
    };
  }

  reset() {
    this.tier = 1;
    this.lost = null; // Which bumper fell off.
    this.setCharred(false);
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
  render(p, alpha, camera, time) {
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
    this.current.wheels.forEach(({ node, y: rest }, i) => {
      node.position.y = rest + p.wheels[i].drop;
      node.rotation.set(p.spin, i < 2 ? p.steer : 0, 0);
    });
    const { lamp } = this.current;
    if (lamp && this.tier >= 2) lamp.visible = this.tier === 2 && !p.dead && Math.sin(time * 23) + Math.sin(time * 7.3) > 0.2;
  }
}
