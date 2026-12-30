// The burner phone: contacts, log, quick save and the HUD editor, on a panel at the right edge.
import { ICONS } from './icons.js';
import { portrait } from './portraits.js';

export class BurnerPhone {
  // crew: [{ id, name, role }]. price: Big Lou's delivery fee.
  // events: { onCrew(id), onLou(), onSave(), onCustomize(), onGps(), onBoard(), onAnswer(), onReplay(id), complete(), stats() => [[label, value]],
  // log() => [{ id, chapter, number, title, state, replay }] }
  constructor(root, crew, price, events) {
    Object.assign(this, { root, crew, events });
    const contact = (id, name, note) => `<button type="button" data-contact="${id}">${portrait(id)}<span>${name}<small>${note}</small></span><i>›</i></button>`;
    root.innerHTML = `<div class="screen" role="dialog" aria-label="Burner phone">
      <header><time></time><strong>BURNER PHONE</strong><button type="button" class="hang-up" aria-label="Close phone">✕</button></header>
      <div class="body">
        <button type="button" class="tool calling" data-tool="answer" hidden>${ICONS.log}<span>Incoming call<small>Unknown number</small></span></button>
        <p class="badge" hidden>★ CAMPAIGN COMPLETE ★</p>
        <h3>Contacts</h3>
        ${crew.map((m) => contact(m.id, m.name, m.role)).join('')}
        ${contact('lou', "Big Lou's Mechanic", `Car delivery $${price}`)}
        <p class="reply" role="status" hidden></p>
        <h3>Mission log</h3>
        <ol class="log"></ol>
        <button type="button" class="tool" data-tool="gps">${ICONS.log}<span>Set GPS to Next Mission</span></button>
        <button type="button" class="tool" data-tool="board" hidden>${ICONS.layout}<span>Heist Planning Board</span></button>
        <dl></dl>
        <button type="button" class="tool" data-tool="save">${ICONS.save}<span>Quick Save</span></button>
        <button type="button" class="tool" data-tool="hud">${ICONS.layout}<span>Customize HUD</span></button>
      </div></div>`;
    this.reply = root.querySelector('.reply');
    this.stats = root.querySelector('dl');
    this.log = root.querySelector('.log');
    this.clock = root.querySelector('time');
    root.querySelector('.hang-up').addEventListener('click', () => this.close());
    root.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!button) return;
      const { contact: who, tool, replay } = button.dataset;
      if (replay) events.onReplay(replay);
      else if (who === 'lou') events.onLou();
      else if (who) events.onCrew(who);
      else if (tool === 'save') events.onSave();
      else if (tool === 'hud') events.onCustomize();
      else if (tool === 'gps') events.onGps();
      else if (tool === 'board') events.onBoard();
      else if (tool === 'answer') events.onAnswer();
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

  // reason(id) returns why a contact is locked, or null.
  setLocked(reason) {
    for (const b of this.root.querySelectorAll('[data-contact]')) {
      const locked = Boolean(reason(b.dataset.contact));
      b.classList.toggle('locked', locked);
      b.lastElementChild.innerHTML = locked ? ICONS.lock : '›';
    }
  }

  // Lou's row pulses while a mission waits for the call. 'call' is someone ringing in.
  setCalling(on, who) {
    this.root.querySelector('[data-contact=lou]').classList.toggle('calling', on && who === 'lou');
    this.root.querySelector('[data-tool=answer]').hidden = !on || who !== 'call';
  }

  showBoard(on) {
    this.root.querySelector('[data-tool=board]').hidden = !on;
  }

  say(text) {
    this.reply.textContent = text;
    this.reply.hidden = false;
    this.reply.scrollIntoView({ block: 'nearest' });
  }

  refresh() {
    if (!this.open) return;
    const now = new Date();
    const notes = { done: 'Passed', active: 'In progress', next: 'Go to ★', locked: 'Locked', open: '' };
    this.root.querySelector('.badge').hidden = !this.events.complete();
    let heading = null;
    this.log.replaceChildren(...this.events.log().flatMap(({ id, chapter, number, title, state, replay }) => {
      const item = document.createElement('li');
      item.className = state;
      item.textContent = state === 'locked' ? number : `${number}: ${title}`;
      const note = document.createElement(replay ? 'button' : 'small');
      note.textContent = replay ? 'Replay' : notes[state];
      if (replay) {
        note.type = 'button';
        note.dataset.replay = id;
        note.setAttribute('aria-label', `Replay ${number}: ${title}`);
      }
      item.append(note);
      if (chapter === heading) return [item];
      heading = chapter;
      const top = document.createElement('li');
      top.className = 'chapter';
      top.textContent = chapter;
      return [top, item];
    }));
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
