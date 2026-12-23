import crypto from 'crypto';
import type { AdminRole, PaymentTransaction } from '../types/orliva.ts';

export const BOOTSTRAP_SUPER_ADMIN_UID = 'v1mlTpTd6wWZdKgYtHUOjq85mFq1';

export type BootstrapLookupOutcome =
  | { kind: 'ok'; role: AdminRole }
  | { kind: 'deactivated' }
  | { kind: 'invalid_doc' }
  | { kind: 'not_found' }
  | { kind: 'forbidden' }
  | { kind: 'unreachable' };

/**
 * Evaluates administrative role resolution strictly by Firebase UID.
 * Never falls back by email, and never overrides an explicit deactivated/invalid/403 Firestore doc.
 */
export function evaluateAdminRoleLookup(
  uid: string,
  outcome: BootstrapLookupOutcome
):
  | { ok: true; role: AdminRole; uidRoleVerified: boolean; uidRoleSource: 'firestore_uid' | 'bootstrap_fallback' }
  | { ok: false; status: number; error: string } {
  if (outcome.kind === 'ok') {
    return {
      ok: true,
      role: outcome.role,
      uidRoleVerified: true,
      uidRoleSource: 'firestore_uid',
    };
  }
  if (outcome.kind === 'deactivated') {
    return {
      ok: false,
      status: 403,
      error: 'This administrator account has been deactivated.',
    };
  }
  if (outcome.kind === 'invalid_doc' || outcome.kind === 'forbidden') {
    return {
      ok: false,
      status: 403,
      error: 'Unauthorized: no active ORLIVA administrator role is assigned to this account UID.',
    };
  }
  if (
    (outcome.kind === 'not_found' || outcome.kind === 'unreachable') &&
    uid === BOOTSTRAP_SUPER_ADMIN_UID
  ) {
    return {
      ok: true,
      role: 'super_admin',
      uidRoleVerified: false,
      uidRoleSource: 'bootstrap_fallback',
    };
  }
  return {
    ok: false,
    status: 403,
    error: 'Unauthorized: no active ORLIVA administrator role is assigned to this account UID.',
  };
}

export function maskCustomerPhone(phone?: string): string | undefined {
  if (!phone) return undefined;
  const trimmed = String(phone).trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= 4) return '****';
  return `${trimmed.slice(0, 3)}****${trimmed.slice(-3)}`;
}

/**
 * Strips customer PII and raw internal gateway/verification logs from public payment status responses.
 */
export function sanitizePublicPaymentTransaction(
  tx: PaymentTransaction,
  isVerifiedStaff: boolean
): Partial<PaymentTransaction> {
  if (isVerifiedStaff) {
    return tx;
  }
  return {
    paymentId: tx.paymentId,
    orderId: tx.orderId,
    orderNumber: tx.orderNumber,
    method: tx.method,
    gatewayName: tx.gatewayName,
    gatewayReference: tx.gatewayReference,
    merchantInvoice: tx.merchantInvoice,
    transactionId: tx.transactionId,
    requestedAmount: tx.requestedAmount,
    verifiedAmount: tx.verifiedAmount,
    currency: tx.currency,
    paymentStatus: tx.paymentStatus,
    orderStatus: tx.orderStatus,
    mode: tx.mode,
    initiatedAt: tx.initiatedAt,
    verifiedAt: tx.verifiedAt,
    updatedAt: tx.updatedAt,
    flaggedForInvestigation: tx.flaggedForInvestigation,
    investigationReason: tx.investigationReason,
  };
}

const DEFAULT_GUEST_CANCEL_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

interface GuestCancelTokenClaims {
  v: 1;
  pid: string;
  oid: string;
  exp: number;
}

/**
 * Issues a short-lived HMAC-SHA256 signed cancellation token scoped strictly to one paymentId + orderId.
 * Returned ONLY at payment initiation time — never exposed on public GET /api/payments/status/:paymentId.
 */
