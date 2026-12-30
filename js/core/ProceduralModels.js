// Greybox stand-ins, used by AssetManager whenever a .glb is not available.
// Models face +Z, stand on y = 0, and use the same node names a .glb should provide.
import * as THREE from 'three';
import { GeometryWriter } from './GeometryWriter.js';

function part(material, name, build) {
  const w = new GeometryWriter();
  build(w);
  const mesh = new THREE.Mesh(w.build(), material);
  mesh.name = name;
  mesh.castShadow = true;
  return mesh;
}

function pivot(name, x, y, z, ...children) {
  const node = new THREE.Group();
  node.name = name;
  node.position.set(x, y, z);
  node.add(...children);
  return node;
}

function wheel(material, name, x, z, radius, hub) {
  const width = 0.26;
  const mesh = part(material, `${name}_tyre`, (w) => {
    const sides = 14;
    for (let i = 0; i < sides; i++) {
      const [a, b] = [i, i + 1].map((k) => (k / sides) * Math.PI * 2);
      const at = (t, r, px) => [px, Math.cos(t) * r, Math.sin(t) * r];
      const mid = (a + b) / 2;
      const X = width / 2;
      w.quad(at(a, radius, -X), at(b, radius, -X), at(b, radius, X), at(a, radius, X), [0, Math.cos(mid), Math.sin(mid)], '#1b1c1e');
      // Alternating hub segments make the spin visible.
      const spoke = i % 2 ? hub : '#2b2d30';
      w.quad([X, 0, 0], at(a, radius, X), at(b, radius, X), [X, 0, 0], [1, 0, 0], '#1b1c1e');
      w.quad([X + 0.01, 0, 0], at(a, radius * 0.62, X + 0.01), at(b, radius * 0.62, X + 0.01), [X + 0.01, 0, 0], [1, 0, 0], spoke);
      w.quad([-X, 0, 0], at(b, radius, -X), at(a, radius, -X), [-X, 0, 0], [-1, 0, 0], '#1b1c1e');
      w.quad([-X - 0.01, 0, 0], at(b, radius * 0.62, -X - 0.01), at(a, radius * 0.62, -X - 0.01), [-X - 0.01, 0, 0], [-1, 0, 0], spoke);
    }
  });
  return pivot(name, x, radius, z, mesh);
}

function car(material, spec, hub, body) {
  const root = new THREE.Group();
  root.add(pivot('body', 0, 0, 0, part(material, 'shell', body)));
  const x = spec.track / 2;
  const z = spec.wheelBase / 2;
  for (const [name, sx, sz] of [['wheel_FL', 1, 1], ['wheel_FR', -1, 1], ['wheel_RL', 1, -1], ['wheel_RR', -1, -1]]) {
    root.add(wheel(material, name, x * sx, z * sz, spec.wheelRadius, hub));
  }
  return root;
}

const GLASS = '#1d2933';

function lights(w, y, front, rear, x) {
  for (const side of [-1, 1]) {
    w.box(side * x, y, front, 0.34, 0.2, 0.08, '#fff3cf');
    w.box(side * x, y, rear, 0.42, 0.16, 0.08, '#d1271f');
  }
}

