// Snapped props and car parts that tumble for a few seconds, then shrink away.
const MAX = 26;
const LIFE = 6;
const GRAVITY = 16;

export class DebrisPool {
  constructor(scene, assets, world) {
    Object.assign(this, { scene, assets, world });
    this.active = [];
    this.free = new Map(); // model name -> idle items
  }

  spawn(name, x, y, z, yaw, vx, vy, vz, scale = 1) {
    if (this.active.length >= MAX) this.retire(0);
    const idle = this.free.get(name);
    const item = idle?.pop() ?? { name, model: this.assets.getModel(name) };
    const speed = Math.hypot(vx, vz);
    Object.assign(item, { x, y, z, vx, vy, vz, scale, age: 0, landed: false, resting: false });
    // Topple in the direction of travel, plus some random twist.
    const spin = 2 + speed * 0.35;
    item.spinX = (vz / (speed || 1)) * spin;
    item.spinZ = (-vx / (speed || 1)) * spin;
    item.spinY = (Math.random() - 0.5) * 7;
    item.model.position.set(x, y, z);
    item.model.rotation.set(0, yaw, 0);
    item.model.scale.setScalar(scale);
    item.model.visible = true;
    this.scene.add(item.model);
    this.active.push(item);
  }

  retire(index) {
    const [item] = this.active.splice(index, 1);
    this.scene.remove(item.model);
    if (!this.free.has(item.name)) this.free.set(item.name, []);
    this.free.get(item.name).push(item);
  }

  clear() {
    while (this.active.length) this.retire(0);
  }

  update(dt) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const d = this.active[i];
      d.age += dt;
      if (d.age > LIFE) {
        this.retire(i);
        continue;
      }
      if (d.landed) { // Settle flat on the ground instead of freezing mid-tilt.
        const { rotation } = d.model;
        const ease = Math.min(1, 6 * dt);
        rotation.x += ((Math.round(rotation.x / Math.PI - 0.5) + 0.5) * Math.PI - rotation.x) * ease;
        rotation.z += (Math.round(rotation.z / Math.PI) * Math.PI - rotation.z) * ease;
      }
      if (d.age > LIFE - 0.8) d.model.scale.setScalar(d.scale * Math.max(0.01, (LIFE - d.age) / 0.8));
      if (d.resting) continue;
      d.vy -= GRAVITY * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const ground = this.world.getGroundHeightAt(d.x, d.z, d.y + 0.5) + 0.12;
      if (d.y < ground) {
        d.y = ground;
        d.landed = true;
        d.vy = d.vy < -2 ? -d.vy * 0.35 : 0;
        for (const key of ['vx', 'vz', 'spinX', 'spinY', 'spinZ']) d[key] *= 0.6;
        d.resting = !d.vy && Math.hypot(d.vx, d.vz) < 0.3;
      }
      d.model.position.set(d.x, d.y, d.z);
      d.model.rotation.x += d.spinX * dt;
      d.model.rotation.y += d.spinY * dt;
      d.model.rotation.z += d.spinZ * dt;
    }
  }
}
