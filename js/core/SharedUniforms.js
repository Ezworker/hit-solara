// Values every shader of the picture shares: light, sky, haze and time of day. LightingSystem writes them, and
// materials hold on to these same objects, so one write reaches everything.
import * as THREE from 'three';

const color = () => ({ value: new THREE.Color() });
const number = (value) => ({ value });

export const U = {
  uZenith: color(), uHorizon: color(), uGlow: color(), uCloud: color(), uSunColor: color(), uGround: color(),
  uRim: color(), uShallow: color(), uDeep: color(), // uRim is already multiplied by its strength.
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, // Where the sun is, even when it has set.
  uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
  uLightDir: { value: new THREE.Vector3(0, 1, 0) }, // Sun by day, moon by night.
  uNight: number(0), uUnlit: number(1), uTime: number(0), uWaterLevel: number(0),
  uHaze: number(0.001), uFar: number(340), // Same as scene.fog.near and .far. See the fog chunks below.
  uShafts: number(1), // 0 when Fog & Haze is off.
};

// The sky without sun, stars or clouds. Haze uses it too, so distant things melt into what is behind them.
export const SKY_GLSL = `
  uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGlow; uniform vec3 uSunDir;
  vec3 skyBase(vec3 d) {
    float up = clamp(d.y, 0.0, 1.0);
    float low = pow(1.0 - up, 3.4);
    float s = max(dot(d, uSunDir), 0.0);
    float s4 = s * s * s * s;
    return mix(uZenith, uHorizon, low) + uGlow * (s4 * 0.3 * low + s4 * s4 * s4 * 0.45);
  }`;
export const skyUniforms = () => ({ uZenith: U.uZenith, uHorizon: U.uHorizon, uGlow: U.uGlow, uSunDir: U.uSunDir });

// Exponential haze that thins out with height, and a last stretch that always hides where the world stops being
// drawn. o: from the camera to the point, in world axes.
export const HAZE_GLSL = `
  float hazeAmount(vec3 o, float density, float far) {
    float d = length(o);
    float t = o.y * 0.014;
    float slab = exp(-max(cameraPosition.y, 0.0) * 0.014) * (abs(t) > 0.001 ? (1.0 - exp(-t)) / t : 1.0);
    return max(1.0 - exp(-d * density * slab), smoothstep(far * 0.84, far * 0.99, d));
  }`;

// Replaces the fog of every built-in material. THREE.Fog's near and far carry the density and the draw distance.
// Materials that define SKY_FOG fade into the sky behind them, the rest into the plain horizon colour.
Object.assign(THREE.ShaderChunk, {
  fog_pars_vertex: `#ifdef USE_FOG
    varying vec3 vFogOffset;
  #endif`,
  fog_vertex: `#ifdef USE_FOG
    vFogOffset = mvPosition.xyz * mat3(viewMatrix);
  #endif`,
  fog_pars_fragment: `#ifdef USE_FOG
    uniform vec3 fogColor;
    uniform float fogNear;
    uniform float fogFar;
    varying vec3 vFogOffset;
    ${HAZE_GLSL}
  #endif`,
  fog_fragment: `#ifdef USE_FOG
    float haze = hazeAmount(vFogOffset, fogNear, fogFar);
    #ifdef SKY_FOG
      vec3 behind = skyBase(normalize(vFogOffset));
      #ifdef TONE_MAPPING // Fog comes last in three.js, after the pixel was already prepared for the screen.
        behind = toneMapping(behind);
      #endif
      gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(behind, 1.0)).rgb, haze);
    #else
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, haze);
    #endif
  #endif`,
});

// Unlit things such as signs: brighter at night, so they glow, and calmer by day.
const signs = [];
export function litSign(material, day, night) {
  signs.push({ material, base: material.color.clone(), day, night });
  return material;
}
export function updateSigns() {
  const t = U.uNight.value;
  for (const s of signs) s.material.color.copy(s.base).multiplyScalar(s.day + (s.night - s.day) * t);
}
