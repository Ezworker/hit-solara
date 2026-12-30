// A one-screen reminder of every control, opened from SET.
const ROWS = {
  'On foot': [
    ['Move / look', 'Left stick / drag right side', 'WASD / mouse'], ['Aim, then drag up for the head', 'Aim', 'Right click'], ['Fire', 'Fire (drag to steer)', 'Left click'],
    ['Weapon wheel', 'Hold Weapons, or tap the gun', 'Q, 1 to 8'], ['Focus Mode', 'Eye', 'E'], ['Sprint, jump, crouch', 'Their buttons', 'Shift, Space, C'], ['Reload / set off C4', 'Reload', 'R'],
  ],
  Driving: [
    ['Get in and out', 'Enter / Exit', 'F'], ['Steer, gas, brake', 'Arrows, Gas, Brake', 'WASD'], ['Drift', 'Hand brake + steer', 'Space'], ['Shoot from the car', 'Drive-by', 'Left click'], ['Flip the car back', 'DEV: Reset / flip car', 'G'],
  ],
  Anywhere: [
    ['Switch character', 'Hold or tap [M] E R', 'Tab or V'], ['Phone and missions', 'Phone', 'P'], ['Map and GPS', 'Tap the minimap', 'M'], ['Lose the police', 'Break line of sight, stay out of the blue cones, or respray', ''],
  ],
};

export class ControlsGuide {
  // onToggle(open) runs when it opens or closes.
  constructor(root, onToggle) {
    Object.assign(this, { root, onToggle });
    const row = ([what, touch, keys]) => `<tr><th>${what}</th><td>${touch}</td><td>${keys}</td></tr>`;
    root.innerHTML = `<header><strong>Controls guide</strong><button type="button">CLOSE</button></header><div class="scroll"><table>
      <thead><tr><th></th><td>Touch</td><td>Keyboard</td></tr></thead>
      ${Object.entries(ROWS).map(([name, rows]) => `<tbody><tr><th colspan="3" class="group">${name}</th></tr>${rows.map(row).join('')}</tbody>`).join('')}</table></div>`;
    root.querySelector('button').addEventListener('click', () => this.close());
  }

  show() {
    this.root.hidden = false;
    this.onToggle(true);
  }

  close() {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.onToggle(false);
  }
}
