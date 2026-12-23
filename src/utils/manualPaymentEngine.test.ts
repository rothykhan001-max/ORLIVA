import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canReleaseOrderForCourier,
  createDefaultManualPaymentSettings,
  DUPLICATE_TRX_ERROR_MESSAGE,
  getCustomerTrackingSteps,
  getOrderRemainingCodAmount,
  ManualPaymentStore,
  PAYMENT_SUBMITTED_CUSTOMER_MESSAGE,
  resolveCustomerTrackingStatus,
  resolveSubmissionPaymentMeta,
  VERIFY_CONFIRMATION_PROMPT,
} from './manualPaymentEngine';

function createConfiguredStore() {
  const store = new ManualPaymentStore();
  // Verify defaults NEVER contain hardcoded phone numbers
  const defaults = store.getSettings();
  assert.equal(defaults.bkash.receivingNumber, '');
  assert.equal(defaults.nagad.receivingNumber, '');

  const bRes = store.updateMethodSettings({
    method: 'bkash',
    enabled: true,
    receivingNumber: '01711000001',
    accountType: 'personal',
    instruction: 'Send exact amount via bKash and submit TrxID.',
    updatedBy: 'rothykhan001@gmail.com',
  });
  assert.equal(bRes.ok, true);

  const nRes = store.updateMethodSettings({
    method: 'nagad',
    enabled: true,
    receivingNumber: '01811000002',
    accountType: 'personal',
    instruction: 'Transfer exact amount via Nagad and submit TrxID.',
    updatedBy: 'rothykhan001@gmail.com',
  });
  assert.equal(nRes.ok, true);

  return store;
}

