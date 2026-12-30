// Joins several placed geometries into one. Returns the vertex range of each source too.
import * as THREE from 'three';

const NAMES = ['position', 'normal', 'color', 'uv', 'finish'];
const v = new THREE.Vector3();
const normalMatrix = new THREE.Matrix3();

// items: [{ geometry, matrix }]
export function mergeGeometry(items) {
  const names = NAMES.filter((n) => items.every(({ geometry }) => geometry.attributes[n]));
  const total = items.reduce((sum, { geometry }) => sum + geometry.attributes.position.count, 0);
  const arrays = names.map((n) => new Float32Array(total * items[0].geometry.attributes[n].itemSize));
  const index = [];
  const ranges = [];
  let base = 0;
  for (const { geometry, matrix } of items) {
    const { count } = geometry.attributes.position;
    normalMatrix.getNormalMatrix(matrix);
    names.forEach((name, k) => {
      const a = geometry.attributes[name];
      for (let i = 0; i < count; i++) {
        if (name === 'position' || name === 'normal') {
          v.fromBufferAttribute(a, i);
          if (name === 'position') v.applyMatrix4(matrix);
          else v.applyMatrix3(normalMatrix).normalize();
          v.toArray(arrays[k], (base + i) * 3);
        } else {
          for (let c = 0; c < a.itemSize; c++) arrays[k][(base + i) * a.itemSize + c] = a.getComponent(i, c);
        }
      }
    });
    if (geometry.index) for (let i = 0; i < geometry.index.count; i++) index.push(base + geometry.index.getX(i));
    else for (let i = 0; i < count; i++) index.push(base + i);
    ranges.push({ start: base, count });
    base += count;
  }
  const merged = new THREE.BufferGeometry();
  names.forEach((n, k) => merged.setAttribute(n, new THREE.BufferAttribute(arrays[k], items[0].geometry.attributes[n].itemSize)));
  merged.setIndex(index);
  merged.computeBoundingSphere();
  return { geometry: merged, ranges };
}
