// The building blocks of every mission. Each type has begin(e, s), step(e, s, dt) => true when done, and
// skip(e, s), which leaves the world as if the player had done it (false: the objective ends by itself).
// e: MissionEngine. s: the stage from data/missions.json.
import { chime } from '../core/Sfx.js';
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

// Where a followed vehicle goes: along a named road from one place to another.
function roadPath(roads, { road, from, to }) {
  const { samples, count } = roads.roads.find((r) => r.name === road);
  const near = ([x, z]) => samples.reduce((best, s, i) => (Math.hypot(s.x - x, s.z - z) < Math.hypot(samples[best].x - x, samples[best].z - z) ? i : best), 0) % count;
  const [a, b] = [near(from), near(to)];
  const ahead = (b - a + count) % count;
  const dir = ahead <= count - ahead ? 1 : -1;
  const path = [];
  for (let i = a; ; i = (i + dir + count) % count) {
    path.push({ x: samples[i].x, z: samples[i].z });
    if (i === b) return path;
  }
}

function steerAlong(car, path, at, speed) {
  const { physics: p, driver } = car;
  let i = at;
  while (i < path.length - 1 && Math.hypot(path[i].x - p.x, path[i].z - p.z) < 11) i++;
  const error = Math.atan2(Math.sin(Math.atan2(path[i].x - p.x, path[i].z - p.z) - p.yaw), Math.cos(Math.atan2(path[i].x - p.x, path[i].z - p.z) - p.yaw));
  Object.assign(driver.controls, {
    steer: Math.max(-1, Math.min(1, error * 1.8)), throttle: p.speed < speed ? 1 : 0, brake: p.speed > speed + 2 ? 1 : 0, handbrake: false,
  });
  return i;
}

// The quickest way by road through a list of places.
const routeThrough = (e, stops) => stops.slice(1).flatMap(([x, z], i) => e.action.routes.route(stops[i][0], stops[i][1], x, z) ?? []);

// Nothing holds up a vehicle that has somewhere to be.
function clearAhead(e, p) {
  for (const v of [...e.city.traffic.cars]) {
    const dx = v.physics.x - p.x;
    const dz = v.physics.z - p.z;
    if (Math.hypot(dx, dz) < 24 && dx * p.box.s + dz * p.box.c > 0) e.city.traffic.recycle(v);
  }
}

