// Heading-up GPS minimap, plus the full map where a tap drops a waypoint.
const ORIGIN = { x: -750, z: -780 };
const SIZE = { w: 1500, h: 1500 }; // One pixel per metre.
const RATE = 1 / 14;
const RANGE = 105; // Metres from the centre to the rim.
const GPS = '#c98bff';
const ARRIVED = 16;

const WATER = '#1d4258';

function drawBase(world) {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE.w;
  canvas.height = SIZE.h;
  const g = canvas.getContext('2d');
  g.fillStyle = WATER;
  g.fillRect(0, 0, SIZE.w, SIZE.h);
  g.translate(-ORIGIN.x, -ORIGIN.z);
  const line = (points, close) => {
    g.beginPath();
    points.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
    if (close) g.closePath();
  };
  const shades = { driftwood: '#6b5c3e', coral: '#3d6664', bayview: '#46506a', port: '#6a4a3c', riverbend: '#46573a' };
  for (const d of world.districts) {
    line(d.polygon, true);
    g.fillStyle = shades[d.id];
    g.fill();
  }
  line(world.data.mainland.polygon, true);
  g.fillStyle = '#3c4a34';
  g.fill();
  g.lineCap = g.lineJoin = 'round';
  line(world.data.river.line);
  g.strokeStyle = WATER;
  g.lineWidth = world.data.river.halfWidth * 2;
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.13)';
  for (const l of world.landmarks) g.fillRect(l.x - l.reserve[0] * 0.7, l.z - l.reserve[1] * 0.6, l.reserve[0] * 1.4, l.reserve[1] * 1.2);
  const styles = { highway: '#e0c07a', avenue: '#c9d0d8', street: '#aab2bb', dirt: '#a08a62', runway: '#7c838b', pier: '#8d7350', dock: '#8d7350' };
  for (const outline of [true, false]) {
    for (const road of [...world.roads.roads].reverse()) {
      line(road.samples.map((s) => [s.x, s.z]), road.closed);
      g.strokeStyle = outline ? 'rgba(10,16,24,0.6)' : styles[road.type];
      g.lineWidth = road.width * 0.8 + (outline ? 4 : 0);
      g.stroke();
    }
  }
  return canvas;
}

export class Minimap {
  // routes: RouteFinder. onToggle(open) runs when the full map opens or closes.
  constructor({ world, routes, frame, canvas, overlay, onToggle }) {
    Object.assign(this, { world, routes, frame, canvas, overlay, onToggle });
    this.base = drawBase(world);
    this.g = canvas.getContext('2d');
    this.full = overlay.querySelector('canvas');
    this.waypoint = null;
    this.route = [];
    this.timer = 0;
    this.replan = 0;
    this.open = false;
    this.me = { x: 0, z: 0, yaw: 0 };
    frame.addEventListener('click', () => this.toggle());
    overlay.querySelector('button').addEventListener('click', () => this.close());
    this.full.addEventListener('pointerdown', (e) => this.tap(e));
    window.addEventListener('resize', () => { if (this.open) this.drawFull(); });
  }

  toggle() {
    if (this.open) this.close();
    else {
      this.open = true;
      this.overlay.hidden = false;
      this.drawFull();
      this.onToggle(true);
    }
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.overlay.hidden = true;
    this.onToggle(false);
  }

  setWaypoint(point) {
    this.waypoint = point;
    this.route = [];
    this.replan = 0;
    this.plan();
  }

  plan() {
    const { waypoint: w, me } = this;
    this.route = w ? this.routes.route(me.x, me.z, w.x, w.z) ?? [] : [];
  }

