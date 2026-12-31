/** Moves the camera like a film: two shots that take turns, a drag by the reader, or a visit to a chosen country. */
import { nearestTurn } from './sphere.ts';

export interface Pose {
  /** Direction from which the server is seen, in degrees. At 0, north is up. */
  turn: number;
  /** Angle from the middle of the globe's face up to the server, in degrees. */
  lean: number;
  /** 0 shows the whole world, 1 stands close to the server. */
  near: number;
}

/** `spin` is how fast the world turns around the server, in degrees per second. */
const SHOTS = [
  { seconds: 24, near: 1, lean: 40, spin: 1.2 },
  { seconds: 32, near: 0, lean: 46, spin: 2.6 },
];
const FIRST: Pose = { turn: 52, lean: SHOTS[0].lean, near: SHOTS[0].near };
/** Where the opening move comes from: high above, with the server far away at the horizon. */
const OPENING: Pose = { turn: 4, lean: 62, near: 0 };
const REST_AFTER_DRAG = 6;
const VISIT_SECONDS = 10;

/** How fast to turn: slowly where many records come into view, quickly on over the empty sea. `level` is 0 to 1. */
export function paceOver(sights: { turn: number; level: number }[]): (turn: number) => number {
  const share = (degrees: number) => Math.max(0, Math.cos((degrees * Math.PI) / 180)) ** 2;
  const seen = (from: number) => sights.reduce((sum, { turn, level }) => sum + level * share(turn - from), 0);
  const most = Math.max(...Array.from({ length: 36 }, (_, step) => seen(step * 10)));
  return (turn) => (most > 0 ? 2.8 - 2.2 * (seen(turn) / most) : 1);
}

/** A value that follows its goal without a jerk, neither at the start nor at the end. */
class Follower {
  speed = 0;
  value: number;

  constructor(value: number) {
    this.value = value;
  }

  follow(goal: number, eagerness: number, seconds: number): void {
    const away = this.value - goal;
    const push = (this.speed + eagerness * away) * seconds;
    const fade = Math.exp(-eagerness * seconds);
    this.speed = (this.speed - eagerness * push) * fade;
    this.value = goal + (away + push) * fade;
  }

  /** Go on by itself, with a speed that approaches the given one. */
  glide(speed: number, seconds: number): void {
    this.speed += (speed - this.speed) * (1 - Math.exp(-2.4 * seconds));
    this.value += this.speed * seconds;
  }
}

export class Director {
  dragging = false;
  /** Multiplies the speed of the film. See paceOver(). */
  pace: (turn: number) => number = () => 1;
  private readonly turn: Follower;
  private readonly lean: Follower;
  private readonly near: Follower;
  private time = 0;
  private hold = 0;
  private visiting: Pose | null = null;

  /** `opening` starts with a flight towards the server. */
  constructor(opening: boolean) {
    const { turn, lean, near } = opening ? OPENING : FIRST;
    [this.turn, this.lean, this.near] = [new Follower(turn), new Follower(lean), new Follower(near)];
    if (opening) this.turn.speed = (FIRST.turn - turn) / 2;
  }

  get pose(): Pose {
    return { turn: this.turn.value, lean: this.lean.value, near: this.near.value };
  }

  drag(turn: number, lean: number, seconds: number): void {
    const share = Math.min(1, seconds * 20);
    for (const [part, change] of [[this.turn, turn], [this.lean, lean]] as const) {
      part.value += change;
      part.speed += (change / Math.max(seconds, 0.004) - part.speed) * share;
    }
    this.keepUpright();
    this.visiting = null;
    this.hold = REST_AFTER_DRAG;
  }

  visit(pose: Pose): void {
    this.visiting = pose;
    this.hold = VISIT_SECONDS;
  }

  /** Returns whether anything moved. `running` is false while the reader has stopped all motion. */
  step(seconds: number, running: boolean): boolean {
    const before = this.pose;
    if (!this.dragging) {
      this.hold = Math.max(0, this.hold - seconds);
      if (running && this.hold === 0) this.visiting = null;
      if (this.visiting) this.approach(this.visiting, seconds);
      else if (running && this.hold === 0) this.film(seconds);
      else for (const part of [this.turn, this.lean]) part.glide(0, seconds);
      this.keepUpright();
    }
    const { turn, lean, near } = this.pose;
    return Math.abs(turn - before.turn) + Math.abs(lean - before.lean) + Math.abs(near - before.near) * 50 > 1e-3;
  }

  private film(seconds: number): void {
    this.time += seconds;
    let rest = this.time % SHOTS.reduce((sum, shot) => sum + shot.seconds, 0);
    const shot = SHOTS.find((candidate) => (rest -= candidate.seconds) < 0) ?? SHOTS[0];
    this.turn.glide(shot.spin * this.pace(this.turn.value), seconds);
    this.lean.follow(shot.lean, 0.9, seconds);
    this.near.follow(shot.near, 0.9, seconds);
  }

  private approach({ turn, lean, near }: Pose, seconds: number): void {
    this.turn.follow(nearestTurn(turn, this.turn.value), 1.9, seconds);
    this.lean.follow(lean, 1.9, seconds);
    this.near.follow(near, 1.9, seconds);
  }

  private keepUpright(): void {
    const { value } = this.lean;
    this.lean.value = Math.max(4, Math.min(176, value));
    if (this.lean.value !== value) this.lean.speed = 0;
  }
}