export const OBJECTIVES = {
  // { car, stops: [[x, z], ...], speed, reach, at }. Chase a vehicle that runs a circuit of stops, until its health
  // is down to "at" percent.
  stop_vehicle: {
    begin(e, s) {
      const car = e.cars.get(s.car);
      car.driver = { gang: true, onRails: false, speed: 0, controls: { throttle: 0, brake: 0, steer: 0, handbrake: false } };
      e.convoy = { car, prey: true, path: routeThrough(e, s.stops), at: 0, lost: 0, stuck: 0, backing: 0 };
    },
    step(e, s, dt) {
      const c = e.convoy;
      const { car, path } = c;
      const { physics: p } = car;
      if (car.health <= s.at || car.wrecked || p.dead || !car.driver?.gang) {
        this.end(e);
        return true;
      }
      const d = Math.hypot(p.x - e.body.x, p.z - e.body.z);
      e.goal({ x: p.x, z: p.z, r: 3 });
      if (c.at >= path.length - 1) c.at = 0;
      c.at = steerAlong(car, path, c.at, d < 40 ? s.speed : s.speed * 0.75); // Never quite out of reach.
      c.stuck = Math.abs(p.speed) < 1 ? c.stuck + dt : 0;
      if (c.stuck > 1.5) c.backing = 1.2;
      c.backing = Math.max(0, c.backing - dt);
      if (c.backing > 0) Object.assign(car.driver.controls, { throttle: 0, brake: 1, steer: -car.driver.controls.steer });
      clearAhead(e, p);
      c.lost = d > s.reach ? c.lost + dt : 0;
      e.hud.setProgress(car.name.toUpperCase(), Math.max(0, (car.health - s.at) / (100 - s.at)));
      e.setText(c.lost > 0 ? `Catch up! (${Math.max(0, Math.ceil(10 - c.lost))}s)` : s.text);
      if (c.lost > 10) e.fail('Lost Target', `${car.name} got away.`);
      return false;
    },
    end(e) {
      const { car } = e.convoy;
      car.driver = null;
      Object.assign(car.physics, { vx: 0, vz: 0, yawRate: 0 });
      e.convoy = null;
      e.hud.setProgress(null, 0);
    },
    skip(e, s) {
      const { x, z } = e.convoy.car.physics;
      if (s.in && e.player.vehicle !== e.cars.get(s.in)) e.board(s.in);
      e.jump(x + 7, z + 7);
      this.end(e);
    },
  },

  // { car, road, from, to, speed, reach }. Stay close to a moving vehicle until it gets where it is going.
  tail_vehicle: {
    begin(e, s) {
      const car = e.cars.get(s.car);
      car.driver = { gang: false, onRails: false, speed: 0, controls: { throttle: 0, brake: 0, steer: 0, handbrake: false } };
      e.convoy = { car, path: roadPath(e.world.roads, s), at: 1, lost: 0 };
    },
    step(e, s, dt) {
      const c = e.convoy;
      const { car, path } = c;
      const { physics: p } = car;
      const d = Math.hypot(p.x - e.body.x, p.z - e.body.z);
      const end = path[path.length - 1];
      const left = Math.hypot(end.x - p.x, end.z - p.z);
      e.goal({ x: p.x, z: p.z, r: 3 });
      if (left < 12 || c.at >= path.length - 1) Object.assign(car.driver.controls, { throttle: 0, brake: p.speed > 0.5 ? 1 : 0, steer: 0, handbrake: true });
      else c.at = steerAlong(car, path, c.at, s.speed);
      clearAhead(e, p);
      c.lost = d > s.reach ? c.lost + dt : 0;
      e.setText(c.lost > 0 ? `Catch up with the ${car.name.toLowerCase()} (${Math.max(0, Math.ceil(8 - c.lost))}s)` : s.text);
      if (c.lost > 8) {
        e.fail('Lost Target', `The ${car.name.toLowerCase()} got away.`);
        return false;
      }
      if (Math.abs(p.speed) > 1 || left > 30 || d > 45) return false;
      this.end(e);
      return true;
    },
    end(e) {
      e.convoy.car.driver = null;
      e.convoy = null;
    },
    skip(e, s) {
      const { car, path } = e.convoy;
      const [a, b] = path.slice(-3);
      car.physics.place(b.x, b.z, Math.atan2(b.x - a.x, b.z - a.z));
      if (s.in && e.player.vehicle !== e.cars.get(s.in)) e.board(s.in);
      const back = path[Math.max(0, path.length - 8)];
      e.jump(back.x, back.z);
      this.end(e);
    },
  },

  // { items: [{ x, z, y, model, vault }], hold, verb, window, vaultAt, vaultLabel, exit: { x, z, r },
  // exitText, alarm: { say, stars } }. Hold still next to each thing to take it. With a window, the alarm goes off when
  // it runs out, or at the first gunshot. A bad hacker's glitch costs time. With an exit, the player may leave early and lose the rest.
  collect: {
    begin(e, s) {
      e.run.items = s.items.map((item) => {
        const model = item.model && e.assets.getModel(item.model);
        if (model) {
          model.position.set(item.x, e.world.getGroundHeightAt(item.x, item.z) + (item.y ?? 0), item.z);
          model.rotation.y = item.yaw ?? 0;
          model.visible = !item.vault || e.heists.vaultOpen;
          e.scene.add(model);
          e.loot.push(model);
        }
        return { ...item, model, taken: false };
      });
      Object.assign(e.run, { held: 0, left: s.window ?? null, tripped: false, glitched: false });
      e.run.loot = { got: 0, of: s.items.length, clean: Boolean(s.window) };
    },
    step(e, s, dt) {
      const { run, player, action } = e;
      this.clock(e, s, dt);
      const open = run.items.filter((q) => !q.taken && (!q.vault || e.heists.vaultOpen));
      const away = (q) => Math.hypot(q.x - e.body.x, q.z - e.body.z);
      const next = open.reduce((a, b) => (a && away(a) <= away(b) ? a : b), null);
      const all = run.items.every((q) => q.taken);
      const waiting = !next && !all;
      const vault = waiting && run.items.find((q) => !q.taken); // Points at the shut vault, never at the way out.
      e.goal(next || vault ? { x: (next ?? vault).x, z: (next ?? vault).z, r: 1.1 } : null);
      const within = next && !player.vehicle && player.stun <= 0 && away(next) < 1.9;
      run.held = within ? run.held + dt : 0;
      if (within && run.held >= s.hold) this.take(e, s, next);
      const count = `${run.loot.got}/${run.loot.of}`;
      if (within) e.hud.setProgress(`${s.verb} ${count}`, Math.min(1, run.held / s.hold));
      else if (run.left !== null && !run.tripped) e.hud.setProgress(`ALARM WINDOW ${Math.ceil(run.left)}s`, run.left / s.window);
      else if (waiting && s.vaultAt) e.hud.setProgress(`${s.vaultLabel ?? 'VAULT OPENS'} IN ${Math.max(0, Math.ceil(s.vaultAt - run.time))}s`, Math.min(1, run.time / s.vaultAt));
      else e.hud.setProgress(null, 0);
      e.setText(waiting ? s.waitText : run.tripped ? s.alarmText : `${s.text} (${count})`);
      const leaving = s.exit && run.loot.got > 0 && Math.hypot(s.exit.x - e.body.x, s.exit.z - e.body.z) < s.exit.r;
      if (!all && !leaving) return false;
      if (!all && s.exit && action.ending) return false;
      this.end(e);
      return true;
    },
    clock(e, s, dt) {
      const { run, action } = e;
      if (s.vaultAt && !e.heists.vaultOpen && run.time > s.vaultAt) {
        e.heists.setVault(true);
        for (const q of run.items) if (q.model && !q.taken) q.model.visible = true;
        action.voice.cue(s.vaultSay);
      }
      if (run.left === null || run.tripped) return;
      const glitch = e.heists.hacker(run.id)?.glitch;
      run.left = Math.max(0, run.left - dt);
      if (glitch && !run.glitched && run.time > glitch.at) {
        run.glitched = true;
        action.voice.cue(glitch.say);
        run.left = Math.random() < glitch.odds ? 0 : Math.max(0, run.left - glitch.cost);
        e.ui.toast('Bypass glitch!');
      }
      if (run.left > 0 && action.combat.recent <= 0) return;
      run.tripped = true;
      run.loot.clean = false;
      action.wanted.setHeatOverride({ min: s.alarm.stars, max: s.alarm.stars, frozen: true });
      action.wanted.setStars(s.alarm.stars, e.body.x, e.body.z);
      action.voice.cue(s.alarm.say);
      e.ui.toast('ALARM!');
    },
    take(e, s, item) {
      item.taken = true;
      e.run.held = 0;
      e.run.loot.got++;
      if (item.model) item.model.visible = false;
      e.city.particles.emit('spark', s.window ? 3 : 14, item.x, e.body.y + 1.2, item.z);
      chime();
    },
    end(e) {
      e.hud.setProgress(null, 0);
      e.goal(null);
    },
    skip(e, s) {
      for (const q of e.run.items) if (!q.taken) this.take(e, s, q);
      this.end(e);
    },
  },

  // { targets: [{ x, y, z, size: [w, h, d], name, color, say }], reach }. Look at each one in Focus Mode. Drawing a weapon
  // gives the crew away.
  scan_targets: {
    begin(e, s) {
      e.run.scans = s.targets.map((t) => {
        const mark = e.action.focus.outline(t.size, t.color);
        mark.position.set(t.x, t.y, t.z);
        e.loot.push(mark);
        return { ...t, mark, share: 0 };
      });
    },
    step(e, s, dt) {
      const { run, action, body, camera } = e;
      const { focus, combat, state } = action;
      if (combat.recent > 0 || combat.ads) {
        e.fail('Cover Blown', 'Keep your weapons down while you scout.');
        return false;
      }
      const left = run.scans.filter((t) => t.share < 1);
      if (!left.length) {
        e.hud.setProgress(null, 0);
        return true;
      }
      const away = (t) => Math.hypot(t.x - body.x, t.z - body.z);
      const next = left.reduce((a, b) => (away(a) <= away(b) ? a : b));
      e.goal({ x: next.x, z: next.z, r: 1.4 });
      state.focus = Math.max(state.focus, 14); // Never runs dry on this job.
      for (const t of run.scans) t.mark.visible = focus.active && t.share < 1;
      const turn = Math.atan2(next.x - camera.position.x, next.z - camera.position.z) - e.rig.yaw;
      const facing = Math.cos(turn) > 0.86;
      const near = away(next) < s.reach;
      if (focus.active && near && facing) {
        next.share += dt / (focus.timeScale * s.time);
        if (next.share >= 1) {
          chime();
          action.voice.cue(next.say);
          e.ui.toast(`Photo taken: ${next.name}`);
        }
      }
      e.hud.setProgress(near ? `SCANNING ${next.name.toUpperCase()}` : null, Math.min(1, next.share));
      const done = `${run.scans.length - left.length}/${run.scans.length}`;
      e.setText(!near ? `${s.text}: ${next.name} (${done})` : focus.active ? `Look at the ${next.name.toLowerCase()} (${done})` : `Use Focus Mode on the ${next.name.toLowerCase()} (${done})`);
      return false;
    },
    skip(e) {
      for (const t of e.run.scans) t.mark.visible = false;
      e.hud.setProgress(null, 0);
    },
  },

  // { x, z, r, in: vehicle that must be driven there, foot, stop: top speed on arrival, clear: chasers to lose first,
  // offroad: no road leads there, so draw no route }
  go_to: {
    begin(e, s) {
      e.goal(s);
      if (s.offroad) e.minimap.setWaypoint(null);
      else e.gps(s);
    },
    step(e, s) {
      const { body, player, chase, action } = e;
      if (s.in && player.vehicle !== e.cars.get(s.in)) {
        e.guideTo(e.cars.get(s.in), 'Get back in the vehicle');
        return false;
      }
      e.goal(s);
      const level = player.vehicle?.isBoat ? body.y : e.world.getGroundHeightAt(s.x, s.z, body.y + 2);
      const near = Math.hypot(body.x - s.x, body.z - s.z) < s.r && Math.abs(level - body.y) < 3;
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
      e.hud.setCalling(true); // The phone button pulses until the call is made.
    },
    step(e) {
      if (!e.run.called) return false;
      e.sandbox.phone.close();
      e.hud.setCalling(false);
      return true;
    },
    skip(e) { e.hud.setCalling(false); },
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

  // { groups, waves: [[group], ...], overlap, police: officers to take down, boss: figure whose health to show }
  kill_enemies: {
    begin(e, s) { waves.begin(e, s); },
    step(e, s) {
      const left = waves.left(e, s);
      e.setText(left ? `${s.text} (${left} left)` : s.text);
      const boss = s.boss && e.cast.enemies.find((o) => o.figure === s.boss && !o.dead);
      e.hud.setProgress(boss ? s.boss.toUpperCase() : null, boss ? Math.max(0, boss.health / boss.full) : 0);
      return left === 0 && e.run.next >= (s.waves?.length ?? 0);
    },
    skip(e, s) {
      e.hud.setProgress(null, 0);
      waves.skip(e, s);
    },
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
      wanted.override.sight = Math.max(0.03, 1 - e.run.time / 55);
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
