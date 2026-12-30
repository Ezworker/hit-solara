// Runs the story: start markers, stages, checkpoints, cutscenes, passing and failing.
// All content lives in data/missions.json. Objective types live in Objectives.js.
import { chime, hitMark } from '../core/Sfx.js';
import { Finale } from '../ui/Finale.js';
import { MissionHud } from '../ui/MissionHud.js';
import { Beacons } from '../world/Beacons.js';
import { ChaseVehicles } from './ChaseVehicles.js';
import { Cutscene } from './Cutscene.js';
import { Heists } from './Heists.js';
import { MissionCast } from './MissionCast.js';
import { buildBarricade } from './MissionEvents.js';
import { OBJECTIVES } from './Objectives.js';

const FADE = 0.45;
const REASONS = { wasted: ['Wasted', 'You did not make it.'], busted: ['Busted', 'The police have you.'] };

export class MissionEngine {
  // actions: { enter(vehicle), leave(), settle(yaw), arriveAt(x, z), flash(text) } from main.js.
  constructor(game, data, actions) {
    Object.assign(this, { ...game, data, actions });
    const { scene, camera, world, colliders, city, player, vehicles, action, sandbox, hud } = game;
    this.run = null; // The mission in progress.
    this.cars = new Map(); // id in the mission's "vehicles" -> vehicle
    this.props = []; // Barricade vehicles.
    this.loot = []; // Things to pick up in "collect" stages.
    this.beacons = new Beacons(scene, world);
    this.ui = new MissionHud(document.body);
    this.cast = new MissionCast({ world, colliders, city, player, action, vehicles, roles: data.roles });
    this.chase = new ChaseVehicles({ vehicles, colliders, police: action.police, city, config: data.chasers });
    this.convoy = null; // A vehicle being followed.
    this.cast.rivals = () => (this.convoy?.prey ? [...this.chase.active, this.convoy.car] : this.chase.active);
    this.extras = new Map(); // Characters who only exist in the current cutscene.
    this.cutscene = new Cutscene({ camera, world, colliders, voice: action.voice, ui: this.ui, find: (id) => this.find(id), stage: (place) => this.placeAll(place) });
    this.fading = null;
    this.quiet = null; // Start marker to ignore until the player walks away from it.
    this.target = null;
    // Only between two people who are both there, and only in stages that allow it.
    this.crewLock = (id) => (this.run.stage?.swap && this.cast.allies.has(id) ? null : 'Not in the middle of a mission');
    this.pins = { start: null, goal: null, foes: [], friends: [] };
    this.minimap.story = this.pins;
    city.pedestrians.onKilled = (o) => this.killed(o);
    action.onEnding = (kind) => this.onEnding(kind);
    sandbox.onSwitch = {
      depart: (id) => this.takePlace(id), near: (id) => this.takePlace(id), left: (id, shared) => this.leaveBehind(id, shared), find: (id) => this.companion(id),
    };
    sandbox.story = this;
    hud.hints.watch = this.watchers();
    this.heists = new Heists(game, data.heists, this);
    this.ringing = false; // The phone pulses with the call that starts the finale.
    this.finale = new Finale(document.body, {
      onPick: (id) => this.start(id),
      onToggle: (open) => {
        game.input.clear();
        if (open) game.input.releaseMouse();
        action.paused[open ? 'add' : 'delete']('finale');
      },
    });
  }

  get campaign() { return this.sandbox.campaign; }
  get body() { return this.player.vehicle?.physics ?? this.player; }
  get running() { return this.run !== null; }
  // The next mission on offer, or null when the chapter is done.
  get nextId() { return this.data.order.find((id) => !this.campaign.done.includes(id)) ?? null; }

  mission(id) { return this.data.missions[id]; }
  nameOf(id) { return this.sandbox.crew.members[id]?.short ?? this.data.roles[id]?.name ?? id; }

  // A mission with the chosen heist plan filled in. Heists have one list of stages per approach.
  defOf(id) {
    const { variants, ...def } = this.mission(id);
    return this.heists.resolve({ ...def, stages: variants?.[this.heists.approachOf(id)] ?? def.stages }, id);
  }

  // The endings the player has seen. The first one completes the campaign.
  get endings() { return this.data.order.flatMap((id) => this.mission(id).choices ?? []).filter((id) => this.campaign.done.includes(id)); }

