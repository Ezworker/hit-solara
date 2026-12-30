// Taking an occupied car: the door flies open, the driver is hauled onto the road, and some fight back.
import { shout, thud } from '../core/Sfx.js';

const YANK = 0.26;
const LENGTH = 0.65;
const RAGE = 15; // Seconds an angry driver keeps trying.

export class CarJack {
  // events: { enter(vehicle), pullOut(), hurtPlayer(amount), bark(tag), crime(type, x, z) }
  constructor({ scene, assets, city, player, rig, events }) {
    Object.assign(this, { city, player, rig, events });
    this.door = assets.getModel('car_door');
    this.door.rotation.order = 'YXZ';
    this.door.visible = false;
    scene.add(this.door);
    this.vehicle = null;
    city.pedestrians.onAngry = (o) => this.enrage(o);
  }

  get active() { return this.vehicle !== null; }

  start(vehicle) {
    const { player } = this;
    const { physics: p } = vehicle;
    this.city.traffic.detach(vehicle);
    Object.assign(p, { vx: 0, vz: 0, yawRate: 0 });
    this.vehicle = vehicle;
    this.time = 0;
    this.pulled = false;
    this.side = (player.x - p.x) * p.box.c - (player.z - p.z) * p.box.s >= 0 ? 1 : -1;
    player.frozen = true;
    // Step up to the door, facing in.
    const lx = this.side * (p.spec.halfWidth + 0.55);
    player.x = p.x + lx * p.box.c - 0.1 * p.box.s;
    player.z = p.z - lx * p.box.s - 0.1 * p.box.c;
    player.yaw = Math.atan2(p.x - player.x, p.z - player.z);
    player.vx = player.vz = 0;
    this.door.visible = true;
    thud(0.35);
  }

  step(dt) {
    const { vehicle, player } = this;
    if (!vehicle) return;
    this.time += dt;
    player.swing = this.time < YANK + 0.15 ? 0.2 : 0;
    if (!this.pulled && this.time >= YANK) {
      this.pulled = true;
      const driver = this.city.pedestrians.eject(vehicle, player.x, player.z, true);
      shout(1, 120 + Math.random() * 100);
      thud(0.5);
      this.rig.kick(0.16);
      this.rig.addShake(0.35);
      this.events.bark(driver?.angry ? 'jack_angry' : 'jack_panic');
      this.events.crime('carjack', player.x, player.z);
    }
    if (this.time < LENGTH && !vehicle.physics.dead) return;
    this.cancel();
    if (!vehicle.physics.dead && !player.stun) this.events.enter(vehicle);
  }

  cancel() {
    this.vehicle = null;
    this.player.frozen = false;
    this.door.visible = false;
  }

  render() {
    if (!this.vehicle) return;
    const { physics: p } = this.vehicle;
    const lx = this.side * p.spec.halfWidth * 0.98;
    this.door.position.set(p.x + lx * p.box.c + 0.6 * p.box.s, p.y + 0.42, p.z - lx * p.box.s + 0.6 * p.box.c);
    const open = Math.min(1, this.time / 0.14) * Math.min(1, Math.max(0, (LENGTH - this.time) / 0.12));
    this.door.rotation.y = p.yaw - this.side * 1.25 * open;
  }

  // Chases the player down: punches on foot, or drags them back out of a car that has not moved off.
  enrage(o) {
    Object.assign(o, { rage: RAGE, grab: 0, punch: 0, jab: 0.5 });
    o.brain = (person, dt) => this.attack(person, dt);
  }

  attack(o, dt) {
    const { player } = this;
    const people = this.city.pedestrians;
    const body = player.vehicle?.physics ?? player;
    const d = Math.hypot(body.x - o.x, body.z - o.z);
    o.rage -= dt;
    o.punch = Math.max(0, o.punch - dt);
    if (o.rage <= 0 || d > 40) {
      o.brain = null;
      o.angry = false;
      people.flee(o, body.x, body.z, 3);
      return;
    }
    const reach = player.vehicle ? body.spec.halfWidth + 1.3 : 1.25;
    if (d > reach) {
      o.grab = Math.max(0, o.grab - dt);
      people.moveTo(o, body.x, body.z, 6, dt);
      // Running up against the side of the car still counts as reaching it.
      if (!player.vehicle || d > body.spec.halfLength + 0.9) return;
    } else people.advance(o, Math.atan2(body.x - o.x, body.z - o.z), 0, 12, dt);
    if (player.vehicle) {
      if (Math.abs(body.speed) > 2.5) return;
      o.punch = 0.1;
      o.grab += dt;
      if (o.grab < 1.1) return;
      o.grab = 0;
      thud(0.5);
      this.events.pullOut();
      return;
    }
    o.jab -= dt;
    if (o.jab > 0 || player.stun > 0) return;
    o.jab = 0.85;
    o.punch = 0.22;
    thud(0.45);
    this.events.hurtPlayer(6);
  }
}
