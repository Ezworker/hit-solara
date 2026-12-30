// How things look rather than what shape they are: gloss, metal and glow for the greybox colours, and the shared
// materials that read them. Geometry carries a "finish" per vertex: [roughness, metalness, glow / 10, window seed].
import * as THREE from 'three';
import { SKY_GLSL, U, skyUniforms } from './SharedUniforms.js';
import { LAYER, METRES, sharpenSurfaces, surfaceTextures } from './TextureFactory.js';

const GLOW = { head: 0.1, tail: 0.2, red: 0.3, blue: 0.4, neon: 0.5, lamp: 0.6, asphalt: 0.7, brake: 0.8 };
export const MATTE = [0.88, 0, 0];
export const PAINT = [0.2, 0, 0];
const metal = [0.24, 0.85, 0];
const glass = [0.06, 0, 0];
const gold = [0.32, 0.8, 0];
const road = [0.8, 0, GLOW.asphalt];

const plastic = [0.62, 0, 0];
const rubber = [0.86, 0, 0];

const FINISHES = {
  '#15171a': plastic, '#26282b': plastic, '#23262b': plastic, '#33363b': plastic, '#1b1d20': plastic, '#2c3036': plastic,
  '#1b1c1e': rubber, '#0b0c0d': rubber, '#0c0d0f': rubber, '#0e0f11': rubber, '#101113': rubber, '#3b3e43': [0.46, 0.5, 0], '#6b7076': [0.38, 0.7, 0], '#4d5156': [0.45, 0.6, 0],
  '#1d2933': glass, '#1a242c': glass, '#5d7f96': glass, '#9fc4d6': glass,
  '#b9bdc2': metal, '#c9ced3': metal, '#c9ccd0': metal, '#8f949a': metal, '#aeb4ba': metal, '#9aa1a8': metal, '#b9bfc5': metal,
  '#f0c94a': gold, '#d9a92f': gold, '#d8b04a': gold,
  '#fff3cf': [0.2, 0, GLOW.head], '#d1271f': [0.25, 0, GLOW.tail], '#d7281f': [0.25, 0, GLOW.red], '#2357d8': [0.25, 0, GLOW.blue],
  '#ff2a1c': [0.25, 0, GLOW.brake],
  '#ef5fb4': [0.5, 0, GLOW.neon], '#35c9c6': [0.5, 0, GLOW.neon], '#fff0c4': [0.4, 0, GLOW.lamp], '#fff3c4': [0.4, 0, GLOW.lamp],
  '#4a4c50': road, '#505256': road, '#57585b': road, '#5d5f62': road,
};
export const finishOf = (color, base) => FINISHES[color] ?? base;
export { GLOW };

// Which texture a colour gets when the model does not say. Names are layers in TextureFactory.
const SKINS = {
  '#8a6844': 'planks', '#a57f52': 'planks', '#97744a': 'planks', '#6b4a35': 'planks', '#8a5a3c': 'planks', '#5a4633': 'planks', '#7a5a3c': 'planks',
  '#6b5136': 'bark', '#5a432c': 'bark', '#5e4632': 'bark', '#8c7150': 'bark',
  '#c6c4bd': 'concrete', '#b7b5ae': 'concrete',
  '#8c9295': 'corrugated', '#767d80': 'corrugated', '#6a7174': 'corrugated', '#7d7466': 'corrugated', '#6d5a50': 'corrugated', '#4a4440': 'corrugated', '#544c47': 'corrugated',
  '#8f979e': 'panel', '#5a626a': 'roof', '#c3c6c6': 'stone', '#dcdedd': 'stone', '#a9adb0': 'stone', '#b9bdbd': 'stone', '#b3b7b8': 'stone',
  '#7a6f5e': 'brick', '#9a7a68': 'brick', '#e6e2d6': 'stucco', '#f1ece2': 'stucco', '#f7f2ea': 'stucco', '#d8b98a': 'stucco', '#e9ecec': 'stucco', '#b9c3cf': 'panel',
  '#4c7a3c': 'leaf', '#8f3224': 'planks', '#959a9d': 'stone', '#4b5f73': 'planks',
};
// [texture layer, window layer, tile size in 1/16 m, window layer of the ground floor] as stored per vertex.
export const PLAIN_SKIN = [0, 0, 16, 0];
const skins = new Map();
export function skinOf(name, windows = null, groundFloor = windows) {
  const key = windows ? `${name}|${windows}|${groundFloor}` : name;
  if (!skins.has(key)) skins.set(key, [LAYER[name] ?? 0, LAYER[windows] ?? 0, (METRES[name] ?? 1) * 16, LAYER[groundFloor] ?? 0]);
  return skins.get(key);
}
export const skinFor = (color) => (SKINS[color] ? skinOf(SKINS[color]) : PLAIN_SKIN);
export const OWN_UV = 255; // In place of a ground floor style: uv places the texture itself, and there are no windows.
export const TERRAIN = 255; // As the texture layer: a blend of ground types, see LAND.

