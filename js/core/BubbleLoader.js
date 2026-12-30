// Streams chunks around the player: tier 0 in the active bubble, tier 1 out to the
// far radius, nothing beyond. Normally one chunk is built per frame.
export class BubbleLoader {
  constructor(scene, builder, colliders, { active, far, hysteresis }, size) {
    Object.assign(this, { scene, builder, colliders, active, far, hysteresis, size });
    this.chunks = new Map(); // "ix,iz" -> { ix, iz, tier, built }
    this.queue = [];
    this.lastX = Infinity;
    this.lastZ = Infinity;
  }

  // Changes the draw distance. Takes effect on the next update.
  setFar(far) {
    this.far = far;
    this.lastX = Infinity;
  }

  distance(ix, iz, x, z) {
    const { size } = this;
    const dx = Math.max(ix * size - x, 0, x - (ix + 1) * size);
    const dz = Math.max(iz * size - z, 0, z - (iz + 1) * size);
    return Math.hypot(dx, dz);
  }

  // Hysteresis keeps chunks from flickering between tiers at a boundary.
  wantedTier(d, current) {
    const pad = (tier) => (current !== undefined && current <= tier ? this.hysteresis : 0);
    if (d < this.active + pad(0)) return 0;
    if (d < this.far + pad(1)) return 1;
    return 2;
  }

  // budget: most chunks to build this frame.
  update(x, z, budget = 1) {
    if (Math.hypot(x - this.lastX, z - this.lastZ) > 4) this.plan(x, z);
    for (let k = 0; k < budget && this.queue.length; k++) {
      const next = this.queue.shift();
      this.setTier(next.ix, next.iz, next.tier);
    }
  }

  plan(x, z) {
    this.lastX = x;
    this.lastZ = z;
    for (const [key, c] of this.chunks) {
      if (this.wantedTier(this.distance(c.ix, c.iz, x, z), c.tier) === 2) this.unload(key);
    }
    this.queue.length = 0;
    const reach = this.far + this.hysteresis;
    const { size } = this;
    for (let ix = Math.floor((x - reach) / size); ix <= Math.floor((x + reach) / size); ix++) {
      for (let iz = Math.floor((z - reach) / size); iz <= Math.floor((z + reach) / size); iz++) {
        const current = this.chunks.get(`${ix},${iz}`)?.tier;
        const d = this.distance(ix, iz, x, z);
        const tier = this.wantedTier(d, current);
        if (tier < 2 && tier !== current) this.queue.push({ ix, iz, tier, d });
      }
    }
    this.queue.sort((a, b) => a.d - b.d);
  }

  // Builds everything at once. Used at boot and after teleports.
  prime(x, z) {
    this.plan(x, z);
    for (const c of this.queue) this.setTier(c.ix, c.iz, c.tier);
    this.queue.length = 0;
  }

  setTier(ix, iz, tier) {
    const key = `${ix},${iz}`;
    this.unload(key);
    const built = this.builder.build(ix, iz, tier);
    if (built) {
      this.scene.add(built.group);
      if (built.colliders.length) this.colliders.add(key, built.colliders);
    }
    this.chunks.set(key, { ix, iz, tier, built });
  }

  unload(key) {
    const chunk = this.chunks.get(key);
    if (!chunk) return;
    if (chunk.built) {
      this.scene.remove(chunk.built.group);
      chunk.built.dispose();
      this.colliders.remove(key);
    }
    this.chunks.delete(key);
  }

  isActive(x, z) {
    const { size } = this;
    return this.chunks.get(`${Math.floor(x / size)},${Math.floor(z / size)}`)?.tier === 0;
  }
}
