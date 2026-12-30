// The burner phone: contacts, log, quick save and the HUD editor, on a panel at the right edge.
import { ICONS } from './icons.js';
import { portrait } from './portraits.js';

export class BurnerPhone {
  // crew: [{ id, name, role }]. price: Big Lou's delivery fee.
  // events: { onCrew(id), onLou(), onSave(), onCustomize(), stats() => [[label, value]] }
  constructor(root, crew, price, events) {
    Object.assign(this, { root, crew, events });
    const contact = (id, name, note) => `<button type="button" data-contact="${id}">${portrait(id)}<span>${name}<small>${note}</small></span><i>›</i></button>`;
    root.innerHTML = `<div class="screen" role="dialog" aria-label="Burner phone">
      <header><time></time><strong>BURNER PHONE</strong><button type="button" class="hang-up" aria-label="Close phone">✕</button></header>
      <div class="body">
        <h3>Contacts</h3>
        ${crew.map((m) => contact(m.id, m.name, m.role)).join('')}
        ${contact('lou', "Big Lou's Mechanic", `Car delivery $${price}`)}
        <p class="reply" role="status" hidden></p>
        <h3>Mission log</h3>
        <div class="card">${ICONS.log}<span>Prologue and Chapter 1<small>Locked until Phase 5</small></span></div>
        <dl></dl>
        <button type="button" class="tool" data-tool="save">${ICONS.save}<span>Quick Save</span></button>
        <button type="button" class="tool" data-tool="hud">${ICONS.layout}<span>Customize HUD</span></button>
      </div></div>`;
    this.reply = root.querySelector('.reply');
    this.stats = root.querySelector('dl');
    this.clock = root.querySelector('time');
    root.querySelector('.hang-up').addEventListener('click', () => this.close());
    root.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!button) return;
      const { contact: who, tool } = button.dataset;
      if (who === 'lou') events.onLou();
      else if (who) events.onCrew(who);
      else if (tool === 'save') events.onSave();
      else if (tool === 'hud') events.onCustomize();
    });
  }

  get open() { return !this.root.hidden; }

  toggle() {
    if (this.open) this.close();
    else {
      this.root.hidden = false;
      this.reply.hidden = true;
      this.refresh();
    }
  }

  close() {
    this.root.hidden = true;
  }

  // active: id of the character holding the phone.
  setActive(active) {
    for (const b of this.root.querySelectorAll('[data-contact]')) b.classList.toggle('me', b.dataset.contact === active);
  }

  say(text) {
    this.reply.textContent = text;
    this.reply.hidden = false;
    this.reply.scrollIntoView({ block: 'nearest' });
  }

  refresh() {
    if (!this.open) return;
    const now = new Date();
    this.clock.textContent = `${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`;
    this.stats.replaceChildren(...this.events.stats().flatMap(([label, value]) => {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = label;
      dd.textContent = value;
      return [dt, dd];
    }));
  }
}
