import type { Played } from '../useReplay.ts';
import { CATEGORIES } from '../format.ts';

/** Lights up its row once for every record that belongs to it. */
export function Flash({ entry, when }: { entry: Played | undefined; when: boolean }) {
  if (!entry || !when) return null;
  return <i key={entry.turn} className="flash" style={{ color: CATEGORIES[entry.event.category].color }} />;
}
