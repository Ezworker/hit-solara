// Convenience store robberies: aim at the clerk until the till is empty, grab the cash, and run.
import { chime, shout } from '../core/Sfx.js';
import { quarterTurn } from '../world/Landmarks.js';

const APRON = { shirts: ['#3d7a4e'], pants: ['#37414d'], bareArms: true };
const CLERK_AT = [2.9, -2.75]; // Behind the counter, in the store's own frame.
const TILL_AT = [2.2, -0.3];
const PICKUP = 1.5;
const EXPIRE = 60;

export class StickUps {
  // events: { progress(text, share), cash(amount), alarm(points, x, z), robbed(), say(text) }
  constructor({ scene, assets, world, city, player, combat, config, events }) {
    Object.assign(this, { scene, assets, world, city, player, combat, config, events });
    this.stores = world.data.zones.filter((z) => z.kind === 'store').map((zone) => {
      const place = ([dx, dz]) => {
        const [ox, oz] = quarterTurn(dx, dz, zone.turn);
        return { x: zone.x + ox, z: zone.z + oz };
      };
      return { zone, clerkAt: place(CLERK_AT), tillAt: place(TILL_AT), yaw: (zone.turn * Math.PI) / 2, clerk: null, progress: 0, total: 0, openAt: 0, hireAt: 0 };
    });
    this.closed = () => null; // (zone) => why the story does not allow this yet, or null.
    this.bundles = [];
    this.idle = [];
    this.alarms = [];
  }

  step(dt) {
    const now = this.world.time;
    let showing = null;
    for (const store of this.stores) {
      const d = Math.hypot(this.player.x - store.zone.x, this.player.z - store.zone.z);
      this.staff(store, d, now);
      if (d > 30 || !store.clerk) {
        if (store.progress > 0) this.abandon(store);
        continue;
      }
      this.hold(store, d, dt, now);
      if (store.progress > 0) showing = store;
    }
    if (showing) {
      const share = showing.progress;
      this.events.progress(`ROBBERY IN PROGRESS ${Math.round(share * 100)}%  +$${Math.round((showing.total * share) / 10) * 10}`, share);
    } else this.events.progress(null, 0);

    for (let i = this.alarms.length - 1; i >= 0; i--) {
      const a = this.alarms[i];
      a.left -= dt;
      if (a.left > 0) continue;
      this.alarms.splice(i, 1);
      this.events.alarm(a.points, a.x, a.z);
    }
    this.collect(dt);
  }

  // Keeps a clerk behind the counter while the player is around.
  staff(store, d, now) {
    const { clerk } = store;
    if (clerk && (clerk.dead || clerk.gone)) {
      if (clerk.dead) {
        store.hireAt = now + this.config.restock;
        store.openAt = Math.max(store.openAt, store.hireAt);
      }
      store.clerk = null;
    }
    if (store.clerk || d > 75 || now < store.hireAt) return;
    const { x, z } = store.clerkAt;
    this.city.pedestrians.makeRoom();
    store.clerk = this.city.pedestrians.create(x, this.world.getGroundHeightAt(x, z), z, store.yaw, {
      outfit: APRON, state: 'walk', easyAim: true, brain: (o, dt) => this.city.pedestrians.advance(o, store.yaw, 0, 6, dt),
    });
  }

  threatened(store, d) {
    const { player, combat } = this;
    return !player.vehicle && d < this.config.range && combat.ads && combat.spec(combat.active).kind === 'gun' && combat.target?.ref === store.clerk;
  }

  hold(store, d, dt, now) {
    const { clerk } = store;
    const aimed = this.threatened(store, d);
    const closed = aimed && this.closed(store.zone);
    if (closed) {
      if (now - (store.toldAt ?? -99) > 6) this.events.say(closed);
      store.toldAt = now;
      return;
    }
    clerk.handsUp = clerk.state !== 'down' && (aimed || (now < store.openAt && d < 14));
    if (now < store.openAt) {
      if (aimed && !store.told) {
        store.told = true;
        this.events.say('The till is empty. Come back later');
      }
      return;
    }
    store.told = false;
    if (!aimed) {
      store.progress = Math.max(0, store.progress - dt * 0.12);
      if (store.progress > 0 && d > 13) this.abandon(store);
      return;
    }
    if (!store.progress) {
      const [min, max] = this.config.cash;
      store.total = Math.round((min + Math.random() * (max - min)) / 10) * 10;
      shout(d, 210);
    }
    store.progress += dt / this.config.time;
    if (store.progress >= 1) this.payOut(store, now);
  }

  payOut(store, now) {
    store.progress = 0;
    store.openAt = now + this.config.restock;
    const { bundles, points, alarm } = this.config;
    for (let k = 0; k < bundles; k++) {
      const amount = k ? Math.floor(store.total / bundles) : store.total - Math.floor(store.total / bundles) * (bundles - 1);
      this.drop(store.tillAt.x + (k - 1.5) * 0.55, store.tillAt.z + (Math.random() - 0.5) * 0.7, amount);
    }
    this.alarms.push({ left: alarm, points: points[Math.floor(Math.random() * points.length)], x: store.zone.x, z: store.zone.z });
    this.events.robbed(alarm);
  }

  // Walking out halfway still gets the clerk on the phone.
  abandon(store) {
    if (store.progress > 0.25) {
      store.openAt = this.world.time + 20;
      this.alarms.push({ left: this.config.alarm, points: this.config.points[0], x: store.zone.x, z: store.zone.z });
    }
    store.progress = 0;
  }

  // --- Cash on the floor -----------------------------------------------------

  drop(x, z, amount) {
    const model = this.idle.pop() ?? this.assets.getModel('cash');
    this.scene.add(model);
    this.bundles.push({ model, x, z, y: this.world.getGroundHeightAt(x, z), amount, age: 0 });
  }

  collect(dt) {
    for (let i = this.bundles.length - 1; i >= 0; i--) {
      const b = this.bundles[i];
      b.age += dt;
      b.model.position.set(b.x, b.y + 0.12 + Math.max(0, 0.9 - b.age * 3) + Math.sin(b.age * 3) * 0.04, b.z);
      b.model.rotation.y = b.age * 1.6;
      const taken = b.age > 0.4 && !this.player.vehicle && Math.hypot(this.player.x - b.x, this.player.z - b.z) < PICKUP;
      if (!taken && b.age < EXPIRE) continue;
      this.bundles.splice(i, 1);
      this.scene.remove(b.model);
      this.idle.push(b.model);
      if (!taken) continue;
      chime();
      this.events.cash(b.amount);
    }
  }

  // After a teleport or a character switch.
  reset() {
    this.alarms.length = 0;
    for (const s of this.stores) {
      s.clerk = null;
      s.progress = 0;
    }
  }
}
