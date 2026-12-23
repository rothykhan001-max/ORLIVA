import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  documentId,
  getAggregateFromServer,
  getCountFromServer,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  sum,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  assertFirestoreReadQuotaAvailable,
  assertFirestoreWriteQuotaAvailable,
  auth,
  db,
  handleFirestoreError,
  isFirestoreQuotaExceededError,
  markFirestoreReadQuotaExhausted,
  OperationType,
  recordFirestoreRead,
} from './firebase';
import {
  CACHE_TTL_MS,
  deduplicateFirestoreRequest,
  getCachedFirestoreSlice,
  invalidateFirestoreCache,
  setCachedFirestoreSlice,
} from './firestoreCache';
import type {
  AdminRole,
  AdminUserRecord,
  AuditLog,
  Coupon,
  Customer,
  ExpenseRecord,
  ManualPaymentMethodConfig,
  Order,
  OrderStatus,
  PaymentGatewaySettingItem,
  PaymentRecord,
  PaymentSubmission,
  PaymentTransaction,
  PaymentVerificationRecord,
  Product,
  ProductReview,
  PurchaseOrder,
  ReturnRequest,
  StockMovement,
  StoreSettings,
  Supplier,
  VerificationCode,
  HomepageCampaign,
  HomepageAdvertisingSettings,
  HomepagePromoSlide,
  HomepagePromoSlotConfig,
  HomepagePromoSlotId,
  HomepagePromoSlotSnapshot,
  CategoryRecord,
  LandingPageConfig,
  NewsletterSubscriber,
  NotificationPreferences,
  LoginHistoryRecord,
} from '../types/orliva';
import { hasPermission } from '../utils/commerce';
import { normalizeProductRecord } from '../utils/productLocalization';
import {
  clampSlideshowInterval,
  createDefaultPromoSlotsMap,
  normalizePromoSlotConfig,
  PROMO_SLOT_IDS,
  PROMO_SLOT_METADATA,
  validatePromoSlotForSave,
} from '../utils/promoCampaigns';

/**
 * Normalizes Firestore Timestamp values to ISO strings recursively so UI components
 * always receive deterministic ISO strings regardless of Demo vs Live Firestore origin.
 */
function normalizeTimestamps<T>(raw: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (val instanceof Timestamp) {
      out[key] = val.toDate().toISOString();
    } else if (
      val &&
      typeof val === 'object' &&
      'toDate' in val &&
      typeof (val as { toDate?: unknown }).toDate === 'function'
    ) {
      out[key] = (val as unknown as { toDate: () => Date }).toDate().toISOString();
    } else {
      out[key] = val;
    }
  }
  return out as T;
}

