// The Tactical Eye: slows the world, cools the picture and paints who and what matters.
import * as THREE from 'three';
import { makeBox } from '../core/Collision.js';

const COLORS = { hostile: '#ff3b36', police: '#3f9bff', loot: '#ffc43d', door: '#ffffff' };
const MAX_PEOPLE = 40;
const REACH = 90;
const colors = Object.fromEntries(Object.entries(COLORS).map(([k, v]) => [k, new THREE.Color(v)]));

// Brighter than anything daylight paints, so it blooms.
const glow = (color, opacity) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.2), transparent: true, opacity, depthTest: false, depthWrite: false, fog: false });

export class FocusMode {
  // isHostile(person) decides who is painted red.
  constructor({ scene, assets, colliders, vehicles, people, player, state, config, points, world, isHostile, overlay }) {
    Object.assign(this, { scene, assets, vehicles, people, player, state, config, isHostile, overlay });
    this.active = false;
    this.materials = Object.fromEntries(Object.entries(COLORS).map(([k, v]) => [k, glow(v, 0.55)]));
    this.buildPeople();
    this.shells = new Map(); // vehicle -> highlight mesh
    this.buildPoints(points, world, colliders);
  }

  // Highlight copies of the crowd's body parts, filled in by PedestrianPool while active.
  buildPeople() {
    const perPerson = { torso: 1, head: 1, arm: 2, thigh: 2, shin: 2 };
    this.parts = {};
    for (const { name, geometry } of this.assets.getInstanceParts('pedestrian')) {
      const mesh = new THREE.InstancedMesh(geometry, glow('#ffffff', 0.6), MAX_PEOPLE * perPerson[name]);
      mesh.setColorAt(0, colors.hostile);
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      mesh.count = 0;
      this.scene.add(mesh);
      this.parts[name] = mesh;
    }
    this.marks = {
      colorOf: (o) => {
        if (o.role === 'civ' || o.role === 'gang') return this.isHostile(o) ? colors.hostile : null;
        return o.role === 'ally' ? null : colors.police;
      },
      add: (part, matrix, color) => {
        const mesh = this.parts[part];
        if (!mesh || mesh.count >= mesh.instanceMatrix.count) return;
        mesh.setMatrixAt(mesh.count, matrix);
        mesh.setColorAt(mesh.count++, color);
      },
    };
  }

  // Safes stand in the world all the time. Their glow, and the door frames, only show in Focus Mode.
  buildPoints(points, world, colliders) {
    this.points = points.map(({ kind, x, z, yaw }) => {
      const y = world.getGroundHeightAt(x, z);
      const [part] = this.assets.getInstanceParts('safe');
      if (kind === 'loot') {
        const safe = this.assets.getModel('safe');
        safe.position.set(x, y, z);
        safe.rotation.y = yaw;
        this.scene.add(safe);
      }
      const geometry = kind === 'loot' ? part.geometry : new THREE.BoxGeometry(1.6, 2.4, 0.2).translate(0, 1.2, 0);
      const mark = new THREE.Mesh(geometry, this.materials[kind]);
      mark.position.set(x, y, z);
      mark.rotation.y = yaw;
      mark.renderOrder = 5;
      mark.visible = false;
      this.scene.add(mark);
      return { mark, x, z };
    });
    colliders.add('safes', points.filter((p) => p.kind === 'loot').map((p) => makeBox(p.x, p.z, 0.45, 0.4, -1, 1.1, p.yaw)));
  }

  // A glowing box the size of something worth looking at. The caller places it, shows it and removes it.
  outline([w, h, d], kind) {
    const mark = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.materials[kind]);
    mark.renderOrder = 5;
    mark.visible = false;
    this.scene.add(mark);
    return mark;
  }

  toggle() {
    if (this.active) this.stop();
    else if (this.state.focus >= this.config.minimum) {
      this.active = true;
      this.overlay.classList.add('on');
    }
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.overlay.classList.remove('on');
    this.people.marks = null;
    for (const mesh of Object.values(this.parts)) mesh.count = 0;
    for (const shell of this.shells.values()) shell.visible = false;
    for (const p of this.points) p.mark.visible = false;
  }

  get timeScale() {
    if (!this.active) return 1;
    return this.player.vehicle ? this.config.driveTime : this.config.footTime;
  }

  // Rewards: 'hit', 'kill', 'nearMiss'.
  reward(kind) {
    this.state.addFocus(this.config[kind]);
  }

  // In real time.
  update(dt, x, z) {
    if (!this.active) {
      this.state.addFocus(this.config.trickle * dt);
      return;
    }
    this.state.addFocus(-this.config.drain * dt);
    if (this.state.focus <= 0) {
      this.stop();
      return;
    }
    this.people.marks = this.marks;
    for (const mesh of Object.values(this.parts)) mesh.count = 0;
    for (const p of this.points) p.mark.visible = Math.hypot(p.x - x, p.z - z) < REACH;
  }

  // After the crowd and cars are posed.
  render() {
    if (!this.active) return;
    for (const mesh of Object.values(this.parts)) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
    for (const [v, shell] of this.shells) if (!v.active || !v.spec.police) shell.visible = false;
    for (const v of this.vehicles.vehicles) {
      if (!v.active || !v.spec.police || v === this.player.vehicle || v.wrecked) continue;
      if (!this.shells.has(v)) {
        const shell = this.assets.getMergedModel(v.view.type, { damaged: false });
        if (!shell) continue;
        shell.material = this.materials.police;
        shell.renderOrder = 4;
        shell.rotation.order = 'YXZ';
        this.scene.add(shell);
        this.shells.set(v, shell);
      }
      const shell = this.shells.get(v);
      const { x, y, z, yaw, pitch, roll } = v.physics;
      shell.visible = true;
      shell.position.set(x, y, z);
      shell.rotation.set(pitch, yaw, roll);
    }
  }

  // Driving close to others at speed, and drifting, refill the meter. In game time.
  stepDriving(dt, now) {
    const v = this.player.vehicle;
    if (!v || v.isBoat) return;
    const p = v.physics;
    if (p.drifting && Math.abs(p.speed) > 8) this.state.addFocus(this.config.drift * dt);
    if (Math.abs(p.speed) < 16) return;
    for (const o of this.vehicles.vehicles) {
      if (o === v || !o.active) continue;
      const dx = o.physics.x - p.x;
      const dz = o.physics.z - p.z;
      if (Math.abs(dx) + Math.abs(dz) > 9) continue;
      const side = Math.abs(dx * p.box.c - dz * p.box.s) - p.spec.halfWidth - o.spec.halfWidth;
      const along = Math.abs(dx * p.box.s + dz * p.box.c);
      if (side < 1.2 && side > 0 && along < 3 && now - (o.missedAt ?? -9) > 4) {
        o.missedAt = now;
        this.reward('nearMiss');
      }
    }
  }
}
