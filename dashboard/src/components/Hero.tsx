import type { ReactNode } from 'react';
import type { DashboardData } from '../../shared/model.ts';
import { formatCount, formatMinute } from '../format.ts';
import { Odometer } from './Odometer.tsx';

/** The headline number, with the period it covers and what it is made of. */
export function Hero({ data, children }: { data: DashboardData; children: ReactNode }) {
  const { from, to, total, uniqueIps, countries, categories } = data;
  const facts = [
    { label: '送信元IPアドレス', value: uniqueIps },
    { label: '国・地域', value: countries.length },
    { label: '認証試行', value: categories.find(({ id }) => id === 'auth_attempt')?.count ?? 0 },
  ];
  return (
    <section className="hero">
      <h2>記録した不審なアクセス</h2>
      <p className="hero-count">
        <Odometer value={total} />
        <span>件</span>
      </p>
      {from !== null && to !== null && (
        <p className="hero-period">
          {formatMinute(from)} 〜 {formatMinute(to)}
        </p>
      )}
      {children}
      <dl className="facts">
        {facts.map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{formatCount(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
