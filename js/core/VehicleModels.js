// Cars, trucks, the boat, the helicopter and the plane. Bodies are smooth sheet metal over cross-sections, so
// fenders, hoods and roofs catch the light like the real thing. Models face +Z and stand on y = 0.
// Pristine cars are one 'shell' plus wheels. Damaged ones keep hood, bumpers and lamps as nodes that can move.
// 'far' versions are for distant cars: the same shape without the small parts.
import * as THREE from 'three';
import { part, pivot } from './GeometryWriter.js';

const GLASS = '#1d2933';
const BLACK = '#15171a';
const TRIM = '#26282b';
const CHROME = '#c9ccd0';
const RUBBER = '#1b1c1e';
const HEAD = '#fff3cf';
const TAIL = '#d1271f';
const BRAKE = '#ff2a1c';

const glossy = (build) => (w) => {
  w.polish();
  build(w);
};
const isDark = (hex) => [1, 3, 5].every((i) => parseInt(hex.slice(i, i + 2), 16) < 60);
const mirrored = (step) => { for (const side of [1, -1]) step(side); };

// Height along a list of [z, y] points, from the tail forward or the nose back.
function along(points, z) {
  for (let i = 0; i < points.length - 1; i++) {
    const [[z0, y0], [z1, y1]] = [points[i], points[i + 1]];
    if (z <= z0 && z >= z1) return y0 + ((y1 - y0) * (z0 - z)) / (z0 - z1 || 1);
  }
  return z > points[0][0] ? points[0][1] : points[points.length - 1][1];
}

// --- Wheels -----------------------------------------------------------------------

const wheels = new Map(); // The same wheel for every colour of a car.
function wheel(material, name, x, z, radius, rim, far) {
  const side = Math.sign(x);
  const key = `${side}|${radius}|${rim.hub}|${rim.width}|${rim.spokes}|${far ? 1 : 0}`;
  if (!wheels.has(key)) wheels.set(key, buildWheel(material, side, radius, rim, far));
  const mesh = wheels.get(key).clone();
  mesh.name = `${name}_tyre`;
  return pivot(name, x, radius, z, mesh);
}

function buildWheel(material, side, radius, { hub, width = 0.26, spokes = 5 }, far) {
  const sides = far ? 9 : 16;
  return part(material, 'tyre', (w) => {
    const X = width / 2;
    const ring = (profile) => Array.from({ length: sides + 1 }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      return profile.map(([px, r]) => [px * side, Math.cos(a) * r * radius, Math.sin(a) * r * radius]);
    });
    // Tyre: inner wall, rounded shoulders, tread, outer wall.
    w.sheet(ring([[-X, 0.3], [-X, 0.9], [-X * 0.72, 1], [X * 0.72, 1], [X, 0.9], [X * 0.92, 0.7]]), () => RUBBER, [0, 0, 0]);
    if (far) {
      w.sheet(ring([[X * 0.92, 0.7], [X * 0.7, 0]]), () => hub, [-side, 0, 0]);
      return;
    }
    // Rim: a bright lip, a deep barrel, the brake disc at the back of it.
    const flat = (px, r0, r1, color) => w.sheet(ring([[px, r0], [px, r1]]), () => color, [px * side - side, 0, 0]);
    flat(X * 0.95, 0.7, 0.62, hub);
    for (let i = 0; i < sides; i++) {
      const [a, b] = [i, i + 1].map((k) => (k / sides) * Math.PI * 2);
      const put = (t, px) => w.vertex(px * side, Math.cos(t) * 0.62 * radius, Math.sin(t) * 0.62 * radius, 0, -Math.cos(t), -Math.sin(t), '#4d5156');
      w.join(put(a, X * 0.95), put(b, X * 0.95), put(b, X * 0.1), put(a, X * 0.1));
    }
    flat(X * 0.1, 0.62, 0, '#101113');
    flat(X * 0.16, 0.44, 0.12, '#6b7076');
    for (let k = 0; k < spokes; k++) {
      const a = (k / spokes) * Math.PI * 2;
      const reach = 0.31 * radius;
      const at = [X * 0.62 * side, Math.cos(a) * reach, Math.sin(a) * reach];
      const [c, s] = [Math.cos(a), Math.sin(a)];
      // A tapered spoke as a sloping plate: broad at the hub, thin at the lip.
      const p = (along0, wide, out) => [at[0] + out * side, at[1] + c * along0 - s * wide, at[2] + s * along0 + c * wide];
      const h = 0.3 * radius;
      const row = (r, wide, out) => [p(r, -wide, out - 0.03), p(r, -wide * 0.6, out), p(r, wide * 0.6, out), p(r, wide, out - 0.03)];
      w.sheet([row(-h, 0.17 * radius, 0.012), row(0, 0.12 * radius, 0.024), row(h, 0.1 * radius, 0.03)], () => hub, [at[0] - side, at[1], at[2]]);
    }
    w.tube([X * 0.5 * side, 0, 0], [X * 0.86 * side, 0, 0], 0.17 * radius, 0.12 * radius, hub, { sides: 8 });
  });
}

// --- Body shells --------------------------------------------------------------------

// The lower body. b: { spec, W: half width, sill, top: [[z, y], ...] from nose to tail, crease, paint, lower,
// bay: [front, rear] z range hidden under the hood, tuck: how far the ends draw in }
function hull(w, { spec, W, sill, top, crease = 0.55, paint, lower = BLACK, bay = null, tuck = 0.13, flare = 0.02, chamfer = 0.075, crown = 0.03 }) {
  const [nose, tail] = [top[0][0], top[top.length - 1][0]];
  const arch = spec.wheelRadius + 0.075;
  const axles = [spec.wheelBase / 2, -spec.wheelBase / 2];
  const stations = new Set([nose, nose - 0.05, nose - 0.16, tail, tail + 0.05, tail + 0.16, ...top.map(([z]) => z)]);
  for (const a of axles) for (const k of [-1.001, -1, -0.9, -0.66, -0.34, 0, 0.34, 0.66, 0.9, 1, 1.001]) stations.add(a + k * arch);
  if (bay) for (const z of bay) stations.add(z);
  const zs = [...stations].filter((z) => z <= nose && z >= tail).sort((a, b) => b - a);
  const middle = (nose + tail) / 2;
  const reach = (nose - tail) / 2;
  const width = (z) => W * (1 - tuck * Math.max(0, (Math.abs(z - middle) / reach - 0.72) / 0.28) ** 2.2);
  const under = (z) => {
    for (const a of axles) {
      const d = Math.abs(z - a) / arch;
      if (d <= 1) return Math.max(sill, spec.wheelRadius + Math.sqrt(Math.max(0, 1 - d * d)) * arch);
    }
    return sill;
  };
  const rows = zs.map((z) => {
    const near = Math.min(1, axles.reduce((m, a) => Math.min(m, Math.abs(z - a) / arch), 9));
    const hw = width(z) + flare * (1 - near * near); // Fenders swell over the wheels.
    const t = along(top, z);
    const b = Math.min(under(z), t - 0.09);
    const rise = bay && z < bay[0] - 0.001 && z > bay[1] + 0.001 ? -0.09 : crown; // The engine bay sits below the hood.
    const side = [
      [hw - 0.05, b], [hw - 0.006, Math.max(b + 0.012, sill + 0.12)], [hw, Math.max(b + 0.024, sill + (t - sill) * crease)],
      [hw - 0.03, Math.max(b + 0.04, t - chamfer)], [hw - 0.03 - chamfer, t], [hw * 0.45, t + rise],
    ];
    return [...side.map(([x, y]) => [x, y, z]), [0, t + rise * 1.25, z], ...side.reverse().map(([x, y]) => [-x, y, z])];
  });
  // Close both ends with a flat face.
  const cap = (row) => { const y = (row[0][1] + row[6][1]) / 2; return row.map(([x, , z]) => [x, y, z]); };
  const grid = [cap(rows[0]), ...rows, cap(rows[rows.length - 1])];
  w.sheet(grid, (i, j) => {
    if (i === 0 || i === grid.length - 2) return paint;
    if (j === 0 || j === 11) return lower;
    const z = zs[Math.max(0, Math.min(zs.length - 1, i - 1))];
    if (bay && j >= 4 && j <= 7 && z <= bay[0] && z > bay[1]) return '#101113';
    return paint;
  }, [0, sill + 0.15, middle]);
  // Wheel wells: a dark lining that turns in from the edge of each arch, and the wall behind the wheel.
  const inner = spec.track / 2 - 0.2;
  mirrored((side) => {
    for (const a of axles) {
      const outer = width(a) - 0.045;
      const steps = 8;
      for (let k = 0; k < steps; k++) {
        const [t0, t1] = [k, k + 1].map((n) => (n / steps) * Math.PI);
        const put = (t, x) => w.vertex(x * side, spec.wheelRadius + Math.sin(t) * arch, a + Math.cos(t) * arch, 0, -Math.sin(t), -Math.cos(t), '#0b0c0d');
        w.join(put(t0, outer), put(t1, outer), put(t1, inner), put(t0, inner));
      }
      w.box((inner - 0.03) * side, sill - 0.06, a, 0.06, spec.wheelRadius + arch - sill, arch * 2.05, '#0b0c0d', { bevel: 0 });
    }
  });
  const gap = axles[0] - arch;
  w.box(0, sill - 0.05, middle, inner * 2, 0.1, reach * 1.94, '#0e0f11', { bottom: true, bevel: 0 });
  w.box(0, sill - 0.03, 0, (W - 0.06) * 2, 0.08, gap * 2, lower, { bottom: true, bevel: 0 });
  for (const [end, z] of [[nose, axles[0]], [tail, axles[1]]]) {
    const from = z + Math.sign(end) * arch;
    w.box(0, sill - 0.03, (from + end) / 2, width(end) * 1.86, 0.08, Math.abs(end - from) * 0.96, lower, { bottom: true, bevel: 0 });
  }
  return { width, nose, tail };
}

