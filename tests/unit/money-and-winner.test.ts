import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseEtbToCents,
  centsToCanonical,
  normalizeCanonicalEtb,
  compareCanonicalAmounts,
  MoneyValidationError,
} from '../../backend/src/utils/money';
import { resolveLowestUniqueBid } from '../../backend/src/modules/auctions/WinnerResolver';
import { maskPhone, computeAuditHash } from '../../backend/src/utils/privacy';

describe('Money Precision & Exact Decimal Arithmetic', () => {
  it('parses canonical and valid 1-2 decimal ETB inputs into exact santim', () => {
    assert.equal(parseEtbToCents('0.01'), 1n);
    assert.equal(parseEtbToCents('3.1'), 310n);
    assert.equal(parseEtbToCents('3.10'), 310n);
    assert.equal(parseEtbToCents('85000'), 8500000n);
    assert.equal(normalizeCanonicalEtb('3.1'), '3.10');
    assert.equal(centsToCanonical(parseEtbToCents('0.10') + parseEtbToCents('0.20')), '0.30');
  });

  it('rejects >2 decimal precision, negatives, NaN, and scientific notation', () => {
    assert.throws(() => parseEtbToCents('3.175'), MoneyValidationError);
    assert.throws(() => parseEtbToCents('-5.00'), MoneyValidationError);
    assert.throws(() => parseEtbToCents('1e4'), MoneyValidationError);
    assert.throws(() => parseEtbToCents(NaN), MoneyValidationError);
    assert.throws(() => parseEtbToCents(''), MoneyValidationError);
  });

  it('compares canonical amounts numerically rather than lexicographically', () => {
    assert.ok(compareCanonicalAmounts('2.00', '10.00') < 0);
    assert.equal(compareCanonicalAmounts('3.1', '3.10'), 0);
  });
});

describe('Lowest Unique Bid Winner Algorithm Edge Cases', () => {
  it('returns null winner when zero bids exist', () => {
    const res = resolveLowestUniqueBid({});
    assert.equal(res.winningBid, null);
    assert.equal(res.uniqueBidsCount, 0);
  });

  it('returns null winner when all bids are duplicated', () => {
    const res = resolveLowestUniqueBid({
      '0.01': 2,
      '1.50': 4,
      '3.17': 3,
    });
    assert.equal(res.winningBid, null);
    assert.equal(res.uniqueBidsCount, 0);
  });

  it('picks the lowest unique bid using exact integer-cent sorting', () => {
    const res = resolveLowestUniqueBid({
      '0.01': 2,
      '0.50': 3,
      '10.00': 1,
      '2.05': 1,
      '2.04': 2,
      '3.17': 1,
    });
    assert.equal(res.winningBid, '2.05');
    assert.equal(res.uniqueBidsCount, 3);
    assert.deepEqual(res.uniqueAmountsAscending, ['2.05', '3.17', '10.00']);
  });
});

describe('Privacy Masking & Provably Fair SHA-256 Audit Hash', () => {
  it('masks Ethiopian phone numbers consistently', () => {
    assert.equal(maskPhone('0911234567'), '0911****67');
    assert.equal(maskPhone('0911111111'), '0911****11');
    assert.equal(maskPhone('1234'), '****');
  });

  it('produces reproducible SHA-256 hashes that detect tampering', () => {
    const auctionId = '11111111-1111-4111-8111-111111111101';
    const entries = [
      {
        bidId: 'b1',
        maskedPhone: '0911****11',
        bidAmount: '3.17',
        placedAt: '2026-01-01T10:00:00.000Z',
      },
      {
        bidId: 'b2',
        maskedPhone: '0922****22',
        bidAmount: '2.00',
        placedAt: '2026-01-01T10:01:00.000Z',
      },
    ];
    const h1 = computeAuditHash(auctionId, entries);
    const h2 = computeAuditHash(auctionId, [...entries]);
    const tampered = computeAuditHash(auctionId, [
      { ...entries[0], bidAmount: '1.00' },
      entries[1],
    ]);

    assert.equal(h1.length, 64);
    assert.equal(h1, h2);
    assert.notEqual(h1, tampered);
  });
});