  // The body on screen for a character id, or the player's vehicle for 'car'.
  find(id) {
    if (id === 'car') return this.body;
    if (this.extras.has(id)) return this.extras.get(id);
    return this.sandbox.crew.active === id ? this.player : this.cast.allies.get(id);
  }

  // --- Starting and stopping -------------------------------------------------

  // Black screen, change everything, back to the picture.
  fade(change) {
    if (this.fading) return;
    this.fading = { time: 0, change };
    this.input.locked = true;
    this.ui.fade(true);
  }

  // from: the stage to begin with, or the last checkpoint before it. bag: weapons and cash to go back to.
  start(id, from = 0, bag = null) {
    if (this.fading || this.sandbox.crew.flight) return;
    this.ui.closeAll();
    this.fade(() => this.open(id, from, bag));
  }

  // For the DEV menu: everything the earlier missions would have opened.
  jumpTo(id) {
    const { order } = this.data;
    const before = order.slice(0, order.indexOf(this.mission(id).parent ?? id));
    this.sandbox.unlocks.grant(before.flatMap((k) => [...this.grants(k, 'start'), ...this.grants(k, 'pass')]));
    this.campaign.done = order.filter((k) => before.includes(k) || this.campaign.done.includes(k));
    if (this.mission(id).choices) this.answer();
    else this.start(id);
  }

  // when: 'start' or 'pass'.
  grants(id, when) { return this.mission(id).grants?.[when] ?? []; }

  open(id, from, bag) {
    const { action, player, sandbox, hud } = this;
    if (!this.run && !sandbox.fresh) sandbox.save(); // A first visit cut short starts over with the intro.
    sandbox.fresh = false;
    this.cleanUp();
    hud.closeOverlays();
    sandbox.economy.close();
    if (player.vehicle) this.actions.leave();
    action.jack.cancel();
    action.focus.stop();
    action.combat.clearThrown();
    action.wanted.reset();
    action.radio.reset();
    if (bag) this.unpack(bag);
    const def = this.defOf(id);
    sandbox.unlocks.grant(this.grants(id, 'start'));
    while (!def.stages[from].checkpoint) from--;
    this.run = { id, def, index: from, checkpoint: from, stage: null, time: 0, officers: 0, loot: bag?.loot ?? null, bag: null };
    this.run.bag = this.pack();
    action.toughness = def.toughness ?? this.data.toughness;
    action.police.patience = this.data.patience;
    sandbox.crew.lock = this.crewLock;
    sandbox.economy.gate = (zone) => zone.kind === 'guns' || (zone.kind === 'garage' && ['respray_car', 'escape_wanted'].includes(this.run.stage?.type));
    this.beacons.set('start', null);
    this.build(def.stages[from].checkpoint, def.as);
    // A checkpoint later in a chase still has the police on it.
    const last = (key) => def.stages.slice(0, from + 1).reverse().find((s) => key in s)?.[key];
    action.wanted.setHeatOverride(last('heat') ?? null);
    if (last('stars')) action.wanted.setStars(last('stars'), this.body.x, this.body.z);
    this.beginStage(from);
    sandbox.showCharacter();
  }

  // Puts everyone and everything where a checkpoint wants them.
  build(cp, as) {
    const { action, player } = this;
    const [x, z, yaw] = cp.player;
    Object.assign(player, { frozen: false, stun: 0, crouching: false });
    this.sandbox.takeOver(cp.as ?? as, x, z, yaw);
    const { state } = action;
    Object.assign(state, { health: state.config.max, armor: Math.max(state.armor, 50), safe: false });
    this.topUp();
    for (const [id, at] of Object.entries(cp.cars ?? {})) {
      const car = this.addCar(id, at);
      if (cp.worn?.[id]) this.city.damage.hurt(car, cp.worn[id] / (car.toughness * (car.spec.armor ?? 1)));
    }
    for (const [id, at] of Object.entries(cp.allies ?? {})) this.cast.addAlly(id, ...at);
    if (cp.in) this.board(cp.in);
    this.rig.snap(this.body.yaw);
  }

  // Never start a fight with an empty gun.
  topUp() {
    const { owned, data } = this.action.combat;
    for (const [id, least] of Object.entries(this.data.ammo)) {
      const ammo = owned.get(id);
      if (!ammo) continue;
      ammo.mag = data.weapons[id].mag;
      ammo.reserve = Math.max(ammo.reserve, least);
    }
  }

