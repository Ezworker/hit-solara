// The player's weapons: inventory, sticky aim, shots, melee, thrown explosives and drive-bys.
import * as THREE from 'three';
import { segmentVsBox } from '../core/Collision.js';
import { click, gunshot, hitMark, reload, thud } from '../core/Sfx.js';
import { Tracers } from '../entities/Tracers.js';

const TORSO = 1.15;
const HEAD = 1.6;
const BODY_RADIUS = 0.42;
const HEAD_RADIUS = 0.26;
const GRAVITY = 16;
const angleTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const TIP = { pistol: 0.08, revolver: 0.14, shotgun: 0.5, smg: 0.16, rifle: 0.5, sniper: 0.85 }; // Muzzle, ahead of the hand.
const forward = new THREE.Vector3();

export class CombatSystem {
  // events: { crime(type, x, z), focus(kind), isHostile(person), choppers() }
  constructor({ scene, assets, world, colliders, vehicles, city, player, rig, camera, data, events }) {
    Object.assign(this, { scene, assets, world, colliders, vehicles, city, player, rig, camera, data, events });
    this.people = city.pedestrians;
    this.tracers = new Tracers(scene);
    this.owned = new Map(); // weapon id -> { mag, reserve }
    this.held = new Map(); // weapon id -> model in the player's hand
    this.thrown = [];
    this.idleThrown = new Map();
    for (const id of data.start) this.give(id);
    this.current = data.startWith;
    Object.assign(this, { cooldown: 0, reloading: 0, target: null, head: 0, breakOut: 0, ignore: null, lost: 0, recent: 0, ads: false, bloom: 0 });
  }

  // --- Inventory -------------------------------------------------------------

  spec(id) { return this.data.weapons[id]; }

  // What fires right now: from a car, only one-handed guns.
  get active() {
    if (!this.player.vehicle || this.spec(this.current).driveBy) return this.current;
    const loaded = (id) => { const a = this.owned.get(id); return a && a.mag + a.reserve > 0; };
    return ['smg', 'pistol', 'revolver'].find(loaded) ?? 'unarmed';
  }

  give(id) {
    const { mag = 0, reserve = 0 } = this.spec(id);
    if (!this.owned.has(id)) this.owned.set(id, { mag, reserve });
  }

  unlockAll() {
    for (const id of Object.keys(this.data.weapons)) this.give(id);
    this.refill();
  }

  refill() {
    for (const [id, ammo] of this.owned) Object.assign(ammo, { mag: this.spec(id).mag ?? 0, reserve: this.spec(id).max ?? 0 });
  }

  // New hands: weapon models are made again for the current character.
  rearm() {
    for (const model of this.held.values()) model.removeFromParent();
    this.held.clear();
    this.target = null;
    this.ads = false;
  }

  dropSpareAmmo() {
    for (const ammo of this.owned.values()) ammo.reserve = 0;
  }

  // Weapons owned in a wheel slot.
  inSlot(slot) {
    return [...this.owned.keys()].filter((id) => this.spec(id).slot === slot);
  }

  // Picks a slot. Picking the same slot again moves to its next weapon.
  selectSlot(slot) {
    const list = this.inSlot(slot);
    if (!list.length) return;
    const i = list.indexOf(this.current);
    this.select(list[(i + 1) % list.length]);
  }

  select(id) {
    if (id === this.current) return;
    this.current = id;
    this.reloading = 0;
    this.cooldown = 0.25;
    this.target = null;
    click();
  }

  reload() {
    if (this.thrown.some((t) => t.sticky)) {
      this.detonate();
      return;
    }
    const id = this.active;
    const { mag, reload: time } = this.spec(id);
    const ammo = this.owned.get(id);
    if (!time || this.reloading > 0 || ammo.mag >= mag || !ammo.reserve) return;
    this.reloading = time;
    this.reloadId = id;
    reload(time);
  }

  finishReload() {
    const ammo = this.owned.get(this.reloadId);
    const n = Math.min(this.spec(this.reloadId).mag - ammo.mag, ammo.reserve);
    ammo.mag += n;
    ammo.reserve -= n;
  }

  // --- Aiming ----------------------------------------------------------------

  get origin() {
    const { player: p } = this;
    const b = p.vehicle?.physics ?? p;
    return { x: b.x, y: b.y + (p.vehicle ? 1 : p.crouching ? 0.95 : 1.42), z: b.z };
  }

