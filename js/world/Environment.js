// Sky, fog, sun and ocean. Everything here follows the player.
import * as THREE from 'three';

const SKY = '#a9d3e6';
const MOODS = {
  day: { sky: SKY, sun: '#fff0d2', light: 2.6, haze: '#dceeff', fill: 1.7, water: '#2f8fa3' },
  sunset: { sky: '#f5b48a', sun: '#ffb070', light: 2.3, haze: '#e9d3ea', fill: 1.6, water: '#5f6f9c' },
};
const SUN = new THREE.Vector3(60, 85, 45);

export function createEnvironment(scene, { waterLevel, seabed, bubble }) {
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 170, bubble.far - 10);
  const fill = new THREE.HemisphereLight(MOODS.day.haze, '#a39474', MOODS.day.fill);
  scene.add(fill);

  const sun = new THREE.DirectionalLight('#fff0d2', 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 260 });
  sun.shadow.normalBias = 0.04;
  sun.shadow.bias = -0.0002;
  scene.add(sun, sun.target);

  const plane = new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(plane, new THREE.MeshLambertMaterial({ color: '#2f8fa3', transparent: true, opacity: 0.8 }));
  water.position.y = waterLevel;
  const deep = new THREE.Mesh(plane, new THREE.MeshLambertMaterial({ color: '#2b6e80' }));
  deep.position.y = seabed - 0.3;
  scene.add(water, deep);

  return {
    // mood: a name in MOODS, for cutscenes, or nothing for an ordinary day.
    setMood(mood) {
      const m = MOODS[mood ?? 'day'];
      scene.background.set(m.sky);
      scene.fog.color.set(m.sky);
      sun.color.set(m.sun);
      sun.intensity = m.light;
      fill.color.set(m.haze);
      fill.intensity = m.fill;
      water.material.color.set(m.water);
    },
    // Fog closes in just before the far radius, so chunks never pop in or out in view.
    setQuality({ far, shadows }) {
      scene.fog.near = far * 0.4;
      scene.fog.far = far - 10;
      sun.castShadow = shadows;
    },
    follow(x, z) {
      // Snapped, so shadow edges do not shimmer while moving.
      const sx = Math.round(x / 4) * 4;
      const sz = Math.round(z / 4) * 4;
      sun.target.position.set(sx, 0, sz);
      sun.position.set(sx, 0, sz).add(SUN);
      water.position.set(sx, waterLevel, sz);
      deep.position.set(sx, seabed - 0.3, sz);
    },
  };
}
