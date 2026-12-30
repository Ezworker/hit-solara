// The sky dome: gradient, sun and moon, drifting clouds and stars. Also draws the small "studio" scene that the
// reflections on cars, glass and wet roads are made from.
import * as THREE from 'three';
import { SKY_GLSL, U, skyUniforms } from '../core/SharedUniforms.js';

const VERTEX = `
  varying vec3 vDir;
  void main() {
    vDir = position;
    #ifdef STUDIO
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #else
      gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww; // Always behind everything.
    #endif
  }`;

const FRAGMENT = `
  varying vec3 vDir;
  ${SKY_GLSL}
  uniform vec3 uCloud; uniform vec3 uSunColor; uniform vec3 uGround; uniform vec3 uMoonDir;
  uniform float uNight; uniform float uTime;
  float hash(vec2 p) {
    p = fract(p * vec2(0.1031, 0.1130));
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    vec3 d = normalize(vDir);
    vec3 c = skyBase(d);
    float glow = 0.0; // Only the sun and moon bloom. See GLOW_MARK in Surfaces.js.
    #ifdef STUDIO
      if (d.y < 0.0) c = mix(c, uGround, smoothstep(0.0, -0.25, d.y));
      // City glow along the horizon after dark, so paint and wet asphalt pick up some neon.
      float band = exp(-abs(d.y - 0.06) * 14.0) * uNight;
      float turn = atan(d.z, d.x);
      c += band * (vec3(0.95, 0.12, 0.5) * max(0.0, sin(turn * 2.0)) + vec3(0.05, 0.6, 0.75) * max(0.0, sin(turn * 3.0 + 2.0)) + vec3(0.6, 0.36, 0.14) * 0.5);
      c += uSunColor * pow(max(dot(d, uSunDir), 0.0), 90.0) * 3.0 * (1.0 - uNight);
    #else
      float sun = dot(d, uSunDir);
      float up = smoothstep(-0.02, 0.05, d.y);
      if (d.y > 0.015) {
        vec2 p = d.xz / (d.y + 0.16);
        float drift = uTime * 0.006;
        float n = noise(p * 1.1 + drift) * 0.55 + noise(p * 2.6 - drift * 1.3) * 0.28 + noise(p * 6.1 + drift * 2.0) * 0.17;
        float cover = smoothstep(0.5, 0.82, n) * smoothstep(0.015, 0.2, d.y);
        float stars = 0.0;
        if (uNight > 0.3) {
          vec2 g = d.xz / (d.y + 0.35) * 70.0;
          vec2 cell = floor(g);
          float pick = hash(cell);
          stars = smoothstep(0.985, 1.0, pick) * smoothstep(0.32, 0.0, length(fract(g) - 0.5)) * (uNight - 0.3) * 1.6 * smoothstep(0.03, 0.3, d.y);
        }
        c += stars * (0.6 + 0.4 * sin(uTime * 2.0 + d.x * 90.0));
        vec3 lit = uCloud + uGlow * pow(max(sun, 0.0), 6.0) * 0.8;
        c = mix(c, lit, cover * 0.72);
      }
      float disc = smoothstep(0.99935, 0.9997, sun) * up;
      c += uSunColor * disc * 5.0 * (1.0 - uNight * 0.6);
      float moon = dot(d, uMoonDir);
      c += vec3(0.75, 0.86, 1.0) * (smoothstep(0.9995, 0.99965, moon) * 1.3 + pow(max(moon, 0.0), 300.0) * 0.12) * uNight;
      glow = disc + smoothstep(0.9995, 0.99965, moon) * uNight * 0.6;
    #endif
    #ifdef TONE_MAPPING
      glow = 1.0; // Straight to the screen: stay opaque.
    #endif
    gl_FragColor = vec4(c, glow);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function dome(studio) {
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.BackSide, depthWrite: false, depthFunc: THREE.LessEqualDepth,
    uniforms: { ...skyUniforms(), uCloud: U.uCloud, uSunColor: U.uSunColor, uGround: U.uGround, uMoonDir: U.uMoonDir, uNight: U.uNight, uTime: U.uTime },
    defines: studio ? { STUDIO: '' } : {},
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 900; // After everything solid, so hidden sky costs nothing.
  return mesh;
}

export const createSky = () => dome(false);

export function createStudio() {
  const scene = new THREE.Scene();
  scene.add(dome(true));
  return scene;
}
