// Health, armour, focus and cash.
export class PlayerState {
  constructor(config) {
    this.config = config;
    Object.assign(this, { health: config.health, armor: config.armor, focus: config.focus, cash: config.cash });
    this.maxArmor = config.max;
    this.focusGain = 1; // Character perk on Focus earned.
    this.onDeath = null;
    this.safe = false; // No damage during respawns and banners.
  }

  get dead() { return this.health <= 0; }

  // Armour soaks up damage first. Returns true if this killed the player.
  hurt(amount) {
    if (this.dead || this.safe || amount <= 0) return false;
    const soaked = Math.min(this.armor, amount);
    this.armor -= soaked;
    this.health = Math.max(0, this.health - (amount - soaked));
    this.lastHurt = performance.now();
    if (this.dead) this.onDeath?.();
    return this.dead;
  }

  addFocus(amount) {
    const gain = amount > 0 ? amount * this.focusGain : amount;
    this.focus = Math.max(0, Math.min(this.config.max, this.focus + gain));
  }

  refill() {
    Object.assign(this, { health: this.config.max, armor: this.maxArmor, focus: this.config.max });
  }

  // Returns false, and takes nothing, if there is not enough.
  pay(price) {
    if (price > this.cash) return false;
    this.cash -= price;
    return true;
  }

  // Takes a share of the cash, up to a cap. Returns what was paid.
  charge({ fee, cap }) {
    const paid = Math.round(Math.min(cap, this.cash * fee));
    this.cash -= paid;
    return paid;
  }
}
