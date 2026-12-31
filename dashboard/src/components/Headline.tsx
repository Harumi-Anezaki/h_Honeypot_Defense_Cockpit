import type { DashboardData } from '../../shared/model.ts';
import { formatMinute } from '../format.ts';
import { Odometer } from './Odometer.tsx';

/** The number of all records. It stands behind the globe, so that the horizon and the lights pass in front of it. */
export function Headline({ data }: { data: DashboardData }) {
  const { from, to, total } = data;
  return (
    <section className="headline">
      <h2>おとりのサーバーが記録した、不審なアクセス</h2>
      <p className="headline-count">
        <Odometer value={total} />
        <span>件</span>
      </p>
      {from !== null && to !== null && (
        <p className="headline-period">
          {formatMinute(from)} 〜 {formatMinute(to)}
        </p>
      )}
    </section>
  );
}
