// Builds the meshes and colliders for one 100 m chunk at a given detail tier.
// Tier 0: full detail with colliders. Tier 1: merged silhouettes only.
import * as THREE from 'three';
import { GeometryWriter, rgb } from '../core/GeometryWriter.js';
import { makeBox } from '../core/Collision.js';
import { mergeGeometry } from '../core/mergeGeometry.js';
import { contactSkirts, MATTE, TERRAIN } from '../core/Surfaces.js';
import { dressBlock, dressPier } from './Facades.js';
import { RoadNetwork } from './RoadNetwork.js';

const RAIL_HEIGHT = 0.95;
const ROOF = '#8a8883';
const SOIL = [0.9, 0, 0]; // Finish of the ground. The middle number tells the shader about beaches.
const BEACH = [0.9, 1, 0];
const ROAD_SKIN = { dirt: 'gravel', pier: 'planks', dock: 'planks' };
const LANE = { highway: 4, avenue: 6, street: 4.5 }; // Lane widths, for tyre tracks.
const dummy = new THREE.Object3D();
const owner = { land: null, beach: false };
const matrix = new THREE.Matrix4();

export class ChunkBuilder {
  constructor(world, assets, propSpecs) {
    this.world = world;
    this.propSpecs = propSpecs;
    this.assets = assets;
    this.size = world.data.chunkSize;
    // Road segments grouped by the chunk that holds their midpoint.
    this.segments = new Map();
    for (const seg of world.roads.segments) {
      const key = `${Math.floor((seg.a.x + seg.b.x) / 2 / this.size)},${Math.floor((seg.a.z + seg.b.z) / 2 / this.size)}`;
      if (!this.segments.has(key)) this.segments.set(key, []);
      this.segments.get(key).push(seg);
    }
  }

  // Returns { group, colliders, dispose } or null for empty ocean.
  build(ix, iz, tier) {
    const data = this.world.getChunkData(ix, iz);
    const segments = this.segments.get(`${ix},${iz}`) ?? [];
    const full = tier === 0;
    const solids = new GeometryWriter();
    const ground = full ? new GeometryWriter() : solids; // Distant chunks are a single mesh.
    const colliders = [];

    this.addTerrain(ground, ix, iz, full ? 5 : 10);
    for (const seg of segments) this.addRoad(ground, solids, colliders, seg, full);
    for (const b of data.blocks) {
      if (!full && b.w * b.h < 12) continue;
      solids.box(b.x, b.y, b.z, b.w, b.h, b.d, b.color, {
        windows: b.windows, shop: b.shop, skin: full ? b.skin : null, bottom: full && b.y > 0, top: b.windows ? this.world.getLandAt(b.x, b.z).roof ?? ROOF : b.color,
      });
      if (b.dress) dressBlock(solids, b, full);
      if (!full) continue;
      if (b.solid) colliders.push(makeBox(b.x, b.z, b.w / 2, b.d / 2, b.y - 1, b.y + b.h));
      else if (b.w > 4 && b.d > 4 && b.h > 2.5) { // Upper storeys only matter to the camera.
        const box = makeBox(b.x, b.z, b.w / 2, b.d / 2, b.y, b.y + b.h);
        box.soft = true;
        colliders.push(box);
      }
    }
    if (!full) this.addTreeSilhouettes(solids, data.props);
    if (ground.empty && solids.empty) return null;

    const group = new THREE.Group();
    const owned = [];
    const { materials } = this.assets;
    const layers = [[solids, materials.solid, full]];
    if (full) layers.push([ground, materials.ground, false]);
    for (const [writer, material, casts] of layers) {
      if (writer.empty) continue;
      const mesh = new THREE.Mesh(writer.build(), material);
      mesh.castShadow = casts;
      mesh.receiveShadow = full;
      group.add(mesh);
      owned.push(mesh.geometry);
    }
    if (full) {
      this.addContacts(group, owned, data);
      this.addProps(group, owned, colliders, data.props);
    }
    group.traverse((o) => { o.matrixAutoUpdate = false; });
    return { group, colliders, dispose: () => owned.forEach((o) => o.dispose()) };
  }

