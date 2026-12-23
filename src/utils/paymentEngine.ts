import type {
  OrderStatus,
  PaymentGatewayId,
  PaymentGatewaySettings,
  PaymentMethod,
  PaymentStatus,
  PaymentTransaction,
  PaymentVerificationLog,
} from '../types/orliva.ts';

export const ONLINE_PAYMENT_METHODS: PaymentMethod[] = [
  'bkash',
  'nagad',
  'card',
  'internet_banking',
  'mfs_other',
  'online_gateway',
];

export const ALL_PAYMENT_METHODS: PaymentMethod[] = [
  'bkash',
  'nagad',
  'card',
  'internet_banking',
  'mfs_other',
  'cod',
];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  bkash: 'bKash',
  nagad: 'Nagad',
  card: 'Debit / Credit Card',
  internet_banking: 'Internet Banking',
  mfs_other: 'Other MFS (Rocket / Upay)',
  online_gateway: 'SSLCommerz Hosted Gateway',
  cod: 'Cash on Delivery (COD)',
};

export const PAYMENT_GATEWAY_LABELS: Record<PaymentGatewayId, string> = {
  bkash: 'bKash Tokenized Checkout',
  nagad: 'Nagad Merchant API',
  sslcommerz: 'SSLCommerz Hosted Gateway',
  cod: 'Cash on Delivery',
};

export function resolveGatewayForMethod(method: PaymentMethod): PaymentGatewayId {
  switch (method) {
    case 'bkash':
      return 'bkash';
    case 'nagad':
      return 'nagad';
    case 'card':
    case 'internet_banking':
    case 'mfs_other':
    case 'online_gateway':
      return 'sslcommerz';
    case 'cod':
    default:
      return 'cod';
  }
}

export function isOnlinePaymentMethod(method: PaymentMethod): boolean {
  return method !== 'cod';
}

export function resolveOrderStatusForPayment(
  paymentStatus: PaymentStatus,
  method: PaymentMethod
): OrderStatus {
  if (method === 'cod') {
    if (paymentStatus === 'cancelled') return 'cancelled';
    if (paymentStatus === 'refunded') return 'returned';
    if (paymentStatus === 'pending_verification') return 'awaiting_payment_verification';
    if (paymentStatus === 'rejected' || paymentStatus === 'failed') return 'payment_failed';
    return 'confirmed';
  }
  switch (paymentStatus) {
    case 'paid':
    case 'partially_paid':
      return 'confirmed';
    case 'pending':
    case 'pending_verification':
    case 'initiated':
    case 'processing':
      return paymentStatus === 'pending_verification' ? 'awaiting_payment_verification' : 'awaiting_payment';
    case 'failed':
    case 'rejected':
    case 'expired':
      return 'payment_failed';
    case 'cancelled':
      return 'cancelled';
    case 'refunded':
      return 'returned';
    default:
      return 'awaiting_payment';
  }
}

export function formatPaymentStatusLabel(status: PaymentStatus, method?: PaymentMethod): string {
  if (method === 'cod' && (status === 'unpaid' || status === 'pending')) {
    return 'UNPAID / COD PENDING';
  }
  switch (status) {
    case 'pending':
      return 'PENDING';
    case 'pending_verification':
      return 'PENDING_VERIFICATION';
    case 'initiated':
      return 'INITIATED';
    case 'processing':
      return 'PROCESSING';
    case 'paid':
      return 'PAID';
    case 'partially_paid':
      return 'PARTIALLY_PAID';
    case 'failed':
      return 'FAILED';
    case 'rejected':
      return 'REJECTED';
    case 'cancelled':
      return 'CANCELLED';
    case 'expired':
      return 'EXPIRED';
    case 'refunded':
      return 'REFUNDED';
    case 'partial':
      return 'PARTIAL';
    case 'unpaid':
    default:
      return 'UNPAID';
  }
}

export function formatOrderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'awaiting_payment':
      return 'AWAITING PAYMENT';
    case 'awaiting_payment_verification':
      return 'AWAITING_PAYMENT_VERIFICATION';
    case 'payment_failed':
      return 'PAYMENT FAILED';
    case 'ready_to_ship':
      return 'READY TO SHIP';
    default:
      return status.replace(/_/g, ' ').toUpperCase();
  }
}

