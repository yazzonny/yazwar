import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Quality } from './map/render';

/**
 * Film-like image pipeline: ACES tone mapping, ambient occlusion (contact shadows in corners and under
 * objects), gentle bloom on bright lights, SMAA edge smoothing. Low quality skips the extra passes.
 */
/** GTAO that also ignores sprites and transparent surfaces (labels, name tags, glass, decals, tracers). */
class SafeGTAOPass extends GTAOPass {
  overrideVisibility(): void {
    (GTAOPass.prototype as unknown as { overrideVisibility(this: GTAOPass): void }).overrideVisibility.call(
      this,
    );
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const transparent =
        mesh.isMesh && !Array.isArray(mesh.material) && (mesh.material as THREE.Material).transparent;
      if ((o as THREE.Sprite).isSprite || transparent) o.visible = false;
    });
  }
}

export function setupRenderer(renderer: THREE.WebGLRenderer): void {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
}

export class Post {
  private composer: EffectComposer | null = null;
  private gtao: GTAOPass | null = null;
  private bloom: UnrealBloomPass | null = null;
  private grade: ShaderPass | null = null;
  private shafts: ShaderPass | null = null;
  private sunDir: THREE.Vector3 | null = null;

  /** Sun direction (toward the sun) for light shafts; null for maps without a visible sun. */
  setSun(dir: THREE.Vector3 | null): void {
    this.sunDir = dir ? dir.clone().normalize() : null;
  }

  private updateShafts(): void {
    const s = this.shafts;
    if (!s) return;
    const cam = this.camera as THREE.PerspectiveCamera;
    if (!this.sunDir || this.glowOff) {
      s.enabled = false;
      return;
    }
    const fwd = cam.getWorldDirection(_v1);
    const facing = fwd.dot(this.sunDir);
    if (facing < 0.15) {
      s.enabled = false;
      return;
    }
    const p = _v2.copy(cam.position).addScaledVector(this.sunDir, 500).project(cam);
    s.enabled = true;
    s.uniforms.sunPos.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
    s.uniforms.strength.value = Math.min(1, (facing - 0.15) / 0.5);
  }

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private camera: THREE.Camera,
    quality: Quality,
  ) {
    setupRenderer(renderer);
    if (quality === 'low') return;
    const size = renderer.getSize(new THREE.Vector2());
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const gtao = new SafeGTAOPass(scene, camera, size.x, size.y);
    gtao.output = GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = quality === 'high' ? 1.0 : 0.85;
    gtao.updateGtaoMaterial({
      radius: 0.6,
      distanceExponent: 1.4,
      thickness: 1.5,
      scale: 1.0,
      samples: quality === 'high' ? 16 : 8,
    });
    gtao.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: quality === 'high' ? 6 : 4,
      rings: 2,
      samples: quality === 'high' ? 16 : 8,
    });
    composer.addPass(gtao);
    this.gtao = gtao;
    // Guard: one invalid or extreme pixel (e.g. a tiny highlight overflowing half-float) would be
    // smeared over the whole screen by the bloom blur and turn the frame black.
    composer.addPass(new ShaderPass(SanitizeShader));
    const bloom = new UnrealBloomPass(size, 0.28, 0.5, 0.92);
    composer.addPass(bloom);
    this.bloom = bloom;
    composer.addPass(new OutputPass());
    const shafts = new ShaderPass(SunShaftsShader);
    shafts.enabled = false;
    composer.addPass(shafts);
    this.shafts = shafts;
    const grade = new ShaderPass(GradeShader);
    composer.addPass(grade);
    this.grade = grade;
    composer.addPass(new SMAAPass(size.x * renderer.getPixelRatio(), size.y * renderer.getPixelRatio()));
    this.composer = composer;
  }

  setSize(w: number, h: number): void {
    if (this.grade)
      this.grade.uniforms.texel.value.set(
        1 / (w * this.renderer.getPixelRatio()),
        1 / (h * this.renderer.getPixelRatio()),
      );
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(w, h);
    this.gtao?.setSize(w, h);
  }

  /** Bloom strength (e.g. stronger in dark maps with neon). */
  /** Turn the ambient-occlusion pass off (performance fallback). */
  disableAO(): void {
    if (this.gtao) this.gtao.enabled = false;
  }

  /** Turn bloom and sun shafts off (performance fallback). */
  disableGlow(): void {
    if (this.bloom) this.bloom.enabled = false;
    if (this.shafts) this.shafts.enabled = false;
    this.glowOff = true;
  }
  private glowOff = false;

  setBloom(strength: number): void {
    if (this.bloom) this.bloom.strength = strength;
  }

  render(): void {
    this.updateShafts();
    if (this.grade) this.grade.uniforms.time.value = performance.now() / 1000;
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}

