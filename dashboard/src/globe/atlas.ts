/** Which country is at a given place, answered from the map data in the bundle. */
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import world from 'world-atlas/countries-110m.json' with { type: 'json' };
import isoCodes from './country-codes.json' with { type: 'json' };
import { nearestTurn } from './sphere.ts';

/** Areas the map lists without an ISO number. */
const UNNUMBERED: Record<string, string> = { 'N. Cyprus': 'CY', Somaliland: 'SO', Kosovo: 'XK' };

type Ring = [lng: number, lat: number][];
interface Shape {
  code: string;
  rings: Ring[];
  west: number;
  east: number;
  south: number;
  north: number;
}

/**
 * The map's outlines run across the 180th meridian and around the south pole. Unrolled like this,
 * they can be tested as ordinary flat polygons.
 */
function unroll(outline: number[][]): Ring {
  const ring: Ring = [];
  for (const [lng, lat] of outline) {
    ring.push([ring.length ? nearestTurn(lng, ring[ring.length - 1][0]) : lng, lat]);
  }
  const [first, last] = [ring[0], ring[ring.length - 1]];
  if (Math.abs(last[0] - first[0]) > 180) {
    const pole = first[1] < 0 ? -90 : 90;
    ring.push([last[0], pole], [first[0], pole]);
  }
  return ring;
}

function readShapes(): Shape[] {
  const topology = world as unknown as Topology<{ countries: GeometryCollection<{ name: string }> }>;
  return feature(topology, topology.objects.countries).features.flatMap(({ id, properties, geometry }) => {
    const code = (isoCodes as Record<string, string>)[String(id)] ?? UNNUMBERED[properties.name];
    const polygons =
      geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    return polygons.map((polygon) => {
      const rings = polygon.map(unroll);
      const [lngs, lats] = [rings[0].map(([lng]) => lng), rings[0].map(([, lat]) => lat)];
      return {
        code,
        rings,
        west: Math.min(...lngs),
        east: Math.max(...lngs),
        south: Math.min(...lats),
        north: Math.max(...lats),
      };
    });
  });
}

const SHAPES = readShapes();

function contains({ rings, west, east, south, north }: Shape, lat: number, place: number): boolean {
  if (lat < south || lat > north) return false;
  const lng = place < west ? place + 360 : place >= east ? place - 360 : place;
  if (lng < west || lng > east) return false;
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[j];
      if (y1 > lat !== y2 > lat && lng < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside;
    }
  }
  return inside;
}

/** Two-letter code of the country at this place, or null for the sea. */
export function countryAt(lat: number, lng: number): string | null {
  return SHAPES.find((shape) => contains(shape, lat, lng))?.code ?? null;
}