test('Default settings never hardcode receiving account numbers and block submissions until configured', () => {
  const store = new ManualPaymentStore(createDefaultManualPaymentSettings());
  assert.equal(store.getSettings().bkash.receivingNumber, '');
  assert.equal(store.getSettings().nagad.receivingNumber, '');

  const res = store.submitPayment({
    orderId: 'ord-unconfigured',
    orderNumber: 'ORL-20261213-1000',
    customerId: 'cus-1',
    customerName: 'Nadia Rahman',
    paymentMethod: 'bkash',
    senderNumber: '01712345678',
    receivingNumber: '01711000001',
    transactionId: 'BKASH998877',
    submittedAmount: 2450,
    orderAmount: 2450,
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 'RECEIVING_NUMBER_NOT_CONFIGURED');
});

test('TEST 1: Customer submits valid-looking TrxID without sending money -> stays PENDING_VERIFICATION, never PAID, courier locked', () => {
  const store = createConfiguredStore();
  const res = store.submitPayment({
    orderId: 'ord-t1',
    orderNumber: 'ORL-20261213-1001',
    customerId: 'cus-t1',
    customerName: 'Farhana Akter',
    paymentMethod: 'bkash',
    senderNumber: '01712345678',
    receivingNumber: '01711000001',
    transactionId: '9K4M8P2Q1R',
    submittedAmount: 3200,
    orderAmount: 3200,
  });

  assert.equal(res.ok, true);
  assert.equal(res.code, 'SUBMITTED_PENDING_VERIFICATION');
  assert.equal(res.message, PAYMENT_SUBMITTED_CUSTOMER_MESSAGE);
  assert.ok(res.submission);
  assert.equal(res.submission.paymentStatus, 'pending_verification');
  assert.equal(res.submission.orderStatus, 'awaiting_payment_verification');
  assert.notEqual(res.submission.paymentStatus, 'paid');

  const release = canReleaseOrderForCourier({
    status: res.submission.orderStatus,
    paymentStatus: res.submission.paymentStatus,
    paymentMethod: 'bkash',
  });
  assert.equal(release.allowed, false);
});

test('TEST 2: Customer submits fake or malformed TrxID -> never auto-verified; malformed rejected immediately', () => {
  const store = createConfiguredStore();

  // Malformed TrxID rejected immediately
  const badFormat = store.submitPayment({
    orderId: 'ord-t2a',
    orderNumber: 'ORL-20261213-1002A',
    customerId: 'cus-t2',
    customerName: 'Samira Karim',
    paymentMethod: 'nagad',
    senderNumber: '01812345678',
    receivingNumber: '01811000002',
    transactionId: '!!12',
    submittedAmount: 1850,
    orderAmount: 1850,
  });
  assert.equal(badFormat.ok, false);
  assert.equal(badFormat.code, 'INVALID_TRX_ID');

  // Plausible-looking fake TrxID must remain pending manual admin verification (never auto-approved)
  const fakeTrx = store.submitPayment({
    orderId: 'ord-t2b',
    orderNumber: 'ORL-20261213-1002B',
    customerId: 'cus-t2',
    customerName: 'Samira Karim',
    paymentMethod: 'nagad',
    senderNumber: '01812345678',
    receivingNumber: '01811000002',
    transactionId: 'FAKETRX99999',
    submittedAmount: 1850,
    orderAmount: 1850,
  });
  assert.equal(fakeTrx.ok, true);
  assert.equal(fakeTrx.submission?.paymentStatus, 'pending_verification');
  assert.equal(fakeTrx.submission?.orderStatus, 'awaiting_payment_verification');
});

test('TEST 3: Customer submits wrong amount -> blocked with AMOUNT_MISMATCH, never verified', () => {
  const store = createConfiguredStore();
  const res = store.submitPayment({
    orderId: 'ord-t3',
    orderNumber: 'ORL-20261213-1003',
    customerId: 'cus-t3',
    customerName: 'Tania Sultana',
    paymentMethod: 'bkash',
    senderNumber: '01912345678',
    receivingNumber: '01711000001',
    transactionId: 'WRONGAMT1234',
    submittedAmount: 2000,
    orderAmount: 2550,
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 'AMOUNT_MISMATCH');
  assert.equal(store.getLatestSubmissionByOrderId('ord-t3'), null);
});

test('TEST 4: Duplicate TrxID submitted (pending OR already verified) -> rejected with exact required message', () => {
  const store = createConfiguredStore();
  const first = store.submitPayment({
    orderId: 'ord-t4a',
    orderNumber: 'ORL-20261213-1004A',
    customerId: 'cus-t4a',
    customerName: 'Customer One',
    paymentMethod: 'bkash',
    senderNumber: '01711112222',
    receivingNumber: '01711000001',
    transactionId: 'DUPTRX889900',
    submittedAmount: 1500,
    orderAmount: 1500,
  });
  assert.equal(first.ok, true);

  // Duplicate while first submission is still pending (case/whitespace normalized)
  const dupWhilePending = store.submitPayment({
    orderId: 'ord-t4b',
    orderNumber: 'ORL-20261213-1004B',
    customerId: 'cus-t4b',
    customerName: 'Customer Two',
    paymentMethod: 'bkash',
    senderNumber: '01733334444',
    receivingNumber: '01711000001',
    transactionId: ' duptrx 889900 ',
    submittedAmount: 1500,
    orderAmount: 1500,
  });
  assert.equal(dupWhilePending.ok, false);
  assert.equal(dupWhilePending.code, 'DUPLICATE_TRX_ID');
  assert.equal(dupWhilePending.message, DUPLICATE_TRX_ERROR_MESSAGE);

  // Verify the first submission, then attempt reuse again
  const verify = store.verifySubmission({
    paymentSubmissionId: first.submission!.paymentSubmissionId,
    adminId: 'admin-super',
    adminEmail: 'rothykhan001@gmail.com',
    adminRole: 'super_admin',
    adminConfirmedActualReceipt: true,
  });
  assert.equal(verify.ok, true);

  const dupAfterVerified = store.submitPayment({
    orderId: 'ord-t4c',
    orderNumber: 'ORL-20261213-1004C',
    customerId: 'cus-t4c',
    customerName: 'Customer Three',
    paymentMethod: 'nagad',
    senderNumber: '01855556666',
    receivingNumber: '01811000002',
    transactionId: 'DUPTRX889900',
    submittedAmount: 1500,
    orderAmount: 1500,
  });
  assert.equal(dupAfterVerified.ok, false);
  assert.equal(dupAfterVerified.code, 'DUPLICATE_TRX_ID');
  assert.equal(dupAfterVerified.message, DUPLICATE_TRX_ERROR_MESSAGE);
});

test('TEST 5: Admin verifies genuinely received payment -> PAID & CONFIRMED, records verifiedBy/verifiedAt, unlocks courier', () => {
  const store = createConfiguredStore();
  const sub = store.submitPayment({
    orderId: 'ord-t5',
    orderNumber: 'ORL-20261213-1005',
    customerId: 'cus-t5',
    customerName: 'Maliha Chowdhury',
    paymentMethod: 'bkash',
    senderNumber: '01744445555',
    receivingNumber: '01711000001',
    transactionId: 'REALBKASH5566',
    submittedAmount: 4200,
    orderAmount: 4200,
  });
  assert.equal(sub.ok, true);

  const verify = store.verifySubmission({
    paymentSubmissionId: sub.submission!.paymentSubmissionId,
    adminId: 'uid-super-admin',
    adminEmail: 'rothykhan001@gmail.com',
    adminRole: 'super_admin',
    adminConfirmedActualReceipt: true,
    note: 'Matched in bKash Personal inbox SMS',
  });

  assert.equal(verify.ok, true);
  assert.equal(verify.code, 'VERIFIED_PAID');
  assert.equal(verify.shouldFinalizeInventory, true);
  assert.equal(verify.shouldRecordPayment, true);
  assert.equal(verify.submission?.paymentStatus, 'paid');
  assert.equal(verify.submission?.orderStatus, 'confirmed');
  assert.equal(verify.submission?.verifiedBy, 'uid-super-admin');
  assert.ok(verify.submission?.verifiedAt);
  assert.equal(verify.verificationRecord?.decision, 'verified');
  assert.equal(verify.verificationRecord?.adminConfirmedActualReceipt, true);

  const release = canReleaseOrderForCourier({
    status: verify.submission!.orderStatus,
    paymentStatus: verify.submission!.paymentStatus,
    paymentMethod: 'bkash',
  });
  assert.equal(release.allowed, true);

  const tracking = resolveCustomerTrackingStatus(
    {
      status: verify.submission!.orderStatus,
      paymentStatus: verify.submission!.paymentStatus,
      paymentMethod: 'bkash',
      paymentSubmissionId: verify.submission!.paymentSubmissionId,
    },
    verify.submission
  );
  assert.equal(tracking.label, 'Payment Verified');
});

test('TEST 6: Admin rejects payment -> REJECTED & PAYMENT_FAILED, order stays unpaid, stock release signaled, courier remains locked', () => {
  const store = createConfiguredStore();
  const sub = store.submitPayment({
    orderId: 'ord-t6',
    orderNumber: 'ORL-20261213-1006',
    customerId: 'cus-t6',
    customerName: 'Nusrat Jahan',
    paymentMethod: 'nagad',
    senderNumber: '01822223333',
    receivingNumber: '01811000002',
    transactionId: 'NOFUNDTRX123',
    submittedAmount: 2100,
    orderAmount: 2100,
  });
  assert.equal(sub.ok, true);

  // Reason is required
  const missingReason = store.rejectSubmission({
    paymentSubmissionId: sub.submission!.paymentSubmissionId,
    adminId: 'uid-super-admin',
    adminRole: 'super_admin',
    rejectionReason: 'no',
  });
  assert.equal(missingReason.ok, false);
  assert.equal(missingReason.code, 'REASON_REQUIRED');

  const reject = store.rejectSubmission({
    paymentSubmissionId: sub.submission!.paymentSubmissionId,
    adminId: 'uid-super-admin',
    adminEmail: 'rothykhan001@gmail.com',
    adminRole: 'super_admin',
    rejectionReason: 'TrxID not found in Nagad Personal account statement.',
  });

  assert.equal(reject.ok, true);
  assert.equal(reject.code, 'REJECTED');
  assert.equal(reject.shouldReleaseReservedStock, true);
  assert.equal(reject.submission?.paymentStatus, 'rejected');
  assert.equal(reject.submission?.orderStatus, 'payment_failed');
  assert.equal(reject.verificationRecord?.decision, 'rejected');

  const release = canReleaseOrderForCourier({
    status: reject.submission!.orderStatus,
    paymentStatus: reject.submission!.paymentStatus,
    paymentMethod: 'nagad',
  });
  assert.equal(release.allowed, false);

  const tracking = resolveCustomerTrackingStatus(
    {
      status: reject.submission!.orderStatus,
      paymentStatus: reject.submission!.paymentStatus,
      paymentMethod: 'nagad',
      paymentSubmissionId: reject.submission!.paymentSubmissionId,
    },
    reject.submission
  );
  assert.equal(tracking.label, 'Payment Rejected');
});

test('TEST 7: Customer refreshes page -> authoritative server status remains unchanged (pending stays pending, verified stays verified)', () => {
  const store = createConfiguredStore();
  const sub = store.submitPayment({
    orderId: 'ord-t7',
    orderNumber: 'ORL-20261213-1007',
    customerId: 'cus-t7',
    customerName: 'Lamia Tasnim',
    paymentMethod: 'bkash',
    senderNumber: '01766667777',
    receivingNumber: '01711000001',
    transactionId: 'REFRESHTRX77',
    submittedAmount: 2750,
    orderAmount: 2750,
  });
  assert.equal(sub.ok, true);

  // Simulated customer page refresh reads authoritative state from backend store
  const firstRead = store.getLatestSubmissionByOrderId('ord-t7');
  assert.equal(firstRead?.paymentStatus, 'pending_verification');
  assert.equal(firstRead?.orderStatus, 'awaiting_payment_verification');

  // Even if client mutates its returned object copy, store remains immutable
  if (firstRead) {
    firstRead.paymentStatus = 'paid';
    firstRead.orderStatus = 'confirmed';
  }
  const secondRead = store.getLatestSubmissionByOrderId('ord-t7');
  assert.equal(secondRead?.paymentStatus, 'pending_verification');
  assert.equal(secondRead?.orderStatus, 'awaiting_payment_verification');

  // Customer tracking steps reflect Under Verification
  const steps = getCustomerTrackingSteps(
    {
      status: secondRead!.orderStatus,
      paymentStatus: secondRead!.paymentStatus,
      paymentMethod: 'bkash',
    },
    secondRead
  );
  assert.equal(steps[2].label, 'Under Verification');
  assert.equal(steps[2].state, 'current');
});

test('TEST 8: Customer or unauthorized staff tries to verify payment or skips actual-receipt confirmation -> blocked', () => {
  const store = createConfiguredStore();
  const sub = store.submitPayment({
    orderId: 'ord-t8',
    orderNumber: 'ORL-20261213-1008',
    customerId: 'cus-t8',
    customerName: 'Tamper Tester',
    paymentMethod: 'bkash',
    senderNumber: '01788889999',
    receivingNumber: '01711000001',
    transactionId: 'TAMPERTRX888',
    submittedAmount: 3100,
    orderAmount: 3100,
  });
  assert.equal(sub.ok, true);

  for (const unauthorizedRole of ['customer', 'guest', 'customer_support', 'order_manager', 'inventory_manager']) {
    const attempt = store.verifySubmission({
      paymentSubmissionId: sub.submission!.paymentSubmissionId,
      adminId: 'attacker-1',
      adminRole: unauthorizedRole,
      adminConfirmedActualReceipt: true,
    });
    assert.equal(attempt.ok, false);
    assert.equal(attempt.code, 'UNAUTHORIZED_ADMIN');
    assert.equal(attempt.shouldFinalizeInventory, false);
  }

  // Super Admin without confirming actual receipt in bKash/Nagad account is also blocked
  const missingConfirm = store.verifySubmission({
    paymentSubmissionId: sub.submission!.paymentSubmissionId,
    adminId: 'uid-super-admin',
    adminRole: 'super_admin',
    adminConfirmedActualReceipt: false,
  });
  assert.equal(missingConfirm.ok, false);
  assert.equal(missingConfirm.code, 'CONFIRMATION_REQUIRED');
  assert.equal(missingConfirm.message, VERIFY_CONFIRMATION_PROMPT);

  // Submission must remain pending_verification
  assert.equal(store.getLatestSubmissionByOrderId('ord-t8')?.paymentStatus, 'pending_verification');
});

test('TEST 9: Admin accidentally clicks Verify twice -> idempotent, no duplicate inventory deduction or payment verification record', () => {
  const store = createConfiguredStore();
  const sub = store.submitPayment({
    orderId: 'ord-t9',
    orderNumber: 'ORL-20261213-1009',
    customerId: 'cus-t9',
    customerName: 'Double Click Test',
    paymentMethod: 'nagad',
    senderNumber: '01899990000',
    receivingNumber: '01811000002',
    transactionId: 'IDEMPOTENT99',
    submittedAmount: 5400,
    orderAmount: 5400,
  });
  assert.equal(sub.ok, true);

  const firstClick = store.verifySubmission({
    paymentSubmissionId: sub.submission!.paymentSubmissionId,
    adminId: 'uid-super-admin',
    adminEmail: 'rothykhan001@gmail.com',
    adminRole: 'super_admin',
    adminConfirmedActualReceipt: true,
  });
  assert.equal(firstClick.ok, true);
  assert.equal(firstClick.code, 'VERIFIED_PAID');
  assert.equal(firstClick.alreadyVerified, false);
  assert.equal(firstClick.shouldFinalizeInventory, true);
  assert.equal(firstClick.shouldRecordPayment, true);

  // Second accidental Verify click
  const secondClick = store.verifySubmission({
    paymentSubmissionId: sub.submission!.paymentSubmissionId,
    adminId: 'uid-super-admin',
    adminEmail: 'rothykhan001@gmail.com',
    adminRole: 'super_admin',
    adminConfirmedActualReceipt: true,
  });
  assert.equal(secondClick.ok, true);
  assert.equal(secondClick.code, 'ALREADY_VERIFIED_IDEMPOTENT');
  assert.equal(secondClick.alreadyVerified, true);
  assert.equal(secondClick.shouldFinalizeInventory, false);
  assert.equal(secondClick.shouldRecordPayment, false);

  // Only ONE immutable verification record exists
  assert.equal(store.listVerifications().length, 1);
});

// =========================================================================
// MANDATORY ADVANCE DELIVERY CHARGE VERIFICATION TESTS
// =========================================================================

test('MANDATORY CASE 1 & CASE 3: Order ৳1,880, Advance ৳130, Submitted ৳130 -> valid amount, manual verification sets PARTIALLY_PAID, Advance Paid ৳130, Remaining COD ৳1,750', () => {
  const store = createConfiguredStore();
  const sub = store.submitPayment({
    orderId: 'ord-adv-case1',
    orderNumber: 'ORL-20261215-2001',
    customerId: 'cus-adv1',
    customerName: 'Sadia Afrin',
    paymentMethod: 'bkash',
    paymentPurpose: 'ADVANCE_DELIVERY_CHARGE',
    deliveryMethod: 'outside_dhaka',
    senderNumber: '01712345678',
    receivingNumber: '01711000001',
    transactionId: 'ADVBKASH130A',
    submittedAmount: 130,
    orderAmount: 1880,
    requiredAdvanceAmount: 130,
  });

  // Case 1: Submission accepted as valid pending verification (not auto-verified!)
  assert.equal(sub.ok, true);
  assert.ok(sub.submission);
  assert.equal(sub.submission.paymentPurpose, 'ADVANCE_DELIVERY_CHARGE');
  assert.equal(sub.submission.requiredAmount, 130);
  assert.equal(sub.submission.requiredAdvanceAmount, 130);
  assert.equal(sub.submission.submittedAmount, 130);
  assert.equal(sub.submission.orderAmount, 1880);
  assert.equal(sub.submission.remainingCODAmount, 1750);
  assert.equal(sub.submission.paymentStatus, 'pending_verification');

  // Courier release must be blocked while advance is pending verification
  const lockedBefore = canReleaseOrderForCourier({
    status: 'awaiting_payment_verification',
    paymentStatus: 'pending_verification',
    paymentMethod: 'cod',
    paymentPurpose: 'ADVANCE_DELIVERY_CHARGE',
    advancePaymentRequired: true,
    advancePaymentStatus: 'pending_verification',
  });
  assert.equal(lockedBefore.allowed, false);

  // Manual Admin verification succeeds against requiredAdvanceAmount (৳130), NOT orderAmount (৳1,880)
  const verify = store.verifySubmission({
    paymentSubmissionId: sub.submission.paymentSubmissionId,
    adminId: 'uid-super-admin',
    adminEmail: 'rothykhan001@gmail.com',
    adminRole: 'super_admin',
    adminConfirmedActualReceipt: true,
    note: 'Confirmed ৳130 advance delivery charge in bKash Personal account',
  });

  // Case 3: Post-verification state checks
  assert.equal(verify.ok, true);
  assert.equal(verify.code, 'VERIFIED_ADVANCE_PARTIALLY_PAID');
  assert.equal(verify.paymentPurpose, 'ADVANCE_DELIVERY_CHARGE');
  assert.equal(verify.orderPaymentStatus, 'partially_paid'); // NEVER 'paid'
  assert.equal(verify.advancePaymentStatus, 'paid');
  assert.equal(verify.advancePaidAmount, 130);
  assert.equal(verify.remainingCODAmount, 1750);
  assert.equal(verify.verificationRecord?.paymentPurpose, 'ADVANCE_DELIVERY_CHARGE');
  assert.equal(verify.verificationRecord?.requiredAmount, 130);
  assert.equal(verify.verificationRecord?.remainingCODAmount, 1750);

  // Order-level remaining COD and courier unlock checks
  const verifiedOrder = {
    status: 'confirmed' as const,
    paymentStatus: verify.orderPaymentStatus!,
    paymentMethod: 'cod' as const,
    paymentPurpose: 'ADVANCE_DELIVERY_CHARGE' as const,
    advancePaymentRequired: true,
    requiredAdvanceAmount: 130,
    advancePaymentStatus: verify.advancePaymentStatus!,
    advancePaidAmount: verify.advancePaidAmount!,
    remainingCODAmount: verify.remainingCODAmount!,
    totalAmount: 1880,
    deliveryCharge: 130,
  };

  assert.equal(getOrderRemainingCodAmount(verifiedOrder), 1750);
  assert.equal(canReleaseOrderForCourier(verifiedOrder).allowed, true);

  // Customer tracking shows Advance Paid & Remaining COD ৳1,750
  const tracking = resolveCustomerTrackingStatus(verifiedOrder, verify.submission);
  assert.equal(tracking.label, 'Advance Paid');
  assert.match(tracking.description, /1,750/);

  const steps = getCustomerTrackingSteps(verifiedOrder, verify.submission);
  assert.equal(steps[2].label, 'Advance Paid');
  assert.equal(steps[2].state, 'done');
});

test('MANDATORY CASE 2: Order ৳1,880, Advance ৳130, Submitted ৳100 -> rejected with AMOUNT_MISMATCH', () => {
  const store = createConfiguredStore();
  const sub = store.submitPayment({
    orderId: 'ord-adv-case2',
    orderNumber: 'ORL-20261215-2002',
    customerId: 'cus-adv2',
    customerName: 'Mim Akter',
    paymentMethod: 'bkash',
    paymentPurpose: 'ADVANCE_DELIVERY_CHARGE',
    deliveryMethod: 'outside_dhaka',
    senderNumber: '01712345678',
    receivingNumber: '01711000001',
    transactionId: 'ADVSHORT100X',
    submittedAmount: 100,
    orderAmount: 1880,
    requiredAdvanceAmount: 130,
  });

  assert.equal(sub.ok, false);
  assert.equal(sub.code, 'AMOUNT_MISMATCH');
  assert.match(sub.message, /100/);
  assert.match(sub.message, /130/);
  assert.equal(store.getLatestSubmissionByOrderId('ord-adv-case2'), null);
});

test('Dynamic delivery charges (Inside Dhaka ৳70, Express Dhaka ৳140, custom ৳95 via Nagad) & legacy order backward compatibility', () => {
  const store = createConfiguredStore();

  // Inside Dhaka ৳70 via Nagad
  const inside = store.submitPayment({
    orderId: 'ord-dyn-70',
    orderNumber: 'ORL-20261215-2003',
    customerId: 'cus-dyn1',
    customerName: 'Nabila Islam',
    paymentMethod: 'nagad',
    paymentPurpose: 'ADVANCE_DELIVERY_CHARGE',
    deliveryMethod: 'inside_dhaka',
    senderNumber: '01812345678',
    receivingNumber: '01811000002',
    transactionId: 'NAGADADV70AA',
    submittedAmount: 70,
    orderAmount: 1570,
    requiredAdvanceAmount: 70,
  });
  assert.equal(inside.ok, true);
  assert.equal(inside.submission?.requiredAmount, 70);
  assert.equal(inside.submission?.remainingCODAmount, 1500);

  const insideVerify = store.verifySubmission({
    paymentSubmissionId: inside.submission!.paymentSubmissionId,
    adminId: 'uid-super-admin',
    adminEmail: 'rothykhan001@gmail.com',
    adminRole: 'super_admin',
    adminConfirmedActualReceipt: true,
  });
  assert.equal(insideVerify.ok, true);
  assert.equal(insideVerify.orderPaymentStatus, 'partially_paid');
  assert.equal(insideVerify.advancePaidAmount, 70);
  assert.equal(insideVerify.remainingCODAmount, 1500);

  // Duplicate TrxID attempt on another advance order is blocked
  const dupAdv = store.submitPayment({
    orderId: 'ord-dyn-dup',
    orderNumber: 'ORL-20261215-2004',
    customerId: 'cus-dyn2',
    customerName: 'Duplicate Attempt',
    paymentMethod: 'nagad',
    paymentPurpose: 'ADVANCE_DELIVERY_CHARGE',
    deliveryMethod: 'inside_dhaka',
    senderNumber: '01899998888',
    receivingNumber: '01811000002',
    transactionId: 'nagadadv70aa',
    submittedAmount: 70,
    orderAmount: 1570,
    requiredAdvanceAmount: 70,
  });
  assert.equal(dupAdv.ok, false);
  assert.equal(dupAdv.code, 'DUPLICATE_TRX_ID');

  // Legacy pre-fix submission (no paymentPurpose or requiredAmount stored) verified using orderContext
  const legacyStore = createConfiguredStore();
  legacyStore.hydrateLedger({
    submissions: [
      {
        paymentSubmissionId: 'psub-legacy-130',
        orderId: 'ord-legacy-130',
        orderNumber: 'ORL-20261214-9001',
        customerId: 'cus-leg',
        customerName: 'Legacy Customer',
        paymentMethod: 'bkash',
        senderNumber: '01755554444',
        receivingNumber: '01711000001',
        transactionId: 'LEGACY130TRX',
        normalizedTransactionId: 'LEGACY130TRX',
        submittedAmount: 130,
        orderAmount: 1880,
        currency: 'BDT',
        paymentStatus: 'pending_verification',
        orderStatus: 'awaiting_payment_verification',
        submittedAt: '2026-12-14T10:00:00.000Z',
        updatedAt: '2026-12-14T10:00:00.000Z',
        inventoryFinalized: false,
      },
    ],
    verifications: [],
  });

  const legacyMeta = resolveSubmissionPaymentMeta(
    legacyStore.getSubmissionById('psub-legacy-130')!,
    {
      paymentMethod: 'cod',
      deliveryMethod: 'outside_dhaka',
      deliveryCharge: 130,
      totalAmount: 1880,
    }
  );
  assert.equal(legacyMeta.paymentPurpose, 'ADVANCE_DELIVERY_CHARGE');
  assert.equal(legacyMeta.requiredAmount, 130);
  assert.equal(legacyMeta.remainingCODAmount, 1750);
  assert.equal(legacyMeta.amountMatches, true);

  const legacyVerify = legacyStore.verifySubmission({
    paymentSubmissionId: 'psub-legacy-130',
    adminId: 'uid-super-admin',
    adminEmail: 'rothykhan001@gmail.com',
    adminRole: 'super_admin',
    adminConfirmedActualReceipt: true,
    orderContext: {
      paymentMethod: 'cod',
      deliveryMethod: 'outside_dhaka',
      deliveryCharge: 130,
      totalAmount: 1880,
    },
  });
  assert.equal(legacyVerify.ok, true);
  assert.equal(legacyVerify.orderPaymentStatus, 'partially_paid');
  assert.equal(legacyVerify.advancePaidAmount, 130);
  assert.equal(legacyVerify.remainingCODAmount, 1750);
});

test('TEST 16: Courier COD amount uses remainingCODAmount (৳1750) for advance-paid COD, ৳0 for paid, and full total for unpaid COD', () => {
  // Advance delivery charge verified -> courier MUST collect ৳1750, NOT ৳1880
  assert.equal(
    getOrderRemainingCodAmount({
      paymentStatus: 'partially_paid',
      paymentMethod: 'cod',
      totalAmount: 1880,
      deliveryCharge: 130,
      advancePaymentRequired: true,
      requiredAdvanceAmount: 130,
      advancePaymentStatus: 'paid',
      advancePaidAmount: 130,
      remainingCODAmount: 1750,
      paymentPurpose: 'ADVANCE_DELIVERY_CHARGE',
    }),
    1750
  );

  // Even if remainingCODAmount wasn't persisted yet, partially_paid derives total - advancePaid
  assert.equal(
    getOrderRemainingCodAmount({
      paymentStatus: 'partially_paid',
      paymentMethod: 'cod',
      totalAmount: 1880,
      deliveryCharge: 130,
      advancePaymentRequired: true,
      requiredAdvanceAmount: 130,
      advancePaymentStatus: 'paid',
      advancePaidAmount: 130,
      paymentPurpose: 'ADVANCE_DELIVERY_CHARGE',
    }),
    1750
  );

  // Fully paid order -> ৳0 COD
  assert.equal(
    getOrderRemainingCodAmount({
      paymentStatus: 'paid',
      paymentMethod: 'bkash',
      totalAmount: 1880,
      deliveryCharge: 130,
    }),
    0
  );

  // Regular unpaid COD order -> full total ৳1880
  assert.equal(
    getOrderRemainingCodAmount({
      paymentStatus: 'unpaid',
      paymentMethod: 'cod',
      totalAmount: 1880,
      deliveryCharge: 130,
    }),
    1880
  );
});


