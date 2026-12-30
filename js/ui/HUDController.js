// Builds the touch HUD, binds its controls, and swaps it between on-foot and driving layouts.
import { ICONS } from './icons.js';
import { ControlsGuide } from './ControlsGuide.js';
import { CrewWheel } from './CrewWheel.js';
import { HUDEditor } from './HUDEditor.js';
import { ShopPanel } from './ShopPanel.js';
import { STATUS_MARKUP, StatusHud } from './StatusHud.js';
import { TutorialHints } from './TutorialHints.js';
import { WeaponWheel } from './WeaponWheel.js';

const KEYS = { steer: 'hitSolara.steerMode', quality: 'hitSolara.graphics', banner: 'hitSolara.bannerPosition', hints: 'hitSolara.hints', time: 'hitSolara.timeOfDay', haze: 'hitSolara.haze', bloom: 'hitSolara.bloom' };
const TIMES = { dynamic: 'Dynamic', golden: 'Golden Hour', noon: 'Noon', night: 'Night' };

const pad = (id, icon, label, classes = 'round') => `<button id="btn-${id}" class="pad glass ${classes}" type="button" aria-label="${label}">${ICONS[icon]}<small>${label}</small></button>`;

const MARKUP = `
  ${STATUS_MARKUP}
  <div class="foot-only">
    <div id="move-stick" class="stick glass"><div class="knob"></div></div>
    ${pad('crouch', 'crouch', 'Crouch')}
    <button id="btn-use" class="pad glass wide accent" type="button" hidden>ENTER</button>
    ${pad('fire', 'fire', 'Fire', 'round big accent')}
    ${pad('ads', 'aim', 'Aim')}
    ${pad('sprint', 'sprint', 'Sprint')}
    ${pad('jump', 'jump', 'Jump')}
    ${pad('wheel', 'wheel', 'Weapons', 'round small')}
    ${pad('reload', 'reload', 'Reload', 'round small')}
  </div>
  <div class="drive-only">
    <div class="steer-buttons">
      <button id="btn-left" class="pad glass" type="button" aria-label="Steer left">${ICONS.arrow}</button>
      <button id="btn-right" class="pad glass" type="button" aria-label="Steer right">${ICONS.arrow}</button>
    </div>
    <div id="steer-stick" class="stick glass"><div class="knob"></div></div>
    <div id="speedo" class="glass"><strong>0</strong><span>MPH</span></div>
    <button id="btn-exit" class="pad glass wide" type="button">EXIT</button>
    <button id="btn-handbrake" class="pad glass round" type="button">HAND<br>BRAKE</button>
    <button id="btn-brake" class="pad glass pedal" type="button">BRAKE</button>
    <button id="btn-gas" class="pad glass pedal accent" type="button">GAS</button>
    ${pad('driveby', 'fire', 'Fire', 'round accent')}
  </div>
  ${pad('focus', 'eye', 'Focus')}
  <div id="wheel-root" hidden></div>
  <div id="crew-root" hidden></div>
  <div id="full-map" hidden><canvas></canvas><button class="glass close" type="button">CLOSE</button><p class="map-note" role="status"></p>
    <div class="zoom"><button class="glass" type="button" data-zoom="in" aria-label="Zoom in">+</button><button class="glass" type="button" data-zoom="out" aria-label="Zoom out">−</button><button class="glass" type="button" data-zoom="reset">Reset</button></div>
    <div class="legend"><p>Tap: set or clear waypoint. Pinch or scroll: zoom. Drag: pan.</p>
      <span class="story">★ Next mission</span><span class="safehouse">${ICONS.house}Safehouse</span><span class="garage">${ICONS.garage}Garage</span><span class="guns">${ICONS.pistol}Gun shop</span><span class="store">${ICONS.cart}Store</span></div></div>
  <div id="shop" class="glass" hidden></div>
  <div id="phone" hidden></div>
  <div id="hud-editor" hidden></div>
  <div id="heist-board" role="dialog" aria-label="Heist planning board" hidden></div>
  <div id="guide" class="glass" role="dialog" aria-label="Controls guide" hidden></div>
  <button id="phone-toggle" class="glass menu-toggle" type="button" aria-label="Burner phone">${ICONS.mobile}</button>
  <button id="more-toggle" class="glass menu-toggle" type="button" aria-expanded="false" aria-label="Menu">≡</button>
  <div id="more" hidden>
    <button id="fs-toggle" class="glass menu-toggle" type="button" aria-label="Fullscreen" aria-pressed="false">FS</button>
    <button id="dev-toggle" class="glass menu-toggle" type="button" aria-expanded="false">DEV</button>
    <button id="set-toggle" class="glass menu-toggle" type="button" aria-expanded="false">SET</button>
  </div>
  <section id="set-panel" class="glass menu" aria-label="Settings" hidden>
    <strong>Steering</strong>
    <div class="row"><button type="button" data-steer="buttons">L/R Buttons</button><button type="button" data-steer="stick">Steer Joystick</button></div>
    <strong>Graphics</strong>
    <div id="qualities" class="row"></div>
    <div class="row"><button type="button" data-switch="haze">Fog &amp; Haze: <b></b></button><button type="button" data-switch="bloom">Bloom: <b></b></button></div>
    <strong>Time of Day</strong>
    <div class="row times">${Object.entries(TIMES).map(([id, name]) => `<button type="button" data-time="${id}">${name}</button>`).join('')}</div>
    <strong>Subtitles and banners</strong>
    <div class="row"><button type="button" data-banner="bottom">Bottom</button><button type="button" data-banner="top">Top</button></div>
    <strong>Tutorial hints</strong>
    <div class="row"><button type="button" data-hints="on">On</button><button type="button" data-hints="off">Off</button></div>
    <div class="row"><button id="btn-customize" type="button">Customize HUD</button><button id="btn-guide" type="button">Controls guide</button></div>
  </section>
  <section id="dev-panel" class="glass menu" aria-label="Dev tools" hidden>
    <strong>Teleport</strong>
    <div id="teleports" class="grid five"></div>
    <strong>Test</strong>
    <div id="dev-actions" class="grid"></div>
    <strong>Missions</strong>
    <div id="dev-jumps" class="grid ten"></div>
    <div id="dev-missions" class="grid"></div>
  </section>`;