export function issueGuestCancelToken(params: {
  paymentId: string;
  orderId: string;
  secret: string;
  ttlMs?: number;
  nowMs?: number;
}): string {
  const nowMs = params.nowMs ?? Date.now();
  const ttlMs = Math.max(60_000, params.ttlMs ?? DEFAULT_GUEST_CANCEL_TTL_MS);
  const claims: GuestCancelTokenClaims = {
    v: 1,
    pid: params.paymentId,
    oid: params.orderId,
    exp: nowMs + ttlMs,
  };
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', params.secret)
    .update(`orliva:payment-cancel:v1:${payloadB64}`, 'utf8')
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

export function verifyGuestCancelToken(params: {
  token: string;
  expectedPaymentId: string;
  expectedOrderId: string;
  secret: string;
  nowMs?: number;
}): { ok: true } | { ok: false; error: string } {
  const raw = String(params.token || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1] || !params.secret) {
    return { ok: false, error: 'Invalid payment cancellation token.' };
  }
  const [payloadB64, providedSigB64] = parts;
  const expectedSigB64 = crypto
    .createHmac('sha256', params.secret)
    .update(`orliva:payment-cancel:v1:${payloadB64}`, 'utf8')
    .digest('base64url');

  const providedBuf = Buffer.from(providedSigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { ok: false, error: 'Payment cancellation token signature verification failed.' };
  }

  let claims: Partial<GuestCancelTokenClaims>;
  try {
    claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Partial<GuestCancelTokenClaims>;
  } catch {
    return { ok: false, error: 'Malformed payment cancellation token.' };
  }

  if (
    claims.v !== 1 ||
    typeof claims.pid !== 'string' ||
    typeof claims.oid !== 'string' ||
    typeof claims.exp !== 'number' ||
    !Number.isFinite(claims.exp)
  ) {
    return { ok: false, error: 'Invalid payment cancellation token claims.' };
  }
  if (claims.pid !== params.expectedPaymentId || claims.oid !== params.expectedOrderId) {
    return { ok: false, error: 'Payment cancellation token does not match this order or payment session.' };
  }
  const nowMs = params.nowMs ?? Date.now();
  if (claims.exp <= nowMs) {
    return { ok: false, error: 'Payment cancellation token has expired.' };
  }
  return { ok: true };
}

/**
 * Authorizes pending payment session cancellation.
 * Ordinary orderId/orderNumber alone are NEVER accepted as proof of ownership.
 * Callers must present verified staff auth, matching authenticated Firebase owner UID,
 * or a valid unexpired HMAC-signed cancelToken scoped to this exact paymentId + orderId.
 */
export function authorizePaymentCancellation(params: {
  tx: PaymentTransaction;
  isVerifiedStaff: boolean;
  verifiedFirebaseUid?: string;
  cancelToken?: string;
  cancelTokenSecret?: string;
  nowMs?: number;
}): { ok: true } | { ok: false; status: number; error: string } {
  const { tx, isVerifiedStaff, verifiedFirebaseUid, cancelToken, cancelTokenSecret, nowMs } = params;
  if (isVerifiedStaff) {
    return { ok: true };
  }
  if (tx.userId && tx.userId !== 'demo-user') {
    if (verifiedFirebaseUid && verifiedFirebaseUid === tx.userId) {
      return { ok: true };
    }
  }
  if (cancelToken && cancelTokenSecret) {
    const verified = verifyGuestCancelToken({
      token: cancelToken,
      expectedPaymentId: tx.paymentId,
      expectedOrderId: tx.orderId,
      secret: cancelTokenSecret,
      nowMs,
    });
    if (verified.ok) {
      return { ok: true };
    }
    return {
      ok: false,
      status: 403,
      error: verified.error,
    };
  }
  if (tx.userId && tx.userId !== 'demo-user') {
    return {
      ok: false,
      status: verifiedFirebaseUid ? 403 : 401,
      error: 'Signed-in order owner authentication or a valid payment cancellation token is required.',
    };
  }
  return {
    ok: false,
    status: 403,
    error: 'A valid, unexpired payment cancellation token or authorized account is required to cancel this payment session.',
  };
}

const DEFAULT_PROOF_VIEW_TTL_MS = 30 * 60 * 1000; // 30 minutes
const DEFAULT_CHECKOUT_SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes

interface ProofViewTokenClaims {
  v: 1;
  fn: string;
  exp: number;
}

/**
 * Issues a short-lived HMAC-SHA256 token scoped strictly to viewing one private payment proof filename.
 * Returned only to the uploading session or verified staff; NEVER persisted into public Firestore docs.
 */
