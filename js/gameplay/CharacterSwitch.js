// Mathew, Ellie and Ray: who is active, where the others were left, and the sky-zoom between them.
import { whoosh } from '../core/Sfx.js';

const HEIGHTS = [24, 74, 180];
const MOVE = 0.24; // Seconds per zoom step.
const HOLD = 0.17;
const PAN_SPEED = 620; // Metres per second at the top.
const NORTH = Math.PI;
const smooth = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;
const turn = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

export class CharacterSwitch {
  // events: { depart(), arrive(member), finished(member), blocked(text) }
  constructor({ player, action, bubble, rig, camera, data, events }) {
    Object.assign(this, { player, action, bubble, rig, camera, data, events });
    const { health, focus } = action.state.config;
    this.members = Object.fromEntries(data.order.map((id) => [id, { id, ...data.members[id], health, focus, y: undefined }]));
    this.active = data.start;
    this.flight = null;
    this.lock = null; // Missions: (id) => why that character is not available, or null.
    this.forced = false; // Missions: allowed even while the police are watching.
  }

  get member() { return this.members[this.active]; }

  // Copies the live player back into the active member.
  store() {
    const { member, player, action: { state } } = this;
    const b = player.vehicle?.physics ?? player;
    Object.assign(member, { x: b.x, y: b.y, z: b.z, yaw: b.yaw, health: state.health, armor: state.armor, focus: state.focus });
  }

  // Makes a member the one on screen, with their own body, condition and perks.
  become(id) {
    this.active = id;
    const m = this.member;
    const { player, action } = this;
    player.setCharacter(m.model, m.sprint ?? 1);
    action.combat.rearm();
    Object.assign(action.state, { health: m.health, armor: Math.min(m.armor, m.maxArmor), maxArmor: m.maxArmor, focus: m.focus });
    action.witnesses.slowness = m.witness ?? 1;
    player.crouching = false;
    player.place(m.x, m.z, m.yaw, this.groundFor(m));
  }

  // y keeps someone left under an overpass from landing on top of it.
  groundFor({ x, z, y }) {
    const { world } = this.player;
    return Math.max(world.getGroundHeightAt(x, z, y === undefined ? 1 : y + 0.5), world.waterLevel - 1.35);
  }

  // Why a switch is not possible right now, or null.
  obstacle(id) {
    const { action, player } = this;
    if (this.flight || id === this.active) return '';
    const locked = this.lock?.(id);
    if (locked) return locked;
    if (action.wanted.state === 'pursuit' && !this.forced) return 'Cannot switch while the police can see you';
    if (action.ending || action.jack.active || player.stun > 0) return 'Cannot switch right now';
    return null;
  }

  // Returns true if the flight started.
  begin(id) {
    const why = this.obstacle(id);
    if (why !== null) {
      if (why) this.events.blocked(why);
      return false;
    }
    this.events.depart(id);
    this.store();
    const from = this.member;
    const to = this.members[id];
    const distance = Math.hypot(to.x - from.x, to.z - from.z);
    this.flight = {
      id, time: 0, step: -1, landed: false, swapped: false, from: { x: from.x, z: from.z, y: from.y, yaw: this.rig.yaw }, to: { x: to.x, z: to.z },
      pan: Math.max(0.7, Math.min(1.9, distance / PAN_SPEED + 0.35)), x: from.x, z: from.z,
    };
    this.streaming = this.bubble.active;
    this.bubble.active = -this.bubble.hysteresis; // Outlines only while crossing the island.
    this.action.paused.add('switch');
    return true;
  }

  // In real time. Returns { x, z } to stream the world around while flying, or null.
  update(dt) {
    const f = this.flight;
    if (!f) return null;
    f.time += dt;
    const step = MOVE + HOLD;
    const climb = step * HEIGHTS.length;
    const base = f.time < climb ? f.from : this.member;
    const ground = base.y ?? 0;
    if (f.time < climb) this.zoom(f, f.time, step, [ground + 4, ...HEIGHTS.map((h) => ground + h)], f.from.x, f.from.z, f.from.yaw, NORTH);
    else if (f.time < climb + f.pan) this.cross(f, (f.time - climb) / f.pan);
    else {
      if (!f.landed) this.land(f);
      const t = f.time - climb - f.pan;
      const { x, z, yaw } = this.player;
      const down = [...HEIGHTS].reverse().map((h) => this.player.y + h);
      this.zoom(f, t, step, [...down, this.player.y + 5], x, z, NORTH, yaw);
      if (t >= climb) this.finish();
    }
    return f;
  }

  // One of three quick zooms, each followed by a short hold.
  zoom(f, time, step, heights, x, z, yawFrom, yawTo) {
    const k = Math.min(HEIGHTS.length - 1, Math.floor(time / step));
    const inside = Math.min(1, (time - k * step) / MOVE);
    const phase = k + (f.landed ? 10 : 0);
    if (phase !== f.step) {
      f.step = phase;
      whoosh();
    }
    const t = 1 - (1 - inside) ** 3;
    this.look(x, mix(heights[k], heights[k + 1], t), z, turn(yawFrom, yawTo, (k + t) / HEIGHTS.length));
  }

  cross(f, t) {
    if (!f.swapped) {
      f.swapped = true;
      this.become(f.id);
    }
    const e = smooth(Math.min(1, t));
    f.x = mix(f.from.x, f.to.x, e);
    f.z = mix(f.from.z, f.to.z, e);
    this.look(f.x, mix(f.from.y, this.player.y, e) + HEIGHTS[2], f.z, NORTH);
  }

  // Full detail loads during the hold at the top, before the camera drops.
  land(f) {
    f.landed = true;
    f.x = this.player.x;
    f.z = this.player.z;
    this.bubble.active = this.streaming;
    this.events.arrive(this.member);
  }

  finish() {
    this.flight = null;
    this.action.paused.delete('switch');
    this.rig.snap(this.player.yaw);
    this.events.finished(this.member);
  }

  // Straight down, with the top of the screen toward yaw.
  look(x, y, z, yaw) {
    const { camera } = this;
    camera.position.set(x, y, z);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(-Math.PI / 2, yaw + Math.PI, 0);
  }

  // --- Saving ----------------------------------------------------------------

  snapshot() {
    if (!this.flight) this.store();
    const members = {};
    for (const [id, { x, y, z, yaw, health, armor, focus }] of Object.entries(this.members)) members[id] = { x, y, z, yaw, health, armor, focus };
    return { active: this.active, members };
  }
}
