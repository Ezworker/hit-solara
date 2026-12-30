import { installErrorConsole } from './ui/ErrorConsole.js';

installErrorConsole();

// Imported dynamically so load and syntax failures reach the Error Console.
const THREE = await import('three');
const [
  { AssetManager }, { BubbleLoader }, { ColliderGrid }, { InputManager },
  { WorldMap }, { ChunkBuilder }, { BoundarySystem }, { createEnvironment },
  { VehicleManager }, { PlayerController }, { CameraRig }, { HUDController },
  { City }, { unlockAudio },
] = await Promise.all([
  import('./core/AssetManager.js'), import('./core/BubbleLoader.js'), import('./core/Collision.js'), import('./core/InputManager.js'),
  import('./world/WorldMap.js'), import('./world/ChunkBuilder.js'), import('./world/BoundarySystem.js'), import('./world/Environment.js'),
  import('./entities/VehicleManager.js'), import('./entities/PlayerController.js'), import('./entities/CameraRig.js'), import('./ui/HUDController.js'),
  import('./gameplay/City.js'), import('./core/Sfx.js'),
]);

async function loadJson(name) {
  const response = await fetch(`./data/${name}.json`);
  if (!response.ok) throw new Error(`Could not load data/${name}.json (${response.status})`);
  return response.json();
}
const [worldData, vehicleSpecs, models, propSpecs, population, graphics] = await Promise.all(
  ['world', 'vehicles', 'models', 'props', 'population', 'graphics'].map(loadJson));

const STEP = 1 / 60;
const MAX_STEPS = 5;
const MAX_EXIT_SPEED = 9;

// --- Renderer -----------------------------------------------------------------
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.3, 700);
const environment = createEnvironment(scene, worldData);
let quality = graphics.levels[graphics.default];

function resize() {
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width || !height) return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatio));
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// --- World and systems --------------------------------------------------------
const assets = new AssetManager(vehicleSpecs);
await assets.load(models.available);
const world = new WorldMap(worldData);
const colliders = new ColliderGrid();
const bubble = new BubbleLoader(scene, new ChunkBuilder(world, assets, propSpecs), colliders, worldData.bubble, worldData.chunkSize);
const boundary = new BoundarySystem(scene, assets, world, colliders);
const vehicles = new VehicleManager(scene, assets, world, bubble, colliders, vehicleSpecs);
const player = new PlayerController(scene, assets, world, colliders, vehicles);
const rig = new CameraRig(camera, world, colliders);
const input = new InputManager(canvas);
const city = new City({ scene, assets, world, bubble, colliders, vehicles, population, onBlast });
const hud = new HUDController(document.getElementById('hud'), input, world.districts, graphics, {
  onTeleport: teleport, onReset: resetCar, onBoat: spawnBoat, onQuality: setQuality, onMessage: flash,
});
for (const type of ['pointerup', 'keydown']) window.addEventListener(type, unlockAudio);

function setQuality(level) {
  quality = level;
  bubble.setFar(level.far);
  environment.setQuality(level);
  city.setQuality(level);
  resize();
}

function body() {
  return player.vehicle?.physics ?? player;
}

function arrive(yaw) {
  const { x, z } = body();
  bubble.prime(x, z);
  vehicles.stream(player.vehicle);
  rig.snap(yaw);
  Object.assign(city.view, { dirX: Math.sin(yaw), dirZ: Math.cos(yaw) });
  city.reset(x, z);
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

// Repairs the current vehicle (or Mathew's car, when on foot) and sets it upright: cars on the
// nearest road, boats at the river launch.
function resetCar() {
  const { vehicle } = player;
  if (vehicle?.isBoat) {
    spawnBoat();
    return;
  }
  const car = vehicle ?? vehicles.vehicles.find((v) => v.def?.keep);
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
  city.carJack(vehicle, player.x, player.z);
  player.enter(vehicle);
  hud.setDriving(vehicle);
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
  } else if (near && player.stun <= 0) enterVehicle(near);
}

