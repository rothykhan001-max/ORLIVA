import assert from 'node:assert/strict';
import {
  validateAndPersistOrder,
  type AuthoritativeOrderContext,
} from './orderService.ts';

function createBaseOrder(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = new Date().toISOString();
  return {
    id: `ord-sec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    orderNumber: `ORL-SEC-${Math.floor(100000 + Math.random() * 900000)}`,
    userId: 'cust-uid-1',
    customerId: 'cust-1',
    customerName: 'Nusrat Jahan',
    phone: '01711223344',
    district: 'Dhaka',
    upazila: 'Dhanmondi',
    address: 'House 12, Road 8, Dhanmondi',
    deliveryMethod: 'inside_dhaka',
    paymentMethod: 'cod',
    paymentStatus: 'unpaid',
    status: 'confirmed',
    subtotal: 2100,
    discount: 0,
    deliveryCharge: 70,
    totalAmount: 2170,
    cogsTotal: 1100,
    stockDeducted: true,
    items: [
      {
        productId: 'prod-botanical-serum',
        sku: 'ORL-SER-01',
        name: 'ORLIVA Botanical Glow Serum',
        brand: 'ORLIVA',
        imageUrl: 'https://example.com/serum.jpg',
        quantity: 1,
        unitPrice: 2100,
        unitPurchasePrice: 1100,
        lineTotal: 2100,
      },
    ],
    activityLog: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const AUTHORITATIVE_CATALOG: AuthoritativeOrderContext = {
  productsById: {
    'prod-botanical-serum': {
      id: 'prod-botanical-serum',
      sellingPrice: 2100,
      discountPrice: 0,
      currentStock: 10,
      purchasePrice: 1100,
    },
    'prod-hydra-cream': {
      id: 'prod-hydra-cream',
      sellingPrice: 1800,
      discountPrice: 1500,
      currentStock: 2,
      purchasePrice: 900,
    },
  },
  deliverySettings: {
    insideDhaka: 70,
    outsideDhaka: 130,
    expressDhaka: 150,
    freeDeliveryThreshold: 2500,
  },
  matchedCoupon: {
    code: 'GLOW10',
    type: 'percentage',
    value: 10,
    minOrderAmount: 1000,
    active: true,
  },
  couponsLoaded: true,
};

function runOrderSecurityTests(): void {
  let passed = 0;

  // Test 1: Valid storefront COD order matching authoritative catalog succeeds
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder(),
      source: 'storefront_checkout',
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, true, 'Legitimate COD order matching catalog pricing must succeed');
    passed++;
  }

  // Test 2: Valid storefront order with active discountPrice + valid coupon + inside Dhaka delivery succeeds
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder({
        couponCode: 'GLOW10',
        subtotal: 1500,
        discount: 150,
        deliveryCharge: 70,
        totalAmount: 1420,
        items: [
          {
            productId: 'prod-hydra-cream',
            sku: 'ORL-CRM-01',
            name: 'ORLIVA Hydra Cream',
            brand: 'ORLIVA',
            imageUrl: 'https://example.com/cream.jpg',
            quantity: 1,
            unitPrice: 1500,
            unitPurchasePrice: 900,
            lineTotal: 1500,
          },
        ],
      }),
      source: 'storefront_checkout',
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, true, 'Legitimate discounted order with valid coupon must succeed');
    passed++;
  }

  // Test 3: Valid manual bKash full payment (pending_verification) succeeds
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder({
        paymentMethod: 'bkash',
        paymentStatus: 'pending_verification',
        status: 'awaiting_payment_verification',
        paymentPurpose: 'FULL_ORDER_PAYMENT',
      }),
      source: 'storefront_checkout',
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, true, 'Valid manual bKash pending_verification order must succeed');
    passed++;
  }

  // Test 4: Valid COD advance delivery charge order (pending_verification) succeeds
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder({
        paymentMethod: 'cod',
        paymentStatus: 'pending_verification',
        status: 'awaiting_payment_verification',
        paymentPurpose: 'ADVANCE_DELIVERY_CHARGE',
        advancePaymentRequired: true,
        requiredAdvanceAmount: 70,
        advancePaymentStatus: 'pending_verification',
        advancePaidAmount: 0,
        remainingCODAmount: 2100,
      }),
      source: 'storefront_checkout',
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, true, 'Valid COD advance delivery charge order must succeed');
    passed++;
  }

  // Test 5: Price manipulation (client submits ৳100 instead of ৳2100) MUST be rejected
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder({
        subtotal: 100,
        deliveryCharge: 70,
        totalAmount: 170,
        items: [
          {
            productId: 'prod-botanical-serum',
            sku: 'ORL-SER-01',
            name: 'ORLIVA Botanical Glow Serum',
            brand: 'ORLIVA',
            imageUrl: 'https://example.com/serum.jpg',
            quantity: 1,
            unitPrice: 100,
            unitPurchasePrice: 1100,
            lineTotal: 100,
          },
        ],
      }),
      source: 'storefront_checkout',
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, false, 'Tampered product unit price must be rejected');
    if (!res.ok) assert.equal(res.code, 'PRICE_TAMPERING_DETECTED');
    passed++;
  }

  // Test 6: Delivery charge tampering (client submits ৳0 below free delivery threshold) MUST be rejected
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder({
        deliveryCharge: 0,
        totalAmount: 2100,
      }),
      source: 'storefront_checkout',
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, false, 'Tampered delivery charge must be rejected');
    if (!res.ok) assert.equal(res.code, 'DELIVERY_CHARGE_MISMATCH');
    passed++;
  }

  // Test 7: Unauthorized discount without coupon MUST be rejected
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder({
        discount: 500,
        totalAmount: 1670,
      }),
      source: 'storefront_checkout',
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, false, 'Arbitrary discount without valid coupon must be rejected');
    if (!res.ok) assert.equal(res.code, 'UNAUTHORIZED_DISCOUNT');
    passed++;
  }

  // Test 8: Forged coupon discount exceeding authoritative 10% MUST be rejected
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder({
        couponCode: 'GLOW10',
        discount: 1000,
        totalAmount: 1170,
      }),
      source: 'storefront_checkout',
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, false, 'Inflated coupon discount must be rejected');
    if (!res.ok) assert.equal(res.code, 'DISCOUNT_TAMPERING_DETECTED');
    passed++;
  }

  // Test 9: Inventory overselling (ordering qty 5 when live stock is 2) MUST be rejected
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder({
        subtotal: 7500,
        deliveryCharge: 0,
        totalAmount: 7500,
        items: [
          {
            productId: 'prod-hydra-cream',
            sku: 'ORL-CRM-01',
            name: 'ORLIVA Hydra Cream',
            brand: 'ORLIVA',
            imageUrl: 'https://example.com/cream.jpg',
            quantity: 5,
            unitPrice: 1500,
            unitPurchasePrice: 900,
            lineTotal: 7500,
          },
        ],
      }),
      source: 'storefront_checkout',
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, false, 'Overselling above live stock must be rejected');
    if (!res.ok) assert.equal(res.code, 'INSUFFICIENT_STOCK');
    passed++;
  }

  // Test 10: Fake payment confirmation (shopper marks bKash order paid) MUST be rejected
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder({
        paymentMethod: 'bkash',
        paymentStatus: 'paid',
        status: 'confirmed',
      }),
      source: 'storefront_checkout',
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, false, 'Customer marking paymentStatus=paid must be rejected');
    if (!res.ok) assert.equal(res.code, 'FORGED_PAYMENT_STATUS');
    passed++;
  }

  // Test 11: Forged advancePaidAmount / verifiedTransactionId MUST be rejected
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder({
        paymentMethod: 'cod',
        paymentStatus: 'unpaid',
        status: 'confirmed',
        verifiedTransactionId: 'FAKE-TRX-999',
      }),
      source: 'storefront_checkout',
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, false, 'Customer injecting verifiedTransactionId must be rejected');
    if (!res.ok) assert.equal(res.code, 'FORGED_PAYMENT_CONFIRMATION');
    passed++;
  }

  // Test 12: Unauthenticated shopper spoofing source='admin_manual' MUST be rejected with 403
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder({
        subtotal: 1,
        deliveryCharge: 0,
        totalAmount: 1,
        items: [
          {
            productId: 'prod-botanical-serum',
            sku: 'ORL-SER-01',
            name: 'ORLIVA Botanical Glow Serum',
            brand: 'ORLIVA',
            imageUrl: 'https://example.com/serum.jpg',
            quantity: 1,
            unitPrice: 1,
            unitPurchasePrice: 1100,
            lineTotal: 1,
          },
        ],
      }),
      source: 'admin_manual',
      isStaffVerified: false,
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, false, 'Unauthenticated admin_manual spoofing must be blocked');
    if (!res.ok) {
      assert.equal(res.status, 403);
      assert.equal(res.code, 'STAFF_AUTH_REQUIRED');
    }
    passed++;
  }

  // Test 13: Verified staff creating an admin_manual order with custom price succeeds
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder({
        subtotal: 1900,
        deliveryCharge: 0,
        totalAmount: 1900,
        items: [
          {
            productId: 'prod-botanical-serum',
            sku: 'ORL-SER-01',
            name: 'ORLIVA Botanical Glow Serum',
            brand: 'ORLIVA',
            imageUrl: 'https://example.com/serum.jpg',
            quantity: 1,
            unitPrice: 1900,
            unitPurchasePrice: 1100,
            lineTotal: 1900,
          },
        ],
      }),
      source: 'admin_manual',
      isStaffVerified: true,
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, true, 'Verified staff creating admin_manual order must succeed');
    passed++;
  }

  // Test 14: Free delivery threshold honored automatically (subtotal >= 2500 -> deliveryCharge 0)
  {
    const res = validateAndPersistOrder({
      order: createBaseOrder({
        subtotal: 4200,
        deliveryCharge: 0,
        totalAmount: 4200,
        items: [
          {
            productId: 'prod-botanical-serum',
            sku: 'ORL-SER-01',
            name: 'ORLIVA Botanical Glow Serum',
            brand: 'ORLIVA',
            imageUrl: 'https://example.com/serum.jpg',
            quantity: 2,
            unitPrice: 2100,
            unitPurchasePrice: 1100,
            lineTotal: 4200,
          },
        ],
      }),
      source: 'storefront_checkout',
      authoritative: AUTHORITATIVE_CATALOG,
      skipPersist: true,
    });
    assert.equal(res.ok, true, 'Free delivery threshold order must succeed with deliveryCharge 0');
    passed++;
  }

  console.log(`✅ All ${passed}/${passed} server-side order pricing, inventory & payment anti-tampering tests passed.`);
}

runOrderSecurityTests();
