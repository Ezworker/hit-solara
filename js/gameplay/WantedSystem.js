// Crime points, stars, and the pursuit -> search -> clear loop. Knows nothing about police units:
// the caller reports each step whether anyone can see the player.
export class WantedSystem {
  // events: { stars(now, before), state(now, before), clear(stars) }
  constructor(config, events) {
    Object.assign(this, { config, events });
    this.override = {};
    this.lastKnown = { x: 0, z: 0 };
    this.reset();
  }

  reset() {
    this.crimePoints = 0;
    this.stars = 0;
    this.state = 'clear'; // 'clear' | 'pursuit' | 'search'
    this.timer = 0;
  }

  // For story missions. { min, max, frozen, noDecay, pursuit, cooldown, units, sight, scale }: star limits, ignore new crimes,
  // never cool down, police always know where the player is, seconds of search before the heat is
  // gone, most police cars at once, how far police see (1 = normal),
  // how much each crime counts.
  // Pass null to return to normal.
  setHeatOverride(config) {
    this.override = { ...config };
    this.applyStars(this.stars);
  }

  // Someone reported a crime at (x, z).
  add(points, x, z) {
    if (this.override.frozen) return;
    this.crimePoints += points * (this.override.scale ?? 1);
    this.lastKnown.x = x;
    this.lastKnown.z = z;
    this.applyStars(this.config.thresholds.filter((t) => this.crimePoints >= t).length);
    if (this.state === 'search') this.timer = this.cooldown;
  }

  // Jumps to a star level, with the points to match.
  setStars(stars, x, z) {
    this.crimePoints = stars ? this.config.thresholds[stars - 1] : 0;
    this.lastKnown.x = x;
    this.lastKnown.z = z;
    if (stars) this.applyStars(stars);
    else this.clear();
  }

  applyStars(wanted) {
    const { min = 0, max = 6 } = this.override;
    const stars = Math.max(min, Math.min(max, wanted));
    if (stars === this.stars) return;
    const before = this.stars;
    this.stars = stars;
    if (!stars) {
      this.clear();
      return;
    }
    if (this.state === 'clear') this.setState('search');
    this.timer = this.cooldown;
    this.events.stars(stars, before);
  }

  // Seconds out of sight before the heat dies down. Infinity at six stars.
  get cooldown() {
    if (this.override.noDecay || this.override.min) return Infinity;
    return this.override.cooldown ?? this.config.cooldowns[this.stars - 1] ?? Infinity;
  }

  setState(state) {
    if (state === this.state) return;
    const before = this.state;
    this.state = state;
    this.events.state(state, before);
  }

  step(dt, seen, x, z) {
    if (!this.stars) return;
    if (seen || this.override.pursuit) {
      this.lastKnown.x = x;
      this.lastKnown.z = z;
      this.timer = this.cooldown;
      this.setState('pursuit');
      return;
    }
    this.setState('search');
    this.timer -= dt;
    if (this.timer <= 0) this.clear();
  }

  // A fresh, unseen vehicle halves what is left of the search.
  swapVehicle() {
    if (this.state === 'search') this.timer *= 0.5;
  }

  clear() {
    const { state, stars } = this;
    this.reset();
    if (state !== 'clear') this.events.clear(stars);
  }
}
