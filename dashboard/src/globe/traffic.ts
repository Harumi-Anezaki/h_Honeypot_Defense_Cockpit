/** Everything that travels: a still line per country, a flying light per record, and the marks where they start. */
import * as THREE from 'three';
import { BADGE, Batch, RIBBON } from './batch.ts';
import { heightOf } from './land.ts';
import { LONG_AGO, SHIELD, type Program, type Uniforms } from './paint.ts';
import { angleBetween, type Vector } from './sphere.ts';

const COMETS = 48;
const MOST_COUNTRIES = 260;
const NOWHERE: Vector = [0, 0, 0];

/** One line per country, brighter with more records. shape: height, width in pixels, strength, end of the path. */
const THREADS: Program = {
  vertexShader: /* glsl */ `
    ${RIBBON}
    uniform float uReveal, uStill;
    varying float vStrength;
    void main() {
      gl_Position = ribbon(shape.x, position.x * shape.w, shape.y);
      vStrength = shape.z * (0.12 + 0.88 * position.x) * smoothstep(0.6, 1.0, uReveal) * (1.0 + 1.6 * uStill);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 vAt;
    varying vec3 vTint;
    varying float vStrength;
    void main() {
      gl_FragColor = vec4(vTint * (1.0 - smoothstep(0.3, 1.0, abs(vAt.y))) * vStrength, 1.0);
    }
  `,
};

/** Time along the way of a record. Slow at first, fastest when it arrives. shape: height, start, duration, end. */
const FLIGHT = /* glsl */ `
  uniform float uTime;
  float flight() {
    float t = (uTime - shape.y) / shape.z;
    return t < 1.0 ? t * (0.55 + 0.45 * t) : t;
  }
`;

const TAILS: Program = {
  vertexShader: /* glsl */ `
    ${RIBBON}
    ${FLIGHT}
    varying float vFade;
    void main() {
      float head = flight();
      float tail = 0.46;
      float t = head - tail * (1.0 - position.x);
      gl_Position = ribbon(shape.x, clamp(t, 0.0, 1.0) * shape.w, 15.0 * (0.25 + 0.75 * position.x));
      vFade = position.x * step(0.0, t) * step(t, 1.0);
      if (head < 0.0 || head > 1.0 + tail) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 vAt;
    varying vec3 vTint;
    varying float vFade;
    void main() {
      float across = vAt.y * vAt.y;
      float core = exp(-across * 34.0);
      vec3 color = vTint * (core * 5.0 + exp(-across * 4.5) * 0.75) + vec3(1.0) * core * vFade * vFade * 3.2;
      gl_FragColor = vec4(color * pow(max(vFade, 0.0), 2.4) * (1.0 - smoothstep(0.7, 1.0, across)), 1.0);
    }
  `,
};

/** The bright point in front: a flare where it starts, a burst where it hits the shield. */
const HEADS: Program = {
  vertexShader: /* glsl */ `
    ${BADGE}
    ${FLIGHT}
    varying vec2 vPower; // glow, rays
    void main() {
      float head = flight();
      float begin = exp(-max(head, 0.0) * 14.0);
      float after = max(0.0, uTime - shape.y - shape.z);
      float burst = after > 0.0 ? smoothstep(0.0, 0.05, after) * exp(-after * 5.5) : 0.0;
      badge(pathAt(shape.x, clamp(head, 0.0, 1.0) * shape.w), 30.0 + 60.0 * begin + 150.0 * min(1.0, after * 9.0));
      vPower = vec2(after > 0.0 ? burst * 0.75 : 1.0 + begin * 0.8, begin * 0.7 + burst * 0.8);
      if (head < 0.0 || after > 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 vAt, vPower;
    varying vec3 vTint;
    void main() {
      float away = dot(vAt, vAt);
      float glow = exp(-away * 9.0) * 1.1 + exp(-away * 90.0) * 5.0;
      vec2 at = abs(vAt);
      float rays = exp(-at.y * 46.0) * exp(-at.x * 3.6) + exp(-at.x * 60.0) * exp(-at.y * 5.0) * 0.6;
      vec3 color = vTint * (glow * vPower.x + rays * vPower.y * 2.4) + vec3(1.0) * exp(-away * 160.0) * vPower.x * 4.0;
      gl_FragColor = vec4(color * (1.0 - smoothstep(0.8, 1.0, away)), 1.0);
    }
  `,
};

