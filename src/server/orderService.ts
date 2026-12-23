import fs from 'fs';
import path from 'path';
import type {
  AdvancePaymentStatus,
  DeliveryMethod,
  Order,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  PaymentPurpose,
  PaymentStatus,
} from '../types/orliva.ts';
import { isValidBdPhone, normalizeBdPhone } from '../utils/commerce.ts';
import { getOrlivaDataDir } from './dataDir.ts';

const UPLOADS_DIR = getOrlivaDataDir();
const ORDERS_STORE_FILE = path.resolve(UPLOADS_DIR, 'orders_store.json');
const MAX_PERSISTED_ORDERS = 1000;
const DUPLICATE_ORDER_WINDOW_MS = 90_000;

export type OrderSource = 'storefront_checkout' | 'admin_manual' | 'simulation';

export interface AuthoritativeProductSnapshot {
  id: string;
  sellingPrice: number;
  discountPrice?: number;
  currentStock: number;
  purchasePrice?: number;
  variantPriceOverrides?: number[];
}

export interface AuthoritativeDeliverySettings {
  insideDhaka: number;
  outsideDhaka: number;
  expressDhaka: number;
  freeDeliveryThreshold: number;
}

export interface AuthoritativeCouponSnapshot {
  code: string;
  type: 'percentage' | 'fixed' | 'free_delivery';
  value: number;
  minOrderAmount: number;
  active: boolean;
  expiresAt?: string;
}

export interface AuthoritativeOrderContext {
  productsById: Record<string, AuthoritativeProductSnapshot>;
  missingProductIds?: string[];
  catalogReachable?: boolean;
  deliverySettings?: AuthoritativeDeliverySettings;
  matchedCoupon?: AuthoritativeCouponSnapshot | null;
  couponsLoaded?: boolean;
}

export interface PersistedOrderRecord extends Order {
  source: OrderSource;
  isSimulated: boolean;
  firestorePersisted: boolean;
  paymentDetail?: string;
  persistedAt: string;
}

const ALLOWED_DELIVERY_METHODS = new Set<DeliveryMethod>([
  'inside_dhaka',
  'outside_dhaka',
  'express_dhaka',
]);

const ALLOWED_PAYMENT_METHODS = new Set<PaymentMethod>([
  'cod',
  'bkash',
  'nagad',
  'card',
  'internet_banking',
  'mfs_other',
  'online_gateway',
]);

const ALLOWED_PAYMENT_STATUSES = new Set<PaymentStatus>([
  'pending',
  'pending_verification',
  'initiated',
  'processing',
  'paid',
  'partially_paid',
  'failed',
  'rejected',
  'cancelled',
  'expired',
  'refunded',
  'unpaid',
  'partial',
]);

const ALLOWED_ORDER_STATUSES = new Set<OrderStatus>([
  'new',
  'awaiting_payment',
  'awaiting_payment_verification',
  'payment_failed',
  'confirmed',
  'processing',
  'ready_to_ship',
  'shipped',
  'delivered',
  'cancelled',
  'returned',
]);

const FORBIDDEN_CUSTOMER_PAYMENT_STATUSES = new Set<PaymentStatus>([
  'paid',
  'partially_paid',
  'refunded',
  'partial',
]);

function ensureUploadsDir(): void {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function readOrdersStore(): PersistedOrderRecord[] {
  try {
    if (fs.existsSync(ORDERS_STORE_FILE)) {
      const raw = fs.readFileSync(ORDERS_STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item) => item && typeof item === 'object' && typeof item.id === 'string'
        ) as PersistedOrderRecord[];
      }
    }
  } catch {
    // Ignore corrupt file and fall back to empty list
  }
  return [];
}

