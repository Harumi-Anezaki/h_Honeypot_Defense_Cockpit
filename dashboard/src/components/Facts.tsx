import type { DashboardData } from '../../shared/model.ts';
import { formatCount } from '../format.ts';

/** What the headline number is made of. */
export function Facts({ data: { uniqueIps, countries, categories } }: { data: DashboardData }) {
  const facts = [
    { label: '送信元IPアドレス', value: uniqueIps },
    { label: '国・地域', value: countries.length },
    { label: '認証試行', value: categories.find(({ id }) => id === 'auth_attempt')?.count ?? 0 },
  ];
  return (
    <dl className="facts">
      {facts.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{formatCount(value)}</dd>
        </div>
      ))}
    </dl>
  );
}