/**
 * Strips undefined keys and enforces exact Firestore rule allowlists + string max lengths.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function cleanValue(val: unknown): unknown {
  if (Array.isArray(val)) {
    return val.filter((item) => item !== undefined && item !== null).map((item) => cleanValue(item));
  }
  if (isPlainObject(val)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined && v !== null) out[k] = cleanValue(v);
    }
    return out;
  }
  return val;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null) clean[k] = cleanValue(v);
  }
  return clean;
}

function clampStr(val: string | undefined | null, max: number): string | undefined {
  if (val === undefined || val === null) return undefined;
  return String(val).slice(0, max);
}

const MAX_INLINE_IMAGE_DATA_URL_CHARS = 450_000;
const STORE_ASSET_PREFIX = 'fs-asset://';

function sanitizeMediaUrlForFirestore(
  url: string | undefined | null,
  options?: { allowDataImage?: boolean; maxDataChars?: number }
): string {
  if (!url) return '';
  const trimmed = String(url).trim();
  if (!trimmed) return '';
  // Never store ephemeral browser blob: object URLs in Firestore
  if (trimmed.startsWith('blob:')) {
    return '';
  }
  if (trimmed.startsWith('data:')) {
    if (!options?.allowDataImage || trimmed.startsWith('data:video/')) {
      return '';
    }
    const maxChars = options?.maxDataChars ?? MAX_INLINE_IMAGE_DATA_URL_CHARS;
    if (trimmed.length > maxChars) {
      return '';
    }
    return trimmed;
  }
  return trimmed.slice(0, 2000);
}

function sanitizeAssetDocId(raw: string): string {
  return (raw || 'asset')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 80);
}

async function readDocPreferServer(
  docRef: ReturnType<typeof doc>,
  forceFresh = false
) {
  if (!forceFresh) {
    return getDoc(docRef);
  }
  try {
    return await getDocFromServer(docRef);
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
    if (code === 'unavailable' || msg.includes('offline') || msg.includes('failed to get document from server')) {
      return getDoc(docRef);
    }
    throw err;
  }
}

async function hydrateStorefrontAssetPointers(
  settings: StoreSettings,
  forceFresh = false
): Promise<{ settings: StoreSettings; reads: number }> {
  const assetIds = new Set<string>();
  const extractId = (val?: string | null): string | null => {
    if (!val || typeof val !== 'string' || !val.startsWith(STORE_ASSET_PREFIX)) return null;
    const rawId = val.slice(STORE_ASSET_PREFIX.length).trim();
    return /^[a-zA-Z0-9_-]{1,128}$/.test(rawId) ? rawId : null;
  };

  const logoAssetId = extractId(settings.logoUrl);
  if (logoAssetId) assetIds.add(logoAssetId);
  const faviconAssetId = extractId(settings.faviconUrl);
  if (faviconAssetId) assetIds.add(faviconAssetId);
  const posterAssetId = extractId(settings.heroVideo?.posterUrl);
  if (posterAssetId) assetIds.add(posterAssetId);
  for (const slide of settings.heroSlides || []) {
    const slideAssetId = extractId(slide.imageUrl);
    if (slideAssetId) assetIds.add(slideAssetId);
  }

  if (assetIds.size === 0) {
    return { settings, reads: 0 };
  }

  const assetMap = new Map<string, string>();
  const entries = await Promise.all(
    Array.from(assetIds).map(async (id) => {
      try {
        const snap = await readDocPreferServer(doc(db, 'website_settings', id), forceFresh);
        if (snap.exists()) {
          const data = snap.data() as { dataUrl?: unknown };
          if (typeof data?.dataUrl === 'string' && data.dataUrl.trim()) {
            return [id, data.dataUrl] as const;
          }
        }
      } catch {
        // Non-fatal per-asset hydration guard
      }
      return [id, ''] as const;
    })
  );

  for (const [id, url] of entries) {
    if (url) assetMap.set(id, url);
  }

  const resolveUrl = (val?: string): string => {
    const id = extractId(val);
    if (!id) return val || '';
    return assetMap.get(id) || '';
  };

  return {
    reads: assetIds.size,
    settings: {
      ...settings,
      logoUrl: resolveUrl(settings.logoUrl),
      faviconUrl: resolveUrl(settings.faviconUrl),
      heroVideo: settings.heroVideo
        ? {
            ...settings.heroVideo,
            posterUrl: resolveUrl(settings.heroVideo.posterUrl),
          }
        : settings.heroVideo,
      heroSlides: (settings.heroSlides || []).map((slide) => ({
        ...slide,
        imageUrl: resolveUrl(slide.imageUrl),
      })),
    },
  };
}

export function sanitizeProductForFirestore(product: Product): Record<string, unknown> {
  const normalized = normalizeProductRecord(product);
  const rawMainImg = normalized.imageUrl || normalized.mainImageUrl || '';
  const mainImg = sanitizeMediaUrlForFirestore(rawMainImg, { allowDataImage: true });
  const rawGallery = normalized.gallery || normalized.galleryImageUrls || [];
  const MAX_TOTAL_INLINE_DATA_CHARS = 700_000;
  let inlineDataCharsUsed = mainImg.startsWith('data:') ? mainImg.length : 0;
  const gal: string[] = [];
  for (const rawItem of rawGallery) {
    if (gal.length >= 12) break;
    const cleaned = sanitizeMediaUrlForFirestore(rawItem, { allowDataImage: true });
    if (!cleaned) continue;
    if (cleaned.startsWith('data:')) {
      if (cleaned === mainImg) continue;
      if (inlineDataCharsUsed + cleaned.length > MAX_TOTAL_INLINE_DATA_CHARS) continue;
      inlineDataCharsUsed += cleaned.length;
    }
    gal.push(cleaned);
  }
  const cleanSku = clampStr(normalized.sku?.trim(), 64) || normalized.id.slice(0, 64).toUpperCase();
  const cleanName = clampStr(normalized.name?.trim(), 160) || 'ORLIVA Product';
  const cleanBrand = clampStr(normalized.brand?.trim(), 80) || 'ORLIVA';
  const cleanCategory = clampStr(normalized.category?.trim(), 80) || 'Skincare';
  return stripUndefined({
    id: normalized.id,
    sku: cleanSku,
    barcode: clampStr(normalized.barcode, 64),
    name: cleanName,
    nameBn: clampStr(normalized.nameBn, 250) ?? '',
    nameI18n: {
      en: cleanName,
      bn: clampStr(normalized.nameBn, 250) || '',
    },
    title: clampStr(normalized.title, 250) ?? '',
    titleBn: clampStr(normalized.titleBn, 250) ?? '',
    titleI18n: {
      en: clampStr(normalized.title, 250) || '',
      bn: clampStr(normalized.titleBn, 250) || '',
    },
    tags: (normalized.tags || []).slice(0, 20).map((s) => s.slice(0, 60)),
    tagsBn: (normalized.tagsBn || []).slice(0, 20).map((s) => s.slice(0, 80)),
    tagsI18n: {
      en: (normalized.tagsI18n?.en || normalized.tags || []).slice(0, 20).map((s) => s.slice(0, 60)),
      bn: (normalized.tagsI18n?.bn || normalized.tagsBn || []).slice(0, 20).map((s) => s.slice(0, 80)),
    },
    brand: cleanBrand,
    category: cleanCategory,
    productType: clampStr(normalized.productType, 80),
    regularPrice: Math.max(0, Number(normalized.regularPrice) || 0),
    sellingPrice: Math.max(0, Number(normalized.sellingPrice) || 0),
    discountPrice:
      normalized.discountPrice !== undefined && normalized.discountPrice !== null
        ? Math.max(0, Number(normalized.discountPrice) || 0)
        : undefined,
    variants: Array.isArray(normalized.variants)
      ? normalized.variants.slice(0, 30).map((v) => ({
          id: clampStr(v.id, 64) || `var-${Math.random().toString(36).slice(2, 7)}`,
          color: clampStr(v.color, 60),
          size: clampStr(v.size, 60),
          sku: clampStr(v.sku, 64),
          stock: Math.max(0, Number(v.stock) || 0),
          priceOverride: v.priceOverride !== undefined ? Math.max(0, Number(v.priceOverride) || 0) : undefined,
        }))
      : undefined,
    currentStock: Number(normalized.currentStock) || 0,
    minStockAlert: Math.max(0, Number(normalized.minStockAlert) || 0),
    batchNumber: clampStr(normalized.batchNumber, 64),
    manufacturingDate: clampStr(normalized.manufacturingDate, 32),
    expiryDate: clampStr(normalized.expiryDate, 32),
    imageUrl: mainImg,
    mainImageUrl: mainImg && !mainImg.startsWith('data:') ? mainImg : undefined,
    gallery: gal,
    galleryImageUrls: gal.filter((u) => !u.startsWith('data:')),
    imageStoragePath: normalized.imageStoragePath ? clampStr(normalized.imageStoragePath, 1000) : undefined,
    imageUpdatedAt: normalized.imageUpdatedAt ? clampStr(normalized.imageUpdatedAt, 100) : undefined,
    shortDescription: clampStr(normalized.shortDescription, 500),
    shortDescriptionBn: clampStr(normalized.shortDescriptionBn, 500),
    shortDescriptionI18n:
      normalized.shortDescription || normalized.shortDescriptionBn
        ? {
            en: clampStr(normalized.shortDescription, 500) || '',
            bn: clampStr(normalized.shortDescriptionBn, 500) || '',
          }
        : undefined,
    description: clampStr(normalized.description, 4500),
    descriptionBn: clampStr(normalized.descriptionBn, 4500) ?? '',
    descriptionI18n: {
      en: clampStr(normalized.description, 4500) || '',
      bn: clampStr(normalized.descriptionBn, 4500) || '',
    },
    aboutProduct: clampStr(normalized.aboutProduct, 2800),
    aboutProductBn: clampStr(normalized.aboutProductBn, 2800),
    aboutProductI18n:
      normalized.aboutProduct || normalized.aboutProductBn
        ? {
            en: clampStr(normalized.aboutProduct, 2800) || '',
            bn: clampStr(normalized.aboutProductBn, 2800) || '',
          }
        : undefined,
    ingredients: clampStr(normalized.ingredients, 2800),
    ingredientsBn: clampStr(normalized.ingredientsBn, 2800),
    ingredientsI18n: {
      en: clampStr(normalized.ingredients, 2800) || '',
      bn: clampStr(normalized.ingredientsBn, 2800) || '',
    },
    ingredientBenefits: clampStr(normalized.ingredientBenefits, 2800),
    ingredientBenefitsBn: clampStr(normalized.ingredientBenefitsBn, 2800),
    ingredientBenefitsI18n:
      normalized.ingredientBenefits || normalized.ingredientBenefitsBn
        ? {
            en: clampStr(normalized.ingredientBenefits, 2800) || '',
            bn: clampStr(normalized.ingredientBenefitsBn, 2800) || '',
          }
        : undefined,
    benefits: clampStr(normalized.benefits, 2800),
    benefitsBn: clampStr(normalized.benefitsBn, 2800),
    benefitsI18n: {
      en: clampStr(normalized.benefits, 2800) || '',
      bn: clampStr(normalized.benefitsBn, 2800) || '',
    },
    benefitsList: normalized.benefitsList
      ? {
          en: (normalized.benefitsList.en || []).slice(0, 20).map((s) => s.slice(0, 300)),
          bn: (normalized.benefitsList.bn || []).slice(0, 20).map((s) => s.slice(0, 300)),
        }
      : undefined,
    features: clampStr(normalized.features, 2800),
    featuresBn: clampStr(normalized.featuresBn, 2800),
    featuresI18n:
      normalized.features || normalized.featuresBn
        ? {
            en: clampStr(normalized.features, 2800) || '',
            bn: clampStr(normalized.featuresBn, 2800) || '',
          }
        : undefined,
    featuresList: normalized.featuresList
      ? {
          en: (normalized.featuresList.en || []).slice(0, 20).map((s) => s.slice(0, 300)),
          bn: (normalized.featuresList.bn || []).slice(0, 20).map((s) => s.slice(0, 300)),
        }
      : undefined,
    howToUse: clampStr(normalized.howToUse, 2800),
    howToUseBn: clampStr(normalized.howToUseBn, 2800),
    importantNotes: clampStr(normalized.importantNotes, 1800) ?? '',
    importantNotesBn: clampStr(normalized.importantNotesBn, 1800) ?? '',
    importantNotesI18n: {
      en: clampStr(normalized.importantNotes, 1800) || '',
      bn: clampStr(normalized.importantNotesBn, 1800) || '',
    },
    whyChooseThis: clampStr(normalized.whyChooseThis, 2400),
    whyChooseThisBn: clampStr(normalized.whyChooseThisBn, 2400),
    whyChooseThisI18n:
      normalized.whyChooseThis || normalized.whyChooseThisBn
        ? {
            en: clampStr(normalized.whyChooseThis, 2400) || '',
            bn: clampStr(normalized.whyChooseThisBn, 2400) || '',
          }
        : undefined,
    usageInstructions: normalized.usageInstructions,
    suitability: normalized.suitability,
    researchMeta: normalized.researchMeta
      ? {
          identifiedBrand: clampStr(normalized.researchMeta.identifiedBrand, 120) || '',
          identifiedProduct: clampStr(normalized.researchMeta.identifiedProduct, 200) || '',
          detectedVariant: clampStr(normalized.researchMeta.detectedVariant, 120),
          manufacturer: clampStr(normalized.researchMeta.manufacturer, 160),
          detectedCategory: clampStr(normalized.researchMeta.detectedCategory, 120),
          detectedSize: clampStr(normalized.researchMeta.detectedSize, 80),
          brandCountryOfOrigin: clampStr(normalized.researchMeta.brandCountryOfOrigin, 100),
          countryOfManufacture: clampStr(normalized.researchMeta.countryOfManufacture, 100),
          countryVerificationStatus: normalized.researchMeta.countryVerificationStatus,
          ingredientsVerificationStatus: normalized.researchMeta.ingredientsVerificationStatus,
          researchConfidence: normalized.researchMeta.researchConfidence,
          verificationStatus: normalized.researchMeta.verificationStatus,
          identityStatus: normalized.researchMeta.identityStatus,
          mismatchWarning: clampStr(normalized.researchMeta.mismatchWarning, 500),
          unclearImageReason: clampStr(normalized.researchMeta.unclearImageReason, 400),
          possibleMatches: Array.isArray(normalized.researchMeta.possibleMatches)
            ? normalized.researchMeta.possibleMatches.slice(0, 5).map((m) => ({
                id: String(m.id || '').slice(0, 80),
                brand: String(m.brand || '').slice(0, 100),
                productName: String(m.productName || '').slice(0, 160),
                variant: m.variant ? String(m.variant).slice(0, 100) : undefined,
                category: m.category ? String(m.category).slice(0, 100) : undefined,
                size: m.size ? String(m.size).slice(0, 60) : undefined,
                reason: m.reason ? String(m.reason).slice(0, 240) : undefined,
              }))
            : undefined,
          confirmedFacts: Array.isArray(normalized.researchMeta.confirmedFacts)
            ? normalized.researchMeta.confirmedFacts.slice(0, 12).map((s) => String(s).slice(0, 220))
            : undefined,
          unverifiedFields: Array.isArray(normalized.researchMeta.unverifiedFields)
            ? normalized.researchMeta.unverifiedFields.slice(0, 12).map((s) => String(s).slice(0, 220))
            : undefined,
          sourceUrls: Array.isArray(normalized.researchMeta.sourceUrls)
            ? normalized.researchMeta.sourceUrls
                .filter((s) => s && typeof s.url === 'string' && /^https?:\/\//i.test(s.url))
                .slice(0, 10)
                .map((s) => ({
                  title: String(s.title || s.url).slice(0, 160),
                  url: String(s.url).slice(0, 500),
                }))
            : [],
          searchQueries: Array.isArray(normalized.researchMeta.searchQueries)
            ? normalized.researchMeta.searchQueries.slice(0, 6).map((s) => String(s).slice(0, 160))
            : undefined,
          visionSummary: clampStr(normalized.researchMeta.visionSummary, 600),
          visionModel: clampStr(normalized.researchMeta.visionModel, 100) || 'gemini-3.5-flash-lite',
          searchIntegration: clampStr(normalized.researchMeta.searchIntegration, 180) || 'googleSearch',
          searchStatus: normalized.researchMeta.searchStatus,
          searchWarning: clampStr(normalized.researchMeta.searchWarning, 500),
          imageSourceKind: normalized.researchMeta.imageSourceKind,
          researchedAt: clampStr(normalized.researchMeta.researchedAt, 64) || '',
          fingerprint: clampStr(normalized.researchMeta.fingerprint, 320) || '',
          approvedByAdmin: normalized.researchMeta.approvedByAdmin,
          approvedAt: clampStr(normalized.researchMeta.approvedAt, 64),
        }
      : undefined,
    size: clampStr(normalized.size, 64),
    countryOfOrigin: clampStr(normalized.countryOfOrigin, 80),
    rating: Number(normalized.rating) || 0,
    reviewCount: Math.max(0, Number(normalized.reviewCount) || 0),
    featured: Boolean(normalized.featured),
    bestSeller: Boolean(normalized.bestSeller),
    newArrival: Boolean(normalized.newArrival),
    trending: Boolean(normalized.trending),
    seoTitle: clampStr(normalized.seoTitle, 160),
    seoDescription: clampStr(normalized.seoDescription, 320),
    seoSummary: normalized.seoSummary,
    slug: clampStr(normalized.slug, 160),
    translationStatus: normalized.translationStatus,
    translationUpdatedAt: clampStr(normalized.translationUpdatedAt, 64),
    englishContentUpdatedAt: clampStr(normalized.englishContentUpdatedAt, 64),
  });
}

export function sanitizeStockMovementForFirestore(movement: StockMovement): Record<string, unknown> {
  return stripUndefined({
    id: movement.id,
    productId: movement.productId,
    productName: clampStr(movement.productName, 160),
    sku: clampStr(movement.sku, 64),
    type: movement.type,
    quantityDelta: Number(movement.quantityDelta),
    previousStock: Number(movement.previousStock),
    newStock: Number(movement.newStock),
    unitPurchasePrice: movement.unitPurchasePrice !== undefined ? Number(movement.unitPurchasePrice) : undefined,
    batchNumber: clampStr(movement.batchNumber, 64),
    supplierName: clampStr(movement.supplierName, 120),
    orderId: clampStr(movement.orderId, 64),
    reason: clampStr(movement.reason, 300) || 'Inventory update',
    performedBy: clampStr(movement.performedBy, 120) || 'admin',
    createdAt: serverTimestamp(),
  });
}

export function sanitizeOrderForFirestore(order: Order): Record<string, unknown> {
  return stripUndefined({
    id: order.id,
    orderNumber: clampStr(order.orderNumber, 64),
    userId: clampStr(order.userId, 128),
    customerId: clampStr(order.customerId, 128),
    customerName: clampStr(order.customerName, 120),
    phone: clampStr(order.phone, 20),
    altPhone: clampStr(order.altPhone, 20),
    district: clampStr(order.district, 64),
    upazila: clampStr(order.upazila, 64),
    address: clampStr(order.address, 320),
    deliveryMethod: order.deliveryMethod,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    paymentPurpose: order.paymentPurpose,
    advancePaymentRequired: order.advancePaymentRequired,
    requiredAdvanceAmount: order.requiredAdvanceAmount,
    advancePaymentStatus: order.advancePaymentStatus,
    advancePaidAmount: order.advancePaidAmount,
    remainingCODAmount: order.remainingCODAmount,
    status: order.status,
    subtotal: Number(order.subtotal) || 0,
    discount: Number(order.discount) || 0,
    deliveryCharge: Number(order.deliveryCharge) || 0,
    totalAmount: Number(order.totalAmount) || 0,
    cogsTotal: Number(order.cogsTotal) || 0,
    couponCode: clampStr(order.couponCode, 40),
    paymentId: clampStr(order.paymentId, 128),
    paymentSubmissionId: clampStr(order.paymentSubmissionId, 128),
    merchantInvoice: clampStr(order.merchantInvoice, 80),
    gatewayName: order.gatewayName,
    verifiedTransactionId: clampStr(order.verifiedTransactionId, 120),
    paidAt: clampStr(order.paidAt, 40),
    courierName: order.courierName,
    courierTrackingId: clampStr(order.courierTrackingId, 80),
    courierStatus: clampStr(order.courierStatus, 80),
    courierMode: order.courierMode,
    stockDeducted: Boolean(order.stockDeducted),
    stockReserved: order.stockReserved !== undefined ? Boolean(order.stockReserved) : undefined,
    stockFinalized: order.stockFinalized !== undefined ? Boolean(order.stockFinalized) : undefined,
    orderNotes: clampStr(order.orderNotes, 1200),
    items: order.items.slice(0, 50),
    activityLog: order.activityLog.slice(-50),
  });
}

export function sanitizePaymentTransactionForFirestore(txRec: PaymentTransaction): Record<string, unknown> {
  return stripUndefined({
    paymentId: clampStr(txRec.paymentId, 128),
    orderId: clampStr(txRec.orderId, 128),
    orderNumber: clampStr(txRec.orderNumber, 64),
    userId: clampStr(txRec.userId, 128),
    customerId: clampStr(txRec.customerId, 128),
    customerName: clampStr(txRec.customerName, 120),
    customerPhone: clampStr(txRec.customerPhone, 24),
    gatewayName: txRec.gatewayName,
    paymentMethod: txRec.method,
    merchantInvoice: clampStr(txRec.merchantInvoice, 80),
    gatewayReference: clampStr(txRec.gatewayReference, 160),
    transactionId: clampStr(txRec.transactionId, 120),
    requestedAmount: Math.max(0, Number(txRec.requestedAmount) || 0),
    verifiedAmount: txRec.verifiedAmount !== undefined ? Math.max(0, Number(txRec.verifiedAmount) || 0) : undefined,
    currency: 'BDT',
    paymentStatus: txRec.paymentStatus,
    orderStatus: txRec.orderStatus,
    gatewayMode: txRec.mode,
    gatewayResponse: txRec.gatewayResponse && isPlainObject(txRec.gatewayResponse) ? txRec.gatewayResponse : undefined,
    verificationLogs: Array.isArray(txRec.verificationLogs) ? txRec.verificationLogs.slice(-50) : [],
    investigationReason: clampStr(txRec.investigationReason, 400),
    flaggedForInvestigation: Boolean(txRec.flaggedForInvestigation),
    reconciledManually: Boolean(txRec.reconciledManually),
    reconciliationReason: clampStr(txRec.reconciliationReason, 400),
    settlementRef: clampStr(txRec.settlementRef, 120),
    reconciledBy: clampStr(txRec.reconciledBy, 120),
    initiatedAt: clampStr(txRec.initiatedAt, 40),
    completedAt: clampStr(txRec.completedAt, 40),
    verifiedAt: clampStr(txRec.verifiedAt, 40),
    expiresAt: clampStr(txRec.expiresAt, 40),
  });
}

export function sanitizeCustomerForFirestore(customer: Customer): Record<string, unknown> {
  return stripUndefined({
    id: customer.id,
    userId: clampStr(customer.userId, 128),
    fullName: clampStr(customer.fullName, 120),
    phone: clampStr(customer.phone, 20),
    altPhone: clampStr(customer.altPhone, 20),
    email: clampStr(customer.email, 160),
    address: clampStr(customer.address, 320),
    district: clampStr(customer.district, 64),
    totalOrders: Math.max(0, Number(customer.totalOrders) || 0),
    deliveredOrders: Math.max(0, Number(customer.deliveredOrders) || 0),
    cancelledOrders: Math.max(0, Number(customer.cancelledOrders) || 0),
    returnedOrders: Math.max(0, Number(customer.returnedOrders) || 0),
    totalSpending: Math.max(0, Number(customer.totalSpending) || 0),
    customerType: customer.customerType,
    manualRiskNote: clampStr(customer.manualRiskNote, 500),
    blocked: customer.blocked !== undefined ? Boolean(customer.blocked) : undefined,
    blockedReason: clampStr(customer.blockedReason, 400),
    blockedAt: clampStr(customer.blockedAt, 64),
    firstPurchaseDate: customer.firstPurchaseDate,
    lastPurchaseDate: customer.lastPurchaseDate,
  });
}

export const DEFAULT_PAGE_SIZE = 20;
export type PageSizeOption = 20 | 50 | 100;

export interface PaginatedPageResult<T> {
  items: T[];
  firstDoc: QueryDocumentSnapshot<DocumentData> | null;
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  pageSize: number;
  docsRead: number;
}

export interface DashboardSummaryMetrics {
  totalProducts: number;
  lowStockProductsCount: number;
  totalOrders: number;
  todaysOrdersCount: number;
  monthlySalesAmount: number;
  totalRevenueAmount: number;
  totalCustomers: number;
  pendingPaymentsCount: number;
  pendingSubmissionsCount: number;
  recentOrders: Order[];
  lowStockProducts: Product[];
  generatedAt: string;
}

export interface ProductCostingRecord {
  id: string;
  purchasePrice: number;
  supplierName?: string;
}

export interface LoadedAdminSnapshot {
  products?: Product[];
  productCostings?: Record<string, ProductCostingRecord>;
  orders?: Order[];
  customers?: Customer[];
  stockMovements?: StockMovement[];
  verificationCodes?: VerificationCode[];
  suppliers?: Supplier[];
  purchases?: PurchaseOrder[];
  payments?: PaymentRecord[];
  paymentTransactions?: PaymentTransaction[];
  paymentGatewaySettings?: PaymentGatewaySettingItem[];
  manualPaymentSettings?: ManualPaymentMethodConfig[];
  paymentSubmissions?: PaymentSubmission[];
  paymentVerifications?: PaymentVerificationRecord[];
  expenses?: ExpenseRecord[];
  coupons?: Coupon[];
  reviews?: ProductReview[];
  returnRequests?: ReturnRequest[];
  storeSettings?: StoreSettings;
  homepageCampaigns?: HomepageCampaign[];
  advertisingSettings?: HomepageAdvertisingSettings;
  homepagePromoSlots?: Record<HomepagePromoSlotId, HomepagePromoSlotConfig>;
  adminUsers?: AdminUserRecord[];
  auditLogs?: AuditLog[];
  loadedCollections: string[];
}

function isMissingIndexError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  return code === 'failed-precondition' || msg.includes('requires an index') || msg.includes('failed-precondition');
}

export async function fsListCollectionPage<T>(params: {
  colName: string;
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
  constraints?: QueryConstraint[];
  orderByField?: string;
  orderDirection?: 'asc' | 'desc';
  mapItem?: (raw: Record<string, unknown>, id: string) => T;
  cacheKey?: string;
  cacheTtlMs?: number;
}): Promise<PaginatedPageResult<T>> {
  const {
    colName,
    pageSize = DEFAULT_PAGE_SIZE,
    afterDoc = null,
    constraints = [],
    orderByField,
    orderDirection = 'desc',
    mapItem,
    cacheKey,
    cacheTtlMs,
  } = params;

  const safeLimit = Math.min(100, Math.max(1, Number(pageSize) || DEFAULT_PAGE_SIZE));

  if (cacheKey && !afterDoc) {
    const cached = getCachedFirestoreSlice<PaginatedPageResult<T>>(cacheKey);
    if (cached) return cached;
  }

  assertFirestoreReadQuotaAvailable(colName);

  const dedupeKey = `page:${colName}:${safeLimit}:${afterDoc?.id || 'first'}:${cacheKey || 'nocache'}`;

  return deduplicateFirestoreRequest(dedupeKey, async () => {
    const buildConstraints = (useDocIdFallback: boolean): QueryConstraint[] => {
      const list: QueryConstraint[] = [...constraints];
      if (useDocIdFallback) {
        list.push(orderBy(documentId()));
      } else if (orderByField) {
        list.push(orderBy(orderByField, orderDirection));
      } else {
        list.push(orderBy(documentId()));
      }
      if (afterDoc) {
        list.push(startAfter(afterDoc));
      }
      list.push(limit(safeLimit + 1));
      return list;
    };

    try {
      let snap;
      try {
        snap = await getDocs(query(collection(db, colName), ...buildConstraints(false)));
      } catch (innerErr) {
        if (orderByField && isMissingIndexError(innerErr)) {
          snap = await getDocs(query(collection(db, colName), ...buildConstraints(true)));
        } else {
          throw innerErr;
        }
      }

      const docsRead = snap.docs.length;
      recordFirestoreRead(colName, docsRead);

      const hasMore = snap.docs.length > safeLimit;
      const pageDocs = hasMore ? snap.docs.slice(0, safeLimit) : snap.docs;
      const items = pageDocs.map((d) => {
        const normalized = normalizeTimestamps<Record<string, unknown>>(d.data() as Record<string, unknown>);
        return mapItem ? mapItem(normalized, d.id) : (normalized as unknown as T);
      });

      const pageResult: PaginatedPageResult<T> = {
        items,
        firstDoc: pageDocs[0] ?? null,
        lastDoc: pageDocs[pageDocs.length - 1] ?? null,
        hasMore,
        pageSize: safeLimit,
        docsRead,
      };

      // Cache plain serializable item pages only when first page & no DocumentSnapshot dependency needed by caller
      if (cacheKey && !afterDoc && cacheTtlMs && !hasMore) {
        setCachedFirestoreSlice(cacheKey, pageResult, cacheTtlMs);
      }

      return pageResult;
    } catch (err) {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      throw err;
    }
  });
}

// --- TARGETED PUBLIC STOREFRONT & PRODUCT READS (NO BULK COLLECTION DUMPS) ---

export async function fsFetchPublicStorefrontSettings(
  baseFallbackOrOptions?:
    | StoreSettings
    | { baseFallback?: StoreSettings; forceFresh?: boolean }
): Promise<{
  storeSettings?: StoreSettings;
  advertisingSettings?: HomepageAdvertisingSettings;
  docsRead: number;
}> {
  const options =
    baseFallbackOrOptions &&
    ('forceFresh' in baseFallbackOrOptions || 'baseFallback' in baseFallbackOrOptions)
      ? (baseFallbackOrOptions as { baseFallback?: StoreSettings; forceFresh?: boolean })
      : { baseFallback: baseFallbackOrOptions as StoreSettings | undefined, forceFresh: false };

  const forceFresh = Boolean(options.forceFresh);
  const baseFallback = options.baseFallback;

  const cacheKey = 'store_settings:public';
  if (forceFresh) {
    invalidateFirestoreCache('store_settings:');
  } else {
    const cached = getCachedFirestoreSlice<{
      storeSettings?: StoreSettings;
      advertisingSettings?: HomepageAdvertisingSettings;
      docsRead: number;
    }>(cacheKey);
    if (cached) return { ...cached, docsRead: 0 };
  }

  assertFirestoreReadQuotaAvailable('storeSettings/public');

  const requestKey = forceFresh ? 'public:store_settings:fresh' : 'public:store_settings';
  return deduplicateFirestoreRequest(requestKey, async () => {
    let docsRead = 0;
    let resolvedSettings: StoreSettings | undefined = baseFallback ? { ...baseFallback } : undefined;
    let resolvedAdSettings: HomepageAdvertisingSettings | undefined;

    try {
      const [defaultSnap, generalSnap, heroSnap, adSnap] = await Promise.all([
        readDocPreferServer(doc(db, 'storeSettings', 'default'), forceFresh),
        readDocPreferServer(doc(db, 'website_settings', 'general'), forceFresh),
        readDocPreferServer(doc(db, 'website_settings', 'homepage_hero'), forceFresh),
        readDocPreferServer(doc(db, 'website_settings', 'advertising_settings'), forceFresh),
      ]);

      docsRead +=
        (defaultSnap.exists() ? 1 : 0) +
        (generalSnap.exists() ? 1 : 0) +
        (heroSnap.exists() ? 1 : 0) +
        (adSnap.exists() ? 1 : 0);
      recordFirestoreRead('storeSettings', defaultSnap.exists() ? 1 : 0);
      recordFirestoreRead(
        'website_settings',
        (generalSnap.exists() ? 1 : 0) + (heroSnap.exists() ? 1 : 0) + (adSnap.exists() ? 1 : 0)
      );

      if (defaultSnap.exists()) {
        // storeSettings/default is the authoritative single source of truth; preserve empty strings & false booleans
        resolvedSettings = normalizeTimestamps<StoreSettings>(
          defaultSnap.data() as Record<string, unknown>
        );
      } else if (generalSnap.exists() || heroSnap.exists()) {
        resolvedSettings = (baseFallback ? { ...baseFallback } : {}) as StoreSettings;
      }

      if (generalSnap.exists()) {
        const d = generalSnap.data();
        if (d) {
          const cur = (resolvedSettings || {}) as StoreSettings;
          resolvedSettings = {
            ...cur,
            brandName: cur.brandName !== undefined ? cur.brandName : d.brand?.name,
            footerTagline: cur.footerTagline !== undefined ? cur.footerTagline : d.brand?.tagline,
            brandDescription: cur.brandDescription !== undefined ? cur.brandDescription : d.brand?.description,
            phone: cur.phone !== undefined ? cur.phone : d.contact?.phone,
            whatsapp: cur.whatsapp !== undefined ? cur.whatsapp : d.contact?.whatsapp,
            businessGmail: cur.businessGmail !== undefined ? cur.businessGmail : d.contact?.email,
            supportEmail: cur.supportEmail !== undefined ? cur.supportEmail : d.contact?.supportEmail,
            addressLine1: cur.addressLine1 !== undefined ? cur.addressLine1 : d.address?.line1,
            addressLine2: cur.addressLine2 !== undefined ? cur.addressLine2 : d.address?.line2,
            city: cur.city !== undefined ? cur.city : d.address?.city,
            postalCode: cur.postalCode !== undefined ? cur.postalCode : d.address?.postalCode,
            country: cur.country !== undefined ? cur.country : d.address?.country,
            googleMapsUrl: cur.googleMapsUrl !== undefined ? cur.googleMapsUrl : d.address?.googleMapsUrl,
            socialLinks: cur.socialLinks !== undefined ? cur.socialLinks : d.socialLinks,
            collections: cur.collections !== undefined ? cur.collections : d.collections,
            clientServices: cur.clientServices !== undefined ? cur.clientServices : d.clientServices,
            newsletterHeading: cur.newsletterHeading !== undefined ? cur.newsletterHeading : d.newsletter?.heading,
            newsletterSubtitle: cur.newsletterSubtitle !== undefined ? cur.newsletterSubtitle : d.newsletter?.description,
            newsletterPlaceholder: cur.newsletterPlaceholder !== undefined ? cur.newsletterPlaceholder : d.newsletter?.placeholder,
            newsletterButtonText: cur.newsletterButtonText !== undefined ? cur.newsletterButtonText : d.newsletter?.buttonText,
            newsletterEnabled: cur.newsletterEnabled !== undefined ? cur.newsletterEnabled : d.newsletter?.enabled,
            copyrightText: cur.copyrightText !== undefined ? cur.copyrightText : d.copyright?.text,
            copyrightYear: cur.copyrightYear !== undefined ? cur.copyrightYear : d.copyright?.year,
            copyrightBrand: cur.copyrightBrand !== undefined ? cur.copyrightBrand : d.copyright?.brand,
            currencyDisplay: cur.currencyDisplay !== undefined ? cur.currencyDisplay : d.copyright?.currency,
            paymentMethodsText: cur.paymentMethodsText !== undefined ? cur.paymentMethodsText : d.copyright?.paymentMethods,
            logoUrl: cur.logoUrl !== undefined ? cur.logoUrl : d.branding?.logoUrl,
            faviconUrl: cur.faviconUrl !== undefined ? cur.faviconUrl : d.branding?.faviconUrl,
            currencyCode: cur.currencyCode !== undefined ? cur.currencyCode : d.currency?.code,
            currencySymbol: cur.currencySymbol !== undefined ? cur.currencySymbol : d.currency?.symbol,
            freeDeliveryThreshold: cur.freeDeliveryThreshold !== undefined ? cur.freeDeliveryThreshold : d.deliveryCharges?.freeDeliveryThreshold,
            aboutUsContent: cur.aboutUsContent !== undefined ? cur.aboutUsContent : d.cmsPages?.aboutUsContent,
            privacyPolicyContent: cur.privacyPolicyContent !== undefined ? cur.privacyPolicyContent : d.cmsPages?.privacyPolicyContent,
            termsContent: cur.termsContent !== undefined ? cur.termsContent : d.cmsPages?.termsContent,
            refundPolicyContent: cur.refundPolicyContent !== undefined ? cur.refundPolicyContent : d.cmsPages?.refundPolicyContent,
            websiteFaqs: cur.websiteFaqs !== undefined ? cur.websiteFaqs : d.cmsPages?.websiteFaqs,
            invoiceSettings: cur.invoiceSettings !== undefined ? cur.invoiceSettings : d.invoiceSettings,
            notificationEvents: cur.notificationEvents !== undefined ? cur.notificationEvents : d.notifications?.events,
            insideDhakaDeliveryCharge: cur.insideDhakaDeliveryCharge !== undefined ? cur.insideDhakaDeliveryCharge : d.deliveryCharges?.insideDhaka,
            outsideDhakaDeliveryCharge: cur.outsideDhakaDeliveryCharge !== undefined ? cur.outsideDhakaDeliveryCharge : d.deliveryCharges?.outsideDhaka,
            expressDhakaDeliveryCharge: cur.expressDhakaDeliveryCharge !== undefined ? cur.expressDhakaDeliveryCharge : d.deliveryCharges?.expressDhaka,
            codAdvancePaymentRequired: cur.codAdvancePaymentRequired !== undefined ? cur.codAdvancePaymentRequired : d.codAdvance?.required,
            codAdvanceNumber: cur.codAdvanceNumber !== undefined ? cur.codAdvanceNumber : d.codAdvance?.number,
            codAdvanceInstruction: cur.codAdvanceInstruction !== undefined ? cur.codAdvanceInstruction : d.codAdvance?.instruction,
            telegramAlertsEnabled: cur.telegramAlertsEnabled !== undefined ? cur.telegramAlertsEnabled : d.notifications?.telegramAlertsEnabled,
            adminTelegramChatId: cur.adminTelegramChatId !== undefined ? cur.adminTelegramChatId : d.notifications?.adminTelegramChatId,
            adminSoundEnabled: cur.adminSoundEnabled !== undefined ? cur.adminSoundEnabled : d.notifications?.adminSoundEnabled,
            adminSoundVolume: cur.adminSoundVolume !== undefined ? cur.adminSoundVolume : d.notifications?.adminSoundVolume,
          } as StoreSettings;
        }
      }

      if (heroSnap.exists() && resolvedSettings) {
        const h = heroSnap.data();
        if (h) {
          resolvedSettings = {
            ...resolvedSettings,
            heroMediaType: resolvedSettings.heroMediaType !== undefined ? resolvedSettings.heroMediaType : h.heroMediaType,
            heroSlides: resolvedSettings.heroSlides !== undefined ? resolvedSettings.heroSlides : h.heroSlides,
            heroSlideshowSettings: resolvedSettings.heroSlideshowSettings !== undefined ? resolvedSettings.heroSlideshowSettings : h.heroSlideshowSettings,
            heroVideo: resolvedSettings.heroVideo !== undefined ? resolvedSettings.heroVideo : h.heroVideo,
            heroOffer: resolvedSettings.heroOffer !== undefined ? resolvedSettings.heroOffer : h.heroOffer,
          };
        }
      }

      // Only consult /api/store-settings if Firestore does not yet have any storeSettings document
      if (!resolvedSettings) {
        try {
          const srvRes = await fetch('/api/store-settings').catch(() => null);
          if (srvRes && srvRes.ok) {
            const srvData = (await srvRes.json()) as { ok?: boolean; settings?: Partial<StoreSettings> };
            if (srvData?.settings && typeof srvData.settings === 'object') {
              resolvedSettings = srvData.settings as StoreSettings;
            }
          }
        } catch {
          // Non-fatal fallback guard
        }
      }

      if (resolvedSettings) {
        const hydrated = await hydrateStorefrontAssetPointers(resolvedSettings, forceFresh);
        resolvedSettings = hydrated.settings;
        docsRead += hydrated.reads;
        if (hydrated.reads > 0) recordFirestoreRead('website_settings', hydrated.reads);

        delete (resolvedSettings as unknown as Record<string, unknown>).telegramBotToken;
        delete (resolvedSettings as unknown as Record<string, unknown>).whatsappAlertsEnabled;
        delete (resolvedSettings as unknown as Record<string, unknown>).adminWhatsappNumber;
        delete (resolvedSettings as unknown as Record<string, unknown>).whatsappSenderNumber;
      }

      if (adSnap.exists()) {
        resolvedAdSettings = normalizeTimestamps<HomepageAdvertisingSettings>(
          adSnap.data() as Record<string, unknown>
        );
      }

      const payload = {
        storeSettings: resolvedSettings,
        advertisingSettings: resolvedAdSettings,
        docsRead,
      };
      setCachedFirestoreSlice(cacheKey, payload, CACHE_TTL_MS.STORE_SETTINGS);
      return payload;
    } catch (err) {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      throw err;
    }
  });
}

async function hydratePromoSlotAssets(
  slot: HomepagePromoSlotConfig,
  forceFresh = false
): Promise<{ slot: HomepagePromoSlotConfig; reads: number }> {
  const assetIds = new Set<string>();
  const extractAssetId = (val?: string): string | null => {
    if (!val || typeof val !== 'string' || !val.startsWith(STORE_ASSET_PREFIX)) return null;
    const rawId = val.slice(STORE_ASSET_PREFIX.length).trim();
    return /^[a-zA-Z0-9_-]{1,128}$/.test(rawId) ? rawId : null;
  };

  for (const s of slot.slides || []) {
    const id = extractAssetId(s.imageUrl);
    if (id) assetIds.add(id);
  }
  for (const s of slot.publishedSnapshot?.slides || []) {
    const id = extractAssetId(s.imageUrl);
    if (id) assetIds.add(id);
  }

  if (assetIds.size === 0) {
    return { slot, reads: 0 };
  }

  const assetMap = new Map<string, string>();
  const entries = await Promise.all(
    Array.from(assetIds).map(async (id) => {
      try {
        const snap = await readDocPreferServer(doc(db, 'website_settings', id), forceFresh);
        if (snap.exists()) {
          const data = snap.data() as { dataUrl?: unknown };
          if (typeof data?.dataUrl === 'string' && data.dataUrl.trim()) {
            return [id, data.dataUrl] as const;
          }
        }
      } catch {
        // Non-fatal asset lookup guard
      }
      return [id, ''] as const;
    })
  );
  for (const [id, dataUrl] of entries) {
    if (dataUrl) assetMap.set(id, dataUrl);
  }

  const resolveSlides = (list: HomepagePromoSlide[]): HomepagePromoSlide[] =>
    list.map((slide) => {
      const id = extractAssetId(slide.imageUrl);
      if (!id) return slide;
      return { ...slide, imageUrl: assetMap.get(id) || '' };
    });

  return {
    reads: assetIds.size,
    slot: {
      ...slot,
      slides: resolveSlides(slot.slides || []),
      publishedSnapshot: slot.publishedSnapshot
        ? {
            ...slot.publishedSnapshot,
            slides: resolveSlides(slot.publishedSnapshot.slides || []),
          }
        : slot.publishedSnapshot,
    },
  };
}

export async function fsFetchHomepagePromoSlots(options?: {
  forceFresh?: boolean;
}): Promise<Record<HomepagePromoSlotId, HomepagePromoSlotConfig>> {
  const forceFresh = Boolean(options?.forceFresh);
  const cacheKey = 'promo_slots:public';
  if (forceFresh) {
    invalidateFirestoreCache('promo_slots:');
  } else {
    const cached = getCachedFirestoreSlice<Record<HomepagePromoSlotId, HomepagePromoSlotConfig>>(cacheKey);
    if (cached) return cached;
  }

  assertFirestoreReadQuotaAvailable('website_settings/promo_campaigns');
  return deduplicateFirestoreRequest(
    forceFresh ? 'public:promo_slots:fresh' : 'public:promo_slots',
    async () => {
      try {
        const snaps = await Promise.all(
          PROMO_SLOT_IDS.map((slotId) =>
            readDocPreferServer(
              doc(db, 'website_settings', PROMO_SLOT_METADATA[slotId].docId),
              forceFresh
            )
          )
        );
        const existingCount = snaps.filter((s) => s.exists()).length;
        if (existingCount > 0) recordFirestoreRead('website_settings', existingCount);

        const base = createDefaultPromoSlotsMap();
        await Promise.all(
          PROMO_SLOT_IDS.map(async (slotId, idx) => {
            const snap = snaps[idx];
            if (!snap.exists()) return;
            const normalized = normalizePromoSlotConfig(
              slotId,
              normalizeTimestamps<HomepagePromoSlotConfig>(
                snap.data() as Record<string, unknown>
              )
            );
            const hydrated = await hydratePromoSlotAssets(normalized, forceFresh);
            if (hydrated.reads > 0) recordFirestoreRead('website_settings', hydrated.reads);
            base[slotId] = hydrated.slot;
          })
        );

        setCachedFirestoreSlice(cacheKey, base, CACHE_TTL_MS.STORE_SETTINGS);
        return base;
      } catch (err) {
        if (isFirestoreQuotaExceededError(err)) {
          markFirestoreReadQuotaExhausted(err);
        }
        throw err;
      }
    }
  );
}

export async function fsFetchPublicPaymentConfigs(): Promise<{
  paymentGatewaySettings: PaymentGatewaySettingItem[];
  manualPaymentSettings: ManualPaymentMethodConfig[];
  docsRead: number;
}> {
  const cacheKey = 'payment_configs:public';
  const cached = getCachedFirestoreSlice<{
    paymentGatewaySettings: PaymentGatewaySettingItem[];
    manualPaymentSettings: ManualPaymentMethodConfig[];
    docsRead: number;
  }>(cacheKey);
  if (cached) return { ...cached, docsRead: 0 };

  assertFirestoreReadQuotaAvailable('payment_settings');

  return deduplicateFirestoreRequest('public:payment_configs', async () => {
    try {
      const [gwSnap, manualSnap] = await Promise.all([
        getDocs(query(collection(db, 'payment_gateway_settings'), limit(10))),
        getDocs(query(collection(db, 'payment_settings'), limit(10))),
      ]);
      recordFirestoreRead('payment_gateway_settings', gwSnap.docs.length);
      recordFirestoreRead('payment_settings', manualSnap.docs.length);

      const payload = {
        paymentGatewaySettings: gwSnap.docs.map((d) =>
          normalizeTimestamps<PaymentGatewaySettingItem>(d.data() as Record<string, unknown>)
        ),
        manualPaymentSettings: manualSnap.docs.map((d) =>
          normalizeTimestamps<ManualPaymentMethodConfig>(d.data() as Record<string, unknown>)
        ),
        docsRead: gwSnap.docs.length + manualSnap.docs.length,
      };
      setCachedFirestoreSlice(cacheKey, payload, CACHE_TTL_MS.PAYMENT_SETTINGS);
      return payload;
    } catch (err) {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      throw err;
    }
  });
}

export async function fsFetchHomepageCampaigns(options?: { forceFresh?: boolean }): Promise<HomepageCampaign[]> {
  const cacheKey = 'homepage_campaigns:active_list';
  if (options?.forceFresh) {
    invalidateFirestoreCache('homepage_campaigns:');
  } else {
    const cached = getCachedFirestoreSlice<HomepageCampaign[]>(cacheKey);
    if (cached) return cached;
  }

  assertFirestoreReadQuotaAvailable('homepage_campaigns');
  return deduplicateFirestoreRequest(
    options?.forceFresh ? 'public:homepage_campaigns:fresh' : 'public:homepage_campaigns',
    async () => {
      try {
        const snap = await getDocs(
          query(collection(db, 'homepage_campaigns'), orderBy('displayOrder', 'asc'), limit(25))
        );
        recordFirestoreRead('homepage_campaigns', snap.docs.length);
        const list = snap.docs
          .map((d) => normalizeTimestamps<HomepageCampaign>(d.data() as Record<string, unknown>))
          .sort((a, b) => a.displayOrder - b.displayOrder);
        setCachedFirestoreSlice(cacheKey, list, CACHE_TTL_MS.CAMPAIGNS);
        return list;
      } catch (err) {
        if (isFirestoreQuotaExceededError(err)) {
          markFirestoreReadQuotaExhausted(err);
        }
        throw err;
      }
    }
  );
}

export async function fsFetchCouponsList(maxDocs = 20): Promise<Coupon[]> {
  const cacheKey = `coupons:list:${maxDocs}`;
  const cached = getCachedFirestoreSlice<Coupon[]>(cacheKey);
  if (cached) return cached;

  assertFirestoreReadQuotaAvailable('coupons');
  return deduplicateFirestoreRequest(`public:coupons:${maxDocs}`, async () => {
    try {
      const snap = await getDocs(query(collection(db, 'coupons'), limit(Math.min(50, maxDocs))));
      recordFirestoreRead('coupons', snap.docs.length);
      const list = snap.docs.map((d) => normalizeTimestamps<Coupon>(d.data() as Record<string, unknown>));
      setCachedFirestoreSlice(cacheKey, list, CACHE_TTL_MS.COUPONS);
      return list;
    } catch (err) {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      throw err;
    }
  });
}

export async function fsFetchProductById(productId: string): Promise<Product | null> {
  const cleanId = productId.trim();
  if (!cleanId) return null;

  const cacheKey = `products:detail:${cleanId}`;
  const cached = getCachedFirestoreSlice<Product>(cacheKey);
  if (cached) return cached;

  assertFirestoreReadQuotaAvailable(`products/${cleanId}`);
  return deduplicateFirestoreRequest(`product:${cleanId}`, async () => {
    try {
      const snap = await getDoc(doc(db, 'products', cleanId));
      recordFirestoreRead('products', snap.exists() ? 1 : 0);
      if (!snap.exists()) return null;
      const product = normalizeProductRecord(
        normalizeTimestamps<Product>(snap.data() as Record<string, unknown>)
      );
      setCachedFirestoreSlice(cacheKey, product, CACHE_TTL_MS.PRODUCTS_PAGE);
      return product;
    } catch (err) {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      throw err;
    }
  });
}

/**
 * Checkout safety: ALWAYS reads live server/fresh product prices & stock so outdated cache values are never trusted during order placement.
 */