  targetPoint(t, head = this.head > 0.5) {
    if (t.kind === 'person') return { x: t.ref.x, y: t.ref.y + (head ? HEAD : TORSO), z: t.ref.z };
    if (t.kind === 'chopper') return { x: t.ref.x, y: t.ref.y + 1.2, z: t.ref.z };
    return { x: t.ref.physics.x, y: t.ref.physics.y + 0.8, z: t.ref.physics.z };
  }

  valid(t) {
    if (t.kind === 'person') return !t.ref.dead && !t.ref.gone && t.ref.state !== 'down';
    if (t.kind === 'chopper') return !t.ref.gone;
    return t.ref.active && !t.ref.wrecked && t.ref !== this.player.vehicle;
  }

  clearShot(o, p) {
    return this.colliders.raycast(o.x, o.y, o.z, p.x - o.x, p.y - o.y, p.z - o.z) > 0.985;
  }

  // Best target in a generous cone around the view. Civilians only count when aimed at on purpose.
  acquire(ads) {
    const o = this.origin;
    const w = this.spec(this.active);
    const { hipCone, adsCone, civilianCone } = this.data.aim;
    const cone = this.player.vehicle ? 1.25 : ads ? adsCone : hipCone;
    const range = w.kind === 'melee' ? w.range + 2 : Math.min(75, w.range);
    let best = null;
    let bestScore = Infinity;
    const consider = (kind, ref, limit, bias) => {
      const t = { kind, ref };
      if (ref === this.ignore || !this.valid(t)) return;
      const p = this.targetPoint(t, false);
      const dx = p.x - o.x;
      const dz = p.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 0.2) return;
      const off = Math.abs(angleTo(this.rig.yaw, Math.atan2(dx, dz)));
      if (off > (d < 3 ? Math.max(limit, 1.1) : limit)) return;
      const score = off * 1.6 + d / range + bias;
      if (score < bestScore && this.clearShot(o, p)) {
        bestScore = score;
        best = t;
      }
    };
    for (const person of this.people.people) {
      if (person.role === 'ally') continue;
      const hostile = this.events.isHostile(person);
      if (hostile) consider('person', person, cone, 0);
      else if (ads || w.kind === 'melee') consider('person', person, w.kind === 'melee' ? 0.7 : person.easyAim ? cone : civilianCone, 1.2);
    }
    if (w.kind !== 'melee') {
      for (const c of this.events.choppers()) consider('chopper', c, cone * 0.8, 0.5);
      for (const v of this.vehicles.vehicles) if (v.driver?.police || v.driver?.gang) consider('vehicle', v, cone * 0.7, 0.6);
    }
    return best;
  }

  // Once per frame, in real time. Consumes camera drag while locked on.
  aim(dt, look, firing) {
    const { player } = this;
    this.recent = firing ? 0.7 : Math.max(0, this.recent - dt);
    const engaged = !player.stun && (this.ads || this.recent > 0);
    if (!engaged) {
      this.target = null;
      this.head = 0;
    } else {
      this.track(dt, look);
    }
    this.pose(engaged);
  }

  track(dt, look) {
    const { headDrag, breakDrag } = this.data.aim;
    if (this.target) {
      const p = this.targetPoint(this.target);
      const o = this.origin;
      this.lost = this.valid(this.target) && this.clearShot(o, p) ? 0 : this.lost + dt;
      const far = Math.hypot(p.x - o.x, p.z - o.z) > this.spec(this.active).range * 1.15;
      this.breakOut = Math.max(0, this.breakOut - dt * 0.6) + Math.abs(look.x);
      if (!this.valid(this.target) || this.lost > 0.6 || far) this.target = null;
      else if (this.breakOut > breakDrag) { // A firm sideways drag looks for someone else.
        this.ignore = this.target.ref;
        this.target = null;
      }
    }
    if (!this.target) {
      this.target = this.acquire(this.ads);
      this.ignore = null;
      this.head = 0;
      this.breakOut = 0;
      this.lost = 0;
    }
    if (!this.target || !this.ads) return;
    // Locked on: vertical drag moves between torso and head, and the camera follows the target.
    this.head = Math.max(0, Math.min(1, this.head - look.y / headDrag));
    look.y = 0;
    const p = this.targetPoint(this.target);
    const o = this.origin;
    const flat = Math.hypot(p.x - o.x, p.z - o.z);
    const ease = 1 - Math.exp(-10 * dt);
    this.rig.yaw += angleTo(this.rig.yaw, Math.atan2(p.x - o.x, p.z - o.z)) * ease;
    this.rig.pitch += (Math.atan2(o.y - p.y, flat) + 0.06 - this.rig.pitch) * ease;
    this.rig.idle = 0;
  }

  // Where shots go without a target: whatever is under the crosshair.
  freeAim() {
    this.camera.getWorldDirection(forward);
    const { x, y, z } = this.camera.position;
    const o = this.origin;
    const reach = 120;
    const skip = Math.hypot(o.x - x, o.z - z); // Ignore what stands between the camera and the player.
    const hit = this.cast(x + forward.x * skip, y + forward.y * skip, z + forward.z * skip, forward.x * reach, forward.y * reach, forward.z * reach);
    return hit;
  }

  pose(engaged) {
    const { player } = this;
    const id = this.active;
    const w = this.spec(id);
    if (engaged && !player.vehicle) {
      const p = this.target ? this.targetPoint(this.target) : null;
      player.aimYaw = p ? Math.atan2(p.x - player.x, p.z - player.z) : this.rig.yaw;
    } else player.aimYaw = null;
    player.pose = engaged && w.kind === 'gun' ? 'gun' : null;
    if (!this.held.has(id) && id !== 'unarmed') this.held.set(id, this.makeHeld(id));
    for (const [key, model] of this.held) {
      const empty = this.spec(key).kind === 'throw' && !(this.owned.get(key).mag + this.owned.get(key).reserve);
      model.visible = key === id && !player.vehicle && !player.swimming && !empty;
    }
  }

  makeHeld(id) {
    const model = this.assets.getModel(`weapon_${id}`);
    model.position.set(0, -0.31, 0);
    model.rotation.x = Math.PI / 2;
    this.player.bones.forearm_R?.add(model);
    return model;
  }

  // --- Firing ----------------------------------------------------------------

  // In game time. trigger: fire button down.
  step(dt, trigger) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.bloom = Math.max(0, this.bloom - dt * 0.12);
    this.player.swing = Math.max(0, (this.player.swing ?? 0) - dt);
    if (this.reloading > 0) {
      if (this.reloadId !== this.active) this.reloading = 0;
      else if ((this.reloading -= dt) <= 0) this.finishReload();
    }
    this.player.reload = this.reloading > 0 && !this.player.vehicle ? 1 - this.reloading / this.spec(this.reloadId).reload : 0;
    this.stepThrown(dt);
    if (!trigger || this.cooldown > 0 || this.reloading > 0 || this.player.stun > 0 || this.player.swimming) return;
    const id = this.active;
    const w = this.spec(id);
    if (w.kind === 'melee') this.strike(w);
    else if (w.kind === 'throw') this.throwItem(id, w);
    else this.shoot(id, w);
  }

  shoot(id, w) {
    const ammo = this.owned.get(id);
    this.cooldown = w.rate;
    if (!ammo.mag) {
      if (ammo.reserve) this.reload();
      else {
        click();
        this.cooldown = 0.4;
      }
      return;
    }
    ammo.mag--;
    const { player, city } = this;
    const o = this.origin;
    const aim = this.target ? this.targetPoint(this.target) : this.freeAim();
    const yaw = Math.atan2(aim.x - o.x, aim.z - o.z);
    const reach = player.vehicle ? player.vehicle.spec.halfWidth + 0.35 : 0.75;
    const mx = o.x + Math.sin(yaw) * reach - (player.vehicle ? 0 : Math.cos(yaw) * 0.22);
    const mz = o.z + Math.cos(yaw) * reach + (player.vehicle ? 0 : Math.sin(yaw) * 0.22);
    const my = o.y - 0.04;
    const spread = (w.spread + this.bloom) * (this.ads ? 0.6 : 1) * (player.crouching ? 0.7 : 1) * (player.vehicle ? 1.7 : 1);
    const length = Math.hypot(aim.x - mx, aim.y - my, aim.z - mz) || 1;
    for (let k = 0; k < (w.pellets ?? 1); k++) {
      const jitter = () => (Math.random() + Math.random() - 1) * spread;
      const dx = ((aim.x - mx) / length + jitter()) * w.range;
      const dy = ((aim.y - my) / length + jitter()) * w.range;
      const dz = ((aim.z - mz) / length + jitter()) * w.range;
      const hit = this.cast(mx, my, mz, dx, dy, dz);
      this.tracers.add(mx, my, mz, hit.x, hit.y, hit.z);
      this.land(hit, w, dx / w.range, dz / w.range);
    }
    this.bloom = Math.min(0.05, this.bloom + w.kick * 0.12);
    this.rig.kick(w.kick);
    if (!player.vehicle) player.recoil = Math.min(1, player.recoil * 0.5 + 0.2 + w.kick * 3.4);
    gunshot(w.sound);
    const punch = 0.7 + w.kick * 4; // Bigger calibres flash and smoke more.
    const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
    const tip = player.vehicle ? 0 : TIP[id] ?? 0.2;
    city.particles.emit('muzzle', 1, mx + fx * tip, my, mz + fz * tip, player.vx, 0, player.vz, punch);
    city.particles.emit('gunsmoke', w.kick > 0.1 ? 4 : 1, mx + fx * tip, my, mz + fz * tip, fx * 1.6, 0.2, fz * 1.6, punch);
    if (id !== 'revolver') city.particles.emit('shell', 1, o.x + fx * 0.35, my, o.z + fz * 0.35, -fz * 1.7, 0, fx * 1.7, w.pellets ? 1.6 : 1);
    if (!ammo.mag) this.reload();
    this.alarm(o.x, o.z);
  }

  // Gunfire scares people and may be heard by police. At most twice a second.
  alarm(x, z) {
    if (this.world.time - (this.alarmAt ?? -1) < 0.5) return;
    this.alarmAt = this.world.time;
    this.city.scare(x, z, 32);
    this.events.crime('gunfire', x, z);
  }

  // First thing a shot meets: { kind, ref, x, y, z, head }.
  cast(ox, oy, oz, dx, dy, dz) {
    let t = this.colliders.raycast(ox, oy, oz, dx, dy, dz);
    let kind = t < 1 ? 'wall' : null;
    let ref = null;
    let head = false;
    for (const v of this.vehicles.vehicles) {
      if (!v.active || v === this.player.vehicle) continue;
      const at = segmentVsBox(ox, oy, oz, dx, dy, dz, v.physics.box);
      if (at < t) { t = at; kind = 'vehicle'; ref = v; }
    }
    for (const c of this.events.choppers()) {
      const at = this.sphere(ox, oy, oz, dx, dy, dz, c.x, c.y + 1.2, c.z, 2.2);
      if (at < t) { t = at; kind = 'chopper'; ref = c; }
    }
    const flat = dx * dx + dz * dz || 1e-6;
    for (const p of this.people.people) {
      if (p.dead || p.state === 'down' || p.role === 'ally') continue;
      const at = ((p.x - ox) * dx + (p.z - oz) * dz) / flat;
      if (at <= 0 || at >= t) continue;
      const miss = Math.hypot(ox + dx * at - p.x, oz + dz * at - p.z);
      const h = oy + dy * at - p.y;
      if (miss > BODY_RADIUS || h < 0 || h > 1.95) continue;
      t = at;
      kind = 'person';
      ref = p;
      head = h > 1.44 && miss < HEAD_RADIUS;
    }
    if (dy < 0) { // Ground, sampled along the way.
      const steps = Math.ceil((Math.sqrt(flat) * t) / 2.5);
      for (let k = 1; k <= steps; k++) {
        const at = (k / steps) * t;
        const y = oy + dy * at;
        if (y > this.world.getGroundHeightAt(ox + dx * at, oz + dz * at, y + 0.4)) continue;
        t = at;
        kind = 'ground';
        ref = null;
        break;
      }
    }
    return { kind, ref, head, x: ox + dx * t, y: oy + dy * t, z: oz + dz * t };
  }

  sphere(ox, oy, oz, dx, dy, dz, x, y, z, r) {
    const l2 = dx * dx + dy * dy + dz * dz;
    const t = ((x - ox) * dx + (y - oy) * dy + (z - oz) * dz) / l2;
    if (t <= 0 || t >= 1) return 1;
    return Math.hypot(ox + dx * t - x, oy + dy * t - y, oz + dz * t - z) < r ? t : 1;
  }

  land(hit, w, dx, dz) {
    const { particles } = this.city;
    if (hit.kind === 'person') {
      this.hitPerson(hit.ref, w.damage * (hit.head ? this.data.critical : 1), dx, dz, w.push, hit.head);
      particles.emit('wound', 4, hit.x, hit.y, hit.z);
    } else if (hit.kind === 'vehicle') {
      particles.emit('spark', 6, hit.x, hit.y, hit.z, -dx * 3, 0, -dz * 3);
      this.hitVehicle(hit.ref, w.damage);
    } else if (hit.kind === 'chopper') {
      particles.emit('spark', 7, hit.x, hit.y, hit.z, -dx * 3, 0, -dz * 3);
      hit.ref.hurt(w.damage);
      hitMark(false);
      this.events.focus('hit');
    } else if (hit.kind) this.scar(hit, dx, dz);
  }

  // A miss still shows what it struck: water, sand, or stone and steel.
  scar({ kind, x, y, z }, dx, dz) {
    const { particles } = this.city;
    const { world } = this;
    if (kind === 'ground' && y < world.waterLevel) {
      const t = (world.waterLevel - y) * 0.4;
      particles.emit('splash', 1, x - dx * t, world.waterLevel + 0.15, z - dz * t);
      particles.emit('spray', 4, x - dx * t, world.waterLevel + 0.1, z - dz * t, 0, 1.5, 0, 0.7);
      return;
    }
    const [bx, bz] = kind === 'wall' ? [x - dx * 0.06, z - dz * 0.06] : [x, z];
    const surface = kind === 'ground' ? world.getSurfaceTypeAt(x, z, y + 0.4) : 'asphalt';
    if (surface !== 'asphalt') {
      particles.emit(surface === 'sand' ? 'sand' : 'dirt', 2, bx, y + 0.05, bz, 0, 0.6, 0, 0.45);
      particles.emit('clod', 2, bx, y + 0.05, bz);
      return;
    }
    particles.emit('dust', 2, bx, y, bz, -dx * 1.2, 0.2, -dz * 1.2);
    particles.emit('chip', 4, bx, y, bz, -dx * 2, 0.4, -dz * 2);
    particles.emit('spark', 2, bx, y, bz, -dx * 3, 0, -dz * 3, 0.8);
  }

  hitPerson(o, damage, dx, dz, push, critical = false) {
    const officer = o.role !== 'civ';
    const rival = o.role === 'gang'; // Nobody calls the police over these.
    const killed = this.people.hurt(o, damage, dx, dz, push);
    hitMark(critical);
    this.hitAt = performance.now();
    this.events.focus(killed ? 'kill' : 'hit');
    if (!rival) this.events.crime(officer ? (killed ? 'copKilled' : 'copHurt') : (killed ? 'murder' : 'assault'), o.x, o.z);
    if (killed && this.target?.ref === o) this.target = null;
  }

  hitVehicle(v, damage) {
    v.byPlayer = true;
    v.physics.asleep = false;
    this.city.damage.hurt(v, damage * this.data.vehicleDamage);
    if (v.driver?.gang) this.events.focus('hit');
    if (v.driver?.police) {
      this.events.focus('hit');
      this.events.crime('copHurt', v.physics.x, v.physics.z);
    }
  }

  // --- Melee -----------------------------------------------------------------

  strike(w) {
    const { player } = this;
    this.cooldown = w.rate;
    player.swing = 0.28;
    const t = this.target?.kind === 'person' ? this.target.ref : this.acquire(true)?.ref;
    const d = t ? Math.hypot(t.x - player.x, t.z - player.z) : Infinity;
    if (!t || d > w.range + 1.6) return;
    const dx = (t.x - player.x) / (d || 1);
    const dz = (t.z - player.z) / (d || 1);
    player.yaw = Math.atan2(dx, dz);
    if (d > w.range) { // Lunge the last step.
      player.vx += dx * 6;
      player.vz += dz * 6;
      return;
    }
    thud(0.5);
    this.rig.kick(0.05);
    this.hitPerson(t, w.damage, dx, dz, w.push);
  }

  // --- Thrown explosives -----------------------------------------------------

  throwItem(id, w) {
    const ammo = this.owned.get(id);
    this.cooldown = w.rate;
    if (this.player.vehicle || !ammo.mag) return;
    if (ammo.reserve) ammo.reserve--;
    else ammo.mag--;
    const o = this.origin;
    const aim = this.target ? this.targetPoint(this.target, false) : this.freeAim();
    const yaw = Math.atan2(aim.x - o.x, aim.z - o.z);
    const d = Math.min(w.range, Math.max(3, Math.hypot(aim.x - o.x, aim.z - o.z)));
    const time = Math.max(0.35, d / 15);
    const landing = this.world.getGroundHeightAt(o.x + Math.sin(yaw) * d, o.z + Math.cos(yaw) * d, o.y);
    const item = this.idleThrown.get(id)?.pop() ?? { id, model: this.assets.getModel(`weapon_${id}`) };
    Object.assign(item, {
      x: o.x, y: o.y + 0.2, z: o.z, vx: (Math.sin(yaw) * d) / time, vz: (Math.cos(yaw) * d) / time,
      vy: 0.5 * GRAVITY * time + (landing - o.y - 0.2) / time,
      fuse: w.fuse ?? Infinity, sticky: Boolean(w.sticky), stuck: false, host: null, blast: w.blast,
    });
    this.player.swing = 0.3;
    this.scene.add(item.model);
    this.thrown.push(item);
    this.alarm(o.x, o.z);
  }

  stepThrown(dt) {
    for (let i = this.thrown.length - 1; i >= 0; i--) {
      const g = this.thrown[i];
      g.fuse -= dt;
      if (g.fuse <= 0) {
        this.explode(i);
        continue;
      }
      if (g.host) this.ride(g);
      else if (!g.stuck) this.fly(g, dt);
      g.model.position.set(g.x, g.y, g.z);
    }
  }

  fly(g, dt) {
    g.vy -= GRAVITY * dt;
    const step = [g.vx * dt, g.vy * dt, g.vz * dt];
    if (this.colliders.raycast(g.x, g.y, g.z, ...step) < 1) {
      g.vx *= -0.3;
      g.vz *= -0.3;
      g.stuck = g.sticky;
      if (g.stuck) return;
    }
    const v = g.sticky && this.vehicles.vehicles.find((c) => c.active && c !== this.player.vehicle
      && segmentVsBox(g.x, g.y, g.z, ...step, c.physics.box) < 1);
    if (v) {
      const { x, y, z, box } = v.physics;
      const dx = g.x - x;
      const dz = g.z - z;
      Object.assign(g, { stuck: true, host: v, lx: dx * box.c - dz * box.s, ly: g.y - y, lz: dx * box.s + dz * box.c });
      return;
    }
    g.x += g.vx * dt;
    g.y += g.vy * dt;
    g.z += g.vz * dt;
    g.model.rotation.x += dt * 9;
    const ground = this.world.getGroundHeightAt(g.x, g.z, g.y + 0.4) + 0.08;
    if (g.y > ground) return;
    g.y = ground;
    if (g.sticky) {
      g.stuck = true;
      g.model.rotation.set(0, 0, 0);
      return;
    }
    g.vy = Math.abs(g.vy) > 2 ? -g.vy * 0.3 : 0;
    g.vx *= 0.3;
    g.vz *= 0.3;
  }

  // Charges stuck to a car move with it.
  ride(g) {
    const { x, y, z, box } = g.host.physics;
    if (!g.host.active) {
      g.host = null;
      return;
    }
    g.x = x + g.lx * box.c + g.lz * box.s;
    g.y = y + g.ly;
    g.z = z - g.lx * box.s + g.lz * box.c;
  }

  explode(i) {
    const [g] = this.thrown.splice(i, 1);
    this.scene.remove(g.model);
    if (!this.idleThrown.has(g.id)) this.idleThrown.set(g.id, []);
    this.idleThrown.get(g.id).push(g);
    this.city.blast(g.x, g.y, g.z, g.blast, true);
  }

  get armed() { return this.thrown.some((t) => t.sticky); }

  detonate() {
    for (let i = this.thrown.length - 1; i >= 0; i--) if (this.thrown[i].sticky) this.explode(i);
  }

  clearThrown() {
    for (const g of this.thrown) this.scene.remove(g.model);
    this.thrown.length = 0;
  }

  render(dt) {
    this.tracers.update(dt);
  }
}
