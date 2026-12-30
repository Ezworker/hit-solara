// How things look rather than what shape they are: gloss, metal and glow for the greybox colours, and the shared
// materials that read them. Geometry carries a "finish" per vertex: [roughness, metalness, glow / 10, window seed].
import * as THREE from 'three';
import { SKY_GLSL, U, skyUniforms } from './SharedUniforms.js';

const GLOW = { head: 0.1, tail: 0.2, red: 0.3, blue: 0.4, neon: 0.5, lamp: 0.6, asphalt: 0.7 };
export const MATTE = [0.88, 0, 0];
export const PAINT = [0.2, 0, 0];
const metal = [0.24, 0.85, 0];
const glass = [0.06, 0, 0];
const gold = [0.32, 0.8, 0];
const road = [0.8, 0, GLOW.asphalt];

const FINISHES = {
  '#1d2933': glass, '#1a242c': glass, '#5d7f96': glass, '#9fc4d6': glass,
  '#b9bdc2': metal, '#c9ced3': metal, '#c9ccd0': metal, '#8f949a': metal, '#aeb4ba': metal, '#9aa1a8': metal, '#b9bfc5': metal,
  '#f0c94a': gold, '#d9a92f': gold, '#d8b04a': gold,
  '#fff3cf': [0.2, 0, GLOW.head], '#d1271f': [0.25, 0, GLOW.tail], '#d7281f': [0.25, 0, GLOW.red], '#2357d8': [0.25, 0, GLOW.blue],
  '#ef5fb4': [0.5, 0, GLOW.neon], '#35c9c6': [0.5, 0, GLOW.neon], '#fff0c4': [0.4, 0, GLOW.lamp], '#fff3c4': [0.4, 0, GLOW.lamp],
  '#4a4c50': road, '#505256': road, '#57585b': road, '#5d5f62': road,
};
export const finishOf = (color, base) => FINISHES[color] ?? base;
export { GLOW };

const PARS = `
  ${SKY_GLSL}
  uniform vec3 uRim;
  uniform vec3 uGround;
  uniform float uNight;
  varying vec4 vFinish;
  float hash21(vec2 p) {
    p = fract(p * vec2(0.1031, 0.1130));
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x);
  }`;

// Runs once roughness is known. pane: how much of this pixel is window glass, 0 to 1.
const FINISH = `
  float roughnessFactor = vFinish.x;
  int glowKind = int(vFinish.z * 10.0 + 0.5);
  if (glowKind == 7) roughnessFactor = mix(0.74, 0.42, uNight); // Asphalt is damp at night.
  float pane = 0.0;
  vec2 paneCell = vec2(0.0);
  #ifdef BUILDINGS
    if (vFinish.w > 0.003) {
      vec2 f = fract(vMapUv);
      vec2 w = max(fwidth(vMapUv), vec2(0.0001));
      vec2 inside = smoothstep(vec2(0.19, 0.25) - w, vec2(0.19, 0.25) + w, f) * (1.0 - smoothstep(vec2(0.81, 0.78) - w, vec2(0.81, 0.78) + w, f));
      pane = mix(inside.x * inside.y, 0.33, smoothstep(0.35, 0.9, max(w.x, w.y))) * step(0.0005, vMapUv.x + vMapUv.y);
      paneCell = floor(vMapUv);
      roughnessFactor = mix(roughnessFactor, 0.12, pane);
    }
    // Walls darken toward the ground they stand on.
    float wallY = cameraPosition.y + vFogOffset.y;
    float foot = smoothstep(-0.4, 0.1, wallY) * (1.0 - smoothstep(0.0, 2.2, wallY));
    diffuseColor.rgb *= 1.0 - 0.38 * foot * foot;
  #endif`;

const REFLECT = `
  float gloss = 1.0 - smoothstep(0.05, 0.5, roughnessFactor);
  material.specularColor = vec3(mix(0.04, 0.22, gloss));
  material.specularColorBlended = mix(material.specularColor, diffuseColor.rgb, metalnessFactor);`;

// The sky and ground colours by formula, where the environment map would cost too much: ground and buildings fill
// most of the screen. LightingSystem makes the map from the same colours, so both look alike.
const CHEAP_SKY = `
  #if defined(CHEAP_SKY) && defined(USE_ENVMAP)
    vec3 upward = normal * mat3(viewMatrix);
    vec3 dome = mix(uHorizon, uZenith, 0.55);
    irradiance += PI * envMapIntensity * mix(uGround, dome, upward.y * 0.5 + 0.5);
    vec3 mirrored = reflect(-geometryViewDir, normal) * mat3(viewMatrix);
    vec3 ahead = mirrored.y < 0.0 ? mix(uHorizon, uGround, min(1.0, -mirrored.y * 4.0)) : skyBase(mirrored);
    ahead += exp(-abs(mirrored.y - 0.06) * 14.0) * uNight * vec3(0.42, 0.34, 0.4);
    radiance += envMapIntensity * mix(dome, ahead, gloss);
  #else
    #include <lights_fragment_maps>
  #endif`;

