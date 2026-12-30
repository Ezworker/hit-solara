// Short lessons during the first missions: a card under the minimap and a gold ring around the button
// being taught. A card goes away once the player has done it, or after a while.
const LIFE = 14; // Seconds before a card gives up.
const DONE = 0.9; // Seconds a finished card stays, with a tick.
const LEAST = 2.2; // Long enough to notice, even when the player already does it.

export class TutorialHints {
  constructor(root) {
    this.card = document.createElement('div');
    this.card.id = 'hint';
    this.card.setAttribute('role', 'status');
    this.card.innerHTML = '<b></b><span></span>';
    this.ring = document.createElement('div');
    this.ring.id = 'hint-ring';
    root.append(this.card, this.ring);
    this.root = root;
    this.enabled = true;
    this.queue = [];
    this.now = null;
    this.watch = {}; // id -> () => true once the player has done it. Set by MissionEngine.
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on) this.clear();
  }

  // hint: { title, text, target: button id, driving: button id while in a vehicle }
  show(id, hint) {
    if (!this.enabled || this.now?.id === id || this.queue.some((h) => h.id === id)) return;
    this.queue.push({ id, ...hint });
  }

  clear() {
    this.queue.length = 0;
    this.now = null;
    this.paint();
  }

  // In real time.
  update(dt) {
    if (!this.now) {
      if (!this.queue.length || this.root.classList.contains('cinematic')) return;
      this.now = { ...this.queue.shift(), age: 0, done: -1 };
      this.paint();
    }
    const { now } = this;
    if (this.root.classList.contains('cinematic')) return;
    now.age += dt;
    now.learned ||= Boolean(this.watch[now.id]?.());
    if (now.learned && now.done < 0 && now.age > LEAST) {
      now.done = now.age;
      this.card.classList.add('done');
    }
    if (now.age > LIFE || (now.done >= 0 && now.age > now.done + DONE)) {
      this.now = null;
      this.paint();
      return;
    }
    this.circle(now);
  }

  paint() {
    const { now } = this;
    this.root.classList.toggle('hinting', Boolean(now));
    this.card.classList.remove('done');
    if (now) {
      this.card.firstElementChild.textContent = now.title;
      this.card.lastElementChild.textContent = now.text;
    } else this.ring.style.display = 'none';
  }

  // Keeps the ring on the button, wherever the player has moved it.
  circle({ target, driving }) {
    const id = this.root.dataset.mode === 'drive' ? driving ?? target : target;
    const box = id && document.getElementById(id)?.getBoundingClientRect();
    const { style } = this.ring;
    if (!box?.width) {
      style.display = 'none';
      return;
    }
    const pad = 6;
    const round = box.width < box.height * 1.4;
    Object.assign(style, {
      display: 'block', left: `${box.left - pad}px`, top: `${box.top - pad}px`, width: `${box.width + pad * 2}px`, height: `${box.height + pad * 2}px`,
      borderRadius: round ? '50%' : '14px',
    });
  }
}
