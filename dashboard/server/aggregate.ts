/** Turn the stored rows into the numbers and lists the page shows. */
import {
  CATEGORY_IDS,
  RANGES,
  type CategoryId,
  type CountryCount,
  type DashboardData,
  type Place,
  type Range,
  type Source,
  type StreamEvent,
} from '../shared/model.ts';
import type { LogEvent } from './event.ts';
import { countryPlace, type GeoLookup } from './geo.ts';
import type { Snapshot } from './log-store.ts';

const HOUR = 60 * 60 * 1000;
const QUARTER = HOUR / 4; // every time zone offset is a multiple of 15 minutes
const TOP_PATHS = 10;
const STREAM_LENGTH = 100;

export interface Query {
  source: Source;
  range: Range;
  /** Include submitted passwords and request bodies. */
  reveal: boolean;
}

function bump<K>(counts: Map<K, number>, key: K): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function toStreamEvent(event: LogEvent, geo: GeoLookup, reveal: boolean): StreamEvent {
  const { code, simulated } = geo.lookUp(event.ip);
  const { kind: _kind, password, body, query, ...rest } = event;
  const hasPassword = password !== null;
  return {
    ...rest,
    country: code ? (countryPlace(code)?.name ?? null) : null,
    simulated,
    hasPassword,
    password: reveal ? password : null,
    body: reveal ? body : null,
    // A login sent as GET carries the password in the query string.
    query: hasPassword && !reveal ? '' : query,
  };
}

export function summarize(
  snapshot: Snapshot,
  query: Query,
  geo: GeoLookup,
  home: Place,
  now = Date.now(),
): DashboardData {
  let first = Infinity;
  let last = -Infinity;
  for (const rows of snapshot.rows) {
    for (const { time } of rows) {
      if (time < first) first = time;
      if (time > last) last = time;
    }
  }
  const empty = last === -Infinity;
  // Simulated logs end when they were generated, so their ranges are counted back from the last event.
  const to = query.source === 'mock' && !empty ? last : now;
  const hours = RANGES[query.range];
  const from = hours === null ? first : to - hours * HOUR;

  const ips = new Set<string>();
  const byCountry = new Map<string, number>();
  const byPath = new Map<string, number>();
  const byCategory = new Map<CategoryId, number>();
  const byQuarter = new Map<number, number>();
  let total = 0;
  let simulated = 0;
  let unknownCountry = 0;
  for (const rows of snapshot.rows) {
    for (const row of rows) {
      if (row.time < from || row.time > to) continue;
      total += 1;
      ips.add(row.ip);
      if (row.simulated) simulated += 1;
      if (row.code) bump(byCountry, row.code);
      else unknownCountry += 1;
      if (row.path) bump(byPath, row.path);
      bump(byCategory, row.category);
      bump(byQuarter, Math.floor(row.time / QUARTER));
    }
  }

  const hourly = new Array<number>(24).fill(0);
  for (const [quarter, count] of byQuarter) hourly[new Date(quarter * QUARTER).getHours()] += count;

  const paths = [...byPath].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const countries: CountryCount[] = [...byCountry]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .flatMap(([code, count]) => {
      const place = countryPlace(code);
      return place ? [{ code, count, ...place }] : [];
    });
  const gaps = snapshot.gaps.filter((gap) => gap.time >= from && gap.time <= to);

  return {
    source: query.source,
    range: query.range,
    from: empty ? null : from,
    to: empty ? null : to,
    total,
    uniqueIps: ips.size,
    simulated,
    unknownCountry,
    countries,
    hourly,
    topPaths: paths.slice(0, TOP_PATHS).map(([path, count]) => ({ path, count })),
    otherPaths: Math.max(0, paths.length - TOP_PATHS),
    categories: CATEGORY_IDS.map((id) => ({ id, count: byCategory.get(id) ?? 0 })),
    missing: {
      suppressed: gaps.reduce((sum, gap) => sum + gap.suppressed, 0),
      refused: gaps.reduce((sum, gap) => sum + gap.refused, 0),
      unreadableLines: snapshot.unreadableLines,
      unreadableFiles: snapshot.unreadableFiles,
      skippedFiles: snapshot.skippedFiles,
    },
    geoData: geo.version,
    home,
    events: snapshot.recent
      .filter((event) => event.time >= from && event.time <= to)
      .slice(0, STREAM_LENGTH)
      .map((event) => toStreamEvent(event, geo, query.reveal)),
  };
}
