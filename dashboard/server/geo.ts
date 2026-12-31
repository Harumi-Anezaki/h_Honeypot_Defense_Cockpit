/** IP address to country, using only files on this computer. No lookup ever leaves it. */
import { existsSync, readFileSync } from 'node:fs';
import { Reader, type CountryResponse } from 'mmdb-lib';
import countries from './countries.json' with { type: 'json' };
import mockCountries from './mock-countries.json' with { type: 'json' };

export interface GeoResult {
  code: string | null;
  /** True for addresses reserved for documentation, benchmarks or this computer: never a real attacker. */
  simulated: boolean;
}

const POSITIONS = countries as unknown as Record<string, [number, number]>;
const NAMES = new Intl.DisplayNames(['ja'], { type: 'region', style: 'short' });
const CACHE_LIMIT = 200_000;

export function countryPlace(code: string): { name: string; lat: number; lng: number } | null {
  if (!Object.hasOwn(POSITIONS, code)) return null;
  const [lat, lng] = POSITIONS[code];
  return { name: NAMES.of(code) ?? code, lat, lng };
}

function mockCountry(index: number): GeoResult {
  return { code: mockCountries[index] ?? null, simulated: true };
}

/** The reserved ranges used by tools/samples.py and the local probe. */
function lookUpReserved(ip: string): GeoResult | null {
  const benchmark = /^198\.18\.(\d+)\.\d+$/.exec(ip);
  if (benchmark) return mockCountry(Number(benchmark[1]));
  const loopback = /^127\.(\d+)\.\d+\.\d+$/.exec(ip);
  if (loopback) return mockCountry(Number(loopback[1]) - 100);
  const documentation = /^2001:db8:(?:([0-9a-f]{1,4}):)?:/i.exec(ip);
  if (documentation) return mockCountry(parseInt(documentation[1] ?? '0', 16));
  if (/^(?:192\.0\.2|198\.51\.100|203\.0\.113|198\.19\.\d+)\.\d+$|^::1$/.test(ip)) return { code: null, simulated: true };
  return null;
}

export class GeoLookup {
  /** Month of the loaded database, for example "2026-12". */
  readonly version: string | null = null;
  private readonly reader: Reader<CountryResponse> | null = null;
  private readonly cache = new Map<string, GeoResult>();

  constructor(databaseFile: string) {
    if (!existsSync(databaseFile)) return;
    this.reader = new Reader<CountryResponse>(readFileSync(databaseFile));
    this.version = new Date(this.reader.metadata.buildEpoch).toISOString().slice(0, 7);
  }

  lookUp(ip: string): GeoResult {
    const known = this.cache.get(ip);
    if (known) return known;
    const result = lookUpReserved(ip) ?? { code: this.fromDatabase(ip), simulated: false };
    if (this.cache.size >= CACHE_LIMIT) this.cache.clear();
    this.cache.set(ip, result);
    return result;
  }

  private fromDatabase(ip: string): string | null {
    if (!ip || !this.reader) return null;
    const code = this.reader.get(ip)?.country?.iso_code;
    return code && Object.hasOwn(POSITIONS, code) ? code : null;
  }
}
