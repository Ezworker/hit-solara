// Life in the air around the camera: dust in the sun by the beach, sea mist, falling leaves, haze over the docks and
// smoke from chimneys. Rates and places are in data/particles.json.
import { U } from '../core/SharedUniforms.js';

export class Ambience {
  constructor({ world, particles, data }) {
    Object.assign(this, { world, particles, chimneys: data.chimneys });
    this.sources = Object.values(data.ambient).map((s) => ({ ...s, due: 0 }));
    this.stacks = [];
    this.look = 0;
    this.puff = 0;
  }

  update(dt, { position }, yaw) {
    if (this.particles.load > 0.5) return; // Action first.
    for (const s of this.sources) {
      if (s.day && U.uNight.value > 0.6) continue;
      s.due = Math.min(6, s.due + dt * s.rate);
      for (; s.due >= 1; s.due--) this.place(s, position, yaw);
    }
    this.smokeStacks(dt, position);
  }

  // One sprite somewhere in front of the camera, if that is the right sort of place.
  place(s, eye, yaw) {
    const { world, particles } = this;
    for (let n = 0; n < (s.shore ? 5 : 1); n++) {
      const a = yaw + (Math.random() - 0.5) * 2.4;
      const r = s.near + Math.random() * (s.far - s.near);
      const x = eye.x + Math.sin(a) * r;
      const z = eye.z + Math.cos(a) * r;
      const ground = world.getTerrainHeightAt(x, z);
      if (s.shore ? Math.abs(ground - world.waterLevel) > 0.5 : !s.districts.includes(world.getDistrictAt(x, z)?.id)) continue;
      const y = Math.max(ground, world.waterLevel) + s.low + Math.random() * (s.high - s.low);
      particles.emit(s.kind, 1, x, y, z);
      return;
    }
  }

  smokeStacks(dt, eye) {
    const { reach, rate } = this.chimneys;
    this.look -= dt;
    if (this.look <= 0) {
      this.look = 2;
      this.stacks.length = 0;
      const size = this.world.data.chunkSize;
      const [cx, cz] = [Math.floor(eye.x / size), Math.floor(eye.z / size)];
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          for (const v of this.world.getChunkData(cx + i, cz + j).vents) if (Math.hypot(v.x - eye.x, v.z - eye.z) < reach) this.stacks.push(v);
        }
      }
    }
    if (!this.stacks.length) return;
    this.puff += dt * rate * Math.min(4, this.stacks.length);
    for (; this.puff >= 1; this.puff--) {
      const v = this.stacks[Math.floor(Math.random() * this.stacks.length)];
      this.particles.emit('chimney', 1, v.x, v.y, v.z);
    }
  }
}
