// The planning board: target and blueprint, approach, support crew and the split, on one dark-glass panel.
import { ICONS } from './icons.js';
import { portrait } from './portraits.js';

const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;

function blueprint({ size: [w, h], rooms, marks }) {
  const text = (x, y, s, kind) => `<text x="${x}" y="${y}" class="${kind}">${s}</text>`;
  return `<svg viewBox="-2 -3 ${w + 4} ${h + 6}" role="img" aria-label="Floor plan">
    ${rooms.map(([x, y, rw, rh, name]) => `<rect x="${x}" y="${y}" width="${rw}" height="${rh}"/>${text(x + rw / 2, y + rh / 2, name, 'room')}`).join('')}
    ${marks.map(([x, y, name]) => `<circle cx="${x}" cy="${y}" r="0.55"/>${text(Math.min(w - 2.5, x), y + (y < 1 ? -1 : y > h - 1 ? 2 : -0.9), name, 'mark')}`).join('')}</svg>`;
}

export class HeistBoard {
  // onLaunch(plan), onPick(heist id), onToggle(open). A plan is { approach, crew: { slot: id } }.
  constructor(root, { onLaunch, onPick, onToggle }) {
    Object.assign(this, { root, onLaunch, onPick, onToggle });
    root.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!button) return;
      const { approach, slot, crew, act, heist } = button.dataset;
      if (approach) this.plan.approach = approach;
      if (crew) this.plan.crew[slot] = crew;
      if (heist) this.onPick(heist);
      else if (act === 'close') this.close();
      else if (act === 'launch') {
        const { plan } = this;
        this.close();
        this.onLaunch({ ...plan });
      } else this.update();
    });
  }

  get open() { return !this.root.hidden; }

  // split(plan) returns { gross, cuts, net }. plan: what was picked last time. tabs: [{ id, name, on }].
  show(heist, plan, split, tabs) {
    Object.assign(this, { heist, split, plan });
    const { approaches, slots } = heist;
    const hire = (slot, [id, c]) => `<button type="button" class="pick hire" data-slot="${slot}" data-crew="${id}">
      ${portrait(id)}<span><b>${c.name}<small>${c.grade}, ${c.cut}% cut</small></b><i>${c.text}</i></span></button>`;
    this.root.innerHTML = `<header><strong>HEIST PLAN: ${heist.name.toUpperCase()}</strong><button type="button" data-act="close">CLOSE</button></header>
      ${tabs.length > 1 ? `<nav>${tabs.map((t, i) => `<button type="button" data-heist="${t.id}" aria-pressed="${t.on}">${i + 1}. ${t.name}</button>`).join('')}</nav>` : ''}
      <div class="columns">
        <section><h3>Target</h3><div class="blueprint">${blueprint(heist.blueprint)}</div><b>${heist.target}</b>
          <p class="take"></p><ul>${heist.intel.map((s) => `<li>${s}</li>`).join('')}</ul></section>
        <section><h3>Approach</h3>${Object.entries(approaches).map(([id, a]) => `<button type="button" class="pick" data-approach="${id}">
          <span class="top">${ICONS[a.icon]}<b>${a.name}<small>${a.tag}</small></b></span>
          <span class="points">${a.points.map((s) => `<i>${s}</i>`).join('')}</span><em>${a.risk}</em></button>`).join('')}</section>
        <section>${slots.map((s) => `<h3>${s.name}</h3><div class="hires${slots.length > 1 ? ' pair' : ''}">${Object.entries(s.crew).map((c) => hire(s.id, c)).join('')}</div>`).join('')}
          <dl></dl><button type="button" class="launch" data-act="launch">LAUNCH HEIST<small></small></button></section>
      </div>`;
    const fresh = this.root.hidden;
    this.root.hidden = false;
    this.update();
    if (fresh) this.onToggle(true);
  }

  update() {
    const { root, plan } = this;
    for (const b of root.querySelectorAll('.pick')) {
      b.setAttribute('aria-pressed', String(b.dataset.crew ? plan.crew[b.dataset.slot] === b.dataset.crew : b.dataset.approach === plan.approach));
    }
    const { gross, cuts, net } = this.split(plan);
    root.querySelector('.launch small').textContent = `Net share ${money(net)}`;
    root.querySelector('.take').textContent = `Estimated take: ${money(gross)}`;
    root.querySelector('dl').innerHTML = `<dt>Estimated gross take</dt><dd>${money(gross)}</dd>
      ${cuts.map(([name, n]) => `<dt>${name}</dt><dd class="minus">−${money(n)}</dd>`).join('')}<dt>Net crew share</dt><dd class="net">${money(net)}</dd>`;
  }

  close() {
    if (!this.open) return;
    this.root.hidden = true;
    this.onToggle(false);
  }
}
