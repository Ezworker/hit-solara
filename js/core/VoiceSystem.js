// Plays short dialogue lines one at a time. Uses an .mp3 when data/audio.json lists one for the line,
// otherwise subtitles only, with a radio chirp on radio channels.
import { getAudio } from './Sfx.js';

const FILTERED = new Set(['police_radio', 'phone']);
const MAX_WAITING = 3;
const KEPT = 14; // Decoded clips held in memory.

export class VoiceSystem {
  // lines: [{ id, tag, channel, speaker, text }]. Story lines have no tag. They are played by id. clips: { lineId: 'assets/audio/voices/x.mp3' }.
  // onLine(line, seconds) shows the text.
  constructor(lines, clips, onLine) {
    Object.assign(this, { clips, onLine });
    this.byTag = new Map();
    this.byId = new Map(lines.map((line) => [line.id, line]));
    this.quiet = false; // During cutscenes only story lines play.
    for (const line of lines) {
      if (!line.tag) continue;
      if (!this.byTag.has(line.tag)) this.byTag.set(line.tag, []);
      this.byTag.get(line.tag).push(line);
    }
    this.queue = [];
    this.left = 0;
    this.last = null;
    this.buffers = new Map();
    this.playing = null; // The clip being heard, or fetched.
    this.unheard = null; // The line on screen, if sound was locked when it came up.
  }

  // Queues one story line after any other story lines, ahead of everything else.
  cue(id) {
    const line = this.byId.get(id);
    if (!line) {
      console.error(`No dialogue line has the id "${id}"`);
      return;
    }
    const chatter = this.queue.findIndex((l) => l.tag);
    this.queue.splice(chatter < 0 ? this.queue.length : chatter, 0, line);
  }

  // How long a line stays up without a clip.
  length(id) {
    return 1.5 + (this.byId.get(id)?.text.length ?? 0) * 0.045;
  }

  get busy() { return this.left > 0 || this.queue.length > 0; }

  // Queues a random line with this tag. urgent lines go first.
  say(tag, urgent = false) {
    if (this.quiet) return;
    const options = this.byTag.get(tag);
    if (!options) {
      console.error(`No dialogue line has the tag "${tag}"`);
      return;
    }
    const fresh = options.length > 1 ? options.filter((l) => l !== this.last) : options;
    const line = fresh[Math.floor(Math.random() * fresh.length)];
    if (urgent) this.queue.unshift(line);
    else if (this.queue.length < MAX_WAITING) this.queue.push(line);
  }

  // chatter: only drop radio calls and street talk, and keep story lines.
  clear(chatter = false) {
    this.queue = chatter ? this.queue.filter((line) => !line.tag) : [];
    if (!chatter || this.playing?.line.tag) this.hush();
  }

  // Cuts off the current clip.
  hush() {
    this.unheard = null;
    this.playing?.source?.stop();
    this.playing = null;
  }

  update(dt) {
    this.left -= dt;
    if (this.unheard && this.left > 0 && getAudio()) this.play(this.unheard);
    if (this.left > 0 || !this.queue.length) return;
    const line = this.queue.shift();
    this.last = line;
    const seconds = this.length(line.id);
    this.left = seconds + 0.25;
    this.onLine(line, seconds);
    this.play(line);
  }

  async play(line) {
    this.hush();
    this.unheard = null;
    const audio = getAudio();
    if (!audio) {
      this.unheard = line; // Sound is still locked. Starts late if the player taps in time.
      return;
    }
    const url = this.clips[line.id];
    if (FILTERED.has(line.channel)) this.squelch(audio);
    if (!url) return;
    const mine = { line, source: null };
    this.playing = mine;
    try {
      if (!this.buffers.has(url)) {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${url}: ${response.status}`);
        this.buffers.set(url, await audio.context.decodeAudioData(await response.arrayBuffer()));
        if (this.buffers.size > KEPT) this.buffers.delete(this.buffers.keys().next().value);
      }
      if (this.playing !== mine) return; // Skipped while it loaded.
      const source = audio.context.createBufferSource();
      source.buffer = this.buffers.get(url);
      source.connect(FILTERED.has(line.channel) ? this.radioInput(audio) : audio.output);
      source.start();
      mine.source = source;
      this.left = source.buffer.duration + 0.3;
    } catch (error) {
      console.error('Voice clip failed:', error);
      delete this.clips[line.id]; // Subtitles only from now on.
    }
  }

  // Narrow band-pass with a touch of overdrive, like a cheap speaker.
  radioInput({ context, output }) {
    if (this.radio) return this.radio;
    const low = context.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 480;
    const band = context.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1700;
    band.Q.value = 0.9;
    const drive = context.createWaveShaper();
    drive.curve = Float32Array.from({ length: 256 }, (_, i) => Math.tanh((i / 128 - 1) * 2.6));
    low.connect(band).connect(drive).connect(output);
    this.radio = low;
    return low;
  }

  // Key-up chirp and a short burst of static.
  squelch(audio) {
    const { context, noise } = audio;
    const now = context.currentTime;
    const input = this.radioInput(audio);
    const hiss = context.createBufferSource();
    hiss.buffer = noise;
    const level = context.createGain();
    level.gain.setValueAtTime(0.13, now);
    level.gain.setValueAtTime(0.03, now + 0.09);
    level.gain.linearRampToValueAtTime(0, now + 0.42);
    hiss.connect(level).connect(input);
    hiss.start(now);
    hiss.stop(now + 0.45);
    [1250, 1720].forEach((pitch, i) => {
      const tone = context.createOscillator();
      tone.type = 'square';
      tone.frequency.value = pitch;
      const gain = context.createGain();
      const at = now + i * 0.07;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.setValueAtTime(0.07, at);
      gain.gain.exponentialRampToValueAtTime(0.0005, at + 0.06);
      tone.connect(gain).connect(input);
      tone.start(at);
      tone.stop(at + 0.07);
    });
  }
}
