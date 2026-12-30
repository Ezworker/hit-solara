// Scripted moments the objectives can trigger. Each one returns { step(dt) => done, finish() }.
import { boom, thud } from '../core/Sfx.js';

const FLIP = 2.3; // Seconds from the blowout to the roof.
const smooth = (t) => t * t * (3 - 2 * t);

export const EVENTS = {
  // Fades out and puts everyone in a vehicle that cannot be reached on foot. s: { car }.
  board(engine, s) {
    engine.fade(() => engine.board(s.car));
    return { step: () => true, finish: () => engine.board(s.car) }; // The mission waits for the fade by itself.
  },

  // Something goes up. s: { points: [[x, z], ...], open }. One blast per point, then the place burns for a while.
  // open: the first blast also opens the vault.
  torch(engine, s) {
    const { city, world, rig } = engine;
    let time = 0;
    let lit = 0;
    return {
      step(dt) {
        time += dt;
        if (lit < s.points.length && time > lit * 0.7) {
          const [x, z] = s.points[lit++];
          if (s.open && lit === 1) engine.heists.setVault(true);
          city.blast(x, world.getGroundHeightAt(x, z), z, { radius: 7, push: 8, damage: 60, hurt: 160 }, false);
          rig.addShake(0.6);
        }
        for (const [x, z] of s.points.slice(0, lit)) {
          city.particles.emit('fire', 1, x + (Math.random() - 0.5) * 5, 0.4, z + (Math.random() - 0.5) * 5, 0, 1, 0, 2.2);
          if (Math.random() < 0.3) city.particles.emit('smoke', 1, x, 3, z, 0, 2, 0, 1.6);
        }
        return time > s.points.length * 0.7 + (s.burn ?? 2.5);
      },
      finish() { if (s.open) engine.heists.setVault(true); },
    };
  },

  // A tyre blows and the car barrel-rolls to a stop on its roof. s: { car, to: [x, z] }.
  flip(engine, s) {
    const car = engine.cars.get(s.car);
    const { physics: p } = car;
    const { city, action, rig, world } = engine;
    const from = { x: p.x, z: p.z, yaw: p.yaw };
    const [tx, tz] = s.to;
    const heading = Math.atan2(tx - from.x, tz - from.z);
    let time = 0;
    let bumps = 0;
    const pose = (t) => {
      const e = 1 - (1 - t) ** 2;
      p.x = from.x + (tx - from.x) * e;
      p.z = from.z + (tz - from.z) * e;
      p.yaw = from.yaw + Math.atan2(Math.sin(heading + 0.9 - from.yaw), Math.cos(heading + 0.9 - from.yaw)) * smooth(t);
      p.roll = Math.PI * 3 * smooth(Math.min(1, t * 1.08)); // One and a half turns.
      p.pitch = Math.sin(t * Math.PI) * 0.35;
      const lift = Math.abs(Math.sin(t * Math.PI * 3)) * 2.1 * (1 - t);
      p.y = world.getGroundHeightAt(p.x, p.z, p.y + 3) + lift + p.spec.height * 0.5 * (1 - Math.cos(p.roll));
      p.syncBox();
    };
    boom(0.4);
    p.flat = true;
    p.asleep = false;
    action.slowdown = 0.45;
    rig.addShake(0.8);
    city.particles.emit('spark', 24, p.x, p.y + 0.3, p.z, p.vx * 0.3, 1, p.vz * 0.3);
    car.staged = (dt) => {
      p.savePrevious();
      time += dt;
      const t = Math.min(1, time / FLIP);
      pose(t);
      if (t < 1 && Math.floor(t * 6) !== bumps) {
        bumps = Math.floor(t * 6);
        thud(1);
        rig.addShake(0.7);
        city.particles.emit('spark', 18, p.x, p.y + 0.3, p.z);
        city.particles.emit('dust', 8, p.x, p.y + 0.2, p.z);
      }
    };
    const land = () => {
      pose(1);
      p.savePrevious();
      Object.assign(p, { vx: 0, vy: 0, vz: 0, yawRate: 0, speed: 0, dead: true });
      Object.assign(car, { health: 20, staged: () => p.savePrevious() });
      car.view.setTier(3, 'bumper_F');
      car.tier = 3; // Smokes where it lies.
      action.slowdown = 1;
      const roof = p.y;
      p.y = world.getGroundHeightAt(p.x, p.z, p.y + 1); // Solid at road level, although the wreck lies on its roof.
      p.syncBox();
      if (engine.player.vehicle === car) engine.actions.leave();
      p.y = roof;
      p.savePrevious();
      engine.player.stun = Math.max(engine.player.stun, 1.1);
      action.hurt(12);
    };
    return { step: () => time >= FLIP && (land(), true), finish: land };
  },
};

// Two staggered lines of vehicles across a road, with people behind them.
// def: { at: [x, z], yaw, half, lines: [{ side: 'police' | 'gang', type, paint, back, slots }] }.
// slots: which of the three places across the road are filled. [-1, 1] leaves a gap in the middle.
export function buildBarricade(engine, group, { at: [x, z], yaw, half, lines }) {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  for (const { side, type, paint, back, slots = [-1, 0, 1] } of lines) {
    for (const k of slots) {
      const off = k * (half * 0.66);
      const px = x + fx * back + fz * off;
      const pz = z + fz * back - fx * off;
      const v = engine.vehicles.acquire(type, paint, px, pz, yaw + Math.PI / 2 + k * 0.2);
      v.mission = true;
      v.driver = side === 'police' ? engine.action.police.idleDriver() : null;
      engine.props.push(v);
      const gx = px + fx * 3.6 + fz * 1.2;
      const gz = pz + fz * 3.6 - fx * 1.2;
      if (side === 'police') engine.action.police.addOfficer('cop', gx, engine.world.getGroundHeightAt(gx, gz), gz, yaw + Math.PI, { post: true, keep: true });
      else engine.cast.addEnemy(group, { x: gx, z: gz, yaw: yaw + Math.PI, gun: k ? 'pistol' : 'rifle' });
    }
  }
}
