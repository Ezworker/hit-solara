// Read-only HUD parts: bars, cash, stars, weapon, reticle, subtitles, dispatch and big banners.
// Setters only touch the page when a value changes.
import { ICONS } from './icons.js';

const STARS = 6;

export const STATUS_MARKUP = `
  <div id="focus-tint"></div>
  <div id="hurt"></div>
  <div id="swap"></div>
  <div id="crosshair" hidden>${ICONS.aim}</div>
  <div id="lock" hidden><i></i></div>
  <button id="minimap" type="button" aria-label="Open map"><canvas></canvas></button>
  <div id="bars">
    <div class="bar health" role="meter" aria-label="Health"><i></i></div>
    <div class="bar armor" role="meter" aria-label="Armor"><i></i></div>
    <div class="bar focus" role="meter" aria-label="Focus"><i></i></div>
  </div>
  <div id="status">
    <div class="pill"><div class="line"><span id="cash"></span><button id="who" type="button" aria-label="Switch character"></button></div>
      <div id="stars" aria-label="Wanted level">${'<span>★</span>'.repeat(STARS)}</div></div>
    <button id="weapon" class="glass" type="button" aria-label="Weapons"><span class="icon"></span><b></b></button>
  </div>
  <div id="banners">
    <div id="objective" role="status"></div>
    <div id="dispatch" role="status"><b></b> <span></span></div>
    <div id="progress"><span></span><i><u></u></i></div>
    <div id="district" class="glass" role="status"></div>
    <div id="warning" class="glass" role="alert"></div>
  </div>
  <div id="subtitle" role="status"><b></b> <span></span></div>
  <div id="ending" hidden><strong></strong></div>`;

export class StatusHud {
  constructor(root) {
    const $ = (id) => root.querySelector(`#${id}`);
    this.el = {
      health: root.querySelector('.health i'), armor: root.querySelector('.armor i'), focus: root.querySelector('.focus i'),
      cash: $('cash'), who: $('who'), progress: $('progress'), stars: $('stars'), icon: $('weapon').children[0], ammo: $('weapon').children[1],
      dispatch: $('dispatch'), subtitle: $('subtitle'), district: $('district'), warning: $('warning'), objective: $('objective'),
      ending: $('ending'), crosshair: $('crosshair'), lock: $('lock'), hurt: $('hurt'), swap: $('swap'),
    };
    this.tint = $('focus-tint');
    this.shown = {};
    this.timers = {};
  }

  // Runs apply(value) only when this key's value is new.
  set(key, value, apply) {
    if (this.shown[key] === value) return;
    this.shown[key] = value;
    apply(value);
  }

  setPlayer(state, wanted) {
    const { el } = this;
    for (const key of ['health', 'armor', 'focus']) {
      this.set(key, Math.round(state[key]), (v) => {
        const full = key === 'armor' ? state.maxArmor : 100;
        el[key].style.transform = `scaleX(${v / full})`;
        el[key].parentElement.setAttribute('aria-valuenow', v);
        el[key].parentElement.classList.toggle('low', key === 'health' && v < 30);
      });
    }
    this.set('cash', state.cash, (v) => { el.cash.textContent = `$${v.toLocaleString('en-US')}`; });
    this.set('stars', wanted.stars, (n) => [...el.stars.children].forEach((s, i) => s.classList.toggle('on', i < n)));
    this.set('heat', wanted.state, (s) => { el.stars.dataset.state = s; });
  }

  // crew: [{ letter, active, locked }].
  setCharacter(crew) {
    this.el.who.innerHTML = crew.map(({ letter, active, locked }) => (active ? `<b>[${letter}]</b>` : locked ? `<s>${letter}${ICONS.lock}</s>` : letter)).join(' ');
    this.shown.armor = null; // The bar's full length may differ.
  }

  // What the mission wants right now. null hides it.
  setObjective(text) {
    this.set('objective', text, (v) => {
      if (v) this.el.objective.textContent = v;
      this.el.objective.classList.toggle('show', Boolean(v));
      this.el.objective.closest('#hud').classList.toggle('on-mission', Boolean(v)); // District names stay away.
    });
  }

  // share: 0..1. text null hides the bar.
  setProgress(text, share) {
    this.set('progressText', text, (v) => {
      if (v) this.el.progress.firstElementChild.textContent = v;
      this.el.progress.classList.toggle('show', Boolean(v));
    });
    if (text) this.el.progress.querySelector('u').style.transform = `scaleX(${share.toFixed(3)})`;
  }

  setWeapon(icon, ammo, reloading) {
    this.set('icon', icon, (v) => { this.el.icon.innerHTML = ICONS[v]; });
    this.set('ammo', ammo, (v) => { this.el.ammo.textContent = v; });
    this.set('reloading', reloading, (v) => this.el.ammo.classList.toggle('busy', v));
  }

  // point: screen position of the locked target as fractions, or null.
  setReticle(aiming, point, head, hit) {
    const { crosshair, lock } = this.el;
    this.set('crosshair', aiming && !point, (v) => { crosshair.hidden = !v; });
    this.set('lock', Boolean(point), (v) => { lock.hidden = !v; });
    this.set('head', head, (v) => lock.classList.toggle('head', v));
    this.set('hit', hit, (v) => lock.classList.toggle('hit', v));
    if (point) lock.style.transform = `translate(${(point.x * 100).toFixed(2)}vw, ${(point.y * 100).toFixed(2)}vh)`;
  }

  // Shows an element for a while.
  flashOn(name, seconds) {
    const el = this.el[name];
    el.classList.add('show');
    clearTimeout(this.timers[name]);
    this.timers[name] = setTimeout(() => el.classList.remove('show'), seconds * 1000);
  }

  showDispatch(speaker, text, seconds) {
    this.el.dispatch.children[0].textContent = `${speaker.toUpperCase()}:`;
    this.el.dispatch.children[1].textContent = text;
    this.flashOn('dispatch', seconds);
  }

  showSubtitle(speaker, text, seconds) {
    this.el.subtitle.children[0].textContent = `${speaker}:`;
    this.el.subtitle.children[1].textContent = text;
    this.flashOn('subtitle', seconds);
  }

  // Gone at once, without the usual fade, so old lines never show over a new scene.
  hideSubtitle() {
    for (const name of ['subtitle', 'dispatch']) {
      const el = this.el[name];
      clearTimeout(this.timers[name]);
      el.style.transition = 'none';
      el.classList.remove('show');
      for (const part of el.children) part.textContent = '';
      void el.offsetWidth;
      el.style.transition = '';
    }
  }

  // A blink of light when the player changes bodies.
  showSwap() {
    this.el.swap.classList.remove('show');
    void this.el.swap.offsetWidth;
    this.flashOn('swap', 0.5);
  }

  showDistrict(name) {
    this.el.district.textContent = name;
    this.flashOn('district', 2.6);
  }

  setWarning(text) {
    this.set('warning', text, (v) => {
      if (v) this.el.warning.textContent = v;
      this.el.warning.classList.toggle('show', Boolean(v));
    });
  }

  showHurt() {
    this.flashOn('hurt', 0.18);
  }

  // kind: 'wasted' or 'busted'.
  showEnding(kind) {
    const { ending } = this.el;
    ending.firstElementChild.textContent = kind.toUpperCase();
    ending.className = kind;
    ending.hidden = false;
  }

  hideEnding() {
    this.el.ending.hidden = true;
  }
}
