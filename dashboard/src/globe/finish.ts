/** The last step of every picture, as in a film camera: bright light spreads, then the tones are set. */
import * as THREE from 'three';
import type { Uniforms } from './paint.ts';

const LEVELS = 6;

const COVER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** Half the size. The first time, only light above the ordinary level goes on. */
const SHRINK = /* glsl */ `
  uniform sampler2D uImage;
  uniform vec2 uStep; // half a pixel of the larger image
  uniform float uFirst;
  varying vec2 vUv;
  vec3 at(float x, float y) {
    vec3 color = min(texture2D(uImage, vUv + uStep * vec2(x, y)).rgb, vec3(24.0));
    float bright = max(color.r, max(color.g, color.b));
    return mix(color, color * smoothstep(0.15, 1.30, bright) / (1.0 + bright * 0.16), uFirst);
  }
  void main() {
    vec3 sum = at(0.0, 0.0) * 4.0 + at(-1.0, -1.0) + at(1.0, 1.0) + at(1.0, -1.0) + at(-1.0, 1.0);
    gl_FragColor = vec4(sum / 8.0, 1.0);
  }
`;

const GROW = /* glsl */ `
  uniform sampler2D uImage;
  uniform vec2 uStep; // half a pixel of the smaller image
  uniform float uShare;
  varying vec2 vUv;
  vec3 at(float x, float y) { return texture2D(uImage, vUv + uStep * vec2(x, y)).rgb; }
  void main() {
    vec3 sum = at(-2.0, 0.0) + at(2.0, 0.0) + at(0.0, 2.0) + at(0.0, -2.0)
      + 2.0 * (at(-1.0, 1.0) + at(1.0, 1.0) + at(1.0, -1.0) + at(-1.0, -1.0));
    gl_FragColor = vec4(sum / 12.0 * uShare, 1.0);
  }
`;

const DEVELOP = /* glsl */ `
  uniform sampler2D uImage, uSpread;
  uniform vec3 uFlare; // place on the screen, strength
  uniform vec3 uGold;
  uniform vec2 uScreen;
  varying vec2 vUv;
  float grain(vec2 at) { return fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453) - 0.5; }
  void main() {
    vec4 image = texture2D(uImage, vUv);
    vec3 color = image.rgb + texture2D(uSpread, vUv).rgb * 0.40;
    // The wide streak that a cinema lens draws through a strong light.
    vec2 away = abs(vUv - uFlare.xy) * uScreen;
    float streak = exp(-away.y * 0.42) * exp(-away.x * 0.0085) + 0.30 * exp(-away.y * 0.10) * exp(-away.x * 0.016);
    color += (uGold * 0.55 + vec3(0.10, 0.22, 0.42)) * streak * uFlare.z * 0.5;
    // Light keeps its hue however bright it is, and only fades towards white. Gold would turn yellow otherwise.
    float peak = max(max(color.r, color.g), max(color.b, 1e-4));
    color = mix(color / peak, vec3(1.0), 0.85 * smoothstep(1.0, 8.0, peak)) * (1.0 - exp(-peak * 1.35));
    color = pow(color, vec3(1.0 / 2.2)) + grain(gl_FragCoord.xy) / 200.0 * image.a;
    // Light also covers the page behind it. If it were only added, golden digits would turn yellow too.
    float cover = 0.85 * max(color.r, max(color.g, color.b));
    gl_FragColor = vec4(color, max(image.a, min(cover, 1.0)));
  }
`;

const target = (samples: number, depthBuffer: boolean) =>
  new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthBuffer });

export class Finish {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly picture = target(4, true);
  private readonly levels = Array.from({ length: LEVELS }, () => target(0, false));
  private readonly cover = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly eye = new THREE.Camera();
  private readonly shrink: THREE.ShaderMaterial;
  private readonly grow: THREE.ShaderMaterial;
  private readonly develop: THREE.ShaderMaterial;

  constructor(renderer: THREE.WebGLRenderer, uniforms: Uniforms) {
    this.renderer = renderer;
    renderer.autoClear = false;
    this.cover.frustumCulled = false;
    const make = (fragmentShader: string, own: Uniforms, blending: THREE.Blending) =>
      new THREE.ShaderMaterial({
        vertexShader: COVER,
        fragmentShader,
        uniforms: { uImage: { value: null }, uStep: { value: new THREE.Vector2() }, ...own },
        blending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        depthTest: false,
        depthWrite: false,
      });
    this.shrink = make(SHRINK, { uFirst: { value: 0 } }, THREE.NoBlending);
    this.grow = make(GROW, { uShare: { value: 1 } }, THREE.CustomBlending);
    this.develop = make(DEVELOP, { ...uniforms, uSpread: { value: this.levels[0].texture } }, THREE.NoBlending);
  }

  /** The size of the picture in device pixels. */
  resize(width: number, height: number): void {
    this.picture.setSize(width, height);
    this.levels.forEach((level, index) => {
      level.setSize(Math.max(1, width >> (index + 1)), Math.max(1, height >> (index + 1)));
    });
  }

  /** Compiles all programs side by side while the page goes on. Otherwise the first picture takes half a second. */
  async prepare(scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
    this.renderer.setRenderTarget(this.picture);
    const work: Promise<unknown>[] = [this.renderer.compileAsync(scene, camera)];
    for (const material of [this.shrink, this.grow, this.develop]) {
      this.cover.material = material;
      this.renderer.setRenderTarget(material === this.develop ? null : this.levels[0]);
      work.push(this.renderer.compileAsync(this.cover, this.eye));
    }
    await Promise.all(work);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderer.setRenderTarget(this.picture);
    this.renderer.clear();
    this.renderer.render(scene, camera);
    this.levels.forEach((level, index) => {
      this.shrink.uniforms.uFirst.value = index === 0 ? 1 : 0;
      this.pass(this.shrink, index === 0 ? this.picture : this.levels[index - 1], level);
    });
    for (let index = LEVELS - 1; index > 0; index -= 1) {
      this.grow.uniforms.uShare.value = 0.92;
      this.pass(this.grow, this.levels[index], this.levels[index - 1]);
    }
    this.pass(this.develop, this.picture, null);
  }

  dispose(): void {
    for (const image of [this.picture, ...this.levels]) image.dispose();
    for (const material of [this.shrink, this.grow, this.develop]) material.dispose();
    this.cover.geometry.dispose();
  }

  /** Draws into `to`, or on the canvas. */
  private pass(material: THREE.ShaderMaterial, from: THREE.RenderTarget, to: THREE.WebGLRenderTarget | null): void {
    material.uniforms.uImage.value = from.texture;
    material.uniforms.uStep.value.set(0.5 / from.width, 0.5 / from.height);
    this.cover.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.cover, this.eye);
  }
}
