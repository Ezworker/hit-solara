// Story overlays above the game: letterbox and SKIP, fades, and the mission passed and failed cards.
const PASSED = 10; // Seconds the passed card stays up by itself.

export class MissionHud {
  constructor(parent) {
    const root = document.createElement('div');
    root.id = 'story';
    root.innerHTML = `
      <div class="bars-box"><i></i><i></i></div>
      <button class="skip glass" type="button" hidden>SKIP<small>Space</small></button>
      <div class="title-card" hidden></div>
      <div class="fade"></div>
      <div class="toast glass" role="status"></div>
      <section class="card passed" role="dialog" aria-label="Mission passed" hidden>
        <h2>MISSION PASSED</h2><p class="title"></p><table class="split"></table><p class="reward"></p><p class="perk"></p><p class="next"></p>
        <button type="button" class="go">CONTINUE</button></section>
      <section class="card failed" role="alertdialog" aria-label="Mission failed" hidden>
        <h2>MISSION FAILED</h2><p class="title"></p><p class="reason"></p><p class="detail"></p>
        <div><button type="button" class="go">RETRY CHECKPOINT</button><button type="button" class="leave">EXIT MISSION</button></div></section>`;
    parent.append(root);
    const $ = (name) => root.querySelector(name);
    Object.assign(this, { root, skip: $('.skip'), black: $('.fade'), note: $('.toast'), titleCard: $('.title-card'), passed: $('.passed'), failed: $('.failed') });
    this.skip.addEventListener('click', () => this.onSkip?.());
    window.addEventListener('keydown', (e) => {
      if (e.repeat || !['Space', 'Enter'].includes(e.code)) return;
      if (!this.skip.hidden) this.onSkip?.();
      else if (!this.passed.hidden && e.code === 'Enter') this.passed.hidden = true;
      else if (!this.failed.hidden && e.code === 'Enter' && document.activeElement !== this.failed.querySelector('.leave')) this.answer(this.onRetry);
      else return;
      e.preventDefault();
    });
    this.passed.querySelector('.go').addEventListener('click', () => { this.passed.hidden = true; });
    this.failed.querySelector('.go').addEventListener('click', () => this.answer(this.onRetry));
    this.failed.querySelector('.leave').addEventListener('click', () => this.answer(this.onExit));
  }

  letterbox(on, onSkip) {
    this.root.classList.toggle('wide', on);
    this.skip.hidden = !on;
    this.onSkip = onSkip;
  }

  fade(on) {
    this.black.classList.toggle('on', on);
  }

  // A blink of black that hides a jump between two places.
  dip() {
    this.black.classList.remove('dip');
    void this.black.offsetWidth; // Restarts the animation.
    this.black.classList.add('dip');
  }

  // White words on black between two scenes, or null.
  card(text) {
    this.titleCard.textContent = text ?? '';
    this.titleCard.hidden = !text;
  }

  toast(text) {
    this.note.textContent = text;
    this.note.classList.add('show');
    clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => this.note.classList.remove('show'), 2200);
  }

  fill(card, values) {
    for (const [name, text] of Object.entries(values)) {
      const line = card.querySelector(`.${name}`);
      line.textContent = text ?? '';
      line.hidden = !text;
    }
    card.hidden = false;
  }

  // rows: [[label, amount]] for a heist's itemized payout.
  showPassed({ chapter, title, reward, rows, perk, next }) {
    const money = (n) => `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US')}`;
    this.passed.querySelector('h2').textContent = rows ? 'HEIST PASSED' : 'MISSION PASSED';
    const table = this.passed.querySelector('.split');
    table.hidden = !rows;
    table.innerHTML = (rows ?? []).map(([name, n]) => `<tr class="${n < 0 ? 'minus' : ''}"><th>${name}</th><td>${money(n)}</td></tr>`).join('') + (rows ? '<tr class="net"><th>Net crew payout</th><td></td></tr>' : '');
    this.fill(this.passed, { title: `${chapter}: ${title}`, reward: reward ? `+$${reward.toLocaleString('en-US')}` : '', perk, next });
    if (rows) {
      table.querySelector('.net td').textContent = money(reward);
      this.passed.querySelector('.reward').hidden = true;
    }
    clearTimeout(this.passedTimer);
    if (!rows) this.passedTimer = setTimeout(() => { this.passed.hidden = true; }, PASSED * 1000); // A payout waits to be read.
  }

  showFailed({ title, reason, detail, onRetry, onExit }) {
    Object.assign(this, { onRetry, onExit });
    this.fill(this.failed, { title, reason, detail });
  }

  answer(action) {
    if (this.failed.hidden) return;
    this.failed.hidden = true;
    action();
  }

  closeAll() {
    this.passed.hidden = true;
    this.failed.hidden = true;
  }
}