// Glass house. base: [z of the windshield foot, z of the rear window foot], roof: [front z, rear z].
// y0, y1: belt line and roof. wb, wt: half widths there. pillars: z positions of the door pillars at the belt line.
function cabin(w, { base, roof, y0, y1, wb, wt, paint, glass = GLASS, posts = paint, pillars = [], quarter = 0, crown = 0.035 }, far) {
  const [[bf, br], [rf, rr]] = [base, roof];
  const middle = [0, (y0 + y1) / 2, (rf + rr) / 2];
  const face = (a, b, c, d, color) => w.sheet([[a, b], [d, c]], () => color, middle);
  const edge = y1 - 0.035;
  mirrored((side) => {
    const [b, t] = [wb * side, wt * side];
    face([b, y0, bf], [b, y0, br], [t, edge, rr], [t, edge, rf], glass);
    if (quarter) { // A painted panel behind the last window.
      const k = quarter;
      const o = 0.012 * side;
      face([b + o, y0, br + (bf - br) * k], [b + o, y0, br], [t + o, edge, rr], [t + o, edge, rr + (rf - rr) * k * 0.7], paint);
    }
    if (far) return;
    const post = (p, q, r) => w.tube(p, q, r, r * 0.8, posts, { sides: 4, caps: false });
    post([b * 0.985, y0 - 0.02, bf - 0.01], [t * 0.985, edge, rf], 0.042);
    post([b * 0.985, y0 - 0.02, br + 0.01], [t * 0.985, edge, rr], 0.05);
    for (const z of pillars) {
      const k = (z - br) / (bf - br);
      post([b * 1.004, y0 - 0.01, z], [t * 1.004, edge, rr + (rf - rr) * k], 0.04);
    }
    w.tube([t * 1.005, edge + 0.004, rf], [t * 1.005, edge + 0.004, rr], 0.032, 0.032, posts, { sides: 4, caps: false });
  });
  face([-wb, y0, bf], [wb, y0, bf], [wt, edge, rf], [-wt, edge, rf], glass);
  face([-wb, y0, br], [wb, y0, br], [wt, edge, rr], [-wt, edge, rr], glass);
  const rows = [[rf + 0.02, 0], [rf - 0.09, 1], [(rf + rr) / 2, 1.25], [rr + 0.09, 1], [rr - 0.02, 0]].map(([z, lift]) =>
    [-1, -0.88, 0, 0.88, 1].map((k) => [wt * 1.01 * k, edge + (Math.abs(k) === 1 ? 0 : lift ? 0.035 + (k ? 0 : crown * lift) : 0), z]));
  w.sheet(rows, () => paint, [0, y0, middle[2]]);
}

// The hood: a crowned panel that follows the top line, from the windshield to the nose. bulge: height of its spine.
function lid(w, top, from, to, half, paint, { bulge = 0.02, stripe = null, lift = 0.034 } = {}) {
  const cols = [-1, -0.97, -0.42, -0.34, 0, 0.34, 0.42, 0.97, 1];
  const zs = [from, from - 0.04, ...[0.25, 0.5, 0.75].map((k) => from + (to - from) * k), to + 0.04, to];
  const rows = zs.map((z, i) => {
    const end = i === 0 || i === zs.length - 1;
    const narrow = 1 - 0.12 * Math.max(0, (z - from) / (to - from) - 0.4);
    return cols.map((k) => [half * narrow * k, along(top, z) + (end || Math.abs(k) === 1 ? 0 : lift + (Math.abs(k) < 0.4 ? bulge : 0)), z]);
  });
  w.sheet(rows, (i, j) => (stripe && (j === 2 || j === 5) ? stripe : paint), [0, 0, (from + to) / 2]);
}

// Lamps, plates, mirrors, handles and shut lines. lamp: { y, front, rear, x, w, h, tw, th }
function lamps(w, { y, front, rear, x, w: lw = 0.34, h = 0.17, ty = y, tw = 0.42, th = 0.15 }) {
  mirrored((side) => {
    w.box(side * x, y - h / 2 - 0.03, front - 0.01, lw + 0.08, h + 0.06, 0.05, TRIM); // Bezel.
    w.box(side * x, ty - th / 2 - 0.025, rear + 0.01, tw + 0.05, th + 0.05, 0.05, TRIM);
    w.box(side * x, ty - th / 2, rear, tw, th, 0.07, TAIL, { bevel: 0.02 });
  });
  w.box(-x, y - h / 2, front + 0.015, lw, h, 0.07, HEAD, { bevel: 0.025 });
  w.box(x, y - h / 2, front, lw * 0.92, h * 0.9, 0.05, '#4a4a46'); // Dead lens behind lamp_L.
}
const lampLeft = ({ y, front, x, w: lw = 0.34, h = 0.17 }) => (w) => w.box(x, y - h / 2, front + 0.015, lw, h, 0.07, HEAD, { bevel: 0.025 });
const brakes = ({ y, rear, x, ty = y, tw = 0.42, th = 0.15 }, high) => (w) => {
  mirrored((side) => w.box(side * x, ty - th / 2 - 0.006, rear - 0.025, tw + 0.012, th + 0.012, 0.05, BRAKE, { bevel: 0.02 }));
  if (high) w.box(0, high[0], high[1], 0.42, 0.035, 0.04, BRAKE, { bevel: 0 });
};

function doors(w, W, y0, y1, zs, handle = '#8f949a') {
  mirrored((side) => {
    for (const z of zs) w.box(side * (W - 0.004), y0, z, 0.012, y1 - y0, 0.014, '#0c0d0f', { bevel: 0 });
    for (const z of zs.slice(1)) w.box(side * (W + 0.008), y1 - 0.13, z + 0.16, 0.03, 0.035, 0.17, handle, { bevel: 0.01 });
  });
}
const mirrors = (w, x, y, z, paint) => mirrored((side) => {
  w.box(side * (x + 0.1), y + 0.02, z, 0.17, 0.13, 0.1, paint, { bevel: 0.03 });
  w.box(side * (x + 0.01), y, z + 0.01, 0.1, 0.04, 0.05, TRIM, { bevel: 0 });
  w.box(side * (x + 0.1), y + 0.035, z - 0.052, 0.14, 0.1, 0.01, '#9fc4d6', { bevel: 0 });
});
const plate = (w, y, z) => w.box(0, y, z, 0.36, 0.13, 0.02, '#e9e4d2', { bevel: 0 });
const pipes = (w, xs, y, z) => { for (const x of xs) w.tube([x, y, z + 0.22], [x, y, z - 0.05], 0.045, 0.045, '#8f949a', { sides: 7, caps: false }); };

