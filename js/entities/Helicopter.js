// Police helicopter: circles its target, sweeps a spotlight, and can be shot down.
import * as THREE from 'three';
import { U } from '../core/SharedUniforms.js';

const angleTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

function lightCone() {
  // Unit cone: tip at the origin, opening down -Y to radius 1 at length 1.
  const cone = new THREE.ConeGeometry(1, 1, 20, 1, true).translate(0, -0.5, 0);
  return new THREE.Mesh(cone, new THREE.MeshBasicMaterial({
    color: '#fff6cf', transparent: true, opacity: 0.02, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
  }));
}

export class Helicopter {
  constructor(scene, assets, world, colliders, config) {
    Object.assign(this, { scene, world, colliders, config });
    this.model = assets.getModel('helicopter');
    this.model.rotation.order = 'YXZ';
    this.mainRotor = this.model.getObjectByName('main_rotor');
    this.tailRotor = this.model.getObjectByName('tail_rotor');
    this.cone = lightCone();
    this.pool = new THREE.Mesh(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      color: '#fff6cf', transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.nearby = [];
    this.gone = true;
  }

  // phase keeps two helicopters on opposite sides of the circle.
  launch(x, z, phase) {
    Object.assign(this, {
      x, z, y: 70, yaw: 0, vx: 0, vz: 0, bank: 0, pitch: 0, phase, health: this.config.health,
      gone: false, falling: false, leaving: false, spotX: x, spotZ: z, cool: 1, smoke: 0,
    });
    this.prev = { x, y: this.y, z, yaw: 0 };
    for (const o of [this.model, this.cone, this.pool]) this.scene.add(o);
  }

  remove() {
    this.gone = true;
    for (const o of [this.model, this.cone, this.pool]) this.scene.remove(o);
  }

  hurt(amount) {
    if (this.falling || this.gone) return;
    this.health -= amount;
    if (this.health <= 0) this.falling = true;
  }

  // Stays above whatever is underneath.
  clearHeight() {
    this.colliders.query(this.x, this.z, 12, this.nearby);
    let top = 0;
    for (const b of this.nearby) if (!b.prop && Math.hypot(b.x - this.x, b.z - this.z) < 13 + Math.max(b.hw, b.hd)) top = Math.max(top, b.y1);
    return Math.min(this.world.data.ceiling - 6, Math.max(this.config.height, top + 9));
  }

  // aim: { x, z } to light up. onCrash(x, y, z) when it hits the ground.
  step(dt, aim, onCrash) {
    Object.assign(this.prev, { x: this.x, y: this.y, z: this.z, yaw: this.yaw });
    if (this.falling) {
      this.fall(dt, onCrash);
      return;
    }
    this.phase += dt * 0.22;
    const { orbit } = this.config;
    const tx = aim.x + Math.sin(this.phase) * orbit;
    const tz = aim.z + Math.cos(this.phase) * orbit;
    const dx = tx - this.x;
    const dz = tz - this.z;
    const d = Math.hypot(dx, dz) || 1;
    const speed = Math.min(56, d * 1.3);
    const ease = Math.min(1, 1.6 * dt);
    this.vx += ((dx / d) * speed - this.vx) * ease;
    this.vz += ((dz / d) * speed - this.vz) * ease;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    const height = this.leaving ? 110 : this.clearHeight();
    this.y += (height - this.y) * Math.min(1, (height > this.y ? 1.8 : 0.6) * dt);
    if (this.leaving && this.y > 85) this.remove();
    const face = Math.hypot(this.vx, this.vz) > 9 ? Math.atan2(this.vx, this.vz) : Math.atan2(aim.x - this.x, aim.z - this.z);
    const turn = angleTo(this.yaw, face);
    this.yaw += turn * Math.min(1, 1.8 * dt);
    this.bank += (Math.max(-0.35, Math.min(0.35, -turn * 0.5)) - this.bank) * ease;
    this.pitch += (Math.min(0.28, Math.hypot(this.vx, this.vz) * 0.008) - this.pitch) * ease;
    this.spotX += (aim.x - this.spotX) * Math.min(1, 3 * dt);
    this.spotZ += (aim.z - this.spotZ) * Math.min(1, 3 * dt);
  }

  fall(dt, onCrash) {
    this.yaw += 5 * dt;
    this.y -= (6 + (this.config.height - Math.min(this.config.height, this.y)) * 0.6) * dt;
    this.x += this.vx * 0.4 * dt;
    this.z += this.vz * 0.4 * dt;
    if (this.y > this.world.getGroundHeightAt(this.x, this.z, this.y) + 0.4) return;
    this.remove();
    onCrash(this.x, this.y, this.z);
  }

  render(alpha, dt) {
    if (this.gone) return;
    const { prev, model, cone, pool } = this;
    const mix = (k) => prev[k] + (this[k] - prev[k]) * alpha;
    model.position.set(mix('x'), mix('y'), mix('z'));
    model.rotation.set(this.pitch, mix('yaw'), this.bank);
    if (this.mainRotor) this.mainRotor.rotation.y += dt * 26;
    if (this.tailRotor) this.tailRotor.rotation.x += dt * 34;
    cone.visible = pool.visible = !this.falling && !this.leaving;
    if (!cone.visible) return;
    cone.visible = U.uShafts.value > 0; // The beam is haze, the lit patch is not.
    pool.material.opacity = 0.05 + 0.09 * U.uNight.value;
    const ground = this.world.getGroundHeightAt(this.spotX, this.spotZ);
    model.updateMatrixWorld();
    lamp.set(0, 0.2, 2.24).applyMatrix4(model.matrixWorld); // The searchlight under the nose.
    const dx = this.spotX - lamp.x;
    const dy = ground - lamp.y;
    const dz = this.spotZ - lamp.z;
    const length = Math.hypot(dx, dy, dz);
    cone.position.copy(lamp);
    cone.scale.set(4, length, 4);
    cone.quaternion.setFromUnitVectors(DOWN, dir.set(dx / length, dy / length, dz / length));
    pool.position.set(this.spotX, ground + 0.14, this.spotZ);
    pool.scale.setScalar(4);
  }
}
const DOWN = new THREE.Vector3(0, -1, 0);
const dir = new THREE.Vector3();
const lamp = new THREE.Vector3();
