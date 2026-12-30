// A short synthesised car horn. The only sound for now, so it needs no audio files.
let context = null;

// Browsers allow sound only after a tap or key press.
export function unlockAudio() {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  if (!context && Context) context = new Context();
  if (context?.state === 'suspended') context.resume();
}

export function honk(distance) {
  if (context?.state !== 'running') return;
  const volume = 0.09 * Math.max(0, 1 - distance / 70);
  if (volume <= 0.002) return;
  const now = context.currentTime;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.02);
  gain.gain.setValueAtTime(volume, now + 0.28);
  gain.gain.linearRampToValueAtTime(0, now + 0.36);
  gain.connect(context.destination);
  for (const pitch of [392, 494]) {
    const tone = context.createOscillator();
    tone.type = 'sawtooth';
    tone.frequency.value = pitch;
    tone.connect(gain);
    tone.start(now);
    tone.stop(now + 0.38);
  }
}