const bumper = (z, y, width, { color = CHROME, h = 0.15, d = 0.17, valance = null } = {}) => (w) => {
  w.box(0, y, z, width, h, d, color, { bevel: 0.045, bottom: true });
  if (valance) w.box(0, y - 0.13, z - Math.sign(z) * 0.05, width * 0.94, 0.14, d * 0.8, valance, { bevel: 0.03, bottom: true });
};
const joined = (...builds) => (w) => builds.forEach((build) => build(w));

// Dark scrapes along both flanks. X is half the body width.
function flankMarks(X, y, color, marks) {
  return (w) => mirrored((side) => {
    marks.forEach(([z, h, length, dy], i) => w.box(side * X, y + dy + (i % 2) * side * 0.04, z * side, 0.03, h, length, color, { bevel: 0 }));
  });
}

// --- Putting a car together ------------------------------------------------------------

// sections: { shell, hood, bumper_F, bumper_R, lamp_L, brake, scuffs, dents }. hinge: [y, z] of the hood.
function car(m, spec, rim, { damaged, far }, sections, hinge) {
  const root = new THREE.Group();
  const { shell, hood, bumper_F, bumper_R, lamp_L, brake, scuffs, dents } = sections;
  const body = pivot('body', 0, 0, 0);
  if (damaged) {
    body.add(part(m, 'shell', glossy(shell)));
    const [y, z] = hinge;
    const panel = part(m, 'hood_mesh', glossy(hood));
    panel.geometry.translate(0, -y, -z);
    body.add(pivot('hood', 0, y, z, panel));
    for (const [name, build] of Object.entries({ bumper_F, bumper_R, lamp_L, scuffs, dents })) body.add(part(m, name, glossy(build)));
  } else {
    body.add(part(m, 'shell', glossy(joined(shell, hood, bumper_F, bumper_R, lamp_L))));
  }
  if (!far) { // Shown while the driver brakes.
    const lit = part(m, 'brake_lights', glossy(brake));
    lit.visible = lit.castShadow = false;
    body.add(lit);
  }
  root.add(body);
  const [x, z] = [spec.track / 2, spec.wheelBase / 2];
  for (const [name, sx, sz] of [['wheel_FL', 1, 1], ['wheel_FR', -1, 1], ['wheel_RL', 1, -1], ['wheel_RR', -1, -1]]) {
    root.add(wheel(m, name, x * sx, z * sz, spec.wheelRadius, rim, far));
  }
  return root;
}

