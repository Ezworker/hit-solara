// Builds the touch HUD and swaps it between on-foot and driving layouts.
const STEER_KEY = 'hitSolara.steerMode';
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 4 6 12l10 8z"/></svg>';

const MARKUP = `
  <div class="foot-only">
    <div id="move-stick" class="stick glass"><div class="knob"></div></div>
    <button id="btn-use" class="pad glass wide accent" type="button" hidden>ENTER</button>
    <button id="btn-sprint" class="pad glass round" type="button">SPRINT</button>
    <button id="btn-jump" class="pad glass round" type="button">JUMP</button>
  </div>
  <div class="drive-only">
    <div class="steer-buttons">
      <button id="btn-left" class="pad glass" type="button" aria-label="Steer left">${ARROW}</button>
      <button id="btn-right" class="pad glass" type="button" aria-label="Steer right">${ARROW}</button>
    </div>
    <div id="steer-stick" class="stick glass"><div class="knob"></div></div>
    <div id="speedo" class="glass"><strong>0</strong><span>MPH</span></div>
    <button id="btn-exit" class="pad glass wide" type="button">EXIT</button>
    <button id="btn-handbrake" class="pad glass round" type="button">HAND<br>BRAKE</button>
    <button id="btn-brake" class="pad glass pedal" type="button">BRAKE</button>
    <button id="btn-gas" class="pad glass pedal accent" type="button">GAS</button>
  </div>
  <div id="district" class="glass" role="status"></div>
  <div id="warning" class="glass" role="alert"></div>
  <button id="dev-toggle" class="glass menu-toggle" type="button" aria-expanded="false">DEV</button>
  <button id="set-toggle" class="glass menu-toggle" type="button" aria-expanded="false">SET</button>
  <section id="set-panel" class="glass menu" aria-label="Settings" hidden>
    <strong>Steering</strong>
    <button type="button" data-steer="buttons">L/R Buttons</button>
    <button type="button" data-steer="stick">Steer Joystick</button>
  </section>
  <section id="dev-panel" class="glass menu" aria-label="Dev teleport" hidden>
    <strong>Teleport</strong>
    <div id="teleports"></div>
    <button id="btn-reset" type="button">Reset / flip car</button>
  </section>`;

function readSteerMode() {
  try {
    return localStorage.getItem(STEER_KEY) === 'stick' ? 'stick' : 'buttons';
  } catch {
    return 'buttons'; // Storage is blocked in some private modes.
  }
}

export class HUDController {
  constructor(root, input, districts, { onTeleport, onReset }) {
    this.root = root;
    this.input = input;
    root.innerHTML = MARKUP;
    const $ = (id) => document.getElementById(id);
    this.el = {
      use: $('btn-use'), sprint: $('btn-sprint'), speed: $('speedo').firstElementChild,
      district: $('district'), warning: $('warning'),
    };
    this.shown = { mph: -1, use: null, sprint: false, warning: null };

    for (const [id, action] of [['btn-use', 'use'], ['btn-exit', 'use'], ['btn-jump', 'space'], ['btn-sprint', 'sprintTap'],
      ['btn-left', 'steerLeft'], ['btn-right', 'steerRight'], ['btn-gas', 'gas'], ['btn-brake', 'brake'], ['btn-handbrake', 'handbrake']]) {
      input.bindButton($(id), action);
    }
    const move = $('move-stick');
    const steer = $('steer-stick');
    input.bindStick(move, move.firstElementChild, (x, y) => { input.stick.x = x; input.stick.y = y; });
    input.bindStick(steer, steer.firstElementChild, (x) => { input.wheel = -x; }, true);

    this.bindMenu($('set-toggle'), $('set-panel'));
    this.bindMenu($('dev-toggle'), $('dev-panel'));
    for (const button of $('set-panel').querySelectorAll('[data-steer]')) {
      button.addEventListener('click', () => this.setSteerMode(button.dataset.steer));
    }
    for (const { id, name } of districts) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      button.addEventListener('click', () => { this.closeMenus(); onTeleport(id); });
      $('teleports').append(button);
    }
    $('btn-reset').addEventListener('click', () => { this.closeMenus(); onReset(); });

    this.setSteerMode(readSteerMode());
    this.setDriving(false);
  }

  bindMenu(toggle, panel) {
    this.menus ??= [];
    this.menus.push({ toggle, panel });
    toggle.addEventListener('click', () => {
      const open = panel.hidden;
      this.closeMenus();
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
    });
  }

  closeMenus() {
    for (const { toggle, panel } of this.menus) {
      panel.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
    }
  }

  setSteerMode(mode) {
    this.input.clear();
    this.root.dataset.steer = mode;
    for (const b of this.root.querySelectorAll('[data-steer]')) b.setAttribute('aria-pressed', String(b.dataset.steer === mode));
    try {
      localStorage.setItem(STEER_KEY, mode);
    } catch { /* Storage is blocked: the choice lasts for this visit only. */ }
  }

  setDriving(driving) {
    this.input.clear();
    this.root.dataset.mode = driving ? 'drive' : 'foot';
  }

  setSpeed(metresPerSecond) {
    const mph = Math.round(Math.abs(metresPerSecond) * 2.237);
    if (mph === this.shown.mph) return;
    this.shown.mph = mph;
    this.el.speed.textContent = mph;
  }

  // name of the car in reach, or null.
  setNearbyVehicle(name) {
    if (name === this.shown.use) return;
    this.shown.use = name;
    this.el.use.hidden = !name;
    if (name) this.el.use.textContent = `ENTER ${name}`;
  }

  setSprint(on) {
    if (on === this.shown.sprint) return;
    this.shown.sprint = on;
    this.el.sprint.classList.toggle('active', on);
  }

  setWarning(text) {
    if (text === this.shown.warning) return;
    this.shown.warning = text;
    if (text) this.el.warning.textContent = text;
    this.el.warning.classList.toggle('show', Boolean(text));
  }

  showDistrict(name) {
    this.el.district.textContent = name;
    this.el.district.classList.add('show');
    clearTimeout(this.districtTimer);
    this.districtTimer = setTimeout(() => this.el.district.classList.remove('show'), 2600);
  }
}