export async function fsFetchFreshCheckoutProducts(productIds: string[]): Promise<Product[]> {
  const uniqueIds = Array.from(new Set(productIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return [];

  assertFirestoreReadQuotaAvailable('products/checkout-verify');

  const key = `checkout:products:${uniqueIds.slice().sort().join(',')}`;
  return deduplicateFirestoreRequest(key, async () => {
    try {
      const snaps = await Promise.all(
        uniqueIds.map(async (id) => {
          const ref = doc(db, 'products', id);
          try {
            return await getDocFromServer(ref);
          } catch (serverErr) {
            if (isFirestoreQuotaExceededError(serverErr)) throw serverErr;
            return await getDoc(ref);
          }
        })
      );
      recordFirestoreRead('products', snaps.filter((s) => s.exists()).length);
      return snaps
        .filter((s) => s.exists())
        .map((s) => normalizeProductRecord(normalizeTimestamps<Product>(s.data() as Record<string, unknown>)));
    } catch (err) {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      throw err;
    }
  });
}

export async function fsFetchProductReviews(productId: string, pageSize = 20): Promise<ProductReview[]> {
  const cacheKey = `reviews:product:${productId}:${pageSize}`;
  const cached = getCachedFirestoreSlice<ProductReview[]>(cacheKey);
  if (cached) return cached;

  assertFirestoreReadQuotaAvailable(`reviews/product/${productId}`);
  return deduplicateFirestoreRequest(cacheKey, async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'reviews'), where('productId', '==', productId), limit(pageSize))
      );
      recordFirestoreRead('reviews', snap.docs.length);
      const list = snap.docs
        .map((d) => normalizeTimestamps<ProductReview>(d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setCachedFirestoreSlice(cacheKey, list, CACHE_TTL_MS.PRODUCT_REVIEWS);
      return list;
    } catch (err) {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      throw err;
    }
  });
}

export async function fsFindCustomerByPhone(phone: string): Promise<Customer | null> {
  const clean = phone.trim();
  if (!clean) return null;
  assertFirestoreReadQuotaAvailable('customers/phone-lookup');
  return deduplicateFirestoreRequest(`customers:phone:${clean}`, async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'customers'), where('phone', '==', clean), limit(1))
      );
      recordFirestoreRead('customers', snap.docs.length);
      if (snap.empty) return null;
      return normalizeTimestamps<Customer>(snap.docs[0].data() as Record<string, unknown>);
    } catch (err) {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      return null;
    }
  });
}

// --- PAGINATED COLLECTION LOADERS (DEFAULT 20 / CONFIGURABLE 20|50|100 WITH CURSOR) ---

export async function fsFetchProductsPage(options?: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
  category?: string;
  forceFresh?: boolean;
}): Promise<PaginatedPageResult<Product>> {
  const pageSize = options?.pageSize ?? DEFAULT_PAGE_SIZE;
  const constraints: QueryConstraint[] = [];
  if (options?.category && options.category !== 'All') {
    constraints.push(where('category', '==', options.category));
  }
  const cacheKey =
    !options?.afterDoc && !options?.forceFresh
      ? `products:page:0:${pageSize}:${options?.category || 'All'}`
      : undefined;
  return fsListCollectionPage<Product>({
    colName: 'products',
    pageSize,
    afterDoc: options?.afterDoc ?? null,
    constraints,
    orderByField: 'name',
    orderDirection: 'asc',
    mapItem: (raw, docId) => normalizeProductRecord({ ...(raw as unknown as Product), id: String(raw.id || docId) }),
    cacheKey,
    cacheTtlMs: CACHE_TTL_MS.PRODUCTS_PAGE,
  });
}

export async function fsFetchOrdersPage(options: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
  uid?: string;
  isStaff: boolean;
  statusFilter?: string;
}): Promise<PaginatedPageResult<Order>> {
  const constraints: QueryConstraint[] = [];
  if (!options.isStaff && options.uid) {
    constraints.push(where('userId', '==', options.uid));
  }
  if (options.statusFilter && options.statusFilter !== 'all') {
    constraints.push(where('status', '==', options.statusFilter));
  }
  return fsListCollectionPage<Order>({
    colName: 'orders',
    pageSize: options.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options.afterDoc ?? null,
    constraints,
    orderByField: 'createdAt',
    orderDirection: 'desc',
  });
}

export async function fsFetchCustomersPage(options: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
  uid?: string;
  isStaff: boolean;
}): Promise<PaginatedPageResult<Customer>> {
  const constraints: QueryConstraint[] = [];
  if (!options.isStaff && options.uid) {
    constraints.push(where('userId', '==', options.uid));
  }
  return fsListCollectionPage<Customer>({
    colName: 'customers',
    pageSize: options.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options.afterDoc ?? null,
    constraints,
    orderByField: 'lastPurchaseDate',
    orderDirection: 'desc',
  });
}

