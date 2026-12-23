import type {
  AdminPermission,
  AdminRole,
  Coupon,
  Customer,
  CustomerType,
  DateFilterPreset,
  DeliveryMethod,
  ExpenseRecord,
  Language,
  Order,
  OrderItem,
  OrderStatus,
  PaymentRecord,
  Product,
  PurchaseOrder,
  StockMovement,
  Supplier,
  VerificationCode,
} from '../types/orliva.ts';

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBanglaDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] ?? d);
}

export function formatBDT(amount: number, lang: Language = 'en'): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const formatted = safe.toLocaleString('en-US');
  return lang === 'bn' ? `৳${toBanglaDigits(formatted)}` : `৳${formatted}`;
}

const BANGLA_TO_ASCII: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function normalizeBdPhone(phone: string): string {
  const ascii = String(phone || '').replace(/[০-৯]/g, (d) => BANGLA_TO_ASCII[d] ?? d);
  let digits = ascii.replace(/[^\d]/g, '');
  if (digits.startsWith('00880')) {
    digits = digits.slice(5);
  } else if (digits.startsWith('880')) {
    digits = digits.slice(3);
  }
  if (digits.startsWith('0') && digits.length > 11) {
    digits = digits.slice(1);
  }
  if (digits.length === 10 && /^1[3-9]\d{8}$/.test(digits)) {
    return `0${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('01')) {
    return digits;
  }
  return digits;
}

export function isValidBdPhone(phone: string): boolean {
  const normalized = normalizeBdPhone(phone);
  return /^01[3-9]\d{8}$/.test(normalized);
}

export function getEffectiveProductPrice(product: Pick<Product, 'sellingPrice' | 'discountPrice'>): number {
  if (
    typeof product.discountPrice === 'number' &&
    product.discountPrice > 0 &&
    product.discountPrice < product.sellingPrice
  ) {
    return product.discountPrice;
  }
  return product.sellingPrice;
}

export function getDeliveryCharge(
  method: DeliveryMethod,
  subtotal: number,
  rates?: { inside?: number; outside?: number; express?: number; freeThreshold?: number }
): number {
  const threshold = rates?.freeThreshold ?? 5000;
  if (threshold > 0 && subtotal >= threshold && method !== 'express_dhaka') {
    return 0;
  }
  const inside = rates?.inside ?? 70;
  const outside = rates?.outside ?? 130;
  const express = rates?.express ?? 140;
  switch (method) {
    case 'inside_dhaka':
      return inside;
    case 'express_dhaka':
      return express;
    case 'outside_dhaka':
      return outside;
    default:
      return inside;
  }
}

export interface OrderPricingResult {
  subtotal: number;
  discount: number;
  deliveryCharge: number;
  totalAmount: number;
  cogsTotal: number;
  appliedCouponCode?: string;
  couponError?: string;
}

export function calculateOrderTotals(
  items: OrderItem[],
  deliveryMethod: DeliveryMethod,
  coupon?: Coupon | null,
  now: Date = new Date(),
  rates?: { inside?: number; outside?: number; express?: number; freeThreshold?: number }
): OrderPricingResult {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const cogsTotal = items.reduce((sum, item) => sum + item.unitPurchasePrice * item.quantity, 0);
  let deliveryCharge = getDeliveryCharge(deliveryMethod, subtotal, rates);
  let discount = 0;
  let appliedCouponCode: string | undefined;
  let couponError: string | undefined;

  if (coupon) {
    const expired = coupon.expiresAt ? new Date(coupon.expiresAt).getTime() < now.getTime() : false;
    if (!coupon.active || expired) {
      couponError = 'This coupon is no longer active.';
    } else if (subtotal < coupon.minOrderAmount) {
      couponError = `Minimum order of ৳${coupon.minOrderAmount.toLocaleString()} required for ${coupon.code}.`;
    } else {
      appliedCouponCode = coupon.code;
      if (coupon.type === 'percentage') {
        discount = Math.round((subtotal * coupon.value) / 100);
      } else if (coupon.type === 'fixed') {
        discount = Math.min(subtotal, Math.round(coupon.value));
      } else if (coupon.type === 'free_delivery') {
        deliveryCharge = 0;
      }
    }
  }

  const totalAmount = Math.max(0, subtotal - discount + deliveryCharge);
  return {
    subtotal,
    discount,
    deliveryCharge,
    totalAmount,
    cogsTotal,
    appliedCouponCode,
    couponError,
  };
}

export function generateUniqueOrderNumber(
  existingOrdersOrCount: number | string[],
  now: Date = new Date()
): string {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const prefix = `ORL-${yyyy}${mm}${dd}-`;

  if (typeof existingOrdersOrCount === 'number') {
    const seq = String(existingOrdersOrCount + 1001).padStart(4, '0');
    return `${prefix}${seq}`;
  }

  let maxSeq = 1000;
  for (const num of existingOrdersOrCount) {
    if (num.startsWith(prefix)) {
      const parsed = Number(num.slice(prefix.length));
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }
  const existingSet = new Set(existingOrdersOrCount);
  let nextSeq = maxSeq + 1;
  let candidate = `${prefix}${String(nextSeq).padStart(4, '0')}`;
  while (existingSet.has(candidate)) {
    nextSeq += 1;
    candidate = `${prefix}${String(nextSeq).padStart(4, '0')}`;
  }
  return candidate;
}

export function detectDuplicateOrder(
  existingOrders: Order[],
  candidate: {
    phone: string;
    items: Array<{ productId: string; quantity: number }>;
    totalAmount: number;
  },
  nowMs: number = Date.now(),
  windowMs = 60_000
): Order | null {
  const normPhone = normalizeBdPhone(candidate.phone);
  const itemSig = [...candidate.items]
    .sort((a, b) => a.productId.localeCompare(b.productId))
    .map((i) => `${i.productId}:${i.quantity}`)
    .join('|');

  for (const order of existingOrders) {
    if (order.status === 'cancelled') continue;
    const orderMs = new Date(order.createdAt).getTime();
    if (Number.isNaN(orderMs) || Math.abs(nowMs - orderMs) > windowMs) continue;
    if (normalizeBdPhone(order.phone) !== normPhone) continue;
    if (Math.round(order.totalAmount) !== Math.round(candidate.totalAmount)) continue;
    const existingSig = [...order.items]
      .sort((a, b) => a.productId.localeCompare(b.productId))
      .map((i) => `${i.productId}:${i.quantity}`)
      .join('|');
    if (existingSig === itemSig) {
      return order;
    }
  }
  return null;
}

export function generateUniqueVerificationCodeBatch(
  product: Pick<Product, 'id' | 'name' | 'imageUrl' | 'sku' | 'batchNumber'>,
  batchNumber: string,
  count: number,
  existingCodes: string[],
  now: Date = new Date()
): VerificationCode[] {
  const safeCount = Math.min(Math.max(1, Math.floor(count)), 50);
  const nowIso = now.toISOString();
  const year = now.getFullYear();
  const skuToken = (product.sku.replace(/[^A-Z0-9]/gi, '').slice(-4) || 'ORLV').toUpperCase();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const used = new Set(existingCodes.map((c) => c.toUpperCase()));
  const created: VerificationCode[] = [];

  const randomToken = (len: number): string => {
    const bytes = new Uint8Array(len);
    if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
      globalThis.crypto.getRandomValues(bytes);
    } else {
      for (let j = 0; j < len; j++) bytes[j] = Math.floor(Math.random() * 256);
    }
    let out = '';
    for (let j = 0; j < len; j++) {
      out += alphabet[bytes[j] % alphabet.length];
    }
    return out;
  };

  for (let i = 0; i < safeCount; i++) {
    let code = '';
    let attempts = 0;
    do {
      const seq = String(used.size + 1).padStart(4, '0');
      code = `ORL-${skuToken}-${year}-${seq}${randomToken(4)}`;
      attempts += 1;
    } while (used.has(code.toUpperCase()) && attempts < 20);
    used.add(code.toUpperCase());

    created.push({
      id: code,
      code,
      productId: product.id,
      productName: product.name,
      productImage: product.imageUrl,
      sku: product.sku,
      batchNumber: batchNumber || product.batchNumber,
      scanCount: 0,
      flaggedSuspicious: false,
      createdAt: nowIso,
    });
  }

  return created;
}

export interface StockMutationResult {
  ok: boolean;
  error?: string;
  updatedProduct?: Product;
  movement?: StockMovement;
}

export function applyStockIn(
  product: Product,
  params: {
    quantity: number;
    purchasePrice: number;
    supplierName: string;
    batchNumber: string;
    performedBy: string;
    expiryDate?: string;
    nowIso?: string;
  }
): StockMutationResult {
  if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
    return { ok: false, error: 'Stock-in quantity must be greater than zero.' };
  }
  if (!Number.isFinite(params.purchasePrice) || params.purchasePrice < 0) {
    return { ok: false, error: 'Purchase price cannot be negative.' };
  }
  const nowIso = params.nowIso || new Date().toISOString();
  const previousStock = product.currentStock;
  const newStock = previousStock + params.quantity;

  const updatedProduct: Product = {
    ...product,
    currentStock: newStock,
    purchasePrice: params.purchasePrice,
    supplierName: params.supplierName || product.supplierName,
    batchNumber: params.batchNumber || product.batchNumber,
    expiryDate: params.expiryDate || product.expiryDate,
    updatedAt: nowIso,
  };

  const movement: StockMovement = {
    id: `sm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    type: 'stock_in',
    quantityDelta: params.quantity,
    previousStock,
    newStock,
    unitPurchasePrice: params.purchasePrice,
    batchNumber: params.batchNumber,
    supplierName: params.supplierName,
    reason: `Stock purchase from ${params.supplierName} (Batch ${params.batchNumber})`,
    performedBy: params.performedBy,
    createdAt: nowIso,
  };

  return { ok: true, updatedProduct, movement };
}

