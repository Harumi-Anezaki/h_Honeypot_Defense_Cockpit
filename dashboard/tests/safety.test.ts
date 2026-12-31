import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApi, DEVELOPMENT_POLICY, STRICT_POLICY } from '../server/plugin.ts';
import { axisTicks, visibleText } from '../src/format.ts';
import config from '../vite.config.ts';
import { line, temporaryFolder } from './helpers.ts';

describe('local API', () => {
  const folder = temporaryFolder();
  writeFileSync(path.join(folder, 'events.jsonl'), line({ username: 'root', password: 'hunter2' }));
  const api = createApi({
    logFolders: { mock: folder, live: path.join(folder, 'none') },
    geoDatabase: 'no such file',
    home: { label: '東京', lat: 35.68, lng: 139.76 },
  });
  const server = http.createServer((request, response) => void api(request, response));
  before(() => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve)));
  after(() => server.close());

  const get = (query: string, headers: Record<string, string> = {}, method = 'GET') =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const { port } = server.address() as AddressInfo;
      const options = { host: '127.0.0.1', port, path: `/${query}`, method, headers, agent: false };
      const request = http.request(options, (response) => {
        let body = '';
        response.on('data', (chunk) => (body += chunk));
        response.on('end', () => resolve({ status: response.statusCode ?? 0, body }));
      });
      request.on('error', reject).end();
    });

  it('answers this computer and holds back passwords', async () => {
    const { status, body } = await get('?source=mock&range=all');
    assert.equal(status, 200);
    assert.equal(JSON.parse(body).total, 1);
    assert.ok(!body.includes('hunter2'));
    assert.ok((await get('?source=mock&range=all&reveal=1')).body.includes('hunter2'));
    assert.equal(JSON.parse((await get('?source=live&range=7d')).body).total, 0);
  });

  it('refuses other host names and other web sites', async () => {
    const query = '?source=mock&range=all';
    for (const host of ['evil.example', '127.0.0.1.evil.example', 'localhost.evil.example:5173', '192.0.2.1']) {
      assert.equal((await get(query, { host })).status, 403, host);
    }
    for (const site of ['cross-site', 'same-site']) {
      assert.equal((await get(query, { 'sec-fetch-site': site })).status, 403, site);
    }
    assert.equal((await get(query, { host: 'localhost:5173', 'sec-fetch-site': 'same-origin' })).status, 200);
  });

  it('accepts only known values', async () => {
    const known = 'source=mock&range=';
    for (const query of ['', '?source=mock', '?source=../live&range=all', `?${known}constructor`, `?${known}1h`]) {
      assert.equal((await get(query)).status, 400, query);
    }
    assert.equal((await get('?source=mock&range=all', {}, 'POST')).status, 405);
  });

  it('allows no other machine in the content security policy', () => {
    for (const policy of [STRICT_POLICY, DEVELOPMENT_POLICY]) {
      assert.match(policy, /default-src 'none'/);
      assert.doesNotMatch(policy.replace('ws://127.0.0.1:5173', ''), /\*|https?:|wss?:|unsafe-eval/);
    }
    assert.match(STRICT_POLICY, /script-src 'self';/);
  });
});

describe('vite.config.ts', () => {
  it('listens on this computer only and never hands out a raw log', () => {
    const { server = {}, preview = {} } = config({ command: 'serve', mode: 'test' });
    assert.deepEqual([server.host, preview.host], ['127.0.0.1', '127.0.0.1']);
    for (const name of ['events.jsonl*', '.env']) assert.ok(server.fs?.deny?.includes(name), name);
    // Vite's own protection against other web sites stays as it is.
    assert.deepEqual([server.cors, server.allowedHosts, server.fs?.strict], [undefined, undefined, undefined]);
  });
});

describe('page source', () => {
  const folder = path.join(import.meta.dirname, '../src');
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => ({ name, text: readFileSync(path.join(folder, name), 'utf8') }));

  it('never turns text into HTML or code', () => {
    const unsafe = /dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/;
    assert.ok(files.length > 10);
    for (const { name, text } of files) assert.doesNotMatch(text, unsafe, name);
  });

  it('refers to no outside address except the required licence link', () => {
    const outside = /(?:https?:)?\/\/[a-z0-9-]+\.[a-z]/i;
    for (const { name, text } of files) assert.doesNotMatch(text.replaceAll('https://db-ip.com', ''), outside, name);
  });
});

describe('visibleText', () => {
  it('shows characters that would hide or reorder text', () => {
    assert.equal(visibleText('a\u202egnp.exe'), 'a\\u202egnp.exe');
    assert.equal(visibleText('\x1b[31m\x00\r\n\t'), '\\x1b[31m\\x00\\r\\n\\t');
    assert.equal(visibleText('a\u200bb\ufeff'), 'a\\u200bb\\ufeff');
  });

  it('leaves ordinary text alone', () => {
    for (const text of ['/wp-login.php?a=1&b=<b>', '日本語 العربية', '😀']) assert.equal(visibleText(text), text);
  });
});

describe('axisTicks', () => {
  it('uses round steps that reach the highest value', () => {
    assert.deepEqual(axisTicks(0), [0, 1]);
    assert.deepEqual(axisTicks(3), [0, 1, 2, 3]);
    assert.deepEqual(axisTicks(231), [0, 100, 200, 300]);
    assert.deepEqual(axisTicks(4000), [0, 1000, 2000, 3000, 4000]);
  });
});