const PARS = `
  ${SKY_GLSL}
  precision highp sampler2DArray;
  uniform sampler2DArray uDetail;
  uniform sampler2DArray uRelief;
  uniform vec3 uRim;
  uniform vec3 uGround;
  uniform float uNight;
  uniform float uTime;
  uniform float uWaterLevel;
  varying vec4 vFinish;
  varying vec4 vSurface;
  varying vec2 vCell;
  varying vec2 vSkin;
  varying vec3 vAlong;
  #define layerAt(maps, uv, layer) texture(maps, vec3(uv, float((layer) - 1)))
  float hash21(vec2 p) {
    p = fract(p * vec2(0.1031, 0.1130));
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x);
  }`;

// Textures are laid over surfaces by where they are, not by the shape they are on: along a wall and up it, or flat
// across the ground. So a tower, a warehouse and a kerb all show bricks of the same size.
const PLACE_PARS = `
  attribute vec4 finish; attribute vec4 surface; uniform float uTime;
  varying vec4 vFinish; varying vec4 vSurface; varying vec2 vCell; varying vec2 vSkin; varying vec3 vAlong;`;
const PLACE = `
  vFinish = finish;
  vSurface = surface;
  vCell = uv;
  bool flatWays = abs(normal.y) > 0.75;
  vec3 along = flatWays ? vec3(1.0, 0.0, 0.0) : normalize(vec3(normal.z, 0.0, -normal.x));
  vSkin = flatWays ? vec2(position.x, -position.z) : vec2(dot(position, along), position.y);
  if (surface.x < 254.5) vSkin /= max(surface.z, 1.0) / 16.0;
  if (surface.w > 254.5 && surface.x < 254.5) {
    vSkin = uv;
    vSurface.yw = vec2(0.0);
  }
  #ifdef USE_INSTANCING
    along = mat3(instanceMatrix) * along;
  #endif
  vAlong = normalMatrix * along;`;

// Trees lean with the wind: the higher and the farther from the trunk, the more.
const SWAY = `
  {
    vec3 root = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    #ifdef USE_INSTANCING
      root = instanceMatrix[3].xyz;
    #endif
    float reach = length(position.xz);
    float lean = position.y * position.y * 0.0016;
    float gust = 0.6 + 0.4 * sin(uTime * 0.37 + root.x * 0.03);
    float beat = uTime * 1.25 + root.x * 0.31 + root.z * 0.23;
    transformed.x += (sin(beat) * lean + sin(beat * 2.3 + position.z * 1.7) * reach * 0.022) * gust;
    transformed.z += (cos(beat * 0.83) * lean + cos(beat * 2.1 + position.x * 1.7) * reach * 0.022) * gust;
    transformed.y += sin(beat * 1.9 + position.x + position.z * 0.7) * reach * reach * 0.012 * gust;
  }`;

