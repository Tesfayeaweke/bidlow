import { AppEnv } from '../../config/env';
import { normalizeCanonicalEtb } from '../../utils/money';
import {
  CheckoutSession,
  NormalizedWebhookEvent,
  PaymentGatewayAdapter,
  PaymentProvider,
  ProviderVerifyResult,
  TopupOrderInput,
  computeHmacSha256Hex,
  getHeaderValue,
  safeCompareSignatureHex,
} from './PaymentGatewayAdapter';

export interface SandboxProviderRecord {
  txRef: string;
  gatewayTxId: string;
  amount: string;
  currency: string;
  status: 'success' | 'failed' | 'pending';
}

export interface SandboxVerificationRegistry {
  get(txRef: string): SandboxProviderRecord | undefined;
  set(txRef: string, record: SandboxProviderRecord): void;
}

export class InMemorySandboxVerificationRegistry implements SandboxVerificationRegistry {
  private readonly records = new Map<string, SandboxProviderRecord>();
  get(txRef: string): SandboxProviderRecord | undefined {
    return this.records.get(txRef);
  }
  set(txRef: string, record: SandboxProviderRecord): void {
    this.records.set(txRef, record);
  }
}

interface ProviderConfig {
  provider: PaymentProvider;
  signatureHeaders: string[];
  webhookSecret: string;
  apiSecret: string;
  checkoutBaseUrl: string;
  verifyBaseUrl: string;
}

/**
 * Shared configurable Ethiopian Payment Gateway adapter supporting Chapa, Telebirr,
 * ArifPay, and SantimPay (and bank/wallet rails like CBE Birr and M-Pesa routed through them).
 */
export class HmacEthiopianGatewayAdapter implements PaymentGatewayAdapter {
  readonly provider: PaymentProvider;

  constructor(
    private readonly cfg: ProviderConfig,
    private readonly env: AppEnv,
    private readonly sandboxRegistry: SandboxVerificationRegistry
  ) {
    this.provider = cfg.provider;
  }

