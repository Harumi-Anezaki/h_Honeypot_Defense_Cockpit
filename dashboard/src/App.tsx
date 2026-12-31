import { useEffect, useState } from 'react';
import { RANGES, SOURCES, type Range, type Source } from '../shared/model.ts';
import { CategoryPie } from './components/CategoryPie.tsx';
import { Segmented, Toggle } from './components/Controls.tsx';
import { GlobeCard } from './components/GlobeCard.tsx';
import { HourlyChart } from './components/HourlyChart.tsx';
import { LogStream } from './components/LogStream.tsx';
import { Notices } from './components/Notices.tsx';
import { PathRanking } from './components/PathRanking.tsx';
import { StatRow } from './components/StatRow.tsx';
import { formatMinute, RANGE_LABELS, SOURCE_LABELS } from './format.ts';
import { useDashboard } from './useDashboard.ts';

const RANGE_IDS = Object.keys(RANGES) as Range[];

/** The selection lives in the address bar, so reloading keeps it. */
function fromAddress<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const value = new URLSearchParams(window.location.search).get(name);
  return allowed.find((option) => option === value) ?? fallback;
}

export function App() {
  const [source, setSource] = useState<Source>(() => fromAddress('source', SOURCES, 'mock'));
  const [range, setRange] = useState<Range>(() => fromAddress('range', RANGE_IDS, '7d'));
  const [reveal, setReveal] = useState(false);
  const [paused, setPaused] = useState(false);
  const { data, failed, outdated } = useDashboard(source, range, reveal, paused);

  useEffect(() => {
    window.history.replaceState(null, '', `?${new URLSearchParams({ source, range })}`);
  }, [source, range]);

  return (
    <div className="page">
      <header className="header">
        <h1>Honeypot Defense Cockpit</h1>
        <div className="filters">
          <Segmented label="データ" options={SOURCES} names={SOURCE_LABELS} value={source} onChange={setSource} />
          <Segmented label="期間" options={RANGE_IDS} names={RANGE_LABELS} value={range} onChange={setRange} />
          <Toggle label="更新を止める" checked={paused} onChange={setPaused} />
        </div>
      </header>

      <Notices data={data} source={source} failed={failed} />

      {data && (
        <main className={outdated ? 'content is-outdated' : 'content'} aria-busy={outdated}>
          <p className="period">
            {data.from !== null && data.to !== null && `${formatMinute(data.from)} 〜 ${formatMinute(data.to)} の記録`}
          </p>
          <StatRow data={data} />
          <GlobeCard data={data} />
          <HourlyChart hourly={data.hourly} total={data.total} />
          <CategoryPie categories={data.categories} total={data.total} />
          <PathRanking paths={data.topPaths} others={data.otherPaths} total={data.total} />
          <LogStream events={data.events} reveal={reveal} onReveal={setReveal} />
        </main>
      )}

      <footer className="footer">
        <a href="https://db-ip.com" target="_blank" rel="noreferrer noopener">
          IP Geolocation by DB-IP
        </a>
        <span>地図：Natural Earth</span>
        <span>国は送信元IPアドレスから判定したもので、攻撃者の所在地とは限りません。</span>
      </footer>
    </div>
  );
}