export interface ProductStockBreakdown {
  productId: string;
  sku: string;
  physicalStock: number;
  reservedStock: number;
  availableStock: number;
  legacyPreDeductedReserved: number;
  latestLedgerStock: number | null;
  hasLedgerDiscrepancy: boolean;
}

const INACTIVE_RESERVATION_ORDER_STATUSES = new Set<OrderStatus>([
  'cancelled',
  'returned',
  'payment_failed',
  'delivered',
]);

/**
 * Single source of truth stock breakdown for a product:
 * - Physical Stock (On Hand): authoritative `product.currentStock` from Firestore `/products/{productId}`
 * - Reserved Stock: active un-deducted reserved orders (`stockReserved === true && !stockDeducted`)
 * - Available Stock: `Math.max(0, physicalStock - reservedStock)`
 *
 * Historical orders that previously deducted stock at reservation time (`stockReserved && stockDeducted && !stockFinalized`)
 * are tracked separately in `legacyPreDeductedReserved` so they are never double-subtracted.
 */
export function getProductStockBreakdown(
  product: Product,
  orders: Order[] = [],
  stockMovements: StockMovement[] = []
): ProductStockBreakdown {
  const physicalStock = Number.isFinite(Number(product.currentStock))
    ? Math.round(Number(product.currentStock))
    : 0;

  let reservedStock = 0;
  let legacyPreDeductedReserved = 0;

  for (const order of orders) {
    if (!order || INACTIVE_RESERVATION_ORDER_STATUSES.has(order.status)) continue;
    const isUnDeductedReservation =
      Boolean(order.stockReserved) && !order.stockDeducted && !order.stockFinalized;
    const isLegacyPreDeductedReservation =
      Boolean(order.stockReserved) && Boolean(order.stockDeducted) && !order.stockFinalized;

    if (!isUnDeductedReservation && !isLegacyPreDeductedReservation) continue;

    for (const item of order.items || []) {
      if (item.productId !== product.id) continue;
      const qty = Math.max(0, Math.round(Number(item.quantity) || 0));
      if (isUnDeductedReservation) {
        reservedStock += qty;
      } else if (isLegacyPreDeductedReservation) {
        legacyPreDeductedReserved += qty;
      }
    }
  }

  let latestLedgerStock: number | null = null;
  let latestLedgerTime = '';
  for (const mov of stockMovements) {
    if (mov.productId !== product.id) continue;
    const ts = mov.createdAt || '';
    if (latestLedgerStock === null || ts > latestLedgerTime) {
      latestLedgerStock = Math.round(Number(mov.newStock) || 0);
      latestLedgerTime = ts;
    }
  }

  const availableStock = Math.max(0, physicalStock - reservedStock);
  const hasLedgerDiscrepancy =
    latestLedgerStock !== null && latestLedgerStock !== physicalStock;

  return {
    productId: product.id,
    sku: product.sku,
    physicalStock,
    reservedStock,
    availableStock,
    legacyPreDeductedReserved,
    latestLedgerStock,
    hasLedgerDiscrepancy,
  };
}

