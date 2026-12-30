// Every sound effect, synthesised with Web Audio. No audio files needed.
let context = null;
let master = null;
let noise = null;
let voices = 0;
const MAX_VOICES = 18;
const loops = {};

// Browsers allow sound only after a tap or key press. Runs on every tap, because calls, alarms and app switches
// can stop the sound at any time.
export function unlockAudio() {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  if (!context && Context) {
    // Without this, iPhones in silent mode play nothing at all.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    context = new Context();
    master = context.createDynamicsCompressor();
    master.connect(context.destination);
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (context && context.state !== 'running') context.resume().catch(() => {}); // Refused until the next tap: getState() shows it.
}

// 'running', or why there is no sound, for the DEV menu.
export const getState = () => context?.state ?? 'locked';

// { context, output, noise } once audio is running, otherwise null.
export function getAudio() {
  return context?.state === 'running' ? { context, output: master, noise } : null;
}

const fade = (distance, reach) => Math.max(0, 1 - distance / reach) ** 2;

// Runs build(now, gainNode) for a one-shot sound of the given length.
function oneShot(volume, length, build) {
  if (context?.state !== 'running' || volume < 0.004 || voices >= MAX_VOICES) return;
  const now = context.currentTime;
  const gain = context.createGain();
  gain.gain.setValueAtTime(volume, now);
  gain.connect(master);
  voices++;
  const last = build(now, gain);
  last.onended = () => { voices--; gain.disconnect(); };
  last.stop(now + length);
}

function noiseBurst(now, out, { type = 'lowpass', from, to = from, decay, level = 1, q = 0.7 }) {
  const source = context.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, now);
  filter.frequency.exponentialRampToValueAtTime(Math.max(30, to), now + decay);
  const gain = context.createGain();
  gain.gain.setValueAtTime(level, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + decay);
  source.connect(filter).connect(gain).connect(out);
  source.start(now, Math.random() * 0.5);
  source.stop(now + decay);
  return source;
}

function tone(now, out, { type = 'sine', from, to = from, decay, level = 1, delay = 0 }) {
  const osc = context.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, now + delay);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), now + delay + decay);
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.setValueAtTime(level, now + delay);
  gain.gain.exponentialRampToValueAtTime(0.001, now + delay + decay);
  osc.connect(gain).connect(out);
  osc.start(now + delay);
  osc.stop(now + delay + decay);
  return osc;
}

export function honk(distance) {
  oneShot(0.09 * fade(distance, 70), 0.36, (now, out) => {
    tone(now, out, { type: 'sawtooth', from: 392, decay: 0.34 });
    return tone(now, out, { type: 'sawtooth', from: 494, decay: 0.35 });
  });
}

// sound: { tone, decay, gain, thump } from data/weapons.json.
export function gunshot(sound, distance = 0) {
  oneShot(sound.gain * fade(distance, 160), sound.decay + 0.12, (now, out) => {
    noiseBurst(now, out, { from: sound.tone * 2.2, to: sound.tone * 0.3, decay: sound.decay });
    tone(now, out, { from: sound.thump * 2, to: sound.thump * 0.5, decay: 0.1, level: 0.9 });
    return noiseBurst(now, out, { type: 'highpass', from: 3500, decay: 0.03, level: 0.5 });
  });
}

export function reload(length) {
  oneShot(0.22, length + 0.1, (now, out) => {
    tone(now, out, { type: 'square', from: 900, to: 300, decay: 0.05, level: 0.5 });
    tone(now, out, { type: 'square', from: 600, to: 220, decay: 0.06, level: 0.5, delay: length * 0.55 });
    return tone(now, out, { type: 'square', from: 1300, to: 420, decay: 0.05, level: 0.7, delay: length * 0.9 });
  });
}

export function click() {
  oneShot(0.18, 0.06, (now, out) => tone(now, out, { type: 'square', from: 1500, to: 700, decay: 0.04 }));
}

