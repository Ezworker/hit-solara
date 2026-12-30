// Permanent on-screen error console, so the game can be debugged on a phone.
const MAX_ENTRIES = 100;

const toggle = document.getElementById('err-toggle');
const panel = document.getElementById('err-panel');
const log = document.getElementById('err-log');

let total = 0;
let last = null; // { text, count, el }

function describe(value) {
  if (!(value instanceof Error)) return String(value);
  const title = `${value.name}: ${value.message}`;
  const stack = value.stack || '';
  // Safari and Firefox stacks leave out the message.
  return stack.includes(value.message) ? stack : `${title}\n${stack}`;
}

function updateToggle() {
  toggle.textContent = total ? `ERR ${total > 99 ? '99+' : total}` : 'ERR';
  toggle.classList.toggle('has-errors', total > 0);
}

export function logError(...values) {
  const text = values.map(describe).join(' ');
  total++;
  updateToggle();

  // An error thrown every frame becomes one counted entry, not a flood.
  if (last?.text === text) {
    last.count++;
    last.el.textContent = `(x${last.count}) ${text}`;
    return;
  }

  const el = document.createElement('pre');
  el.className = 'err-entry';
  el.textContent = text;
  log.prepend(el);
  if (log.childElementCount > MAX_ENTRIES) log.lastElementChild.remove();
  last = { text, count: 1, el };
}

export function installErrorConsole() {
  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
  });

  document.getElementById('err-clear').addEventListener('click', () => {
    log.replaceChildren();
    total = 0;
    last = null;
    updateToggle();
  });

  window.onerror = (message, source, line, column, error) => {
    logError(error instanceof Error ? error : `${message}\n${source}:${line}:${column}`);
  };

  window.addEventListener('unhandledrejection', (event) => {
    logError('Unhandled rejection:', event.reason);
  });

  // Three.js reports shader and WebGL failures through console.error only.
  const consoleError = console.error.bind(console);
  console.error = (...args) => {
    consoleError(...args);
    logError(...args);
  };
}