const BUTTONS = [
  ['use', 'use'], ['exit', 'use'], ['jump', 'space'], ['sprint', 'sprintTap'], ['crouch', 'crouch'],
  ['left', 'steerLeft'], ['right', 'steerRight'], ['gas', 'gas'], ['brake', 'brake'], ['handbrake', 'handbrake'],
  ['fire', 'fire'], ['driveby', 'fire'], ['ads', 'ads'], ['reload', 'reload'], ['focus', 'focus'],
];

// Storage is blocked in some private modes. Settings then last for one visit.
function load(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch { /* See load(). */ }
}

export class HUDController extends StatusHud {
  // devActions, devJumps and devMissions: { label: handler } for the DEV menu.
  constructor(root, input, { districts, graphics, slots, crew, devActions, devJumps, devMissions, onTeleport, onQuality, onLook, onMessage }) {
    root.innerHTML = MARKUP;
    super(root);
    this.root = root;
    this.input = input;
    const $ = (id) => document.getElementById(id);
    Object.assign(this.el, {
      use: $('btn-use'), sprint: $('btn-sprint'), crouch: $('btn-crouch'), ads: $('btn-ads'), eye: $('btn-focus'), reload: $('btn-reload'),
      speed: $('speedo').firstElementChild, unit: $('speedo').lastElementChild,
    });
    this.flash = onMessage;
    this.onWheel = () => {}; // Set by main.js, as are wheel.contents and wheel.onPick.

    for (const [id, action] of BUTTONS) input.bindButton($(`btn-${id}`), action);
    // The thumb that fires can also steer the view.
    for (const id of ['btn-fire', 'btn-driveby']) input.bindLookPad($(id));
    const move = $('move-stick');
    const steer = $('steer-stick');
    input.bindStick(move, move.firstElementChild, (x, y) => { input.stick.x = x; input.stick.y = y; });
    input.bindStick(steer, steer.firstElementChild, (x) => { input.wheel = -x; }, true);

    this.wheel = new WeaponWheel($('wheel-root'), slots, { onPick: (slot) => this.onPick?.(slot), onToggle: (open) => this.onWheel(open) });
    this.wheel.bindHold($('btn-wheel'));
    this.wheel.bindHold($('weapon'));
    this.crewWheel = new CrewWheel($('crew-root'), crew, { onPick: (id) => this.onCrew?.(id), onToggle: (open) => this.onWheel(open) });
    this.crewWheel.bindHold($('who'));
    this.shop = new ShopPanel($('shop'));
    this.editor = new HUDEditor(this, $('hud-editor'), { onOpen: () => this.onEditor(true), onClose: () => this.onEditor(false), onMessage });
    this.hints = new TutorialHints(root);
    this.guide = new ControlsGuide($('guide'), (open) => this.onGuide?.(open));
    $('btn-guide').addEventListener('click', () => { this.closeMore(); this.guide.show(); });
    this.onEditor = () => {}; // Set by Sandbox.js, as are phone, onCrew, onGuide and crewWheel.contents.
    $('btn-customize').addEventListener('click', () => { this.closeMore(); this.editor.open(); });
    $('phone-toggle').addEventListener('click', () => this.phone.toggle());

    $('more-toggle').addEventListener('click', () => {
      if (!$('more').hidden) {
        this.closeMore();
        return;
      }
      $('more').hidden = false;
      $('more-toggle').setAttribute('aria-expanded', 'true');
      root.classList.add('menu-open'); // Toasts step aside while the menu is out.
    });
    this.menus = [];
    this.bindMenu($('set-toggle'), $('set-panel'));
    this.bindMenu($('dev-toggle'), $('dev-panel'));
    this.bindFullscreen($('fs-toggle'), onMessage);

    const add = (parent, label, action) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', action);
      parent.append(button);
      return button;
    };
    for (const { id, name } of districts) add($('teleports'), name, () => { this.closeMenus(); onTeleport(id); });
    for (const [label, action] of Object.entries(devActions)) add($('dev-actions'), label, action);
    for (const [label, action] of Object.entries(devJumps)) add($('dev-jumps'), label, () => { this.closeMore(); action(); }).setAttribute('aria-label', `Jump to mission ${label}`);
    for (const [label, action] of Object.entries(devMissions)) add($('dev-missions'), label, () => { this.closeMore(); action(); });
    for (const [level, { label }] of Object.entries(graphics.levels)) add($('qualities'), label, () => this.choose('quality', level)).dataset.quality = level;
    for (const b of root.querySelectorAll('[data-steer]')) b.addEventListener('click', () => this.choose('steer', b.dataset.steer));
    for (const b of root.querySelectorAll('[data-banner]')) b.addEventListener('click', () => this.choose('banner', b.dataset.banner));
    for (const b of root.querySelectorAll('[data-hints]')) b.addEventListener('click', () => this.choose('hints', b.dataset.hints));

