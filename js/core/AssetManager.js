// The only source of entity and prop models. Uses ./assets/models/<name>.glb for names
// listed in ./data/models.json, and a cached procedural greybox for everything else.
import * as THREE from 'three';
import { mergeGeometry } from './mergeGeometry.js';
import { buildProcedural, MODEL_NAMES } from './ProceduralModels.js';
import { contactSpot, createMaterials, lampShapes } from './Surfaces.js';

export class AssetManager {
  constructor(vehicleSpecs) {
    this.specs = vehicleSpecs;
    this.templates = new Map();
    this.merged = new Map();
    // Shared by every chunk and model, so never dispose these on unload.
    this.materials = createMaterials();
    // Baked in beside props: the light of a street lamp, and the dark spot where something stands.
    const lamp = lampShapes();
    this.lampLight = [{ geometry: lamp.shaft, material: this.materials.shaft }, { geometry: lamp.pool, material: this.materials.pool }];
    this.contactSpot = { geometry: contactSpot(), material: this.materials.contact };
  }

  async load(available) {
    const names = available.filter((name) => {
      if (!MODEL_NAMES.includes(name)) console.error(`models.json lists an unknown model: ${name}`);
      return MODEL_NAMES.includes(name);
    });
    if (!names.length) return;
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    await Promise.all(names.map(async (name) => {
      try {
        const { scene } = await loader.loadAsync(`./assets/models/${name}.glb`);
        scene.traverse((o) => { if (o.isMesh) o.castShadow = true; });
        this.templates.set(name, scene);
      } catch (error) {
        console.error(`Could not load ${name}.glb, using the greybox instead.`, error);
      }
    }));
  }

  // options: { paint, damaged, far }. A .glb ignores them.
  template(name, options) {
    if (this.templates.has(name)) return this.templates.get(name);
    const key = options ? `${name}|${options.paint ?? ''}|${options.damaged ? 1 : 0}${options.far ? 'f' : ''}` : name;
    if (!this.templates.has(key)) this.templates.set(key, buildProcedural(name, this.materials, this.specs, options));
    return this.templates.get(key);
  }

  // A new instance that shares geometry and materials with the template.
  getModel(name, options) {
    return this.template(name, options).clone();
  }

  // The whole model as one mesh, for distant views. Null when it uses several materials.
  getMergedModel(name, options) {
    const root = this.template(name, { ...options, far: true });
    if (!this.merged.has(root)) {
      const parts = this.partsOf(root);
      const single = parts.every((p) => p.material === parts[0].material);
      this.merged.set(root, single ? { geometry: mergeGeometry(parts).geometry, material: parts[0].material } : null);
    }
    const merged = this.merged.get(root);
    return merged && new THREE.Mesh(merged.geometry, merged.material);
  }

  // Meshes for instancing or merging: [{ name, geometry, material, matrix }].
  getInstanceParts(name) {
    return this.partsOf(this.template(name));
  }

  partsOf(root) {
    root.updateMatrixWorld(true);
    const parts = [];
    root.traverse((o) => {
      if (o.isMesh && o.visible) parts.push({ name: o.name, geometry: o.geometry, material: o.material, matrix: o.matrixWorld });
    });
    return parts;
  }
}
