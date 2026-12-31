/** Newest requests. Everything from the log is shown as plain text through visibleText(). */
import { Fragment, memo, useEffect, useRef, useState } from 'react';
import type { StreamEvent } from '../../shared/model.ts';
import { CATEGORIES, formatCount, formatSecond, PROBLEM_LABELS, visibleText } from '../format.ts';
import { Toggle } from './Controls.tsx';
import { Panel } from './Panel.tsx';

interface LogStreamProps {
  events: StreamEvent[];
  reveal: boolean;
  onReveal: (reveal: boolean) => void;
}

/** Events that were not there at the previous update. Empty on the first one. */
function useArrivals(events: StreamEvent[]): Set<string> {
  const previous = useRef<Set<string> | null>(null);
  const before = previous.current;
  const arrivals = new Set(before ? events.filter(({ id }) => !before.has(id)).map(({ id }) => id) : []);
  useEffect(() => {
    previous.current = new Set(events.map(({ id }) => id));
  }, [events]);
  return arrivals.size === events.length ? new Set() : arrivals;
}

function Credentials({ event }: { event: StreamEvent }) {
  if (event.username === null && !event.hasPassword) return <span className="muted">なし</span>;
  return (
    <>
      <span className="mono">{event.username === null ? 'IDなし' : visibleText(event.username) || '（空）'}</span>
      {event.hasPassword && (
        <span className="mono muted">{event.password === null ? '••••••' : visibleText(event.password) || '（空）'}</span>
      )}
    </>
  );
}

function Details({ event, reveal }: { event: StreamEvent; reveal: boolean }) {
  const hiddenNote = '「パスワードと本文を表示」をオンにすると見られます';
  const rows: [string, string][] = [
    ['パス', event.path],
    ['クエリ文字列', event.hasPassword && !reveal ? hiddenNote : event.query],
    ['User-Agent', event.userAgent],
    ...Object.entries(event.headers),
    [`本文（${formatCount(event.bodyBytes)}バイト）`, event.bodyBytes > 0 && !reveal ? hiddenNote : (event.body ?? '')],
    ['一致したルール', event.rules.join('、')],
    ['状態', event.problem ? (PROBLEM_LABELS[event.problem] ?? event.problem) : ''],
    ['長いため省略した項目', event.truncated.join('、')],
  ];
  return (
    <dl className="details">
      {rows
        .filter(([, value]) => value)
        .map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd className="mono">{visibleText(value)}</dd>
          </div>
        ))}
    </dl>
  );
}

export const LogStream = memo(function LogStream({ events, reveal, onReveal }: LogStreamProps) {
  const [opened, setOpened] = useState<string | null>(null);
  const arrivals = useArrivals(events);
  return (
    <Panel
      id="log"
      className="log"
      title="記録の詳細"
      note={`新しい順に${formatCount(events.length)}件。5秒ごとに更新`}
      actions={<Toggle label="パスワードと本文を表示" checked={reveal} onChange={onReveal} />}
    >
      {events.length === 0 ? (
        <p className="empty">この期間の記録はありません</p>
      ) : (
        <div className="stream" tabIndex={0} role="region" aria-label="記録の詳細">
          <table>
            <thead>
              <tr>
                <th>時刻</th>
                <th>送信元</th>
                <th>種別</th>
                <th>リクエスト</th>
                <th>ID・パスワード</th>
                <th className="number">応答</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => {
                const open = event.id === opened;
                return (
                  <Fragment key={event.id}>
                    <tr className={arrivals.has(event.id) ? 'is-new' : undefined}>
                      <td>
                        <button
                          type="button"
                          className="opener"
                          aria-expanded={open}
                          onClick={() => setOpened(open ? null : event.id)}
                        >
                          {formatSecond(event.time)}
                        </button>
                      </td>
                      <td>
                        <span className="mono">{event.ip || '不明'}</span>
                        <span className="muted">{event.country ?? '国は不明'}</span>
                      </td>
                      <td className="category">
                        <i className="hexagon" style={{ background: CATEGORIES[event.category].color }} />
                        {CATEGORIES[event.category].label}
                      </td>
                      <td>
                        <span className="mono request">
                          {event.method || event.path
                            ? visibleText(`${event.method} ${event.path}${event.query && `?${event.query}`}`)
                            : (PROBLEM_LABELS[event.problem ?? ''] ?? '内容なし')}
                        </span>
                      </td>
                      <td className="credentials">
                        <Credentials event={event} />
                      </td>
                      <td className="number">{event.status ?? 'なし'}</td>
                    </tr>
                    {open && (
                      <tr className="details-row">
                        <td colSpan={6}>
                          <Details event={event} reveal={reveal} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
});