export function createDefaultPaymentGatewaySettings(baseUrl = ''): PaymentGatewaySettings {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const nowIso = new Date().toISOString();
  return {
    gateways: {
      bkash: {
        id: 'bkash',
        gatewayName: 'bKash Tokenized Checkout',
        enabled: true,
        mode: 'sandbox',
        merchantIdLabel: 'Not configured on server',
        supportedMethods: ['bkash'],
        callbackUrl: `${cleanBase}/api/payments/callback/bkash`,
        webhookUrl: `${cleanBase}/api/payments/ipn/bkash`,
        updatedAt: nowIso,
      },
      nagad: {
        id: 'nagad',
        gatewayName: 'Nagad Merchant API',
        enabled: true,
        mode: 'sandbox',
        merchantIdLabel: 'Not configured on server',
        supportedMethods: ['nagad'],
        callbackUrl: `${cleanBase}/api/payments/callback/nagad`,
        webhookUrl: `${cleanBase}/api/payments/ipn/nagad`,
        updatedAt: nowIso,
      },
      sslcommerz: {
        id: 'sslcommerz',
        gatewayName: 'SSLCommerz Hosted Gateway',
        enabled: true,
        mode: 'sandbox',
        merchantIdLabel: 'Not configured on server',
        supportedMethods: ['card', 'internet_banking', 'mfs_other'],
        callbackUrl: `${cleanBase}/api/payments/callback/sslcommerz`,
        webhookUrl: `${cleanBase}/api/payments/ipn/sslcommerz`,
        updatedAt: nowIso,
      },
      cod: {
        id: 'cod',
        gatewayName: 'Cash on Delivery (COD)',
        enabled: true,
        mode: 'production',
        merchantIdLabel: 'ORLIVA Nationwide COD',
        supportedMethods: ['cod'],
        callbackUrl: 'N/A (Courier Cash Settlement)',
        webhookUrl: 'N/A (Courier Cash Settlement)',
        updatedAt: nowIso,
      },
    },
    updatedAt: nowIso,
  };
}

function randomAlphaNumeric(length: number): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function generatePaymentId(now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  return `PAY-${stamp}-${randomAlphaNumeric(8)}`;
}

export function generateMerchantInvoice(orderNumber: string): string {
  const cleanOrder = orderNumber.replace(/[^A-Z0-9-]/gi, '').toUpperCase().slice(0, 24);
  return `INV-${cleanOrder}-${randomAlphaNumeric(6)}`;
}

const SENSITIVE_GATEWAY_KEYS = new Set([
  'pin',
  'otp',
  'password',
  'app_secret',
  'store_passwd',
  'private_key',
  'id_token',
  'refresh_token',
  'authorization',
  'card_cvv',
  'cvv',
]);

export function sanitizeGatewayResponse(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (SENSITIVE_GATEWAY_KEYS.has(key.toLowerCase())) continue;
    if (val === undefined) continue;
    if (typeof val === 'string') {
      clean[key] = val.slice(0, 400);
    } else if (typeof val === 'number' || typeof val === 'boolean' || val === null) {
      clean[key] = val;
    } else if (typeof val === 'object' && !Array.isArray(val)) {
      clean[key] = sanitizeGatewayResponse(val);
    }
  }
  return clean;
}

export interface CreatePaymentSessionInput {
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  userId?: string;
  method: PaymentMethod;
  requestedAmount: number;
  currency?: 'BDT';
  mode: 'sandbox' | 'production' | 'cod';
  gatewayReference?: string;
  gatewayResponse?: Record<string, unknown>;
  ttlMinutes?: number;
  now?: Date;
}

export interface GatewayVerificationPayload {
  paymentId?: string;
  merchantInvoice?: string;
  gatewayName: PaymentGatewayId;
  source: 'callback' | 'ipn' | 'server_verify';
  gatewayStatus: string;
  verifiedByGateway: boolean;
  transactionId?: string;
  gatewayReference?: string;
  verifiedAmount?: number;
  currency?: string;
  rawGatewayResponse?: Record<string, unknown>;
  now?: Date;
}

export interface VerificationOutcome {
  ok: boolean;
  idempotent?: boolean;
  code:
    | 'VERIFIED_PAID'
    | 'ALREADY_PAID_IDEMPOTENT'
    | 'PAYMENT_NOT_FOUND'
    | 'PAYMENT_EXPIRED'
    | 'INVOICE_MISMATCH'
    | 'CURRENCY_MISMATCH'
    | 'AMOUNT_MISMATCH_FLAGGED'
    | 'DUPLICATE_TRANSACTION_REPLAY'
    | 'UNVERIFIED_GATEWAY_RESPONSE'
    | 'PAYMENT_FAILED'
    | 'PAYMENT_CANCELLED'
    | 'PAYMENT_PROCESSING'
    | 'MISSING_TRANSACTION_ID';
  message: string;
  transaction?: PaymentTransaction;
}

