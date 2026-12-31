import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

/**
 * How many rows of at least this height (in rem) fit into an element, so that a list never ends in half a row.
 * `style` hands the number to styles.css, where the rows share the whole height.
 */
export function useFit<T extends HTMLElement>(rowHeight: number, least: number) {
  const frame = useRef<T>(null);
  const [rows, setRows] = useState(least);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => {
      const row = rowHeight * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      setRows(Math.max(least, Math.floor((element.clientHeight + 1) / row)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [rowHeight, least]);
  return { frame, rows, style: { '--rows': rows } as CSSProperties };
}
