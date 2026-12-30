// Heading-up GPS minimap, plus the full map: pinch or scroll to zoom, drag to pan, tap to set a waypoint.
import { ZONE_COLORS } from '../world/ZoneMarkers.js';
import { iconShape } from './icons.js';

const ORIGIN = { x: -750, z: -780 };
const SIZE = { w: 1500, h: 1500 }; // One pixel per metre.
const RATE = 1 / 14;
const RANGE = 105; // Metres from the centre to the rim.
const GPS = '#c98bff';
const GOLD = '#ffc43d';
const LOCK_TAP = 14;
const STAR_TAP = 26; // Pixels around a mission star that count as tapping it.
const ARRIVED = 16;

const WATER = '#1d4258';
const AREA = { x: -640, z: -660, w: 1280, h: 1240 }; // The part the full map shows.
const ZOOM = [1, 4];
const SLOP = 10; // Pixels a finger may wander and still count as a tap.
const TAP_TIME = 500;
const ZONE_ICONS = { safehouse: 'house', garage: 'garage', guns: 'pistol', store: 'cart' };

function drawBase(world) {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE.w;
  canvas.height = SIZE.h;
  const g = canvas.getContext('2d');
  g.fillStyle = WATER;
  g.fillRect(0, 0, SIZE.w, SIZE.h);
  g.translate(-ORIGIN.x, -ORIGIN.z);
  paintWorld(g, world);
  return canvas;
}

