// Free-roam layer: characters, shops, stick-ups, the phone, statistics and saving.
// main.js calls step() in game time and frame() once per drawn frame in real time.
import { chime } from '../core/Sfx.js';
import { eraseSave, number, readSave, writeSave } from '../core/SaveGame.js';
import { BurnerPhone } from '../ui/BurnerPhone.js';
import { ZoneMarkers } from '../world/ZoneMarkers.js';
import { CharacterSwitch } from './CharacterSwitch.js';
import { CrewIdle } from './CrewIdle.js';
import { EconomySystem } from './EconomySystem.js';
import { StickUps } from './StickUps.js';
import { Unlocks } from './Unlocks.js';

const LIMIT = 700; // A saved position further out than this is a mistake.
const DELIVERY = { near: 45, tries: 60, good: 90 };

export class Sandbox {
  // actions: { leave(), settle(yaw), flash(text) } from main.js.
  constructor(game, data, actions) {
    const { scene, assets, world, city, player, vehicles, rig, camera, bubble, action, hud, input, minimap } = game;
    Object.assign(this, { ...game, data, actions });
    this.stats = { best: 0, jacked: 0, robbed: 0 };
    this.campaign = { done: [], seen: [] }; // Missions passed, and scenes that play only once.
    this.story = null; // MissionEngine, which also sets onSwitch.
    this.onSwitch = null;
    this.markers = new ZoneMarkers(scene, world);
    this.unlocks = new Unlocks(data.unlocks, () => this.applyUnlocks());
    this.idle = new CrewIdle({ people: city.pedestrians, world });
    this.look = 0;
    action.events = {
      jacked: () => { this.stats.jacked++; },
      survived: (stars) => { this.stats.best = Math.max(this.stats.best, stars ?? 0); },
    };

    this.crew = new CharacterSwitch({
      player, action, bubble, rig, camera, data: data.crew,
      events: {
        blocked: actions.flash,
        sealed: (id) => (this.playable(id) ? null : this.unlocks.reason(id)),
        whereabouts: (id) => this.onSwitch?.find(id) ?? this.crew.members[id],
        near: (id, swap) => this.changeOver(id, swap),
        depart: (id) => {
          this.onSwitch?.depart(id);
          hud.closeOverlays();
          this.economy.close();
          input.clear();
          if (player.vehicle) {
            Object.assign(player.vehicle.physics, { vx: 0, vz: 0, yawRate: 0 });
            actions.leave();
          }
          action.combat.clearThrown();
          action.focus.stop();
          action.wanted.reset(); // The police were after someone else.
          hud.root.classList.add('cinematic');
        },
        arrive: (member) => {
          this.stickUps.reset();
          actions.settle(member.yaw);
          this.showCharacter();
        },
        finished: () => {
          hud.root.classList.remove('cinematic');
          input.clear();
          this.save();
        },
      },
    });
    this.stickUps = new StickUps({
      scene, assets, world, city, player, combat: action.combat, config: data.economy.store,
      events: {
        progress: (text, share) => hud.setProgress(text, share),
        cash: (amount) => { action.state.cash += amount; },
        say: actions.flash,
        robbed: (alarm) => {
          this.stats.robbed++;
          actions.flash(`Grab the cash! Police alert in ${alarm}s`);
        },
        alarm: (points, x, z) => {
          action.radio.say('robbery');
          action.wanted.add(points, x, z);
        },
      },
    });
    this.economy = new EconomySystem({
      world, player, vehicles, action, rig, panel: hud.shop, prices: data.economy, weapons: data.weapons,
      actions: { flash: actions.flash, save: () => this.save(), openCrew: () => hud.crewWheel.show() },
    });
    this.economy.closed = this.minimap.closed = this.markers.closed = (zone) => this.unlocks.closed(zone);
    this.stickUps.closed = (zone) => (this.story.running ? null : this.unlocks.reason(this.unlocks.keyOf(zone)));
    this.phone = new BurnerPhone(document.getElementById('phone'), this.members, data.economy.delivery, {
      onCrew: (id) => this.callCrew(id),
      onLou: () => this.callLou(),
      onSave: () => {
        const saved = this.save();
        const problem = this.story?.running ? 'Not during a mission' : 'This browser is blocking saves';
        this.phone.say(saved ? 'Progress saved.' : `${problem}.`);
        actions.flash(saved ? 'Game saved' : problem);
      },
      onCustomize: () => {
        this.phone.close();
        hud.editor.open();
      },
      onGps: () => {
        const where = this.story.running ? 'Finish this job first.' : this.story.routeToNext();
        this.phone.say(where ? `${where}${this.story.running ? '' : ' Follow the purple line.'}` : 'No more jobs for now.');
      },
      onBoard: () => {
        const why = this.story.heists.openBoard();
        if (why) this.phone.say(why);
      },
      onAnswer: () => this.story.answer(),
      onReplay: (id) => {
        const why = this.story.replay(id);
        if (why) this.phone.say(why);
      },
      complete: () => Boolean(this.story?.endings.length),
      log: () => this.story?.log() ?? [],
      stats: () => [
        ['Cash', `$${action.state.cash.toLocaleString('en-US')}`], ['Highest wanted level survived', '★'.repeat(this.stats.best) || 'None'],
        ['Vehicles jacked', this.stats.jacked], ['Stores robbed', this.stats.robbed],
      ],
    });
    hud.phone = this.phone;
    hud.onCrew = (id) => this.crew.begin(id);
    hud.crewWheel.contents = (id) => this.describe(id);
    hud.onEditor = (open) => {
      input.clear();
      if (open) {
        hud.closeOverlays();
        action.paused.add('editor');
      } else {
        action.paused.delete('editor');
        hud.setDriving(player.vehicle);
      }
    };
    hud.onGuide = (open) => {
      input.clear();
      action.paused[open ? 'add' : 'delete']('guide');
    };
    this.restore();
    this.showCharacter();
    // Phones close tabs without warning, so progress is also kept whenever the game goes to the background.
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.save(); });
  }

  get members() { return this.data.crew.order.map((id) => ({ id, ...this.data.crew.members[id] })); }

  // Someone an ending took away can still be played while they are on a replayed job.
  playable(id) { return this.unlocks.has(id) || (this.unlocks.lost.has(id) && Boolean(this.story?.companion(id))); }

  // Someone new or somewhere new is open.
  applyUnlocks() {
    this.action.radio.enabled = this.unlocks.has('policeRadio');
    if (!this.crew) return;
    this.showCharacter();
    this.phone.showBoard(this.unlocks.has('heistBoard'));
    this.economy.fullService = this.unlocks.has('hideout');
    this.phone.setLocked((id) => this.unlocks.reason(id === 'lou' ? 'louContact' : id));
  }

  showCharacter() {
    const { hud, crew, members } = this;
    hud.setCharacter(members.map((m) => ({ letter: m.letter, active: m.id === crew.active, locked: m.id !== crew.active && !this.playable(m.id) })));
    this.phone.setActive(crew.active);
  }

  // One slot of the character wheel.
  describe(id) {
    const { crew, action: { state }, world } = this;
    if (id === crew.active) crew.store();
    const m = crew.members[id];
    return {
      name: m.short, place: world.landDistance(m.x, m.z).owner?.name ?? 'At sea', ammo: m.role, current: id === crew.active,
      locked: id !== crew.active && !this.playable(id), health: m.health / state.config.max, armor: m.armor / m.maxArmor, focus: m.focus / state.config.max,
    };
  }

  // Hands the player over to someone close by. swap(shared) changes who is on screen.
  changeOver(id, swap) {
    const { crew, player, action, hud, input } = this;
    const before = crew.active;
    const { vehicle } = player;
    const shared = Boolean(vehicle) && this.onSwitch?.find(id)?.vehicle === vehicle;
    hud.closeOverlays();
    this.economy.close();
    input.clear();
    action.combat.clearThrown();
    action.focus.stop();
    this.onSwitch?.near(id); // The companion's body becomes the player's.
    this.idle.remove(id);
    if (vehicle && !shared) {
      Object.assign(vehicle.physics, { vx: 0, vz: 0, yawRate: 0, speed: 0 });
      this.actions.leave();
    }
    crew.store();
    swap(shared);
    this.onSwitch?.left(before, shared);
    hud.showSwap();
    this.showCharacter();
  }

  // The story moves the picture to a character standing at a given spot.
  takeOver(id, x, z, yaw) {
    const { crew, action } = this;
    crew.store();
    crew.member.health = action.state.config.max;
    Object.assign(crew.members[id], { x, z, yaw, y: undefined });
    crew.become(id);
    this.stickUps.reset();
    this.actions.settle(yaw);
    this.showCharacter();
  }

  // --- Phone calls -----------------------------------------------------------

  callCrew(id) {
    const { crew, phone } = this;
    const m = crew.members[id];
    if (id === crew.active) {
      phone.say(`${m.role}. Perk: ${m.perk}.`);
      return;
    }
    const why = crew.obstacle(id);
    if (this.unlocks.reason(id)) {
      phone.say(why);
      this.actions.flash(why);
    } else if (why === null) crew.begin(id);
    else phone.say(`${m.short}: "${m.status[Math.floor(Math.random() * m.status.length)]}" ${why}`);
  }

  // Big Lou leaves Mathew's car by the road, out of sight.
  callLou() {
    const { phone, player, vehicles, action, data } = this;
    const locked = this.unlocks.reason('louContact');
    if (locked) {
      phone.say(locked);
      this.actions.flash(locked);
      return;
    }
    if (this.story.onCall('lou')) return;
    if (this.story.running) {
      phone.say('Big Lou: "You are on a job, pal. Finish it, then call me."');
      return;
    }
    const car = vehicles.personal('mathew');
    if (player.vehicle === car) {
      phone.say('Big Lou: "You are sitting in it, pal."');
      return;
    }
    const spot = this.deliverySpot();
    if (!spot) {
      phone.say('Big Lou: "No road near you. Call me from somewhere I can drive to."');
      return;
    }
    if (!action.state.pay(data.economy.delivery)) {
      phone.say(`Big Lou: "Come back with $${data.economy.delivery}."`);
      return;
    }
    chime();
    vehicles.repair(car);
    car.physics.place(spot.x, spot.z, spot.yaw, spot.y);
    phone.say('Big Lou: "Parked it up the road. It is on your map."');
    phone.refresh();
    this.save();
  }

  // The closest clear verge that is not on screen.
  deliverySpot() {
    const { city, player, colliders, world } = this;
    const b = player.vehicle?.physics ?? player;
    let best = null;
    for (let k = 0; k < DELIVERY.tries; k++) {
      const spot = city.traffic.findSpot(city.view, DELIVERY.near, false);
      if (!spot || spot.road.type === 'highway') continue;
      const s = spot.road.samples[spot.i];
      const off = -spot.dir * (spot.road.half + 1.5);
      const x = s.x + s.nx * off;
      const z = s.z + s.nz * off;
      const y = world.getGroundHeightAt(x, z, s.y + 1);
      if (Math.abs(y - s.y) > 0.3 || world.roads.edgeDistance(x, z) < 1) continue;
      const blocked = colliders.query(x, z, 4, []).some((c) => !c.soft && Math.hypot(c.x - x, c.z - z) < 3 + Math.min(c.hw, c.hd));
      if (blocked) continue;
      const d = Math.hypot(x - b.x, z - b.z);
      if (!best || d < best.d) best = { x, z, y, yaw: spot.yaw, d };
      if (best.d < DELIVERY.good && k > 20) break;
    }
    return best;
  }

  // --- Saving ----------------------------------------------------------------

  // Returns true if progress was stored. Mid-mission progress is not kept, unless forced.
  save(forced = false) {
    const { action, crew, vehicles, data } = this;
    if (action.ending || crew.flight || this.erased || (this.story?.running && !forced)) return false;
    const { state, combat } = action;
    const cars = {};
    for (const { id } of this.members) {
      const car = vehicles.personal(id);
      if (car) cars[id] = { paint: car.view.paint ?? null, ...car.mods };
    }
    return writeSave({
      cash: state.cash, stats: this.stats, crew: crew.snapshot(), cars, paintSet: data.economy.garage.paints.length,
      weapons: Object.fromEntries(combat.owned), weapon: combat.current,
      campaign: this.campaign, unlocks: this.unlocks.snapshot(),
    });
  }

  restore() {
    const { data: saved, problem } = readSave();
    if (problem) this.actions.flash(problem);
    const { action, crew, vehicles, data } = this;
    if (saved) {
      const { state, combat } = action;
      state.cash = Math.round(number(saved.cash, state.cash, 0, 1e9));
      for (const key of Object.keys(this.stats)) this.stats[key] = number(saved.stats?.[key], 0, 0);
      for (const [id, m] of Object.entries(crew.members)) {
        const s = saved.crew?.members?.[id];
        if (!s) continue;
        if ([s.x, s.z].every((v) => Number.isFinite(v) && Math.abs(v) < LIMIT)) Object.assign(m, { x: s.x, z: s.z, y: number(s.y, undefined, -4, 60) });
        m.yaw = number(s.yaw, m.yaw);
        m.health = number(s.health, m.health, 1, state.config.max);
        m.armor = number(s.armor, m.armor, 0, m.maxArmor);
        m.focus = number(s.focus, m.focus, 0, state.config.max);
      }
      if (crew.members[saved.crew?.active]) crew.active = saved.crew.active;
      for (const [id, ammo] of Object.entries(saved.weapons ?? {})) {
        const spec = data.weapons.weapons[id];
        if (!spec) continue;
        combat.owned.set(id, { mag: number(ammo?.mag, 0, 0, spec.mag ?? 0), reserve: number(ammo?.reserve, 0, 0, spec.max ?? 0) });
      }
      if (combat.owned.has(saved.weapon)) combat.current = saved.weapon;
      const plans = saved.campaign?.plans;
      if (plans && typeof plans === 'object') this.campaign.plans = plans; // Heists.planFor checks every value.
      for (const key of ['done', 'seen']) {
        const list = saved.campaign?.[key];
        if (Array.isArray(list)) this.campaign[key] = [...new Set(list.filter((id) => typeof id === 'string'))];
      }
    }
    this.unlocks.restore(saved?.unlocks);
    this.applyUnlocks();
    if (!this.unlocks.has(crew.active)) crew.active = data.crew.start;
    this.fresh = !this.campaign.done.length && !this.campaign.seen.length; // The story has not begun.
    crew.become(crew.active);
    vehicles.stream(null); // Creates the personal cars.
    for (const { id } of this.members) {
      const car = vehicles.personal(id);
      const s = saved?.cars?.[id];
      if (!car || !s) continue;
      if (data.economy.garage.paints.some((p) => p.color === s.paint)) vehicles.repaint(car, s.paint);
      vehicles.setMods(car, Math.round(number(s.armor, 0, 0, 3)), Math.round(number(s.engine, 0, 0, 3)));
    }
  }

  // For the DEV menu. Reloads into a fresh game.
  erase() {
    this.erased = true;
    eraseSave();
    this.hud.editor.erase();
    this.hud.choose('hints', 'on');
    window.location.reload();
  }

  // --- Loop ------------------------------------------------------------------

  step(dt) {
    this.look -= dt;
    if (this.look <= 0) {
      this.look = 0.3;
      const b = this.player.vehicle?.physics ?? this.player;
      if (this.story?.running) this.idle.clear();
      else this.idle.update(Object.values(this.crew.members).filter((m) => m.id !== this.crew.active && this.unlocks.has(m.id)), b.x, b.z);
    }
    this.economy.step();
    this.stickUps.step(dt);
    const { player, action, crew } = this;
    action.state.focusGain = player.vehicle ? crew.member.focusDriving ?? 1 : 1;
  }

  // Returns the point to stream the world around when the camera is away from the player, else null.
  frame(dt, input) {
    const { hud, crew, action } = this;
    if (!action.paused.size) {
      if (input.take('phone')) this.phone.toggle();
      if (input.take('crew')) hud.crewWheel.toggle();
    }
    return crew.update(dt);
  }

  // Returns true if it placed the camera this frame.
  moveCamera(dt) {
    return Boolean(this.crew.flight) || this.economy.moveCamera(dt, this.camera);
  }

  render(time) {
    const { x, z } = this.camera.position;
    this.markers.render(x, z, time, this.story?.cutscene.playing ? 'all' : this.economy.open);
    const own = this.vehicles.personal(this.crew.active);
    this.minimap.car = own && own !== this.player.vehicle ? own.physics : null;
  }
}
