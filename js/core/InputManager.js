// Merges touch, mouse and keyboard into one state. Each on-screen control tracks its own pointer,
// so any combination of fingers works.
const KEYS = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'space', ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyF: 'use', KeyG: 'reset',
  KeyR: 'reload', KeyQ: 'wheel', KeyE: 'focus', Tab: 'crew', KeyV: 'crew', KeyP: 'phone', KeyC: 'crouch', KeyM: 'map',
  Digit1: 'slot1', Digit2: 'slot2', Digit3: 'slot3', Digit4: 'slot4', Digit5: 'slot5', Digit6: 'slot6', Digit7: 'slot7', Digit8: 'slot8',
};
const DEAD_ZONE = 0.12;

export class InputManager {
  constructor(canvas) {
    this.keys = new Set();
    this.held = new Set(); // On-screen buttons currently down.
    this.pressed = new Set();
    this.stick = { x: 0, y: 0 };
    this.wheel = 0; // Steering joystick, -1 (right) to 1 (left).
    this.sprintOn = false;
    this.locked = false; // A cutscene or fade is running: nothing gets through.
    this.look = { x: 0, y: 0 };
    this.lookPointers = new Map();
    this.releases = new Set();

    window.addEventListener('keydown', (e) => {
      const action = KEYS[e.code];
      if (!action || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if (!e.repeat) this.pressed.add(action);
      this.keys.add(action);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(KEYS[e.code]));
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => this.clear());
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    this.bindLook(canvas);
  }

  // Lets go of everything, so nothing sticks after a tab switch or a layout swap.
  clear() {
    this.keys.clear();
    this.held.clear();
    this.pressed.clear();
    this.lookPointers.clear();
    this.sprintOn = false;
    for (const release of this.releases) release();
  }

  // Runs move(event) while a pointer is down on el, and release() when it ends.
  track(el, down, move, release) {
    let id = null;
    const end = (e) => {
      if (e && e.pointerId !== id) return;
      id = null;
      release();
    };
    el.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      e.preventDefault();
      id = e.pointerId;
      el.setPointerCapture(id);
      down(e);
    });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, end);
    this.releases.add(() => { if (id !== null) end(); });
  }

  bindLook(canvas) {
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && this.mouseDown(e, canvas)) return;
      canvas.setPointerCapture(e.pointerId);
      this.lookPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    canvas.addEventListener('pointermove', (e) => {
      if (document.pointerLockElement === canvas) {
        this.look.x += e.movementX * 0.0024;
        this.look.y += e.movementY * 0.0018;
        return;
      }
      const last = this.lookPointers.get(e.pointerId);
      if (!last) return;
      const rate = e.pointerType === 'mouse' ? 0.0045 : 0.0065;
      this.look.x += (e.clientX - last.x) * rate;
      this.look.y += (e.clientY - last.y) * rate * 0.7;
      last.x = e.clientX;
      last.y = e.clientY;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, (e) => {
        this.lookPointers.delete(e.pointerId);
        if (e.pointerType === 'mouse') this.held.delete('fire');
      });
    }
  }

  // Desktop: the first click captures the mouse. After that, left fires and right aims.
  // Returns true when the click needs no drag-to-look. Without capture, dragging still looks around.
  mouseDown(e, canvas) {
    if (e.button === 2) {
      this.pressed.add('ads');
      return true;
    }
    if (e.button !== 0) return true;
    if (document.pointerLockElement === canvas || this.noLock) {
      this.held.add('fire');
      return !this.noLock;
    }
    // Older browsers return nothing. Newer ones reject if the browser refuses.
    Promise.resolve(canvas.requestPointerLock?.()).catch(() => { this.noLock = true; });
    return false;
  }

  releaseMouse() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  get firing() { return !this.locked && this.held.has('fire'); }

  bindButton(el, action) {
    this.track(el, () => {
      el.classList.add('down');
      this.held.add(action);
      this.pressed.add(action);
    }, () => {}, () => {
      el.classList.remove('down');
      this.held.delete(action);
    });
  }

  // Lets a button double as a look area: dragging the thumb while it is held turns the view.
  bindLookPad(el) {
    let last = null;
    el.addEventListener('pointerdown', (e) => { last = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointermove', (e) => {
      if (!last || !el.classList.contains('down')) return;
      this.look.x += (e.clientX - last.x) * 0.0065;
      this.look.y += (e.clientY - last.y) * 0.00455;
      last = { x: e.clientX, y: e.clientY };
    });
  }

  // Reports x and y in -1..1 (y up). lockY keeps the knob on a horizontal line.
  bindStick(el, knob, onChange, lockY = false) {
    const move = (e) => {
      const r = el.getBoundingClientRect();
      const scale = r.width / el.offsetWidth; // The HUD editor can resize sticks.
      const radius = r.width / 2 - (knob.offsetWidth * scale) / 4;
      let x = (e.clientX - r.left - r.width / 2) / radius;
      let y = lockY ? 0 : -(e.clientY - r.top - r.height / 2) / radius;
      const size = Math.hypot(x, y);
      if (size > 1) { x /= size; y /= size; }
      knob.style.transform = `translate(${(x * radius) / scale}px, ${(-y * radius) / scale}px)`;
      const live = Math.min(1, size) < DEAD_ZONE ? 0 : 1;
      onChange(x * live, y * live);
    };
    this.track(el, move, move, () => {
      knob.style.transform = '';
      onChange(0, 0);
    });
  }

  // True once per press.
  take(action) { return this.pressed.delete(action) && !this.locked; }

  axis(positive, negative) { return (this.keys.has(positive) ? 1 : 0) - (this.keys.has(negative) ? 1 : 0); }

  // Camera-relative walking direction.
  getMove(out) {
    out.x = this.stick.x + this.axis('right', 'left');
    out.y = this.stick.y + this.axis('up', 'down');
    if (this.locked) out.x = out.y = 0;
    const size = Math.hypot(out.x, out.y);
    if (size > 1) { out.x /= size; out.y /= size; }
    if (!size) this.sprintOn = false; // Stopping cancels a tapped sprint.
    return out;
  }

  get sprinting() { return this.keys.has('sprint') || this.sprintOn; }

  getDrive(out) {
    const buttons = (this.held.has('steerLeft') ? 1 : 0) - (this.held.has('steerRight') ? 1 : 0);
    out.steer = Math.max(-1, Math.min(1, this.wheel + buttons + this.axis('left', 'right')));
    out.throttle = this.keys.has('up') || this.held.has('gas') ? 1 : 0;
    out.brake = this.keys.has('down') || this.held.has('brake') ? 1 : 0;
    out.handbrake = this.keys.has('space') || this.held.has('handbrake');
    if (this.locked) Object.assign(out, { steer: 0, throttle: 0, brake: 0, handbrake: true });
    return out;
  }

  // Camera drag since the last call.
  takeLook(out) {
    out.x = this.locked ? 0 : this.look.x;
    out.y = this.locked ? 0 : this.look.y;
    this.look.x = 0;
    this.look.y = 0;
    return out;
  }
}
