import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  PaymentVerificationStore,
  calculatePaymentMetrics,
  exportPaymentTransactionsToCsv,
  formatPaymentStatusLabel,
  resolveOrderStatusForPayment,
  sanitizeGatewayResponse,
} from './paymentEngine';
import { verifySslCommerzIpnSignature } from '../server/paymentGateways';

function makeSession(store: PaymentVerificationStore, overrides?: Partial<Parameters<PaymentVerificationStore['createSession']>[0]>) {
  return store.createSession({
    orderId: 'ord-1001',
    orderNumber: 'ORL-2026-1001',
    customerId: 'cust-101',
    customerName: 'Farhana Yasmin',
    customerPhone: '01711223344',
    method: 'bkash',
    requestedAmount: 2060,
    currency: 'BDT',
    mode: 'sandbox',
    now: new Date('2026-12-13T10:00:00.000Z'),
    ...overrides,
  });
}

describe('ORLIVA Payment Verification Engine — Security & End-to-End Scenarios', () => {
  it('TEST 1: bKash payment initiated, customer never completes -> stays INITIATED / AWAITING PAYMENT, never PAID', () => {
    const store = new PaymentVerificationStore();
    const tx = makeSession(store, { method: 'bkash', requestedAmount: 2060 });

    assert.equal(tx.paymentStatus, 'initiated');
    assert.equal(tx.orderStatus, 'awaiting_payment');
    assert.equal(tx.verifiedAmount, undefined);
    assert.equal(tx.transactionId, undefined);
    assert.notEqual(tx.paymentStatus, 'paid');
    assert.notEqual(tx.orderStatus, 'confirmed');
  });

  it('TEST 2: Customer cancels payment on gateway -> CANCELLED / CANCELLED, never PAID', () => {
    const store = new PaymentVerificationStore();
    const tx = makeSession(store, { method: 'bkash', requestedAmount: 1850 });

    const outcome = store.verifyGatewayConfirmation({
      paymentId: tx.paymentId,
      merchantInvoice: tx.merchantInvoice,
      gatewayName: 'bkash',
      source: 'callback',
      gatewayStatus: 'Cancelled',
      verifiedByGateway: false,
      now: new Date('2026-12-13T10:03:00.000Z'),
    });

    assert.equal(outcome.ok, false);
    assert.equal(outcome.code, 'PAYMENT_CANCELLED');
    assert.equal(outcome.transaction?.paymentStatus, 'cancelled');
    assert.equal(outcome.transaction?.orderStatus, 'cancelled');
  });

  it('TEST 3: Genuine server-verified gateway confirmation -> PAID / CONFIRMED with verified transaction details', () => {
    const store = new PaymentVerificationStore();
    const tx = makeSession(store, { method: 'bkash', requestedAmount: 2490 });

    const outcome = store.verifyGatewayConfirmation({
      paymentId: tx.paymentId,
      merchantInvoice: tx.merchantInvoice,
      gatewayName: 'bkash',
      source: 'callback',
      gatewayStatus: 'Completed',
      verifiedByGateway: true,
      transactionId: 'BKASH9X8271ABC',
      gatewayReference: 'TR0011BKASHREF',
      verifiedAmount: 2490,
      currency: 'BDT',
      rawGatewayResponse: {
        trxID: 'BKASH9X8271ABC',
        transactionStatus: 'Completed',
        amount: '2490.00',
        currency: 'BDT',
        id_token: 'MUST_BE_STRIPPED',
      },
      now: new Date('2026-12-13T10:05:00.000Z'),
    });

    assert.equal(outcome.ok, true);
    assert.equal(outcome.code, 'VERIFIED_PAID');
    assert.equal(outcome.transaction?.paymentStatus, 'paid');
    assert.equal(outcome.transaction?.orderStatus, 'confirmed');
    assert.equal(outcome.transaction?.transactionId, 'BKASH9X8271ABC');
    assert.equal(outcome.transaction?.verifiedAmount, 2490);
    assert.ok(outcome.transaction?.verifiedAt);
    // Sensitive tokens must be stripped from persisted gateway response
    assert.equal(outcome.transaction?.gatewayResponse?.id_token, undefined);
    assert.equal(outcome.transaction?.gatewayResponse?.trxID, 'BKASH9X8271ABC');
  });

  it('TEST 4: Frontend return URL tampered (?status=success&paid=true&trxID=FAKE) -> ignored, remains INITIATED, never PAID', () => {
    const store = new PaymentVerificationStore();
    const tx = makeSession(store, { method: 'bkash', requestedAmount: 1990 });

    const inspected = store.inspectClientReturnWithoutTrust(
      tx.paymentId,
      {
        status: 'success',
        paid: 'true',
        trxID: 'FAKE-TRX-99999',
      },
      new Date('2026-12-13T10:02:00.000Z')
    );

    assert.ok(inspected);
    assert.equal(inspected.paymentStatus, 'initiated');
    assert.equal(inspected.orderStatus, 'awaiting_payment');
    assert.equal(inspected.transactionId, undefined);
    assert.ok(
      inspected.verificationLogs.some((l) => l.message.includes('Ignored untrusted browser query parameters'))
    );
  });

  it('TEST 5: Fake transaction ID submitted without server-side gateway verification -> REJECTED, never PAID', () => {
    const store = new PaymentVerificationStore();
    const tx = makeSession(store, { method: 'nagad', requestedAmount: 3200 });

    const outcome = store.verifyGatewayConfirmation({
      paymentId: tx.paymentId,
      merchantInvoice: tx.merchantInvoice,
      gatewayName: 'nagad',
      source: 'server_verify',
      gatewayStatus: 'Completed',
      verifiedByGateway: false,
      transactionId: 'FAKE-CLIENT-TRX-1234',
      verifiedAmount: 3200,
      currency: 'BDT',
      now: new Date('2026-12-13T10:05:00.000Z'),
    });

    assert.equal(outcome.ok, false);
    assert.equal(outcome.code, 'UNVERIFIED_GATEWAY_RESPONSE');
    assert.equal(outcome.transaction?.paymentStatus, 'initiated');
    assert.equal(outcome.transaction?.orderStatus, 'awaiting_payment');
  });

  it('TEST 6: Gateway returns failed status -> FAILED / PAYMENT FAILED, never PAID', () => {
    const store = new PaymentVerificationStore();
    const tx = makeSession(store, { method: 'card', requestedAmount: 4100 });

    const outcome = store.verifyGatewayConfirmation({
      paymentId: tx.paymentId,
      merchantInvoice: tx.merchantInvoice,
      gatewayName: 'sslcommerz',
      source: 'callback',
      gatewayStatus: 'FAILED',
      verifiedByGateway: true,
      verifiedAmount: 4100,
      currency: 'BDT',
      now: new Date('2026-12-13T10:05:00.000Z'),
    });

    assert.equal(outcome.ok, false);
    assert.equal(outcome.code, 'PAYMENT_FAILED');
    assert.equal(outcome.transaction?.paymentStatus, 'failed');
    assert.equal(outcome.transaction?.orderStatus, 'payment_failed');
  });

  it('TEST 7: Duplicate callback/IPN for already-verified payment -> handled idempotently without duplicate records', () => {
    const store = new PaymentVerificationStore();
    const tx = makeSession(store, { method: 'bkash', requestedAmount: 1650 });

    const first = store.verifyGatewayConfirmation({
      paymentId: tx.paymentId,
      merchantInvoice: tx.merchantInvoice,
      gatewayName: 'bkash',
      source: 'callback',
      gatewayStatus: 'Completed',
      verifiedByGateway: true,
      transactionId: 'BKASH-IDEMP-7788',
      verifiedAmount: 1650,
      currency: 'BDT',
    });
    assert.equal(first.ok, true);
    assert.equal(first.code, 'VERIFIED_PAID');

    const duplicateIpn = store.verifyGatewayConfirmation({
      paymentId: tx.paymentId,
      merchantInvoice: tx.merchantInvoice,
      gatewayName: 'bkash',
      source: 'ipn',
      gatewayStatus: 'Completed',
      verifiedByGateway: true,
      transactionId: 'BKASH-IDEMP-7788',
      verifiedAmount: 1650,
      currency: 'BDT',
    });

    assert.equal(duplicateIpn.ok, true);
    assert.equal(duplicateIpn.idempotent, true);
    assert.equal(duplicateIpn.code, 'ALREADY_PAID_IDEMPOTENT');
    assert.equal(store.listAll().length, 1);
    assert.equal(duplicateIpn.transaction?.paymentStatus, 'paid');
  });

  it('TEST 8: Browser closed before redirect, gateway delivers async IPN -> server verifies & marks PAID / CONFIRMED', () => {
    const store = new PaymentVerificationStore();
    const tx = makeSession(store, {
      method: 'internet_banking',
      requestedAmount: 5500,
      ttlMinutes: 15,
      now: new Date('2026-12-13T10:00:00.000Z'),
    });

    // Async IPN arrives after customer closed browser (even slightly after checkout TTL)
    const ipnOutcome = store.verifyGatewayConfirmation({
      merchantInvoice: tx.merchantInvoice,
      gatewayName: 'sslcommerz',
      source: 'ipn',
      gatewayStatus: 'VALID',
      verifiedByGateway: true,
      transactionId: 'SSLC-BANK-998811',
      verifiedAmount: 5500,
      currency: 'BDT',
      now: new Date('2026-12-13T10:20:00.000Z'),
    });

    assert.equal(ipnOutcome.ok, true);
    assert.equal(ipnOutcome.code, 'VERIFIED_PAID');
    assert.equal(ipnOutcome.transaction?.paymentStatus, 'paid');
    assert.equal(ipnOutcome.transaction?.orderStatus, 'confirmed');

    // Subsequent status lookup reflects verified paid state
    const latest = store.getByPaymentId(tx.paymentId);
    assert.equal(latest?.paymentStatus, 'paid');
    assert.equal(latest?.transactionId, 'SSLC-BANK-998811');
  });

  it('TEST 9: Amount mismatch (verified ৳1500 vs requested ৳2060) -> REJECTED & flagged for investigation, never PAID', () => {
    const store = new PaymentVerificationStore();
    const tx = makeSession(store, { method: 'bkash', requestedAmount: 2060 });

    const outcome = store.verifyGatewayConfirmation({
      paymentId: tx.paymentId,
      merchantInvoice: tx.merchantInvoice,
      gatewayName: 'bkash',
      source: 'callback',
      gatewayStatus: 'Completed',
      verifiedByGateway: true,
      transactionId: 'BKASH-SHORT-PAY-1',
      verifiedAmount: 1500,
      currency: 'BDT',
      now: new Date('2026-12-13T10:05:00.000Z'),
    });

    assert.equal(outcome.ok, false);
    assert.equal(outcome.code, 'AMOUNT_MISMATCH_FLAGGED');
    assert.equal(outcome.transaction?.paymentStatus, 'failed');
    assert.equal(outcome.transaction?.orderStatus, 'payment_failed');
    assert.equal(outcome.transaction?.flaggedForInvestigation, true);
    assert.match(outcome.transaction?.investigationReason || '', /Amount mismatch/i);
  });

  it('TEST 10: Replay attack — reusing verified TrxID from Order A on Order B -> REJECTED & flagged', () => {
    const store = new PaymentVerificationStore();
    const txA = makeSession(store, {
      orderId: 'ord-A',
      orderNumber: 'ORL-2026-A',
      requestedAmount: 1800,
    });
    const txB = makeSession(store, {
      orderId: 'ord-B',
      orderNumber: 'ORL-2026-B',
      requestedAmount: 1800,
    });

    const okA = store.verifyGatewayConfirmation({
      paymentId: txA.paymentId,
      merchantInvoice: txA.merchantInvoice,
      gatewayName: 'bkash',
      source: 'callback',
      gatewayStatus: 'Completed',
      verifiedByGateway: true,
      transactionId: 'BKASH-SHARED-TRX-55',
      verifiedAmount: 1800,
      currency: 'BDT',
      now: new Date('2026-12-13T10:05:00.000Z'),
    });
    assert.equal(okA.ok, true);

    const replayB = store.verifyGatewayConfirmation({
      paymentId: txB.paymentId,
      merchantInvoice: txB.merchantInvoice,
      gatewayName: 'bkash',
      source: 'callback',
      gatewayStatus: 'Completed',
      verifiedByGateway: true,
      transactionId: 'BKASH-SHARED-TRX-55',
      verifiedAmount: 1800,
      currency: 'BDT',
      now: new Date('2026-12-13T10:06:00.000Z'),
    });
    assert.equal(replayB.ok, false);
    assert.equal(replayB.code, 'DUPLICATE_TRANSACTION_REPLAY');
    assert.equal(replayB.transaction?.paymentStatus, 'failed');
    assert.equal(replayB.transaction?.flaggedForInvestigation, true);
  });

  it('TEST 11: SSLCommerz IPN MD5 signature verification accepts valid payload and rejects tampered amount or forged signature', () => {
    const storePasswd = 'orliva_secret_store_passwd_test';
    const hashedPasswd = crypto.createHash('md5').update(storePasswd, 'utf8').digest('hex');

    const payload: Record<string, unknown> = {
      tran_id: 'INV-ORL-2026-1001-ABC123',
      val_id: '241213102030VALID',
      amount: '2490.00',
      currency: 'BDT',
      status: 'VALID',
      verify_key: 'amount,currency,status,tran_id,val_id',
    };

    const sortedKeys = ['amount', 'currency', 'status', 'store_passwd', 'tran_id', 'val_id'];
    const pairs: Record<string, string> = {
      amount: '2490.00',
      currency: 'BDT',
      status: 'VALID',
      store_passwd: hashedPasswd,
      tran_id: 'INV-ORL-2026-1001-ABC123',
      val_id: '241213102030VALID',
    };
    const hashString = sortedKeys.map((k) => `${k}=${pairs[k]}&`).join('');
    payload.verify_sign = crypto.createHash('md5').update(hashString, 'utf8').digest('hex');

    assert.equal(verifySslCommerzIpnSignature(payload, storePasswd), true);
    // Tampering amount invalidates signature
    assert.equal(verifySslCommerzIpnSignature({ ...payload, amount: '100.00' }, storePasswd), false);
    // Forged signature fails
    assert.equal(
      verifySslCommerzIpnSignature({ ...payload, verify_sign: '0'.repeat(32) }, storePasswd),
      false
    );
  });

  it('TEST 12: COD stays strictly UNPAID / COD PENDING, metrics & reconciliation enforce audit rules', () => {
    const store = new PaymentVerificationStore();
    const codTx = makeSession(store, {
      orderId: 'ord-cod-1',
      orderNumber: 'ORL-2026-COD1',
      method: 'cod',
      requestedAmount: 1450,
      mode: 'cod',
    });

    assert.equal(codTx.paymentStatus, 'unpaid');
    assert.equal(codTx.orderStatus, 'confirmed');
    assert.equal(formatPaymentStatusLabel(codTx.paymentStatus, 'cod'), 'UNPAID / COD PENDING');
    assert.equal(resolveOrderStatusForPayment('unpaid', 'cod'), 'confirmed');

    // Manual reconciliation rejects short reason
    const badRecon = store.manualReconcile({
      paymentId: codTx.paymentId,
      nextStatus: 'paid',
      actor: 'Super Admin',
      reason: 'ok',
      settlementRef: 'STF-COD-8891',
    });
    assert.equal(badRecon.ok, false);

    // Valid manual reconciliation records audit details
    const goodRecon = store.manualReconcile({
      paymentId: codTx.paymentId,
      nextStatus: 'paid',
      actor: 'Super Admin',
      reason: 'Steadfast courier cash deposit confirmed in bank statement #442',
      settlementRef: 'STF-COD-8891',
      now: new Date('2026-12-13T12:00:00.000Z'),
    });
    assert.equal(goodRecon.ok, true);
    assert.equal(goodRecon.transaction?.paymentStatus, 'paid');
    assert.equal(goodRecon.transaction?.reconciledManually, true);

    const metrics = calculatePaymentMetrics(store.listAll(), new Date('2026-12-13T15:00:00.000Z'));
    assert.equal(metrics.totalSuccessfulCount, 1);
    assert.equal(metrics.totalSuccessfulAmount, 1450);
    assert.equal(metrics.todayCollectionAmount, 1450);

    const csv = exportPaymentTransactionsToCsv(store.listAll());
    assert.match(csv, /Payment ID,Order Number,Customer/);
    assert.match(csv, /ORL-2026-COD1/);

    // Sanitizer strips PIN/OTP/CVV/secrets
    const sanitized = sanitizeGatewayResponse({
      trxID: 'ABC123',
      pin: '12345',
      otp: '998877',
      cvv: '411',
      store_passwd: 'secret',
    });
    assert.equal(sanitized.trxID, 'ABC123');
    assert.equal(sanitized.pin, undefined);
    assert.equal(sanitized.otp, undefined);
    assert.equal(sanitized.cvv, undefined);
    assert.equal(sanitized.store_passwd, undefined);
  });
});
