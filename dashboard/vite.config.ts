import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { cockpit } from './server/plugin.ts';
import type { Place } from './shared/model.ts';

const root = import.meta.dirname;
const TOKYO: Place = { label: '東京', lat: 35.68, lng: 139.76 };
/** Files that development mode never hands out: Vite's own list, plus the logs, which hold passwords. */
const PRIVATE_FILES = [
  ...['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**'],
  'events.jsonl*',
];

/** Where the arcs end. Set in dashboard/.env (see .env.example). */
function readHome(env: Record<string, string>): Place {
  const lat = Number.parseFloat(env.COCKPIT_HOME_LAT ?? '');
  const lng = Number.parseFloat(env.COCKPIT_HOME_LNG ?? '');
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return TOKYO;
  return { label: env.COCKPIT_HOME_LABEL || 'サーバー', lat, lng };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, 'COCKPIT_');
  const local = { host: '127.0.0.1', port: 5173, strictPort: true };
  return {
    root,
    plugins: [
      react(),
      cockpit({
        logFolders: {
          mock: path.join(root, 'data/mock'),
          live: path.resolve(root, env.COCKPIT_LIVE_LOG_DIR || 'data/live'),
        },
        geoDatabase: path.join(root, 'data/geoip/dbip-country-lite.mmdb'),
        home: readHome(env),
      }),
    ],
    server: { ...local, watch: { ignored: ['**/data/**'] }, fs: { deny: PRIVATE_FILES } },
    preview: local,
    build: { chunkSizeWarningLimit: 3000 },
  };
});
