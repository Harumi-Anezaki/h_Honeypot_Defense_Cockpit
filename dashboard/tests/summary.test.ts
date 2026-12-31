import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { summarize, type Query } from '../server/aggregate.ts';
import { countryPlace, GeoLookup } from '../server/geo.ts';
import { LogStore } from '../server/log-store.ts';
import { line, temporaryFolder } from './helpers.ts';

const database = path.join(import.meta.dirname, '../data/geoip/dbip-country-lite.mmdb');
const geo = new GeoLookup('no such file');
const home = { label: '東京', lat: 35.68, lng: 139.76 };
const now = Date.parse('2026-12-31T00:00:00Z');

async function summary(lines: string[], query: Partial<Query> = {}) {
  const folder = temporaryFolder();
  writeFileSync(path.join(folder, 'events.jsonl'), lines.join(''));
  const snapshot = await new LogStore(folder, geo).read();
  return summarize(snapshot, { source: 'live', range: 'all', reveal: false, ...query }, geo, home, now);
}

describe('GeoLookup', () => {
  it('maps the reserved test ranges to simulated countries', () => {
    const expected = { '198.18.0.9': 'US', '127.101.0.9': 'CN', '2001:db8:2::7': 'RU', '2001:db8::7': 'US' };
    for (const [ip, code] of Object.entries(expected)) assert.deepEqual(geo.lookUp(ip), { code, simulated: true }, ip);
    for (const ip of ['127.0.0.1', '203.0.113.5', '::1', '198.18.200.1']) {
      assert.deepEqual(geo.lookUp(ip), { code: null, simulated: true }, ip);
    }
    assert.deepEqual(geo.lookUp('8.8.8.8'), { code: null, simulated: false });
  });

  it('knows a position and a name for countries, and nothing for odd codes', () => {
    assert.equal(countryPlace('JP')?.name, '日本');
    assert.equal(countryPlace('constructor'), null);
  });

  it('reads the downloaded country database', { skip: !existsSync(database) && 'npm run geoip first' }, () => {
    const real = new GeoLookup(database);
    assert.match(real.version ?? '', /^20\d\d-\d\d$/);
    assert.equal(real.lookUp('8.8.8.8').code, 'US');
    assert.match(real.lookUp('2001:4860:4860::8888').code ?? '', /^[A-Z]{2}$/);
    for (const ip of ['10.0.0.1', '']) assert.deepEqual(real.lookUp(ip), { code: null, simulated: false }, ip);
  });
});

describe('summarize', () => {
  it('keeps every total consistent', async () => {
    const data = await summary([
      line({ src_ip: '198.18.0.1', path: '/a', category: 'scan' }),
      line({ src_ip: '198.18.0.1', path: '/a', category: 'scan' }),
      line({ src_ip: '198.18.1.1', path: '/b', category: 'sqli' }),
      line({ src_ip: '203.0.113.1', path: '', category: 'scan', problem: 'not-http' }),
      line({ src_ip: '8.8.8.8', path: '/a', category: 'other' }),
    ]);
    const sum = (list: { count: number }[]) => list.reduce((total, item) => total + item.count, 0);
    assert.deepEqual([data.total, data.uniqueIps, data.simulated, data.unknownCountry], [5, 4, 4, 2]);
    assert.equal(sum(data.categories), 5);
    assert.equal(sum(data.countries) + data.unknownCountry, 5);
    assert.equal(data.hourly.reduce((a, b) => a + b), 5);
    assert.deepEqual(data.topPaths, [{ path: '/a', count: 3 }, { path: '/b', count: 1 }]);
    assert.deepEqual(data.countries.map((country) => country.code), ['US', 'CN']);
    assert.equal(data.events.length, 5);
  });

  it('counts by the hour of this computer', async () => {
    const time = '2026-12-30T03:59:59.000Z';
    const data = await summary([line({ ts: time })]);
    assert.equal(data.hourly[new Date(time).getHours()], 1);
  });

  it('limits real logs by the clock and simulated logs by their last event', async () => {
    const lines = [line({ ts: '2026-12-20T00:00:00Z' }), line({ ts: '2026-12-20T20:00:00Z' })];
    assert.equal((await summary(lines, { range: '24h' })).total, 0);
    assert.equal((await summary(lines, { range: '24h', source: 'mock' })).total, 2);
    assert.equal((await summary(lines, { range: '30d' })).total, 2);
  });

  it('shows at most ten paths and counts the rest', async () => {
    const data = await summary(Array.from({ length: 13 }, (_, index) => line({ path: `/${index}` })));
    assert.deepEqual([data.topPaths.length, data.otherPaths], [10, 3]);
  });

  it('holds back passwords and bodies until asked', async () => {
    const login = line({ username: 'root', password: 'hunter2', query: 'pwd=hunter2', body: 'pwd=hunter2' });
    const hidden = await summary([login]);
    assert.ok(!JSON.stringify(hidden).includes('hunter2'));
    const [event] = hidden.events;
    assert.deepEqual([event.username, event.hasPassword, event.password, event.body], ['root', true, null, null]);
    const [shown] = (await summary([login], { reveal: true })).events;
    assert.deepEqual([shown.password, shown.body, shown.query], ['hunter2', 'pwd=hunter2', 'pwd=hunter2']);
  });

  it('adds up what the collector could not record', async () => {
    const gap = JSON.stringify({ kind: 'gap', ts: '2026-12-30T12:00:00Z', suppressed: 7, refused_connections: 2 });
    const { missing } = await summary([line(), `${gap}\n`]);
    assert.deepEqual([missing.suppressed, missing.refused], [7, 2]);
  });

  it('works without any log', async () => {
    const data = await summary([]);
    assert.deepEqual([data.total, data.from, data.to, data.events, data.topPaths], [0, null, null, [], []]);
  });
});
