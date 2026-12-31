import type { DashboardData } from '../../shared/model.ts';
import { formatCount } from '../format.ts';

export function StatRow({ data }: { data: DashboardData }) {
  const logins = data.categories.find(({ id }) => id === 'auth_attempt')?.count ?? 0;
  const stats = [
    { label: '記録した件数', value: data.total },
    { label: '送信元IPアドレス', value: data.uniqueIps },
    { label: '送信元の国・地域', value: data.countries.length },
    { label: '認証試行', value: logins },
  ];
  return (
    <dl className="stats">
      {stats.map(({ label, value }) => (
        <div key={label} className="card">
          <dt>{label}</dt>
          <dd>{formatCount(value)}</dd>
        </div>
      ))}
    </dl>
  );
}
