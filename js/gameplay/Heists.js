// Heist plans, the corkboard at the hideout, vault doors, and what a finished heist pays.
import * as THREE from 'three';
import { makeBox } from '../core/Collision.js';
import { HeistBoard } from '../ui/HeistBoard.js';

export class Heists {
  // data: data/heists.json. engine: MissionEngine.
  constructor({ scene, assets, world, colliders, action, hud, input, player, sandbox }, data, engine) {
    Object.assign(this, { colliders, action, hud, player, sandbox, data, engine });
    this.quiet = false; // True until the player steps away from a board they just closed.
    this.panel = new HeistBoard(document.getElementById('heist-board'), {
      onLaunch: (plan) => this.launch(plan),
      onPick: (id) => this.show(id),
      onToggle: (open) => {
        input.clear();
        if (open) input.releaseMouse();
        action.paused[open ? 'add' : 'delete']('heist');
        this.quiet = true;
      },
    });
    hud.heistBoard = this.panel;
    const [x, y, z] = data.board.at;
    this.cork = assets.getModel('corkboard');
    this.cork.position.set(x, world.getGroundHeightAt(x, z) + y, z);
    this.cork.rotation.y = data.board.yaw;
    scene.add(this.cork);
    this.doors = new Map();
    for (const [id, d] of Object.entries(data.doors)) {
      const door = new THREE.Group();
      door.add(assets.getModel(d.model));
      door.position.set(d.x, world.getGroundHeightAt(d.x, d.z), d.z);
      scene.add(door);
      this.doors.set(id, door);
      this.setDoor(id, false);
    }
  }

  // Where the board hangs, for the light column.
  get marker() { return this.data.board; }

  get unlocked() { return this.sandbox.unlocks.has('heistBoard'); }

  // Heists the story has reached, oldest first. force lists them all.
  open(force) {
    const { done } = this.engine.campaign;
    const next = this.engine.nextId;
    return Object.keys(this.data.heists).filter((id, i) => force || i === 0 || [next, ...done].includes(this.data.heists[id].mission));
  }

  // The id of the heist a mission belongs to, or undefined.
  idOf(mission) { return Object.keys(this.data.heists).find((id) => this.data.heists[id].mission === mission); }

  // The last plan made, or the first options. Every value is checked, because it comes from the save.
  planFor(id) {
    const { approaches, slots } = this.data.heists[id];
    const saved = this.engine.campaign.plans?.[id];
    const pick = (options, value) => (Object.hasOwn(options, value ?? '') ? value : Object.keys(options)[0]);
    return { approach: pick(approaches, saved?.approach), crew: Object.fromEntries(slots.map((s) => [s.id, pick(s.crew, saved?.crew?.[s.id])])) };
  }

  // Everyone hired for a plan: [{ slot, id, name, cut, ... }].
  hands(id, { crew }) {
    return this.data.heists[id].slots.map((s) => ({ ...s.crew[crew[s.id]], slot: s.id, id: crew[s.id] }));
  }

  // Opens the board. id: a heist to show, or the latest one. Returns why not, or null.
  openBoard(force = false, id = this.open(force).pop()) {
    if (!this.unlocked && !force) return this.sandbox.unlocks.reason('heistBoard');
    if (this.engine.running) return 'Finish this job first';
    if (this.action.wanted.stars) return 'Lose the police first';
    this.hud.closeOverlays();
    this.tabs = this.open(force);
    this.show(id);
    return null;
  }

  show(id) {
    const { heists } = this.data;
    this.id = id;
    this.panel.show(heists[id], this.planFor(id), (plan) => this.split(id, plan), this.tabs.map((k) => ({ id: k, name: heists[k].name, on: k === id })));
  }

  // { gross, cuts: [[label, amount]], net }
  split(id, plan) {
    const gross = this.data.heists[id].gross[plan.approach];
    const cuts = this.cuts(id, plan, gross);
    return { gross, cuts, net: cuts.reduce((sum, [, n]) => sum - n, gross) };
  }

