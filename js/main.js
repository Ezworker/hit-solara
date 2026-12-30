import { installErrorConsole } from './ui/ErrorConsole.js';

installErrorConsole();

// Imported dynamically so load and syntax failures reach the Error Console.
const THREE = await import('three');
const [
  { AssetManager }, { BubbleLoader }, { ColliderGrid }, { InputManager },
  { WorldMap }, { ChunkBuilder }, { BoundarySystem }, { LightingSystem },
  { VehicleManager }, { PlayerController }, { CameraRig }, { HUDController },
  { City }, { unlockAudio, getState }, { ActionLayer }, { Minimap },
  { Sandbox }, { MissionEngine }, { RenderPipeline }, { createWater, WaterMirror }, { GroundEffects }, { setReflections, setDetail },
] = await Promise.all([
  import('./core/AssetManager.js'), import('./core/BubbleLoader.js'), import('./core/Collision.js'), import('./core/InputManager.js'),
  import('./world/WorldMap.js'), import('./world/ChunkBuilder.js'), import('./world/BoundarySystem.js'), import('./core/LightingSystem.js'),
  import('./entities/VehicleManager.js'), import('./entities/PlayerController.js'), import('./entities/CameraRig.js'), import('./ui/HUDController.js'),
  import('./gameplay/City.js'), import('./core/Sfx.js'), import('./gameplay/ActionLayer.js'), import('./ui/Minimap.js'),
  import('./gameplay/Sandbox.js'), import('./gameplay/MissionEngine.js'), import('./core/RenderPipeline.js'), import('./world/Water.js'), import('./world/GroundEffects.js'), import('./core/Surfaces.js'),
]);

async function loadJson(name) {
  const response = await fetch(`./data/${name}.json`, { cache: 'no-cache' }); // Asks if it changed, so new voices and fixes show up at once.
  if (!response.ok) throw new Error(`Could not load data/${name}.json (${response.status})`);
  return response.json();
}
const [worldData, vehicleSpecs, models, propSpecs, population, graphics, weapons, wantedData, playerData, dialogue, story1, story2, story3, audio, crewData, economy, missions, unlocks, heists, atmosphere, effects] = await Promise.all(
  ['world', 'vehicles', 'models', 'props', 'population', 'graphics', 'weapons', 'wanted', 'player', 'dialogue_ambient', 'dialogue_ch1', 'dialogue_ch2', 'dialogue_ch3', 'audio', 'crew', 'economy', 'missions', 'unlocks', 'heists', 'atmosphere', 'particles'].map(loadJson));

// Story lines name their speaker by id, so voice files can be generated per character.
const lines = [...dialogue.lines, ...[story1, story2, story3].flatMap(({ lines: list, speakers }) => (
  list.map((line) => ({ ...line, who: line.speaker, speaker: speakers[line.speaker].name }))))];

const STEP = 1 / 60;
const MAX_STEPS = 5;
const MAX_EXIT_SPEED = 9;

// --- Renderer -----------------------------------------------------------------
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.3, 700);
const environment = new LightingSystem(renderer, scene, camera, atmosphere);
let quality = graphics.levels[graphics.default];

