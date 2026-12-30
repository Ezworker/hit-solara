// A capped crowd of walkers on the road graph's walkways. The whole crowd is drawn with one
// InstancedMesh per body part, whatever its size. Police and angry drivers are people too: anyone with a
// brain(person, dt) function is steered by it instead of strolling. Named characters add figure, a model
// name, and are drawn as a full model. Story characters set keep, so the streets never tidy them away.
import * as THREE from 'three';
import { circleVsBox } from '../core/Collision.js';
import { Figure } from './Figure.js';

const MAX = 64;
const RECYCLE = 150;
const HIP = 0.86;
const LIMBS = [
  // part, side, joint height, joint x
  ['arm', 1, 1.38, 0.25], ['arm', -1, 1.38, -0.25], ['thigh', 1, HIP, 0.09], ['thigh', -1, HIP, -0.09],
];
const KITS = { gang: 'enforcer', cop: 'street_cop', swat: 'street_swat', fed: 'street_fed' }; // role -> model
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
    Object.assign(this, { scene, assets, world, graph, bubble, colliders, vehicles, config });
    this.onHit = null; // (person, vehicle, killed) => void
    this.onKilled = null; // (person) => void
    this.marks = null; // Focus Mode: { colorOf(person), add(part, matrix, color) }
    this.people = [];
    this.figures = []; // People drawn as full models.
    this.cap = 0;
    this.timer = 0;
    this.meshes = {};
    const perPerson = { torso: 1, head: 1, arm: 2, thigh: 2, shin: 2 };
    for (const part of assets.getInstanceParts('pedestrian')) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, MAX * perPerson[part.name]);
      mesh.frustumCulled = false;
      mesh.castShadow = part.name !== 'head' && part.name !== 'arm';
      mesh.receiveShadow = true;
      mesh.count = 0;
      mesh.setColorAt(0, tint); // Creates the colour buffer up front.
      scene.add(mesh);
      this.meshes[part.name] = mesh;
    }
    // Same limbs as everyone else, with their own torso and head.
    for (const kit of new Set(Object.values(KITS))) {
      for (const part of assets.getInstanceParts(kit)) {
        const mesh = new THREE.InstancedMesh(part.geometry, part.material, MAX);
        mesh.frustumCulled = false;
        mesh.castShadow = part.name === 'torso';
        mesh.receiveShadow = true;
        mesh.count = 0;
        scene.add(mesh);
        this.meshes[`${kit}_${part.name}`] = mesh;
      }
    }
    for (const part of assets.getInstanceParts('headwear')) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, MAX);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.setColorAt(0, tint);
      scene.add(mesh);
      this.meshes[part.name] = mesh;
    }
    for (const gun of ['pistol', 'rifle', 'shotgun']) {
      const [part] = assets.getInstanceParts(`weapon_${gun}`);
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, MAX);
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      this.meshes[gun] = mesh;
    }
  }

  get civilians() {
    return this.people.reduce((n, o) => n + (o.role === 'civ' ? 1 : 0), 0);
  }

  // --- Spawning --------------------------------------------------------------

  create(x, y, z, yaw, extra) {
    if (this.people.length >= MAX) return null;
    const district = this.world.getDistrictAt(x, z)?.id ?? 'driftwood';
    const outfit = extra.outfit ?? this.config.outfits[district];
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
      x, y, z, yaw, vx: 0, vy: 0, vz: 0, pitch: 0, lean: 0, spin: 0, state: 'walk', timer: 0, phase: Math.random() * 6,
      pace: slow + Math.random() * (fast - slow), speed: 0, path: null, i: 0, dir: 1, drift: (Math.random() - 0.5) * 0.8,
      role: 'civ', health: this.config.health, dead: false, gone: false, brain: null, gun: null, aim: false, angry: false, call: null,
      colors: Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, new THREE.Color(v)])), ...extra,
    };
    if (person.role === 'civ' && !extra.outfit) { // Hats and long hair, so no two strollers look the same.
      const [wear, chance] = pick(this.config.headwear);
      if (Math.random() < chance) {
        person.wear = wear;
        person.colors[wear] = new THREE.Color(pick(wear === 'long' ? this.config.hair : wear === 'cap' ? outfit.shirts : this.config.hats));
      }
    }
    if (person.figure) {
      person.model = new Figure(this.scene, this.assets, person.figure);
      this.figures.push(person);
    }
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
    for (let k = 0; k < this.cap * 20 && this.civilians < this.cap; k++) this.spawn(view, 8, true);
  }

  clear() {
    for (const o of this.people) o.gone = true;
    this.people.length = 0;
  }

  // Throws a driver out of a car, on the side away from (fromX, fromZ). A shoved driver comes out
  // on the near side instead, always goes down first, and may get up angry.
  eject(vehicle, fromX, fromZ, shoved = false) {
    const { physics: p } = vehicle;
    const c = Math.cos(p.yaw);
    const s = Math.sin(p.yaw);
    // Leave on the side away from whoever opened the door.
    const away = (fromX - p.x) * c - (fromZ - p.z) * s > 0 ? -1 : 1;
    // A shoved driver is hauled out through the same door, past whoever is pulling, and lands behind them.
    const side = shoved ? -away : away;
    const off = (p.spec.halfWidth + (shoved ? 1 : 0.6)) * side;
    const back = shoved ? -1 : 0;
    const x = p.x + c * off + s * back;
    const z = p.z - s * off + c * back;
    this.makeRoom();
    const person = this.create(x, p.y, z, Math.atan2(c * side, -s * side), {});
    if (shoved) {
      person.angry = Math.random() < this.config.aggressive;
      this.launch(person, c * side * 3.4 - s * 1.5, 2.6, -s * side * 3.4 - c * 1.5, 0.7);
    } else if (Math.random() < 0.5) this.launch(person, c * side * 2.2, 2, -s * side * 2.2, 1.4);
    else this.flee(person, p.x, p.z, 7);
    return person;
  }

  // Drops one stroller when the crowd is full, so someone important can appear.
  makeRoom() {
    if (this.people.length < MAX) return;
    const i = this.people.findIndex((o) => o.role === 'civ' && !o.keep);
    const [gone] = this.people.splice(Math.max(0, i), 1);
    gone.gone = true;
  }

  // --- Reactions -------------------------------------------------------------

  flee(o, x, z, time = 5) {
    if (o.state === 'down' || o.brain) return;
    o.state = 'flee';
    o.call = null;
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

  // Returns how many people it killed.
  blast(x, z, { radius, push, hurt }) {
    let killed = 0;
    for (const o of this.people) {
      const d = Math.hypot(o.x - x, o.z - z) || 1;
      if (d > radius || o.dead || o.role === 'ally') continue;
      const near = 1 - (d / radius) * 0.6;
      o.health -= hurt * near;
      o.dead = o.health <= 0;
      if (o.dead) {
        killed++;
        this.onKilled?.(o);
      }
      const k = (push * near) / d;
      this.launch(o, (o.x - x) * k, 6 + Math.random() * 3, (o.z - z) * k, o.dead ? undefined : 1.6);
    }
    return killed;
  }

  // Bullets and blows. (dx, dz) is the unit direction of the hit. Returns true if it was fatal.
  hurt(o, amount, dx, dz, push) {
    if (o.dead) return false;
    o.health -= amount;
    o.call = null;
    if (o.health > 0) {
      if (o.role === 'civ' && !o.angry) this.flee(o, o.x - dx, o.z - dz, 6);
      return false;
    }
    o.dead = true;
    this.launch(o, dx * push, 2.4, dz * push);
    this.onKilled?.(o);
    return true;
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
      if (o.seat) { // Riding along.
        const p = o.seat.vehicle.physics;
        Object.assign(o, { x: p.x, y: p.y, z: p.z, yaw: p.yaw, speed: 0 });
        o.brain(o, dt);
      } else if (o.state === 'down') this.tumble(o, dt);
      else {
        if (o.brain) o.brain(o, dt);
        else if (o.state === 'walk') this.walk(o, dt);
        else if (o.state === 'call') this.phone(o, dt);
        else this.run(o, dt);
        this.checkVehicles(o);
      }
    }
  }

  manage(view) {
    let { civilians } = this;
    this.people = this.people.filter((o) => {
      if (o.keep && !o.gone) return true;
      const dx = o.x - view.x;
      const dz = o.z - view.z;
      const d = Math.hypot(dx, dz);
      const hidden = dx * view.dirX + dz * view.dirZ < 0 && d > 25;
      const idle = hidden && !o.brain && !o.call && (o.role !== 'civ' || civilians > this.cap || !o.path);
      if (d <= RECYCLE && this.bubble.isActive(o.x, o.z) && !o.gone && !idle) return true;
      if (o.role === 'civ') civilians--;
      o.gone = true;
      return false;
    });
    for (let k = 0; k < 5 && this.civilians < this.cap; k++) this.spawn(view, 35, false);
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
    if (this.bump(o)) o.heading += angleTo(o.heading, Math.atan2(hit.nx, hit.nz)) * 0.2;
    if (this.world.getTerrainHeightAt(o.x + Math.sin(o.heading) * 3, o.z + Math.cos(o.heading) * 3) < -0.9 && o.y < 0.3) o.heading += 12 * dt;
    if (o.timer <= 0) this.rejoin(o);
  }

  // Pushes a person out of walls. Returns true on contact.
  bump(o) {
    let touched = false;
    this.colliders.query(o.x, o.z, 1, nearby);
    for (const b of nearby) {
      if (b.soft || b.y0 > o.y + 1.5 || b.y1 < o.y + 0.5 || !circleVsBox(o.x, o.z, 0.4, b, hit)) continue;
      o.x += hit.nx * hit.depth;
      o.z += hit.nz * hit.depth;
      touched = true;
    }
    return touched;
  }

  // Runs toward a point, slipping around whatever is in the way. For brains.
  moveTo(o, x, z, speed, dt) {
    let heading = Math.atan2(x - o.x, z - o.z);
    o.detour = Math.max(0, (o.detour ?? 0) - dt);
    if (o.detour > 0) heading += o.detourSide * 1.3;
    const ahead = this.world.getTerrainHeightAt(o.x + Math.sin(heading) * 2, o.z + Math.cos(heading) * 2);
    const wet = ahead < this.world.waterLevel + 0.2 && o.y < 0.5
      && this.world.getGroundHeightAt(o.x + Math.sin(heading) * 2, o.z + Math.cos(heading) * 2, o.y + 0.5) < this.world.waterLevel;
    this.advance(o, heading, wet ? 0 : speed, 10, dt);
    if (this.bump(o) && o.detour <= 0) {
      o.detour = 0.7;
      const side = Math.sin(heading) * hit.nz - Math.cos(heading) * hit.nx;
      o.detourSide = Math.abs(side) < 0.2 ? (Math.random() < 0.5 ? 1 : -1) : -Math.sign(side);
    }
  }

  // Stands still on the phone. Witnesses.js owns the call itself.
  phone(o, dt) {
    if (!o.call) o.state = 'walk';
    this.advance(o, o.yaw, 0, 1, dt);
  }

  advance(o, heading, speed, turn, dt) {
    const swing = angleTo(o.yaw, heading) * Math.min(1, turn * dt);
    o.yaw += swing;
    const lean = Math.max(-0.2, Math.min(0.2, (-swing / dt) * o.speed * 0.009)); // Into the turn.
    o.lean += (lean - o.lean) * Math.min(1, 8 * dt);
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
        // Everyone brushes past cars from their own side.
        const friendly = o.role === 'ally' || (o.role === 'gang' ? v.driver?.gang : o.role !== 'civ' && v.spec.police);
        if (into > this.config.knockdownSpeed && !friendly) {
          // Faster than the car and well off its line, so nobody rides along on the bumper.
          const side = ((o.x - p.x) * p.box.c - (o.z - p.z) * p.box.s) < 0 ? -1 : 1;
          const out = side * (2 + speed * 0.12);
          o.health -= speed * 5;
          o.dead = o.health <= 0;
          this.launch(o, p.vx * 1.15 + hit.nx * 2.5 + p.box.c * out, 4.5 + speed * 0.17,
            p.vz * 1.15 + hit.nz * 2.5 - p.box.s * out, o.dead ? undefined : 1.5);
          if (o.dead) this.onKilled?.(o);
          this.onHit?.(o, v, o.dead);
          return;
        }
        o.x += hit.nx * hit.depth;
        o.z += hit.nz * hit.depth;
      }
      // Dive aside from anything fast that is not calmly following its lane.
      if (speed < 4 || v.driver?.onRails || o.state === 'flee' || o.brain) continue;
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
      if (o.angry) this.onAngry?.(o);
      if (!o.brain) this.flee(o, o.x - o.vx, o.z - o.vz, 6);
    } else o.gone = true;
  }

  // --- Drawing ---------------------------------------------------------------

  render(alpha, dt) {
    const { meshes } = this;
    const count = Object.fromEntries(Object.keys(meshes).map((name) => [name, 0]));
    const { marks } = this;
    let mark = null;
    const place = (part, m, person) => {
      const i = count[part]++;
      meshes[part].setMatrixAt(i, m);
      if (person) meshes[part].setColorAt(i, person.colors[part]);
    };
    const body = (part, m, o) => {
      const dressed = !o.plain && KITS[o.role] && `${KITS[o.role]}_${part}`;
      if (dressed && meshes[dressed]) place(dressed, m, null);
      else place(part, m, o);
      if (part === 'head' && o.wear) place(o.wear, m, o);
      if (mark) marks.add(part, m, mark);
    };
    const attach = (x, y, z, angle, parent) => {
      euler.set(angle, 0, 0);
      joint.compose(position.set(x, y, z), quat.setFromEuler(euler), one);
      return limb.multiplyMatrices(parent, joint);
    };
    // Hands sit at the end of the arm, with the barrel running on past the fingers.
    const attachGun = (arm) => {
      knee.copy(arm);
      return attach(0, -0.58, 0, Math.PI / 2, knee);
    };
    this.figures = this.figures.filter((o) => {
      if (o.gone) o.model.remove();
      return !o.gone;
    });
    for (const o of this.people) {
      const down = o.state === 'down';
      if (o.model) {
        if (!down) o.phase += (1.6 + o.speed * 1.45) * dt;
        o.model.pose(o, alpha, dt);
        continue;
      }
      mark = marks && !o.dead ? marks.colorOf(o) : null;
      o.phase += (down ? 9 : o.speed * 2.6) * dt;
      const swing = down ? (o.landed ? 0.25 : Math.sin(o.phase)) : Math.sin(o.phase) * Math.min(0.95, 0.12 + o.speed * 0.2);
      // Tumbles turn about the waist, and lie at body thickness above the road.
      const tilt = Math.min(1, Math.abs(Math.sin(o.pitch)));
      euler.set(o.pitch, o.yaw, down ? 0 : o.lean);
      quat.setFromEuler(euler);
      const waist = down ? HIP * (1 - tilt) + 0.16 * tilt : HIP;
      position.set(o.px + (o.x - o.px) * alpha, o.py + (o.y - o.py) * alpha + waist, o.pz + (o.z - o.pz) * alpha);
      root.compose(position, quat, one);
      body('torso', attach(0, 0, 0, down ? 0 : o.speed * 0.025, root), o);
      body('head', attach(0, 0.55, 0, 0, root), o);
      for (const [part, side, y, x] of LIMBS) {
        let angle = part === 'arm' ? swing * side * 0.9 : -swing * side;
        if (part === 'arm' && !down) {
          if (o.handsUp) angle = -2.85;
          else if (o.aim) angle = -1.5;
          else if (o.state === 'call' && side < 0) angle = -2.5;
          else if (o.punch > 0) angle = side < 0 ? -1.6 : -0.6;
        }
        const m = attach(x, y - HIP, 0, angle, root);
        body(part, m, o);
        if (part === 'arm' && side < 0 && o.gun && !down) place(o.gun, attachGun(m), null);
        if (part !== 'thigh') continue;
        knee.copy(m);
        const bend = Math.max(0, Math.cos(o.phase) * side) * Math.min(1, o.speed * 0.25) + (down ? 0.3 : 0.05);
        body('shin', attach(0, -0.42, 0, bend, knee), o);
      }
    }
    for (const [name, mesh] of Object.entries(meshes)) {
      mesh.count = count[name];
      mesh.visible = count[name] > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}
