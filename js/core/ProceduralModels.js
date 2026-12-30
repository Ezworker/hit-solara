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
  mesh.receiveShadow = true;
  return mesh;
}

// The same, in car paint.
const glossy = (build) => (w) => {
  w.polish();
  build(w);
};

function pivot(name, x, y, z, ...children) {
  const node = new THREE.Group();
  node.name = name;
  node.position.set(x, y, z);
  if (children.length) node.add(...children);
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

// sections: { shell, hood, bumper_F, bumper_R, lamp_L, scuffs, dents }. Pristine cars bake them into
// one mesh. Damaged cars keep them as separate nodes, so they can pop, tilt or fall off.
function car(material, spec, hub, damaged, sections, hinge) {
  const root = new THREE.Group();
  const { shell, hood, bumper_F, bumper_R, lamp_L, scuffs, dents } = sections;
  const body = pivot('body', 0, 0, 0);
  if (damaged) {
    body.add(part(material, 'shell', glossy(shell)));
    const [y, z] = hinge;
    const lid = part(material, 'hood_mesh', glossy(hood));
    lid.geometry.translate(0, -y, -z);
    body.add(pivot('hood', 0, y, z, lid));
    for (const [name, build] of Object.entries({ bumper_F, bumper_R, lamp_L, scuffs, dents })) body.add(part(material, name, glossy(build)));
  } else {
    body.add(part(material, 'shell', glossy((w) => [shell, hood, bumper_F, bumper_R, lamp_L].forEach((build) => build(w)))));
  }
  root.add(body);
  const x = spec.track / 2;
  const z = spec.wheelBase / 2;
  for (const [name, sx, sz] of [['wheel_FL', 1, 1], ['wheel_FR', -1, 1], ['wheel_RL', 1, -1], ['wheel_RR', -1, -1]]) {
    root.add(wheel(material, name, x * sx, z * sz, spec.wheelRadius, hub));
  }
  return root;
}

// Dark scrapes along both flanks. X is half the body width.
function flankMarks(X, y, color, marks) {
  return (w) => {
    for (const side of [-1, 1]) {
      marks.forEach(([z, h, length, dy], i) => w.box(side * X, y + dy + (i % 2) * side * 0.04, z * side, 0.03, h, length, color));
    }
  };
}

const GLASS = '#1d2933';

function lights(w, y, front, rear, x) {
  w.box(-x, y, front, 0.34, 0.2, 0.08, '#fff3cf');
  w.box(x, y, front - 0.03, 0.3, 0.17, 0.08, '#4a4a46'); // Dead lens behind lamp_L.
  for (const side of [-1, 1]) w.box(side * x, y, rear, 0.42, 0.16, 0.08, '#d1271f');
}
const lampLeft = (y, front, x) => (w) => w.box(x, y, front, 0.34, 0.2, 0.08, '#fff3cf');
const chrome = (z, y, width) => (w) => w.box(0, y, z, width, 0.14, 0.16, '#b9bdc2');

// Boxy armoured truck shared by the SWAT van and the federal SUV.
function armoured({ body, trim, length, width, base, roof, nose, stripe, bar }) {
  const half = length / 2;
  const belt = base + (roof - base) * 0.48;
  const cabin = length - nose;
  const back = -half + cabin / 2;
  return {
    shell(w) {
      w.box(0, base - 0.12, 0, width * 0.96, 0.24, length * 0.98, trim, { bottom: true });
      w.box(0, base, 0, width, belt - base - 0.06, length, body, { taper: 0.97, taperZ: 0.99 });
      w.box(0, belt - 0.06, half - nose / 2, width * 0.8, 0.04, nose * 0.8, '#0c0d0f');
      w.box(0, belt - 0.06, back, width * 0.97, roof - belt, cabin, body, { taper: 0.86, taperZ: 0.93 });
      w.box(0, belt + 0.1, back, width * 0.985, (roof - belt) * 0.42, cabin * 0.8, '#1a242c', { taper: 0.93 });
      w.box(0, belt + 0.1, half - nose - 0.02, width * 0.78, (roof - belt) * 0.46, 0.08, '#1a242c');
      for (const x of [-width / 2, width / 2]) w.box(x, base + 0.12, 0, 0.03, 0.14, length * 0.7, stripe);
      for (const x of [-0.45, 0.45]) w.box(x, base - 0.05, half + 0.06, 0.12, 0.6, 0.12, '#3b3e43');
      w.box(0, base + 0.42, half + 0.08, 1.3, 0.1, 0.1, '#3b3e43');
      if (bar) {
        w.box(0.4, roof - 0.08, 0.5, 0.6, 0.14, 0.28, '#d7281f');
        w.box(-0.4, roof - 0.08, 0.5, 0.6, 0.14, 0.28, '#2357d8');
        w.box(0, roof - 0.08, -0.9, 0.9, 0.22, 0.9, trim);
      } else {
        w.box(0.3, base + 0.3, half + 0.02, 0.26, 0.08, 0.04, '#d7281f');
        w.box(-0.3, base + 0.3, half + 0.02, 0.26, 0.08, 0.04, '#2357d8');
      }
      lights(w, base + 0.18, half, -half, width * 0.36);
    },
    hood: (w) => w.box(0, belt - 0.05, half - nose / 2, width * 0.94, 0.09, nose * 0.96, body, { taper: 0.95 }),
    bumper_F: chrome(half + 0.08, base - 0.08, width * 0.95),
    bumper_R: chrome(-half - 0.06, base - 0.08, width * 0.95),
    lamp_L: lampLeft(base + 0.18, half, width * 0.36),
    scuffs: flankMarks(width / 2 + 0.01, base + 0.2, '#55585c', [[1, 0.1, 1.2, 0.05], [-0.9, 0.08, 0.9, 0.2]]),
    dents: flankMarks(width / 2 + 0.015, base + 0.1, '#0b0c0d', [[0.2, 0.26, 1, 0.02], [-1.6, 0.22, 0.9, 0.05]]),
  };
}

// Articulated playable character. look: colours, plus optional width scale and extra(w) torso details.
function hero(m, { jacket, shirt, pants, shoes, skin, hair, width = 1, extra }) {
  const limb = (name, x, y, upper, lower, joint, size, [top, low, end, endHeight, endShift, endDepth]) => {
    const bottom = pivot(joint, 0, -upper, 0, part(m, `${joint}_mesh`, (w) => {
      w.box(0, -lower, 0, size * 0.86, lower, size * 0.9, low);
      w.box(0, -lower - endHeight, endShift, size, endHeight + 0.02, endDepth, end);
    }));
    const above = part(m, `${name}_mesh`, (w) => w.box(0, -upper, 0, size, upper, size * 1.05, top));
    return pivot(name, x, y, 0, above, bottom);
  };
  const leg = [pants, pants, shoes, 0.08, 0.05, 0.28];
  const arm = [jacket, jacket, skin, 0.1, 0, 0.1];
  const torso = part(m, 'torso_mesh', (w) => {
    w.box(0, 0, 0, 0.36 * width, 0.14, 0.22, pants);
    w.box(0, 0.12, 0, 0.42 * width, 0.46, 0.25, jacket, { taper: 1.12 });
    w.box(0, 0.14, 0.127, 0.12, 0.4, 0.02, shirt);
    w.box(0, 0.58, 0, 0.13, 0.08, 0.13, skin);
    w.box(0, 0.65, 0.01, 0.2, 0.24, 0.22, skin);
    w.box(0, 0.82, -0.01, 0.22, 0.1, 0.24, hair);
    w.box(0, 0.7, -0.105, 0.21, 0.16, 0.05, hair);
    for (const x of [-0.05, 0.05]) {
      w.box(x, 0.755, 0.12, 0.034, 0.03, 0.008, '#1d1a18'); // Eyes and brows.
      w.box(x, 0.8, 0.121, 0.05, 0.014, 0.01, hair);
    }
    extra?.(w);
  });
  const shoulder = 0.29 * width;
  const torsoPivot = pivot('torso', 0, 0, 0, torso,
    limb('arm_L', shoulder, 0.56, 0.28, 0.26, 'forearm_L', 0.12, arm),
    limb('arm_R', -shoulder, 0.56, 0.28, 0.26, 'forearm_R', 0.12, arm));
  const root = new THREE.Group();
  root.add(pivot('hips', 0, 0.9, 0, torsoPivot,
    limb('leg_L', 0.1, 0.02, 0.42, 0.42, 'shin_L', 0.16, leg),
    limb('leg_R', -0.1, 0.02, 0.42, 0.42, 'shin_R', 0.16, leg)));
  return root;
}

const isDark = (hex) => [1, 3, 5].every((i) => parseInt(hex.slice(i, i + 2), 16) < 60);

const MODELS = {
  muscle_car: (m, specs, { paint = '#f2b90f', damaged }) => {
    const black = '#17181a';
    const stripe = isDark(paint) ? '#c9ccd0' : black;
    return car(m, specs.muscle_car, '#c9ccd0', damaged, {
      shell(w) {
        w.box(0, 0.26, 0, 1.9, 0.3, 4.7, black, { bottom: true });
        w.box(0, 0.42, 0, 1.96, 0.42, 4.72, paint, { taper: 0.95, taperZ: 0.985 });
        w.box(0, 0.8, 1.32, 1.5, 0.05, 1.7, '#26282b');
        w.box(0, 0.8, -1.72, 1.86, 0.16, 1.15, paint, { taper: 0.92 });
        w.box(0, 0.84, -0.42, 1.68, 0.46, 2.05, GLASS, { taper: 0.8, taperZ: 0.6 });
        w.box(0, 1.29, -0.42, 1.36, 0.06, 1.26, paint);
        for (const x of [-0.3, 0.3]) {
          w.box(x, 1.345, -0.42, 0.3, 0.015, 1.24, stripe);
          w.box(x, 0.955, -1.72, 0.3, 0.015, 1.04, stripe);
        }
        for (const x of [-0.98, 0.98]) w.box(x, 0.5, 0, 0.02, 0.1, 3.9, stripe);
        w.box(0, 0.98, -2.16, 1.7, 0.08, 0.34, black);
        w.box(0, 0.5, 2.36, 1.5, 0.24, 0.06, black);
        lights(w, 0.54, 2.39, -2.36, 0.66);
      },
      hood(w) {
        w.box(0, 0.8, 1.32, 1.84, 0.1, 1.95, paint, { taper: 0.94 });
        for (const x of [-0.3, 0.3]) w.box(x, 0.895, 1.32, 0.3, 0.015, 1.8, stripe);
        w.box(0, 0.88, 1.15, 0.62, 0.13, 0.8, black, { taper: 0.8 });
      },
      bumper_F: chrome(2.4, 0.3, 1.9),
      bumper_R: chrome(-2.4, 0.3, 1.9),
      lamp_L: lampLeft(0.54, 2.39, 0.66),
      scuffs: flankMarks(0.98, 0.5, '#6d5a2a', [[0.9, 0.12, 1.3, 0.08], [-0.6, 0.07, 0.9, 0.2], [1.7, 0.16, 0.5, 0]]),
      dents: flankMarks(0.985, 0.42, '#3a352b', [[0.2, 0.26, 1.1, 0.02], [-1.5, 0.2, 0.9, 0.08], [1.6, 0.3, 0.8, 0]]),
    }, [0.8, 0.38]);
  },

  coupe: (m, specs, { paint = '#7d2f4a', damaged }) => car(m, specs.coupe, '#d5d8dc', damaged, {
    shell(w) {
      w.box(0, 0.24, 0, 1.8, 0.26, 4.3, '#17181a', { bottom: true });
      w.box(0, 0.36, 0, 1.86, 0.42, 4.36, paint, { taper: 0.93, taperZ: 0.97 });
      w.box(0, 0.78, -1.6, 1.7, 0.1, 1, paint, { taper: 0.92 });
      w.box(0, 0.78, 1.45, 1.36, 0.03, 1.2, '#26282b');
      w.box(0, 0.78, -0.38, 1.6, 0.44, 2.2, GLASS, { taper: 0.78, taperZ: 0.5 });
      w.box(0, 1.21, -0.38, 1.26, 0.05, 1.12, paint);
      w.box(0, 0.98, -2, 1.5, 0.05, 0.26, '#17181a');
      for (const x of [-0.6, 0.6]) w.box(x, 0.88, -2, 0.06, 0.12, 0.14, '#17181a');
      lights(w, 0.54, 2.14, -2.14, 0.64);
    },
    hood: (w) => w.box(0, 0.77, 1.42, 1.7, 0.08, 1.36, paint, { taper: 0.92 }),
    bumper_F: chrome(2.18, 0.28, 1.74),
    bumper_R: chrome(-2.18, 0.28, 1.74),
    lamp_L: lampLeft(0.54, 2.14, 0.64),
    scuffs: flankMarks(0.93, 0.46, '#4a3a40', [[0.8, 0.1, 1.2, 0.05], [-0.7, 0.07, 0.8, 0.16]]),
    dents: flankMarks(0.935, 0.38, '#2b2427', [[0.1, 0.22, 1, 0.02], [-1.4, 0.18, 0.8, 0.06], [1.4, 0.26, 0.7, 0]]),
  }, [0.78, 0.78]),

  sedan: (m, specs, { paint = '#7e98a8', damaged }) => car(m, specs.sedan, '#a9adb2', damaged, {
    shell(w) {
      w.box(0, 0.28, 0, 1.78, 0.28, 4.5, '#202225', { bottom: true });
      w.box(0, 0.42, 0, 1.84, 0.42, 4.52, paint, { taper: 0.95, taperZ: 0.98 });
      w.box(0, 0.84, -1.75, 1.74, 0.06, 0.9, paint);
      w.box(0, 0.84, 1.6, 1.4, 0.03, 1.1, '#26282b');
      w.box(0, 0.84, -0.2, 1.64, 0.52, 2.5, GLASS, { taper: 0.82, taperZ: 0.66 });
      w.box(0, 1.35, -0.2, 1.36, 0.07, 1.68, paint);
      lights(w, 0.62, 2.23, -2.23, 0.66);
    },
    hood: (w) => w.box(0, 0.83, 1.6, 1.74, 0.08, 1.26, paint, { taper: 0.95 }),
    bumper_F: chrome(2.28, 0.34, 1.76),
    bumper_R: chrome(-2.28, 0.34, 1.76),
    lamp_L: lampLeft(0.62, 2.23, 0.66),
    scuffs: flankMarks(0.92, 0.52, '#4a4a48', [[0.8, 0.1, 1.2, 0.05], [-0.7, 0.07, 0.8, 0.16]]),
    dents: flankMarks(0.925, 0.44, '#2f2f2e', [[0.1, 0.24, 1, 0.02], [-1.5, 0.2, 0.8, 0.06], [1.5, 0.28, 0.7, 0]]),
  }, [0.84, 1.0]),

  pickup: (m, specs, { paint = '#a4502f', damaged }) => car(m, specs.pickup, '#8d9196', damaged, {
    shell(w) {
      w.box(0, 0.4, 0, 1.86, 0.26, 5.2, '#202225', { bottom: true });
      w.box(0, 0.6, 1.8, 1.96, 0.47, 1.62, paint, { taper: 0.97, taperZ: 0.98 });
      w.box(0, 1.07, 1.8, 1.5, 0.03, 1.3, '#26282b');
      w.box(0, 0.6, 0.2, 1.96, 0.55, 1.62, paint);
      w.box(0, 1.15, 0.22, 1.82, 0.58, 1.56, GLASS, { taper: 0.84, taperZ: 0.72 });
      w.box(0, 1.72, 0.22, 1.54, 0.08, 1.16, paint);
      w.box(0, 0.6, -1.6, 1.8, 0.1, 2.0, '#3b3d40');
      for (const x of [-0.92, 0.92]) w.box(x, 0.6, -1.6, 0.12, 0.52, 2.0, paint);
      w.box(0, 0.6, -2.56, 1.96, 0.52, 0.1, paint);
      lights(w, 0.8, 2.6, -2.62, 0.72);
    },
    hood: (w) => w.box(0, 1.06, 1.8, 1.88, 0.1, 1.6, paint, { taper: 0.95 }),
    bumper_F: chrome(2.64, 0.46, 1.9),
    bumper_R: chrome(-2.66, 0.42, 1.9),
    lamp_L: lampLeft(0.8, 2.6, 0.72),
    scuffs: flankMarks(0.985, 0.7, '#4a4038', [[0.9, 0.1, 1.2, 0.05], [-0.7, 0.08, 0.9, 0.2]]),
    dents: flankMarks(0.99, 0.62, '#2f2a27', [[0.2, 0.26, 1, 0.02], [-1.6, 0.22, 0.9, 0.05], [1.8, 0.3, 0.7, 0]]),
  }, [1.07, 1.02]),

  speedboat: (m) => pivot('speedboat', 0, 0, 0, part(m, 'shell', glossy((w) => {
    const blue = '#1f5fae';
    const white = '#f1f3f4';
    // Hull: straight stern section, then two sections narrowing to the bow.
    w.box(0, -0.42, -1.2, 1.5, 0.5, 4.2, blue, { bottom: true });
    w.box(0, 0.05, -1.2, 2.2, 0.36, 4.2, white);
    w.box(0, -0.36, 1.45, 1.15, 0.45, 1.3, blue, { bottom: true });
    w.box(0, 0.08, 1.45, 1.86, 0.36, 1.3, white, { slope: 0.08 });
    w.box(0, -0.2, 2.6, 0.6, 0.36, 1.2, blue, { bottom: true, slope: 0.12 });
    w.box(0, 0.15, 2.6, 1.16, 0.34, 1.2, white, { slope: 0.1 });
    w.box(0, 0.24, 3.3, 0.5, 0.28, 0.5, white, { slope: 0.06 });
    for (const x of [-1.11, 1.11]) w.box(x, 0.14, -1.2, 0.02, 0.12, 4.1, blue);
    w.box(0, 0.43, 2.2, 0.36, 0.05, 1.9, blue, { slope: 0.1 });
    // Open cockpit: dark floor, seats, windshield, twin outboards.
    w.box(0, 0.36, -0.8, 1.7, 0.06, 2.6, '#33414f');
    for (const x of [-0.42, 0.42]) {
      w.box(x, 0.4, -0.35, 0.56, 0.2, 0.5, '#e9e4d8');
      w.box(x, 0.4, -0.68, 0.56, 0.62, 0.14, '#e9e4d8');
      w.box(x * 0.9, 0, -3.42, 0.42, 0.85, 0.46, '#2c3036', { taper: 0.8 });
    }
    w.box(0, 0.4, -1.75, 1.6, 0.3, 0.5, '#e9e4d8');
    w.box(0, 0.4, 0.62, 1.75, 0.5, 0.08, '#5d7f96', { taper: 0.86 });
    for (const x of [-0.86, 0.86]) w.box(x, 0.4, 0.2, 0.05, 0.36, 0.86, '#5d7f96');
  }))),

  // Heavy tractor unit with a fixed armoured trailer, so it drives as one long vehicle.
  semi_truck: (m, specs, { paint = '#8d2f27', damaged }) => car(m, specs.semi_truck, '#9aa1a8', damaged, {
    shell(w) {
      w.box(0, 0.6, 0, 1.5, 0.35, 9.4, '#1b1d20', { bottom: true });
      w.box(0, 0.7, 2.75, 2.4, 1.15, 1.7, paint); // Cab.
      w.box(0, 1.85, 2.7, 2.36, 1.05, 1.6, paint, { taper: 0.92, taperZ: 0.86 });
      w.box(0, 1.95, 2.76, 2.2, 0.72, 1.62, GLASS, { taper: 0.95, taperZ: 0.9 });
      w.box(0, 2.88, 2.4, 2.1, 0.5, 1.1, paint, { slope: -0.3 });
      for (const x of [-1.24, 1.24]) {
        w.box(x, 0.9, 1.72, 0.18, 2.9, 0.18, '#c9ced3'); // Exhaust stacks.
        w.box(x * 0.92, 0.55, 1.35, 0.4, 0.5, 1.1, '#aeb4ba'); // Fuel tanks.
      }
      w.box(0, 1.02, -1.72, 2.5, 2.5, 6.1, '#5d666d'); // Armoured box.
      w.box(0, 3.5, -1.72, 2.4, 0.1, 6, '#474f56');
      for (const z of [-4.3, -2.9, -1.5, -0.1, 0.9]) w.box(0, 1.06, z, 2.56, 2.4, 0.14, '#474f56');
      for (const x of [-1.27, 1.27]) w.box(x, 1.9, -1.72, 0.03, 0.3, 5.9, '#d08a35');
      for (const x of [-1.02, 1.02]) for (const z of [-1.55, 1.75]) w.box(x, 0.08, z - 0.6, 0.3, 0.92, 0.92, '#1b1c1e', { bottom: true }); // Fixed axles.
      w.box(0, 0.35, 4.72, 2.5, 0.85, 0.22, '#3b3e43', { bottom: true }); // Ram bar.
      for (const x of [-0.8, 0, 0.8]) w.box(x, 0.35, 4.84, 0.14, 1.35, 0.1, '#9aa1a8', { bottom: true });
      lights(w, 1.12, 4.66, -4.74, 0.95);
    },
    hood: (w) => w.box(0, 0.7, 4.05, 2.2, 1.2, 1.2, paint, { taper: 0.94, slope: 0.12 }),
    bumper_F: chrome(4.9, 0.42, 2.5),
    bumper_R: chrome(-4.82, 0.5, 2.4),
    lamp_L: lampLeft(1.12, 4.66, 0.95),
    scuffs: flankMarks(1.27, 1.3, '#3d4348', [[1.6, 0.12, 1.6, 0.05], [-1.2, 0.1, 1.2, 0.5], [3.1, 0.2, 0.7, 0]]),
    dents: flankMarks(1.275, 1.1, '#2b3034', [[0.4, 0.34, 1.4, 0.02], [-2.6, 0.3, 1, 0.3], [3.4, 0.4, 0.8, 0]]),
  }, [0.7, 3.5]),

  mathew: (m) => hero(m, {
    jacket: '#4a6f9c', shirt: '#7d7268', pants: '#3a3d42', shoes: '#5a4030', skin: '#c9966f', hair: '#4a3323',
    extra(w) {
      w.box(0, 0.5, -0.13, 0.3, 0.16, 0.1, '#8a8f95'); // Hood of the grey sweatshirt.
      w.box(0, 0.655, 0.115, 0.17, 0.06, 0.02, '#8f6a4e'); // Stubble.
    },
  }),

  ellie: (m) => hero(m, {
    jacket: '#5b6742', shirt: '#1c1d20', pants: '#2b2e33', shoes: '#1f2124', skin: '#dcae8a', hair: '#4a3020', width: 0.9,
    extra(w) {
      w.box(0, 0.8, -0.17, 0.09, 0.1, 0.1, '#4a3020'); // High ponytail.
      w.box(0, 0.48, -0.24, 0.1, 0.36, 0.09, '#4a3020', { taper: 1.3 });
      w.box(-0.02, 0.16, 0.135, 0.07, 0.44, 0.015, '#17181a', { yaw: 0 }); // Sling.
      w.box(0, 0.2, -0.16, 0.26, 0.32, 0.1, '#444d33'); // Small backpack.
    },
  }),

  ray: (m) => hero(m, {
    jacket: '#26385c', shirt: '#b49a72', pants: '#a58a5e', shoes: '#4a3424', skin: '#cf9f80', hair: '#a7a9ab', width: 1.1,
    extra(w) {
      w.box(0, 0.64, 0.1, 0.19, 0.1, 0.07, '#a7a9ab'); // Beard.
      for (const y of [0.24, 0.4]) w.box(0, y, 0, 0.47, 0.035, 0.29, '#3f5887'); // Flannel bands.
    },
  }),

  // Casino mogul: navy blazer, open white shirt, cream trousers, aviators, slicked-back hair.
  halvorsen: (m) => hero(m, {
    jacket: '#1f2f52', shirt: '#f5f1e8', pants: '#e6dcc2', shoes: '#6b4630', skin: '#d8a27c', hair: '#c9b88e', width: 1.02,
    extra(w) {
      w.box(0, 0.74, 0.125, 0.19, 0.055, 0.02, '#14161a'); // Sunglasses.
      w.box(0, 0.86, -0.08, 0.2, 0.08, 0.16, '#b9a87e');
      w.box(0, 0.12, 0, 0.44, 0.03, 0.26, '#6b4630');
      for (const x of [-0.09, 0.09]) w.box(x, 0.36, 0.142, 0.05, 0.2, 0.015, '#2a3d68', { yaw: x * 2 }); // Lapels.
      w.box(0.15, 0.4, 0.142, 0.07, 0.03, 0.015, '#d8b04a');
    },
  }),

  // Federal task force: black jacket, vest, gold badge, buzzed hair, thigh holster.
  hale: (m) => hero(m, {
    jacket: '#1a1d22', shirt: '#2b3036', pants: '#1c1f24', shoes: '#111214', skin: '#b98766', hair: '#4b4a48', width: 1.1,
    extra(w) {
      w.box(0, 0.2, 0, 0.5, 0.32, 0.31, '#2a2f36'); // Vest.
      w.box(0.13, 0.42, 0.158, 0.075, 0.09, 0.02, '#e2b23c'); // Badge.
      w.box(-0.1, 0.44, 0.158, 0.16, 0.045, 0.015, '#e9ebed'); // TASK FORCE strip.
      w.box(0, 0.44, -0.162, 0.3, 0.07, 0.015, '#e9ebed');
      w.box(-0.23, 0.02, 0, 0.06, 0.12, 0.16, '#0f1113'); // Holster.
      w.box(0.105, 0.72, 0.02, 0.02, 0.06, 0.05, '#0f1113'); // Earpiece.
      w.box(0.07, 0.67, 0.122, 0.012, 0.08, 0.01, '#8a5a44'); // Scar.
    },
  }),

  // Runs the coast's drug money: long plum coat, gold chain, shaved head, dark beard.
  viktor: (m) => hero(m, {
    jacket: '#43203f', shirt: '#121216', pants: '#1d1e24', shoes: '#111214', skin: '#d3a183', hair: '#8d6a55', width: 1.14,
    extra(w) {
      w.box(0, 0.63, 0.09, 0.2, 0.12, 0.08, '#2a211d'); // Beard.
      w.box(0, 0.5, 0.155, 0.2, 0.03, 0.02, '#d8b04a'); // Chain.
      w.box(0, -0.3, -0.02, 0.46, 0.44, 0.27, '#43203f', { taper: 0.95 }); // Coat tails.
    },
  }),

  // Big Lou: red cap, heavy work shirt, grease-stained apron.
  lou: (m) => hero(m, {
    jacket: '#7a3b2a', shirt: '#d9d2c2', pants: '#39424d', shoes: '#3b2c22', skin: '#cf9a72', hair: '#2b2b2b', width: 1.26,
    extra(w) {
      w.box(0, 0.86, 0, 0.23, 0.09, 0.25, '#a5312a');
      w.box(0, 0.86, 0.17, 0.19, 0.03, 0.12, '#7c211c');
      w.box(0, 0.64, 0.115, 0.17, 0.05, 0.03, '#2b2b2b'); // Moustache.
      w.box(0, -0.12, 0.16, 0.36, 0.52, 0.03, '#4a4f55');
    },
  }),

  // The pro hacker: dark hoodie with the hood up, lit glasses, laptop backpack.
  dex: (m) => hero(m, {
    jacket: '#23262c', shirt: '#30353d', pants: '#2b3038', shoes: '#d8dbe0', skin: '#b98a68', hair: '#23262c', width: 0.94,
    extra(w) {
      w.box(0, 0.62, -0.02, 0.27, 0.34, 0.27, '#23262c', { taper: 0.9 });
      w.box(0, 0.68, 0.112, 0.19, 0.2, 0.02, '#b98a68');
      for (const x of [-0.05, 0.05]) w.box(x, 0.745, 0.128, 0.075, 0.05, 0.02, '#7fd3e8');
      w.box(0, 0.14, -0.2, 0.32, 0.42, 0.15, '#3d4a56');
      w.box(0, 0.2, -0.285, 0.2, 0.2, 0.03, '#7fd3e8');
    },
  }),

  // The cheap hacker: baseball cap, green jacket, round glasses.
  rookie: (m) => hero(m, {
    jacket: '#4d7a5a', shirt: '#e6e2d8', pants: '#5a6b84', shoes: '#c9ccd0', skin: '#dbb08e', hair: '#7a4b2c', width: 0.92,
    extra(w) {
      w.box(0, 0.86, 0, 0.23, 0.09, 0.25, '#b8433a');
      w.box(0, 0.86, 0.17, 0.18, 0.025, 0.11, '#b8433a');
      for (const x of [-0.05, 0.05]) w.box(x, 0.742, 0.126, 0.07, 0.055, 0.01, '#1b1d20');
    },
  }),

  // Hired hands. Drivers wear caps, gunmen wear vests.
  nico: (m) => hero(m, {
    jacket: '#7a2f2a', shirt: '#17181a', pants: '#23262c', shoes: '#c9ccd0', skin: '#c48f68', hair: '#17181a', width: 0.98,
    extra(w) {
      w.box(0, 0.36, 0, 0.45, 0.05, 0.27, '#e9ebed');
      w.box(0, 0.745, 0.125, 0.19, 0.05, 0.02, '#14161a'); // Shades.
    },
  }),
  junior: (m) => hero(m, {
    jacket: '#3f7fae', shirt: '#f1ece2', pants: '#8a7a5c', shoes: '#a5312a', skin: '#dbb08e', hair: '#b5813f', width: 0.9,
    extra(w) {
      w.box(0, 0.86, 0, 0.23, 0.09, 0.25, '#e8b43a');
      w.box(0, 0.86, -0.17, 0.18, 0.025, 0.11, '#e8b43a'); // Worn backwards.
    },
  }),
  vega: (m) => hero(m, {
    jacket: '#3a4038', shirt: '#23262b', pants: '#2b2e28', shoes: '#111214', skin: '#a87552', hair: '#17181a', width: 1.12,
    extra(w) {
      w.box(0, 0.18, 0, 0.51, 0.34, 0.32, '#22261f');
      for (const x of [-0.14, 0, 0.14]) w.box(x, 0.2, 0.17, 0.1, 0.14, 0.05, '#4a5142');
    },
  }),
  cobb: (m) => hero(m, {
    jacket: '#8a6a3c', shirt: '#d9d2c2', pants: '#4a5a72', shoes: '#4a3424', skin: '#e0b596', hair: '#8a4a25', width: 1.04,
    extra(w) { w.box(0, 0.18, 0, 0.47, 0.26, 0.29, '#5b6b52'); },
  }),

  // A police officer for cutscenes. On the street, officers use the crowd's body.
  officer: (m) => hero(m, {
    jacket: '#2f4570', shirt: '#1c2333', pants: '#1c2333', shoes: '#111214', skin: '#c48f68', hair: '#2b241f', width: 1.06,
    extra(w) {
      w.box(0, 0.88, 0, 0.26, 0.08, 0.28, '#1c2333'); // Cap.
      w.box(0, 0.87, 0.17, 0.18, 0.025, 0.1, '#111214');
      w.box(0.12, 0.42, 0.15, 0.07, 0.08, 0.02, '#e2b23c');
      w.box(0, 0.08, 0, 0.48, 0.07, 0.3, '#111214');
    },
  }),

  // Syndicate enforcers share the crowd's limbs. PedestrianPool draws these two parts for them.
  enforcer: (m) => {
    const root = new THREE.Group();
    const add = (name, build) => root.add(part(m, name, build));
    add('torso', (w) => {
      w.box(0, 0, 0, 0.34, 0.12, 0.2, '#1a1a1e');
      w.box(0, 0.1, 0, 0.38, 0.44, 0.23, '#5a1620', { taper: 1.12 }); // Oxblood hoodie.
      w.box(0, 0.16, 0, 0.42, 0.34, 0.28, '#19191d', { taper: 1.05 }); // Black vest.
      w.box(0, 0.42, 0.145, 0.16, 0.03, 0.02, '#d8b04a'); // Gold chain.
    });
    add('head', (w) => {
      w.box(0, 0, 0, 0.12, 0.08, 0.12, '#c08a66');
      w.box(0, 0.06, 0.01, 0.2, 0.24, 0.21, '#c08a66');
      w.box(0, 0.05, 0.02, 0.215, 0.11, 0.215, '#5a1620'); // Bandana.
      w.box(0, 0.24, 0, 0.225, 0.09, 0.24, '#141417'); // Cap.
      w.box(0, 0.24, 0.16, 0.18, 0.025, 0.12, '#141417');
    });
    return root;
  },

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

  // A twin-engine island hopper, nose toward +Z.
  plane: (m) => part(m, 'plane', glossy((w) => {
    w.box(0, 0, 0, 1.7, 1.8, 8.6, '#eef1f2', { taper: 0.8 });
    w.box(0, 0.2, 4.9, 1.2, 1.2, 1.6, '#dfe4e6', { taper: 0.7 });
    w.box(0, 1.1, 3.6, 1.45, 0.5, 1, GLASS);
    w.box(0, 0.85, 0.2, 1.66, 0.3, 5, '#e0662c');
    w.box(0, 1.6, 0.8, 14, 0.18, 1.7, '#dfe4e6');
    for (const x of [-2.8, 2.8]) {
      w.box(x, 1.05, 1.4, 0.7, 0.7, 2.2, '#e0662c');
      w.box(x, 0.5, 2.56, 0.12, 1.8, 0.06, '#24262a');
    }
    w.box(0, 1.5, -4.2, 0.2, 2.2, 1.5, '#e0662c');
    w.box(0, 1.6, -4.3, 4.6, 0.14, 1.1, '#dfe4e6');
  })),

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

  police_cruiser: (m, specs, { damaged }) => {
    const black = '#1a1c20';
    const white = '#eef0f1';
    return car(m, specs.police_cruiser, '#8f949a', damaged, {
      shell(w) {
        w.box(0, 0.28, 0, 1.8, 0.28, 4.6, '#15171a', { bottom: true });
        w.box(0, 0.42, 1.55, 1.88, 0.44, 1.5, black, { taper: 0.95 });
        w.box(0, 0.42, -0.2, 1.9, 0.46, 2.02, white, { taper: 0.96, taperZ: 1 });
        w.box(0, 0.42, -1.75, 1.88, 0.46, 1.1, black, { taper: 0.95 });
        w.box(0, 0.86, 1.6, 1.4, 0.03, 1.1, '#26282b');
        w.box(0, 0.87, -0.25, 1.66, 0.5, 2.5, GLASS, { taper: 0.82, taperZ: 0.66 });
        w.box(0, 1.36, -0.25, 1.38, 0.07, 1.68, white);
        w.box(0, 1.43, -0.2, 1.2, 0.05, 0.3, '#2b2e33');
        w.box(0.36, 1.48, -0.2, 0.5, 0.13, 0.26, '#d7281f');
        w.box(-0.36, 1.48, -0.2, 0.5, 0.13, 0.26, '#2357d8');
        for (const x of [-0.955, 0.955]) w.box(x, 0.55, -0.1, 0.02, 0.18, 1.1, '#23344f');
        // Steel pushbar.
        for (const x of [-0.4, 0.4]) w.box(x, 0.3, 2.44, 0.1, 0.5, 0.1, '#3b3e43');
        w.box(0, 0.62, 2.46, 1, 0.1, 0.08, '#3b3e43');
        lights(w, 0.64, 2.29, -2.29, 0.68);
      },
      hood: (w) => w.box(0, 0.86, 1.6, 1.78, 0.08, 1.3, black, { taper: 0.95 }),
      bumper_F: chrome(2.36, 0.32, 1.7),
      bumper_R: chrome(-2.34, 0.34, 1.76),
      lamp_L: lampLeft(0.64, 2.29, 0.68),
      scuffs: flankMarks(0.96, 0.5, '#5a5a58', [[0.8, 0.1, 1.2, 0.05], [-0.7, 0.07, 0.8, 0.16]]),
      dents: flankMarks(0.965, 0.44, '#2f2f2e', [[0.1, 0.24, 1, 0.02], [-1.5, 0.2, 0.8, 0.06], [1.5, 0.28, 0.7, 0]]),
    }, [0.87, 1.0]);
  },

  bearcat: (m, specs, { damaged }) => car(m, specs.bearcat, '#3a3d41', damaged, armoured({
    body: '#2a2d31', trim: '#1b1d20', length: 5.6, width: 2.3, base: 0.62, roof: 2.5, nose: 1.5, stripe: '#5b6168', bar: true,
  }), [1.42, 1.35]),

  armored_truck: (m, specs, { damaged }) => car(m, specs.armored_truck, '#8f949a', damaged, armoured({
    body: '#c9ccc4', trim: '#3c4147', length: 6.4, width: 2.3, base: 0.6, roof: 2.75, nose: 1.4, stripe: '#2f6b46', bar: false,
  }), [1.6, 1.8]),

  fed_suv: (m, specs, { damaged }) => car(m, specs.fed_suv, '#6b7076', damaged, armoured({
    body: '#14161a', trim: '#0d0e10', length: 5, width: 2.02, base: 0.42, roof: 1.86, nose: 1.4, stripe: '#23262b', bar: false,
  }), [1.12, 1.15]),

  // Nose points along +Z. main_rotor and tail_rotor spin.
  helicopter: (m) => {
    const navy = '#1b2c4c';
    const root = new THREE.Group();
    root.add(part(m, 'shell', glossy((w) => {
      w.box(0, 0.5, 0.6, 2, 1.7, 3.4, navy, { taper: 0.8, taperZ: 0.75, bottom: true });
      w.box(0, 0.9, 1.9, 1.7, 1, 1.2, GLASS, { taper: 0.7, taperZ: 0.6, bottom: true });
      w.box(0, 1.3, -3, 0.5, 0.5, 5, navy, { taper: 0.8, bottom: true });
      w.box(0, 1.5, -5.4, 0.14, 1.6, 0.8, '#e6e9ec', { taperZ: 0.6 });
      w.box(0, 1.1, 0.4, 2.04, 0.18, 2.6, '#e6e9ec');
      for (const x of [-0.95, 0.95]) {
        w.box(x, 0, 0.5, 0.12, 0.12, 3.8, '#2b2e33', { bottom: true });
        for (const z of [-0.4, 1.4]) w.box(x, 0.1, z, 0.08, 0.5, 0.08, '#2b2e33');
      }
      w.box(0, 2.1, 0.2, 0.3, 0.5, 0.3, '#2b2e33');
      w.box(0, 0.2, 2, 0.5, 0.4, 0.5, '#fff3c4', { bottom: true });
    })));
    root.add(pivot('main_rotor', 0, 2.62, 0.2, part(m, 'blades', (w) => {
      w.box(0, 0, 0, 0.22, 0.05, 9.4, '#23262b', { bottom: true });
      w.box(0, 0, 0, 9.4, 0.05, 0.22, '#23262b', { bottom: true });
    })));
    root.add(pivot('tail_rotor', 0.2, 2.2, -5.5, part(m, 'tail_blades', (w) => {
      w.box(0, -0.8, 0, 0.05, 1.6, 0.14, '#23262b');
    })));
    return root;
  },

  car_door: (m) => part(m, 'car_door', (w) => {
    // Hinge at the origin, door reaching back along -Z.
    w.box(0, 0, -0.55, 0.08, 0.44, 1.1, '#3b3e43', { bottom: true });
    w.box(0, 0.44, -0.55, 0.05, 0.4, 0.9, GLASS);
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

  // Weapons: grip at the origin, barrel along +Z.
  weapon_wrench: (m) => part(m, 'weapon', (w) => {
    w.box(0, -0.02, 0.2, 0.04, 0.05, 0.42, '#9aa1a8');
    w.box(0, -0.05, 0.44, 0.05, 0.12, 0.1, '#b9bfc5');
  }),
  weapon_baton: (m) => part(m, 'weapon', (w) => w.box(0, -0.02, 0.24, 0.045, 0.045, 0.62, '#1b1d20')),
  weapon_pistol: (m) => part(m, 'weapon', (w) => {
    w.box(0, -0.12, 0, 0.045, 0.14, 0.07, '#24262a');
    w.box(0, 0.01, 0.07, 0.05, 0.07, 0.24, '#3b3e43');
  }),
  weapon_revolver: (m) => part(m, 'weapon', (w) => {
    w.box(0, -0.12, -0.01, 0.045, 0.14, 0.07, '#7a4a2c');
    w.box(0, 0, 0.04, 0.075, 0.08, 0.1, '#9aa1a8');
    w.box(0, 0.03, 0.17, 0.04, 0.045, 0.18, '#aab0b6');
  }),
  weapon_shotgun: (m) => part(m, 'weapon', (w) => {
    w.box(0, -0.08, -0.22, 0.05, 0.12, 0.3, '#6b4a30');
    w.box(0, -0.01, 0.06, 0.06, 0.09, 0.3, '#2b2e33');
    w.box(0, 0.03, 0.42, 0.04, 0.04, 0.5, '#33363b');
    w.box(0, -0.03, 0.38, 0.06, 0.05, 0.22, '#6b4a30');
  }),
  weapon_smg: (m) => part(m, 'weapon', (w) => {
    w.box(0, -0.22, 0.05, 0.04, 0.22, 0.06, '#1f2125');
    w.box(0, 0, 0.08, 0.06, 0.09, 0.34, '#2f3237');
    w.box(0, 0.02, -0.2, 0.03, 0.03, 0.22, '#2f3237');
    w.box(0, 0.03, 0.3, 0.03, 0.03, 0.12, '#1b1d20');
  }),
  weapon_rifle: (m) => part(m, 'weapon', (w) => {
    w.box(0, -0.06, -0.24, 0.05, 0.12, 0.24, '#2b2e33');
    w.box(0, 0, 0.08, 0.06, 0.09, 0.42, '#34373c');
    w.box(0, -0.18, 0.12, 0.04, 0.18, 0.08, '#24262a');
    w.box(0, 0.03, 0.46, 0.03, 0.03, 0.36, '#1b1d20');
    w.box(0, 0.09, 0.06, 0.04, 0.05, 0.12, '#1b1d20');
  }),
  weapon_sniper: (m) => part(m, 'weapon', (w) => {
    w.box(0, -0.08, -0.26, 0.05, 0.13, 0.32, '#4d5a42');
    w.box(0, 0, 0.12, 0.06, 0.08, 0.5, '#4d5a42');
    w.box(0, 0.03, 0.66, 0.03, 0.03, 0.62, '#1b1d20');
    w.box(0, 0.1, 0.06, 0.05, 0.06, 0.3, '#1b1d20');
  }),
  weapon_grenade: (m) => part(m, 'weapon', (w) => {
    w.box(0, -0.06, 0, 0.11, 0.13, 0.11, '#4f6136', { taper: 0.8, bottom: true });
    w.box(0, 0.07, 0, 0.05, 0.05, 0.05, '#b9bfc5');
  }),
  weapon_c4: (m) => part(m, 'weapon', (w) => {
    w.box(0, -0.05, 0, 0.3, 0.1, 0.2, '#b79f72', { bottom: true });
    w.box(0, 0.05, 0, 0.12, 0.04, 0.1, '#24262a');
    w.box(0.03, 0.09, 0, 0.03, 0.02, 0.03, '#ff3b2f');
  }),

  bumper: (m) => part(m, 'bumper', chrome(0, 0, 1.85)),

  // Pedestrian body parts, tinted per person. Limbs hang from their joint at the origin.
  pedestrian: (m) => {
    const root = new THREE.Group();
    const add = (name, build) => root.add(part(m, name, build));
    add('torso', (w) => {
      w.box(0, 0, 0, 0.34, 0.12, 0.2, '#9a9a9a');
      w.box(0, 0.1, 0, 0.38, 0.44, 0.23, '#ffffff', { taper: 1.12 });
      w.box(0, 0.3, 0, 0.42, 0.06, 0.25, '#d8d8d8');
    });
    add('head', (w) => {
      w.box(0, 0, 0, 0.12, 0.08, 0.12, '#ffffff');
      w.box(0, 0.06, 0.01, 0.2, 0.24, 0.21, '#ffffff');
      w.box(0, 0.24, -0.01, 0.22, 0.09, 0.23, '#3f3027');
      w.box(0, 0.12, -0.1, 0.21, 0.14, 0.05, '#3f3027');
    });
    add('arm', (w) => w.box(0, -0.56, 0, 0.1, 0.56, 0.11, '#ffffff'));
    add('thigh', (w) => w.box(0, -0.42, 0, 0.15, 0.42, 0.16, '#ffffff'));
    add('shin', (w) => {
      w.box(0, -0.36, 0, 0.13, 0.36, 0.14, '#ffffff');
      w.box(0, -0.44, 0.04, 0.14, 0.09, 0.26, '#3a332e');
    });
    return root;
  },

  barricade: (m) => part(m, 'barricade', (w) => {
    for (const x of [-1.4, 1.4]) w.box(x, 0, 0, 0.14, 2.2, 0.5, '#e8e6df', { taperZ: 0.3 });
    for (const y of [0.7, 1.5]) {
      for (let i = 0; i < 8; i++) w.box(-1.575 + i * 0.45, y, 0.2, 0.45, 0.42, 0.08, i % 2 ? '#f4f1ea' : '#ee6a1c');
    }
    for (const x of [-1.4, 1.4]) w.box(x, 2.2, 0, 0.24, 0.24, 0.24, '#ffb020');
  }),
};

export const MODEL_NAMES = Object.keys(MODELS);

// options: { paint, damaged } for cars.
export function buildProcedural(name, material, specs, options = {}) {
  return MODELS[name](material, specs, options);
}