  addTerrain(out, ix, iz, step) {
    const { world, size } = this;
    const n = size / step;
    const x0 = ix * size;
    const z0 = iz * size;
    const seabed = world.data.seabed + 0.01;
    const h = [];
    let any = false;
    for (let j = -1; j <= n + 1; j++) {
      for (let i = -1; i <= n + 1; i++) {
        const y = world.getTerrainHeightAt(x0 + i * step, z0 + j * step);
        h.push(y);
        any ||= y > seabed;
      }
    }
    if (!any) return;
    const at = (i, j) => h[(j + 1) * (n + 3) + i + 1];
    const base = out.position.length / 3;
    const near = step === 5;
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const x = x0 + i * step;
        const z = z0 + j * step;
        const nx = at(i - 1, j) - at(i + 1, j);
        const nz = at(i, j - 1) - at(i, j + 1);
        const l = Math.hypot(nx, 2 * step, nz);
        const speckle = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
        const shade = 0.95 + (speckle - Math.floor(speckle)) * 0.1;
        const { land, beach } = world.gridLandAt(x, z, owner);
        let color = world.groundColor(at(i, j), owner);
        if (near) { // The shader blends the ground types, and paints the shore over them by height.
          color = rgb(land.ground);
          out.base = beach ? BEACH : SOIL;
          out.skin = land.skin ??= [TERRAIN, ...land.blend.map((share) => share * 255)];
        }
        out.vertex(x, at(i, j), z, nx / l, (2 * step) / l, nz / l, color, shade);
      }
    }
    out.wear(null);
    out.base = MATTE;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        if (Math.max(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)) < seabed) continue;
        const k = base + j * (n + 1) + i;
        out.indices.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2);
      }
    }
  }

  // A flat strip along a segment, between two lateral offsets (+ is left). across: [value at from, value at to],
  // which the shader reads as lanes on a road, or metres from the kerb on a sidewalk.
  strip(out, seg, from, to, lift, color, t0 = 0, t1 = 1, across = [0, 0]) {
    const { a, b } = seg;
    // Sloping stretches get extra slices, so the surface looks as smooth as it drives.
    if (t1 - t0 > 0.4 && (Math.abs(a.slope) > 0.004 || Math.abs(b.slope) > 0.004)) {
      for (let k = 0; k < 3; k++) this.strip(out, seg, from, to, lift, color, t0 + ((t1 - t0) * k) / 3, t0 + ((t1 - t0) * (k + 1)) / 3, across);
      return;
    }
    const p = (t, off) => [
      a.x + (b.x - a.x) * t + (a.nx + (b.nx - a.nx) * t) * off,
      RoadNetwork.heightOn(seg, t) + lift,
      a.z + (b.z - a.z) * t + (a.nz + (b.nz - a.nz) * t) * off,
    ];
    out.quad(p(t0, to), p(t0, from), p(t1, from), p(t1, to), [0, 1, 0], color, [across[1], 0, across[0], 0]);
  }

  addRoad(ground, solids, colliders, seg, full) {
    const { road, a, b } = seg;
    const { world } = this;
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    const my = (a.y + b.y) / 2;
    if (full && road.sidewalk) this.addSidewalks(ground, seg, mx, mz);
    const lanes = LANE[road.type] ? road.half / LANE[road.type] : 0;
    if (full) ground.wear(ROAD_SKIN[road.type] ?? 'asphalt');
    this.strip(ground, seg, -road.half, road.half, road.lift, road.color, 0, 1, [-lanes, lanes]);
    ground.wear(null);
    if (full) {
      ground.wear('paint');
      this.addMarkings(ground, seg, mx, mz, my);
      ground.wear(null);
    }

    const terrain = world.getTerrainHeightAt(mx, mz);
    const clearance = my - terrain;
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const length = Math.hypot(b.x - a.x, b.z - a.z) + 0.4;
    const slope = (b.y - a.y) * (length / (length - 0.4));
    if (full && road.flat) dressPier(solids, seg, mx, my, mz, terrain, yaw, length);
    if (clearance > 0.7) {
      solids.box(mx, my - 0.6, mz, road.width, 0.45 + road.lift - (road.flat ? 0.02 : 0), length, road.flat ? '#6b5136' : '#8f9091', { yaw, slope, skin: full ? (road.flat ? 'planks' : 'concrete') : null, bottom: true });
      this.addPillar(solids, colliders, seg, mx, mz, my, terrain, yaw, full);
    }
    if (road.flat) return;

    const nx = Math.cos(yaw);
    const nz = -Math.sin(yaw);
    for (const side of [1, -1]) {
      const x = mx + nx * (road.half - 0.15) * side;
      const z = mz + nz * (road.half - 0.15) * side;
      const edge = world.getTerrainHeightAt(x, z);
      if (my - edge < 0.7 || this.meetsOtherRoad(road, x, z, my, yaw)) continue;
      // Low ramps over land get solid side walls. High spans and bridges only get a rail.
      const wall = edge > world.waterLevel && my - edge < 4.5;
      const base = wall ? edge - 0.3 : my - 0.6;
      const height = my + road.lift + RAIL_HEIGHT - base;
      solids.box(x, base, z, 0.35, height, length, '#a5a6a6', { yaw, slope, skin: full ? 'concrete' : null, bevel: full ? 0.05 : 0 });
      if (full) colliders.push(makeBox(x, z, 0.18, length / 2, base, base + height, yaw));
    }
  }

  meetsOtherRoad(road, x, z, y, yaw) {
    const accept = (other, h) => other !== road && Math.abs(h - y) < 1.5;
    return [-3, 0, 3].some((d) =>
      this.world.roads.edgeDistance(x + Math.sin(yaw) * d, z + Math.cos(yaw) * d, accept) < 0.3);
  }

  addPillar(solids, colliders, seg, x, z, y, terrain, yaw, full) {
    const i = seg.road.samples.indexOf(seg.a);
    if (i % 4 !== 0) return;
    const under = this.world.roads.edgeDistance(x, z, (other, h) => other !== seg.road && h < y - 2);
    if (under < 1.6) return;
    // None under low bridges: over land they look odd, over the river boats need the gap.
    if (y < 2.4 && !seg.road.flat) return;
    if (!seg.road.flat || !full) solids.box(x, terrain - 0.5, z, 2, y - terrain, 1.4, seg.road.flat ? '#6b5136' : '#83858a', { yaw, skin: full ? 'concrete' : null });
    if (full) colliders.push(makeBox(x, z, 1, 0.7, terrain, y - 0.6, yaw));
  }

  // Paving on both sides, with a pale kerb stone along the road.
  addSidewalks(ground, seg, mx, mz) {
    const { half } = seg.road;
    const [skin, color] = this.world.getLandAt(mx, mz).walk ?? ['sidewalk', '#bdb9b0'];
    for (const side of [1, -1]) {
      const [from, to] = side > 0 ? [half - 0.2, half + 1.6] : [-half - 1.6, -half + 0.2];
      ground.wear(skin);
      this.strip(ground, seg, from, to, 0.04, color, 0, 1, side > 0 ? [0.01, 1.8] : [1.8, 0.01]);
      ground.wear('concrete');
      this.strip(ground, seg, side > 0 ? half : -half - 0.18, side > 0 ? half + 0.18 : -half, 0.055, '#c9c6bf');
    }
    ground.wear(null);
  }

  // Zebra bars and a stop line where a street runs into a junction.
  addCrosswalk(ground, seg, mx, mz, my, lift) {
    const { road, a, b } = seg;
    const other = (r, h) => r !== road && !r.flat && r.type !== 'dirt' && Math.abs(h - my) < 1.5;
    const near = (p) => this.world.roads.edgeDistance(p.x, p.z, other);
    const [da, db] = [near(a), near(b)];
    if (Math.min(da, db) > 4.4) return;
    const ahead = db < da; // Which end the junction is at.
    const bars = Math.floor(road.width / 1.1);
    for (let k = 0; k < bars; k++) {
      const off = (k - (bars - 1) / 2) * 1.1;
      this.strip(ground, seg, off - 0.28, off + 0.28, lift, '#e4e4e0', ahead ? 0.42 : 0.18, ahead ? 0.82 : 0.58);
    }
    this.strip(ground, seg, ahead ? -road.half + 0.3 : 0.2, ahead ? -0.2 : road.half - 0.3, lift, '#e4e4e0', ahead ? 0.22 : 0.71, ahead ? 0.29 : 0.78);
  }

  addMarkings(ground, seg, mx, mz, my) {
    const { road } = seg;
    const lift = road.lift + 0.02;
    // No markings inside junctions.
    const other = (r, h) => r !== road && !r.flat && Math.abs(h - my) < 1.5;
    if (this.world.roads.edgeDistance(mx, mz, other) < 3) return;
    const line = (off, w, color, t0, t1) => this.strip(ground, seg, off - w / 2, off + w / 2, lift, color, t0, t1);
    if (road.type === 'highway') {
      line(-0.18, 0.14, '#e0b13c');
      line(0.18, 0.14, '#e0b13c');
      for (const s of [-1, 1]) {
        line(s * 4, 0.16, '#e4e4e0', 0.1, 0.55);
        line(s * (road.half - 0.8), 0.16, '#e4e4e0');
      }
    } else if (road.type === 'avenue' || road.type === 'street') {
      if (road.type === 'avenue') for (const off of [-0.14, 0.14]) line(off, 0.12, '#d9b04a');
      else line(0, 0.16, '#d9b04a', 0.15, 0.65);
      for (const s of [-1, 1]) line(s * (road.half - 0.35), 0.12, '#e4e4e0');
      if (road.sidewalk) this.addCrosswalk(ground, seg, mx, mz, my, lift + 0.004);
    } else if (road.type === 'runway') {
      line(0, 0.7, '#e4e4e0', 0.1, 0.7);
    }
  }

  // Soft dark patches where walls, trees and trunks meet the ground. They stand in for shadows on Low.
  addContacts(group, owned, { blocks, props }) {
    const { contactSpot, materials } = this.assets;
    const items = props.filter((p) => !this.propSpecs[p.type].breakable).map((p) => ({ geometry: contactSpot.geometry, matrix: this.contactMatrix(p) }));
    const walls = blocks.filter((b) => b.solid && b.y < 0.3 && Math.max(b.w, b.d) > 0.6);
    if (walls.length) items.push({ geometry: contactSkirts(walls), matrix: new THREE.Matrix4() });
    if (!items.length) return;
    const { geometry } = mergeGeometry(items);
    const mesh = new THREE.Mesh(geometry, materials.contact);
    mesh.renderOrder = -2;
    group.add(mesh);
    owned.push(geometry);
  }

  contactMatrix(p) {
    const { half, contact = 1 } = this.propSpecs[p.type];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.set((half[0] + 0.35) * contact * p.scale, 1, (half[1] + 0.35) * contact * p.scale);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  }

  addTreeSilhouettes(solids, props) {
    for (const p of props) {
      if (p.type === 'tree') solids.box(p.x, p.y + 1.6, p.z, 3.4 * p.scale, 4 * p.scale, 3.4 * p.scale, '#4f7038', { taper: 0.6 });
      else if (p.type === 'pine') {
        solids.box(p.x, p.y + 1.6 * p.scale, p.z, 3.4 * p.scale, 3.4 * p.scale, 3.4 * p.scale, '#2f4f2c', { taper: 0.5 });
        solids.box(p.x, p.y + 4.6 * p.scale, p.z, 2.4 * p.scale, 3.8 * p.scale, 2.4 * p.scale, '#365a31', { taper: 0.12 });
      }
      else if (p.type === 'palm') {
        solids.box(p.x, p.y, p.z, 0.35, 6.6 * p.scale, 0.35, '#8c7150');
        solids.box(p.x, p.y + 6.3 * p.scale, p.z, 4.6 * p.scale, 0.7, 4.6 * p.scale, '#47803f', { taper: 0.3 });
      }
    }
  }

  // Trees are instanced. Everything breakable is baked into one mesh per chunk.
  addProps(group, owned, colliders, props) {
    const byType = new Map();
    const breakables = [];
    for (const p of props) {
      const spec = this.propSpecs[p.type];
      const box = makeBox(p.x, p.z, ...spec.half, p.y - 0.5, p.y + spec.height * p.scale, p.yaw);
      colliders.push(box);
      if (spec.breakable) {
        breakables.push({ p, box, spec });
        continue;
      }
      if (spec.canopy) {
        const [r, y0, y1] = spec.canopy;
        const leaves = makeBox(p.x, p.z, r * p.scale, r * p.scale, p.y + y0, p.y + y1 * p.scale, p.yaw);
        leaves.soft = true;
        colliders.push(leaves);
      }
      if (!byType.has(p.type)) byType.set(p.type, []);
      byType.get(p.type).push(p);
    }
    for (const [type, list] of byType) {
      for (const part of this.assets.getInstanceParts(type)) {
        const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
        list.forEach((p, i) => mesh.setMatrixAt(i, this.propMatrix(p, part)));
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        group.add(mesh);
        owned.push(mesh); // Frees the instance buffer. Geometry stays shared.
      }
    }
    this.addBreakables(group, owned, breakables);
  }

  placeMatrix(p) {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  }

  propMatrix(p, part) {
    return matrix.multiplyMatrices(this.placeMatrix(p), part.matrix);
  }

  // Sets box.prop = { type, x, y, z, yaw, scale, slow, hide() } on every breakable collider.
  addBreakables(group, owned, list) {
    const byMaterial = new Map();
    for (const { p, box, spec } of list) {
      const ranges = [];
      box.prop = {
        ...p, slow: spec.slow, geyser: spec.geyser, splinters: spec.splinters,
        // Collapses this prop's vertices inside the shared mesh.
        hide() {
          for (const { mesh, start, count } of ranges) {
            const { position } = mesh.geometry.attributes;
            position.array.fill(0, start * 3, (start + count) * 3);
            position.addUpdateRange(start * 3, count * 3);
            position.needsUpdate = true;
          }
        },
      };
      for (const part of this.assets.getInstanceParts(p.type)) {
        if (!byMaterial.has(part.material)) byMaterial.set(part.material, []);
        byMaterial.get(part.material).push({ geometry: part.geometry, matrix: this.propMatrix(p, part).clone(), ranges });
      }
      // Its light and its dark spot go when it is knocked over.
      const { contactSpot, lampLight } = this.assets;
      const extras = [{ ...contactSpot, matrix: this.contactMatrix(p) }];
      if (spec.light) for (const part of lampLight) extras.push({ ...part, matrix: this.placeMatrix(p) });
      for (const { geometry, material, matrix: at } of extras) {
        if (!byMaterial.has(material)) byMaterial.set(material, []);
        byMaterial.get(material).push({ geometry, matrix: at, ranges });
      }
    }
    for (const [material, items] of byMaterial) {
      const { geometry, ranges } = mergeGeometry(items);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = !material.transparent;
      mesh.receiveShadow = mesh.castShadow;
      if (material.transparent) mesh.renderOrder = -1;
      group.add(mesh);
      owned.push(geometry);
      ranges.forEach((range, i) => items[i].ranges.push({ mesh, ...range }));
    }
  }
}
