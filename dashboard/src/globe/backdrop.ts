/** What surrounds the action: the dark sea with its honeycomb floor, the glowing air, and the stars. */
import * as THREE from 'three';
import { FACES, POINTS } from './honeycomb.ts';
import { light, SHIELD, show, solid, WAVES, type Uniforms } from './paint.ts';
import type { Vector } from './sphere.ts';

const STARS = 1400;

const vector = (values: readonly number[]) => `vec3(${values.map((value) => value.toFixed(6)).join(', ')})`;
const middleOf = (face: number[]) => [0, 1, 2].map((axis) => face.reduce((sum, point) => sum + POINTS[point][axis], 0));

/** Finds the cell of the honeycomb at any place, with the same division of the sphere as buildHoneycomb(). */
const cellAt = (frequency: number) => /* glsl */ `
  const vec3 POINTS[12] = vec3[12](${POINTS.map(vector).join(', ')});
  const ivec3 FACES[20] = ivec3[20](${FACES.map((face) => `ivec3(${face.join(', ')})`).join(', ')});
  const vec3 MIDDLES[20] = vec3[20](${FACES.map((face) => vector(middleOf(face))).join(', ')});

  /** xyz: centre of the cell, w: 0 in its middle, 1 on its outline. */
  vec4 cellAt(vec3 place) {
    int face = 0;
    float nearest = -9.0;
    for (int i = 0; i < 20; i++) {
      float near = dot(place, MIDDLES[i]);
      if (near > nearest) { nearest = near; face = i; }
    }
    vec3 a = POINTS[FACES[face].x], b = POINTS[FACES[face].y], c = POINTS[FACES[face].z];
    vec3 weights = vec3(dot(place, cross(b, c)), dot(place, cross(c, a)), dot(place, cross(a, b)));
    weights *= ${frequency.toFixed(1)} / (weights.x + weights.y + weights.z);
    vec3 whole = floor(weights + 0.5);
    vec3 off = abs(whole - weights);
    if (off.x > off.y && off.x > off.z) whole.x = ${frequency.toFixed(1)} - whole.y - whole.z;
    else if (off.y > off.z) whole.y = ${frequency.toFixed(1)} - whole.x - whole.z;
    else whole.z = ${frequency.toFixed(1)} - whole.x - whole.y;
    vec3 rest = weights - whole;
    float edge = max(abs(rest.x - rest.y), max(abs(rest.y - rest.z), abs(rest.z - rest.x)));
    return vec4(normalize(a * whole.x + b * whole.y + c * whole.z), edge);
  }
`;

const SEA = (frequency: number) => ({
  vertexShader: /* glsl */ `
    varying vec3 vPlace, vNormal, vView;
    void main() {
      vPlace = position;
      vNormal = normalMatrix * position;
      vec4 view = modelViewMatrix * vec4(position, 1.0);
      vView = view.xyz;
      gl_Position = projectionMatrix * view;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uHome, uSea, uAir, uGold;
    uniform float uReveal;
    varying vec3 vPlace, vNormal, vView;
    ${WAVES}
    ${cellAt(frequency)}
    float ring(float away, float radius, float width) {
      float soft = max(fwidth(away), 1e-5);
      return 1.0 - smoothstep(width, width + soft * 1.5, abs(away - radius));
    }
    void main() {
      vec3 place = normalize(vPlace);
      vec4 cell = cellAt(place);
      float away = acos(clamp(dot(place, uHome), -1.0, 1.0));
      float facing = max(0.0, dot(normalize(vNormal), normalize(-vView)));
      float soft = fwidth(cell.w);
      float line = smoothstep(0.90 - soft, 1.0 - soft * 0.4, cell.w) * (1.0 - smoothstep(0.16, 0.44, soft));
      float shown = smoothstep(0.0, 0.35, uReveal * 3.6 - away);

      vec3 color = uSea * (0.30 + 0.70 * facing);
      color += uAir * line * (0.040 + 0.060 * facing) * shown;
      // The fort lights up the ground around it.
      color += uGold * exp(-max(0.0, away - ${SHIELD}) * 11.0) * 0.13 * (0.40 + 1.3 * line) * shown;
      // Its zones of defence.
      float zones = ring(away, ${SHIELD}, 0.0016) * 1.6 + ring(away, 0.36, 0.0008) * 0.34
        + ring(away, 0.62, 0.0008) * 0.24 + ring(away, 0.92, 0.0008) * 0.16;
      color += uGold * zones * 0.5 * shown;
      vec4 wave = waves(acos(clamp(dot(cell.xyz, uHome), -1.0, 1.0)));
      color += wave.rgb * (0.28 + 0.95 * line);
      gl_FragColor = vec4(color, 1.0);
    }
  `,
});