  pack() {
    const { state, combat } = this.action;
    return { loot: this.run?.loot ?? null, cash: state.cash, armor: state.armor, current: combat.current, owned: [...combat.owned].map(([id, ammo]) => [id, { ...ammo }]) };
  }

  unpack({ cash, armor, current, owned }) {
    const { state, combat } = this.action;
    Object.assign(state, { cash, armor });
    for (const [id, ammo] of owned) combat.owned.set(id, { ...ammo });
    if (combat.owned.has(current)) combat.current = current;
  }

  // Everything the mission put into the world goes, or becomes ordinary again.
  cleanUp() {
    const { action, sandbox, vehicles, hud, player } = this;
    if (this.cutscene.playing) this.cutscene.end(true);
    this.dropExtras();
    this.showProp(null);
    this.cast.clear();
    this.chase.clear();
    this.convoy = null;
    for (const v of this.props) {
      v.mission = false;
      if (vehicles.vehicles.includes(v) && v !== player.vehicle) vehicles.release(v);
    }
    this.props.length = 0;
    for (const o of action.police.officers) o.keep = false;
    for (const car of this.cars.values()) {
      car.mission = false;
      car.name = car.spec.name;
      vehicles.setMods(car, car.mods.armor, car.mods.engine);
      if (!car.staged && !car.physics.dead) continue;
      car.staged = null;
      if (!car.def) continue;
      vehicles.repair(car); // A crew member's own car goes home in one piece.
      car.physics.place(car.def.x, car.def.z, car.def.yaw);
    }
    this.cars.clear();
    action.wanted.setHeatOverride(null);
    action.slowdown = 1;
    this.cast.clearBystanders();
    for (const prop of this.loot) this.scene.remove(prop);
    this.loot.length = 0;
    this.heists.setVault(false);
    hud.setCalling(false);
    this.ringing = false;
    action.toughness = 1;
    action.police.patience = 1;
    action.voice.clear();
    for (const name of ['failed', 'cutscene']) action.paused.delete(name);
    Object.assign(sandbox.crew, { lock: null, forced: false });
    Object.assign(sandbox.economy, { gate: null, favor: false, onRespray: null });
    hud.setObjective(null);
    hud.setProgress(null, 0);
    hud.hints.clear();
    this.goal(null);
    this.minimap.setWaypoint(null);
    this.run = null;
  }

  // --- Stages ----------------------------------------------------------------

  beginStage(index) {
    const { run, action, hud } = this;
    const s = run.def.stages[index];
    if (s.checkpoint && index !== run.checkpoint) {
      run.checkpoint = index;
      run.bag = this.pack();
      this.ui.toast('Checkpoint');
    }
    Object.assign(run, { index, stage: s, time: 0, officers: 0 });
    if ('heat' in s) action.wanted.setHeatOverride(s.heat);
    action.police.patience = s.patience ?? this.data.patience;
    if (s.stars !== undefined) {
      if (s.stars) action.wanted.setStars(s.stars, this.body.x, this.body.z);
      else action.wanted.clear();
    }
    this.showProp(s.prop);
    for (const id of s.leave ?? []) this.cast.removeAlly(id);
    for (const [id, at] of Object.entries(s.cars ?? {})) this.addCar(id, at);
    for (const [id, at] of Object.entries(s.allies ?? {})) {
      const m = this.sandbox.crew.members[id];
      const o = this.cast.addAlly(id, ...(at === 'last' ? [m.x, m.z, m.yaw] : at));
      if (o && this.player.vehicle) this.cast.seat(o, this.player.vehicle);
    }
    for (const [id, at] of Object.entries(s.posts ?? {})) {
      const o = this.cast.allies.get(id);
      if (o) o.post = at && { x: at[0], z: at[1], yaw: at[2] };
    }
    for (const group of [...(s.groups ?? []), ...(s.chasers ?? [])]) this.spawn(group, s.alert ?? true);
    for (const [x, z, yaw] of s.units ?? []) this.sendUnit(x, z, yaw);
    for (const [x, z, yaw] of s.patrol ?? []) action.police.addOfficer('cop', x, this.world.getGroundHeightAt(x, z), z, yaw, { keep: true });
    for (const one of s.people ?? []) this.cast.addBystander(one);
    if ('vault' in s) this.heists.setVault(s.vault);
    if (s.barricade) buildBarricade(this, 'barricade', s.barricade);
    for (const id of s.say ?? []) action.voice.cue(id);
    for (const id of s.hints ?? []) hud.hints.show(id, this.data.hints[id]);
    hud.setObjective(s.text ?? null);
    OBJECTIVES[s.type].begin(this, s);
  }