// --- World and systems --------------------------------------------------------
const assets = new AssetManager(vehicleSpecs);
await assets.load(models.available);
const world = new WorldMap(worldData, propSpecs);
const water = createWater(world);
scene.add(water);
const pipeline = new RenderPipeline(renderer, scene, camera, environment, new WaterMirror(water, world));
window.addEventListener('resize', () => pipeline.resize());
const colliders = new ColliderGrid();
const bubble = new BubbleLoader(scene, new ChunkBuilder(world, assets, propSpecs), colliders, worldData.bubble, worldData.chunkSize);
const boundary = new BoundarySystem(scene, assets, world, colliders);
const vehicles = new VehicleManager(scene, assets, world, bubble, colliders, vehicleSpecs);
const player = new PlayerController(scene, assets, world, colliders, vehicles);
const rig = new CameraRig(camera, world, colliders);
const input = new InputManager(canvas);
const city = new City({ scene, assets, world, bubble, colliders, vehicles, population, effects });
const ground = new GroundEffects({ scene, assets, world, vehicles, player, city });
let action = null; // Created below, once the HUD exists.
let sandbox = null;
let engine = null;
const hud = new HUDController(document.getElementById('hud'), input, {
  districts: world.districts, graphics, slots: weapons.slots, crew: crewData.order.map((id) => ({ id, label: crewData.members[id].short })),
  onTeleport: teleport, onQuality: setQuality, onLook: setLook, onMessage: flash,
  devActions: {
    '+1 Star': () => { const { wanted } = action; wanted.setStars(Math.min(6, wanted.stars + 1), body().x, body().z); },
    'Clear stars': () => action.wanted.setStars(0),
    'Unlock all weapons': () => { action.combat.unlockAll(); flash('All weapons unlocked'); },
    'Refill health/ammo': () => { action.state.refill(); action.combat.refill(); flash('Refilled'); },
    '+$10,000 Cash': () => { action.state.cash += 10000; },
    'Spawn boat (river)': () => { hud.closeMenus(); spawnBoat(); },
    'Reset / flip car': () => { hud.closeMenus(); resetCar(); },
    'Test Voice': () => testVoice(),
    'Reset Save Data': () => sandbox.erase(),
  },
  devJumps: Object.fromEntries([...missions.order.slice(1).map((id, i) => [`M${i + 1}`, id]), ...missions.order.flatMap((id) => missions.missions[id].choices ?? []).map((id) => [`End ${id.slice(-1).toUpperCase()}`, id])]
    .map(([label, id]) => [label, () => engine.jumpTo(id)])),
  devMissions: {
    'Play Intro + Prologue': () => engine.start('prologue'),
    'Skip Objective': () => engine.skip(),
    'Unlock All (Sandbox)': () => {
      sandbox.unlocks.grantAll();
      action.combat.unlockAll();
      sandbox.save();
      flash('Everyone and everything is unlocked');
    },
    'Open Heist Board (All)': () => {
      const why = engine.heists.openBoard(true);
      if (why) flash(why);
    },
  },
});
action = new ActionLayer(
  { scene, assets, world, colliders, vehicles, city, player, rig, camera, hud },
  { weapons, wanted: wantedData, player: playerData, lines, audio },
  { enter: enterVehicle, leave: leaveVehicle, arriveAt });