function onBlast(x, z, vehicle) {
  const d = Math.hypot(player.x - x, player.z - z);
  if (player.vehicle === vehicle) {
    leaveVehicle();
    player.knock((Math.random() - 0.5) * 8, 8, (Math.random() - 0.5) * 8, 2.6);
  } else if (!player.vehicle && d < population.damage.blastRadius) {
    const k = 9 / Math.max(1, d);
    player.knock((player.x - x) * k, 6, (player.z - z) * k, 2);
  }
  const b = body();
  rig.addShake(1.1 - Math.hypot(b.x - x, b.z - z) / 60);
}

let flashText = null;
let flashUntil = 0;
function flash(text) {
  flashText = text;
  flashUntil = performance.now() + 2000;
}

player.place(worldData.playerSpawn.x, worldData.playerSpawn.z, worldData.playerSpawn.yaw);
arrive(worldData.playerSpawn.yaw);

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
  city.stepTraffic(STEP, player);
  vehicles.step(STEP, player.vehicle, drive);
  city.step(STEP);
  boundaryWarning = boundary.apply(body(), STEP);
  const physics = player.vehicle?.physics;
  if (!physics) return;
  if (physics.impact > 3) rig.addShake(physics.impact / 28);
  physics.impact = 0;
  if (physics.flooded) {
    leaveVehicle();
    flash('Engine flooded: swim to shore');
  }
}

const chase = { yaw: 0, speed: 0, boat: false };
function driveView(vehicle) {
  if (!vehicle) return null;
  chase.yaw = vehicle.physics.yaw;
  chase.speed = vehicle.physics.speed;
  chase.boat = vehicle.isBoat;
  return chase;
}

function warningText(now) {
  const burn = player.vehicle?.burn ?? -1;
  if (burn >= 0) return `ENGINE FIRE! BAIL OUT: ${Math.ceil(burn)}`;
  if (now < flashUntil) return flashText;
  if (player.vehicle?.physics.inWater) return 'Engine flooding!';
  return boundaryWarning;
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

  const near = player.vehicle ? null : vehicles.nearest(player.x, player.y, player.z, 2.4);
  if (input.take('use')) toggleVehicle(near);
  if (input.take('reset')) resetCar();
  if (input.take('sprintTap')) input.sprintOn = !input.sprintOn;
  let jump = input.take('space');
  input.getMove(move);
  input.getDrive(drive);

  accumulator += dt;
  while (accumulator >= STEP) {
    step(jump);
    jump = false;
    accumulator -= STEP;
  }
  if (jump) input.pressed.add('space'); // No physics step ran this frame, so keep it for the next.
  const alpha = accumulator / STEP;

  const b = body();
  bubble.update(b.x, b.z);
  vehicles.stream(player.vehicle);
  vehicles.render(alpha, camera, now / 1000);
  player.render(alpha, dt);

  for (const k of ['x', 'y', 'z']) target[k] = b.prev[k] + (b[k] - b.prev[k]) * alpha;
  rig.update(dt, input.takeLook(look), target, driveView(player.vehicle));
  city.setView(camera, rig.yaw);
  city.render(alpha, dt, camera, canvas.height);
  environment.follow(target.x, target.z);

  hud.setNearbyVehicle(player.vehicle ? null : near?.name ?? null);
  hud.setSprint(input.sprintOn);
  if (player.vehicle) hud.setSpeed(player.vehicle.physics.speed);
  hud.setWarning(warningText(now));
  const here = world.getDistrictAt(b.x, b.z);
  if (here && here !== district) {
    district = here;
    hud.showDistrict(here.name);
  }

  renderer.render(scene, camera);

  frames++;
  if (now - fpsStart >= 500) {
    fpsLabel.textContent = `${Math.round((frames * 1000) / (now - fpsStart))} FPS`;
    fpsStart = now;
    frames = 0;
  }
});
