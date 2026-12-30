// Greybox stand-ins, used by AssetManager whenever a .glb is not available.
// Models face +Z, stand on y = 0, and use the same node names a .glb should provide.
import { part } from './GeometryWriter.js';
import { CHARACTERS } from './CharacterModels.js';
import { PLANTS } from './PlantModels.js';
import { VEHICLES } from './VehicleModels.js';
import { WEAPONS } from './WeaponModels.js';

const MODELS = {
  // Folding table with Ray's blueprint on it.
  plan_table: (m) => part(m, 'plan_table', (w) => {
    w.box(0, 0.82, 0, 1.9, 0.06, 1, '#7a5a3c', { bottom: true });
    for (const x of [-0.85, 0.85]) for (const z of [-0.4, 0.4]) w.box(x, 0, z, 0.07, 0.82, 0.07, '#4d3a28');
    w.box(0, 0.885, 0, 1.4, 0.012, 0.8, '#2459a6');
    for (const [x, z, a, b] of [[0, -0.25, 1.1, 0.02], [0, 0.25, 1.1, 0.02], [-0.55, 0, 0.02, 0.5], [0.55, 0, 0.02, 0.5], [0.1, 0, 0.02, 0.5], [-0.2, 0.05, 0.6, 0.02]]) w.box(x, 0.898, z, a, 0.006, b, '#dfe9f7');
    w.box(0.36, 0.898, 0.08, 0.24, 0.008, 0.2, '#e2553c'); // The vault.
    w.box(-0.8, 0.88, 0.32, 0.14, 0.14, 0.14, '#e7e2d3');
  }),

  duffel: (m) => part(m, 'duffel', (w) => {
    w.box(0, 0, 0, 0.8, 0.3, 0.36, '#3d4a38', { taper: 0.9 });
    w.box(0, 0.29, 0, 0.6, 0.02, 0.06, '#1b1d20');
    for (const x of [-0.2, 0.2]) w.box(x, 0, 0, 0.05, 0.31, 0.38, '#1b1d20');
  }),

  corkboard: (m) => part(m, 'corkboard', (w) => {
    w.box(0, 0, 0, 3, 1.7, 0.08, '#6b4a30');
    w.box(0, 0.08, 0.03, 2.84, 1.54, 0.06, '#b58a5a');
    w.box(-0.85, 0.35, 0.07, 0.9, 0.62, 0.02, '#2459a6');
    for (const [x, y, c] of [[-1, 1.12, '#e9e4d8'], [-0.5, 1.16, '#d8c0a0'], [0.2, 1.05, '#e9e4d8'], [0.75, 1.1, '#ead9a0'], [0.2, 0.4, '#e9e4d8'], [0.9, 0.36, '#e2b0a8']]) w.box(x, y, 0.07, 0.36, 0.32, 0.02, c);
    for (const [x, y] of [[-1, 1.4], [0.2, 1.34], [0.75, 1.39], [0.2, 0.69]]) w.box(x, y, 0.09, 0.05, 0.05, 0.03, '#d7281f');
  }),

  // Hinge at the origin, 2.4 m wide along +X.
  vault_door: (m) => part(m, 'vault_door', (w) => {
    w.box(1.2, 0, 0, 2.4, 2.9, 0.34, '#7d868e');
    w.box(1.2, 0.35, 0.18, 1.8, 2.2, 0.06, '#5b636b');
    w.box(1.2, 1.35, 0.24, 1.0, 0.14, 0.1, '#d8b04a');
    w.box(1.2, 0.92, 0.24, 0.14, 1.0, 0.1, '#d8b04a');
    w.box(1.2, 0.35, -0.18, 1.8, 2.2, 0.06, '#5b636b');
  }),

  // A section of the Reserve's rear wall, centered, 4 m wide.
  breach_wall: (m) => part(m, 'breach_wall', (w) => {
    w.box(0, 0, 0, 4, 3.2, 0.4, '#b3b7b8');
    for (const y of [0.8, 1.6, 2.4]) w.box(0, y, 0, 4, 0.05, 0.42, '#8f9598');
  }),

  gold_stack: (m) => part(m, 'gold_stack', (w) => {
    w.box(0, 0, 0, 1.2, 0.14, 0.9, '#6b4a35');
    for (const [y, n] of [[0.14, 3], [0.28, 2], [0.42, 1]]) for (let k = 0; k < n; k++) w.box(0, y, (k - (n - 1) / 2) * 0.27, 0.95, 0.13, 0.23, k % 2 ? '#d9a92f' : '#f0c94a');
  }),

  cash_pallet: (m) => part(m, 'cash_pallet', (w) => {
    w.box(0, 0, 0, 1.2, 0.14, 0.9, '#8a6844');
    for (const x of [-0.28, 0.28]) for (const z of [-0.2, 0.2]) w.box(x, 0.14, z, 0.52, 0.44, 0.37, '#7fae7c');
    for (const z of [-0.2, 0.2]) w.box(0, 0.32, z, 1.1, 0.08, 0.38, '#efeadb');
  }),

  cargo_crate: (m) => part(m, 'cargo_crate', (w) => {
    w.box(0, 0, 0, 1.1, 0.8, 0.8, '#a57f52');
    w.box(0, 0.34, 0, 1.13, 0.12, 0.83, '#b5312a');
  }),

  watch_tray: (m) => part(m, 'watch_tray', (w) => {
    w.box(0, 0, 0, 0.8, 0.07, 0.44, '#1d2230');
    for (const x of [-0.24, 0, 0.24]) for (const z of [-0.1, 0.1]) w.box(x, 0.07, z, 0.13, 0.06, 0.13, '#f0c94a');
  }),

  gem_tray: (m) => part(m, 'gem_tray', (w) => {
    w.box(0, 0, 0, 0.8, 0.1, 0.5, '#43203f');
    for (const x of [-0.22, 0, 0.22]) w.box(x, 0.1, 0, 0.15, 0.12, 0.15, '#8fe6f2', { taper: 0.3 });
  }),

  gas_can: (m) => part(m, 'gas_can', (w) => {
    w.box(0, 0, 0, 0.42, 0.5, 0.24, '#c62f25');
    w.box(0.1, 0.5, 0, 0.1, 0.12, 0.1, '#e8c24a');
  }),

  briefcase: (m) => part(m, 'briefcase', (w) => {
    w.box(0, 0, 0, 0.5, 0.34, 0.13, '#23262b');
    w.box(0, 0.34, 0, 0.16, 0.05, 0.03, '#c9ced3');
  }),

  pole: (m) => part(m, 'pole', (w) => {
    w.box(0, 0, 0, 0.28, 8.6, 0.28, '#6b5136');
    w.box(0, 7.6, 0, 2.6, 0.16, 0.16, '#5a432c');
  }),

  barrier: (m) => part(m, 'barrier', (w) => {
    w.box(0, 0, 0, 3.2, 0.3, 0.8, '#b7b5ae');
    w.box(0, 0.3, 0, 3.2, 0.8, 0.5, '#c6c4bd', { taper: 1, taperZ: 0.5 });
  }),

  streetlight: (m) => part(m, 'streetlight', (w) => {
    w.box(0, 0, 0, 0.34, 0.5, 0.34, '#4d5358');
    w.box(0, 0.4, 0, 0.16, 6, 0.16, '#6a7177', { taper: 0.7 });
    w.box(0.8, 6.3, 0, 1.8, 0.1, 0.12, '#6a7177');
    w.box(1.5, 6.2, 0, 0.6, 0.12, 0.26, '#fff0c4', { bottom: true });
  }),

  stop_sign: (m) => part(m, 'stop_sign', (w) => {
    w.box(0, 0, 0, 0.08, 2.3, 0.08, '#a7adb1');
    // Octagon: three stacked slabs. The red face looks back at arriving traffic.
    for (const [z, color] of [[-0.075, '#c4201d'], [-0.05, '#9aa0a4']]) {
      w.box(0, 1.85, z, 0.4, 0.2, 0.025, color, { bottom: true });
      w.box(0, 2.02, z, 0.76, 0.4, 0.025, color, { bottom: true });
      w.box(0, 2.39, z, 0.4, 0.2, 0.025, color);
    }
    w.box(0, 2.15, -0.09, 0.56, 0.14, 0.02, '#f3f1ec');
  }),

  hydrant: (m) => part(m, 'hydrant', (w) => {
    w.box(0, 0, 0, 0.42, 0.1, 0.42, '#8f2019');
    w.box(0, 0.1, 0, 0.28, 0.5, 0.28, '#c62f25');
    w.box(0, 0.6, 0, 0.36, 0.08, 0.36, '#8f2019');
    w.box(0, 0.68, 0, 0.26, 0.18, 0.26, '#c62f25', { taper: 0.5 });
    w.box(0, 0.36, 0, 0.52, 0.14, 0.14, '#a5271f');
    w.box(0, 0.34, 0.16, 0.16, 0.18, 0.14, '#a5271f');
  }),

  trash_can: (m) => part(m, 'trash_can', (w) => {
    w.box(0, 0, 0, 0.56, 0.85, 0.56, '#4a5a50', { taper: 1.12 });
    w.box(0, 0.85, 0, 0.68, 0.12, 0.68, '#36423b', { taper: 0.8 });
  }),

  fence: (m) => part(m, 'fence', (w) => {
    for (const y of [0.28, 0.76]) w.box(0, y, 0, 3, 0.1, 0.05, '#8a6844');
    for (let i = 0; i < 9; i++) w.box(-1.36 + i * 0.34, 0, 0.04, 0.2, 1.02 + (i % 3) * 0.05, 0.04, i % 2 ? '#a57f52' : '#97744a');
  }),

  cone: (m) => part(m, 'cone', (w) => {
    w.box(0, 0, 0, 0.44, 0.05, 0.44, '#d9551a');
    w.box(0, 0.05, 0, 0.3, 0.28, 0.3, '#f26a1f', { taper: 0.72 });
    w.box(0, 0.33, 0, 0.216, 0.14, 0.216, '#f6f3ec', { taper: 0.76 });
    w.box(0, 0.47, 0, 0.164, 0.2, 0.164, '#f26a1f', { taper: 0.4 });
  }),

  car_door: (m) => part(m, 'car_door', (w) => {
    // Hinge at the origin, door reaching back along -Z.
    w.box(0, 0, -0.55, 0.08, 0.44, 1.1, '#3b3e43', { bottom: true });
    w.box(0, 0.44, -0.55, 0.05, 0.4, 0.9, '#1d2933');
  }),

  cash: (m) => part(m, 'cash', (w) => {
    w.box(0, 0, 0, 0.34, 0.1, 0.17, '#5f9e62', { bottom: true });
    w.box(0, 0.1, 0, 0.09, 0.012, 0.175, '#f0ead2');
  }),

  spike_strip: (m) => part(m, 'spike_strip', (w) => {
    w.box(0, 0, 0, 14, 0.05, 0.7, '#22252a');
    for (let i = 0; i < 28; i++) w.box(-6.75 + i * 0.5, 0.05, i % 2 ? 0.16 : -0.16, 0.1, 0.16, 0.1, '#c9ced3', { taper: 0.1 });
    for (const x of [-6.9, 6.9]) w.box(x, 0, 0, 0.3, 0.2, 0.8, '#f0a51e');
  }),

  safe: (m) => part(m, 'safe', (w) => {
    w.box(0, 0, 0, 0.9, 1.1, 0.8, '#4a4f55');
    w.box(0, 0.08, 0.41, 0.76, 0.94, 0.04, '#6b727a');
    w.box(0.18, 0.5, 0.45, 0.2, 0.2, 0.06, '#d8b04a');
    w.box(-0.24, 0.42, 0.45, 0.06, 0.3, 0.06, '#c9ced3');
  }),

  bumper: (m) => part(m, 'bumper', (w) => { w.polish(); w.box(0, 0, 0, 1.85, 0.15, 0.17, '#c9ccd0', { bevel: 0.045, bottom: true }); }),

  barricade: (m) => part(m, 'barricade', (w) => {
    for (const x of [-1.4, 1.4]) w.box(x, 0, 0, 0.14, 2.2, 0.5, '#e8e6df', { taperZ: 0.3 });
    for (const y of [0.7, 1.5]) {
      for (let i = 0; i < 8; i++) w.box(-1.575 + i * 0.45, y, 0.2, 0.45, 0.42, 0.08, i % 2 ? '#f4f1ea' : '#ee6a1c');
    }
    for (const x of [-1.4, 1.4]) w.box(x, 2.2, 0, 0.24, 0.24, 0.24, '#ffb020');
  }),
};

export const MODEL_NAMES = [MODELS, PLANTS, WEAPONS, CHARACTERS, VEHICLES].flatMap(Object.keys);

// options: { paint, damaged, far } for vehicles.
export function buildProcedural(name, materials, specs, options = {}) {
  if (PLANTS[name]) return part(materials.foliage, name, PLANTS[name]);
  if (WEAPONS[name]) return part(materials.model, 'weapon', WEAPONS[name]);
  if (CHARACTERS[name]) return CHARACTERS[name](materials.model);
  if (VEHICLES[name]) return VEHICLES[name](materials.model, specs[name], options);
  return MODELS[name](materials.model, specs, options);
}
