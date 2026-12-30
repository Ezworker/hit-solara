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
  // onLaunch(plan), onToggle(open). A plan is { approach, crew }.
  constructor(root, { onLaunch, onToggle }) {
    Object.assign(this, { root, onLaunch, onToggle });
    root.addEventListener('click', (e) => {
      const button = e.target.closest('button');
      if (!button) return;
      const { approach, crew, act } = button.dataset;
      if (approach) this.plan.approach = approach;
      if (crew) this.plan.crew = crew;
      if (act === 'close') this.close();
      else if (act === 'launch') {
        const { plan } = this;
        this.close();
        this.onLaunch({ ...plan });
      } else this.update();
    });
  }

  get open() { return !this.root.hidden; }

  // split(plan) returns { gross, cut, net }. plan: what was picked last time.
  show(heist, plan, split) {
    Object.assign(this, { heist, split, plan: { ...plan } });
    const { approaches, crew } = heist;
    this.root.innerHTML = `<header><strong>HEIST PLAN: ${heist.name.toUpperCase()}</strong><button type="button" data-act="close">CLOSE</button></header>
      <div class="columns">
        <section><h3>Target</h3><div class="blueprint">${blueprint(heist.blueprint)}</div><b>${heist.target}</b>
          <p class="take"></p><ul>${heist.intel.map((s) => `<li>${s}</li>`).join('')}</ul></section>
        <section><h3>Approach</h3>${Object.entries(approaches).map(([id, a]) => `<button type="button" class="pick" data-approach="${id}">
          <span class="top">${ICONS[a.icon]}<b>${a.name}<small>${a.tag}</small></b></span>
          <span class="points">${a.points.map((s) => `<i>${s}</i>`).join('')}</span><em>${a.risk}</em></button>`).join('')}</section>
        <section><h3>Support crew: ${heist.slot}</h3>${Object.entries(crew).map(([id, c]) => `<button type="button" class="pick hire" data-crew="${id}">
          ${portrait(id)}<span><b>${c.name}<small>${c.grade}, ${c.cut}% cut</small></b><i>${c.text}</i></span></button>`).join('')}
          <dl></dl><button type="button" class="launch" data-act="launch">LAUNCH HEIST</button></section>
      </div>`;
    this.root.hidden = false;
    this.update();
    this.onToggle(true);
  }

  update() {
    const { root, plan, heist } = this;
    for (const b of root.querySelectorAll('.pick')) {
      b.setAttribute('aria-pressed', String(b.dataset.approach === plan.approach || b.dataset.crew === plan.crew));
    }
    const { gross, cut, net } = this.split(plan);
    root.querySelector('.take').textContent = `Estimated take: ${money(gross)}`;
    root.querySelector('dl').innerHTML = `<dt>Estimated gross take</dt><dd>${money(gross)}</dd>
      <dt>${heist.crew[plan.crew].name}'s cut (${heist.crew[plan.crew].cut}%)</dt><dd class="minus">−${money(cut)}</dd><dt>Net crew share</dt><dd class="net">${money(net)}</dd>`;
  }

  close() {
    if (!this.open) return;
    this.root.hidden = true;
    this.onToggle(false);
  }
}