action.police.cap = quality.police;
const minimap = new Minimap({
  world, routes: action.routes, frame: document.getElementById('minimap'), canvas: document.querySelector('#minimap canvas'),
  overlay: document.getElementById('full-map'), onToggle: (open) => { action.paused[open ? 'add' : 'delete']('map'); input.clear(); },
});
hud.minimap = minimap;
hud.onWheel = (open) => { action.wheelOpen = open; if (open) input.releaseMouse(); };
hud.onPick = (slot) => action.combat.selectSlot(slot);
hud.wheel.contents = (slot) => {
  const { combat } = action;
  const owned = combat.inSlot(slot);
  if (!owned.length) return null;
  const id = owned.includes(combat.current) ? combat.current : owned[0];
  const { mag, reserve } = combat.owned.get(id);
  const { name, kind } = combat.spec(id);
  return { icon: id, name, ammo: kind === 'melee' ? '' : kind === 'throw' ? `x${mag + reserve}` : `${mag}/${reserve}`, current: id === combat.current };
};
document.getElementById('boot-badge').classList.add('playing');
// Phones differ in which of these counts as a tap. Captured, so no button can swallow it.
for (const type of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(type, unlockAudio, true);

function setQuality(level) {
  quality = level;
  bubble.setFar(level.far);
  environment.setQuality(level);
  setReflections(assets.materials, level.fullEnv);
  setDetail(assets.materials, level);
  city.setQuality(level);
  if (action) action.police.cap = level.police;
  pipeline.setQuality(level);
}

// The other picture settings: 'time', 'haze' and 'bloom'.
function setLook(setting, value) {
  if (setting === 'time') environment.setTime(value);
  else if (setting === 'haze') environment.setHaze(value === 'on');
  else pipeline.setBloom(value === 'on');
}

function body() {
  return player.vehicle?.physics ?? player;
}

// Loads the surroundings of wherever the player now stands.
function arrive(yaw) {
  const { x, z } = body();
  bubble.prime(x, z);
  vehicles.stream(player.vehicle);
  rig.snap(yaw);
  Object.assign(city.view, { dirX: Math.sin(yaw), dirZ: Math.cos(yaw) });
  city.reset(x, z);
  action?.relocate();
}

// Puts the player on the pavement by the road nearest to a point. Used after WASTED and BUSTED.
function arriveAt(x, z) {
  const spot = world.roads.nearestSample(x, z);
  const off = spot.half + 1.5;
  player.place(spot.x + spot.nx * off, spot.z + spot.nz * off, spot.yaw);
  arrive(spot.yaw);
}

function teleport(id) {
  if (player.vehicle?.isBoat) leaveVehicle(); // Boats stay in the water.
  const [x, z] = worldData.districts[id].teleport;
  const spot = world.roads.nearestSample(x, z);
  body().place(spot.x, spot.z, spot.yaw);
  arrive(spot.yaw);
}

// Seats the player in a fresh speedboat on the Solara River.
function spawnBoat() {
  if (player.vehicle) leaveVehicle();
  const def = world.vehicleSpawns.find((s) => s.id === worldData.boatSpawn);
  player.place(def.x, def.z, def.yaw);
  bubble.prime(def.x, def.z);
  vehicles.stream(null);
  const boat = vehicles.vehicles.find((v) => v.def === def);
  vehicles.repair(boat);
  boat.physics.place(def.x, def.z, def.yaw);
  enterVehicle(boat);
  arrive(def.yaw);
}

// Repairs the current vehicle (or the character's own car, when on foot) and sets it upright: cars on the
// nearest road, boats at the river launch.
function resetCar() {
  if (engine.running && !player.vehicle) return; // The story placed the cars.
  const { vehicle } = player;
  if (vehicle?.isBoat) {
    spawnBoat();
    return;
  }
  const car = vehicle ?? vehicles.personal(sandbox.crew.active);
  const { x, z } = body();
  const spot = world.roads.nearestSample(x, z);
  // A few metres up the road if you are standing on that spot.
  const ahead = !vehicle && Math.hypot(spot.x - x, spot.z - z) < 4 ? 6 : 0;
  vehicles.repair(car);
  car.physics.place(spot.x + Math.sin(spot.yaw) * ahead, spot.z + Math.cos(spot.yaw) * ahead, spot.yaw, spot.y);
  if (vehicle) rig.snap(spot.yaw);
  vehicles.stream(vehicle);
}

function enterVehicle(vehicle) {
  player.enter(vehicle);
  hud.setDriving(vehicle);
  action.entered(vehicle);
}

function leaveVehicle() {
  const { vx, vz, speed } = player.vehicle.physics;
  player.exit();
  hud.setDriving(null);
  if (Math.abs(speed) > MAX_EXIT_SPEED) player.knock(vx * 0.6, 3, vz * 0.6, 1.4);
}

function toggleVehicle(near) {
  if (player.vehicle) {
    const { burn, physics } = player.vehicle;
    if (burn >= 0 || Math.abs(physics.speed) < MAX_EXIT_SPEED) leaveVehicle();
    else flash('Slow down to get out');
  } else if (near && player.stun <= 0 && !action.ending) action.take(near);
}

// Plays one line and says what the sound system is doing, to find out why a phone is silent.
function testVoice() {
  const { voice } = action;
  voice.clear();
  voice.left = 0;
  voice.cue('ch1_i_02');
  setTimeout(() => {
    const heard = voice.playing?.source ? 'voice playing' : 'voice NOT playing';
    flash(`${heard} · sound ${getState()} · ${Object.keys(audio).length} clips`);
    flashUntil += 5000;
  }, 1500);
}

let flashText = null;
let flashUntil = 0;
function flash(text) {
  flashText = text;
  flashUntil = performance.now() + 2000;
}

sandbox = new Sandbox(
  { scene, assets, world, colliders, city, player, vehicles, rig, camera, bubble, action, hud, input, minimap },
  { crew: crewData, economy, weapons, unlocks },
  { leave: leaveVehicle, settle: arrive, flash });
arrive(player.yaw);
engine = new MissionEngine(
  { scene, assets, world, colliders, city, player, vehicles, rig, camera, bubble, action, hud, input, minimap, sandbox, environment },
  { ...missions, heists },
  { enter: enterVehicle, leave: leaveVehicle, settle: arrive, arriveAt, flash });
if (sandbox.fresh) engine.start(missions.order[0]);

// --- Loop ---------------------------------------------------------------------
const move = { x: 0, y: 0 };
const drive = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const look = { x: 0, y: 0 };
const target = { x: 0, y: 0, z: 0 };
let boundaryWarning = null;
let district = null;

function step(jump) {
  player.step(STEP, move, input.sprinting, jump, rig.yaw);
  world.time += STEP;
  action.step(STEP);
  sandbox.step(STEP);
  engine.step(STEP);
  city.stepTraffic(STEP, player);
  vehicles.step(STEP, player.vehicle, drive);
  city.step(STEP);
  boundaryWarning = boundary.apply(body(), STEP);
  const physics = player.vehicle?.physics;
  if (!physics) return;
  if (physics.impact > 3) {
    const k = physics.impact / 28;
    rig.addShake(k);
    rig.jolt(physics.impactX * k, k * 0.2, physics.impactZ * k);
  }
  physics.impact = 0;
  if (physics.flooded) {
    leaveVehicle();
    flash('Engine flooded: swim to shore');
  }
}

const chase = { yaw: 0, speed: 0, boat: false, view: null };
function driveView(vehicle) {
  if (!vehicle) return null;
  chase.yaw = vehicle.physics.yaw;
  chase.speed = vehicle.physics.speed;
  chase.boat = vehicle.isBoat;
  chase.view = vehicle.spec.view;
  return chase;
}

function warningText(now) {
  const burn = player.vehicle?.burn ?? -1;
  if (burn >= 0) return `ENGINE FIRE! BAIL OUT: ${Math.ceil(burn)}`;
  if (now < flashUntil) return flashText;
  if (player.vehicle?.physics.inWater) return 'Engine flooding!';
  return boundaryWarning;
}

// Screen position of the locked target, as fractions, or null.
const lockPoint = new THREE.Vector3();
function lockOnScreen() {
  const { target: t } = action.combat;
  if (!t) return null;
  const p = action.combat.targetPoint(t);
  lockPoint.set(p.x, p.y, p.z).project(camera);
  return lockPoint.z < 1 ? { x: (lockPoint.x + 1) / 2, y: (1 - lockPoint.y) / 2 } : null;
}

const mapScene = { x: 0, z: 0, yaw: 0, heading: 0, police: [], witnesses: [], state: 'clear' };
function updateMap(dt) {
  const b = body();
  const { police, witnesses, wanted } = action;
  mapScene.police.length = 0;
  if (wanted.stars) {
    for (const { physics: p } of police.patrolCars()) mapScene.police.push({ x: p.x, z: p.z, yaw: p.yaw });
    for (const o of police.officers) mapScene.police.push({ x: o.x, z: o.z, yaw: o.yaw });
    for (const c of police.choppers) if (!c.gone) mapScene.police.push({ x: c.x, z: c.z, yaw: c.yaw, air: true });
  }
  mapScene.witnesses = witnesses.calls.filter((c) => c.started).map((c) => c.person);
  Object.assign(mapScene, { x: b.x, z: b.z, yaw: rig.yaw, heading: b.yaw, state: wanted.state });
  minimap.update(dt, mapScene);
}

const fpsLabel = document.getElementById('fps');
let last = performance.now();
let accumulator = 0;
let fpsStart = last;
let frames = 0;

renderer.setAnimationLoop((now) => {
  // Clamped, so returning from another tab never replays the missed time.
  const dt = Math.min(Math.max(now - last, 0) / 1000, STEP * MAX_STEPS);
  last = now;

  const near = player.vehicle || action.paused.size ? null : vehicles.nearest(player.x, player.y, player.z, 2.4);
  if (input.take('use') && !action.paused.size) toggleVehicle(near);
  if (input.take('reset')) resetCar();
  if (input.take('wheel')) hud.wheel.toggle();
  if (input.take('map')) minimap.toggle();
  if (input.take('sprintTap')) input.sprintOn = !input.sprintOn;
  let jump = input.take('space');
  input.getMove(move);
  input.getDrive(drive);

  input.takeLook(look);
  action.frame(dt, input, look);
  const away = engine.frame(dt) ?? sandbox.frame(dt, input); // Where the camera is, while it is far from the player.
  accumulator += dt * action.timeScale;
  while (accumulator >= STEP) {
    step(jump);
    jump = false;
    accumulator -= STEP;
  }
  if (jump) input.pressed.add('space'); // No physics step ran this frame, so keep it for the next.
  const alpha = accumulator / STEP;

  const b = body();
  const middle = away ?? b;
  bubble.update(middle.x, middle.z, away ? 7 : 1);
  vehicles.stream(player.vehicle);
  vehicles.render(alpha, camera, now / 1000, dt * action.timeScale);
  player.render(alpha, dt * action.timeScale);

  for (const k of ['x', 'y', 'z']) target[k] = b.prev[k] + (b[k] - b.prev[k]) * alpha;
  const { combat } = action;
  if (!engine.cutscene.playing && !sandbox.moveCamera(dt)) rig.update(dt, look, target, driveView(player.vehicle), combat.ads ? { zoom: combat.spec(combat.active).zoom ?? 0 } : null, player.crouching);
  sandbox.crew.blend(dt);
  city.setView(camera, rig.yaw);
  city.render(alpha, dt * action.timeScale, camera, canvas.height);
  action.render(alpha, dt * action.timeScale);
  sandbox.render(now / 1000);
  engine.render(now / 1000);
  ground.render(alpha, dt * action.timeScale, camera, canvas.height);
  environment.update(dt * action.timeScale, dt);
  if (away) environment.follow(away.x, away.z);
  else environment.follow(target.x, target.z);

  hud.setNearbyVehicle(player.vehicle ? null : near?.name ?? null);
  hud.setToggles({ sprint: input.sprintOn, crouch: player.crouching, ads: combat.ads, focus: action.focus.active, detonate: combat.armed });
  hud.setReticle(combat.ads || (combat.recent > 0 && !player.vehicle), lockOnScreen(), combat.head > 0.5, now - (combat.hitAt ?? -999) < 90);
  updateMap(dt);
  if (player.vehicle) hud.setSpeed(player.vehicle.physics.speed);
  hud.setWarning(warningText(now));
  const here = world.getDistrictAt(b.x, b.z);
  if (here && here !== district && !away) {
    district = here;
    if (!engine.running) hud.showDistrict(here.name);
  }

  pipeline.render(dt, action.focus.active);

  frames++;
  if (now - fpsStart >= 500) {
    fpsLabel.textContent = `${Math.round((frames * 1000) / (now - fpsStart))} FPS`;
    fpsStart = now;
    frames = 0;
  }
});
