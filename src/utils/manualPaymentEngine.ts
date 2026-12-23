import type {
  AdvancePaymentStatus,
  DeliveryMethod,
  ManualAccountType,
  ManualPaymentMethodConfig,
  ManualPaymentMethodId,
  ManualPaymentSettings,
  Order,
  OrderStatus,
  PaymentMethod,
  PaymentPurpose,
  PaymentStatus,
  PaymentSubmission,
  PaymentVerificationRecord,
} from '../types/orliva.ts';
import { isValidBdPhone, normalizeBdPhone } from './commerce.ts';

export const DUPLICATE_TRX_ERROR_MESSAGE =
  'This transaction ID has already been submitted or used. Please contact ORLIVA support.';

export const PAYMENT_SUBMITTED_CUSTOMER_MESSAGE =
  'Your payment information has been submitted successfully. ORLIVA will verify your transaction and confirm your order shortly.';

export const VERIFY_CONFIRMATION_PROMPT =
  'Have you confirmed that the actual payment has been received in your bKash/Nagad account?';

export function createDefaultManualPaymentSettings(): ManualPaymentSettings {
  const nowIso = new Date().toISOString();
  return {
    bkash: {
      id: 'bkash',
      enabled: true,
      receivingNumber: '',
      accountType: 'personal',
      instruction:
        'Open your bKash app, send the exact payable amount to the configured ORLIVA bKash number (using Send Money only where permitted by bKash terms), include your Order Reference ID in the reference field, then submit your Sender Number and TrxID below for manual verification.',
      updatedAt: nowIso,
    },
    nagad: {
      id: 'nagad',
      enabled: true,
      receivingNumber: '',
      accountType: 'personal',
      instruction:
        'Open your Nagad app, transfer the exact payable amount to the configured ORLIVA Nagad number (using personal transfer only where permitted by Nagad terms), enter your Order Reference ID as reference, then submit your Sender Number and TrxID below for manual verification.',
      updatedAt: nowIso,
    },
    codEnabled: true,
    updatedAt: nowIso,
  };
}

