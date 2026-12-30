// Eight-slot radial menu. Hold and slide toward a slot, or tap to open and tap a slot.
import { ICONS } from './icons.js';

const SIZE = 300;
const C = SIZE / 2;
const OUTER = 146;
const INNER = 62;
const DRAG = 26; // Pixels of slide before a direction counts.

const at = (angle, r) => `${(C + Math.sin(angle) * r).toFixed(1)} ${(C - Math.cos(angle) * r).toFixed(1)}`;

export class WeaponWheel {
  // onPick(slotId), onToggle(open).
  constructor(root, slots, { onPick, onToggle }) {
    Object.assign(this, { root, slots, onPick, onToggle });
    const step = (Math.PI * 2) / slots.length;
    const wedge = (i) => {
      const [a, b] = [(i - 0.5) * step + 0.02, (i + 0.5) * step - 0.02];
      return `M${at(a, INNER)} L${at(a, OUTER)} A${OUTER} ${OUTER} 0 0 1 ${at(b, OUTER)} L${at(b, INNER)} A${INNER} ${INNER} 0 0 0 ${at(a, INNER)}Z`;
    };
    root.innerHTML = `<div class="wheel" role="menu" aria-label="Weapon wheel">
      <svg viewBox="0 0 ${SIZE} ${SIZE}">${slots.map((s, i) => `<path class="wedge" data-slot="${i}" d="${wedge(i)}"/>`).join('')}</svg>
      ${slots.map((s, i) => {
    const [x, y] = at(i * step, (OUTER + INNER) / 2).split(' ');
    return `<div class="slot" style="left:${(x / SIZE) * 100}%;top:${(y / SIZE) * 100}%"><span class="icon"></span><small></small></div>`;
  }).join('')}
      <div class="hub"><strong></strong><span></span></div></div>`;
    this.wedges = [...root.querySelectorAll('.wedge')];
    this.labels = [...root.querySelectorAll('.slot')];
    [this.name, this.detail] = root.querySelector('.hub').children;
    this.picked = -1;
    this.open = false;
    root.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const slot = e.target.dataset?.slot;
      if (slot !== undefined) this.onPick(slots[slot].id);
      this.close();
    });
  }

  // Hold-and-slide from the button that opens the wheel: onto a wedge, or just a flick in its direction.
  bindHold(button) {
    let start = null;
    const angleSlot = (e) => {
      const over = document.elementFromPoint(e.clientX, e.clientY)?.dataset?.slot;
      if (over !== undefined) return Number(over);
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (Math.hypot(dx, dy) < DRAG) return -1;
      const turn = Math.atan2(dx, -dy) / (Math.PI * 2);
      return Math.round((turn + 1) * this.slots.length) % this.slots.length;
    };
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      if (this.open) {
        this.close();
        return;
      }
      start = { x: e.clientX, y: e.clientY };
      this.show();
    });
    button.addEventListener('pointermove', (e) => {
      if (start && this.open) this.highlight(angleSlot(e));
    });
    button.addEventListener('pointerup', (e) => {
      if (!start) return;
      const slot = angleSlot(e);
      start = null;
      if (slot < 0) return; // A plain tap leaves it open.
      this.onPick(this.slots[slot].id);
      this.close();
    });
    button.addEventListener('pointercancel', () => {
      start = null;
      this.close();
    });
  }

  // contents(slotId) returns null, or { icon, name, ammo, current }.
  show() {
    this.open = true;
    this.root.hidden = false;
    this.refresh();
    this.onToggle(true);
  }

  refresh() {
    this.items = this.slots.map((s) => this.contents(s.id));
    this.items.forEach((item, i) => {
      const [icon, text] = this.labels[i].children;
      icon.innerHTML = item ? ICONS[item.icon] : '';
      text.textContent = item?.ammo || this.slots[i].label;
      this.labels[i].classList.toggle('empty', !item);
      if (item?.current) this.highlight(i);
    });
  }

  highlight(i) {
    if (i < 0) return;
    this.picked = i;
    this.wedges.forEach((w, k) => w.classList.toggle('on', k === i));
    this.name.textContent = this.items[i]?.name ?? this.slots[i].label;
    this.detail.textContent = this.items[i] ? this.items[i].ammo : 'Not owned';
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.root.hidden = true;
    this.onToggle(false);
  }

  toggle() {
    if (this.open) this.close();
    else this.show();
  }
}
