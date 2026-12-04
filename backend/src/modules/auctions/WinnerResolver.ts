import {
  centsToCanonical,
  compareCents,
  parseEtbToCents,
} from '../../utils/money';

export interface WinnerResolution {
  winningBid: string | null;
  uniqueBidsCount: number;
  uniqueAmountsAscending: string[];
}

/**
 * Pure server-side Lowest Unique Bid algorithm.
 * Filters bidCounts to strictly count === 1, then sorts ascending using exact
 * BigInt santim comparisons (never floating-point parseFloat drift).
 */
export function resolveLowestUniqueBid(bidCounts: Record<string, number>): WinnerResolution {
  const uniqueEntries: { canonical: string; cents: bigint }[] = [];

  for (const [rawAmount, count] of Object.entries(bidCounts)) {
    if (count === 1) {
      const cents = parseEtbToCents(rawAmount);
      uniqueEntries.push({
        canonical: centsToCanonical(cents),
        cents,
      });
    }
  }

  uniqueEntries.sort((a, b) => compareCents(a.cents, b.cents));

  return {
    winningBid: uniqueEntries.length > 0 ? uniqueEntries[0].canonical : null,
    uniqueBidsCount: uniqueEntries.length,
    uniqueAmountsAscending: uniqueEntries.map((u) => u.canonical),
  };
}