export function normalizeTrxId(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

export function isValidTrxIdFormat(raw: string): boolean {
  const clean = normalizeTrxId(raw);
  // Bangladesh bKash/Nagad TrxIDs are typically 8-20 alphanumeric characters; allow 6-32 alphanumeric/hyphen
  return /^[A-Z0-9][A-Z0-9\-]{5,31}$/.test(clean);
}

export function formatAccountTypeLabel(accountType: ManualAccountType): string {
  switch (accountType) {
    case 'personal':
      return 'Personal Account';
    case 'personal_retail':
      return 'Personal Retail Account';
    case 'merchant':
      return 'Merchant Account';
    default:
      return accountType;
  }
}

export function getCustomerTransferTypeHint(
  method: ManualPaymentMethodId,
  accountType: ManualAccountType
): { actionLabel: string; complianceNotice?: string } {
  if (method === 'bkash') {
    if (accountType === 'merchant') {
      return { actionLabel: 'Make Payment (Merchant)' };
    }
    if (accountType === 'personal_retail') {
      return {
        actionLabel: 'Payment / Personal Retail Account',
        complianceNotice:
          'Personal Retail Account configured. Use only the transfer option permitted by bKash.',
      };
    }
    return {
      actionLabel: 'Send Money (Personal Account — where permitted)',
      complianceNotice:
        'Personal Account configured. Use Send Money only where permitted by bKash terms. Never share your PIN or OTP.',
    };
  }

  // Nagad
  if (accountType === 'merchant') {
    return { actionLabel: 'Merchant Pay' };
  }
  return {
    actionLabel: 'Send Money / Transfer (Personal Account — where permitted)',
    complianceNotice:
      'Personal Account configured. Use personal transfer only where permitted by Nagad terms. Never share your PIN or OTP.',
  };
}

export interface OrderPaymentContext {
  paymentMethod?: PaymentMethod;
  paymentPurpose?: PaymentPurpose;
  advancePaymentRequired?: boolean;
  requiredAdvanceAmount?: number;
  deliveryMethod?: Order['deliveryMethod'];
  deliveryCharge?: number;
  totalAmount?: number;
}

export interface ResolvedSubmissionPaymentMeta {
  paymentPurpose: PaymentPurpose;
  isAdvance: boolean;
  isAdvanceDeliveryCharge: boolean;
  fullOrderAmount: number;
  orderAmount: number;
  requiredAmount: number;
  requiredAdvanceAmount: number;
  submittedAmount: number;
  remainingCODAmount: number;
  amountMatches: boolean;
}

export function roundBdt(amount: number): number {
  return Math.round(Number(amount || 0) * 100) / 100;
}

export function resolveSubmissionPaymentMeta(
  sub: Pick<
    PaymentSubmission,
    'paymentPurpose' | 'requiredAmount' | 'requiredAdvanceAmount' | 'remainingCODAmount' | 'submittedAmount' | 'orderAmount'
  >,
  orderContext?: OrderPaymentContext | null
): ResolvedSubmissionPaymentMeta {
  const fullOrderAmount = roundBdt(
    Number.isFinite(sub.orderAmount) && sub.orderAmount > 0
      ? sub.orderAmount
      : Number(orderContext?.totalAmount || 0)
  );
  const submittedAmount = roundBdt(sub.submittedAmount);

  const isExplicitAdvance = sub.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE';
  const isExplicitFull = sub.paymentPurpose === 'FULL_ORDER_PAYMENT';

  // Backward compatibility for legacy submissions created before paymentPurpose was stored:
  // cross-reference the authoritative order record when available.
  const isLegacyOrderAdvance =
    !isExplicitAdvance &&
    !isExplicitFull &&
    Boolean(orderContext) &&
    (orderContext?.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
      orderContext?.advancePaymentRequired === true ||
      (orderContext?.paymentMethod === 'cod' && Number(orderContext?.deliveryCharge || 0) > 0));

  const isAdvance = isExplicitAdvance || isLegacyOrderAdvance;
  const paymentPurpose: PaymentPurpose = isAdvance ? 'ADVANCE_DELIVERY_CHARGE' : 'FULL_ORDER_PAYMENT';

  const requiredAdvanceAmount = isAdvance
    ? roundBdt(
        typeof sub.requiredAdvanceAmount === 'number' && sub.requiredAdvanceAmount > 0
          ? sub.requiredAdvanceAmount
          : typeof sub.requiredAmount === 'number' && sub.requiredAmount > 0
            ? sub.requiredAmount
            : typeof orderContext?.requiredAdvanceAmount === 'number' && orderContext.requiredAdvanceAmount > 0
              ? orderContext.requiredAdvanceAmount
              : Number(orderContext?.deliveryCharge || 0)
      )
    : 0;

  const requiredAmount = isAdvance
    ? requiredAdvanceAmount
    : roundBdt(typeof sub.requiredAmount === 'number' && sub.requiredAmount > 0 ? sub.requiredAmount : fullOrderAmount);

  const remainingCODAmount = isAdvance
    ? Math.max(0, roundBdt(fullOrderAmount - requiredAmount))
    : 0;

  const amountMatches =
    Number.isFinite(requiredAmount) &&
    requiredAmount > 0 &&
    Number.isFinite(submittedAmount) &&
    Math.abs(submittedAmount - requiredAmount) <= 0.01;

  return {
    paymentPurpose,
    isAdvance,
    isAdvanceDeliveryCharge: isAdvance,
    fullOrderAmount,
    orderAmount: fullOrderAmount,
    requiredAmount,
    requiredAdvanceAmount,
    submittedAmount,
    remainingCODAmount,
    amountMatches,
  };
}

export function getOrderRemainingCodAmount(
  order: Pick<
    Order,
    | 'paymentStatus'
    | 'paymentMethod'
    | 'totalAmount'
    | 'remainingCODAmount'
    | 'advancePaidAmount'
    | 'advancePaymentStatus'
    | 'advancePaymentRequired'
    | 'requiredAdvanceAmount'
    | 'deliveryCharge'
    | 'paymentPurpose'
  >
): number {
  if (order.paymentStatus === 'paid') {
    return 0;
  }
  if (typeof order.remainingCODAmount === 'number' && Number.isFinite(order.remainingCODAmount)) {
    return Math.max(0, roundBdt(order.remainingCODAmount));
  }
  if (order.paymentStatus === 'partially_paid' || order.advancePaymentStatus === 'paid') {
    const paidAdv =
      typeof order.advancePaidAmount === 'number' && order.advancePaidAmount > 0
        ? order.advancePaidAmount
        : typeof order.requiredAdvanceAmount === 'number' && order.requiredAdvanceAmount > 0
          ? order.requiredAdvanceAmount
          : order.deliveryCharge;
    return Math.max(0, roundBdt(order.totalAmount - paidAdv));
  }
  return Math.max(0, roundBdt(order.totalAmount));
}

export interface CustomerTrackingStage {
  label:
    | 'Awaiting Payment'
    | 'Payment Submitted'
    | 'Under Verification'
    | 'Advance Paid'
    | 'Payment Verified'
    | 'Payment Rejected'
    | 'Order Processing'
    | 'Shipped'
    | 'Delivered'
    | 'Cancelled'
    | 'Returned';
  tone: 'amber' | 'blue' | 'emerald' | 'red' | 'neutral';
  description: string;
}

export function resolveCustomerTrackingStatus(
  order: Pick<
    Order,
    | 'status'
    | 'paymentStatus'
    | 'paymentMethod'
    | 'paymentSubmissionId'
    | 'paymentPurpose'
    | 'advancePaymentRequired'
    | 'advancePaymentStatus'
    | 'advancePaidAmount'
    | 'requiredAdvanceAmount'
    | 'remainingCODAmount'
  > &
    Partial<Pick<Order, 'deliveryCharge' | 'totalAmount'>>,
  submission?: Pick<PaymentSubmission, 'paymentStatus' | 'rejectionReason' | 'paymentPurpose' | 'submittedAmount' | 'remainingCODAmount'> | null
): CustomerTrackingStage {
  const isAdvanceOrder =
    order.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
    Boolean(order.advancePaymentRequired) ||
    order.paymentStatus === 'partially_paid' ||
    submission?.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE';

  const remainingCod = getOrderRemainingCodAmount({
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod,
    totalAmount: order.totalAmount ?? 0,
    remainingCODAmount: order.remainingCODAmount ?? submission?.remainingCODAmount,
    advancePaidAmount: order.advancePaidAmount ?? submission?.submittedAmount,
    advancePaymentStatus: order.advancePaymentStatus,
    advancePaymentRequired: order.advancePaymentRequired,
    requiredAdvanceAmount: order.requiredAdvanceAmount,
    deliveryCharge: order.deliveryCharge ?? 0,
    paymentPurpose: order.paymentPurpose,
  });

  if (order.status === 'delivered') {
    return {
      label: 'Delivered',
      tone: 'emerald',
      description: 'Your parcel has been delivered.',
    };
  }
  if (order.status === 'shipped') {
    return {
      label: 'Shipped',
      tone: 'blue',
      description: isAdvanceOrder && remainingCod > 0
        ? `Your parcel is on the way via our courier partner. Remaining COD payable on delivery: ৳${remainingCod.toLocaleString('en-US')}.`
        : 'Your parcel is on the way via our courier partner.',
    };
  }
  if (order.status === 'processing' || order.status === 'ready_to_ship') {
    return {
      label: 'Order Processing',
      tone: 'blue',
      description: isAdvanceOrder && remainingCod > 0
        ? `Advance Delivery Payment: PAID. ORLIVA is preparing your parcel (Remaining COD: ৳${remainingCod.toLocaleString('en-US')}).`
        : 'ORLIVA is preparing and sealing your formulations for dispatch.',
    };
  }
  if (
    order.paymentStatus === 'rejected' ||
    order.advancePaymentStatus === 'rejected' ||
    order.status === 'payment_failed' ||
    submission?.paymentStatus === 'rejected'
  ) {
    return {
      label: 'Payment Rejected',
      tone: 'red',
      description:
        submission?.rejectionReason ||
        'Your submitted transaction could not be matched in our account history. Order remains unpaid.',
    };
  }
  if (order.status === 'cancelled') {
    return {
      label: 'Cancelled',
      tone: 'red',
      description: 'This order has been cancelled.',
    };
  }
  if (order.status === 'returned') {
    return {
      label: 'Returned',
      tone: 'neutral',
      description: 'This order was returned to ORLIVA.',
    };
  }
  if (order.paymentStatus === 'pending_verification' || order.status === 'awaiting_payment_verification') {
    return {
      label: 'Under Verification',
      tone: 'amber',
      description: isAdvanceOrder
        ? 'Advance Delivery Payment Submitted — ORLIVA is manually checking your TrxID against our account statement.'
        : 'Payment Submitted — ORLIVA is manually checking your TrxID against our account statement.',
    };
  }
  if (
    (order.paymentStatus === 'partially_paid' || (isAdvanceOrder && order.advancePaymentStatus === 'paid')) &&
    order.status === 'confirmed'
  ) {
    return {
      label: 'Advance Paid',
      tone: 'emerald',
      description: `Advance Delivery Payment: PAID. Order confirmed for fulfillment — Remaining COD payable on delivery: ৳${remainingCod.toLocaleString('en-US')}.`,
    };
  }
  if (order.paymentStatus === 'paid' && order.status === 'confirmed') {
    return {
      label: 'Payment Verified',
      tone: 'emerald',
      description: 'Actual payment receipt confirmed by ORLIVA. Your order is confirmed for fulfillment.',
    };
  }
  if (order.status === 'awaiting_payment' || order.paymentStatus === 'initiated') {
    return {
      label: 'Awaiting Payment',
      tone: 'amber',
      description: 'Awaiting your mobile payment submission and manual verification.',
    };
  }
  if (order.paymentMethod === 'cod' && order.status === 'confirmed') {
    return {
      label: 'Order Processing',
      tone: 'blue',
      description: 'Cash on Delivery confirmed (UNPAID / COD PENDING until delivery collection).',
    };
  }
  return {
    label: 'Awaiting Payment',
    tone: 'amber',
    description: 'Order recorded and awaiting confirmation.',
  };
}

export function getCustomerTrackingSteps(
  order: Pick<
    Order,
    | 'status'
    | 'paymentStatus'
    | 'paymentMethod'
    | 'paymentSubmissionId'
    | 'paymentPurpose'
    | 'advancePaymentRequired'
    | 'advancePaymentStatus'
  >,
  submission?: Pick<PaymentSubmission, 'paymentStatus' | 'paymentPurpose'> | null
): Array<{
  label: string;
  state: 'done' | 'current' | 'rejected' | 'upcoming';
}> {
  const isAdvanceOrder =
    order.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
    Boolean(order.advancePaymentRequired) ||
    order.paymentStatus === 'partially_paid' ||
    submission?.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE';
  const hasManualPaymentFlow =
    order.paymentMethod === 'bkash' ||
    order.paymentMethod === 'nagad' ||
    isAdvanceOrder ||
    Boolean(order.paymentSubmissionId) ||
    Boolean(submission);

  const isRejected =
    order.paymentStatus === 'rejected' ||
    order.advancePaymentStatus === 'rejected' ||
    order.status === 'payment_failed' ||
    submission?.paymentStatus === 'rejected';
  const isVerified =
    order.paymentStatus === 'paid' ||
    order.paymentStatus === 'partially_paid' ||
    order.advancePaymentStatus === 'paid';
  const isSubmitted =
    Boolean(submission) ||
    order.paymentStatus === 'pending_verification' ||
    order.status === 'awaiting_payment_verification' ||
    isVerified ||
    isRejected;

  const isProcessing = ['processing', 'ready_to_ship', 'shipped', 'delivered'].includes(order.status);
  const isShipped = ['shipped', 'delivered'].includes(order.status);
  const isDelivered = order.status === 'delivered';

  if (!hasManualPaymentFlow) {
    return [
      { label: 'Order Confirmed (COD)', state: 'done' },
      { label: 'Order Processing', state: isShipped || isDelivered ? 'done' : isProcessing ? 'current' : 'current' },
      { label: 'Shipped', state: isDelivered ? 'done' : isShipped ? 'current' : 'upcoming' },
      { label: 'Delivered', state: isDelivered ? 'done' : 'upcoming' },
    ];
  }

  return [
    { label: isAdvanceOrder ? 'Advance Requested' : 'Awaiting Payment', state: isSubmitted ? 'done' : 'current' },
    { label: isAdvanceOrder ? 'Advance Submitted' : 'Payment Submitted', state: isSubmitted ? 'done' : 'upcoming' },
    {
      label: isRejected
        ? 'Payment Rejected'
        : isVerified
          ? isAdvanceOrder
            ? 'Advance Paid'
            : 'Payment Verified'
          : 'Under Verification',
      state: isRejected ? 'rejected' : isVerified ? 'done' : isSubmitted ? 'current' : 'upcoming',
    },
    {
      label: 'Order Processing',
      state: isShipped || isDelivered ? 'done' : isProcessing ? 'current' : 'upcoming',
    },
    { label: 'Shipped', state: isDelivered ? 'done' : isShipped ? 'current' : 'upcoming' },
    { label: 'Delivered', state: isDelivered ? 'done' : 'upcoming' },
  ];
}

export function canReleaseOrderForCourier(
  order: Pick<
    Order,
    'status' | 'paymentStatus' | 'paymentMethod' | 'advancePaymentRequired' | 'advancePaymentStatus' | 'paymentPurpose'
  >
): {
  allowed: boolean;
  reason?: string;
} {
  if (order.status === 'cancelled' || order.status === 'returned') {
    return { allowed: false, reason: `Order is ${order.status}.` };
  }
  if (
    order.status === 'awaiting_payment' ||
    order.status === 'awaiting_payment_verification' ||
    order.status === 'payment_failed'
  ) {
    return {
      allowed: false,
      reason: `Cannot release for shipment while order status is ${order.status.replace(/_/g, ' ').toUpperCase()}.`,
    };
  }
  if (order.paymentMethod === 'cod') {
    const requiresAdvance =
      Boolean(order.advancePaymentRequired) ||
      order.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
      order.paymentStatus === 'pending_verification' ||
      order.paymentStatus === 'rejected';
    if (requiresAdvance) {
      const advanceVerified =
        order.paymentStatus === 'partially_paid' ||
        order.paymentStatus === 'paid' ||
        order.advancePaymentStatus === 'paid';
      if (!advanceVerified) {
        return {
          allowed: false,
          reason: `Cannot release COD shipment: advance delivery payment status is ${order.paymentStatus.toUpperCase()} (manual verification required before dispatch).`,
        };
      }
    }
    return { allowed: true };
  }
  if (order.paymentStatus !== 'paid') {
    return {
      allowed: false,
      reason: `Cannot release for shipment: payment status is ${order.paymentStatus.toUpperCase()} (manual verification required before dispatch).`,
    };
  }
  return { allowed: true };
}

export interface SubmitManualPaymentInput {
  orderId: string;
  orderNumber: string;
  customerId: string;
  userId?: string;
  customerName: string;
  customerPhone?: string;
  paymentMethod: ManualPaymentMethodId;
  paymentPurpose?: PaymentPurpose;
  deliveryMethod?: DeliveryMethod;
  senderNumber: string;
  receivingNumber: string;
  transactionId: string;
  submittedAmount: number;
  orderAmount: number;
  isAdvancePayment?: boolean;
  advancePayableAmount?: number;
  requiredAdvanceAmount?: number;
  screenshotUrl?: string;
  now?: Date;
}

export interface ManualSubmissionResult {
  ok: boolean;
  code:
    | 'SUBMITTED_PENDING_VERIFICATION'
    | 'METHOD_DISABLED'
    | 'RECEIVING_NUMBER_NOT_CONFIGURED'
    | 'RECEIVING_NUMBER_MISMATCH'
    | 'INVALID_SENDER_NUMBER'
    | 'INVALID_TRX_ID'
    | 'AMOUNT_MISMATCH'
    | 'DUPLICATE_TRX_ID'
    | 'DUPLICATE_ORDER_SUBMISSION'
    | 'INVALID_INPUT';
  message: string;
  submission?: PaymentSubmission;
}

export interface VerifyManualPaymentInput {
  paymentSubmissionId: string;
  adminId: string;
  adminEmail?: string;
  adminRole: string;
  adminConfirmedActualReceipt: boolean;
  note?: string;
  orderContext?: OrderPaymentContext;
  now?: Date;
}

export interface VerifyManualPaymentResult {
  ok: boolean;
  alreadyVerified?: boolean;
  code:
    | 'VERIFIED_PAID'
    | 'VERIFIED_ADVANCE_PARTIALLY_PAID'
    | 'ALREADY_VERIFIED_IDEMPOTENT'
    | 'UNAUTHORIZED_ADMIN'
    | 'CONFIRMATION_REQUIRED'
    | 'SUBMISSION_NOT_FOUND'
    | 'ALREADY_REJECTED'
    | 'DUPLICATE_TRX_ALREADY_USED'
    | 'AMOUNT_MISMATCH'
    | 'RECEIVING_NUMBER_MISMATCH'
    | 'METHOD_MISMATCH';
  message: string;
  shouldFinalizeInventory: boolean;
  shouldRecordPayment: boolean;
  paymentPurpose?: PaymentPurpose;
  orderPaymentStatus?: PaymentStatus;
  advancePaymentStatus?: AdvancePaymentStatus;
  advancePaidAmount?: number;
  remainingCODAmount?: number;
  submission?: PaymentSubmission;
  verificationRecord?: PaymentVerificationRecord;
}

export interface RejectManualPaymentInput {
  paymentSubmissionId: string;
  adminId: string;
  adminEmail?: string;
  adminRole: string;
  rejectionReason: string;
  now?: Date;
}

export interface RejectManualPaymentResult {
  ok: boolean;
  code:
    | 'REJECTED'
    | 'UNAUTHORIZED_ADMIN'
    | 'REASON_REQUIRED'
    | 'SUBMISSION_NOT_FOUND'
    | 'CANNOT_REJECT_PAID'
    | 'ALREADY_REJECTED';
  message: string;
  shouldReleaseReservedStock: boolean;
  submission?: PaymentSubmission;
  verificationRecord?: PaymentVerificationRecord;
}

const AUTHORIZED_VERIFIER_ROLES = new Set(['super_admin', 'accountant']);

function randomToken(len: number): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(len);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < len; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < len; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

export function generateSubmissionId(now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  return `PSUB-${stamp}-${randomToken(6)}`;
}

/**
 * Authoritative Manual Mobile Payment Store & Verification Engine.
 * Enforces:
 * - Zero auto-approval or fake confirmation
 * - Editable receiving account numbers (never hardcoded)
 * - Exact amount matching against order total
 * - Strict global duplicate TrxID protection across pending & verified submissions
 * - Explicit admin confirmation of actual receipt before marking PAID
 * - Idempotent double-click Verify protection (never double-deducts stock or double-records payment)
 * - Role-based admin verification enforcement
 */
export class ManualPaymentStore {
  private settings: ManualPaymentSettings;
  private submissionsById = new Map<string, PaymentSubmission>();
  private submissionIdsByOrder = new Map<string, string[]>();
  private usedTrxRegistry = new Map<string, string>(); // normalizedTrxId -> paymentSubmissionId
  private verifiedTrxRegistry = new Map<string, string>(); // normalizedTrxId -> paymentSubmissionId
  private verifications: PaymentVerificationRecord[] = [];

  constructor(initialSettings?: ManualPaymentSettings) {
    this.settings = initialSettings
      ? this.cloneSettings(initialSettings)
      : createDefaultManualPaymentSettings();
  }

  getSettings(): ManualPaymentSettings {
    return this.cloneSettings(this.settings);
  }

  updateMethodSettings(params: {
    method: ManualPaymentMethodId;
    enabled: boolean;
    receivingNumber: string;
    accountType: ManualAccountType;
    instruction: string;
    updatedBy?: string;
    now?: Date;
  }): { ok: boolean; error?: string; settings?: ManualPaymentSettings } {
    const cleanNumber = params.receivingNumber.trim() ? normalizeBdPhone(params.receivingNumber) : '';
    if (cleanNumber && !isValidBdPhone(cleanNumber)) {
      return {
        ok: false,
        error: 'Receiving account number must be a valid 11-digit Bangladesh mobile number (e.g., 017XXXXXXXX).',
      };
    }

    if (params.method === 'nagad' && params.accountType === 'personal_retail') {
      return { ok: false, error: 'Nagad supports Personal or Merchant account types.' };
    }

    const nowIso = (params.now ?? new Date()).toISOString();
    const updated: ManualPaymentMethodConfig = {
      id: params.method,
      enabled: Boolean(params.enabled),
      receivingNumber: cleanNumber,
      accountType: params.accountType,
      instruction: params.instruction.trim().slice(0, 800),
      updatedAt: nowIso,
      updatedBy: params.updatedBy,
    };

    this.settings = {
      ...this.settings,
      [params.method]: updated,
      updatedAt: nowIso,
    };
    return { ok: true, settings: this.cloneSettings(this.settings) };
  }

  updateCodEnabled(enabled: boolean, now: Date = new Date()): ManualPaymentSettings {
    this.settings = {
      ...this.settings,
      codEnabled: Boolean(enabled),
      updatedAt: now.toISOString(),
    };
    return this.cloneSettings(this.settings);
  }

  updateCodAdvanceNumber(rawNumber: string, now: Date = new Date()): ManualPaymentSettings {
    const cleanNumber = rawNumber.trim() ? normalizeBdPhone(rawNumber) : '';
    this.settings = {
      ...this.settings,
      codAdvanceNumber: cleanNumber,
      updatedAt: now.toISOString(),
    };
    return this.cloneSettings(this.settings);
  }

  submitPayment(input: SubmitManualPaymentInput): ManualSubmissionResult {
    const now = input.now ?? new Date();
    const nowIso = now.toISOString();

    if (input.paymentMethod !== 'bkash' && input.paymentMethod !== 'nagad') {
      return { ok: false, code: 'INVALID_INPUT', message: 'Invalid manual mobile payment method.' };
    }

    const methodCfg = this.settings[input.paymentMethod];
    if (!methodCfg.enabled) {
      return {
        ok: false,
        code: 'METHOD_DISABLED',
        message: `${input.paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} payment is currently disabled by ORLIVA Admin.`,
      };
    }

    const configuredReceiving = normalizeBdPhone(methodCfg.receivingNumber || '');
    const altCodAdvance = input.paymentMethod === 'bkash' && (this.settings as any).codAdvanceNumber
      ? normalizeBdPhone((this.settings as any).codAdvanceNumber)
      : '';
    const activeReceivingNumber = configuredReceiving || altCodAdvance;

    if (!activeReceivingNumber || !isValidBdPhone(activeReceivingNumber)) {
      return {
        ok: false,
        code: 'RECEIVING_NUMBER_NOT_CONFIGURED',
        message: `ORLIVA ${input.paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} receiving account number has not been configured yet. Please select Cash on Delivery.`,
      };
    }

    const submittedReceiving = normalizeBdPhone(input.receivingNumber || '') || activeReceivingNumber;
    const matchesPrimary = configuredReceiving && submittedReceiving === configuredReceiving;
    const matchesAlt = altCodAdvance && submittedReceiving === altCodAdvance;

    if (!matchesPrimary && !matchesAlt) {
      return {
        ok: false,
        code: 'RECEIVING_NUMBER_MISMATCH',
        message: `Receiving account number (${input.receivingNumber || 'not provided'}) does not match the active ORLIVA ${input.paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} receiving account. Please send payment to ${activeReceivingNumber}.`,
      };
    }

    const senderClean = normalizeBdPhone(input.senderNumber || '');
    if (!isValidBdPhone(senderClean)) {
      return {
        ok: false,
        code: 'INVALID_SENDER_NUMBER',
        message: 'Please enter a valid 11-digit Bangladesh sender mobile number (e.g., 017XXXXXXXX).',
      };
    }

    const normalizedTrx = normalizeTrxId(input.transactionId);
    if (!isValidTrxIdFormat(normalizedTrx)) {
      return {
        ok: false,
        code: 'INVALID_TRX_ID',
        message: 'Please enter a valid Transaction ID (TrxID) — 6 to 32 alphanumeric characters.',
      };
    }

    const paymentPurpose: PaymentPurpose =
      input.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' || input.isAdvancePayment === true
        ? 'ADVANCE_DELIVERY_CHARGE'
        : 'FULL_ORDER_PAYMENT';
    const isAdvance = paymentPurpose === 'ADVANCE_DELIVERY_CHARGE';
    const orderAmt = roundBdt(input.orderAmount);
    const rawRequiredAdvance =
      typeof input.requiredAdvanceAmount === 'number'
        ? input.requiredAdvanceAmount
        : input.advancePayableAmount;
    const expectedPayableAmt = isAdvance
      ? roundBdt(Number(rawRequiredAdvance))
      : orderAmt;
    const submittedAmt = roundBdt(input.submittedAmount);

    if (
      !Number.isFinite(orderAmt) ||
      orderAmt <= 0 ||
      !Number.isFinite(expectedPayableAmt) ||
      expectedPayableAmt <= 0 ||
      (isAdvance && expectedPayableAmt > orderAmt + 0.01) ||
      !Number.isFinite(submittedAmt) ||
      Math.abs(submittedAmt - expectedPayableAmt) > 0.01
    ) {
      return {
        ok: false,
        code: 'AMOUNT_MISMATCH',
        message: isAdvance
          ? `Submitted advance delivery charge (৳${Number.isFinite(submittedAmt) ? submittedAmt : 0}) must exactly match the required delivery charge (৳${Number.isFinite(expectedPayableAmt) ? expectedPayableAmt : 0}).`
          : `Submitted amount (৳${Number.isFinite(submittedAmt) ? submittedAmt : 0}) must exactly match the order total payable amount (৳${Number.isFinite(expectedPayableAmt) ? expectedPayableAmt : 0}).`,
      };
    }

    const remainingCODAmount = isAdvance ? Math.max(0, roundBdt(orderAmt - expectedPayableAmt)) : 0;

    // Strict global duplicate TrxID protection (blocks reusing any previously submitted OR verified TrxID)
    const existingTrxOwner = this.usedTrxRegistry.get(normalizedTrx) || this.verifiedTrxRegistry.get(normalizedTrx);
    if (existingTrxOwner) {
      return {
        ok: false,
        code: 'DUPLICATE_TRX_ID',
        message: DUPLICATE_TRX_ERROR_MESSAGE,
      };
    }

    // Prevent duplicate active submissions for the same order (allow resubmission only if prior submission was rejected)
    const existingForOrder = (this.submissionIdsByOrder.get(input.orderId) || [])
      .map((id) => this.submissionsById.get(id))
      .filter((s): s is PaymentSubmission => Boolean(s));

    if (existingForOrder.some((s) => s.paymentStatus === 'pending_verification' || s.paymentStatus === 'paid')) {
      return {
        ok: false,
        code: 'DUPLICATE_ORDER_SUBMISSION',
        message: 'A payment submission for this order is already pending verification or confirmed.',
      };
    }

    const paymentSubmissionId = generateSubmissionId(now);
    const submission: PaymentSubmission = {
      paymentSubmissionId,
      orderId: input.orderId.trim(),
      orderNumber: input.orderNumber.trim(),
      customerId: input.customerId.trim(),
      userId: input.userId?.trim(),
      customerName: input.customerName.trim().slice(0, 120),
      customerPhone: input.customerPhone ? normalizeBdPhone(input.customerPhone) : undefined,
      paymentMethod: input.paymentMethod,
      paymentPurpose,
      deliveryMethod: input.deliveryMethod,
      senderNumber: senderClean,
      receivingNumber: submittedReceiving,
      transactionId: input.transactionId.trim().toUpperCase(),
      normalizedTransactionId: normalizedTrx,
      submittedAmount: submittedAmt,
      requiredAmount: expectedPayableAmt,
      requiredAdvanceAmount: isAdvance ? expectedPayableAmt : 0,
      remainingCODAmount,
      orderAmount: orderAmt,
      currency: 'BDT',
      screenshotUrl: input.screenshotUrl?.trim() || undefined,
      paymentStatus: 'pending_verification',
      orderStatus: 'awaiting_payment_verification',
      submittedAt: nowIso,
      inventoryFinalized: false,
      updatedAt: nowIso,
    };

    this.submissionsById.set(paymentSubmissionId, submission);
    this.usedTrxRegistry.set(normalizedTrx, paymentSubmissionId);
    const list = this.submissionIdsByOrder.get(submission.orderId) || [];
    list.push(paymentSubmissionId);
    this.submissionIdsByOrder.set(submission.orderId, list);

    return {
      ok: true,
      code: 'SUBMITTED_PENDING_VERIFICATION',
      message: PAYMENT_SUBMITTED_CUSTOMER_MESSAGE,
      submission: this.cloneSubmission(submission),
    };
  }

  verifySubmission(input: VerifyManualPaymentInput): VerifyManualPaymentResult {
    const nowIso = (input.now ?? new Date()).toISOString();

    if (!AUTHORIZED_VERIFIER_ROLES.has(input.adminRole)) {
      return {
        ok: false,
        code: 'UNAUTHORIZED_ADMIN',
        message: 'Only authorized ORLIVA administrators (Super Admin or Accountant) can verify payments.',
        shouldFinalizeInventory: false,
        shouldRecordPayment: false,
      };
    }

    if (!input.adminConfirmedActualReceipt) {
      return {
        ok: false,
        code: 'CONFIRMATION_REQUIRED',
        message: VERIFY_CONFIRMATION_PROMPT,
        shouldFinalizeInventory: false,
        shouldRecordPayment: false,
      };
    }

    const sub = this.submissionsById.get(input.paymentSubmissionId);
    if (!sub) {
      return {
        ok: false,
        code: 'SUBMISSION_NOT_FOUND',
        message: 'Payment submission record was not found.',
        shouldFinalizeInventory: false,
        shouldRecordPayment: false,
      };
    }

    const resolvedMeta = resolveSubmissionPaymentMeta(sub, input.orderContext);

    // TEST 9: Admin accidentally clicks Verify twice -> idempotent, NO duplicate inventory deduction or payment record
    if (sub.paymentStatus === 'paid') {
      return {
        ok: true,
        alreadyVerified: true,
        code: 'ALREADY_VERIFIED_IDEMPOTENT',
        message: 'This payment was already verified and confirmed. No duplicate inventory deduction or payment record was created.',
        shouldFinalizeInventory: false,
        shouldRecordPayment: false,
        paymentPurpose: resolvedMeta.paymentPurpose,
        orderPaymentStatus: resolvedMeta.isAdvance ? 'partially_paid' : 'paid',
        advancePaymentStatus: resolvedMeta.isAdvance ? 'paid' : undefined,
        advancePaidAmount: resolvedMeta.isAdvance ? sub.submittedAmount : 0,
        remainingCODAmount: resolvedMeta.remainingCODAmount,
        submission: this.cloneSubmission(sub),
      };
    }

    if (sub.paymentStatus === 'rejected') {
      return {
        ok: false,
        code: 'ALREADY_REJECTED',
        message: 'This payment submission was already rejected and cannot be verified.',
        shouldFinalizeInventory: false,
        shouldRecordPayment: false,
        submission: this.cloneSubmission(sub),
      };
    }

    // Re-check global TrxID uniqueness before marking PAID
    const verifiedOwner = this.verifiedTrxRegistry.get(sub.normalizedTransactionId);
    if (verifiedOwner && verifiedOwner !== sub.paymentSubmissionId) {
      return {
        ok: false,
        code: 'DUPLICATE_TRX_ALREADY_USED',
        message: DUPLICATE_TRX_ERROR_MESSAGE,
        shouldFinalizeInventory: false,
        shouldRecordPayment: false,
        submission: this.cloneSubmission(sub),
      };
    }

    // Validate exact amount against paymentPurpose (Advance Delivery Charge vs Full Order Amount)
    if (!resolvedMeta.amountMatches) {
      return {
        ok: false,
        code: 'AMOUNT_MISMATCH',
        message: resolvedMeta.isAdvance
          ? `Cannot verify: submitted advance amount (৳${sub.submittedAmount}) does not match required advance delivery charge (৳${resolvedMeta.requiredAmount}).`
          : `Cannot verify: submitted amount (৳${sub.submittedAmount}) does not match order amount (৳${resolvedMeta.requiredAmount}).`,
        shouldFinalizeInventory: false,
        shouldRecordPayment: false,
        submission: this.cloneSubmission(sub),
      };
    }

    // Validate payment method & receiving account
    if (sub.paymentMethod !== 'bkash' && sub.paymentMethod !== 'nagad') {
      return {
        ok: false,
        code: 'METHOD_MISMATCH',
        message: 'Payment method is not a supported manual mobile payment method.',
        shouldFinalizeInventory: false,
        shouldRecordPayment: false,
        submission: this.cloneSubmission(sub),
      };
    }

    const activeReceiving = normalizeBdPhone(this.settings[sub.paymentMethod].receivingNumber || '');
    const altCodAdvance =
      sub.paymentMethod === 'bkash' && this.settings.codAdvanceNumber
        ? normalizeBdPhone(this.settings.codAdvanceNumber)
        : '';
    const allowedReceiving = new Set<string>();
    if (activeReceiving) allowedReceiving.add(activeReceiving);
    if (altCodAdvance) allowedReceiving.add(altCodAdvance);

    if (allowedReceiving.size > 0 && !allowedReceiving.has(normalizeBdPhone(sub.receivingNumber))) {
      const displayExpected = activeReceiving || altCodAdvance;
      return {
        ok: false,
        code: 'RECEIVING_NUMBER_MISMATCH',
        message: `Receiving number (${sub.receivingNumber}) does not match the active ${sub.paymentMethod.toUpperCase()} receiving account (${displayExpected}).`,
        shouldFinalizeInventory: false,
        shouldRecordPayment: false,
        submission: this.cloneSubmission(sub),
      };
    }

    // Persist resolved purpose/amounts cleanly (also upgrades legacy submissions safely on verify)
    sub.paymentPurpose = resolvedMeta.paymentPurpose;
    sub.requiredAmount = resolvedMeta.requiredAmount;
    sub.requiredAdvanceAmount = resolvedMeta.requiredAdvanceAmount;
    sub.remainingCODAmount = resolvedMeta.remainingCODAmount;

    // Mark submission PAID & Order CONFIRMED (Order paymentStatus = PARTIALLY_PAID for advance, PAID for full payment)
    const shouldFinalizeInventory = !sub.inventoryFinalized;
    const orderPaymentStatus: PaymentStatus = resolvedMeta.isAdvance ? 'partially_paid' : 'paid';
    const advancePaymentStatus: AdvancePaymentStatus | undefined = resolvedMeta.isAdvance ? 'paid' : undefined;
    const advancePaidAmount = resolvedMeta.isAdvance ? sub.submittedAmount : 0;

    sub.paymentStatus = 'paid';
    sub.orderStatus = 'confirmed';
    sub.verifiedBy = input.adminId;
    sub.verifiedByEmail = input.adminEmail;
    sub.verifiedAt = nowIso;
    sub.inventoryFinalized = true;
    sub.updatedAt = nowIso;

    this.verifiedTrxRegistry.set(sub.normalizedTransactionId, sub.paymentSubmissionId);

    const verificationRecord: PaymentVerificationRecord = {
      id: `PVER-${nowIso.replace(/[-:.TZ]/g, '').slice(0, 14)}-${randomToken(6)}`,
      paymentSubmissionId: sub.paymentSubmissionId,
      orderId: sub.orderId,
      orderNumber: sub.orderNumber,
      paymentMethod: sub.paymentMethod,
      paymentPurpose: resolvedMeta.paymentPurpose,
      transactionId: sub.transactionId,
      normalizedTransactionId: sub.normalizedTransactionId,
      senderNumber: sub.senderNumber,
      receivingNumber: sub.receivingNumber,
      submittedAmount: sub.submittedAmount,
      requiredAmount: resolvedMeta.requiredAmount,
      remainingCODAmount: resolvedMeta.remainingCODAmount,
      orderAmount: sub.orderAmount,
      decision: 'verified',
      verifiedBy: input.adminId,
      verifiedByEmail: input.adminEmail,
      adminConfirmedActualReceipt: true,
      note:
        input.note?.trim() ||
        (resolvedMeta.isAdvance
          ? `Super Admin confirmed advance delivery payment receipt (৳${sub.submittedAmount}). Remaining COD: ৳${resolvedMeta.remainingCODAmount}.`
          : 'Super Admin confirmed actual payment receipt in account statement.'),
      createdAt: nowIso,
    };
    this.verifications.unshift(verificationRecord);

    return {
      ok: true,
      alreadyVerified: false,
      code: resolvedMeta.isAdvance ? 'VERIFIED_ADVANCE_PARTIALLY_PAID' : 'VERIFIED_PAID',
      message: resolvedMeta.isAdvance
        ? `Advance delivery payment ${sub.transactionId} (৳${sub.submittedAmount}) verified. Order ${sub.orderNumber} is now PARTIALLY_PAID & CONFIRMED (Remaining COD: ৳${resolvedMeta.remainingCODAmount}).`
        : `Payment ${sub.transactionId} verified. Order ${sub.orderNumber} is now PAID and CONFIRMED.`,
      shouldFinalizeInventory,
      shouldRecordPayment: true,
      paymentPurpose: resolvedMeta.paymentPurpose,
      orderPaymentStatus,
      advancePaymentStatus,
      advancePaidAmount,
      remainingCODAmount: resolvedMeta.remainingCODAmount,
      submission: this.cloneSubmission(sub),
      verificationRecord: { ...verificationRecord },
    };
  }

  rejectSubmission(input: RejectManualPaymentInput): RejectManualPaymentResult {
    const nowIso = (input.now ?? new Date()).toISOString();

    if (!AUTHORIZED_VERIFIER_ROLES.has(input.adminRole)) {
      return {
        ok: false,
        code: 'UNAUTHORIZED_ADMIN',
        message: 'Only authorized ORLIVA administrators can reject payment submissions.',
        shouldReleaseReservedStock: false,
      };
    }

    const cleanReason = input.rejectionReason.trim();
    if (cleanReason.length < 4) {
      return {
        ok: false,
        code: 'REASON_REQUIRED',
        message: 'Please provide a clear rejection reason (at least 4 characters).',
        shouldReleaseReservedStock: false,
      };
    }

    const sub = this.submissionsById.get(input.paymentSubmissionId);
    if (!sub) {
      return {
        ok: false,
        code: 'SUBMISSION_NOT_FOUND',
        message: 'Payment submission record was not found.',
        shouldReleaseReservedStock: false,
      };
    }

    if (sub.paymentStatus === 'paid') {
      return {
        ok: false,
        code: 'CANNOT_REJECT_PAID',
        message: 'Cannot reject a payment that has already been verified as PAID.',
        shouldReleaseReservedStock: false,
        submission: this.cloneSubmission(sub),
      };
    }

    if (sub.paymentStatus === 'rejected') {
      return {
        ok: true,
        code: 'ALREADY_REJECTED',
        message: 'Payment submission was already rejected.',
        shouldReleaseReservedStock: false,
        submission: this.cloneSubmission(sub),
      };
    }

    sub.paymentStatus = 'rejected';
    sub.orderStatus = 'payment_failed';
    sub.rejectedBy = input.adminId;
    sub.rejectedAt = nowIso;
    sub.rejectionReason = cleanReason.slice(0, 400);
    sub.updatedAt = nowIso;

    const verificationRecord: PaymentVerificationRecord = {
      id: `PVER-${nowIso.replace(/[-:.TZ]/g, '').slice(0, 14)}-${randomToken(6)}`,
      paymentSubmissionId: sub.paymentSubmissionId,
      orderId: sub.orderId,
      orderNumber: sub.orderNumber,
      paymentMethod: sub.paymentMethod,
      paymentPurpose: sub.paymentPurpose,
      transactionId: sub.transactionId,
      normalizedTransactionId: sub.normalizedTransactionId,
      senderNumber: sub.senderNumber,
      receivingNumber: sub.receivingNumber,
      submittedAmount: sub.submittedAmount,
      requiredAmount: sub.requiredAmount,
      remainingCODAmount: sub.remainingCODAmount,
      orderAmount: sub.orderAmount,
      decision: 'rejected',
      verifiedBy: input.adminId,
      verifiedByEmail: input.adminEmail,
      adminConfirmedActualReceipt: false,
      rejectionReason: sub.rejectionReason,
      createdAt: nowIso,
    };
    this.verifications.unshift(verificationRecord);

    return {
      ok: true,
      code: 'REJECTED',
      message: `Payment submission ${sub.paymentSubmissionId} rejected. Order ${sub.orderNumber} remains UNPAID and reserved stock will be released.`,
      shouldReleaseReservedStock: true,
      submission: this.cloneSubmission(sub),
      verificationRecord: { ...verificationRecord },
    };
  }

  exportLedger(): {
    submissions: PaymentSubmission[];
    verifications: PaymentVerificationRecord[];
  } {
    return {
      submissions: this.listSubmissions(),
      verifications: this.listVerifications(),
    };
  }

  hydrateLedger(data: {
    submissions?: PaymentSubmission[];
    verifications?: PaymentVerificationRecord[];
  }): void {
    if (Array.isArray(data.submissions)) {
      for (const rawSub of data.submissions) {
        if (!rawSub || !rawSub.paymentSubmissionId || !rawSub.orderId) continue;
        const sub = this.cloneSubmission(rawSub);
        if (this.submissionsById.has(sub.paymentSubmissionId)) continue;
        this.submissionsById.set(sub.paymentSubmissionId, sub);
        const list = this.submissionIdsByOrder.get(sub.orderId) || [];
        list.push(sub.paymentSubmissionId);
        this.submissionIdsByOrder.set(sub.orderId, list);
        if (sub.normalizedTransactionId) {
          this.usedTrxRegistry.set(sub.normalizedTransactionId, sub.paymentSubmissionId);
          if (sub.paymentStatus === 'paid') {
            this.verifiedTrxRegistry.set(sub.normalizedTransactionId, sub.paymentSubmissionId);
          }
        }
      }
    }
    if (Array.isArray(data.verifications)) {
      const existingIds = new Set(this.verifications.map((v) => v.id));
      for (const rec of data.verifications) {
        if (!rec || !rec.id || existingIds.has(rec.id)) continue;
        existingIds.add(rec.id);
        this.verifications.push({ ...rec });
      }
      this.verifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
  }

  getSubmissionById(id: string): PaymentSubmission | null {
    const sub = this.submissionsById.get(id);
    return sub ? this.cloneSubmission(sub) : null;
  }

  getLatestSubmissionByOrderId(orderId: string): PaymentSubmission | null {
    const ids = this.submissionIdsByOrder.get(orderId);
    if (!ids || ids.length === 0) return null;
    const latest = this.submissionsById.get(ids[ids.length - 1]);
    return latest ? this.cloneSubmission(latest) : null;
  }

  listSubmissions(): PaymentSubmission[] {
    return Array.from(this.submissionsById.values())
      .map((s) => this.cloneSubmission(s))
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }

  listVerifications(): PaymentVerificationRecord[] {
    return this.verifications.map((v) => ({ ...v }));
  }

  private cloneSubmission(s: PaymentSubmission): PaymentSubmission {
    return { ...s };
  }

  private cloneSettings(s: ManualPaymentSettings): ManualPaymentSettings {
    return {
      bkash: { ...s.bkash },
      nagad: { ...s.nagad },
      codEnabled: s.codEnabled,
      codAdvanceNumber: s.codAdvanceNumber,
      updatedAt: s.updatedAt,
    };
  }
}

export function formatManualPaymentStatusBadge(
  status: PaymentStatus,
  paymentPurpose?: PaymentPurpose
): string {
  switch (status) {
    case 'pending_verification':
      return 'PENDING VERIFICATION';
    case 'paid':
      return paymentPurpose === 'ADVANCE_DELIVERY_CHARGE'
        ? 'ADVANCE PAID (VERIFIED)'
        : 'PAID (VERIFIED)';
    case 'partially_paid':
      return 'PARTIALLY PAID';
    case 'rejected':
      return 'REJECTED';
    default:
      return status.replace(/_/g, ' ').toUpperCase();
  }
}