export async function fsFetchStockMovementsPage(options?: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<PaginatedPageResult<StockMovement>> {
  return fsListCollectionPage<StockMovement>({
    colName: 'stockMovements',
    pageSize: options?.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options?.afterDoc ?? null,
    orderByField: 'createdAt',
    orderDirection: 'desc',
  });
}

export async function fsFetchVerificationCodesPage(options?: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<PaginatedPageResult<VerificationCode>> {
  return fsListCollectionPage<VerificationCode>({
    colName: 'verificationCodes',
    pageSize: options?.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options?.afterDoc ?? null,
    orderByField: 'createdAt',
    orderDirection: 'desc',
  });
}

export async function fsFetchSuppliersPage(options?: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<PaginatedPageResult<Supplier>> {
  return fsListCollectionPage<Supplier>({
    colName: 'suppliers',
    pageSize: options?.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options?.afterDoc ?? null,
    orderByField: 'companyName',
    orderDirection: 'asc',
  });
}

export async function fsFetchPurchasesPage(options?: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<PaginatedPageResult<PurchaseOrder>> {
  return fsListCollectionPage<PurchaseOrder>({
    colName: 'purchases',
    pageSize: options?.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options?.afterDoc ?? null,
    orderByField: 'createdAt',
    orderDirection: 'desc',
  });
}

export async function fsFetchPaymentsPage(options?: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<PaginatedPageResult<PaymentRecord>> {
  return fsListCollectionPage<PaymentRecord>({
    colName: 'payments',
    pageSize: options?.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options?.afterDoc ?? null,
    orderByField: 'createdAt',
    orderDirection: 'desc',
  });
}

export async function fsFetchPaymentTransactionsPage(options: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
  uid?: string;
  canViewAll: boolean;
}): Promise<PaginatedPageResult<PaymentTransaction>> {
  const constraints: QueryConstraint[] = [];
  if (!options.canViewAll && options.uid) {
    constraints.push(where('userId', '==', options.uid));
  }
  return fsListCollectionPage<PaymentTransaction>({
    colName: 'payment_transactions',
    pageSize: options.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options.afterDoc ?? null,
    constraints,
    orderByField: 'initiatedAt',
    orderDirection: 'desc',
  });
}

export async function fsFetchPaymentSubmissionsPage(options: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
  uid?: string;
  canViewAll: boolean;
  statusFilter?: string;
}): Promise<PaginatedPageResult<PaymentSubmission>> {
  const constraints: QueryConstraint[] = [];
  if (!options.canViewAll && options.uid) {
    constraints.push(where('userId', '==', options.uid));
  }
  if (options.statusFilter && options.statusFilter !== 'all') {
    constraints.push(where('paymentStatus', '==', options.statusFilter));
  }
  return fsListCollectionPage<PaymentSubmission>({
    colName: 'payment_submissions',
    pageSize: options.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options.afterDoc ?? null,
    constraints,
    orderByField: 'submittedAt',
    orderDirection: 'desc',
  });
}

export async function fsFetchPaymentVerificationsPage(options?: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<PaginatedPageResult<PaymentVerificationRecord>> {
  return fsListCollectionPage<PaymentVerificationRecord>({
    colName: 'payment_verifications',
    pageSize: options?.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options?.afterDoc ?? null,
    orderByField: 'createdAt',
    orderDirection: 'desc',
  });
}

export async function fsFetchExpensesPage(options?: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<PaginatedPageResult<ExpenseRecord>> {
  return fsListCollectionPage<ExpenseRecord>({
    colName: 'expenses',
    pageSize: options?.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options?.afterDoc ?? null,
    orderByField: 'date',
    orderDirection: 'desc',
  });
}

export async function fsFetchReviewsPage(options?: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
  productId?: string;
}): Promise<PaginatedPageResult<ProductReview>> {
  const constraints: QueryConstraint[] = [];
  if (options?.productId) {
    constraints.push(where('productId', '==', options.productId));
  }
  return fsListCollectionPage<ProductReview>({
    colName: 'reviews',
    pageSize: options?.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options?.afterDoc ?? null,
    constraints,
    orderByField: 'createdAt',
    orderDirection: 'desc',
  });
}

export async function fsFetchReturnRequestsPage(options: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
  uid?: string;
  isStaff: boolean;
}): Promise<PaginatedPageResult<ReturnRequest>> {
  const constraints: QueryConstraint[] = [];
  if (!options.isStaff && options.uid) {
    constraints.push(where('userId', '==', options.uid));
  }
  return fsListCollectionPage<ReturnRequest>({
    colName: 'returnRequests',
    pageSize: options.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options.afterDoc ?? null,
    constraints,
    orderByField: 'createdAt',
    orderDirection: 'desc',
  });
}

export async function fsFetchAdminUsersPage(options?: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<PaginatedPageResult<AdminUserRecord>> {
  return fsListCollectionPage<AdminUserRecord>({
    colName: 'admins',
    pageSize: options?.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options?.afterDoc ?? null,
    orderByField: 'createdAt',
    orderDirection: 'desc',
  });
}

export async function fsFetchAuditLogsPage(options?: {
  pageSize?: number;
  afterDoc?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<PaginatedPageResult<AuditLog>> {
  return fsListCollectionPage<AuditLog>({
    colName: 'auditLogs',
    pageSize: options?.pageSize ?? DEFAULT_PAGE_SIZE,
    afterDoc: options?.afterDoc ?? null,
    orderByField: 'createdAt',
    orderDirection: 'desc',
  });
}

// --- DASHBOARD SERVER-SIDE AGGREGATE SUMMARY (ZERO FULL-COLLECTION DOWNLOADS) ---

export async function fsFetchDashboardSummary(params: {
  role: AdminRole | null;
  forceRefresh?: boolean;
}): Promise<DashboardSummaryMetrics> {
  const roleKey = params.role || 'guest';
  const cacheKey = `dashboard:summary:${roleKey}`;
  if (!params.forceRefresh) {
    const cached = getCachedFirestoreSlice<DashboardSummaryMetrics>(cacheKey);
    if (cached) return cached;
  }

  assertFirestoreReadQuotaAvailable('dashboard/summary');

  return deduplicateFirestoreRequest(`dashboard:summary:${roleKey}`, async () => {
    const now = new Date();
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);

    try {
      const canSeeFinance =
        params.role === 'super_admin' || params.role === 'accountant' || params.role === 'order_manager';

      const [
        productsCountSnap,
        lowStockCountSnap,
        ordersCountSnap,
        todayOrdersCountSnap,
        customersCountSnap,
        pendingPayCountSnap,
        pendingSubCountSnap,
        monthlyRevenueSnap,
        totalRevenueSnap,
        recentOrdersPage,
        lowStockSnap,
      ] = await Promise.all([
        getCountFromServer(query(collection(db, 'products'))).catch(() => null),
        getCountFromServer(query(collection(db, 'products'), where('currentStock', '<=', 5))).catch(() => null),
        getCountFromServer(query(collection(db, 'orders'))).catch(() => null),
        getCountFromServer(
          query(collection(db, 'orders'), where('createdAt', '>=', Timestamp.fromDate(dayStart)))
        ).catch(() => null),
        getCountFromServer(query(collection(db, 'customers'))).catch(() => null),
        getCountFromServer(
          query(
            collection(db, 'orders'),
            where('paymentStatus', 'in', ['pending', 'pending_verification', 'initiated', 'unpaid'])
          )
        ).catch(() => null),
        canSeeFinance
          ? getCountFromServer(
              query(collection(db, 'payment_submissions'), where('paymentStatus', '==', 'pending_verification'))
            ).catch(() => null)
          : Promise.resolve(null),
        getAggregateFromServer(
          query(collection(db, 'orders'), where('createdAt', '>=', Timestamp.fromDate(monthStart))),
          { totalSales: sum('totalAmount') }
        ).catch(() => null),
        getAggregateFromServer(query(collection(db, 'orders')), {
          totalRevenue: sum('totalAmount'),
        }).catch(() => null),
        fsFetchOrdersPage({ pageSize: 20, isStaff: true }).catch(() => ({
          items: [] as Order[],
          firstDoc: null,
          lastDoc: null,
          hasMore: false,
          pageSize: 20,
          docsRead: 0,
        })),
        getDocs(query(collection(db, 'products'), where('currentStock', '<=', 5), limit(20))).catch(() => null),
      ]);

      // Aggregation queries consume 1 read unit per query (per 1000 index entries)
      let aggReadCount = 0;
      if (productsCountSnap) aggReadCount += 1;
      if (lowStockCountSnap) aggReadCount += 1;
      if (ordersCountSnap) aggReadCount += 1;
      if (todayOrdersCountSnap) aggReadCount += 1;
      if (customersCountSnap) aggReadCount += 1;
      if (pendingPayCountSnap) aggReadCount += 1;
      if (pendingSubCountSnap) aggReadCount += 1;
      if (monthlyRevenueSnap) aggReadCount += 1;
      if (totalRevenueSnap) aggReadCount += 1;
      if (aggReadCount > 0) recordFirestoreRead('dashboard_aggregates', aggReadCount);
      if (lowStockSnap) recordFirestoreRead('products', lowStockSnap.docs.length);

      const recentOrders = recentOrdersPage.items;
      const lowStockProducts = lowStockSnap
        ? lowStockSnap.docs.map((d) =>
            normalizeProductRecord(normalizeTimestamps<Product>(d.data() as Record<string, unknown>))
          )
        : [];

      const todayPrefix = dayStart.toISOString().slice(0, 10);
      const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

      const fallbackTodayCount = recentOrders.filter((o) => (o.createdAt || '').startsWith(todayPrefix)).length;
      const fallbackMonthSales = recentOrders
        .filter((o) => (o.createdAt || '').startsWith(monthPrefix) && o.status !== 'cancelled')
        .reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0);
      const fallbackTotalRevenue = recentOrders
        .filter((o) => o.status !== 'cancelled')
        .reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0);

      const summary: DashboardSummaryMetrics = {
        totalProducts: productsCountSnap ? productsCountSnap.data().count : lowStockProducts.length,
        lowStockProductsCount: lowStockCountSnap ? lowStockCountSnap.data().count : lowStockProducts.length,
        totalOrders: ordersCountSnap ? ordersCountSnap.data().count : recentOrders.length,
        todaysOrdersCount: todayOrdersCountSnap ? todayOrdersCountSnap.data().count : fallbackTodayCount,
        monthlySalesAmount: monthlyRevenueSnap
          ? Number(monthlyRevenueSnap.data().totalSales ?? 0)
          : fallbackMonthSales,
        totalRevenueAmount: totalRevenueSnap
          ? Number(totalRevenueSnap.data().totalRevenue ?? 0)
          : fallbackTotalRevenue,
        totalCustomers: customersCountSnap ? customersCountSnap.data().count : 0,
        pendingPaymentsCount: pendingPayCountSnap
          ? pendingPayCountSnap.data().count
          : recentOrders.filter(
              (o) =>
                o.paymentStatus === 'pending' ||
                o.paymentStatus === 'pending_verification' ||
                o.paymentStatus === 'unpaid'
            ).length,
        pendingSubmissionsCount: pendingSubCountSnap ? pendingSubCountSnap.data().count : 0,
        recentOrders,
        lowStockProducts,
        generatedAt: new Date().toISOString(),
      };

      setCachedFirestoreSlice(cacheKey, summary, CACHE_TTL_MS.DASHBOARD_SUMMARY);
      return summary;
    } catch (err) {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      throw err;
    }
  });
}

// --- SCOPED REAL-TIME ONSNAPSHOT LISTENERS (BOUNDED, DEDUPLICATED, ALWAYS UNSUBSCRIBED) ---

export function subscribeRecentOrders(
  options: { uid?: string; isStaff: boolean; maxDocs?: number },
  onData: (orders: Order[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const maxDocs = Math.min(50, Math.max(1, options.maxDocs ?? 20));
  const constraints: QueryConstraint[] = [];
  if (!options.isStaff && options.uid) {
    constraints.push(where('userId', '==', options.uid));
  }
  constraints.push(orderBy('createdAt', 'desc'), limit(maxDocs));
  const q = query(collection(db, 'orders'), ...constraints);

  return onSnapshot(
    q,
    (snap) => {
      if (!snap.metadata.fromCache) {
        const changed = snap.docChanges().length || snap.docs.length;
        if (changed > 0) recordFirestoreRead('orders_realtime', changed);
      }
      const list = snap.docs.map((d) =>
        normalizeTimestamps<Order>(d.data() as Record<string, unknown>)
      );
      onData(list);
    },
    (err) => {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      onError?.(err);
    }
  );
}

export function subscribePendingPaymentSubmissions(
  options: { uid?: string; canViewAll: boolean; maxDocs?: number },
  onData: (submissions: PaymentSubmission[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const maxDocs = Math.min(50, Math.max(1, options.maxDocs ?? 20));
  const constraints: QueryConstraint[] = [where('paymentStatus', '==', 'pending_verification')];
  if (!options.canViewAll && options.uid) {
    constraints.push(where('userId', '==', options.uid));
  }
  constraints.push(limit(maxDocs));
  const q = query(collection(db, 'payment_submissions'), ...constraints);

  return onSnapshot(
    q,
    (snap) => {
      if (!snap.metadata.fromCache) {
        const changed = snap.docChanges().length || snap.docs.length;
        if (changed > 0) recordFirestoreRead('payment_submissions_realtime', changed);
      }
      const list = snap.docs
        .map((d) => normalizeTimestamps<PaymentSubmission>(d.data() as Record<string, unknown>))
        .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
      onData(list);
    },
    (err) => {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      onError?.(err);
    }
  );
}

export function subscribeSingleOrder(
  orderId: string,
  onData: (order: Order | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const cleanId = orderId.trim();
  if (!cleanId) return () => {};
  return onSnapshot(
    doc(db, 'orders', cleanId),
    (snap) => {
      if (!snap.metadata.fromCache && snap.exists()) {
        recordFirestoreRead('orders_realtime', 1);
      }
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(normalizeTimestamps<Order>(snap.data() as Record<string, unknown>));
    },
    (err) => {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      onError?.(err);
    }
  );
}

export function subscribeProductsCatalog(
  onData: (products: Product[]) => void,
  onError?: (err: Error) => void,
  maxDocs = 100
): Unsubscribe {
  const safeLimit = Math.min(100, Math.max(1, maxDocs));
  const q = query(collection(db, 'products'), orderBy('name', 'asc'), limit(safeLimit));
  return onSnapshot(
    q,
    (snap) => {
      if (!snap.metadata.fromCache) {
        const changed = snap.docChanges().length || snap.docs.length;
        if (changed > 0) recordFirestoreRead('products_realtime', changed);
      }
      const list = snap.docs.map((d) =>
        normalizeProductRecord({
          ...normalizeTimestamps<Product>(d.data() as Record<string, unknown>),
          id: String((d.data() as Record<string, unknown>)?.id || d.id),
        })
      );
      onData(list);
    },
    (err) => {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      onError?.(err);
    }
  );
}

export function subscribeStockMovements(
  onData: (movements: StockMovement[]) => void,
  onError?: (err: Error) => void,
  maxDocs = 100
): Unsubscribe {
  const safeLimit = Math.min(100, Math.max(1, maxDocs));
  const q = query(collection(db, 'stockMovements'), orderBy('createdAt', 'desc'), limit(safeLimit));
  return onSnapshot(
    q,
    (snap) => {
      if (!snap.metadata.fromCache) {
        const changed = snap.docChanges().length || snap.docs.length;
        if (changed > 0) recordFirestoreRead('stockMovements_realtime', changed);
      }
      const list = snap.docs.map((d) =>
        normalizeTimestamps<StockMovement>(d.data() as Record<string, unknown>)
      );
      onData(list);
    },
    (err) => {
      if (isFirestoreQuotaExceededError(err)) {
        markFirestoreReadQuotaExhausted(err);
      }
      onError?.(err);
    }
  );
}

export async function fsFetchProductCostingsMap(): Promise<Record<string, ProductCostingRecord>> {
  assertFirestoreReadQuotaAvailable('product_costing');
  const snap = await getDocs(query(collection(db, 'product_costing'), limit(200)));
  recordFirestoreRead('product_costing', snap.docs.length);
  const map: Record<string, ProductCostingRecord> = {};
  for (const d of snap.docs) {
    const raw = d.data() as Record<string, unknown>;
    const id = String(raw.id || d.id);
    map[id] = {
      id,
      purchasePrice: Math.max(0, Number(raw.purchasePrice) || 0),
      supplierName: typeof raw.supplierName === 'string' && raw.supplierName.trim() ? raw.supplierName.trim() : undefined,
    };
  }
  return map;
}

function sanitizeProductCostingForFirestore(
  product: Pick<Product, 'id' | 'purchasePrice' | 'supplierName'>,
  updatedBy?: string
): Record<string, unknown> {
  return stripUndefined({
    id: product.id,
    purchasePrice: Math.max(0, Number(product.purchasePrice) || 0),
    supplierName: clampStr(product.supplierName, 160),
    updatedBy: clampStr(updatedBy, 200),
  });
}

async function migrateLegacyProductCostings(params: {
  products: Product[];
  costings: Record<string, ProductCostingRecord>;
  actor?: string;
}): Promise<void> {
  try {
    const snap = await getDocs(query(collection(db, 'products'), limit(120)));
    recordFirestoreRead('products', snap.docs.length);
    const batch = writeBatch(db);
    let ops = 0;

    for (const d of snap.docs) {
      const raw = d.data() as Record<string, unknown>;
      const hasLegacyPurchase = 'purchasePrice' in raw;
      const hasLegacySupplier = 'supplierName' in raw;
      if (!hasLegacyPurchase && !hasLegacySupplier) continue;

      if (!params.costings[d.id] && (typeof raw.purchasePrice === 'number' || typeof raw.supplierName === 'string')) {
        const legacyCost = Math.max(0, Number(raw.purchasePrice) || 0);
        const legacySup = typeof raw.supplierName === 'string' ? raw.supplierName : undefined;
        batch.set(doc(db, 'product_costing', d.id), {
          ...sanitizeProductCostingForFirestore(
            { id: d.id, purchasePrice: legacyCost, supplierName: legacySup ?? '' },
            params.actor
          ),
          updatedAt: serverTimestamp(),
        });
        params.costings[d.id] = { id: d.id, purchasePrice: legacyCost, supplierName: legacySup };
        ops += 1;
      }

      batch.update(doc(db, 'products', d.id), {
        purchasePrice: deleteField(),
        supplierName: deleteField(),
      });
      ops += 1;
    }

    if (ops > 0) {
      await batch.commit();
      invalidateFirestoreCache('products:');
    }
  } catch {
    // Non-blocking background migration for legacy product docs
  }
}

/**
 * Lightweight storefront/workspace bootstrap loader.
 * Loads authoritative products (up to 100), orders (up to 100 for accurate reserved stock),
 * and stockMovements for staff while honoring cache invalidation on forceFresh.
 */
export async function loadFirestoreWorkspace(params: {
  uid: string;
  role: AdminRole | null;
  forceFresh?: boolean;
}): Promise<LoadedAdminSnapshot> {
  const { uid, role, forceFresh = false } = params;
  const isStaff = Boolean(role);
  const canReadCosting = role === 'super_admin' || role === 'inventory_manager' || role === 'accountant';
  if (forceFresh) {
    invalidateFirestoreCache('products:');
    invalidateFirestoreCache('dashboard:');
  }
  const loadedCollections: string[] = [];
  const result: LoadedAdminSnapshot = { loadedCollections };
  let loadedCostings: Record<string, ProductCostingRecord> = {};

  const tasks: Array<Promise<void>> = [
    fsFetchProductsPage({ pageSize: 100, forceFresh })
      .then((page) => {
        result.products = page.items;
        if (page.items.length > 0) loadedCollections.push('products');
      })
      .catch(() => {}),
    fsFetchPublicStorefrontSettings({ forceFresh })
      .then((s) => {
        if (s.storeSettings) {
          result.storeSettings = s.storeSettings;
          loadedCollections.push('storeSettings');
        }
        if (s.advertisingSettings) {
          result.advertisingSettings = s.advertisingSettings;
        }
      })
      .catch(() => {}),
    fsFetchHomepageCampaigns({ forceFresh })
      .then((list) => {
        result.homepageCampaigns = list;
        if (list.length > 0) loadedCollections.push('homepage_campaigns');
      })
      .catch(() => {}),
    fsFetchHomepagePromoSlots({ forceFresh })
      .then((slots) => {
        result.homepagePromoSlots = slots;
      })
      .catch(() => {}),
    fsFetchPublicPaymentConfigs()
      .then((cfg) => {
        result.paymentGatewaySettings = cfg.paymentGatewaySettings;
        result.manualPaymentSettings = cfg.manualPaymentSettings;
      })
      .catch(() => {}),
    fsFetchOrdersPage({ pageSize: isStaff ? 100 : DEFAULT_PAGE_SIZE, uid, isStaff })
      .then((page) => {
        result.orders = page.items;
        if (page.items.length > 0) loadedCollections.push('orders');
      })
      .catch(() => {}),
  ];

  if (canReadCosting) {
    tasks.push(
      fsFetchProductCostingsMap()
        .then((map) => {
          loadedCostings = map;
          result.productCostings = map;
        })
        .catch(() => {})
    );
  }

  if (isStaff) {
    tasks.push(
      fsFetchStockMovementsPage({ pageSize: 100 })
        .then((page) => {
          result.stockMovements = page.items;
          if (page.items.length > 0) loadedCollections.push('stockMovements');
        })
        .catch(() => {})
    );
  }

  await Promise.all(tasks);

  if (canReadCosting && result.products && result.products.length > 0) {
    const mergedCostings: Record<string, ProductCostingRecord> = { ...loadedCostings };
    result.products = result.products.map((p) => {
      const c = mergedCostings[p.id];
      if (c) {
        return {
          ...p,
          purchasePrice: c.purchasePrice,
          supplierName: c.supplierName ?? p.supplierName,
        };
      }
      if (p.purchasePrice > 0 || p.supplierName) {
        mergedCostings[p.id] = {
          id: p.id,
          purchasePrice: p.purchasePrice,
          supplierName: p.supplierName,
        };
      }
      return p;
    });
    result.productCostings = mergedCostings;

    if (role === 'super_admin' || role === 'inventory_manager') {
      void migrateLegacyProductCostings({
        products: result.products,
        costings: mergedCostings,
        actor: uid,
      });
    }
  }

  return result;
}

// --- PRODUCT CRUD ---

export async function fsSaveProduct(
  product: Product,
  isNew: boolean,
  options?: { stockAuditReason?: string }
): Promise<{ savedStock: number; movement?: StockMovement }> {
  assertFirestoreWriteQuotaAvailable(`products/${product.id}`);
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) {
    handleFirestoreError(
      new Error('Admin session is not authenticated with a verified email. Please sign in again.'),
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `products/${product.id}`
    );
  }
  const ref = doc(db, 'products', product.id);
  const costingRef = doc(db, 'product_costing', product.id);
  const actorLabel = clampStr(currentUser.email || currentUser.uid, 120) || 'admin';
  const targetStock = Number.isFinite(Number(product.currentStock))
    ? Math.round(Number(product.currentStock))
    : 0;
  const payload = stripUndefined({
    ...sanitizeProductForFirestore({ ...product, currentStock: targetStock }),
    updatedBy: clampStr(currentUser.email || currentUser.uid, 200),
  });
  const costingPayload = sanitizeProductCostingForFirestore(product, currentUser.email || currentUser.uid);
  try {
    if (isNew) {
      const batch = writeBatch(db);
      batch.set(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(costingRef, {
        ...costingPayload,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      invalidateFirestoreCache('products:');
      invalidateFirestoreCache('dashboard:');
      return { savedStock: targetStock };
    }

    let createdMovement: StockMovement | undefined;
    await runTransaction(db, async (tx) => {
      const [snap, costingSnap] = await Promise.all([tx.get(ref), tx.get(costingRef)]);
      recordFirestoreRead('products', snap.exists() ? 1 : 0);
      if (!snap.exists()) {
        tx.set(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.set(costingRef, {
          ...costingPayload,
          updatedAt: serverTimestamp(),
        });
        return;
      }

      const existingData = snap.data();
      const livePrevStock =
        typeof existingData?.currentStock === 'number'
          ? Math.round(existingData.currentStock)
          : targetStock;
      const nextDoc: Record<string, unknown> = {
        ...payload,
        currentStock: targetStock,
        createdAt: existingData?.createdAt || serverTimestamp(),
      };

      const existingKeys = Object.keys(existingData || {}).filter(
        (k) => k !== 'createdAt' && k !== 'updatedAt' && k !== 'updatedBy'
      );
      const nextKeys = Object.keys(nextDoc).filter((k) => k !== 'createdAt' && k !== 'updatedBy');
      const hasSameKeys =
        existingKeys.length === nextKeys.length &&
        nextKeys.every((k) => existingKeys.includes(k));
      const publicUnchanged =
        hasSameKeys &&
        nextKeys.every((k) => JSON.stringify(existingData?.[k]) === JSON.stringify(nextDoc[k]));

      const existingCosting = costingSnap.exists() ? costingSnap.data() : null;
      const costingUnchanged =
        Boolean(existingCosting) &&
        Number(existingCosting?.purchasePrice ?? 0) === Number(costingPayload.purchasePrice ?? 0) &&
        (existingCosting?.supplierName || '') === (costingPayload.supplierName || '');

      if (publicUnchanged && costingUnchanged) {
        return;
      }

      if (!publicUnchanged) {
        // Replace the full sanitized public product document (without merge) so stale legacy fields
        // cannot linger in Firestore and trigger data.keys().hasOnly(...) permission rejections.
        tx.set(ref, {
          ...nextDoc,
          updatedAt: serverTimestamp(),
        });
      }

      if (!costingUnchanged) {
        tx.set(costingRef, {
          ...costingPayload,
          updatedAt: serverTimestamp(),
        });
      }

      // If physical stock changed in the Product Edit Form, record an immutable audit ledger entry atomically.
      if (targetStock !== livePrevStock) {
        const nowIso = new Date().toISOString();
        const mov: StockMovement = {
          id: `sm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          type: 'adjustment',
          quantityDelta: targetStock - livePrevStock,
          previousStock: livePrevStock,
          newStock: targetStock,
          reason:
            (options?.stockAuditReason || '').trim().length >= 3
              ? options!.stockAuditReason!.trim()
              : `Physical stock updated via Product Edit Form (${livePrevStock} -> ${targetStock})`,
          performedBy: actorLabel,
          createdAt: nowIso,
        };
        createdMovement = mov;
        tx.set(doc(db, 'stockMovements', mov.id), sanitizeStockMovementForFirestore(mov));
      }
    });

    invalidateFirestoreCache('products:');
    invalidateFirestoreCache('dashboard:');
    return { savedStock: targetStock, movement: createdMovement };
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `products/${product.id}`);
  }
}

export async function fsUpdateProductFlags(
  productId: string,
  flags: Partial<Pick<Product, 'featured' | 'trending' | 'bestSeller' | 'newArrival'>>
): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`products/${productId}`);
  const ref = doc(db, 'products', productId);
  try {
    await updateDoc(ref, {
      ...stripUndefined({
        featured: flags.featured,
        trending: flags.trending,
        bestSeller: flags.bestSeller,
        newArrival: flags.newArrival,
      }),
      updatedAt: serverTimestamp(),
    });
    invalidateFirestoreCache('products:');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `products/${productId}`);
  }
}

/**
 * Safely migrates/backfills missing bilingual fields on existing Firestore product documents
 * in a single batch and skips products whose bilingual fields are already up-to-date.
 */
export async function fsMigrateProductBilingualFields(products: Product[]): Promise<number> {
  assertFirestoreWriteQuotaAvailable('products');
  try {
    const snap = await getDocs(query(collection(db, 'products'), limit(120)));
    recordFirestoreRead('products', snap.docs.length);
    const existingById = new Map<string, Record<string, unknown>>();
    for (const d of snap.docs) {
      existingById.set(d.id, d.data() as Record<string, unknown>);
    }

    const batch = writeBatch(db);
    let updatedCount = 0;

    for (const prod of products) {
      const existingData = existingById.get(prod.id);
      if (!existingData) continue;

      const payload = sanitizeProductForFirestore(prod);
      const bilingualKeys: Array<keyof typeof payload> = [
        'nameBn',
        'nameI18n',
        'title',
        'titleBn',
        'titleI18n',
        'tagsBn',
        'tagsI18n',
        'shortDescriptionBn',
        'shortDescriptionI18n',
        'descriptionBn',
        'descriptionI18n',
        'aboutProduct',
        'aboutProductBn',
        'aboutProductI18n',
        'ingredientBenefits',
        'ingredientBenefitsBn',
        'ingredientBenefitsI18n',
        'benefitsBn',
        'benefitsI18n',
        'features',
        'featuresBn',
        'featuresI18n',
        'featuresList',
        'howToUseBn',
        'importantNotesBn',
        'importantNotesI18n',
        'whyChooseThis',
        'whyChooseThisBn',
        'whyChooseThisI18n',
        'ingredientsBn',
        'ingredientsI18n',
        'suitability',
        'usageInstructions',
      ];

      const needsUpdate = bilingualKeys.some(
        (key) => JSON.stringify(existingData[key] ?? null) !== JSON.stringify(payload[key] ?? null)
      );
      if (!needsUpdate) continue;

      const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      for (const key of bilingualKeys) {
        if (payload[key] !== undefined) {
          patch[key] = payload[key];
        }
      }
      batch.update(doc(db, 'products', prod.id), patch);
      updatedCount += 1;
    }

    if (updatedCount > 0) {
      await batch.commit();
      invalidateFirestoreCache('products:');
    }
    return updatedCount;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'products');
  }
}

export async function fsDeleteProduct(productId: string): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`products/${productId}`);
  try {
    await deleteDoc(doc(db, 'products', productId));
    invalidateFirestoreCache('products:');
    invalidateFirestoreCache('dashboard:');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `products/${productId}`);
  }
}

// --- ATOMIC INVENTORY TRANSACTIONS ---

export async function txSetPhysicalStock(params: {
  product: Product;
  targetPhysicalStock: number;
  reason?: string;
  performedBy: string;
}): Promise<{ previousStock: number; newStock: number; movement?: StockMovement }> {
  assertFirestoreWriteQuotaAvailable(`products/${params.product.id}`);
  const prodRef = doc(db, 'products', params.product.id);
  const targetStock = Math.round(Number(params.targetPhysicalStock));
  if (!Number.isFinite(targetStock) || targetStock < 0) {
    throw new Error('Physical stock count must be a non-negative whole number.');
  }

  let livePrev = Number(params.product.currentStock) || 0;
  let committedMovement: StockMovement | undefined;

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(prodRef);
      if (!snap.exists()) {
        throw new Error(`Product ${params.product.sku} (${params.product.id}) not found in Firestore.`);
      }
      const existingData = snap.data() as Record<string, unknown>;
      livePrev = Math.round(Number(existingData.currentStock ?? 0));
      const delta = targetStock - livePrev;

      // Update ONLY currentStock + updatedAt (preserving prices, SKUs, images, and metadata untouched)
      tx.update(prodRef, {
        currentStock: targetStock,
        updatedAt: serverTimestamp(),
      });

      if (delta !== 0) {
        const nowIso = new Date().toISOString();
        const cleanReason =
          (params.reason || '').trim().length >= 3
            ? params.reason!.trim()
            : `Physical warehouse count reconciliation (${livePrev} -> ${targetStock})`;
        const mov: StockMovement = {
          id: `sm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          productId: params.product.id,
          productName: params.product.name,
          sku: params.product.sku,
          type: 'adjustment',
          quantityDelta: delta,
          previousStock: livePrev,
          newStock: targetStock,
          reason: cleanReason,
          performedBy: params.performedBy,
          createdAt: nowIso,
        };
        committedMovement = mov;
        tx.set(doc(db, 'stockMovements', mov.id), sanitizeStockMovementForFirestore(mov));
      }
    });
    invalidateFirestoreCache('products:');
    invalidateFirestoreCache('dashboard:');
    return { previousStock: livePrev, newStock: targetStock, movement: committedMovement };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `products/${params.product.id}`);
  }
}

export async function txStockMutation(params: {
  product: Product;
  movement: StockMovement;
}): Promise<{ previousStock: number; newStock: number; movement: StockMovement }> {
  assertFirestoreWriteQuotaAvailable(`products/${params.product.id}`);
  const prodRef = doc(db, 'products', params.product.id);
  const movRef = doc(db, 'stockMovements', params.movement.id);
  let committedPrev = params.movement.previousStock;
  let committedNew = params.movement.newStock;
  let committedMovement = params.movement;

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(prodRef);
      if (snap.exists()) {
        const current = snap.data() as Record<string, unknown>;
        const livePrevStock = Math.round(Number(current.currentStock ?? params.movement.previousStock));
        const computedNewStock = livePrevStock + params.movement.quantityDelta;
        committedPrev = livePrevStock;
        committedNew = computedNewStock;
        committedMovement = {
          ...params.movement,
          previousStock: livePrevStock,
          newStock: computedNewStock,
        };
        tx.update(prodRef, {
          ...stripUndefined({
            currentStock: computedNewStock,
            batchNumber: clampStr(params.product.batchNumber, 64),
            expiryDate: clampStr(params.product.expiryDate, 32),
          }),
          purchasePrice: deleteField(),
          supplierName: deleteField(),
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'product_costing', params.product.id), {
          ...sanitizeProductCostingForFirestore(params.product, params.movement.performedBy),
          updatedAt: serverTimestamp(),
        });
        tx.set(movRef, sanitizeStockMovementForFirestore(committedMovement));
      } else {
        tx.set(prodRef, {
          ...sanitizeProductForFirestore(params.product),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'product_costing', params.product.id), {
          ...sanitizeProductCostingForFirestore(params.product, params.movement.performedBy),
          updatedAt: serverTimestamp(),
        });
        tx.set(movRef, sanitizeStockMovementForFirestore(params.movement));
      }
    });
    invalidateFirestoreCache('products:');
    invalidateFirestoreCache('dashboard:');
    return { previousStock: committedPrev, newStock: committedNew, movement: committedMovement };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `products/${params.product.id}`);
  }
}

// --- ATOMIC ORDER PLACEMENT TRANSACTION ---

export async function txPlaceOrder(params: {
  order: Order;
  customer: Customer;
  payment: PaymentRecord;
  updatedProducts: Product[];
  movements: StockMovement[];
  couponId?: string;
}): Promise<{ committedStocks: Record<string, number> }> {
  assertFirestoreWriteQuotaAvailable(`orders/${params.order.id}`);
  const committedStocks: Record<string, number> = {};
  try {
    await runTransaction(db, async (tx) => {
      // 1. Read order (idempotency guard), affected product docs, customer doc, coupon doc first
      const orderRef = doc(db, 'orders', params.order.id);
      const orderSnap = await tx.get(orderRef);
      const prodRefs = params.updatedProducts.map((p) => doc(db, 'products', p.id));
      const prodSnaps = await Promise.all(prodRefs.map((r) => tx.get(r)));
      const custRef = doc(db, 'customers', params.customer.id);
      const custSnap = await tx.get(custRef);
      const couponRef = params.couponId ? doc(db, 'coupons', params.couponId) : null;
      const couponSnap = couponRef ? await tx.get(couponRef) : null;

      // Prevent duplicate stock deductions if order placement transaction is retried
      if (orderSnap.exists()) {
        prodSnaps.forEach((snap, idx) => {
          if (snap.exists()) {
            committedStocks[params.updatedProducts[idx].id] = Math.round(
              Number(snap.data().currentStock ?? params.updatedProducts[idx].currentStock)
            );
          }
        });
        return;
      }

      // 2. Deduct product stocks & append stock movement ledger entries ONLY when movements exist
      params.updatedProducts.forEach((prod, idx) => {
        const snap = prodSnaps[idx];
        const mov = params.movements.find((m) => m.productId === prod.id);
        if (snap.exists()) {
          const liveStock = Math.round(Number(snap.data().currentStock ?? prod.currentStock));
          const delta = mov ? mov.quantityDelta : 0;
          const nextStock = liveStock + delta;
          if (nextStock < 0) {
            throw new Error(`Insufficient live stock in Firestore for ${prod.name}.`);
          }
          committedStocks[prod.id] = nextStock;
          if (delta !== 0) {
            tx.update(prodRefs[idx], {
              currentStock: nextStock,
              lastStockOrderId: params.order.id,
              updatedAt: serverTimestamp(),
            });
          }
          if (mov) {
            tx.set(
              doc(db, 'stockMovements', mov.id),
              sanitizeStockMovementForFirestore({ ...mov, previousStock: liveStock, newStock: nextStock })
            );
          }
        }
      });

      // 3. Upsert customer CRM record
      if (custSnap.exists()) {
        tx.update(custRef, {
          ...sanitizeCustomerForFirestore(params.customer),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(custRef, {
          ...sanitizeCustomerForFirestore(params.customer),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // 4. Create Order & Payment records
      tx.set(orderRef, {
        ...sanitizeOrderForFirestore(params.order),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'payments', params.payment.id), {
        ...stripUndefined({
          id: params.payment.id,
          orderId: params.payment.orderId,
          orderNumber: params.payment.orderNumber,
          customerName: clampStr(params.payment.customerName, 120),
          method: params.payment.method,
          amount: Number(params.payment.amount) || 0,
          status: params.payment.status,
          transactionId: clampStr(params.payment.transactionId, 120),
          courierSettlementRef: clampStr(params.payment.courierSettlementRef, 120),
        }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // 5. Increment coupon usage if applied (atomically bound to this order)
      if (couponRef && couponSnap?.exists()) {
        const currentUsage = Number(couponSnap.data().usageCount ?? 0);
        tx.update(couponRef, { usageCount: currentUsage + 1, lastUsedOrderId: params.order.id });
      }
    });
    invalidateFirestoreCache('products:');
    invalidateFirestoreCache('dashboard:');
    invalidateFirestoreCache('coupons:');
    return { committedStocks };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `orders/${params.order.id}`);
  }
}

// --- ATOMIC ORDER STATUS TRANSITION TRANSACTION ---

export async function txUpdateOrderStatus(params: {
  order: Order;
  nextStatus: OrderStatus;
  movements: StockMovement[];
  updatedProducts: Product[];
  updatedCustomer?: Customer;
  paymentId?: string;
  courierPatch?: {
    courierName?: Order['courierName'];
    courierTrackingId?: string;
    courierStatus?: string;
    courierMode?: 'live' | 'simulation';
  };
}): Promise<{ committedStocks: Record<string, number>; appliedMovements: StockMovement[] }> {
  assertFirestoreWriteQuotaAvailable(`orders/${params.order.id}`);
  const committedStocks: Record<string, number> = {};
  const appliedMovements: StockMovement[] = [];
  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', params.order.id);
      const orderSnap = await tx.get(orderRef);
      const custRef = params.updatedCustomer ? doc(db, 'customers', params.updatedCustomer.id) : null;
      const custSnap = custRef ? await tx.get(custRef) : null;
      const payRef = params.paymentId ? doc(db, 'payments', params.paymentId) : null;
      const paySnap = payRef ? await tx.get(payRef) : null;

      const prodRefs = params.movements.map((m) => doc(db, 'products', m.productId));
      const prodSnaps = await Promise.all(prodRefs.map((r) => tx.get(r)));

      const liveOrderData = orderSnap.exists() ? (orderSnap.data() as Record<string, unknown>) : null;
      const liveStockDeducted = liveOrderData ? Boolean(liveOrderData.stockDeducted) : Boolean(params.order.stockDeducted);

      // Idempotent guard inside Firestore transaction: never double-deduct or double-restore stock
      const isDeductionBatch = params.movements.some((m) => m.quantityDelta < 0);
      const isRestoreBatch = params.movements.some((m) => m.quantityDelta > 0);
      const shouldApplyMovements =
        params.movements.length > 0 &&
        ((isDeductionBatch && !liveStockDeducted) || (isRestoreBatch && liveStockDeducted));

      const finalStockDeducted = shouldApplyMovements
        ? isDeductionBatch
          ? true
          : false
        : liveOrderData
          ? liveStockDeducted
          : Boolean(params.order.stockDeducted);

      const isTerminalUnfulfilled =
        params.order.status === 'cancelled' ||
        params.order.status === 'returned' ||
        params.order.status === 'payment_failed';

      const finalStockReserved = isTerminalUnfulfilled
        ? false
        : finalStockDeducted
          ? false
          : params.order.stockReserved;
      const finalStockFinalized = isTerminalUnfulfilled
        ? false
        : finalStockDeducted
          ? true
          : params.order.stockFinalized;

      if (shouldApplyMovements) {
        params.movements.forEach((mov, idx) => {
          const pSnap = prodSnaps[idx];
          if (pSnap.exists()) {
            const livePrev = Math.round(Number(pSnap.data().currentStock ?? mov.previousStock));
            const nextStock = livePrev + mov.quantityDelta;
            if (mov.quantityDelta < 0 && nextStock < 0) {
              throw new Error(`Insufficient live stock in Firestore for ${mov.productName}.`);
            }
            committedStocks[mov.productId] = nextStock;
            const syncedMov: StockMovement = {
              ...mov,
              previousStock: livePrev,
              newStock: nextStock,
            };
            appliedMovements.push(syncedMov);
            tx.update(prodRefs[idx], { currentStock: nextStock, updatedAt: serverTimestamp() });
            tx.set(doc(db, 'stockMovements', mov.id), sanitizeStockMovementForFirestore(syncedMov));
          }
        });
      }

      if (orderSnap.exists()) {
        tx.update(orderRef, {
          ...stripUndefined({
            status: params.order.status,
            paymentStatus: params.order.paymentStatus,
            stockDeducted: finalStockDeducted,
            stockReserved: finalStockReserved,
            stockFinalized: finalStockFinalized,
            courierName: params.courierPatch?.courierName,
            courierTrackingId: clampStr(params.courierPatch?.courierTrackingId, 80),
            courierStatus: clampStr(params.courierPatch?.courierStatus, 120),
            courierMode: params.courierPatch?.courierMode,
            activityLog: (params.order.activityLog || []).slice(-50),
          }),
          updatedAt: serverTimestamp(),
        });
      }

      if (custRef && custSnap?.exists() && params.updatedCustomer) {
        tx.update(custRef, {
          ...stripUndefined({
            deliveredOrders: Math.max(0, Number(params.updatedCustomer.deliveredOrders) || 0),
            cancelledOrders: Math.max(0, Number(params.updatedCustomer.cancelledOrders) || 0),
            returnedOrders: Math.max(0, Number(params.updatedCustomer.returnedOrders) || 0),
          }),
          updatedAt: serverTimestamp(),
        });
      }

      if (payRef && paySnap?.exists() && params.order.paymentStatus === 'paid') {
        tx.update(payRef, { status: 'paid', updatedAt: serverTimestamp() });
      }
    });
    invalidateFirestoreCache('products:');
    invalidateFirestoreCache('dashboard:');
    return { committedStocks, appliedMovements };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${params.order.id}`);
  }
}

export async function fsUpdateOrderFields(
  orderId: string,
  fields: Record<string, unknown>
): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`orders/${orderId}`);
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      ...stripUndefined(fields),
      updatedAt: serverTimestamp(),
    });
    invalidateFirestoreCache('dashboard:');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function fsDeleteOrder(orderId: string): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`orders/${orderId}`);
  try {
    await deleteDoc(doc(db, 'orders', orderId));
    invalidateFirestoreCache('dashboard:');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `orders/${orderId}`);
  }
}

// --- CUSTOMER CRM CRUD ---

export async function fsSaveCustomer(customer: Customer, isNew: boolean): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`customers/${customer.id}`);
  const ref = doc(db, 'customers', customer.id);
  const payload = sanitizeCustomerForFirestore(customer);
  try {
    if (isNew) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    } else {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `customers/${customer.id}`);
  }
}

export async function fsDeleteCustomer(customerId: string): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`customers/${customerId}`);
  try {
    await deleteDoc(doc(db, 'customers', customerId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `customers/${customerId}`);
  }
}

// --- VERIFICATION CODES CRUD & ATOMIC SCAN ---

export async function fsBatchCreateVerificationCodes(codes: VerificationCode[]): Promise<void> {
  assertFirestoreWriteQuotaAvailable('verificationCodes');
  try {
    const batch = writeBatch(db);
    for (const c of codes) {
      batch.set(doc(db, 'verificationCodes', c.id), {
        ...stripUndefined({
          id: c.id,
          code: clampStr(c.code, 64),
          productId: c.productId,
          productName: clampStr(c.productName, 160),
          productImage: clampStr(c.productImage, 500),
          sku: clampStr(c.sku, 64),
          batchNumber: clampStr(c.batchNumber, 64),
          scanCount: c.scanCount,
          flaggedSuspicious: c.flaggedSuspicious,
        }),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'verificationCodes');
  }
}

export async function txRecordVerificationScan(record: VerificationCode): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`verificationCodes/${record.id}`);
  const ref = doc(db, 'verificationCodes', record.id);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const liveScanCount = Number(snap.data().scanCount ?? 0);
      const nextCount = liveScanCount + 1;
      tx.update(
        ref,
        stripUndefined({
          scanCount: nextCount,
          flaggedSuspicious: nextCount > 1,
          firstScannedAt: snap.data().firstScannedAt || record.firstScannedAt,
          lastScannedAt: record.lastScannedAt,
        })
      );
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `verificationCodes/${record.id}`);
  }
}

export async function fsUpdateVerificationFlag(codeId: string, flaggedSuspicious: boolean): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`verificationCodes/${codeId}`);
  try {
    await updateDoc(doc(db, 'verificationCodes', codeId), { flaggedSuspicious });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `verificationCodes/${codeId}`);
  }
}

export async function fsDeleteVerificationCode(codeId: string): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`verificationCodes/${codeId}`);
  try {
    await deleteDoc(doc(db, 'verificationCodes', codeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `verificationCodes/${codeId}`);
  }
}

// --- SUPPLIERS & ATOMIC PURCHASE ORDER TRANSACTIONS ---

export async function fsSaveSupplier(supplier: Supplier, isNew: boolean): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`suppliers/${supplier.id}`);
  const ref = doc(db, 'suppliers', supplier.id);
  const payload = stripUndefined({
    id: supplier.id,
    name: clampStr(supplier.name, 120),
    companyName: clampStr(supplier.companyName, 160),
    phone: clampStr(supplier.phone, 24),
    address: clampStr(supplier.address, 240),
    productsSupplied: clampStr(supplier.productsSupplied, 300),
    totalPurchaseAmount: Math.max(0, Number(supplier.totalPurchaseAmount) || 0),
    outstandingPayment: Math.max(0, Number(supplier.outstandingPayment) || 0),
  });
  try {
    if (isNew) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    } else {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `suppliers/${supplier.id}`);
  }
}

export async function fsDeleteSupplier(supplierId: string): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`suppliers/${supplierId}`);
  try {
    await deleteDoc(doc(db, 'suppliers', supplierId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `suppliers/${supplierId}`);
  }
}

export async function txCreatePurchaseOrder(params: {
  po: PurchaseOrder;
  supplier: Supplier;
  updatedProduct: Product;
  movement: StockMovement;
}): Promise<{ newStock: number }> {
  assertFirestoreWriteQuotaAvailable(`purchases/${params.po.id}`);
  let committedStock = params.updatedProduct.currentStock;
  try {
    await runTransaction(db, async (tx) => {
      const supRef = doc(db, 'suppliers', params.supplier.id);
      const prodRef = doc(db, 'products', params.updatedProduct.id);
      const [supSnap, prodSnap] = await Promise.all([tx.get(supRef), tx.get(prodRef)]);

      const outstandingDelta = Math.max(0, params.po.totalCost - params.po.paidAmount);
      if (supSnap.exists()) {
        const liveTotal = Number(supSnap.data().totalPurchaseAmount ?? 0);
        const liveDue = Number(supSnap.data().outstandingPayment ?? 0);
        tx.update(supRef, {
          totalPurchaseAmount: liveTotal + params.po.totalCost,
          outstandingPayment: liveDue + outstandingDelta,
          updatedAt: serverTimestamp(),
        });
      }

      if (prodSnap.exists()) {
        const liveStock = Math.round(Number(prodSnap.data().currentStock ?? params.movement.previousStock));
        const nextStock = liveStock + Math.round(params.po.quantity);
        committedStock = nextStock;
        tx.update(prodRef, {
          ...stripUndefined({
            currentStock: nextStock,
            batchNumber: clampStr(params.po.batchNumber, 64),
          }),
          purchasePrice: deleteField(),
          supplierName: deleteField(),
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'product_costing', params.updatedProduct.id), {
          ...sanitizeProductCostingForFirestore({
            id: params.updatedProduct.id,
            purchasePrice: Math.max(0, Number(params.po.unitCost) || 0),
            supplierName: params.supplier.companyName,
          }),
          updatedAt: serverTimestamp(),
        });
        tx.set(
          doc(db, 'stockMovements', params.movement.id),
          sanitizeStockMovementForFirestore({
            ...params.movement,
            previousStock: liveStock,
            newStock: nextStock,
          })
        );
      }

      tx.set(doc(db, 'purchases', params.po.id), {
        ...stripUndefined({
          id: params.po.id,
          poNumber: params.po.poNumber ? clampStr(params.po.poNumber, 64) : undefined,
          supplierId: params.po.supplierId,
          supplierName: clampStr(params.po.supplierName, 160),
          productId: params.po.productId,
          productName: clampStr(params.po.productName, 160),
          quantity: params.po.quantity,
          unitCost: params.po.unitCost,
          totalCost: params.po.totalCost,
          paidAmount: params.po.paidAmount,
          dueAmount: params.po.dueAmount,
          batchNumber: clampStr(params.po.batchNumber, 64),
          status: params.po.status,
        }),
        createdAt: serverTimestamp(),
      });
    });
    invalidateFirestoreCache('products:');
    invalidateFirestoreCache('dashboard:');
    return { newStock: committedStock };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `purchases/${params.po.id}`);
  }
}

export async function txRecordSupplierPayment(supplierId: string, amount: number): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`suppliers/${supplierId}`);
  const supRef = doc(db, 'suppliers', supplierId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(supRef);
      if (!snap.exists()) return;
      const liveDue = Number(snap.data().outstandingPayment ?? 0);
      tx.update(supRef, {
        outstandingPayment: Math.max(0, liveDue - amount),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `suppliers/${supplierId}`);
  }
}

// --- PAYMENTS RECONCILIATION & EXPENSES CRUD ---

export async function txReconcilePayment(params: {
  payment: PaymentRecord;
}): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`payments/${params.payment.id}`);
  try {
    await runTransaction(db, async (tx) => {
      const payRef = doc(db, 'payments', params.payment.id);
      const orderRef = doc(db, 'orders', params.payment.orderId);
      const [paySnap, orderSnap] = await Promise.all([tx.get(payRef), tx.get(orderRef)]);

      if (paySnap.exists()) {
        tx.update(payRef, {
          ...stripUndefined({
            status: params.payment.status,
            transactionId: clampStr(params.payment.transactionId, 120),
            courierSettlementRef: clampStr(params.payment.courierSettlementRef, 120),
          }),
          updatedAt: serverTimestamp(),
        });
      }
      if (orderSnap.exists()) {
        tx.update(orderRef, {
          paymentStatus: params.payment.status === 'reconciled' ? 'paid' : params.payment.status,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payments/${params.payment.id}`);
  }
}

export async function fsSavePaymentTransaction(
  txRecord: PaymentTransaction,
  isNew: boolean
): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`payment_transactions/${txRecord.paymentId}`);
  const ref = doc(db, 'payment_transactions', txRecord.paymentId);
  const payload = sanitizePaymentTransactionForFirestore(txRecord);
  try {
    if (isNew) {
      await setDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await updateDoc(ref, {
        ...stripUndefined({
          paymentStatus: txRecord.paymentStatus,
          orderStatus: txRecord.orderStatus,
          transactionId: clampStr(txRecord.transactionId, 120),
          gatewayReference: clampStr(txRecord.gatewayReference, 160),
          verifiedAmount: txRecord.verifiedAmount !== undefined ? Number(txRecord.verifiedAmount) : undefined,
          gatewayResponse: txRecord.gatewayResponse,
          verificationLogs: Array.isArray(txRecord.verificationLogs) ? txRecord.verificationLogs.slice(-50) : [],
          investigationReason: clampStr(txRecord.investigationReason, 400),
          flaggedForInvestigation: Boolean(txRecord.flaggedForInvestigation),
          reconciledManually: Boolean(txRecord.reconciledManually),
          reconciliationReason: clampStr(txRecord.reconciliationReason, 400),
          settlementRef: clampStr(txRecord.settlementRef, 120),
          reconciledBy: clampStr(txRecord.reconciledBy, 120),
          completedAt: clampStr(txRecord.completedAt, 40),
          verifiedAt: clampStr(txRecord.verifiedAt, 40),
        }),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(
      err,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `payment_transactions/${txRecord.paymentId}`
    );
  }
}

export async function fsSavePaymentGatewaySetting(setting: {
  id: 'bkash' | 'nagad' | 'sslcommerz' | 'cod';
  enabled: boolean;
  mode: 'sandbox' | 'production';
  merchantLabel?: string;
  updatedBy?: string;
}): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`payment_gateway_settings/${setting.id}`);
  const ref = doc(db, 'payment_gateway_settings', setting.id);
  try {
    await setDoc(ref, {
      ...stripUndefined({
        id: setting.id,
        enabled: Boolean(setting.enabled),
        mode: setting.mode,
        merchantLabel: clampStr(setting.merchantLabel, 80),
        updatedBy: clampStr(setting.updatedBy, 160),
      }),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `payment_gateway_settings/${setting.id}`);
  }
}

export async function txConfirmVerifiedPayment(params: {
  transaction: PaymentTransaction;
  order: Order;
  payment?: PaymentRecord;
  movements?: StockMovement[];
}): Promise<{ committedStocks: Record<string, number> }> {
  assertFirestoreWriteQuotaAvailable(`payment_transactions/${params.transaction.paymentId}`);
  const committedStocks: Record<string, number> = {};
  try {
    await runTransaction(db, async (tx) => {
      const txRef = doc(db, 'payment_transactions', params.transaction.paymentId);
      const orderRef = doc(db, 'orders', params.order.id);
      const payRef = params.payment ? doc(db, 'payments', params.payment.id) : null;
      const movements = params.movements || [];
      const prodRefs = movements.map((m) => doc(db, 'products', m.productId));

      const [txSnap, orderSnap, paySnap, ...prodSnaps] = await Promise.all([
        tx.get(txRef),
        tx.get(orderRef),
        payRef ? tx.get(payRef) : Promise.resolve(null),
        ...prodRefs.map((r) => tx.get(r)),
      ]);

      const liveStockDeducted = orderSnap.exists() ? Boolean(orderSnap.data().stockDeducted) : false;
      const shouldDeductNow =
        params.transaction.paymentStatus === 'paid' && movements.length > 0 && !liveStockDeducted;

      if (shouldDeductNow) {
        movements.forEach((mov, idx) => {
          const pSnap = prodSnaps[idx];
          if (pSnap && pSnap.exists()) {
            const livePrev = Math.round(Number(pSnap.data().currentStock ?? mov.previousStock));
            const nextStock = Math.max(0, livePrev + mov.quantityDelta);
            committedStocks[mov.productId] = nextStock;
            tx.update(prodRefs[idx], { currentStock: nextStock, updatedAt: serverTimestamp() });
            tx.set(
              doc(db, 'stockMovements', mov.id),
              sanitizeStockMovementForFirestore({ ...mov, previousStock: livePrev, newStock: nextStock })
            );
          }
        });
      }

      if (txSnap.exists()) {
        tx.update(txRef, {
          ...stripUndefined({
            paymentStatus: params.transaction.paymentStatus,
            orderStatus: params.transaction.orderStatus,
            transactionId: clampStr(params.transaction.transactionId, 120),
            gatewayReference: clampStr(params.transaction.gatewayReference, 160),
            verifiedAmount:
              params.transaction.verifiedAmount !== undefined
                ? Number(params.transaction.verifiedAmount)
                : undefined,
            gatewayResponse: params.transaction.gatewayResponse,
            verificationLogs: params.transaction.verificationLogs.slice(-50),
            investigationReason: clampStr(params.transaction.investigationReason, 400),
            flaggedForInvestigation: Boolean(params.transaction.flaggedForInvestigation),
            reconciledManually: Boolean(params.transaction.reconciledManually),
            reconciliationReason: clampStr(params.transaction.reconciliationReason, 400),
            settlementRef: clampStr(params.transaction.settlementRef, 120),
            reconciledBy: clampStr(params.transaction.reconciledBy, 120),
            completedAt: clampStr(params.transaction.completedAt, 40),
            verifiedAt: clampStr(params.transaction.verifiedAt, 40),
          }),
          updatedAt: serverTimestamp(),
        });
      }

      if (orderSnap.exists()) {
        const nextDeducted = liveStockDeducted || shouldDeductNow || Boolean(params.order.stockDeducted);
        tx.update(orderRef, {
          ...stripUndefined({
            status: params.order.status,
            paymentStatus: params.order.paymentStatus,
            verifiedTransactionId: clampStr(params.order.verifiedTransactionId, 120),
            paidAt: clampStr(params.order.paidAt, 40),
            stockDeducted: nextDeducted,
            stockReserved: false,
            stockFinalized: nextDeducted,
            activityLog: (params.order.activityLog || []).slice(-50),
          }),
          updatedAt: serverTimestamp(),
        });
      }

      if (payRef && paySnap?.exists() && params.payment) {
        tx.update(payRef, {
          ...stripUndefined({
            status: params.payment.status,
            transactionId: clampStr(params.payment.transactionId, 120),
            courierSettlementRef: clampStr(params.payment.courierSettlementRef, 120),
          }),
          updatedAt: serverTimestamp(),
        });
      }
    });
    invalidateFirestoreCache('products:');
    invalidateFirestoreCache('dashboard:');
    return { committedStocks };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payment_transactions/${params.transaction.paymentId}`);
  }
}

export async function fsSaveExpense(expense: ExpenseRecord, isNew: boolean): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`expenses/${expense.id}`);
  const ref = doc(db, 'expenses', expense.id);
  try {
    if (isNew) {
      await setDoc(ref, {
        ...stripUndefined({
          id: expense.id,
          category: expense.category,
          title: clampStr(expense.title, 160),
          amount: Math.max(0, Number(expense.amount) || 0),
          finalized: Boolean(expense.finalized),
          date: clampStr(expense.date, 32),
          notes: clampStr(expense.notes, 400),
          createdBy: clampStr(expense.createdBy, 120),
        }),
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(
        ref,
        stripUndefined({
          title: clampStr(expense.title, 160),
          amount: Math.max(0, Number(expense.amount) || 0),
          category: expense.category,
          finalized: Boolean(expense.finalized),
          notes: clampStr(expense.notes, 400),
          date: clampStr(expense.date, 32),
        })
      );
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `expenses/${expense.id}`);
  }
}

export async function fsDeleteExpense(expenseId: string): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`expenses/${expenseId}`);
  try {
    await deleteDoc(doc(db, 'expenses', expenseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `expenses/${expenseId}`);
  }
}

// --- MARKETING, REVIEWS, RETURNS, SETTINGS, ADMINS ---

export async function fsSaveCoupon(coupon: Coupon, isNew: boolean): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`coupons/${coupon.id}`);
  const ref = doc(db, 'coupons', coupon.id);
  try {
    if (isNew) {
      await setDoc(ref, {
        ...stripUndefined({
          id: coupon.id,
          code: clampStr(coupon.code, 40),
          type: coupon.type,
          value: Number(coupon.value) || 0,
          minOrderAmount: Number(coupon.minOrderAmount) || 0,
          active: Boolean(coupon.active),
          usageCount: Math.max(0, Number(coupon.usageCount) || 0),
          expiresAt: clampStr(coupon.expiresAt, 32),
        }),
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, { active: Boolean(coupon.active) });
    }
    invalidateFirestoreCache('coupons:');
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `coupons/${coupon.id}`);
  }
}

const PROHIBITED_STORE_SECRET_FIELDS = [
  'telegramBotToken',
  'geminiApiKey',
  'serviceAccount',
  'serviceAccountKey',
  'bkashAppSecret',
  'nagadPrivateKey',
  'sslStorePassword',
  'privateKey',
] as const;

const LEGACY_NON_PUBLIC_STORE_FIELDS = [
  'whatsappAlertsEnabled',
  'adminWhatsappNumber',
  'whatsappSenderNumber',
] as const;

function buildLegacySecretFieldDeletions(): Record<string, ReturnType<typeof deleteField>> {
  const deletions: Record<string, ReturnType<typeof deleteField>> = {};
  for (const key of PROHIBITED_STORE_SECRET_FIELDS) {
    deletions[key] = deleteField();
  }
  for (const key of LEGACY_NON_PUBLIC_STORE_FIELDS) {
    deletions[key] = deleteField();
  }
  return deletions;
}

function stripProhibitedSecretsFromRecord<T extends Record<string, unknown>>(record: T): T {
  const copy = { ...record };
  for (const key of PROHIBITED_STORE_SECRET_FIELDS) {
    delete copy[key];
  }
  for (const key of LEGACY_NON_PUBLIC_STORE_FIELDS) {
    delete copy[key];
  }
  return copy;
}

async function migrateLegacyStoreSecretsIfPresent(
  refDefault: ReturnType<typeof doc>,
  currentUser: { getIdToken: (forceRefresh?: boolean) => Promise<string> }
): Promise<boolean> {
  try {
    const snap = await readDocPreferServer(refDefault, true);
    if (!snap.exists()) return false;
    const raw = snap.data() as Record<string, unknown>;
    const hasLegacyFields =
      PROHIBITED_STORE_SECRET_FIELDS.some((k) => k in raw) ||
      LEGACY_NON_PUBLIC_STORE_FIELDS.some((k) => k in raw);

    if (!hasLegacyFields) return false;

    const legacyToken =
      typeof raw.telegramBotToken === 'string' ? raw.telegramBotToken.trim() : '';
    if (legacyToken) {
      try {
        const idToken = await currentUser.getIdToken();
        await fetch('/api/telegram/migrate-legacy', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            telegramBotToken: legacyToken,
            adminTelegramChatId:
              typeof raw.adminTelegramChatId === 'string' ? raw.adminTelegramChatId : undefined,
            telegramAlertsEnabled:
              typeof raw.telegramAlertsEnabled === 'boolean'
                ? raw.telegramAlertsEnabled
                : undefined,
          }),
        }).catch(() => null);
      } catch {
        // Best-effort handoff; existing encrypted server vault remains authoritative
      }
    }
    return true;
  } catch {
    return false;
  }
}

export async function fsSanitizeLegacyStoreSettingsIfNeeded(): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) return false;
  const refDefault = doc(db, 'storeSettings', 'default');
  try {
    const hasLegacy = await migrateLegacyStoreSecretsIfPresent(refDefault, currentUser);
    if (!hasLegacy) return false;
    assertFirestoreWriteQuotaAvailable('storeSettings/default');
    await updateDoc(refDefault, {
      ...buildLegacySecretFieldDeletions(),
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.email || 'admin',
    });
    invalidateFirestoreCache('store_settings:');
    return true;
  } catch {
    return false;
  }
}

export async function fsSaveStoreSettings(
  settings: StoreSettings,
  _prevSettings?: StoreSettings
): Promise<StoreSettings> {
  assertFirestoreWriteQuotaAvailable('storeSettings/default');
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) {
    handleFirestoreError(
      new Error('Admin session is not authenticated with a verified email. Please sign in again.'),
      OperationType.WRITE,
      'storeSettings/default'
    );
  }

  const rawId = typeof settings.id === 'string' ? settings.id.trim() : '';
  const settingDocId = /^[a-zA-Z0-9_-]{1,128}$/.test(rawId) ? rawId : 'default';
  const refDefault = doc(db, 'storeSettings', settingDocId);
  const refGeneral = doc(db, 'website_settings', 'general');
  const refHero = doc(db, 'website_settings', 'homepage_hero');

  // Safely migrate any legacy telegramBotToken stored in storeSettings/default to the encrypted
  // server vault BEFORE purging prohibited secret fields from Firestore via deleteField().
  await migrateLegacyStoreSecretsIfPresent(refDefault, currentUser);

  const rawLogoUrl = sanitizeMediaUrlForFirestore(settings.logoUrl || '', { allowDataImage: true });
  const rawFaviconUrl = sanitizeMediaUrlForFirestore(settings.faviconUrl || '', { allowDataImage: true });

  const rawHeroVideo = settings.heroVideo || {
    videoUrl: '',
    posterUrl: '',
    title: '',
    description: '',
    autoplay: true,
    muted: true,
    loop: true,
    controls: true,
    enabled: false,
  };
  const rawPosterUrl = sanitizeMediaUrlForFirestore(rawHeroVideo.posterUrl, { allowDataImage: true });

  const rawSlides = (settings.heroSlides || []).map((slide) => ({
    ...slide,
    imageUrl: sanitizeMediaUrlForFirestore(slide.imageUrl, { allowDataImage: true }),
  }));

  // Externalize bulky inline data:image/ URLs into dedicated website_settings/asset_* documents
  // when combined inline data would approach Firestore's 1 MiB document size ceiling.
  const externalAssetWrites: Array<{ docId: string; dataUrl: string }> = [];
  const totalInlineChars =
    (rawLogoUrl.startsWith('data:') ? rawLogoUrl.length : 0) +
    (rawFaviconUrl.startsWith('data:') ? rawFaviconUrl.length : 0) +
    (rawPosterUrl.startsWith('data:') ? rawPosterUrl.length : 0) +
    rawSlides.reduce((sum, s) => sum + (s.imageUrl.startsWith('data:') ? s.imageUrl.length : 0), 0);

  const shouldExternalize = totalInlineChars > 420_000;
  const resolveAssetField = (docId: string, url: string): string => {
    if (shouldExternalize && url.startsWith('data:') && url.length > 20_000) {
      const safeAssetId = sanitizeAssetDocId(docId);
      externalAssetWrites.push({ docId: safeAssetId, dataUrl: url });
      return `${STORE_ASSET_PREFIX}${safeAssetId}`;
    }
    return url;
  };

  const persistedLogoUrl = resolveAssetField('asset_logo', rawLogoUrl);
  const persistedFaviconUrl = resolveAssetField('asset_favicon', rawFaviconUrl);
  const persistedPosterUrl = resolveAssetField('asset_hero_poster', rawPosterUrl);
  const safeHeroSlides = rawSlides.map((slide, idx) => ({
    ...slide,
    imageUrl: resolveAssetField(`asset_hero_slide_${slide.id || idx}`, slide.imageUrl),
  }));

  const safeHeroVideo = {
    ...rawHeroVideo,
    videoUrl: sanitizeMediaUrlForFirestore(rawHeroVideo.videoUrl, { allowDataImage: false }),
    posterUrl: persistedPosterUrl,
  };

  try {
    const payload = {
      ...stripUndefined({
        id: settingDocId,
        heroTitle: clampStr(settings.heroTitle, 160),
        heroSubtitle: clampStr(settings.heroSubtitle, 320),
        announcement: clampStr(settings.announcement, 240),
        flashSaleActive: Boolean(settings.flashSaleActive),
        flashSaleLabel: clampStr(settings.flashSaleLabel, 160),
        seoTitle: clampStr(settings.seoTitle, 160),
        seoDescription: clampStr(settings.seoDescription, 320),
        brandName: clampStr(settings.brandName, 120),
        brandDescription: clampStr(settings.brandDescription, 400),
        footerTagline: clampStr(settings.footerTagline, 200),
        phone: clampStr(settings.phone, 40),
        phoneEnabled: Boolean(settings.phoneEnabled),
        whatsapp: clampStr(settings.whatsapp, 40),
        whatsappEnabled: Boolean(settings.whatsappEnabled),
        supportEmail: clampStr(settings.supportEmail, 160),
        supportEmailEnabled: Boolean(settings.supportEmailEnabled),
        businessGmail: clampStr(settings.businessGmail, 160),
        businessGmailEnabled: Boolean(settings.businessGmailEnabled),
        customerSupportEmail: clampStr(settings.customerSupportEmail, 160),
        customerSupportEmailEnabled: Boolean(settings.customerSupportEmailEnabled),
        addressLine1: clampStr(settings.addressLine1, 160),
        addressLine2: clampStr(settings.addressLine2, 160),
        area: clampStr(settings.area, 80),
        city: clampStr(settings.city, 80),
        postalCode: clampStr(settings.postalCode, 32),
        country: clampStr(settings.country, 64),
        googleMapsUrl: clampStr(settings.googleMapsUrl, 400),
        socialLinks: settings.socialLinks || [],
        collections: settings.collections || [],
        clientServices: settings.clientServices || [],
        newsletterHeading: clampStr(settings.newsletterHeading, 120),
        newsletterSubtitle: clampStr(settings.newsletterSubtitle, 300),
        newsletterPlaceholder: clampStr(settings.newsletterPlaceholder, 80),
        newsletterButtonText: clampStr(settings.newsletterButtonText, 64),
        newsletterEnabled: Boolean(settings.newsletterEnabled),
        copyrightText: clampStr(settings.copyrightText, 160),
        copyrightYear: clampStr(settings.copyrightYear, 16),
        copyrightBrand: clampStr(settings.copyrightBrand, 120),
        currencyDisplay: clampStr(settings.currencyDisplay, 80),
        paymentMethodsText: clampStr(settings.paymentMethodsText, 200),
        floatingContactWidgetEnabled: Boolean(settings.floatingContactWidgetEnabled ?? true),
        contactWidgetHeading: clampStr(settings.contactWidgetHeading, 120),
        contactWidgetWelcomeMessage: clampStr(settings.contactWidgetWelcomeMessage, 250),
        bubblePosition: settings.bubblePosition || 'bottom-right',
        bubbleSize: settings.bubbleSize || 'normal',
        showContactLabels: Boolean(settings.showContactLabels ?? true),
        mobileVisibility: Boolean(settings.mobileVisibility ?? true),
        desktopVisibility: Boolean(settings.desktopVisibility ?? true),
        widgetTheme: settings.widgetTheme || 'emerald',
        whatsappCountryCode: clampStr(settings.whatsappCountryCode, 10),
        whatsappGreeting: clampStr(settings.whatsappGreeting, 300),
        messengerEnabled: Boolean(settings.messengerEnabled ?? true),
        facebookPageName: clampStr(settings.facebookPageName, 120),
        messengerUrl: clampStr(settings.messengerUrl, 300),
        emailEnabled: Boolean(settings.emailEnabled ?? true),
        defaultEmailSubject: clampStr(settings.defaultEmailSubject, 160),
        heroMediaType: settings.heroMediaType || 'slideshow',
        heroSlides: safeHeroSlides,
        heroSlideshowSettings: settings.heroSlideshowSettings || {
          autoplay: true,
          duration: 5,
          transitionEffect: 'fade',
          showArrows: true,
          showDots: true,
          pauseOnHover: true,
          loop: true,
        },
        heroVideo: safeHeroVideo,
        heroOffer: settings.heroOffer || {
          enabled: true,
          label: 'Seasonal Edit',
          heading: 'Winter Hydration Edit',
          description: 'Up to 20% Off Selected Serums & Creams.',
          ctaText: 'Shop Now',
          ctaUrl: '/shop',
        },
        insideDhakaDeliveryCharge: Number(settings.insideDhakaDeliveryCharge) || 70,
        outsideDhakaDeliveryCharge: Number(settings.outsideDhakaDeliveryCharge) || 130,
        expressDhakaDeliveryCharge: Number(settings.expressDhakaDeliveryCharge) || 140,
        codAdvanceNumber: clampStr(settings.codAdvanceNumber, 24) || '01758968811',
        codAdvanceInstruction: clampStr(settings.codAdvanceInstruction, 800) || '',
        codAdvancePaymentRequired: Boolean(settings.codAdvancePaymentRequired ?? true),
        telegramAlertsEnabled: Boolean(settings.telegramAlertsEnabled ?? false),
        adminTelegramChatId: clampStr(settings.adminTelegramChatId || '9138502085', 64),
        adminSoundEnabled: Boolean(settings.adminSoundEnabled ?? true),
        adminSoundVolume: typeof settings.adminSoundVolume === 'number' ? settings.adminSoundVolume : 0.7,
        logoUrl: persistedLogoUrl,
        faviconUrl: persistedFaviconUrl,
        currencyCode: clampStr(settings.currencyCode || 'BDT', 16),
        currencySymbol: clampStr(settings.currencySymbol || '৳', 8),
        freeDeliveryThreshold: Math.max(0, Number(settings.freeDeliveryThreshold) || 0),
        aboutUsContent: clampStr(settings.aboutUsContent || '', 5000),
        privacyPolicyContent: clampStr(settings.privacyPolicyContent || '', 5000),
        termsContent: clampStr(settings.termsContent || '', 5000),
        refundPolicyContent: clampStr(settings.refundPolicyContent || '', 5000),
        websiteFaqs: (settings.websiteFaqs || []).slice(0, 30),
        invoiceSettings: settings.invoiceSettings,
        notificationEvents: settings.notificationEvents,
      }),
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.email || 'admin',
    };

    const structuredGeneral = {
      brand: {
        name: settings.brandName || 'ORLIVA',
        tagline: settings.footerTagline || '',
        description: settings.brandDescription || '',
      },
      branding: {
        logoUrl: persistedLogoUrl,
        faviconUrl: persistedFaviconUrl,
      },
      currency: {
        code: settings.currencyCode || 'BDT',
        symbol: settings.currencySymbol || '৳',
      },
      cmsPages: {
        aboutUsContent: clampStr(settings.aboutUsContent || '', 5000),
        privacyPolicyContent: clampStr(settings.privacyPolicyContent || '', 5000),
        termsContent: clampStr(settings.termsContent || '', 5000),
        refundPolicyContent: clampStr(settings.refundPolicyContent || '', 5000),
        websiteFaqs: (settings.websiteFaqs || []).slice(0, 30),
      },
      invoiceSettings: settings.invoiceSettings || null,
      contact: {
        phone: settings.phone || '',
        whatsapp: settings.whatsapp || '',
        email: settings.businessGmail || '',
        supportEmail: settings.supportEmail || '',
      },
      address: {
        line1: settings.addressLine1 || '',
        line2: settings.addressLine2 || '',
        city: settings.city || 'Dhaka',
        postalCode: settings.postalCode || '',
        country: settings.country || 'Bangladesh',
        googleMapsUrl: settings.googleMapsUrl || '',
      },
      deliveryCharges: {
        insideDhaka: Number(settings.insideDhakaDeliveryCharge) || 70,
        outsideDhaka: Number(settings.outsideDhakaDeliveryCharge) || 130,
        expressDhaka: Number(settings.expressDhakaDeliveryCharge) || 140,
        freeDeliveryThreshold: Math.max(0, Number(settings.freeDeliveryThreshold) || 0),
      },
      codAdvance: {
        required: Boolean(settings.codAdvancePaymentRequired ?? true),
        number: clampStr(settings.codAdvanceNumber, 24) || '01758968811',
        instruction: clampStr(settings.codAdvanceInstruction, 800) || '',
      },
      notifications: {
        telegramAlertsEnabled: Boolean(settings.telegramAlertsEnabled ?? false),
        adminTelegramChatId: clampStr(settings.adminTelegramChatId || '9138502085', 64),
        adminSoundEnabled: Boolean(settings.adminSoundEnabled ?? true),
        adminSoundVolume: typeof settings.adminSoundVolume === 'number' ? settings.adminSoundVolume : 0.7,
        events: settings.notificationEvents || null,
      },
      socialLinks: settings.socialLinks || [],
      collections: settings.collections || [],
      clientServices: settings.clientServices || [],
      newsletter: {
        heading: settings.newsletterHeading || 'Join the ORLIVA Journal',
        description: settings.newsletterSubtitle || '',
        placeholder: settings.newsletterPlaceholder || 'you@example.com',
        buttonText: settings.newsletterButtonText || 'Subscribe',
        enabled: Boolean(settings.newsletterEnabled),
      },
      copyright: {
        text: settings.copyrightText || 'All rights reserved.',
        year: settings.copyrightYear || '2026',
        brand: settings.copyrightBrand || 'ORLIVA Cosmetics Bangladesh',
        currency: settings.currencyDisplay || 'BDT',
        paymentMethods: settings.paymentMethodsText || '',
      },
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.email || 'admin',
    };

    const heroPayload = {
      heroMediaType: settings.heroMediaType || 'slideshow',
      heroSlides: safeHeroSlides,
      heroSlideshowSettings: settings.heroSlideshowSettings || {
        autoplay: true,
        duration: 5,
        transitionEffect: 'fade',
        showArrows: true,
        showDots: true,
        pauseOnHover: true,
        loop: true,
      },
      heroVideo: safeHeroVideo,
      heroOffer: settings.heroOffer || {
        enabled: true,
        label: 'Seasonal Edit',
        heading: 'Winter Hydration Edit',
        description: 'Up to 20% Off Selected Serums & Creams.',
        ctaText: 'Shop Now',
        ctaUrl: '/shop',
      },
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.email || 'admin',
    };

    const legacyDeletions = buildLegacySecretFieldDeletions();

    const batch = writeBatch(db);
    for (const asset of externalAssetWrites) {
      batch.set(doc(db, 'website_settings', asset.docId), {
        id: asset.docId,
        dataUrl: asset.dataUrl,
        updatedAt: serverTimestamp(),
        updatedBy: currentUser.email || 'admin',
      });
    }
    batch.set(
      refDefault,
      {
        ...payload,
        ...legacyDeletions,
      },
      { merge: true }
    );
    batch.set(
      refGeneral,
      {
        ...structuredGeneral,
        ...legacyDeletions,
      },
      { merge: true }
    );
    batch.set(refHero, heroPayload, { merge: true });
    await batch.commit();

    // Verify the write actually persisted on the Firestore server before reporting success
    const verifiedSnap = await getDocFromServer(refDefault);
    if (!verifiedSnap.exists()) {
      throw new Error('Firestore did not confirm persistence of storeSettings/default.');
    }
    const verifiedRaw = normalizeTimestamps<StoreSettings>(
      stripProhibitedSecretsFromRecord(verifiedSnap.data() as Record<string, unknown>)
    );
    const hydratedVerified = await hydrateStorefrontAssetPointers(verifiedRaw, true);
    const cleanVerifiedSettings = stripProhibitedSecretsFromRecord(
      hydratedVerified.settings as unknown as Record<string, unknown>
    ) as unknown as StoreSettings;
    invalidateFirestoreCache('store_settings:');

    // Best-effort mirror to local server cache ONLY AFTER Firestore persistence is verified
    try {
      const idToken = await currentUser.getIdToken();
      void fetch('/api/admin/store-settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          settings: stripProhibitedSecretsFromRecord({
            ...(cleanVerifiedSettings as unknown as Record<string, unknown>),
            logoUrl: rawLogoUrl,
            faviconUrl: rawFaviconUrl,
          }),
        }),
      }).catch(() => null);
    } catch {
      // Non-blocking optional server mirror
    }

    return cleanVerifiedSettings;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'storeSettings/default');
  }
}

export async function fsSaveHomepageCampaign(campaign: HomepageCampaign): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`homepage_campaigns/${campaign.id}`);
  const ref = doc(db, 'homepage_campaigns', campaign.id);
  try {
    const safeGallery = (campaign.galleryImageUrls || [])
      .map((u) => sanitizeMediaUrlForFirestore(u, { allowDataImage: true }))
      .filter(Boolean)
      .slice(0, 12);

    const payload = stripUndefined({
      id: campaign.id,
      campaignName: clampStr(campaign.campaignName, 160),
      campaignType: campaign.campaignType,
      mediaType: campaign.mediaType,
      imageUrl: sanitizeMediaUrlForFirestore(campaign.imageUrl, { allowDataImage: true }),
      galleryImageUrls: safeGallery,
      videoUrl: sanitizeMediaUrlForFirestore(campaign.videoUrl, { allowDataImage: false }),
      mobileVideoUrl: sanitizeMediaUrlForFirestore(campaign.mobileVideoUrl, { allowDataImage: false }),
      posterUrl: sanitizeMediaUrlForFirestore(campaign.posterUrl, { allowDataImage: true }),
      title: clampStr(campaign.title, 200),
      description: clampStr(campaign.description, 600),
      offerLabel: clampStr(campaign.offerLabel, 100),
      discountText: clampStr(campaign.discountText, 80),
      ctaText: clampStr(campaign.ctaText, 80),
      ctaUrl: clampStr(campaign.ctaUrl, 240),
      startDate: campaign.startDate || '',
      endDate: campaign.endDate || '',
      startTime: campaign.startTime || '',
      endTime: campaign.endTime || '',
      displayOrder: Number(campaign.displayOrder) || 1,
      priority: campaign.priority || 'normal',
      status: campaign.status || 'draft',
      productHighlight: campaign.productHighlight || null,
      customerReview: campaign.customerReview || null,
      upcomingProduct: campaign.upcomingProduct || null,
      videoSettings: campaign.videoSettings || {
        autoplay: true,
        muted: true,
        loop: true,
        showControls: true,
      },
      createdAt: campaign.createdAt || new Date().toISOString(),
      updatedAt: serverTimestamp(),
      createdBy: campaign.createdBy || auth.currentUser?.email || 'admin',
    });

    await setDoc(ref, payload, { merge: true });
    invalidateFirestoreCache('homepage_campaigns:');
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `homepage_campaigns/${campaign.id}`);
  }
}

export async function fsReorderHomepageCampaigns(
  updates: Array<{ id: string; displayOrder: number }>
): Promise<void> {
  if (updates.length === 0) return;
  assertFirestoreWriteQuotaAvailable('homepage_campaigns');
  try {
    const batch = writeBatch(db);
    for (const item of updates) {
      batch.update(doc(db, 'homepage_campaigns', item.id), {
        displayOrder: Number(item.displayOrder) || 1,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    invalidateFirestoreCache('homepage_campaigns:');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'homepage_campaigns');
  }
}

export async function fsDeleteHomepageCampaign(campaignId: string): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`homepage_campaigns/${campaignId}`);
  const ref = doc(db, 'homepage_campaigns', campaignId);
  try {
    await deleteDoc(ref);
    invalidateFirestoreCache('homepage_campaigns:');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `homepage_campaigns/${campaignId}`);
  }
}

export async function fsSaveAdvertisingSettings(settings: HomepageAdvertisingSettings): Promise<void> {
  assertFirestoreWriteQuotaAvailable('website_settings/advertising_settings');
  const ref = doc(db, 'website_settings', 'advertising_settings');
  try {
    const payload = stripUndefined({
      activeDisplayMode: settings.activeDisplayMode || 'mixed_campaigns',
      slideshowAutoplay: Boolean(settings.slideshowAutoplay),
      slideshowDuration: Number(settings.slideshowDuration) || 5,
      transitionEffect: settings.transitionEffect || 'fade',
      showNavigationArrows: Boolean(settings.showNavigationArrows),
      showPaginationDots: Boolean(settings.showPaginationDots),
      pauseOnHover: Boolean(settings.pauseOnHover),
      loopSlideshow: Boolean(settings.loopSlideshow),
      offerOverlayCard: settings.offerOverlayCard,
      updatedAt: serverTimestamp(),
      updatedBy: auth.currentUser?.email || 'admin',
    });

    await setDoc(ref, payload, { merge: true });
    invalidateFirestoreCache('store_settings:');
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'website_settings/advertising_settings');
  }
}

export async function fsSaveHomepagePromoSlot(
  slotConfig: HomepagePromoSlotConfig
): Promise<HomepagePromoSlotConfig> {
  const docId = PROMO_SLOT_METADATA[slotConfig.slotId].docId;
  assertFirestoreWriteQuotaAvailable(`website_settings/${docId}`);
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) {
    return handleFirestoreError(
      new Error('Missing or insufficient permissions. Please sign in with your verified Super Admin account.'),
      OperationType.WRITE,
      `website_settings/${docId}`
    );
  }

  const normalized = normalizePromoSlotConfig(slotConfig.slotId, slotConfig);
  const validationErr = validatePromoSlotForSave(normalized, {
    requireSlides: normalized.status === 'published' && normalized.active,
  });
  if (validationErr) {
    throw new Error(validationErr);
  }

  const externalAssetWrites: Array<{ docId: string; dataUrl: string }> = [];
  const dataUrlToAssetId = new Map<string, string>();

  const sanitizeSlidesList = (
    slides: HomepagePromoSlide[],
    prefix: string,
    shouldExternalize: boolean
  ): HomepagePromoSlide[] =>
    slides.slice(0, 15).map((s, idx) => {
      const cleanUrl = sanitizeMediaUrlForFirestore(s.imageUrl, { allowDataImage: true });
      let storedUrl = cleanUrl;
      if (shouldExternalize && cleanUrl.startsWith('data:') && cleanUrl.length > 20_000) {
        const existingAssetId = dataUrlToAssetId.get(cleanUrl);
        const safeAssetId =
          existingAssetId || sanitizeAssetDocId(`asset_${prefix}_${s.id || idx}`);
        if (!existingAssetId) {
          dataUrlToAssetId.set(cleanUrl, safeAssetId);
          externalAssetWrites.push({ docId: safeAssetId, dataUrl: cleanUrl });
        }
        storedUrl = `${STORE_ASSET_PREFIX}${safeAssetId}`;
      }
      return stripUndefined({
        id: clampStr(s.id || `slide-${idx + 1}`, 80),
        imageUrl: storedUrl,
        altText: clampStr(s.altText, 200),
        title: clampStr(s.title, 200),
        subtitle: clampStr(s.subtitle, 320),
        ctaText: clampStr(s.ctaText, 80),
        linkType: s.linkType || 'none',
        productId: clampStr(s.productId, 128),
        categorySlug: clampStr(s.categorySlug, 120),
        customUrl: clampStr(s.customUrl, 400),
        displayOrder: idx + 1,
      }) as unknown as HomepagePromoSlide;
    });

  const totalInlineChars =
    normalized.slides.reduce(
      (sum, s) => sum + (s.imageUrl.startsWith('data:') ? s.imageUrl.length : 0),
      0
    ) +
    (normalized.publishedSnapshot?.slides || []).reduce(
      (sum, s) => sum + (s.imageUrl.startsWith('data:') ? s.imageUrl.length : 0),
      0
    );
  const shouldExternalize = totalInlineChars > 320_000;

  const sanitizeSnapshotFields = (snap: HomepagePromoSlotSnapshot, prefix: string) =>
    stripUndefined({
      id: snap.slotId,
      slotId: snap.slotId,
      campaignName: clampStr(snap.campaignName, 160),
      active: Boolean(snap.active),
      status: snap.status,
      displayMode: snap.displayMode,
      slides: sanitizeSlidesList(snap.slides, prefix, shouldExternalize),
      slideshowSettings: {
        autoplay: Boolean(snap.slideshowSettings.autoplay),
        intervalSeconds: clampSlideshowInterval(snap.slideshowSettings.intervalSeconds),
        transitionEffect: snap.slideshowSettings.transitionEffect === 'slide' ? 'slide' : 'fade',
        showArrows: Boolean(snap.slideshowSettings.showArrows),
        showDots: Boolean(snap.slideshowSettings.showDots),
        pauseOnHover: Boolean(snap.slideshowSettings.pauseOnHover),
        loop: Boolean(snap.slideshowSettings.loop),
      },
      imageFit: snap.imageFit,
      adSettings: {
        title: clampStr(snap.adSettings.title, 200),
        subtitle: clampStr(snap.adSettings.subtitle, 400),
        discountBadge: clampStr(snap.adSettings.discountBadge, 80),
        offerPercentage: clampStr(snap.adSettings.offerPercentage, 24),
        ctaText: clampStr(snap.adSettings.ctaText, 80),
        showText: Boolean(snap.adSettings.showText),
        showCta: Boolean(snap.adSettings.showCta),
        imageOnlyMode: Boolean(snap.adSettings.imageOnlyMode),
        linkType: snap.adSettings.linkType,
        productId: clampStr(snap.adSettings.productId, 128),
        categorySlug: clampStr(snap.adSettings.categorySlug, 120),
        customUrl: clampStr(snap.adSettings.customUrl, 400),
      },
      schedule: {
        startDateTime: clampStr(snap.schedule.startDateTime, 64),
        endDateTime: clampStr(snap.schedule.endDateTime, 64),
      },
      publishedAt: clampStr(snap.publishedAt, 64),
      updatedAt: clampStr(snap.updatedAt || new Date().toISOString(), 64),
      updatedBy: clampStr(snap.updatedBy || currentUser.email || 'admin', 160),
    });

  const docRef = doc(db, 'website_settings', docId);
  try {
    const payload = {
      ...sanitizeSnapshotFields(normalized, `${slotConfig.slotId}_draft`),
      publishedSnapshot: normalized.publishedSnapshot
        ? sanitizeSnapshotFields(normalized.publishedSnapshot, `${slotConfig.slotId}_pub`)
        : null,
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.email || 'admin',
    };

    const batch = writeBatch(db);
    for (const asset of externalAssetWrites) {
      batch.set(doc(db, 'website_settings', asset.docId), {
        id: asset.docId,
        dataUrl: asset.dataUrl,
        updatedAt: serverTimestamp(),
        updatedBy: currentUser.email || 'admin',
      });
    }
    batch.set(docRef, payload, { merge: false });
    await batch.commit();

    const verifiedSnap = await getDocFromServer(docRef);
    if (!verifiedSnap.exists()) {
      throw new Error(`Firestore did not confirm persistence of website_settings/${docId}.`);
    }

    const verifiedNormalized = normalizePromoSlotConfig(
      slotConfig.slotId,
      normalizeTimestamps<HomepagePromoSlotConfig>(
        verifiedSnap.data() as Record<string, unknown>
      )
    );
    const hydratedVerified = await hydratePromoSlotAssets(verifiedNormalized, true);
    invalidateFirestoreCache('promo_slots:');
    invalidateFirestoreCache('store_settings:');
    return hydratedVerified.slot;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `website_settings/${docId}`);
  }
}

export async function fsSaveAdminUser(user: AdminUserRecord, isNew: boolean): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`admins/${user.id}`);
  const ref = doc(db, 'admins', user.id);
  try {
    if (isNew) {
      await setDoc(ref, {
        id: user.id,
        email: clampStr(user.email, 160),
        displayName: clampStr(user.displayName, 120),
        role: user.role,
        active: Boolean(user.active),
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, { role: user.role, active: Boolean(user.active) });
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `admins/${user.id}`);
  }
}

const bootstrappedSuperAdminUids = new Set<string>();

/**
 * Idempotently ensures the verified Super Admin has a valid UID-keyed document in /admins/{uid}.
 * Runs at most once per UID per session and skips writes when the record is already healthy.
 */
export async function fsEnsureBootstrapSuperAdmin(
  user: {
    uid: string;
    email: string | null;
    displayName: string | null;
    emailVerified: boolean;
  },
  options?: { force?: boolean }
): Promise<{ ok: boolean; ensured: boolean; error?: string }> {
  if (!user.uid || !user.email || !user.emailVerified) {
    return { ok: false, ensured: false, error: 'Verified admin email is required.' };
  }
  if (!options?.force && bootstrappedSuperAdminUids.has(user.uid)) {
    return { ok: true, ensured: true };
  }
  bootstrappedSuperAdminUids.add(user.uid);
  try {
    assertFirestoreReadQuotaAvailable(`admins/${user.uid}`);
    const ref = doc(db, 'admins', user.uid);
    const snap = await getDoc(ref);
    recordFirestoreRead('admins', snap.exists() ? 1 : 0);
    const cleanEmail = user.email.trim().toLowerCase().slice(0, 160);
    const rawName = (user.displayName || '').trim();
    const cleanDisplayName = (rawName.length >= 2 ? rawName : 'ORLIVA Super Admin').slice(0, 120);
    if (!snap.exists()) {
      if (user.uid !== 'v1mlTpTd6wWZdKgYtHUOjq85mFq1') {
        return {
          ok: false,
          ensured: false,
          error: 'Administrator role must be provisioned by an active Super Admin.',
        };
      }
      assertFirestoreWriteQuotaAvailable(`admins/${user.uid}`);
      await setDoc(ref, {
        id: user.uid,
        email: cleanEmail,
        displayName: cleanDisplayName,
        role: 'super_admin',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { ok: true, ensured: true };
    }
    const data = snap.data() as Record<string, unknown>;
    if (data.active !== true) {
      // Never reactivate intentionally revoked/disabled administrator accounts
      return {
        ok: false,
        ensured: false,
        error: 'Administrator account is disabled.',
      };
    }
    if (
      typeof data.email !== 'string' ||
      data.email.trim().toLowerCase() !== cleanEmail
    ) {
      assertFirestoreWriteQuotaAvailable(`admins/${user.uid}`);
      await updateDoc(ref, {
        email: cleanEmail,
        updatedAt: serverTimestamp(),
      });
    }
    return { ok: true, ensured: true };
  } catch (err) {
    return {
      ok: false,
      ensured: false,
      error: err instanceof Error ? err.message : 'Could not ensure UID admin record.',
    };
  }
}

/**
 * Allows an active authenticated admin to sync only their own profile metadata
 * (verified email, displayName, twoFactorEnabled) in /admins/{uid} without touching role/active.
 */
export async function fsSyncOwnAdminProfile(params: {
  uid: string;
  email?: string;
  displayName?: string;
  twoFactorEnabled?: boolean;
}): Promise<boolean> {
  if (!params.uid) return false;
  try {
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (typeof params.email === 'string' && params.email.trim().length >= 4) {
      patch.email = params.email.trim().toLowerCase().slice(0, 160);
    }
    if (typeof params.displayName === 'string' && params.displayName.trim().length >= 2) {
      patch.displayName = params.displayName.trim().slice(0, 120);
    }
    if (typeof params.twoFactorEnabled === 'boolean') {
      patch.twoFactorEnabled = params.twoFactorEnabled;
    }
    if (Object.keys(patch).length <= 1) return true;
    assertFirestoreWriteQuotaAvailable(`admins/${params.uid}`);
    await updateDoc(doc(db, 'admins', params.uid), patch);
    return true;
  } catch {
    return false;
  }
}

export async function fsGetVerificationCode(code: string): Promise<VerificationCode | null> {
  const cleanId = code.trim().toUpperCase();
  if (!cleanId || !/^[a-zA-Z0-9_-]{6,64}$/.test(cleanId)) return null;
  try {
    assertFirestoreReadQuotaAvailable(`verificationCodes/${cleanId}`);
    const snap = await getDoc(doc(db, 'verificationCodes', cleanId));
    recordFirestoreRead('verificationCodes', snap.exists() ? 1 : 0);
    if (!snap.exists()) return null;
    return normalizeTimestamps<VerificationCode>(snap.data() as Record<string, unknown>);
  } catch (err) {
    if (isFirestoreQuotaExceededError(err)) {
      markFirestoreReadQuotaExhausted(err);
    }
    return null;
  }
}

export async function fsCreateReview(review: ProductReview): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`reviews/${review.id}`);
  try {
    await setDoc(doc(db, 'reviews', review.id), {
      ...stripUndefined({
        id: review.id,
        productId: review.productId,
        userId: review.userId,
        authorName: clampStr(review.authorName, 100),
        rating: Math.min(5, Math.max(1, Number(review.rating) || 5)),
        comment: clampStr(review.comment, 800),
        approved: Boolean(review.approved),
      }),
      createdAt: serverTimestamp(),
    });
    invalidateFirestoreCache('reviews:');
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reviews/${review.id}`);
  }
}

export async function fsCreateReturnRequest(request: ReturnRequest): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`returnRequests/${request.id}`);
  try {
    await setDoc(doc(db, 'returnRequests', request.id), {
      ...stripUndefined({
        id: request.id,
        orderId: request.orderId,
        orderNumber: clampStr(request.orderNumber, 64),
        userId: request.userId,
        type: request.type,
        reason: clampStr(request.reason, 500),
        status: 'pending',
      }),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `returnRequests/${request.id}`);
  }
}

export async function fsToggleReviewApproval(reviewId: string, approved: boolean): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`reviews/${reviewId}`);
  try {
    await updateDoc(doc(db, 'reviews', reviewId), { approved });
    invalidateFirestoreCache('reviews:');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reviews/${reviewId}`);
  }
}

export async function fsUpdateReturnStatus(requestId: string, status: ReturnRequest['status']): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`returnRequests/${requestId}`);
  try {
    await updateDoc(doc(db, 'returnRequests', requestId), { status });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `returnRequests/${requestId}`);
  }
}

// --- MANUAL MOBILE PAYMENT COLLECTION & VERIFICATION TRANSACTIONS ---

export function sanitizePaymentSubmissionForFirestore(sub: PaymentSubmission): Record<string, unknown> {
  return stripUndefined({
    paymentSubmissionId: clampStr(sub.paymentSubmissionId, 128),
    orderId: clampStr(sub.orderId, 128),
    orderNumber: clampStr(sub.orderNumber, 64),
    customerId: clampStr(sub.customerId, 128),
    userId: clampStr(sub.userId, 128),
    customerName: clampStr(sub.customerName, 120),
    customerPhone: clampStr(sub.customerPhone, 24),
    paymentMethod: sub.paymentMethod,
    paymentPurpose: sub.paymentPurpose,
    deliveryMethod: sub.deliveryMethod,
    senderNumber: clampStr(sub.senderNumber, 24),
    receivingNumber: clampStr(sub.receivingNumber, 24),
    transactionId: clampStr(sub.transactionId, 64),
    normalizedTransactionId: clampStr(sub.normalizedTransactionId, 64),
    submittedAmount: Math.max(0, Number(sub.submittedAmount) || 0),
    requiredAmount: sub.requiredAmount !== undefined ? Math.max(0, Number(sub.requiredAmount) || 0) : undefined,
    requiredAdvanceAmount:
      sub.requiredAdvanceAmount !== undefined ? Math.max(0, Number(sub.requiredAdvanceAmount) || 0) : undefined,
    remainingCODAmount:
      sub.remainingCODAmount !== undefined ? Math.max(0, Number(sub.remainingCODAmount) || 0) : undefined,
    orderAmount: Math.max(0, Number(sub.orderAmount) || 0),
    currency: 'BDT',
    screenshotUrl: clampStr(sub.screenshotUrl, 500),
    paymentStatus: sub.paymentStatus,
    orderStatus: sub.orderStatus,
    submittedAt: clampStr(sub.submittedAt, 40),
    verifiedBy: clampStr(sub.verifiedBy, 160),
    verifiedByEmail: clampStr(sub.verifiedByEmail, 160),
    verifiedAt: clampStr(sub.verifiedAt, 40),
    rejectedBy: clampStr(sub.rejectedBy, 160),
    rejectedAt: clampStr(sub.rejectedAt, 40),
    rejectionReason: clampStr(sub.rejectionReason, 400),
    inventoryFinalized: Boolean(sub.inventoryFinalized),
  });
}

export async function fsSaveManualPaymentSetting(config: ManualPaymentMethodConfig): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`payment_settings/${config.id}`);
  const ref = doc(db, 'payment_settings', config.id);
  try {
    await setDoc(ref, {
      ...stripUndefined({
        id: config.id,
        enabled: Boolean(config.enabled),
        receivingNumber: clampStr(config.receivingNumber, 24) || '',
        accountType: config.accountType,
        instruction: clampStr(config.instruction, 800) || '',
        updatedBy: clampStr(config.updatedBy, 160),
      }),
      updatedAt: serverTimestamp(),
    });
    invalidateFirestoreCache('payment_configs:');
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `payment_settings/${config.id}`);
  }
}

export async function txCreateManualPaymentSubmission(params: {
  order: Order;
  customer: Customer;
  payment: PaymentRecord;
  submission: PaymentSubmission;
  updatedProducts: Product[];
  movements: StockMovement[];
  couponId?: string;
}): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`payment_submissions/${params.submission.paymentSubmissionId}`);
  try {
    await runTransaction(db, async (tx) => {
      const orderRef = doc(db, 'orders', params.order.id);
      const orderSnap = await tx.get(orderRef);
      const prodRefs = params.updatedProducts.map((p) => doc(db, 'products', p.id));
      const prodSnaps = await Promise.all(prodRefs.map((r) => tx.get(r)));
      const custRef = doc(db, 'customers', params.customer.id);
      const custSnap = await tx.get(custRef);
      const couponRef = params.couponId ? doc(db, 'coupons', params.couponId) : null;
      const couponSnap = couponRef ? await tx.get(couponRef) : null;

      if (orderSnap.exists()) {
        return;
      }

      // Verify live physical stock covers ordered quantities while keeping Physical Stock separate from Reserved Stock.
      // Physical stock is deducted atomically once payment is verified by Admin.
      params.updatedProducts.forEach((prod, idx) => {
        const snap = prodSnaps[idx];
        const orderedQty = params.order.items
          .filter((item) => item.productId === prod.id)
          .reduce((sum, item) => sum + item.quantity, 0);
        if (snap.exists()) {
          const liveStock = Math.round(Number(snap.data().currentStock ?? prod.currentStock));
          if (liveStock < orderedQty) {
            throw new Error(`Insufficient live stock in Firestore for ${prod.name}.`);
          }
        }
      });

      if (custSnap.exists()) {
        tx.update(custRef, {
          ...sanitizeCustomerForFirestore(params.customer),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(custRef, {
          ...sanitizeCustomerForFirestore(params.customer),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(orderRef, {
        ...sanitizeOrderForFirestore({
          ...params.order,
          stockDeducted: false,
          stockReserved: true,
          stockFinalized: false,
        }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'payments', params.payment.id), {
        ...stripUndefined({
          id: params.payment.id,
          orderId: params.payment.orderId,
          orderNumber: params.payment.orderNumber,
          customerName: clampStr(params.payment.customerName, 120),
          method: params.payment.method,
          amount: Number(params.payment.amount) || 0,
          status: params.payment.status,
          transactionId: clampStr(params.payment.transactionId, 120),
        }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'payment_submissions', params.submission.paymentSubmissionId), {
        ...sanitizePaymentSubmissionForFirestore(params.submission),
        updatedAt: serverTimestamp(),
      });

      if (couponRef && couponSnap?.exists()) {
        const currentUsage = Number(couponSnap.data().usageCount ?? 0);
        tx.update(couponRef, { usageCount: currentUsage + 1, lastUsedOrderId: params.order.id });
      }
    });
    invalidateFirestoreCache('products:');
    invalidateFirestoreCache('dashboard:');
    invalidateFirestoreCache('coupons:');
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `payment_submissions/${params.submission.paymentSubmissionId}`);
  }
}

export async function txVerifyManualPayment(params: {
  submission: PaymentSubmission;
  verificationRecord: PaymentVerificationRecord;
  order: Order;
  payment?: PaymentRecord;
  movements?: StockMovement[];
}): Promise<{ committedStocks: Record<string, number> }> {
  assertFirestoreWriteQuotaAvailable(`payment_submissions/${params.submission.paymentSubmissionId}`);
  const committedStocks: Record<string, number> = {};
  try {
    await runTransaction(db, async (tx) => {
      const subRef = doc(db, 'payment_submissions', params.submission.paymentSubmissionId);
      const orderRef = doc(db, 'orders', params.order.id);
      const payRef = params.payment ? doc(db, 'payments', params.payment.id) : null;
      const movements = params.movements || [];
      const prodRefs = movements.map((m) => doc(db, 'products', m.productId));
      const [subSnap, orderSnap, paySnap, ...prodSnaps] = await Promise.all([
        tx.get(subRef),
        tx.get(orderRef),
        payRef ? tx.get(payRef) : Promise.resolve(null),
        ...prodRefs.map((r) => tx.get(r)),
      ]);

      // Idempotent guard inside Firestore transaction
      if (subSnap.exists() && subSnap.data().paymentStatus === 'paid') {
        return;
      }

      const liveOrderDeducted = orderSnap.exists() ? Boolean(orderSnap.data().stockDeducted) : false;

      // Deduct physical stock ONCE upon payment verification (skip if legacy order already deducted it)
      if (!liveOrderDeducted && movements.length > 0) {
        movements.forEach((mov, idx) => {
          const pSnap = prodSnaps[idx];
          if (pSnap && pSnap.exists()) {
            const livePrev = Math.round(Number(pSnap.data().currentStock ?? mov.previousStock));
            const nextStock = Math.max(0, livePrev + mov.quantityDelta);
            committedStocks[mov.productId] = nextStock;
            tx.update(prodRefs[idx], { currentStock: nextStock, updatedAt: serverTimestamp() });
            tx.set(
              doc(db, 'stockMovements', mov.id),
              sanitizeStockMovementForFirestore({ ...mov, previousStock: livePrev, newStock: nextStock })
            );
          }
        });
      }

      if (subSnap.exists()) {
        tx.update(subRef, {
          ...stripUndefined({
            paymentStatus: 'paid',
            orderStatus: 'confirmed',
            paymentPurpose: params.submission.paymentPurpose,
            requiredAmount: params.submission.requiredAmount,
            requiredAdvanceAmount: params.submission.requiredAdvanceAmount,
            remainingCODAmount: params.submission.remainingCODAmount,
            verifiedBy: clampStr(params.submission.verifiedBy, 160),
            verifiedByEmail: clampStr(params.submission.verifiedByEmail, 160),
            verifiedAt: clampStr(params.submission.verifiedAt, 40),
            inventoryFinalized: true,
          }),
          updatedAt: serverTimestamp(),
        });
      }

      if (orderSnap.exists()) {
        tx.update(orderRef, {
          ...stripUndefined({
            status: params.order.status,
            paymentStatus: params.order.paymentStatus,
            paymentPurpose: params.order.paymentPurpose,
            advancePaymentRequired: params.order.advancePaymentRequired,
            requiredAdvanceAmount: params.order.requiredAdvanceAmount,
            advancePaymentStatus: params.order.advancePaymentStatus,
            advancePaidAmount: params.order.advancePaidAmount,
            remainingCODAmount: params.order.remainingCODAmount,
            verifiedTransactionId: clampStr(params.order.verifiedTransactionId, 120),
            paidAt: clampStr(params.order.paidAt, 40),
            stockDeducted: true,
            stockReserved: false,
            stockFinalized: true,
            activityLog: (params.order.activityLog || []).slice(-50),
          }),
          updatedAt: serverTimestamp(),
        });
      }

      if (payRef && paySnap?.exists() && params.payment) {
        tx.update(payRef, {
          ...stripUndefined({
            status: params.payment.status,
            transactionId: clampStr(params.payment.transactionId, 120),
          }),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(doc(db, 'payment_verifications', params.verificationRecord.id), {
        ...stripUndefined({
          id: params.verificationRecord.id,
          paymentSubmissionId: params.verificationRecord.paymentSubmissionId,
          orderId: params.verificationRecord.orderId,
          orderNumber: params.verificationRecord.orderNumber,
          paymentMethod: params.verificationRecord.paymentMethod,
          paymentPurpose: params.verificationRecord.paymentPurpose,
          transactionId: clampStr(params.verificationRecord.transactionId, 64),
          normalizedTransactionId: clampStr(params.verificationRecord.normalizedTransactionId, 64),
          senderNumber: clampStr(params.verificationRecord.senderNumber, 24),
          receivingNumber: clampStr(params.verificationRecord.receivingNumber, 24),
          submittedAmount: Number(params.verificationRecord.submittedAmount) || 0,
          requiredAmount: params.verificationRecord.requiredAmount,
          remainingCODAmount: params.verificationRecord.remainingCODAmount,
          orderAmount: Number(params.verificationRecord.orderAmount) || 0,
          decision: 'verified',
          verifiedBy: clampStr(params.verificationRecord.verifiedBy, 160),
          verifiedByEmail: clampStr(params.verificationRecord.verifiedByEmail, 160),
          adminConfirmedActualReceipt: true,
          note: clampStr(params.verificationRecord.note, 400),
        }),
        createdAt: serverTimestamp(),
      });
    });
    invalidateFirestoreCache('products:');
    invalidateFirestoreCache('dashboard:');
    return { committedStocks };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payment_submissions/${params.submission.paymentSubmissionId}`);
  }
}

// --- CATEGORIES, LANDING PAGES, NEWSLETTER, NOTIFICATIONS & LOGIN HISTORY ---

export async function fsFetchCategories(): Promise<CategoryRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'categories'), orderBy('displayOrder', 'asc'), limit(100)));
    recordFirestoreRead('categories', snap.docs.length);
    return snap.docs.map((d) =>
      normalizeTimestamps<CategoryRecord>({ id: d.id, ...(d.data() as Record<string, unknown>) })
    );
  } catch {
    return [];
  }
}

