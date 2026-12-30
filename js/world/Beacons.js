// The gold rings and light columns that mark story missions and objectives in the world.
import * as THREE from 'three';
import { glowGeometry, ringGeometry } from './ZoneMarkers.js';

const GOLD = '#ffc43d';
const VISIBLE = 380;

export class Beacons {
  constructor(scene, world) {
    this.world = world;
    const bright = new THREE.Color(GOLD).multiplyScalar(2); // Bright enough to bloom.
    const flat = { color: bright, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false };
    const ring = ringGeometry();
    const glow = glowGeometry();
    const materials = [
      new THREE.MeshBasicMaterial({ opacity: 0.95, ...flat }),
      new THREE.MeshBasicMaterial({ opacity: 0.34, side: THREE.DoubleSide, vertexColors: true, ...flat }),
      new THREE.MeshBasicMaterial({ opacity: 0.2, side: THREE.DoubleSide, vertexColors: true, ...flat }),
    ];
    this.items = {};
    for (const name of ['start', 'goal']) {
      const group = new THREE.Group();
      group.add(new THREE.Mesh(ring, materials[0]), new THREE.Mesh(glow, materials[1]), new THREE.Mesh(glow, materials[2]));
      group.visible = false;
      group.traverse((o) => { o.frustumCulled = false; });
      scene.add(group);
      this.items[name] = { group, at: null };
    }
  }

  // at: { x, z, r, y } or null to hide.
  set(name, at) {
    this.items[name].at = at;
  }

  render(x, z, time, shown) {
    const pulse = 1 + Math.sin(time * 3) * 0.05;
    for (const { group, at } of Object.values(this.items)) {
      group.visible = shown && Boolean(at) && Math.hypot(at.x - x, at.z - z) < VISIBLE;
      if (!group.visible) continue;
      const r = Math.min(at.r ?? 2, 5) * pulse;
      group.position.set(at.x, (at.y ?? this.world.getGroundHeightAt(at.x, at.z)) + 0.12, at.z);
      group.children[0].scale.set(r, 1, r);
      group.children[1].scale.set(r, 1.6, r);
      group.children[2].scale.set(0.5, 26, 0.5); // Seen over rooftops.
    }
  }
}