    for (const b of root.querySelectorAll('[data-time]')) b.addEventListener('click', () => this.choose('time', b.dataset.time));
    for (const b of root.querySelectorAll('[data-switch]')) b.addEventListener('click', () => this.choose(b.dataset.switch, root.dataset[b.dataset.switch] === 'on' ? 'off' : 'on'));

    this.onLook = onLook;
    this.onQuality = (level) => onQuality(graphics.levels[level]);
    const saved = load(KEYS.quality);
    this.choose('quality', graphics.levels[saved] ? saved : graphics.default);
    this.choose('steer', load(KEYS.steer) === 'stick' ? 'stick' : 'buttons');
    this.choose('banner', load(KEYS.banner) === 'top' ? 'top' : 'bottom');
    this.choose('hints', load(KEYS.hints) === 'off' ? 'off' : 'on');
    this.choose('time', Object.hasOwn(TIMES, load(KEYS.time) ?? '') ? load(KEYS.time) : 'dynamic');
    for (const key of ['haze', 'bloom']) this.choose(key, load(KEYS[key]) === 'off' ? 'off' : 'on');
    this.setDriving(null);
  }

  // Applies and remembers one setting: any key of KEYS.
  choose(setting, value) {
    this.input.clear();
    for (const b of this.root.querySelectorAll(`button[data-${setting}]`)) b.setAttribute('aria-pressed', String(b.dataset[setting] === value));
    this.root.dataset[setting] = value;
    save(KEYS[setting], value);
    if (setting === 'quality') this.onQuality(value);
    if (['time', 'haze', 'bloom'].includes(setting)) this.onLook(setting, value);
    const toggle = this.root.querySelector(`[data-switch="${setting}"]`);
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(value === 'on'));
      toggle.lastElementChild.textContent = value === 'on' ? 'On' : 'Off';
    }
    if (setting === 'hints') this.hints.setEnabled(value === 'on');
  }

  bindFullscreen(button, onMessage) {
    const page = document.documentElement;
    button.addEventListener('click', async () => {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      try {
        await page.requestFullscreen({ navigationUI: 'hide' });
      } catch { // Missing on iPhone, or refused by the browser.
        onMessage('No fullscreen here: add the game to your home screen');
        return;
      }
      try {
        await screen.orientation.lock('landscape');
      } catch { /* Desktop and some phones cannot lock. Fullscreen still works. */ }
    });
    document.addEventListener('fullscreenchange', () => {
      button.setAttribute('aria-pressed', String(Boolean(document.fullscreenElement)));
    });
  }

  bindMenu(toggle, panel) {
    this.menus.push({ toggle, panel });
    toggle.addEventListener('click', () => {
      const open = panel.hidden;
      this.closeMenus();
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
    });
  }

  // A mission wants the player to call someone: the phone button pulses gold.
  // who: a contact, or 'call' for someone ringing in.
  setCalling(on, who = 'lou') {
    document.getElementById('phone-toggle').classList.toggle('calling', on);
    this.phone?.setCalling(on, who);
  }

  closeMore() {
    document.getElementById('more').hidden = true;
    document.getElementById('more-toggle').setAttribute('aria-expanded', 'false');
    this.root.classList.remove('menu-open');
    this.closeMenus();
  }

  closeMenus() {
    for (const { toggle, panel } of this.menus) {
      panel.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
    }
  }

  closeOverlays() {
    this.closeMore();
    this.guide.close();
    this.heistBoard?.close();
    this.wheel.close();
    this.crewWheel.close();
    this.phone?.close();
    this.minimap?.close();
  }

  // vehicle: the one being driven, or null on foot.
  setDriving(vehicle) {
    this.input.clear();
    this.wheel.close();
    this.crewWheel.close();
    this.root.dataset.mode = vehicle ? 'drive' : 'foot';
    this.editor.apply(this.root.dataset.mode);
    this.root.dataset.kind = vehicle?.isBoat ? 'boat' : 'car';
    this.perSecond = vehicle?.isBoat ? 1.944 : 2.237;
    this.el.unit.textContent = vehicle?.isBoat ? 'KTS' : 'MPH';
  }

  setSpeed(metresPerSecond) {
    this.set('speed', Math.round(Math.abs(metresPerSecond) * this.perSecond), (v) => { this.el.speed.textContent = v; });
  }

  // name of the car in reach, or null.
  setNearbyVehicle(name) {
    this.set('use', name, (v) => {
      this.el.use.hidden = !v;
      if (v) this.el.use.textContent = `ENTER ${v}`;
    });
  }

  setToggles({ sprint, crouch, ads, focus, detonate }) {
    const light = (key, el, on) => this.set(key, on, (v) => el.classList.toggle('active', v));
    light('sprint', this.el.sprint, sprint);
    light('crouch', this.el.crouch, crouch);
    light('ads', this.el.ads, ads);
    light('eye', this.el.eye, focus);
    this.set('detonate', detonate, (v) => {
      this.el.reload.classList.toggle('active', v);
      this.el.reload.lastElementChild.textContent = v ? 'Boom' : 'Reload';
    });
  }

  // combat: CombatSystem.
  setCombat(combat, state, wanted, focus) {
    const id = combat.active;
    const { kind, reload } = combat.spec(id);
    const { mag, reserve } = combat.owned.get(id);
    const ammo = kind === 'melee' ? '' : kind === 'throw' ? `x${mag + reserve}` : `${mag}/${reserve}`;
    this.setPlayer(state, wanted);
    this.setWeapon(id, combat.reloading > 0 ? 'RELOADING' : ammo, Boolean(reload) && combat.reloading > 0);
    this.focusOn = focus.active;
  }
}
