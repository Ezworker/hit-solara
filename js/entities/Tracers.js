// Short-lived bullet streaks, all in one line mesh.
import * as THREE from 'three';

const MAX = 48;
const LIFE = 0.07;

export class Tracers {
  constructor(scene) {
    this.items = Array.from({ length: MAX }, () => ({ age: LIFE, a: new THREE.Vector3(), b: new THREE.Vector3() }));
    this.next = 0;
    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(MAX * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.BufferAttribute(new Float32Array(MAX * 6), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.position);
    g.setAttribute('color', this.color);
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines);
  }

  add(ax, ay, az, bx, by, bz) {
    const t = this.items[this.next];
    this.next = (this.next + 1) % MAX;
    t.age = 0;
    t.a.set(ax, ay, az);
    t.b.set(bx, by, bz);
  }

  // The streak races along its path, so even a still frame shows direction.
  update(dt) {
    let live = false;
    this.items.forEach((t, i) => {
      const on = t.age < LIFE;
      live ||= on;
      const head = Math.min(1, (t.age + 0.03) / LIFE);
      const tail = Math.max(0, head - 0.75);
      const mix = (axis, k) => t.a[axis] + (t.b[axis] - t.a[axis]) * k;
      this.position.setXYZ(i * 2, mix('x', tail), mix('y', tail), mix('z', tail));
      this.position.setXYZ(i * 2 + 1, mix('x', head), mix('y', head), mix('z', head));
      const glow = on ? 1 - (t.age / LIFE) * 0.5 : 0;
      this.color.setXYZ(i * 2, glow * 0.25, glow * 0.15, 0);
      this.color.setXYZ(i * 2 + 1, glow, glow * 0.85, glow * 0.45);
      t.age += dt;
    });
    this.lines.visible = live;
    this.position.needsUpdate = true;
    this.color.needsUpdate = true;
  }
}