/** A small hexagon at each country's position. shape: height above the ground, size in pixels, strength. */
const MARKS: Program = {
  vertexShader: /* glsl */ `
    ${BADGE}
    uniform float uReveal;
    varying float vStrength;
    void main() {
      badge(start * (1.0 + shape.x), shape.y);
      vStrength = shape.z * smoothstep(0.6, 1.0, uReveal);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 vAt;
    varying vec3 vTint;
    varying float vStrength;
    void main() {
      vec2 at = abs(vAt);
      float away = max(at.x * 0.866 + at.y * 0.5, at.y);
      float line = smoothstep(0.56, 0.64, away) * (1.0 - smoothstep(0.76, 0.84, away));
      float middle = 1.0 - smoothstep(0.18, 0.30, away);
      gl_FragColor = vec4(vTint * (line + middle * 1.6) * vStrength, 1.0);
    }
  `,
};

export function pathAt(start: Vector, end: Vector, height: number, t: number): THREE.Vector3 {
  const angle = Math.max(1e-3, angleBetween(start, end));
  const [from, to] = [Math.sin((1 - t) * angle), Math.sin(t * angle)];
  const ground = new THREE.Vector3(...start).multiplyScalar(from).addScaledVector(new THREE.Vector3(...end), to);
  return ground.normalize().multiplyScalar(1 + height * 4 * t * (1 - t));
}

export function heightOfPath(from: Vector, to: Vector): number {
  return 0.07 + 0.42 * (angleBetween(from, to) / Math.PI);
}

/** The part of a path that lies outside the shield, from 0 to 1. */
export function untilShield(from: Vector, home: Vector, height: number): number {
  const center = new THREE.Vector3(...home);
  for (let step = 200; step > 0; step -= 1) {
    if (pathAt(from, home, height, step / 200).distanceTo(center) >= SHIELD) return step / 200;
  }
  return 1;
}

export class Traffic {
  readonly meshes: THREE.Mesh[];
  private readonly threads = new Batch(MOST_COUNTRIES);
  private readonly marks = new Batch(MOST_COUNTRIES);
  private readonly comets = new Batch(COMETS);
  private readonly home: Vector;
  private readonly gold: Vector;
  private nextComet = 0;

  constructor(home: Vector, gold: Vector, uniforms: Uniforms) {
    this.home = home;
    this.gold = gold;
    this.meshes = [
      this.threads.draw('ribbon', THREADS, uniforms, 4),
      this.marks.draw('badge', MARKS, uniforms, 5),
      this.comets.draw('ribbon', TAILS, uniforms, 6),
      this.comets.draw('badge', HEADS, uniforms, 8),
    ];
    for (let slot = 0; slot < COMETS; slot += 1) this.comets.put(slot, home, home, gold, [0, LONG_AGO, 1, 1]);
    this.comets.setCount(COMETS);
    this.setTraffic([]);
  }

  /** `level` runs from 0 to 1, relative to the busiest country. */
  setTraffic(sources: { place: Vector; level: number }[]): void {
    sources.forEach(({ place, level }, slot) => {
      const height = heightOfPath(place, this.home);
      const end = untilShield(place, this.home, height);
      this.threads.put(slot, place, this.home, this.gold, [height, 1.3 + 1.6 * level, 0.16 + 0.55 * level, end]);
      this.marks.put(slot, place, NOWHERE, this.gold, [heightOf(level) + 0.003, 6 + 6 * level, 0.6 + 1.4 * level, 0]);
    });
    this.threads.setCount(sources.length);
    this.marks.setCount(sources.length);
  }

  /** Returns when and where the light arrives at the shield. */
  launch(from: Vector, color: THREE.Vector3, time: number): { time: number; place: THREE.Vector3 } {
    const height = heightOfPath(from, this.home);
    const end = untilShield(from, this.home, height);
    const duration = 0.95 + 1.0 * (angleBetween(from, this.home) / Math.PI);
    this.comets.put(this.nextComet, from, this.home, color.toArray(), [height, time, duration, end]);
    this.nextComet = (this.nextComet + 1) % COMETS;
    return { time: time + duration, place: pathAt(from, this.home, height, end) };
  }

  rewind(seconds: number): void {
    this.comets.shift(1, -seconds);
  }
}
