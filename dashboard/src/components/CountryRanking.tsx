import type { CountryCount, DashboardData } from '../../shared/model.ts';
import { formatCount, formatShare } from '../format.ts';
import { useFit } from '../useFit.ts';
import type { Played } from '../useReplay.ts';
import { Flash } from './Flash.tsx';
import { Panel } from './Panel.tsx';
import { Sheet } from './Sheet.tsx';

/** Height of a row, in rem. */
const ROW = 2.1;

interface CountryRankingProps {
  data: DashboardData;
  current: Played | undefined;
  onPoint: (code: string | null) => void;
  onVisit: (country: CountryCount) => void;
}

export function CountryRanking({ data, current, onPoint, onVisit }: CountryRankingProps) {
  const { countries, unknownCountry, total } = data;
  const { frame, rows, style } = useFit<HTMLOListElement>(ROW, 3);
  const highest = countries[0]?.count ?? 1;
  const table = (
    <table>
      <thead>
        <tr>
          <th>国・地域</th>
          <th className="number">件数</th>
          <th className="number">割合</th>
        </tr>
      </thead>
      <tbody>
        {countries.map(({ code, name, count }) => (
          <tr key={code}>
            <td>{name}</td>
            <td className="number">{formatCount(count)}</td>
            <td className="number">{formatShare(count, total)}</td>
          </tr>
        ))}
        {unknownCountry > 0 && (
          <tr>
            <td>不明</td>
            <td className="number">{formatCount(unknownCountry)}</td>
            <td className="number">{formatShare(unknownCountry, total)}</td>
          </tr>
        )}
      </tbody>
    </table>
  );

  return (
    <Panel className="countries" title="送信元の国・地域" actions={<Sheet title="送信元の国・地域">{table}</Sheet>}>
      <ol ref={frame} className="ranking" style={style}>
        {countries.length === 0 && <li className="empty">この期間の記録はありません</li>}
        {countries.slice(0, rows).map((country) => (
          <li key={country.code}>
            <Flash entry={current} when={current?.event.country === country.name} />
            <button
              type="button"
              title={`地球儀で${country.name}を見る`}
              onPointerEnter={() => onPoint(country.code)}
              onPointerLeave={() => onPoint(null)}
              onClick={() => onVisit(country)}
            >
              <span>{country.name}</span>
              <strong>{formatCount(country.count)}</strong>
            </button>
            <i className="bar" style={{ width: `${(country.count / highest) * 100}%` }} />
          </li>
        ))}
      </ol>
    </Panel>
  );
}
