// Shops, garages and safehouses: which marker the player is standing in, what it sells, and what a
// purchase does.
import { chime } from '../core/Sfx.js';

const ORBIT = { radius: 6.6, height: 2, sway: 0.72, speed: 0.45, shift: 0.3 }; // shift: part of the screen the panel covers.
const LEVELS = 3;

export class EconomySystem {
  // actions: { save(), openCrew(), flash(text) }. panel: ShopPanel.
  constructor({ world, player, vehicles, action, rig, panel, prices, weapons, actions }) {
    Object.assign(this, { world, player, vehicles, action, rig, panel, prices, weapons, actions });
    vehicles.tuning = prices.garage;
    this.zones = world.data.zones.filter((z) => z.r);
    this.open = null; // The zone whose panel is showing.
    this.left = null; // A zone just closed. It stays quiet until the player walks out.
    this.time = 0;
    this.closed = () => null; // (zone) => why the story keeps it shut, or null.
    this.fullService = false; // The Riverbend hideout is set up.
    this.gate = null; // Missions: (zone) => true for the shops that stay open.
    this.favor = false; // Missions: Big Lou works for free and asks no questions.
    this.onRespray = null;
  }

  get state() { return this.action.state; }

  // --- Markers ---------------------------------------------------------------

  step() {
    if (this.open || this.action.ending) return;
    const b = this.player.vehicle?.physics ?? this.player;
    if (this.left && Math.hypot(this.left.x - b.x, this.left.z - b.z) > this.left.r + 1.4) this.left = null;
    const zone = this.zones.find((z) => Math.hypot(z.x - b.x, z.z - b.z) < z.r && Math.abs(this.world.getGroundHeightAt(z.x, z.z) - b.y) < 2);
    if (!zone || zone === this.left || (this.gate && !this.gate(zone))) return;
    const refusal = this.refusal(zone);
    if (refusal === null) return;
    if (refusal) {
      this.left = zone;
      this.actions.flash(refusal);
      return;
    }
    this.enter(zone);
  }

  // '' to let the player in, a message to turn them away, or null to say nothing yet.
  refusal(zone) {
    const { vehicle } = this.player;
    const closed = this.closed(zone);
    if (closed) return `${zone.name}: ${closed}`;
    if (zone.kind === 'garage') {
      if (!vehicle) return 'Bring a car into the bay';
      if (vehicle.isBoat || Math.abs(vehicle.physics.speed) > 5) return null;
      if (vehicle.spec.police) return 'No police cars in here';
      if (vehicle.burn >= 0) return null;
      return '';
    }
    if (vehicle || this.player.stun > 0 || this.player.frozen) return null;
    return this.action.wanted.state === 'pursuit' ? `${zone.name}: lose the police first` : '';
  }

  enter(zone) {
    this.open = zone;
    this.unseen = !this.action.police.seen;
    this.action.paused.add('shop');
    this.time = 0;
    if (zone.kind === 'garage') Object.assign(this.player.vehicle.physics, { vx: 0, vz: 0, yawRate: 0 });
    this.refresh();
  }

  close() {
    if (!this.open) return;
    if (this.open.kind === 'garage') {
      this.rig.camera.clearViewOffset();
      if (this.player.vehicle) this.rig.snap(this.open.face);
    }
    this.left = this.open;
    this.open = null;
    this.panel.hide();
    this.action.paused.delete('shop');
  }

  refresh() {
    const rows = { garage: () => this.garageRows(), guns: () => this.gunRows(), safehouse: () => this.safehouseRows() }[this.open.kind]();
    this.panel.show({
      title: this.open.name, cash: this.state.cash, rows, onBuy: (row, choice) => this.buy(row, choice), onClose: () => this.close(),
    });
  }

  buy(row, choice) {
    if (!this.state.pay(row.price ?? 0)) {
      this.panel.note('Not enough cash');
      return;
    }
    if (row.price) chime();
    const message = row.apply(choice);
    if (!this.open) return; // The purchase closed the panel.
    if (row.price) this.actions.save();
    this.refresh();
    if (message) this.panel.note(message);
  }

