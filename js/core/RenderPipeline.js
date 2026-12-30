// Draws the finished picture: water mirror, scene, bloom and the final colour grade. Low draws straight to the
// screen. Med and High load the post-processing modules the first time they are needed.
import * as THREE from 'three';
import { U } from './SharedUniforms.js';

const GRADE = {
  uniforms: {
    tDiffuse: { value: null }, tBloom: { value: null }, tDepth: { value: null },
    uBloom: { value: 0 }, uFocus: { value: 0 }, uTintLow: { value: new THREE.Color() }, uTintHigh: { value: new THREE.Color() },
    uSaturation: { value: 1 }, uContrast: { value: 1 }, uVignette: { value: 0.22 },
    uNearFar: { value: new THREE.Vector2() }, uSunAt: { value: new THREE.Vector3() }, uAspect: { value: 1 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }`,
  fragmentShader: `
    varying vec2 vUv;
    uniform sampler2D tDiffuse; uniform sampler2D tBloom; uniform sampler2D tDepth;
    uniform float uBloom; uniform float uFocus; uniform float uSaturation; uniform float uContrast; uniform float uVignette; uniform float uAspect;
    uniform vec3 uTintLow; uniform vec3 uTintHigh; uniform vec3 uSunAt;
    uniform vec2 uNearFar;
    #ifdef AO
      float depthAt(vec2 uv) { return texture2D(tDepth, uv).x; }
      // Darkens creases: places that lie deeper than the middle of two opposite neighbours. Flat surfaces give zero.
      float creases() {
        float d = depthAt(vUv);
        float z = uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x));
        if (z > 70.0) return 0.0;
        float metres = z * z * (uNearFar.y - uNearFar.x) / (uNearFar.y * uNearFar.x);
        float sum = 0.0;
        for (int i = 0; i < 3; i++) {
          float a = 0.4 + float(i) * 1.0472;
          vec2 o = vec2(cos(a), sin(a) * uAspect) * 0.26 / z;
          float wide = (d - (depthAt(vUv + o) + depthAt(vUv - o)) * 0.5) * metres;
          float tight = (d - (depthAt(vUv + o * 0.5) + depthAt(vUv - o * 0.5)) * 0.5) * metres;
          // In a real crease the dip grows with distance. Past the edge of an object it jumps, and must not count.
          float real = smoothstep(0.1, 0.3, tight / max(wide, 0.0001)) * (1.0 - smoothstep(0.7, 0.9, tight / max(wide, 0.0001)));
          sum += smoothstep(0.008, 0.1, wide) * real * (1.0 - smoothstep(0.12, 0.2, wide));
        }
        return sum / 3.0 * (1.0 - smoothstep(35.0, 70.0, z));
      }
    #endif
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      #ifdef AO
        c *= 1.0 - 0.55 * creases();
      #endif
      vec3 glow = texture2D(tBloom, vUv).rgb;
      c += glow * uBloom;
      #if SHAFTS > 0
        if (uSunAt.z > 0.001) { // Light shafts: the bright sky around the sun, smeared away from it.
          vec2 way = (uSunAt.xy - vUv) * 0.85 / float(SHAFTS);
          vec2 at = vUv + way * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec3 rays = vec3(0.0);
          for (int i = 0; i < SHAFTS; i++) {
            rays += min(texture2D(tBloom, at).rgb, vec3(1.5)) * (1.0 - float(i) / float(SHAFTS));
            at += way;
          }
          c += rays / float(SHAFTS) * uSunAt.z;
        }
      #endif
      // Focus Mode drains the colour, but leaves what glows.
      float light = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(c, mix(vec3(light), c, 0.35) * vec3(0.72, 0.95, 1.12), uFocus * (1.0 - smoothstep(0.9, 1.6, light)));
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      c = gl_FragColor.rgb;
      light = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c *= mix(uTintLow, uTintHigh, smoothstep(0.02, 0.55, light));
      c = mix(vec3(light), c, uSaturation);
      c *= pow(max(light, 0.0005) / 0.2, uContrast - 1.0); // By brightness, so shade keeps its hue, and never down to black.
      vec2 q = vUv - 0.5;
      c *= 1.0 - uVignette * smoothstep(0.2, 0.75, dot(q, q) * 1.9);
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
};

export class RenderPipeline {
  // mirror: WaterMirror. lighting: LightingSystem.
  constructor(renderer, scene, camera, lighting, mirror) {
    Object.assign(this, { renderer, scene, camera, lighting, mirror });
    this.level = null;
    this.bloomOn = true;
    this.composer = null;
    this.modules = null;
    this.focus = 0;
    const { extensions } = renderer;
    this.capable = extensions.has('EXT_color_buffer_float') || extensions.has('EXT_color_buffer_half_float');
  }

  setQuality(level) {
    this.level = level;
    this.dispose();
    if (level.post && this.capable) this.prepare();
    this.resize();
  }

