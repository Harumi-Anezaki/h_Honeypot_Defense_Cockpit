/** Programs that run on the graphics chip. Colours arrive as uniforms; they are defined in styles.css. */

/** How many impacts can send a ripple through the honeycomb at the same time. */
export const RIPPLES = 10;

const SHARED = /* glsl */ `
  const vec3 LIGHT = vec3(-0.542, 0.641, 0.542);

  vec3 arcAt(vec3 start, vec3 end, float height, float t) {
    if (dot(end, end) < 0.5) return start * (1.0 + height * t); // no destination: straight up
    float angle = max(1e-3, acos(clamp(dot(start, end), -0.9995, 1.0)));
    vec3 ground = (sin((1.0 - t) * angle) * start + sin(t * angle) * end) / sin(angle);
    return normalize(ground) * (1.0 + height * 4.0 * t * (1.0 - t));
  }

  /** 1 where the globe stands between the camera and this point. */
  float covered(vec3 view) {
    vec3 center = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vec3 ray = normalize(view);
    float along = dot(center, ray);
    return smoothstep(1.0, 0.975, length(center - along * ray)) * step(along, length(view));
  }
`;

/** The page behind everything, with the dark body of the globe, its lit edge and the air around it. */
export const BODY = {
  vertexShader: /* glsl */ `
    uniform vec2 uScreen;
    uniform float uRadius;
    varying vec2 vPlane; // 1 on the outline of the globe
    void main() {
      vPlane = position.xy * uScreen * 0.5 / uRadius;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uPage, uAir;
    varying vec2 vPlane;
    float grain(vec2 at) { return fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453) - 0.5; }
    void main() {
      float distance = length(vPlane);
      float lit = 0.5 + 0.5 * dot(vPlane / max(length(vPlane), 1e-4), vec2(-0.64, 0.768));
      float strength;
      if (distance < 1.0) {
        strength = pow(distance, 22.0) * (0.10 + 0.75 * lit * lit) + pow(distance, 4.0) * 0.07 * lit;
      } else {
        float away = distance - 1.0;
        strength = (exp(-away * 34.0) * 0.5 + exp(-away * 7.0) * 0.17) * (0.12 + 0.88 * lit * lit);
      }
      gl_FragColor = vec4(uPage + uAir * strength + grain(gl_FragCoord.xy) / 160.0, 1.0);
    }
  `,
};

export const CELLS = {
  vertexShader: /* glsl */ `
    attribute vec3 center;
    attribute vec3 trait; // row of the country in uCountries (0: sea), a random number, angle from the server
    uniform float uTime, uReveal;
    uniform vec3 uLand;
    uniform sampler2D uCountries;
    uniform vec3 uRippleColor[${RIPPLES}];
    uniform float uRippleTime[${RIPPLES}];
    varying vec3 vColor;
    ${SHARED}
    void main() {
      int row = int(trait.x + 0.5);
      vec4 state = texelFetch(uCountries, ivec2(row, 0), 0); // share of the traffic, pointed at
      vec4 flash = texelFetch(uCountries, ivec2(row, 1), 0); // colour, time
      vec3 glow = vec3(0.0);
      float lift = 0.0;
      for (int i = 0; i < ${RIPPLES}; i++) {
        float age = uTime - uRippleTime[i];
        if (age < 0.0 || age > 2.1) continue;
        float gap = (trait.z - 0.02 - age * 0.32) / (0.026 + age * 0.018);
        float wave = exp(-gap * gap) * exp(-age * 1.15) * smoothstep(2.1, 1.0, age);
        glow += uRippleColor[i] * wave * (row > 0 ? 1.0 : 0.62);
        lift += wave;
      }
      float since = uTime - flash.a;
      if (row > 0 && since >= 0.0) {
        float burst = exp(-since * 1.7);
        glow += flash.rgb * burst * 0.85;
        lift += burst * 0.5;
      }
      // A ring of cells marks the ground around the server.
      float guard = (trait.z - 0.118) / 0.011;
      glow += uLand * exp(-guard * guard) * 0.17;

      float front = uReveal * 3.6;
      float edge = (trait.z - front) / 0.09;
      float shown = smoothstep(0.0, 0.3, front - trait.z);

      vec4 view = modelViewMatrix * vec4(position * (1.0 + 0.022 * lift), 1.0);
      vec3 normal = normalize((modelViewMatrix * vec4(center, 0.0)).xyz);
      float facing = dot(normal, normalize(-view.xyz));
      float light = 0.42 + 0.78 * max(0.0, dot(normal, LIGHT));
      float tone = row > 0 ? 0.105 + 0.80 * state.r + 0.35 * state.g : 0.022;
      tone *= 0.82 + 0.36 * trait.y;
      // Seen through the globe, the far side is only a hint.
      float side = facing > 0.0 ? smoothstep(0.0, 0.22, facing) * light : (row > 0 ? 0.13 : 0.0);
      vColor = (uLand * tone + glow) * shown * side + uLand * exp(-edge * edge) * (1.0 - uReveal) * side;
      gl_Position = projectionMatrix * view;
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vColor;
    void main() { gl_FragColor = vec4(vColor, 1.0); }
  `,
};