function writeOrdersStore(records: PersistedOrderRecord[]): void {
  try {
    ensureUploadsDir();
    const bounded = records.slice(0, MAX_PERSISTED_ORDERS);
    fs.writeFileSync(ORDERS_STORE_FILE, JSON.stringify(bounded, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch (err) {
    console.error('Failed to persist orders store:', err);
  }
}

function cleanStr(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function buildItemsSignature(items: Array<{ productId: string; quantity: number }>): string {
  return items
    .map((item) => `${item.productId}:${item.quantity}`)
    .sort()
    .join('|');
}

function resolveAuthoritativeUnitPrice(product: AuthoritativeProductSnapshot): number {
  if (
    typeof product.discountPrice === 'number' &&
    Number.isFinite(product.discountPrice) &&
    product.discountPrice > 0 &&
    product.discountPrice < product.sellingPrice
  ) {
    return product.discountPrice;
  }
  return product.sellingPrice;
}

function computeExpectedDeliveryCharge(
  deliveryMethod: DeliveryMethod,
  subtotal: number,
  settings: AuthoritativeDeliverySettings,
  hasFreeDeliveryCoupon: boolean
): number {
  if (hasFreeDeliveryCoupon) return 0;
  if (settings.freeDeliveryThreshold > 0 && subtotal >= settings.freeDeliveryThreshold) {
    return 0;
  }
  if (deliveryMethod === 'inside_dhaka') return Math.max(0, settings.insideDhaka);
  if (deliveryMethod === 'express_dhaka') return Math.max(0, settings.expressDhaka);
  return Math.max(0, settings.outsideDhaka);
}

export function validateAndPersistOrder(input: {
  order: unknown;
  source?: unknown;
  isSimulated?: unknown;
  firestorePersisted?: unknown;
  paymentDetail?: unknown;
  isStaffVerified?: boolean;
  authoritative?: AuthoritativeOrderContext;
  skipPersist?: boolean;
}):
  | { ok: true; record: PersistedOrderRecord; alreadyExisted: boolean }
  | { ok: false; status: number; code: string; error: string } {
  if (!input.order || typeof input.order !== 'object') {
    return { ok: false, status: 400, code: 'INVALID_PAYLOAD', error: 'Order payload is required.' };
  }

  const raw = input.order as Record<string, unknown>;
  const id = cleanStr(raw.id, 128);
  const orderNumber = cleanStr(raw.orderNumber, 64);
  const customerName = cleanStr(raw.customerName, 120);
  const normalizedPhone = normalizeBdPhone(cleanStr(raw.phone, 32));
  const district = cleanStr(raw.district, 64);
  const upazila = cleanStr(raw.upazila, 64);
  const address = cleanStr(raw.address, 320);

  if (!id || !/^[A-Za-z0-9_-]{3,128}$/.test(id)) {
    return { ok: false, status: 400, code: 'INVALID_ORDER_ID', error: 'Valid order ID is required.' };
  }
  if (!orderNumber || orderNumber.length < 4) {
    return { ok: false, status: 400, code: 'INVALID_ORDER_NUMBER', error: 'Valid order number is required.' };
  }
  if (customerName.length < 2) {
    return { ok: false, status: 400, code: 'INVALID_CUSTOMER_NAME', error: 'Customer name is required.' };
  }
  if (!isValidBdPhone(normalizedPhone)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PHONE',
      error: 'Valid 11-digit Bangladesh mobile number is required.',
    };
  }
  if (district.length < 2 || upazila.length < 2 || address.length < 4) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_ADDRESS',
      error: 'Complete delivery district, upazila, and address are required.',
    };
  }

  const rawSource = cleanStr(input.source, 32);
  const source: OrderSource =
    rawSource === 'admin_manual' || rawSource === 'simulation'
      ? rawSource
      : 'storefront_checkout';
  const isSimulated = Boolean(input.isSimulated) || source === 'simulation';
  const isStaff = Boolean(input.isStaffVerified);

  if ((source === 'admin_manual' || isSimulated) && !isStaff) {
    return {
      ok: false,
      status: 403,
      code: 'STAFF_AUTH_REQUIRED',
      error: 'Only verified administrators can submit admin manual or simulated orders.',
    };
  }

  const deliveryMethod = cleanStr(raw.deliveryMethod, 32) as DeliveryMethod;
  if (!ALLOWED_DELIVERY_METHODS.has(deliveryMethod)) {
    return { ok: false, status: 400, code: 'INVALID_DELIVERY_METHOD', error: 'Invalid delivery method.' };
  }

  const paymentMethod = cleanStr(raw.paymentMethod, 32) as PaymentMethod;
  if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
    return { ok: false, status: 400, code: 'INVALID_PAYMENT_METHOD', error: 'Invalid payment method.' };
  }

  const paymentStatus = cleanStr(raw.paymentStatus, 32) as PaymentStatus;
  if (!ALLOWED_PAYMENT_STATUSES.has(paymentStatus)) {
    return { ok: false, status: 400, code: 'INVALID_PAYMENT_STATUS', error: 'Invalid payment status.' };
  }

  const status = cleanStr(raw.status, 40) as OrderStatus;
  if (!ALLOWED_ORDER_STATUSES.has(status)) {
    return { ok: false, status: 400, code: 'INVALID_ORDER_STATUS', error: 'Invalid order status.' };
  }

  // Enforce strict anti-spoofing status rules for non-staff storefront orders
  const verifiedTransactionId = cleanStr(raw.verifiedTransactionId, 120) || undefined;
  const paidAt = cleanStr(raw.paidAt, 40) || undefined;
  const rawAdvStatus = cleanStr(raw.advancePaymentStatus, 32);
  const advancePaidAmountNum = Number(raw.advancePaidAmount ?? 0);

  if (!isStaff) {
    if (FORBIDDEN_CUSTOMER_PAYMENT_STATUSES.has(paymentStatus)) {
      return {
        ok: false,
        status: 400,
        code: 'FORGED_PAYMENT_STATUS',
        error: 'Customers cannot submit pre-verified or paid payment statuses.',
      };
    }
    if (verifiedTransactionId || paidAt || rawAdvStatus === 'paid' || advancePaidAmountNum > 0) {
      return {
        ok: false,
        status: 400,
        code: 'FORGED_PAYMENT_CONFIRMATION',
        error: 'Payment verification fields can only be set by trusted backend verification or authorized staff.',
      };
    }

    const advanceRequired = Boolean(raw.advancePaymentRequired);
    if (paymentMethod === 'cod') {
      const validStandardCod = status === 'confirmed' && paymentStatus === 'unpaid';
      const validAdvanceCod =
        status === 'awaiting_payment_verification' &&
        paymentStatus === 'pending_verification' &&
        advanceRequired;
      if (!validStandardCod && !validAdvanceCod) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_COD_INITIAL_STATE',
          error: 'Cash on Delivery orders must start as unpaid (confirmed) or awaiting advance delivery verification.',
        };
      }
    } else {
      const validOnlineInitial =
        (status === 'awaiting_payment' || status === 'awaiting_payment_verification') &&
        (paymentStatus === 'pending' || paymentStatus === 'pending_verification' || paymentStatus === 'initiated');
      if (!validOnlineInitial) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_PAYMENT_INITIAL_STATE',
          error: 'Online and manual mobile payments must start in an unverified pending state.',
        };
      }
    }
  }

  if (!Array.isArray(raw.items) || raw.items.length === 0 || raw.items.length > 50) {
    return { ok: false, status: 400, code: 'EMPTY_ITEMS', error: 'Order must contain at least one valid item.' };
  }

  const authProducts = input.authoritative?.productsById || {};
  const missingProductSet = new Set(input.authoritative?.missingProductIds || []);
  const catalogReachable = Boolean(
    input.authoritative?.catalogReachable || Object.keys(authProducts).length > 0 || missingProductSet.size > 0
  );
  const aggregatedQtyByProduct = new Map<string, number>();
  const sanitizedItems: OrderItem[] = [];
  let computedSubtotal = 0;

  for (const itemRaw of raw.items) {
    if (!itemRaw || typeof itemRaw !== 'object') {
      return { ok: false, status: 400, code: 'INVALID_ITEM', error: 'Invalid order item entry.' };
    }
    const itemObj = itemRaw as Record<string, unknown>;
    const productId = cleanStr(itemObj.productId, 128);
    const name = cleanStr(itemObj.name, 200);
    const quantity = Math.floor(Number(itemObj.quantity));
    const submittedUnitPrice = Number(itemObj.unitPrice);
    const unitPurchasePrice = Number(itemObj.unitPurchasePrice ?? 0);

    if (
      !productId ||
      !name ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      quantity > 50 ||
      !Number.isFinite(submittedUnitPrice) ||
      submittedUnitPrice < 0 ||
      (!isStaff && submittedUnitPrice <= 0)
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_ITEM_VALUES',
        error: 'Each order item must include productId, name, valid quantity (1-50), and valid price.',
      };
    }

    let authoritativeUnitPrice = submittedUnitPrice;
    let authoritativePurchasePrice = Number.isFinite(unitPurchasePrice) ? unitPurchasePrice : 0;

    // Validate EVERY item in multi-item orders against authoritative Firestore product catalog
    const dbProduct = authProducts[productId];
    if (!isStaff) {
      if (missingProductSet.has(productId) || (catalogReachable && !dbProduct)) {
        return {
          ok: false,
          status: 400,
          code: 'PRODUCT_NOT_FOUND',
          error: `Product "${name}" (${productId}) does not exist in the authoritative catalog.`,
        };
      }
      if (dbProduct) {
        const baseAuthPrice = resolveAuthoritativeUnitPrice(dbProduct);
        const allowedPrices = new Set<number>([baseAuthPrice, dbProduct.sellingPrice]);
        if (Array.isArray(dbProduct.variantPriceOverrides)) {
          for (const vPrice of dbProduct.variantPriceOverrides) {
            allowedPrices.add(vPrice);
          }
        }

        const matchesAllowed = Array.from(allowedPrices).some(
          (allowed) => Math.abs(allowed - submittedUnitPrice) <= 0.01
        );
        if (!matchesAllowed) {
          return {
            ok: false,
            status: 400,
            code: 'PRICE_TAMPERING_DETECTED',
            error: `Submitted unit price for "${name}" does not match the authoritative catalog price.`,
          };
        }

        const cumulativeQty = (aggregatedQtyByProduct.get(productId) || 0) + quantity;
        aggregatedQtyByProduct.set(productId, cumulativeQty);
        if (dbProduct.currentStock < cumulativeQty) {
          return {
            ok: false,
            status: 400,
            code: 'INSUFFICIENT_STOCK',
            error: `Insufficient live inventory for "${name}" (available: ${dbProduct.currentStock}, requested: ${cumulativeQty}).`,
          };
        }

        authoritativeUnitPrice = submittedUnitPrice;
        if (typeof dbProduct.purchasePrice === 'number' && Number.isFinite(dbProduct.purchasePrice)) {
          authoritativePurchasePrice = dbProduct.purchasePrice;
        }
      }
    }

    const authoritativeLineTotal = Math.round(authoritativeUnitPrice * quantity);
    computedSubtotal += authoritativeLineTotal;

    sanitizedItems.push({
      productId,
      sku: cleanStr(itemObj.sku, 64),
      name,
      nameBn: cleanStr(itemObj.nameBn, 200) || undefined,
      title: cleanStr(itemObj.title, 240) || undefined,
      titleBn: cleanStr(itemObj.titleBn, 240) || undefined,
      brand: cleanStr(itemObj.brand, 120),
      imageUrl: cleanStr(itemObj.imageUrl, 500),
      quantity,
      unitPrice: authoritativeUnitPrice,
      unitPurchasePrice: authoritativePurchasePrice,
      lineTotal: authoritativeLineTotal,
    });
  }

  const submittedSubtotal = Number(raw.subtotal);
  const submittedDiscount = Number(raw.discount ?? 0);
  const submittedDeliveryCharge = Number(raw.deliveryCharge ?? 0);
  const submittedTotalAmount = Number(raw.totalAmount);
  const cogsTotal = Number(raw.cogsTotal ?? 0);
  const couponCode = cleanStr(raw.couponCode, 40) || undefined;

  if (
    !Number.isFinite(submittedSubtotal) || submittedSubtotal < 0 ||
    !Number.isFinite(submittedDiscount) || submittedDiscount < 0 ||
    !Number.isFinite(submittedDeliveryCharge) || submittedDeliveryCharge < 0 ||
    !Number.isFinite(submittedTotalAmount) || submittedTotalAmount < 0
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TOTALS',
      error: 'Order totals must be valid non-negative numbers.',
    };
  }

  if (Math.abs(submittedSubtotal - computedSubtotal) > 1) {
    return {
      ok: false,
      status: 400,
      code: 'SUBTOTAL_MISMATCH',
      error: 'Submitted subtotal does not match item prices and quantities.',
    };
  }

  if (submittedDiscount > computedSubtotal) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_DISCOUNT',
      error: 'Order discount cannot exceed subtotal.',
    };
  }

  // Validate coupon discount & delivery charge against authoritative Firestore rules for non-staff orders
  let hasFreeDeliveryCoupon = false;
  if (!isStaff) {
    if (submittedDiscount > 0 && !couponCode) {
      return {
        ok: false,
        status: 400,
        code: 'UNAUTHORIZED_DISCOUNT',
        error: 'Discounts require a valid coupon code.',
      };
    }

    if (couponCode && input.authoritative?.couponsLoaded) {
      const coupon = input.authoritative.matchedCoupon;
      if (!coupon || !coupon.active) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_COUPON',
          error: `Coupon "${couponCode}" is not valid or active.`,
        };
      }
      if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
        return {
          ok: false,
          status: 400,
          code: 'EXPIRED_COUPON',
          error: `Coupon "${couponCode}" has expired.`,
        };
      }
      if (computedSubtotal < coupon.minOrderAmount) {
        return {
          ok: false,
          status: 400,
          code: 'COUPON_MIN_ORDER_NOT_MET',
          error: `Coupon "${couponCode}" requires a minimum subtotal of ৳${coupon.minOrderAmount}.`,
        };
      }

      let expectedDiscount = 0;
      if (coupon.type === 'percentage') {
        expectedDiscount = Math.round((computedSubtotal * coupon.value) / 100);
      } else if (coupon.type === 'fixed') {
        expectedDiscount = Math.min(computedSubtotal, Math.round(coupon.value));
      } else if (coupon.type === 'free_delivery') {
        hasFreeDeliveryCoupon = true;
        expectedDiscount = 0;
      }

      if (Math.abs(submittedDiscount - expectedDiscount) > 1) {
        return {
          ok: false,
          status: 400,
          code: 'DISCOUNT_TAMPERING_DETECTED',
          error: 'Submitted coupon discount does not match authoritative coupon calculation.',
        };
      }
    }

    if (input.authoritative?.deliverySettings) {
      const expectedDelivery = computeExpectedDeliveryCharge(
        deliveryMethod,
        computedSubtotal,
        input.authoritative.deliverySettings,
        hasFreeDeliveryCoupon
      );
      if (Math.abs(submittedDeliveryCharge - expectedDelivery) > 1) {
        return {
          ok: false,
          status: 400,
          code: 'DELIVERY_CHARGE_MISMATCH',
          error: `Delivery charge must be ৳${expectedDelivery} for the selected shipping method.`,
        };
      }
    }
  }

  const authoritativeTotal = Math.max(0, Math.round(computedSubtotal - submittedDiscount + submittedDeliveryCharge));
  if (Math.abs(submittedTotalAmount - authoritativeTotal) > 1) {
    return {
      ok: false,
      status: 400,
      code: 'TOTAL_MISMATCH',
      error: 'Submitted total amount does not match subtotal, discount, and delivery charge.',
    };
  }
  if (!isStaff && authoritativeTotal <= 0) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TOTAL_AMOUNT',
      error: 'Order total must be greater than zero.',
    };
  }

  const existing = readOrdersStore();
  const duplicate = existing.find((o) => o.id === id || o.orderNumber === orderNumber);
  if (duplicate) {
    return { ok: true, record: duplicate, alreadyExisted: true };
  }

  // Short-window duplicate order prevention (same phone + identical items + identical total within 90 seconds)
  if (!isStaff && !input.skipPersist) {
    const incomingSignature = buildItemsSignature(sanitizedItems);
    const nowMs = Date.now();
    const recentDuplicate = existing.find((o) => {
      if (o.phone !== normalizedPhone) return false;
      if (Math.abs(o.totalAmount - authoritativeTotal) > 1) return false;
      const persistedTime = Date.parse(o.persistedAt || o.createdAt || '');
      if (!Number.isFinite(persistedTime) || nowMs - persistedTime > DUPLICATE_ORDER_WINDOW_MS) {
        return false;
      }
      return buildItemsSignature(o.items || []) === incomingSignature;
    });
    if (recentDuplicate) {
      return {
        ok: false,
        status: 409,
        code: 'DUPLICATE_ORDER_DETECTED',
        error: 'An identical order was just submitted. Please wait a moment before submitting again.',
      };
    }
  }

  const rawPurpose = cleanStr(raw.paymentPurpose, 40);
  const paymentPurpose: PaymentPurpose | undefined =
    rawPurpose === 'ADVANCE_DELIVERY_CHARGE' || rawPurpose === 'FULL_ORDER_PAYMENT'
      ? rawPurpose
      : undefined;
  const advancePaymentStatus: AdvancePaymentStatus | undefined =
    rawAdvStatus === 'unpaid' ||
    rawAdvStatus === 'pending_verification' ||
    rawAdvStatus === 'paid' ||
    rawAdvStatus === 'rejected'
      ? rawAdvStatus
      : undefined;
  const requiredAdvanceAmount = Number.isFinite(Number(raw.requiredAdvanceAmount))
    ? Math.max(0, Number(raw.requiredAdvanceAmount))
    : undefined;
  const advancePaidAmount =
    !isStaff
      ? 0
      : Number.isFinite(Number(raw.advancePaidAmount))
        ? Math.max(0, Number(raw.advancePaidAmount))
        : undefined;
  const remainingCODAmount = Number.isFinite(Number(raw.remainingCODAmount))
    ? Math.max(0, Number(raw.remainingCODAmount))
    : undefined;

  const nowIso = new Date().toISOString();
  const persistedRecord: PersistedOrderRecord = {
    id,
    orderNumber,
    userId: cleanStr(raw.userId, 128) || 'guest',
    customerId: cleanStr(raw.customerId, 128) || 'guest',
    customerName,
    phone: normalizedPhone,
    altPhone: cleanStr(raw.altPhone, 32) || undefined,
    district,
    upazila,
    address,
    deliveryMethod,
    paymentMethod,
    paymentStatus,
    paymentPurpose,
    advancePaymentRequired:
      raw.advancePaymentRequired !== undefined ? Boolean(raw.advancePaymentRequired) : undefined,
    requiredAdvanceAmount,
    advancePaymentStatus,
    advancePaidAmount,
    remainingCODAmount,
    status,
    subtotal: computedSubtotal,
    discount: submittedDiscount,
    deliveryCharge: submittedDeliveryCharge,
    totalAmount: authoritativeTotal,
    cogsTotal: Number.isFinite(cogsTotal) ? cogsTotal : 0,
    couponCode,
    paymentId: cleanStr(raw.paymentId, 128) || undefined,
    paymentSubmissionId: cleanStr(raw.paymentSubmissionId, 128) || undefined,
    merchantInvoice: cleanStr(raw.merchantInvoice, 80) || undefined,
    gatewayName: (cleanStr(raw.gatewayName, 32) || undefined) as Order['gatewayName'],
    verifiedTransactionId: isStaff ? verifiedTransactionId : undefined,
    paidAt: isStaff ? paidAt : undefined,
    stockDeducted: Boolean(raw.stockDeducted),
    stockReserved: Boolean(raw.stockReserved),
    stockFinalized: Boolean(raw.stockFinalized),
    items: sanitizedItems,
    activityLog: Array.isArray(raw.activityLog) ? raw.activityLog.slice(0, 50) : [],
    createdAt: cleanStr(raw.createdAt, 40) || nowIso,
    updatedAt: cleanStr(raw.updatedAt, 40) || nowIso,
    source,
    isSimulated,
    firestorePersisted: Boolean(input.firestorePersisted),
    paymentDetail: cleanStr(input.paymentDetail, 120) || undefined,
    persistedAt: nowIso,
  };

  if (!input.skipPersist) {
    existing.unshift(persistedRecord);
    writeOrdersStore(existing);
  }

  return { ok: true, record: persistedRecord, alreadyExisted: false };
}

