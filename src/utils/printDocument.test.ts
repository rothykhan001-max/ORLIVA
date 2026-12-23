import test from 'node:test';
import assert from 'node:assert/strict';
import type { Order, VerificationCode } from '../types/orliva';
import {
  buildInvoicePrintHtml,
  buildQrLabelSheetPrintHtml,
  buildShippingLabelPrintHtml,
  escapeHtml,
  formatPdfBDT,
} from './printDocument';

const sampleOrder: Order = {
  id: 'ord-test-1',
  orderNumber: 'ORL-20261213-9001',
  userId: 'user-1',
  customerId: 'cust-1',
  customerName: 'Nusrat <Jahan> & Co.',
  phone: '01711223344',
  district: 'Dhaka',
  upazila: 'Gulshan',
  address: 'House 12, Road 45',
  deliveryMethod: 'inside_dhaka',
  paymentMethod: 'cod',
  paymentStatus: 'unpaid',
  status: 'confirmed',
  subtotal: 2450,
  discount: 245,
  deliveryCharge: 70,
  totalAmount: 2275,
  cogsTotal: 1400,
  couponCode: 'ORLIVA10',
  courierName: 'steadfast',
  courierTrackingId: 'SF-998877',
  items: [
    {
      productId: 'p1',
      sku: 'ORL-SER-01',
      name: '24K Botanical Glow Serum',
      brand: 'ORLIVA',
      imageUrl: '/img.png',
      quantity: 1,
      unitPrice: 2450,
      unitPurchasePrice: 1400,
      lineTotal: 2450,
    },
  ],
  activityLog: [],
  createdAt: '2026-12-13T10:00:00.000Z',
  updatedAt: '2026-12-13T10:00:00.000Z',
};

test('formatPdfBDT formats ASCII-safe currency strings', () => {
  assert.equal(formatPdfBDT(2275), 'BDT 2,275');
  assert.equal(formatPdfBDT(0), 'BDT 0');
  assert.equal(formatPdfBDT(Number.NaN), 'BDT 0');
});

test('escapeHtml neutralizes HTML tags and special characters', () => {
  assert.equal(escapeHtml('<script>"test" & \'x\'</script>'), '&lt;script&gt;&quot;test&quot; &amp; &#39;x&#39;&lt;/script&gt;');
});

test('buildInvoicePrintHtml includes escaped customer details, items, and totals', () => {
  const html = buildInvoicePrintHtml(sampleOrder);
  assert.ok(html.includes('ORL-20261213-9001'));
  assert.ok(html.includes('Nusrat &lt;Jahan&gt; &amp; Co.'));
  assert.ok(!html.includes('<Jahan>'));
  assert.ok(html.includes('24K Botanical Glow Serum'));
  assert.ok(html.includes('ORLIVA10'));
  assert.ok(html.includes('2,275'));
});

test('buildShippingLabelPrintHtml renders courier tracking and COD amount', () => {
  const html = buildShippingLabelPrintHtml(sampleOrder);
  assert.ok(html.includes('SF-998877'));
  assert.ok(html.includes('COD: ৳2,275'));

  const paidHtml = buildShippingLabelPrintHtml({ ...sampleOrder, paymentStatus: 'paid' });
  assert.ok(paidHtml.includes('PAID (৳0)'));
});

test('buildQrLabelSheetPrintHtml renders QR image tags and serial metadata', () => {
  const codes: VerificationCode[] = [
    {
      id: 'vc-1',
      code: 'ORL-AUTH-2026-A1B2',
      productId: 'p1',
      productName: '24K Botanical Glow Serum',
      productImage: '/img.png',
      sku: 'ORL-SER-01',
      batchNumber: 'ORL-B2612',
      scanCount: 0,
      flaggedSuspicious: false,
      createdAt: '2026-12-13T10:00:00.000Z',
    },
  ];
  const html = buildQrLabelSheetPrintHtml(codes, {
    'ORL-AUTH-2026-A1B2': 'data:image/png;base64,AAAA',
  });
  assert.ok(html.includes('ORL-AUTH-2026-A1B2'));
  assert.ok(html.includes('data:image/png;base64,AAAA'));
  assert.ok(html.includes('ORL-B2612'));
});