const CARS = {
  muscle_car(m, spec, { paint = '#f2b90f', ...o }) {
    const stripe = isDark(paint) ? CHROME : BLACK;
    const top = [[2.36, 0.69], [2.1, 0.76], [1.3, 0.85], [0.52, 0.9], [-1.2, 0.93], [-2.0, 0.95], [-2.36, 0.9]];
    const lamp = { y: 0.6, front: 2.35, rear: -2.36, x: 0.68, w: 0.36, h: 0.16, ty: 0.74, tw: 0.5, th: 0.13 };
    return car(m, spec, { hub: CHROME, width: 0.29, spokes: 5 }, o, {
      shell(w) {
        const { width } = hull(w, { spec, W: 0.96, sill: 0.24, top, paint, bay: [2.12, 0.56], flare: 0.035, crease: 0.62, tuck: 0.1 });
        cabin(w, { base: [0.5, -1.55], roof: [-0.2, -0.98], y0: 0.91, y1: 1.34, wb: 0.8, wt: 0.62, paint, quarter: 0.34, pillars: [-0.62] }, o.far);
        mirrored((side) => w.sheet([[0.17, -0.2], [0.33, -0.2]].map(([x]) => [[x * side, 1.372, -0.2], [x * side, 1.388, -0.6], [x * side, 1.372, -0.98]]), () => stripe, [0, 0, -0.6]));
        for (const x of [-0.25, 0.25]) w.box(x, 0.965, -1.78, 0.16, 0.012, 0.62, stripe, { bevel: 0 });
        w.box(0, 0.4, 2.33, 1.62, 0.26, 0.07, BLACK); // Grille.
        for (const y of [0.46, 0.52, 0.58]) w.box(0, y, 2.37, 0.94, 0.018, 0.02, '#6b7076', { bevel: 0 });
        lamps(w, lamp);
        if (o.far) return;
        w.box(0, 1.04, -2.2, 1.66, 0.045, 0.3, BLACK, { bevel: 0.02, slope: -0.03 }); // Ducktail spoiler.
        for (const x of [-0.66, 0.66]) w.box(x, 0.94, -2.18, 0.06, 0.12, 0.16, BLACK);
        doors(w, width(0), 0.32, 0.88, [0.42, -0.72]);
        mirrors(w, 0.84, 0.93, 0.32, paint);
        plate(w, 0.5, -2.4);
        pipes(w, [-0.6, -0.46, 0.46, 0.6], 0.25, -2.36);
        mirrored((side) => w.box(side * (width(-1) + 0.002), 0.6, -0.92, 0.02, 0.1, 0.26, BLACK)); // Side scoop.
      },
      hood(w) {
        lid(w, top, 0.5, 2.18, 0.84, paint, { bulge: 0.03, stripe });
        w.box(0, 0.88, 1.12, 0.52, 0.13, 0.72, BLACK, { taper: 0.82, bevel: 0.04 });
        w.box(0, 0.93, 1.47, 0.42, 0.06, 0.03, '#050506', { bevel: 0 });
      },
      bumper_F: bumper(2.42, 0.29, 1.84, { valance: BLACK }),
      bumper_R: bumper(-2.41, 0.33, 1.84, { valance: BLACK }),
      lamp_L: lampLeft(lamp),
      brake: brakes(lamp, [1.07, -2.36]),
      scuffs: flankMarks(0.975, 0.5, '#6d5a2a', [[0.75, 0.12, 0.6, 0.12], [-0.4, 0.07, 0.9, 0.2], [2, 0.14, 0.4, 0.06]]),
      dents: flankMarks(0.98, 0.42, '#3a352b', [[0.1, 0.24, 1.0, 0.04], [-0.6, 0.16, 0.5, 0.16], [2.05, 0.22, 0.3, 0]]),
    }, [0.93, 0.5]);
  },

  coupe(m, spec, { paint = '#7d2f4a', ...o }) {
    const top = [[2.16, 0.62], [1.85, 0.7], [1.1, 0.79], [0.6, 0.86], [-1.3, 0.9], [-1.9, 0.92], [-2.16, 0.84]];
    const lamp = { y: 0.6, front: 2.13, rear: -2.15, x: 0.64, w: 0.4, h: 0.11, ty: 0.7, tw: 0.46, th: 0.1 };
    return car(m, spec, { hub: '#d5d8dc', width: 0.26, spokes: 7 }, o, {
      shell(w) {
        const { width } = hull(w, { spec, W: 0.91, sill: 0.21, top, paint, bay: [1.92, 0.68], flare: 0.035, tuck: 0.16, crease: 0.58, crown: 0.02 });
        cabin(w, { base: [0.68, -1.72], roof: [-0.14, -0.8], y0: 0.86, y1: 1.28, wb: 0.76, wt: 0.57, paint, posts: BLACK, quarter: 0.2, pillars: [-0.5] }, o.far);
        w.box(0, 0.32, 2.13, 1.3, 0.2, 0.06, BLACK);
        lamps(w, lamp);
        if (o.far) return;
        w.box(0, 1.13, -2.02, 1.5, 0.035, 0.28, BLACK, { bevel: 0.015, slope: -0.03 }); // Wing on two struts.
        for (const x of [-0.58, 0.58]) w.box(x, 0.88, -2.0, 0.05, 0.26, 0.16, BLACK, { taperZ: 0.8 });
        doors(w, width(0), 0.28, 0.84, [0.46, -0.62]);
        mirrors(w, 0.78, 0.88, 0.42, paint);
        plate(w, 0.42, -2.18);
        pipes(w, [-0.5, 0.5], 0.23, -2.14);
        mirrored((side) => w.box(side * (width(0) + 0.004), 0.2, 0, 0.05, 0.09, 1.5, BLACK)); // Side skirts.
      },
      hood: (w) => lid(w, top, 0.64, 1.96, 0.76, paint, { bulge: 0.012 }),
      bumper_F: bumper(2.17, 0.24, 1.66, { color: paint, h: 0.18, valance: BLACK }),
      bumper_R: bumper(-2.18, 0.28, 1.68, { color: paint, h: 0.2, valance: BLACK }),
      lamp_L: lampLeft(lamp),
      brake: brakes(lamp, [1.12, -2.17]),
      scuffs: flankMarks(0.93, 0.44, '#4a3a40', [[0.6, 0.1, 0.6, 0.08], [-0.5, 0.07, 0.8, 0.16]]),
      dents: flankMarks(0.935, 0.36, '#2b2427', [[0.1, 0.22, 0.9, 0.04], [1.9, 0.16, 0.3, 0.08], [-1.9, 0.2, 0.3, 0.06]]),
    }, [0.87, 0.64]);
  },

  sedan(m, spec, { paint = '#7e98a8', ...o }) {
    const top = [[2.26, 0.72], [2.0, 0.78], [1.4, 0.87], [0.9, 0.93], [-1.4, 0.97], [-2.0, 0.98], [-2.26, 0.92]];
    const lamp = { y: 0.66, front: 2.24, rear: -2.26, x: 0.63, w: 0.36, h: 0.16, ty: 0.78, tw: 0.4, th: 0.16 };
    return car(m, spec, { hub: '#a9adb2', width: 0.23, spokes: 6 }, o, {
      shell(w) {
        const { width } = hull(w, { spec, W: 0.9, sill: 0.27, top, paint, bay: [2.05, 0.94] });
        cabin(w, { base: [0.92, -1.42], roof: [0.2, -0.9], y0: 0.94, y1: 1.44, wb: 0.77, wt: 0.61, paint, pillars: [-0.18], quarter: 0.13 }, o.far);
        w.box(0, 0.5, 2.23, 0.9, 0.24, 0.06, BLACK);
        for (const y of [0.55, 0.61, 0.67]) w.box(0, y, 2.265, 0.84, 0.02, 0.02, CHROME, { bevel: 0 });
        lamps(w, lamp);
        if (o.far) return;
        doors(w, width(0), 0.36, 0.92, [0.78, -0.2, -1.02]);
        mirrors(w, 0.8, 0.95, 0.7, paint);
        plate(w, 0.6, -2.29);
        pipes(w, [-0.5], 0.27, -2.24);
        mirrored((side) => w.box(side * (width(0) + 0.002), 0.58, -0.1, 0.02, 0.045, 1.7, '#8f949a', { bevel: 0 }));
      },
      hood: (w) => lid(w, top, 0.9, 2.08, 0.76, paint),
      bumper_F: bumper(2.31, 0.33, 1.74, { valance: BLACK }),
      bumper_R: bumper(-2.31, 0.35, 1.74, { valance: BLACK }),
      lamp_L: lampLeft(lamp),
      brake: brakes(lamp, [0.99, -1.46]),
      scuffs: flankMarks(0.915, 0.52, '#4a4a48', [[0.5, 0.1, 0.7, 0.08], [-0.4, 0.07, 0.7, 0.18]]),
      dents: flankMarks(0.92, 0.44, '#2f2f2e', [[0.1, 0.24, 0.9, 0.04], [2, 0.18, 0.3, 0.06], [-2, 0.2, 0.3, 0.04]]),
    }, [0.95, 0.9]);
  },

  pickup(m, spec, { paint = '#a4502f', ...o }) {
    const top = [[2.62, 0.98], [2.4, 1.04], [1.7, 1.1], [1.02, 1.14], [-0.62, 1.15], [-0.66, 1.13], [-2.5, 1.13], [-2.62, 1.1]];
    const lamp = { y: 0.88, front: 2.6, rear: -2.64, x: 0.74, w: 0.3, h: 0.24, tw: 0.2, th: 0.36 };
    return car(m, spec, { hub: '#8d9196', width: 0.3, spokes: 6 }, o, {
      shell(w) {
        const { width } = hull(w, { spec, W: 0.97, sill: 0.42, top, paint, bay: [2.44, 1.06], tuck: 0.07, flare: 0.05, chamfer: 0.06 });
        cabin(w, { base: [1.04, -0.66], roof: [0.44, -0.56], y0: 1.14, y1: 1.78, wb: 0.84, wt: 0.69, paint, pillars: [-0.3] }, o.far);
        // The bed: a dark floor between raised rails.
        w.box(0, 1.115, -1.6, 1.62, 0.03, 1.86, '#1b1d20', { bevel: 0 });
        mirrored((side) => w.box(side * 0.88, 1.12, -1.62, 0.13, 0.09, 1.98, paint, { bevel: 0.03 }));
        w.box(0, 1.12, -2.55, 1.62, 0.09, 0.12, paint, { bevel: 0.03 });
        w.box(0, 0.66, 2.6, 1.16, 0.36, 0.06, BLACK);
        for (const y of [0.74, 0.84, 0.94]) w.box(0, y, 2.635, 1.1, 0.03, 0.02, '#9aa1a8', { bevel: 0 });
        lamps(w, lamp);
        if (o.far) return;
        w.tube([-0.72, 1.15, -0.78], [-0.72, 1.86, -0.78], 0.04, 0.04, BLACK, { sides: 6 }); // Roll bar.
        w.tube([0.72, 1.15, -0.78], [0.72, 1.86, -0.78], 0.04, 0.04, BLACK, { sides: 6 });
        w.tube([-0.74, 1.86, -0.78], [0.74, 1.86, -0.78], 0.04, 0.04, BLACK, { sides: 6 });
        doors(w, width(0), 0.52, 1.1, [0.86, -0.3]);
        mirrors(w, 0.88, 1.18, 0.82, BLACK);
        mirrored((side) => w.box(side * (width(0) + 0.02), 0.38, 0.1, 0.16, 0.07, 1.5, BLACK)); // Running boards.
        plate(w, 0.62, -2.66);
      },
      hood: (w) => lid(w, top, 1.02, 2.46, 0.82, paint, { bulge: 0.03 }),
      bumper_F: bumper(2.68, 0.46, 1.9, { h: 0.2, valance: BLACK }),
      bumper_R: bumper(-2.68, 0.44, 1.9, { h: 0.18 }),
      lamp_L: lampLeft(lamp),
      brake: brakes(lamp, [1.76, -0.62]),
      scuffs: flankMarks(0.985, 0.7, '#4a4038', [[0.4, 0.1, 0.9, 0.05], [-0.4, 0.08, 0.8, 0.2]]),
      dents: flankMarks(0.99, 0.62, '#2f2a27', [[0.1, 0.26, 0.9, 0.02], [-2.3, 0.22, 0.4, 0.1], [2.3, 0.28, 0.4, 0.08]]),
    }, [1.17, 1.02]);
  },

  police_cruiser(m, spec, o) {
    const [black, white] = ['#1a1c20', '#eef0f1'];
    const top = [[2.32, 0.74], [2.05, 0.8], [1.4, 0.89], [0.86, 0.95], [-1.42, 0.98], [-2.05, 0.99], [-2.32, 0.93]];
    const lamp = { y: 0.68, front: 2.3, rear: -2.32, x: 0.65, w: 0.38, h: 0.16, ty: 0.78, tw: 0.42, th: 0.16 };
    return car(m, spec, { hub: '#8f949a', width: 0.26, spokes: 5 }, o, {
      shell(w) {
        const { width } = hull(w, { spec, W: 0.93, sill: 0.26, top, paint: black, bay: [2.1, 0.92] });
        cabin(w, { base: [0.9, -1.48], roof: [0.18, -0.92], y0: 0.95, y1: 1.46, wb: 0.79, wt: 0.63, paint: white, posts: black, pillars: [-0.2], quarter: 0.12 }, o.far);
        // White doors with a blue band and a gold star.
        mirrored((side) => {
          const x = side * (width(0) + 0.004);
          w.sheet([[0.76, 0.36], [-0.88, 0.36]].map(([z]) => [[x - side * 0.004, 0.36, z], [x, 0.66, z], [x - side * 0.028, 0.92, z]]), () => white, [0, 0.6, 0]);
          w.box(x, 0.56, -0.06, 0.012, 0.1, 1.62, '#23407a', { bevel: 0 });
          w.box(x + side * 0.004, 0.52, 0.36, 0.012, 0.18, 0.18, '#d8b04a', { bevel: 0 });
        });
        w.box(0, 0.5, 2.29, 0.9, 0.26, 0.06, BLACK);
        lamps(w, lamp);
        // Light bar: red and blue domes on a dark base.
        w.box(0, 1.5, -0.3, 1.16, 0.05, 0.3, '#2b2e33');
        w.box(0.35, 1.55, -0.3, 0.44, 0.12, 0.26, '#d7281f', { bevel: 0.04 });
        w.box(-0.35, 1.55, -0.3, 0.44, 0.12, 0.26, '#2357d8', { bevel: 0.04 });
        w.box(0, 1.55, -0.3, 0.2, 0.1, 0.24, '#e9ebed');
        if (o.far) return;
        mirrored((side) => {
          w.box(side * 0.4, 0.28, 2.46, 0.08, 0.56, 0.1, '#3b3e43'); // Push bar.
          w.box(side * 0.98, 0.98, 0.76, 0.1, 0.12, 0.14, '#3b3e43'); // Spotlights.
        });
        for (const y of [0.42, 0.7]) w.box(0, y, 2.49, 1.02, 0.09, 0.07, '#3b3e43');
        doors(w, width(0) + 0.006, 0.36, 0.92, [0.77, -0.2, -0.89], '#3b3e43');
        mirrors(w, 0.82, 0.96, 0.7, black);
        plate(w, 0.6, -2.35);
        w.tube([-0.5, 0.98, -1.9], [-0.5, 1.9, -2.0], 0.012, 0.006, BLACK, { sides: 4 });
        pipes(w, [-0.5, 0.5], 0.26, -2.3);
      },
      hood: (w) => lid(w, top, 0.88, 2.13, 0.79, black),
      bumper_F: bumper(2.37, 0.31, 1.76, { color: '#33363b', valance: BLACK }),
      bumper_R: bumper(-2.36, 0.34, 1.78, { color: '#33363b', valance: BLACK }),
      lamp_L: lampLeft(lamp),
      brake: brakes(lamp, [1, -1.52]),
      scuffs: flankMarks(0.95, 0.5, '#5a5a58', [[0.5, 0.1, 0.7, 0.05], [-0.4, 0.07, 0.7, 0.16]]),
      dents: flankMarks(0.955, 0.44, '#2f2f2e', [[0.1, 0.24, 0.9, 0.02], [2.1, 0.18, 0.3, 0.06], [-2.1, 0.22, 0.3, 0.04]]),
    }, [0.97, 0.88]);
  },

  fed_suv(m, spec, { paint = '#14161a', ...o }) {
    const top = [[2.5, 0.92], [2.3, 1.0], [1.6, 1.08], [1.12, 1.12], [-2.2, 1.14], [-2.5, 1.1]];
    const lamp = { y: 0.86, front: 2.48, rear: -2.5, x: 0.76, w: 0.36, h: 0.18, ty: 0.98, tw: 0.26, th: 0.32 };
    return car(m, spec, { hub: '#6b7076', width: 0.3, spokes: 6 }, o, {
      shell(w) {
        const { width } = hull(w, { spec, W: 1.02, sill: 0.4, top, paint, bay: [2.34, 1.16], tuck: 0.08, flare: 0.04 });
        cabin(w, { base: [1.14, -2.34], roof: [0.52, -2.12], y0: 1.12, y1: 1.8, wb: 0.89, wt: 0.74, paint, glass: '#1a242c', pillars: [0.02, -1.12] }, o.far);
        w.box(0, 0.66, 2.48, 1.1, 0.34, 0.06, BLACK);
        for (const y of [0.72, 0.82, 0.92]) w.box(0, y, 2.515, 1.04, 0.035, 0.02, '#6b7076', { bevel: 0 });
        lamps(w, lamp);
        w.box(0.3, 0.98, 2.49, 0.24, 0.05, 0.03, '#d7281f', { bevel: 0 }); // Hidden strobes.
        w.box(-0.3, 0.98, 2.49, 0.24, 0.05, 0.03, '#2357d8', { bevel: 0 });
        if (o.far) return;
        mirrored((side) => {
          w.box(side * 0.68, 1.84, -0.8, 0.05, 0.05, 2.3, '#3b3e43'); // Roof rails.
          w.box(side * (width(0) + 0.05), 0.36, 0, 0.18, 0.08, 1.9, '#23262b');
          w.box(side * 0.42, 0.42, 2.6, 0.09, 0.52, 0.1, '#3b3e43');
        });
        w.box(0, 0.74, 2.62, 1.1, 0.09, 0.08, '#3b3e43');
        doors(w, width(0), 0.5, 1.08, [0.96, 0.02, -1.02], '#3b3e43');
        mirrors(w, 0.92, 1.15, 0.92, paint);
        plate(w, 0.66, -2.53);
        w.box(0, 1.86, -2.05, 0.07, 0.1, 0.24, BLACK, { taper: 0.4 }); // Shark-fin aerial.
      },
      hood: (w) => lid(w, top, 1.12, 2.36, 0.86, paint, { bulge: 0.02 }),
      bumper_F: bumper(2.56, 0.44, 1.96, { color: '#23262b', h: 0.2, valance: BLACK }),
      bumper_R: bumper(-2.55, 0.44, 1.96, { color: '#23262b', h: 0.2 }),
      lamp_L: lampLeft(lamp),
      brake: brakes(lamp, [1.79, -2.2]),
      scuffs: flankMarks(1.035, 0.62, '#55585c', [[0.5, 0.1, 0.8, 0.05], [-0.5, 0.08, 0.7, 0.2]]),
      dents: flankMarks(1.04, 0.52, '#0b0c0d', [[0.1, 0.26, 0.9, 0.02], [-2.2, 0.22, 0.3, 0.1]]),
    }, [1.15, 1.12]);
  },

  bearcat: (m, spec, { damaged, far }) => armored(m, spec, { damaged, far }, {
    body: '#2a2d31', trim: '#1b1d20', length: 5.6, W: 1.14, base: 0.62, roof: 2.45, nose: 1.5, stripe: '#5b6168', bar: true, rim: '#3a3d41',
  }),

  armored_truck: (m, spec, { paint = '#c9ccc4', damaged, far }) => armored(m, spec, { damaged, far }, {
    body: paint, trim: '#3c4147', length: 6.4, W: 1.15, base: 0.6, roof: 2.72, nose: 1.4, stripe: '#2f6b46', bar: false, rim: '#8f949a',
  }),
};

