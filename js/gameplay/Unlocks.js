// What the story has opened up so far: characters, safehouses and features. Missions grant items through
// "grants" in data/missions.json. Everything else asks has() or reason().
export class Unlocks {
  // data: data/unlocks.json. onChange() runs after anything new opens.
  constructor(data, onChange) {
    Object.assign(this, { data, onChange });
    this.open = new Set(data.start);
  }

  has(id) { return this.open.has(id); }

  // The item that opens a shop, garage, safehouse or store.
  keyOf(zone) { return this.data.zones[zone.kind] ?? zone.id; }

  // Why something is closed, ready to show, or null when it is open.
  reason(id) {
    if (this.has(id)) return null;
    const { name, how } = this.data.items[id];
    return `${name} ${name.endsWith('s') ? 'are' : 'is'} locked — ${how}`;
  }

  // The same for a place, without repeating its name.
  closed(zone) {
    const key = this.keyOf(zone);
    return this.has(key) ? null : `Locked — ${this.data.items[key].how}`;
  }

  grant(ids) {
    const fresh = ids.filter((id) => !this.open.has(id));
    for (const id of fresh) this.open.add(id);
    if (fresh.length) this.onChange();
  }

  grantAll() { this.grant(Object.keys(this.data.items)); }

  // For the save: { characters: [...], safehouses: [...], features: [...] }.
  snapshot() {
    const out = { characters: [], safehouses: [], features: [] };
    for (const id of this.open) out[this.data.items[id].kind].push(id);
    return out;
  }

  restore(saved) {
    const ids = Object.values(saved ?? {}).filter(Array.isArray).flat();
    this.grant(ids.filter((id) => typeof id === 'string' && Object.hasOwn(this.data.items, id)));
  }
}
