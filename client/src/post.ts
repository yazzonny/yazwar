import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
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
    const bloom = new UnrealBloomPass(size, 0.28, 0.5, 0.92);
    composer.addPass(bloom);
    this.bloom = bloom;
    composer.addPass(new OutputPass());
    composer.addPass(new SMAAPass(size.x * renderer.getPixelRatio(), size.y * renderer.getPixelRatio()));
    this.composer = composer;
  }

  setSize(w: number, h: number): void {
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(w, h);
    this.gtao?.setSize(w, h);
  }

  /** Bloom strength (e.g. stronger in dark maps with neon). */
  setBloom(strength: number): void {
    if (this.bloom) this.bloom.strength = strength;
  }

  render(): void {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
