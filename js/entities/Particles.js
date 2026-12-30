// Every effect in the game shares one fixed pool of soft round points, drawn in one call.
import * as THREE from 'three';
import { U } from '../core/SharedUniforms.js';

const MAX = 800;

// life [min, max], size [start, end], speed: random spread, rise: extra upward speed,
// gravity, drag, colours blended over life, alpha at birth, glow: makes its own light (others need daylight).
const KINDS = {
  spark: { life: [0.25, 0.6], size: [0.16, 0.04], speed: 7, rise: 3, gravity: 14, drag: 0.5, from: '#fff1b0', to: '#ff7a1a', alpha: 1, glow: 3 },
  steam: { life: [0.9, 1.7], size: [0.4, 1.7], speed: 0.5, rise: 1.7, gravity: -0.4, drag: 0.8, from: '#f4f6f7', to: '#cfd5d8', alpha: 0.45 },
  smoke: { life: [1.2, 2.2], size: [0.6, 2.7], speed: 0.7, rise: 2.4, gravity: -0.5, drag: 0.7, from: '#2a2624', to: '#4a4644', alpha: 0.65 },
  fire: { life: [0.3, 0.65], size: [0.85, 0.2], speed: 0.8, rise: 2.8, gravity: -1, drag: 0.6, from: '#ffd94a', to: '#f0430e', alpha: 0.9, glow: 2.4 },
  flash: { life: [0.09, 0.14], size: [4.2, 2], speed: 0, rise: 0, gravity: 0, drag: 0, from: '#fffbe8', to: '#ffd27a', alpha: 1, glow: 4 },
  blast: { life: [0.22, 0.55], size: [0.9, 2.1], speed: 8.5, rise: 3.6, gravity: -2, drag: 4, from: '#ffe9a6', to: '#e2470f', alpha: 0.9, glow: 3 },
  soot: { life: [1.1, 2.6], size: [0.9, 3.4], speed: 5, rise: 4.4, gravity: -1.1, drag: 2, from: '#4a3a30', to: '#6a6563', alpha: 0.55 },
  ember: { life: [0.6, 1.4], size: [0.2, 0.07], speed: 12, rise: 8, gravity: 13, drag: 0.6, from: '#ffe08a', to: '#e2470f', alpha: 1, glow: 3 },
  muzzle: { life: [0.03, 0.06], size: [0.55, 0.3], speed: 0.4, rise: 0, gravity: 0, drag: 0, from: '#fff6cf', to: '#ffb13d', alpha: 1, glow: 4 },
  shell: { life: [0.5, 0.8], size: [0.07, 0.07], speed: 0.6, rise: 2.6, gravity: 13, drag: 0.2, from: '#e2b04a', to: '#b98a34', alpha: 1 },
  dust: { life: [0.25, 0.5], size: [0.12, 0.5], speed: 0.9, rise: 0.9, gravity: 1, drag: 2, from: '#c9bda6', to: '#a59a86', alpha: 0.7 },
  wound: { life: [0.2, 0.4], size: [0.12, 0.2], speed: 1.6, rise: 0.8, gravity: 7, drag: 1, from: '#a5202a', to: '#6e141c', alpha: 0.85 },
  beacon_r: { life: [0.12, 0.16], size: [1.3, 0.9], speed: 0, rise: 0, gravity: 0, drag: 0, from: '#ff3a30', to: '#ff1a10', alpha: 0.75, glow: 3.5 },
  beacon_b: { life: [0.12, 0.16], size: [1.3, 0.9], speed: 0, rise: 0, gravity: 0, drag: 0, from: '#4a86ff', to: '#1f5cff', alpha: 0.75, glow: 3.5 },
  geyser: { life: [1.1, 1.6], size: [0.45, 1], speed: 0.9, rise: 11.5, gravity: 14, drag: 0.1, from: '#f3fdff', to: '#8fdcec', alpha: 0.75 },
  wake: { life: [0.6, 1.2], size: [0.5, 1.7], speed: 1.3, rise: 2.2, gravity: 7, drag: 0.7, from: '#ffffff', to: '#d7f2f5', alpha: 0.75 },
  splinter: { life: [0.5, 1], size: [0.18, 0.1], speed: 5, rise: 3.5, gravity: 14, drag: 0.4, from: '#a57f52', to: '#6b4d30', alpha: 1 },
  lamp: { life: [0.18, 0.22], size: [0.55, 0.4], speed: 0, rise: 0, gravity: 0, drag: 0, from: '#ffc02e', to: '#ff9a00', alpha: 0.95, glow: 2.5 },
};
for (const k of Object.values(KINDS)) {
  k.a = new THREE.Color(k.from).toArray();
  k.b = new THREE.Color(k.to).toArray();
}

const VERTEX = `
  attribute float size;
  attribute vec4 tint;
  uniform float scale;
  varying vec4 vTint;
  void main() {
    vTint = tint;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * scale / max(0.1, -view.z);
    gl_Position = projectionMatrix * view;
  }`;
const FRAGMENT = `
  varying vec4 vTint;
  void main() {
    float edge = 1.0 - smoothstep(0.25, 0.5, length(gl_PointCoord - 0.5));
    if (edge * vTint.a < 0.01) discard;
    gl_FragColor = vec4(vTint.rgb, vTint.a * edge);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class Particles {
  constructor(scene) {
    this.live = 0; // Live particles always fill slots 0..live-1.
    this.items = Array.from({ length: MAX }, () => ({ kind: null, age: 0, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, scale: 1 }));
    const g = new THREE.BufferGeometry();
    const attribute = (name, n) => {
      const a = new THREE.BufferAttribute(new Float32Array(MAX * n), n).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.position = attribute('position', 3);
    this.size = attribute('size', 1);
    this.tint = attribute('tint', 4);
    this.material = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 400 } }, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    scene.add(this.points);
  }

  // vx, vy, vz: velocity shared by the whole burst.
  emit(name, count, x, y, z, vx = 0, vy = 0, vz = 0, scale = 1) {
    const k = KINDS[name];
    for (let n = 0; n < count && this.live < MAX; n++) {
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
    }
  }

  update(dt, camera, pixelHeight) {
    this.points.visible = this.live > 0;
    if (!this.live) return;
    this.material.uniforms.scale.value = pixelHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const { items, position, size, tint } = this;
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
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.age / p.life;
      position.setXYZ(i, p.x, p.y, p.z);
      size.setX(i, (k.size[0] + (k.size[1] - k.size[0]) * t) * p.scale);
      const light = k.glow ?? day;
      tint.setXYZW(i, (k.a[0] + (k.b[0] - k.a[0]) * t) * light, (k.a[1] + (k.b[1] - k.a[1]) * t) * light, (k.a[2] + (k.b[2] - k.a[2]) * t) * light, k.alpha * (1 - t * t));
    }
    for (const a of [position, size, tint]) a.needsUpdate = true;
    this.points.geometry.setDrawRange(0, this.live);
  }
}
