// Glowing floor rings and lettered signs for shops, garages, safehouses and stores.
import * as THREE from 'three';
import { litSign } from '../core/SharedUniforms.js';

export const ZONE_COLORS = { garage: '#ffb02e', guns: '#ff7a5c', safehouse: '#5be08a', store: '#49b8ff' };
const VISIBLE = 120;

export function ringGeometry() {
  const ring = new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2);
  return ring;
}

// Open cylinder that fades out toward the top.
export function glowGeometry() {
  const g = new THREE.CylinderGeometry(1, 1, 1, 32, 1, true).translate(0, 0.5, 0);
  const colors = [];
  const { position } = g.attributes;
  for (let i = 0; i < position.count; i++) {
    const v = position.getY(i) > 0.5 ? 0 : 1;
    colors.push(v, v, v);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

function signMesh({ text, x, y, z, yaw, w, h }) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.round((512 * h) / w);
  const g = canvas.getContext('2d');
  g.fillStyle = '#1b222b';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#ffe7b0';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = canvas.height * 0.72;
  g.font = `800 ${size}px system-ui, sans-serif`;
  const width = g.measureText(text).width;
  if (width > 480) size *= 480 / width;
  g.font = `800 ${size}px system-ui, sans-serif`;
  g.fillText(text, 256, canvas.height * 0.54);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), litSign(new THREE.MeshBasicMaterial({ map }), 0.85, 2));
  mesh.position.set(x, y, z);
  mesh.rotation.y = yaw;
  return mesh;
}

export class ZoneMarkers {
  constructor(scene, world) {
    this.closed = () => null; // (zone) => why it is locked. Locked places show no ring.
    const ring = ringGeometry();
    const glow = glowGeometry();
    const flat = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false };
    const materials = Object.fromEntries(Object.entries(ZONE_COLORS).map(([kind, hex]) => [kind, new THREE.Color(hex).multiplyScalar(1.6)]).map(([kind, color]) => [kind, {
      ring: new THREE.MeshBasicMaterial({ color, opacity: 0.95, ...flat }),
      glow: new THREE.MeshBasicMaterial({ color, opacity: 0.26, side: THREE.DoubleSide, vertexColors: true, ...flat }),
    }]));
    this.items = world.data.zones.map((zone) => {
      const group = new THREE.Group();
      group.position.set(zone.x, 0, zone.z);
      let halo = null;
      if (zone.r) {
        const m = materials[zone.kind];
        halo = new THREE.Group();
        halo.position.y = world.getGroundHeightAt(zone.x, zone.z) + 0.1;
        halo.add(new THREE.Mesh(ring, m.ring), new THREE.Mesh(glow, m.glow));
        halo.children[1].scale.y = 0.9;
        group.add(halo);
      }
      scene.add(group);
      let sign = null;
      if (zone.sign) {
        sign = signMesh(zone.sign);
        scene.add(sign);
      }
      return { zone, group, halo, sign };
    });
    for (const sign of world.data.storySigns) scene.add(signMesh(sign));
  }

  // busy: the zone the player is using, whose ring would only get in the way, or 'all' during cutscenes.
  render(x, z, time, busy) {
    const pulse = 1 + Math.sin(time * 3) * 0.04;
    for (const { zone, group, halo, sign } of this.items) {
      const near = Math.hypot(zone.x - x, zone.z - z) < VISIBLE;
      group.visible = near;
      if (sign) sign.visible = near;
      if (halo) halo.visible = busy !== 'all' && zone !== busy && !this.closed(zone);
      if (near && halo) halo.scale.set(zone.r * pulse, 1, zone.r * pulse);
    }
  }
}
