// The end of the story: the three-way choice, and the credits.
const CREDITS = 46; // Seconds for the names to scroll by.

export class Finale {
  // onPick(id), onToggle(open): either screen appears or goes.
  constructor(parent, { onPick, onToggle }) {
    const root = document.createElement('div');
    root.id = 'finale';
    root.innerHTML = `
      <section class="choice" role="dialog" aria-label="Choose an ending" hidden>
        <header><strong></strong><button type="button" data-act="later">NOT YET</button></header><p class="lead"></p><div class="cards"></div></section>
      <section class="credits" role="dialog" aria-label="Credits" hidden><div class="roll"></div><button type="button" data-act="skip">SKIP</button></section>`;
    parent.append(root);
    Object.assign(this, { root, onPick, onToggle, choice: root.querySelector('.choice'), credits: root.querySelector('.credits') });
    root.addEventListener('click', (e) => {
      const { act, pick } = e.target.closest('button')?.dataset ?? {};
      if (act === 'later') this.close();
      else if (act === 'skip') this.endCredits();
      else if (pick) {
        this.close();
        this.onPick(pick);
      }
    });
    root.querySelector('.roll').addEventListener('animationend', () => this.endCredits());
    window.addEventListener('keydown', (e) => {
      if (this.credits.hidden || e.repeat || !['Space', 'Enter', 'Escape'].includes(e.code)) return;
      e.preventDefault();
      this.endCredits();
    });
  }

  get open() { return !this.choice.hidden; }

  // options: [{ id, number, title, pitch, cost, done }]
  show(title, lead, options) {
    this.choice.querySelector('strong').textContent = title;
    this.choice.querySelector('.lead').textContent = lead;
    this.choice.querySelector('.cards').innerHTML = options.map(({ id, number, title: name, pitch, cost, done }) => `<button type="button" data-pick="${id}">
      <small>${number}${done ? ' ✓' : ''}</small><b>${name}</b><span>${pitch}</span><em>${cost}</em></button>`).join('');
    this.choice.hidden = false;
    this.onToggle(true);
  }

  close() {
    if (!this.open) return;
    this.choice.hidden = true;
    this.onToggle(false);
  }

  // rolls: [[heading, [line, ...]], ...]
  roll(ending, rolls, onDone) {
    const list = this.credits.querySelector('.roll');
    list.style.animationDuration = `${CREDITS}s`;
    list.innerHTML = `<h1>HIT SOLARA</h1><p class="ending">${ending}</p>${rolls.map(([heading, lines]) => `<h2>${heading}</h2>${lines.map((l) => `<p>${l}</p>`).join('')}`).join('')}<h1>THANK YOU FOR PLAYING</h1>`;
    this.onDone = onDone;
    this.credits.hidden = false;
    this.onToggle(true);
  }

  endCredits() {
    if (this.credits.hidden) return;
    this.credits.hidden = true;
    this.onToggle(false);
    this.onDone?.();
  }
}