export function buildStockBreakdownMap(
  products: Product[],
  orders: Order[] = [],
  stockMovements: StockMovement[] = []
): Map<string, ProductStockBreakdown> {
  const map = new Map<string, ProductStockBreakdown>();
  for (const product of products) {
    map.set(product.id, getProductStockBreakdown(product, orders, stockMovements));
  }
  return map;
}

/**
 * Sets a product's exact verified physical warehouse stock quantity without altering prices, SKUs, or images,
 * and produces an immutable ledger entry capturing the exact delta.
 */
export function applyPhysicalStockReconciliation(
  product: Product,
  params: {
    targetPhysicalStock: number;
    reason?: string;
    performedBy: string;
    nowIso?: string;
  }
): StockMutationResult {
  const target = Math.round(Number(params.targetPhysicalStock));
  if (!Number.isFinite(target) || target < 0) {
    return { ok: false, error: 'Physical stock count must be a non-negative whole number.' };
  }
  const previousStock = Number.isFinite(Number(product.currentStock))
    ? Math.round(Number(product.currentStock))
    : 0;
  const delta = target - previousStock;
  const nowIso = params.nowIso || new Date().toISOString();
  const cleanReason =
    (params.reason || '').trim().length >= 3
      ? params.reason!.trim()
      : `Physical warehouse count reconciliation (${previousStock} -> ${target})`;

  const updatedProduct: Product = {
    ...product,
    currentStock: target,
    updatedAt: nowIso,
  };

  if (delta === 0) {
    return { ok: true, updatedProduct };
  }

  const movement: StockMovement = {
    id: `sm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    type: 'adjustment',
    quantityDelta: delta,
    previousStock,
    newStock: target,
    reason: cleanReason,
    performedBy: params.performedBy,
    createdAt: nowIso,
  };

  return { ok: true, updatedProduct, movement };
}

export function deductStockForOrder(
  product: Product,
  quantity: number,
  orderId: string,
  performedBy: string,
  options?: { allowNegativeOverride?: boolean; nowIso?: string }
): StockMutationResult {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, error: 'Deduction quantity must be positive.' };
  }
  const previousStock = product.currentStock;
  const newStock = previousStock - quantity;

  if (newStock < 0 && !options?.allowNegativeOverride) {
    return {
      ok: false,
      error: `Insufficient stock for ${product.name} (${previousStock} available, ${quantity} requested). Negative stock requires explicit Super Admin authorization.`,
    };
  }

  const nowIso = options?.nowIso || new Date().toISOString();
  const updatedProduct: Product = {
    ...product,
    currentStock: newStock,
    updatedAt: nowIso,
  };

  const movement: StockMovement = {
    id: `sm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    type: 'order_deduction',
    quantityDelta: -quantity,
    previousStock,
    newStock,
    orderId,
    reason: options?.allowNegativeOverride && newStock < 0
      ? `Order ${orderId} stock deduction (Admin negative-stock override)`
      : `Order ${orderId} confirmed stock deduction`,
    performedBy,
    createdAt: nowIso,
  };

  return { ok: true, updatedProduct, movement };
}

