// Joins several placed geometries into one. Returns the vertex range of each source too.
import * as THREE from 'three';

const NAMES = ['position', 'normal', 'color', 'uv', 'finish', 'surface'];
const v = new THREE.Vector3();
const normalMatrix = new THREE.Matrix3();

// items: [{ geometry, matrix }]
export function mergeGeometry(items) {
  const names = NAMES.filter((n) => items.every(({ geometry }) => geometry.attributes[n]));
  const total = items.reduce((sum, { geometry }) => sum + geometry.attributes.position.count, 0);
  const first = (n) => items[0].geometry.attributes[n];
  const arrays = names.map((n) => new (first(n).array.constructor)(total * first(n).itemSize));
  const index = [];
  const ranges = [];
  let base = 0;
  for (const { geometry, matrix } of items) {
    const { count } = geometry.attributes.position;
    normalMatrix.getNormalMatrix(matrix);
    names.forEach((name, k) => {
      const a = geometry.attributes[name];
      if (name !== 'position' && name !== 'normal') {
        const to = arrays[k];
        if (!a.isInterleavedBufferAttribute && a.array.constructor === to.constructor) to.set(a.array, base * a.itemSize);
        else for (let i = 0; i < count * a.itemSize; i++) to[base * a.itemSize + i] = a.getComponent(Math.floor(i / a.itemSize), i % a.itemSize);
        return;
      }
      for (let i = 0; i < count; i++) {
        v.fromBufferAttribute(a, i);
        if (name === 'position') v.applyMatrix4(matrix);
        else v.applyMatrix3(normalMatrix).normalize();
        v.toArray(arrays[k], (base + i) * 3);
      }
    });
    if (geometry.index) for (let i = 0; i < geometry.index.count; i++) index.push(base + geometry.index.getX(i));
    else for (let i = 0; i < count; i++) index.push(base + i);
    ranges.push({ start: base, count });
    base += count;
  }
  const merged = new THREE.BufferGeometry();
  names.forEach((n, k) => merged.setAttribute(n, new THREE.BufferAttribute(arrays[k], first(n).itemSize, first(n).normalized)));
  merged.setIndex(index);
  merged.computeBoundingSphere();
  return { geometry: merged, ranges };
}
