// Everything held in a hand. The grip is at the origin, the barrel runs along +Z.
const [STEEL, DARK, BLACK, POLYMER, WOOD] = ['#5a5f66', '#33363b', '#1b1d20', '#24262a', '#6b4a30'];

const barrel = (w, y, z0, z1, r, color = DARK, x = 0) => w.tube([x, y, z0], [x, y, z1], r, r, color, { sides: 7 });
const grip = (w, color = POLYMER, z = 0) => w.box(0, -0.13, z - 0.012, 0.036, 0.14, 0.055, color, { slope: 0.012, bevel: 0.009, bottom: true });
function trigger(w, z = 0.055) {
  w.box(0, -0.035, z, 0.012, 0.008, 0.07, BLACK, { bevel: 0, bottom: true });
  w.box(0, -0.035, z + 0.034, 0.012, 0.045, 0.008, BLACK, { bevel: 0 });
  w.box(0, -0.018, z - 0.004, 0.008, 0.026, 0.01, STEEL, { bevel: 0 });
}
const magazine = (w, z, h, d = 0.05, slope = 0) => w.box(0, -h, z, 0.03, h + 0.01, d, BLACK, { slope, bevel: 0.007, bottom: true });
const sights = (w, y, z0, z1) => { for (const z of [z0, z1]) w.box(0, y, z, 0.008, 0.018, 0.012, BLACK, { bevel: 0 }); };