  async initiateTopup(order: TopupOrderInput): Promise<CheckoutSession> {
    if (this.env.PAYMENT_MODE === 'sandbox') {
      const checkoutUrl = `${this.env.BASE_URL}/api/v1/payments/sandbox-checkout/${this.provider}/${encodeURIComponent(order.txRef)}`;
      this.sandboxRegistry.set(order.txRef, {
        txRef: order.txRef,
        gatewayTxId: `sbx_${this.provider}_${order.txRef}`,
        amount: order.amount,
        currency: 'ETB',
        status: 'pending',
      });
      return {
        provider: this.provider,
        txRef: order.txRef,
        checkoutUrl,
      };
    }

    const res = await fetch(this.cfg.checkoutBaseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.cfg.apiSecret}`,
      },
      body: JSON.stringify({
        amount: order.amount,
        currency: 'ETB',
        tx_ref: order.txRef,
        phone_number: order.phoneNumber,
        first_name: order.fullName,
        payment_method: order.paymentMethod,
        callback_url: order.callbackUrl,
        return_url: order.returnUrl,
      }),
    });

    if (!res.ok) {
      throw new Error(`${this.provider} checkout initialization failed (${res.status})`);
    }
    const payload = (await res.json()) as {
      data?: { checkout_url?: string };
      checkoutUrl?: string;
    };
    const url = payload.data?.checkout_url ?? payload.checkoutUrl;
    if (!url) {
      throw new Error(`${this.provider} response missing checkout URL`);
    }
    return {
      provider: this.provider,
      txRef: order.txRef,
      checkoutUrl: url,
    };
  }

  verifyWebhookSignature(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>
  ): boolean {
    const provided = getHeaderValue(headers, ...this.cfg.signatureHeaders);
    const expected = computeHmacSha256Hex(this.cfg.webhookSecret, rawBody);
    return safeCompareSignatureHex(expected, provided);
  }

  parseWebhookEvent(rawBody: Buffer): NormalizedWebhookEvent {
    const data = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
    const txRef = String(data.tx_ref ?? data.txRef ?? data.outTradeNo ?? '').trim();
    const gatewayTxId = String(
      data.gateway_tx_id ?? data.gatewayTxId ?? data.reference ?? data.transactionId ?? ''
    ).trim();
    const rawAmount = data.amount ?? data.totalAmount;
    if (!txRef || !gatewayTxId || rawAmount === undefined || rawAmount === null) {
      throw new Error(`Malformed ${this.provider} webhook payload`);
    }

    const rawStatus = String(data.status ?? '').toLowerCase();
    const status =
      rawStatus === 'success' || rawStatus === 'completed' || rawStatus === 'paid'
        ? 'success'
        : rawStatus === 'failed' || rawStatus === 'cancelled'
          ? 'failed'
          : 'pending';

    return {
      provider: this.provider,
      txRef,
      gatewayTxId,
      amount: normalizeCanonicalEtb(String(rawAmount)),
      currency: String(data.currency ?? 'ETB').toUpperCase(),
      status,
    };
  }

  async verifyTransactionWithProvider(
    txRef: string,
    gatewayTxId: string
  ): Promise<ProviderVerifyResult> {
    if (this.env.PAYMENT_MODE === 'sandbox') {
      const record = this.sandboxRegistry.get(txRef);
      if (!record) {
        return {
          verified: false,
          txRef,
          gatewayTxId,
          amount: '0.00',
          currency: 'ETB',
          status: 'failed',
        };
      }
      return {
        verified: record.status === 'success',
        txRef: record.txRef,
        gatewayTxId: record.gatewayTxId,
        amount: record.amount,
        currency: record.currency,
        status: record.status,
      };
    }

    const res = await fetch(`${this.cfg.verifyBaseUrl}/${encodeURIComponent(txRef)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.cfg.apiSecret}`,
      },
    });

    if (!res.ok) {
      return {
        verified: false,
        txRef,
        gatewayTxId,
        amount: '0.00',
        currency: 'ETB',
        status: 'failed',
      };
    }

    const json = (await res.json()) as {
      status?: string;
      data?: { amount?: string | number; currency?: string; status?: string; reference?: string };
    };
    const d = json.data ?? {};
    const status = String(d.status ?? json.status ?? '').toLowerCase() === 'success' ? 'success' : 'failed';
    return {
      verified: status === 'success',
      txRef,
      gatewayTxId: String(d.reference ?? gatewayTxId),
      amount: d.amount !== undefined ? normalizeCanonicalEtb(String(d.amount)) : '0.00',
      currency: String(d.currency ?? 'ETB').toUpperCase(),
      status,
    };
  }
}

export function createPaymentAdapters(
  env: AppEnv,
  sandboxRegistry: SandboxVerificationRegistry
): Map<PaymentProvider, PaymentGatewayAdapter> {
  const configs: ProviderConfig[] = [
    {
      provider: 'chapa',
      signatureHeaders: ['chapa-signature', 'x-chapa-signature'],
      webhookSecret: env.CHAPA_WEBHOOK_SECRET,
      apiSecret: env.CHAPA_SECRET_KEY,
      checkoutBaseUrl: 'https://api.chapa.co/v1/transaction/initialize',
      verifyBaseUrl: 'https://api.chapa.co/v1/transaction/verify',
    },
    {
      provider: 'telebirr',
      signatureHeaders: ['x-telebirr-signature', 'x-webhook-signature'],
      webhookSecret: env.TELEBIRR_WEBHOOK_SECRET,
      apiSecret: env.TELEBIRR_APP_ID,
      checkoutBaseUrl: 'https://api.ethiotelecom.et/telebirr/v1/checkout',
      verifyBaseUrl: 'https://api.ethiotelecom.et/telebirr/v1/query',
    },
    {
      provider: 'arifpay',
      signatureHeaders: ['x-arifpay-signature', 'x-webhook-signature'],
      webhookSecret: env.ARIFPAY_WEBHOOK_SECRET,
      apiSecret: env.ARIFPAY_API_KEY,
      checkoutBaseUrl: 'https://gateway.arifpay.net/api/checkout/session',
      verifyBaseUrl: 'https://gateway.arifpay.net/api/checkout/session',
    },
    {
      provider: 'santimpay',
      signatureHeaders: ['x-santimpay-signature', 'x-webhook-signature'],
      webhookSecret: env.SANTIMPAY_WEBHOOK_SECRET,
      apiSecret: env.SANTIMPAY_MERCHANT_ID,
      checkoutBaseUrl: 'https://services.santimpay.com/api/v1/gateway/initiate-payment',
      verifyBaseUrl: 'https://services.santimpay.com/api/v1/gateway/fetch-transaction-status',
    },
  ];

  const map = new Map<PaymentProvider, PaymentGatewayAdapter>();
  for (const cfg of configs) {
    map.set(cfg.provider, new HmacEthiopianGatewayAdapter(cfg, env, sandboxRegistry));
  }
  return map;
}