/** Ribbons that always face the camera. position.x runs along the arc, position.y across it. */
const RIBBON = /* glsl */ `
  attribute vec3 start, end, tint;
  attribute vec4 shape; // height, width in pixels, strength or start time, flight time
  uniform vec2 uScreen;
  varying vec2 vAt;
  varying vec3 vTint;
  varying float vSeen;
  ${SHARED}
  vec4 ribbon(float width) {
    vec4 view = modelViewMatrix * vec4(arcAt(start, end, shape.x, position.x), 1.0);
    vec4 here = projectionMatrix * view;
    vec4 before = projectionMatrix * modelViewMatrix * vec4(arcAt(start, end, shape.x, position.x - 0.01), 1.0);
    vec4 after = projectionMatrix * modelViewMatrix * vec4(arcAt(start, end, shape.x, position.x + 0.01), 1.0);
    vec2 way = (after.xy / after.w - before.xy / before.w) * uScreen;
    vec2 across = length(way) > 1e-4 ? normalize(vec2(-way.y, way.x)) : vec2(0.0, 1.0);
    vAt = position.xy;
    vTint = tint;
    vSeen = 1.0 - 0.88 * covered(view.xyz);
    here.xy += across * position.y * width / uScreen * here.w;
    return here;
  }
`;

/** One still line per country, wider and brighter with more records. */
export const THREADS = {
  vertexShader: /* glsl */ `
    ${RIBBON}
    uniform float uReveal;
    varying float vStrength;
    void main() {
      gl_Position = ribbon(shape.y);
      float direction = dot(end, end) < 0.5 ? 1.0 - position.x : 0.25 + 0.75 * position.x;
      vStrength = shape.z * direction * smoothstep(0.55, 1.0, uReveal);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uBoost;
    varying vec2 vAt;
    varying vec3 vTint;
    varying float vSeen, vStrength;
    void main() {
      gl_FragColor = vec4(vTint * (1.0 - smoothstep(0.35, 1.0, abs(vAt.y))) * vStrength * uBoost * vSeen, 1.0);
    }
  `,
};

/** One flying light per record that is being played. */
export const COMETS = {
  vertexShader: /* glsl */ `
    ${RIBBON}
    uniform float uTime;
    varying float vHead;
    void main() {
      gl_Position = ribbon(shape.y);
      vHead = (uTime - shape.z) / shape.w;
      if (vHead < 0.0 || vHead > 1.7) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 vAt;
    varying vec3 vTint;
    varying float vSeen, vHead;
    void main() {
      float behind = vHead - vAt.x;
      if (behind < 0.0) discard;
      float tail = pow(max(0.0, 1.0 - behind / 0.62), 2.2);
      float across = vAt.y * vAt.y;
      float core = exp(-across * 38.0);
      vec3 color = mix(vTint, vec3(1.0), 0.75 * core * tail) * (core + 0.34 * exp(-across * 5.0));
      gl_FragColor = vec4(color * tail * vSeen, 1.0);
    }
  `,
};

const BADGE = /* glsl */ `
  attribute vec3 start, end, tint;
  attribute vec4 shape;
  uniform vec2 uScreen;
  uniform float uTime;
  varying vec2 vAt;
  varying vec3 vTint;
  varying float vSeen;
  ${SHARED}
  void badge(vec3 place, float size) {
    vec4 view = modelViewMatrix * vec4(place, 1.0);
    vAt = position.xy;
    vTint = tint;
    vSeen = 1.0 - covered(view.xyz);
    gl_Position = projectionMatrix * view;
    gl_Position.xy += position.xy * size / uScreen * gl_Position.w;
  }
`;

/** The bright point at the front of each comet. */
export const HEADS = {
  vertexShader: /* glsl */ `
    ${BADGE}
    void main() {
      float head = (uTime - shape.z) / shape.w;
      badge(arcAt(start, end, shape.x, clamp(head, 0.0, 1.0)), 34.0);
      vSeen = max(vSeen, 0.12) * smoothstep(0.0, 0.05, head) * (1.0 - smoothstep(1.0, 1.12, head));
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 vAt;
    varying vec3 vTint;
    varying float vSeen;
    void main() {
      float away = dot(vAt, vAt);
      gl_FragColor = vec4((vTint * exp(-away * 9.0) * 0.8 + vec3(exp(-away * 130.0))) * vSeen, 1.0);
    }
  `,
};

/** A small hexagon at each country's position. shape.x: size in pixels, shape.y: strength. */
export const MARKS = {
  vertexShader: /* glsl */ `
    ${BADGE}
    void main() {
      badge(start * 1.002, shape.x);
      vSeen *= shape.y;
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 vAt;
    varying vec3 vTint;
    varying float vSeen;
    void main() {
      vec2 at = abs(vAt);
      float away = max(at.x * 0.866 + at.y * 0.5, at.y);
      float line = smoothstep(0.52, 0.60, away) * (1.0 - smoothstep(0.80, 0.88, away));
      float dot_ = 1.0 - smoothstep(0.20, 0.30, away);
      gl_FragColor = vec4(vTint * (line + dot_) * vSeen, 1.0);
    }
  `,
};