export function restoreStockForOrder(
  product: Product,
  quantity: number,
  orderId: string,
  reasonType: 'cancel_restore' | 'return_restore',
  performedBy: string,
  nowIso: string = new Date().toISOString()
): StockMutationResult {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, error: 'Restore quantity must be positive.' };
  }
  const previousStock = product.currentStock;
  const newStock = previousStock + quantity;

  const updatedProduct: Product = {
    ...product,
    currentStock: newStock,
    updatedAt: nowIso,
  };

  const movement: StockMovement = {
    id: `sm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    type: reasonType,
    quantityDelta: quantity,
    previousStock,
    newStock,
    orderId,
    reason:
      reasonType === 'cancel_restore'
        ? `Stock restored due to cancelled order ${orderId}`
        : `Stock restored due to returned order ${orderId}`,
    performedBy,
    createdAt: nowIso,
  };

  return { ok: true, updatedProduct, movement };
}

export function applyStockOutOrAdjust(
  product: Product,
  params: {
    direction: 'out' | 'in';
    quantity: number;
    reason: string;
    performedBy: string;
    allowNegativeOverride?: boolean;
    nowIso?: string;
  }
): StockMutationResult {
  if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
    return { ok: false, error: 'Adjustment quantity must be greater than zero.' };
  }
  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    return { ok: false, error: 'Please provide a clear reason (at least 3 characters).' };
  }
  const delta = params.direction === 'out' ? -Math.round(params.quantity) : Math.round(params.quantity);
  const previousStock = product.currentStock;
  const newStock = previousStock + delta;

  if (newStock < 0 && !params.allowNegativeOverride) {
    return {
      ok: false,
      error: `Cannot stock-out ${params.quantity} unit(s) of ${product.name} (${previousStock} available). Enable Super Admin negative-stock override if intentional.`,
    };
  }

  const nowIso = params.nowIso || new Date().toISOString();
  const updatedProduct: Product = {
    ...product,
    currentStock: newStock,
    updatedAt: nowIso,
  };

  const movement: StockMovement = {
    id: `sm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    type: 'adjustment',
    quantityDelta: delta,
    previousStock,
    newStock,
    reason:
      params.allowNegativeOverride && newStock < 0
        ? `${cleanReason} (Super Admin negative-stock override)`
        : cleanReason,
    performedBy: params.performedBy,
    createdAt: nowIso,
  };

  return { ok: true, updatedProduct, movement };
}

export function classifyCustomer(
  totalOrders: number,
  totalSpending: number,
  existingType?: CustomerType
): CustomerType {
  // Never automatically mark a customer high_risk; preserve manual admin classification if already set.
  if (existingType === 'high_risk') return 'high_risk';
  if (totalSpending >= 15000 || totalOrders >= 6) return 'vip';
  if (totalOrders >= 3) return 'regular';
  if (totalOrders === 2) return 'repeat';
  return 'new';
}

export function upsertCustomerFromOrder(
  customers: Customer[],
  order: {
    userId?: string;
    customerName: string;
    phone: string;
    altPhone?: string;
    email?: string;
    address: string;
    district: string;
    totalAmount: number;
    createdAt: string;
  }
): { customer: Customer; isReturning: boolean } {
  const normalizedPhone = normalizeBdPhone(order.phone);
  const existing = customers.find((c) => normalizeBdPhone(c.phone) === normalizedPhone);

  if (existing) {
    const nextOrders = existing.totalOrders + 1;
    const nextSpending = existing.totalSpending + order.totalAmount;
    const updated: Customer = {
      ...existing,
      fullName: order.customerName || existing.fullName,
      altPhone: order.altPhone || existing.altPhone,
      email: order.email || existing.email,
      address: order.address || existing.address,
      district: order.district || existing.district,
      totalOrders: nextOrders,
      totalSpending: nextSpending,
      customerType: classifyCustomer(nextOrders, nextSpending, existing.customerType),
      lastPurchaseDate: order.createdAt,
      updatedAt: order.createdAt,
    };
    return { customer: updated, isReturning: true };
  }

  const created: Customer = {
    id: `cust-${normalizedPhone}`,
    userId: order.userId,
    fullName: order.customerName,
    phone: normalizedPhone,
    altPhone: order.altPhone,
    email: order.email,
    address: order.address,
    district: order.district,
    totalOrders: 1,
    deliveredOrders: 0,
    cancelledOrders: 0,
    returnedOrders: 0,
    totalSpending: order.totalAmount,
    customerType: classifyCustomer(1, order.totalAmount),
    firstPurchaseDate: order.createdAt,
    lastPurchaseDate: order.createdAt,
    createdAt: order.createdAt,
    updatedAt: order.createdAt,
  };
  return { customer: created, isReturning: false };
}

export interface FinancialSummary {
  grossSales: number;
  refundsTotal: number;
  netSales: number;
  cogsTotal: number;
  grossProfit: number;
  operatingExpenses: number;
  finalizedOperatingExpenses: number;
  estimatedNetProfit: number;
  finalizedNetProfit: number;
  expensesByCategory: Record<string, number>;
  productProfitList: Array<{
    productId: string;
    name: string;
    unitsSold: number;
    revenue: number;
    cogs: number;
    grossProfit: number;
  }>;
  categoryProfitList: Array<{
    category: string;
    revenue: number;
    cogs: number;
    grossProfit: number;
  }>;
}

