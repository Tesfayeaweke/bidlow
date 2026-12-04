/**
 * Exact integer-cent (minor unit) ETB arithmetic.
 * Zero binary floating-point arithmetic is used in parsing, comparisons, or serialization.
 * 1 ETB = 100 minor units (santim). Supports up to 12 total digits (999,999,999.99 ETB).
 */

const DECIMAL_PATTERN = /^\d{1,10}(?:\.(\d{1,2}))?$/;
const MAX_CENTS = 99999999999n; // 999,999,999.99

export class MoneyValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyValidationError';
  }
}

/**
 * Parses a decimal string or canonical numeric representation into exact integer santim (BigInt).
 * Rejects scientific notation, >2 decimal places, negative numbers, NaN, and non-strings/non-finite inputs.
 */
export function parseEtbToCents(input: string | number): bigint {
  let raw: string;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new MoneyValidationError('Amount must be a finite number');
    }
    raw = input.toString();
  } else if (typeof input === 'string') {
    raw = input.trim();
  } else {
    throw new MoneyValidationError('Amount must be a decimal string or number');
  }

  if (/[eE+-]/.test(raw) && raw.startsWith('-')) {
    throw new MoneyValidationError('Negative amounts are not allowed');
  }
  const match = DECIMAL_PATTERN.exec(raw);
  if (!match) {
    throw new MoneyValidationError(`Invalid ETB decimal format (max 2 decimals): "${raw}"`);
  }

  const [wholePart, fracPart = ''] = raw.split('.');
  const paddedFrac = fracPart.padEnd(2, '0');
  const cents = BigInt(wholePart) * 100n + BigInt(paddedFrac);
  if (cents > MAX_CENTS) {
    throw new MoneyValidationError('Amount exceeds NUMERIC(12, 2) maximum');
  }
  return cents;
}

/**
 * Parses a signed PostgreSQL NUMERIC(12, 2) string (e.g. "-5.00" or "100.00") into signed BigInt cents.
 */
export function parseSignedDbDecimalToCents(raw: string): bigint {
  const trimmed = raw.trim();
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const absCents = parseEtbToCents(unsigned);
  return negative ? -absCents : absCents;
}

/**
 * Formats non-negative or signed BigInt cents into canonical 2-decimal string (e.g. 317n -> "3.17").
 */
export function centsToCanonical(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
}

export function normalizeCanonicalEtb(input: string | number): string {
  return centsToCanonical(parseEtbToCents(input));
}

export function compareCents(a: bigint, b: bigint): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function compareCanonicalAmounts(a: string, b: string): number {
  return compareCents(parseEtbToCents(a), parseEtbToCents(b));
}
