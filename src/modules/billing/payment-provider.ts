import { createHash, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../common/errors/app-error.js';
import { env } from '../../config/env.js';

type ProviderName = 'MOCK' | 'MANUAL';

type CheckoutInput = {
  invoiceNumber: string;
  amount: number;
  currency: string;
  schoolId: string;
  planCode: string;
  provider: ProviderName;
};

export type CheckoutResult = {
  provider: ProviderName;
  externalReference: string;
  checkoutUrl: string | null;
  expiresAt: Date;
};

export type WebhookInput = {
  provider: ProviderName;
  signature?: string;
  rawPayload: string;
  payload: {
    eventId: string;
    type: 'payment.paid' | 'payment.failed' | 'payment.expired' | 'payment.cancelled';
    invoiceNumber: string;
    amount: number;
    currency: string;
    metadata?: Record<string, unknown>;
  };
};

export type WebhookResult = {
  eventId: string;
  status: 'PAID' | 'FAILED' | 'EXPIRED' | 'CANCELLED';
  invoiceNumber: string;
  amount: number;
  currency: string;
};

export interface PaymentProviderClient {
  createCheckout(input: CheckoutInput): Promise<CheckoutResult>;
  verifyPayment(reference: string): Promise<{ paid: boolean }>;
  cancelPayment(reference: string): Promise<{ cancelled: boolean }>;
  handleWebhook(input: WebhookInput): Promise<WebhookResult>;
  healthCheck(): Promise<{ provider: ProviderName; ok: boolean }>;
}

const referenceHash = (input: CheckoutInput) =>
  createHash('sha256')
    .update(`${input.invoiceNumber}:${input.schoolId}:${input.planCode}:${input.amount}`)
    .digest('hex')
    .slice(0, 24);

export const signWebhookPayload = (rawPayload: string) =>
  createHash('sha256').update(`${env.PAYMENT_WEBHOOK_SECRET}:${rawPayload}`).digest('hex');

const verifySignature = (rawPayload: string, signature?: string) => {
  const expected = signWebhookPayload(rawPayload);
  if (!signature || signature.length !== expected.length) {
    throw new AppError('PAYMENT_WEBHOOK_INVALID_SIGNATURE', 'Signature webhook tidak valid.', 401);
  }
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    throw new AppError('PAYMENT_WEBHOOK_INVALID_SIGNATURE', 'Signature webhook tidak valid.', 401);
  }
};

class BasePaymentProvider implements PaymentProviderClient {
  constructor(private readonly provider: ProviderName) {}

  async createCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    return {
      provider: this.provider,
      externalReference: `${this.provider.toLowerCase()}_pay_${referenceHash(input)}`,
      checkoutUrl:
        this.provider === 'MOCK' ? `mock://payments/${input.invoiceNumber}` : null,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    };
  }

  async verifyPayment() {
    return { paid: false };
  }

  async cancelPayment() {
    return { cancelled: true };
  }

  async handleWebhook(input: WebhookInput): Promise<WebhookResult> {
    verifySignature(input.rawPayload, input.signature);
    const statusByType = {
      'payment.paid': 'PAID',
      'payment.failed': 'FAILED',
      'payment.expired': 'EXPIRED',
      'payment.cancelled': 'CANCELLED',
    } as const;
    return {
      eventId: input.payload.eventId,
      status: statusByType[input.payload.type],
      invoiceNumber: input.payload.invoiceNumber,
      amount: input.payload.amount,
      currency: input.payload.currency,
    };
  }

  async healthCheck() {
    return { provider: this.provider, ok: true };
  }
}

const providers: Record<ProviderName, PaymentProviderClient> = {
  MOCK: new BasePaymentProvider('MOCK'),
  MANUAL: new BasePaymentProvider('MANUAL'),
};

export const getPaymentProvider = (provider: ProviderName) => providers[provider];