export async function fsSaveCategory(category: CategoryRecord): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`categories/${category.id}`);
  try {
    await setDoc(
      doc(db, 'categories', category.id),
      {
        ...stripUndefined({
          id: category.id,
          name: clampStr(category.name, 80) || 'Category',
          slug: clampStr(category.slug, 100) || category.id,
          description: clampStr(category.description, 500),
          imageUrl: sanitizeMediaUrlForFirestore(category.imageUrl || '', { allowDataImage: true }),
          subcategories: (category.subcategories || []).slice(0, 40),
          active: Boolean(category.active),
          showOnHomepage: Boolean(category.showOnHomepage),
          displayOrder: Math.max(0, Number(category.displayOrder) || 0),
        }),
        updatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `categories/${category.id}`);
  }
}

export async function fsDeleteCategory(categoryId: string): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`categories/${categoryId}`);
  try {
    await deleteDoc(doc(db, 'categories', categoryId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `categories/${categoryId}`);
  }
}

export async function fsFetchLandingPageConfig(): Promise<LandingPageConfig | null> {
  try {
    const snap = await getDoc(doc(db, 'landing_pages', 'main'));
    recordFirestoreRead('landing_pages', snap.exists() ? 1 : 0);
    if (!snap.exists()) return null;
    return normalizeTimestamps<LandingPageConfig>(snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function fsSaveLandingPageConfig(config: LandingPageConfig): Promise<void> {
  assertFirestoreWriteQuotaAvailable('landing_pages/main');
  try {
    await setDoc(
      doc(db, 'landing_pages', 'main'),
      {
        ...stripUndefined({
          id: config.id || 'main',
          status: config.status || 'draft',
          draft: config.draft,
          published: config.published || null,
          publishedAt: config.publishedAt || null,
          updatedBy: clampStr(config.updatedBy, 160) || auth.currentUser?.email || 'admin',
        }),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'landing_pages/main');
  }
}

export async function fsFetchNewsletterSubscribers(): Promise<NewsletterSubscriber[]> {
  try {
    const snap = await getDocs(query(collection(db, 'newsletter_subscribers'), limit(200)));
    recordFirestoreRead('newsletter_subscribers', snap.docs.length);
    return snap.docs.map((d) =>
      normalizeTimestamps<NewsletterSubscriber>({ id: d.id, ...(d.data() as Record<string, unknown>) })
    );
  } catch {
    return [];
  }
}

export async function fsCreateNewsletterSubscriber(sub: NewsletterSubscriber): Promise<void> {
  try {
    await setDoc(
      doc(db, 'newsletter_subscribers', sub.id),
      {
        ...stripUndefined({
          id: sub.id,
          email: sub.email,
          name: sub.name,
          source: sub.source || 'footer',
        }),
        subscribedAt: serverTimestamp(),
      }
    );
  } catch {
    // Fallback gracefully
  }
}

export async function fsDeleteNewsletterSubscriber(id: string): Promise<void> {
  assertFirestoreWriteQuotaAvailable(`newsletter_subscribers/${id}`);
  try {
    await deleteDoc(doc(db, 'newsletter_subscribers', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `newsletter_subscribers/${id}`);
  }
}

export async function fsSaveNotificationPreferences(prefs: NotificationPreferences): Promise<void> {
  try {
    await setDoc(
      doc(db, 'notification_settings', 'default'),
      {
        id: 'default',
        soundEnabled: Boolean(prefs.soundEnabled),
        soundVolume: typeof prefs.soundVolume === 'number' ? prefs.soundVolume : 0.75,
        events: prefs.events,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-blocking
  }
}

export async function fsFetchLoginHistory(): Promise<LoginHistoryRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'login_history'), orderBy('createdAt', 'desc'), limit(50)));
    recordFirestoreRead('login_history', snap.docs.length);
    return snap.docs.map((d) =>
      normalizeTimestamps<LoginHistoryRecord>({ id: d.id, ...(d.data() as Record<string, unknown>) })
    );
  } catch {
    return [];
  }
}

export async function fsAppendLoginHistory(entry: LoginHistoryRecord): Promise<void> {
  try {
    await setDoc(doc(db, 'login_history', entry.id), {
      ...stripUndefined({
        id: entry.id,
        uid: entry.uid,
        email: entry.email,
        displayName: entry.displayName,
        role: entry.role,
        status: entry.status || 'success',
        userAgent: clampStr(entry.userAgent || 'Web Browser', 300),
      }),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit log
  }
}


export async function txRejectManualPayment(params: {
  submission: PaymentSubmission;
  verificationRecord: PaymentVerificationRecord;
  order: Order;
  payment?: PaymentRecord;
  movements: StockMovement[];
}): Promise<{ committedStocks: Record<string, number> }> {
  assertFirestoreWriteQuotaAvailable(`payment_submissions/${params.submission.paymentSubmissionId}`);
  const committedStocks: Record<string, number> = {};
  try {
    await runTransaction(db, async (tx) => {
      const subRef = doc(db, 'payment_submissions', params.submission.paymentSubmissionId);
      const orderRef = doc(db, 'orders', params.order.id);
      const payRef = params.payment ? doc(db, 'payments', params.payment.id) : null;
      const prodRefs = params.movements.map((m) => doc(db, 'products', m.productId));

      const [subSnap, orderSnap, paySnap, ...prodSnaps] = await Promise.all([
        tx.get(subRef),
        tx.get(orderRef),
        payRef ? tx.get(payRef) : Promise.resolve(null),
        ...prodRefs.map((r) => tx.get(r)),
      ]);

      if (subSnap.exists() && subSnap.data().paymentStatus === 'rejected') {
        return;
      }

      const liveOrderDeducted = orderSnap.exists() ? Boolean(orderSnap.data().stockDeducted) : false;

      if (subSnap.exists()) {
        tx.update(subRef, {
          ...stripUndefined({
            paymentStatus: 'rejected',
            orderStatus: 'payment_failed',
            rejectedBy: clampStr(params.submission.rejectedBy, 160),
            rejectedAt: clampStr(params.submission.rejectedAt, 40),
            rejectionReason: clampStr(params.submission.rejectionReason, 400),
          }),
          updatedAt: serverTimestamp(),
        });
      }

      if (orderSnap.exists()) {
        tx.update(orderRef, {
          ...stripUndefined({
            status: 'payment_failed',
            paymentStatus: 'rejected',
            advancePaymentStatus: params.order.advancePaymentStatus,
            advancePaidAmount: params.order.advancePaidAmount,
            remainingCODAmount: params.order.remainingCODAmount,
            stockDeducted: false,
            stockReserved: false,
            stockFinalized: false,
            activityLog: (params.order.activityLog || []).slice(-50),
          }),
          updatedAt: serverTimestamp(),
        });
      }

      if (payRef && paySnap?.exists()) {
        tx.update(payRef, { status: 'rejected', updatedAt: serverTimestamp() });
      }

      // Restore physical stock ONLY if this order actually deducted physical stock earlier (legacy pre-deducted orders).
      if (liveOrderDeducted && params.movements.length > 0) {
        params.movements.forEach((mov, idx) => {
          const pSnap = prodSnaps[idx];
          if (pSnap && pSnap.exists()) {
            const livePrev = Math.round(Number(pSnap.data().currentStock ?? mov.previousStock));
            const nextStock = livePrev + mov.quantityDelta;
            committedStocks[mov.productId] = nextStock;
            tx.update(prodRefs[idx], { currentStock: nextStock, updatedAt: serverTimestamp() });
            tx.set(
              doc(db, 'stockMovements', mov.id),
              sanitizeStockMovementForFirestore({ ...mov, previousStock: livePrev, newStock: nextStock })
            );
          }
        });
      }

      tx.set(doc(db, 'payment_verifications', params.verificationRecord.id), {
        ...stripUndefined({
          id: params.verificationRecord.id,
          paymentSubmissionId: params.verificationRecord.paymentSubmissionId,
          orderId: params.verificationRecord.orderId,
          orderNumber: params.verificationRecord.orderNumber,
          paymentMethod: params.verificationRecord.paymentMethod,
          paymentPurpose: params.verificationRecord.paymentPurpose,
          transactionId: clampStr(params.verificationRecord.transactionId, 64),
          normalizedTransactionId: clampStr(params.verificationRecord.normalizedTransactionId, 64),
          senderNumber: clampStr(params.verificationRecord.senderNumber, 24),
          receivingNumber: clampStr(params.verificationRecord.receivingNumber, 24),
          submittedAmount: Number(params.verificationRecord.submittedAmount) || 0,
          requiredAmount: params.verificationRecord.requiredAmount,
          remainingCODAmount: params.verificationRecord.remainingCODAmount,
          orderAmount: Number(params.verificationRecord.orderAmount) || 0,
          decision: 'rejected',
          verifiedBy: clampStr(params.verificationRecord.verifiedBy, 160),
          verifiedByEmail: clampStr(params.verificationRecord.verifiedByEmail, 160),
          adminConfirmedActualReceipt: false,
          rejectionReason: clampStr(params.verificationRecord.rejectionReason, 400),
        }),
        createdAt: serverTimestamp(),
      });
    });
    invalidateFirestoreCache('products:');
    invalidateFirestoreCache('dashboard:');
    return { committedStocks };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payment_submissions/${params.submission.paymentSubmissionId}`);
  }
}
