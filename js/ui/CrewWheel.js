// Three-slot character wheel. Works like the weapon wheel: hold and slide, or tap and tap.
import { ICONS } from './icons.js';
import { portrait } from './portraits.js';
import { WeaponWheel } from './WeaponWheel.js';

export class CrewWheel extends WeaponWheel {
  constructor(root, slots, events) {
    super(root, slots, events);
    root.firstElementChild.classList.add('crew');
    root.firstElementChild.setAttribute('aria-label', 'Character wheel');
  }

  // contents(id) returns { name, place, locked, ammo (hub text), current, health, armor, focus } with bars as 0..1.
  refresh() {
    this.items = this.slots.map((s) => this.contents(s.id));
    this.items.forEach((item, i) => {
      const bar = (kind) => `<span class="bar ${kind}"><i style="transform:scaleX(${item[kind].toFixed(2)})"></i></span>`;
      this.labels[i].classList.toggle('locked', item.locked);
      if (item.locked) {
        this.labels[i].innerHTML = `${portrait(this.slots[i].id)}<span class="lock">${ICONS.lock}</span><b></b><small>Locked</small>`;
        this.labels[i].querySelector('b').textContent = item.name;
        return;
      }
      this.labels[i].innerHTML = `${portrait(this.slots[i].id)}<b></b><small></small>${bar('health')}${bar('armor')}${bar('focus')}`;
      this.labels[i].children[1].textContent = item.name;
      this.labels[i].children[2].textContent = item.place;
      if (item.current) this.highlight(i);
    });
  }
}
