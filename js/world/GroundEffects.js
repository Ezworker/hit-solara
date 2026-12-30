// What moving things do to the ground and the dark: a contact shadow under every vehicle and person, headlight
// pools on the road, and glowing lamps. Reads positions only, never changes them.
import * as THREE from 'three';
import { U } from '../core/SharedUniforms.js';

const MAX = 110;
const LAMPS = 200;
const NEAR = 130;
const HEAD = [1, 0.9, 0.7];
const TAIL = [1, 0.06, 0.03];

const VERTEX = `
  attribute vec2 kind; // strength, squareness
  varying vec2 vAt; varying vec2 vKind; varying float vFar;
  void main() {
    vAt = position.xz * 2.0;
    vKind = kind;
    vec4 view = viewMatrix * instanceMatrix * vec4(position, 1.0);
    vFar = -view.z;
    gl_Position = projectionMatrix * view;
  }`;
const SHADOW = `
  varying vec2 vAt; varying vec2 vKind; varying float vFar;
  void main() {
    vec2 q = abs(vAt);
    float box = (1.0 - smoothstep(0.45, 1.0, q.x)) * (1.0 - smoothstep(0.62, 1.0, q.y));
    float spot = 1.0 - smoothstep(0.1, 1.0, length(vAt));
    float a = mix(spot, box, vKind.y) * vKind.x * (1.0 - smoothstep(90.0, 130.0, vFar));
    gl_FragColor = vec4(0.0, 0.0, 0.0, a);
  }`;
// Added light skips the colour space step, or it gets hard edges when drawn straight to the screen on Low.
const BEAM = `
  varying vec2 vAt; varying vec2 vKind; varying float vFar;
  void main() {
    float along = vAt.y * 0.5 + 0.5; // 0 at the bumper.
    float wide = abs(vAt.x) / (0.3 + along * 0.7);
    float two = exp(-pow((abs(vAt.x) - 0.2 - along * 0.12) * 4.5, 2.0));
    float a = (1.0 - smoothstep(0.3, 1.0, wide)) * smoothstep(0.0, 0.1, along) * pow(1.0 - along, 1.5) * (0.55 + 0.6 * two);
    gl_FragColor = vec4(vec3(1.0, 0.88, 0.66) * a * vKind.x * (1.0 - smoothstep(80.0, 130.0, vFar)), 1.0);
    #include <tonemapping_fragment>
  }`;

// Flat squares on the ground, one draw call for all of them.
class Decals {
  constructor(scene, fragmentShader, options) {
    const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.kind = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('kind', this.kind);
    this.mesh = new THREE.InstancedMesh(geometry, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, ...options,
    }), MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  add(x, y, z, pitch, yaw, roll, w, d, strength, square) {
    const i = this.mesh.count;
    if (i >= MAX) return;
    euler.set(pitch, yaw, roll);
    this.mesh.setMatrixAt(i, matrix.compose(place.set(x, y, z), turn.setFromEuler(euler), size.set(w, 1, d)));
    this.kind.setXY(i, strength, square);
    this.mesh.count++;
  }

  begin() { this.mesh.count = 0; }

  end() {
    this.mesh.visible = this.mesh.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.kind.needsUpdate = true;
  }
}

