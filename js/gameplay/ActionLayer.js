// Ties the action systems together: player state, combat, focus, police, radio and respawns.
// main.js calls step() in game time and frame() once per drawn frame in real time.
import { hitMark } from '../core/Sfx.js';
import { VoiceSystem } from '../core/VoiceSystem.js';
import { RouteFinder } from '../world/RouteFinder.js';
import { CarJack } from './CarJack.js';
import { CombatSystem } from './CombatSystem.js';
import { FocusMode } from './FocusMode.js';
import { PlayerState } from './PlayerState.js';
import { PoliceForce } from './PoliceForce.js';
import { PoliceRadio } from './PoliceRadio.js';
import { WantedSystem } from './WantedSystem.js';
import { Witnesses } from './Witnesses.js';

const ENDING = 3; // Seconds of the WASTED or BUSTED banner.

export class ActionLayer {
  // actions: { enter(vehicle), leave(), arriveAt(x, z) } from main.js.
  constructor(game, data, actions) {
    const { scene, assets, world, colliders, vehicles, city, player, rig, camera, hud } = game;
    Object.assign(this, { ...game, data, actions });
    this.state = new PlayerState(data.player);
    this.state.onDeath = () => this.end('wasted');
    this.ending = null;
    this.wheelOpen = false;
    this.paused = new Set(); // Names of screens that stop time: 'map', 'shop', 'editor', 'switch'.
    this.events = { jacked() {}, survived() {} }; // For free-roam statistics.
    this.onEnding = null; // (kind) => true when a mission handles the respawn itself.
    this.slowdown = 1; // Extra slow motion for scripted moments.
    this.toughness = 1; // Share of damage the player takes. Lower in missions.
    this.throttle = new Map();
    this.target = { x: 0, y: 0, z: 0, vx: 0, vz: 0, speed: 0, vehicle: null, crouching: false, stunned: false, body: null };
    this.routes = new RouteFinder(city.graph);

    this.voice = new VoiceSystem(data.lines, data.audio, (line, seconds) => {
      if (line.channel === 'police_radio') hud.showDispatch(line.speaker, line.text, seconds);
      else hud.showSubtitle(line.speaker, line.text, seconds);
    });
    this.radio = new PoliceRadio(this.voice);
    this.wanted = new WantedSystem(data.wanted, {
      stars: (now, before) => this.radio.stars(now, before),
      state: (now, before) => this.radio.state(now, before),
      clear: (stars) => {
        if (!this.ending) this.events.survived(stars);
        this.police.standDown();
        if (!this.ending) this.radio.clear();
      },
    });
    const isHostile = (o) => {
      if (o.role === 'civ') return o.angry && Boolean(o.brain);
      return o.role === 'gang' || (o.role !== 'ally' && this.wanted.stars > 0);
    };
    this.isHostile = isHostile;
    this.combat = new CombatSystem({
      scene, assets, world, colliders, vehicles, city, player, rig, camera, data: data.weapons,
      events: {
        isHostile,
        crime: (type, x, z) => this.crime(type, x, z),
        focus: (kind) => this.focus.reward(kind),
        choppers: () => this.police.choppers.filter((c) => !c.gone && !c.falling),
      },
    });
    const hurtPlayer = (amount) => this.hurt(amount);
    const bark = (tag) => this.bark(tag);
    this.police = new PoliceForce({
      scene, assets, world, colliders, vehicles, city, wanted: this.wanted, routes: this.routes, config: data.wanted, tracers: this.combat.tracers,
      events: {
        hurtPlayer,
        bark,
        bust: () => this.end('busted'),
        roadblock: {
          warn: () => this.radio.say('roadblock_soon'),
          placed() {},
          spiked: () => {
            this.radio.say('roadblock_hit');
            rig.addShake(0.6);
            hud.flash('Tires popped!');
          },
        },
      },
    });
    this.witnesses = new Witnesses({
      scene, people: city.pedestrians, colliders, config: data.wanted.witness,
      onReport: (points, x, z) => {
        this.radio.say('call');
        this.wanted.add(points, x, z);
      },
    });
    this.focus = new FocusMode({
      scene, assets, colliders, vehicles, people: city.pedestrians, player, state: this.state, world,
      config: data.player.focusMode, points: world.data.focusPoints, isHostile, overlay: hud.tint,
    });
    this.jack = new CarJack({
      scene, assets, city, player, rig,
      events: {
        hurtPlayer,
        bark,
        enter: (v) => {
          this.events.jacked();
          actions.enter(v);
        },
        crime: (type, x, z) => this.crime(type, x, z),
        pullOut: () => {
          actions.leave();
          player.knock(0, 2, 0, 0.9);
          this.hurt(8);
        },
      },
    });

    Object.assign(city.events, {
      crime: (type, x, z) => this.crime(type, x, z),
      blast: (x, z, blast, vehicle) => this.blast(x, z, blast, vehicle),
      smash: (physics, prop) => { // Something in the road gave way. Barricades and poles more than cones.
        if (physics !== player.vehicle?.physics) return;
        const k = 0.1 + prop.slow * 5 + (prop.splinters ? 0.12 : 0) + Math.min(0.2, physics.spec.mass * 0.022);
        rig.addShake(k + 0.1);
        rig.jolt(Math.sin(physics.yaw) * k, 0, Math.cos(physics.yaw) * k);
      },
    });
    player.onLand = (speed) => {
      const { safe, scale } = data.player.fall;
      if (speed > safe) this.hurt((speed - safe) * scale);
      if (speed > safe + 3) player.knock(player.vx * 0.3, 0, player.vz * 0.3, 1.2);
    };
    player.onStruck = (speed, nx, nz) => {
      this.hurt(speed * data.player.carHit);
      player.knock(nx * speed * 0.8, 3.5, nz * speed * 0.8, 1.3);
    };
  }

