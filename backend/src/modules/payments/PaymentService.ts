import crypto from 'crypto';
import { Pool } from 'pg';
import { AppEnv } from '../../config/env';
import { normalizeCanonicalEtb, parseEtbToCents } from '../../utils/money';
import { WalletService } from '../wallet/WalletService';
import {
  PaymentGatewayAdapter,
  PaymentMethod,
  PaymentProvider,
} from './PaymentGatewayAdapter';
import { SandboxVerificationRegistry } from './adapters';

export class PaymentError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message);
    this.name = 'PaymentError';
  }
}

function resolveProvider(method: PaymentMethod): PaymentProvider {
  if (method === 'telebirr') return 'telebirr';
  if (method === 'arifpay') return 'arifpay';
  if (method === 'santimpay') return 'santimpay';
  // CBE Birr, M-Pesa, and Chapa route through Chapa/aggregator rail by default
  return 'chapa';
}

export class PaymentService {
  constructor(
    private readonly pool: Pool,
    private readonly walletService: WalletService,
    private readonly adapters: Map<PaymentProvider, PaymentGatewayAdapter>,
    private readonly env: AppEnv,
    private readonly sandboxRegistry: SandboxVerificationRegistry
  ) {}

  async initiateTopup(input: {
    userId: string;
    amount: string | number;
    paymentMethod: PaymentMethod;
  }) {
    const canonicalAmount = normalizeCanonicalEtb(input.amount);
    const cents = parseEtbToCents(canonicalAmount);
    if (cents < 1000n || cents > 10000000n) {
      throw new PaymentError(
        'Top-up amount must be between 10.00 ETB and 100,000.00 ETB',
        400,
        'INVALID_TOPUP_RANGE'
      );
    }

    const userRes = await this.pool.query<{ phone_number: string; full_name: string }>(
      'SELECT phone_number, full_name FROM users WHERE id = $1',
      [input.userId]
    );
    const user = userRes.rows[0];
    if (!user) {
      throw new PaymentError('User not found', 404, 'USER_NOT_FOUND');
    }

    const provider = resolveProvider(input.paymentMethod);
    const adapter = this.adapters.get(provider);
    if (!adapter) {
      throw new PaymentError(`Unsupported payment provider: ${provider}`, 400, 'UNSUPPORTED_PROVIDER');
    }

    const txRef = `hwl_${provider}_${crypto.randomUUID().replace(/-/g, '')}`;
    const session = await adapter.initiateTopup({
      userId: input.userId,
      txRef,
      amount: canonicalAmount,
      paymentMethod: input.paymentMethod,
      phoneNumber: user.phone_number,
      fullName: user.full_name,
      callbackUrl: `${this.env.BASE_URL}/api/v1/webhooks/${provider}`,
      returnUrl: `${this.env.BASE_URL}/topup-complete?txRef=${encodeURIComponent(txRef)}`,
    });

    await this.pool.query(
      `INSERT INTO payment_intents (
        user_id, provider, payment_method, amount, currency, tx_ref, status, checkout_url
      ) VALUES ($1, $2, $3, $4::numeric(12,2), 'ETB', $5, 'pending', $6)`,
      [input.userId, provider, input.paymentMethod, canonicalAmount, txRef, session.checkoutUrl]
    );

    return {
      txRef,
      provider,
      paymentMethod: input.paymentMethod,
      amount: canonicalAmount,
      currency: 'ETB',
      checkoutUrl: session.checkoutUrl,
    };
  }