const VERIFIED_SUCCESS_STATUSES = new Set([
  'completed',
  'success',
  'valid',
  'validated',
  'paid',
  'succeeded',
]);

const CANCELLED_STATUSES = new Set(['cancel', 'cancelled', 'canceled', 'aborted']);
const PROCESSING_STATUSES = new Set(['processing', 'pending', 'initiated', 'authorized']);

/**
 * Authoritative server-side payment verification store and state machine.
 * Enforces:
 * - No client/URL query trust
 * - Exact amount & currency ('BDT') validation
 * - Merchant invoice matching
 * - Idempotent duplicate webhook/callback handling
 * - Replay protection on verified transactionIds
 * - Mismatch flagging for manual fraud/finance investigation
 */
export class PaymentVerificationStore {
  private byPaymentId = new Map<string, PaymentTransaction>();
  private byMerchantInvoice = new Map<string, string>();
  private byOrderId = new Map<string, string>();
  private byGatewayRef = new Map<string, string>();
  private usedVerifiedTrxIds = new Map<string, string>();

  createSession(input: CreatePaymentSessionInput): PaymentTransaction {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();
    const gatewayName = resolveGatewayForMethod(input.method);
    const paymentId = generatePaymentId(now);
    const merchantInvoice = generateMerchantInvoice(input.orderNumber);
    const ttlMs = (input.ttlMinutes ?? 30) * 60 * 1000;
    const isCod = input.method === 'cod';
    const initialPaymentStatus: PaymentStatus = isCod ? 'unpaid' : 'initiated';
    const initialOrderStatus: OrderStatus = resolveOrderStatusForPayment(initialPaymentStatus, input.method);

    const logEntry: PaymentVerificationLog = {
      timestamp: nowIso,
      source: 'initiate',
      outcome: 'info',
      message: isCod
        ? `Cash on Delivery order initialized (${merchantInvoice}). Payment status: UNPAID / COD PENDING.`
        : `Payment session initiated with ${PAYMENT_GATEWAY_LABELS[gatewayName]} (${input.mode} mode). Awaiting official gateway verification.`,
      reportedAmount: input.requestedAmount,
      reportedCurrency: input.currency ?? 'BDT',
    };

    const tx: PaymentTransaction = {
      paymentId,
      orderId: input.orderId,
      orderNumber: input.orderNumber,
      customerId: input.customerId,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      userId: input.userId,
      gatewayName,
      method: input.method,
      merchantInvoice,
      gatewayReference: input.gatewayReference,
      requestedAmount: Math.round(input.requestedAmount * 100) / 100,
      currency: 'BDT',
      paymentStatus: initialPaymentStatus,
      orderStatus: initialOrderStatus,
      mode: isCod ? 'cod' : input.mode,
      gatewayResponse: input.gatewayResponse ? sanitizeGatewayResponse(input.gatewayResponse) : undefined,
      verificationLogs: [logEntry],
      flaggedForInvestigation: false,
      initiatedAt: nowIso,
      expiresAt: isCod ? undefined : new Date(now.getTime() + ttlMs).toISOString(),
      updatedAt: nowIso,
    };

    this.byPaymentId.set(paymentId, tx);
    this.byMerchantInvoice.set(merchantInvoice, paymentId);
    this.byOrderId.set(input.orderId, paymentId);
    if (input.gatewayReference) {
      this.byGatewayRef.set(input.gatewayReference, paymentId);
    }
    return this.clone(tx);
  }

  attachGatewayReference(
    paymentId: string,
    gatewayReference: string,
    gatewayResponse?: Record<string, unknown>,
    now: Date = new Date()
  ): PaymentTransaction | null {
    const tx = this.byPaymentId.get(paymentId);
    if (!tx) return null;
    tx.gatewayReference = gatewayReference;
    if (gatewayResponse) {
      tx.gatewayResponse = sanitizeGatewayResponse(gatewayResponse);
    }
    tx.updatedAt = now.toISOString();
    this.byGatewayRef.set(gatewayReference, paymentId);
    return this.clone(tx);
  }