  // scene: { x, z, yaw (view), heading (body), police: [{ x, z, yaw, air }], witnesses: [{ x, z }], state }.
  update(dt, scene) {
    Object.assign(this.me, { x: scene.x, z: scene.z, yaw: scene.heading });
    this.frame.dataset.state = scene.state;
    if (this.waypoint) {
      if (Math.hypot(this.waypoint.x - scene.x, this.waypoint.z - scene.z) < ARRIVED) this.setWaypoint(null);
      this.replan -= dt;
      if (this.replan <= 0) {
        this.replan = 0.8;
        this.plan();
      }
    }
    this.timer -= dt;
    if (this.timer > 0 || this.open) return;
    this.timer = RATE;
    this.draw(scene);
  }

  draw(scene) {
    const { g, canvas } = this;
    const px = Math.round(canvas.clientWidth * Math.min(2, window.devicePixelRatio));
    if (canvas.width !== px) canvas.width = canvas.height = px;
    const scale = px / 2 / RANGE;
    const cx = px / 2;
    const cy = px * 0.6; // More room ahead than behind.
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = WATER;
    g.fillRect(0, 0, px, px);
    const turn = scene.yaw + Math.PI;
    const toWorld = () => {
      g.setTransform(1, 0, 0, 1, cx, cy);
      g.rotate(turn);
      g.scale(scale, scale);
      g.translate(-scene.x, -scene.z);
    };
    toWorld();
    const r = RANGE * 1.7;
    const sx = Math.max(0, scene.x - r - ORIGIN.x);
    const sz = Math.max(0, scene.z - r - ORIGIN.z);
    const sw = Math.min(SIZE.w - sx, r * 2);
    const sh = Math.min(SIZE.h - sz, r * 2);
    if (sw > 0 && sh > 0) g.drawImage(this.base, sx, sz, sw, sh, sx + ORIGIN.x, sz + ORIGIN.z, sw, sh);
    this.drawRoute(g, 5);

    const blink = Math.floor(performance.now() / 180) % 2;
    for (const p of scene.police) {
      if (scene.state === 'search') this.drawCone(g, p);
      this.dot(g, p.x, p.z, p.air ? 6.5 : 5, scene.state === 'clear' ? '#5b9dff' : blink ? '#ff4a42' : '#4a8cff');
    }
    for (const w of scene.witnesses) this.dot(g, w.x, w.z, 5 + blink * 2, '#ff3b36');
    // Letters and pins stay upright, and pins stick to the rim.
    g.setTransform(1, 0, 0, 1, 0, 0);
    const project = (x, z) => {
      const dx = (x - scene.x) * scale;
      const dz = (z - scene.z) * scale;
      return [cx + dx * Math.cos(turn) - dz * Math.sin(turn), cy + dx * Math.sin(turn) + dz * Math.cos(turn)];
    };
    for (const [list, letter, color] of [[this.world.data.respawns.hospital, 'H', '#e5534b'], [this.world.data.respawns.police, 'P', '#3f7fd6']]) {
      for (const [x, z] of list) this.badge(g, ...project(x, z), letter, color, px * 0.055);
    }
    if (this.waypoint) {
      let [x, y] = project(this.waypoint.x, this.waypoint.z);
      const d = Math.hypot(x - px / 2, y - px / 2);
      const rim = px * 0.44;
      if (d > rim) {
        x = px / 2 + ((x - px / 2) / d) * rim;
        y = px / 2 + ((y - px / 2) / d) * rim;
      }
      this.badge(g, x, y, '', GPS, px * 0.05);
    }
    this.arrow(g, cx, cy, scene.yaw - scene.heading, px * 0.075);
  }

  drawRoute(g, width) {
    if (!this.route.length) return;
    g.beginPath();
    g.moveTo(this.me.x, this.me.z);
    for (const p of this.route) g.lineTo(p.x, p.z);
    g.strokeStyle = GPS;
    g.lineWidth = width;
    g.lineJoin = g.lineCap = 'round';
    g.stroke();
  }

