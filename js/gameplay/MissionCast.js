// Everyone the story puts on foot: crew members who follow the player, and Syndicate enforcers.
// Both are people in PedestrianPool, so bullets, cars and falls treat them like anyone else.
import { gunshot } from '../core/Sfx.js';

const SOUND = {
  pistol: { tone: 1900, decay: 0.15, gain: 0.4, thump: 150 },
  rifle: { tone: 1500, decay: 0.17, gain: 0.42, thump: 110 },
  shotgun: { tone: 850, decay: 0.32, gain: 0.5, thump: 75 },
};
const UNIFORM = { shirts: ['#5c6470'], pants: ['#23262c'] };
const AGENT = { shirts: ['#1d2126', '#2a2f36'], pants: ['#17191d'] };
const COVER_REACH = 10;
const CATCH_UP = 45; // Left this far behind, a companion rejoins out of sight.
const nearby = [];
const between = ([a, b]) => a + Math.random() * (b - a);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class MissionCast {
  // roles: the "roles" section of data/missions.json.
  constructor({ world, colliders, city, player, action, vehicles, roles }) {
    Object.assign(this, { world, colliders, city, player, action, vehicles, roles });
    this.people = city.pedestrians;
    this.allies = new Map(); // crew id -> person
    this.enemies = [];
    this.bystanders = []; // Guards and shoppers who only stand around.
    this.staged = false; // A cutscene is running: stand still.
    this.rivals = () => []; // Syndicate vehicles, set by MissionEngine.
  }

  // --- Companions ------------------------------------------------------------

  addAlly(id, x, z, yaw) {
    this.removeAlly(id);
    const role = this.roles[id];
    this.people.makeRoom();
    const o = this.people.create(x, this.world.getGroundHeightAt(x, z), z, yaw, {
      role: 'ally', id, figure: id, keep: true, gun: role.gun, cool: Math.random(), post: null, rank: this.allies.size, blind: 0, plan: 0, look: 0, wait: 0,
    });
    if (!o) return null;
    o.full = o.health = role.health;
    o.brain = (person, dt) => this.follow(person, dt);
    this.allies.set(id, o);
    return o;
  }

  removeAlly(id) {
    const o = this.allies.get(id);
    if (o) o.keep = !(o.gone = true);
    this.allies.delete(id);
  }

  follow(o, dt) {
    const { player, people } = this;
    const role = this.roles[o.id];
    o.aim = o.low = false;
    o.health = Math.min(o.full, o.health + role.heal * dt);
    const { vehicle } = player;
    if (o.seat) {
      if (o.seat.vehicle === vehicle && !o.post) {
        this.shootFromSeat(o, role, dt);
        return;
      }
      this.stepOut(o);
    }
    if (this.staged) {
      people.advance(o, o.face ?? o.yaw, 0, 8, dt);
      return;
    }
    if (vehicle && !o.post) {
      this.board(o, vehicle, dt);
      return;
    }
    o.wait = 0;
    const away = flat(o, player);
    const foe = away < 24 || o.post ? this.closestFoe(o, role.range) : null;
    if (foe) {
      this.fight(o, foe, role, dt);
      return;
    }
    if (o.post) {
      if (flat(o, o.post) > 0.8) people.moveTo(o, o.post.x, o.post.z, 4.5, dt);
      else people.advance(o, o.post.yaw ?? o.yaw, 0, 6, dt);
      return;
    }
    const side = (o.rank % 2 ? -1 : 1) * 1.5;
    const spot = {
      x: player.x - Math.sin(player.yaw) * 1.9 + Math.cos(player.yaw) * side, z: player.z - Math.cos(player.yaw) * 1.9 - Math.sin(player.yaw) * side,
    };
    const d = flat(o, spot);
    if (away > CATCH_UP) this.rejoin(o);
    else if (d > 1.6 && away > 1.2) people.moveTo(o, spot.x, spot.z, d > 8 ? 8.8 : d > 3.5 ? 6.4 : 3.6, dt);
    else people.advance(o, player.yaw, 0, 3, dt);
  }

  board(o, vehicle, dt) {
    const { physics: p } = vehicle;
    const d = flat(o, p);
    o.wait += dt;
    if (d < p.spec.halfLength + 1.6 || o.wait > 5 || d > CATCH_UP) this.seat(o, vehicle);
    else this.people.moveTo(o, p.x, p.z, 8.6, dt);
  }

  seat(o, vehicle) {
    const taken = [...this.allies.values()].filter((a) => a !== o && a.seat?.vehicle === vehicle).map((a) => a.seat.index);
    let index = 0;
    while (taken.includes(index)) index++;
    Object.assign(o, { seat: { vehicle, index }, state: 'walk', wait: 0, speed: 0 });
  }

  // Seats the whole crew at once, for checkpoints and skipped objectives.
  seatAll(vehicle) {
    for (const o of this.allies.values()) if (!o.post) this.seat(o, vehicle);
  }

  stepOut(o) {
    const { physics: p, isBoat } = o.seat.vehicle;
    const { box, spec } = p;
    const w = spec.halfWidth + 0.7;
    const back = o.seat.index * -1.3;
    const spots = [[-w, back], [w, back], [-w, back - 1.6], [w, back - 1.6], [0, -spec.halfLength - 0.8]]
      .map(([lx, lz]) => ({ x: p.x + lx * box.c + lz * box.s, z: p.z - lx * box.s + lz * box.c }));
    const free = isBoat ? null : spots.find((s) => this.player.isFree(s.x, s.z, p.y));
    const { x, z } = free ?? { x: this.player.x + 0.6 * (o.rank ? -1 : 1), z: this.player.z + 0.6 };
    Object.assign(o, { seat: null, x, z, px: x, pz: z, y: this.world.getGroundHeightAt(x, z, p.y + 1.5) });
    o.py = o.y;
  }

  // Appears a little way behind the player, where the camera is not looking.
  rejoin(o) {
    const { view } = this.city;
    for (let k = 0; k < 8; k++) {
      const a = Math.atan2(-view.dirX, -view.dirZ) + (k % 2 ? 1 : -1) * k * 0.2;
      const x = this.player.x + Math.sin(a) * 9;
      const z = this.player.z + Math.cos(a) * 9;
      if (!this.player.isFree(x, z, this.player.y)) continue;
      const y = this.world.getGroundHeightAt(x, z, this.player.y + 1.5);
      Object.assign(o, { x, z, y, px: x, py: y, pz: z });
      return;
    }
  }

  // --- Enforcers -------------------------------------------------------------

  // def: { x, z, yaw, gun, calm, plain, figure, health }. calm guards wait until they notice trouble. plain ones
  // wear a company uniform, and agents a dark vest. figure gives a boss their own model.
  addEnemy(group, { x, z, yaw = 0, gun = 'pistol', calm = false, agent = false, plain = agent, figure, health }) {
    const base = this.roles[gun === 'pistol' ? 'enforcer' : `enforcer_${gun}`];
    const role = health ? { ...base, health } : base;
    this.people.makeRoom();
    const o = this.people.create(x, this.world.getGroundHeightAt(x, z), z, yaw, {
      role: 'gang', group, keep: true, gun, calm, plain, figure, ...(plain ? { outfit: agent ? AGENT : UNIFORM } : {}), post: { x, z, yaw }, cool: 0.5 + Math.random(), blind: 0, plan: Math.random(), look: Math.random() * 0.3,
    });
    if (!o) return;
    o.health = o.full = role.health;
    o.brain = (person, dt) => this.hunt(person, role, dt);
    this.enemies.push(o);
  }

  // { x, z, yaw, guard }
  addBystander({ x, z, yaw = 0, guard }) {
    this.people.makeRoom();
    const o = this.people.create(x, this.world.getGroundHeightAt(x, z), z, yaw, {
      keep: true, ...(guard ? { outfit: UNIFORM } : {}),
      brain: (p, dt) => this.people.advance(p, yaw + Math.sin(this.world.time * 0.4 + p.drift * 9) * 0.7, 0, 2, dt),
    });
    if (o) this.bystanders.push(o);
  }

  clearBystanders() {
    for (const o of this.bystanders) Object.assign(o, { keep: false, brain: null });
    this.bystanders.length = 0;
  }

  alive(groups) {
    return this.enemies.filter((o) => groups.includes(o.group) && !o.dead && !o.gone);
  }

  alert(group) {
    for (const o of this.enemies) if (o.group === group) o.calm = false;
  }

  hunt(o, role, dt) {
    o.aim = o.low = false;
    const { action, people } = this;
    if (this.staged || action.ending) {
      people.advance(o, o.yaw, 0, 6, dt);
      return;
    }
    if (o.calm) {
      this.watch(o, dt);
      return;
    }
    const foe = this.pickTarget(o);
    if (foe) this.fight(o, foe, role, dt);
  }

  // A guard at ease notices gunfire, a wounded friend, or someone in front of them.
  watch(o, dt) {
    const { target: t, combat } = this.action;
    this.people.advance(o, o.post.yaw + Math.sin(this.world.time * 0.4 + o.drift * 9) * 0.6, 0, 2, dt);
    o.look -= dt;
    if (o.look > 0) return;
    o.look = 0.25;
    const d = flat(o, t);
    const front = Math.cos(Math.atan2(t.x - o.x, t.z - o.z) - o.yaw) > (t.crouching ? 0.6 : 0.2);
    const heard = this.world.time - (combat.alarmAt ?? -99) < 0.6 && d < 50;
    if (heard || o.health < o.full || (d < (t.crouching ? 8 : 15) && front && this.sees(o, t))) this.alert(o.group);
  }

  // The player, or whichever companion is closer. Someone being protected draws more fire.
  pickTarget(o) {
    let best = this.action.target;
    let score = flat(o, best) * 0.85;
    for (const a of this.allies.values()) {
      if (a.dead || a.state === 'down' || a.seat) continue;
      const d = flat(o, a) * (a.guarded ? 0.75 : 1);
      if (d < score) { score = d; best = a; }
    }
    return best;
  }

  // --- Fighting --------------------------------------------------------------

  closestFoe(o, reach) {
    const { wanted } = this.action;
    let best = null;
    let bestD = reach;
    for (const p of this.people.people) {
      if (p.dead || p.state === 'down' || !this.action.isHostile(p) || (p.role === 'gang' ? p.calm : wanted.state !== 'pursuit' || wanted.stars < 2)) continue;
      const d = flat(o, p);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  sees(o, t) {
    const y = o.y + 1.55;
    return this.colliders.raycast(o.x, y, o.z, t.x - o.x, t.y + 1.3 - y, t.z - o.z) > 0.97;
  }

  // The nearest solid thing with room behind it, seen from the enemy.
  cover(o, foe) {
    let best = null;
    let bestD = COVER_REACH;
    for (const b of this.colliders.query(o.x, o.z, COVER_REACH, nearby)) {
      if (b.soft || b.prop || b.off || b.y1 < o.y + 0.9 || b.y0 > o.y + 0.6 || Math.max(b.hw, b.hd) > 7) continue;
      const l = Math.hypot(b.x - foe.x, b.z - foe.z) || 1;
      const dx = (b.x - foe.x) / l;
      const dz = (b.z - foe.z) / l;
      const out = Math.min(b.hw / Math.max(0.01, Math.abs(dx * b.c - dz * b.s)), b.hd / Math.max(0.01, Math.abs(dx * b.s + dz * b.c))) + 0.6;
      const spot = { x: b.x + dx * out, z: b.z + dz * out, high: b.y1 > o.y + 1.5 };
      const d = flat(o, spot);
      if (d < bestD && l > 6 && this.player.isFree(spot.x, spot.z, o.y)) { bestD = d; best = spot; }
    }
    return best;
  }

  // Shared by both sides: find cover, keep a sensible distance, shoot when there is a clear line.
  fight(o, foe, role, dt) {
    const { people } = this;
    const d = flat(o, foe);
    const facing = Math.atan2(foe.x - o.x, foe.z - o.z);
    o.look -= dt;
    if (o.look <= 0) {
      o.look = 0.25;
      o.sees = this.sees(o, foe);
    }
    o.blind = o.sees ? 0 : o.blind + dt;
    o.plan -= dt;
    if (o.plan <= 0) {
      o.plan = 3 + Math.random() * 3;
      o.spot = !o.spot && Math.random() < role.cover && d > 7 ? this.cover(o, foe) : null; // Push forward in between.
    }
    if (o.blind > 2) o.spot = null;
    // Cut off by a wall: go back the way they came, then try again.
    const lost = o.role === 'gang' && o.blind > 6;
    if (lost && (o.blind > 11 || flat(o, o.post) < 1)) o.blind = 0;
    if (lost) people.moveTo(o, o.post.x, o.post.z, role.run, dt);
    else if (o.spot && flat(o, o.spot) > 0.7) people.moveTo(o, o.spot.x, o.spot.z, role.run, dt);
    else if (!o.spot && (d > role.keep || !o.sees)) people.moveTo(o, foe.x, foe.z, role.run, dt);
    else {
      people.advance(o, facing, 0, 12, dt);
      o.low = Boolean(o.spot) && !o.spot.high && o.cool > 0.45;
    }
    if (!o.sees || d > role.range || o.state === 'down') return;
    o.aim = true;
    if (o.speed < 1.5) o.yaw = facing;
    o.cool -= dt;
    if (o.cool > 0) return;
    o.cool = between(role.rate);
    const from = { x: o.x + Math.sin(facing) * 0.7, y: o.y + 1.4, z: o.z + Math.cos(facing) * 0.7 };
    if (foe === this.action.target) this.action.police.fireAt(from.x, from.y, from.z, d / role.range, role, SOUND[o.gun]);
    else this.shootPerson(from, foe, role, d, SOUND[o.gun]);
  }

  shootPerson(from, person, { accuracy, damage, range }, d, sound) {
    const hit = Math.random() < accuracy * (1 - (d / range) * 0.5) * (person.low ? 0.5 : 1);
    this.trace(from, person.x, person.y + 1.1, person.z, hit ? 0.2 : 1.4, sound);
    if (!hit) return;
    this.city.particles.emit('wound', 3, person.x, person.y + 1.1, person.z);
    this.people.hurt(person, damage, (person.x - from.x) / (d || 1), (person.z - from.z) / (d || 1), 3);
    if (person.group) this.alert(person.group);
  }

  trace(from, x, y, z, spread, sound) {
    const miss = () => (Math.random() - 0.5) * 2 * spread;
    this.action.combat.tracers.add(from.x, from.y, from.z, x + miss(), y + miss() * 0.4, z + miss());
    this.city.particles.emit('muzzle', 1, from.x, from.y, from.z);
    gunshot(sound, this.city.distance(from.x, from.z));
  }

  // Companions lean out of the window at whoever is chasing.
  shootFromSeat(o, role, dt) {
    if (this.staged) return;
    o.cool -= dt;
    if (o.cool > 0) return;
    o.cool = between(role.rate) * 1.3;
    const { physics: p } = o.seat.vehicle;
    const rival = this.rivals().reduce((a, v) => (flat(v.physics, p) < (a ? flat(a.physics, p) : role.range) ? v : a), null);
    const foe = rival ? null : this.closestFoe(o, role.range * 0.7);
    const at = rival?.physics ?? foe;
    if (!at) return;
    const a = Math.atan2(at.x - p.x, at.z - p.z);
    const from = { x: p.x + Math.sin(a) * 1.4, y: p.y + 1.1, z: p.z + Math.cos(a) * 1.4 };
    if (foe) {
      this.shootPerson(from, foe, role, flat(foe, p), SOUND[o.gun]);
      return;
    }
    this.trace(from, at.x, at.y + 0.8, at.z, 0.8, SOUND[o.gun]);
    if (Math.random() > role.accuracy) return;
    this.city.particles.emit('spark', 3, at.x, at.y + 0.8, at.z);
    this.city.damage.hurt(rival, role.vehicleDamage);
  }

  clear() {
    for (const id of [...this.allies.keys()]) this.removeAlly(id);
    this.clearEnemies();
  }

  clearEnemies() {
    for (const o of this.enemies) {
      o.keep = false;
      if (!o.dead) o.gone = true;
    }
    this.enemies.length = 0;
  }
}
