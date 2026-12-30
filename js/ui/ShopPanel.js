// Dark-glass panel for garages, gun shops and safehouses: a list on the left, details and a buy button
// beside it. Selecting and buying are separate taps, so nothing is bought by accident.
import { ICONS } from './icons.js';

const money = (n) => `$${n.toLocaleString('en-US')}`;

export class ShopPanel {
  constructor(root) {
    this.root = root;
    root.innerHTML = `<header><button type="button" class="leave">LEAVE</button><strong></strong><span class="cash"></span></header>
      <div class="rows" role="listbox"></div><div class="detail"></div>`;
    [this.leave, this.title, this.cash] = root.querySelector('header').children;
    this.list = root.querySelector('.rows');
    this.detail = root.querySelector('.detail');
    this.picked = null;
    this.leave.addEventListener('click', () => this.onClose());
  }

  get open() { return !this.root.hidden; }

  // rows: [{ id, icon, label, price, tag, text, verb, disabled, stats: { name: 0..1 }, swatches: [{ name, color }], selected }].
  show({ title, cash, rows, onBuy, onClose }) {
    Object.assign(this, { rows, onBuy, onClose });
    this.root.hidden = false;
    this.root.parentElement.classList.add('shopping'); // Clears the controls out of the way.
    this.title.textContent = title;
    this.cash.textContent = money(cash);
    this.message = '';
    if (!rows.some((r) => r.id === this.picked)) this.picked = (rows.find((r) => !r.disabled) ?? rows[0]).id;
    this.list.replaceChildren(...rows.map((row) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'option');
      button.dataset.id = row.id;
      button.innerHTML = `<span class="icon">${ICONS[row.icon]}</span><span class="label"></span><b></b>`;
      button.querySelector('.label').textContent = row.label;
      button.lastElementChild.textContent = row.price === undefined ? row.tag ?? '' : money(row.price);
      button.classList.toggle('owned', Boolean(row.disabled));
      button.addEventListener('click', () => this.pick(row.id));
      return button;
    }));
    this.pick(this.picked);
  }

  hide() {
    this.root.hidden = true;
    this.root.parentElement.classList.remove('shopping');
    this.picked = null;
  }

  // One line of feedback under the button.
  note(text) {
    const line = this.detail.querySelector('.note');
    if (line) line.textContent = text;
  }

  pick(id) {
    this.picked = id;
    const row = this.rows.find((r) => r.id === id);
    for (const b of this.list.children) b.setAttribute('aria-selected', String(b.dataset.id === id));
    const { detail } = this;
    detail.innerHTML = `<div class="art">${ICONS[row.icon]}</div><strong></strong><p></p><div class="extra"></div><button type="button" class="buy"></button><p class="note" role="status"></p>`;
    detail.querySelector('strong').textContent = row.label;
    detail.querySelector('p').textContent = row.text;
    const extra = detail.querySelector('.extra');
    let choice = Math.max(0, row.selected ?? 0);
    if (row.swatches) {
      extra.className = 'extra swatches';
      row.swatches.forEach(({ name, color }, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.innerHTML = `<i style="background:${color}"></i><small></small>`;
        b.lastElementChild.textContent = name;
        b.setAttribute('aria-pressed', String(i === choice));
        b.addEventListener('click', () => {
          choice = i;
          [...extra.children].forEach((c, k) => c.setAttribute('aria-pressed', String(k === i)));
        });
        extra.append(b);
      });
    } else if (row.stats) {
      extra.innerHTML = Object.entries(row.stats).map(([name, v]) => (
        `<div class="stat"><span>${name}</span><i><u style="transform:scaleX(${Math.max(0.04, v).toFixed(2)})"></u></i></div>`)).join('');
    }
    const buy = detail.querySelector('.buy');
    buy.textContent = row.disabled ? row.tag : row.price === undefined ? row.verb : `${row.verb} ${money(row.price)}`;
    buy.disabled = Boolean(row.disabled);
    buy.addEventListener('click', () => this.onBuy(row, choice));
  }
}
