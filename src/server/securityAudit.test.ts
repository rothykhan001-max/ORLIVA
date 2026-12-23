import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  authorizePaymentCancellation,
  BOOTSTRAP_SUPER_ADMIN_UID,
  evaluateAdminRoleLookup,
  issueGuestCancelToken,
  sanitizePublicPaymentTransaction,
  verifyGuestCancelToken,
} from './securityHelpers.ts';
import { getOrlivaDataDir } from './dataDir.ts';
import { buildProductionDeployZipBuffer, isExcludedFromDeployZip } from './deployZipService.ts';
import type { PaymentTransaction } from '../types/orliva.ts';

function makeTx(overrides: Partial<PaymentTransaction> = {}): PaymentTransaction {
  return {
    paymentId: 'PAY-TEST-001',
    orderId: 'ord-1001',
    orderNumber: 'ORL-20261216-1001',
    customerId: 'cust-1001',
    customerName: 'Nusrat Jahan',
    customerPhone: '01711223344',
    userId: 'firebase-uid-customer-1',
    method: 'bkash',
    gatewayName: 'bkash',
    gatewayReference: 'BKASH-REF-1',
    merchantInvoice: 'INV-ORL-1001',
    requestedAmount: 1850,
    currency: 'BDT',
    paymentStatus: 'initiated',
    orderStatus: 'awaiting_payment',
    mode: 'sandbox',
    initiatedAt: '2026-12-16T00:00:00Z',
    updatedAt: '2026-12-16T00:00:00Z',
    gatewayResponse: { rawSecretKey: 'internal-gateway-trace' },
    verificationLogs: [
      {
        timestamp: '2026-12-16T00:00:00Z',
        source: 'initiate',
        outcome: 'info',
        message: 'Internal verification trace',
      },
    ],
    ...overrides,
  };
}

test('evaluateAdminRoleLookup rejects email-only spoof and deactivated bootstrap UID', () => {
  // Different UID cannot escalate even if email matched in older code
  const unknownUid = evaluateAdminRoleLookup('attacker-uid-999', { kind: 'not_found' });
  assert.equal(unknownUid.ok, false);
  if (!unknownUid.ok) assert.equal(unknownUid.status, 403);

  // Explicit active:false on bootstrap UID must return 403 and NEVER bypass revocation
  const deactivatedBootstrap = evaluateAdminRoleLookup(BOOTSTRAP_SUPER_ADMIN_UID, { kind: 'deactivated' });
  assert.equal(deactivatedBootstrap.ok, false);
  if (!deactivatedBootstrap.ok) assert.equal(deactivatedBootstrap.status, 403);

  // Explicit invalid/forbidden doc must return 403
  const forbiddenBootstrap = evaluateAdminRoleLookup(BOOTSTRAP_SUPER_ADMIN_UID, { kind: 'forbidden' });
  assert.equal(forbiddenBootstrap.ok, false);

  // Missing doc for exact pinned super-admin UID recovers safely
  const missingBootstrap = evaluateAdminRoleLookup(BOOTSTRAP_SUPER_ADMIN_UID, { kind: 'not_found' });
  assert.equal(missingBootstrap.ok, true);
  if (missingBootstrap.ok) {
    assert.equal(missingBootstrap.role, 'super_admin');
    assert.equal(missingBootstrap.uidRoleSource, 'bootstrap_fallback');
  }

  // Active Firestore UID role succeeds cleanly
  const activeStaff = evaluateAdminRoleLookup('uid-accountant-1', { kind: 'ok', role: 'accountant' });
  assert.equal(activeStaff.ok, true);
  if (activeStaff.ok) {
    assert.equal(activeStaff.role, 'accountant');
    assert.equal(activeStaff.uidRoleVerified, true);
  }
});

test('sanitizePublicPaymentTransaction omits PII and raw gateway internals for unauthenticated callers', () => {
  const tx = makeTx();
  const publicView = sanitizePublicPaymentTransaction(tx, false);
  assert.equal(publicView.paymentId, tx.paymentId);
  assert.equal(publicView.orderNumber, tx.orderNumber);
  assert.equal('customerPhone' in publicView, false);
  assert.equal('customerName' in publicView, false);
  assert.equal('userId' in publicView, false);
  assert.equal('gatewayResponse' in publicView, false);
  assert.equal('verificationLogs' in publicView, false);

  const staffView = sanitizePublicPaymentTransaction(tx, true);
  assert.equal(staffView.customerPhone, '01711223344');
  assert.ok(staffView.verificationLogs && staffView.verificationLogs.length === 1);
});