export function getPersistedOrderById(orderId: string): PersistedOrderRecord | null {
  const cleanId = cleanStr(orderId, 128);
  if (!cleanId) return null;
  const existing = readOrdersStore();
  return existing.find((o) => o.id === cleanId) || null;
}

export function updatePersistedOrderOnPaid(params: {
  orderId: string;
  transactionId?: string;
  paidAt?: string;
}): PersistedOrderRecord | null {
  const cleanId = cleanStr(params.orderId, 128);
  if (!cleanId) return null;
  const existing = readOrdersStore();
  const idx = existing.findIndex((o) => o.id === cleanId);
  if (idx === -1) return null;

  const current = existing[idx];
  const nowIso = new Date().toISOString();
  const updated: PersistedOrderRecord = {
    ...current,
    paymentStatus: 'paid',
    status:
      current.status === 'awaiting_payment' ||
      current.status === 'awaiting_payment_verification' ||
      current.status === 'new'
        ? 'confirmed'
        : current.status,
    verifiedTransactionId: params.transactionId || current.verifiedTransactionId,
    paidAt: params.paidAt || nowIso,
    updatedAt: nowIso,
  };
  existing[idx] = updated;
  writeOrdersStore(existing);
  return updated;
}

export function updatePersistedOrderOnManualVerification(params: {
  orderId: string;
  paymentPurpose: PaymentPurpose;
  orderPaymentStatus: PaymentStatus;
  advancePaymentStatus?: AdvancePaymentStatus;
  advancePaidAmount: number;
  remainingCODAmount: number;
  transactionId?: string;
  verifiedAt?: string;
}): PersistedOrderRecord | null {
  const cleanId = cleanStr(params.orderId, 128);
  if (!cleanId) return null;
  const existing = readOrdersStore();
  const idx = existing.findIndex((o) => o.id === cleanId);
  if (idx === -1) return null;

  const current = existing[idx];
  const nowIso = params.verifiedAt || new Date().toISOString();
  const isAdvance = params.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE';
  const updated: PersistedOrderRecord = {
    ...current,
    paymentPurpose: params.paymentPurpose,
    paymentStatus: params.orderPaymentStatus,
    advancePaymentRequired: isAdvance ? true : current.advancePaymentRequired,
    requiredAdvanceAmount: isAdvance
      ? current.requiredAdvanceAmount ?? params.advancePaidAmount
      : current.requiredAdvanceAmount,
    advancePaymentStatus: isAdvance ? (params.advancePaymentStatus || 'paid') : current.advancePaymentStatus,
    advancePaidAmount: isAdvance ? params.advancePaidAmount : current.advancePaidAmount,
    remainingCODAmount: params.remainingCODAmount,
    status:
      current.status === 'awaiting_payment' ||
      current.status === 'awaiting_payment_verification' ||
      current.status === 'new'
        ? 'confirmed'
        : current.status,
    verifiedTransactionId: params.transactionId || current.verifiedTransactionId,
    paidAt: isAdvance ? current.paidAt : nowIso,
    stockDeducted: true,
    stockReserved: false,
    stockFinalized: true,
    updatedAt: nowIso,
  };
  existing[idx] = updated;
  writeOrdersStore(existing);
  return updated;
}

export function updatePersistedOrderOnManualRejection(params: {
  orderId: string;
  paymentPurpose?: PaymentPurpose;
}): PersistedOrderRecord | null {
  const cleanId = cleanStr(params.orderId, 128);
  if (!cleanId) return null;
  const existing = readOrdersStore();
  const idx = existing.findIndex((o) => o.id === cleanId);
  if (idx === -1) return null;

  const current = existing[idx];
  const nowIso = new Date().toISOString();
  const isAdvance =
    params.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
    current.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
    Boolean(current.advancePaymentRequired);
  const updated: PersistedOrderRecord = {
    ...current,
    paymentStatus: 'rejected',
    status: 'payment_failed',
    advancePaymentStatus: isAdvance ? 'rejected' : current.advancePaymentStatus,
    advancePaidAmount: isAdvance ? 0 : current.advancePaidAmount,
    remainingCODAmount: isAdvance ? current.totalAmount : current.remainingCODAmount,
    stockReserved: false,
    stockFinalized: false,
    updatedAt: nowIso,
  };
  existing[idx] = updated;
  writeOrdersStore(existing);
  return updated;
}

export function listPersistedOrders(): PersistedOrderRecord[] {
  return readOrdersStore();
}
