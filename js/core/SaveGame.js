// Progress in localStorage. Every read is checked, so a damaged or outdated save falls back to
// defaults instead of breaking the game.
const KEY = 'hitSolara.save';
export const SAVE_VERSION = 5;

// Upgrades older saves one version at a time: { fromVersion: (data) => newerData }.
const MIGRATIONS = {
  // Version 2 added the story.
  1: (data) => ({ ...data, version: 2, campaign: { done: [], seen: [] } }),
  // Version 3 has a new story that starts over, with places and people that unlock along the way.
  2: (data) => ({ ...data, version: 3, campaign: { done: [], seen: [] }, unlocks: {}, crew: { ...data.crew, active: 'mathew' } }),
  // Version 4 added heist plans.
  3: (data) => ({ ...data, version: 4, campaign: { ...data.campaign, plans: {} } }),
  // Version 5 hires one person per job, so a plan's crew has a slot for each.
  4: (data) => ({
    ...data, version: 5,
    campaign: { ...data.campaign, plans: Object.fromEntries(Object.entries(data.campaign?.plans ?? {}).map(([id, plan]) => [id, { ...plan, crew: { hacker: plan?.crew } }])) },
  }),
};

export const number = (value, fallback, min = -Infinity, max = Infinity) => (
  Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback);

// Returns { data, problem }. data is null when there is nothing usable.
export function readSave() {
  let text = null;
  try {
    text = localStorage.getItem(KEY);
  } catch {
    return { data: null, problem: 'Saving is blocked in this browser' };
  }
  if (!text) return { data: null, problem: null };
  try {
    let data = JSON.parse(text);
    while (data?.version < SAVE_VERSION && MIGRATIONS[data.version]) data = MIGRATIONS[data.version](data);
    if (data?.version === SAVE_VERSION) return { data, problem: null };
  } catch { /* Damaged save: treated like an unknown version. */ }
  return { data: null, problem: 'Old save could not be read. Starting fresh' };
}

// Returns true if it was stored.
export function writeSave(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: SAVE_VERSION, ...data }));
    return true;
  } catch {
    return false;
  }
}

export function eraseSave() {
  try {
    localStorage.removeItem(KEY);
  } catch { /* Nothing was stored in the first place. */ }
}