// Riveted plate steel: a blunt nose and a tall box with chamfered shoulders, slit windows and rear doors.
function armored(m, spec, o, { body, trim, length, W, base, roof, nose, stripe, bar, rim }) {
  const half = length / 2;
  const belt = base + (roof - base) * 0.46;
  const front = half - nose;
  const top = [[half, belt - 0.2], [half - 0.3, belt - 0.1], [front, belt], [front - 0.02, belt], [-half, belt]];
  const lamp = { y: base + 0.32, front: half - 0.02, rear: -half, x: W * 0.72, w: 0.32, h: 0.2, tw: 0.2, th: 0.3 };
  const cabinet = front + half;
  const middle = front - cabinet / 2;
  return car(m, spec, { hub: rim, width: 0.38, spokes: 8 }, o, {
    shell(w) {
      hull(w, { spec, W, sill: base - 0.1, top, paint: body, lower: trim, bay: [half - 0.24, front + 0.06], tuck: 0.05, flare: 0.03, chamfer: 0.1, crown: 0.02 });
      w.box(0, belt - 0.02, middle, W * 1.96, roof - belt, cabinet, body, { taper: 0.88, taperZ: 0.95, bevel: 0.13 });
      const slope = (roof - belt) * 0.055;
      const glassY = belt + (roof - belt) * 0.3;
      const tall = (roof - belt) * 0.38;
      w.box(0, glassY, front - 0.055 - slope * 0.4, W * 1.5, tall, 0.08, '#1a242c', { taper: 0.95, bevel: 0.02 });
      w.box(0, glassY, front - 0.03, 0.09, tall, 0.09, trim);
      const slits = bar ? [front - 0.75, front - 1.75, front - 2.7] : [front - 0.7];
      mirrored((side) => {
        for (const z of slits) {
          w.box(side * (W * 0.94), glassY - 0.03, z, 0.09, tall * 0.86 + 0.06, 0.66, trim, { bevel: 0.02 });
          w.box(side * (W * 0.945), glassY, z, 0.1, tall * 0.86, 0.56, '#1a242c', { bevel: 0.02 });
        }
        w.box(side * (W + 0.004), base + 0.16, -0.05, 0.02, 0.13, length * 0.42, stripe, { bevel: 0 });
      });
      lamps(w, lamp);
      if (bar) {
        w.box(0.42, roof - 0.03, front - 0.42, 0.56, 0.14, 0.28, '#d7281f', { bevel: 0.04 });
        w.box(-0.42, roof - 0.03, front - 0.42, 0.56, 0.14, 0.28, '#2357d8', { bevel: 0.04 });
      }
      if (o.far) return;
      w.box(0, base + 0.02, half - 0.01, W * 0.96, 0.4, 0.06, BLACK);
      for (let k = -2; k <= 2; k++) w.box(k * 0.18, base + 0.04, half + 0.02, 0.07, 0.36, 0.04, trim, { bevel: 0.01 });
      mirrored((side) => { // Brush guard, grab rails, steps, mirrors and rivets.
        w.tube([side * 0.5, base - 0.1, half + 0.13], [side * 0.5, base + 0.62, half + 0.13], 0.045, 0.045, '#3b3e43', { sides: 6 });
        w.tube([side * W * 0.86, roof - 0.02, front - 0.4], [side * W * 0.86, roof - 0.02, -half + 0.3], 0.03, 0.03, '#3b3e43', { sides: 5 });
        w.box(side * (W + 0.04), base - 0.16, front - 0.7, 0.2, 0.06, 0.9, trim);
        w.box(side * (W + 0.14), belt + 0.1, front + 0.1, 0.12, 0.34, 0.1, trim, { bevel: 0.02 });
        w.box(side * W * 0.46, belt - 0.02, -half + 0.04, 0.025, roof - belt - 0.2, 0.06, '#0c0d0f', { bevel: 0 });
        for (let k = 0; k < 7; k++) w.box(side * (W * 0.99), belt + 0.06, front - 0.4 - k * (cabinet - 0.8) / 6, 0.03, 0.045, 0.045, trim, { bevel: 0 });
      });
      w.tube([-0.52, base + 0.36, half + 0.14], [0.52, base + 0.36, half + 0.14], 0.045, 0.045, '#3b3e43', { sides: 6 });
      w.box(0, belt + 0.02, -half + 0.03, 0.03, roof - belt - 0.2, 0.08, '#0c0d0f', { bevel: 0 });
      w.box(0.16, belt + 0.36, -half - 0.005, 0.06, 0.2, 0.05, '#9aa1a8');
      if (bar) {
        w.tube([0, roof - 0.05, -0.9], [0, roof + 0.14, -0.9], 0.52, 0.46, trim, { sides: 10 }); // Roof hatch.
        w.box(0, roof + 0.12, -0.62, 0.5, 0.26, 0.05, trim);
      } else {
        w.box(0, roof - 0.02, -half + 1.1, 0.9, 0.2, 0.9, trim); // Air conditioner.
        mirrored((side) => w.box(side * W * 0.99, belt + 0.38, middle - 0.5, 0.02, 0.36, 1.7, stripe, { bevel: 0 }));
      }
    },
    hood: (w) => lid(w, top, front + 0.02, half - 0.22, W * 0.88, body, { bulge: 0.03 }),
    bumper_F: bumper(half + 0.1, base - 0.14, W * 1.92, { color: '#3b3e43', h: 0.22, d: 0.2 }),
    bumper_R: bumper(-half - 0.07, base - 0.12, W * 1.92, { color: '#3b3e43', h: 0.18 }),
    lamp_L: lampLeft(lamp),
    brake: brakes(lamp, [roof - 0.2, -half + 0.06]),
    scuffs: flankMarks(W + 0.012, base + 0.2, '#55585c', [[0.5, 0.1, 1, 0.05], [-0.5, 0.08, 0.8, 0.24]]),
    dents: flankMarks(W + 0.016, base + 0.1, '#0b0c0d', [[0.1, 0.26, 1, 0.02], [-half + 0.5, 0.22, 0.5, 0.2]]),
  }, [belt + 0.03, front + 0.02]);
}

