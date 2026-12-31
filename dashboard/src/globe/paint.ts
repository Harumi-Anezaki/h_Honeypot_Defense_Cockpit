/** What all layers of the globe share: materials, and the arrivals at the shield that they answer to together. */
import * as THREE from 'three';
import { compassAt, type Vector } from './sphere.ts';

export type Uniforms = Record<string, THREE.IUniform>;

export interface Program {
  vertexShader: string;
  fragmentShader: string;
}

/** A surface that hides what is behind it. Its alpha of 1 also covers the headline under the canvas. */
export function solid(program: Program, uniforms: Uniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ ...program, uniforms });
}

/** Light on top of what is there. It leaves alpha alone, so that the page stays visible behind it. */
export function light(program: Program, uniforms: Uniforms, hidden = true): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...program,
    uniforms,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    transparent: true,
    depthTest: hidden,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export function show<T extends THREE.BufferGeometry>(geometry: T, material: THREE.Material, order: number) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return mesh;
}

/** Turns [east, up, south] at a place into directions of the globe. */
export function groundAt(place: Vector): THREE.Matrix4 {
  const { east, north } = compassAt(place);
  const [x, y, z] = [east, place, north.map((value) => -value)].map((axis) => new THREE.Vector3(...axis));
  return new THREE.Matrix4().makeBasis(x, y, z);
}

/** Radius of the shield around the server, in globe radii. */
export const SHIELD = 0.135;
/** How many arrivals can be seen at the same time. */
export const HITS = 10;
export const LONG_AGO = -1000;

export class Hits {
  readonly uniforms = {
    uHitPlace: { value: Array.from({ length: HITS }, () => new THREE.Vector3(0, 1, 0)) },
    uHitColor: { value: Array.from({ length: HITS }, () => new THREE.Vector3()) },
    uHitTime: { value: new Array<number>(HITS).fill(LONG_AGO) },
  };
  private next = 0;

  add(place: THREE.Vector3, color: THREE.Vector3, time: number): void {
    this.uniforms.uHitPlace.value[this.next].copy(place);
    this.uniforms.uHitColor.value[this.next].copy(color);
    this.uniforms.uHitTime.value[this.next] = time;
    this.next = (this.next + 1) % HITS;
  }

  rewind(seconds: number): void {
    this.uniforms.uHitTime.value = this.uniforms.uHitTime.value.map((time) => time - seconds);
  }
}

/** Every arrival sends a wave through the honeycomb. rgb: its light, a: how far it lifts the cells. */
export const WAVES = /* glsl */ `
  uniform float uTime;
  uniform vec3 uHitColor[${HITS}];
  uniform float uHitTime[${HITS}];
  vec4 waves(float away) {
    vec4 sum = vec4(0.0);
    for (int i = 0; i < ${HITS}; i++) {
      float age = uTime - uHitTime[i];
      if (age < 0.0 || age > 2.6) continue;
      float gap = (away - ${SHIELD} - age * 0.40) / (0.030 + age * 0.030);
      float wave = exp(-gap * gap) * exp(-age * 1.0) * smoothstep(2.6, 1.3, age);
      sum += vec4(uHitColor[i], 1.0) * wave;
    }
    return sum;
  }
`;