  getByPaymentId(paymentId: string): PaymentTransaction | null {
    const tx = this.byPaymentId.get(paymentId);
    return tx ? this.clone(tx) : null;
  }

  getByMerchantInvoice(invoice: string): PaymentTransaction | null {
    const id = this.byMerchantInvoice.get(invoice);
    return id ? this.getByPaymentId(id) : null;
  }

  getByOrderId(orderId: string): PaymentTransaction | null {
    const id = this.byOrderId.get(orderId);
    return id ? this.getByPaymentId(id) : null;
  }

  getByGatewayReference(ref: string): PaymentTransaction | null {
    const id = this.byGatewayRef.get(ref);
    return id ? this.getByPaymentId(id) : null;
  }

  listAll(): PaymentTransaction[] {
    return Array.from(this.byPaymentId.values())
      .map((tx) => this.clone(tx))
      .sort((a, b) => b.initiatedAt.localeCompare(a.initiatedAt));
  }

  /**
   * Explicitly ignores untrusted frontend URL query parameters (?status=success, ?paid=true, ?trxID=FAKE).
   * Returns only the current server-verified record without mutating status.
   */
  inspectClientReturnWithoutTrust(
    paymentId: string,
    untrustedQueryParams: Record<string, string | undefined>,
    now: Date = new Date()
  ): PaymentTransaction | null {
    const tx = this.byPaymentId.get(paymentId);
    if (!tx) return null;

    const nowIso = now.toISOString();
    if (tx.paymentStatus !== 'paid' && tx.expiresAt && new Date(tx.expiresAt).getTime() < now.getTime()) {
      tx.paymentStatus = 'expired';
      tx.orderStatus = 'payment_failed';
      tx.updatedAt = nowIso;
      tx.verificationLogs.push({
        timestamp: nowIso,
        source: 'expiry',
        outcome: 'rejected',
        message: 'Payment session expired before server-side gateway verification succeeded.',
      });
    }

    const suspiciousKeys = Object.entries(untrustedQueryParams)
      .filter(([k, v]) => Boolean(v) && ['status', 'paid', 'success', 'trxid', 'transactionid'].includes(k.toLowerCase()))
      .map(([k, v]) => `${k}=${v}`);

    if (suspiciousKeys.length > 0 && tx.paymentStatus !== 'paid') {
      tx.verificationLogs.push({
        timestamp: nowIso,
        source: 'callback',
        outcome: 'info',
        message: `Ignored untrusted browser query parameters (${suspiciousKeys.join(', ')}); status remains ${tx.paymentStatus.toUpperCase()} until server-verified.`,
      });
      tx.updatedAt = nowIso;
    }

    return this.clone(tx);
  }

