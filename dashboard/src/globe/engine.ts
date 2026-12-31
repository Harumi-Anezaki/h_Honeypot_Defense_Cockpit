/** Draws the globe on a canvas. React tells it what to show; it knows nothing about the log itself. */
import * as THREE from 'three';
import type { Place } from '../../shared/model.ts';
import { countryAt } from './atlas.ts';
import { createBackdrop } from './backdrop.ts';
import { Director, paceOver } from './director.ts';
import { Finish } from './finish.ts';
import { createFort } from './fort.ts';
import { buildHoneycomb } from './honeycomb.ts';
import { placeLabels, type Label } from './labels.ts';
import { Land } from './land.ts';
import { Lens, type Frame } from './lens.ts';
import { Hits, type Uniforms } from './paint.ts';
import { angleBetween, bearing, toPlace, toVector, type Vector } from './sphere.ts';
import { Traffic } from './traffic.ts';

const FREQUENCY = 64;
const REVEAL_SECONDS = 2.6;
const RADIAN = 180 / Math.PI;
/** More pixels than this cost more than they show. */
const MOST_PIXELS = 2_600_000;
/** The clock of the shaders goes back to this many seconds before their numbers get too coarse for smooth motion. */
const LATE = 3600;

export interface Palette {
  sea: Vector;
  air: Vector;
  land: Vector;
  gold: Vector;
}

interface Source {
  code: string;
  lat: number;
  lng: number;
  count: number;
}

export class GlobeEngine {
  /** The most important first. */
  labels: Label[] = [];
  /** Resolves with the first picture. */
  readonly ready: Promise<void>;
  /** Called with the country under the pointer, or null. */
  onPoint: (code: string | null) => void = () => {};
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly finish: Finish;
  private readonly scene = new THREE.Scene();
  private readonly hits = new Hits();
  private readonly director: Director;
  private readonly lens: Lens;
  private readonly land: Land;
  private readonly traffic: Traffic;
  private readonly watcher: IntersectionObserver;
  /** Ends when the globe is taken away. */
  private readonly life = new AbortController();
  private readonly uniforms: Uniforms;
  private readonly home: Vector;
  private sources: (Source & { place: Vector })[] = [];
  private size = { width: 1, height: 1, frame: { left: 0, top: 0, width: 1, height: 1 } as Frame };
  private pointer: { x: number; y: number; time: number } | null = null;
  private pointed: string | null = null;
  private motion: boolean;
  private onScreen = true;
  private request = 0;
  private last = 0;
  private awakeUntil = 0;
  /** When the first picture was drawn. Before that, the clock stands still. */
  private born: number | null = null;

  constructor(canvas: HTMLCanvasElement, home: Place, palette: Palette, motion: boolean) {
    this.canvas = canvas;
    this.motion = motion;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.home = toVector(home.lat, home.lng);
    const color = (value: Vector) => ({ value: new THREE.Vector3(...value) });
    this.uniforms = {
      ...this.hits.uniforms,
      uTime: { value: 0 },
      uReveal: { value: 0 },
      uStill: { value: motion ? 0 : 1 },
      uScreen: { value: new THREE.Vector2(1, 1) },
      uCenter: { value: new THREE.Vector2() },
      uRadius: { value: 1 },
      uPixel: { value: 1 },
      uGlow: { value: new THREE.Vector2() },
      uFlare: { value: new THREE.Vector3() },
      uCeiling: { value: 0 },
      uHome: color(this.home),
      uSea: color(palette.sea),
      uAir: color(palette.air),
      uLand: color(palette.land),
      uGold: color(palette.gold),
    };
    this.director = new Director(motion);
    this.lens = new Lens(this.home);

    this.land = new Land(buildHoneycomb(FREQUENCY), this.home, this.uniforms);
    this.traffic = new Traffic(this.home, palette.gold, this.uniforms);
    const backdrop = createBackdrop(FREQUENCY, this.uniforms);
    const fort = createFort(this.home, palette.gold, this.uniforms);
    this.lens.world.add(...backdrop.world, this.land.mesh, ...this.traffic.meshes, ...fort);
    this.scene.add(this.lens.world, backdrop.air);
    this.finish = new Finish(this.renderer, this.uniforms);

    const { signal } = this.life;
    canvas.addEventListener('pointerdown', this.press, { signal });
    canvas.addEventListener('pointermove', this.move, { signal });
    canvas.addEventListener('pointerup', this.release, { signal });
    canvas.addEventListener('pointercancel', this.release, { signal });
    canvas.addEventListener('pointerleave', () => this.point(null), { signal });
    this.watcher = new IntersectionObserver(([entry]) => {
      this.onScreen = entry.isIntersecting;
      this.wake(0.1);
    });
    this.watcher.observe(canvas);
    this.ready = this.finish.prepare(this.scene, this.lens.camera).then(this.begin);
  }

