// Plays one cutscene from data/missions.json: camera rails and close-ups, spoken lines, letterbox and SKIP.
// The city keeps living meanwhile. Only the player and the story characters hold still.
const EYES = 1.62;
const TAIL = 0.35; // Seconds a shot holds after its last line.
const smooth = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

// Point on a Catmull-Rom curve through the given [x, y, z] points, t from 0 to 1.
function curve(points, t, out) {
  if (points.length === 1) return Object.assign(out, points[0]);
  const at = Math.min(points.length - 1.0001, t * (points.length - 1));
  const i = Math.floor(at);
  const u = at - i;
  const p = [i - 1, i, i + 1, i + 2].map((k) => points[Math.max(0, Math.min(points.length - 1, k))]);
  for (let k = 0; k < 3; k++) {
    const [a, b, c, d] = p.map((q) => q[k]);
    out[k] = 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
  }
  return out;
}

export class Cutscene {
  // find(id): the character { x, y, z, yaw } standing in for a speaker, or undefined. stage(place) moves them.
  constructor({ camera, world, colliders, voice, ui, find, stage }) {
    Object.assign(this, { camera, world, colliders, voice, ui, find, stage });
    this.def = null;
    this.eye = [0, 0, 0];
    this.look = [0, 0, 0];
  }

  get playing() { return this.def !== null; }

  // A shot is { rail, look } or { on, angle, dist }, plus lines, time, fov, place, and card for white text on
  // black. onEnd(skipped) runs once. If skipped, everyone still ends up where the last shot wanted them.
  play(def, onEnd) {
    Object.assign(this, { def, onEnd, index: -1, view: { x: 0, z: 0, high: false } });
    this.voice.clear();
    this.voice.left = 0;
    this.voice.quiet = true;
    this.ui.letterbox(true, () => this.end(true));
    this.next();
  }

  next() {
    this.index++;
    const shot = this.def.shots[this.index];
    if (!shot) {
      this.end(false);
      return;
    }
    const talk = (shot.lines ?? []).reduce((sum, id) => sum + this.voice.length(id) + 0.25, 0);
    Object.assign(this, { shot, time: 0, spoken: false, expected: Math.max(shot.time ?? 0, talk + TAIL, 1.5) });
    if (shot.dip) this.ui.dip();
    this.ui.card(shot.card ?? null);
    if (shot.place) this.stage(shot.place);
    this.view.high = Boolean(shot.high);
  }

  update(dt) {
    const { shot, voice } = this;
    if (!shot) return;
    this.time += dt;
    if (!this.spoken) {
      this.spoken = true;
      for (const id of shot.lines ?? []) voice.cue(id);
    }
    const speaking = voice.left > 0.25 ? voice.last?.who : null;
    for (const id of this.def.people ?? []) {
      const person = this.find(id);
      if (person) person.talk = id === speaking;
    }
    this.place(shot);
    if (this.time >= (shot.time ?? 0) && this.time >= TAIL && !(shot.lines?.length && (voice.busy || this.time < this.expected * 0.5))) this.next();
    else if (this.time > this.expected * 3 + 5) this.next(); // A voice clip that never ends cannot trap the player.
  }

  place(shot) {
    const t = smooth(Math.min(1, this.time / this.expected));
    const { camera, eye, look, view } = this;
    if (shot.card && !shot.rail) return; // Black screen: the camera can wait.
    if (shot.rail) {
      // Long flights keep an even speed. Short moves ease in and out.
      const u = shot.high ? Math.min(1, this.time / this.expected) : t;
      curve(shot.rail, u, eye);
      curve(shot.look, u, look);
    } else this.closeUp(shot, t);
    const floor = Math.max(this.world.getGroundHeightAt(eye[0], eye[2], eye[1] + 0.5), this.world.waterLevel) + 0.4;
    camera.position.set(eye[0], Math.max(eye[1], floor), eye[2]);
    camera.lookAt(look[0], look[1], look[2]);
    const fov = shot.fov ?? 46;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    view.x = eye[0];
    view.z = eye[2];
  }

  // Circles one character, or the middle of two. angle 0 looks them in the face.
  closeUp(shot, t) {
    const people = [shot.on].flat().map((id) => this.find(id)).filter(Boolean);
    if (!people.length) return;
    const middle = (k) => people.reduce((sum, p) => sum + p[k], 0) / people.length;
    const [x, y, z] = [middle('x'), middle('y'), middle('z')];
    const [a, b] = people;
    // Two people: angle 0 is square on to the line between them, from the side they lean toward.
    const base = b ? Math.atan2(b.x - a.x, b.z - a.z) + Math.PI / 2 : a.yaw;
    const angle = base + mix(shot.angle ?? 0, shot.angleTo ?? shot.angle ?? 0, t);
    const head = y + (shot.aim ?? EYES);
    const height = y + mix(shot.height ?? 1.6, shot.heightTo ?? shot.height ?? 1.6, t);
    const dist = mix(shot.dist ?? 2.4, shot.distTo ?? shot.dist ?? 2.4, t);
    const dx = Math.sin(angle) * dist;
    const dz = Math.cos(angle) * dist;
    const free = Math.max(0.3, this.colliders.raycast(x, head, z, dx, height - head, dz) - 0.08); // Never behind a wall.
    Object.assign(this.eye, [x + dx * free, height, z + dz * free]);
    Object.assign(this.look, [x, head, z]);
  }

  end(skipped) {
    if (!this.def) return;
    if (skipped) for (const shot of this.def.shots.slice(this.index + 1)) if (shot.place) this.stage(shot.place);
    for (const id of this.def.people ?? []) {
      const person = this.find(id);
      if (person) person.talk = false;
    }
    this.def = this.shot = null;
    this.voice.clear();
    this.voice.left = 0;
    this.voice.quiet = false;
    this.ui.letterbox(false);
    this.ui.card(null);
    this.onEnd(skipped);
  }
}
