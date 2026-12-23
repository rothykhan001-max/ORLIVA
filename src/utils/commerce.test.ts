import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPhysicalStockReconciliation,
  applyStockIn,
  applyStockOutOrAdjust,
  buildStockBreakdownMap,
  calculateFinancialSummary,
  calculateOrderTotals,
  deductStockForOrder,
  detectDuplicateOrder,
  evaluateVerificationScan,
  exportCustomersToCsv,
  exportInventoryToCsv,
  exportPnlToCsv,
  exportStockMovementsToCsv,
  exportVerificationCodesToCsv,
  formatBDT,
  generateUniqueOrderNumber,
  generateUniqueVerificationCodeBatch,
  getInventoryHealth,
  getProductStockBreakdown,
  hasPermission,
  isValidBdPhone,
  normalizeBdPhone,
  restoreStockForOrder,
  upsertCustomerFromOrder,
} from './commerce';
import type { Coupon, Customer, ExpenseRecord, Order, Product, StockMovement, VerificationCode } from '../types/orliva';

const sampleProduct: Product = {
  id: 'prod-1',
  sku: 'ORL-SER-01',
  barcode: '8901234567890',
  name: 'Botanical Radiance Serum',
  nameBn: 'বোটানিক্যাল রেডিয়েন্স সিরাম',
  brand: 'ORLIVA Botanics',
  category: 'Serum & Toner',
  regularPrice: 2200,
  sellingPrice: 1850,
  purchasePrice: 950,
  currentStock: 5,
  minStockAlert: 4,
  supplierName: 'Seoul Derm Import',
  batchNumber: 'B-2026-01',
  manufacturingDate: '2026-01-10',
  expiryDate: '2027-01-10',
  imageUrl: '/test.jpg',
  description: 'Brightening serum.',
  descriptionBn: 'উজ্জ্বলকারী সিরাম।',
  ingredients: 'Niacinamide, Vitamin C',
  benefits: 'Brightens skin',
  howToUse: 'Apply 2 drops',
  size: '30ml',
  countryOfOrigin: 'South Korea',
  rating: 4.9,
  reviewCount: 42,
  featured: true,
  bestSeller: true,
  newArrival: false,
  trending: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

test('formats BDT currency in English and Bangla', () => {
  assert.equal(formatBDT(1850, 'en'), '৳1,850');
  assert.equal(formatBDT(1850, 'bn'), '৳১,৮৫০');
});

test('normalizes and validates Bangladesh phone numbers', () => {
  assert.equal(normalizeBdPhone('+880 1711-223344'), '01711223344');
  assert.equal(isValidBdPhone('+8801711223344'), true);
  assert.equal(isValidBdPhone('01912345678'), true);
  assert.equal(isValidBdPhone('01212345678'), false);
  assert.equal(isValidBdPhone('12345'), false);
});

test('calculates order totals with percentage coupon and delivery fee', () => {
  const coupon: Coupon = {
    id: 'c1',
    code: 'ORLIVA10',
    type: 'percentage',
    value: 10,
    minOrderAmount: 1000,
    active: true,
    usageCount: 0,
    createdAt: '2026-01-01T00:00:00Z',
  };
  const totals = calculateOrderTotals(
    [
      {
        productId: 'prod-1',
        sku: 'ORL-SER-01',
        name: 'Serum',
        brand: 'ORLIVA',
        imageUrl: '/test.jpg',
        quantity: 2,
        unitPrice: 1850,
        unitPurchasePrice: 950,
        lineTotal: 3700,
      },
    ],
    'inside_dhaka',
    coupon
  );
  assert.equal(totals.subtotal, 3700);
  assert.equal(totals.discount, 370);
  assert.equal(totals.deliveryCharge, 70);
  assert.equal(totals.totalAmount, 3400);
  assert.equal(totals.cogsTotal, 1900);
  assert.equal(totals.appliedCouponCode, 'ORLIVA10');
});

test('blocks negative stock without explicit admin authorization and restores on cancellation', () => {
  const blocked = deductStockForOrder(sampleProduct, 6, 'ORL-1001', 'order_manager');
  assert.equal(blocked.ok, false);

  const okDeduct = deductStockForOrder(sampleProduct, 3, 'ORL-1001', 'order_manager');
  assert.equal(okDeduct.ok, true);
  assert.equal(okDeduct.updatedProduct?.currentStock, 2);
  assert.equal(okDeduct.movement?.quantityDelta, -3);

  const restored = restoreStockForOrder(okDeduct.updatedProduct!, 3, 'ORL-1001', 'cancel_restore', 'order_manager');
  assert.equal(restored.ok, true);
  assert.equal(restored.updatedProduct?.currentStock, 5);

  const stockIn = applyStockIn(restored.updatedProduct!, {
    quantity: 10,
    purchasePrice: 920,
    supplierName: 'Seoul Derm Import',
    batchNumber: 'B-2026-02',
    performedBy: 'inventory_manager',
  });
  assert.equal(stockIn.ok, true);
  assert.equal(stockIn.updatedProduct?.currentStock, 15);
  assert.equal(stockIn.updatedProduct?.purchasePrice, 920);
});

test('identifies returning customer by mobile number and never auto-flags high risk', () => {
  const existingCustomers: Customer[] = [
    {
      id: 'cust-01711223344',
      fullName: 'Nusrat Jahan',
      phone: '01711223344',
      address: 'Dhanmondi 27',
      district: 'Dhaka',
      totalOrders: 1,
      deliveredOrders: 0,
      cancelledOrders: 1,
      returnedOrders: 0,
      totalSpending: 1850,
      customerType: 'new',
      firstPurchaseDate: '2026-06-01T00:00:00Z',
      lastPurchaseDate: '2026-06-01T00:00:00Z',
      createdAt: '2026-06-01T00:00:00Z',
      updatedAt: '2026-06-01T00:00:00Z',
    },
  ];
  const { customer, isReturning } = upsertCustomerFromOrder(existingCustomers, {
    customerName: 'Nusrat Jahan',
    phone: '+8801711223344',
    address: 'Dhanmondi 27',
    district: 'Dhaka',
    totalAmount: 2400,
    createdAt: '2026-12-01T00:00:00Z',
  });
  assert.equal(isReturning, true);
  assert.equal(customer.totalOrders, 2);
  assert.equal(customer.totalSpending, 4250);
  assert.equal(customer.customerType, 'repeat');
});

test('calculates gross profit, net profit, and inventory valuation accurately', () => {
  const orders: Order[] = [
    {
      id: 'o1',
      orderNumber: 'ORL-20261210-1001',
      userId: 'u1',
      customerId: 'c1',
      customerName: 'Ayesha',
      phone: '01711223344',
      district: 'Dhaka',
      upazila: 'Gulshan',
      address: 'Road 71',
      deliveryMethod: 'inside_dhaka',
      paymentMethod: 'cod',
      paymentStatus: 'paid',
      status: 'delivered',
      subtotal: 4000,
      discount: 200,
      deliveryCharge: 70,
      totalAmount: 3870,
      cogsTotal: 2000,
      items: [
        {
          productId: 'prod-1',
          sku: 'ORL-SER-01',
          name: 'Botanical Radiance Serum',
          brand: 'ORLIVA Botanics',
          imageUrl: '/test.jpg',
          quantity: 2,
          unitPrice: 2000,
          unitPurchasePrice: 1000,
          lineTotal: 4000,
        },
      ],
      activityLog: [],
      createdAt: '2026-12-10T10:00:00Z',
      updatedAt: '2026-12-10T12:00:00Z',
    },
  ];
  const expenses: ExpenseRecord[] = [
    {
      id: 'e1',
      category: 'advertising',
      title: 'Meta Ads',
      amount: 500,
      finalized: true,
      date: '2026-12-10',
      createdBy: 'accountant',
      createdAt: '2026-12-10T10:00:00Z',
    },
    {
      id: 'e2',
      category: 'packaging',
      title: 'Gold Ribbon Boxes',
      amount: 300,
      finalized: false,
      date: '2026-12-10',
      createdBy: 'accountant',
      createdAt: '2026-12-10T10:00:00Z',
    },
  ];
  const summary = calculateFinancialSummary(orders, expenses, [sampleProduct]);
  assert.equal(summary.netSales, 3800);
  assert.equal(summary.grossProfit, 1800);
  assert.equal(summary.estimatedNetProfit, 1000);
  assert.equal(summary.finalizedNetProfit, 1300);

  const movements: StockMovement[] = [
    {
      id: 'm1',
      productId: 'prod-1',
      productName: sampleProduct.name,
      sku: sampleProduct.sku,
      type: 'order_deduction',
      quantityDelta: -2,
      previousStock: 7,
      newStock: 5,
      reason: 'Order',
      performedBy: 'admin',
      createdAt: '2026-12-10T10:00:00Z',
    },
  ];
  const inv = getInventoryHealth([sampleProduct], movements, new Date('2026-12-13T00:00:00Z'));
  assert.equal(inv.totalPurchaseCostValue, 4750);
  assert.equal(inv.totalUnitsSold, 2);
  assert.equal(inv.nearExpiryProducts.length, 1);
});

test('verifies authenticity serial code on first scan and alerts on duplicate scan', () => {
  const codes: VerificationCode[] = [
    {
      id: 'v1',
      code: 'ORL-SER-2026-0001',
      productId: 'prod-1',
      productName: 'Botanical Radiance Serum',
      productImage: '/test.jpg',
      sku: 'ORL-SER-01',
      batchNumber: 'B-2026-01',
      scanCount: 0,
      flaggedSuspicious: false,
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];
  const first = evaluateVerificationScan(codes, 'orl-ser-2026-0001', '2026-12-13T10:00:00Z');
  assert.equal(first.status, 'verified_first');
  assert.equal(first.updatedRecord?.scanCount, 1);
  assert.equal(first.updatedRecord?.flaggedSuspicious, false);

  const second = evaluateVerificationScan([first.updatedRecord!], 'ORL-SER-2026-0001', '2026-12-13T11:00:00Z');
  assert.equal(second.status, 'verified_duplicate');
  assert.equal(second.updatedRecord?.scanCount, 2);
  assert.equal(second.updatedRecord?.flaggedSuspicious, true);

  const invalid = evaluateVerificationScan(codes, 'FAKE-9999');
  assert.equal(invalid.status, 'invalid');
});

test('enforces strict RBAC permission matrix across admin roles', () => {
  assert.equal(hasPermission('super_admin', 'manage_settings_credentials'), true);
  assert.equal(hasPermission('order_manager', 'manage_settings_credentials'), false);
  assert.equal(hasPermission('order_manager', 'manage_orders'), true);
  assert.equal(hasPermission('inventory_manager', 'manage_inventory'), true);
  assert.equal(hasPermission('inventory_manager', 'manage_accounting'), false);
  assert.equal(hasPermission('accountant', 'manage_accounting'), true);
  assert.equal(hasPermission('customer_support', 'manage_customers'), true);
  assert.equal(hasPermission('customer_support', 'manage_roles_audit'), false);
});

test('applyStockOutOrAdjust validates reasons, blocks negative stock, and allows authorized override', () => {
  const shortReason = applyStockOutOrAdjust(sampleProduct, {
    direction: 'out',
    quantity: 1,
    reason: 'x',
    performedBy: 'inventory_manager',
  });
  assert.equal(shortReason.ok, false);

  const blockedNeg = applyStockOutOrAdjust(sampleProduct, {
    direction: 'out',
    quantity: 10,
    reason: 'Damaged bottle write-off',
    performedBy: 'inventory_manager',
  });
  assert.equal(blockedNeg.ok, false);

  const okOut = applyStockOutOrAdjust(sampleProduct, {
    direction: 'out',
    quantity: 2,
    reason: 'Damaged seal write-off',
    performedBy: 'inventory_manager',
  });
  assert.equal(okOut.ok, true);
  assert.equal(okOut.updatedProduct?.currentStock, 3);
  assert.equal(okOut.movement?.quantityDelta, -2);
  assert.equal(okOut.movement?.type, 'adjustment');

  const overrideNeg = applyStockOutOrAdjust(sampleProduct, {
    direction: 'out',
    quantity: 7,
    reason: 'Emergency VIP dispatch adjustment',
    performedBy: 'super_admin',
    allowNegativeOverride: true,
  });
  assert.equal(overrideNeg.ok, true);
  assert.equal(overrideNeg.updatedProduct?.currentStock, -2);
  assert.ok(overrideNeg.movement?.reason.includes('negative-stock override'));
});

test('CSV exporters format headers and rows safely across admin modules', () => {
  const invCsv = exportInventoryToCsv([sampleProduct]);
  assert.ok(invCsv.startsWith('SKU,Barcode,Product Name'));
  assert.ok(invCsv.includes('ORL-SER-01'));

  const movCsv = exportStockMovementsToCsv([
    {
      id: 'sm-1',
      productId: 'prod-1',
      productName: 'Botanical, "Glow" Serum',
      sku: 'ORL-SER-01',
      type: 'adjustment',
      quantityDelta: -1,
      previousStock: 5,
      newStock: 4,
      reason: 'Damaged unit',
      performedBy: 'admin',
      createdAt: '2026-12-13T00:00:00Z',
    },
  ]);
  assert.ok(movCsv.includes('"Botanical, ""Glow"" Serum"'));

  const custCsv = exportCustomersToCsv([
    {
      id: 'c1',
      fullName: 'Farhana Yasmin',
      phone: '01711223344',
      address: 'Road 71',
      district: 'Dhaka',
      totalOrders: 3,
      deliveredOrders: 3,
      cancelledOrders: 0,
      returnedOrders: 0,
      totalSpending: 8500,
      customerType: 'regular',
      firstPurchaseDate: '2026-01-01T00:00:00Z',
      lastPurchaseDate: '2026-12-01T00:00:00Z',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ]);
  assert.ok(custCsv.includes('Farhana Yasmin,01711223344'));

  const pnlCsv = exportPnlToCsv(calculateFinancialSummary([], [], [sampleProduct]), 'All Time');
  assert.ok(pnlCsv.includes('Finalized Net Profit'));

  const verCsv = exportVerificationCodesToCsv([
    {
      id: 'v1',
      code: 'ORL-SER-2026-0001',
      productId: 'prod-1',
      productName: sampleProduct.name,
      productImage: '/test.jpg',
      sku: sampleProduct.sku,
      batchNumber: sampleProduct.batchNumber,
      scanCount: 2,
      flaggedSuspicious: true,
      createdAt: '2026-12-13T00:00:00Z',
    },
  ]);
  assert.ok(verCsv.includes('ORL-SER-2026-0001'));
  assert.ok(verCsv.includes(',YES,'));
});

test('normalizes Bangla numerals, 00880, and 10-digit BD mobile numbers accurately', () => {
  assert.equal(normalizeBdPhone('০১৭১১-২২৩৩৪৪'), '01711223344');
  assert.equal(normalizeBdPhone('008801812345678'), '01812345678');
  assert.equal(normalizeBdPhone('1912345678'), '01912345678');
  assert.equal(isValidBdPhone('০১৭১১২২৩৩৪৪'), true);
});

test('generates collision-free order numbers even after prior deletions', () => {
  const fixedDate = new Date('2026-12-13T10:00:00Z');
  const existing = ['ORL-20261213-1001', 'ORL-20261213-1005'];
  const next = generateUniqueOrderNumber(existing, fixedDate);
  assert.equal(next, 'ORL-20261213-1006');
  assert.equal(existing.includes(next), false);
});

test('detectDuplicateOrder blocks rapid identical retries (including Bangla digits) and allows distinct orders', () => {
  const nowMs = Date.parse('2026-12-13T12:00:30Z');
  const existingOrders: Order[] = [
    {
      id: 'ord-1',
      orderNumber: 'ORL-20261213-1001',
      userId: 'u1',
      customerId: 'cust-01711223344',
      customerName: 'Farhana',
      phone: '01711223344',
      district: 'Dhaka',
      upazila: 'Gulshan',
      address: 'Road 71',
      deliveryMethod: 'inside_dhaka',
      paymentMethod: 'cod',
      paymentStatus: 'unpaid',
      status: 'confirmed',
      subtotal: 1850,
      discount: 0,
      deliveryCharge: 70,
      totalAmount: 1920,
      cogsTotal: 950,
      items: [
        {
          productId: 'prod-1',
          sku: 'ORL-SER-01',
          name: 'Serum',
          brand: 'ORLIVA',
          imageUrl: '/test.jpg',
          quantity: 1,
          unitPrice: 1850,
          unitPurchasePrice: 950,
          lineTotal: 1850,
        },
      ],
      activityLog: [],
      createdAt: '2026-12-13T12:00:00Z',
      updatedAt: '2026-12-13T12:00:00Z',
    },
  ];

  // Identical retry 30s later with Bangla phone numerals -> blocked
  const dup = detectDuplicateOrder(
    existingOrders,
    { phone: '০১৭১১২২৩৩৪৪', items: [{ productId: 'prod-1', quantity: 1 }], totalAmount: 1920 },
    nowMs
  );
  assert.equal(dup?.orderNumber, 'ORL-20261213-1001');

  // Different quantity -> allowed
  const diffQty = detectDuplicateOrder(
    existingOrders,
    { phone: '01711223344', items: [{ productId: 'prod-1', quantity: 2 }], totalAmount: 3770 },
    nowMs
  );
  assert.equal(diffQty, null);

  // Outside 60s window -> allowed
  const later = detectDuplicateOrder(
    existingOrders,
    { phone: '01711223344', items: [{ productId: 'prod-1', quantity: 1 }], totalAmount: 1920 },
    Date.parse('2026-12-13T12:02:00Z')
  );
  assert.equal(later, null);
});

test('generateUniqueVerificationCodeBatch produces 100% unique CSPRNG serial codes without collisions', () => {
  const existing = ['ORL-ER01-2026-0001AAAA', 'ORL-ER01-2026-0002BBBB'];
  const batch = generateUniqueVerificationCodeBatch(sampleProduct, 'B-2026-99', 50, existing);
  assert.equal(batch.length, 50);
  const uniqueSet = new Set(batch.map((c) => c.code));
  assert.equal(uniqueSet.size, 50);
  for (const item of batch) {
    assert.equal(existing.includes(item.code), false);
    assert.equal(item.batchNumber, 'B-2026-99');
  }
});

test('calculateFinancialSummary does not double-subtract returned orders or refund expenses', () => {
  const deliveredOrder: Order = {
    id: 'o-del',
    orderNumber: 'ORL-20261210-1001',
    userId: 'u1',
    customerId: 'c1',
    customerName: 'Ayesha',
    phone: '01711223344',
    district: 'Dhaka',
    upazila: 'Gulshan',
    address: 'Road 71',
    deliveryMethod: 'inside_dhaka',
    paymentMethod: 'cod',
    paymentStatus: 'paid',
    status: 'delivered',
    subtotal: 2000,
    discount: 0,
    deliveryCharge: 70,
    totalAmount: 2070,
    cogsTotal: 1000,
    items: [],
    activityLog: [],
    createdAt: '2026-12-10T10:00:00Z',
    updatedAt: '2026-12-10T12:00:00Z',
  };
  const returnedOrder: Order = {
    ...deliveredOrder,
    id: 'o-ret',
    orderNumber: 'ORL-20261210-1002',
    status: 'returned',
    paymentStatus: 'refunded',
    subtotal: 1500,
    totalAmount: 1570,
    cogsTotal: 700,
  };
  const expenses: ExpenseRecord[] = [
    {
      id: 'exp-1',
      category: 'advertising',
      title: 'Meta Ads',
      amount: 200,
      finalized: true,
      date: '2026-12-10',
      createdBy: 'accountant',
      createdAt: '2026-12-10T10:00:00Z',
    },
    {
      id: 'exp-refund',
      category: 'refunds',
      title: 'Returned order refund entry',
      amount: 1500,
      finalized: true,
      date: '2026-12-10',
      createdBy: 'accountant',
      createdAt: '2026-12-10T11:00:00Z',
    },
  ];

  const summary = calculateFinancialSummary([deliveredOrder, returnedOrder], expenses, [sampleProduct]);
  // Gross sales = delivered (2000) + returned (1500) = 3500; refunds = 1500 -> Net sales = 2000 (NOT 500!)
  assert.equal(summary.grossSales, 3500);
  assert.equal(summary.refundsTotal, 1500);
  assert.equal(summary.netSales, 2000);
  // COGS only counts retained active order (1000) -> Gross profit = 1000
  assert.equal(summary.cogsTotal, 1000);
  assert.equal(summary.grossProfit, 1000);
  // Operating expenses exclude `refunds` category when order refunds already tracked -> 200
  assert.equal(summary.operatingExpenses, 200);
  assert.equal(summary.finalizedNetProfit, 800);
});

test('applyPhysicalStockReconciliation sets exact physical stock (20 -> 5), preserves metadata, and logs audit delta', () => {
  const inflatedProduct: Product = {
    ...sampleProduct,
    currentStock: 20,
    sellingPrice: 1850,
    purchasePrice: 950,
    sku: 'ORL-SER-01',
    imageUrl: '/test.jpg',
  };

  const invalidNeg = applyPhysicalStockReconciliation(inflatedProduct, {
    targetPhysicalStock: -1,
    reason: 'Invalid negative test',
    performedBy: 'rothykhan001@gmail.com',
  });
  assert.equal(invalidNeg.ok, false);

  const reconciled = applyPhysicalStockReconciliation(inflatedProduct, {
    targetPhysicalStock: 5,
    reason: 'Warehouse shelf physical audit',
    performedBy: 'rothykhan001@gmail.com',
    nowIso: '2026-12-14T10:00:00Z',
  });

  assert.equal(reconciled.ok, true);
  assert.equal(reconciled.updatedProduct?.currentStock, 5);
  assert.equal(reconciled.updatedProduct?.sku, 'ORL-SER-01');
  assert.equal(reconciled.updatedProduct?.sellingPrice, 1850);
  assert.equal(reconciled.updatedProduct?.purchasePrice, 950);
  assert.equal(reconciled.updatedProduct?.imageUrl, '/test.jpg');
  assert.equal(reconciled.movement?.previousStock, 20);
  assert.equal(reconciled.movement?.newStock, 5);
  assert.equal(reconciled.movement?.quantityDelta, -15);
  assert.equal(reconciled.movement?.type, 'adjustment');

  // Reconciling to the same stock (5 -> 5) produces no duplicate movement
  const noOp = applyPhysicalStockReconciliation(reconciled.updatedProduct!, {
    targetPhysicalStock: 5,
    performedBy: 'rothykhan001@gmail.com',
  });
  assert.equal(noOp.ok, true);
  assert.equal(noOp.movement, undefined);
});

test('separates Physical Stock, Reserved Stock, and Available Stock accurately without double-deducting legacy orders', () => {
  const prod5: Product = { ...sampleProduct, currentStock: 5, minStockAlert: 3 };
  const baseOrder: Order = {
    id: 'ord-res-1',
    orderNumber: 'ORL-20261214-1001',
    userId: 'u1',
    customerId: 'c1',
    customerName: 'Nadia',
    phone: '01711223344',
    district: 'Dhaka',
    upazila: 'Banani',
    address: 'Road 11',
    deliveryMethod: 'inside_dhaka',
    paymentMethod: 'bkash',
    paymentStatus: 'pending_verification',
    status: 'awaiting_payment_verification',
    subtotal: 3700,
    discount: 0,
    deliveryCharge: 70,
    totalAmount: 3770,
    cogsTotal: 1900,
    stockDeducted: false,
    stockReserved: true,
    stockFinalized: false,
    items: [
      {
        productId: prod5.id,
        sku: prod5.sku,
        name: prod5.name,
        brand: prod5.brand,
        imageUrl: prod5.imageUrl,
        quantity: 2,
        unitPrice: 1850,
        unitPurchasePrice: 950,
        lineTotal: 3700,
      },
    ],
    activityLog: [],
    createdAt: '2026-12-14T08:00:00Z',
    updatedAt: '2026-12-14T08:00:00Z',
  };

  // Legacy order where stock was already deducted from currentStock on submission
  const legacyPreDeducted: Order = {
    ...baseOrder,
    id: 'ord-res-legacy',
    orderNumber: 'ORL-20261214-1002',
    stockDeducted: true,
    stockReserved: true,
    stockFinalized: false,
  };

  // Cancelled order must never count toward reserved stock
  const cancelledOrder: Order = {
    ...baseOrder,
    id: 'ord-cancelled',
    orderNumber: 'ORL-20261214-1003',
    status: 'cancelled',
    stockDeducted: false,
    stockReserved: true,
    stockFinalized: false,
  };

  const movementsWithMismatch: StockMovement[] = [
    {
      id: 'sm-mismatch',
      productId: prod5.id,
      productName: prod5.name,
      sku: prod5.sku,
      type: 'adjustment',
      quantityDelta: -2,
      previousStock: 20,
      newStock: 18,
      reason: 'Stale ledger balance',
      performedBy: 'admin',
      createdAt: '2026-12-14T07:00:00Z',
    },
  ];

  const breakdown = getProductStockBreakdown(
    prod5,
    [baseOrder, legacyPreDeducted, cancelledOrder],
    movementsWithMismatch
  );
  assert.equal(breakdown.physicalStock, 5);
  assert.equal(breakdown.reservedStock, 2);
  assert.equal(breakdown.availableStock, 3);
  assert.equal(breakdown.legacyPreDeductedReserved, 2);
  assert.equal(breakdown.latestLedgerStock, 18);
  assert.equal(breakdown.hasLedgerDiscrepancy, true);

  const map = buildStockBreakdownMap([prod5], [baseOrder, legacyPreDeducted, cancelledOrder], movementsWithMismatch);
  assert.equal(map.get(prod5.id)?.availableStock, 3);

  const health = getInventoryHealth([prod5], movementsWithMismatch, new Date('2026-12-14T09:00:00Z'), [
    baseOrder,
    legacyPreDeducted,
    cancelledOrder,
  ]);
  assert.equal(health.totalPhysicalUnits, 5);
  assert.equal(health.totalReservedUnits, 2);
  assert.equal(health.totalAvailableUnits, 3);
  assert.equal(health.lowStockProducts.length, 1);
  assert.equal(health.discrepancyProducts.length, 1);

  // CSV report exports Physical, Reserved, and Available stock accurately
  const csv = exportInventoryToCsv([prod5], [baseOrder]);
  assert.ok(csv.includes('Physical Stock (On Hand),Reserved Stock,Available Stock'));
  assert.ok(csv.includes(',5,2,3,'));
});

test('order deduction and cancellation restoration cycle returns exact physical stock once', () => {
  const startProd: Product = { ...sampleProduct, currentStock: 5 };
  const afterOrder = deductStockForOrder(startProd, 2, 'ORL-20261214-2001', 'Checkout System');
  assert.equal(afterOrder.ok, true);
  assert.equal(afterOrder.updatedProduct?.currentStock, 3);

  const afterCancel = restoreStockForOrder(
    afterOrder.updatedProduct!,
    2,
    'ORL-20261214-2001',
    'cancel_restore',
    'rothykhan001@gmail.com'
  );
  assert.equal(afterCancel.ok, true);
  assert.equal(afterCancel.updatedProduct?.currentStock, 5);
});

test('calculateFinancialSummary computes accurate COGS and gross profit via staff productMap fallback when customer orders omit unitPurchasePrice', () => {
  const customerOrder: Order = {
    id: 'o-cust-no-cogs',
    orderNumber: 'ORL-20261216-9001',
    userId: 'cust-1',
    customerId: 'c1',
    customerName: 'Samira',
    phone: '01711223344',
    district: 'Dhaka',
    upazila: 'Dhanmondi',
    address: 'Road 9/A',
    deliveryMethod: 'inside_dhaka',
    paymentMethod: 'cod',
    paymentStatus: 'paid',
    status: 'delivered',
    subtotal: 4000,
    discount: 0,
    deliveryCharge: 70,
    totalAmount: 4070,
    cogsTotal: 0,
    items: [
      {
        productId: 'prod-1',
        sku: 'ORL-SER-01',
        name: 'Botanical Radiance Serum',
        brand: 'ORLIVA Botanics',
        imageUrl: '/test.jpg',
        quantity: 2,
        unitPrice: 2000,
        unitPurchasePrice: 0,
        lineTotal: 4000,
      },
    ],
    activityLog: [],
    createdAt: '2026-12-16T10:00:00Z',
    updatedAt: '2026-12-16T12:00:00Z',
  };

  const summary = calculateFinancialSummary([customerOrder], [], [sampleProduct]);
  assert.equal(summary.netSales, 4000);
  assert.equal(summary.cogsTotal, 1900, 'Expected COGS fallback from sampleProduct.purchasePrice (2 * 950)');
  assert.equal(summary.grossProfit, 2100);
  assert.equal(summary.finalizedNetProfit, 2100);
  assert.equal(summary.productProfitList[0]?.cogs, 1900);
  assert.equal(summary.productProfitList[0]?.grossProfit, 2100);
});
