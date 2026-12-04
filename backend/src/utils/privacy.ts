import crypto from 'crypto';

/**
 * Masks an Ethiopian phone number for public leaderboards, logs, and audit records.
 * Example: "0911234567" -> "0911****67"
 */
export function maskPhone(phone: string): string {
  const trimmed = (phone || '').trim();
  if (trimmed.length <= 6) {
    return '****';
  }
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-2)}`;
}

export interface CanonicalAuditBidEntry {
  bidId: string;
  maskedPhone: string;
  bidAmount: string;
  placedAt: string;
}

/**
 * Produces a deterministic SHA-256 digest over the canonical ordered list of accepted bids
 * for an auction so anyone can independently verify auction fairness post-close.
 */
export function computeAuditHash(auctionId: string, orderedBids: CanonicalAuditBidEntry[]): string {
  const canonicalPayload = JSON.stringify({
    auctionId,
    algorithm: 'LOWEST_UNIQUE_BID_V1',
    bids: orderedBids.map((b) => ({
      bidId: b.bidId,
      maskedPhone: b.maskedPhone,
      bidAmount: b.bidAmount,
      placedAt: b.placedAt,
    })),
  });
  return crypto.createHash('sha256').update(canonicalPayload, 'utf8').digest('hex');
}
