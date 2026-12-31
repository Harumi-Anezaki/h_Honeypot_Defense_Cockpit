/**
 * The 3D globe. Its library renders labels as HTML, so labels here contain only country names from
 * our own table and numbers, never anything taken from a log.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Globe, { type GlobeMethods } from 'react-globe.gl';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import world from 'world-atlas/countries-110m.json';
import type { CountryCount, Place } from '../../shared/model.ts';
import { formatCount } from '../format.ts';

const topology = world as unknown as Topology<{ countries: GeometryCollection }>;
const LANDS = feature(topology, topology.objects.countries).features;

/** One pixel of #0f1a26. The library takes a picture for the ocean, not a colour. */
const OCEAN =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mPgl1IDAACLAFAUfA3vAAAAAElFTkSuQmCC';
const LAND = '#33475a';
const BORDER = '#1a2632';
const TRAFFIC = '#84b9f3';
const HOME = '#ffffff';

interface Mark {
  label: string;
  lat: number;
  lng: number;
  /** 0 to 1, relative to the busiest country. */
  size: number;
  color: string;
}

/** Reuse the object of a known country: the globe would otherwise redraw every line at each update. */
function useMarks(countries: CountryCount[]): Mark[] {
  const known = useRef(new Map<string, Mark>());
  const signature = countries.map(({ code, count }) => `${code}${count}`).join();
  return useMemo(() => {
    const highest = Math.max(1, ...countries.map(({ count }) => count));
    return countries.map(({ code, name, lat, lng, count }) => {
      const mark = known.current.get(code) ?? { label: '', lat, lng, size: 0, color: TRAFFIC };
      mark.label = `${name}：${formatCount(count)}件`;
      mark.size = Math.sqrt(count / highest);
      known.current.set(code, mark);
      return mark;
    });
    // The signature says everything that matters about `countries`.
  }, [signature]);
}

interface GlobeViewProps {
  countries: CountryCount[];
  home: Place;
  motion: boolean;
}

export default function GlobeView({ countries, home, motion }: GlobeViewProps) {
  const frame = useRef<HTMLDivElement>(null);
  const globe = useRef<GlobeMethods | undefined>(undefined);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const marks = useMarks(countries);
  const target = useMemo<Mark>(
    () => ({ label: `${home.label}（サーバー）`, lat: home.lat, lng: home.lng, size: 0.6, color: HOME }),
    [home.label, home.lat, home.lng],
  );
  const points = useMemo(() => [...marks, target], [marks, target]);
  const rings = useMemo(() => (motion ? [target] : []), [motion, target]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width: Math.floor(width), height: Math.floor(height) });
    });
    if (frame.current) observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  const prepare = () => {
    const view = globe.current;
    if (!view) return;
    // Look from a little to the west of the server, so that more of the incoming lines are visible.
    view.pointOfView({ lat: Math.max(-50, Math.min(50, home.lat)), lng: home.lng - 30, altitude: 1.9 });
    const controls = view.controls();
    controls.minDistance = 130;
    controls.maxDistance = 500;
  };

  return (
    <div ref={frame} className="globe-frame">
      {size.width > 0 && (
        <Globe
          ref={globe}
          width={size.width}
          height={size.height}
          animateIn={false}
          onGlobeReady={prepare}
          backgroundColor="rgba(0,0,0,0)"
          globeImageUrl={OCEAN}
          atmosphereColor="#5f8fbf"
          atmosphereAltitude={0.14}
          polygonsData={LANDS}
          polygonAltitude={0.006}
          polygonCapColor={() => LAND}
          polygonSideColor={() => 'rgba(0,0,0,0)'}
          polygonStrokeColor={() => BORDER}
          arcsData={marks}
          arcStartLat="lat"
          arcStartLng="lng"
          arcEndLat={() => target.lat}
          arcEndLng={() => target.lng}
          arcColor={() => ['rgba(132,185,243,0.3)', TRAFFIC]}
          arcStroke={(mark) => 0.18 + 0.75 * (mark as Mark).size}
          arcAltitudeAutoScale={0.42}
          arcDashLength={motion ? 0.55 : 1}
          arcDashGap={motion ? 0.25 : 0}
          arcDashInitialGap={motion ? (mark) => ((mark as Mark).lng + 180) / 360 : 0}
          arcDashAnimateTime={motion ? 2600 : 0}
          arcLabel="label"
          pointsData={points}
          pointLat="lat"
          pointLng="lng"
          pointAltitude={0.012}
          pointRadius={(mark) => 0.25 + 0.75 * (mark as Mark).size}
          pointColor="color"
          pointLabel="label"
          ringsData={rings}
          ringLat="lat"
          ringLng="lng"
          ringAltitude={0.012}
          ringColor={() => (progress: number) => `rgba(255,255,255,${0.7 * (1 - progress)})`}
          ringMaxRadius={5}
          ringPropagationSpeed={1.6}
          ringRepeatPeriod={2200}
        />
      )}
    </div>
  );
}