  advance() {
    const next = this.run.index + 1;
    if (next < this.run.def.stages.length) this.beginStage(next);
    else this.pass();
  }

  // For the DEV menu.
  skip() {
    const { run } = this;
    if (!run || run.failed || this.fading) {
      this.actions.flash('No mission is running');
      return;
    }
    if (OBJECTIVES[run.stage.type].skip(this, run.stage) !== false) this.advance();
  }

  // prop: { model, x, z, yaw } to pick up during this stage, or nothing.
  showProp(prop) {
    if (this.prop) this.scene.remove(this.prop);
    this.prop = null;
    if (!prop) return;
    this.prop = this.assets.getModel(prop.model);
    this.prop.position.set(prop.x, this.world.getGroundHeightAt(prop.x, prop.z) + (prop.y ?? 0), prop.z);
    this.prop.rotation.y = prop.yaw ?? 0;
    this.scene.add(this.prop);
  }

  // A named group of enforcers or chasing vehicles. Each group appears once per stage run.
  spawn(group, alert) {
    const def = this.run.def.groups[group];
    if (this.cast.alive([group]).length || this.chase.alive([group]).length) return;
    for (const one of def) {
      if (one.type) {
        this.clearTraffic(one.at[0], one.at[1]);
        this.chase.add(group, one);
      } else this.cast.addEnemy(group, alert ? { ...one, calm: false } : { calm: true, ...one });
    }
  }

  // --- Mission vehicles ------------------------------------------------------

  // at: [x, z, yaw], or true for the place given in the mission's "vehicles".
  addCar(id, at) {
    const def = this.run.def.vehicles[id];
    const [x, z, yaw] = at === true ? def.at : at;
    this.clearTraffic(x, z);
    const { vehicles } = this;
    const old = this.cars.get(id);
    // Some are parked there anyway, so use that one.
    const parked = def.parked && vehicles.vehicles.find((v) => v.def?.type === def.type && Math.hypot(v.def.x - def.at[0], v.def.z - def.at[1]) < 2);
    const car = old && vehicles.vehicles.includes(old) ? old
      : def.owner ? vehicles.personal(def.owner) : parked || vehicles.acquire(def.type, def.paint, x, z, yaw);
    car.staged = null;
    if (car.unit) this.action.police.lose(car);
    vehicles.repair(car);
    car.physics.place(x, z, yaw);
    car.mission = true;
    car.driver = null;
    car.name = def.name ?? car.spec.name;
    vehicles.setMods(car, car.mods.armor, car.mods.engine);
    car.toughness *= def.toughness ?? this.run.def.carToughness ?? this.data.carToughness; // Story cars take a beating.
    this.cars.set(id, car);
    vehicles.stream(this.player.vehicle);
    return car;
  }

  // Nobody else may be parked where the story puts something.
  clearTraffic(x, z) {
    const { traffic } = this.city;
    const near = (v) => Math.hypot(v.physics.x - x, v.physics.z - z) < 9;
    for (const car of [...traffic.cars]) if (near(car)) traffic.recycle(car);
    for (const v of [...this.vehicles.vehicles]) {
      if (near(v) && !v.def && !v.mission && !v.driver && v !== this.player.vehicle) this.vehicles.release(v);
    }
  }

  // Player at the wheel, crew in their seats.
  board(id) {
    const car = this.cars.get(id);
    if (this.player.vehicle && this.player.vehicle !== car) this.actions.leave();
    if (this.player.vehicle !== car) this.actions.enter(car);
    this.cast.seatAll(car);
    this.rig.snap(car.physics.yaw);
  }

  // Moves the player, their vehicle and their crew. For skipped objectives.
  jump(x, z) {
    const { player, bubble, vehicles, body, cast } = this;
    body.place(x, z, body.yaw);
    bubble.prime(x, z);
    vehicles.stream(player.vehicle);
    for (const o of cast.allies.values()) if (!o.seat && !o.post) Object.assign(o, { x: x - 1.5 - o.rank, z: z + 1.5, y: this.world.getGroundHeightAt(x, z) });
    this.rig.snap(body.yaw);
  }

