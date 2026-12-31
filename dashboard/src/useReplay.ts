import { useEffect, useRef, useState } from 'react';
import type { StreamEvent } from '../shared/model.ts';

/** Longest list any screen can show. */
const KEPT = 100;
const FIRST_WAIT = 2100;
const SHORTEST_WAIT = 300;
const LONGEST_WAIT = 2600;
/** Added every time the real gap gets ten times longer. */
const WAIT_STEP = 380;

export interface Played {
  event: StreamEvent;
  /** Counts up with every record, so that the same record can be told apart when it comes round again. */
  turn: number;
  /** Arrived while the page was open. */
  fresh: boolean;
}
type Waiting = Omit<Played, 'turn'>;

/** Turn the real gap into a wait: a burst stays fast, but can be followed, and hours of silence take a moment. */
export function waitFor(gap: number): number {
  if (gap < 0) return LONGEST_WAIT; // a step back in time: the next round begins
  return Math.min(LONGEST_WAIT, SHORTEST_WAIT + WAIT_STEP * Math.log10(1 + gap / 1000));
}

/**
 * Put new records before the others that wait to be played. Records that are no longer among `events`,
 * the newest ones, are dropped: a busy log would fill the memory otherwise.
 */
export function updateQueue(queue: Waiting[], arrivals: StreamEvent[], events: StreamEvent[]): Waiting[] {
  const present = new Set(events.map(({ id }) => id));
  const waiting = queue.filter(({ event }) => present.has(event.id));
  return [
    ...waiting.filter(({ fresh }) => fresh),
    ...arrivals.map((event) => ({ event, fresh: true })),
    ...waiting.filter(({ fresh }) => !fresh),
  ];
}

/**
 * Show the newest records, then play all of them one by one, oldest first, again and again. Records
 * that arrive in the meantime come before the others. The latest entry comes first in the result.
 */
export function useReplay(events: StreamEvent[], running: boolean): Played[] {
  const [played, setPlayed] = useState<Played[]>([]);
  const state = useRef({ all: [] as StreamEvent[], queue: [] as Waiting[], turn: 0 });

  useEffect(() => {
    const now = state.current;
    const known = new Set(now.all.map(({ id }) => id));
    const arrivals = events.filter(({ id }) => !known.has(id)).reverse();
    now.all = events;
    if (arrivals.length < events.length) {
      now.queue = updateQueue(now.queue, arrivals, events);
      return;
    }
    // Nothing in common with what was there: another data set. Begin with the newest records.
    now.queue = [];
    const latest = arrivals.slice(-KEPT);
    setPlayed(latest.map((event) => ({ event, turn: (now.turn += 1), fresh: false })).reverse());
  }, [events]);

  const ready = running && events.length > 0;
  useEffect(() => {
    if (!ready) return;
    let timer = 0;
    const step = () => {
      const now = state.current;
      let wait = LONGEST_WAIT;
      if (!document.hidden) {
        if (now.queue.length === 0) now.queue = now.all.map((event) => ({ event, fresh: false })).reverse();
        const next = now.queue.shift();
        if (next) {
          const entry = { ...next, turn: (now.turn += 1) };
          setPlayed((list) => [entry, ...list].slice(0, KEPT));
          if (now.queue.length > 0) wait = waitFor(now.queue[0].event.time - next.event.time);
        }
      }
      timer = window.setTimeout(step, wait);
    };
    timer = window.setTimeout(step, FIRST_WAIT);
    return () => window.clearTimeout(timer);
  }, [ready]);

  return played;
}
