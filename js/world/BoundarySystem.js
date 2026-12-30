// The hard edges of the playable world: north bridge, ocean perimeter, deep water, sky.
import { makeBox } from '../core/Collision.js';

export class BoundarySystem {
  constructor(scene, assets, world, colliders) {
    this.world = world;
    this.buildRoadblock(scene, assets, colliders);
  }

  // Concrete barriers and barricades right across the bridge, with one solid wall collider.
  buildRoadblock(scene, assets, colliders) {
    const { road: name, z: blockZ } = this.world.data.roadblock;
    const road = this.world.roads.roads.find((r) => r.name === name);
    const s = road.samples.reduce((a, b) => (Math.abs(b.z - blockZ) < Math.abs(a.z - blockZ) ? b : a));
    const yaw = Math.atan2(-s.nz, s.nx);
    const y = s.y + road.lift;
    const place = (model, along, across) => {
      const m = assets.getModel(model);
      m.position.set(s.x + Math.sin(yaw) * along + s.nx * across, y, s.z + Math.cos(yaw) * along + s.nz * across);
      m.rotation.y = yaw + Math.PI;
      scene.add(m);
    };
    for (let i = -2; i <= 2; i++) place('barrier', 0, i * 3.25);
    for (const i of [-1.5, 0, 1.5]) place('barricade', -2, i * 3.4);
    for (let i = -2; i <= 2; i++) place('barrier', 5, i * 3.25);
    colliders.add('roadblock', [makeBox(s.x, s.z, road.half + 0.5, 2.2, y - 2, y + 40, yaw)]);
  }

  // Applies to a player or a vehicle physics body. Returns a warning string or null.
  apply(body, dt) {
    return this.applyCeiling(body) ?? this.applyPerimeter(body, dt);
  }

  applyCeiling(body) {
    const { ceiling } = this.world.data;
    if (body.y < ceiling) return null;
    body.y = ceiling;
    body.vy = Math.min(body.vy, -8);
    return 'Airspace limit: descending';
  }

  applyPerimeter(body, dt) {
    const { minX, maxX, minZ, maxZ, warn } = this.world.data.perimeter;
    const outX = Math.max(minX - body.x, 0) - Math.max(body.x - maxX, 0);
    const outZ = Math.max(minZ - body.z, 0) - Math.max(body.z - maxZ, 0);
    if (!outX && !outZ) {
      const edge = Math.min(body.x - minX, maxX - body.x, body.z - minZ, maxZ - body.z);
      return edge < warn ? 'Leaving Solara Coast: turn back' : null;
    }
    // Past the line: the current pushes back and turns you toward the island.
    const push = Math.min(1, 3 * dt);
    if (outX) body.vx += (Math.sign(outX) * 9 - body.vx) * push;
    if (outZ) body.vz += (Math.sign(outZ) * 9 - body.vz) * push;
    const home = Math.atan2(-body.x, -body.z);
    body.yaw += Math.atan2(Math.sin(home - body.yaw), Math.cos(home - body.yaw)) * Math.min(1, 2 * dt);
    body.x = Math.max(minX - 40, Math.min(maxX + 40, body.x));
    body.z = Math.max(minZ - 40, Math.min(maxZ + 40, body.z));
    return 'Strong current: pushing you back to Solara Coast';
  }
}
