import { useState } from 'react';
import type { CategoryId, DashboardData } from '../../shared/model.ts';
import { CATEGORIES, formatCount, formatShare } from '../format.ts';
import { Card } from './Card.tsx';

const RADIUS = 98;

function point(share: number): string {
  const angle = (share - 0.25) * 2 * Math.PI;
  return `${100 + RADIUS * Math.cos(angle)} ${100 + RADIUS * Math.sin(angle)}`;
}

function wedge(from: number, to: number): string {
  return `M100 100L${point(from)}A${RADIUS} ${RADIUS} 0 ${to - from > 0.5 ? 1 : 0} 1 ${point(to)}Z`;
}

export function CategoryPie({ categories, total }: Pick<DashboardData, 'categories' | 'total'>) {
  const [active, setActive] = useState<CategoryId | null>(null);
  let reached = 0;
  // Slices keep this order instead of sorting by size: neighbouring colours were checked for colour blindness.
  const slices = categories
    .filter(({ count }) => count > 0)
    .map(({ id, count }) => {
      const from = reached;
      reached += count / total;
      return { id, from, to: reached };
    });
  const hover = (id: CategoryId) => ({
    'data-dimmed': active !== null && active !== id,
    onPointerEnter: () => setActive(id),
    onPointerLeave: () => setActive(null),
  });

  return (
    <Card className="pie-card" title="攻撃の種別" note="ルールによる自動分類。1件につき1種別">
      <div className="pie-body">
        <svg viewBox="0 0 200 200" className="pie" role="img" aria-label="攻撃の種別ごとの割合。値は右の一覧にあります">
          {total === 0 && <circle cx="100" cy="100" r={RADIUS} fill="var(--grid)" />}
          {slices.map(({ id, from, to }) =>
            slices.length === 1 ? (
              <circle key={id} cx="100" cy="100" r={RADIUS} fill={CATEGORIES[id].color} />
            ) : (
              <path key={id} d={wedge(from, to)} fill={CATEGORIES[id].color} {...hover(id)} />
            ),
          )}
        </svg>
        <table className="pie-legend">
          <thead className="visually-hidden">
            <tr>
              <th>種別</th>
              <th>件数</th>
              <th>割合</th>
            </tr>
          </thead>
          <tbody>
            {categories.map(({ id, count }) => (
              <tr key={id} {...hover(id)}>
                <td>
                  <i className="swatch" style={{ background: CATEGORIES[id].color }} />
                  {CATEGORIES[id].label}
                </td>
                <td className="number">{formatCount(count)}</td>
                <td className="number">{formatShare(count, total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
