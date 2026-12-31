import { useEffect, useState, type CSSProperties } from 'react';
import { formatCount } from '../format.ts';

const DIGITS = [...'0123456789'];

function Drum({ digit }: { digit: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const request = requestAnimationFrame(() => setShown(digit));
    return () => cancelAnimationFrame(request);
  }, [digit]);
  return (
    <span className="drum">
      <span style={{ transform: `translateY(${shown * -10}%)` }}>
        {DIGITS.map((character) => (
          <i key={character}>{character}</i>
        ))}
      </span>
    </span>
  );
}

/** A number on turning drums, like the one in an altimeter. */
export function Odometer({ value }: { value: number }) {
  const text = formatCount(value);
  return (
    <span className="odometer" style={{ '--characters': text.length } as CSSProperties}>
      <span className="visually-hidden">{text}</span>
      <span aria-hidden="true">
        {[...text].map((character, index) => {
          // Counted from the right, so that a drum keeps its place when the number gets longer.
          const place = text.length - index;
          if (character !== ',') return <Drum key={place} digit={Number(character)} />;
          return (
            <i key={place} className="comma">
              ,
            </i>
          );
        })}
      </span>
    </span>
  );
}