  // --- Garage ----------------------------------------------------------------

  // Up to five stars wash off if nobody saw the car drive in. Six only once the police are searching.
  heatOutcome() {
    const { wanted } = this.action;
    if (!wanted.stars) return { clears: false, text: 'New color, fresh start.' };
    if (this.favor) return { clears: true, text: 'Lou drops the shutter behind you. New color, no more police.' };
    if (!this.unseen) return { clears: false, text: 'Police saw you drive in, so your stars stay.' };
    if (wanted.stars > this.prices.garage.maxStars && wanted.state !== 'search') return { clears: false, text: 'Six stars: get out of sight first.' };
    return { clears: true, text: `Clears your ${wanted.stars} wanted star${wanted.stars > 1 ? 's' : ''}.` };
  }

  garageRows() {
    const { vehicle } = this.player;
    const { armor, engine, paints } = this.prices.garage;
    const { repair, respray } = this.favor ? { repair: 0, respray: 0 } : this.prices.garage;
    const worn = vehicle.health < 99.5 || vehicle.tier > 1 || vehicle.physics.flat;
    const heat = this.heatOutcome();
    const upgrade = (id, icon, name, prices, text, set) => {
      const level = vehicle.mods[id];
      const done = level >= LEVELS;
      return {
        id, icon, label: done ? `${name} Lv ${LEVELS}` : `${name} Lv ${level + 1}`, price: done ? undefined : prices[level],
        tag: done ? 'MAX' : level ? `LV ${level} FITTED` : '', disabled: done, text, verb: 'FIT',
        apply: () => {
          set(level + 1);
          return `${name} level ${level + 1} fitted`;
        },
      };
    };
    return [
      {
        id: 'repair', icon: 'wrenchTool', label: 'Repair Vehicle', price: worn ? repair : undefined, disabled: !worn, tag: worn ? `${Math.round(vehicle.health)}% HEALTH` : 'NO DAMAGE',
        text: 'Restores full health, bodywork and tires.', verb: 'REPAIR',
        apply: () => {
          this.vehicles.repair(vehicle);
          return 'Good as new';
        },
      },
      {
        id: 'respray', icon: 'spray', label: 'Respray: Clear Heat', price: respray, tag: heat.clears ? 'WIPES STARS' : '', text: heat.text, verb: 'RESPRAY',
        swatches: paints, selected: paints.findIndex((p) => vehicle.key.endsWith(p.color)),
        apply: (choice) => {
          this.vehicles.repaint(vehicle, paints[choice].color);
          this.onRespray?.();
          if (!heat.clears) return `${paints[choice].name} it is`;
          this.action.wanted.clear();
          return 'Fresh paint. The police have nothing';
        },
      },
      upgrade('armor', 'shield', 'Vehicle Armor', armor.prices, 'Takes less damage from crashes, bullets and blasts.', (n) => this.vehicles.setMods(vehicle, n, vehicle.mods.engine)),
      upgrade('engine', 'engine', 'Engine Tuning', engine.prices, 'More acceleration and a higher top speed.', (n) => this.vehicles.setMods(vehicle, vehicle.mods.armor, n)),
    ];
  }

  // --- Gun shop --------------------------------------------------------------

