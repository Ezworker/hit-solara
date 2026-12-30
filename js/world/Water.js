// The sea and the Solara River: ripples, sky or mirror reflections, turquoise shallows and foam along the shore.
// Depth comes from the same height grid the terrain is built from, so no extra drawing pass is needed.
import * as THREE from 'three';
import { HAZE_GLSL, SKY_GLSL, U, skyUniforms } from '../core/SharedUniforms.js';

const SIZE = 1600;

// A small tiling texture of wave slopes.
function rippleTexture() {
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  const waves = [[1, 2, 0.3, 1], [2, -1, 1.7, 1], [3, 2, 4.1, 0.7], [-2, 4, 2.2, 0.7], [5, -3, 0.9, 0.45], [4, 5, 5.3, 0.4], [-7, 3, 3.3, 0.28], [8, 6, 1.1, 0.22], [-5, 9, 4.6, 0.2]];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      let [sx, sy] = [0, 0];
      for (const [a, b, phase, height] of waves) {
        const slope = Math.cos(((a * i + b * j) / n) * Math.PI * 2 + phase) * height;
        const l = Math.hypot(a, b);
        sx += (slope * a) / l;
        sy += (slope * b) / l;
      }
      data.set([128 + sx * 42, 128 + sy * 42, 0, 255].map((v) => Math.max(0, Math.min(255, v))), (j * n + i) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, n, n);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// Terrain heights from the seabed (0) to the land (1).
function depthTexture({ heights, data }) {
  const n = Math.sqrt(heights.length);
  const steps = Uint16Array.from(heights, (h) => THREE.DataUtils.toHalfFloat(Math.max(0, 1 - h / data.seabed))); // Fine enough for flat beaches.
  const texture = new THREE.DataTexture(steps, n, n, THREE.RedFormat, THREE.HalfFloatType);
  texture.unpackAlignment = 2;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createWater(world) {
  const { waterLevel, seabed } = world.data;
  U.uWaterLevel.value = waterLevel;
  const uniforms = {
    ...skyUniforms(), uShallow: U.uShallow, uDeep: U.uDeep, uSunColor: U.uSunColor, uLightDir: U.uLightDir, uNight: U.uNight, uTime: U.uTime, uUnlit: U.uUnlit,
    uHaze: U.uHaze, uFar: U.uFar, uRipples: { value: rippleTexture() }, uHeights: { value: depthTexture(world) },
    uMirror: { value: null }, uMirrorOn: { value: 0 }, uMirrorMatrix: { value: new THREE.Matrix4() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true,
    vertexShader: `
      varying vec3 vWorld; varying vec4 vMirror;
      uniform mat4 uMirrorMatrix;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vMirror = uMirrorMatrix * world;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      varying vec3 vWorld; varying vec4 vMirror;
      ${SKY_GLSL}
      ${HAZE_GLSL}
      uniform vec3 uShallow; uniform vec3 uDeep; uniform vec3 uSunColor; uniform vec3 uLightDir;
      uniform float uNight; uniform float uTime; uniform float uUnlit; uniform float uHaze; uniform float uFar; uniform float uMirrorOn;
      uniform sampler2D uRipples; uniform sampler2D uHeights; uniform sampler2D uMirror;
      vec2 slope(vec2 uv) { return texture2D(uRipples, uv).xy * 2.0 - 1.0; }
      void main() {
        vec3 o = vWorld - cameraPosition;
        float d = length(o);
        vec3 v = o / d;
        vec2 p = vWorld.xz;
        float height = texture2D(uHeights, (p / 5.0 + 160.5) / 321.0).r;
        float depth = max(0.0, ${waterLevel.toFixed(2)} - ${seabed.toFixed(2)} * (1.0 - height));

        vec2 s = slope(p * 0.021 + uTime * vec2(0.012, 0.007)) + slope(p.yx * 0.057 - uTime * vec2(0.011, 0.016)) * 0.8 + slope(p * 0.17 + uTime * vec2(-0.03, 0.022)) * 0.45;
        float calm = 1.0 / (1.0 + d * 0.012);
        vec3 n = normalize(vec3(s.x * 0.16 * calm, 1.0, s.y * 0.16 * calm));

        vec3 r = reflect(v, n);
        r.y = abs(r.y);
        vec3 seen = skyBase(r);
        if (uMirrorOn > 0.0) {
          vec3 mirror = texture2D(uMirror, vMirror.xy / vMirror.w + n.xz * vec2(0.35, 0.5)).rgb;
          seen = mix(seen, mirror, uMirrorOn);
        }
        float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(-v, n), 0.0), 5.0);
        fresnel = min(fresnel, 0.82);
        vec3 body = mix(uShallow, uDeep, 1.0 - exp(-depth * 0.62));
        body *= 0.86 + 0.22 * (s.x + s.y) * calm;
        vec3 c = mix(body, seen, fresnel);

        vec3 h = normalize(uLightDir - v);
        float spark = pow(max(dot(n, h), 0.0), 420.0) * 2.2 + pow(max(dot(n, h), 0.0), 60.0) * 0.16;
        c += uSunColor * spark * (1.0 - 0.55 * uNight);

        // The waterline breathes in step with the wet sand (see LAND in Surfaces.js). Two torn lines of foam run
        // in with it, and the water thins out to nothing, so the edge of the terrain mesh never shows.
        float wander = 0.09 * (s.x - s.y);
        float lap = depth + 0.1 * sin(uTime * 0.9 + (p.x + p.y) * 0.16) + wander;
        vec2 lace = slope(p * 0.31 + s * 0.05) + slope(p.yx * 0.13 - uTime * 0.01);
        float torn = smoothstep(-0.35, 0.5, lace.x + lace.y * 0.5);
        float behind = 0.34 + 0.16 * sin(uTime * 0.55 + (p.x - p.y) * 0.09);
        float foam = smoothstep(0.0, 0.03, lap) * (1.0 - smoothstep(0.05, 0.2, lap)) * (0.35 + 0.65 * torn);
        foam += (1.0 - smoothstep(0.0, 0.15, abs(lap - behind))) * torn * torn * 0.7;
        foam += (1.0 - smoothstep(0.1, 1.1, lap)) * torn * 0.16;
        foam = min(foam, 1.0);
        c = mix(c, vec3(0.94, 0.98, 1.0) * uUnlit, foam * 0.85);

        c = mix(c, skyBase(vec3(v.x, 0.0, v.z)), max(hazeAmount(o, uHaze, 100000.0), smoothstep(uFar * 0.9, 640.0, d)));
        // Clear when you look straight down into the shallows, closed when the view passes through a lot of water.
        float through = depth / max(-v.y, 0.1);
        float cover = mix(0.18, 1.0, smoothstep(0.0, 3.2, through));
        gl_FragColor = vec4(c, smoothstep(0.0, 0.12, min(lap, depth)) * max(foam * 0.9, cover));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), material);
  mesh.position.y = waterLevel;
  mesh.renderOrder = -3; // Before the other see-through things.
  mesh.frustumCulled = false;
  return mesh;
}

// Draws the world upside down through the water, into a small picture the water shader looks things up in.
export class WaterMirror {
  constructor(water, world) {
    this.water = water;
    this.world = world;
    this.camera = new THREE.PerspectiveCamera();
    this.target = null;
    this.on = 0;
    this.look = 0;
    this.wet = false;
  }

  // scale: share of the screen resolution, or 0 to switch it off and free the memory.
  setSize(width, height, scale) {
    this.target?.dispose();
    this.target = scale ? new THREE.WebGLRenderTarget(Math.round(width * scale), Math.round(height * scale), { type: THREE.HalfFloatType }) : null;
    const { uniforms } = this.water.material;
    uniforms.uMirror.value = this.target?.texture ?? null;
    if (!this.target) uniforms.uMirrorOn.value = this.on = 0;
  }

  // Is there water in front of the camera, close enough for reflections to matter?
  nearWater(camera) {
    camera.getWorldDirection(ahead);
    const flat = Math.hypot(ahead.x, ahead.z) || 1;
    const { waterLevel } = this.world.data;
    for (let r = 10; r <= 230; r += 20) {
      for (const turn of [-0.6, -0.3, 0, 0.3, 0.6]) {
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        const x = camera.position.x + ((ahead.x * c - ahead.z * s) / flat) * r;
        const z = camera.position.z + ((ahead.x * s + ahead.z * c) / flat) * r;
        if (this.world.getTerrainHeightAt(x, z) < waterLevel) return true;
      }
    }
    return false;
  }

  render(renderer, scene, camera, dt) {
    if (!this.target) return;
    this.look -= dt;
    if (this.look <= 0) {
      this.look = 0.25;
      this.wet = camera.position.y > this.water.position.y + 0.1 && this.nearWater(camera);
    }
    const { uniforms } = this.water.material;
    this.on = Math.max(0, Math.min(1, this.on + (this.wet ? dt : -dt) * 2.5));
    uniforms.uMirrorOn.value = this.on * 0.92;
    if (!this.on) return;

    const { camera: mirror, water } = this;
    const level = water.position.y;
    eye.setFromMatrixPosition(camera.matrixWorld);
    look.set(0, 0, -1).transformDirection(camera.matrixWorld);
    up.set(0, 1, 0).transformDirection(camera.matrixWorld);
    mirror.position.set(eye.x, 2 * level - eye.y, eye.z);
    mirror.up.set(-up.x, up.y, -up.z); // The reflected up vector, turned over: a camera cannot be a mirror image.
    look.set(look.x, -look.y, look.z).add(mirror.position);
    mirror.lookAt(look);
    mirror.near = camera.near;
    mirror.far = camera.far;
    mirror.updateMatrixWorld();
    mirror.projectionMatrix.copy(camera.projectionMatrix);

    // World position to picture position.
    uniforms.uMirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);

    // Tilt the near plane onto the water, so nothing below it gets into the picture.
    plane.set(NORMAL, -level + 0.02).applyMatrix4(mirror.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = mirror.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    [e[2], e[6], e[10], e[14]] = [clip.x, clip.y, clip.z + 1, clip.w];
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();

    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false; // The ones from the last frame will do.
    water.visible = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, mirror);
    renderer.setRenderTarget(null);
    water.visible = true;
    renderer.shadowMap.autoUpdate = shadows;
  }
}
const NORMAL = new THREE.Vector3(0, 1, 0);
const [ahead, eye, look, up] = [0, 0, 0, 0].map(() => new THREE.Vector3());
const plane = new THREE.Plane();
const [clip, q] = [new THREE.Vector4(), new THREE.Vector4()];
