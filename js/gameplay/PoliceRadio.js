// Turns police events into dispatch calls, without talking over itself.
const CHATTER = 11; // Seconds between routine location and vehicle calls.

export class PoliceRadio {
  constructor(voice) {
    this.voice = voice;
    this.reset();
  }

  reset() {
    this.idle = 5;
    this.district = null;
    this.vehicle = null;
  }

  stars(now, before) {
    if (now > before) this.voice.say(`star_${now}`, true);
  }

  state(now, before) {
    if (now === 'search' && before === 'pursuit') this.voice.say('search');
    else if (now === 'pursuit' && before === 'search' && this.chased) this.voice.say('found');
    this.chased = now !== 'clear';
  }

  clear() {
    this.voice.clear(true);
    this.voice.say('clear');
    this.chased = false;
    this.reset();
  }

  say(tag) {
    this.voice.say(tag, true);
  }

  // Routine calls during a chase: where the player is, and in what.
  step(dt, wanted, district, vehicle) {
    if (wanted.state !== 'pursuit') return;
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
