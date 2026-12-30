// Ribbons left on the ground and the water: tyre marks, ruts and boat wakes. One mesh, one draw call. The oldest
// pieces are overwritten, and the shader fades them by age, so nothing is updated after it is laid.
import * as THREE from 'three';
import { HAZE_GLSL, U } from '../core/SharedUniforms.js';

const MAX = 900;
const GAP = 0.3; // Shortest piece worth laying.
const KINDS = { rubber: 0, rut: 1, foam: 2 };

const VERTEX = `
  attribute vec3 side; // x and z of the ribbon's half width, and which edge this is (-1 or 1)
  attribute vec3 info; // kind, time it was laid, strength
  uniform float uTime;
  varying float vEdge; varying float vAge; varying float vKind; varying float vStrength; varying vec3 vOffset;
  void main() {
    vAge = uTime - info.y;
    vKind = info.x;
    vEdge = side.z;
    vStrength = info.z;
    vec3 p = position;
    p.xz += side.xy * side.z * (vKind > 1.5 ? 1.0 + vAge * 0.75 : 1.0); // Wakes spread.
    vOffset = p - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    if (vStrength <= 0.0 || vAge > (vKind > 1.5 ? 4.0 : 26.0)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const FRAGMENT = `
  uniform float uUnlit; uniform float uHaze; uniform float uFar;
  varying float vEdge; varying float vAge; varying float vKind; varying float vStrength; varying vec3 vOffset;
  ${HAZE_GLSL}
  void main() {
    float across = abs(vEdge);
    vec3 c; float a;
    if (vKind > 1.5) { // Foam: bright edges, and holes that open as it ages.
      float t = vAge / 4.0;
      vec2 p = (vOffset + cameraPosition).xz;
      float holes = sin(p.x * 3.1 + sin(p.y * 2.3) * 1.7) * sin(p.y * 3.7 + sin(p.x * 1.9) * 1.6) * 0.5 + 0.5;
      a = vStrength * (1.0 - t) * (1.0 - smoothstep(0.75, 1.0, across)) * (0.35 + 0.65 * smoothstep(0.3, 0.9, across)) * smoothstep(t * 1.1 - 0.25, t * 1.1 + 0.2, holes);
      c = vec3(0.95, 0.99, 1.0) * uUnlit;
    } else {
      float tread = vKind < 0.5 ? 0.8 + 0.2 * step(0.5, fract(vEdge * 2.5)) : 1.0;
      a = vStrength * (1.0 - smoothstep(10.0, 26.0, vAge)) * (1.0 - smoothstep(0.6, 1.0, across)) * tread;
      c = vKind < 0.5 ? vec3(0.012) : vec3(0.1, 0.07, 0.04) * uUnlit;
    }
    a *= 1.0 - hazeAmount(vOffset, uHaze, uFar);
    gl_FragColor = vec4(c, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class Trails {
  constructor(scene) {
    this.next = 0;
    const g = new THREE.BufferGeometry();
    const attribute = (name, n) => {
      const a = new THREE.BufferAttribute(new Float32Array(MAX * 4 * n), n).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.attributes = [attribute('position', 3), attribute('side', 3), attribute('info', 3)];
    const index = new Uint16Array(MAX * 6);
    for (let i = 0; i < MAX; i++) index.set([0, 1, 2, 2, 1, 3].map((k) => i * 4 + k), i * 6);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uUnlit: U.uUnlit, uHaze: U.uHaze, uFar: U.uFar }, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -5,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.last = -100;
  }

  // One end of a ribbon. Keep it with whatever draws the line.
  static pen() { return { on: false, x: 0, y: 0, z: 0, sx: 0, sz: 0, strength: 0 }; }

  // Draws on from where the pen last was. half: half the ribbon's width in metres.
  lay(pen, kind, x, y, z, half, strength) {
    if (!pen.on) {
      Object.assign(pen, { on: true, x, y, z, sx: 0, sz: 0, strength: 0 });
      return;
    }
    const [dx, dz] = [x - pen.x, z - pen.z];
    const l = Math.hypot(dx, dz);
    if (l < GAP) return;
    if (l > 6) { // Too far to be the same line.
      pen.on = false;
      return;
    }
    const [sx, sz] = [(dz / l) * half, (-dx / l) * half];
    if (!pen.strength) { pen.sx = sx; pen.sz = sz; }
    const [position, side, info] = this.attributes;
    const i = this.next * 4;
    this.next = (this.next + 1) % MAX;
    const put = (k, px, py, pz, ax, az, edge, s) => {
      position.setXYZ(i + k, px, py, pz);
      side.setXYZ(i + k, ax, az, edge);
      info.setXYZ(i + k, KINDS[kind], U.uTime.value, s);
    };
    const s0 = Math.max(0.001, pen.strength);
    put(0, pen.x, pen.y, pen.z, pen.sx, pen.sz, -1, s0);
    put(1, pen.x, pen.y, pen.z, pen.sx, pen.sz, 1, s0);
    put(2, x, y, z, sx, sz, -1, strength);
    put(3, x, y, z, sx, sz, 1, strength);
    for (const a of this.attributes) {
      a.addUpdateRange(i * 3, 12);
      a.needsUpdate = true;
    }
    Object.assign(pen, { x, y, z, sx, sz, strength });
    this.last = U.uTime.value;
  }

  render() {
    this.mesh.visible = U.uTime.value - this.last < 26;
  }

  clear() {
    this.attributes[2].array.fill(0);
    this.attributes[2].needsUpdate = true;
    this.last = -100;
  }
}
