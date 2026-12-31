/**
 * Download the free DB-IP "IP to Country Lite" database into dashboard/data/geoip/.
 * Licence: CC BY 4.0, by DB-IP (https://db-ip.com). The dashboard shows the required link.
 *
 * This is the only part of the dashboard that uses the internet, and only when you run it.
 */
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Reader } from 'mmdb-lib';

const FOLDER = path.join(import.meta.dirname, '../data/geoip');
const TARGET = path.join(FOLDER, 'dbip-country-lite.mmdb');
const MAX_UNPACKED = 100 * 1024 * 1024;

function month(offset) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1)).toISOString().slice(0, 7);
}

async function download(version) {
  const url = `https://download.db-ip.com/free/dbip-country-lite-${version}.mmdb.gz`;
  console.log(`downloading ${url}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) {
    console.log(`  not available (HTTP ${response.status})`);
    return null;
  }
  return gunzipSync(Buffer.from(await response.arrayBuffer()), { maxOutputLength: MAX_UNPACKED });
}

// Early in a month the new file may not be published yet, so fall back to the previous one.
const data = (await download(month(0))) ?? (await download(month(-1)));
if (!data) {
  console.error('stopped: no database could be downloaded');
  process.exit(1);
}

const reader = new Reader(data);
if (reader.get('8.8.8.8')?.country?.iso_code !== 'US') {
  console.error('stopped: the downloaded file does not look like a country database');
  process.exit(1);
}
await mkdir(FOLDER, { recursive: true });
await writeFile(`${TARGET}.new`, data);
await rename(`${TARGET}.new`, TARGET);
console.log(`saved ${path.relative(process.cwd(), TARGET)} (${(data.length / 1e6).toFixed(1)} MB)`);
console.log('restart the dashboard to use it');
