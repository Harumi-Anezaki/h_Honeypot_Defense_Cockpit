import type { DashboardData } from '../../shared/model.ts';
import { formatCount, formatShare, visibleText } from '../format.ts';
import { useFit } from '../useFit.ts';
import type { Played } from '../useReplay.ts';
import { Flash } from './Flash.tsx';
import { Panel } from './Panel.tsx';
import { Sheet } from './Sheet.tsx';

/** Height of a row, in rem. */
const ROW = 2.1;

interface PathRankingProps {
  paths: DashboardData['topPaths'];
  others: number;
  total: number;
  current: Played | undefined;
}

export function PathRanking({ paths, others, total, current }: PathRankingProps) {
  const { frame, rows, style } = useFit<HTMLOListElement>(ROW, 3);
  const highest = paths[0]?.count ?? 1;
  const table = (
    <>
      <table>
        <thead>
          <tr>
            <th>パス</th>
            <th className="number">件数</th>
            <th className="number">割合</th>
          </tr>
        </thead>
        <tbody>
          {paths.map(({ path, count }) => (
            <tr key={path}>
              <td className="mono">{visibleText(path)}</td>
              <td className="number">{formatCount(count)}</td>
              <td className="number">{formatShare(count, total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {others > 0 && <p className="muted">ほかに{formatCount(others)}種類のパスがあります。</p>}
    </>
  );
  return (
    <Panel className="paths" title="狙われたパス" actions={<Sheet title="狙われたパス">{table}</Sheet>}>
      <ol ref={frame} className="ranking" style={style}>
        {paths.length === 0 && <li className="empty">この期間の記録はありません</li>}
        {paths.slice(0, rows).map(({ path, count }) => (
          <li key={path} title={`${visibleText(path)}\n${formatCount(count)}件（${formatShare(count, total)}）`}>
            <Flash entry={current} when={current?.event.path === path} />
            <div>
              <code>{visibleText(path)}</code>
              <strong>{formatCount(count)}</strong>
            </div>
            <i className="bar" style={{ width: `${(count / highest) * 100}%` }} />
          </li>
        ))}
      </ol>
    </Panel>
  );
}