  // --- Events ----------------------------------------------------------------

  hurt(amount) {
    if (this.ending) return;
    this.state.hurt(amount * this.toughness);
    this.hud.showHurt();
    this.rig.addShake(Math.min(0.4, amount / 40));
  }

  bark(tag) {
    if (this.now - (this.barkAt ?? -9) < 3.5) return;
    this.barkAt = this.now;
    this.voice.say(tag);
  }

  // Crimes only count if someone notices: police in sight, police in earshot, or a caller.
  crime(type, x, z) {
    if (this.ending) return;
    const { points, every = 0, loud = 0 } = this.data.wanted.crimes[type];
    if (this.now - (this.throttle.get(type) ?? -99) < every) return;
    this.throttle.set(type, this.now);
    if (type === 'copHurt' || type === 'copKilled') this.police.shotAt = true;
    const noticed = this.wanted.state === 'pursuit' || this.police.seen || type.startsWith('cop')
      || (loud && this.police.near(x, z, loud));
    if (noticed) this.wanted.add(points, x, z);
    else this.witnesses.see(points, x, z);
  }

  blast(x, z, { radius }, vehicle) {
    const { player, rig, data } = this;
    if (vehicle && player.vehicle === vehicle) {
      this.actions.leave();
      player.knock((Math.random() - 0.5) * 8, 8, (Math.random() - 0.5) * 8, 2.6);
      this.hurt(data.player.blast);
    } else if (!player.vehicle) {
      const d = Math.hypot(player.x - x, player.z - z);
      if (d < radius) {
        const k = 9 / Math.max(1, d);
        player.knock((player.x - x) * k, 6, (player.z - z) * k, 1.8);
        this.hurt(data.player.blast * (1 - (d / radius) * 0.7));
      }
    }
    const b = player.vehicle?.physics ?? player;
    rig.blast(x, z, b);
  }

  // --- Vehicles --------------------------------------------------------------

  // The ENTER button.
  take(vehicle) {
    if (this.jack.active) return;
    const { driver } = vehicle;
    if (driver?.gang) vehicle.driver = null; // The mission notices.
    else if (driver?.police) {
      this.police.lose(vehicle);
      this.events.jacked();
      this.crime('carjack', vehicle.physics.x, vehicle.physics.z);
    } else if (driver) {
      this.jack.start(vehicle);
      return;
    }
    this.actions.enter(vehicle);
  }

  entered(vehicle) {
    if (vehicle !== this.lastVehicle && !this.police.seen) this.wanted.swapVehicle();
    this.lastVehicle = vehicle;
    this.combat.target = null;
  }

  // --- Wasted and busted -----------------------------------------------------

  end(kind) {
    if (this.ending) return;
    const { player, hud, state } = this;
    if (player.vehicle) this.actions.leave();
    this.jack.cancel();
    this.focus.stop();
    this.combat.ads = false;
    hud.closeOverlays();
    state.safe = true;
    this.ending = { kind, left: ENDING };
    if (kind === 'wasted') player.knock(0, 2, 0, 99);
    else player.frozen = true;
    hud.showEnding(kind);
    hitMark(false);
  }

