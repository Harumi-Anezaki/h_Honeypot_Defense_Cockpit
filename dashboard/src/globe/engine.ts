/** Draws the globe on a canvas. React tells it what to show; it knows nothing about the log itself. */
import * as THREE from 'three';
import type { Place } from '../../shared/model.ts';
import { countryAt } from './atlas.ts';
import { Cells, createBody, Lines, type Uniforms } from './layers.ts';
import { Orbit } from './orbit.ts';
import { angleBetween, toPlace, toVector, type Vector } from './sphere.ts';

/** Camera distance, in globe radii, and the slope of the line from there to the outline of the globe. */
const DISTANCE = 4;
const SLOPE = 1 / Math.sqrt(DISTANCE ** 2 - 1);
const REVEAL_SECONDS = 1.9;
const RADIAN = 180 / Math.PI;

interface Palette {
  page: Vector;
  air: Vector;
  land: Vector;
  white: Vector;
}

interface Traffic {
  code: string;
  lat: number;
  lng: number;
  count: number;
}

interface Label {
  element: HTMLElement;
  width: number;
  lat: number;
  lng: number;
}

export class GlobeEngine {
  labels: Label[] = [];
  /** Called with the country under the pointer, or null. */
  onPoint: (code: string | null) => void = () => {};
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.5, 12);
  private readonly world = new THREE.Group();
  private readonly orbit: Orbit;
  private readonly cells: Cells;
  private readonly lines: Lines;
  private readonly watcher: IntersectionObserver;
  private readonly uniforms: Uniforms;
  private readonly home: THREE.Vector3;
  private traffic: (Traffic & { place: Vector })[] = [];
  private size = { width: 1, height: 1, radius: 1 };
  private pointer: { x: number; y: number; time: number } | null = null;
  private pointed: string | null = null;
  private motion = true;
  private onScreen = true;
  private request = 0;
  private last = 0;
  private awakeUntil = 0;
  /** When the first picture was ready. The clock stands still until then, because the first one takes long. */
  private born: number | null = null;
  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, home: Place, palette: Palette) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const color = (value: Vector) => ({ value: new THREE.Vector3(...value) });
    this.uniforms = {
      uTime: { value: 0 },
      uReveal: { value: 0 },
      uBoost: { value: 1 },
      uScreen: { value: new THREE.Vector2(1, 1) },
      uPage: color(palette.page),
      uAir: color(palette.air),
      uLand: color(palette.land),
      uRadius: { value: 1 },
    };
    const target = toVector(home.lat, home.lng);
    this.home = new THREE.Vector3(...target);
    this.cells = new Cells(target, this.uniforms);
    this.lines = new Lines(target, palette.white, this.uniforms);
    this.world.add(this.cells.mesh, ...this.lines.meshes);
    this.scene.add(createBody(this.uniforms), this.world);
    this.camera.position.z = DISTANCE;
    // Look from the west of the server, so that most of the incoming lines are on this side.
    this.orbit = new Orbit({ lat: Math.max(-40, Math.min(34, home.lat)), lng: home.lng - 38 });

    canvas.addEventListener('pointerdown', this.press);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.release);
    canvas.addEventListener('pointercancel', this.release);
    canvas.addEventListener('pointerleave', this.leave);
    this.watcher = new IntersectionObserver(([entry]) => {
      this.onScreen = entry.isIntersecting;
      this.wake(0.1);
    });
    this.watcher.observe(canvas);
  }

  /** `radius` is the size of the globe's outline on screen. All values are CSS pixels. */
  resize(width: number, height: number, radius: number): void {
    this.size = { width, height, radius };
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.fov = 2 * Math.atan((height / 2 / radius) * SLOPE) * RADIAN;
    this.camera.updateProjectionMatrix();
    this.uniforms.uScreen.value.set(width, height);
    this.uniforms.uRadius.value = radius;
    this.draw(performance.now());
    this.born ??= performance.now();
    this.wake(REVEAL_SECONDS + 1);
  }

  setTraffic(countries: Traffic[]): void {
    const highest = Math.max(1, ...countries.map(({ count }) => count));
    this.traffic = countries.map((country) => ({ ...country, place: toVector(country.lat, country.lng) }));
    const level = (count: number) => Math.sqrt(count / highest);
    this.cells.setTraffic(new Map(countries.map(({ code, count }) => [code, level(count)])));
    this.lines.setTraffic(this.traffic.map(({ place, count }) => ({ place, level: level(count) })));
    this.wake(0.1);
  }

  /** When still, the lines alone show where the records came from. */
  setMotion(motion: boolean): void {
    this.motion = motion;
    this.uniforms.uBoost.value = motion ? 1 : 1.7;
    this.wake(0.1);
  }

  /** Play one record: the country lights up, a comet flies, and its arrival sends out a ripple. */
  launch(from: { code: string; lat: number; lng: number }, color: Vector): void {
    const now = this.time(performance.now());
    this.cells.flash(from.code, color, now);
    this.cells.ripple(color, this.lines.launch(toVector(from.lat, from.lng), color, now));
    this.wake(5);
  }

  highlight(code: string | null): void {
    this.cells.highlight(code);
    this.wake(0.1);
  }

  /** Turn to a country. Seen a little from the side, its line to the server keeps the shape of an arc. */
  visit({ lat, lng }: { lat: number; lng: number }): void {
    const country = new THREE.Vector3(...toVector(lat, lng));
    const aside = country.clone().cross(this.home).normalize();
    if (aside.y > 0) aside.negate();
    const view = country.addScaledVector(this.home, 0.2).addScaledVector(aside, 0.4).normalize();
    this.orbit.show(toPlace(view.toArray()));
    this.wake(3);
  }

  dispose(): void {
    cancelAnimationFrame(this.request);
    this.watcher.disconnect();
    for (const [name, listener] of [
      ['pointerdown', this.press],
      ['pointermove', this.move],
      ['pointerup', this.release],
      ['pointercancel', this.release],
      ['pointerleave', this.leave],
    ] as const) {
      this.canvas.removeEventListener(name, listener);
    }
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      object.material.dispose();
    });
    this.cells.dispose();
    this.renderer.dispose();
  }

  private time(now: number): number {
    return this.born === null ? 0 : Math.max(0, now - this.born) / 1000;
  }

  /** Keep drawing for a while. Without this, and without motion, nothing is redrawn. */
  private wake(seconds: number): void {
    this.awakeUntil = Math.max(this.awakeUntil, performance.now() + seconds * 1000);
    this.schedule();
  }

  private schedule(): void {
    if (this.request === 0 && this.onScreen) this.request = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    this.request = 0;
    const seconds = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const moved = this.orbit.step(seconds, this.motion);
    this.draw(now);
    if (moved || this.motion || now < this.awakeUntil) this.schedule();
  };

  private draw(now: number): void {
    const time = this.time(now);
    this.uniforms.uTime.value = time;
    const share = this.motion ? Math.min(1, time / REVEAL_SECONDS) : 1;
    this.uniforms.uReveal.value = 1 - (1 - share) ** 2;
    this.world.rotation.set(this.orbit.lat / RADIAN, -this.orbit.lng / RADIAN, 0);
    this.world.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
    this.placeLabels();
  }

  private placeLabels(): void {
    const { width, height, radius } = this.size;
    for (const { element, lat, lng, width: wide } of this.labels) {
      const at = new THREE.Vector3(...toVector(lat, lng)).applyMatrix4(this.world.matrixWorld);
      // 1 / DISTANCE is the height at which a point disappears behind the outline.
      const seen = Math.max(0, Math.min(1, (at.z - 1 / DISTANCE) / 0.16));
      const scale = radius / SLOPE / (DISTANCE - at.z);
      const x = width / 2 + at.x * scale;
      // Beside its mark: on the right, or on the left where the window ends.
      const side = x + wide + 24 > width ? -wide - 16 : 16;
      element.style.transform = `translate(${x + side}px, ${height / 2 - at.y * scale}px)`;
      element.style.opacity = String(seen);
    }
  }

  /** The place on the globe under a point of the canvas. */
  private locate(x: number, y: number): Vector | null {
    const { width, height, radius } = this.size;
    const across = ((x - width / 2) / radius) * SLOPE;
    const up = ((height / 2 - y) / radius) * SLOPE;
    const ray = new THREE.Vector3(across, up, -1).normalize();
    const along = -ray.z * DISTANCE;
    const inside = along ** 2 - (DISTANCE ** 2 - 1);
    if (inside < 0) return null;
    const hit = ray.multiplyScalar(along - Math.sqrt(inside)).add(this.camera.position);
    return hit.applyMatrix4(this.world.matrixWorld.clone().invert()).toArray();
  }

  private point(code: string | null): void {
    if (code === this.pointed) return;
    this.pointed = code;
    this.onPoint(code);
  }

  private readonly press = (event: PointerEvent): void => {
    if (event.button !== 0 || !this.locate(event.offsetX, event.offsetY)) return;
    this.canvas.setPointerCapture(event.pointerId);
    this.pointer = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    this.orbit.dragging = true;
  };

  private readonly move = (event: PointerEvent): void => {
    if (this.pointer) {
      const degrees = RADIAN / this.size.radius;
      const [x, y] = [event.clientX - this.pointer.x, event.clientY - this.pointer.y];
      this.orbit.drag(-x * degrees, y * degrees, (event.timeStamp - this.pointer.time) / 1000);
      this.pointer = { x: event.clientX, y: event.clientY, time: event.timeStamp };
      this.wake(3);
    }
    const place = this.locate(event.offsetX, event.offsetY);
    this.canvas.style.cursor = this.pointer ? 'grabbing' : place ? 'grab' : '';
    if (!place) return this.point(null);
    // Small countries are easier to hit through their mark than through their outline.
    const near = this.traffic.find((country) => angleBetween(country.place, place) < 0.03);
    const { lat, lng } = toPlace(place);
    this.point(near?.code ?? countryAt(lat, lng));
  };

  private readonly release = (): void => {
    this.pointer = null;
    this.orbit.dragging = false;
    this.wake(3);
  };

  private readonly leave = (): void => this.point(null);
}