  gunRows() {
    const { combat } = this.action;
    const { state } = this;
    const guns = Object.entries(this.weapons.weapons).filter(([, w]) => w.price);
    const best = (key) => Math.max(...guns.map(([, w]) => w[key] ?? 0));
    const rows = guns.map(([id, w]) => {
      const owned = combat.owned.has(id);
      const damage = (w.damage ?? w.blast?.hurt ?? 0) * (w.pellets ?? 1);
      return {
        id, icon: id, label: w.name, price: owned ? undefined : w.price, tag: owned ? 'OWNED' : '', disabled: owned, verb: 'BUY',
        text: w.kind === 'melee' ? 'Never needs reloading.' : w.kind === 'throw' ? `Carry up to ${w.max}.` : `${w.mag} rounds, ${w.driveBy ? 'works from a car' : 'two hands needed'}.`,
        stats: { Damage: Math.min(1, damage / 170), Range: w.range / best('range'), 'Fire rate': Math.min(1, 0.12 / w.rate), Capacity: (w.mag ?? 0) / best('mag') },
        apply: () => {
          combat.give(id);
          combat.select(id);
          return `${w.name} added to the weapon wheel`;
        },
      };
    });
    const { ammo, armor } = this.prices.guns;
    const full = [...combat.owned].every(([id, a]) => a.reserve >= (combat.spec(id).max ?? 0));
    return [
      {
        id: 'ammo', icon: 'ammo', label: 'Ammo Refill', price: full ? undefined : ammo, tag: full ? 'FULL' : '', disabled: full, verb: 'REFILL', text: 'Fills every weapon you own.',
        apply: () => {
          combat.refill();
          return 'All weapons loaded';
        },
      },
      {
        id: 'vest', icon: 'shield', label: 'Body Armor', price: state.armor >= state.maxArmor ? undefined : armor, tag: state.armor >= state.maxArmor ? 'FULL' : `${Math.round(state.armor)}/${state.maxArmor}`,
        disabled: state.armor >= state.maxArmor, verb: 'BUY', text: `Full protection: ${state.maxArmor} armor.`,
        apply: () => {
          state.armor = state.maxArmor;
          return 'Vest on';
        },
      },
      ...rows,
    ];
  }

  // --- Safehouse -------------------------------------------------------------

  safehouseRows() {
    const { wanted, combat } = this.action;
    const hideout = this.open.id === 'riverbend_barn';
    const rows = [
      { id: 'save', icon: 'save', label: 'Save Game', text: 'Keeps cash, weapons, cars and where everyone is.', verb: 'SAVE', apply: () => (this.actions.save() ? 'Game saved' : 'This browser is blocking saves') },
      {
        id: 'rest', icon: 'bed', label: 'Rest', verb: 'REST',
        text: !wanted.stars ? 'Restores full health.' : this.unseen ? 'Restores full health and lets the heat die down.' : 'Restores full health. Police saw you come in, so your stars stay.',
        apply: () => {
          this.state.health = this.state.config.max;
          if (wanted.stars && this.unseen) wanted.clear();
          return 'Rested';
        },
      },
      {
        id: 'switch', icon: 'crew', label: 'Switch Character', text: 'Pick up where Mathew, Ellie or Ray left off.', verb: 'SWITCH',
        apply: () => {
          this.close();
          this.actions.openCrew();
        },
      },
    ];
    if (hideout && !this.fullService) return rows.slice(0, 1); // Just a dry floor until Laying Low.
    if (hideout) {
      rows.push({
        id: 'stash', icon: 'ammo', label: 'Ammo Stash', text: 'Fills every weapon you own, for free.', verb: 'RELOAD',
        apply: () => {
          combat.refill();
          return 'All weapons loaded';
        },
      });
    }
    return rows;
  }

  // Slow sweep in front of the bay. Returns true while it controls the camera.
  moveCamera(dt, camera) {
    if (this.open?.kind !== 'garage') return false;
    this.time += dt;
    const { x, y, z } = this.player.vehicle.physics;
    const angle = this.open.face + Math.sin(this.time * ORBIT.speed) * ORBIT.sway;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    camera.position.set(x + sin * ORBIT.radius, y + ORBIT.height, z + cos * ORBIT.radius);
    camera.lookAt(x, y + 0.6, z);
    // Slides the picture right, clear of the panel, without distorting the car.
    camera.setViewOffset(window.innerWidth, window.innerHeight, -window.innerWidth * ORBIT.shift, 0, window.innerWidth, window.innerHeight);
    return true;
  }
}