// Terrain. vSurface.yzw: grass, paving and gravel, the rest is dry sand. vFinish.y: 1 on a beach, 0 on a muddy bank.
// The shore is drawn by height with a wandering edge, so it never follows the terrain's 5 m triangles. Colours blend,
// but each pixel takes its texture from the strongest ground type only: one lookup instead of four.
const LAND = `
  float worldY = cameraPosition.y + vFogOffset.y;
  vec4 patches = layerAt(uDetail, vSkin / 23.0, ${LAYER.macro});
  float edge = (patches.r + patches.b * 0.6 - 0.8) * 0.5;
  vec3 kinds = vSurface.yzw / 255.0;
  // Grass wears through to bare earth in patches, and gravel gathers in drifts.
  float worn = kinds.x * (1.0 - smoothstep(-0.18, 0.02, edge + kinds.x * 0.12));
  float grass = kinds.x - worn;
  float gravel = smoothstep(0.62 - kinds.z, 0.78 - kinds.z, patches.b) * step(0.01, kinds.z) + worn;
  float shore = 0.0;
  float wet = 0.0;
  if (worldY < 0.12) {
    shore = 1.0 - smoothstep(-0.3, -0.04, worldY + edge * 0.3);
    float level = uWaterLevel + 0.1 * sin(uTime * 0.9 + (vSkin.x - vSkin.y) * 0.16);
    wet = 1.0 - smoothstep(0.02, 0.3, worldY - level + edge * 0.16);
    float under = 1.0 - smoothstep(-2.4, -1.35, worldY);
    vec3 dry = mix(vec3(0.33, 0.262, 0.15), vec3(0.8, 0.65, 0.4), vFinish.y);
    dry = mix(dry * (1.0 - 0.5 * wet), vec3(0.16, 0.27, 0.235), under);
    wet *= shore * (1.0 - under * 0.6);
    diffuseColor.rgb = mix(diffuseColor.rgb, dry, shore);
  }
  vec2 kind = vec2(${LAYER.sand}.0, ${METRES.sand.toFixed(1)});
  if (shore < 0.5) {
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.2, 0.115), worn * 0.8 * (1.0 - shore));
    float most = max(0.02, 1.0 - kinds.x - kinds.y - gravel);
    if (kinds.y > most) { most = kinds.y; kind = vec2(${LAYER.concrete}.0, ${METRES.concrete.toFixed(1)}); }
    if (gravel > most) { most = gravel; kind = vec2(${LAYER.gravel}.0, ${METRES.gravel.toFixed(1)}); }
    if (grass > most) kind = vec2(${LAYER.grass}.0, ${METRES.grass.toFixed(1)});
  }
  vec3 place = vec3(vSkin / kind.y, kind.x - 1.0);
  vec4 fine = textured ? texture(uDetail, place) : vec4(0.5, 0.5, 0.5, 0.9);
  diffuseColor.rgb *= fine.rgb * (2.0 + edge * 0.68);
  roughnessFactor = mix(fine.a, 0.16, wet);
  #ifdef RELIEF
    if (textured) bump = (texture(uRelief, place).xy * 2.0 - 1.0) * (1.0 - wet * 0.7);
  #endif`;

// Roads: polished wheel tracks, oil down the middle of each lane, tar seams and damp patches. vCell.x counts lanes.
const ROAD = `
  vec4 patches = layerAt(uDetail, vSkin * ${(METRES.asphalt / 13).toFixed(4)}, ${LAYER.macro});
  float lane = abs(fract(vCell.x) - 0.5); // 0 in the middle of a lane.
  float tracks = max(0.0, 1.0 - 90.0 * (lane - 0.21) * (lane - 0.21));
  float oil = max(0.0, 1.0 - 48.0 * lane * lane) * (0.3 + patches.r);
  float seam = smoothstep(0.25, 0.7, patches.g);
  float damp = smoothstep(0.42, 0.95, patches.b);
  diffuseColor.rgb *= (1.0 - 0.17 * tracks - 0.13 * oil) * (0.82 + 0.36 * patches.r) * (1.0 - 0.3 * seam);
  roughnessFactor = mix(roughnessFactor, mix(0.74, 0.42, uNight), 0.75);
  roughnessFactor -= tracks * 0.07 + seam * 0.06 + damp * mix(0.08, 0.24, uNight);
  roughnessFactor = clamp(roughnessFactor, 0.12, 1.0);`;

