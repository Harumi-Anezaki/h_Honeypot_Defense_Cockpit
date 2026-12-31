/** The honeypot itself: a golden tower of honeycomb under a shield that catches everything sent at it. */
import * as THREE from 'three';
import { Batch, RIBBON } from './batch.ts';
import { buildHoneycomb } from './honeycomb.ts';
import { groundAt, HITS, light, SHIELD, show, solid, type Program, type Uniforms } from './paint.ts';
import type { Vector } from './sphere.ts';

const SPARKS = 44;
/** Distance between the towers, and the heights of the middle one and the six around it. */
const STEP = 0.034;
const TOWERS = [0.098, 0.046, 0.062, 0.042, 0.056, 0.048, 0.066];

const HIT_UNIFORMS = /* glsl */ `
  uniform float uTime;
  uniform vec3 uHitPlace[${HITS}], uHitColor[${HITS}];
  uniform float uHitTime[${HITS}];
`;

const SHELL: Program = {
  vertexShader: /* glsl */ `
    attribute vec3 center;
    attribute float rim;
    uniform vec3 uHome, uGold;
    uniform float uReveal;
    varying vec3 vFill, vLine;
    varying float vRim;
    ${HIT_UNIFORMS}
    void main() {
      vec4 view = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * view;
      vRim = rim;
      float up = dot(center, uHome); // 0 on the ground, 1 at the top
      float grazing = 1.0 - abs(dot(normalize(normalMatrix * center), normalize(-view.xyz)));
      vec3 hit = vec3(0.0);
      for (int i = 0; i < ${HITS}; i++) {
        float age = uTime - uHitTime[i];
        if (age < 0.0 || age > 1.8) continue;
        float away = acos(clamp(dot(center, normalize(uHitPlace[i] - uHome)), -1.0, 1.0));
        float gap = (away - age * 3.2) / 0.24;
        float spot = exp(-away * away * 14.0) * exp(-age * 3.6), ring = exp(-gap * gap) * exp(-age * 2.0);
        hit += uHitColor[i] * (spot * 1.5 + ring * 0.9);
      }
      // Built from the ground up, with a bright seam at the top edge while it grows.
      float built = uReveal * 2.6 - 0.5;
      float shown = smoothstep(up, up + 0.12, built);
      float seam = exp(-pow((built - up) / 0.10, 2.0)) * (1.0 - smoothstep(0.8, 1.0, uReveal));
      float breath = 0.80 + 0.20 * sin(uTime * 1.4 - up * 5.0);
      vFill = (uGold * (0.012 + 0.10 * pow(grazing, 3.0)) * breath + hit * 0.42) * shown;
      vLine = (uGold * (0.20 + 1.00 * pow(grazing, 2.0)) * breath + hit * 1.5) * shown + uGold * seam * 2.0;
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vFill, vLine;
    varying float vRim;
    void main() {
      float line = smoothstep(0.86 - fwidth(vRim), 0.97, vRim);
      gl_FragColor = vec4(mix(vFill, vLine, line), 1.0);
    }
  `,
};

const KEEP: Program = {
  vertexShader: /* glsl */ `
    attribute vec3 part; // along the wall, up the wall, from the middle of the roof to its outline (or -1)
    uniform float uReveal;
    varying vec3 vPart;
    varying float vLight;
    void main() {
      vPart = part;
      vLight = 0.55 + 0.45 * dot(normalize(normalMatrix * normal), normalize(vec3(-0.6, 0.35, 0.7)));
      float high = length(position);
      vec3 place = position / high * mix(min(high, 1.0), high, smoothstep(0.0, 0.22, uReveal));
      gl_Position = projectionMatrix * modelViewMatrix * vec4(place, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uGold;
    varying vec3 vPart;
    varying float vLight;
    void main() {
      float up = clamp(vPart.y, 0.0, 1.0);
      float corner = smoothstep(0.80, 0.94, abs(vPart.x * 2.0 - 1.0));
      vec3 wall = uGold * (0.05 + 0.55 * up * up) * vLight + uGold * corner * (0.25 + 1.5 * up);
      vec3 roof = uGold * mix(1.0, 4.0, smoothstep(0.66, 0.90, vPart.z)) + vec3(0.30, 0.24, 0.12);
      gl_FragColor = vec4(vPart.z < 0.0 ? wall : roof, 1.0);
    }
  `,
};

/** The light that rises from the tower to the headline. Every arrival sends its colour up. */
const BEAM: Program = {
  vertexShader: /* glsl */ `
    ${RIBBON}
    void main() { gl_Position = ribbon(shape.x, 0.09 + position.x, shape.y); }
  `,
  fragmentShader: /* glsl */ `
    ${HIT_UNIFORMS}
    uniform float uReveal, uCeiling, uPixel;
    uniform vec2 uScreen;
    varying vec2 vAt;
    varying vec3 vTint;
    void main() {
      float across = vAt.y * vAt.y;
      float core = exp(-across * 90.0), halo = exp(-across * 7.0) * (1.0 - smoothstep(0.6, 1.0, across));
      float flow = 0.72 + 0.28 * sin(vAt.x * 34.0 - uTime * 5.0) * sin(vAt.x * 13.0 - uTime * 2.3);
      vec3 color = vTint * (core * 1.5 + halo * 0.20) * flow;
      for (int i = 0; i < ${HITS}; i++) {
        float age = uTime - uHitTime[i] - 0.05;
        if (age < 0.0 || age > 1.6) continue;
        float gap = (vAt.x - age * 0.95) / 0.075;
        float pulse = exp(-gap * gap) * exp(-age * 1.1);
        color += (uHitColor[i] * (halo * 1.3 + core * 5.0) + vec3(core * 1.6)) * pulse;
      }
      float shown = smoothstep(vAt.x, vAt.x + 0.2, uReveal * 2.0 - 0.3);
      // It ends below the words above the headline number.
      float low = smoothstep(uCeiling * 0.55, uCeiling * 1.05, uScreen.y - gl_FragCoord.y / uPixel);
      gl_FragColor = vec4(color * pow(max(0.0, 1.0 - vAt.x), 1.4) * shown * low, 1.0);
    }
  `,
};