  /** All values are CSS pixels. */
  resize(width: number, height: number, frame: Frame): void {
    this.size = { width, height, frame };
    const ratio = Math.min(window.devicePixelRatio, 2, Math.sqrt(MOST_PIXELS / (width * height)));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.finish.resize(this.canvas.width, this.canvas.height);
    this.uniforms.uScreen.value.set(width, height);
    this.uniforms.uPixel.value = ratio;
    this.uniforms.uCeiling.value = frame.top;
    if (this.born === null) return;
    // At once: a new size has emptied the canvas.
    this.draw(performance.now());
    this.wake(0.1);
  }

  setTraffic(countries: Source[]): void {
    const highest = Math.max(1, ...countries.map(({ count }) => count));
    const level = (count: number) => Math.sqrt(count / highest);
    this.sources = countries.map((country) => ({ ...country, place: toVector(country.lat, country.lng) }));
    this.director.pace = paceOver(
      this.sources.map(({ place, count }) => ({ turn: bearing(this.home, place) - 180, level: level(count) })),
    );
    this.land.setTraffic(new Map(countries.map(({ code, count }) => [code, level(count)])));
    this.traffic.setTraffic(this.sources.map(({ place, count }) => ({ place, level: level(count) })));
    this.wake(0.1);
  }

  /** When still, the lines alone show where the records came from. */
  setMotion(motion: boolean): void {
    this.motion = motion;
    this.uniforms.uStill.value = motion ? 0 : 1;
    this.wake(0.1);
  }

  /** Play one record: its country rises, a light flies, and the shield sends its colour through the honeycomb. */
  launch(from: { code: string; lat: number; lng: number }, tint: Vector): void {
    this.rewind();
    const now = this.time(performance.now());
    const color = new THREE.Vector3(...tint);
    this.land.flash(from.code, color, now);
    const arrival = this.traffic.launch(toVector(from.lat, from.lng), color, now);
    this.hits.add(arrival.place, color, arrival.time);
    this.wake(5);
  }

  highlight(code: string | null): void {
    this.land.highlight(code);
    this.wake(0.1);
  }

  /** Turn to a country, a little from the side, so that its line to the server keeps the shape of an arc. */
  visit({ lat, lng }: { lat: number; lng: number }): void {
    const place = toVector(lat, lng);
    const away = angleBetween(this.home, place);
    // The same angle moves a country further out of the middle when it is a quarter of the globe away.
    const aside = Math.min(24, 11 / Math.sin(away));
    this.director.visit({ turn: bearing(this.home, place) - 180 + aside, lean: away * RADIAN + 26, near: 0.25 });
    this.wake(3);
  }

