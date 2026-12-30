// Four-tier vehicle damage: scrapes, loose parts, engine smoke, fire, and the explosion.
export class DamageSystem {
  // hooks: { explode(vehicle), impact(vehicle, damage), ram(x, z) when the player drives into police }
  constructor({ vehicles, particles, debris, config, hooks }) {
    Object.assign(this, { vehicles, particles, debris, config, hooks });
  }

  step(dt, view) {
    for (const v of this.vehicles.vehicles) {
      if (!v.active) continue;
      this.readHit(v, dt);
      const { x, z } = v.physics;
      const close = Math.hypot(x - view.x, z - view.z) < 110;
      if (v.tier >= 3 && close) this.smoke(v, dt);
      if (v.burn < 0) continue;
      v.burn -= dt;
      if (v.burn <= 0) this.explode(v);
    }
  }

  // Turns the hardest contact of the last step into damage. Head-on hits cost the most.
  readHit(v, dt) {
    const { hit } = v.physics;
    const { threshold, frontScale, sideScale, scrape, policeRam } = this.config;
    if (!hit.speed) return;
    const { speed, front, rear, x, z, from } = hit;
    hit.from = null;
    const grinding = hit.scrape > 9 && speed > 0.6;
    hit.speed = 0;
    hit.scrape = 0;
    const y = v.physics.y + 0.5;
    if (speed > threshold) {
      // Police rams shove hard but wear the player's car down slowly, so chases last.
      const ram = v.manned && (from?.spec.police || from?.driver?.gang) ? policeRam : 1;
      const amount = ram * (speed - threshold) * (front ? frontScale : rear ? frontScale * 0.8 : sideScale);
      this.particles.emit('spark', Math.min(26, 6 + speed), x, y, z, v.physics.vx * 0.3, 1, v.physics.vz * 0.3);
      this.hurt(v, amount, rear ? 'bumper_R' : 'bumper_F');
      this.hooks.impact(v, amount);
      if (v.manned && front && from?.spec.police) this.hooks.ram(x, z);
    } else if (grinding) {
      if (Math.random() < 0.5) this.particles.emit('spark', 2, x, y, z, v.physics.vx * 0.5, 0.5, v.physics.vz * 0.5);
      this.hurt(v, scrape * dt * (from?.spec.police || from?.driver?.gang ? policeRam : 1), 'bumper_F');
    }
  }

  hurt(v, amount, bumper = 'bumper_F') {
    if (v.wrecked) return;
    v.health = Math.max(0, v.health - amount * (v.spec.armor ?? 1) * v.toughness);
    const tier = 1 + this.config.tiers.filter((t) => v.health < t).length;
    if (tier <= v.tier) return;
    const p = v.physics;
    if (tier >= 3 && v.tier < 3 && !v.isBoat) {
      v.lost = bumper;
      const end = p.spec.halfLength * (bumper === 'bumper_F' ? 1 : -1);
      this.debris.spawn('bumper', p.x + p.box.s * end, p.y + 0.4, p.z + p.box.c * end, p.yaw, p.vx * 0.6 - p.box.s, 3.5, p.vz * 0.6 + p.box.c);
      p.pull = (Math.random() < 0.5 ? -1 : 1) * 0.12;
    }
    if (tier >= 3) p.power = 0.85;
    if (tier === 4) {
      p.power = 0.6;
      v.burn = this.config.burnTime;
    }
    v.tier = tier;
    v.view.setTier(tier, v.lost);
  }

  smoke(v, dt) {
    v.smoke -= dt;
    if (v.smoke > 0) return;
    const p = v.physics;
    const [ex, ey, ez] = p.spec.engine ?? [0, p.spec.height * 0.95, p.spec.halfLength * 0.55];
    const x = p.x + ex * p.box.c + ez * p.box.s;
    const z = p.z - ex * p.box.s + ez * p.box.c;
    const y = p.y + ey;
    const drift = 0.25; // Share of the car's speed that smoke keeps.
    if (v.wrecked) {
      v.smoke = 0.28;
      this.particles.emit('smoke', 1, x, y, z);
    } else if (v.burn >= 0) {
      v.smoke = 0.07;
      this.particles.emit('smoke', 1, x, y + 0.3, z, p.vx * drift, 0, p.vz * drift);
      // Smoke first, then flames that grow as the timer runs down.
      if (v.burn < this.config.burnTime - 0.8) this.particles.emit('fire', v.burn < 2 ? 3 : 2, x, y, z, p.vx * 0.7, 0, p.vz * 0.7, 1.4);
    } else {
      v.smoke = 0.13;
      this.particles.emit('steam', 1, x, y, z, p.vx * drift, 0, p.vz * drift);
    }
  }

  explode(v) {
    v.burn = -1;
    v.wrecked = true;
    v.health = 0;
    const p = v.physics;
    p.dead = true;
    p.asleep = false;
    p.vy = 7;
    p.pitchRate = (Math.random() - 0.5) * 3;
    p.rollRate = (Math.random() - 0.5) * 3;
    v.view.setCharred(true);
    this.hooks.explode(v);
  }

  // Core flash, a shock ring, a churning fireball, thrown wreckage and embers, then smoke that keeps rising (see
  // City.plumes). Smoke goes first so the fire draws over it.
  blastEffect(x, y, z, size = 1) {
    const { particles } = this;
    particles.emit('soot', 12 * size, x, y + 1.4, z, 0, 0, 0, size);
    particles.emit('dust', 10 * size, x, y + 0.2, z, 0, 0, 0, 3 * size);
    particles.emit('blast', 24 * size, x, y + 0.7, z, 0, 0, 0, size);
    particles.emit('blast', 8 * size, x, y + 0.9, z, 0, 3, 0, size * 0.7);
    particles.emit('chunk', 12 * size, x, y + 0.8, z);
    particles.emit('ember', 30 * size, x, y + 0.8, z);
    particles.emit('shock', 1, x, y + 1, z, 0, 0, 0, size);
    particles.emit('flash', 2, x, y + 1, z, 0, 0, 0, size);
  }

  // Throws and damages every vehicle around a point.
  pushVehicles(x, z, { radius, push, damage }, source, byPlayer) {
    for (const v of this.vehicles.vehicles) {
      if (v === source || !v.active) continue;
      const p = v.physics;
      const d = Math.hypot(p.x - x, p.z - z) || 1;
      if (d > radius + p.spec.halfLength) continue;
      const k = 1 - Math.min(1, d / radius) * 0.7;
      p.vx += ((p.x - x) / d) * push * k;
      p.vz += ((p.z - z) / d) * push * k;
      p.vy += 4 * k;
      p.yawRate += (Math.random() - 0.5) * 3 * k;
      p.asleep = false;
      if (v.driver) v.driver.onRails = false;
      v.byPlayer ||= byPlayer;
      this.hurt(v, damage * k);
    }
  }
}