export function issueProofViewToken(params: {
  filename: string;
  secret: string;
  ttlMs?: number;
  nowMs?: number;
}): string {
  const nowMs = params.nowMs ?? Date.now();
  const ttlMs = Math.max(60_000, params.ttlMs ?? DEFAULT_PROOF_VIEW_TTL_MS);
  const claims: ProofViewTokenClaims = {
    v: 1,
    fn: params.filename,
    exp: nowMs + ttlMs,
  };
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', params.secret)
    .update(`orliva:proof-view:v1:${payloadB64}`, 'utf8')
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

export function verifyProofViewToken(params: {
  token: string;
  expectedFilename: string;
  secret: string;
  nowMs?: number;
}): { ok: true } | { ok: false; error: string } {
  const raw = String(params.token || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1] || !params.secret) {
    return { ok: false, error: 'Invalid payment proof access token.' };
  }
  const [payloadB64, providedSigB64] = parts;
  const expectedSigB64 = crypto
    .createHmac('sha256', params.secret)
    .update(`orliva:proof-view:v1:${payloadB64}`, 'utf8')
    .digest('base64url');

  const providedBuf = Buffer.from(providedSigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { ok: false, error: 'Payment proof access token signature is invalid.' };
  }

  let claims: Partial<ProofViewTokenClaims>;
  try {
    claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Partial<ProofViewTokenClaims>;
  } catch {
    return { ok: false, error: 'Malformed payment proof access token.' };
  }

  if (
    claims.v !== 1 ||
    typeof claims.fn !== 'string' ||
    typeof claims.exp !== 'number' ||
    !Number.isFinite(claims.exp)
  ) {
    return { ok: false, error: 'Invalid payment proof access token claims.' };
  }
  if (claims.fn !== params.expectedFilename) {
    return { ok: false, error: 'Payment proof access token is not valid for this file.' };
  }
  const nowMs = params.nowMs ?? Date.now();
  if (claims.exp <= nowMs) {
    return { ok: false, error: 'Payment proof access token has expired.' };
  }
  return { ok: true };
}

interface CheckoutSessionTokenClaims {
  v: 1;
  oid: string;
  onum: string;
  amt: number;
  uid?: string;
  exp: number;
}

/**
 * Issues a short-lived HMAC-SHA256 checkout session token ONLY after server-side order validation
 * verifies catalog prices, delivery charges, and coupon math. Required by POST /api/payments/initiate
 * so arbitrary callers cannot forge payment sessions or mint guest cancelTokens for arbitrary orders.
 */
export function issueCheckoutSessionToken(params: {
  orderId: string;
  orderNumber: string;
  totalAmount: number;
  userId?: string;
  secret: string;
  ttlMs?: number;
  nowMs?: number;
}): string {
  const nowMs = params.nowMs ?? Date.now();
  const ttlMs = Math.max(60_000, params.ttlMs ?? DEFAULT_CHECKOUT_SESSION_TTL_MS);
  const claims: CheckoutSessionTokenClaims = {
    v: 1,
    oid: params.orderId,
    onum: params.orderNumber,
    amt: Math.round(params.totalAmount),
    ...(params.userId && params.userId !== 'guest' && params.userId !== 'demo-user'
      ? { uid: params.userId }
      : {}),
    exp: nowMs + ttlMs,
  };
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', params.secret)
    .update(`orliva:checkout-session:v1:${payloadB64}`, 'utf8')
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

export function verifyCheckoutSessionToken(params: {
  token: string;
  expectedOrderId: string;
  expectedOrderNumber: string;
  expectedAmount: number;
  verifiedFirebaseUid?: string;
  secret: string;
  nowMs?: number;
}): { ok: true } | { ok: false; error: string } {
  const raw = String(params.token || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1] || !params.secret) {
    return { ok: false, error: 'Valid server-issued checkout session token is required.' };
  }
  const [payloadB64, providedSigB64] = parts;
  const expectedSigB64 = crypto
    .createHmac('sha256', params.secret)
    .update(`orliva:checkout-session:v1:${payloadB64}`, 'utf8')
    .digest('base64url');

  const providedBuf = Buffer.from(providedSigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { ok: false, error: 'Checkout session token signature verification failed.' };
  }

  let claims: Partial<CheckoutSessionTokenClaims>;
  try {
    claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Partial<CheckoutSessionTokenClaims>;
  } catch {
    return { ok: false, error: 'Malformed checkout session token.' };
  }

  if (
    claims.v !== 1 ||
    typeof claims.oid !== 'string' ||
    typeof claims.onum !== 'string' ||
    typeof claims.amt !== 'number' ||
    typeof claims.exp !== 'number' ||
    !Number.isFinite(claims.amt) ||
    !Number.isFinite(claims.exp)
  ) {
    return { ok: false, error: 'Invalid checkout session token claims.' };
  }

  if (claims.oid !== params.expectedOrderId || claims.onum !== params.expectedOrderNumber) {
    return { ok: false, error: 'Checkout session token does not match this order.' };
  }
  if (Math.abs(claims.amt - Math.round(params.expectedAmount)) > 1) {
    return { ok: false, error: 'Requested payment amount does not match the authorized checkout session.' };
  }
  if (claims.uid && params.verifiedFirebaseUid !== claims.uid) {
    return { ok: false, error: 'Authenticated user does not match this checkout session.' };
  }
  const nowMs = params.nowMs ?? Date.now();
  if (claims.exp <= nowMs) {
    return { ok: false, error: 'Checkout session token has expired. Please retry checkout.' };
  }
  return { ok: true };
}

