import type { DashboardData } from '../../shared/model.ts';
import { formatCount, formatShare, visibleText } from '../format.ts';
import { Card } from './Card.tsx';

interface PathRankingProps {
  paths: DashboardData['topPaths'];
  others: number;
  total: number;
}

export function PathRanking({ paths, others, total }: PathRankingProps) {
  const highest = paths[0]?.count ?? 1;
  return (
    <Card
      className="paths-card"
      title="狙われたパス"
      note={others > 0 ? `上位${paths.length}件（ほか${formatCount(others)}種類）` : '件数の多い順'}
    >
      {paths.length === 0 ? (
        <p className="empty">この期間の記録はありません</p>
      ) : (
        <ol className="paths">
          {paths.map(({ path, count }) => (
            <li key={path} title={`${visibleText(path)}\n${formatCount(count)}件（${formatShare(count, total)}）`}>
              <span className="path-name">{visibleText(path)}</span>
              <span className="path-bar">
                <i style={{ width: `${(count / highest) * 100}%` }} />
              </span>
              <span className="number">{formatCount(count)}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