// Land, river and roads in map units. Stays sharp at any scale.
function paintWorld(g, world) {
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
    this.car = null; // Position of the character's own car, for a blip.
    this.closed = () => null; // (zone) => why it is locked, or null.
    this.note = overlay.querySelector('.map-note');
    this.story = null; // { start, goal, foes, friends }, set by MissionEngine. Each has x and z, or is null.
    this.zoom = 1;
    this.center = { x: AREA.x + AREA.w / 2, z: AREA.z + AREA.h / 2 };
    this.fingers = new Map();
    frame.addEventListener('click', () => this.toggle());
    overlay.querySelector('.close').addEventListener('click', () => this.close());
    for (const b of overlay.querySelectorAll('[data-zoom]')) b.addEventListener('click', () => this.zoomButton(b.dataset.zoom));
    this.bindGestures(this.full);
    window.addEventListener('resize', () => { if (this.open) this.drawFull(); });
  }

  toggle() {
    if (this.open) this.close();
    else {
      this.open = true;
      this.note.textContent = '';
      this.overlay.hidden = false;
      this.fingers.clear();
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
    for (const p of this.story?.foes ?? []) this.dot(g, p.x, p.z, 4.5, '#ff4a42');
    for (const p of this.story?.friends ?? []) this.dot(g, p.x, p.z, 4.5, '#5be08a');
    for (const w of scene.witnesses) this.dot(g, w.x, w.z, 5 + blink * 2, '#ff3b36');
    // Letters and pins stay upright, and pins stick to the rim.
    g.setTransform(1, 0, 0, 1, 0, 0);
    const project = (x, z) => {
      const dx = (x - scene.x) * scale;
      const dz = (z - scene.z) * scale;
      return [cx + dx * Math.cos(turn) - dz * Math.sin(turn), cy + dx * Math.sin(turn) + dz * Math.cos(turn)];
    };
    this.drawPlaces(g, (x, z) => project(x, z), px * 0.055);
    if (this.waypoint) {
      let [x, y] = project(this.waypoint.x, this.waypoint.z);
      [x, y] = this.toRim(x, y, px);
      this.badge(g, x, y, '', GPS, px * 0.05);
    }
    this.drawStory(g, (x, z) => this.toRim(...project(x, z), px), px * 0.075);
    this.arrow(g, cx, cy, scene.yaw - scene.heading, px * 0.075);
  }

  // Keeps far pins visible at the edge of the round map.
  toRim(x, y, px) {
    const d = Math.hypot(x - px / 2, y - px / 2);
    const k = Math.min(1, (px * 0.44) / (d || 1));
    return [px / 2 + (x - px / 2) * k, px / 2 + (y - px / 2) * k];
  }

  // A star for the next mission, a gold pin for the current objective.
  drawStory(g, project, r) {
    const { start, goal } = this.story ?? {};
    if (goal) this.badge(g, ...project(goal.x, goal.z), '', GOLD, r * 0.62);
    if (!start) return;
    const [x, y] = project(start.x, start.z);
    this.dot(g, x, y, r * 1.25, '#17181a');
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5;
      const k = r * (i % 2 ? 0.45 : 1.08);
      g.lineTo(x + Math.sin(a) * k, y - Math.cos(a) * k);
    }
    g.closePath();
    g.fillStyle = GOLD;
    g.fill();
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

  // Shops, garages, safehouses, hospitals, police and the parked car. project maps metres to pixels.
  drawPlaces(g, project, r) {
    const { zones } = this.world.data;
    for (const zone of zones) {
      const [x, y] = project(zone.x, zone.z);
      if (this.closed(zone)) { // Dimmed, with a padlock.
        g.globalAlpha = 0.55;
        this.badge(g, x, y, '', '#141c27', r * 0.85);
        this.icon(g, x, y, 'lock', r * 1.15, '#aab4c0');
        g.globalAlpha = 1;
        continue;
      }
      this.badge(g, x, y, '', '#141c27', r * 1.05);
      this.icon(g, x, y, ZONE_ICONS[zone.kind], r * 1.45, ZONE_COLORS[zone.kind]);
    }
    for (const l of this.world.landmarks) {
      if (l.type === 'hospital') this.badge(g, ...project(l.x, l.z), 'H', '#e5534b', r);
      else if (l.type === 'police_station') this.badge(g, ...project(l.x, l.z), 'P', '#3f7fd6', r);
    }
    if (this.car) {
      const [x, y] = project(this.car.x, this.car.z);
      this.badge(g, x, y, '', '#f2b90f', r);
      this.icon(g, x, y, 'garage', r * 1.4, '#17181a');
    }
  }

  icon(g, x, y, name, size, color) {
    const { path, w, h } = iconShape(name);
    const k = size / Math.max(w, h);
    g.save();
    g.translate(x - (w * k) / 2, y - (h * k) / 2);
    g.scale(k, k);
    g.fillStyle = color;
    g.fill(path);
    g.restore();
  }

  // --- Full map --------------------------------------------------------------

  // CSS pixels per metre at the current zoom.
  get scale() {
    return Math.min(this.full.clientWidth / AREA.w, this.full.clientHeight / AREA.h) * this.zoom;
  }

  // Keeps the island filling the screen, or centred when it is smaller than the screen.
  clampView() {
    const { full, center, scale } = this;
    const limit = (value, start, length, half) => (half * 2 >= length ? start + length / 2 : Math.max(start + half, Math.min(start + length - half, value)));
    center.x = limit(center.x, AREA.x, AREA.w, full.clientWidth / 2 / scale);
    center.z = limit(center.z, AREA.z, AREA.h, full.clientHeight / 2 / scale);
  }

  // Map position under a point on the screen.
  toMap(px, py) {
    const box = this.full.getBoundingClientRect();
    return {
      x: this.center.x + (px - box.left - box.width / 2) / this.scale,
      z: this.center.z + (py - box.top - box.height / 2) / this.scale,
    };
  }

  // Zooms so that whatever is under (px, py) stays there.
  zoomAt(zoom, px, py) {
    const before = this.toMap(px, py);
    this.zoom = Math.max(ZOOM[0], Math.min(ZOOM[1], zoom));
    const after = this.toMap(px, py);
    this.center.x += before.x - after.x;
    this.center.z += before.z - after.z;
    this.moved();
  }

  pan(dx, dy) {
    this.center.x -= dx / this.scale;
    this.center.z -= dy / this.scale;
    this.moved();
  }

  zoomButton(kind) {
    const box = this.full.getBoundingClientRect();
    if (kind === 'reset') {
      this.zoom = 1;
      this.moved();
    } else this.zoomAt(this.zoom * (kind === 'in' ? 1.5 : 1 / 1.5), box.left + box.width / 2, box.top + box.height / 2);
  }

  // While moving, the ready-made picture is drawn. Once still, everything is redrawn sharp.
  moved() {
    this.clampView();
    clearTimeout(this.settle);
    this.settle = setTimeout(() => { if (this.open) this.drawFull(); }, 130);
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => {
      this.pending = false;
      if (this.open) this.drawFull(false);
    });
  }

  bindGestures(el) {
    const { fingers } = this;
    let start = null;
    let gesture = false; // True once this touch has become a pan or pinch.
    const spread = () => {
      const [a, b] = [...fingers.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 1) {
        start = { x: e.clientX, y: e.clientY, at: performance.now() };
        gesture = false;
      } else gesture = true;
    });
    el.addEventListener('pointermove', (e) => {
      const finger = fingers.get(e.pointerId);
      if (!finger) return;
      const dx = e.clientX - finger.x;
      const dy = e.clientY - finger.y;
      if (fingers.size === 1) {
        if (!gesture && Math.hypot(e.clientX - start.x, e.clientY - start.y) < SLOP) return;
        gesture = true;
        Object.assign(finger, { x: e.clientX, y: e.clientY });
        this.pan(dx, dy);
        return;
      }
      if (fingers.size > 2) return;
      const before = spread();
      Object.assign(finger, { x: e.clientX, y: e.clientY });
      const after = spread();
      this.pan(after.x - before.x, after.y - before.y);
      this.zoomAt(this.zoom * (after.d / before.d), after.x, after.y);
    });
    const end = (e) => {
      if (!fingers.delete(e.pointerId)) return;
      if (!fingers.size && !gesture && e.type === 'pointerup' && performance.now() - start.at < TAP_TIME) this.tap(e);
    };
    for (const type of ['pointerup', 'pointercancel']) el.addEventListener(type, end);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomAt(this.zoom * Math.exp(-e.deltaY * 0.0016), e.clientX, e.clientY);
    }, { passive: false });
  }

  drawFull(sharp = true) {
    const { full, base, center } = this;
    this.clampView();
    const dpr = Math.min(2, window.devicePixelRatio);
    const w = Math.round(full.clientWidth * dpr);
    const h = Math.round(full.clientHeight * dpr);
    if (full.width !== w || full.height !== h) Object.assign(full, { width: w, height: h });
    const scale = this.scale * dpr;
    const g = full.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = WATER;
    g.fillRect(0, 0, w, h);
    g.setTransform(scale, 0, 0, scale, w / 2 - center.x * scale, h / 2 - center.z * scale);
    if (sharp) paintWorld(g, this.world);
    else g.drawImage(base, ORIGIN.x, ORIGIN.z);
    this.drawRoute(g, Math.max(5, 9 / this.zoom));

    // Labels and icons keep their size on screen.
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const project = (x, z) => [((x - center.x) * scale + w / 2) / dpr, ((z - center.z) * scale + h / 2) / dpr];
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '700 12px system-ui, sans-serif';
    g.lineWidth = 3.5;
    g.lineJoin = 'round';
    for (const d of this.world.districts) {
      const [x, z] = d.polygon.reduce((a, p) => [a[0] + p[0] / d.polygon.length, a[1] + p[1] / d.polygon.length], [0, 0]);
      const at = project(x, z);
      g.strokeStyle = 'rgba(8,12,18,0.85)';
      g.strokeText(d.name.toUpperCase(), ...at);
      g.fillStyle = '#fff';
      g.fillText(d.name.toUpperCase(), ...at);
    }
    this.drawPlaces(g, project, 7 + this.zoom * 1.3);
    if (this.waypoint) this.badge(g, ...project(this.waypoint.x, this.waypoint.z), '', GPS, 8);
    this.drawStory(g, project, 11 + this.zoom);
    this.arrow(g, ...project(this.me.x, this.me.z), Math.PI - this.me.yaw, 11);
  }

  tap(e) {
    const { x, z } = this.toMap(e.clientX, e.clientY);
    const away = (q) => Math.hypot(q.x - x, q.z - z);
    const place = this.world.data.zones.reduce((a, b) => (away(b) < away(a) ? b : a));
    const locked = away(place) * this.scale < LOCK_TAP && this.closed(place) ? place : null;
    this.note.textContent = locked ? `${locked.name}: ${this.closed(locked)}` : '';
    if (locked && !(this.story?.start && Math.hypot(this.story.start.x - x, this.story.start.z - z) * this.scale < STAR_TAP)) return;
    const onPin = this.waypoint && Math.hypot(this.waypoint.x - x, this.waypoint.z - z) * this.scale < 24;
    // A tap on the star routes to the mission exactly.
    const start = this.story?.start;
    const onStar = start && Math.hypot(start.x - x, start.z - z) * this.scale < STAR_TAP;
    this.setWaypoint(onPin ? null : onStar ? { x: start.x, z: start.z } : { x, z });
    this.drawFull();
  }
}
