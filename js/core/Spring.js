// A damped spring: chases a target, overshoots a little, settles. Used for everything that should feel physical.
const STEP = 1 / 120; // Stays stable however slow the frame.

export class Spring {
  // speed: how quickly it answers, in radians per second. damping: 1 stops without overshoot, less swings.
  constructor(speed, damping = 1) {
    Object.assign(this, { speed, damping, x: 0, v: 0 });
  }

  update(target, dt) {
    const k = this.speed * this.speed;
    const c = 2 * this.damping * this.speed;
    for (let left = Math.min(dt, 0.1); left > 1e-5; left -= STEP) {
      const h = Math.min(left, STEP);
      this.v += ((target - this.x) * k - this.v * c) * h;
      this.x += this.v * h;
    }
    return this.x;
  }

  kick(v) { this.v += v; }

  reset() { this.x = this.v = 0; }
}