// --- The rig ---------------------------------------------------------------------------

// Heavy tractor unit with a fixed armoured trailer, so it drives as one long vehicle.
CARS.semi_truck = (m, spec, { paint = '#8d2f27', ...o }) => {
  const lamp = { y: 1.2, front: 4.66, rear: -4.76, x: 0.94, w: 0.36, h: 0.24, tw: 0.3, th: 0.2 };
  const top = [[4.62, 1.72], [4.4, 1.82], [3.42, 1.94]];
  return car(m, spec, { hub: '#9aa1a8', width: 0.36, spokes: 8 }, o, {
    shell(w) {
      w.box(0, 0.6, 0, 1.3, 0.35, 9.3, '#1b1d20', { bottom: true });
      w.box(0, 0.72, 4.02, 1.86, 1.02, 1.24, '#101113'); // Engine bay under the hood.
      w.box(0, 0.72, 2.72, 2.36, 1.2, 1.5, paint, { bevel: 0.08 }); // Cab.
      w.box(0, 1.88, 2.62, 2.3, 1.06, 1.42, paint, { taper: 0.93, taperZ: 0.84, bevel: 0.1 });
      w.sheet([[[-1.02, 1.98, 3.34], [1.02, 1.98, 3.34]], [[-0.95, 2.74, 3.22], [0.95, 2.74, 3.22]]], () => GLASS, [0, 2, 0]); // Split windshield.
      w.box(0, 1.98, 3.3, 0.06, 0.78, 0.06, paint, { slope: 0 });
      mirrored((side) => w.sheet([[[1.165 * side, 1.98, 3.1], [1.165 * side, 1.98, 2.3]], [[1.105 * side, 2.7, 3.02], [1.105 * side, 2.7, 2.34]]], () => GLASS, [0, 2, 2.6]));
      w.box(0, 2.9, 2.3, 2.04, 0.56, 1.06, paint, { taper: 0.9, slope: -0.34, bevel: 0.1 }); // Roof fairing.
      w.box(0, 1.0, -1.72, 2.44, 2.5, 6.06, '#5d666d', { bevel: 0.09 }); // Armoured box.
      w.box(0, 3.49, -1.72, 2.2, 0.09, 5.8, '#474f56');
      const ribs = o.far ? [-4.1, -1.7, 0.7] : [-4.4, -3.5, -2.6, -1.7, -0.8, 0.1, 0.98];
      for (const z of ribs) w.box(0, 1.08, z, 2.54, 2.32, 0.13, '#474f56', { bevel: 0.03 });
      mirrored((side) => {
        w.box(side * 1.262, 1.9, -1.72, 0.03, 0.3, 5.9, '#d08a35', { bevel: 0 });
        w.box(side * 1.262, 1.66, -1.72, 0.03, 0.06, 5.9, '#e9e4d2', { bevel: 0 });
        for (const z of [-2.15, 1.15]) w.tube([side * 0.86, 0.54, z], [side * 1.2, 0.54, z], 0.53, 0.5, '#1b1c1e', { sides: 14 }); // Fixed axles.
        for (const z of [-2.15, 1.15]) w.tube([side * 1.19, 0.54, z], [side * 1.21, 0.54, z], 0.3, 0.24, '#9aa1a8', { sides: 10 });
        // Front fenders over the steering wheels.
        const arc = Array.from({ length: 8 }, (_, k) => { const a = (k / 7) * Math.PI * 0.94 + 0.09; return [0.62 * Math.cos(a), 0.54 + 0.64 * Math.sin(a)]; });
        w.sheet(arc.map(([z, y]) => [[0.8 * side, y, 3.1 + z], [1.2 * side, y, 3.1 + z], [1.26 * side, y - 0.09, 3.1 + z]]), () => paint, [side, 0.54, 3.1]);
      });
      w.box(0, 0.78, 4.6, 1.5, 0.92, 0.08, '#3b3e43'); // Grille and ram.
      for (let k = -3; k <= 3; k++) w.box(k * 0.2, 0.84, 4.66, 0.08, 0.8, 0.05, '#c9ced3', { bevel: 0.02 });
      w.box(0, 0.3, 4.74, 2.46, 0.5, 0.2, '#3b3e43', { bottom: true, bevel: 0.06 });
      for (const x of [-0.84, 0, 0.84]) w.box(x, 0.32, 4.88, 0.14, 1.34, 0.1, '#9aa1a8', { bottom: true, bevel: 0.03 });
      lamps(w, lamp);
      if (o.far) return;
      mirrored((side) => {
        w.tube([side * 1.22, 0.9, 1.78], [side * 1.22, 3.5, 1.78], 0.1, 0.1, CHROME, { sides: 9 }); // Exhaust stacks.
        w.tube([side * 1.22, 3.5, 1.78], [side * 1.22, 3.82, 1.66], 0.1, 0.1, CHROME, { sides: 9 });
        w.tube([side * 1.22, 1.4, 1.78], [side * 1.22, 2.5, 1.78], 0.15, 0.15, '#8f949a', { sides: 9 });
        w.tube([side * 1.0, 0.72, 2.32], [side * 1.0, 0.72, 1.72], 0.3, 0.3, '#aeb4ba', { sides: 11 }); // Fuel tanks.
        w.tube([side * 1.18, 2.1, 3.2], [side * 1.46, 2.1, 3.24], 0.025, 0.025, TRIM, { sides: 4 });
        w.box(side * 1.46, 1.86, 3.24, 0.09, 0.5, 0.2, TRIM, { bevel: 0.02 });
        w.box(side * 1.18, 0.62, 2.8, 0.18, 0.06, 0.8, '#9aa1a8');
        w.box(side * 0.6, 1.1, -4.77, 0.03, 2.2, 0.05, '#9aa1a8');
        w.box(side * 0.72, 3.44, 2.78, 0.1, 0.07, 0.1, '#ff9a2e', { bevel: 0.02 });
      });
      w.box(0, 1.08, -4.76, 0.04, 2.3, 0.05, '#0c0d0f', { bevel: 0 });
      w.tube([0, 3.4, 2.72], [0, 3.4, 3.1], 0.05, 0.09, CHROME, { sides: 7 }); // Air horn.
    },
    hood(w) {
      lid(w, top, 3.4, 4.6, 1.04, paint, { bulge: 0.05, lift: 0.03 });
      mirrored((side) => w.sheet([[3.4, 1.94], [4.0, 1.88], [4.6, 1.72]].map(([z, y]) => [[side * 1.0, 0.98, z], [side * 1.04, y - 0.3, z], [side * 1.0, y + 0.01, z]]), () => paint, [0, 1.4, 4]));
    },
    bumper_F: bumper(4.94, 0.42, 2.46, { h: 0.2, d: 0.2 }),
    bumper_R: bumper(-4.84, 0.5, 2.36, { color: '#d8b04a', h: 0.16 }),
    lamp_L: lampLeft(lamp),
    brake: brakes(lamp, [3.4, -4.74]),
    scuffs: flankMarks(1.27, 1.3, '#3d4348', [[1.6, 0.12, 1.6, 0.05], [-1.2, 0.1, 1.2, 0.5], [3.1, 0.2, 0.7, 0]]),
    dents: flankMarks(1.275, 1.1, '#2b3034', [[0.4, 0.34, 1.4, 0.02], [-2.6, 0.3, 1, 0.3], [2.7, 0.4, 0.8, 0]]),
  }, [1.96, 3.42]);
};

