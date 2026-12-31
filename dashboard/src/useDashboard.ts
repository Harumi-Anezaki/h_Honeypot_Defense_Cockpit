import { useEffect, useRef, useState } from 'react';
import type { DashboardData, Range, Source } from '../shared/model.ts';

const INTERVAL = 5000;

/** Load the data now and every five seconds. Pausing keeps what is on screen. */
export function useDashboard(source: Source, range: Range, reveal: boolean, paused: boolean) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [failed, setFailed] = useState(false);
  const pausedNow = useRef(paused);

  useEffect(() => {
    pausedNow.current = paused;
  }, [paused]);

  useEffect(() => {
    const abort = new AbortController();
    let timer = 0;

    const load = async () => {
      try {
        const query = new URLSearchParams({ source, range, ...(reveal && { reveal: '1' }) });
        const response = await fetch(`/api/dashboard?${query}`, { signal: abort.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        setData(await response.json());
        setFailed(false);
      } catch {
        if (abort.signal.aborted) return;
        setFailed(true);
      }
      schedule();
    };
    const schedule = () => {
      if (abort.signal.aborted) return;
      timer = window.setTimeout(() => (pausedNow.current || document.hidden ? schedule() : void load()), INTERVAL);
    };

    void load();
    return () => {
      abort.abort();
      window.clearTimeout(timer);
    };
  }, [source, range, reveal]);

  const outdated = data !== null && (data.source !== source || data.range !== range);
  return { data, failed, outdated };
}