/** The thin air that glows at the outline of the globe: gold behind the fort, blue everywhere else. */
const AIR = {
  vertexShader: /* glsl */ `
    uniform vec2 uScreen, uCenter;
    uniform float uRadius;
    varying vec2 vPlane; // 1 on the outline of the globe
    void main() {
      vPlane = (position.xy * 0.5 * uScreen - uCenter) / uRadius;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uAir, uGold;
    uniform vec2 uGlow; // direction of the fort on the screen, and how close it is to the outline
    uniform float uReveal, uRadius;
    varying vec2 vPlane;
    void main() {
      float away = length(vPlane) - 1.0;
      vec2 way = vPlane / max(length(vPlane), 1e-4);
      float sun = pow(max(0.0, 0.5 + 0.5 * dot(way, vec2(sin(uGlow.x), cos(uGlow.x)))), 14.0) * uGlow.y;
      float lit = 0.30 + 0.70 * pow(max(0.0, 0.5 + 0.5 * dot(way, vec2(-0.62, 0.784))), 1.6);
      float strength = away < 0.0
        ? exp(away * 11.0) * 0.20 + exp(away * 46.0) * 0.40
        : exp(-away * 30.0) * 0.60 + exp(-away * 7.0) * 0.15;
      float thin = exp(-abs(away) * uRadius * 0.55) * 0.8;
      vec3 color = uAir * (strength + thin) * lit * (1.0 - 0.9 * sun);
      color += uGold * (strength * 0.42 + thin * 0.9) * sun;
      gl_FragColor = vec4(color * smoothstep(0.05, 0.6, uReveal), 1.0);
    }
  `,
};

const SKY = {
  vertexShader: /* glsl */ `
    attribute vec3 trait; // size, brightness, tint
    uniform float uTime, uPixel, uReveal;
    varying vec4 vLight;
    void main() {
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = trait.x * uPixel;
      float twinkle = 0.78 + 0.22 * sin(uTime * (0.6 + trait.z * 1.7) + trait.z * 40.0);
      vLight = vec4(mix(vec3(0.62, 0.78, 1.0), vec3(1.0, 0.86, 0.66), trait.z), trait.y * twinkle * uReveal);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec4 vLight;
    void main() {
      vec2 at = gl_PointCoord * 2.0 - 1.0;
      gl_FragColor = vec4(vLight.rgb * vLight.a * exp(-dot(at, at) * 3.2), 1.0);
    }
  `,
};

/** The same sequence on every visit, so that the sky does not change. */
function randomizer(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

function createStars(uniforms: Uniforms): THREE.Points {
  const random = randomizer(20270101);
  const places: Vector[] = [];
  const traits: number[] = [];
  for (let star = 0; star < STARS; star += 1) {
    const [height, turn] = [random() * 2 - 1, random() * 2 * Math.PI];
    const across = Math.sqrt(1 - height * height);
    places.push([across * Math.cos(turn) * 9, height * 9, across * Math.sin(turn) * 9]);
    const rare = random() ** 7;
    traits.push(1.6 + 3.4 * rare, 0.10 + 0.32 * random() + 1.1 * rare, random());
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(places.flat(), 3));
  geometry.setAttribute('trait', new THREE.Float32BufferAttribute(traits, 3));
  const points = new THREE.Points(geometry, light(SKY, uniforms));
  points.frustumCulled = false;
  points.renderOrder = 9;
  return points;
}

/** `world` turns with the globe, `air` stays in place on the screen. */
export function createBackdrop(frequency: number, uniforms: Uniforms) {
  const sea = solid(SEA(frequency), uniforms);
  return {
    world: [show(new THREE.SphereGeometry(1, 160, 120), sea, 0), createStars(uniforms)],
    air: show(new THREE.PlaneGeometry(2, 2), light(AIR, uniforms, false), 3),
  };
}