// A lit room behind the glass. The view ray is followed to the back wall, the sides, the floor or the ceiling.
const ROOM = `
  vec3 roomAt(vec2 cell, vec3 eye) {
    vec3 ray = vec3(-eye.x, -eye.y, max(eye.z, 0.12) * 0.9);
    vec2 at = fract(cell) * 2.0 - 1.0;
    vec3 inverse = 1.0 / (abs(ray) + 0.0001);
    vec2 side = (1.0 - at * sign(ray.xy)) * inverse.xy;
    float back = 2.0 * inverse.z;
    float t = min(min(side.x, side.y), back);
    vec2 seen = at + ray.xy * t;
    float deep = t * ray.z * 0.5;
    if (t == back) return textureLod(uDetail, vec3(seen * 0.5 + 0.5, ${(LAYER.room - 1).toFixed(1)}), 1.5).rgb * 1.5;
    float lamp = 0.35 + 0.75 * exp(-length(vec2(seen.x, deep - 0.5)) * 1.8);
    if (t == side.y) return ray.y > 0.0 ? vec3(1.25, 1.15, 0.95) * lamp * 1.3 : vec3(0.36, 0.27, 0.19) * lamp;
    return vec3(0.85, 0.76, 0.62) * (0.5 + 0.35 * deep) * (0.75 + 0.25 * seen.y);
  }`;

// Runs once roughness is known. pane: how much of this pixel is window glass, 0 to 1. bump: slope of the texture.
const FINISH = `
  float roughnessFactor = vFinish.x;
  int glowKind = int(vFinish.z * 10.0 + 0.5);
  int skin = int(vSurface.x + 0.5);
  // Far away a texture has faded into its own average, which is the plain colour. So skip looking it up.
  #ifdef RELIEF
    bool textured = dot(vFogOffset, vFogOffset) < 14400.0;
  #else
    bool textured = dot(vFogOffset, vFogOffset) < 4900.0;
  #endif
  vec2 bump = vec2(0.0);
  float pane = 0.0;
  vec2 paneCell = vec2(0.0);
  #ifdef GROUND
    if (skin == ${TERRAIN}) {
      ${LAND}
    } else
  #endif
  if (skin > 0 && textured) {
    vec4 detail = layerAt(uDetail, vSkin, skin);
    diffuseColor.rgb *= detail.rgb * 2.0;
    roughnessFactor = detail.a;
    #ifdef RELIEF
      vec4 relief = layerAt(uRelief, vSkin, skin);
      bump = relief.xy * 2.0 - 1.0;
      diffuseColor.rgb *= 0.72 + 0.42 * relief.z;
    #endif
    #ifdef GROUND
      if (glowKind == 7) {
        ${ROAD}
      } else if (skin == ${LAYER.sidewalk} || skin == ${LAYER.tile}) {
        diffuseColor.rgb *= 1.0 - 0.42 * exp(-vCell.x * 5.0); // Grime along the kerb.
      }
    #endif
  } else if (glowKind == 7) roughnessFactor = mix(0.74, 0.42, uNight); // Asphalt is damp at night.
  #ifdef BUILDINGS
    int bay = int((vCell.y < 1.0 ? vSurface.w : vSurface.y) + 0.5);
    if (bay > 0) {
      vec4 frame = layerAt(uDetail, vCell, bay);
      pane = 1.0 - frame.a;
      paneCell = floor(vCell);
      diffuseColor.rgb = mix(diffuseColor.rgb * frame.rgb * 2.0, bay == ${LAYER.curtain} ? vec3(0.055, 0.1, 0.145) : vec3(0.04, 0.055, 0.07), pane);
      roughnessFactor = mix(roughnessFactor, 0.08, pane);
      #ifdef RELIEF
        vec2 reveal = layerAt(uRelief, vCell, bay).xy * 2.0 - 1.0;
        // No two panes sit quite level, so reflections break from one window to the next.
        vec2 tilt = (vec2(hash21(paneCell + vFinish.w * 91.0), hash21(paneCell.yx + vFinish.w * 47.0)) - 0.5) * 0.035;
        bump = mix(bump, tilt, pane) + reveal;
      #endif
    }
    // Walls darken toward the ground they stand on.
    float wallY = cameraPosition.y + vFogOffset.y;
    float foot = smoothstep(-0.4, 0.1, wallY) * (1.0 - smoothstep(0.0, 2.2, wallY));
    diffuseColor.rgb *= 1.0 - 0.38 * foot * foot;
  #endif`;