/**
 * Film-style colour grade in display space: gentle S-curve contrast, a touch more saturation,
 * cool shadows / warm highlights, soft vignette and very fine animated grain.
 */
const SanitizeShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      // NaN fails every comparison; huge values are clamped to a bright but finite HDR level
      bvec4 bad = bvec4(!(c.r == c.r) || c.r > 6.0e4, !(c.g == c.g) || c.g > 6.0e4, !(c.b == c.b) || c.b > 6.0e4, false);
      c.rgb = mix(c.rgb, vec3(0.0), vec3(bad.rgb));
      c.rgb = min(c.rgb, vec3(64.0));
      gl_FragColor = c;
    }`,
};

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    texel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; uniform vec2 texel; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // light sharpening (contrast-adaptive): crisper textures and edges
      vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb
             + texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb;
      vec3 mn = min(c, n * 0.25);
      float amt = 0.35 * (1.0 - smoothstep(0.0, 0.25, length(c - n * 0.25)));
      c = clamp(c + (c - n * 0.25) * amt, 0.0, 1.0);
      c = max(c, mn * 0.0);
      // S-curve contrast around mid grey
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
      // saturation
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 1.1);
      // split toning: cool shadows, warm highlights
      c += mix(vec3(-0.008, 0.0, 0.018), vec3(0.018, 0.008, -0.012), smoothstep(0.2, 0.8, l));
      // vignette
      vec2 d = vUv - 0.5;
      c *= mix(1.0, 0.72, smoothstep(0.35, 0.85, length(d * vec2(1.15, 1.0))));
      // fine grain
      c += (hash(vUv * 1000.0 + fract(time) * 37.0) - 0.5) * 0.018;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

/**
 * Screen-space light shafts (volumetric light scattering): bright sky pixels are smeared along rays from
 * the sun's screen position, so beams appear through the greenhouse ribs, glass frames and foliage.
 */
const SunShaftsShader = {
  uniforms: {
    tDiffuse: { value: null },
    sunPos: { value: new THREE.Vector2(0.5, 0.5) },
    strength: { value: 1 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 sunPos; uniform float strength; varying vec2 vUv;
    const int SAMPLES = 40;
    void main(){
      vec3 base = texture2D(tDiffuse, vUv).rgb;
      vec2 delta = (vUv - sunPos) * (0.85 / float(SAMPLES));
      vec2 uv = vUv;
      float decay = 1.0;
      vec3 acc = vec3(0.0);
      for (int i = 0; i < SAMPLES; i++) {
        uv -= delta;
        vec3 s = texture2D(tDiffuse, clamp(uv, 0.0, 1.0)).rgb;
        float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
        // only the brightest (sky / sun) pixels emit light
        acc += s * smoothstep(0.78, 0.98, l) * decay;
        decay *= 0.955;
      }
      acc *= 0.06 * strength;
      // fade beams near the screen edge far from the sun
      float fall = 1.0 - smoothstep(0.2, 1.1, length(vUv - sunPos));
      gl_FragColor = vec4(base + acc * vec3(1.0, 0.92, 0.78) * fall, 1.0);
    }`,
};
