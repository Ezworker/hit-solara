// Lets players move, resize and fade the touch controls, separately for walking and driving.
// Positions are stored as fractions of the screen, so a layout survives a change of phone.
const KEY = 'hitSolara.hudLayout';
const VERSION = 1;
const EDGE = 6; // Pixels kept clear at the screen edges, on top of the safe area.

const CONTROLS = {
  foot: ['move-stick', 'btn-crouch', 'btn-use', 'btn-fire', 'btn-ads', 'btn-sprint', 'btn-jump', 'btn-wheel', 'btn-reload', 'btn-focus'],
  drive: ['btn-left', 'btn-right', 'steer-stick', 'btn-exit', 'btn-handbrake', 'btn-brake', 'btn-gas', 'btn-driveby', 'btn-focus'],
};
const LIMITS = { size: [0.7, 1.4], opacity: [0.3, 1] };
const clamp = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));

// Keeps only known controls with sensible numbers.
function clean(saved) {
  const out = { foot: {}, drive: {} };
  if (saved?.version !== VERSION) return out;
  for (const mode of ['foot', 'drive']) {
    for (const id of CONTROLS[mode]) {
      const c = saved[mode]?.[id];
      if (!c || ![c.x, c.y, c.size, c.opacity].every(Number.isFinite)) continue;
      out[mode][id] = { x: clamp(c.x, [0, 1]), y: clamp(c.y, [0, 1]), size: clamp(c.size, LIMITS.size), opacity: clamp(c.opacity, LIMITS.opacity) };
    }
  }
  return out;
}

function load() {
  try {
    return clean(JSON.parse(localStorage.getItem(KEY)));
  } catch { // Blocked storage or a damaged entry: use the defaults.
    return clean(null);
  }
}

export class HUDEditor {
  // events: { onOpen(), onClose(), onMessage(text) }
  constructor(hud, root, events) {
    Object.assign(this, { hud, root, events });
    this.layouts = load();
    this.mode = 'foot';
    this.editing = false;
    root.innerHTML = `<div class="tools glass">
      <div class="row"><button type="button" data-mode="foot">On-Foot</button><button type="button" data-mode="drive">Driving</button></div>
      <p>Drag a control to move it. Tap one to change it.</p>
      <label>Size <output></output><input type="range" min="70" max="140" step="1" data-key="size"></label>
      <label>Opacity <output></output><input type="range" min="30" max="100" step="1" data-key="opacity"></label>
      <div class="row"><button type="button" data-do="save">Save Layout</button><button type="button" data-do="reset">Reset Defaults</button><button type="button" data-do="cancel">Cancel</button></div></div>`;
    this.tools = root.firstElementChild;
    this.sliders = [...root.querySelectorAll('input')];
    for (const b of root.querySelectorAll('button[data-mode]')) b.addEventListener('click', () => this.show(b.dataset.mode));
    for (const b of root.querySelectorAll('[data-do]')) b.addEventListener('click', () => this[b.dataset.do]());
    for (const s of this.sliders) s.addEventListener('input', () => this.slide(s));
    root.addEventListener('pointerdown', (e) => this.grab(e));
    root.addEventListener('pointermove', (e) => this.drag(e));
    for (const type of ['pointerup', 'pointercancel']) root.addEventListener(type, () => { this.held = null; });
    window.addEventListener('resize', () => this.apply(this.mode));
  }

  // --- Applying --------------------------------------------------------------

  // Puts a mode's saved layout on the page. Controls without one keep their stylesheet position.
  apply(mode) {
    this.mode = mode;
    const layout = (this.editing ? this.draft : this.layouts)[mode];
    for (const id of new Set([...CONTROLS.foot, ...CONTROLS.drive])) {
      const el = document.getElementById(id);
      const c = layout[id];
      Object.assign(el.style, c ? {
        left: `${(c.x * 100).toFixed(3)}%`, top: `${(c.y * 100).toFixed(3)}%`, right: 'auto', bottom: 'auto',
        transform: `translate(-50%, -50%) scale(${c.size.toFixed(3)})`, opacity: c.opacity.toFixed(2),
      } : { left: '', top: '', right: '', bottom: '', transform: '', opacity: '' });
    }
  }

  // --- Editing ---------------------------------------------------------------

  open() {
    if (this.editing) return;
    this.draft = structuredClone(this.layouts);
    this.editing = true;
    this.root.hidden = false;
    this.hud.root.classList.add('editing');
    this.events.onOpen();
    this.show(this.hud.root.dataset.mode);
  }

