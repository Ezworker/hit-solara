// A capped crowd of walkers on the road graph's walkways. The whole crowd is drawn with one
// InstancedMesh per body part, whatever its size.
import * as THREE from 'three';
import { circleVsBox } from '../core/Collision.js';

const MAX = 32;
const RECYCLE = 150;
const HIP = 0.86;
const LIMBS = [
  // part, side, joint height, joint x
  ['arm', 1, 1.38, 0.25], ['arm', -1, 1.38, -0.25], ['thigh', 1, HIP, 0.09], ['thigh', -1, HIP, -0.09],
];
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const angleTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

const hit = { nx: 0, nz: 0, depth: 0 };
const nearby = [];
const root = new THREE.Matrix4();
const joint = new THREE.Matrix4();
const limb = new THREE.Matrix4();
const knee = new THREE.Matrix4();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const quat = new THREE.Quaternion();
const position = new THREE.Vector3();
const one = new THREE.Vector3(1, 1, 1);
const tint = new THREE.Color();

export class PedestrianPool {
  constructor({ scene, assets, world, graph, bubble, colliders, vehicles, config }) {
    Object.assign(this, { world, graph, bubble, colliders, vehicles, config });
    this.people = [];
    this.cap = 0;
    this.timer = 0;
    this.meshes = {};
    const perPerson = { torso: 1, head: 1, arm: 2, thigh: 2, shin: 2 };
    for (const part of assets.getInstanceParts('pedestrian')) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, MAX * perPerson[part.name]);
      mesh.frustumCulled = false;
      mesh.castShadow = part.name !== 'head' && part.name !== 'arm';
      mesh.count = 0;
      mesh.setColorAt(0, tint); // Creates the colour buffer up front.
      scene.add(mesh);
      this.meshes[part.name] = mesh;
    }
  }

  // --- Spawning --------------------------------------------------------------

  create(x, y, z, yaw, extra) {
    if (this.people.length >= MAX) return null;
    const district = this.world.getDistrictAt(x, z)?.id ?? 'driftwood';
    const outfit = this.config.outfits[district];
    const skin = pick(this.config.skins);
    const shirt = pick(outfit.shirts);
    const pants = pick(outfit.pants);
    const colors = {
      torso: shirt, head: skin, arm: outfit.bareArms ? skin : shirt, thigh: pants, shin: outfit.shorts ? skin : pants,
    };
    const [slow, fast] = this.config.walk;
    const [dull, sharp] = this.config.alertness;
    const person = {
      alert: dull + Math.random() * (sharp - dull), // Seconds of warning this person makes use of.
      x, y, z, yaw, vx: 0, vy: 0, vz: 0, pitch: 0, spin: 0, state: 'walk', timer: 0, phase: Math.random() * 6,
      pace: slow + Math.random() * (fast - slow), speed: 0, path: null, i: 0, dir: 1, drift: (Math.random() - 0.5) * 0.8,
      colors: Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, new THREE.Color(v)])), ...extra,
    };
    this.people.push(person);
    return person;
  }

  spawn(view, near, anywhere) {
    const chunks = [...this.bubble.chunks.values()].filter((c) => c.tier === 0);
    if (!chunks.length) return;
    const chunk = pick(chunks);
    const spots = this.graph.walkSpots.get(`${chunk.ix},${chunk.iz}`);
    if (!spots) return;
    const { path, i } = pick(spots);
    const p = path[i];
    const dx = p.x - view.x;
    const dz = p.z - view.z;
    const d = Math.hypot(dx, dz);
    if (d < near || d > RECYCLE - 20) return;
    if (!anywhere && (dx * view.dirX + dz * view.dirZ) / d > 0.3 && d < 90) return;
    this.create(p.x, this.world.getGroundHeightAt(p.x, p.z), p.z, Math.random() * 6.28, { path, i, dir: Math.random() < 0.5 ? 1 : -1 });
  }

  prime(view) {
    for (let k = 0; k < this.cap * 20 && this.people.length < this.cap; k++) this.spawn(view, 8, true);
  }

  clear() {
    this.people.length = 0;
  }

  // Throws a driver out of a car. Half of them stumble before running.
  eject(vehicle, fromX, fromZ) {
    const { physics: p } = vehicle;
    const c = Math.cos(p.yaw);
    const s = Math.sin(p.yaw);
    // Leave on the side away from whoever opened the door.
    const side = (fromX - p.x) * c - (fromZ - p.z) * s > 0 ? -1 : 1;
    const off = (p.spec.halfWidth + 0.6) * side;
    const x = p.x + c * off;
    const z = p.z - s * off;
    if (this.people.length >= MAX) this.people.shift();
    const person = this.create(x, p.y, z, Math.atan2(c * side, -s * side), {});
    if (Math.random() < 0.5) this.launch(person, c * side * 2.2, 2, -s * side * 2.2, 1.4);
    else this.flee(person, p.x, p.z, 7);
  }

  // --- Reactions -------------------------------------------------------------

  flee(o, x, z, time = 5) {
    if (o.state === 'down') return;
    o.state = 'flee';
    o.timer = time;
    o.heading = Math.atan2(o.x - x, o.z - z) + (Math.random() - 0.5) * 0.7;
  }

  scare(x, z, radius) {
    for (const o of this.people) if (Math.hypot(o.x - x, o.z - z) < radius) this.flee(o, x, z);
  }

  // rest: seconds on the ground. Anyone launched for good is recycled afterwards.
  launch(o, vx, vy, vz, rest = this.config.settleTime) {
    Object.assign(o, { state: 'down', vx, vy, vz, timer: rest, spin: 3 + Math.hypot(vx, vz) * 0.5, recover: rest < 2, landed: false });
  }

  blast(x, z, radius, power) {
    for (const o of this.people) {
      const d = Math.hypot(o.x - x, o.z - z) || 1;
      if (d > radius) continue;
      const k = (power * (1 - (d / radius) * 0.6)) / d;
      this.launch(o, (o.x - x) * k, 5 + Math.random() * 3, (o.z - z) * k);
    }
  }

  // --- Update ----------------------------------------------------------------

  step(dt, view) {
    this.timer += dt;
    if (this.timer > 0.25) {
      this.timer = 0;
      this.manage(view);
    }
    for (const o of this.people) {
      o.px = o.x;
      o.py = o.y;
      o.pz = o.z;
      if (o.state === 'down') this.tumble(o, dt);
      else {
        if (o.state === 'walk') this.walk(o, dt);
        else this.run(o, dt);
        this.checkVehicles(o);
      }
    }
  }

  manage(view) {
    this.people = this.people.filter((o) => {
      const dx = o.x - view.x;
      const dz = o.z - view.z;
      const d = Math.hypot(dx, dz);
      const hidden = dx * view.dirX + dz * view.dirZ < 0 && d > 25;
      if (d > RECYCLE || !this.bubble.isActive(o.x, o.z) || o.gone) return false;
      return !(hidden && (this.people.length > this.cap || !o.path));
    });
    for (let k = 0; k < 5 && this.people.length < this.cap; k++) this.spawn(view, 35, false);
  }

  walk(o, dt) {
    const p = o.path?.[o.i];
    if (!p) {
      this.rejoin(o);
      return;
    }
    const tx = p.x + o.drift;
    const tz = p.z + o.drift;
    if (Math.hypot(tx - o.x, tz - o.z) < 1.2) {
      o.i += o.dir;
      if (!o.path[o.i] || Math.random() < 0.01) {
        o.dir *= -1;
        o.i = Math.max(0, Math.min(o.path.length - 1, o.i + o.dir));
      }
    }
    this.advance(o, Math.atan2(tx - o.x, tz - o.z), o.pace, 5, dt);
  }

  run(o, dt) {
    o.timer -= dt;
    this.advance(o, o.heading, this.config.run, 9, dt);
    // Turn away from walls and water instead of running on the spot.
    this.colliders.query(o.x, o.z, 1, nearby);
    for (const b of nearby) {
      if (b.soft || b.y0 > o.y + 1.5 || b.y1 < o.y + 0.5 || !circleVsBox(o.x, o.z, 0.4, b, hit)) continue;
      o.x += hit.nx * hit.depth;
      o.z += hit.nz * hit.depth;
      o.heading += angleTo(o.heading, Math.atan2(hit.nx, hit.nz)) * 0.2;
    }
    if (this.world.getTerrainHeightAt(o.x + Math.sin(o.heading) * 3, o.z + Math.cos(o.heading) * 3) < -0.9 && o.y < 0.3) o.heading += 12 * dt;
    if (o.timer <= 0) this.rejoin(o);
  }

  advance(o, heading, speed, turn, dt) {
    o.yaw += angleTo(o.yaw, heading) * Math.min(1, turn * dt);
    o.speed += (speed - o.speed) * Math.min(1, 6 * dt);
    o.x += Math.sin(o.yaw) * o.speed * dt;
    o.z += Math.cos(o.yaw) * o.speed * dt;
    o.y = this.world.getGroundHeightAt(o.x, o.z, o.y + 0.4);
  }

  // Back to the closest walkway after running off.
  rejoin(o) {
    let best = null;
    let bestD = 60;
    for (const spot of this.graph.walkSpots.get(this.graph.chunkKey(o.x, o.z)) ?? []) {
      const p = spot.path[spot.i];
      const d = Math.hypot(p.x - o.x, p.z - o.z);
      if (d < bestD) { bestD = d; best = spot; }
    }
    if (best) Object.assign(o, { state: 'walk', path: best.path, i: best.i });
    else this.flee(o, o.x - Math.sin(o.yaw), o.z - Math.cos(o.yaw), 3);
  }

  checkVehicles(o) {
    for (const v of this.vehicles.vehicles) {
      if (!v.active) continue;
      const p = v.physics;
      const dx = o.x - p.x;
      const dz = o.z - p.z;
      if (Math.abs(dx) + Math.abs(dz) > 26 || Math.abs(p.y - o.y) > 1.8) continue;
      const speed = Math.hypot(p.vx, p.vz);
      if (circleVsBox(o.x, o.z, 0.3, p.box, hit)) {
        const into = p.vx * hit.nx + p.vz * hit.nz;
        if (into > this.config.knockdownSpeed) {
          this.launch(o, p.vx * 0.65 + hit.nx * 2, 3 + speed * 0.14, p.vz * 0.65 + hit.nz * 2);
          this.onHit?.(o, v);
          return;
        }
        o.x += hit.nx * hit.depth;
        o.z += hit.nz * hit.depth;
      }
      // Dive aside from anything fast that is not calmly following its lane.
      if (speed < 4 || v.driver?.onRails || o.state === 'flee') continue;
      const ahead = (dx * p.vx + dz * p.vz) / speed;
      const side = (dx * p.vz - dz * p.vx) / speed;
      if (ahead > 0 && ahead < speed * o.alert + 2 && Math.abs(side) < 3) {
        const s = side < 0 ? -1 : 1;
        this.flee(o, o.x - (p.vz / speed) * s, o.z + (p.vx / speed) * s, 3);
      }
    }
  }

  tumble(o, dt) {
    const ground = this.world.getGroundHeightAt(o.x, o.z, o.y + 0.5);
    if (!o.landed) {
      o.vy -= 16 * dt;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.z += o.vz * dt;
      o.pitch -= o.spin * dt;
      this.colliders.query(o.x, o.z, 1, nearby);
      for (const b of nearby) {
        if (b.soft || b.prop || b.y0 > o.y + 1 || b.y1 < o.y + 0.3 || !circleVsBox(o.x, o.z, 0.4, b, hit)) continue;
        o.x += hit.nx * hit.depth;
        o.z += hit.nz * hit.depth;
        o.vx *= 0.3;
        o.vz *= 0.3;
      }
      if (o.y > ground || o.vy > 0) return;
      o.y = ground;
      if (o.vy < -4) {
        o.vy *= -0.3;
        o.vx *= 0.6;
        o.vz *= 0.6;
        o.spin *= 0.5;
        return;
      }
      o.landed = true;
    }
    // Slide to a stop and settle flat on the back.
    const slow = Math.exp(-4 * dt);
    o.vx *= slow;
    o.vz *= slow;
    o.x += o.vx * dt;
    o.z += o.vz * dt;
    o.y = this.world.getGroundHeightAt(o.x, o.z, o.y + 0.5);
    const flat = (Math.round((o.pitch + Math.PI / 2) / (Math.PI * 2)) * 2 - 0.5) * Math.PI;
    o.pitch += (flat - o.pitch) * Math.min(1, 10 * dt);
    o.timer -= dt;
    if (o.timer > 0) return;
    if (o.recover) {
      o.pitch = 0;
      o.state = 'walk';
      this.flee(o, o.x - o.vx, o.z - o.vz, 6);
    } else o.gone = true;
  }

  // --- Drawing ---------------------------------------------------------------

  render(alpha, dt) {
    const { meshes } = this;
    const count = { torso: 0, head: 0, arm: 0, thigh: 0, shin: 0 };
    const place = (part, m, person) => {
      const i = count[part]++;
      meshes[part].setMatrixAt(i, m);
      meshes[part].setColorAt(i, person.colors[part]);
    };
    const attach = (x, y, z, angle, parent) => {
      euler.set(angle, 0, 0);
      joint.compose(position.set(x, y, z), quat.setFromEuler(euler), one);
      return limb.multiplyMatrices(parent, joint);
    };
    for (const o of this.people) {
      const down = o.state === 'down';
      o.phase += (down ? 9 : o.speed * 2.6) * dt;
      const swing = down ? (o.landed ? 0.25 : Math.sin(o.phase)) : Math.sin(o.phase) * Math.min(0.95, 0.12 + o.speed * 0.2);
      // Tumbles turn about the waist, and lie at body thickness above the road.
      const tilt = Math.min(1, Math.abs(Math.sin(o.pitch)));
      euler.set(o.pitch, o.yaw, 0);
      quat.setFromEuler(euler);
      const waist = down ? HIP * (1 - tilt) + 0.16 * tilt : HIP;
      position.set(o.px + (o.x - o.px) * alpha, o.py + (o.y - o.py) * alpha + waist, o.pz + (o.z - o.pz) * alpha);
      root.compose(position, quat, one);
      place('torso', attach(0, 0, 0, down ? 0 : o.speed * 0.025, root), o);
      place('head', attach(0, 0.55, 0, 0, root), o);
      for (const [part, side, y, x] of LIMBS) {
        const angle = part === 'arm' ? swing * side * 0.9 : -swing * side;
        const m = attach(x, y - HIP, 0, angle, root);
        place(part, m, o);
        if (part !== 'thigh') continue;
        knee.copy(m);
        const bend = Math.max(0, Math.cos(o.phase) * side) * Math.min(1, o.speed * 0.25) + (down ? 0.3 : 0.05);
        place('shin', attach(0, -0.42, 0, bend, knee), o);
      }
    }
    for (const [name, mesh] of Object.entries(meshes)) {
      mesh.count = count[name];
      mesh.visible = count[name] > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  }
}