  sendUnit(x, z, yaw) {
    const { action, vehicles } = this;
    this.clearTraffic(x, z);
    action.police.addUnit('police_cruiser', vehicles.acquire('police_cruiser', undefined, x, z, yaw));
  }

  // --- Guidance --------------------------------------------------------------

  goal(at) {
    this.target = at;
    this.beacons.set('goal', at);
  }

  gps({ x, z }) { this.minimap.setWaypoint({ x, z }); }
  setText(text) { this.hud.setObjective(text); }

  guideTo(car, text) {
    const { x, y, z } = car.physics;
    this.goal({ x, z, r: car.spec.halfLength, y: car.isBoat ? y : undefined });
    if (text) this.setText(text);
  }

  // What counts as having done what a hint teaches.
  watchers() {
    const { action, hud, sandbox } = this;
    const { combat } = action;
    return {
      aim: () => combat.ads && combat.head > 0.5,
      focus: () => action.focus.active,
      weapons: () => hud.wheel.open,
      handbrake: () => Boolean(this.player.vehicle?.physics.drifting),
      crew: () => Boolean(sandbox.crew.flight || sandbox.crew.glide),
      phone: () => sandbox.phone.open,
      lou: () => sandbox.phone.open,
      search: () => !action.wanted.stars,
      respray: () => Boolean(sandbox.economy.open),
      crouch: () => this.player.crouching,
    };
  }

  // --- Cutscenes -------------------------------------------------------------

  playScene(id) {
    const def = this.run ? this.heists.resolve(this.data.cutscenes[id], this.run.id) : this.data.cutscenes[id];
    const { action, player, hud, input, rig, sandbox } = this;
    hud.closeOverlays();
    if (player.vehicle) Object.assign(player.vehicle.physics, { vx: 0, vz: 0, yawRate: 0 });
    this.placeAll(def.place);
    this.environment.setMood(def.mood);
    for (const { model, x, y, z, yaw = 0 } of def.props ?? []) {
      const prop = this.assets.getModel(model);
      prop.position.set(x, y ?? this.world.getGroundHeightAt(x, z), z);
      prop.rotation.y = yaw;
      this.scene.add(prop);
      this.extras.set(`prop ${this.extras.size}`, { prop });
    }
    action.combat.ads = false;
    action.state.safe = true;
    this.cast.staged = true;
    input.clear();
    input.locked = true;
    input.releaseMouse();
    hud.hideSubtitle();
    hud.root.classList.add('cinematic', 'cutscene');
    this.cutscene.play(def, () => {
      hud.root.classList.remove('cinematic', 'cutscene');
      this.environment.setMood(null);
      hud.hideSubtitle();
      input.clear();
      input.locked = false;
      action.state.safe = false;
      this.cast.staged = false;
      this.dropExtras();
      if (this.streaming !== undefined) this.landCamera();
      rig.snap(this.body.yaw);
      if (def.once && !this.campaign.seen.includes(id)) {
        this.campaign.seen.push(id);
        sandbox.save(true);
      }
    });
  }

  // place: { character: [x, z, yaw, pose] }. pose 'pinned' is on their knees, 'held' also has their hands up.
  placeAll(place) {
    for (const [who, at] of Object.entries(place ?? {})) this.placeActor(who, ...at);
  }

  // "officer2" is a second copy of the officer model.
  placeActor(id, x, z, yaw, pose) {
    const { player, sandbox, cast } = this;
    if (sandbox.crew.active === id) {
      if (player.vehicle) this.actions.leave();
      player.place(x, z, yaw);
    } else if (cast.allies.has(id)) {
      const y = this.world.getGroundHeightAt(x, z);
      Object.assign(cast.allies.get(id), { x, y, z, px: x, py: y, pz: z, yaw, face: yaw, seat: null, state: 'walk', speed: 0 });
    } else {
      const { people } = cast;
      const old = this.extras.get(id);
      if (old) old.keep = !(old.gone = true);
      people.makeRoom();
      const o = people.create(x, this.world.getGroundHeightAt(x, z), z, yaw, { role: 'ally', id, figure: id.replace(/\d+$/, ''), keep: true, low: Boolean(pose), handsUp: pose === 'held', brain: (p, dt) => people.advance(p, yaw, 0, 8, dt) });
      if (o) this.extras.set(id, o);
    }
  }

