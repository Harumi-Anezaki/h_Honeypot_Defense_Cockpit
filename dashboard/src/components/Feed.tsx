/** The records that are being played, newest first. Text from the log goes through visibleText(). */
import type { StreamEvent } from '../../shared/model.ts';
import { CATEGORIES, formatClock, formatCount, PROBLEM_LABELS, visibleText } from '../format.ts';
import { useFit } from '../useFit.ts';
import type { Played } from '../useReplay.ts';
import { Flash } from './Flash.tsx';
import { Panel } from './Panel.tsx';

const ROW = 46;

interface FeedProps {
  events: StreamEvent[];
  played: Played[];
  playing: boolean;
  onPlaying: (playing: boolean) => void;
}

export function Feed({ events, played, playing, onPlaying }: FeedProps) {
  const { frame, rows, style } = useFit<HTMLOListElement>(ROW, 3);
  const entries = playing ? played : events.map((event) => ({ event, turn: 0, fresh: false }));
  const empty = events.length === 0;
  const button = (
    <button type="button" className="quiet" onClick={() => onPlaying(!playing)}>
      {playing ? '再生を止める' : '再生する'}
    </button>
  );
  return (
    <Panel
      className="feed"
      title="最新の記録"
      note={empty ? undefined : playing ? `直近${formatCount(events.length)}件をくり返し再生` : '新しい順'}
      actions={!empty && button}
    >
      <ol ref={frame} className="feed-list" style={style}>
        {empty && <li className="empty">この期間の記録はありません</li>}
        {/* One row more than fits: it leaves through the bottom edge while a new one comes in. */}
        {entries.slice(0, rows + 1).map(({ event, turn, fresh }, index) => (
          <li key={turn || event.id} className={turn ? 'is-played' : undefined}>
            <Flash entry={played[0]} when={playing && index === 0} />
            <i className="hexagon" style={{ background: CATEGORIES[event.category].color }} />
            <strong>{event.country ?? '国は不明'}</strong>
            <span className="feed-category">{CATEGORIES[event.category].label}</span>
            {fresh && <em>新着</em>}
            <time>{formatClock(event.time)}</time>
            <code>
              {event.method || event.path
                ? visibleText(`${event.method} ${event.path}`)
                : (PROBLEM_LABELS[event.problem ?? ''] ?? '内容なし')}
            </code>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
