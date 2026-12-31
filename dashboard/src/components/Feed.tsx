/** The records that are being played: the latest as a large caption, the ones before it as a list. */
import type { StreamEvent } from '../../shared/model.ts';
import { CATEGORIES, formatClock, formatCount, PROBLEM_LABELS, visibleText } from '../format.ts';
import { useFit } from '../useFit.ts';
import type { Played } from '../useReplay.ts';
import { Panel } from './Panel.tsx';

/** Height of a row, in rem. */
const ROW = 2.15;

interface FeedProps {
  events: StreamEvent[];
  played: Played[];
  playing: boolean;
  /** Name of the place where the server is. */
  home: string;
  onPlaying: (playing: boolean) => void;
}

/** What was asked for. It was written by an attacker, so it goes through visibleText(). */
function requestOf({ method, path, problem }: StreamEvent): string {
  return method || path ? visibleText(`${method} ${path}`) : (PROBLEM_LABELS[problem ?? ''] ?? '内容なし');
}

function Caption({ entry: { event, fresh }, home }: { entry: Played; home: string }) {
  const { label, color, note } = CATEGORIES[event.category];
  return (
    <article className="caption" style={{ color }}>
      <p className="caption-way">
        <strong>{event.country ?? '国は不明'}</strong>
        <svg viewBox="0 0 34 10" aria-label="から">
          <path d="M0 5h31M27 1l5 4-5 4" />
        </svg>
        <span>{home}</span>
      </p>
      <p className="caption-kind">
        <i className="hexagon" style={{ background: color }} />
        {label}
        {fresh && <em>新着</em>}
        <time>{formatClock(event.time)}</time>
      </p>
      <code>{requestOf(event)}</code>
      <p className="caption-note">{note}</p>
    </article>
  );
}

export function Feed({ events, played, playing, home, onPlaying }: FeedProps) {
  const { frame, rows, style } = useFit<HTMLOListElement>(ROW, 3);
  const entries = playing ? played : events.map((event) => ({ event, turn: 0, fresh: false }));
  const [latest, ...earlier] = entries;
  const button = (
    <button type="button" className="quiet" onClick={() => onPlaying(!playing)}>
      {playing ? '再生を止める' : '再生する'}
    </button>
  );
  return (
    <Panel
      className="feed"
      title="最新の記録"
      note={events.length === 0 ? undefined : playing ? `直近${formatCount(events.length)}件をくり返し再生` : '新しい順'}
      actions={events.length > 0 && button}
    >
      {latest && events.length > 0 ? (
        <Caption key={latest.turn || latest.event.id} entry={latest} home={home} />
      ) : (
        <p className="empty">この期間の記録はありません</p>
      )}
      <ol ref={frame} className="feed-list" style={style}>
        {/* One row more than fits: it leaves through the bottom edge while a new one comes in. */}
        {events.length > 0 &&
          earlier.slice(0, rows + 1).map(({ event, turn }) => (
            <li key={turn || event.id} className={turn ? 'is-played' : undefined}>
              <i className="hexagon" style={{ background: CATEGORIES[event.category].color }} />
              <span className="visually-hidden">{CATEGORIES[event.category].label}</span>
              <strong>{event.country ?? '国は不明'}</strong>
              <code>{requestOf(event)}</code>
              <time>{formatClock(event.time)}</time>
            </li>
          ))}
      </ol>
    </Panel>
  );
}