  /**
   * Processes a SERVER-VERIFIED response obtained directly from the official payment gateway API.
   */
  verifyGatewayConfirmation(payload: GatewayVerificationPayload): VerificationOutcome {
    const now = payload.now ?? new Date();
    const nowIso = now.toISOString();

    const lookupId =
      (payload.paymentId && this.byPaymentId.has(payload.paymentId) ? payload.paymentId : undefined) ||
      (payload.merchantInvoice ? this.byMerchantInvoice.get(payload.merchantInvoice) : undefined) ||
      (payload.gatewayReference ? this.byGatewayRef.get(payload.gatewayReference) : undefined);

    if (!lookupId) {
      return {
        ok: false,
        code: 'PAYMENT_NOT_FOUND',
        message: 'Payment session was not found on the server.',
      };
    }

    const tx = this.byPaymentId.get(lookupId)!;
    const normalizedStatus = String(payload.gatewayStatus || '').trim().toLowerCase();
    const sanitizedResp = payload.rawGatewayResponse
      ? sanitizeGatewayResponse(payload.rawGatewayResponse)
      : undefined;

    // 1. Invoice check
    if (payload.merchantInvoice && payload.merchantInvoice !== tx.merchantInvoice) {
      tx.verificationLogs.push({
        timestamp: nowIso,
        source: payload.source,
        outcome: 'rejected',
        message: `Merchant invoice mismatch (expected ${tx.merchantInvoice}, got ${payload.merchantInvoice}).`,
        gatewayStatus: payload.gatewayStatus,
      });
      tx.updatedAt = nowIso;
      return {
        ok: false,
        code: 'INVOICE_MISMATCH',
        message: 'Merchant invoice reference did not match the server order record.',
        transaction: this.clone(tx),
      };
    }

    // 2. Idempotency protection (TEST 7: duplicate callbacks/IPNs must never duplicate records or overwrite verified state)
    if (tx.paymentStatus === 'paid') {
      const sameTrx =
        !payload.transactionId || !tx.transactionId || payload.transactionId === tx.transactionId;
      if (sameTrx) {
        tx.verificationLogs.push({
          timestamp: nowIso,
          source: payload.source,
          outcome: 'info',
          message: `Duplicate ${payload.source} received for already-verified transaction ${tx.transactionId}. Handled idempotently.`,
          gatewayStatus: payload.gatewayStatus,
        });
        tx.updatedAt = nowIso;
        return {
          ok: true,
          idempotent: true,
          code: 'ALREADY_PAID_IDEMPOTENT',
          message: 'Payment was already verified and confirmed.',
          transaction: this.clone(tx),
        };
      }
      return {
        ok: false,
        code: 'DUPLICATE_TRANSACTION_REPLAY',
        message: 'Order is already paid with a different verified transaction ID.',
        transaction: this.clone(tx),
      };
    }

    // 3. Session expiry check (skip expiry rejection if an asynchronous IPN confirms a genuine settled payment)
    if (
      payload.source !== 'ipn' &&
      tx.expiresAt &&
      new Date(tx.expiresAt).getTime() < now.getTime() &&
      !VERIFIED_SUCCESS_STATUSES.has(normalizedStatus)
    ) {
      tx.paymentStatus = 'expired';
      tx.orderStatus = 'payment_failed';
      tx.updatedAt = nowIso;
      tx.verificationLogs.push({
        timestamp: nowIso,
        source: 'expiry',
        outcome: 'rejected',
        message: 'Payment session expired prior to completion.',
      });
      return {
        ok: false,
        code: 'PAYMENT_EXPIRED',
        message: 'Payment session has expired. Please initiate a new payment.',
        transaction: this.clone(tx),
      };
    }

    // 4. Handle explicit gateway cancellation
    if (CANCELLED_STATUSES.has(normalizedStatus)) {
      tx.paymentStatus = 'cancelled';
      tx.orderStatus = 'cancelled';
      if (sanitizedResp) tx.gatewayResponse = sanitizedResp;
      tx.updatedAt = nowIso;
      tx.verificationLogs.push({
        timestamp: nowIso,
        source: payload.source,
        outcome: 'rejected',
        message: `Customer cancelled payment on ${PAYMENT_GATEWAY_LABELS[tx.gatewayName]}.`,
        gatewayStatus: payload.gatewayStatus,
      });
      return {
        ok: false,
        code: 'PAYMENT_CANCELLED',
        message: 'Payment was cancelled by the customer.',
        transaction: this.clone(tx),
      };
    }

    // 5. Handle still-processing gateway state
    if (PROCESSING_STATUSES.has(normalizedStatus)) {
      tx.paymentStatus = 'processing';
      tx.orderStatus = 'awaiting_payment';
      if (sanitizedResp) tx.gatewayResponse = sanitizedResp;
      tx.updatedAt = nowIso;
      tx.verificationLogs.push({
        timestamp: nowIso,
        source: payload.source,
        outcome: 'info',
        message: `Gateway reports payment is still ${payload.gatewayStatus}. Order remains AWAITING PAYMENT.`,
        gatewayStatus: payload.gatewayStatus,
      });
      return {
        ok: false,
        code: 'PAYMENT_PROCESSING',
        message: 'Payment is still processing at the gateway and has not settled yet.',
        transaction: this.clone(tx),
      };
    }

    // 6. Reject any attempt that was NOT confirmed by an official server-side gateway verification call (TEST 4 & TEST 5)
    if (!payload.verifiedByGateway) {
      tx.verificationLogs.push({
        timestamp: nowIso,
        source: payload.source,
        outcome: 'rejected',
        message: 'Rejected unverified payment confirmation — server-side gateway verification did not confirm settlement.',
        gatewayStatus: payload.gatewayStatus,
      });
      tx.updatedAt = nowIso;
      return {
        ok: false,
        code: 'UNVERIFIED_GATEWAY_RESPONSE',
        message: 'Payment could not be verified with the official payment gateway.',
        transaction: this.clone(tx),
      };
    }

    // 7. Reject failed gateway statuses (TEST 6)
    if (!VERIFIED_SUCCESS_STATUSES.has(normalizedStatus)) {
      tx.paymentStatus = 'failed';
      tx.orderStatus = 'payment_failed';
      if (sanitizedResp) tx.gatewayResponse = sanitizedResp;
      tx.updatedAt = nowIso;
      tx.verificationLogs.push({
        timestamp: nowIso,
        source: payload.source,
        outcome: 'rejected',
        message: `Gateway reported failed payment status: ${payload.gatewayStatus || 'FAILED'}.`,
        gatewayStatus: payload.gatewayStatus,
      });
      return {
        ok: false,
        code: 'PAYMENT_FAILED',
        message: `Payment failed at ${PAYMENT_GATEWAY_LABELS[tx.gatewayName]}.`,
        transaction: this.clone(tx),
      };
    }

    // 8. Validate verified transaction ID presence & replay protection
    const cleanTrxId = String(payload.transactionId || '').trim();
    if (!cleanTrxId || cleanTrxId.length < 4) {
      tx.paymentStatus = 'failed';
      tx.orderStatus = 'payment_failed';
      tx.updatedAt = nowIso;
      tx.verificationLogs.push({
        timestamp: nowIso,
        source: payload.source,
        outcome: 'rejected',
        message: 'Gateway response did not include a valid transaction ID.',
      });
      return {
        ok: false,
        code: 'MISSING_TRANSACTION_ID',
        message: 'Gateway verification response is missing a valid transaction ID.',
        transaction: this.clone(tx),
      };
    }

    const existingOwnerPaymentId = this.usedVerifiedTrxIds.get(cleanTrxId.toUpperCase());
    if (existingOwnerPaymentId && existingOwnerPaymentId !== tx.paymentId) {
      tx.paymentStatus = 'failed';
      tx.orderStatus = 'payment_failed';
      tx.flaggedForInvestigation = true;
      tx.investigationReason = `Replay attempt: Transaction ID ${cleanTrxId} was already used on payment ${existingOwnerPaymentId}.`;
      tx.updatedAt = nowIso;
      tx.verificationLogs.push({
        timestamp: nowIso,
        source: payload.source,
        outcome: 'flagged',
        message: tx.investigationReason,
        gatewayStatus: payload.gatewayStatus,
      });
      return {
        ok: false,
        code: 'DUPLICATE_TRANSACTION_REPLAY',
        message: 'Duplicate transaction ID detected — payment rejected and flagged for review.',
        transaction: this.clone(tx),
      };
    }

    // 9. Validate Currency === 'BDT'
    const reportedCurrency = String(payload.currency || '').trim().toUpperCase();
    if (reportedCurrency !== 'BDT') {
      tx.paymentStatus = 'failed';
      tx.orderStatus = 'payment_failed';
      tx.flaggedForInvestigation = true;
      tx.investigationReason = `Currency mismatch: expected BDT, gateway verified ${reportedCurrency || 'UNKNOWN'}.`;
      if (sanitizedResp) tx.gatewayResponse = sanitizedResp;
      tx.updatedAt = nowIso;
      tx.verificationLogs.push({
        timestamp: nowIso,
        source: payload.source,
        outcome: 'flagged',
        message: tx.investigationReason,
        gatewayStatus: payload.gatewayStatus,
        reportedCurrency,
      });
      return {
        ok: false,
        code: 'CURRENCY_MISMATCH',
        message: 'Verified currency did not match BDT — payment rejected.',
        transaction: this.clone(tx),
      };
    }

    // 10. Validate Exact Amount Match (TEST 9)
    const verifiedAmt = Number(payload.verifiedAmount);
    if (!Number.isFinite(verifiedAmt) || Math.abs(verifiedAmt - tx.requestedAmount) > 0.01) {
      tx.paymentStatus = 'failed';
      tx.orderStatus = 'payment_failed';
      tx.verifiedAmount = Number.isFinite(verifiedAmt) ? verifiedAmt : 0;
      tx.flaggedForInvestigation = true;
      tx.investigationReason = `Amount mismatch: requested ৳${tx.requestedAmount.toFixed(2)}, gateway verified ৳${Number.isFinite(verifiedAmt) ? verifiedAmt.toFixed(2) : '0.00'}.`;
      if (sanitizedResp) tx.gatewayResponse = sanitizedResp;
      tx.updatedAt = nowIso;
      tx.verificationLogs.push({
        timestamp: nowIso,
        source: payload.source,
        outcome: 'flagged',
        message: tx.investigationReason,
        gatewayStatus: payload.gatewayStatus,
        reportedAmount: verifiedAmt,
        reportedCurrency,
      });
      return {
        ok: false,
        code: 'AMOUNT_MISMATCH_FLAGGED',
        message: 'Verified payment amount does not match order total — flagged for investigation.',
        transaction: this.clone(tx),
      };
    }

    // ALL SERVER-SIDE CHECKS PASSED -> MARK PAID & CONFIRMED
    tx.paymentStatus = 'paid';
    tx.orderStatus = 'confirmed';
    tx.transactionId = cleanTrxId;
    if (payload.gatewayReference) {
      tx.gatewayReference = payload.gatewayReference;
      this.byGatewayRef.set(payload.gatewayReference, tx.paymentId);
    }
    tx.verifiedAmount = verifiedAmt;
    tx.completedAt = tx.completedAt || nowIso;
    tx.verifiedAt = nowIso;
    tx.updatedAt = nowIso;
    tx.flaggedForInvestigation = false;
    tx.investigationReason = undefined;
    if (sanitizedResp) tx.gatewayResponse = sanitizedResp;

    tx.verificationLogs.push({
      timestamp: nowIso,
      source: payload.source,
      outcome: 'verified',
      message: `Server-side verification succeeded via ${PAYMENT_GATEWAY_LABELS[tx.gatewayName]} (${payload.source}). Verified TrxID: ${cleanTrxId}, Amount: ৳${verifiedAmt.toFixed(2)} BDT.`,
      gatewayStatus: payload.gatewayStatus,
      reportedAmount: verifiedAmt,
      reportedCurrency,
    });

    this.usedVerifiedTrxIds.set(cleanTrxId.toUpperCase(), tx.paymentId);

    return {
      ok: true,
      code: 'VERIFIED_PAID',
      message: 'Payment verified directly with the payment gateway. Order confirmed.',
      transaction: this.clone(tx),
    };
  }

