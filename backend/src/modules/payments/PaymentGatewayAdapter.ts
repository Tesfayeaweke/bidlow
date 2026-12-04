import crypto from 'crypto';

export type PaymentProvider = 'chapa' | 'telebirr' | 'arifpay' | 'santimpay';
export type PaymentMethod = 'chapa' | 'telebirr' | 'cbebirr' | 'mpesa' | 'arifpay' | 'santimpay';

export interface TopupOrderInput {
  userId: string;
  txRef: string;
  amount: string; // canonical 2-decimal ETB string e.g. "100.00"
  paymentMethod: PaymentMethod;
  phoneNumber: string;
  fullName: string;
  callbackUrl: string;
  returnUrl: string;
}

export interface CheckoutSession {
  provider: PaymentProvider;
  txRef: string;
  checkoutUrl: string;
}

export interface NormalizedWebhookEvent {
  provider: PaymentProvider;
  txRef: string;
  gatewayTxId: string;
  amount: string;
  currency: string;
  status: 'success' | 'failed' | 'pending';
}

export interface ProviderVerifyResult {
  verified: boolean;
  txRef: string;
  gatewayTxId: string;
  amount: string;
  currency: string;
  status: 'success' | 'failed' | 'pending';
}

export interface PaymentGatewayAdapter {
  readonly provider: PaymentProvider;
  initiateTopup(order: TopupOrderInput): Promise<CheckoutSession>;
  verifyWebhookSignature(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>
  ): boolean;
  parseWebhookEvent(rawBody: Buffer): NormalizedWebhookEvent;
  verifyTransactionWithProvider(
    txRef: string,
    gatewayTxId: string
  ): Promise<ProviderVerifyResult>;
}

/**
 * Computes HMAC-SHA256 hex digest over raw webhook request bytes.
 */
export function computeHmacSha256Hex(secret: string, rawBody: Buffer): string {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

/**
 * Constant-time hex signature comparison supporting optional "sha256=" prefix.
 */
export function safeCompareSignatureHex(expectedHex: string, providedRaw: string | undefined): boolean {
  if (!providedRaw) return false;
  const cleaned = providedRaw.trim().replace(/^sha256=/i, '').toLowerCase();
  const expected = expectedHex.toLowerCase();
  if (!/^[0-9a-f]+$/.test(cleaned) || cleaned.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(cleaned, 'hex'));
}

export function getHeaderValue(
  headers: Record<string, string | string[] | undefined>,
  ...names: string[]
): string | undefined {
  for (const name of names) {
    const val = headers[name.toLowerCase()];
    if (typeof val === 'string' && val.trim()) return val;
    if (Array.isArray(val) && val[0]?.trim()) return val[0];
  }
  return undefined;
}
