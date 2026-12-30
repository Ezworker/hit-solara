// Every effect in the game shares one fixed pool of camera-facing sprites, drawn in one call. Nothing is allocated
// while playing. What each kind looks like and how it moves is in data/particles.json.
import * as THREE from 'three';
import { CELLS, particleAtlas } from './ParticleAtlas.js';
import { U } from './SharedUniforms.js';

const MAX = 1400;
const REACH = 150; // Nothing is emitted farther from the camera than this.

const VERTEX = `
  attribute float size;
  attribute vec4 tint;
  attribute vec4 look; // atlas cell x, cell y, rotation, share of added light
  uniform float scale;
  varying vec4 vTint;
  varying vec4 vLook;
  varying vec2 vTurn;
  void main() {
    vTint = tint;
    vLook = vec4(look.xy, look.w, 0.0);
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * scale / max(0.1, -view.z);
    gl_Position = projectionMatrix * view;
    vTurn = vec2(cos(look.z), sin(look.z));
    // Big soft sprites fade before they fill the screen.
    vTint.a *= smoothstep(0.3, 1.4, -view.z);
  }`;
// Colour is multiplied by alpha here, so smoke covers what is behind it and sparks add to it in the same draw call.
const FRAGMENT = `
  uniform sampler2D atlas;
  varying vec4 vTint;
  varying vec4 vLook;
  varying vec2 vTurn;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    p = vec2(p.x * vTurn.x - p.y * vTurn.y, p.x * vTurn.y + p.y * vTurn.x);
    if (max(abs(p.x), abs(p.y)) > 0.49) discard;
    vec4 sprite = texture2D(atlas, (vLook.xy + p + 0.5) / 4.0);
    float a = sprite.a * vTint.a;
    if (a < 0.008) discard;
    gl_FragColor = vec4(vTint.rgb * sprite.rgb, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vLook.z * 0.7));
  }`;

export class ParticleSystem {
  // ground(x, z, y): height of whatever is below, for sprites that bounce or settle.
  constructor(scene, { kinds, wind }, ground) {
    this.ground = ground;
    this.wind = wind;
    this.kinds = Object.fromEntries(Object.entries(kinds).map(([name, k]) => [name, {
      spin: 0, add: 0, fadeIn: 0, bounce: 0, wind: 0, sway: 0, align: false, rest: false, glow: 0, ...k,
      a: new THREE.Color(k.from).toArray(), b: new THREE.Color(k.to).toArray(), at: CELLS[k.cell],
    }]));
    this.budget = MAX;
    this.live = 0; // Live particles always fill slots 0..live-1.
    this.time = 0;
    this.eye = { x: 0, z: 0 };
    this.items = Array.from({ length: MAX }, () => ({ kind: null, age: 0, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, scale: 1, turn: 0, spin: 0, floor: -1e4, phase: 0 }));
    const g = new THREE.BufferGeometry();
    const attribute = (name, n) => {
      const a = new THREE.BufferAttribute(new Float32Array(MAX * n), n).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.position = attribute('position', 3);
    this.size = attribute('size', 1);
    this.tint = attribute('tint', 4);
    this.look = attribute('look', 4);
    this.material = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 400 }, atlas: { value: particleAtlas() } }, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, // The picture's alpha says what may bloom.
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    scene.add(this.points);
  }

  setBudget(count) {
    this.budget = Math.min(MAX, count);
  }

  // Share of the budget in use, so background effects can step aside for the action.
  get load() { return this.live / this.budget; }

  // vx, vy, vz: velocity shared by the whole burst.
  emit(name, count, x, y, z, vx = 0, vy = 0, vz = 0, scale = 1) {
    if (Math.abs(x - this.eye.x) + Math.abs(z - this.eye.z) > REACH * 1.4) return;
    const k = this.kinds[name];
    const floor = k.bounce || k.rest ? this.ground(x, z, y + 0.4) + 0.02 : -1e4;
    for (let n = 0; n < count && this.live < this.budget; n++) {
      const p = this.items[this.live++];
      const angle = Math.random() * Math.PI * 2;
      const spread = Math.random() * k.speed;
      p.kind = k;
      p.age = 0;
      p.life = k.life[0] + Math.random() * (k.life[1] - k.life[0]);
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = vx + Math.cos(angle) * spread;
      p.vz = vz + Math.sin(angle) * spread;
      p.vy = vy + k.rise * (0.6 + Math.random() * 0.6);
      p.scale = scale;
      p.turn = angle;
      p.spin = (Math.random() - 0.5) * 2 * k.spin;
      p.floor = floor;
      p.phase = angle;
    }
  }

  clear() {
    this.live = 0;
  }

  update(dt, camera, pixelHeight) {
    this.eye.x = camera.position.x;
    this.eye.z = camera.position.z;
    this.points.visible = this.live > 0;
    if (!this.live) return;
    this.time += dt;
    this.material.uniforms.scale.value = pixelHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const { items, position, size, tint, look, wind, time } = this;
    const m = camera.matrixWorld.elements; // Columns 0 and 1: right and up, to point streaks along their path.
    const day = U.uUnlit.value;
    for (let i = 0; i < this.live; i++) {
      const p = items[i];
      p.age += dt;
      if (p.age >= p.life) {
        items[i] = items[--this.live];
        items[this.live] = p;
        i--;
        continue;
      }
      const { kind: k } = p;
      const drag = Math.exp(-k.drag * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * drag - k.gravity * dt;
      const flutter = k.sway ? Math.sin(time * 2.1 + p.phase * 3) * k.sway : 0;
      p.x += (p.vx + wind[0] * k.wind + flutter) * dt;
      p.y += p.vy * dt;
      p.z += (p.vz + wind[1] * k.wind + flutter * 0.6) * dt;
      if (p.y < p.floor) {
        p.y = p.floor;
        if (k.rest) p.vx = p.vy = p.vz = p.spin = 0;
        else {
          p.vy = -p.vy * k.bounce;
          p.vx *= 0.55;
          p.vz *= 0.55;
          p.spin *= 0.5;
        }
      }
      p.turn += p.spin * dt;
      const t = p.age / p.life;
      let { turn } = p;
      if (k.align) turn = Math.atan2(p.vx * m[4] + p.vy * m[5] + p.vz * m[6], p.vx * m[0] + p.vy * m[1] + p.vz * m[2]);
      position.setXYZ(i, p.x, p.y, p.z);
      size.setX(i, (k.size[0] + (k.size[1] - k.size[0]) * t) * p.scale);
      const light = k.glow || day;
      const alpha = k.alpha * (1 - t * t) * (t < k.fadeIn ? t / k.fadeIn : 1);
      tint.setXYZW(i, (k.a[0] + (k.b[0] - k.a[0]) * t) * light, (k.a[1] + (k.b[1] - k.a[1]) * t) * light, (k.a[2] + (k.b[2] - k.a[2]) * t) * light, alpha);
      look.setXYZW(i, k.at[0], k.at[1], turn, k.add);
    }
    for (const a of [position, size, tint, look]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.live * a.itemSize);
      a.needsUpdate = true;
    }
    this.points.geometry.setDrawRange(0, this.live);
  }
}