const BUMP = `
  #ifdef RELIEF
    if (abs(bump.x) + abs(bump.y) > 0.012) {
      vec3 across = normalize(vAlong - normal * dot(vAlong, normal));
      normal = normalize(normal + across * bump.x + cross(normal, across) * bump.y);
    }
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
      totalEmissiveRadiance += diffuseColor.rgb * uNight * (abs(up.y) < 0.5 ? 1.9 : 0.12);
    }
    else if (glowKind == 8) totalEmissiveRadiance += diffuseColor.rgb * (0.9 + uNight * 0.8);
    else if (glowKind == 6) totalEmissiveRadiance += diffuseColor.rgb * uNight * 5.0;
    #ifdef BUILDINGS
      if (pane > 0.0 && uNight > 0.01) {
        float seed = floor(vFinish.w * 255.0 + 0.5); // Whole steps, or tiny rounding turns into speckles.
        float who = hash21(paneCell + seed * 3.17);
        float tone = hash21(paneCell.yx * 1.7 + seed * 1.31);
        float on = smoothstep(0.62, 0.66, who + uNight * 0.12) * (0.45 + 0.55 * tone);
        vec3 light = tone > 0.86 ? vec3(0.45, 0.85, 1.0) : tone < 0.1 ? vec3(1.0, 0.45, 0.75) : vec3(1.0, 0.72, 0.4);
        light *= uNight * 0.95;
        #ifdef RELIEF
          if (on > 0.01) {
            vec3 facing = normalize(vNormal);
            vec3 across = normalize(vAlong);
            vec3 eye = normalize(vViewPosition);
            light *= 0.25 + roomAt(vCell, vec3(dot(eye, across), dot(eye, cross(facing, across)), dot(eye, facing)));
          }
        #endif
        totalEmissiveRadiance += light * pane * on;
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

// kind: { buildings, ground, charred, sway, rim: share of the edge light, lift: extra fill, so dark clothes keep their shape }
function finished(options, { buildings = false, ground = false, charred = false, sway = false, rim = 1, lift = 0 }) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, ...options });
  material.defines = { ...material.defines, SKY_FOG: '', RIM_SHARE: rim.toFixed(2), LIFT: lift.toFixed(3), ...(buildings && { BUILDINGS: '' }), ...(ground && { GROUND: '' }), ...(charred && { CHARRED: '' }) };
  const { detail, relief } = surfaceTextures();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, skyUniforms(), { uRim: U.uRim, uNight: U.uNight, uLightDir: U.uLightDir, uGround: U.uGround, uTime: U.uTime, uWaterLevel: U.uWaterLevel, uDetail: { value: detail }, uRelief: { value: relief } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PLACE_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${PLACE}${sway ? SWAY : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uLightDir;\n${PARS}\n#if defined(BUILDINGS) && defined(RELIEF)\n${ROOM}\n#endif`)
      .replace('#include <roughnessmap_fragment>', FINISH)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = skin == ${TERRAIN} ? 0.0 : vFinish.y;`)
      .replace('#include <normal_fragment_maps>', BUMP)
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

export function createMaterials() {
  const materials = {
    ground: finished({}, { ground: true, rim: 0 }),
    solid: finished({}, { buildings: true, rim: 0.35 }),
    model: finished({}, { rim: 1, lift: 0.35 }),
    foliage: finished({}, { sway: true, rim: 0.6, lift: 0.2 }),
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

// relief: normal maps, and rooms you can look into behind lit windows. sharpness: see TextureFactory.
export function setDetail(materials, { relief, sharpness }) {
  sharpenSurfaces(sharpness);
  for (const m of [materials.ground, materials.solid, materials.model, materials.foliage]) {
    if (relief) m.defines.RELIEF = '';
    else delete m.defines.RELIEF;
    m.needsUpdate = true;
  }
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