  cuts(id, plan, take) {
    return this.hands(id, plan).map(({ name, cut }) => [`${name}'s cut (${cut}%)`, Math.round((take * cut) / 100)]);
  }

  launch(plan) {
    const { engine, id } = this;
    engine.campaign.plans = { ...engine.campaign.plans, [id]: plan };
    engine.start(this.data.heists[id].mission);
  }

  // Mission data for the chosen crew. "$hacker", "$driver" and "$gunman" stand for who was hired ("$crew" is the
  // first of them). "$window" and other quoted names stand for their numbers.
  resolve(value, mission) {
    const id = this.idOf(mission);
    if (!id) return value;
    const hands = this.hands(id, this.planFor(id));
    let text = JSON.stringify(value);
    for (const hand of hands) for (const [key, n] of Object.entries(hand)) if (typeof n === 'number') text = text.replaceAll(`"$${key}"`, n);
    for (const hand of hands) text = text.replaceAll(`$${hand.slot}`, hand.id);
    return JSON.parse(text.replaceAll('$crew', hands[0].id));
  }

  // The hacker on the current plan, or undefined outside a heist.
  hacker(mission) {
    const id = this.idOf(mission);
    return id && this.hands(id, this.planFor(id)).find((h) => h.slot === 'hacker');
  }

  approachOf(mission) {
    const id = this.idOf(mission);
    return id && this.planFor(id).approach;
  }

  // loot: { got, of, clean }, how many bags were taken. health: 0..1 for the getaway vehicle.
  // Returns { rows: [[label, amount]], net }.
  payout(mission, loot, health) {
    const id = this.idOf(mission);
    const heist = this.data.heists[id];
    const plan = this.planFor(id);
    const gross = heist.gross[plan.approach];
    const { got, of, clean } = loot ?? { got: 1, of: 1, clean: false };
    const left = Math.round(gross * (1 - got / of));
    const repairs = Math.round(((1 - health) * heist.damage) / 100) * 100;
    const bonus = clean && got === of ? heist.bonus : 0;
    const rows = [['Gross take', gross]];
    if (left) rows.push([`Left behind (${of - got} of ${of})`, -left]);
    for (const [label, n] of this.cuts(id, plan, gross - left)) rows.push([label, -n]);
    if (repairs) rows.push(['Getaway damage', -repairs]);
    if (bonus) rows.push(['Clean sweep bonus', bonus]);
    return { rows, net: rows.reduce((sum, [, n]) => sum + n, 0) };
  }

  // Opens the running heist's vault, or shuts every door again.
  setVault(open) {
    this.vaultOpen = open;
    if (!open) {
      for (const id of this.doors.keys()) this.setDoor(id, false);
      return;
    }
    const id = this.idOf(this.engine.run?.id);
    const door = id && this.data.heists[id].door?.[this.planFor(id).approach];
    if (door) this.setDoor(door, true);
  }

  // A door with openYaw swings on its hinge. One without is a wall that gets blown away.
  setDoor(id, open) {
    const { x, z, yaw, openYaw, half } = this.data.doors[id];
    const door = this.doors.get(id);
    const owner = `door ${id}`;
    const swings = openYaw !== undefined;
    const at = open && swings ? openYaw : yaw;
    door.visible = swings || !open;
    door.rotation.y = at;
    this.colliders.remove(owner);
    if (!door.visible) return;
    const mid = swings ? half : 0;
    this.colliders.add(owner, [makeBox(x + Math.cos(at) * mid, z - Math.sin(at) * mid, half, 0.18, -1, 3, at)]);
  }

  // In game time, in free roam only.
  step() {
    const { board } = this.data;
    const { player } = this;
    if (!this.unlocked || this.action.paused.size || this.action.ending || this.sandbox.crew.flight) return;
    const d = Math.hypot(board.x - player.x, board.z - player.z);
    if (d > board.r + 1.2) this.quiet = false;
    if (this.quiet || player.vehicle || player.stun > 0 || d > board.r) return;
    const why = this.openBoard();
    this.quiet = true;
    if (why) this.engine.actions.flash(why);
  }
}
