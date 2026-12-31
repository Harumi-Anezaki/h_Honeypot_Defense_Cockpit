import { lazy, Suspense, useEffect, useState } from 'react';
import { RANGES, SOURCES, type CountryCount, type Range, type Source, type StreamEvent } from '../shared/model.ts';
import { CategoryComb } from './components/CategoryComb.tsx';
import { Segmented, Toggle } from './components/Controls.tsx';
import { CountryRanking } from './components/CountryRanking.tsx';
import { Facts } from './components/Facts.tsx';
import { Feed } from './components/Feed.tsx';
import { Headline } from './components/Headline.tsx';
import { HourBars } from './components/HourBars.tsx';
import { LogStream } from './components/LogStream.tsx';
import { Notices } from './components/Notices.tsx';
import { PathRanking } from './components/PathRanking.tsx';
import { RANGE_LABELS, SOURCE_LABELS } from './format.ts';
import { useDashboard } from './useDashboard.ts';
import { useReplay } from './useReplay.ts';

const GlobeView = lazy(() => import('./components/GlobeView.tsx'));
const RANGE_IDS = Object.keys(RANGES) as Range[];
const NO_EVENTS: StreamEvent[] = [];

/** The selection lives in the address bar, so reloading keeps it. */
function fromAddress<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const value = new URLSearchParams(window.location.search).get(name);
  return allowed.find((option) => option === value) ?? fallback;
}

function canDraw3d(): boolean {
  return document.createElement('canvas').getContext('webgl2') !== null;
}

export function App() {
  const [source, setSource] = useState<Source>(() => fromAddress('source', SOURCES, 'mock'));
  const [range, setRange] = useState<Range>(() => fromAddress('range', RANGE_IDS, '7d'));
  const [reveal, setReveal] = useState(false);
  const [paused, setPaused] = useState(false);
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [pointed, setPointed] = useState<string | null>(null);
  const [visit, setVisit] = useState<CountryCount | null>(null);
  const [drawable] = useState(canDraw3d);
  /** Building the globe takes a moment. Everything else waits for it, so that all of it lights up together. */
  const [lit, setLit] = useState(!drawable);
  const { data, failed, outdated } = useDashboard(source, range, reveal, paused);
  const played = useReplay(data?.events ?? NO_EVENTS, playing);
  const current = playing ? played[0] : undefined;

  useEffect(() => {
    window.history.replaceState(null, '', `?${new URLSearchParams({ source, range })}`);
  }, [source, range]);

  return (
    <>
      <main className={`stage${lit ? ' is-lit' : ''}${outdated ? ' is-outdated' : ''}`} aria-busy={outdated}>
        <header className="masthead">
          <h1>
            <svg viewBox="-10 -11 20 22" aria-hidden="true">
              <path d="M0-10 8.66-5v10L0 10-8.66 5v-10z" />
              <path d="M0-4.6 4-2.3v4.6L0 4.6-4 2.3v-4.6z" />
            </svg>
            Honeypot Defense Cockpit
          </h1>
          <div className="filters">
            <Segmented label="データ" options={SOURCES} names={SOURCE_LABELS} value={source} onChange={setSource} />
            <Segmented label="期間" options={RANGE_IDS} names={RANGE_LABELS} value={range} onChange={setRange} />
            <Toggle label="更新を止める" checked={paused} onChange={setPaused} />
          </div>
        </header>

        <div className="scene">
          {data && (
            <>
              <Headline data={data} />
              {drawable ? (
                <Suspense>
                  <GlobeView
                    data={data}
                    playing={playing}
                    current={current}
                    pointed={pointed}
                    visit={visit}
                    onReady={setLit}
                  />
                </Suspense>
              ) : (
                <p className="globe-message">
                  このブラウザーでは地球儀を表示できません。「送信元の国・地域」の「表で見る」で、件数を確認できます。
                </p>
              )}
              <HourBars hourly={data.hourly} total={data.total} current={current} />
              <p className="scene-note">
                {drawable && (
                  <>
                    <span>{playing ? '光1つが1件の記録で、色は種別です' : '金色の線は、国ごとの道すじです'}</span>
                    <span>高く明るい国ほど、件数が多い国です</span>
                  </>
                )}
                <a className="quiet" href="#log">
                  記録の詳細へ
                </a>
              </p>
            </>
          )}
        </div>

        <div className="story">
          {data && <Facts data={data} />}
          <Notices data={data} source={source} failed={failed} />
          {data && (
            <Feed
              events={data.events}
              played={played}
              playing={playing}
              home={data.home.label}
              onPlaying={setPlaying}
            />
          )}
        </div>

        <div className="figures">
          {data && (
            <>
              <CategoryComb categories={data.categories} total={data.total} current={current} />
              <CountryRanking
                data={data}
                current={current}
                onPoint={setPointed}
                onVisit={(place) => setVisit({ ...place })}
              />
              <PathRanking paths={data.topPaths} others={data.otherPaths} total={data.total} current={current} />
            </>
          )}
        </div>
      </main>

      {data && <LogStream events={data.events} reveal={reveal} onReveal={setReveal} />}

      <footer className="footer">
        <a href="https://db-ip.com" target="_blank" rel="noreferrer noopener">
          IP Geolocation by DB-IP
        </a>
        <span>地図：Natural Earth</span>
        <span>国は送信元IPアドレスから判定したもので、攻撃者の所在地とは限りません。</span>
      </footer>
    </>
  );
}