const EMIT = `
  #ifndef CHARRED
    if (glowKind == 1) totalEmissiveRadiance += diffuseColor.rgb * uNight * 1.1;
    else if (glowKind == 2) totalEmissiveRadiance += diffuseColor.rgb * (0.12 + uNight * 0.9);
    else if (glowKind == 3 || glowKind == 4) totalEmissiveRadiance += diffuseColor.rgb * (0.15 + uNight * 0.8);
    else if (glowKind == 5) {
      // Trim glows along its edges, not across a whole roof.
      vec3 up = normalize(vNormal) * mat3(viewMatrix);
      totalEmissiveRadiance += diffuseColor.rgb * uNight * (abs(up.y) < 0.5 ? 2.4 : 0.12);
    }
    else if (glowKind == 6) totalEmissiveRadiance += diffuseColor.rgb * uNight * 5.0;
    #ifdef BUILDINGS
      if (pane > 0.0 && uNight > 0.01) {
        float seed = floor(vFinish.w * 255.0 + 0.5); // Whole steps, or tiny rounding turns into speckles.
        float who = hash21(paneCell + seed * 3.17);
        float tone = hash21(paneCell.yx * 1.7 + seed * 1.31);
        float on = smoothstep(0.62, 0.66, who + uNight * 0.12) * (0.45 + 0.55 * tone);
        vec3 light = tone > 0.86 ? vec3(0.45, 0.85, 1.0) : tone < 0.1 ? vec3(1.0, 0.45, 0.75) : vec3(1.0, 0.72, 0.4);
        totalEmissiveRadiance += light * pane * on * uNight * 0.95;
      }
    #endif
  #endif`;

// Light from behind catches the edges: strongest when looking toward the sun or moon.
const RIM = `
  {
    vec3 seen = normalize(vFogOffset);
    float edge = 1.0 - abs(dot(normalize(vViewPosition), normal));
    float behind = 0.25 + 0.75 * smoothstep(-0.1, 0.9, dot(seen, uLightDir));
    outgoingLight += (diffuseColor.rgb + 0.03) * mix(uGround, uHorizon, 0.5) * LIFT;
    outgoingLight += uRim * edge * edge * edge * behind * RIM_SHARE;
  }`;

// The picture's alpha channel says how much of a pixel is light the surface makes itself. Only that part blooms, so
// low sun on a wet road never does. TONE_MAPPING means drawing straight to the screen (Low), which must stay opaque.
const GLOW_MARK = `
  #ifndef TONE_MAPPING
    gl_FragColor.a = clamp(max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b)) * 2.5, 0.0, 1.0);
  #endif`;

// kind: { buildings, charred, rim: share of the edge light, lift: extra fill, so dark clothes keep their shape }
function finished(options, { buildings = false, charred = false, rim = 1, lift = 0 }) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, ...options });
  material.defines = { ...material.defines, SKY_FOG: '', RIM_SHARE: rim.toFixed(2), LIFT: lift.toFixed(3), ...(buildings && { BUILDINGS: '' }), ...(charred && { CHARRED: '' }) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, skyUniforms(), { uRim: U.uRim, uNight: U.uNight, uLightDir: U.uLightDir, uGround: U.uGround });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 finish;\nvarying vec4 vFinish;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = finish;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uLightDir;\n${PARS}`)
      .replace('#include <roughnessmap_fragment>', FINISH)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${REFLECT}`)
      .replace('#include <emissivemap_fragment>', EMIT)
      .replace('#include <lights_fragment_maps>', CHEAP_SKY)
      .replace('#include <opaque_fragment>', `${RIM}\n#include <opaque_fragment>\n${GLOW_MARK}`);
  };
  return material;
}

