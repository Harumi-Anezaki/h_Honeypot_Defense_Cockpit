/** Keep the log files of one folder in memory, reading only what was added since last time. */
import { open, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { CategoryId } from '../shared/model.ts';
import { parseLine, type GapNote, type LogEvent } from './event.ts';
import type { GeoLookup } from './geo.ts';

/** What the totals need. Full events are kept only for the newest ones. */
export interface Row {
  time: number;
  ip: string;
  code: string | null;
  simulated: boolean;
  category: CategoryId;
  path: string;
}

export interface Snapshot {
  rows: Row[][];
  recent: LogEvent[];
  gaps: GapNote[];
  unreadableLines: number;
  unreadableFiles: number;
  skippedFiles: number;
}

/** events.jsonl plus what logrotate makes of it: events.jsonl-20270101, events.jsonl-20270101.gz */
const LOG_FILE = /^events\.jsonl(?:-\d{8,10})?(?:\.gz)?$/;
const HEAD_BYTES = 256;
const CHUNK_BYTES = 1 << 20;
const MAX_LINE = 256 * 1024;
/** The collector stops at 200 MB. Anything much larger is not its log. */
const MAX_FILE = 300 * 1024 * 1024;
const RECENT = 200;

class LogFile {
  rows: Row[] = [];
  recent: LogEvent[] = [];
  gaps: GapNote[] = [];
  unreadableLines = 0;
  private head = '';
  private offset = 0;
  private skipping = false;
  private readonly file: string;
  private readonly geo: GeoLookup;

  constructor(file: string, geo: GeoLookup) {
    this.file = file;
    this.geo = geo;
  }

  private reset(head: string): void {
    this.rows = [];
    this.recent = [];
    this.gaps = [];
    this.unreadableLines = 0;
    this.head = head;
    this.offset = 0;
    this.skipping = false;
  }

  async refresh(): Promise<void> {
    if (this.file.endsWith('.gz')) {
      if (this.offset) return; // a compressed file is finished and never changes
      const unpacked = gunzipSync(await readFile(this.file), { maxOutputLength: MAX_FILE });
      this.addLines(unpacked.toString('latin1'));
      this.offset = 1;
      return;
    }

    const handle = await open(this.file, 'r');
    try {
      const { size } = await handle.stat();
      if (size > MAX_FILE) throw new Error('the file is too large');
      const buffer = Buffer.allocUnsafe(CHUNK_BYTES);
      const start = await handle.read(buffer, 0, HEAD_BYTES, 0);
      const head = buffer.toString('latin1', 0, start.bytesRead);
      // A shorter file or a different beginning means the file was replaced or rotated.
      if (size < this.offset || !head.startsWith(this.head)) this.reset(head);
      this.head = head;

      let carry = '';
      let position = this.offset;
      for (;;) {
        const { bytesRead } = await handle.read(buffer, 0, CHUNK_BYTES, position);
        if (!bytesRead) break;
        position += bytesRead;
        carry = this.addLines(carry + buffer.toString('latin1', 0, bytesRead));
      }
      this.offset = position - carry.length; // latin1 keeps one character per byte
    } finally {
      await handle.close();
    }
  }

  /** Take in every complete line and return the unfinished rest. */
  private addLines(text: string): string {
    const end = text.lastIndexOf('\n');
    let rest = text.slice(end + 1);
    if (end >= 0) {
      const lines = text.slice(0, end).split('\n');
      if (this.skipping) lines.shift();
      this.skipping = false;
      for (const line of lines) if (line) this.add(line);
    }
    if (rest.length > MAX_LINE) {
      if (!this.skipping) this.unreadableLines += 1;
      this.skipping = true;
      rest = '';
    }
    return rest;
  }

  private add(line: string): void {
    const event = line.length > MAX_LINE ? null : parseLine(line);
    if (!event) {
      this.unreadableLines += 1;
    } else if (event.kind === 'gap') {
      this.gaps.push(event);
    } else {
      const { code, simulated } = this.geo.lookUp(event.ip);
      this.rows.push({ time: event.time, ip: event.ip, code, simulated, category: event.category, path: event.path });
      this.recent.push(event);
      if (this.recent.length >= RECENT * 2) this.recent = this.recent.slice(-RECENT);
    }
  }
}

export class LogStore {
  private files = new Map<string, LogFile>();
  private running: Promise<Snapshot> | null = null;
  private readonly folder: string;
  private readonly geo: GeoLookup;
  private readonly maxRows: number;

  constructor(folder: string, geo: GeoLookup, maxRows = 400_000) {
    this.folder = folder;
    this.geo = geo;
    this.maxRows = maxRows;
  }

  /** Requests that arrive while the files are being read share the same result. */
  read(): Promise<Snapshot> {
    this.running ??= this.refresh().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async names(): Promise<string[]> {
    const entries = await readdir(this.folder).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    // Newest first: the current file, then the dated ones in descending order.
    return entries
      .filter((name) => LOG_FILE.test(name))
      .sort((a, b) => (a === 'events.jsonl' ? -1 : b === 'events.jsonl' ? 1 : b.localeCompare(a)));
  }

  private async refresh(): Promise<Snapshot> {
    const files = new Map<string, LogFile>();
    const snapshot: Snapshot = {
      rows: [],
      recent: [],
      gaps: [],
      unreadableLines: 0,
      unreadableFiles: 0,
      skippedFiles: 0,
    };
    let room = this.maxRows;
    for (const name of await this.names()) {
      const full = path.join(this.folder, name);
      if (room <= 0 || !(await stat(full)).isFile()) {
        snapshot.skippedFiles += 1;
        continue;
      }
      const file = this.files.get(name) ?? new LogFile(full, this.geo);
      try {
        await file.refresh();
      } catch (error) {
        // Damaged, or still being copied. The other files are shown, and this one is tried again next time.
        console.error(`[cockpit] could not read ${name}:`, (error as Error).message);
        snapshot.unreadableFiles += 1;
        continue;
      }
      files.set(name, file);
      room -= file.rows.length;
      snapshot.rows.push(file.rows);
      snapshot.recent.push(...file.recent);
      snapshot.gaps.push(...file.gaps);
      snapshot.unreadableLines += file.unreadableLines;
    }
    this.files = files;
    snapshot.recent.sort((a, b) => b.time - a.time);
    return snapshot;
  }
}
