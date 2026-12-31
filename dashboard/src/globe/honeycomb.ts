/** A sphere covered with a honeycomb: hexagons, and the twelve pentagons that no sphere can avoid. */
import type { Vector } from './sphere.ts';

export interface Cell {
  center: Vector;
  /** In order around the centre, on the unit sphere. */
  corners: Vector[];
}

const G = (1 + Math.sqrt(5)) / 2;
/** An icosahedron. */
export const POINTS: Vector[] = [
  ...([[-1, G, 0], [1, G, 0], [-1, -G, 0], [1, -G, 0]] as Vector[]),
  ...([[0, -1, G], [0, 1, G], [0, -1, -G], [0, 1, -G]] as Vector[]),
  ...([[G, 0, -1], [G, 0, 1], [-G, 0, -1], [-G, 0, 1]] as Vector[]),
];
export const FACES = [
  ...[[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11]],
  ...[[1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8]],
  ...[[3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9]],
  ...[[4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]],
];

function normalize([x, y, z]: Vector): Vector {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

function middle(...points: Vector[]): Vector {
  return normalize([0, 1, 2].map((axis) => points.reduce((sum, point) => sum + point[axis], 0)) as Vector);
}

/** Sort the corners by their direction as seen from above the centre. */
function arrange(center: Vector, corners: Vector[]): Vector[] {
  const [nx, ny, nz] = center;
  const [ux, uy, uz] = normalize(Math.abs(ny) < 0.9 ? [nz, 0, -nx] : [0, -nz, ny]);
  const [vx, vy, vz] = [ny * uz - nz * uy, nz * ux - nx * uz, nx * uy - ny * ux];
  const direction = ([x, y, z]: Vector) => Math.atan2(x * vx + y * vy + z * vz, x * ux + y * uy + z * uz);
  return corners.sort((a, b) => direction(a) - direction(b));
}

/** Each edge of the icosahedron is split `frequency` times, which gives 10 × frequency² + 2 cells. */
export function buildHoneycomb(frequency: number): Cell[] {
  const cells = new Map<string, Cell>();
  // Neighbouring faces share the points on their edge, so a point is named by its corner weights.
  const cellAt = (face: number[], weights: number[]): Cell => {
    const parts = face.map((point, index) => [point, weights[index]]).filter(([, weight]) => weight > 0);
    const name = parts.sort((a, b) => a[0] - b[0]).join('/');
    let cell = cells.get(name);
    if (!cell) {
      const along = (axis: number) => parts.reduce((sum, [point, weight]) => sum + POINTS[point][axis] * weight, 0);
      cell = { center: normalize([along(0), along(1), along(2)]), corners: [] };
      cells.set(name, cell);
    }
    return cell;
  };
  const join = (...around: Cell[]) => {
    const corner = middle(...around.map(({ center }) => center));
    for (const { corners } of around) corners.push(corner);
  };
  for (const face of FACES) {
    const grid = Array.from({ length: frequency + 1 }, (_, i) =>
      Array.from({ length: frequency + 1 - i }, (_, j) => cellAt(face, [frequency - i - j, i, j])),
    );
    for (let i = 0; i < frequency; i += 1) {
      for (let j = 0; i + j < frequency; j += 1) {
        join(grid[i][j], grid[i + 1][j], grid[i][j + 1]);
        if (i + j < frequency - 1) join(grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]);
      }
    }
  }
  return [...cells.values()].map(({ center, corners }) => ({ center, corners: arrange(center, corners) }));
}