export function boom(distance) {
  oneShot(0.95 * fade(distance, 260), 1.4, (now, out) => {
    tone(now, out, { from: 95, to: 24, decay: 0.7 });
    return noiseBurst(now, out, { from: 1400, to: 50, decay: 1.3 });
  });
}

export function thud(strength, distance = 0) {
  oneShot(Math.min(0.6, strength) * fade(distance, 90), 0.25, (now, out) => {
    tone(now, out, { from: 170, to: 50, decay: 0.16 });
    return noiseBurst(now, out, { from: 900, to: 160, decay: 0.2, level: 0.7 });
  });
}

// Confirms a hit. Critical hits ring higher.
export function hitMark(critical) {
  oneShot(0.16, 0.12, (now, out) => tone(now, out, { type: 'triangle', from: critical ? 1900 : 1150, to: critical ? 1500 : 800, decay: 0.1 }));
}

// A short wordless shout: a buzzy voice source through two vowel formants.
export function shout(distance, pitch = 150) {
  oneShot(0.5 * fade(distance, 45), 0.34, (now, out) => {
    const voice = context.createOscillator();
    voice.type = 'sawtooth';
    voice.frequency.setValueAtTime(pitch * 1.25, now);
    voice.frequency.exponentialRampToValueAtTime(pitch * 0.7, now + 0.3);
    const level = context.createGain();
    level.gain.setValueAtTime(0.001, now);
    level.gain.linearRampToValueAtTime(1, now + 0.04);
    level.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    for (const frequency of [700, 1150]) {
      const formant = context.createBiquadFilter();
      formant.type = 'bandpass';
      formant.frequency.value = frequency;
      formant.Q.value = 5;
      voice.connect(formant).connect(level);
    }
    level.connect(out);
    voice.start(now);
    return voice;
  });
}

// Till bell for purchases and pickups.
export function chime() {
  oneShot(0.2, 0.5, (now, out) => {
    tone(now, out, { type: 'triangle', from: 1320, decay: 0.2 });
    return tone(now, out, { type: 'triangle', from: 1760, decay: 0.36, delay: 0.08 });
  });
}

// Air rushing past, for each jump of the sky camera.
export function whoosh() {
  oneShot(0.35, 0.5, (now, out) => noiseBurst(now, out, { type: 'bandpass', from: 380, to: 1900, decay: 0.42, q: 1.4 }));
}

// --- Continuous loops --------------------------------------------------------

const LOOPS = {
  // Two-tone wail: one oscillator bent by a slow one.
  siren() {
    const osc = context.createOscillator();
    osc.type = 'square';
    osc.frequency.value = 860;
    const wail = context.createOscillator();
    wail.frequency.value = 0.42;
    const depth = context.createGain();
    depth.gain.value = 290;
    wail.connect(depth).connect(osc.frequency);
    const soften = context.createBiquadFilter();
    soften.type = 'lowpass';
    soften.frequency.value = 1600;
    osc.connect(soften);
    osc.start();
    wail.start();
    return soften;
  },
  // Filtered noise chopped at blade speed.
  rotor() {
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const blades = context.createGain();
    blades.gain.value = 0.5;
    const lfo = context.createOscillator();
    lfo.type = 'triangle';
    lfo.frequency.value = 13;
    const depth = context.createGain();
    depth.gain.value = 0.5;
    lfo.connect(depth).connect(blades.gain);
    source.connect(filter).connect(blades);
    source.start();
    lfo.start();
    return blades;
  },
};

// Sets a loop's volume (0..1). It starts by itself the first time it is heard.
export function setLoop(name, volume) {
  if (context?.state !== 'running') return;
  if (!loops[name]) {
    if (volume <= 0.001) return;
    const gain = context.createGain();
    gain.gain.value = 0;
    LOOPS[name]().connect(gain).connect(master);
    loops[name] = gain;
  }
  loops[name].gain.setTargetAtTime(volume, context.currentTime, 0.15);
}

export const loudness = fade;