  dispose(): void {
    this.life.abort();
    cancelAnimationFrame(this.request);
    this.watcher.disconnect();
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Points)) return;
      object.geometry.dispose();
      object.material.dispose();
    });
    this.land.dispose();
    this.finish.dispose();
    this.renderer.dispose();
  }

  private readonly begin = (): void => {
    if (this.life.signal.aborted) return;
    this.draw(performance.now());
    this.born = performance.now();
    this.wake(REVEAL_SECONDS + 1);
  };

  private time(now: number): number {
    return this.born === null ? 0 : Math.max(0, now - this.born) / 1000;
  }

  /** Everything keeps its distance in time, so that nothing jumps. */
  private rewind(): void {
    const extra = this.time(performance.now()) - LATE;
    if (this.born === null || extra < LATE) return;
    this.born += extra * 1000;
    for (const part of [this.hits, this.traffic, this.land]) part.rewind(extra);
  }

  /** Keep drawing for a while. Without this, and without motion, nothing is redrawn. */
  private wake(seconds: number): void {
    this.awakeUntil = Math.max(this.awakeUntil, performance.now() + seconds * 1000);
    this.schedule();
  }

  private schedule(): void {
    if (this.born === null || this.life.signal.aborted || this.request !== 0 || !this.onScreen) return;
    this.request = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    this.request = 0;
    const seconds = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const moved = this.director.step(seconds, this.motion);
    this.draw(now);
    if (moved || this.motion || now < this.awakeUntil) this.schedule();
  };

  private draw(now: number): void {
    const time = this.time(now);
    this.uniforms.uTime.value = time;
    this.uniforms.uReveal.value = this.motion ? Math.min(1, time / REVEAL_SECONDS) : 1;
    this.aim();
    this.finish.render(this.scene, this.lens.camera);
    placeLabels(this.labels, this.lens, this.size.frame);
  }

  /** Point the camera, and tell the shaders where the globe and the fort are on the screen. */
  private aim(): void {
    const { width, height, frame } = this.size;
    const { lean } = this.director.pose;
    this.lens.aim(this.director.pose, width, height, frame);
    const { x, y, radius } = this.lens;
    const fort = this.lens.project(this.home, 0.1);
    const { uRadius, uCenter, uGlow, uFlare } = this.uniforms;
    uRadius.value = radius;
    uCenter.value.set(x - width / 2, height / 2 - y);
    const behind = Math.max(0, Math.min(1, lean / 40, (150 - lean) / 60));
    uGlow.value.set(Math.atan2(fort.x - x, y - fort.y), behind);
    uFlare.value.set(fort.x / width, 1 - fort.y / height, fort.seen * 0.8);
  }

  private point(code: string | null): void {
    if (code === this.pointed) return;
    this.pointed = code;
    this.onPoint(code);
  }

  private readonly press = (event: PointerEvent): void => {
    if (event.button !== 0 || !this.lens.locate(event.offsetX, event.offsetY)) return;
    this.canvas.setPointerCapture(event.pointerId);
    this.pointer = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    this.director.dragging = true;
  };

  private readonly move = (event: PointerEvent): void => {
    if (this.pointer) {
      const degrees = RADIAN / this.lens.radius;
      const [x, y] = [event.clientX - this.pointer.x, event.clientY - this.pointer.y];
      this.director.drag(x * degrees, -y * degrees, (event.timeStamp - this.pointer.time) / 1000);
      this.pointer = { x: event.clientX, y: event.clientY, time: event.timeStamp };
      this.wake(3);
    }
    const place = this.lens.locate(event.offsetX, event.offsetY);
    this.canvas.style.cursor = this.pointer ? 'grabbing' : place ? 'grab' : '';
    if (!place) return this.point(null);
    // Small countries are easier to hit through their mark than through their outline.
    const near = this.sources.find((source) => angleBetween(source.place, place) < 0.03);
    const { lat, lng } = toPlace(place);
    this.point(near?.code ?? countryAt(lat, lng));
  };

  private readonly release = (): void => {
    this.pointer = null;
    this.director.dragging = false;
    this.wake(3);
  };
}
