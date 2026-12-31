/** The countries, built from hexagonal columns. The more records a country sent, the higher and brighter it stands. */
import * as THREE from 'three';
import { countryAt } from './atlas.ts';
import type { Cell } from './honeycomb.ts';
import { LONG_AGO, SHIELD, show, solid, WAVES, type Uniforms } from './paint.ts';
import { angleBetween, toPlace, type Vector } from './sphere.ts';

/** Share of a cell that is built on; the rest is the dark gap to its neighbours. */
const BUILT = 0.86;
const ROWS = 256;

/** Height of a country, in globe radii. `level` runs from 0 to 1, relative to the busiest country. */
export const heightOf = (level: number): number => 0.004 + 0.038 * level;

const COLUMNS = {
  vertexShader: /* glsl */ `
    attribute vec3 center, wall; // wall: direction in which a side faces, zero for the roof
    attribute vec4 trait; // row of the country in uCountries, a random number, angle from the server, part
    uniform float uReveal;
    uniform vec3 uHome, uGold, uLand, uAir;
    uniform sampler2D uCountries;
    varying vec3 vColor, vGlow;
    varying float vRoof, vRim, vRise;
    ${WAVES}

    /** Rises quickly, goes a little too far and settles. */
    float spring(float t) { return 1.0 - exp(-6.0 * t) * cos(9.0 * t); }

    void main() {
      int row = int(trait.x + 0.5);
      vec4 state = texelFetch(uCountries, ivec2(row, 0), 0); // share of the traffic, pointed at
      vec4 flash = texelFetch(uCountries, ivec2(row, 1), 0); // colour, time
      vec4 wave = waves(trait.z);
      float since = uTime - flash.a;
      float burst = since < 0.0 ? 0.0 : smoothstep(0.0, 0.07, since) * exp(-since * 2.0);
      float grown = spring(clamp((uReveal * 3.7 - trait.z) / 0.7, 0.0, 1.0));

      float height = (${heightOf(0)} + ${(heightOf(1) - heightOf(0)).toFixed(4)} * state.r) * grown
        + 0.020 * wave.a + 0.022 * burst + 0.010 * state.g;
      vRoof = trait.w < 1.5 ? 1.0 : 0.0;
      vRim = trait.w;
      vRise = trait.w > 2.5 ? 0.0 : 1.0;
      vec3 place = position * (1.0 + (vRise > 0.5 ? height : -0.003));
      vec4 view = modelViewMatrix * vec4(place, 1.0);
      gl_Position = projectionMatrix * view;

      vec3 up = vRoof > 0.5 ? center : wall;
      vec3 normal = normalize(normalMatrix * up);
      float facing = max(0.0, dot(normalize(normalMatrix * center), normalize(-view.xyz)));
      float moon = 0.45 + 0.75 * max(0.0, dot(normal, vec3(-0.50, 0.66, 0.56)));
      // Honey: dark amber where there were few records, almost white where there were most.
      vec3 honey = uGold * (0.05 + 0.16 * state.r + 0.46 * state.r * state.r);
      vec3 color = (state.r > 0.0 ? honey : uLand) * (0.45 + 0.75 * moon);
      // No two cells are alike, and they glimmer a little.
      color *= 0.72 + 0.44 * trait.y + 0.12 * sin(uTime * (0.5 + trait.y) + trait.y * 60.0);
      // Light from the fort.
      vec3 way = uHome * 1.05 - place;
      float reach = length(way);
      color += uGold * max(0.0, dot(up, way / reach)) * 0.10 / (0.02 + reach * reach * 3.0)
        * smoothstep(${SHIELD * 0.6}, ${SHIELD * 1.6}, trait.z);
      color += uGold * state.g * 0.55;
      // Far away, the air between shows.
      vColor = mix(uAir * 0.10, color, smoothstep(0.0, 0.30, facing)) * smoothstep(0.0, 0.25, grown);
      vColor = mix(vColor, flash.rgb * 1.5, burst);
      float edge = (trait.z - uReveal * 3.7) / 0.10;
      vGlow = wave.rgb * 1.5 + uGold * exp(-edge * edge) * 1.6 * (1.0 - uReveal);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vColor, vGlow;
    varying float vRoof, vRim, vRise;
    void main() {
      float rim = smoothstep(0.80 - fwidth(vRim), 0.94, vRim);
      // A wave runs along the outlines and takes the place of their gold. Added to it, it would turn white.
      float covered = min(1.0, max(vGlow.r, max(vGlow.g, vGlow.b)) * 1.6);
      vec3 roof = vColor * mix(0.42 * (1.0 - 0.7 * covered), 2.1 * (1.0 - covered), rim) + vGlow * mix(0.10, 1.9, rim);
      vec3 side = (vColor * 0.75 * (1.0 - 0.7 * covered) + vGlow * 0.5) * (0.05 + 0.95 * vRise * vRise);
      gl_FragColor = vec4(mix(side, roof, vRoof), 1.0);
    }
  `,
};