  dropExtras() {
    for (const o of this.extras.values()) {
      if (o.prop) this.scene.remove(o.prop);
      else o.keep = !(o.gone = true);
    }
    this.extras.clear();
  }

  // Only outlines are streamed while the camera flies high over the island.
  flyCamera({ x, z }) {
    if (this.streaming === undefined) {
      this.streaming = this.bubble.active;
      this.bubble.active = -this.bubble.hysteresis;
      this.bubble.prime(x, z);
    }
  }

  landCamera() {
    this.bubble.active = this.streaming;
    this.streaming = undefined;
    this.bubble.prime(this.body.x, this.body.z);
    this.vehicles.stream(this.player.vehicle);
  }

  // --- Outcomes --------------------------------------------------------------

  killed(o) {
    const { run, action } = this;
    if (!run) return;
    if (o.role === 'cop' || o.role === 'swat' || o.role === 'fed') run.officers++;
    if (o.role !== 'gang') return;
    // Enforcers drop a little ammo for whatever the player is holding.
    const spec = action.combat.spec(action.combat.current);
    const ammo = action.combat.owned.get(action.combat.current);
    if (spec.kind === 'gun') ammo.reserve = Math.min(spec.max, ammo.reserve + Math.ceil(spec.mag * 0.4));
  }

  // The player went down or was arrested. Returns true if the mission takes it from here.
  onEnding(kind) {
    if (!this.run) return false;
    this.fail(...REASONS[kind]);
    return true;
  }

  fail(title, reason) {
    const { run, action, hud, input } = this;
    if (!run || run.failed) return;
    run.failed = true;
    action.voice.clear();
    action.paused.add('failed');
    hud.closeOverlays();
    hud.hideSubtitle();
    hud.setProgress(null, 0);
    hud.setObjective(null);
    hud.hints.clear();
    input.clear();
    input.releaseMouse();
    hitMark(false);
    const { id, checkpoint, bag } = run;
    this.ui.showFailed({
      title: run.def.title, reason: title, detail: reason,
      onRetry: () => this.start(id, checkpoint, bag),
      onExit: () => this.fade(() => this.exit(bag)),
    });
  }

  // Back to free roam beside the mission's start marker.
  exit(bag) {
    const { action, player, sandbox } = this;
    const { def, id } = this.run;
    this.cleanUp();
    this.unpack(bag);
    if (player.vehicle) this.actions.leave();
    action.wanted.reset();
    Object.assign(player, { frozen: false, stun: 0 });
    Object.assign(action.state, { health: action.state.config.max, safe: false });
    this.actions.arriveAt(def.start.x, def.start.z);
    this.backToFriend();
    this.quiet = id;
    sandbox.save();
  }

  pass() {
    const { run: { id, def, loot }, action, campaign, sandbox } = this;
    const pay = def.heist ? this.heists.payout(id, loot, (this.cars.get(def.getaway?.[this.heists.approachOf(id)] ?? 'ride')?.health ?? 100) / 100) : null;
    const first = !campaign.done.includes(id);
    this.settleCrew();
    this.cleanUp();
    action.wanted.clear();
    const loss = first ? Math.min(def.loss ?? 0, action.state.cash) : 0; // Money left behind, once.
    action.state.cash += (pay ? pay.net : def.reward) - loss;
    for (const done of def.parent ? [id, def.parent] : [id]) if (!campaign.done.includes(done)) campaign.done.push(done);
    // A replay changes nobody's fate, but an ending always does.
    if (first || def.parent) sandbox.unlocks.grant(this.grants(id, 'pass'));
    if (def.loses && !this.endings.includes(def.keeps)) sandbox.unlocks.revoke(def.loses);
    this.backToFriend();
    const next = this.nextId;
    this.quiet = next;
    chime();
    const card = {
      chapter: def.number, title: def.title, reward: pay ? pay.net : def.reward, rows: pay?.rows, perk: loss ? `$${loss.toLocaleString('en-US')} left behind` : def.perk,
      next: next ? `Next: ${this.mission(next).title}. Follow the ★ on your map.` : this.data.ending,
    };
    if (def.parent) this.finale.roll(`${def.number}: ${def.title}`, this.data.credits, () => this.ui.showPassed(card));
    else this.ui.showPassed(card);
    sandbox.economy.left = sandbox.economy.zones.find((z) => Math.hypot(z.x - this.body.x, z.z - this.body.z) < z.r + 1.4) ?? null;
    sandbox.save();
  }

