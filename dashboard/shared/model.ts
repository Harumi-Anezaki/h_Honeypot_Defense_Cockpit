/** Types and constants used by both the local server and the page. */

export const CATEGORY_IDS = ['scan', 'auth_attempt', 'sqli', 'path_traversal', 'code_injection', 'other'] as const;
export type CategoryId = (typeof CATEGORY_IDS)[number];

export const SOURCES = ['mock', 'live'] as const;
export type Source = (typeof SOURCES)[number];

/** Hours covered by each range; null means everything. */
export const RANGES = { '24h': 24, '7d': 24 * 7, '30d': 24 * 30, all: null } as const;
export type Range = keyof typeof RANGES;

export interface Place {
  label: string;
  lat: number;
  lng: number;
}

export interface CountryCount {
  code: string;
  name: string;
  lat: number;
  lng: number;
  count: number;
}

/** One request. Every string was written by whoever sent it, so it may only be shown as plain text. */
export interface StreamEvent {
  id: string;
  time: number;
  ip: string;
  country: string | null;
  simulated: boolean;
  method: string;
  path: string;
  query: string;
  userAgent: string;
  headers: Record<string, string>;
  username: string | null;
  hasPassword: boolean;
  /** Both stay null unless the viewer asked for them. */
  password: string | null;
  body: string | null;
  bodyBytes: number;
  status: number | null;
  problem: string | null;
  category: CategoryId;
  rules: string[];
  truncated: string[];
}

export interface DashboardData {
  source: Source;
  range: Range;
  from: number | null;
  to: number | null;
  total: number;
  uniqueIps: number;
  simulated: number;
  unknownCountry: number;
  countries: CountryCount[];
  /** 24 numbers, one per hour of the day in this computer's time zone. */
  hourly: number[];
  topPaths: { path: string; count: number }[];
  otherPaths: number;
  categories: { id: CategoryId; count: number }[];
  missing: {
    suppressed: number;
    refused: number;
    unreadableLines: number;
    unreadableFiles: number;
    skippedFiles: number;
  };
  /** Month of the country database, or null when it has not been downloaded. */
  geoData: string | null;
  home: Place;
  events: StreamEvent[];
}
