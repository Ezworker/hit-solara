// The light of the world: sun or moon with shadows, sky fill, haze, sky dome, and the reflections everything shiny
// shows. All of it follows one clock. Colours and strengths live in data/atmosphere.json.
import * as THREE from 'three';
import { createSky, createStudio } from '../world/Sky.js';
import { U, updateSigns } from './SharedUniforms.js';
import { showLampLight } from './Surfaces.js';

const COLORS = ['zenith', 'horizon', 'glow', 'cloud', 'sun', 'skyFill', 'groundFill', 'rim', 'shallow', 'deep', 'tintLow', 'tintHigh'];
const NUMBERS = ['sunPower', 'fill', 'rimPower', 'exposure', 'env', 'haze', 'night', 'unlit', 'bloom', 'threshold', 'saturation', 'contrast', 'shafts'];
const WIDTH = COLORS.length * 3 + NUMBERS.length;
const at = Object.fromEntries([...COLORS.map((k, i) => [k, i * 3]), ...NUMBERS.map((k, i) => [k, COLORS.length * 3 + i])]);
const REACH = 52; // Metres of shadow around the player.
const SETTLE = 1.6; // How fast a new time of day takes over.

export class LightingSystem {
  constructor(renderer, scene, camera, data) {
    Object.assign(this, { renderer, scene, camera, data });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.type = THREE.PCFShadowMap; // The soft one. three.js 0.188 dropped PCFSoftShadowMap.

    this.frames = data.frames.map((f) => ({ hour: f.hour, values: this.pack(f) }));
    this.now = new Float32Array(WIDTH);
    this.goal = new Float32Array(WIDTH);
    this.lastEnv = new Float32Array(WIDTH);
    this.hour = data.start;
    this.choice = 'dynamic';
    this.mood = null;
    this.hazeOn = true;

    scene.fog = new THREE.Fog('#ffffff', 0, 340); // Carries haze density and draw distance, see SharedUniforms.js.
    this.fill = new THREE.HemisphereLight();
    this.sun = new THREE.DirectionalLight();
    const { shadow } = this.sun;
    Object.assign(shadow.camera, { left: -REACH, right: REACH, top: REACH, bottom: -REACH, near: 1, far: 330 });
    shadow.normalBias = 0.05;
    shadow.bias = -0.0004;
    this.sun.castShadow = true;
    scene.add(this.fill, this.sun, this.sun.target, createSky());

    U.uMoonDir.value.set(...data.moon).normalize();
    this.studio = createStudio();
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.env = null;
    this.envAge = 0;
    this.lightTo = new THREE.Vector3();
    this.settle(true);
  }

  pack(frame) {
    const values = new Float32Array(WIDTH);
    for (const k of COLORS) new THREE.Color(frame[k]).toArray(values, at[k]);
    for (const k of NUMBERS) values[at[k]] = frame[k];
    return values;
  }

  get(name) { return this.now[at[name]]; }
  copy(name, color) { return color.fromArray(this.now, at[name]); }

  // --- The clock ---------------------------------------------------------------

  get isNight() { return this.clock > this.data.moonFrom || this.clock < this.data.sunrise - 0.4; }

  // The hour being shown: a cutscene's mood, the player's pick, or the running clock.
  get clock() {
    const { moods, presets } = this.data;
    return moods[this.mood] ?? presets[this.choice] ?? this.hour;
  }

  // choice: 'dynamic' or a name in "presets".
  setTime(choice) { this.choice = choice; }

  // mood: a name in "moods" for a cutscene, or nothing to go back. Both are cuts, not fades.
  setMood(mood) {
    if ((mood ?? null) === this.mood) return;
    this.mood = mood ?? null;
    this.settle(true);
  }

  setHaze(on) {
    this.hazeOn = on;
    U.uShafts.value = on ? 1 : 0;
    this.apply();
  }

  // level: an entry of data/graphics.json. The haze closes just before the draw distance, so nothing pops in.
  setQuality({ far, shadows }) {
    this.scene.fog.far = U.uFar.value = far - 6;
    const { shadow } = this.sun;
    this.sun.castShadow = shadows > 0;
    if (shadows && shadow.mapSize.x !== shadows) {
      shadow.mapSize.set(shadows, shadows);
      shadow.map?.dispose();
      shadow.map = null;
    }
  }

  sample(hour, out) {
    const { frames } = this;
    let i = frames.findIndex((f) => f.hour > hour);
    if (i < 0) i = 0;
    const b = frames[i];
    const a = frames[(i + frames.length - 1) % frames.length];
    const span = (b.hour - a.hour + 24) % 24 || 24;
    const t = ((hour - a.hour + 24) % 24) / span;
    for (let k = 0; k < WIDTH; k++) out[k] = a.values[k] + (b.values[k] - a.values[k]) * t;
  }

