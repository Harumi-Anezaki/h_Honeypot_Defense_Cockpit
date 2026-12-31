/** Records by hour of the day, as columns of light along the bottom of the scene. */
import { useState, type CSSProperties } from 'react';
import { CATEGORIES, formatCount, formatShare } from '../format.ts';
import type { Played } from '../useReplay.ts';
import { Sheet } from './Sheet.tsx';

const ZONE = new Intl.DateTimeFormat('ja-JP', { timeZoneName: 'long' })
  .formatToParts()
  .find(({ type }) => type === 'timeZoneName')?.value;

interface HourBarsProps {
  hourly: number[];
  total: number;
  current: Played | undefined;
}

export function HourBars({ hourly, total, current }: HourBarsProps) {
  const [pointed, setPointed] = useState<number | null>(null);
  const highest = Math.max(...hourly);
  const peak = highest > 0 ? hourly.indexOf(highest) : null;
  const read = peak === null ? null : (pointed ?? peak);
  const playing = current ? new Date(current.event.time).getHours() : null;
  const color = current && CATEGORIES[current.event.category].color;
  return (
    <section className="hours">
      <header>
        <h2>時間帯別の件数</h2>
        {read === null ? (
          <p>まだ記録がありません</p>
        ) : (
          <p>
            {read}時台
            <strong>{formatCount(hourly[read])}件</strong>
            {hourly[read] === highest ? '最多' : formatShare(hourly[read], total)}
          </p>
        )}
        <Sheet title={`時間帯別の件数（${ZONE}）`}>
          <table>
            <thead>
              <tr>
                <th>時間帯</th>
                <th className="number">件数</th>
                <th className="number">割合</th>
              </tr>
            </thead>
            <tbody>
              {hourly.map((count, hour) => (
                <tr key={hour}>
                  <td>{hour}時台</td>
                  <td className="number">{formatCount(count)}</td>
                  <td className="number">{formatShare(count, total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Sheet>
      </header>
      <ol className="hours-bars" aria-label="時間帯別の件数。値は「表で見る」にあります">
        {hourly.map((count, hour) => (
          <li
            key={hour}
            className={hour === read ? 'is-read' : undefined}
            style={{ '--share': highest > 0 ? count / highest : 0, '--hour': hour } as CSSProperties}
            onPointerEnter={() => setPointed(hour)}
            onPointerLeave={() => setPointed(null)}
          >
            <i className="hours-bar" />
            {hour === playing && <i key={current?.turn} className="hours-hit" style={{ color }} />}
            {hour % 3 === 0 && <span>{hour}時</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}
