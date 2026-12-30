// Places roadside furniture: trees, lights, signs, hydrants, bins, fences and roadworks.
// Offsets are measured from the road edge. Pedestrians keep to 1.5 m, so furniture stays clear of that.
const KERB = 0.65;
const CLEARANCE = 0.4; // Nothing breakable may stand closer than this to any road surface.

export function buildStreetProps(world) {
  const props = [];
  const taken = (x, z, r) => props.some((p) => Math.abs(p.x - x) < r && Math.abs(p.z - z) < r);

  // side: 1 is left of the road, -1 is right. facing: 'road' points local +X at the road.
  const add = (type, road, i, side, offset, { along = false, scale = 1, spacing = 2, flip = false } = {}) => {
    const s = road.samples[i];
    const off = (road.half + offset) * side;
    const x = s.x + s.nx * off;
    const z = s.z + s.nz * off;
    if (s.y > 0.1 || world.getTerrainHeightAt(x, z) < -0.3) return false;
    if (world.roads.edgeDistance(x, z) < Math.min(offset, 1) - 0.15) return false;
    if (world.nearSpawn(x, z, 5) || world.inReserve(x, z, 0) || taken(x, z, spacing)) return false;
    let yaw = Math.atan2(side * s.nz, -side * s.nx);
    if (along) yaw = Math.atan2(-s.nz, s.nx) + (flip ? Math.PI : 0);
    props.push({ type, x, z, y: world.getTerrainHeightAt(x, z), yaw, scale });
    return true;
  };

  for (const road of world.roads.roads) {
    if (road.flat || road.type === 'runway') continue;
    const n = road.samples.length - 1;
    // Stop signs first: they matter most. One at each end, on the right of arriving traffic.
    if (!road.closed && road.type !== 'highway') {
      for (const end of [1, -1]) {
        for (let k = 1; k < Math.min(5, n); k++) {
          if (add('stop_sign', road, end > 0 ? n - k : k, -end, KERB, { along: true, flip: end < 0 })) break;
        }
      }
    }
    for (let i = 1; i < n; i++) {
      const alternate = i % 12 < 6 ? 1 : -1;
      const district = world.getDistrictAt(road.samples[i].x, road.samples[i].z)?.id;
      if (road.trees === 'palm' && i % 3 === 1) {
        for (const side of [1, -1]) add('palm', road, i, side, 1, { scale: 0.9 + ((i * 7) % 10) / 40 });
      }
      if (road.trees === 'pole' && i % 5 === 1) add('pole', road, i, 1, 1.1, { along: true });
      if (road.sidewalk && i % 6 === 2) add('streetlight', road, i, alternate, KERB);
      if (road.type === 'highway' && i % 9 === 4) add('streetlight', road, i, alternate, KERB);
      if (road.sidewalk && i % 13 === 5) add('hydrant', road, i, -alternate, KERB);
      if ((road.sidewalk || district === 'driftwood') && i % 11 === 8) add('trash_can', road, i, alternate, KERB);
    }
    // Fence runs: lots on Driftwood streets, tracks in Riverbend, the beach side of Ocean Drive.
    for (let i = 3; i < n - 6; i += 9) {
      const { x, z } = road.samples[i];
      const district = world.getDistrictAt(x, z)?.id;
      const fenced = (district === 'driftwood' && road.type === 'street') || road.type === 'dirt' || road.name === 'Ocean Drive';
      if (!fenced) continue;
      const side = road.name === 'Ocean Drive' || i % 2 ? 1 : -1;
      for (let k = 0; k < 3; k++) add('fence', road, i + k, side, 2.35, { spacing: 1 });
    }
  }

  for (const [x, z] of world.data.roadworks) {
    const spot = world.roads.nearestSample(x, z);
    const place = (type, along, off) => {
      const o = -(spot.half + off);
      const px = spot.x - spot.nz * along + spot.nx * o;
      const pz = spot.z + spot.nx * along + spot.nz * o;
      if (!world.nearSpawn(px, pz, 4)) props.push({ type, x: px, z: pz, y: world.getTerrainHeightAt(px, pz), yaw: spot.yaw, scale: 1 });
    };
    place('barricade', -6, 2.1);
    place('barricade', 6, 2.1);
    for (let k = -4; k <= 4; k += 2) place('cone', k, 0.8);
  }

  // Fence panels are built along local X, so turn them to run with the road.
  for (const p of props) if (p.type === 'fence') p.yaw += Math.PI / 2;
  return props.filter((p) => p.type === 'palm' || isOffRoad(world, p));
}

// Checks the whole footprint, not just the centre, so long fences and barricades cannot poke into a lane.
function isOffRoad(world, { type, x, z, yaw }) {
  const [hw, hd] = world.propSpecs[type].half;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  for (const lx of [-hw, -hw / 2, 0, hw / 2, hw]) {
    for (const lz of [-hd, hd]) {
      if (world.roads.edgeDistance(x + lx * c + lz * s, z - lx * s + lz * c) < CLEARANCE) return false;
    }
  }
  return true;
}
