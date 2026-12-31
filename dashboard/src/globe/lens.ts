/** Where the camera stands, and what that means for the canvas: where a place is drawn, and what is under a point. */
import * as THREE from 'three';
import type { Pose } from './director.ts';
import { heightOf } from './land.ts';
import { groundAt, SHIELD } from './paint.ts';
import type { Vector } from './sphere.ts';

const RADIAN = 180 / Math.PI;
/** Camera distance in globe radii, for the shot of the whole world and for the one close to the server. */
const DISTANCE = [3.5, 2.35];

/** The part of the canvas that nothing else covers, in CSS pixels. The globe goes on below it. */
export interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
}

const mix = (from: number, to: number, share: number) => from + (to - from) * share;

export class Lens {
  readonly camera = new THREE.Camera();
  /** Everything that turns with the globe. */
  readonly world = new THREE.Group();
  /** Centre and radius of the outline of the globe, in CSS pixels. */
  x = 0;
  y = 0;
  radius = 1;
  private focal = 1;
  private distance = DISTANCE[0];
  private readonly home: Vector;
  /** Turns the server to the top of the globe, with north pointing away from the reader. */
  private readonly upright: THREE.Matrix4;

  constructor(home: Vector) {
    this.home = home;
    this.upright = groundAt(home).transpose();
    this.world.matrixAutoUpdate = false;
    this.camera.matrixWorldAutoUpdate = false;
  }

  /** The globe may sit outside the middle of the canvas, but it always stays a circle. */
  aim({ turn, lean, near }: Pose, width: number, height: number, frame: Frame): void {
    const below = height - frame.top;
    const wide = Math.min(frame.width * 0.5, below * 0.62);
    const close = Math.min(Math.max(frame.width * 0.86, wide * 1.4), below * 1.2);
    this.distance = mix(DISTANCE[0], DISTANCE[1], near);
    this.radius = mix(wide, close, near);
    this.focal = this.radius * Math.sqrt(this.distance ** 2 - 1);
    this.world.matrix
      .makeRotationX((90 - lean) / RADIAN)
      .multiply(new THREE.Matrix4().makeRotationY(turn / RADIAN))
      .multiply(this.upright);
    this.world.updateMatrixWorld(true);
    // Whatever stands highest, the countries at the horizon or the shield, begins at the top of the frame.
    [this.x, this.y] = [frame.left + frame.width / 2, 0];
    this.y = frame.top + Math.max(this.radius * (1 + heightOf(1)), -this.project(this.home, SHIELD).y);

    const { x, y, distance, camera } = this;
    const front = distance - 1.6;
    const scale = front / this.focal;
    camera.projectionMatrix.makePerspective(
      -x * scale, (width - x) * scale, y * scale, (y - height) * scale, front, distance + 10,
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.matrixWorldInverse.makeTranslation(0, 0, -distance);
    camera.matrixWorld.makeTranslation(0, 0, distance);
  }

  /** Where a place is on the canvas, and how much of it is seen (0 to 1). `height`: above ground, in globe radii. */
  project(place: Vector, height: number): { x: number; y: number; seen: number } {
    const at = new THREE.Vector3(...place).multiplyScalar(1 + height).applyMatrix4(this.world.matrix);
    const scale = this.focal / (this.distance - at.z);
    const outside = Math.hypot(at.x, at.y) * scale - this.radius;
    const seen = at.z > 1 / this.distance ? 1 : Math.max(0, Math.min(1, outside / 12));
    return { x: this.x + at.x * scale, y: this.y - at.y * scale, seen };
  }

  /** The place on the globe under a point of the canvas. */
  locate(x: number, y: number): Vector | null {
    const ray = new THREE.Vector3((x - this.x) / this.focal, (this.y - y) / this.focal, -1).normalize();
    const along = -ray.z * this.distance;
    const inside = along ** 2 - (this.distance ** 2 - 1);
    if (inside < 0) return null;
    const hit = ray.multiplyScalar(along - Math.sqrt(inside)).add(new THREE.Vector3(0, 0, this.distance));
    return hit.applyMatrix4(this.world.matrix.clone().invert()).toArray();
  }
}
