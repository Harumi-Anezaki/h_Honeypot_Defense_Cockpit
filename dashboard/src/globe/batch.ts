/** Ribbons and badges: flat shapes that face the camera, drawn many at a time. */
import * as THREE from 'three';
import { light, show, type Program, type Uniforms } from './paint.ts';
import type { Vector } from './sphere.ts';

const STEPS = 72;

/** Places along a path from one country to the server, or straight up where there is no destination. */
const PATH = /* glsl */ `
  attribute vec3 start, end, tint;
  attribute vec4 shape;
  uniform vec2 uScreen;
  varying vec2 vAt;
  varying vec3 vTint;
  vec3 pathAt(float height, float t) {
    if (dot(end, end) < 0.5) return start * (1.0 + height * t);
    float angle = max(1e-3, acos(clamp(dot(start, end), -0.9995, 1.0)));
    vec3 ground = (sin((1.0 - t) * angle) * start + sin(t * angle) * end) / sin(angle);
    return normalize(ground) * (1.0 + height * 4.0 * t * (1.0 - t));
  }
`;

/** position.x runs along the path from 0 to 1, position.y across it from -1 to 1. The width is in pixels. */
export const RIBBON = /* glsl */ `
  ${PATH}
  vec4 ribbon(float height, float t, float width) {
    vec4 here = projectionMatrix * modelViewMatrix * vec4(pathAt(height, t), 1.0);
    vec4 before = projectionMatrix * modelViewMatrix * vec4(pathAt(height, t - 0.01), 1.0);
    vec4 after = projectionMatrix * modelViewMatrix * vec4(pathAt(height, t + 0.01), 1.0);
    vec2 way = (after.xy / after.w - before.xy / before.w) * uScreen;
    vec2 across = length(way) > 1e-4 ? normalize(vec2(-way.y, way.x)) : vec2(0.0, 1.0);
    vAt = position.xy;
    vTint = tint;
    here.xy += across * position.y * width / uScreen * here.w;
    return here;
  }
`;

/** A square around one place, a little in front of it. The size is in pixels. */
export const BADGE = /* glsl */ `
  ${PATH}
  void badge(vec3 place, float size) {
    vAt = position.xy;
    vTint = tint;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(place, 1.0);
    gl_Position.xy += position.xy * size / uScreen * gl_Position.w;
    gl_Position.z -= 0.004 * gl_Position.w;
  }
`;

function createRibbon(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const points: number[] = [];
  const index: number[] = [];
  for (let step = 0; step <= STEPS; step += 1) {
    points.push(step / STEPS, -1, 0, step / STEPS, 1, 0);
    const at = step * 2;
    if (step < STEPS) index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setIndex(index);
  return geometry;
}

const OUTLINES = { ribbon: createRibbon(), badge: new THREE.PlaneGeometry(2, 2) };

/** Several ribbons or badges. Every entry has its own places, colour and `shape` numbers. */
export class Batch {
  private readonly attributes: Record<'start' | 'end' | 'tint' | 'shape', THREE.InstancedBufferAttribute>;
  private readonly geometries: THREE.InstancedBufferGeometry[] = [];

  constructor(slots: number) {
    const make = (width: number) => new THREE.InstancedBufferAttribute(new Float32Array(slots * width), width);
    this.attributes = { start: make(3), end: make(3), tint: make(3), shape: make(4) };
  }

  draw(outline: keyof typeof OUTLINES, program: Program, uniforms: Uniforms, order: number): THREE.Mesh {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', OUTLINES[outline].getAttribute('position'));
    geometry.setIndex(OUTLINES[outline].getIndex());
    for (const [name, attribute] of Object.entries(this.attributes)) geometry.setAttribute(name, attribute);
    this.geometries.push(geometry);
    return show(geometry, light(program, uniforms), order);
  }

  put(slot: number, start: Vector, end: Vector, tint: Vector, shape: [number, number, number, number]): void {
    for (const [name, values] of Object.entries({ start, end, tint, shape })) {
      const attribute = this.attributes[name as keyof Batch['attributes']];
      (attribute.array as Float32Array).set(values, slot * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  /** Adds to the same number in the `shape` of every entry. */
  shift(number: number, amount: number): void {
    const { shape } = this.attributes;
    for (let at = number; at < shape.array.length; at += shape.itemSize) shape.array[at] += amount;
    shape.needsUpdate = true;
  }

  setCount(count: number): void {
    for (const geometry of this.geometries) geometry.instanceCount = count;
  }
}