export const WEAPONS = {
  weapon_wrench(w) {
    w.box(0, -0.02, 0.17, 0.028, 0.036, 0.42, '#9aa1a8', { bevel: 0.01, bottom: true });
    w.box(0, -0.028, 0.02, 0.036, 0.05, 0.13, '#a5312a', { bevel: 0.012, bottom: true });
    w.box(0, -0.05, 0.4, 0.04, 0.1, 0.07, '#b9bfc5', { bevel: 0.012, bottom: true });
    for (const y of [-0.055, 0.032]) w.box(0, y, 0.45, 0.036, 0.024, 0.07, '#b9bfc5', { bevel: 0.007, bottom: true });
  },
  weapon_baton(w) {
    w.tube([0, 0, -0.09], [0, 0, 0.1], 0.02, 0.02, '#23262b', { sides: 8 });
    w.tube([0, 0, 0.1], [0, 0, 0.34], 0.015, 0.015, STEEL, { sides: 8 });
    w.tube([0, 0, 0.34], [0, 0, 0.56], 0.011, 0.011, '#9aa1a8', { sides: 8 });
    w.tube([0, 0, 0.55], [0, 0, 0.58], 0.018, 0.016, '#9aa1a8', { sides: 8 });
  },
  weapon_pistol(w) {
    grip(w);
    trigger(w);
    w.box(0, -0.004, 0.07, 0.034, 0.028, 0.18, POLYMER, { bevel: 0.006, bottom: true }); // Frame.
    w.box(0, 0.024, 0.064, 0.036, 0.036, 0.215, '#4d5156', { bevel: 0.009 }); // Slide.
    for (let k = 0; k < 4; k++) w.box(0, 0.03, -0.028 + k * 0.012, 0.038, 0.024, 0.004, BLACK, { bevel: 0 });
    barrel(w, 0.042, 0.17, 0.182, 0.01, BLACK);
    sights(w, 0.058, -0.034, 0.158);
  },
  weapon_revolver(w) {
    w.box(0, -0.125, -0.022, 0.036, 0.14, 0.052, '#7a4a2c', { slope: 0.02, bevel: 0.012, bottom: true });
    trigger(w);
    w.box(0, 0, 0.05, 0.03, 0.062, 0.14, '#9aa1a8', { bevel: 0.007, bottom: true });
    w.tube([0, 0.03, 0.025], [0, 0.03, 0.095], 0.034, 0.034, '#8f949a', { sides: 8 });
    barrel(w, 0.045, 0.1, 0.29, 0.014, '#aab0b6');
    w.box(0, 0.014, 0.19, 0.016, 0.02, 0.18, '#aab0b6', { bevel: 0.005, bottom: true });
    w.box(0, 0.05, -0.03, 0.012, 0.034, 0.02, STEEL, { bevel: 0.004 });
    sights(w, 0.06, 0.0, 0.275);
  },
  weapon_shotgun(w) {
    w.box(0, -0.115, -0.24, 0.042, 0.115, 0.3, WOOD, { slope: 0.055, bevel: 0.014, bottom: true });
    w.box(0, -0.075, -0.05, 0.036, 0.075, 0.1, WOOD, { slope: 0.03, bevel: 0.012, bottom: true });
    trigger(w, 0.04);
    w.box(0, -0.005, 0.08, 0.044, 0.07, 0.26, DARK, { bevel: 0.01, bottom: true });
    w.box(0.023, 0.03, 0.08, 0.004, 0.022, 0.07, BLACK, { bevel: 0 });
    barrel(w, 0.05, 0.2, 0.7, 0.015);
    barrel(w, 0.015, 0.2, 0.6, 0.013, STEEL);
    w.box(0, -0.012, 0.4, 0.046, 0.05, 0.17, WOOD, { bevel: 0.013, bottom: true }); // Pump.
    w.box(0, 0.01, 0.6, 0.014, 0.05, 0.02, DARK, { bevel: 0 });
    sights(w, 0.063, 0.1, 0.685);
  },
  weapon_smg(w) {
    w.box(0, -0.12, 0.02, 0.036, 0.13, 0.05, POLYMER, { bevel: 0.009, bottom: true });
    magazine(w, 0.022, 0.24, 0.036);
    trigger(w, 0.075);
    w.box(0, 0, 0.09, 0.048, 0.07, 0.28, '#3b3e43', { bevel: 0.011, bottom: true });
    w.box(0, 0.068, 0.08, 0.02, 0.016, 0.05, BLACK, { bevel: 0.004 });
    barrel(w, 0.035, 0.22, 0.32, 0.013, BLACK);
    for (const x of [-0.016, 0.016]) w.box(x, 0.03, -0.14, 0.008, 0.012, 0.2, STEEL, { bevel: 0, bottom: true });
    w.box(0, -0.035, -0.24, 0.045, 0.09, 0.016, STEEL, { bevel: 0.005 });
    sights(w, 0.07, 0.0, 0.21);
  },
  weapon_rifle(w) {
    grip(w, BLACK, -0.01);
    trigger(w, 0.05);
    magazine(w, 0.115, 0.19, 0.06, -0.03);
    w.box(0, -0.06, -0.3, 0.036, 0.11, 0.05, BLACK, { bevel: 0.01, bottom: true }); // Stock.
    w.box(0, 0.0, -0.2, 0.034, 0.046, 0.2, BLACK, { bevel: 0.01, bottom: true });
    w.box(0, -0.005, 0.07, 0.044, 0.066, 0.29, DARK, { bevel: 0.01, bottom: true });
    w.box(0, 0.004, 0.33, 0.048, 0.056, 0.25, POLYMER, { bevel: 0.013, bottom: true }); // Handguard.
    for (let k = 0; k < 4; k++) w.box(0, 0.022, 0.25 + k * 0.055, 0.052, 0.018, 0.028, BLACK, { bevel: 0 });
    barrel(w, 0.034, 0.45, 0.64, 0.011, BLACK);
    barrel(w, 0.034, 0.62, 0.68, 0.018, BLACK);
    w.box(0, 0.06, 0.15, 0.018, 0.012, 0.42, BLACK, { bevel: 0 }); // Rail.
    w.box(0, 0.072, 0.08, 0.034, 0.04, 0.07, BLACK, { bevel: 0.009 }); // Red dot sight.
    w.box(0, 0.08, 0.117, 0.022, 0.024, 0.004, '#d7281f', { bevel: 0 });
    w.box(0, 0.062, 0.43, 0.01, 0.045, 0.012, BLACK, { bevel: 0 });
  },
  weapon_sniper(w) {
    w.box(0, -0.105, -0.27, 0.042, 0.13, 0.26, '#4d5a42', { slope: 0.03, bevel: 0.014, bottom: true });
    w.box(0, 0.022, -0.26, 0.036, 0.024, 0.15, '#3f4a36', { bevel: 0.008 });
    grip(w, '#4d5a42', -0.02);
    trigger(w, 0.05);
    magazine(w, 0.13, 0.08, 0.07);
    w.box(0, -0.02, 0.18, 0.046, 0.07, 0.62, '#4d5a42', { bevel: 0.013, bottom: true });
    barrel(w, 0.045, 0.1, 1.02, 0.013, BLACK);
    w.box(0, 0.03, 1.05, 0.036, 0.03, 0.075, BLACK, { bevel: 0.007, bottom: true }); // Muzzle brake.
    barrel(w, 0.115, -0.08, 0.24, 0.02, BLACK); // Scope.
    w.tube([0, 0.115, 0.2], [0, 0.115, 0.28], 0.021, 0.032, BLACK, { sides: 9 });
    w.tube([0, 0.115, -0.07], [0, 0.115, -0.13], 0.021, 0.028, BLACK, { sides: 9 });
    w.tube([0, 0.115, 0.28], [0, 0.115, 0.283], 0.028, 0.026, '#5d7f96', { sides: 9 });
    for (const z of [0, 0.16]) w.box(0, 0.05, z, 0.02, 0.06, 0.024, BLACK, { bevel: 0.004 });
    w.tube([0.02, 0.045, 0.03], [0.065, 0.02, 0.02], 0.007, 0.011, STEEL, { sides: 6 }); // Bolt.
    for (const x of [-1, 1]) w.tube([x * 0.018, -0.02, 0.5], [x * 0.03, -0.02, 0.24], 0.008, 0.008, BLACK, { sides: 5 }); // Bipod, folded.
  },
  weapon_grenade(w) {
    w.pipe([[0, -0.07, 0, 0.012], [0, -0.055, 0, 0.036], [0, -0.03, 0, 0.048], [0, 0.015, 0, 0.048], [0, 0.04, 0, 0.034], [0, 0.052, 0, 0.022]], '#4f6136');
    w.tube([0, 0.05, 0], [0, 0.082, 0], 0.017, 0.015, '#b9bfc5', { sides: 7 });
    w.box(0.022, 0.0, 0, 0.012, 0.088, 0.018, '#b9bfc5', { bevel: 0.003 });
    w.box(-0.028, 0.06, 0, 0.026, 0.026, 0.006, '#d8b04a', { bevel: 0.003 });
  },
  weapon_c4(w) {
    for (const x of [-0.085, 0, 0.085]) w.box(x, -0.045, 0, 0.078, 0.075, 0.2, '#b79f72', { bevel: 0.012, bottom: true });
    for (const z of [-0.055, 0.055]) w.box(0, -0.048, z, 0.266, 0.082, 0.022, '#1b1d20', { bevel: 0.003, bottom: true });
    w.box(0, 0.032, 0, 0.12, 0.034, 0.09, POLYMER, { bevel: 0.008 });
    w.box(0.028, 0.066, 0, 0.024, 0.014, 0.024, '#ff3b2f', { bevel: 0.004 });
    w.box(-0.022, 0.066, 0, 0.044, 0.006, 0.03, '#7fd3e8', { bevel: 0 });
    w.tube([0.05, 0.05, 0.03], [0.09, 0.02, 0.07], 0.005, 0.005, '#d7281f', { sides: 4, caps: false });
  },
};