export function calculateFinancialSummary(
  orders: Order[],
  expenses: ExpenseRecord[],
  products: Product[]
): FinancialSummary {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const nonCancelledOrders = orders.filter(
    (o) =>
      o.status !== 'cancelled' &&
      o.status !== 'awaiting_payment' &&
      o.status !== 'awaiting_payment_verification' &&
      o.status !== 'payment_failed' &&
      o.paymentStatus !== 'pending_verification' &&
      o.paymentStatus !== 'rejected'
  );
  const refundedOrders = nonCancelledOrders.filter(
    (o) => o.paymentStatus === 'refunded' || o.status === 'returned'
  );
  const activeOrders = nonCancelledOrders.filter(
    (o) => o.status !== 'returned' && o.paymentStatus !== 'refunded'
  );

  // Gross Sales includes all non-cancelled orders; Net Sales deducts returns/refunds once (never double-subtracted)
  const grossSales = nonCancelledOrders.reduce((s, o) => s + (o.subtotal - o.discount), 0);
  const orderRefunds = refundedOrders.reduce((s, o) => s + (o.subtotal - o.discount), 0);
  const recordedExpenseRefunds = expenses
    .filter((e) => e.category === 'refunds')
    .reduce((s, e) => s + e.amount, 0);
  const refundsTotal = Math.max(orderRefunds, recordedExpenseRefunds);

  const getOrderCogs = (o: Order): number => {
    if (typeof o.cogsTotal === 'number' && o.cogsTotal > 0) {
      return o.cogsTotal;
    }
    return (o.items || []).reduce((sum, item) => {
      const unitCost =
        item.unitPurchasePrice > 0
          ? item.unitPurchasePrice
          : productMap.get(item.productId)?.purchasePrice ?? 0;
      return sum + unitCost * item.quantity;
    }, 0);
  };

  const netSales = Math.max(0, grossSales - orderRefunds);
  const cogsTotal = activeOrders.reduce((s, o) => s + getOrderCogs(o), 0);
  const grossProfit = netSales - cogsTotal;

  // Operating expenses exclude product_purchase (in COGS) and refunds already accounted for via orderRefunds
  const operatingExpenseItems = expenses.filter(
    (e) => e.category !== 'product_purchase' && e.category !== 'refunds'
  );
  const unlinkedManualRefundExpense = Math.max(0, recordedExpenseRefunds - orderRefunds);
  const unlinkedFinalizedRefundExpense = Math.max(
    0,
    expenses
      .filter((e) => e.category === 'refunds' && e.finalized)
      .reduce((s, e) => s + e.amount, 0) - orderRefunds
  );
  const operatingExpenses =
    operatingExpenseItems.reduce((s, e) => s + e.amount, 0) + unlinkedManualRefundExpense;
  const finalizedOperatingExpenses =
    operatingExpenseItems.filter((e) => e.finalized).reduce((s, e) => s + e.amount, 0) +
    unlinkedFinalizedRefundExpense;

  const deliveredOrders = orders.filter(
    (o) => o.status === 'delivered' && o.paymentStatus !== 'refunded'
  );
  const finalizedNetSales = deliveredOrders.reduce((s, o) => s + (o.subtotal - o.discount), 0);
  const finalizedCogs = deliveredOrders.reduce((s, o) => s + getOrderCogs(o), 0);

  const estimatedNetProfit = grossProfit - operatingExpenses;
  const finalizedNetProfit = finalizedNetSales - finalizedCogs - finalizedOperatingExpenses;

  const expensesByCategory: Record<string, number> = {};
  for (const exp of expenses) {
    expensesByCategory[exp.category] = (expensesByCategory[exp.category] || 0) + exp.amount;
  }

  const productStats = new Map<
    string,
    { productId: string; name: string; unitsSold: number; revenue: number; cogs: number }
  >();
  const categoryStats = new Map<string, { category: string; revenue: number; cogs: number }>();

  for (const order of activeOrders) {
    for (const item of order.items) {
      const revenue = item.unitPrice * item.quantity;
      const unitCost =
        item.unitPurchasePrice > 0
          ? item.unitPurchasePrice
          : productMap.get(item.productId)?.purchasePrice ?? 0;
      const cogs = unitCost * item.quantity;

      const existingProd = productStats.get(item.productId) || {
        productId: item.productId,
        name: item.name,
        unitsSold: 0,
        revenue: 0,
        cogs: 0,
      };
      existingProd.unitsSold += item.quantity;
      existingProd.revenue += revenue;
      existingProd.cogs += cogs;
      productStats.set(item.productId, existingProd);

      const category = productMap.get(item.productId)?.category || 'Uncategorized';
      const existingCat = categoryStats.get(category) || { category, revenue: 0, cogs: 0 };
      existingCat.revenue += revenue;
      existingCat.cogs += cogs;
      categoryStats.set(category, existingCat);
    }
  }

  return {
    grossSales,
    refundsTotal,
    netSales,
    cogsTotal,
    grossProfit,
    operatingExpenses,
    finalizedOperatingExpenses,
    estimatedNetProfit,
    finalizedNetProfit,
    expensesByCategory,
    productProfitList: Array.from(productStats.values())
      .map((p) => ({ ...p, grossProfit: p.revenue - p.cogs }))
      .sort((a, b) => b.grossProfit - a.grossProfit),
    categoryProfitList: Array.from(categoryStats.values())
      .map((c) => ({ ...c, grossProfit: c.revenue - c.cogs }))
      .sort((a, b) => b.grossProfit - a.grossProfit),
  };
}