  show(mode) {
    this.select(null);
    this.hud.root.dataset.mode = mode;
    this.apply(mode);
    for (const b of this.root.querySelectorAll('button[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  }

  visible() {
    return CONTROLS[this.mode].map((id) => document.getElementById(id)).filter((el) => el.offsetParent !== null);
  }

  // The entry for a control, created from where it is now.
  entry(el) {
    const layout = this.draft[this.mode];
    if (!layout[el.id]) {
      const r = el.getBoundingClientRect();
      layout[el.id] = { x: (r.left + r.width / 2) / window.innerWidth, y: (r.top + r.height / 2) / window.innerHeight, size: 1, opacity: 1 };
    }
    return layout[el.id];
  }

  grab(e) {
    if (this.tools.contains(e.target)) return;
    e.preventDefault();
    // Nearest control under the finger, so overlapping ones can still be told apart.
    let best = null;
    let bestD = Infinity;
    for (const el of this.visible()) {
      const r = el.getBoundingClientRect();
      if (e.clientX < r.left - 8 || e.clientX > r.right + 8 || e.clientY < r.top - 8 || e.clientY > r.bottom + 8) continue;
      const d = Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
      if (d < bestD) { bestD = d; best = el; }
    }
    this.select(best);
    if (!best) return;
    this.root.setPointerCapture(e.pointerId);
    const r = best.getBoundingClientRect();
    this.held = { id: e.pointerId, dx: r.left + r.width / 2 - e.clientX, dy: r.top + r.height / 2 - e.clientY, x: e.clientX, y: e.clientY, moving: false };
  }

  drag(e) {
    const { held, picked } = this;
    if (!held || e.pointerId !== held.id) return;
    // A tap that wobbles a little only selects.
    if (!held.moving && Math.hypot(e.clientX - held.x, e.clientY - held.y) < 5) return;
    held.moving = true;
    const c = this.entry(picked);
    c.x = (e.clientX + held.dx) / window.innerWidth;
    c.y = (e.clientY + held.dy) / window.innerHeight;
    this.settle(picked, c);
  }

  // Applies one control, pushed back inside the screen if needed.
  settle(el, c) {
    const inset = getComputedStyle(this.tools);
    const safe = (side) => Number.parseFloat(inset.getPropertyValue(`scroll-margin-${side}`)) || 0;
    const w = (el.offsetWidth * c.size) / 2 + EDGE;
    const h = (el.offsetHeight * c.size) / 2 + EDGE;
    c.x = clamp(c.x, [(w + safe('left')) / window.innerWidth, 1 - (w + safe('right')) / window.innerWidth]);
    c.y = clamp(c.y, [(h + safe('top')) / window.innerHeight, 1 - (h + safe('bottom')) / window.innerHeight]);
    this.apply(this.mode);
  }

  select(el) {
    this.picked?.classList.remove('picked');
    this.picked = el;
    el?.classList.add('picked');
    const c = el ? this.draft[this.mode][el.id] ?? { size: 1, opacity: 1 } : null;
    for (const s of this.sliders) {
      s.disabled = !el;
      s.value = c ? Math.round(c[s.dataset.key] * 100) : 100;
      s.previousElementSibling.textContent = c ? `${s.value}%` : '';
    }
  }

  slide(slider) {
    if (!this.picked) return;
    const c = this.entry(this.picked);
    c[slider.dataset.key] = slider.value / 100;
    slider.previousElementSibling.textContent = `${slider.value}%`;
    this.settle(this.picked, c);
  }

  // --- Buttons ---------------------------------------------------------------

  save() {
    this.layouts = this.draft;
    let stored = true;
    try {
      localStorage.setItem(KEY, JSON.stringify({ version: VERSION, ...this.layouts }));
    } catch {
      stored = false;
    }
    this.close();
    this.events.onMessage(stored ? 'HUD layout saved' : 'Layout applied, but this browser is blocking saves');
  }

  reset() {
    this.draft = { foot: {}, drive: {} };
    this.show(this.mode);
  }

  cancel() {
    this.close();
  }

  close() {
    this.select(null);
    this.held = null;
    this.editing = false;
    this.root.hidden = true;
    this.hud.root.classList.remove('editing');
    this.events.onClose(); // Restores the real mode, which applies its layout.
  }

  // For "Reset Save Data".
  erase() {
    this.layouts = { foot: {}, drive: {} };
    try {
      localStorage.removeItem(KEY);
    } catch { /* Nothing was stored. */ }
    this.apply(this.mode);
  }
}
