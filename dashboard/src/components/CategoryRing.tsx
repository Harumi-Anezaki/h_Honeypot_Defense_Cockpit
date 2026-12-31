import { useState } from 'react';
import type { CategoryId, DashboardData } from '../../shared/model.ts';
import { CATEGORIES, formatCount, formatShare } from '../format.ts';
import type { Played } from '../useReplay.ts';
import { Flash } from './Flash.tsx';
import { Panel } from './Panel.tsx';

const RADIUS = 84;
const LENGTH = 2 * Math.PI * RADIUS;
/** Dark gap between neighbours, along the ring. */
const GAP = 3;

interface CategoryRingProps {
  categories: DashboardData['categories'];
  total: number;
  current: Played | undefined;
}

export function CategoryRing({ categories, total, current }: CategoryRingProps) {
  const [pointed, setPointed] = useState<CategoryId | null>(null);
  const largest = categories.reduce((most, category) => (category.count > most.count ? category : most));
  const active = pointed ?? current?.event.category ?? (total > 0 ? largest.id : null);
  const activeCount = categories.find(({ id }) => id === active)?.count ?? 0;
  let reached = 0;
  // Parts keep this order instead of sorting by size: neighbouring colours were checked for colour blindness.
  const parts = categories
    .filter(({ count }) => count > 0)
    .map(({ id, count }) => {
      const from = reached;
      reached += count / total;
      return { id, from, length: Math.max(1.5, (count / total) * LENGTH - GAP) };
    });
  const point = (id: CategoryId) => ({ onPointerEnter: () => setPointed(id), onPointerLeave: () => setPointed(null) });

  return (
    <Panel className="categories" title="攻撃の種別">
      <div className="categories-body">
        <div className="ring">
          <svg viewBox="-100 -100 200 200" role="img" aria-label="攻撃の種別ごとの割合。値は右の一覧にあります">
            <circle r={RADIUS} className="ring-track" />
            {parts.map(({ id, from, length }) => (
              <circle
                key={id}
                r={RADIUS}
                className={id === active ? 'ring-part is-active' : 'ring-part'}
                stroke={CATEGORIES[id].color}
                strokeDasharray={parts.length === 1 ? undefined : `${length} ${LENGTH - length}`}
                transform={`rotate(${from * 360 - 90 + (GAP / 2 / LENGTH) * 360})`}
                {...point(id)}
              />
            ))}
          </svg>
          <p>
            {active && (
              <>
                <strong>{formatShare(activeCount, total)}</strong>
                <span>{CATEGORIES[active].label}</span>
              </>
            )}
          </p>
        </div>
        <table>
          <thead className="visually-hidden">
            <tr>
              <th>種別</th>
              <th>件数</th>
              <th>割合</th>
            </tr>
          </thead>
          <tbody>
            {categories.map(({ id, count }) => (
              <tr key={id} className={id === active ? 'is-active' : undefined} {...point(id)}>
                <td>
                  <Flash entry={current} when={current?.event.category === id} />
                  <i className="hexagon" style={{ background: CATEGORIES[id].color }} />
                  {CATEGORIES[id].label}
                </td>
                <td className="number">{formatCount(count)}</td>
                <td className="number muted">{formatShare(count, total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="categories-note">
        {active ? (
          <>
            <i className="hexagon" style={{ background: CATEGORIES[active].color }} />
            {CATEGORIES[active].note}
          </>
        ) : (
          'この期間の記録はありません'
        )}
      </p>
    </Panel>
  );
}