export interface InventoryHealthSummary {
  totalPurchaseCostValue: number;
  totalRetailValue: number;
  totalUnitsRemaining: number;
  totalUnitsSold: number;
  soldByProductId: Record<string, number>;
  totalPhysicalUnits: number;
  totalReservedUnits: number;
  totalAvailableUnits: number;
  lowStockProducts: Product[];
  outOfStockProducts: Product[];
  expiredProducts: Product[];
  nearExpiryProducts: Product[];
  discrepancyProducts: ProductStockBreakdown[];
}

export function getInventoryHealth(
  products: Product[],
  stockMovements: StockMovement[],
  now: Date = new Date(),
  orders: Order[] = []
): InventoryHealthSummary {
  const nowMs = now.getTime();
  const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000;

  let totalPurchaseCostValue = 0;
  let totalRetailValue = 0;
  let totalUnitsRemaining = 0;
  let totalPhysicalUnits = 0;
  let totalReservedUnits = 0;
  let totalAvailableUnits = 0;
  const lowStockProducts: Product[] = [];
  const outOfStockProducts: Product[] = [];
  const expiredProducts: Product[] = [];
  const nearExpiryProducts: Product[] = [];
  const discrepancyProducts: ProductStockBreakdown[] = [];

  for (const p of products) {
    const breakdown = getProductStockBreakdown(p, orders, stockMovements);
    const physicalQty = Math.max(0, breakdown.physicalStock);
    totalPurchaseCostValue += physicalQty * p.purchasePrice;
    totalRetailValue += physicalQty * p.sellingPrice;
    totalUnitsRemaining += physicalQty;
    totalPhysicalUnits += physicalQty;
    totalReservedUnits += breakdown.reservedStock;
    totalAvailableUnits += breakdown.availableStock;

    if (breakdown.hasLedgerDiscrepancy) {
      discrepancyProducts.push(breakdown);
    }

    if (breakdown.availableStock <= 0) {
      outOfStockProducts.push(p);
    } else if (breakdown.availableStock <= p.minStockAlert) {
      lowStockProducts.push(p);
    }

    if (p.expiryDate) {
      const expMs = new Date(p.expiryDate).getTime();
      if (!Number.isNaN(expMs)) {
        if (expMs < nowMs) {
          expiredProducts.push(p);
        } else if (expMs - nowMs <= ninetyDaysMs) {
          nearExpiryProducts.push(p);
        }
      }
    }
  }

  let totalUnitsSold = 0;
  const soldByProductId: Record<string, number> = {};
  for (const m of stockMovements) {
    if (m.type === 'order_deduction') {
      const units = Math.abs(m.quantityDelta);
      totalUnitsSold += units;
      soldByProductId[m.productId] = (soldByProductId[m.productId] || 0) + units;
    }
  }

  return {
    totalPurchaseCostValue,
    totalRetailValue,
    totalUnitsRemaining,
    totalUnitsSold,
    soldByProductId,
    totalPhysicalUnits,
    totalReservedUnits,
    totalAvailableUnits,
    lowStockProducts,
    outOfStockProducts,
    expiredProducts,
    nearExpiryProducts,
    discrepancyProducts,
  };
}

export interface VerificationResult {
  status: 'verified_first' | 'verified_duplicate' | 'invalid';
  message: string;
  disclaimer: string;
  record?: VerificationCode;
  updatedRecord?: VerificationCode;
}

export const VERIFICATION_DISCLAIMER =
  'This verification confirms that the serial number is registered in ORLIVA’s sales inventory record. It does not represent an independent third-party manufacturer certification unless explicitly integrated with the brand manufacturer.';

export function evaluateVerificationScan(
  codes: VerificationCode[],
  rawInput: string,
  nowIso: string = new Date().toISOString()
): VerificationResult {
  const normalized = rawInput.trim().toUpperCase();
  if (!normalized) {
    return {
      status: 'invalid',
      message: 'Please enter a valid ORLIVA verification code.',
      disclaimer: VERIFICATION_DISCLAIMER,
    };
  }

  const record = codes.find((c) => c.code.toUpperCase() === normalized);
  if (!record) {
    return {
      status: 'invalid',
      message:
        'Unrecognized Verification Code — This code is not registered in the ORLIVA verification system. Please double-check the label or contact ORLIVA Customer Support.',
      disclaimer: VERIFICATION_DISCLAIMER,
    };
  }

  const nextScanCount = record.scanCount + 1;
  const isDuplicate = record.scanCount >= 1;
  const updatedRecord: VerificationCode = {
    ...record,
    scanCount: nextScanCount,
    flaggedSuspicious: isDuplicate || nextScanCount > 2,
    firstScannedAt: record.firstScannedAt || nowIso,
    lastScannedAt: nowIso,
  };

  if (isDuplicate) {
    return {
      status: 'verified_duplicate',
      message: `Duplicate Scan Alert — This code was previously verified (${record.scanCount} prior scan${record.scanCount === 1 ? '' : 's'}). If you did not scan it earlier, please contact ORLIVA Support immediately.`,
      disclaimer: VERIFICATION_DISCLAIMER,
      record,
      updatedRecord,
    };
  }

  return {
    status: 'verified_first',
    message: 'Authenticity Verified — This product is registered in the ORLIVA verification system.',
    disclaimer: VERIFICATION_DISCLAIMER,
    record,
    updatedRecord,
  };
}

