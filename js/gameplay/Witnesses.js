// Civilians who saw something, and their four-second call to the police.
import * as THREE from 'three';

const ICONS = 4;

function phoneTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#e0302a';
  g.beginPath();
  g.arc(32, 32, 30, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = 9;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(44, 20, 25, Math.PI * 0.62, Math.PI * 0.98);
  g.stroke();
  g.lineWidth = 13;
  g.beginPath();
  g.moveTo(19, 21);
  g.lineTo(22, 25);
  g.moveTo(37, 43);
  g.lineTo(42, 46);
  g.stroke();
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class Witnesses {
  // onReport(points, x, z) runs when a call gets through.
  constructor({ scene, people, colliders, config, onReport }) {
    Object.assign(this, { people, colliders, config, onReport });
    this.calls = [];
    this.slowness = 1; // Longer calls against a character who keeps a low profile.
    const material = new THREE.SpriteMaterial({ map: phoneTexture(), depthTest: false, fog: false });
    this.icons = Array.from({ length: ICONS }, () => {
      const s = new THREE.Sprite(material);
      s.visible = false;
      s.renderOrder = 6;
      scene.add(s);
      return s;
    });
  }

  // Finds someone who saw the crime. An ongoing call simply gets more to tell.
  see(points, x, z) {
    if (this.calls.length) {
      const [call] = this.calls;
      Object.assign(call, { points: call.points + points, x, z });
      return;
    }
    let best = null;
    let bestD = this.config.range;
    for (const o of this.people.people) {
      if (o.role !== 'civ' || o.angry || o.dead || o.state === 'down') continue;
      const d = Math.hypot(o.x - x, o.z - z);
      if (d > bestD || d < 1) continue;
      if (this.colliders.raycast(o.x, o.y + 1.6, o.z, x - o.x, -0.4, z - o.z) < 0.97) continue;
      bestD = d;
      best = o;
    }
    if (best) this.calls.push({ person: best, points, x, z, left: this.config.callTime * this.slowness, delay: 1 + Math.random() });
  }

  // player: { x, z }, threat: a drawn weapon or a moving car near the caller ends the call.
  step(dt, player, threatening) {
    for (let i = this.calls.length - 1; i >= 0; i--) {
      const call = this.calls[i];
      const o = call.person;
      const d = Math.hypot(o.x - player.x, o.z - player.z);
      const { escape, scareRange } = this.config;
      const silenced = o.dead || o.gone || o.state === 'down' || d > escape || (d < scareRange && threatening);
      if (silenced) {
        o.call = null;
        this.calls.splice(i, 1);
        if (!o.dead && !o.gone && d < scareRange) this.people.flee(o, player.x, player.z, 7);
        continue;
      }
      if (call.delay > 0) { // Gets a little distance first.
        call.delay -= dt;
        continue;
      }
      if (!o.call) {
        // Scared off mid-call by a new shot nearby, or just starting.
        if (call.started) {
          this.calls.splice(i, 1);
          continue;
        }
        call.started = true;
        o.call = call;
        o.state = 'call';
      }
      call.left -= dt;
      if (call.left > 0) continue;
      o.call = null;
      this.calls.splice(i, 1);
      this.onReport(call.points, call.x, call.z);
    }
  }

  clear() {
    for (const { person } of this.calls) person.call = null;
    this.calls.length = 0;
  }

  render(time) {
    this.icons.forEach((icon, i) => {
      const call = this.calls[i];
      icon.visible = Boolean(call?.started);
      if (!icon.visible) return;
      const { x, y, z } = call.person;
      icon.position.set(x, y + 2.35 + Math.sin(time * 6) * 0.06, z);
      icon.scale.setScalar(0.62 + Math.sin(time * 12) * 0.05);
    });
  }
}
