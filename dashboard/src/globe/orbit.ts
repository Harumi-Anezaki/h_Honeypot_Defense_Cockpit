/** Where the camera looks from: it sways slowly by itself, follows a drag, and visits a chosen country. */
import { nearestTurn } from './sphere.ts';

interface Place {
  lat: number;
  lng: number;
}

const SWAY = 26;
const SWAY_SECONDS = 84;
const REST_AFTER_DRAG = 5;
const VISIT_SECONDS = 9;

export class Orbit {
  lat: number;
  lng: number;
  dragging = false;
  private readonly speed = { lat: 0, lng: 0 };
  private phase = 0;
  private hold = 0;
  private visit: Place | null = null;
  private readonly rest: Place;

  constructor(rest: Place) {
    this.rest = rest;
    this.lat = rest.lat;
    this.lng = rest.lng;
  }

  drag(lng: number, lat: number, seconds: number): void {
    this.lng += lng;
    this.lat = Math.max(-80, Math.min(80, this.lat + lat));
    const share = Math.min(1, seconds * 20);
    this.speed.lng += (lng / Math.max(seconds, 0.004) - this.speed.lng) * share;
    this.speed.lat += (lat / Math.max(seconds, 0.004) - this.speed.lat) * share;
    this.visit = null;
    this.hold = REST_AFTER_DRAG;
  }

  show(place: Place): void {
    this.visit = place;
    this.hold = VISIT_SECONDS;
    this.speed.lat = this.speed.lng = 0;
  }

  /** Returns whether anything moved. */
  step(seconds: number, sway: boolean): boolean {
    const before = [this.lat, this.lng];
    if (!this.dragging) {
      const glide = Math.exp(-seconds * 3.2);
      this.lng += this.speed.lng * seconds;
      this.lat = Math.max(-80, Math.min(80, this.lat + this.speed.lat * seconds));
      this.speed.lng *= glide;
      this.speed.lat *= glide;
      this.hold = Math.max(0, this.hold - seconds);
      if (this.visit) this.approach(this.visit, 1 - Math.exp(-seconds * 2.6));
      if (this.hold === 0 && sway) {
        this.visit = null;
        this.phase += (seconds / SWAY_SECONDS) * 2 * Math.PI;
        const lng = this.rest.lng + SWAY * Math.sin(this.phase);
        this.approach({ lat: this.rest.lat, lng }, 1 - Math.exp(-seconds * 0.9));
      }
    }
    return Math.abs(before[0] - this.lat) + Math.abs(before[1] - this.lng) > 1e-3;
  }

  private approach({ lat, lng }: Place, share: number): void {
    this.lat += (lat - this.lat) * share;
    this.lng += (nearestTurn(lng, this.lng) - this.lng) * share;
  }
}