  finishEnding() {
    const { kind } = this.ending;
    if (this.onEnding?.(kind)) {
      this.ending = null;
      this.hud.hideEnding();
      return;
    }
    const { player, state, hud, world, data } = this;
    const paid = state.charge(data.player[kind]);
    if (kind === 'busted') this.combat.dropSpareAmmo();
    this.combat.clearThrown();
    this.wanted.reset();
    this.witnesses.clear();
    this.voice.clear();
    this.radio.reset();
    Object.assign(state, { health: data.player.max, armor: 0 });
    const places = world.data.respawns[kind === 'wasted' ? 'hospital' : 'police'];
    const [x, z] = places.reduce((a, b) => (
      Math.hypot(b[0] - player.x, b[1] - player.z) < Math.hypot(a[0] - player.x, a[1] - player.z) ? b : a));
    player.frozen = false;
    player.stun = 0;
    this.actions.arriveAt(x, z);
    state.safe = false;
    this.ending = null;
    hud.hideEnding();
    hud.flash(kind === 'wasted' ? `Hospital bill: $${paid}` : `Bail: $${paid}. Spare ammo confiscated`);
  }

  // Clears the streets of police for a teleport.
  relocate() {
    this.police.removeAll();
    this.witnesses.clear();
    this.jack.cancel();
    const b = this.player.vehicle?.physics ?? this.player;
    if (this.wanted.stars) Object.assign(this.wanted.lastKnown, { x: b.x, z: b.z });
  }

  // --- Loop ------------------------------------------------------------------

  get now() { return this.world.time; }

  get timeScale() {
    if (this.paused.size) return 0;
    if (this.ending) return 0.3;
    if (this.wheelOpen) return this.data.player.wheelTime;
    return this.focus.timeScale * this.slowdown;
  }

  // Before the physics steps. Buttons and aiming run in real time, so they stay crisp in slow motion.
  frame(dt, input, look) {
    const { combat, focus, player, hud } = this;
    if (this.ending) {
      this.ending.left -= dt;
      if (this.ending.left <= 0) this.finishEnding();
    }
    if (this.paused.size) return; // Another screen has the controls.
    if (input.take('focus') && !this.ending) focus.toggle();
    if (input.take('ads')) combat.ads = !combat.ads && !player.vehicle && !this.ending;
    if (input.take('reload')) combat.reload();
    if (input.take('crouch') && !player.vehicle) player.crouching = !player.crouching;
    for (let i = 0; i < 8; i++) if (input.take(`slot${i + 1}`)) combat.selectSlot(this.data.weapons.slots[i].id);
    if (player.vehicle) combat.ads = false;
    this.firing = input.firing && !this.ending && !this.wheelOpen && !this.paused.size && !player.frozen;
    combat.aim(dt, look, this.firing);
    const b = player.vehicle?.physics ?? player;
    focus.update(dt, b.x, b.z);
    this.voice.update(dt);
    // Steering and footwork keep part of their speed while the world is slow.
    if (player.vehicle) player.vehicle.physics.agility = focus.active ? 1 / focus.timeScale : 1;
    player.haste = focus.active ? this.data.player.focusMode.footSpeed : 1;
    hud.setCombat(combat, this.state, this.wanted, focus);
  }

  step(dt) {
    const { player, police, combat } = this;
    const b = player.vehicle?.physics ?? player;
    Object.assign(this.target, {
      x: b.x, y: b.y, z: b.z, vx: b.vx, vz: b.vz, speed: Math.hypot(b.vx, b.vz), vehicle: player.vehicle,
      crouching: player.crouching && !player.vehicle, stunned: player.stun > 0, body: b,
    });
    this.jack.step(dt);
    combat.step(dt, this.firing);
    if (!this.ending) police.step(dt, this.target, this.city.view);
    const threatening = player.vehicle ? this.target.speed > 4 : combat.active !== 'unarmed' && (combat.ads || combat.recent > 0 || this.target.speed > 5);
    this.witnesses.step(dt, this.target, threatening);
    this.focus.stepDriving(dt, this.now);
    this.radio.step(dt, this.wanted, this.world.getDistrictAt(b.x, b.z)?.id, player.vehicle);
    for (const c of police.choppers) {
      if (c.falling && !c.reported) this.radio.say('chopper_down');
      c.reported = c.falling;
    }
  }

  render(alpha, dt) {
    this.police.render(alpha, dt);
    this.jack.render();
    this.combat.render(dt);
    this.focus.render();
    this.witnesses.render(this.now);
  }
}