/** Corners of a hexagonal column: a roof with a middle, and a wall below each of its edges. */
const CORNERS = 1 + 6 + 6 * 4;
const FLAT: Vector = [0, 0, 0];

class Builder {
  private readonly position: Float32Array;
  private readonly center: Float32Array;
  private readonly wall: Float32Array;
  private readonly trait: Float32Array;
  private readonly index: number[] = [];
  private size = 0;

  constructor(columns: number) {
    const make = (width: number) => new Float32Array(columns * CORNERS * width);
    [this.position, this.center, this.wall, this.trait] = [make(3), make(3), make(3), make(4)];
  }

  add({ center, corners }: Cell, row: number, random: number, away: number): void {
    const put = (place: Vector, wall: Vector, part: number): number => {
      this.position.set(place, this.size * 3);
      this.center.set(center, this.size * 3);
      this.wall.set(wall, this.size * 3);
      this.trait.set([row, random, away, part], this.size * 4);
      this.size += 1;
      return this.size - 1;
    };
    const built = corners.map((corner) => corner.map((v, axis) => center[axis] + (v - center[axis]) * BUILT) as Vector);
    const middle = put(center, FLAT, 0);
    const roof = built.map((corner) => put(corner, FLAT, 1));
    built.forEach((corner, side) => {
      const next = (side + 1) % built.length;
      this.index.push(middle, roof[side], roof[next]);
      const out = corner.map((v, axis) => (v + built[next][axis]) / 2 - center[axis]);
      const length = Math.hypot(...out);
      const wall = out.map((v) => v / length) as Vector;
      const [a, b] = [put(corner, wall, 2), put(built[next], wall, 2)];
      const [c, d] = [put(corner, wall, 3), put(built[next], wall, 3)];
      this.index.push(a, c, b, b, c, d);
    });
  }

  finish(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    for (const [name, width] of [['position', 3], ['center', 3], ['wall', 3], ['trait', 4]] as const) {
      geometry.setAttribute(name, new THREE.BufferAttribute(this[name], width));
    }
    geometry.setIndex(this.index);
    return geometry;
  }
}

export class Land {
  readonly mesh: THREE.Mesh;
  private readonly rows = new Map<string, number>();
  /** Two rows of pixels, one column per country: its traffic, and its latest flash. */
  private readonly states = new Float32Array(ROWS * 2 * 4).fill(LONG_AGO, ROWS * 4);
  private readonly texture = new THREE.DataTexture(this.states, ROWS, 2, THREE.RGBAFormat, THREE.FloatType);

  constructor(cells: Cell[], home: Vector, uniforms: Uniforms) {
    const built = cells.flatMap((cell, number) => {
      const { lat, lng } = toPlace(cell.center);
      const code = countryAt(lat, lng);
      return code ? [{ cell, code, random: Math.abs(Math.sin(number * 12.9898) * 43758.5453) % 1 }] : [];
    });
    const builder = new Builder(built.length);
    for (const { cell, code, random } of built) {
      if (!this.rows.has(code)) this.rows.set(code, this.rows.size + 1);
      builder.add(cell, this.rows.get(code)!, random, angleBetween(cell.center, home));
    }
    this.texture.needsUpdate = true;
    this.mesh = show(builder.finish(), solid(COLUMNS, { ...uniforms, uCountries: { value: this.texture } }), 1);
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

  flash(code: string, color: THREE.Vector3, time: number): void {
    const row = this.rows.get(code);
    if (row === undefined) return;
    this.states.set([...color.toArray(), time], (ROWS + row) * 4);
    this.texture.needsUpdate = true;
  }

  rewind(seconds: number): void {
    for (let at = ROWS * 4 + 3; at < this.states.length; at += 4) this.states[at] -= seconds;
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