  // Nobody stays in the shoes of someone who is locked or gone.
  backToFriend() {
    const { sandbox, player } = this;
    if (!sandbox.unlocks.has(sandbox.crew.active)) sandbox.takeOver('mathew', player.x, player.z, player.yaw);
  }

  // Companions stay where the mission ended, so they are close by afterward.
  settleCrew() {
    const { cast, sandbox } = this;
    for (const [id, o] of cast.allies) {
      if (o.seat) cast.stepOut(o);
      const member = sandbox.crew.members[id]; // Hired helpers are not part of the crew.
      if (member) Object.assign(member, { x: o.x, y: o.y, z: o.z, yaw: o.yaw });
    }
  }

  // --- Switching characters during a mission ----------------------------------

  // Where a companion is, and in what: { x, z, vehicle }, or undefined.
  companion(id) {
    const o = this.run && this.cast.allies.get(id);
    return o ? { x: o.x, z: o.z, vehicle: o.seat?.vehicle ?? null } : undefined;
  }

  // The companion being switched to is standing right there, so take over from that spot.
  takePlace(id) {
    const { cast, sandbox } = this;
    const ally = this.run && cast.allies.get(id);
    if (!ally) return;
    const { x, y, z, yaw } = ally.seat ? { ...ally.seat.vehicle.physics } : ally;
    Object.assign(sandbox.crew.members[id], { x, y, z, yaw });
    cast.removeAlly(id);
  }

  // Whoever the player was becomes the companion, in the same car if they share one.
  leaveBehind(id, shared) {
    if (!this.run) return;
    const { x, z, yaw } = this.sandbox.crew.members[id];
    const o = this.cast.addAlly(id, x, z, yaw);
    if (o && shared) this.cast.seat(o, this.player.vehicle);
  }

  // --- Phone ------------------------------------------------------------------

  // The player calls a contact. Returns true if the mission was waiting for it.
  onCall(who) {
    const s = this.run?.stage;
    if (s?.type !== 'phone_call' || s.to !== who) return false;
    this.run.called = true;
    return true;
  }

  // --- Loop ------------------------------------------------------------------

  // In game time.
  step(dt) {
    if (this.fading) return;
    const { run, action } = this;
    if (!run) {
      this.offer();
      return;
    }
    if (run.failed || action.ending || this.sandbox.crew.flight) return;
    run.time += dt;
    this.chase.step(dt, action.target);
    const s = run.stage;
    if (s.maxStars && action.wanted.stars > s.maxStars) {
      this.fail('Too Much Heat', `Keep it under ${s.maxStars + 1} stars.`);
      return;
    }
    const car = s.need && this.cars.get(s.need);
    if (car && (car.wrecked || car.physics.flooded)) {
      this.fail('Vehicle Destroyed', `${car.name} is gone.`);
      return;
    }
    for (const o of this.cast.allies.values()) {
      if (!o.dead) continue;
      this.fail('Ally Down', `${this.nameOf(o.id)} did not make it.`);
      return;
    }
    if (OBJECTIVES[s.type].step(this, s, dt) && this.run === run && !run.failed) this.advance();
  }

  // Free roam: the next mission waits at its marker.
  offer() {
    const id = this.nextId;
    const { action, player, sandbox, world } = this;
    const def = id && this.mission(id);
    if (Boolean(def?.choices) !== this.ringing) this.ring(def);
    const at = def?.start;
    this.beacons.set('start', at || (this.heists.unlocked ? this.heists.marker : null));
    this.heists.step();
    if (!at || def.heist || action.paused.size || action.ending || sandbox.crew.flight) return;
    const { body } = this;
    const d = Math.hypot(at.x - body.x, at.z - body.z);
    if (this.quiet && (this.quiet !== id || d > at.r + 2)) this.quiet = null;
    if (this.quiet || d > at.r + (player.vehicle ? 1.5 : 0) || player.stun > 0 || Math.hypot(body.vx, body.vz) > 9) return;
    if (Math.abs(world.getGroundHeightAt(at.x, at.z) - body.y) > 2) return;
    if (action.wanted.stars) {
      this.quiet = id;
      this.actions.flash('Lose the police before you start a mission');
      return;
    }
    this.start(id, this.firstStage(id));
  }

