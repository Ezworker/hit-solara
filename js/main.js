import { installErrorConsole } from './ui/ErrorConsole.js';

installErrorConsole();

// Imported dynamically so load and syntax failures reach the Error Console.
const THREE = await import('three');
const [
  { AssetManager }, { BubbleLoader }, { ColliderGrid }, { InputManager },
  { WorldMap }, { ChunkBuilder }, { BoundarySystem }, { createEnvironment },
  { VehicleManager }, { PlayerController }, { CameraRig }, { HUDController },
] = await Promise.all([
  import('./core/AssetManager.js'), import('./core/BubbleLoader.js'), import('./core/Collision.js'), import('./core/InputManager.js'),
  import('./world/WorldMap.js'), import('./world/ChunkBuilder.js'), import('./world/BoundarySystem.js'), import('./world/Environment.js'),
  import('./entities/VehicleManager.js'), import('./entities/PlayerController.js'), import('./entities/CameraRig.js'), import('./ui/HUDController.js'),
]);

async function loadJson(name) {
  const response = await fetch(`./data/${name}.json`);
  if (!response.ok) throw new Error(`Could not load data/${name}.json (${response.status})`);
  return response.json();
}
const [worldData, vehicleSpecs, models] = await Promise.all(['world', 'vehicles', 'models'].map(loadJson));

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

function resize() {
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width || !height) return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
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
const bubble = new BubbleLoader(scene, new ChunkBuilder(world, assets), colliders, worldData.bubble, worldData.chunkSize);
const boundary = new BoundarySystem(scene, assets, world, colliders);
const vehicles = new VehicleManager(scene, assets, world, bubble, colliders, vehicleSpecs);
const player = new PlayerController(scene, assets, world, colliders, vehicles);
const rig = new CameraRig(camera, world, colliders);
const input = new InputManager(canvas);
const hud = new HUDController(document.getElementById('hud'), input, world.districts, { onTeleport: teleport, onReset: resetCar });

const body = () => player.vehicle?.physics ?? player;
let district = null;

function arrive(yaw) {
  const { x, z } = body();
  bubble.prime(x, z);
  vehicles.stream(player.vehicle);
  rig.snap(yaw);
}

function teleport(id) {
  const [x, z] = worldData.districts[id].teleport;
  const spot = world.roads.nearestSample(x, z);
  body().place(spot.x, spot.z, spot.yaw);
  arrive(spot.yaw);
}

// Puts the current car (or Mathew's, when on foot) upright: on the road, or beside the player.
function resetCar() {
  if (player.vehicle) {
    const { physics } = player.vehicle;
    const spot = world.roads.nearestSample(physics.x, physics.z);
    physics.place(spot.x, spot.z, spot.yaw, spot.y);
    arrive(spot.yaw);
    return;
  }
  const own = vehicles.vehicles.find((v) => v.def.keep);
  const spot = world.roads.nearestSample(player.x, player.z);
  // A few metres up the road if you are standing on that spot.
  const ahead = Math.hypot(spot.x - player.x, spot.z - player.z) < 4 ? 6 : 0;
  own.physics.place(spot.x + Math.sin(spot.yaw) * ahead, spot.z + Math.cos(spot.yaw) * ahead, spot.yaw);
  vehicles.stream(null);
}

function leaveVehicle() {
  player.exit();
  hud.setDriving(false);
}

function toggleVehicle(near) {
  if (player.vehicle) {
    if (Math.abs(player.vehicle.physics.speed) < MAX_EXIT_SPEED) leaveVehicle();
    else flash('Slow down to get out');
  } else if (near) {
    player.enter(near);
    hud.setDriving(true);
  }
}

let flashText = null;
let flashUntil = 0;
function flash(text) {
  flashText = text;
  flashUntil = performance.now() + 1500;
}

player.place(worldData.playerSpawn.x, worldData.playerSpawn.z, worldData.playerSpawn.yaw);
arrive(worldData.playerSpawn.yaw);

// --- Loop ---------------------------------------------------------------------
const move = { x: 0, y: 0 };
const drive = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const look = { x: 0, y: 0 };
const target = { x: 0, y: 0, z: 0 };
let boundaryWarning = null;

function step(jump) {
  player.step(STEP, move, input.sprinting, jump, rig.yaw);
  vehicles.step(STEP, player.vehicle, drive);
  boundaryWarning = boundary.apply(body(), STEP);
  const physics = player.vehicle?.physics;
  if (!physics) return;
  if (physics.impact > 3) rig.addShake(physics.impact / 28);
  physics.impact = 0;
  if (physics.dead) {
    leaveVehicle();
    flash('Engine flooded: swim to shore');
  }
}

function warningText(now) {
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
  vehicles.render(alpha);
  player.render(alpha, dt);

  for (const k of ['x', 'y', 'z']) target[k] = b.prev[k] + (b[k] - b.prev[k]) * alpha;
  rig.update(dt, input.takeLook(look), target, player.vehicle?.physics ?? null);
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
