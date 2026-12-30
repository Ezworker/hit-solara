// Sky, fog, sun and ocean. Everything here follows the player.
import * as THREE from 'three';

const SKY = '#a9d3e6';
const SUN = new THREE.Vector3(60, 85, 45);

export function createEnvironment(scene, { waterLevel, seabed, bubble }) {
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 170, bubble.far - 10);
  scene.add(new THREE.HemisphereLight('#dceeff', '#a39474', 1.7));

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
