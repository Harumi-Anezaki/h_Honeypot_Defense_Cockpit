/** Positions on a sphere of radius 1: y points to the north pole, z to latitude 0 and longitude 0. */
export type Vector = [number, number, number];

const DEGREE = Math.PI / 180;

export function toVector(lat: number, lng: number): Vector {
  const [phi, lambda] = [lat * DEGREE, lng * DEGREE];
  return [Math.cos(phi) * Math.sin(lambda), Math.sin(phi), Math.cos(phi) * Math.cos(lambda)];
}

export function toPlace([x, y, z]: Vector): { lat: number; lng: number } {
  return { lat: Math.asin(Math.max(-1, Math.min(1, y))) / DEGREE, lng: Math.atan2(x, z) / DEGREE };
}

function dot(a: Vector, b: Vector): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Angle between two positions, in radians. */
export function angleBetween(a: Vector, b: Vector): number {
  return Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
}

/** The directions east and north, as seen by someone who stands at this position. */
export function compassAt(place: Vector): { east: Vector; north: Vector } {
  const [x, y, z] = place;
  const length = Math.hypot(x, z) || 1;
  const east: Vector = [z / length, 0, -x / length];
  return { east, north: [y * east[2], z * east[0] - x * east[2], -y * east[0]] };
}

/** Direction from one position to another, in degrees clockwise from north. */
export function bearing(from: Vector, to: Vector): number {
  const { east, north } = compassAt(from);
  return Math.atan2(dot(to, east), dot(to, north)) / DEGREE;
}

/** The same direction, written as the number of degrees nearest to `reference`. */
export function nearestTurn(degrees: number, reference: number): number {
  return reference + ((((degrees - reference) % 360) + 540) % 360) - 180;
}
