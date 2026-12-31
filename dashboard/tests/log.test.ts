import assert from 'node:assert/strict';
import { appendFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { parseLine, type LogEvent } from '../server/event.ts';
import { GeoLookup } from '../server/geo.ts';
import { LogStore } from '../server/log-store.ts';
import { line, temporaryFolder } from './helpers.ts';

const geo = new GeoLookup('no such file');
const parsed = (fields: Record<string, unknown>) => parseLine(line(fields)) as LogEvent;

describe('parseLine', () => {
  it('copies known fields only', () => {
    const event = parsed({ extra: 'x', path: '/a', category: 'sqli' });
    assert.deepEqual([event.kind, event.path, event.category, event.ip], ['event', '/a', 'sqli', '198.18.0.1']);
    assert.ok(!('extra' in event));
  });

  it('survives a log written by an attacker', () => {
    const wrong = parsed({ path: 5, query: null, headers: 'x', rules: 'x', status: 'x', body_bytes: -1, category: 'evil' });
    assert.deepEqual([wrong.path, wrong.query, wrong.status, wrong.bodyBytes, wrong.category], ['', '', null, 0, 'other']);
    assert.deepEqual([wrong.headers, wrong.rules], [{}, []]);
    assert.equal(parsed({ path: 'a'.repeat(9999) }).path.length, 2048);
    assert.equal(parsed({ src_ip: '<b>1.2.3.4</b>' }).ip, '');
    const time = '"kind":"event","ts":"2026-12-30T12:00:00Z"';
    const polluted = parseLine(`{${time},"__proto__":{"admin":1},"headers":{"__proto__":{"host":"x"}}}`) as LogEvent;
    assert.equal(Object.keys(polluted.headers).includes('__proto__'), false);
    assert.equal(({} as Record<string, unknown>).admin, undefined);
  });

  it('rejects what is not a record', () => {
    const noTime = line({ ts: 'soon' });
    const future = line({ ts: '2999-01-01T00:00:00Z' });
    for (const bad of ['', 'x', '[]', 'null', '5', '{}', '{"kind":"event"}', noTime, future, line({ kind: 'other' })]) {
      assert.equal(parseLine(bad), null, bad);
    }
  });
});

describe('LogStore', () => {
  const paths = async (store: LogStore) => (await store.read()).rows.flat().map((row) => row.path);

  it('returns nothing for a folder that does not exist', async () => {
    assert.deepEqual(await paths(new LogStore(path.join(temporaryFolder(), 'none'), geo)), []);
  });

  it('reads only what was added, including a line that arrives in two parts', async () => {
    const folder = temporaryFolder();
    const file = path.join(folder, 'events.jsonl');
    const store = new LogStore(folder, geo);
    writeFileSync(file, line({ path: '/1' }));
    assert.deepEqual(await paths(store), ['/1']);
    const second = line({ path: '/2' });
    appendFileSync(file, second.slice(0, 30));
    assert.deepEqual(await paths(store), ['/1']);
    appendFileSync(file, second.slice(30) + line({ path: '/3' }));
    assert.deepEqual(await paths(store), ['/1', '/2', '/3']);
  });

  it('starts over when the file is replaced, even by a longer one', async () => {
    const folder = temporaryFolder();
    const file = path.join(folder, 'events.jsonl');
    const store = new LogStore(folder, geo);
    writeFileSync(file, line({ path: '/old' }));
    await store.read();
    writeFileSync(file, line({ path: '/new1' }) + line({ path: '/new2' }) + line({ path: '/new3' }));
    assert.deepEqual(await paths(store), ['/new1', '/new2', '/new3']);
  });

  it('follows log rotation and reads compressed files', async () => {
    const folder = temporaryFolder();
    const file = path.join(folder, 'events.jsonl');
    const store = new LogStore(folder, geo);
    writeFileSync(path.join(folder, 'events.jsonl-20261229.gz'), gzipSync(line({ path: '/oldest' })));
    writeFileSync(path.join(folder, 'notes.txt'), 'ignored');
    writeFileSync(file, line({ path: '/yesterday' }));
    assert.deepEqual(await paths(store), ['/yesterday', '/oldest']);
    renameSync(file, path.join(folder, 'events.jsonl-20261230'));
    writeFileSync(file, line({ path: '/today' }));
    assert.deepEqual(await paths(store), ['/today', '/yesterday', '/oldest']);
  });

  it('counts unreadable lines and keeps going', async () => {
    const folder = temporaryFolder();
    const huge = `{"path":"${'x'.repeat(2_500_000)}"}\n`;
    writeFileSync(path.join(folder, 'events.jsonl'), `garbage\n${line({ path: '/a' })}${huge}\n${line({ path: '/b' })}`);
    const snapshot = await new LogStore(folder, geo).read();
    assert.deepEqual(snapshot.rows.flat().map((row) => row.path), ['/a', '/b']);
    assert.equal(snapshot.unreadableLines, 2);
  });

  it('shows the other files when one is damaged, and tries it again', async (context) => {
    context.mock.method(console, 'error', () => {});
    const folder = temporaryFolder();
    const store = new LogStore(folder, geo);
    const packed = gzipSync(line({ path: '/old' }));
    writeFileSync(path.join(folder, 'events.jsonl'), line({ path: '/new' }));
    writeFileSync(path.join(folder, 'events.jsonl-20261229.gz'), packed.subarray(0, 40)); // still being copied
    const during = await store.read();
    assert.deepEqual([during.rows.flat().map((row) => row.path), during.unreadableFiles], [['/new'], 1]);
    writeFileSync(path.join(folder, 'events.jsonl-20261229.gz'), packed);
    const after = await store.read();
    assert.deepEqual([after.rows.flat().map((row) => row.path), after.unreadableFiles], [['/new', '/old'], 0]);
  });

  it('skips old files once the limit is reached and says so', async () => {
    const folder = temporaryFolder();
    writeFileSync(path.join(folder, 'events.jsonl'), line({ path: '/new' }).repeat(3));
    writeFileSync(path.join(folder, 'events.jsonl-20261229'), line({ path: '/old' }));
    const snapshot = await new LogStore(folder, geo, 3).read();
    assert.equal(snapshot.rows.flat().length, 3);
    assert.equal(snapshot.skippedFiles, 1);
  });
});
