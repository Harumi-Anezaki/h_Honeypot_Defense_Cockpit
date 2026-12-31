import { lazy, Suspense, useState } from 'react';
import type { DashboardData } from '../../shared/model.ts';
import { formatCount, formatShare } from '../format.ts';
import { Card } from './Card.tsx';
import { Toggle } from './Controls.tsx';

const GlobeView = lazy(() => import('./GlobeView.tsx'));
const LISTED = 8;

function canDraw3d(): boolean {
  return document.createElement('canvas').getContext('webgl2') !== null;
}

export function GlobeCard({ data }: { data: DashboardData }) {
  const { countries, unknownCountry, total, home } = data;
  const [motion, setMotion] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [drawable] = useState(canDraw3d);
  const hidden = countries.length - LISTED;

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
    <Card
      className="globe-card"
      title="送信元の国"
      note={`線は、送信元の国から${home.label}（サーバー）への接続です。件数が多いほど太くなります。ドラッグで回せます。`}
      actions={<Toggle label="線を動かす" checked={motion} onChange={setMotion} />}
      table={table}
    >
      <div className="globe-body">
        <div className="globe-stage">
          {drawable ? (
            <Suspense fallback={<p className="empty">地球儀を読み込んでいます</p>}>
              <GlobeView countries={countries} home={home} motion={motion} />
            </Suspense>
          ) : (
            <p className="empty">このブラウザーでは3D表示を使えません。「表で見る」で国別の件数を確認できます。</p>
          )}
        </div>
        <ol className="country-list">
          {countries.slice(0, LISTED).map(({ code, name, count }) => (
            <li key={code}>
              <span>{name}</span>
              <span className="number">{formatCount(count)}</span>
            </li>
          ))}
          {hidden > 0 && <li className="rest">ほか{formatCount(hidden)}の国・地域</li>}
          {unknownCountry > 0 && <li className="rest">国が不明：{formatCount(unknownCountry)}件</li>}
        </ol>
      </div>
    </Card>
  );
}