  // dt: game time in seconds, 0 while paused.
  update(dt, realDt) {
    const { minutesPerDay, nightSpeed } = this.data;
    const dark = this.hour > 20.5 || this.hour < 5;
    if (this.choice === 'dynamic' && !this.mood) this.hour = (this.hour + (dt / 60 / minutesPerDay) * 24 * (dark ? nightSpeed : 1)) % 24;
    U.uTime.value += dt;
    this.envAge += realDt;
    this.settle(false, realDt);
  }

  // Moves everything toward the current hour. cut: at once.
  settle(cut, dt = 0) {
    this.sample(this.clock, this.goal);
    const ease = cut ? 1 : 1 - Math.exp(-SETTLE * dt);
    const { now, goal } = this;
    for (let k = 0; k < WIDTH; k++) now[k] += (goal[k] - now[k]) * ease;
    this.aimLights(ease);
    this.apply();
    this.refreshReflections(cut);
  }

  // The sun rises in the east, stands in the south at noon and sets in the west. The moon stays put.
  aimLights(ease) {
    const { sunrise, sunset, peak } = this.data;
    const share = (this.clock - sunrise) / (sunset - sunrise);
    const height = Math.sin(share * Math.PI) * THREE.MathUtils.degToRad(peak);
    const turn = share * Math.PI;
    aim.set(Math.cos(turn) * Math.cos(height), Math.sin(height), Math.sin(turn) * 0.75 * Math.cos(height) + 0.12).normalize();
    U.uSunDir.value.lerp(aim, ease).normalize();
    this.lightTo.copy(this.isNight ? U.uMoonDir.value : aim);
    if (this.lightTo.y < 0.17) this.lightTo.y = 0.17; // Low light still has to clear the kerbs.
    U.uLightDir.value.lerp(this.lightTo.normalize(), ease).normalize();
  }

  apply() {
    const { scene, sun, fill } = this;
    for (const [name, uniform] of UNIFORMS) this.copy(name, uniform.value);
    U.uRim.value.multiplyScalar(this.get('rimPower'));
    U.uSunColor.value.multiplyScalar(Math.min(1.3, this.get('sunPower') * 0.45));
    U.uNight.value = this.get('night');
    U.uUnlit.value = this.get('unlit');
    U.uHaze.value = scene.fog.near = this.hazeOn ? this.get('haze') : 0;
    this.copy('horizon', scene.fog.color);
    this.copy('sun', sun.color);
    sun.intensity = this.get('sunPower');
    this.copy('skyFill', fill.color);
    this.copy('groundFill', fill.groundColor);
    fill.intensity = this.get('fill');
    scene.environmentIntensity = this.get('env');
    this.renderer.toneMappingExposure = this.get('exposure');
    updateSigns();
    showLampLight();
  }

  // Reflections are redrawn in small steps as the light changes, every ten seconds or so of a running day.
  refreshReflections(cut) {
    if (!cut && this.envAge < 0.7) return;
    let change = 0;
    for (let k = 0; k < 9; k++) change += Math.abs(this.now[k] - this.lastEnv[k]);
    change += Math.abs(this.get('night') - this.lastEnv[at.night]);
    if (this.env && change < 0.14) return;
    this.envAge = 0;
    this.lastEnv.set(this.now);
    const before = this.env;
    this.env = this.pmrem.fromScene(this.studio, 0, 0.1, 30, { size: 128 });
    this.scene.environment = this.env.texture;
    before?.dispose();
  }

  // Keeps the shadows around a point, a little toward where the camera looks. Moves in whole shadow pixels, so
  // edges never shimmer.
  follow(x, z) {
    const { sun, camera } = this;
    const { shadow } = sun;
    camera.getWorldDirection(aim);
    const flat = Math.hypot(aim.x, aim.z) || 1;
    centre.set(x + (aim.x / flat) * 20, 0, z + (aim.z / flat) * 20);
    const dir = U.uLightDir.value;
    side.set(dir.z, 0, -dir.x).normalize();
    rise.crossVectors(dir, side);
    const pixel = (REACH * 2) / shadow.mapSize.x;
    const a = centre.dot(side);
    const b = centre.dot(rise);
    centre.addScaledVector(side, Math.round(a / pixel) * pixel - a).addScaledVector(rise, Math.round(b / pixel) * pixel - b);
    sun.target.position.copy(centre);
    sun.position.copy(centre).addScaledVector(dir, 170);
  }
}

const UNIFORMS = [['zenith', U.uZenith], ['horizon', U.uHorizon], ['glow', U.uGlow], ['cloud', U.uCloud], ['sun', U.uSunColor],
  ['groundFill', U.uGround], ['rim', U.uRim], ['shallow', U.uShallow], ['deep', U.uDeep]];
const [aim, centre, side, rise] = [0, 0, 0, 0].map(() => new THREE.Vector3());
