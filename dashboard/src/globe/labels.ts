/** The names of the countries, each beside its mark on the globe. */
import type { Frame, Lens } from './lens.ts';
import { toVector } from './sphere.ts';

/** Between a mark and its name, in CSS pixels. */
const GAP = 14;

export interface Label {
  element: HTMLElement;
  /** Size of the element, in CSS pixels. */
  width: number;
  tall: number;
  lat: number;
  lng: number;
  /** Height above the ground, in globe radii. */
  height: number;
}

/** `labels` has the most important first: where two would overlap, only the first is shown. */
export function placeLabels(labels: Label[], lens: Lens, frame: Frame): void {
  const [right, bottom] = [frame.left + frame.width, frame.top + frame.height];
  const shown: { x: number; y: number; width: number; tall: number }[] = [];
  for (const { element, width, tall, lat, lng, height } of labels) {
    const mark = lens.project(toVector(lat, lng), height);
    // On the right of its mark, or on the left where the frame ends.
    const x = mark.x + (mark.x + GAP + width > right ? -GAP - width : GAP);
    const y = mark.y - tall / 2;
    const inside = x > frame.left && x + width < right && y > frame.top && y + tall < bottom;
    const covered = shown.some(
      (other) => x < other.x + other.width && other.x < x + width && y < other.y + other.tall && other.y < y + tall,
    );
    const seen = inside && !covered ? mark.seen : 0;
    if (seen > 0) shown.push({ x, y, width, tall });
    element.style.transform = `translate(${x}px, ${y}px)`;
    element.style.opacity = String(seen);
  }
}
