// Crew members who were left nearby stand where the player left them, so a quick switch has someone to
// switch to. Missions bring their own companions.
const SHOWN = 75;

export class CrewIdle {
  constructor({ people, world }) {
    Object.assign(this, { people, world });
    this.standing = new Map(); // crew id -> person
  }

  // members: [{ id, x, y, z, yaw }] who should be visible if near (x, z).
  update(members, x, z) {
    for (const [id, o] of this.standing) {
      const m = members.find((q) => q.id === id);
      if (m && !o.gone && Math.hypot(m.x - x, m.z - z) < SHOWN + 10) continue;
      this.remove(id);
    }
    for (const m of members) if (!this.standing.has(m.id) && Math.hypot(m.x - x, m.z - z) < SHOWN) this.add(m);
  }

  add({ id, x, y, z, yaw }) {
    const { people, world } = this;
    people.makeRoom();
    const o = people.create(x, world.getGroundHeightAt(x, z, y === undefined ? undefined : y + 1), z, yaw, {
      role: 'ally', id, figure: id, keep: true, brain: (person, dt) => people.advance(person, yaw, 0, 6, dt),
    });
    if (o) this.standing.set(id, o);
  }

  remove(id) {
    const o = this.standing.get(id);
    if (o) o.keep = !(o.gone = true);
    this.standing.delete(id);
  }

  clear() {
    for (const id of [...this.standing.keys()]) this.remove(id);
  }
}
