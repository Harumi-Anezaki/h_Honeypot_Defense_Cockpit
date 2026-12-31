/** Connects the globe engine to React. Names on the globe come from our own tables, never from a log. */
import { useEffect, useRef, useState } from 'react';
import { Color } from 'three';
import type { CountryCount, DashboardData } from '../../shared/model.ts';
import { CATEGORIES, formatCount } from '../format.ts';
import { GlobeEngine } from '../globe/engine.ts';
import { heightOf } from '../globe/land.ts';
import type { Vector } from '../globe/sphere.ts';
import type { Played } from '../useReplay.ts';

const NAMED = 6;
const REGIONS = new Intl.DisplayNames(['ja'], { type: 'region', style: 'short' });

/** A colour from the top of styles.css, given as "--name" or "var(--name)", as amounts of light. */
function readColor(name: string): Vector {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name.replace(/^var\(|\)$/g, ''));
  return new Color(value.trim()).toArray() as Vector;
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
  const opening = useRef<HTMLDivElement>(null);
  const names = useRef(new Map<string, HTMLElement>());
  const [engine, setEngine] = useState<GlobeEngine | null>(null);
  const [under, setUnder] = useState<string | null>(null);
  const highest = countries[0]?.count ?? 1;
  const from = countries.find(({ name }) => name === current?.event.country);
  const color = current && CATEGORIES[current.event.category].color;
  const places = [...(from ? [from] : []), ...countries.slice(0, NAMED).filter((country) => country !== from)].map(
    ({ code, name, lat, lng, count }) => ({ code, name, lat, lng, height: heightOf(Math.sqrt(count / highest)) }),
  );

  useEffect(() => {
    const element = canvas.current;
    const free = opening.current;
    if (!element || !free) return;
    const palette = {
      sea: readColor('--globe-sea'),
      air: readColor('--globe-air'),
      land: readColor('--globe-land'),
      gold: readColor('--total'),
    };
    const created = new GlobeEngine(element, home, palette, playing);
    created.onPoint = setUnder;
    const observer = new ResizeObserver(() => {
      const [whole, part] = [element.getBoundingClientRect(), free.getBoundingClientRect()];
      const frame = { left: part.left - whole.left, top: part.top - whole.top, width: part.width, height: part.height };
      created.resize(element.clientWidth, element.clientHeight, frame);
    });
    observer.observe(element);
    observer.observe(free);
    setEngine(created);
    let shown = true;
    void created.ready.then(() => shown && onReady(true));
    return () => {
      shown = false;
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
    if (engine && color && from && playing) engine.launch(from, readColor(color));
  }, [engine, current?.turn]);
  useEffect(() => {
    if (!engine) return;
    engine.labels = places.flatMap(({ code, lat, lng, height }) => {
      const element = names.current.get(code);
      return element ? [{ element, lat, lng, height, width: element.offsetWidth, tall: element.offsetHeight }] : [];
    });
  });

  const found = countries.find(({ code }) => code === under);
  return (
    <>
      <canvas ref={canvas} className="globe" aria-hidden="true" />
      <div ref={opening} className="globe-opening" />
      <div className="globe-names" aria-hidden="true">
        {places.map(({ code, name }) => (
          <span
            key={code}
            className={code === from?.code ? 'is-current' : undefined}
            style={code === from?.code ? { borderColor: color } : undefined}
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
          <span>{found?.name ?? REGIONS.of(under)}</span>
          <strong>{found ? `${formatCount(found.count)}件` : '記録なし'}</strong>
        </p>
      )}
    </>
  );
}