// --- Boat, helicopter, plane --------------------------------------------------------------

CARS.speedboat = (m, spec, { paint = '#1f5fae', far }) => pivot('speedboat', 0, 0, 0, part(m, 'shell', glossy((w) => {
  const [blue, white] = isDark(paint) || paint !== '#e9ebed' ? [paint, '#f1f3f4'] : ['#2b3a52', paint];
  // Hull: a deep V that sweeps up to the bow. Each row: keel, chine, gunwale, deck edge, deck middle.
  const stations = [[-3.3, 1.02, 0.4, -0.4], [-1.5, 1.12, 0.42, -0.44], [0.4, 1.12, 0.46, -0.44], [1.6, 0.94, 0.52, -0.36], [2.5, 0.62, 0.6, -0.18], [3.1, 0.3, 0.68, 0.08], [3.42, 0.04, 0.72, 0.42]];
  const rows = stations.map(([z, half, deck, keel]) => {
    const side = [[0, keel], [half * 0.72, keel + 0.24], [half * 0.98, deck - 0.24], [half, deck - 0.2], [half, deck - 0.04], [half - Math.min(0.12, half * 0.5), deck], [0, deck + (z > 0.6 ? 0.07 : 0)]];
    return [...side.map(([x, y]) => [x, y, z]), ...side.slice(0, -1).reverse().map(([x, y]) => [-x, y, z])];
  });
  const [deckFrom, deckTo] = [5, 6];
  w.sheet(rows, (i, j) => {
    if ((j === deckFrom || j === deckTo) && i < 3) return null; // The cockpit is open.
    return j < 2 || j > 9 ? blue : j === 2 || j === 9 ? '#d8dde2' : white;
  }, [0, 0.1, 0]);
  w.box(0, -0.36, -3.28, 1.9, 0.76, 0.06, white); // Transom.
  w.box(0, 0.24, -1.0, 2.0, 0.08, 4.5, '#33414f', { skin: 'planks' });
  mirrored((side) => {
    w.box(side * 1.0, 0.28, -1.35, 0.1, 0.16, 3.9, white, { bevel: 0.03 });
    w.box(side * 0.42, 0.3, -0.35, 0.56, 0.22, 0.54, '#e9e4d8', { bevel: 0.07 }); // Seats.
    w.box(side * 0.42, 0.42, -0.66, 0.56, 0.58, 0.16, '#e9e4d8', { bevel: 0.07 });
    w.box(side * 0.42, 0.52, -0.572, 0.4, 0.38, 0.02, blue, { bevel: 0 });
    w.box(side * 0.4, 0.28, -3.5, 0.42, 0.62, 0.5, '#2c3036', { taper: 0.78, bevel: 0.08 }); // Outboards.
    w.box(side * 0.4, -0.5, -3.52, 0.12, 0.8, 0.26, '#1b1d20');
    w.box(side * 0.4, 0.62, -3.5, 0.43, 0.08, 0.5, blue, { taper: 0.8 });
    if (far) return;
    w.sheet([[0.98, 0.1], [0.98, 0.72]].map(([x, z], i) => [[side * x, 0.46, z], [side * (x - 0.1), 0.9, z - (i ? 0.26 : 0.1)]]), () => '#5d7f96', [0, 0.4, 0]);
    w.tube([side * 0.5, 0.62, 2.2], [side * 0.26, 0.86, 2.95], 0.018, 0.018, CHROME, { sides: 5 }); // Bow rail.
    w.tube([side * 0.5, 0.62, 2.2], [side * 0.5, 0.52, 2.2], 0.018, 0.018, CHROME, { sides: 5 });
    w.box(side * 0.95, 0.48, -2.6, 0.06, 0.05, 0.2, CHROME, { bevel: 0.01 });
  });
  w.box(0, 0.28, -2.2, 1.7, 0.3, 0.62, '#e9e4d8', { bevel: 0.08 }); // Bench.
  w.box(0, 0.4, 0.42, 1.86, 0.2, 0.5, white, { bevel: 0.05 }); // Dash.
  w.sheet([[[-0.94, 0.52, 0.76], [0, 0.56, 0.94], [0.94, 0.52, 0.76]], [[-0.84, 0.94, 0.46], [0, 0.98, 0.58], [0.84, 0.94, 0.46]]], () => '#5d7f96', [0, 0.5, -1]);
  w.sheet([[[-0.94, 0.52, 0.755], [0, 0.56, 0.935], [0.94, 0.52, 0.755]], [[-0.84, 0.94, 0.455], [0, 0.98, 0.575], [0.84, 0.94, 0.455]]], () => '#5d7f96', [0, 0.9, 6]);
  w.box(0, 0.56, 1.7, 0.3, 0.03, 1.5, blue, { slope: 0.1, bevel: 0 });
  w.box(0.42, 0.6, 0.12, 0.3, 0.3, 0.05, BLACK, { bevel: 0.1 }); // Wheel.
  w.box(0.12, 0.7, 3.2, 0.08, 0.07, 0.1, '#35c96a');
  w.box(-0.12, 0.7, 3.2, 0.08, 0.07, 0.1, '#d7281f');
})));

