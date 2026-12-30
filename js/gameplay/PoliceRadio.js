// Turns police events into dispatch calls, without talking over itself.
const CHATTER = 11; // Seconds between routine location and vehicle calls.

export class PoliceRadio {
  constructor(voice) {
    this.voice = voice;
    this.enabled = true; // False until the crew has a scanner. Then nothing is heard or shown.
    this.reset();
  }

  reset() {
    this.idle = 5;
    this.district = null;
    this.vehicle = null;
  }

  stars(now, before) {
    if (now > before) this.say(`star_${now}`);
  }

  state(now, before) {
    if (now === 'search' && before === 'pursuit') this.say('search', false);
    else if (now === 'pursuit' && before === 'search' && this.chased) this.say('found', false);
    this.chased = now !== 'clear';
  }

  clear() {
    this.voice.clear(true);
    this.say('clear', false);
    this.chased = false;
    this.reset();
  }

  say(tag, urgent = true) {
    if (this.enabled) this.voice.say(tag, urgent);
  }

  // Routine calls during a chase: where the player is, and in what.
  step(dt, wanted, district, vehicle) {
    if (wanted.state !== 'pursuit' || !this.enabled) return;
    this.idle -= dt;
    if (this.idle > 0) return;
    if (district && district !== this.district) {
      this.district = district;
      this.idle = CHATTER;
      this.voice.say(`district_${district}`);
      return;
    }
    const kind = vehicle && (vehicle.spec.police ? 'police' : vehicle.view.type);
    if (kind && kind !== this.vehicle) {
      this.vehicle = kind;
      this.idle = CHATTER;
      this.voice.say(`vehicle_${kind}`);
    }
  }
}
