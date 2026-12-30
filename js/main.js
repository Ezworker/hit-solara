import { installErrorConsole } from './ui/ErrorConsole.js';

installErrorConsole();

// Imported dynamically so a failed CDN load reaches the Error Console.
const THREE = await import('three');

const canvas = document.getElementById('game-canvas');
const fpsLabel = document.getElementById('fps');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true;

const SKY = 0x8fc7e8;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 30, 90);

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
camera.position.set(4, 3.2, 6);
camera.lookAt(0, 1, 0);

scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x8a7a5c, 1.2));
const sun = new THREE.DirectionalLight(0xfff0d0, 3);
sun.position.set(6, 10, 4);
sun.castShadow = true;
scene.add(sun);

// One repeating tile per metre. Mipmaps keep distant lines from shimmering.
function createGridTexture(repeats) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 128;
  const ctx = tile.getContext('2d');
  ctx.fillStyle = '#c9b98f';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#7d7152';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, 128, 128);

  const texture = new THREE.CanvasTexture(tile);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeats, repeats);
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  new THREE.MeshStandardMaterial({ map: createGridTexture(200), roughness: 1 }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const cube = new THREE.Mesh(
  new THREE.BoxGeometry(1.6, 1.6, 1.6),
  new THREE.MeshStandardMaterial({ color: 0xff7a4d, roughness: 0.5 }),
);
cube.position.y = 1.6;
cube.castShadow = true;
scene.add(cube);

function resize() {
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width || !height) return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

let lastTime = performance.now();
let fpsStart = lastTime;
let frames = 0;

renderer.setAnimationLoop((now) => {
  const delta = Math.min(Math.max(now - lastTime, 0) / 1000, 0.1);
  lastTime = now;

  cube.rotation.x += delta * 0.4;
  cube.rotation.y += delta * 0.8;
  renderer.render(scene, camera);

  frames++;
  if (now - fpsStart >= 500) {
    fpsLabel.textContent = `${Math.round((frames * 1000) / (now - fpsStart))} FPS`;
    fpsStart = now;
    frames = 0;
  }
});