// Soft round glows at headlights and tail lights.
class Lamps {
  constructor(scene) {
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(LAMPS * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.light = new THREE.BufferAttribute(new Float32Array(LAMPS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.position);
    g.setAttribute('light', this.light);
    this.scale = { value: 400 };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { scale: this.scale }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec4 light; uniform float scale; varying vec3 vLight;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          vLight = light.rgb;
          gl_PointSize = light.a * scale / max(0.5, -view.z);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        varying vec3 vLight;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = exp(-r * r * 7.0) + exp(-r * r * 60.0) * 1.6;
          gl_FragColor = vec4(vLight * a * (1.0 - smoothstep(0.7, 1.0, r)), 1.0);
          #include <tonemapping_fragment>
        }`,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 1;
    this.count = 0;
    scene.add(this.points);
  }

  add(x, y, z, [r, g, b], power, width) {
    if (this.count >= LAMPS) return;
    this.position.setXYZ(this.count, x, y, z);
    this.light.setXYZW(this.count++, r * power, g * power, b * power, width);
  }

  end() {
    this.points.visible = this.count > 0;
    this.points.geometry.setDrawRange(0, this.count);
    this.position.needsUpdate = this.light.needsUpdate = true;
  }
}

export class GroundEffects {
  constructor({ scene, assets, world, vehicles, player, city }) {
    Object.assign(this, { assets, world, vehicles, player, city });
    this.shadows = new Decals(scene, SHADOW, {});
    this.beams = new Decals(scene, BEAM, { blending: THREE.AdditiveBlending });
    this.lamps = new Lamps(scene);
    this.spots = new Map(); // vehicle type -> { head: [[x, y, z]], tail: [...] }
    this.brakes = new WeakMap(); // vehicle -> { speed, on }
  }

  // Finds the lamps in a model by the glow of their paint.
  lampsOf(type, paint) {
    if (this.spots.has(type)) return this.spots.get(type);
    const found = { head: [], tail: [] };
    const geometry = this.assets.getMergedModel(type, { paint, damaged: false })?.geometry;
    const finish = geometry?.attributes.finish;
    for (const [name, code] of [['head', 1], ['tail', 2]]) {
      for (const side of [-1, 1]) {
        const sum = [0, 0, 0];
        let n = 0;
        for (let i = 0; i < (finish?.count ?? 0); i++) {
          if (Math.round(finish.getZ(i) * 10) !== code || Math.sign(geometry.attributes.position.getX(i)) !== side) continue;
          for (let k = 0; k < 3; k++) sum[k] += geometry.attributes.position.getComponent(i, k);
          n++;
        }
        if (n) found[name].push([sum[0] / n, sum[1] / n, sum[2] / n + (name === 'head' ? 0.1 : -0.1)]);
      }
    }
    this.spots.set(type, found);
    return found;
  }

  braking(v, dt) {
    let b = this.brakes.get(v);
    if (!b) this.brakes.set(v, b = { speed: 0, on: 0 });
    const speed = Math.abs(v.physics.speed);
    if (dt > 0) {
      const slowing = (b.speed - speed) / dt > 2.2 || (speed < 0.4 && b.on > 0.3);
      b.on += ((slowing ? 1 : 0) - b.on) * Math.min(1, dt * (slowing ? 18 : 6));
      b.speed = speed;
    }
    return b.on;
  }

  render(alpha, dt, camera, pixelHeight) {
    const { shadows, beams, lamps, world, player } = this;
    const night = U.uNight.value;
    shadows.begin();
    beams.begin();
    lamps.count = 0;
    lamps.scale.value = pixelHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const { x: cx, z: cz } = camera.position;

    for (const v of this.vehicles.vehicles) {
      if (!v.active) continue;
      const p = v.physics;
      const { prev, spec } = p;
      const x = prev.x + (p.x - prev.x) * alpha;
      const z = prev.z + (p.z - prev.z) * alpha;
      if (Math.hypot(x - cx, z - cz) > NEAR) continue;
      const y = prev.y + (p.y - prev.y) * alpha;
      const yaw = prev.yaw + (p.yaw - prev.yaw) * alpha;
      const pitch = prev.pitch + (p.pitch - prev.pitch) * alpha;
      if (!v.isBoat) {
        const ground = world.getGroundHeightAt(x, z, y + 0.8);
        const lift = Math.max(0, y - ground);
        const flat = lift < 0.35 && Math.abs(p.roll) < 0.6;
        if (lift < 4) shadows.add(x, ground + 0.035, z, flat ? pitch : 0, yaw, flat ? p.roll : 0, spec.halfWidth * 2.9 + lift, spec.halfLength * 2.5 + lift, 0.82 * (1 - lift / 4), 1);
      }
      this.light(v, x, y, z, yaw, pitch, night, dt, camera);
    }

    if (!player.vehicle) this.person(player.prev.x + (player.x - player.prev.x) * alpha, player.prev.y + (player.y - player.prev.y) * alpha, player.prev.z + (player.z - player.prev.z) * alpha);
    for (const o of this.city.pedestrians.people) {
      if (o.seat || Math.hypot(o.x - cx, o.z - cz) > NEAR) continue;
      this.person(o.px + (o.x - o.px) * alpha, o.py + (o.y - o.py) * alpha, o.pz + (o.z - o.pz) * alpha, o.state === 'down' ? 1.35 : 1);
    }
    shadows.end();
    beams.end();
    lamps.end();
  }

  person(x, y, z, wide = 1) {
    const ground = this.world.getGroundHeightAt(x, z, y + 0.8);
    if (ground < this.world.waterLevel) return;
    const lift = Math.max(0, y - ground);
    if (lift < 3) this.shadows.add(x, ground + 0.03, z, 0, 0, 0, 1.25 * wide + lift * 0.5, 1.25 * wide + lift * 0.5, 0.72 * (1 - lift / 3), 0);
  }

  light(v, x, y, z, yaw, pitch, night, dt, camera) {
    const manned = v === this.player.vehicle || (v.driver && !v.driver.empty);
    if (!manned || v.wrecked || v.physics.dead) return;
    const brake = v.view.braking = this.braking(v, dt);
    const on = Math.max(0, Math.min(1, (night - 0.15) * 3));
    if (on <= 0 && brake < 0.05) return;
    const { head, tail } = this.lampsOf(v.view.type, v.view.paint);
    const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
    // Lamps only show from the side they face. ahead: 1 with the camera in front of the car, -1 behind it.
    const [ex, ez] = [camera.position.x - x, camera.position.z - z];
    const ahead = (ex * s + ez * c) / (Math.hypot(ex, ez) || 1);
    const put = ([lx, ly, lz], color, power, width) => {
      const facing = Math.max(0, Math.min(1, ahead * Math.sign(lz) * 1.6 + 0.35));
      if (facing > 0) this.lamps.add(x + lx * c + lz * s, y + ly - lz * Math.sin(pitch), z - lx * s + lz * c, color, power * facing, width);
    };
    if (on > 0) for (const spot of v.tier > 1 ? head.slice(0, 1) : head) put(spot, HEAD, 1.1 * on, 0.9);
    const red = 0.7 * on + brake * 1.5;
    for (const spot of tail) put(spot, TAIL, red, 0.7 + brake * 0.6);
    if (on > 0 && head.length) {
      const reach = v.physics.spec.halfLength + 8;
      const ground = this.world.getGroundHeightAt(x, z, y + 0.8);
      if (y - ground < 0.5) this.beams.add(x + s * reach, y + 0.07 - Math.sin(pitch) * reach, z + c * reach, pitch, yaw, 0, 8, 16, 0.42 * on, 0);
    }
  }
}
const matrix = new THREE.Matrix4();
const place = new THREE.Vector3();
const turn = new THREE.Quaternion();
const size = new THREE.Vector3();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
