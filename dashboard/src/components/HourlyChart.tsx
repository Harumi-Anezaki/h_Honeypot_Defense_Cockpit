import { useState } from 'react';
import { axisTicks, formatCount, formatShare } from '../format.ts';
import { Card } from './Card.tsx';

const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function HourlyChart({ hourly, total }: { hourly: number[]; total: number }) {
  const [active, setActive] = useState<number | null>(null);
  const highest = Math.max(...hourly);
  const ticks = axisTicks(highest);
  const top = ticks[ticks.length - 1];
  const peak = highest > 0 ? hourly.indexOf(highest) : -1;

  const table = (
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
  );

  return (
    <Card className="hourly-card" title="時間帯別の件数" note={`期間内の合計を時刻ごとに集計（${ZONE}）`} table={table}>
      <div className="columns">
        <div className="columns-plot">
          {ticks.map((tick) => (
            <div key={tick} className="gridline" style={{ bottom: `${(tick / top) * 100}%` }}>
              <span>{formatCount(tick)}</span>
            </div>
          ))}
          <div className="columns-marks">
            {hourly.map((count, hour) => (
              <div
                key={hour}
                className="column"
                tabIndex={0}
                role="img"
                aria-label={`${hour}時台 ${formatCount(count)}件`}
                onPointerEnter={() => setActive(hour)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(hour)}
                onBlur={() => setActive(null)}
              >
                <div className="column-bar" style={{ height: `${(count / top) * 100}%` }}>
                  {hour === peak && active === null && <span className="column-value">{formatCount(count)}</span>}
                </div>
                {hour === active && (
                  <div className={hour < 12 ? 'tooltip' : 'tooltip is-left'}>
                    <strong>{formatCount(count)}件</strong>
                    <span>
                      {hour}時台・{formatShare(count, total)}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="columns-hours" aria-hidden="true">
          {hourly.map((_, hour) => (
            <span key={hour}>{hour % 3 === 0 ? `${hour}時` : ''}</span>
          ))}
        </div>
      </div>
    </Card>
  );
}
