/**
 * Turn one log line into a checked record.
 *
 * The log comes from a machine that is attacked on purpose, so nothing in it is trusted: only known
 * fields are copied, every type is checked and every length is limited.
 */
import { isIP } from 'node:net';
import { CATEGORY_IDS, type CategoryId } from '../shared/model.ts';

export interface LogEvent {
  kind: 'event';
  id: string;
  time: number;
  ip: string;
  method: string;
  path: string;
  query: string;
  userAgent: string;
  headers: Record<string, string>;
  username: string | null;
  password: string | null;
  body: string;
  bodyBytes: number;
  status: number | null;
  problem: string | null;
  category: CategoryId;
  rules: string[];
  truncated: string[];
}

export interface GapNote {
  kind: 'gap';
  time: number;
  suppressed: number;
  refused: number;
}

const SHOWN_HEADERS = ['host', 'referer', 'content-type', 'accept-language', 'x-forwarded-for'];
const EARLIEST = Date.UTC(2020, 0, 1);
const DAY = 24 * 60 * 60 * 1000;

function text(value: unknown, limit: number): string {
  return typeof value === 'string' ? value.slice(0, limit) : '';
}

function optionalText(value: unknown, limit: number): string | null {
  return typeof value === 'string' ? value.slice(0, limit) : null;
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function textList(value: unknown): string[] {
  return Array.isArray(value) ? value.slice(0, 30).map((item) => text(item, 40)).filter(Boolean) : [];
}

export function parseLine(line: string, now = Date.now()): LogEvent | GapNote | null {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;

  const record = raw as Record<string, unknown>;
  const time = typeof record.ts === 'string' ? Date.parse(record.ts) : NaN;
  if (!(time >= EARLIEST && time <= now + DAY)) return null;
  if (record.kind === 'gap') {
    return { kind: 'gap', time, suppressed: count(record.suppressed), refused: count(record.refused_connections) };
  }
  if (record.kind !== 'event') return null;

  const ip = text(record.src_ip, 45);
  const headers = (typeof record.headers === 'object' && record.headers) || {};
  return {
    kind: 'event',
    id: text(record.id, 64) || `${time}`,
    time,
    ip: isIP(ip) ? ip : '',
    method: text(record.method, 16),
    path: text(record.path, 2048),
    query: text(record.query, 2048),
    userAgent: text(record.user_agent, 512),
    headers: Object.fromEntries(
      SHOWN_HEADERS.map((name) => [name, text((headers as Record<string, unknown>)[name], 256)]).filter(([, v]) => v),
    ),
    username: optionalText(record.username, 256),
    password: optionalText(record.password, 256),
    body: text(record.body, 4096),
    bodyBytes: count(record.body_bytes),
    status: count(record.status) || null,
    problem: optionalText(record.problem, 40),
    category: CATEGORY_IDS.find((id) => id === record.category) ?? 'other',
    rules: textList(record.rules),
    truncated: textList(record.truncated),
  };
}