// Light under a street lamp, and dark patches where things touch the ground. Both fade with the haze.
function lampLight(fragment) {
  return new THREE.ShaderMaterial({
    uniforms: { uNight: U.uNight, uShafts: U.uShafts, uFar: U.uFar },
    vertexShader: `
      varying vec4 vLight; varying vec3 vToEye; varying vec3 vSide;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vLight = color;
        vToEye = cameraPosition - world.xyz;
        vSide = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      uniform float uNight; uniform float uShafts; uniform float uFar;
      varying vec4 vLight; varying vec3 vToEye; varying vec3 vSide;
      void main() {
        float d = length(vToEye);
        float seen = uNight * vLight.a * (1.0 - smoothstep(uFar * 0.35, uFar * 0.6, d));
        ${fragment}
        gl_FragColor = vec4(vLight.rgb * seen, 1.0);
        #include <tonemapping_fragment>
        // No colour space step: added light would get hard edges when drawn straight to the screen.
      }`,
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
}

const lampParts = [];
// By day the light of street lamps is not drawn at all.
export function showLampLight() {
  for (const m of lampParts) m.visible = U.uNight.value > 0.03;
}

export function createMaterials(facade) {
  const materials = {
    ground: finished({}, { rim: 0 }),
    solid: finished({ map: facade }, { buildings: true, rim: 0.35 }),
    model: finished({}, { rim: 1, lift: 0.35 }),
    charred: finished({ color: '#6b5a4e' }, { charred: true, rim: 0.5 }),
    contact: new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }),
    shaft: lampLight('seen *= uShafts * pow(abs(dot(normalize(vToEye), vSide)), 1.6);'),
    pool: lampLight(''),
  };
  lampParts.push(materials.shaft, materials.pool);
  return materials;
}

// full: reflections from the environment map on ground and buildings too, not just on cars and people.
export function setReflections({ ground, solid }, full) {
  for (const m of [ground, solid]) {
    if (full) delete m.defines.CHEAP_SKY;
    else m.defines.CHEAP_SKY = '';
    m.needsUpdate = true;
  }
}

// --- Shapes the effects above are drawn on -----------------------------------

// Triangles from [x, y, z, r, g, b, a] corners, all facing one way or given normals.
function lightShape(points, normals) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap((p) => p.slice(0, 3)), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals.flat(), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(points.flatMap((p) => p.slice(3)), 4));
  return g;
}

const ring = (n, k) => { const a = (k / n) * Math.PI * 2; return [Math.cos(a), Math.sin(a)]; };

// A disc that fades from its middle to its edge.
function disc(x, y, radius, color, strength, sides) {
  const points = [];
  for (let k = 0; k < sides; k++) {
    const [a, b] = [ring(sides, k), ring(sides, k + 1)];
    const at = ([c, s], r, alpha) => [x + c * r, y, s * r, ...color, alpha];
    const [ia, ib, oa, ob] = [at(a, radius * 0.45, strength * 0.62), at(b, radius * 0.45, strength * 0.62), at(a, radius, 0), at(b, radius, 0)];
    points.push([x, y, 0, ...color, strength], ib, ia, ia, ib, ob, ia, ob, oa);
  }
  return lightShape(points, points.map(() => [0, 1, 0]));
}

const WARM = [1, 0.74, 0.42];

// The cone and the pool under a streetlight's head, in the streetlight model's own space.
export function lampShapes() {
  const points = [];
  const normals = [];
  const n = 14;
  for (let k = 0; k < n; k++) {
    const [a, b] = [ring(n, k), ring(n, k + 1)];
    const at = ([c, s], r, y, alpha) => [1.5 + c * r, y, s * r, ...WARM, alpha];
    const [ta, tb, la, lb] = [at(a, 0.18, 6.2, 0.34), at(b, 0.18, 6.2, 0.34), at(a, 2.7, 0.1, 0), at(b, 2.7, 0.1, 0)];
    points.push(ta, tb, lb, ta, lb, la);
    normals.push(...[a, b, b, a, b, a].map(([c, s]) => [c, 0, s]));
  }
  return { shaft: lightShape(points, normals), pool: disc(1.5, 0.13, 5.4, WARM, 0.36, 16) };
}

// A soft dark spot, 1 m across the middle.
export const contactSpot = () => disc(0, 0.075, 1, [0, 0, 0], 0.62, 10);

// Dark skirts around the foot of box-shaped walls. boxes: [{ x, z, w, d }]
export function contactSkirts(boxes, reach = 1.5, strength = 0.5) {
  const points = [];
  const y = 0.075;
  for (const { x, z, w, d } of boxes) {
    const [X, Z] = [w / 2, d / 2];
    const corner = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 4; k++) {
      const [a, b] = [corner[k], corner[(k + 1) % 4]];
      const inner = ([sx, sz]) => [x + sx * X, y, z + sz * Z, 0, 0, 0, strength];
      const outer = ([sx, sz]) => [x + sx * (X + reach * 0.8), y, z + sz * (Z + reach * 0.8), 0, 0, 0, 0];
      points.push(inner(a), inner(b), outer(b), inner(a), outer(b), outer(a));
    }
  }
  return lightShape(points, points.map(() => [0, 1, 0]));
}