  /**
   * Handles incoming Ethiopian gateway webhooks:
   * 1. Verifies cryptographic signature on raw bytes (401/403 on failure).
   * 2. Parses event and verifies transaction status, amount, and ETB currency directly with provider API.
   * 3. Idempotently credits user wallet inside a locked PostgreSQL transaction.
   */
  async handleWebhook(
    providerRaw: string,
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>
  ) {
    const provider = providerRaw.toLowerCase() as PaymentProvider;
    const adapter = this.adapters.get(provider);
    if (!adapter) {
      throw new PaymentError(`Unknown payment provider: ${providerRaw}`, 404, 'UNKNOWN_PROVIDER');
    }

    if (!adapter.verifyWebhookSignature(rawBody, headers)) {
      throw new PaymentError('Invalid webhook cryptographic signature', 401, 'INVALID_WEBHOOK_SIGNATURE');
    }

    const event = adapter.parseWebhookEvent(rawBody);
    if (event.currency !== 'ETB') {
      throw new PaymentError('Unsupported currency; only ETB is accepted', 400, 'INVALID_CURRENCY');
    }
    if (event.status !== 'success') {
      await this.pool.query(
        `UPDATE payment_intents SET status = 'failed', gateway_tx_id = $2 WHERE tx_ref = $1 AND status = 'pending'`,
        [event.txRef, event.gatewayTxId]
      );
      return { accepted: true, credited: false, status: event.status };
    }

    const intentRes = await this.pool.query<{
      id: string;
      user_id: string;
      amount: string;
      currency: string;
      status: string;
      provider: string;
    }>(
      'SELECT id, user_id, amount::text, currency, status, provider FROM payment_intents WHERE tx_ref = $1',
      [event.txRef]
    );
    const intent = intentRes.rows[0];
    if (!intent) {
      throw new PaymentError('Unknown payment reference', 404, 'INTENT_NOT_FOUND');
    }

    // Server-to-server verification call against provider API (never trust webhook alone)
    const verified = await adapter.verifyTransactionWithProvider(event.txRef, event.gatewayTxId);
    if (
      !verified.verified ||
      verified.status !== 'success' ||
      verified.currency !== 'ETB' ||
      parseEtbToCents(verified.amount) !== parseEtbToCents(intent.amount)
    ) {
      throw new PaymentError(
        'Server-side gateway verification failed or amount/currency mismatch',
        400,
        'PROVIDER_VERIFY_MISMATCH'
      );
    }

    const creditRes = await this.walletService.creditWallet({
      userId: intent.user_id,
      amountCanonical: normalizeCanonicalEtb(intent.amount),
      type: 'topup',
      idempotencyKey: `topup:${provider}:${event.txRef}`,
      gatewayTxId: verified.gatewayTxId || event.gatewayTxId,
      provider,
      reference: `Top-up via ${provider} (${event.txRef})`,
    });

    await this.pool.query(
      `UPDATE payment_intents
       SET status = 'completed', gateway_tx_id = $2, completed_at = COALESCE(completed_at, NOW())
       WHERE id = $1`,
      [intent.id, verified.gatewayTxId || event.gatewayTxId]
    );

    return {
      accepted: true,
      credited: !creditRes.alreadyProcessed,
      alreadyProcessed: creditRes.alreadyProcessed,
      balanceAfter: creditRes.balanceAfter,
      userId: intent.user_id,
    };
  }

  /**
   * Sandbox helper marking a pending payment order as paid in the sandbox verification registry
   * so tests/local clients can complete the checkout simulation before sending a signed webhook.
   */
  markSandboxSuccess(txRef: string, amountOverride?: string, currencyOverride?: string): void {
    if (this.env.PAYMENT_MODE !== 'sandbox') {
      throw new PaymentError('Sandbox controls disabled', 403, 'FORBIDDEN');
    }
    const existing = this.sandboxRegistry.get(txRef);
    if (!existing) {
      throw new PaymentError('Sandbox transaction not found', 404, 'INTENT_NOT_FOUND');
    }
    this.sandboxRegistry.set(txRef, {
      ...existing,
      amount: amountOverride ? normalizeCanonicalEtb(amountOverride) : existing.amount,
      currency: currencyOverride ?? existing.currency,
      status: 'success',
    });
  }
}