  setBloom(on) {
    this.bloomOn = on;
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement;
    if (!width || !height || !this.level) return;
    const { renderer, camera, level } = this;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, level.pixelRatio));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.getDrawingBufferSize(size);
    this.mirror.setSize(size.x, size.y, this.capable ? level.reflections : 0);
    if (!this.composer) return;
    this.composer.setPixelRatio(renderer.getPixelRatio());
    this.composer.setSize(width, height);
  }

  // --- Post-processing ---------------------------------------------------------

  async prepare() {
    const { level } = this;
    try {
      this.modules ??= await Promise.all([
        import('three/addons/postprocessing/EffectComposer.js'), import('three/addons/postprocessing/RenderPass.js'),
        import('three/addons/postprocessing/UnrealBloomPass.js'), import('three/addons/postprocessing/ShaderPass.js'),
      ]);
    } catch (error) {
      console.error('Post-processing could not load, so the picture stays plain.', error);
      return;
    }
    if (this.level === level && !this.composer) this.build(...this.modules); // The setting may have changed meanwhile.
  }

  build({ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { ShaderPass }) {
    const { renderer, scene, camera, level } = this;
    renderer.getDrawingBufferSize(size);
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: level.samples });
    if (level.ao) target.depthTexture = new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType);
    this.composer = new EffectComposer(renderer, target);

    // The bloom is added in the grade below instead of on top of the scene, which saves phones a second trip
    // through the big anti-aliased buffer. So the pass gets a tiny stand-in to write to, and always reads the scene.
    const bloom = new UnrealBloomPass(size.clone(), 1, 0.25, 1);
    const standIn = new THREE.WebGLRenderTarget(1, 1);
    let picture = null;
    Object.defineProperty(bloom.highPassUniforms.tDiffuse, 'value', { get: () => picture, set() {} });
    bloom.highPassUniforms.smoothWidth.value = 0.35;
    const { materialHighPassFilter: filter } = bloom; // Alpha marks what glows, see Surfaces.js.
    filter.fragmentShader = filter.fragmentShader.replace('gl_FragColor = mix(', 'texel.rgb = min(texel.rgb, vec3(10.0)) * clamp(texel.a, 0.0, 1.0);\n      gl_FragColor = mix(');
    const { render, setSize, dispose } = bloom;
    bloom.render = (r, write, read, dt, mask) => {
      picture = read.texture;
      render.call(bloom, r, write, standIn, dt, mask);
    };
    bloom.setSize = (w, h) => setSize.call(bloom, w * level.bloomScale, h * level.bloomScale);
    bloom.dispose = () => {
      dispose.call(bloom);
      standIn.dispose();
    };
    this.bloom = bloom;

    this.grade = new ShaderPass({ ...GRADE, defines: { SHAFTS: level.shafts, ...(level.ao && { AO: '' }) } });
    this.grade.uniforms.tBloom.value = bloom.renderTargetsHorizontal[0].texture;
    for (const pass of [new RenderPass(scene, camera), bloom, this.grade]) this.composer.addPass(pass);
    this.resize();
  }

  dispose() {
    if (!this.composer) return;
    const { composer } = this;
    for (const pass of composer.passes) pass.dispose();
    composer.renderTarget1.depthTexture?.dispose();
    composer.renderTarget2.depthTexture?.dispose();
    composer.dispose();
    this.composer = this.bloom = this.grade = null;
  }

  // Where the sun is on screen, and how strong its shafts are.
  aimShafts(out) {
    const { camera, lighting } = this;
    camera.getWorldDirection(ahead);
    const facing = ahead.dot(U.uSunDir.value);
    const power = lighting.get('shafts') * U.uShafts.value * Math.max(0, Math.min(1, (facing - 0.35) * 2.2)) * Math.max(0, Math.min(1, U.uSunDir.value.y * 20 + 0.6));
    ahead.copy(camera.position).addScaledVector(U.uSunDir.value, 100).project(camera);
    out.set(ahead.x * 0.5 + 0.5, ahead.y * 0.5 + 0.5, power * 0.3);
  }

  // dt: real seconds. focus: whether Focus Mode is on.
  render(dt, focus) {
    const { renderer, scene, camera, lighting, composer, grade, bloom } = this;
    this.focus += ((focus ? 1 : 0) - this.focus) * Math.min(1, dt * 7);
    this.mirror.render(renderer, scene, camera, dt);
    if (!composer) {
      renderer.render(scene, camera);
      return;
    }
    const { uniforms: u } = grade;
    bloom.enabled = this.bloomOn;
    bloom.threshold = lighting.get('threshold');
    u.uBloom.value = this.bloomOn ? lighting.get('bloom') : 0;
    lighting.copy('tintLow', u.uTintLow.value);
    lighting.copy('tintHigh', u.uTintHigh.value);
    u.uSaturation.value = lighting.get('saturation');
    u.uContrast.value = lighting.get('contrast');
    u.uFocus.value = this.focus;
    u.uAspect.value = camera.aspect;
    u.uNearFar.value.set(camera.near, camera.far);
    u.tDepth.value = composer.readBuffer.depthTexture;
    if (this.bloomOn) this.aimShafts(u.uSunAt.value);
    else u.uSunAt.value.z = 0;
    composer.render(dt);
  }
}
const size = new THREE.Vector2();
const ahead = new THREE.Vector3();
