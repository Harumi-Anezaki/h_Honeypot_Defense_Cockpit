/** The visible parts of the globe. Each one is a single draw call. */
import * as THREE from 'three';
import { countryAt } from './atlas.ts';
import { buildHoneycomb } from './honeycomb.ts';
import { BODY, CELLS, COMETS, HEADS, MARKS, RIPPLES, THREADS } from './shaders.ts';
import { angleBetween, toPlace, type Vector } from './sphere.ts';

const FREQUENCY = 64;
/** Share of a cell that is painted; the rest is the dark gap to its neighbours. */
const PAINTED = 0.84;
const ROWS = 256;
const STEPS = 72;
const COMET_SLOTS = 48;
const LONG_AGO = -1000;

export type Uniforms = Record<string, THREE.IUniform>;

interface Program {
  vertexShader: string;
  fragmentShader: string;
}

function paint(program: Program, uniforms: Uniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    ...program,
    uniforms,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function show<T extends THREE.BufferGeometry>(geometry: T, material: THREE.Material, order: number): THREE.Mesh<T> {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return mesh;
}

export function createBody(uniforms: Uniforms): THREE.Mesh {
  const material = paint(BODY, uniforms);
  material.blending = THREE.NoBlending;
  return show(new THREE.PlaneGeometry(2, 2), material, 0);
}

export class Cells {
  readonly mesh: THREE.Mesh;
  private readonly rows = new Map<string, number>();
  /** Two rows of pixels, one column per country: its traffic, and its latest flash. */
  private readonly states = new Float32Array(ROWS * 2 * 4).fill(LONG_AGO, ROWS * 4);
  private readonly texture = new THREE.DataTexture(this.states, ROWS, 2, THREE.RGBAFormat, THREE.FloatType);
  private readonly ripples: { uRippleColor: THREE.IUniform<THREE.Vector3[]>; uRippleTime: THREE.IUniform<number[]> };
  private nextRipple = 0;

  constructor(home: Vector, uniforms: Uniforms) {
    const cells = buildHoneycomb(FREQUENCY);
    const size = cells.reduce((sum, { corners }) => sum + corners.length, 0);
    const [position, center, trait] = [size, size, size].map((count) => new Float32Array(count * 3));
    const index: number[] = [];
    let at = 0;
    cells.forEach((cell, number) => {
      const { lat, lng } = toPlace(cell.center);
      const code = countryAt(lat, lng);
      if (code && !this.rows.has(code)) this.rows.set(code, this.rows.size + 1);
      const row = code ? this.rows.get(code)! : 0;
      const random = Math.abs(Math.sin(number * 12.9898) * 43758.5453) % 1;
      const away = angleBetween(cell.center, home);
      for (let i = 2; i < cell.corners.length; i += 1) index.push(at, at + i - 1, at + i);
      for (const corner of cell.corners) {
        position.set(corner.map((value, axis) => cell.center[axis] + (value - cell.center[axis]) * PAINTED), at * 3);
        center.set(cell.center, at * 3);
        trait.set([row, random, away], at * 3);
        at += 1;
      }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('center', new THREE.BufferAttribute(center, 3));
    geometry.setAttribute('trait', new THREE.BufferAttribute(trait, 3));
    geometry.setIndex(index);
    this.ripples = {
      uRippleColor: { value: Array.from({ length: RIPPLES }, () => new THREE.Vector3()) },
      uRippleTime: { value: new Array<number>(RIPPLES).fill(LONG_AGO) },
    };
    this.texture.needsUpdate = true;
    this.mesh = show(geometry, paint(CELLS, { ...uniforms, ...this.ripples, uCountries: { value: this.texture } }), 1);
  }

  /** `levels` runs from 0 to 1, relative to the busiest country. */
  setTraffic(levels: Map<string, number>): void {
    for (const [code, row] of this.rows) this.states[row * 4] = levels.get(code) ?? 0;
    this.texture.needsUpdate = true;
  }

  highlight(chosen: string | null): void {
    for (const [code, row] of this.rows) this.states[row * 4 + 1] = code === chosen ? 1 : 0;
    this.texture.needsUpdate = true;
  }

  flash(code: string, color: Vector, time: number): void {
    const row = this.rows.get(code);
    if (row === undefined) return;
    this.states.set([...color, time], (ROWS + row) * 4);
    this.texture.needsUpdate = true;
  }

  /** Send a ripple outwards from the server. */
  ripple(color: Vector, time: number): void {
    this.ripples.uRippleColor.value[this.nextRipple].set(...color);
    this.ripples.uRippleTime.value[this.nextRipple] = time;
    this.nextRipple = (this.nextRipple + 1) % RIPPLES;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** Several arcs or marks that share one shape. Every entry has its own positions, colour and `shape` numbers. */
class Batch {
  readonly attributes: Record<'start' | 'end' | 'tint' | 'shape', THREE.InstancedBufferAttribute>;
  private readonly geometries: THREE.InstancedBufferGeometry[] = [];

  constructor(slots: number) {
    const make = (width: number) => new THREE.InstancedBufferAttribute(new Float32Array(slots * width), width);
    this.attributes = { start: make(3), end: make(3), tint: make(3), shape: make(4) };
  }

  draw(outline: THREE.BufferGeometry, program: Program, uniforms: Uniforms, order: number): THREE.Mesh {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', outline.getAttribute('position'));
    geometry.setIndex(outline.getIndex());
    for (const [name, attribute] of Object.entries(this.attributes)) geometry.setAttribute(name, attribute);
    this.geometries.push(geometry);
    return show(geometry, paint(program, uniforms), order);
  }

  put(slot: number, start: Vector, end: Vector, tint: Vector, shape: [number, number, number, number]): void {
    for (const [name, values] of Object.entries({ start, end, tint, shape })) {
      const attribute = this.attributes[name as keyof Batch['attributes']];
      (attribute.array as Float32Array).set(values, slot * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  setCount(count: number): void {
    for (const geometry of this.geometries) geometry.instanceCount = count;
  }
}

function ribbonOutline(): THREE.BufferGeometry {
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

const NOWHERE: Vector = [0, 0, 0];
const MOST_COUNTRIES = 260;

export class Lines {
  readonly meshes: THREE.Mesh[];
  private readonly threads = new Batch(MOST_COUNTRIES);
  private readonly marks = new Batch(MOST_COUNTRIES);
  private readonly comets = new Batch(COMET_SLOTS);
  private readonly home: Vector;
  private readonly white: Vector;
  private nextComet = 0;

  constructor(home: Vector, white: Vector, uniforms: Uniforms) {
    this.home = home;
    this.white = white;
    const ribbon = ribbonOutline();
    const square = new THREE.PlaneGeometry(2, 2);
    this.meshes = [
      this.threads.draw(ribbon, THREADS, uniforms, 2),
      this.marks.draw(square, MARKS, uniforms, 3),
      this.comets.draw(ribbon, COMETS, uniforms, 4),
      this.comets.draw(square, HEADS, uniforms, 5),
    ];
    for (let slot = 0; slot < COMET_SLOTS; slot += 1) this.comets.put(slot, home, home, white, [0, 0, LONG_AGO, 1]);
    this.comets.setCount(COMET_SLOTS);
    this.setTraffic([]);
  }

  /** `level` runs from 0 to 1, relative to the busiest country. */
  setTraffic(sources: { place: Vector; level: number }[]): void {
    // The first entry is the server itself: a beam that points straight up, and a larger mark.
    this.threads.put(0, this.home, NOWHERE, this.white, [0.2, 5, 1, 0]);
    this.marks.put(0, this.home, NOWHERE, this.white, [19, 1, 0, 0]);
    sources.forEach(({ place, level }, index) => {
      const shape = [arcHeight(place, this.home), 1.6 + 2.6 * level, 0.13 + 0.42 * level, 0] as const;
      this.threads.put(index + 1, place, this.home, this.white, [...shape]);
      this.marks.put(index + 1, place, NOWHERE, this.white, [6 + 5 * level, 0.35 + 0.65 * level, 0, 0]);
    });
    this.threads.setCount(sources.length + 1);
    this.marks.setCount(sources.length + 1);
  }

  /** Returns when the comet arrives. */
  launch(from: Vector, color: Vector, time: number): number {
    const flight = 1.0 + 1.1 * (angleBetween(from, this.home) / Math.PI);
    this.comets.put(this.nextComet, from, this.home, color, [arcHeight(from, this.home), 16, time, flight]);
    this.nextComet = (this.nextComet + 1) % COMET_SLOTS;
    return time + flight;
  }
}

function arcHeight(from: Vector, to: Vector): number {
  return 0.03 + 0.6 * (angleBetween(from, to) / Math.PI);
}
