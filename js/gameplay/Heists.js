// Heist plans, the corkboard at the hideout, the vault door, and what a finished heist pays.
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
    const { vaultDoor: d } = data;
    this.door = new THREE.Group();
    this.door.add(assets.getModel('vault_door'));
    this.door.position.set(d.x, world.getGroundHeightAt(d.x, d.z), d.z);
    scene.add(this.cork, this.door);
    this.setVault(false);
  }

  // Where the board hangs, for the light column.
  get marker() { return this.data.board; }

  get unlocked() { return this.sandbox.unlocks.has('heistBoard'); }

  // The heist the story is up to, or the latest one that can be played again.
  get current() {
    const { heists } = this.data;
    const { done } = this.engine.campaign;
    return Object.keys(heists).find((id) => !done.includes(heists[id].mission)) ?? Object.keys(heists).pop();
  }

  heistOf(mission) { return Object.values(this.data.heists).find((h) => h.mission === mission); }

  // The last plan made, or the first options. Every value is checked, because it comes from the save.
  planFor(id) {
    const { approaches, crew } = this.data.heists[id];
    const saved = this.engine.campaign.plans?.[id];
    return {
      approach: Object.hasOwn(approaches, saved?.approach ?? '') ? saved.approach : Object.keys(approaches)[0],
      crew: Object.hasOwn(crew, saved?.crew ?? '') ? saved.crew : Object.keys(crew)[0],
    };
  }

  // Opens the board. Returns why not, or null.
  openBoard(force = false) {
    if (!this.unlocked && !force) return this.sandbox.unlocks.reason('heistBoard');
    if (this.engine.running) return 'Finish this job first';
    if (this.action.wanted.stars) return 'Lose the police first';
    const id = this.current;
    this.hud.closeOverlays();
    this.id = id;
    this.panel.show(this.data.heists[id], this.planFor(id), (plan) => this.split(id, plan));
    return null;
  }

  split(id, { approach, crew }) {
    const heist = this.data.heists[id];
    const gross = heist.gross[approach];
    const cut = Math.round((gross * heist.crew[crew].cut) / 100);
    return { gross, cut, net: gross - cut };
  }

  launch(plan) {
    const { engine, id } = this;
    engine.campaign.plans = { ...engine.campaign.plans, [id]: plan };
    engine.start(this.data.heists[id].mission);
  }

  // A mission's stages for the chosen approach. "$crew" stands for the hired specialist, "$window" and
  // "$vault" for their numbers.
  resolve(value, mission) {
    const heist = this.heistOf(mission);
    if (!heist) return value;
    const { crew } = this.planFor(Object.keys(this.data.heists).find((id) => this.data.heists[id] === heist));
    const { window, vault } = heist.crew[crew];
    return JSON.parse(JSON.stringify(value).replaceAll('"$window"', window).replaceAll('"$vault"', vault).replaceAll('$crew', crew));
  }

  // The specialist on the current plan.
  hired(mission) {
    const id = Object.keys(this.data.heists).find((k) => this.data.heists[k].mission === mission);
    return id && this.data.heists[id].crew[this.planFor(id).crew];
  }

  approachOf(mission) {
    const heist = this.heistOf(mission);
    return heist && this.planFor(Object.keys(this.data.heists).find((id) => this.data.heists[id] === heist)).approach;
  }

  // loot: { got, of, clean }, how many bags were taken. health: 0..1 for the getaway car.
  // Returns { rows: [[label, amount]], net }.
  payout(mission, loot, health) {
    const heist = this.heistOf(mission);
    const id = Object.keys(this.data.heists).find((k) => this.data.heists[k] === heist);
    const { approach, crew } = this.planFor(id);
    const { name, cut } = heist.crew[crew];
    const gross = heist.gross[approach];
    const { got, of, clean } = loot ?? { got: 1, of: 1, clean: false };
    const left = Math.round(gross * (1 - got / of));
    const fee = Math.round(((gross - left) * cut) / 100);
    const repairs = Math.round(((1 - health) * heist.damage) / 100) * 100;
    const bonus = clean && got === of ? heist.bonus : 0;
    const rows = [['Gross take', gross]];
    if (left) rows.push([`Left behind (${of - got} of ${of})`, -left]);
    rows.push([`${name}'s cut (${cut}%)`, -fee]);
    if (repairs) rows.push(['Getaway damage', -repairs]);
    if (bonus) rows.push(['Clean sweep bonus', bonus]);
    return { rows, net: gross - left - fee - repairs + bonus };
  }

  setVault(open) {
    const { x, z, yaw, openYaw } = this.data.vaultDoor;
    this.vaultOpen = open;
    this.door.rotation.y = open ? openYaw : yaw;
    this.colliders.remove('vault');
    // Hinged at one end, 2.4 m wide.
    const mid = this.door.rotation.y;
    this.colliders.add('vault', [makeBox(x + Math.cos(mid) * 1.2, z - Math.sin(mid) * 1.2, 1.2, 0.18, -1, 3, mid)]);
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