// Nose points along +Z. main_rotor and tail_rotor spin.
CARS.helicopter = (m) => {
  const [navy, white, metal] = ['#1b2c4c', '#e6e9ec', '#6b7076'];
  const root = new THREE.Group();
  root.add(part(m, 'shell', glossy((w) => {
    // Fuselage: rounded sections from the nose back to the boom. [z, half width, bottom, top]
    const sections = [[2.72, 0.12, 0.98, 1.16], [2.5, 0.5, 0.72, 1.5], [1.95, 0.84, 0.55, 1.98], [1.1, 0.98, 0.5, 2.22], [-0.3, 0.98, 0.5, 2.26], [-1.4, 0.74, 0.74, 2.2], [-2.2, 0.36, 1.2, 1.96], [-5.4, 0.15, 1.42, 1.74]];
    const sides = 14;
    const rows = sections.map(([z, half, low, high]) => Array.from({ length: sides + 1 }, (_, k) => {
      const a = (k / sides) * Math.PI * 2;
      const round = (v) => Math.sign(v) * Math.abs(v) ** 0.72; // Squarer than an ellipse.
      return [round(Math.sin(a)) * half, (low + high) / 2 - round(Math.cos(a)) * ((high - low) / 2), z];
    }));
    w.sheet(rows, (i, k) => {
      const high = k >= 4 && k <= 9; // Upper half.
      if (i <= 2 && high) return GLASS;
      if (k === 3 || k === 10) return i < 6 ? white : navy;
      return navy;
    }, [0, 1.4, 0]);
    mirrored((side) => {
      w.tube([side * 0.62, 1.9, 1.9], [side * 0.86, 0.9, 2.16], 0.035, 0.035, navy, { sides: 4, caps: false }); // Door frames.
      w.box(side * 0.965, 1.32, 0.16, 0.05, 0.6, 0.72, GLASS, { bevel: 0.05 });
      w.box(side * 0.985, 0.76, 0.6, 0.02, 1.3, 0.02, '#0c0d0f', { bevel: 0 });
      // Skids with a turned-up toe.
      w.tube([side * 1.05, 0.06, -1.3], [side * 1.05, 0.06, 1.9], 0.055, 0.055, metal, { sides: 7 });
      w.tube([side * 1.05, 0.06, 1.9], [side * 1.05, 0.24, 2.3], 0.055, 0.04, metal, { sides: 7 });
      for (const z of [-0.7, 1.2]) w.tube([side * 0.62, 0.62, z], [side * 1.05, 0.06, z], 0.045, 0.045, metal, { sides: 6 });
      w.box(side * 0.52, 1.5, -4.9, 0.9, 0.05, 0.42, navy, { bottom: true });
      w.tube([side * 0.34, 2.24, -0.75], [side * 0.34, 2.24, -1.35], 0.16, 0.13, '#3b3e43', { sides: 8 }); // Exhausts.
    });
    w.box(0, 1.5, -5.5, 0.11, 1.5, 0.72, white, { taperZ: 0.6, slope: -0.5, bevel: 0.03 }); // Fin.
    w.box(0, 1.02, -5.4, 0.09, 0.6, 0.4, navy, { bottom: true });
    w.box(0, 2.18, -0.25, 0.86, 0.34, 1.7, navy, { taper: 0.74, bevel: 0.1 }); // Engine housing.
    w.tube([0, 2.4, 0.2], [0, 2.72, 0.2], 0.1, 0.07, metal, { sides: 8 });
    w.box(0.36, 2.16, 1.1, 0.12, 0.1, 0.12, '#d7281f');
    w.box(-0.36, 2.16, 1.1, 0.12, 0.1, 0.12, '#2357d8');
    // Searchlight: a yoke, a drum and the lens.
    w.box(0, 0.4, 2.05, 0.1, 0.24, 0.1, '#2b2e33');
    mirrored((side) => w.box(side * 0.24, 0.18, 2.06, 0.04, 0.3, 0.12, '#2b2e33'));
    w.tube([0, 0.38, 1.94], [0, 0.2, 2.24], 0.19, 0.22, '#2b2e33', { sides: 12 });
    w.tube([0, 0.2, 2.24], [0, 0.185, 2.265], 0.19, 0.17, '#fff3c4', { sides: 12 });
  })));
  root.add(pivot('main_rotor', 0, 2.68, 0.2, part(m, 'blades', (w) => {
    w.tube([0, -0.06, 0], [0, 0.12, 0], 0.17, 0.1, '#3b3e43', { sides: 9 });
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      const at = (r, side, y) => [Math.sin(a) * r + Math.cos(a) * side, y, Math.cos(a) * r - Math.sin(a) * side];
      const blade = [[0.2, 0.07, 0.02], [0.8, 0.13, 0.03], [4.5, 0.12, -0.02], [4.75, 0.06, -0.03]].map(([r, half, y]) => [at(r, -half, y), at(r, half, y + 0.02)]);
      for (const from of [-9, 9]) w.sheet(blade, (i) => (i === 2 ? '#e6ab2c' : '#23262b'), [0, from, 0]);
    }
  })));
  root.add(pivot('tail_rotor', 0.16, 2.2, -5.55, part(m, 'tail_blades', (w) => {
    w.tube([-0.05, 0, 0], [0.08, 0, 0], 0.07, 0.05, '#3b3e43', { sides: 7 });
    for (const a of [0, Math.PI / 2]) w.box(0, Math.cos(a) * -0.8, Math.sin(a) * -0.8, 0.03, a ? 0.12 : 1.6, a ? 1.6 : 0.12, '#23262b', { bevel: 0.01, bottom: true });
  })));
  return root;
};

// A twin-engine island hopper, nose toward +Z.
CARS.plane = (m) => part(m, 'plane', glossy((w) => {
  const [white, orange] = ['#eef1f2', '#e0662c'];
  const sections = [[5.7, 0.12, 0.7, 0.86], [5.3, 0.5, 0.36, 1.2], [4.4, 0.8, 0.12, 1.7], [3, 0.88, 0, 1.92], [-1.6, 0.88, 0, 1.92], [-3.4, 0.5, 0.6, 1.86], [-4.9, 0.12, 1.28, 1.7]];
  const sides = 14;
  const rows = sections.map(([z, half, low, high]) => Array.from({ length: sides + 1 }, (_, k) => {
    const a = (k / sides) * Math.PI * 2;
    return [Math.sin(a) * half, (low + high) / 2 - Math.cos(a) * ((high - low) / 2), z];
  }));
  w.sheet(rows, (i, k) => (i === 2 && k >= 5 && k <= 8 ? GLASS : k === 4 || k === 9 ? orange : white), [0, 1, 0]);
  mirrored((side) => {
    for (let k = 0; k < 5; k++) w.box(side * 0.86, 1.12, 2.1 - k * 0.8, 0.04, 0.32, 0.34, GLASS, { bevel: 0.05 });
    w.box(side * 3.7, 1.66, 0.8, 6.8, 0.16, 1.6, white, { taperZ: 0.9, bevel: 0.06, bottom: true });
    w.box(side * 6.9, 1.66, 0.8, 0.5, 0.17, 1.62, orange, { taperZ: 0.9, bevel: 0.06, bottom: true });
    w.tube([side * 2.8, 1.4, 0.2], [side * 2.8, 1.4, 2.3], 0.26, 0.42, orange, { sides: 10 });
    w.tube([side * 2.8, 1.4, 2.3], [side * 2.8, 1.4, 2.62], 0.42, 0.05, '#c9ccd0', { sides: 10 });
    w.box(side * 2.8, 0.5, 2.48, 0.12, 1.8, 0.05, '#24262a', { bottom: true });
    w.box(side * 1.35, 1.62, -4.3, 2.3, 0.12, 1.05, white, { bevel: 0.04, bottom: true });
    w.tube([side * 2.8, 0.36, 1.2], [side * 2.98, 0.36, 1.2], 0.3, 0.3, RUBBER, { sides: 11 });
    w.box(side * 2.8, 0.36, 1.2, 0.1, 0.9, 0.12, '#9aa1a8');
  });
  w.box(0, 1.5, -4.3, 0.16, 2.2, 1.4, orange, { taperZ: 0.62, slope: -0.5, bevel: 0.04 });
}));

export const VEHICLES = CARS;