const MODELS = {
  muscle_car: (m, specs) => car(m, specs.muscle_car, '#c9ccd0', (w) => {
    const yellow = '#f2b90f';
    const black = '#17181a';
    w.box(0, 0.26, 0, 1.9, 0.3, 4.7, black, { bottom: true });
    w.box(0, 0.42, 0, 1.96, 0.42, 4.72, yellow, { taper: 0.95, taperZ: 0.985 });
    w.box(0, 0.8, 1.32, 1.84, 0.1, 1.95, yellow, { taper: 0.94 });
    w.box(0, 0.8, -1.72, 1.86, 0.16, 1.15, yellow, { taper: 0.92 });
    w.box(0, 0.84, -0.42, 1.68, 0.46, 2.05, GLASS, { taper: 0.8, taperZ: 0.6 });
    w.box(0, 1.29, -0.42, 1.36, 0.06, 1.26, yellow);
    for (const x of [-0.3, 0.3]) {
      w.box(x, 0.895, 1.32, 0.3, 0.015, 1.8, black);
      w.box(x, 1.345, -0.42, 0.3, 0.015, 1.24, black);
      w.box(x, 0.955, -1.72, 0.3, 0.015, 1.04, black);
    }
    w.box(0, 0.88, 1.15, 0.62, 0.13, 0.8, black, { taper: 0.8 });
    for (const x of [-0.98, 0.98]) w.box(x, 0.5, 0, 0.02, 0.1, 3.9, black);
    w.box(0, 0.98, -2.16, 1.7, 0.08, 0.34, black);
    w.box(0, 0.5, 2.36, 1.5, 0.24, 0.06, black);
    w.box(0, 0.3, 2.4, 1.9, 0.14, 0.14, '#b9bdc2');
    w.box(0, 0.3, -2.4, 1.9, 0.14, 0.14, '#b9bdc2');
    lights(w, 0.54, 2.39, -2.36, 0.66);
  }),

  sedan: (m, specs) => car(m, specs.sedan, '#a9adb2', (w) => {
    const paint = '#7e98a8';
    w.box(0, 0.28, 0, 1.78, 0.28, 4.5, '#202225', { bottom: true });
    w.box(0, 0.42, 0, 1.84, 0.48, 4.52, paint, { taper: 0.95, taperZ: 0.98 });
    w.box(0, 0.88, -0.2, 1.64, 0.48, 2.5, GLASS, { taper: 0.82, taperZ: 0.66 });
    w.box(0, 1.35, -0.2, 1.36, 0.07, 1.68, paint);
    lights(w, 0.62, 2.23, -2.23, 0.66);
  }),

  pickup: (m, specs) => car(m, specs.pickup, '#8d9196', (w) => {
    const paint = '#a4502f';
    w.box(0, 0.4, 0, 1.86, 0.26, 5.2, '#202225', { bottom: true });
    w.box(0, 0.6, 1.8, 1.96, 0.55, 1.62, paint, { taper: 0.95, taperZ: 0.96 });
    w.box(0, 0.6, 0.2, 1.96, 0.55, 1.62, paint);
    w.box(0, 1.15, 0.22, 1.82, 0.58, 1.56, GLASS, { taper: 0.84, taperZ: 0.72 });
    w.box(0, 1.72, 0.22, 1.54, 0.08, 1.16, paint);
    w.box(0, 0.6, -1.6, 1.8, 0.1, 2.0, '#3b3d40');
    for (const x of [-0.92, 0.92]) w.box(x, 0.6, -1.6, 0.12, 0.52, 2.0, paint);
    w.box(0, 0.6, -2.56, 1.96, 0.52, 0.1, paint);
    lights(w, 0.8, 2.6, -2.62, 0.72);
  }),

  mathew: (m) => {
    const denim = '#4a6f9c';
    const pants = '#23262d';
    const skin = '#c48f68';
    const limb = (name, x, y, upper, lower, joint, width, colors) => {
      const low = pivot(joint, 0, -upper, 0, part(m, `${joint}_mesh`, (w) => {
        w.box(0, -lower, 0, width * 0.86, lower, width * 0.9, colors[1]);
        w.box(0, -lower - colors[3], colors[4], width, colors[3] + 0.02, colors[5], colors[2]);
      }));
      const up = part(m, `${name}_mesh`, (w) => w.box(0, -upper, 0, width, upper, width * 1.05, colors[0]));
      return pivot(name, x, y, 0, up, low);
    };
    const leg = [pants, pants, '#5a4030', 0.08, 0.05, 0.28];
    const arm = [denim, denim, skin, 0.1, 0, 0.1];
    const torso = part(m, 'torso_mesh', (w) => {
      w.box(0, 0, 0, 0.36, 0.14, 0.22, pants);
      w.box(0, 0.12, 0, 0.42, 0.46, 0.25, denim, { taper: 1.12 });
      w.box(0, 0.14, 0.127, 0.12, 0.4, 0.02, '#e6e2d8');
      w.box(0, 0.58, 0, 0.13, 0.08, 0.13, skin);
      w.box(0, 0.65, 0.01, 0.2, 0.24, 0.22, skin);
      w.box(0, 0.82, -0.01, 0.22, 0.1, 0.24, '#3a2a1e');
      w.box(0, 0.7, -0.105, 0.21, 0.16, 0.05, '#3a2a1e');
    });
    const torsoPivot = pivot('torso', 0, 0, 0, torso,
      limb('arm_L', 0.29, 0.56, 0.28, 0.26, 'forearm_L', 0.12, arm),
      limb('arm_R', -0.29, 0.56, 0.28, 0.26, 'forearm_R', 0.12, arm));
    const root = new THREE.Group();
    root.add(pivot('hips', 0, 0.9, 0, torsoPivot,
      limb('leg_L', 0.1, 0.02, 0.42, 0.42, 'shin_L', 0.16, leg),
      limb('leg_R', -0.1, 0.02, 0.42, 0.42, 'shin_R', 0.16, leg)));
    return root;
  },

  tree: (m) => part(m, 'tree', (w) => {
    w.box(0, -0.3, 0, 0.5, 2.6, 0.5, '#5e4632', { taper: 0.7 });
    w.box(0, 1.8, 0, 3.6, 2.4, 3.6, '#4c6b34', { taper: 0.85, bottom: true });
    w.box(0.3, 3.9, 0.2, 2.8, 1.9, 2.8, '#5a7b3c', { yaw: 0.7, taper: 0.55 });
  }),

  palm: (m) => part(m, 'palm', (w) => {
    w.box(0, -0.3, 0, 0.42, 7.4, 0.42, '#8c7150', { taper: 0.6 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const out = [Math.sin(a), Math.cos(a)];
      w.box(out[0] * 0.95, 6.95, out[1] * 0.95, 0.62, 0.08, 1.9, '#4f8a45', { yaw: a, slope: 0.3, bottom: true });
      w.box(out[0] * 2.6, 6.75, out[1] * 2.6, 0.5, 0.06, 1.6, '#3f7539', { yaw: a, slope: -0.9, bottom: true });
    }
  }),

  pole: (m) => part(m, 'pole', (w) => {
    w.box(0, 0, 0, 0.28, 8.6, 0.28, '#6b5136');
    w.box(0, 7.6, 0, 2.6, 0.16, 0.16, '#5a432c');
  }),

  barrier: (m) => part(m, 'barrier', (w) => {
    w.box(0, 0, 0, 3.2, 0.3, 0.8, '#b7b5ae');
    w.box(0, 0.3, 0, 3.2, 0.8, 0.5, '#c6c4bd', { taper: 1, taperZ: 0.5 });
  }),

  barricade: (m) => part(m, 'barricade', (w) => {
    for (const x of [-1.4, 1.4]) w.box(x, 0, 0, 0.14, 2.2, 0.5, '#e8e6df', { taperZ: 0.3 });
    for (const y of [0.7, 1.5]) {
      for (let i = 0; i < 8; i++) w.box(-1.575 + i * 0.45, y, 0.2, 0.45, 0.42, 0.08, i % 2 ? '#f4f1ea' : '#ee6a1c');
    }
    for (const x of [-1.4, 1.4]) w.box(x, 2.2, 0, 0.24, 0.24, 0.24, '#ffb020');
  }),
};

export const MODEL_NAMES = Object.keys(MODELS);

export function buildProcedural(name, material, specs) {
  return MODELS[name](material, specs);
}