export const ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  super_admin: [
    'view_dashboard',
    'manage_inventory',
    'manage_orders',
    'manage_customers',
    'manage_verification',
    'manage_couriers',
    'manage_payments',
    'manage_accounting',
    'manage_suppliers',
    'manage_marketing',
    'manage_reports',
    'manage_website',
    'manage_landing_page',
    'manage_notifications',
    'manage_settings_credentials',
    'manage_roles_audit',
  ],
  order_manager: [
    'view_dashboard',
    'manage_orders',
    'manage_customers',
    'manage_couriers',
    'manage_payments',
    'manage_reports',
    'manage_notifications',
  ],
  inventory_manager: [
    'view_dashboard',
    'manage_inventory',
    'manage_verification',
    'manage_suppliers',
    'manage_reports',
  ],
  accountant: [
    'view_dashboard',
    'manage_payments',
    'manage_accounting',
    'manage_suppliers',
    'manage_reports',
  ],
  customer_support: [
    'view_dashboard',
    'manage_orders',
    'manage_customers',
    'manage_verification',
    'manage_notifications',
  ],
};

export function hasPermission(role: AdminRole | null | undefined, permission: AdminPermission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function filterByDateRange<T extends { createdAt: string }>(
  items: T[],
  preset: DateFilterPreset,
  customStart?: string,
  customEnd?: string,
  now: Date = new Date()
): T[] {
  if (preset === 'all') return items;

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 24 * 60 * 60 * 1000;

  let minMs = 0;
  let maxMs = now.getTime() + dayMs;

  if (preset === 'today') {
    minMs = startOfToday;
  } else if (preset === 'yesterday') {
    minMs = startOfToday - dayMs;
    maxMs = startOfToday - 1;
  } else if (preset === 'last7') {
    minMs = startOfToday - 6 * dayMs;
  } else if (preset === 'last30') {
    minMs = startOfToday - 29 * dayMs;
  } else if (preset === 'last90') {
    minMs = startOfToday - 89 * dayMs;
  } else if (preset === 'custom') {
    minMs = customStart ? new Date(customStart).getTime() : 0;
    maxMs = customEnd ? new Date(customEnd).getTime() + dayMs - 1 : maxMs;
  }

  return items.filter((item) => {
    const t = new Date(item.createdAt).getTime();
    return !Number.isNaN(t) && t >= minMs && t <= maxMs;
  });
}

export function exportOrdersToCsv(orders: Order[]): string {
  const headers = [
    'Order Number',
    'Date',
    'Customer Name',
    'Phone',
    'District',
    'Upazila',
    'Status',
    'Payment Method',
    'Payment Status',
    'Courier',
    'Tracking ID',
    'Subtotal (BDT)',
    'Discount (BDT)',
    'Delivery (BDT)',
    'Total (BDT)',
  ];

  const escape = (val: string | number | undefined) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = orders.map((o) =>
    [
      o.orderNumber,
      o.createdAt.slice(0, 10),
      o.customerName,
      o.phone,
      o.district,
      o.upazila,
      o.status,
      o.paymentMethod,
      o.paymentStatus,
      o.courierName || '',
      o.courierTrackingId || '',
      o.subtotal,
      o.discount,
      o.deliveryCharge,
      o.totalAmount,
    ]
      .map(escape)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

function csvEscape(val: string | number | boolean | undefined | null): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsv(headers: string[], rows: Array<Array<string | number | boolean | undefined | null>>): string {
  return [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
}

export function downloadCsvFile(csv: string, filename: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportInventoryToCsv(products: Product[], orders: Order[] = []): string {
  return buildCsv(
    [
      'SKU',
      'Barcode',
      'Product Name',
      'Brand',
      'Category',
      'Supplier',
      'Batch Number',
      'Expiry Date',
      'Purchase Price (BDT)',
      'Selling Price (BDT)',
      'Regular Price (BDT)',
      'Physical Stock (On Hand)',
      'Reserved Stock',
      'Available Stock',
      'Min Stock Alert',
      'Cost Valuation (BDT)',
      'Retail Valuation (BDT)',
    ],
    products.map((p) => {
      const breakdown = getProductStockBreakdown(p, orders);
      return [
        p.sku,
        p.barcode,
        p.name,
        p.brand,
        p.category,
        p.supplierName,
        p.batchNumber,
        p.expiryDate,
        p.purchasePrice,
        p.sellingPrice,
        p.regularPrice,
        breakdown.physicalStock,
        breakdown.reservedStock,
        breakdown.availableStock,
        p.minStockAlert,
        Math.max(0, breakdown.physicalStock) * p.purchasePrice,
        Math.max(0, breakdown.physicalStock) * p.sellingPrice,
      ];
    })
  );
}

export function exportStockMovementsToCsv(movements: StockMovement[]): string {
  return buildCsv(
    [
      'Timestamp',
      'SKU',
      'Product Name',
      'Movement Type',
      'Quantity Delta',
      'Previous Stock',
      'New Stock',
      'Unit Purchase Price (BDT)',
      'Batch',
      'Supplier',
      'Order Ref',
      'Reason',
      'Performed By',
    ],
    movements.map((m) => [
      m.createdAt,
      m.sku,
      m.productName,
      m.type,
      m.quantityDelta,
      m.previousStock,
      m.newStock,
      m.unitPurchasePrice ?? '',
      m.batchNumber ?? '',
      m.supplierName ?? '',
      m.orderId ?? '',
      m.reason,
      m.performedBy,
    ])
  );
}

export function exportCustomersToCsv(customers: Customer[]): string {
  return buildCsv(
    [
      'Customer Name',
      'Phone',
      'Alt Phone',
      'Email',
      'District',
      'Address',
      'Segment',
      'Total Orders',
      'Delivered',
      'Cancelled',
      'Returned',
      'Total Spending (BDT)',
      'First Purchase',
      'Last Purchase',
      'Admin Note',
    ],
    customers.map((c) => [
      c.fullName,
      c.phone,
      c.altPhone ?? '',
      c.email ?? '',
      c.district,
      c.address,
      c.customerType,
      c.totalOrders,
      c.deliveredOrders,
      c.cancelledOrders,
      c.returnedOrders,
      c.totalSpending,
      c.firstPurchaseDate.slice(0, 10),
      c.lastPurchaseDate.slice(0, 10),
      c.manualRiskNote ?? '',
    ])
  );
}

export function exportExpensesToCsv(expenses: ExpenseRecord[]): string {
  return buildCsv(
    ['Date', 'Category', 'Title', 'Amount (BDT)', 'Accounting Status', 'Notes', 'Created By'],
    expenses.map((e) => [
      e.date,
      e.category,
      e.title,
      e.amount,
      e.finalized ? 'Finalized' : 'Estimated',
      e.notes ?? '',
      e.createdBy,
    ])
  );
}

export function exportPaymentsToCsv(payments: PaymentRecord[]): string {
  return buildCsv(
    ['Date', 'Order Number', 'Customer', 'Method', 'Amount (BDT)', 'Status', 'Transaction ID', 'Courier Settlement Ref'],
    payments.map((p) => [
      p.createdAt.slice(0, 10),
      p.orderNumber,
      p.customerName,
      p.method,
      p.amount,
      p.status,
      p.transactionId ?? '',
      p.courierSettlementRef ?? '',
    ])
  );
}

export function exportPnlToCsv(summary: FinancialSummary, periodLabel: string): string {
  const rows: Array<Array<string | number>> = [
    ['Section', 'Line Item', 'Amount (BDT)'],
    ['Period', periodLabel, ''],
    ['Summary', 'Gross Sales', summary.grossSales],
    ['Summary', 'Refunds & Returns', -summary.refundsTotal],
    ['Summary', 'Net Sales Revenue', summary.netSales],
    ['Summary', 'Cost of Goods Sold (COGS)', -summary.cogsTotal],
    ['Summary', 'Gross Profit', summary.grossProfit],
    ['Summary', 'Operating Expenses (All)', -summary.operatingExpenses],
    ['Summary', 'Operating Expenses (Finalized)', -summary.finalizedOperatingExpenses],
    ['Summary', 'Estimated Net Profit (All Active Orders)', summary.estimatedNetProfit],
    ['Summary', 'Finalized Net Profit (Delivered & Finalized)', summary.finalizedNetProfit],
    ['', '', ''],
    ['Product Breakdown', 'Product Name (Units Sold)', 'Gross Profit (BDT)'],
    ...summary.productProfitList.map((p) => [
      'Product',
      `${p.name} (${p.unitsSold} units, Rev ৳${p.revenue}, COGS ৳${p.cogs})`,
      p.grossProfit,
    ]),
  ];
  return rows.map((r) => r.map(csvEscape).join(',')).join('\n');
}

export function exportSuppliersToCsv(suppliers: Supplier[]): string {
  return buildCsv(
    ['Company Name', 'Contact Person', 'Phone', 'Address', 'Products Supplied', 'Total Purchases (BDT)', 'Outstanding Payable (BDT)'],
    suppliers.map((s) => [
      s.companyName,
      s.name,
      s.phone,
      s.address,
      s.productsSupplied,
      s.totalPurchaseAmount,
      s.outstandingPayment,
    ])
  );
}

export function exportPurchasesToCsv(purchases: PurchaseOrder[]): string {
  return buildCsv(
    ['Date', 'PO ID', 'Supplier', 'Product', 'Batch', 'Quantity', 'Unit Cost (BDT)', 'Total Cost (BDT)', 'Paid (BDT)', 'Balance Due (BDT)', 'Status'],
    purchases.map((po) => [
      po.createdAt.slice(0, 10),
      po.id,
      po.supplierName,
      po.productName,
      po.batchNumber,
      po.quantity,
      po.unitCost,
      po.totalCost,
      po.paidAmount,
      Math.max(0, po.totalCost - po.paidAmount),
      po.status,
    ])
  );
}

export function exportVerificationCodesToCsv(codes: VerificationCode[]): string {
  return buildCsv(
    ['Serial Code', 'Product Name', 'SKU', 'Batch Number', 'Scan Count', 'Suspicious Flag', 'First Scanned', 'Last Scanned', 'Created At'],
    codes.map((c) => [
      c.code,
      c.productName,
      c.sku,
      c.batchNumber,
      c.scanCount,
      c.flaggedSuspicious ? 'YES' : 'NO',
      c.firstScannedAt ?? '',
      c.lastScannedAt ?? '',
      c.createdAt.slice(0, 10),
    ])
  );
}

export function exportAnalyticsSummaryToCsv(
  periodLabel: string,
  metrics: Array<{ metric: string; value: string | number }>
): string {
  return buildCsv(
    ['Period', 'Metric', 'Value'],
    metrics.map((m) => [periodLabel, m.metric, m.value])
  );
}
