/** Connects the globe engine to React. Names on the globe come from our own tables, never from a log. */
import { useEffect, useRef, useState } from 'react';
import type { CountryCount, DashboardData } from '../../shared/model.ts';
import { CATEGORIES, formatCount } from '../format.ts';
import { GlobeEngine } from '../globe/engine.ts';
import type { Vector } from '../globe/sphere.ts';
import type { Played } from '../useReplay.ts';
import { DIAL, GLOBE } from './HourDial.tsx';

const NAMED = 5;
const REGIONS = new Intl.DisplayNames(['ja'], { type: 'region', style: 'short' });

/** A colour from the top of styles.css, given as "--name" or "var(--name)". */
function readColor(name: string): Vector {
  const hex = getComputedStyle(document.documentElement).getPropertyValue(name.replace(/^var\(|\)$/g, '')).trim();
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255) as Vector;
}

interface GlobeViewProps {
  data: DashboardData;
  playing: boolean;
  current: Played | undefined;
  /** Country the reader points at in the list. */
  pointed: string | null;
  /** Country to turn to. A new object asks again. */
  visit: CountryCount | null;
  /** Called once the globe can be seen. */
  onReady: (ready: true) => void;
}

export default function GlobeView({ data, playing, current, pointed, visit, onReady }: GlobeViewProps) {
  const { countries, home } = data;
  const canvas = useRef<HTMLCanvasElement>(null);
  const names = useRef(new Map<string, HTMLElement>());
  const [engine, setEngine] = useState<GlobeEngine | null>(null);
  const [under, setUnder] = useState<string | null>(null);
  const named = countries.slice(0, NAMED);
  const places = [...named, { code: 'home', name: `${home.label}（サーバー）`, lat: home.lat, lng: home.lng }];

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const created = new GlobeEngine(element, home, {
      page: readColor('--page'),
      air: readColor('--globe-air'),
      land: readColor('--globe-land'),
      white: readColor('--total'),
    });
    created.onPoint = setUnder;
    const observer = new ResizeObserver(() => {
      const dial = element.parentElement!.getBoundingClientRect().width;
      created.resize(element.clientWidth, element.clientHeight, (dial / 2) * (GLOBE / DIAL));
      onReady(true);
    });
    observer.observe(element);
    observer.observe(element.parentElement!);
    setEngine(created);
    return () => {
      observer.disconnect();
      created.dispose();
    };
  }, [home.lat, home.lng]);

  const signature = countries.map(({ code, count }) => `${code}${count}`).join();
  useEffect(() => engine?.setTraffic(countries), [engine, signature]);
  useEffect(() => engine?.setMotion(playing), [engine, playing]);
  useEffect(() => engine?.highlight(pointed ?? under), [engine, pointed, under]);
  useEffect(() => {
    if (visit) engine?.visit(visit);
  }, [engine, visit]);
  useEffect(() => {
    const from = countries.find(({ name }) => name === current?.event.country);
    if (engine && current && from && playing) engine.launch(from, readColor(CATEGORIES[current.event.category].color));
  }, [engine, current?.turn]);
  useEffect(() => {
    if (!engine) return;
    engine.labels = places.flatMap(({ code, lat, lng }) => {
      const element = names.current.get(code);
      return element ? [{ element, lat, lng, width: element.offsetWidth }] : [];
    });
  });

  const found = countries.find(({ code }) => code === under);
  return (
    <>
      <canvas ref={canvas} className="globe" aria-hidden="true" />
      <div className="globe-names" aria-hidden="true">
        {places.map(({ code, name }) => (
          <span
            key={code}
            className={code === 'home' ? 'is-home' : undefined}
            ref={(element) => {
              if (element) names.current.set(code, element);
              else names.current.delete(code);
            }}
          >
            {name}
          </span>
        ))}
      </div>
      {under && (
        <p className="globe-reading">
          <strong>{found?.name ?? REGIONS.of(under)}</strong>
          <span>{found ? `${formatCount(found.count)}件` : '記録なし'}</span>
        </p>
      )}
    </>
  );
}
