// The building blocks of every mission. Each type has begin(e, s), step(e, s, dt) => true when done, and
// skip(e, s), which leaves the world as if the player had done it (false: the objective ends by itself).
// e: MissionEngine. s: the stage from data/missions.json.
import { EVENTS } from './MissionEvents.js';

// Counts who is left in a stage's groups and sends the next wave when the last one is nearly gone.
const waves = {
  begin(e, s) {
    e.run.next = 0;
  },
  left(e, s) {
    const { cast, chase, run } = e;
    const sent = [...(s.groups ?? []), ...(s.waves ?? []).slice(0, run.next).flat()];
    const left = cast.alive(sent).length + chase.alive(sent).length + Math.max(0, (s.police ?? 0) - run.officers);
    const wave = s.waves?.[run.next];
    if (wave && left <= (s.overlap ?? 1)) {
      run.next++;
      for (const group of wave) e.spawn(group, true);
      return left + cast.alive(wave).length + chase.alive(wave).length;
    }
    return left;
  },
  skip(e, s) {
    for (const group of (s.waves ?? []).slice(e.run.next).flat()) e.spawn(group, true);
    e.run.next = s.waves?.length ?? 0;
    const groups = [...(s.groups ?? []), ...(s.waves ?? []).flat()];
    for (const o of e.cast.alive(groups)) e.cast.people.hurt(o, 9999, 0, 0, 2);
    for (const { v } of e.chase.alive(groups)) v.driver = null;
    e.run.officers = s.police ?? 0;
  },
};

