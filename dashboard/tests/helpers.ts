import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** A folder that is removed when the test file ends. */
export function temporaryFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'cockpit-test-'));
  process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

let sequence = 0;

/** One log line in the collector's format. */
export function line(fields: Record<string, unknown> = {}): string {
  sequence += 1;
  return (
    JSON.stringify({
      v: 1,
      kind: 'event',
      id: `t-${sequence}`,
      ts: '2026-12-30T12:00:00.000Z',
      sensor: 'test',
      src_ip: '198.18.0.1',
      method: 'GET',
      path: '/',
      query: '',
      user_agent: 'test',
      username: null,
      password: null,
      body: '',
      headers: {},
      body_bytes: 0,
      status: 200,
      problem: null,
      category: 'other',
      rules: [],
      truncated: [],
      ...fields,
    }) + '\n'
  );
}