  markCancelled(paymentId: string, reason = 'Cancelled by customer', now: Date = new Date()): PaymentTransaction | null {
    const tx = this.byPaymentId.get(paymentId);
    if (!tx) return null;
    if (tx.paymentStatus === 'paid') return this.clone(tx); // Never downgrade a verified paid payment
    const nowIso = now.toISOString();
    tx.paymentStatus = 'cancelled';
    tx.orderStatus = 'cancelled';
    tx.updatedAt = nowIso;
    tx.verificationLogs.push({
      timestamp: nowIso,
      source: 'cancel',
      outcome: 'rejected',
      message: reason,
    });
    return this.clone(tx);
  }

  manualReconcile(params: {
    paymentId: string;
    nextStatus: 'paid' | 'refunded' | 'failed';
    actor: string;
    reason: string;
    settlementRef: string;
    now?: Date;
  }): { ok: boolean; error?: string; transaction?: PaymentTransaction } {
    const tx = this.byPaymentId.get(params.paymentId);
    if (!tx) return { ok: false, error: 'Payment transaction not found.' };
    if (params.reason.trim().length < 8) {
      return { ok: false, error: 'Provide a clear reconciliation audit reason (at least 8 characters).' };
    }
    if (params.settlementRef.trim().length < 3) {
      return { ok: false, error: 'Provide a bank, MFS statement, or courier settlement reference.' };
    }
    const nowIso = (params.now ?? new Date()).toISOString();
    tx.paymentStatus = params.nextStatus;
    tx.orderStatus = resolveOrderStatusForPayment(params.nextStatus, tx.method);
    tx.reconciledManually = true;
    tx.reconciledBy = params.actor;
    tx.reconciliationReason = params.reason.trim();
    tx.settlementRef = params.settlementRef.trim();
    if (params.nextStatus === 'paid') {
      tx.verifiedAmount = tx.requestedAmount;
      tx.verifiedAt = nowIso;
      tx.completedAt = tx.completedAt || nowIso;
      if (!tx.transactionId) {
        tx.transactionId = params.settlementRef.trim();
      }
    }
    tx.updatedAt = nowIso;
    tx.verificationLogs.push({
      timestamp: nowIso,
      source: 'manual_reconcile',
      outcome: params.nextStatus === 'paid' ? 'verified' : 'info',
      message: `Manual reconciliation to ${params.nextStatus.toUpperCase()} by ${params.actor}. Ref: ${params.settlementRef.trim()} · Reason: ${params.reason.trim()}`,
      reportedAmount: tx.requestedAmount,
      reportedCurrency: tx.currency,
    });
    return { ok: true, transaction: this.clone(tx) };
  }