test('authorizePaymentCancellation enforces scoped HMAC tokens for guests and rejects bare orderId/orderNumber', () => {
  const secret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const ownedTx = makeTx({ userId: 'cust-uid-1', orderId: 'ord-1001', orderNumber: 'ORL-1001' });

  // Blind paymentId-only request must be rejected
  const unauthBlind = authorizePaymentCancellation({
    tx: ownedTx,
    isVerifiedStaff: false,
    cancelTokenSecret: secret,
  });
  assert.equal(unauthBlind.ok, false);

  // Wrong UID must be rejected
  const wrongUser = authorizePaymentCancellation({
    tx: ownedTx,
    isVerifiedStaff: false,
    verifiedFirebaseUid: 'cust-uid-attacker',
    cancelTokenSecret: secret,
  });
  assert.equal(wrongUser.ok, false);
  if (!wrongUser.ok) assert.equal(wrongUser.status, 403);

  // Matching owner UID passes
  const ownerOk = authorizePaymentCancellation({
    tx: ownedTx,
    isVerifiedStaff: false,
    verifiedFirebaseUid: 'cust-uid-1',
    cancelTokenSecret: secret,
  });
  assert.equal(ownerOk.ok, true);

  // Guest session without cancelToken MUST be rejected (even though orderId/orderNumber are known publicly via status polling)
  const guestTx = makeTx({ paymentId: 'PAY-GUEST-2', userId: 'demo-user', orderId: 'ord-1002', orderNumber: 'ORL-1002' });
  const noTokenGuest = authorizePaymentCancellation({
    tx: guestTx,
    isVerifiedStaff: false,
    cancelTokenSecret: secret,
  });
  assert.equal(noTokenGuest.ok, false);
  if (!noTokenGuest.ok) assert.equal(noTokenGuest.status, 403);

  // Valid scoped HMAC cancelToken passes within TTL
  const issuedAt = 1_700_000_000_000;
  const validToken = issueGuestCancelToken({
    paymentId: guestTx.paymentId,
    orderId: guestTx.orderId,
    secret,
    ttlMs: 300_000,
    nowMs: issuedAt,
  });
  assert.equal(
    authorizePaymentCancellation({
      tx: guestTx,
      isVerifiedStaff: false,
      cancelToken: validToken,
      cancelTokenSecret: secret,
      nowMs: issuedAt + 60_000,
    }).ok,
    true
  );

  // Tampered token fails
  assert.equal(
    authorizePaymentCancellation({
      tx: guestTx,
      isVerifiedStaff: false,
      cancelToken: `${validToken}tampered`,
      cancelTokenSecret: secret,
      nowMs: issuedAt + 60_000,
    }).ok,
    false
  );

  // Cross-payment / cross-order token fails
  const wrongPaymentToken = issueGuestCancelToken({
    paymentId: 'PAY-OTHER',
    orderId: guestTx.orderId,
    secret,
    ttlMs: 300_000,
    nowMs: issuedAt,
  });
  assert.equal(
    verifyGuestCancelToken({
      token: wrongPaymentToken,
      expectedPaymentId: guestTx.paymentId,
      expectedOrderId: guestTx.orderId,
      secret,
      nowMs: issuedAt + 1000,
    }).ok,
    false
  );

  // Expired token fails
  assert.equal(
    authorizePaymentCancellation({
      tx: guestTx,
      isVerifiedStaff: false,
      cancelToken: validToken,
      cancelTokenSecret: secret,
      nowMs: issuedAt + 300_001,
    }).ok,
    false
  );

  // Verified staff passes
  assert.equal(
    authorizePaymentCancellation({
      tx: ownedTx,
      isVerifiedStaff: true,
    }).ok,
    true
  );
});

test('getOrlivaDataDir supports custom ORLIVA_DATA_DIR override for persistent volumes', () => {
  const original = process.env.ORLIVA_DATA_DIR;
  try {
    delete process.env.ORLIVA_DATA_DIR;
    assert.equal(getOrlivaDataDir().endsWith(`${path.sep}uploads`), true);

    process.env.ORLIVA_DATA_DIR = '/var/lib/orliva-persistent-data';
    assert.equal(getOrlivaDataDir(), '/var/lib/orliva-persistent-data');
  } finally {
    if (original === undefined) delete process.env.ORLIVA_DATA_DIR;
    else process.env.ORLIVA_DATA_DIR = original;
  }
});

test('deployZipService excludes secrets, runtime uploads, and dependencies while packing valid PKZIP archive', () => {
  assert.equal(isExcludedFromDeployZip('.env'), true);
  assert.equal(isExcludedFromDeployZip('.env.production'), true);
  assert.equal(isExcludedFromDeployZip('.env.example'), false);
  assert.equal(isExcludedFromDeployZip('uploads/.security_master.key'), true);
  assert.equal(isExcludedFromDeployZip('uploads/admin_security_vault.enc.json'), true);
  assert.equal(isExcludedFromDeployZip('firebase-adminsdk-key.json'), true);
  assert.equal(isExcludedFromDeployZip('service-account.json'), true);
  assert.equal(isExcludedFromDeployZip('node_modules/vite/index.js'), true);
  assert.equal(isExcludedFromDeployZip('server.ts'), false);
  assert.equal(isExcludedFromDeployZip('firestore.rules'), false);

  const { buffer, files } = buildProductionDeployZipBuffer();
  assert.ok(buffer.length > 50_000, 'Deploy ZIP buffer should contain project sources');
  // Check PKZIP local header signature PK\x03\x04
  assert.equal(buffer.subarray(0, 4).toString('binary'), 'PK\u0003\u0004');
  assert.ok(files.includes('package.json'));
  assert.ok(files.includes('server.ts'));
  assert.ok(files.includes('firestore.rules'));
  assert.ok(files.includes('storage.rules'));
  assert.ok(files.includes('.env.example'));
  assert.equal(files.some((f) => f === '.env' || f.startsWith('uploads/') || f.startsWith('node_modules/') || f.endsWith('.key') || f.endsWith('.enc.json')), false);
});