const SPLASH: Program = {
  vertexShader: /* glsl */ `
    attribute float slot;
    attribute vec4 seed;
    uniform vec3 uHome;
    uniform float uPixel;
    varying vec3 vColor;
    ${HIT_UNIFORMS}
    void main() {
      int hit = int(slot + 0.5);
      float life = 0.55 + 0.75 * seed.w;
      float age = (uTime - uHitTime[hit]) / life;
      vec3 out_ = normalize(uHitPlace[hit] - uHome);
      vec3 way = normalize(out_ * 0.75 + seed.xyz * 1.15);
      float reach = (0.05 + 0.20 * seed.w * seed.w) * (1.0 - exp(-age * 3.2));
      vec3 place = uHitPlace[hit] + way * reach - uHome * age * age * 0.035;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(place, 1.0);
      if (age < 0.0 || age > 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = (2.0 + 5.0 * seed.w * seed.w) * uPixel * (1.0 - 0.6 * age);
      vColor = mix(uHitColor[hit] * 3.0 + 1.6, uHitColor[hit] * 1.6, smoothstep(0.0, 0.35, age)) * (1.0 - age);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vColor;
    void main() {
      vec2 at = gl_PointCoord * 2.0 - 1.0;
      gl_FragColor = vec4(vColor * exp(-dot(at, at) * 3.6), 1.0);
    }
  `,
};

function createShell(ground: THREE.Matrix4, uniforms: Uniforms): THREE.Mesh {
  const [position, center, rim, index]: number[][] = [[], [], [], []];
  for (const cell of buildHoneycomb(9)) {
    if (cell.center[1] < 0) continue;
    const middle = new THREE.Vector3(...cell.center);
    const facing = middle.clone().transformDirection(ground).toArray();
    const first = rim.length;
    const put = (place: THREE.Vector3, edge: number) => {
      position.push(...place.multiplyScalar(SHIELD).applyMatrix4(ground).toArray());
      center.push(...facing);
      rim.push(edge);
    };
    put(middle.clone(), 0);
    cell.corners.forEach((corner, at) => {
      put(new THREE.Vector3(...corner).lerp(middle, 0.05), 1);
      index.push(first, first + 1 + at, first + 1 + ((at + 1) % cell.corners.length));
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('center', new THREE.Float32BufferAttribute(center, 3));
  geometry.setAttribute('rim', new THREE.Float32BufferAttribute(rim, 1));
  geometry.setIndex(index);
  return show(geometry, light(SHELL, uniforms), 7);
}

function createKeep(ground: THREE.Matrix4, uniforms: Uniforms): THREE.Mesh {
  const [position, normal, part]: number[][] = [[], [], []];
  TOWERS.forEach((height, tower) => {
    const [turn, away] = tower === 0 ? [0, 0] : [((tower - 0.5) * Math.PI) / 3, STEP];
    const middle = new THREE.Vector3(Math.sin(turn) * away, 0, Math.cos(turn) * away);
    const put = (degrees: number, share: number, up: number, facing: THREE.Vector3, ...traits: number[]) => {
      const out = new THREE.Vector3(Math.sin(degrees), 0, Math.cos(degrees)).multiplyScalar(share * STEP * 0.53);
      position.push(...out.add(middle).setY(up * height - 0.004).applyMatrix4(ground).toArray());
      normal.push(...facing.clone().transformDirection(ground).toArray());
      part.push(...traits);
    };
    for (let side = 0; side < 6; side += 1) {
      const [from, to] = [side, side + 1].map((corner) => (corner * Math.PI) / 3);
      const out = new THREE.Vector3(Math.sin((from + to) / 2), 0, Math.cos((from + to) / 2));
      const up = new THREE.Vector3(0, 1, 0);
      for (const [along, high] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
        put(along ? to : from, 1, high, out, along, high, -1);
      }
      put(from, 0, 1, up, 0, 1, 0);
      put(from, 1, 1, up, 0, 1, 1);
      put(to, 1, 1, up, 0, 1, 1);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('part', new THREE.Float32BufferAttribute(part, 3));
  return show(geometry, solid(KEEP, uniforms), 2);
}

function createSplash(uniforms: Uniforms): THREE.Points {
  const slots = Array.from({ length: HITS * SPARKS }, (_, at) => Math.floor(at / SPARKS));
  const seeds = slots.flatMap(() => [...new THREE.Vector3().randomDirection().toArray(), Math.random()]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(slots.length * 3), 3));
  geometry.setAttribute('slot', new THREE.Float32BufferAttribute(slots, 1));
  geometry.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 4));
  const points = new THREE.Points(geometry, light(SPLASH, uniforms));
  points.frustumCulled = false;
  points.renderOrder = 10;
  return points;
}

/** `uniforms` have to include those of the hits. */
export function createFort(home: Vector, gold: Vector, uniforms: Uniforms): THREE.Object3D[] {
  const ground = groundAt(home).setPosition(...home);
  const beam = new Batch(1);
  const beamMesh = beam.draw('ribbon', BEAM, uniforms, 6);
  beam.put(0, home, [0, 0, 0], gold, [0.95, 30, 0, 0]);
  beam.setCount(1);
  return [createKeep(ground, uniforms), createShell(ground, uniforms), beamMesh, createSplash(uniforms)];
}