  // What a searching officer can see. In map space, forward is (sin yaw, cos yaw).
  drawCone(g, { x, z, yaw, air }) {
    if (air) {
      this.dot(g, x, z, 24, 'rgba(120,170,255,0.25)');
      return;
    }
    const middle = Math.PI / 2 - yaw;
    g.beginPath();
    g.moveTo(x, z);
    g.arc(x, z, 42, middle - 0.55, middle + 0.55);
    g.closePath();
    g.fillStyle = Math.floor(performance.now() / 400) % 2 ? 'rgba(90,150,255,0.38)' : 'rgba(255,90,80,0.34)';
    g.fill();
  }

  dot(g, x, y, r, color) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
  }

  badge(g, x, y, letter, color, r) {
    this.dot(g, x, y, r + 1.5, 'rgba(10,16,24,0.7)');
    this.dot(g, x, y, r, color);
    if (!letter) return;
    g.fillStyle = '#fff';
    g.font = `700 ${r * 1.4}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(letter, x, y + r * 0.08);
  }

  // angle: clockwise from straight up.
  arrow(g, x, y, angle, r) {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.beginPath();
    g.moveTo(0, -r);
    g.lineTo(r * 0.72, r * 0.8);
    g.lineTo(0, r * 0.4);
    g.lineTo(-r * 0.72, r * 0.8);
    g.closePath();
    g.fillStyle = '#fff';
    g.strokeStyle = '#0b1018';
    g.lineWidth = r * 0.22;
    g.stroke();
    g.fill();
    g.restore();
  }

  // --- Full map --------------------------------------------------------------

  drawFull() {
    const { full, base } = this;
    const dpr = Math.min(2, window.devicePixelRatio);
    const w = full.clientWidth * dpr;
    const h = full.clientHeight * dpr;
    full.width = w;
    full.height = h;
    // The island, without the empty rim of the base picture.
    const area = { x: -640, z: -660, w: 1280, h: 1240 };
    const scale = Math.min(w / area.w, h / area.h);
    this.view = { scale: scale / dpr, left: (w - area.w * scale) / 2 / dpr, top: (h - area.h * scale) / 2 / dpr, area };
    const g = full.getContext('2d');
    g.fillStyle = WATER;
    g.fillRect(0, 0, w, h);
    const sheet = () => g.setTransform(scale, 0, 0, scale, (w - area.w * scale) / 2 - area.x * scale, (h - area.h * scale) / 2 - area.z * scale);
    sheet();
    g.drawImage(base, ORIGIN.x, ORIGIN.z);
    this.drawRoute(g, 9);
    const u = dpr / scale; // One CSS pixel in map units.
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 ${12 * u}px system-ui, sans-serif`;
    g.lineWidth = 3.5 * u;
    g.strokeStyle = 'rgba(8,12,18,0.85)';
    g.fillStyle = '#fff';
    for (const d of this.world.districts) {
      const [x, z] = d.polygon.reduce((a, p) => [a[0] + p[0] / d.polygon.length, a[1] + p[1] / d.polygon.length], [0, 0]);
      g.strokeText(d.name.toUpperCase(), x, z);
      g.fillText(d.name.toUpperCase(), x, z);
    }
    const { hospital, police } = this.world.data.respawns;
    for (const [x, z] of hospital) this.badge(g, x, z, 'H', '#e5534b', 8 * u);
    for (const [x, z] of police) this.badge(g, x, z, 'P', '#3f7fd6', 8 * u);
    if (this.waypoint) this.badge(g, this.waypoint.x, this.waypoint.z, '', GPS, 8 * u);
    this.arrow(g, this.me.x, this.me.z, Math.PI - this.me.yaw, 11 * u);
  }

  tap(e) {
    const box = this.full.getBoundingClientRect();
    const { scale, left, top, area } = this.view;
    const x = (e.clientX - box.left - left) / scale + area.x;
    const z = (e.clientY - box.top - top) / scale + area.z;
    const onPin = this.waypoint && Math.hypot(this.waypoint.x - x, this.waypoint.z - z) * scale < 24;
    this.setWaypoint(onPin ? null : { x, z });
    this.drawFull();
  }
}
