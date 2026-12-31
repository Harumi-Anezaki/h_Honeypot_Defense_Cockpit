/** The local API, added to Vite's own server. It listens on 127.0.0.1 only (see vite.config.ts). */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import { RANGES, SOURCES, type Place, type Range, type Source } from '../shared/model.ts';
import { summarize } from './aggregate.ts';
import { GeoLookup } from './geo.ts';
import { LogStore } from './log-store.ts';

export interface CockpitOptions {
  logFolders: Record<Source, string>;
  geoDatabase: string;
  home: Place;
}

const LOCAL_HOST = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i;

/** The page may load nothing from, and send nothing to, any other machine. */
const COMMON_POLICY =
  "default-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; " +
  "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
export const STRICT_POLICY = `${COMMON_POLICY}; script-src 'self'; connect-src 'self'`;
/** Vite's development mode needs an inline script and a WebSocket; other machines stay out of reach. */
export const DEVELOPMENT_POLICY =
  `${COMMON_POLICY}; script-src 'self' 'unsafe-inline'; ` + "connect-src 'self' ws://127.0.0.1:5173";

function securityHeaders(policy: string): Connect.NextHandleFunction {
  return (_request, response, next) => {
    response.setHeader('Content-Security-Policy', policy);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    next();
  };
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.end(JSON.stringify(body));
}

export function createApi(options: CockpitOptions) {
  const geo = new GeoLookup(options.geoDatabase);
  const stores = Object.fromEntries(
    SOURCES.map((source) => [source, new LogStore(options.logFolders[source], geo)]),
  ) as Record<Source, LogStore>;

  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    // Another web page must not be able to read the log through this browser (DNS rebinding, cross-site requests).
    const site = request.headers['sec-fetch-site'];
    if (!LOCAL_HOST.test(request.headers.host ?? '') || (site && site !== 'same-origin' && site !== 'none')) {
      return send(response, 403, { error: 'local use only' });
    }
    if (request.method !== 'GET') return send(response, 405, { error: 'GET only' });

    const parameters = new URL(request.url ?? '/', 'http://127.0.0.1').searchParams;
    const source = SOURCES.find((name) => name === parameters.get('source'));
    const range = parameters.get('range') ?? '';
    if (!source || !Object.hasOwn(RANGES, range)) return send(response, 400, { error: 'unknown source or range' });

    try {
      const query = { source, range: range as Range, reveal: parameters.get('reveal') === '1' };
      send(response, 200, summarize(await stores[source].read(), query, geo, options.home));
    } catch (error) {
      console.error('[cockpit] could not read the log:', error);
      send(response, 500, { error: 'could not read the log files' });
    }
  };
}

export function cockpit(options: CockpitOptions): Plugin {
  const api = createApi(options);
  const install = (middlewares: Connect.Server, policy: string) => {
    middlewares.use(securityHeaders(policy));
    middlewares.use('/api/dashboard', (request, response) => void api(request, response));
  };
  return {
    name: 'honeypot-cockpit',
    configureServer: (server) => install(server.middlewares, DEVELOPMENT_POLICY),
    configurePreviewServer: (server) => install(server.middlewares, STRICT_POLICY),
  };
}