export const OBJECTIVES = {
  // { x, z, r, in: vehicle that must be driven there, foot, stop: top speed on arrival, clear: chasers to lose first }
  go_to: {
    begin(e, s) {
      e.goal(s);
      e.gps(s);
    },
    step(e, s) {
      const { body, player, chase, action } = e;
      if (s.in && player.vehicle !== e.cars.get(s.in)) {
        e.guideTo(e.cars.get(s.in), 'Get back in the vehicle');
        return false;
      }
      e.goal(s);
      const near = Math.hypot(body.x - s.x, body.z - s.z) < s.r && Math.abs(e.world.getGroundHeightAt(s.x, s.z, body.y + 2) - body.y) < 3;
      if (s.clear && !e.run.shaken && chase.lost(s.clear)) {
        e.run.shaken = true;
        action.voice.cue(s.clearSay);
      }
      const blocked = s.clear && !chase.lost(s.clear) ? s.clearText : null;
      e.setText(blocked && Math.hypot(body.x - s.x, body.z - s.z) < 90 ? blocked : s.text);
      if (!near || blocked) return false;
      if (s.foot && player.vehicle) {
        e.setText('Get out of the vehicle');
        return false;
      }
      return !s.stop || Math.hypot(body.vx, body.vz) < s.stop;
    },
    skip(e, s) {
      if (s.in && e.player.vehicle !== e.cars.get(s.in)) e.board(s.in);
      if (s.foot && e.player.vehicle) e.actions.leave();
      if (s.clear) e.chase.clear();
      e.jump(s.x, s.z);
    },
  },

  // { car }. Waits for the crew to get in as well.
  enter_vehicle: {
    begin(e, s) { e.guideTo(e.cars.get(s.car)); },
    step(e, s) {
      const car = e.cars.get(s.car);
      if (e.player.vehicle !== car) {
        e.guideTo(car, s.text);
        return false;
      }
      e.goal(null);
      const waiting = [...e.cast.allies.values()].filter((o) => !o.post && o.seat?.vehicle !== car);
      if (waiting.length) e.setText(`Wait for ${waiting.map((o) => e.nameOf(o.id)).join(' and ')}`);
      return !waiting.length;
    },
    skip(e, s) { e.board(s.car); },
  },

  // { store: zone id }
  rob_target: {
    begin(e, s) {
      e.store = e.sandbox.stickUps.stores.find((q) => q.zone.id === s.store);
      Object.assign(e.store, { openAt: 0, hireAt: 0, progress: 0 });
      e.goal({ x: e.store.zone.x, z: e.store.zone.z, r: 2 });
      e.run.robbed = -1;
    },
    step(e, s, dt) {
      if (e.run.robbed < 0) {
        if (e.store.progress > 0.05 && !e.run.begged) {
          e.run.begged = true;
          e.action.voice.cue(s.plea);
        }
        if (e.store.openAt > e.world.time + 60) { // StickUps closes a robbed store for minutes.
          e.run.robbed = 0;
          e.goal(null);
          e.setText(s.lootText);
        }
        return false;
      }
      e.run.robbed += dt;
      return !e.sandbox.stickUps.bundles.length || e.run.robbed > 9;
    },
    skip(e) { e.store.openAt = e.world.time + 150; },
  },

  // { to: contact in the burner phone }
  phone_call: {
    begin(e) {
      e.goal(null);
      e.run.called = false;
    },
    step(e) {
      if (!e.run.called) return false;
      e.sandbox.phone.close();
      return true;
    },
    skip() {},
  },

  // { zone }. Done when the player has looked around and left again.
  visit_shop: {
    begin(e, s) {
      const zone = e.sandbox.economy.zones.find((z) => z.id === s.zone);
      e.goal(zone);
      e.gps(zone);
      e.run.visited = false;
    },
    step(e, s) {
      const { open } = e.sandbox.economy;
      if (open?.id === s.zone) e.run.visited = true;
      return e.run.visited && !open;
    },
    skip(e) { e.sandbox.economy.close(); },
  },

  // { groups, waves: [[group], ...], overlap, police: officers to take down }
  kill_enemies: {
    begin(e, s) { waves.begin(e, s); },
    step(e, s) {
      const left = waves.left(e, s);
      e.setText(left ? `${s.text} (${left} left)` : s.text);
      return left === 0 && e.run.next >= (s.waves?.length ?? 0);
    },
    skip: waves.skip,
  },

  // kill_enemies, plus { ally, leash }. Fails when the ally goes down or is left behind.
  protect_ally: {
    begin(e, s) {
      waves.begin(e, s);
      e.cast.allies.get(s.ally).guarded = true;
    },
    step(e, s) {
      const o = e.cast.allies.get(s.ally);
      if (Math.hypot(o.x - e.body.x, o.z - e.body.z) > s.leash) {
        e.fail('Lost Target', `You left ${e.nameOf(s.ally)} behind.`);
        return false;
      }
      const left = waves.left(e, s);
      e.setText(left ? `${s.text} (${left} left)` : s.text);
      e.hud.setProgress(`${e.nameOf(s.ally).toUpperCase()}`, Math.max(0, o.health / o.full));
      const done = left === 0 && e.run.next >= (s.waves?.length ?? 0);
      if (done) this.end(e, s);
      return done;
    },
    end(e, s) {
      e.hud.setProgress(null, 0);
      const o = e.cast.allies.get(s.ally);
      if (o) o.guarded = false;
    },
    skip(e, s) {
      waves.skip(e, s);
      this.end(e, s);
    },
  },

  // Lose the police: the stage's heat sets the level and how long the search lasts. The longer it takes, the
  // worse the police see, so nobody is stuck in a chase for good.
  escape_wanted: {
    begin(e) { e.goal(null); },
    step(e, s) {
      const { wanted } = e.action;
      wanted.override.sight = Math.max(0.12, 1 - e.run.time / 60);
      if (wanted.state === 'search') e.setText(`${s.searchText ?? 'Stay out of sight'} (${Math.max(0, Math.ceil(wanted.timer))}s)`);
      else e.setText(s.text);
      return !wanted.stars && e.run.time > 0.5;
    },
    skip(e) { e.action.wanted.clear(); },
  },

  // { car }. Repair and respray at any garage. On the house, and it always wipes the heat.
  respray_car: {
    begin(e, s) {
      const zone = e.sandbox.economy.zones.find((z) => z.id === s.zone);
      e.goal(zone);
      e.gps(zone);
      e.run.sprayed = false;
      Object.assign(e.sandbox.economy, { favor: true, onRespray: () => { e.run.sprayed = true; } });
    },
    step(e, s) {
      const car = e.cars.get(s.car);
      const { economy } = e.sandbox;
      if (e.player.vehicle !== car && !economy.open) {
        e.guideTo(car, 'Get back in the car');
        return false;
      }
      e.goal(e.sandbox.economy.zones.find((z) => z.id === s.zone));
      const fixed = car.tier === 1 && car.health > 99;
      e.setText(e.run.sprayed && !fixed ? 'Repair the car as well' : s.text);
      if (!e.run.sprayed || !fixed || economy.open) return false;
      this.end(e);
      return true;
    },
    end(e) { Object.assign(e.sandbox.economy, { favor: false, onRespray: null }); },
    skip(e, s) {
      const car = e.cars.get(s.car);
      if (e.player.vehicle !== car) e.board(s.car);
      e.sandbox.economy.close();
      const zone = e.sandbox.economy.zones.find((z) => z.id === s.zone);
      e.jump(zone.x, zone.z - 8);
      e.vehicles.repair(car);
      e.action.wanted.clear();
      this.end(e);
    },
  },

  // { to: crew id, seat: vehicle to take over from a companion }
  switch_character: {
    begin(e, s) {
      e.goal(null);
      const { crew } = e.sandbox;
      crew.lock = (id) => (id === s.to ? null : `Switch to ${e.nameOf(s.to)}`);
      crew.forced = true;
    },
    step(e, s) {
      const { crew } = e.sandbox;
      if (crew.active !== s.to || crew.flight) return false;
      this.end(e, s);
      return true;
    },
    end(e, s) {
      const { crew } = e.sandbox;
      crew.lock = e.crewLock;
      crew.forced = false;
      if (s.seat) e.board(s.seat);
    },
    skip(e, s) {
      const { crew } = e.sandbox;
      if (!crew.flight && crew.active !== s.to) crew.begin(s.to);
      return false; // The flight finishes the objective by itself.
    },
  },

  // { path: [[x, z], ...], r, in }
  boat_escape: {
    begin(e) { e.run.leg = 0; },
    step(e, s) {
      const boat = e.cars.get(s.in);
      if (e.player.vehicle !== boat) {
        e.guideTo(boat, 'Get back in the boat');
        return false;
      }
      e.setText(s.text);
      const [x, z] = s.path[e.run.leg];
      e.goal({ x, z, r: 5, y: e.world.waterLevel });
      if (Math.hypot(e.body.x - x, e.body.z - z) < s.r) e.run.leg++;
      if (e.run.leg < s.path.length) return false;
      e.chase.clear();
      return true;
    },
    skip(e, s) {
      if (e.player.vehicle !== e.cars.get(s.in)) e.board(s.in);
      e.chase.clear();
      const [x, z] = s.path[s.path.length - 1];
      e.jump(x, z);
      e.run.leg = s.path.length - 1;
    },
  },

  // { event: name in MissionEvents.js, ... }
  scripted_event: {
    begin(e, s) {
      e.goal(null);
      e.run.event = EVENTS[s.event](e, s);
    },
    step(e, s, dt) { return e.run.event.step(dt); },
    skip(e) { e.run.event.finish(); },
  },

  // { scene: id in "cutscenes" }
  cutscene: {
    begin(e, s) { e.playScene(s.scene); },
    step(e) { return !e.cutscene.playing; },
    skip(e) {
      if (e.cutscene.playing) e.cutscene.end(true);
      return false;
    },
  },
};
