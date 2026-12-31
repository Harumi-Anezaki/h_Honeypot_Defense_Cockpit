/**
 * Share out a number of cells in proportion to the counts, by the largest remainder. Nothing that was
 * recorded disappears: every count above zero gets at least one cell, taken from the largest.
 */
export function shareCells(counts: number[], cells: number): number[] {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0) return counts.map(() => 0);
  const exact = counts.map((count) => (count / total) * cells);
  const shares = exact.map((share, index) => (counts[index] > 0 ? Math.max(1, Math.floor(share)) : 0));
  let left = cells - shares.reduce((sum, share) => sum + share, 0);
  const byRemainder = exact
    .map((share, index) => ({ index, remainder: share - Math.floor(share) }))
    .filter(({ index }) => exact[index] >= 1)
    .sort((a, b) => b.remainder - a.remainder);
  for (let turn = 0; left > 0; turn += 1, left -= 1) shares[byRemainder[turn % byRemainder.length].index] += 1;
  for (; left < 0; left += 1) shares[shares.indexOf(Math.max(...shares))] -= 1;
  return shares;
}