  // Opening scenes that play only once are skipped the next time.
  firstStage(id) {
    return this.defOf(id).stages.findIndex((s) => s.type !== 'cutscene' || !this.campaign.seen.includes(s.scene));
  }

  // In real time. Returns where to stream the world while the camera is away from the player, or null.
  frame(dt) {
    const f = this.fading;
    if (f) {
      f.time += dt;
      if (f.change && f.time >= FADE) {
        const { change } = f;
        f.change = null;
        change();
      } else if (!f.change && f.time >= FADE + 0.25) {
        this.fading = null;
        this.ui.fade(false);
        if (!this.cutscene.playing) this.input.locked = false;
      }
    }
    this.hud.hints.update(dt);
    if (this.run?.failed || !this.cutscene.playing) return null;
    if (f?.change === null || !f) this.cutscene.update(dt);
    if (!this.cutscene.playing) return null;
    const { view, eye, look } = this.cutscene;
    this.rig.yaw = Math.atan2(look[0] - eye[0], look[2] - eye[2]); // The city spawns people off screen.
    this.player.pose = this.player.talk ? 'talk' : null;
    if (view.high) this.flyCamera(view);
    else if (this.streaming !== undefined) this.landCamera();
    return Math.hypot(view.x - this.body.x, view.z - this.body.z) > 60 ? view : null;
  }

  render(time) {
    const { x, z } = this.camera.position;
    this.beacons.render(x, z, time, !this.cutscene.playing);
    const { pins } = this;
    const id = this.run ? null : this.nextId;
    pins.start = (id && this.mission(id).start) || null;
    pins.goal = this.target;
    pins.foes.length = pins.friends.length = 0;
    for (const o of this.cast.enemies) if (!o.dead && !o.calm) pins.foes.push(o);
    for (const v of this.chase.active) pins.foes.push(v.physics);
    for (const o of this.cast.allies.values()) if (!o.seat) pins.friends.push(o);
  }

  // For the phone: routes to the next mission and says where it is, or returns null when there is none.
  routeToNext() {
    const id = this.nextId;
    if (!id) return null;
    const { start, blurb } = this.mission(id);
    if (start) this.gps(start);
    return start?.blurb ?? blurb;
  }

  // The call that opens the finale.
  ring(def) {
    this.ringing = Boolean(def?.choices);
    this.hud.setCalling(this.ringing, 'call');
    if (!this.ringing) return;
    chime();
    this.actions.flash('Your burner phone is ringing');
  }

  // Picks up, and puts the three ways out on the table.
  answer() {
    const id = this.data.order.find((k) => this.mission(k).choices);
    const { title, lead, choices, calls } = this.mission(id);
    this.hud.closeOverlays();
    if (!this.endings.length) for (const line of calls) this.action.voice.cue(line);
    this.finale.show(title, lead, choices.map((k) => {
      const { number, title: name, pitch, cost } = this.mission(k);
      return { id: k, number, title: name, pitch, cost, done: this.campaign.done.includes(k) };
    }));
  }

  // Plays a finished mission again, once the campaign is complete. Returns why not, or null.
  replay(id) {
    if (this.running) return 'Finish this job first.';
    if (this.action.wanted.stars) return 'Lose the police first.';
    const def = this.mission(id);
    if (def.heist) return this.heists.openBoard(false, this.heists.idOf(id));
    if (def.choices) this.answer();
    else this.start(id);
    return null;
  }

  // For the phone: [{ id, chapter, number, title, state: 'done' | 'active' | 'next' | 'locked', replay }].
  log() {
    const next = this.nextId;
    const over = this.endings.length > 0;
    return this.data.order.flatMap((id) => [id, ...(over ? this.mission(id).choices ?? [] : [])]).map((id) => {
      const { number, title, chapter } = this.mission(id);
      const state = this.run?.id === id ? 'active' : this.campaign.done.includes(id) ? 'done' : id === next ? 'next' : over ? 'open' : 'locked';
      return { id, chapter, number, title, state, replay: over && !this.run };
    });
  }
}
