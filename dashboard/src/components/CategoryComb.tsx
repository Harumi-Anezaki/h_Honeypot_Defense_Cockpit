/** What kinds of attacks there were: a honeycomb of 100 cells, filled in proportion, with the exact numbers below. */
import { useState } from 'react';
import type { CategoryId, DashboardData } from '../../shared/model.ts';
import { CATEGORIES, formatCount, formatShare } from '../format.ts';
import { shareCells } from '../comb.ts';
import type { Played } from '../useReplay.ts';
import { Flash } from './Flash.tsx';
import { Panel } from './Panel.tsx';

const ROWS = 5;
const COLUMNS = 20;
const CELLS = ROWS * COLUMNS;
/** A hexagon with its point up, 10 wide, and the distance from row to row. */
const HEXAGON = 'M0-5.3 4.6-2.65v5.3L0 5.3-4.6 2.65v-5.3z';
const ROW = 8.66;

interface CategoryCombProps {
  categories: DashboardData['categories'];
  total: number;
  current: Played | undefined;
}

export function CategoryComb({ categories, total, current }: CategoryCombProps) {
  const [pointed, setPointed] = useState<CategoryId | null>(null);
  const largest = categories.reduce((most, category) => (category.count > most.count ? category : most));
  const active = pointed ?? current?.event.category ?? (total > 0 ? largest.id : null);
  const noted = pointed ?? (current ? null : active);
  // The kinds keep their order instead of sorting by size: neighbouring colours were checked for colour blindness.
  const cells = shareCells(categories.map(({ count }) => count), CELLS).flatMap((size, index) =>
    Array.from({ length: size }, () => categories[index].id),
  );
  const point = (id: CategoryId) => ({ onPointerEnter: () => setPointed(id), onPointerLeave: () => setPointed(null) });

  return (
    <Panel className="categories" title="攻撃の種別">
      <svg
        className="comb"
        viewBox={`-6 -6 ${COLUMNS * 10 + 7} ${(ROWS - 1) * ROW + 12}`}
        role="img"
        aria-label="攻撃の種別ごとの割合。値は下の一覧にあります"
      >
        {Array.from({ length: CELLS }, (_, cell) => {
          // Column by column, so that every kind forms one block.
          const [column, row] = [Math.floor(cell / ROWS), cell % ROWS];
          const id = cells[cell];
          const place = `translate(${column * 10 + (row % 2) * 5} ${row * ROW})`;
          if (!id) return <path key={cell} d={HEXAGON} transform={place} className="comb-empty" />;
          return (
            <g key={cell} transform={place} {...point(id)}>
              <path
                d={HEXAGON}
                fill={CATEGORIES[id].color}
                className={id === active ? 'comb-cell is-active' : 'comb-cell'}
              />
              {current?.event.category === id && <path key={current.turn} d={HEXAGON} className="comb-hit" />}
            </g>
          );
        })}
      </svg>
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
              <td className="number">{formatShare(count, total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="categories-note">
        {total === 0 ? 'この期間の記録はありません' : noted ? CATEGORIES[noted].note : '六角形1つが、全体の約1%です。'}
      </p>
    </Panel>
  );
}
