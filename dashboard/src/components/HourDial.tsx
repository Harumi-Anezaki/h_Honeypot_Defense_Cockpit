/** A 24-hour clock around the globe. The columns on its rim count the records of each hour of the day. */
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { CATEGORIES, formatCount, formatShare } from '../format.ts';
import { nearestTurn } from '../globe/sphere.ts';
import type { Played } from '../useReplay.ts';
import { Sheet } from './Sheet.tsx';

const ZONE = new Intl.DateTimeFormat('ja-JP', { timeZoneName: 'long' })
  .formatToParts()
  .find(({ type }) => type === 'timeZoneName')?.value;

/** Half the width of the drawing. Everything below is measured in these units. */
export const DIAL = 500;
/** Outline of the globe inside the dial. */
export const GLOBE = 366;
const SCALE = 414;
const BASE = 430;
const HIGHEST = 56;
const HOUR = 360 / 24;
const LINES = 9;

function at(radius: number, degrees: number): string {
  const angle = (degrees * Math.PI) / 180;
  return `${(radius * Math.sin(angle)).toFixed(2)} ${(-radius * Math.cos(angle)).toFixed(2)}`;
}

function arc(radius: number, from: number, to: number): string {
  return `M${at(radius, from)}A${radius} ${radius} 0 0 1 ${at(radius, to)}`;
}

function sector(inner: number, outer: number, from: number, to: number): string {
  return `${arc(outer, from, to)}L${at(inner, to)}A${inner} ${inner} 0 0 0 ${at(inner, from)}Z`;
}

/** A column drawn as fine lines, like the scale it stands on. */
function hatch(outer: number, hour: number): string {
  return Array.from({ length: LINES }, (_, line) => {
    const degrees = (hour + (line + 0.5) / LINES) * HOUR;
    return `M${at(BASE, degrees)}L${at(outer, degrees)}`;
  }).join('');
}

/** Degrees on the clock, always turning the short way round. */
function useHand(time: number | undefined): number {
  const last = useRef(0);
  if (time !== undefined) {
    const clock = new Date(time);
    const hours = clock.getHours() + clock.getMinutes() / 60 + clock.getSeconds() / 3600;
    last.current = nearestTurn(hours * HOUR, last.current);
  }
  return last.current;
}

interface HourDialProps {
  hourly: number[];
  total: number;
  current: Played | undefined;
  lit: boolean;
}

export function HourDial({ hourly, total, current, lit }: HourDialProps) {
  const drawing = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(DIAL * 2);
  const [pointed, setPointed] = useState<number | null>(null);
  const highest = Math.max(...hourly);
  const peak = highest > 0 ? hourly.indexOf(highest) : null;
  const hand = useHand(current?.event.time);
  const color = current ? CATEGORIES[current.event.category].color : undefined;
  const hitHour = current ? new Date(current.event.time).getHours() : null;
  const labelled = pointed ?? peak;
  /** Drawing units per pixel on screen, for text that keeps its size. */
  const pixel = (DIAL * 2) / width;

  useLayoutEffect(() => {
    const element = drawing.current!;
    const measure = () => setWidth(element.getBoundingClientRect().width || DIAL * 2);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <svg
        ref={drawing}
        className={lit ? 'dial is-lit' : 'dial'}
        viewBox={`${-DIAL} ${-DIAL} ${DIAL * 2} ${DIAL * 2}`}
        style={{ '--pixel': pixel } as CSSProperties}
        role="img"
        aria-label="時間帯別の件数。値は「表で見る」にあります"
      >
        <circle r={SCALE} className="dial-line" />
        {Array.from({ length: 96 }, (_, quarter) => (
          <path
            key={quarter}
            className={quarter % 4 === 0 ? 'dial-tick is-hour' : 'dial-tick'}
            d={`M${at(SCALE, quarter * 3.75)}L${at(SCALE + (quarter % 4 === 0 ? 11 : 5), quarter * 3.75)}`}
          />
        ))}
        {Array.from({ length: 8 }, (_, index) => index * 3).map((hour) => {
          // Wide text needs more room beside the scale than below it.
          const room = 4 + pixel * (hour % 12 === 0 ? 10 : 19);
          const [x, y] = at(SCALE - room, hour * HOUR).split(' ');
          return (
            <text key={hour} x={x} y={y} className="dial-hour">
              {hour}時
            </text>
          );
        })}
        {hourly.map((count, hour) => {
          const [from, to] = [hour * HOUR + 1.1, (hour + 1) * HOUR - 1.1];
          const top = BASE + (highest > 0 ? (count / highest) * HIGHEST : 0);
          return (
            <g
              key={hour}
              className={hour === labelled ? 'dial-column is-active' : 'dial-column'}
              style={{ '--hour': hour } as CSSProperties}
              onPointerEnter={() => setPointed(hour)}
              onPointerLeave={() => setPointed(null)}
            >
              <path className="dial-target" d={sector(SCALE, DIAL, hour * HOUR, (hour + 1) * HOUR)} />
              {count > 0 && <path className="dial-fill" d={hatch(top, hour)} />}
              <path className="dial-cap" d={arc(top, from, to)} />
              {hour === hitHour && count > 0 && (
                <path key={current?.turn} className="dial-hit" d={hatch(top, hour)} stroke={color} />
              )}
            </g>
          );
        })}
        {current && (
          <g className="dial-hand" style={{ transform: `rotate(${hand}deg)`, color }}>
            <path d={`M0 ${-SCALE - 1}l-9 -17h18z`} />
          </g>
        )}
      </svg>
      <div className="caption">
        <h2>外側の棒</h2>
        <p>時間帯別の件数です</p>
        <p className="reading">
          {labelled === null ? 'まだ記録がありません' : <Reading hour={labelled} hourly={hourly} total={total} />}
        </p>
        <Sheet title={`時間帯別の件数（${ZONE}）`}>
          <table>
            <thead>
              <tr>
                <th>時間帯</th>
                <th className="number">件数</th>
                <th className="number">割合</th>
              </tr>
            </thead>
            <tbody>
              {hourly.map((count, hour) => (
                <tr key={hour}>
                  <td>{hour}時台</td>
                  <td className="number">{formatCount(count)}</td>
                  <td className="number">{formatShare(count, total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Sheet>
      </div>
    </>
  );
}

/** The value of the hour under the pointer, or of the busiest one. */
function Reading({ hour, hourly, total }: { hour: number; hourly: number[]; total: number }) {
  const count = hourly[hour];
  return (
    <>
      <span>{hour}時台</span>
      <strong>{formatCount(count)}件</strong>
      <span>{count === Math.max(...hourly) ? '最多' : formatShare(count, total)}</span>
    </>
  );
}