  private clone(tx: PaymentTransaction): PaymentTransaction {
    return {
      ...tx,
      gatewayResponse: tx.gatewayResponse ? { ...tx.gatewayResponse } : undefined,
      verificationLogs: tx.verificationLogs.map((l) => ({ ...l })),
    };
  }
}

export interface PaymentDashboardMetrics {
  totalSuccessfulCount: number;
  totalSuccessfulAmount: number;
  totalPendingCount: number;
  totalPendingAmount: number;
  totalFailedCount: number;
  totalFailedAmount: number;
  totalRefundedCount: number;
  totalRefundedAmount: number;
  todayCollectionAmount: number;
  monthlyCollectionAmount: number;
  flaggedCount: number;
}

export function calculatePaymentMetrics(
  transactions: PaymentTransaction[],
  now: Date = new Date()
): PaymentDashboardMetrics {
  const todayPrefix = now.toISOString().slice(0, 10);
  const monthPrefix = now.toISOString().slice(0, 7);

  let totalSuccessfulCount = 0;
  let totalSuccessfulAmount = 0;
  let totalPendingCount = 0;
  let totalPendingAmount = 0;
  let totalFailedCount = 0;
  let totalFailedAmount = 0;
  let totalRefundedCount = 0;
  let totalRefundedAmount = 0;
  let todayCollectionAmount = 0;
  let monthlyCollectionAmount = 0;
  let flaggedCount = 0;

  for (const tx of transactions) {
    const amt = tx.verifiedAmount ?? tx.requestedAmount;
    if (tx.flaggedForInvestigation) flaggedCount += 1;

    if (tx.paymentStatus === 'paid') {
      totalSuccessfulCount += 1;
      totalSuccessfulAmount += amt;
      const dateStr = (tx.verifiedAt || tx.completedAt || tx.initiatedAt || '').slice(0, 10);
      if (dateStr === todayPrefix) todayCollectionAmount += amt;
      if (dateStr.startsWith(monthPrefix)) monthlyCollectionAmount += amt;
    } else if (
      tx.paymentStatus === 'pending' ||
      tx.paymentStatus === 'initiated' ||
      tx.paymentStatus === 'processing' ||
      tx.paymentStatus === 'unpaid'
    ) {
      totalPendingCount += 1;
      totalPendingAmount += tx.requestedAmount;
    } else if (
      tx.paymentStatus === 'failed' ||
      tx.paymentStatus === 'cancelled' ||
      tx.paymentStatus === 'expired'
    ) {
      totalFailedCount += 1;
      totalFailedAmount += tx.requestedAmount;
    } else if (tx.paymentStatus === 'refunded') {
      totalRefundedCount += 1;
      totalRefundedAmount += tx.requestedAmount;
    }
  }

  return {
    totalSuccessfulCount,
    totalSuccessfulAmount,
    totalPendingCount,
    totalPendingAmount,
    totalFailedCount,
    totalFailedAmount,
    totalRefundedCount,
    totalRefundedAmount,
    todayCollectionAmount,
    monthlyCollectionAmount,
    flaggedCount,
  };
}

function csvCell(val: string | number | boolean | undefined | null): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportPaymentTransactionsToCsv(transactions: PaymentTransaction[]): string {
  const headers = [
    'Payment ID',
    'Order Number',
    'Customer',
    'Gateway',
    'Method',
    'Merchant Invoice',
    'Requested Amount (BDT)',
    'Verified Amount (BDT)',
    'Currency',
    'Transaction ID',
    'Payment Status',
    'Order Status',
    'Mode',
    'Flagged',
    'Initiated At',
    'Verified At',
  ];

  const rows = transactions.map((tx) =>
    [
      tx.paymentId,
      tx.orderNumber,
      tx.customerName,
      PAYMENT_GATEWAY_LABELS[tx.gatewayName] || tx.gatewayName,
      PAYMENT_METHOD_LABELS[tx.method] || tx.method,
      tx.merchantInvoice,
      tx.requestedAmount,
      tx.verifiedAmount ?? '',
      tx.currency,
      tx.transactionId ?? '',
      tx.paymentStatus,
      tx.orderStatus,
      tx.mode,
      tx.flaggedForInvestigation ? 'YES' : 'NO',
      tx.initiatedAt,
      tx.verifiedAt ?? '',
    ]
      .map(csvCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}
