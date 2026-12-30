// Boot shell. Error capture is installed first; Three.js is then loaded with a
// dynamic import so that even a failed CDN load shows up in the Error Console.

const MAX_LOG_ENTRIES = 100;
const MAX_PIXEL_RATIO = 2;

const $ = (id) => document.getElementById(id);

installErrorConsole();
boot();

function installErrorConsole() {
  const toggle = $('err-toggle');
  const panel = $('err-panel');
  const log = $('err-log');
  let count = 0;

  const updateToggle = () => {
    toggle.textContent = count ? `ERR ${count}` : 'ERR';
    toggle.classList.toggle('has-errors', count > 0);
  };

  const report = (text) => {
    const entry = document.createElement('pre');
    entry.textContent = `[${new Date().toLocaleTimeString()}] ${text}`;
    log.prepend(entry);
    if (log.childElementCount > MAX_LOG_ENTRIES) log.lastElementChild.remove();
    count++;
    updateToggle();
  };

  // Safari stacks omit the message, so add it when it is missing.
  const describe = (value) => {
    if (!(value instanceof Error)) return String(value);
    const title = `${value.name}: ${value.message}`;
    const stack = value.stack ?? '';
    return stack.includes(value.message) ? stack : `${title}\n${stack}`;
  };

  window.onerror = (message, source, line, column, error) => {
    report(`${error ? describe(error) : message}\nat ${source}:${line}:${column}`);
  };

  window.addEventListener('unhandledrejection', (event) => {
    report(`Unhandled rejection: ${describe(event.reason)}`);
  });

  // Three.js reports shader and WebGL problems through console.error.
  const consoleError = console.error;
  console.error = (...args) => {
    consoleError.apply(console, args);
    report(args.map(describe).join(' '));
  };

  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
  });

  $('err-clear').addEventListener('click', () => {
    log.replaceChildren();
    count = 0;
    updateToggle();
  });
}

async function boot() {
  try {
    const THREE = await import('three');
    startScene(THREE);
  } catch (error) {
    $('fps').textContent = 'Boot failed, tap ERR';
    throw error; // Reaches the Error Console as an unhandled rejection.
  }
}

function startScene(THREE) {
  const mount = $('game');

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  mount.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8ec5e8);
  scene.fog = new THREE.Fog(0x8ec5e8, 30, 90);

  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
  camera.position.set(5, 4, 7);
  camera.lookAt(0, 1, 0);

  scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x6b5d45, 1.2));
  const sun = new THREE.DirectionalLight(0xfff0d0, 3);
  sun.position.set(6, 10, 4);
  sun.castShadow = true;
  scene.add(sun);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshStandardMaterial({ map: createGridTexture(THREE, 200, renderer) }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const cube = new THREE.Mesh(
    new THREE.BoxGeometry(2, 2, 2),
    new THREE.MeshStandardMaterial({ color: 0xff7a45, roughness: 0.5 }),
  );
  cube.position.y = 1.6;
  cube.castShadow = true;
  scene.add(cube);

  const resize = () => {
    const width = mount.clientWidth;
    const height = mount.clientHeight;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera); // Resizing clears the canvas; avoid a blank flash.
  };
  new ResizeObserver(resize).observe(mount);
  resize();

  const tickFps = createFpsCounter($('fps'));
  let last = performance.now();

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const delta = Math.min((now - last) / 1000, 0.1);
    last = now;
    cube.rotation.y += delta * 0.8;
    renderer.render(scene, camera);
    tickFps(now);
  });
}

// One tile per metre. A mipmapped texture shimmers less on phones than line geometry.
function createGridTexture(THREE, tiles, renderer) {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#7d8790';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#46525d';
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(tiles, tiles);
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}

function createFpsCounter(element) {
  let frames = 0;
  let since = performance.now();
  return (now) => {
    frames++;
    const elapsed = now - since;
    if (elapsed < 500) return;
    element.textContent = `${Math.round((frames * 1000) / elapsed)} FPS`;
    frames = 0;
    since = now;
  };
}
