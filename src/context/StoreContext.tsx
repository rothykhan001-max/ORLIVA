import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  fetchMysqlCurrentSession,
  fetchRuntimeConfig,
  independentFetch,
  readCsrfCookie,
  setInMemoryCsrfToken,
  type MysqlSessionUser,
  type RuntimeDataProvider,
} from '../lib/independentApi';
import {
  auth,
  db,
  getFirestoreFriendlyErrorMessage,
  getLinkedProviders,
  isFirestoreQuotaExceededError,
  isFirestoreReadQuotaExhausted,
  isFirestoreWriteQuotaExhausted,
  isPermanentFirestoreError,
  markFirestoreWriteQuotaExhausted,
  reloadCurrentUser,
  resetFirestoreWriteQuotaFlag,
  runWithTransientFirestoreRetry,
  signInWithGoogle,
  signOutUser,
  subscribeFirestoreQuotaStatus,
  testFirestoreConnection,
} from '../lib/firebase';
import {
  fsBatchCreateVerificationCodes,
  fsCreateReturnRequest,
  fsCreateReview,
  fsDeleteCustomer,
  fsDeleteExpense,
  fsDeleteOrder,
  fsDeleteProduct,
  fsDeleteSupplier,
  fsDeleteVerificationCode,
  fsEnsureBootstrapSuperAdmin,
  fsGetVerificationCode,
  fsSaveAdminUser,
  fsSyncOwnAdminProfile,
  fsSanitizeLegacyStoreSettingsIfNeeded,
  fsSaveCoupon,
  fsSaveCustomer,
  fsSaveExpense,
  fsSaveManualPaymentSetting,
  fsSavePaymentGatewaySetting,
  fsSavePaymentTransaction,
  fsMigrateProductBilingualFields,
  fsReorderHomepageCampaigns,
  fsFetchPublicPaymentConfigs,
  fsFetchPublicStorefrontSettings,
  fsSaveProduct,
  fsSaveStoreSettings,
  fsSaveSupplier,
  fsSaveHomepageCampaign,
  fsDeleteHomepageCampaign,
  fsSaveAdvertisingSettings,
  fsFetchHomepagePromoSlots,
  fsSaveHomepagePromoSlot,
  fsToggleReviewApproval,
  fsUpdateOrderFields,
  fsUpdateProductFlags,
  fsUpdateReturnStatus,
  fsUpdateVerificationFlag,
  fsFetchCategories,
  fsSaveCategory,
  fsDeleteCategory,
  fsFetchLandingPageConfig,
  fsSaveLandingPageConfig,
  fsFetchNewsletterSubscribers,
  fsCreateNewsletterSubscriber,
  fsDeleteNewsletterSubscriber,
  fsSaveNotificationPreferences,
  fsFetchLoginHistory,
  fsAppendLoginHistory,
  loadFirestoreWorkspace,
  sanitizeProductForFirestore,
  subscribeProductsCatalog,
  subscribeRecentOrders,
  subscribeStockMovements,
  txConfirmVerifiedPayment,
  txCreateManualPaymentSubmission,
  txCreatePurchaseOrder,
  txPlaceOrder,
  txReconcilePayment,
  txRecordSupplierPayment,
  txRecordVerificationScan,
  txRejectManualPayment,
  txSetPhysicalStock,
  txStockMutation,
  txUpdateOrderStatus,
  txVerifyManualPayment,
} from '../lib/firestoreAdmin';
import {
  INITIAL_ADMIN_USERS,
  INITIAL_AUDIT_LOGS,
  INITIAL_COUPONS,
  INITIAL_CUSTOMERS,
  INITIAL_EXPENSES,
  INITIAL_ORDERS,
  INITIAL_PAYMENTS,
  INITIAL_PRODUCTS,
  INITIAL_PURCHASES,
  INITIAL_REVIEWS,
  INITIAL_STOCK_MOVEMENTS,
  INITIAL_STORE_SETTINGS,
  INITIAL_SUPPLIERS,
  INITIAL_VERIFICATION_CODES,
  INITIAL_HOMEPAGE_CAMPAIGNS,
  INITIAL_ADVERTISING_SETTINGS,
} from '../data/seedData';
import type {
  AdminRole,
  AdminUserRecord,
  AdvancePaymentStatus,
  AuditLog,
  CartItem,
  Coupon,
  CourierCarrier,
  CourierOperationalSettings,
  Customer,
  DeliveryMethod,
  ExpenseRecord,
  IntegrationStatusResponse,
  Language,
  ManualAccountType,
  ManualPaymentMethodConfig,
  ManualPaymentMethodId,
  ManualPaymentSettings,
  Order,
  OrderStatus,
  PaymentGatewayId,
  PaymentGatewayRuntimeStatus,
  PaymentMethod,
  PaymentPurpose,
  PaymentRecord,
  PaymentStatus,
  PaymentSubmission,
  PaymentTransaction,
  PaymentVerificationRecord,
  Product,
  ProductReview,
  PurchaseOrder,
  ReturnRequest,
  SavedAddress,
  StockMovement,
  StoreSettings,
  Supplier,
  VerificationCode,
  HomepageCampaign,
  HomepageAdvertisingSettings,
  HomepagePromoSlotConfig,
  HomepagePromoSlotId,
  CategoryRecord,
  LandingPageConfig,
  LandingPageData,
  NewsletterSubscriber,
  NotificationPreferences,
  AdminNotificationItem,
  NotificationEventKey,
  LoginHistoryRecord,
  PRODUCT_CATEGORIES,
} from '../types/orliva';
import {
  PRODUCT_CATEGORIES as DEFAULT_CATEGORY_NAMES,
} from '../types/orliva';
import {
  applyPhysicalStockReconciliation,
  applyStockIn,
  applyStockOutOrAdjust,
  buildStockBreakdownMap,
  calculateOrderTotals,
  deductStockForOrder,
  detectDuplicateOrder,
  evaluateVerificationScan,
  generateUniqueOrderNumber,
  generateUniqueVerificationCodeBatch,
  getProductStockBreakdown,
  normalizeBdPhone,
  restoreStockForOrder,
  upsertCustomerFromOrder,
  VERIFICATION_DISCLAIMER,
  type ProductStockBreakdown,
  type VerificationResult,
} from '../utils/commerce';
import { DEFAULT_COURIER_SETTINGS, isSimulatedTrackingId } from '../utils/courierAutomation';
import {
  generateMerchantInvoice,
  generatePaymentId,
  isOnlinePaymentMethod,
  resolveGatewayForMethod,
  resolveOrderStatusForPayment,
} from '../utils/paymentEngine';
import {
  canReleaseOrderForCourier,
  createDefaultManualPaymentSettings,
  getOrderRemainingCodAmount,
  PAYMENT_SUBMITTED_CUSTOMER_MESSAGE,
} from '../utils/manualPaymentEngine';
import {
  getProductNameBn,
  getProductTitleBn,
  getProductTitleEn,
  normalizeProductRecord,
} from '../utils/productLocalization';
import {
  buildPublishedSnapshotFromSlot,
  createDefaultPromoSlotsMap,
  normalizePromoSlotConfig,
  PROMO_SLOT_METADATA,
  validatePromoSlotForSave,
} from '../utils/promoCampaigns';

const STORAGE_KEY = 'orliva_platform_state_v1';
const COURIER_SETTINGS_KEY = 'orliva_courier_settings_v1';
const LANGUAGE_STORAGE_KEY = 'orliva_storefront_lang_v1';
const IS_PROD_BUILD = Boolean(import.meta.env.PROD);

function mapMysqlUserToCompatUser(u: MysqlSessionUser): User {
  return {
    uid: u.id,
    email: u.email,
    displayName: u.fullName,
    emailVerified: u.emailVerified !== false,
    providerData: [
      {
        providerId: 'password',
        uid: u.id,
        email: u.email,
        displayName: u.fullName,
      },
    ],
    getIdToken: async () => '',
    getIdTokenResult: async () => ({
      claims: u.adminRole ? { role: u.adminRole } : {},
    }),
  } as unknown as User;
}

function loadStoredLanguage(): Language {
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved === 'bn' || saved === 'en') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'en';
}

function loadCourierSettings(): CourierOperationalSettings {
  try {
    const raw = localStorage.getItem(COURIER_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CourierOperationalSettings>;
      return {
        ...DEFAULT_COURIER_SETTINGS,
        ...parsed,
        carriers: {
          pathao: { ...DEFAULT_COURIER_SETTINGS.carriers.pathao, ...(parsed.carriers?.pathao || {}) },
          steadfast: { ...DEFAULT_COURIER_SETTINGS.carriers.steadfast, ...(parsed.carriers?.steadfast || {}) },
          redx: { ...DEFAULT_COURIER_SETTINGS.carriers.redx, ...(parsed.carriers?.redx || {}) },
          paperfly: { ...DEFAULT_COURIER_SETTINGS.carriers.paperfly, ...(parsed.carriers?.paperfly || {}) },
        },
      };
    }
  } catch {
    // Fallback to clean defaults
  }
  return DEFAULT_COURIER_SETTINGS;
}

interface PersistedDemoState {
  products: Product[];
  orders: Order[];
  customers: Customer[];
  stockMovements: StockMovement[];
  verificationCodes: VerificationCode[];
  suppliers: Supplier[];
  purchases: PurchaseOrder[];
  payments: PaymentRecord[];
  paymentTransactions: PaymentTransaction[];
  expenses: ExpenseRecord[];
  coupons: Coupon[];
  reviews: ProductReview[];
  returnRequests: ReturnRequest[];
  storeSettings: StoreSettings;
  adminUsers: AdminUserRecord[];
  auditLogs: AuditLog[];
  cart: CartItem[];
  wishlist: string[];
  savedAddresses: SavedAddress[];
  newsletterEmails: string[];
  homepageCampaigns?: HomepageCampaign[];
  advertisingSettings?: HomepageAdvertisingSettings;
}

function buildDemoPaymentTransactions(orders: Order[], payments: PaymentRecord[]): PaymentTransaction[] {
  return payments.map((p) => {
    const ord = orders.find((o) => o.id === p.orderId);
    const gatewayName = resolveGatewayForMethod(p.method);
    const normalizedStatus: PaymentStatus = p.status === 'reconciled' ? 'paid' : (p.status as PaymentStatus);
    const isPaid = normalizedStatus === 'paid';
    return {
      paymentId: p.id.startsWith('PAY-')
        ? p.id
        : `PAY-DEMO-${p.id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}`,
      orderId: p.orderId,
      orderNumber: p.orderNumber,
      userId: ord?.userId || 'demo-user',
      customerId: ord?.customerId || 'demo-customer',
      customerName: p.customerName || ord?.customerName || 'ORLIVA Customer',
      customerPhone: ord?.phone,
      gatewayName,
      method: p.method,
      merchantInvoice: ord?.merchantInvoice || `INV-${p.orderNumber}`,
      transactionId: p.transactionId,
      requestedAmount: p.amount,
      verifiedAmount: isPaid ? p.amount : undefined,
      currency: 'BDT',
      paymentStatus: normalizedStatus,
      orderStatus: ord?.status || resolveOrderStatusForPayment(normalizedStatus, p.method),
      mode: p.method === 'cod' ? 'cod' : 'sandbox',
      verificationLogs: [
        {
          timestamp: p.createdAt,
          source: 'initiate',
          outcome: isPaid ? 'verified' : 'info',
          message:
            p.method === 'cod'
              ? 'COD payment record seeded (demo)'
              : p.transactionId
                ? `Historical demo payment record loaded (Ref: ${p.transactionId})`
                : 'Historical demo payment record loaded',
        },
      ],
      initiatedAt: p.createdAt,
      completedAt: isPaid ? p.updatedAt : undefined,
      verifiedAt: isPaid ? p.updatedAt : undefined,
      updatedAt: p.updatedAt,
    };
  });
}

function createCleanProductionState(): PersistedDemoState {
  return {
    products: INITIAL_PRODUCTS.map(normalizeProductRecord),
    orders: [],
    customers: [],
    stockMovements: [],
    verificationCodes: [],
    suppliers: [],
    purchases: [],
    payments: [],
    paymentTransactions: [],
    expenses: [],
    coupons: [],
    reviews: [],
    returnRequests: [],
    storeSettings: INITIAL_STORE_SETTINGS,
    adminUsers: [],
    auditLogs: [],
    cart: [],
    wishlist: [],
    savedAddresses: [],
    newsletterEmails: [],
    homepageCampaigns: INITIAL_HOMEPAGE_CAMPAIGNS,
    advertisingSettings: INITIAL_ADVERTISING_SETTINGS,
  };
}

const CUSTOMER_BAG_STORAGE_KEY = 'orliva_prod_cart_v1';
const getAccountBagStorageKey = (uid: string) => `orliva_account_bag_v1_${uid}`;

function normalizeCartItems(items: unknown): CartItem[] {
  if (!Array.isArray(items)) return [];
  const merged = new Map<string, number>();
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Partial<CartItem>;
    const productId = typeof item.productId === 'string' ? item.productId.trim() : '';
    const quantity = typeof item.quantity === 'number' && Number.isFinite(item.quantity) ? Math.floor(item.quantity) : 0;
    if (!productId || quantity <= 0) continue;
    merged.set(productId, (merged.get(productId) || 0) + quantity);
  }
  return Array.from(merged.entries()).map(([productId, quantity]) => ({ productId, quantity }));
}

function loadStoredBag(storageKey: string): {
  cart?: CartItem[];
  wishlist?: string[];
  savedAddresses?: SavedAddress[];
} {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as {
      cart?: CartItem[];
      wishlist?: string[];
      savedAddresses?: SavedAddress[];
    };
    return {
      cart: Array.isArray(parsed.cart) ? normalizeCartItems(parsed.cart) : undefined,
      wishlist: Array.isArray(parsed.wishlist) ? parsed.wishlist : undefined,
      savedAddresses: Array.isArray(parsed.savedAddresses) ? parsed.savedAddresses : undefined,
    };
  } catch {
    return {};
  }
}

function loadDemoState(): PersistedDemoState {
  const persistedBag = loadStoredBag(CUSTOMER_BAG_STORAGE_KEY);

  // In production builds, start with zero sample transactions/customers/expenses so no demo data leaks
  if (IS_PROD_BUILD) {
    return {
      ...createCleanProductionState(),
      cart: persistedBag.cart || [],
      wishlist: persistedBag.wishlist || [],
      savedAddresses: persistedBag.savedAddresses || [],
    };
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedDemoState>;
      const seededOrders = parsed.orders?.length ? parsed.orders : INITIAL_ORDERS;
      const seededPayments = parsed.payments?.length ? parsed.payments : INITIAL_PAYMENTS;
      const resolvedCart =
        persistedBag.cart !== undefined ? persistedBag.cart : normalizeCartItems(parsed.cart);
      const resolvedWishlist =
        persistedBag.wishlist !== undefined ? persistedBag.wishlist : parsed.wishlist || ['prod-botanical-serum'];
      const resolvedAddresses =
        persistedBag.savedAddresses !== undefined
          ? persistedBag.savedAddresses
          : parsed.savedAddresses || [
              {
                id: 'addr-1',
                label: 'Home — Gulshan',
                fullName: 'Farhana Yasmin',
                phone: '01711223344',
                district: 'Dhaka',
                upazila: 'Gulshan',
                address: 'House 14, Road 71, Gulshan 2',
              },
            ];
      return {
        products: (parsed.products?.length ? parsed.products : INITIAL_PRODUCTS).map(normalizeProductRecord),
        orders: seededOrders,
        customers: parsed.customers?.length ? parsed.customers : INITIAL_CUSTOMERS,
        stockMovements: parsed.stockMovements?.length ? parsed.stockMovements : INITIAL_STOCK_MOVEMENTS,
        verificationCodes: parsed.verificationCodes?.length ? parsed.verificationCodes : INITIAL_VERIFICATION_CODES,
        suppliers: parsed.suppliers?.length ? parsed.suppliers : INITIAL_SUPPLIERS,
        purchases: parsed.purchases?.length ? parsed.purchases : INITIAL_PURCHASES,
        payments: seededPayments,
        paymentTransactions: parsed.paymentTransactions?.length
          ? parsed.paymentTransactions
          : buildDemoPaymentTransactions(seededOrders, seededPayments),
        expenses: parsed.expenses?.length ? parsed.expenses : INITIAL_EXPENSES,
        coupons: parsed.coupons?.length ? parsed.coupons : INITIAL_COUPONS,
        reviews: parsed.reviews?.length ? parsed.reviews : INITIAL_REVIEWS,
        returnRequests: parsed.returnRequests || [],
        storeSettings: (() => {
          let s = parsed.storeSettings || INITIAL_STORE_SETTINGS;
          try {
            const rawCustom = localStorage.getItem('orliva_custom_store_settings');
            if (rawCustom) {
              const p = JSON.parse(rawCustom);
              if (p && typeof p === 'object') s = { ...s, ...p };
            }
          } catch {}
          return s;
        })(),
        adminUsers: parsed.adminUsers?.length ? parsed.adminUsers : INITIAL_ADMIN_USERS,
        auditLogs: parsed.auditLogs?.length ? parsed.auditLogs : INITIAL_AUDIT_LOGS,
        cart: resolvedCart,
        wishlist: resolvedWishlist,
        savedAddresses: resolvedAddresses,
        newsletterEmails: parsed.newsletterEmails || [],
        homepageCampaigns: parsed.homepageCampaigns?.length ? parsed.homepageCampaigns : INITIAL_HOMEPAGE_CAMPAIGNS,
        advertisingSettings: parsed.advertisingSettings || INITIAL_ADVERTISING_SETTINGS,
      };
    }
  } catch {
    // Ignore corrupt localStorage and use clean seed data
  }
  return {
    products: INITIAL_PRODUCTS.map(normalizeProductRecord),
    orders: INITIAL_ORDERS,
    customers: INITIAL_CUSTOMERS,
    stockMovements: INITIAL_STOCK_MOVEMENTS,
    verificationCodes: INITIAL_VERIFICATION_CODES,
    suppliers: INITIAL_SUPPLIERS,
    purchases: INITIAL_PURCHASES,
    payments: INITIAL_PAYMENTS,
    paymentTransactions: buildDemoPaymentTransactions(INITIAL_ORDERS, INITIAL_PAYMENTS),
    expenses: INITIAL_EXPENSES,
    coupons: INITIAL_COUPONS,
    reviews: INITIAL_REVIEWS,
    returnRequests: [],
    storeSettings: (() => {
      try {
        const rawCustom = localStorage.getItem('orliva_custom_store_settings');
        if (rawCustom) {
          const p = JSON.parse(rawCustom);
          if (p && typeof p === 'object') return { ...INITIAL_STORE_SETTINGS, ...p };
        }
      } catch {}
      return INITIAL_STORE_SETTINGS;
    })(),
    adminUsers: INITIAL_ADMIN_USERS,
    auditLogs: INITIAL_AUDIT_LOGS,
    cart: persistedBag.cart || [],
    wishlist: persistedBag.wishlist || ['prod-botanical-serum'],
    savedAddresses: persistedBag.savedAddresses || [
      {
        id: 'addr-1',
        label: 'Home — Gulshan',
        fullName: 'Farhana Yasmin',
        phone: '01711223344',
        district: 'Dhaka',
        upazila: 'Gulshan',
        address: 'House 14, Road 71, Gulshan 2',
      },
    ],
    newsletterEmails: [],
    homepageCampaigns: INITIAL_HOMEPAGE_CAMPAIGNS,
    advertisingSettings: INITIAL_ADVERTISING_SETTINGS,
  };
}

export interface ToastMessage {
  id: string;
  tone: 'success' | 'error' | 'info';
  text: string;
}

interface StoreContextValue {
  // Navigation & UI
  route: string;
  navigate: (path: string) => void;
  language: Language;
  setLanguage: (lang: Language) => void;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  quickViewProductId: string | null;
  setQuickViewProductId: (id: string | null) => void;
  toasts: ToastMessage[];
  pushToast: (text: string, tone?: 'success' | 'error' | 'info') => void;

  // Auth & Mode
  runtimeMode: RuntimeDataProvider;
  mysqlUser: MysqlSessionUser | null;
  geminiConfigured: boolean;
  aiFeaturesEnabled: boolean;
  toggleAiFeatures: (enabled: boolean) => Promise<boolean>;
  reloadRuntimeConfig: () => Promise<{ geminiConfigured: boolean; aiFeaturesEnabled: boolean }>;
  reloadMysqlSession: () => Promise<MysqlSessionUser | null>;
  authReady: boolean;
  firebaseUser: User | null;
  cloudConnected: boolean;
  isDemoMode: boolean;
  syncedCollections: string[];
  lastSyncedAt: string | null;
  firestoreQuotaPaused: boolean;
  retryFirestoreCloudWrites: () => void;
  refreshFromFirestore: (options?: { forceFresh?: boolean }) => Promise<void>;
  activeAdminRole: AdminRole | null;
  setDemoAdminRole: (role: AdminRole) => void;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  seedFirestoreCatalog: () => Promise<void>;
  seedingCloud: boolean;

  // Core Data
  products: Product[];
  stockBreakdownMap: Map<string, ProductStockBreakdown>;
  getProductStock: (productId: string) => ProductStockBreakdown;
  orders: Order[];
  customers: Customer[];
  stockMovements: StockMovement[];
  verificationCodes: VerificationCode[];
  suppliers: Supplier[];
  purchases: PurchaseOrder[];
  payments: PaymentRecord[];
  paymentTransactions: PaymentTransaction[];
  paymentGatewayStatuses: PaymentGatewayRuntimeStatus[];
  manualPaymentSettings: ManualPaymentSettings;
  paymentSubmissions: PaymentSubmission[];
  paymentVerifications: PaymentVerificationRecord[];
  expenses: ExpenseRecord[];
  coupons: Coupon[];
  reviews: ProductReview[];
  returnRequests: ReturnRequest[];
  storeSettings: StoreSettings;
  courierSettings: CourierOperationalSettings;
  adminUsers: AdminUserRecord[];
  auditLogs: AuditLog[];
  integrationStatus: IntegrationStatusResponse | null;
  categories: CategoryRecord[];
  landingPageConfig: LandingPageConfig;
  newsletterSubscribers: NewsletterSubscriber[];
  notificationPreferences: NotificationPreferences;
  notificationFeed: AdminNotificationItem[];
  unreadNotificationCount: number;
  loginHistory: LoginHistoryRecord[];
  refreshIntegrationStatus: () => Promise<void>;
  refreshPaymentTransactionsFromServer: () => Promise<void>;
  refreshManualPayments: () => Promise<void>;

  // Customer Cart, Wishlist, Account
  cart: CartItem[];
  wishlist: string[];
  savedAddresses: SavedAddress[];
  addToCart: (productId: string, qty?: number) => boolean;
  updateCartQty: (productId: string, qty: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  toggleWishlist: (productId: string) => void;
  addSavedAddress: (addr: Omit<SavedAddress, 'id'>) => void;
  removeSavedAddress: (id: string) => void;
  subscribeNewsletter: (email: string, name?: string) => void;

  // Storefront Transactions
  placeOrder: (payload: {
    customerName: string;
    phone: string;
    altPhone?: string;
    district: string;
    upazila: string;
    address: string;
    deliveryMethod: DeliveryMethod;
    paymentMethod: PaymentMethod;
    couponCode?: string;
    itemsOverride?: CartItem[];
    source?: 'storefront_checkout' | 'admin_manual' | 'simulation';
    isSimulated?: boolean;
  }) => Promise<{
    ok: boolean;
    order?: Order;
    isReturningCustomer?: boolean;
    error?: string;
    paymentNotice?: string;
    configured?: boolean;
    redirectUrl?: string;
    paymentId?: string;
    awaitingGatewayRedirect?: boolean;
  }>;
  syncPaymentStatusFromServer: (paymentId: string) => Promise<{
    ok: boolean;
    verified: boolean;
    transaction?: PaymentTransaction;
    error?: string;
  }>;
  verifyPaymentWithServer: (paymentId: string) => Promise<{
    ok: boolean;
    verified: boolean;
    transaction?: PaymentTransaction;
    message?: string;
    error?: string;
  }>;
  cancelPendingPayment: (
    paymentId: string,
    reason?: string,
    orderNumber?: string
  ) => Promise<{ ok: boolean; transaction?: PaymentTransaction; error?: string }>;
  updatePaymentGatewayConfig: (
    gatewayId: PaymentGatewayId,
    patch: { enabled?: boolean; mode?: 'sandbox' | 'production'; merchantLabel?: string }
  ) => Promise<{ ok: boolean; error?: string }>;
  testPaymentGateway: (gatewayId: PaymentGatewayId) => Promise<{
    ok: boolean;
    configured: boolean;
    connected: boolean;
    mode: 'sandbox' | 'production';
    message: string;
    missingKeys?: string[];
  }>;
  reconcilePaymentTransaction: (params: {
    paymentId: string;
    nextStatus: 'paid' | 'failed' | 'cancelled' | 'refunded';
    reason: string;
    settlementRef: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  updateManualPaymentMethod: (params: {
    method: ManualPaymentMethodId;
    enabled: boolean;
    receivingNumber: string;
    accountType: ManualAccountType;
    instruction: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  updateManualCodEnabled: (enabled: boolean) => Promise<{ ok: boolean; error?: string }>;
  uploadPaymentScreenshot: (file: File) => Promise<{ ok: boolean; screenshotUrl?: string; previewUrl?: string; error?: string }>;
  placeManualMobileOrder: (payload: {
    orderNumber: string;
    customerName: string;
    phone: string;
    altPhone?: string;
    district: string;
    upazila: string;
    address: string;
    deliveryMethod: DeliveryMethod;
    paymentMethod: ManualPaymentMethodId;
    paymentPurpose?: PaymentPurpose;
    senderNumber: string;
    receivingNumber: string;
    transactionId: string;
    submittedAmount: number;
    isAdvanceDeliveryCharge?: boolean;
    advancePayableAmount?: number;
    requiredAdvanceAmount?: number;
    screenshotUrl?: string;
    couponCode?: string;
    itemsOverride?: CartItem[];
    source?: 'storefront_checkout' | 'admin_manual' | 'simulation';
    isSimulated?: boolean;
  }) => Promise<{
    ok: boolean;
    order?: Order;
    submission?: PaymentSubmission;
    message?: string;
    error?: string;
    code?: string;
  }>;
  verifyManualPaymentSubmission: (params: {
    paymentSubmissionId: string;
    adminConfirmedActualReceipt: boolean;
    note?: string;
  }) => Promise<{ ok: boolean; alreadyVerified?: boolean; message?: string; error?: string }>;
  rejectManualPaymentSubmission: (params: {
    paymentSubmissionId: string;
    rejectionReason: string;
  }) => Promise<{ ok: boolean; message?: string; error?: string }>;
  verifyProductCode: (code: string) => Promise<VerificationResult>;
  submitReview: (productId: string, authorName: string, rating: number, comment: string) => void;
  submitReturnRequest: (orderId: string, orderNumber: string, type: 'return' | 'exchange', reason: string) => void;

  // Admin Operations
  saveProduct: (
    product: Product,
    options?: { stockAdjustmentReason?: string }
  ) => Promise<{ ok: boolean; error?: string; product?: Product }>;
  migrateExistingProductsBilingualData: () => Promise<{ ok: boolean; updatedCount: number; error?: string }>;
  deleteProduct: (productId: string) => void;
  recordStockIn: (params: {
    productId: string;
    supplierName: string;
    quantity: number;
    purchasePrice: number;
    batchNumber: string;
    expiryDate?: string;
  }) => Promise<{ ok: boolean; error?: string; newStock?: number }>;
  recordStockOutOrAdjust: (params: {
    productId: string;
    direction: 'out' | 'in';
    quantity: number;
    reason: string;
    allowNegativeOverride?: boolean;
  }) => Promise<{ ok: boolean; error?: string; newStock?: number }>;
  reconcilePhysicalStock: (params: {
    productId: string;
    targetPhysicalStock: number;
    reason?: string;
  }) => Promise<{ ok: boolean; error?: string; previousStock?: number; newStock?: number }>;
  updateOrderStatus: (orderId: string, status: OrderStatus, note?: string) => void;
  updateOrderCustomer: (
    orderId: string,
    patch: { customerName: string; phone: string; district: string; upazila: string; address: string }
  ) => void;
  editOrderDetails: (
    orderId: string,
    patch: {
      customerName?: string;
      phone?: string;
      district?: string;
      upazila?: string;
      address?: string;
      deliveryCharge?: number;
      discount?: number;
      orderNotes?: string;
      status?: OrderStatus;
    }
  ) => void;
  updateOrderNotes: (orderId: string, orderNotes: string) => void;
  deleteOrder: (orderId: string) => void;
  saveCustomer: (customer: Omit<Customer, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => { ok: boolean; error?: string };
  deleteCustomer: (customerId: string) => void;
  updateCustomerRiskNote: (customerId: string, customerType: Customer['customerType'], manualRiskNote: string) => void;
  toggleCustomerBlocked: (customerId: string, blocked: boolean, reason?: string) => void;
  generateVerificationCodes: (productId: string, batchNumber: string, count: number) => VerificationCode[];
  toggleVerificationFlag: (codeId: string) => void;
  deleteVerificationCode: (codeId: string) => void;
  updateCourierSettings: (next: CourierOperationalSettings) => void;
  testCourierConnection: (carrier: CourierCarrier) => Promise<{
    ok: boolean;
    mode: 'live' | 'simulation';
    connected: boolean;
    message: string;
  }>;
  bookCourierForOrder: (
    orderId: string,
    carrier: CourierCarrier,
    deliveryArea: string,
    weightKg: number,
    note?: string
  ) => Promise<{ ok: boolean; mode?: 'live' | 'simulation'; trackingId?: string; message: string }>;
  syncCourierStatus: (
    orderId: string,
    simulateOutcome?: 'next' | 'delivered' | 'returned'
  ) => Promise<{ ok: boolean; status?: string; mappedOrderStatus?: OrderStatus | null; message: string }>;
  syncAllActiveCouriers: () => Promise<{ synced: number; failed: number }>;
  cancelCourierForOrder: (orderId: string, alsoCancelOrder?: boolean) => Promise<void>;
  reconcilePayment: (
    paymentId: string,
    status: PaymentRecord['status'],
    courierSettlementRef?: string,
    transactionId?: string
  ) => void;
  addExpense: (exp: Omit<ExpenseRecord, 'id' | 'createdAt' | 'createdBy'>) => void;
  updateExpense: (expenseId: string, patch: Partial<Pick<ExpenseRecord, 'category' | 'title' | 'amount' | 'date' | 'finalized' | 'notes'>>) => void;
  deleteExpense: (expenseId: string) => void;
  toggleExpenseFinalized: (expenseId: string) => void;
  addSupplier: (sup: Omit<Supplier, 'id' | 'createdAt' | 'updatedAt'>) => void;
  updateSupplier: (supplierId: string, patch: Partial<Pick<Supplier, 'name' | 'companyName' | 'phone' | 'address' | 'productsSupplied'>>) => void;
  deleteSupplier: (supplierId: string) => void;
  createPurchaseOrder: (po: {
    supplierId: string;
    productId: string;
    quantity: number;
    unitCost: number;
    paidAmount: number;
    batchNumber: string;
  }) => { ok: boolean; error?: string };
  recordSupplierPayment: (supplierId: string, amount: number) => { ok: boolean; error?: string };
  addCoupon: (coupon: Omit<Coupon, 'id' | 'usageCount' | 'createdAt'>) => void;
  toggleCouponActive: (couponId: string) => void;
  updateStoreSettings: (
    patch: Partial<StoreSettings>,
    customSuccessMessage?: string,
    options?: { onError?: (message: string) => void }
  ) => Promise<boolean>;
  toggleReviewApproval: (reviewId: string) => void;
  updateReturnRequestStatus: (requestId: string, status: ReturnRequest['status']) => void;
  addAdminStaff: (staff: { email: string; displayName: string; role: AdminRole }) => void;
  updateAdminStaffRole: (staffId: string, role: AdminRole, active: boolean) => void;
  resetDemoData: () => void;

  // Homepage Advertising & Campaigns
  homepageCampaigns: HomepageCampaign[];
  advertisingSettings: HomepageAdvertisingSettings;
  homepagePromoSlots: Record<HomepagePromoSlotId, HomepagePromoSlotConfig>;
  saveHomepageCampaign: (campaign: HomepageCampaign) => Promise<void>;
  deleteHomepageCampaign: (campaignId: string) => Promise<void>;
  reorderHomepageCampaigns: (orderedCampaigns: HomepageCampaign[]) => Promise<void>;
  updateAdvertisingSettings: (settings: HomepageAdvertisingSettings) => Promise<void>;
  saveHomepagePromoSlot: (
    slot: HomepagePromoSlotConfig,
    mode: 'draft' | 'publish' | 'disable',
    options?: { onError?: (message: string) => void }
  ) => Promise<{ ok: boolean; saved?: HomepagePromoSlotConfig; error?: string }>;

  // Categories, Landing Page Builder, Newsletter, Notifications, Login History & Backup
  saveCategory: (category: Partial<CategoryRecord> & { name: string }) => Promise<{ ok: boolean; category?: CategoryRecord; error?: string }>;
  deleteCategory: (categoryId: string) => Promise<void>;
  saveLandingPageDraft: (draft: LandingPageData) => Promise<boolean>;
  publishLandingPage: (draft?: LandingPageData) => Promise<boolean>;
  unpublishLandingPage: () => Promise<boolean>;
  refreshNewsletterSubscribers: () => Promise<void>;
  deleteNewsletterSubscriber: (subscriberId: string) => Promise<void>;
  updateNotificationPreferences: (patch: Partial<NotificationPreferences>) => Promise<boolean>;
  markNotificationsRead: (ids?: string[]) => Promise<void>;
  triggerAdminNotificationEvent: (params: {
    eventType: NotificationEventKey;
    title: string;
    message: string;
    targetModule: string;
    targetSubmenu?: string;
    entityId?: string;
    sendTelegram?: boolean;
  }) => Promise<void>;
  recordAdminLogin: (status?: 'success' | 'denied') => Promise<void>;
  exportFullBackupJson: () => string;
  restoreFullBackupJson: (jsonText: string) => Promise<{ ok: boolean; error?: string }>;
  // Admin Account Security, 2FA & Active Session Enforcement
  adminSessionId: string | null;
  twoFactorGateRequired: boolean;
  twoFactorChecking: boolean;
  completeTwoFactorVerification: (sessionId?: string) => void;
  ensureUidAdminRecord: () => Promise<{ ok: boolean; error?: string }>;
  syncOwnAdminProfile: (patch: {
    email?: string;
    displayName?: string;
    twoFactorEnabled?: boolean;
  }) => Promise<boolean>;
  refreshAdminAuthUser: () => Promise<void>;
  getAdminAuthHeaders: () => Promise<Record<string, string>>;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initial = useMemo(() => loadDemoState(), []);

  const [route, setRoute] = useState<string>(() => window.location.pathname || '/');
  const [language, setLanguageState] = useState<Language>(() => loadStoredLanguage());
  const setLanguage = useCallback((nextLang: Language) => {
    setLanguageState(nextLang);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLang);
    } catch {
      // Ignore storage errors
    }
  }, []);
  const [cartOpen, setCartOpen] = useState(false);
  const [quickViewProductId, setQuickViewProductId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [cloudConnected, setCloudConnected] = useState(false);
  const [liveAdminRole, setLiveAdminRole] = useState<AdminRole | null>(null);
  const [demoAdminRole, setDemoAdminRole] = useState<AdminRole>('super_admin');
  const [seedingCloud, setSeedingCloud] = useState(false);
  const [syncedCollections, setSyncedCollections] = useState<string[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [products, setProducts] = useState<Product[]>(initial.products);
  const [orders, setOrders] = useState<Order[]>(initial.orders);
  const [customers, setCustomers] = useState<Customer[]>(initial.customers);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>(initial.stockMovements);
  const [verificationCodes, setVerificationCodes] = useState<VerificationCode[]>(initial.verificationCodes);
  const [suppliers, setSuppliers] = useState<Supplier[]>(initial.suppliers);
  const [purchases, setPurchases] = useState<PurchaseOrder[]>(initial.purchases);
  const [payments, setPayments] = useState<PaymentRecord[]>(initial.payments);
  const [paymentTransactions, setPaymentTransactions] = useState<PaymentTransaction[]>(initial.paymentTransactions);
  const [paymentGatewayStatuses, setPaymentGatewayStatuses] = useState<PaymentGatewayRuntimeStatus[]>([]);
  const [manualPaymentSettings, setManualPaymentSettings] = useState<ManualPaymentSettings>(() =>
    createDefaultManualPaymentSettings()
  );
  const [paymentSubmissions, setPaymentSubmissions] = useState<PaymentSubmission[]>([]);
  const [paymentVerifications, setPaymentVerifications] = useState<PaymentVerificationRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>(initial.expenses);
  const [coupons, setCoupons] = useState<Coupon[]>(initial.coupons);
  const [reviews, setReviews] = useState<ProductReview[]>(initial.reviews);
  const [returnRequests, setReturnRequests] = useState<ReturnRequest[]>(initial.returnRequests);
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(initial.storeSettings);
  const storeSettingsRef = useRef<StoreSettings>(storeSettings);
  storeSettingsRef.current = storeSettings;
  const storeSettingsSaveQueueRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const [courierSettings, setCourierSettings] = useState<CourierOperationalSettings>(() => loadCourierSettings());
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>(initial.adminUsers);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(initial.auditLogs);
  const [homepageCampaigns, setHomepageCampaigns] = useState<HomepageCampaign[]>(() => {
    return initial.homepageCampaigns && initial.homepageCampaigns.length > 0
      ? initial.homepageCampaigns
      : INITIAL_HOMEPAGE_CAMPAIGNS;
  });
  const [advertisingSettings, setAdvertisingSettings] = useState<HomepageAdvertisingSettings>(() => {
    return initial.advertisingSettings || INITIAL_ADVERTISING_SETTINGS;
  });
  const [homepagePromoSlots, setHomepagePromoSlots] = useState<
    Record<HomepagePromoSlotId, HomepagePromoSlotConfig>
  >(() => createDefaultPromoSlotsMap());

  const [cart, setCart] = useState<CartItem[]>(() => normalizeCartItems(initial.cart));
  const [wishlist, setWishlist] = useState<string[]>(initial.wishlist);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>(initial.savedAddresses);
  const [newsletterEmails, setNewsletterEmails] = useState<string[]>(initial.newsletterEmails);
  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatusResponse | null>(null);

  const [categories, setCategories] = useState<CategoryRecord[]>(() =>
    DEFAULT_CATEGORY_NAMES.map((name, idx) => ({
      id: `cat-default-${idx + 1}`,
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      imageUrl: '',
      description: `${name} essentials curated by ORLIVA`,
      subcategories: [],
      active: true,
      showOnHomepage: true,
      displayOrder: idx + 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }))
  );
  const [landingPageConfig, setLandingPageConfig] = useState<LandingPageConfig>(() => ({
    id: 'main',
    status: 'draft',
    draft: {
      hero: {
        enabled: true,
        badgeText: '100% AUTHENTIC BANGLADESH BEAUTY',
        heading: 'Clinical Glow Meets Botanical Luxury',
        subheading: 'Verified Korean & European skincare curated for Dhaka humidity.',
        description:
          'Explore dermatologist-tested serums, barrier-repair creams, and authentic haircare with QR verification and Cash on Delivery across Bangladesh.',
        primaryButtonText: 'Shop Authentic Collection',
        primaryButtonLink: '/shop',
        secondaryButtonText: 'Verify Product Authenticity',
        secondaryButtonLink: '/verify-product',
        heroImageUrl: '',
        mobileHeroImageUrl: '',
      },
      banners: [],
      sections: [],
      featuredSection: {
        enabled: true,
        title: 'Signature Bestsellers',
        subtitle: 'Top-rated serums, cleansers, and botanical hair treatments.',
        productIds: [],
      },
      categorySection: {
        enabled: true,
        title: 'Shop by Routine',
        subtitle: 'Targeted solutions across skincare, haircare, and body rituals.',
        categoryIds: [],
      },
      promoSection: {
        enabled: true,
        badge: 'LIMITED SEASONAL CAMPAIGN',
        heading: 'Build Your Complete Barrier Routine',
        description: 'Combine any 2 targeted serums or sunscreens and unlock priority dispatch across 64 districts.',
        imageUrl: '',
        ctaText: 'Claim Offer',
        ctaLink: '/shop',
      },
      ctaSection: {
        enabled: true,
        heading: 'Need Personalized Skincare Advice?',
        description: 'Our beauty specialists help you choose the right active ingredients for your skin type.',
        buttonText: 'Chat on WhatsApp',
        buttonLink: '/contact',
      },
      faqSection: {
        enabled: true,
        title: 'Frequently Asked Questions',
        items: [],
      },
      seo: {
        title: 'ORLIVA Beauty | Authentic Luxury Skincare Landing Page',
        description: 'Shop authentic Korean, Japanese & European skincare with fast delivery in Bangladesh.',
        keywords: 'ORLIVA, skincare bangladesh, authentic serum',
      },
      settings: {
        enableFloatingCta: true,
        showUrgencyBanner: true,
        urgencyText: 'Same-Day Express Delivery Inside Dhaka before 2 PM',
        customSlug: 'landing',
      },
    },
    published: null,
    updatedAt: new Date().toISOString(),
    updatedBy: 'system',
  }));
  const [newsletterSubscribers, setNewsletterSubscribers] = useState<NewsletterSubscriber[]>([]);
  const [notificationPreferences, setNotificationPreferences] = useState<NotificationPreferences>(() => ({
    soundEnabled: true,
    soundVolume: 0.75,
    telegramEnabled: true,
    events: {
      new_order: true,
      new_customer: true,
      payment_received: true,
      payment_verification: true,
      low_stock: true,
      cancelled_order: true,
      delivered_order: true,
    },
    updatedAt: new Date().toISOString(),
  }));
  const [notificationFeed, setNotificationFeed] = useState<AdminNotificationItem[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryRecord[]>([]);
  const unreadNotificationCount = useMemo(
    () => notificationFeed.filter((n) => !n.read).length,
    [notificationFeed]
  );
  const recordedLoginSessionRef = useRef<string | null>(null);

  const cartRef = useRef<CartItem[]>(cart);
  cartRef.current = cart;
  const lastAddActionRef = useRef<{ productId: string; timestamp: number } | null>(null);
  const syncedAccountUidRef = useRef<string | null>(null);

  const [runtimeMode, setRuntimeMode] = useState<RuntimeDataProvider>('firebase');
  const runtimeModeRef = useRef<RuntimeDataProvider>('firebase');
  runtimeModeRef.current = runtimeMode;
  const [mysqlUser, setMysqlUser] = useState<MysqlSessionUser | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(false);
  const [aiFeaturesEnabled, setAiFeaturesEnabled] = useState<boolean>(true);

  const [adminSessionId, setAdminSessionId] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem('orliva_admin_session_id');
    } catch {
      return null;
    }
  });
  const [twoFactorGateRequired, setTwoFactorGateRequired] = useState(false);
  const [twoFactorChecking, setTwoFactorChecking] = useState(false);
  const registeredSessionUidRef = useRef<string | null>(null);

  const placingOrderRef = useRef(false);
  const verifyingSubmissionIdsRef = useRef<Set<string>>(new Set());
  const isDemoMode = !firebaseUser && runtimeMode !== 'mysql' && !IS_PROD_BUILD;
  const activeAdminRole: AdminRole | null = firebaseUser
    ? firebaseUser.emailVerified
      ? liveAdminRole
      : null
    : runtimeMode === 'mysql' || IS_PROD_BUILD
      ? null
      : demoAdminRole;

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (firebaseUser && runtimeModeRef.current !== 'mysql') {
      try {
        const token = await firebaseUser.getIdToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      } catch {
        // Non-blocking fallback
      }
    }
    const csrf = readCsrfCookie();
    if (csrf) {
      headers['X-CSRF-Token'] = csrf;
    }
    const sid =
      adminSessionId ||
      (() => {
        try {
          return sessionStorage.getItem('orliva_admin_session_id');
        } catch {
          return null;
        }
      })();
    if (sid) {
      headers['x-orliva-session-id'] = sid;
    }
    return headers;
  }, [firebaseUser, adminSessionId]);

  const quotaExhaustedRef = useRef(isFirestoreWriteQuotaExhausted());
  const [firestoreQuotaPaused, setFirestoreQuotaPaused] = useState<boolean>(() =>
    isFirestoreWriteQuotaExhausted()
  );

  useEffect(() => {
    return subscribeFirestoreQuotaStatus((state) => {
      quotaExhaustedRef.current = state.writePaused;
      setFirestoreQuotaPaused(state.writePaused);
    });
  }, []);

  const pushToast = useCallback((text: string, tone: 'success' | 'error' | 'info' = 'success') => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const retryFirestoreCloudWrites = useCallback(() => {
    resetFirestoreWriteQuotaFlag();
    quotaExhaustedRef.current = false;
    setFirestoreQuotaPaused(false);
    pushToast('Cloud write pause cleared. You can retry saving now.', 'info');
  }, [pushToast]);

  const runBackgroundFirestoreWrite = useCallback(
    (label: string, writeFn: () => Promise<unknown>) => {
      if (quotaExhaustedRef.current || isFirestoreWriteQuotaExhausted()) {
        return;
      }
      void runWithTransientFirestoreRetry(label, writeFn, { maxRetries: 2, baseDelayMs: 600 }).catch(
        (err) => {
          if (isFirestoreQuotaExceededError(err)) {
            quotaExhaustedRef.current = true;
            markFirestoreWriteQuotaExhausted(err);
            pushToast(
              getFirestoreFriendlyErrorMessage(err, 'Daily Firestore free-tier write quota exceeded.'),
              'error'
            );
            return;
          }
          console.error(`Firestore ${label} error:`, err);
          if (isPermanentFirestoreError(err)) {
            pushToast(
              getFirestoreFriendlyErrorMessage(err, `Failed to complete ${label}.`),
              'error'
            );
          }
        }
      );
    },
    [pushToast]
  );

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(nextPath);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(window.location.pathname || '/');
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Always persist customer cart, wishlist & saved addresses across refreshes (both guest & signed-in, dev & prod)
  useEffect(() => {
    try {
      const normalized = normalizeCartItems(cart);
      const bagPayload = JSON.stringify({ cart: normalized, wishlist, savedAddresses });
      localStorage.setItem(CUSTOMER_BAG_STORAGE_KEY, bagPayload);
      if (firebaseUser?.uid) {
        localStorage.setItem(getAccountBagStorageKey(firebaseUser.uid), bagPayload);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [cart, wishlist, savedAddresses, firebaseUser?.uid]);

  // Synchronize account-saved cart when customer signs in (merges without losing existing items or creating duplicates)
  useEffect(() => {
    const uid = firebaseUser?.uid || null;
    if (!uid) {
      syncedAccountUidRef.current = null;
      return;
    }
    if (syncedAccountUidRef.current === uid) return;
    syncedAccountUidRef.current = uid;

    const accountBag = loadStoredBag(getAccountBagStorageKey(uid));
    if (accountBag.cart && accountBag.cart.length > 0) {
      setCart((prev) => {
        const merged = new Map<string, number>();
        for (const item of accountBag.cart || []) {
          merged.set(item.productId, item.quantity);
        }
        for (const item of prev) {
          const existing = merged.get(item.productId) || 0;
          merged.set(item.productId, Math.max(existing, item.quantity));
        }
        return Array.from(merged.entries()).map(([productId, quantity]) => ({ productId, quantity }));
      });
    }
    if (accountBag.wishlist && accountBag.wishlist.length > 0) {
      setWishlist((prev) => Array.from(new Set([...prev, ...accountBag.wishlist!])));
    }
  }, [firebaseUser?.uid]);

  // Keep cart synchronized across multiple browser tabs
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== CUSTOMER_BAG_STORAGE_KEY || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue) as { cart?: CartItem[] };
        if (Array.isArray(parsed.cart)) {
          setCart(normalizeCartItems(parsed.cart));
        }
      } catch {
        // Ignore malformed storage payload
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Persist local preview state ONLY when not signed into live Firestore (never cache live Firestore PII in localStorage)
  useEffect(() => {
    try {
      if (IS_PROD_BUILD) return;
      if (firebaseUser) return;
      const payload: PersistedDemoState = {
        products,
        orders,
        customers,
        stockMovements,
        verificationCodes,
        suppliers,
        purchases,
        payments,
        paymentTransactions,
        expenses,
        coupons,
        reviews,
        returnRequests,
        storeSettings,
        adminUsers,
        auditLogs,
        cart,
        wishlist,
        savedAddresses,
        newsletterEmails,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    firebaseUser,
    products,
    orders,
    customers,
    stockMovements,
    verificationCodes,
    suppliers,
    purchases,
    payments,
    paymentTransactions,
    expenses,
    coupons,
    reviews,
    returnRequests,
    storeSettings,
    adminUsers,
    auditLogs,
    cart,
    wishlist,
    savedAddresses,
    newsletterEmails,
  ]);

  // Fetch server-side integration status (Courier & Payment Gateway credential/config status)
  const refreshIntegrationStatus = useCallback(async () => {
    try {
      const [intResp, gwResp] = await Promise.all([
        fetch('/api/integrations/status'),
        fetch('/api/payments/gateways/status'),
      ]);
      if (intResp.ok) {
        const data = (await intResp.json()) as IntegrationStatusResponse;
        setIntegrationStatus(data);
        if (Array.isArray(data.payments)) {
          setPaymentGatewayStatuses(data.payments);
        }
      }
      if (gwResp.ok) {
        const gwData = (await gwResp.json()) as { gateways?: PaymentGatewayRuntimeStatus[] };
        if (Array.isArray(gwData.gateways)) {
          setPaymentGatewayStatuses(gwData.gateways);
        }
      }
    } catch {
      // Non-blocking fallback
    }
  }, []);

  const refreshPaymentTransactionsFromServer = useCallback(async () => {
    if (!firebaseUser || !(liveAdminRole || activeAdminRole)) return;
    try {
      const resp = await fetch('/api/payments/transactions', {
        headers: await getAuthHeaders(),
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as { transactions?: PaymentTransaction[] };
      if (!Array.isArray(data.transactions) || data.transactions.length === 0) return;
      setPaymentTransactions((prev) => {
        const byId = new Map<string, PaymentTransaction>(prev.map((tx) => [tx.paymentId, tx]));
        for (const serverTx of data.transactions!) {
          byId.set(serverTx.paymentId, serverTx);
        }
        return Array.from(byId.values()).sort((a, b) => (b.initiatedAt || '').localeCompare(a.initiatedAt || ''));
      });
    } catch {
      // Non-blocking
    }
  }, [firebaseUser, liveAdminRole, activeAdminRole, getAuthHeaders]);

  const refreshManualPayments = useCallback(async () => {
    try {
      const canFetchAdminSubmissions = Boolean(firebaseUser && (liveAdminRole || activeAdminRole));
      const [settingsResp, subsResp] = await Promise.all([
        fetch('/api/manual-payments/settings'),
        canFetchAdminSubmissions
          ? fetch('/api/manual-payments/submissions', { headers: await getAuthHeaders() })
          : Promise.resolve(null),
      ]);
      if (settingsResp.ok) {
        const sData = (await settingsResp.json()) as { ok?: boolean; settings?: ManualPaymentSettings };
        if (sData.settings) {
          setManualPaymentSettings((prev) => ({
            ...prev,
            ...sData.settings,
            bkash: {
              ...prev.bkash,
              ...sData.settings!.bkash,
              receivingNumber: sData.settings!.bkash?.receivingNumber || prev.bkash?.receivingNumber || '',
            },
            nagad: {
              ...prev.nagad,
              ...sData.settings!.nagad,
              receivingNumber: sData.settings!.nagad?.receivingNumber || prev.nagad?.receivingNumber || '',
            },
          }));
        }
      }
      if (subsResp && subsResp.ok) {
        const subData = (await subsResp.json()) as {
          ok?: boolean;
          submissions?: PaymentSubmission[];
          verifications?: PaymentVerificationRecord[];
        };
        if (Array.isArray(subData.submissions)) {
          setPaymentSubmissions(subData.submissions);
          // Reconcile local orders against authoritative server submission statuses while preserving advance COD partial payment status
          const byOrderId = new Map<string, PaymentSubmission>();
          for (const sub of subData.submissions) {
            if (!byOrderId.has(sub.orderId)) byOrderId.set(sub.orderId, sub);
          }
          if (byOrderId.size > 0) {
            setOrders((prev) =>
              prev.map((ord) => {
                const authSub = byOrderId.get(ord.id);
                if (!authSub) return ord;
                const isAdvanceSub =
                  authSub.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
                  ord.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
                  Boolean(ord.advancePaymentRequired);
                const nextPaymentStatus: PaymentStatus =
                  authSub.paymentStatus === 'paid' && isAdvanceSub
                    ? ord.paymentStatus === 'paid' && ord.status === 'delivered'
                      ? 'paid'
                      : 'partially_paid'
                    : authSub.paymentStatus;
                const nextStatus: OrderStatus =
                  authSub.paymentStatus === 'pending_verification'
                    ? 'awaiting_payment_verification'
                    : authSub.paymentStatus === 'rejected'
                      ? 'payment_failed'
                      : ord.status === 'awaiting_payment_verification' || ord.status === 'awaiting_payment'
                        ? 'confirmed'
                        : ord.status;
                const nextAdvanceStatus: AdvancePaymentStatus | undefined = isAdvanceSub
                  ? authSub.paymentStatus === 'paid'
                    ? 'paid'
                    : authSub.paymentStatus === 'rejected'
                      ? 'rejected'
                      : 'pending_verification'
                  : ord.advancePaymentStatus;
                const nextAdvancePaid = isAdvanceSub
                  ? authSub.paymentStatus === 'paid'
                    ? authSub.submittedAmount
                    : 0
                  : ord.advancePaidAmount;
                const nextRemainingCod = isAdvanceSub
                  ? nextPaymentStatus === 'paid'
                    ? 0
                    : authSub.paymentStatus === 'paid'
                      ? Math.max(0, Math.round((ord.totalAmount - authSub.submittedAmount) * 100) / 100)
                      : ord.totalAmount
                  : ord.remainingCODAmount;

                if (
                  ord.paymentStatus === nextPaymentStatus &&
                  ord.status === nextStatus &&
                  ord.advancePaymentStatus === nextAdvanceStatus &&
                  ord.remainingCODAmount === nextRemainingCod
                ) {
                  return ord;
                }
                return {
                  ...ord,
                  paymentStatus: nextPaymentStatus,
                  status: nextStatus,
                  advancePaymentStatus: nextAdvanceStatus,
                  advancePaidAmount: nextAdvancePaid,
                  remainingCODAmount: nextRemainingCod,
                  verifiedTransactionId: authSub.paymentStatus === 'paid' ? authSub.transactionId : ord.verifiedTransactionId,
                  paidAt:
                    authSub.paymentStatus === 'paid' && !isAdvanceSub
                      ? authSub.verifiedAt || ord.paidAt
                      : ord.paidAt,
                  stockFinalized: authSub.inventoryFinalized,
                };
              })
            );
          }
        }
        if (Array.isArray(subData.verifications)) {
          setPaymentVerifications(subData.verifications);
        }
      }
    } catch {
      // Non-blocking fallback
    }
  }, [firebaseUser, liveAdminRole, activeAdminRole, getAuthHeaders]);

  useEffect(() => {
    refreshIntegrationStatus();
    refreshManualPayments();
    // Hydrate public categories and published landing page from server APIs
    fetch('/api/categories')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { ok?: boolean; categories?: CategoryRecord[] } | null) => {
        if (d?.ok && Array.isArray(d.categories) && d.categories.length > 0) {
          setCategories(d.categories);
        }
      })
      .catch(() => {});
    fetch('/api/landing-page?scope=public')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { ok?: boolean; config?: Partial<LandingPageConfig> } | null) => {
        if (d?.ok && d.config) {
          setLandingPageConfig((prev) => ({
            ...prev,
            status: (d.config!.status as 'draft' | 'published') || prev.status,
            published: d.config!.published ?? prev.published,
            publishedAt: d.config!.publishedAt ?? prev.publishedAt,
          }));
        }
      })
      .catch(() => {});
  }, [refreshIntegrationStatus, refreshManualPayments]);

  const legacySecretSanitizedUidRef = useRef<string | null>(null);
  const productCostingMapRef = useRef<Record<string, { purchasePrice: number; supplierName?: string }>>({});

  const reloadMysqlSession = useCallback(async (): Promise<MysqlSessionUser | null> => {
    const sess = await fetchMysqlCurrentSession();
    if (sess.authenticated && sess.user) {
      setMysqlUser(sess.user);
      setFirebaseUser(mapMysqlUserToCompatUser(sess.user));
      setLiveAdminRole((sess.user.adminRole as AdminRole) || null);
      setTwoFactorGateRequired(
        Boolean(sess.user.adminRole && sess.user.twoFactorEnabled && !sess.user.twoFactorVerified)
      );
      if (sess.user.sessionId) {
        setAdminSessionId(sess.user.sessionId);
        try {
          sessionStorage.setItem('orliva_admin_session_id', sess.user.sessionId);
        } catch {
          // Ignore storage error
        }
      }
      setCloudConnected(true);
      setAuthReady(true);
      return sess.user;
    }
    setMysqlUser(null);
    setFirebaseUser(null);
    setLiveAdminRole(null);
    setTwoFactorGateRequired(false);
    setAuthReady(true);
    return null;
  }, []);

  const reloadRuntimeConfig = useCallback(async (): Promise<{
    geminiConfigured: boolean;
    aiFeaturesEnabled: boolean;
  }> => {
    const cfg = await fetchRuntimeConfig();
    setGeminiConfigured(cfg.geminiConfigured);
    setAiFeaturesEnabled(cfg.aiFeaturesEnabled);
    return {
      geminiConfigured: cfg.geminiConfigured,
      aiFeaturesEnabled: cfg.aiFeaturesEnabled,
    };
  }, []);

  const toggleAiFeatures = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      try {
        const resp = await independentFetch('/api/admin/mysql/ai-toggle', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({ enabled }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          aiFeaturesEnabled?: boolean;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          pushToast(data.error || 'Could not update AI feature setting.', 'error');
          return false;
        }
        setAiFeaturesEnabled(Boolean(data.aiFeaturesEnabled));
        await reloadRuntimeConfig();
        pushToast(`Gemini AI features ${data.aiFeaturesEnabled ? 'enabled' : 'disabled'}.`, 'info');
        return true;
      } catch {
        pushToast('Unable to reach server to update AI feature setting.', 'error');
        return false;
      }
    },
    [getAuthHeaders, pushToast, reloadRuntimeConfig]
  );

  // Startup runtime mode resolution + Auth listener (MySQL session or Firebase UID-first Auth)
  useEffect(() => {
    let active = true;
    let unsubscribeFirebase: (() => void) | null = null;

    const initRuntimeAndAuth = async () => {
      const cfg = await fetchRuntimeConfig();
      if (!active) return;

      setRuntimeMode(cfg.dataProvider);
      runtimeModeRef.current = cfg.dataProvider;
      setGeminiConfigured(cfg.geminiConfigured);
      setAiFeaturesEnabled(cfg.aiFeaturesEnabled);

      if (cfg.dataProvider === 'mysql') {
        await reloadMysqlSession();
        return;
      }

      testFirestoreConnection().then((ok) => {
        if (active) setCloudConnected(ok);
      });

      unsubscribeFirebase = onAuthStateChanged(auth, async (user) => {
        setFirebaseUser(user);
        if (user && user.emailVerified) {
          try {
            // Always check UID-keyed /admins/{uid} FIRST so email changes preserve exact role & permissions
            const adminSnap = await getDoc(doc(db, 'admins', user.uid));
            if (adminSnap.exists()) {
              const data = adminSnap.data() as { role?: AdminRole; active?: boolean; email?: string };
              if (data.active === true && data.role) {
                setLiveAdminRole(data.role);
                if (
                  user.email &&
                  typeof data.email === 'string' &&
                  data.email.trim().toLowerCase() !== user.email.trim().toLowerCase()
                ) {
                  void fsSyncOwnAdminProfile({ uid: user.uid, email: user.email });
                }
              } else {
                // Explicitly deactivated admin cannot bypass via email or stale custom claims
                setLiveAdminRole(null);
              }
            } else {
              // Check trusted server-minted custom claims first; only allow UID-pinned initial bootstrap
              const tokenRes = await user.getIdTokenResult().catch(() => null);
              const claimRole =
                typeof tokenRes?.claims?.role === 'string' &&
                ['super_admin', 'order_manager', 'inventory_manager', 'accountant', 'customer_support'].includes(
                  tokenRes.claims.role
                )
                  ? (tokenRes.claims.role as AdminRole)
                  : tokenRes?.claims?.admin === true
                    ? 'super_admin'
                    : null;

              if (claimRole) {
                setLiveAdminRole(claimRole);
              } else if (user.uid === 'v1mlTpTd6wWZdKgYtHUOjq85mFq1') {
                setLiveAdminRole('super_admin');
                void fsEnsureBootstrapSuperAdmin({
                  uid: user.uid,
                  email: user.email,
                  displayName: user.displayName,
                  emailVerified: user.emailVerified,
                });
              } else {
                setLiveAdminRole(null);
              }
            }
          } catch (err) {
            if (isPermanentFirestoreError(err)) {
              setLiveAdminRole(null);
            } else {
              const tokenRes = await user.getIdTokenResult().catch(() => null);
              const claimRole =
                typeof tokenRes?.claims?.role === 'string' &&
                ['super_admin', 'order_manager', 'inventory_manager', 'accountant', 'customer_support'].includes(
                  tokenRes.claims.role
                )
                  ? (tokenRes.claims.role as AdminRole)
                  : tokenRes?.claims?.admin === true
                    ? 'super_admin'
                    : null;
              setLiveAdminRole(claimRole);
            }
          }
        } else {
          setLiveAdminRole(null);
          setTwoFactorGateRequired(false);
          registeredSessionUidRef.current = null;
          legacySecretSanitizedUidRef.current = null;
          productCostingMapRef.current = {};
        }
        setAuthReady(true);
      });
    };

    void initRuntimeAndAuth();

    return () => {
      active = false;
      if (unsubscribeFirebase) unsubscribeFirebase();
    };
  }, [reloadMysqlSession]);

  const isVerifiedStaff = Boolean(
    firebaseUser && firebaseUser.emailVerified && Boolean(liveAdminRole)
  );

  // Authoritative stock breakdown (Physical = products.currentStock, Reserved = active un-deducted orders, Available = Physical - Reserved)
  const stockBreakdownMap = useMemo(
    () => buildStockBreakdownMap(products, orders, stockMovements),
    [products, orders, stockMovements]
  );

  const getProductStock = useCallback(
    (productId: string): ProductStockBreakdown => {
      const cached = stockBreakdownMap.get(productId);
      if (cached) return cached;
      const prod = products.find((p) => p.id === productId);
      if (prod) return getProductStockBreakdown(prod, orders, stockMovements);
      return {
        productId,
        sku: '',
        physicalStock: 0,
        reservedStock: 0,
        availableStock: 0,
        legacyPreDeductedReserved: 0,
        latestLedgerStock: null,
        hasLedgerDiscrepancy: false,
      };
    },
    [stockBreakdownMap, products, orders, stockMovements]
  );

  const applyCommittedStocks = useCallback((committedStocks?: Record<string, number>) => {
    if (!committedStocks || Object.keys(committedStocks).length === 0) return;
    setProducts((prev) =>
      prev.map((p) =>
        Object.prototype.hasOwnProperty.call(committedStocks, p.id)
          ? { ...p, currentStock: Math.max(0, Math.round(committedStocks[p.id])) }
          : p
      )
    );
  }, []);

  // Explicit or startup synchronization for active database provider (MySQL or Firestore)
  const refreshFromFirestore = useCallback(
    async (options?: { forceFresh?: boolean }) => {
      if (!authReady) return;

      if (runtimeModeRef.current === 'mysql') {
        try {
          const bootResp = await independentFetch('/api/storefront/bootstrap');
          const boot = (await bootResp.json().catch(() => null)) as {
            ok?: boolean;
            products?: Product[];
            categories?: CategoryRecord[];
            storeSettings?: Partial<StoreSettings> | null;
            advertisingSettings?: HomepageAdvertisingSettings | null;
            homepagePromoSlots?: Record<HomepagePromoSlotId, HomepagePromoSlotConfig> | null;
            homepageCampaigns?: HomepageCampaign[] | null;
            geminiConfigured?: boolean;
            aiFeaturesEnabled?: boolean;
          } | null;

          if (bootResp.ok && boot?.ok) {
            setCloudConnected(true);
            if (Array.isArray(boot.products)) {
              setProducts(boot.products.map((p) => normalizeProductRecord(p)));
            }
            if (Array.isArray(boot.categories)) {
              setCategories(boot.categories);
            }
            if (boot.storeSettings) {
              setStoreSettings((prev) => {
                const nextSettings: StoreSettings = {
                  ...INITIAL_STORE_SETTINGS,
                  ...prev,
                  ...boot.storeSettings,
                };
                storeSettingsRef.current = nextSettings;
                try {
                  localStorage.setItem('orliva_custom_store_settings', JSON.stringify(nextSettings));
                } catch {}
                return nextSettings;
              });
            }
            if (boot.advertisingSettings) setAdvertisingSettings(boot.advertisingSettings);
            if (boot.homepagePromoSlots) setHomepagePromoSlots(boot.homepagePromoSlots);
            if (Array.isArray(boot.homepageCampaigns)) setHomepageCampaigns(boot.homepageCampaigns);
            if (typeof boot.geminiConfigured === 'boolean') {
              setGeminiConfigured(boot.geminiConfigured);
            }
            if (typeof boot.aiFeaturesEnabled === 'boolean') {
              setAiFeaturesEnabled(boot.aiFeaturesEnabled);
            }
          }

          if (firebaseUser && liveAdminRole) {
            const headers = await getAuthHeaders();
            const wsResp = await independentFetch('/api/admin/mysql/workspace', { headers });
            const wsData = (await wsResp.json().catch(() => null)) as {
              ok?: boolean;
              workspace?: Record<string, any>;
            } | null;
            if (wsResp.ok && wsData?.ok && wsData.workspace) {
              const ws = wsData.workspace;
              if (Array.isArray(ws.products)) setProducts(ws.products.map((p: Product) => normalizeProductRecord(p)));
              if (Array.isArray(ws.categories)) setCategories(ws.categories);
              if (Array.isArray(ws.orders)) setOrders(ws.orders);
              if (Array.isArray(ws.customers)) setCustomers(ws.customers);
              if (Array.isArray(ws.stockMovements)) setStockMovements(ws.stockMovements);
              if (Array.isArray(ws.verificationCodes)) setVerificationCodes(ws.verificationCodes);
              if (Array.isArray(ws.suppliers)) setSuppliers(ws.suppliers);
              if (Array.isArray(ws.purchases)) setPurchases(ws.purchases);
              if (Array.isArray(ws.payments)) setPayments(ws.payments);
              if (Array.isArray(ws.paymentTransactions)) setPaymentTransactions(ws.paymentTransactions);
              if (Array.isArray(ws.paymentSubmissions)) setPaymentSubmissions(ws.paymentSubmissions);
              if (Array.isArray(ws.paymentVerifications)) setPaymentVerifications(ws.paymentVerifications);
              if (Array.isArray(ws.expenses)) setExpenses(ws.expenses);
              if (Array.isArray(ws.coupons)) setCoupons(ws.coupons);
              if (Array.isArray(ws.reviews)) setReviews(ws.reviews);
              if (Array.isArray(ws.returnRequests)) setReturnRequests(ws.returnRequests);
              if (Array.isArray(ws.adminUsers)) setAdminUsers(ws.adminUsers);
              if (Array.isArray(ws.auditLogs)) setAuditLogs(ws.auditLogs);
              if (Array.isArray(ws.loginHistory)) setLoginHistory(ws.loginHistory);
              if (Array.isArray(ws.newsletterSubscribers)) setNewsletterSubscribers(ws.newsletterSubscribers);
              if (ws.landingPageConfig) setLandingPageConfig(ws.landingPageConfig);
              if (ws.storeSettings) {
                const nextSettings: StoreSettings = {
                  ...INITIAL_STORE_SETTINGS,
                  ...storeSettingsRef.current,
                  ...ws.storeSettings,
                };
                storeSettingsRef.current = nextSettings;
                setStoreSettings(nextSettings);
              }
              if (ws.homepagePromoSlots) setHomepagePromoSlots(ws.homepagePromoSlots);
              if (Array.isArray(ws.homepageCampaigns)) setHomepageCampaigns(ws.homepageCampaigns);
              if (ws.advertisingSettings) setAdvertisingSettings(ws.advertisingSettings);
            }
            void refreshPaymentTransactionsFromServer();
            void refreshManualPayments();
          }

          setSyncedCollections(['mysql']);
          setLastSyncedAt(new Date().toISOString());
        } catch (err) {
          console.warn('MySQL storefront/workspace hydration error:', err);
        }
        return;
      }

      // Always load public storefront settings, promo slots, and payment configs for all users (customers, visitors, checkout)
      try {
        const [publicSettings, publicPayments, publicPromoSlots] = await Promise.all([
          fsFetchPublicStorefrontSettings({ forceFresh: options?.forceFresh }),
          fsFetchPublicPaymentConfigs().catch(() => null),
          fsFetchHomepagePromoSlots({ forceFresh: options?.forceFresh }).catch(() => null),
        ]);
        let authoritativeSettings: Partial<StoreSettings> | null = publicSettings?.storeSettings || null;
        if (!authoritativeSettings) {
          const serverSettingsRes = await fetch('/api/store-settings')
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null);
          if (serverSettingsRes?.settings && typeof serverSettingsRes.settings === 'object') {
            authoritativeSettings = serverSettingsRes.settings as Partial<StoreSettings>;
          }
        }
        if (authoritativeSettings) {
          setStoreSettings((prev) => {
            const nextSettings: StoreSettings = {
              ...INITIAL_STORE_SETTINGS,
              ...prev,
              ...authoritativeSettings,
            };
            storeSettingsRef.current = nextSettings;
            try {
              localStorage.setItem('orliva_custom_store_settings', JSON.stringify(nextSettings));
            } catch {}
            return nextSettings;
          });
        }
        if (publicSettings?.advertisingSettings) {
          setAdvertisingSettings(publicSettings.advertisingSettings);
        }
        if (publicPromoSlots) {
          setHomepagePromoSlots(publicPromoSlots);
        }
        if (publicPayments?.manualPaymentSettings && publicPayments.manualPaymentSettings.length > 0) {
          setManualPaymentSettings((prev) => {
            const next = { ...prev };
            for (const item of publicPayments.manualPaymentSettings) {
              if (item.id === 'bkash') next.bkash = item;
              if (item.id === 'nagad') next.nagad = item;
            }
            return next;
          });
        }
      } catch (err) {
        console.warn('Could not fetch public storefront settings:', err);
      }

      const isStaff = Boolean(
        firebaseUser && firebaseUser.emailVerified && Boolean(liveAdminRole)
      );

      if (!isStaff || !firebaseUser) {
        try {
          const snap = await getDocs(query(collection(db, 'products'), limit(100)));
          if (!snap.empty) {
            const remoteProducts = snap.docs.map((d) =>
              normalizeProductRecord({ ...(d.data() as Product), id: String((d.data() as Product).id || d.id) })
            );
            setProducts(remoteProducts);
          }
        } catch {
          // Keep local catalog fallback if Firestore is empty or offline
        }
        setSyncedCollections(['storeSettings', 'payment_settings']);
        return;
      }

      const effectiveRole: AdminRole | null = liveAdminRole || (activeAdminRole as AdminRole);

      if (
        effectiveRole === 'super_admin' &&
        legacySecretSanitizedUidRef.current !== firebaseUser.uid
      ) {
        legacySecretSanitizedUidRef.current = firebaseUser.uid;
        void fsSanitizeLegacyStoreSettingsIfNeeded();
      }

      const loaded = await loadFirestoreWorkspace({
        uid: firebaseUser.uid,
        role: effectiveRole,
        forceFresh: options?.forceFresh,
      });

      // Strict live-mode isolation: NEVER retain demo transactions/customers/expenses when signed into Firestore
      if (loaded.productCostings) {
        productCostingMapRef.current = { ...productCostingMapRef.current, ...loaded.productCostings };
      }
      if (loaded.products) setProducts(loaded.products);
      setOrders(loaded.orders ?? []);
      setCustomers(loaded.customers ?? []);
      setStockMovements(loaded.stockMovements ?? []);
      setVerificationCodes(loaded.verificationCodes ?? []);
      setSuppliers(loaded.suppliers ?? []);
      setPurchases(loaded.purchases ?? []);
      setPayments(loaded.payments ?? []);
      setPaymentTransactions(loaded.paymentTransactions ?? []);
      if (loaded.manualPaymentSettings && loaded.manualPaymentSettings.length > 0) {
        setManualPaymentSettings((prev) => {
          const next = { ...prev };
          for (const item of loaded.manualPaymentSettings!) {
            if (item.id === 'bkash') next.bkash = item;
            if (item.id === 'nagad') next.nagad = item;
          }
          return next;
        });
      }
      if (loaded.paymentSubmissions) setPaymentSubmissions(loaded.paymentSubmissions);
      if (loaded.paymentVerifications) setPaymentVerifications(loaded.paymentVerifications);
      setExpenses(loaded.expenses ?? []);
      setCoupons(loaded.coupons ?? []);
      setReviews(loaded.reviews ?? []);
      if (loaded.storeSettings) {
        setStoreSettings((prev) => {
          const remote = loaded.storeSettings!;
          const nextSettings: StoreSettings = {
            ...INITIAL_STORE_SETTINGS,
            ...prev,
            ...remote,
          };
          storeSettingsRef.current = nextSettings;
          try {
            localStorage.setItem('orliva_custom_store_settings', JSON.stringify(nextSettings));
          } catch {}
          return nextSettings;
        });
      }
      if (loaded.homepageCampaigns && loaded.homepageCampaigns.length > 0) {
        setHomepageCampaigns(loaded.homepageCampaigns);
      }
      if (loaded.advertisingSettings) {
        setAdvertisingSettings(loaded.advertisingSettings);
      }
      if (loaded.homepagePromoSlots) {
        setHomepagePromoSlots(loaded.homepagePromoSlots);
      }
      setAdminUsers(loaded.adminUsers ?? []);
      setAuditLogs(loaded.auditLogs ?? []);
      setSavedAddresses((prev) => prev.filter((a) => a.id !== 'addr-1'));

      // Staff hydration for categories, full landing page config (draft+published), newsletter, login history, notifications, and payment ledgers
      try {
        const authHeaders = await getAuthHeaders();
        const [catResp, lpResp, nlResp, lhResp, notifPrefsResp, notifFeedResp, fsCats, fsLp, fsNews, fsLogin] = await Promise.all([
          fetch('/api/categories').then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/api/landing-page?scope=admin', { headers: authHeaders }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/api/newsletter', { headers: authHeaders }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/api/admin/login-history', { headers: authHeaders }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/api/notifications/preferences', { headers: authHeaders }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/api/notifications/feed', { headers: authHeaders }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fsFetchCategories().catch(() => []),
          fsFetchLandingPageConfig().catch(() => null),
          fsFetchNewsletterSubscribers().catch(() => []),
          fsFetchLoginHistory().catch(() => []),
        ]);
        if (fsCats.length > 0) setCategories(fsCats);
        else if (catResp?.categories?.length) setCategories(catResp.categories);

        if (lpResp?.config) setLandingPageConfig(lpResp.config);
        else if (fsLp) setLandingPageConfig(fsLp);

        if (nlResp?.subscribers?.length) setNewsletterSubscribers(nlResp.subscribers);
        else if (fsNews.length > 0) setNewsletterSubscribers(fsNews);

        if (lhResp?.history?.length) setLoginHistory(lhResp.history);
        else if (fsLogin.length > 0) setLoginHistory(fsLogin);

        if (notifPrefsResp?.preferences) setNotificationPreferences(notifPrefsResp.preferences);
        if (Array.isArray(notifFeedResp?.feed)) setNotificationFeed(notifFeedResp.feed);

        void refreshPaymentTransactionsFromServer();
        void refreshManualPayments();
      } catch {
        // Non-blocking secondary admin slices
      }

      setSyncedCollections(loaded.loadedCollections);
      setLastSyncedAt(new Date().toISOString());
    },
    [authReady, firebaseUser, liveAdminRole, activeAdminRole, getAuthHeaders, refreshPaymentTransactionsFromServer, refreshManualPayments]
  );

  useEffect(() => {
    refreshFromFirestore({ forceFresh: true });
  }, [refreshFromFirestore]);

  // Single deduplicated real-time listener on authoritative Firestore `products` catalog
  useEffect(() => {
    if (runtimeMode === 'mysql' || !authReady || isFirestoreReadQuotaExhausted()) return;
    const unsubscribe = subscribeProductsCatalog(
      (remoteProducts) => {
        if (remoteProducts.length > 0 || firebaseUser?.emailVerified) {
          const merged = remoteProducts.map((p) => {
            const c = productCostingMapRef.current[p.id];
            return c
              ? {
                  ...p,
                  purchasePrice: c.purchasePrice,
                  supplierName: c.supplierName ?? p.supplierName,
                }
              : p;
          });
          setProducts(merged);
          setLastSyncedAt(new Date().toISOString());
        }
      },
      undefined,
      100
    );
    return () => unsubscribe();
  }, [runtimeMode, authReady, firebaseUser?.emailVerified]);

  // Bounded real-time listeners for orders & stockMovements while verified staff is in Admin Panel
  const isAdminRoute = route.startsWith('/admin');
  useEffect(() => {
    if (runtimeMode === 'mysql' || !authReady || !isVerifiedStaff || !isAdminRoute || isFirestoreReadQuotaExhausted()) return;
    const unsubOrders = subscribeRecentOrders(
      { isStaff: true, maxDocs: 50 },
      (remoteOrders) => {
        setOrders(remoteOrders);
        setLastSyncedAt(new Date().toISOString());
      }
    );
    const unsubMovements = subscribeStockMovements(
      (remoteMovements) => {
        setStockMovements(remoteMovements);
      },
      undefined,
      100
    );
    return () => {
      unsubOrders();
      unsubMovements();
    };
  }, [runtimeMode, authReady, isVerifiedStaff, isAdminRoute]);

  const appendAudit = useCallback(
    (action: string, targetCollection: string, targetId: string, details?: string) => {
      const nowIso = new Date().toISOString();
      const roleLabel: AdminRole = activeAdminRole || 'customer_support';
      const cleanDetails = details && details.trim().length > 0 ? details.trim().slice(0, 400) : undefined;
      const entry: AuditLog = {
        id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        actorUid: firebaseUser?.uid || 'demo-admin',
        actorEmail: (firebaseUser?.email || `${roleLabel}@orliva.demo`).slice(0, 160),
        actorRole: roleLabel,
        action: action.slice(0, 120),
        targetCollection: targetCollection.slice(0, 64),
        targetId: targetId.slice(0, 128),
        ...(cleanDetails ? { details: cleanDetails } : {}),
        createdAt: nowIso,
      };
      setAuditLogs((prev) => [entry, ...prev].slice(0, 100));

      if (
        runtimeModeRef.current !== 'mysql' &&
        !quotaExhaustedRef.current &&
        !isFirestoreWriteQuotaExhausted() &&
        firebaseUser?.emailVerified &&
        Boolean(liveAdminRole)
      ) {
        try {
          const payload: Record<string, unknown> = {
            id: entry.id,
            actorUid: entry.actorUid,
            actorEmail: entry.actorEmail,
            actorRole: entry.actorRole,
            action: entry.action,
            targetCollection: entry.targetCollection,
            targetId: entry.targetId,
            createdAt: serverTimestamp(),
          };
          if (cleanDetails) {
            payload.details = cleanDetails;
          }
          void setDoc(doc(db, 'auditLogs', entry.id), payload).catch((err) => {
            if (isFirestoreQuotaExceededError(err)) {
              quotaExhaustedRef.current = true;
              markFirestoreWriteQuotaExhausted(err);
            }
          });
        } catch {
          // Guard synchronous Firestore payload errors
        }
      }
    },
    [firebaseUser, activeAdminRole, liveAdminRole]
  );

  const loginWithGoogle = useCallback(async () => {
    try {
      await signInWithGoogle();
      pushToast('Signed in with Google successfully.');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Google sign-in was cancelled.', 'error');
    }
  }, [pushToast]);

  const logout = useCallback(async () => {
    try {
      sessionStorage.removeItem('orliva_admin_session_id');
    } catch {
      // Ignore storage error
    }
    setAdminSessionId(null);
    setTwoFactorGateRequired(false);
    registeredSessionUidRef.current = null;
    if (runtimeModeRef.current === 'mysql') {
      await independentFetch('/api/auth/logout', { method: 'POST' }).catch(() => null);
      setInMemoryCsrfToken('');
      setMysqlUser(null);
      setFirebaseUser(null);
      setLiveAdminRole(null);
    } else {
      await signOutUser();
    }
    const fallback = loadDemoState();
    setOrders(fallback.orders);
    setCustomers(fallback.customers);
    setStockMovements(fallback.stockMovements);
    setVerificationCodes(fallback.verificationCodes);
    setSuppliers(fallback.suppliers);
    setPurchases(fallback.purchases);
    setPayments(fallback.payments);
    setPaymentTransactions(fallback.paymentTransactions);
    setExpenses(fallback.expenses);
    setCoupons(fallback.coupons);
    setReviews(fallback.reviews);
    setReturnRequests(fallback.returnRequests);
    setAdminUsers(fallback.adminUsers);
    setAuditLogs(fallback.auditLogs);
    setSavedAddresses(fallback.savedAddresses);
    pushToast(
      runtimeModeRef.current === 'mysql' || IS_PROD_BUILD
        ? 'Signed out securely.'
        : 'Signed out. Switched to local Demo Preview.',
      'info'
    );
  }, [pushToast]);

  // Register active admin session on backend & enforce 2FA + remote session revocation
  useEffect(() => {
    if (!authReady || !firebaseUser || !firebaseUser.emailVerified || !liveAdminRole) {
      return;
    }
    const sessionKey = `${firebaseUser.uid}:${liveAdminRole}`;
    if (registeredSessionUidRef.current === sessionKey) {
      return;
    }
    registeredSessionUidRef.current = sessionKey;
    let cancelled = false;

    const register = async () => {
      setTwoFactorChecking(true);
      try {
        const headers = await getAuthHeaders();
        const existingSid =
          adminSessionId ||
          (() => {
            try {
              return sessionStorage.getItem('orliva_admin_session_id');
            } catch {
              return null;
            }
          })();
        const providers = getLinkedProviders(firebaseUser);
        const resp = await fetch('/api/admin/security/session/register', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            sessionId: existingSid || undefined,
            provider: providers[0]?.providerId || 'firebase',
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          session?: { sessionId?: string };
          twoFactorRequired?: boolean;
        };
        if (!cancelled && resp.ok && data.ok && data.session?.sessionId) {
          try {
            sessionStorage.setItem('orliva_admin_session_id', data.session.sessionId);
          } catch {
            // Ignore storage error
          }
          setAdminSessionId(data.session.sessionId);
          setTwoFactorGateRequired(Boolean(data.twoFactorRequired));
        }
      } catch {
        // Non-blocking fallback
      } finally {
        if (!cancelled) setTwoFactorChecking(false);
      }
    };

    void register();
    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, liveAdminRole, adminSessionId, getAuthHeaders]);

  // Live session revocation heartbeat (enforces "Sign Out All Other Sessions" & password-change revocation)
  useEffect(() => {
    if (!authReady || !firebaseUser || !firebaseUser.emailVerified || !liveAdminRole || !adminSessionId) {
      return;
    }
    let stopped = false;

    const checkSession = async () => {
      if (stopped) return;
      try {
        const headers = await getAuthHeaders();
        const resp = await fetch('/api/admin/security/session/heartbeat', {
          method: 'POST',
          headers,
          body: JSON.stringify({ sessionId: adminSessionId }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          revoked?: boolean;
          revokedReason?: string;
          twoFactorRequired?: boolean;
        };
        if (!stopped && resp.ok && data.ok) {
          if (data.revoked) {
            try {
              sessionStorage.removeItem('orliva_admin_session_id');
            } catch {
              // Ignore
            }
            setAdminSessionId(null);
            setTwoFactorGateRequired(false);
            registeredSessionUidRef.current = null;
            if (runtimeModeRef.current === 'mysql') {
              setInMemoryCsrfToken('');
              setMysqlUser(null);
              setFirebaseUser(null);
              setLiveAdminRole(null);
            } else {
              await signOutUser();
            }
            pushToast(
              data.revokedReason || 'Your admin session was signed out from Account & Security.',
              'error'
            );
            return;
          }
          if (typeof data.twoFactorRequired === 'boolean') {
            setTwoFactorGateRequired(data.twoFactorRequired);
          }
        }
      } catch {
        // Non-blocking
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkSession();
      }
    }, 60_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkSession();
      }
    };
    window.addEventListener('focus', handleVisibility);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      stopped = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleVisibility);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [authReady, firebaseUser, liveAdminRole, adminSessionId, getAuthHeaders, pushToast]);

  const completeTwoFactorVerification = useCallback((verifiedSessionId?: string) => {
    if (verifiedSessionId) {
      try {
        sessionStorage.setItem('orliva_admin_session_id', verifiedSessionId);
      } catch {
        // Ignore
      }
      setAdminSessionId(verifiedSessionId);
    }
    setTwoFactorGateRequired(false);
  }, []);

  const ensureUidAdminRecord = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (!firebaseUser || !firebaseUser.emailVerified) {
      return { ok: false, error: 'Sign in with a verified admin account first.' };
    }
    const res = await fsEnsureBootstrapSuperAdmin(
      {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: firebaseUser.displayName,
        emailVerified: firebaseUser.emailVerified,
      },
      { force: true }
    );
    if (res.ok) {
      setLiveAdminRole('super_admin');
    }
    return { ok: res.ok, error: res.error };
  }, [firebaseUser]);

  const syncOwnAdminProfile = useCallback(
    async (patch: { email?: string; displayName?: string; twoFactorEnabled?: boolean }): Promise<boolean> => {
      if (!firebaseUser) return false;
      const ok = await fsSyncOwnAdminProfile({
        uid: firebaseUser.uid,
        ...patch,
      });
      if (ok) {
        setAdminUsers((prev) =>
          prev.map((u) =>
            u.id === firebaseUser.uid
              ? {
                  ...u,
                  ...(patch.email ? { email: patch.email.trim().toLowerCase() } : {}),
                  ...(patch.displayName ? { displayName: patch.displayName.trim() } : {}),
                  ...(typeof patch.twoFactorEnabled === 'boolean'
                    ? { twoFactorEnabled: patch.twoFactorEnabled }
                    : {}),
                  updatedAt: new Date().toISOString(),
                }
              : u
          )
        );
      }
      return ok;
    },
    [firebaseUser]
  );

  const refreshAdminAuthUser = useCallback(async () => {
    const refreshed = await reloadCurrentUser();
    if (refreshed) {
      // Force React re-render with updated email / displayName / providerData
      setFirebaseUser(Object.assign(Object.create(Object.getPrototypeOf(refreshed)), refreshed));
      if (refreshed.email && refreshed.emailVerified) {
        void fsSyncOwnAdminProfile({
          uid: refreshed.uid,
          email: refreshed.email,
          displayName: refreshed.displayName || undefined,
        });
      }
    }
  }, []);

  // Explicit user-triggered seed to Firestore (bounded <= 10 docs per collection, strictly on click)
  const seedFirestoreCatalog = useCallback(async () => {
    if (!firebaseUser || !firebaseUser.emailVerified || activeAdminRole !== 'super_admin') {
      pushToast('Sign in as Super Admin to sync workspace to Firestore.', 'error');
      return;
    }
    if (quotaExhaustedRef.current || isFirestoreWriteQuotaExhausted()) {
      pushToast(
        getFirestoreFriendlyErrorMessage(
          new Error('resource-exhausted'),
          'Daily Firestore free-tier write quota exceeded.'
        ),
        'error'
      );
      return;
    }
    setSeedingCloud(true);
    try {
      // Production safety guard: NEVER overwrite existing live business records or orders
      const [existingOrdersSnap, existingProductsSnap] = await Promise.all([
        getDocs(query(collection(db, 'orders'), limit(1))),
        getDocs(query(collection(db, 'products'), limit(1))),
      ]);
      if (!existingOrdersSnap.empty || !existingProductsSnap.empty) {
        pushToast(
          'Live Firestore business data already exists. Sample data sync was blocked to protect your production records.',
          'info'
        );
        return;
      }

      const batch = writeBatch(db);
      const subsetProducts = products.slice(0, 10);
      for (const prod of subsetProducts) {
        batch.set(doc(db, 'products', prod.id), {
          ...sanitizeProductForFirestore(prod),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const sup of suppliers.slice(0, 5)) {
        batch.set(doc(db, 'suppliers', sup.id), {
          id: sup.id,
          name: sup.name,
          companyName: sup.companyName,
          phone: sup.phone,
          address: sup.address,
          productsSupplied: sup.productsSupplied,
          totalPurchaseAmount: sup.totalPurchaseAmount,
          outstandingPayment: sup.outstandingPayment,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const cpn of coupons.slice(0, 5)) {
        batch.set(doc(db, 'coupons', cpn.id), {
          id: cpn.id,
          code: cpn.code,
          type: cpn.type,
          value: cpn.value,
          minOrderAmount: cpn.minOrderAmount,
          active: cpn.active,
          usageCount: cpn.usageCount,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
      appendAudit(
        'Synced sample workspace to Firestore',
        'products',
        'batch-seed',
        `${subsetProducts.length} products, ${Math.min(5, suppliers.length)} suppliers, ${Math.min(5, coupons.length)} coupons`
      );
      await refreshFromFirestore();
      pushToast(`Synced ${subsetProducts.length} products & core records to live Firestore database.`);
    } catch (err) {
      if (isFirestoreQuotaExceededError(err)) {
        quotaExhaustedRef.current = true;
        markFirestoreWriteQuotaExhausted(err);
      }
      console.error('Firestore seedFirestoreCatalog error:', err);
      pushToast(getFirestoreFriendlyErrorMessage(err, 'Failed to sync sample workspace to Firestore.'), 'error');
    } finally {
      setSeedingCloud(false);
    }
  }, [firebaseUser, products, suppliers, coupons, appendAudit, refreshFromFirestore, pushToast]);

  // Cart & Wishlist
  const addToCart = useCallback(
    (productId: string, qty = 1): boolean => {
      const safeQty = Math.floor(qty);
      if (!productId || safeQty <= 0) return false;

      // Guard against accidental rapid double-clicks on the same product
      const now = Date.now();
      if (
        lastAddActionRef.current &&
        lastAddActionRef.current.productId === productId &&
        now - lastAddActionRef.current.timestamp < 350
      ) {
        return false;
      }

      const prod = products.find((p) => p.id === productId);
      if (!prod) {
        pushToast(language === 'bn' ? 'পণ্যটি খুঁজে পাওয়া যায়নি।' : 'Product not found.', 'error');
        return false;
      }

      const availableStock = getProductStock(productId).availableStock;
      if (availableStock <= 0) {
        pushToast(
          language === 'bn'
            ? `${prod.nameBn || prod.name} বর্তমানে স্টকে নেই।`
            : `${prod.name} is currently out of stock.`,
          'error'
        );
        return false;
      }

      const currentItems = normalizeCartItems(cartRef.current);
      const existing = currentItems.find((i) => i.productId === productId);
      const currentQty = existing?.quantity || 0;

      if (currentQty >= availableStock) {
        pushToast(
          language === 'bn'
            ? `সর্বোচ্চ ${availableStock}টি স্টকে আছে। এর বেশি যোগ করা যাবে না।`
            : `Only ${availableStock} in stock. Maximum available quantity is already in your bag.`,
          'error'
        );
        return false;
      }

      const desired = currentQty + safeQty;
      const capped = Math.min(desired, availableStock);
      const nextCart = existing
        ? currentItems.map((i) => (i.productId === productId ? { ...i, quantity: capped } : i))
        : [...currentItems, { productId, quantity: capped }];

      lastAddActionRef.current = { productId, timestamp: now };
      cartRef.current = nextCart;
      setCart(nextCart);

      if (desired > availableStock) {
        pushToast(
          language === 'bn'
            ? `পণ্যটি ব্যাগে যোগ করা হয়েছে (সর্বোচ্চ স্টক ${availableStock}টি)।`
            : `Product added to your bag successfully (limited to ${availableStock} available in stock).`
        );
      } else {
        pushToast(
          language === 'bn'
            ? 'পণ্যটি আপনার ব্যাগে সফলভাবে যোগ করা হয়েছে।'
            : 'Product added to your bag successfully.'
        );
      }
      return true;
    },
    [products, getProductStock, pushToast, language]
  );

  const updateCartQty = useCallback(
    (productId: string, qty: number) => {
      const safeQty = Math.floor(qty);
      if (safeQty <= 0) {
        setCart((prev) => {
          const next = prev.filter((i) => i.productId !== productId);
          cartRef.current = next;
          return next;
        });
        return;
      }
      const prod = products.find((p) => p.id === productId);
      const availableStock = prod ? getProductStock(productId).availableStock : safeQty;
      if (prod && availableStock <= 0) {
        pushToast(
          language === 'bn'
            ? `${prod.nameBn || prod.name} বর্তমানে স্টকে নেই।`
            : `${prod.name} is currently out of stock.`,
          'error'
        );
        return;
      }
      const cappedQty = prod ? Math.min(safeQty, availableStock) : safeQty;
      if (prod && safeQty > availableStock) {
        pushToast(
          language === 'bn'
            ? `সর্বোচ্চ ${availableStock}টি স্টকে আছে।`
            : `Only ${availableStock} available in stock.`,
          'info'
        );
      }
      setCart((prev) => {
        const normalized = normalizeCartItems(prev);
        const next = normalized.map((i) => (i.productId === productId ? { ...i, quantity: cappedQty } : i));
        cartRef.current = next;
        return next;
      });
    },
    [products, getProductStock, pushToast, language]
  );

  const removeFromCart = useCallback((productId: string) => {
    setCart((prev) => {
      const next = prev.filter((i) => i.productId !== productId);
      cartRef.current = next;
      return next;
    });
  }, []);

  const clearCart = useCallback(() => {
    cartRef.current = [];
    setCart([]);
  }, []);

  const toggleWishlist = useCallback(
    (productId: string) => {
      setWishlist((prev) => {
        const exists = prev.includes(productId);
        pushToast(exists ? 'Removed from favourites.' : 'Saved to favourites.', 'info');
        return exists ? prev.filter((id) => id !== productId) : [...prev, productId];
      });
    },
    [pushToast]
  );

  const addSavedAddress = useCallback(
    (addr: Omit<SavedAddress, 'id'>) => {
      const next: SavedAddress = { ...addr, id: `addr-${Date.now()}` };
      setSavedAddresses((prev) => [next, ...prev]);
      pushToast('Delivery address saved.');
    },
    [pushToast]
  );

  const removeSavedAddress = useCallback((id: string) => {
    setSavedAddresses((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const subscribeNewsletter = useCallback(
    (email: string, name?: string) => {
      const clean = email.trim().toLowerCase();
      if (!clean || !clean.includes('@')) {
        pushToast('Please enter a valid email address.', 'error');
        return;
      }
      setNewsletterEmails((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
      const subId = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const localSub: NewsletterSubscriber = {
        id: subId,
        email: clean,
        name: name?.trim() || undefined,
        source: 'storefront_footer',
        subscribedAt: new Date().toISOString(),
      };
      setNewsletterSubscribers((prev) => {
        if (prev.some((s) => s.email.toLowerCase() === clean)) return prev;
        return [localSub, ...prev];
      });
      void fetch('/api/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: clean, name, source: 'storefront_footer' }),
      }).catch(() => {});
      void fsCreateNewsletterSubscriber(localSub);
      pushToast('Subscribed to the ORLIVA Beauty Journal.');
    },
    [pushToast]
  );

  // Checkout & Order Placement (with concurrent mutex + duplicate-order prevention)
  const placeOrder: StoreContextValue['placeOrder'] = useCallback(
    async (payload) => {
      if (placingOrderRef.current) {
        return { ok: false, error: 'Your order is already being processed. Please wait a moment.' };
      }
      placingOrderRef.current = true;
      try {
        const sourceItems = payload.itemsOverride?.length ? payload.itemsOverride : cart;
        if (sourceItems.length === 0) {
          return { ok: false, error: 'Your shopping bag is empty.' };
        }

        const orderItems = [];
        for (const item of sourceItems) {
          const prod = products.find((p) => p.id === item.productId);
          if (!prod) return { ok: false, error: 'A selected product is no longer available.' };
          const availableStock = getProductStock(prod.id).availableStock;
          if (availableStock < item.quantity) {
            return {
              ok: false,
              error: `Insufficient stock for ${prod.name}. Only ${availableStock} available.`,
            };
          }
          const effectiveUnitPrice =
            prod.discountPrice && prod.discountPrice > 0 && prod.discountPrice < prod.sellingPrice
              ? prod.discountPrice
              : prod.sellingPrice;
          orderItems.push({
            productId: prod.id,
            sku: prod.sku,
            name: prod.name,
            nameBn: getProductNameBn(prod) || undefined,
            title: getProductTitleEn(prod) || undefined,
            titleBn: getProductTitleBn(prod) || undefined,
            brand: prod.brand,
            imageUrl: prod.imageUrl,
            quantity: item.quantity,
            unitPrice: effectiveUnitPrice,
            unitPurchasePrice: isVerifiedStaff ? prod.purchasePrice : 0,
            lineTotal: effectiveUnitPrice * item.quantity,
          });
        }

        const matchedCoupon = payload.couponCode
          ? coupons.find((c) => c.code.toUpperCase() === payload.couponCode!.trim().toUpperCase())
          : undefined;
        const pricing = calculateOrderTotals(orderItems, payload.deliveryMethod, matchedCoupon, new Date(), {
          inside: storeSettings.insideDhakaDeliveryCharge ?? 70,
          outside: storeSettings.outsideDhakaDeliveryCharge ?? 130,
          express: storeSettings.expressDhakaDeliveryCharge ?? 140,
          freeThreshold: storeSettings.freeDeliveryThreshold ?? 5000,
        });
        if (payload.couponCode && pricing.couponError) {
          return { ok: false, error: pricing.couponError };
        }

        // Normalize phone (supports Bangla digits, +880, 01X) and check for duplicate order submission within 60s
        const normalizedPhone = normalizeBdPhone(payload.phone);
        const duplicate = detectDuplicateOrder(orders, {
          phone: normalizedPhone,
          items: orderItems,
          totalAmount: pricing.totalAmount,
        });
        if (duplicate) {
          return {
            ok: false,
            error: `Duplicate order prevented: matching order ${duplicate.orderNumber} was just placed moments ago.`,
          };
        }

        const nowIso = new Date().toISOString();
        const orderNumber = generateUniqueOrderNumber(orders.map((o) => o.orderNumber));
        const orderId = `ord-${Date.now()}`;
        const isOnlinePayment = isOnlinePaymentMethod(payload.paymentMethod);

        // Phone-based customer recognition & CRM upsert (prepare customerId before payment initiation)
        const { customer, isReturning } = upsertCustomerFromOrder(customers, {
          userId: firebaseUser?.uid || 'demo-user',
          customerName: payload.customerName.trim(),
          phone: normalizedPhone,
          altPhone: payload.altPhone?.trim(),
          email: firebaseUser?.email || undefined,
          address: payload.address.trim(),
          district: payload.district,
          totalAmount: pricing.totalAmount,
          createdAt: nowIso,
        });

        // Build optional authenticated customer header (Firebase Bearer and/or MySQL session cookies + CSRF)
        const checkoutHeaders: Record<string, string> = await getAuthHeaders();

        // STEP 0: Validate EVERY cart item, coupon, and delivery charge on the server FIRST
        // and obtain a signed checkoutSessionToken before initiating payment.
        let checkoutSessionToken: string | undefined;
        try {
          const preValidateResp = await independentFetch('/api/orders', {
            method: 'POST',
            headers: checkoutHeaders,
            body: JSON.stringify({
              validateOnly: true,
              source: 'storefront_checkout',
              order: {
                id: orderId,
                orderNumber,
                userId: firebaseUser?.uid || 'guest',
                customerId: customer.id,
                customerName: payload.customerName.trim(),
                phone: normalizedPhone,
                altPhone: payload.altPhone?.trim() || undefined,
                district: payload.district,
                upazila: payload.upazila,
                address: payload.address.trim(),
                deliveryMethod: payload.deliveryMethod,
                paymentMethod: payload.paymentMethod,
                paymentStatus: isOnlinePayment ? 'initiated' : 'unpaid',
                status: isOnlinePayment ? 'awaiting_payment' : 'confirmed',
                subtotal: pricing.subtotal,
                discount: pricing.discount,
                deliveryCharge: pricing.deliveryCharge,
                totalAmount: pricing.totalAmount,
                couponCode: payload.couponCode?.trim() || undefined,
                items: orderItems,
              },
            }),
          });
          const preValData = (await preValidateResp.json().catch(() => ({}))) as {
            ok?: boolean;
            checkoutSessionToken?: string;
            error?: string;
          };
          if (!preValidateResp.ok || !preValData.ok) {
            return {
              ok: false,
              error: preValData.error || 'Order pricing or inventory validation failed on the server.',
            };
          }
          checkoutSessionToken = preValData.checkoutSessionToken;
        } catch {
          if (isOnlinePayment) {
            return {
              ok: false,
              configured: false,
              error:
                'Unable to reach the ORLIVA checkout validation server. Please retry or choose Cash on Delivery.',
            };
          }
        }

        // STEP 1: Strictly initiate payment on the backend FIRST.
        // NEVER mark an online payment PAID or create a confirmed paid order without server-side gateway verification.
        let paymentId = generatePaymentId();
        let merchantInvoice = generateMerchantInvoice(orderNumber);
        let gatewayName: PaymentGatewayId = resolveGatewayForMethod(payload.paymentMethod);
        let paymentStatus: Order['paymentStatus'] = isOnlinePayment ? 'initiated' : 'unpaid';
        let orderStatus: Order['status'] = isOnlinePayment ? 'awaiting_payment' : 'confirmed';
        let redirectUrl: string | undefined;
        let paymentNotice: string | undefined;
        let serverTxRecord: PaymentTransaction | undefined;

        if (isOnlinePayment) {
          let payResp: Response;
          try {
            payResp = await fetch('/api/payments/initiate', {
              method: 'POST',
              headers: checkoutHeaders,
              body: JSON.stringify({
                method: payload.paymentMethod,
                amount: pricing.totalAmount,
                orderId,
                orderNumber,
                customerId: customer.id,
                customerName: payload.customerName.trim(),
                customerPhone: normalizedPhone,
                customerEmail: firebaseUser?.email || undefined,
                customerAddress: `${payload.address.trim()}, ${payload.upazila}, ${payload.district}`,
                district: payload.district,
                checkoutSessionToken,
              }),
            });
          } catch {
            return {
              ok: false,
              configured: false,
              error:
                'Unable to reach the ORLIVA payment gateway server. Online payment cannot be verified offline — please retry or choose Cash on Delivery.',
            };
          }

          const payData = (await payResp.json().catch(() => ({}))) as {
            ok?: boolean;
            configured?: boolean;
            error?: string;
            paymentId?: string;
            merchantInvoice?: string;
            cancelToken?: string;
            gatewayName?: PaymentGatewayId;
            gatewayUrl?: string;
            paymentStatus?: PaymentStatus;
            orderStatus?: OrderStatus;
            transaction?: PaymentTransaction;
            notice?: string;
          };

          if (!payResp.ok || !payData.ok || !payData.gatewayUrl) {
            return {
              ok: false,
              configured: payData.configured ?? false,
              error:
                payData.error ||
                'Payment Gateway Not Configured. Official merchant credentials are required on the server before online payments can be processed.',
            };
          }

          paymentId = payData.paymentId || paymentId;
          merchantInvoice = payData.merchantInvoice || merchantInvoice;
          if (payData.cancelToken) {
            try {
              sessionStorage.setItem(`orliva_payment_cancel_token:${paymentId}`, payData.cancelToken);
            } catch {}
          }
          gatewayName = payData.gatewayName || gatewayName;
          paymentStatus = 'initiated';
          orderStatus = 'awaiting_payment';
          redirectUrl = payData.gatewayUrl;
          paymentNotice = payData.notice || 'Redirecting to official payment gateway...';
          serverTxRecord = payData.transaction;
        } else {
          // Cash on Delivery (explicitly UNPAID / COD PENDING until delivery collection)
          try {
            const codResp = await fetch('/api/payments/initiate', {
              method: 'POST',
              headers: checkoutHeaders,
              body: JSON.stringify({
                method: 'cod',
                amount: pricing.totalAmount,
                orderId,
                orderNumber,
                customerId: customer.id,
                customerName: payload.customerName.trim(),
                customerPhone: normalizedPhone,
                customerAddress: `${payload.address.trim()}, ${payload.upazila}, ${payload.district}`,
                district: payload.district,
                checkoutSessionToken,
              }),
            });
            if (codResp.ok) {
              const codData = (await codResp.json()) as {
                paymentId?: string;
                merchantInvoice?: string;
                cancelToken?: string;
                transaction?: PaymentTransaction;
                notice?: string;
              };
              if (codData.paymentId) paymentId = codData.paymentId;
              if (codData.cancelToken) {
                try {
                  sessionStorage.setItem(`orliva_payment_cancel_token:${paymentId}`, codData.cancelToken);
                } catch {}
              }
              if (codData.merchantInvoice) merchantInvoice = codData.merchantInvoice;
              if (codData.transaction) serverTxRecord = codData.transaction;
              paymentNotice = codData.notice;
            }
          } catch {
            // COD remains UNPAID / COD PENDING even if backend ledger is temporarily unreachable
          }
          paymentStatus = 'unpaid';
          orderStatus = 'confirmed';
          paymentNotice =
            paymentNotice ||
            'Cash on Delivery confirmed — Payment Status: UNPAID / COD PENDING (payable in cash on delivery).';
        }

        // Deduct inventory immediately ONLY for confirmed COD orders; online payments deduct after server-side gateway verification
        const updatedProductsMap = new Map(products.map((p) => [p.id, p]));
        const newMovements: StockMovement[] = [];
        if (!isOnlinePayment) {
          for (const item of orderItems) {
            const prod = updatedProductsMap.get(item.productId)!;
            const result = deductStockForOrder(prod, item.quantity, orderNumber, 'Checkout System', {
              nowIso,
            });
            if (!result.ok || !result.updatedProduct || !result.movement) {
              return { ok: false, error: result.error || 'Inventory deduction failed.' };
            }
            updatedProductsMap.set(prod.id, result.updatedProduct);
            newMovements.push(result.movement);
          }
        }

        const newOrder: Order = {
          id: orderId,
          orderNumber,
          userId: firebaseUser?.uid || 'demo-user',
          customerId: customer.id,
          customerName: payload.customerName.trim(),
          phone: normalizedPhone,
          altPhone: payload.altPhone?.trim() || undefined,
          district: payload.district,
          upazila: payload.upazila,
          address: payload.address.trim(),
          deliveryMethod: payload.deliveryMethod,
          paymentMethod: payload.paymentMethod,
          paymentStatus,
          status: orderStatus,
          subtotal: pricing.subtotal,
          discount: pricing.discount,
          deliveryCharge: pricing.deliveryCharge,
          totalAmount: pricing.totalAmount,
          cogsTotal: pricing.cogsTotal,
          couponCode: pricing.appliedCouponCode,
          paymentId,
          merchantInvoice,
          gatewayName,
          stockDeducted: !isOnlinePayment,
          items: orderItems,
          activityLog: [
            {
              timestamp: nowIso,
              actor: 'Customer',
              action: isOnlinePayment
                ? `Order ${orderNumber} created — Awaiting verified ${gatewayName.toUpperCase()} payment`
                : `Order ${orderNumber} placed (Cash on Delivery — UNPAID / COD PENDING)`,
              note: isReturning
                ? `Recognized returning customer (${customer.totalOrders} total orders)`
                : 'New customer profile created',
            },
            ...(isOnlinePayment
              ? [
                  {
                    timestamp: nowIso,
                    actor: 'Payment Gateway',
                    action: `Official ${gatewayName.toUpperCase()} session ${paymentId} initiated (${merchantInvoice})`,
                    note: 'Awaiting server-side verification from gateway before confirming order.',
                  },
                ]
              : [
                  {
                    timestamp: nowIso,
                    actor: 'Inventory System',
                    action: `Stock reserved & deducted for ${orderItems.length} line item(s)`,
                  },
                ]),
          ],
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const newPayment: PaymentRecord = {
          id: `pay-${Date.now()}`,
          orderId,
          orderNumber,
          customerName: newOrder.customerName,
          method: newOrder.paymentMethod,
          amount: newOrder.totalAmount,
          status: isOnlinePayment ? 'initiated' : 'unpaid',
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const txRecord: PaymentTransaction = serverTxRecord || {
          paymentId,
          orderId,
          orderNumber,
          userId: newOrder.userId,
          customerId: customer.id,
          customerName: newOrder.customerName,
          customerPhone: normalizedPhone,
          gatewayName,
          method: payload.paymentMethod,
          merchantInvoice,
          requestedAmount: pricing.totalAmount,
          currency: 'BDT',
          paymentStatus,
          orderStatus,
          mode: isOnlinePayment ? 'sandbox' : 'cod',
          verificationLogs: [
            {
              timestamp: nowIso,
              source: 'initiate',
              outcome: 'info',
              message: isOnlinePayment
                ? `Payment session initiated via ${gatewayName.toUpperCase()} (Invoice ${merchantInvoice} · ৳${pricing.totalAmount})`
                : `Cash on Delivery order confirmed — UNPAID / COD PENDING (Invoice ${merchantInvoice} · ৳${pricing.totalAmount})`,
            },
          ],
          initiatedAt: nowIso,
          updatedAt: nowIso,
        };

        let firestorePersisted = false;
        const canWriteFirestore =
          runtimeModeRef.current !== 'mysql' && Boolean(firebaseUser && firebaseUser.emailVerified);

        // Pre-validate authoritative pricing, coupon rules, delivery fee, and stock on the server BEFORE committing Firestore
        const orderAuthHeaders: Record<string, string> = await getAuthHeaders();
        try {
          const preCheckResp = await independentFetch('/api/orders', {
            method: 'POST',
            headers: orderAuthHeaders,
            body: JSON.stringify({
              order: newOrder,
              source: payload.source || 'storefront_checkout',
              isSimulated: Boolean(payload.isSimulated),
              validateOnly: true,
            }),
          });
          if (preCheckResp.status === 400 || preCheckResp.status === 403 || preCheckResp.status === 409) {
            const errData = (await preCheckResp.json().catch(() => ({}))) as { error?: string };
            return { ok: false, error: errData.error || 'Order validation failed.' };
          }
        } catch {
          // Allow graceful fallback if validation API is temporarily unreachable
        }

        if (canWriteFirestore) {
          const affectedProducts = isOnlinePayment
            ? []
            : orderItems
                .map((item) => updatedProductsMap.get(item.productId))
                .filter((p): p is Product => Boolean(p));
          try {
            const res = await txPlaceOrder({
              order: newOrder,
              customer,
              payment: newPayment,
              updatedProducts: affectedProducts,
              movements: newMovements,
              couponId: matchedCoupon?.id,
            });
            firestorePersisted = true;
            if (res?.committedStocks) applyCommittedStocks(res.committedStocks);
          } catch (err: unknown) {
            const errMsg = err instanceof Error ? err.message : '';
            if (errMsg.includes('Insufficient live stock')) {
              return { ok: false, error: errMsg };
            }
            console.error('Firestore atomic order transaction warning:', err);
          }
          fsSavePaymentTransaction(txRecord, true).catch((err) => {
            console.error('Firestore payment transaction save warning:', err);
          });
        }

        try {
          const headers: Record<string, string> = await getAuthHeaders();
          const orderResp = await independentFetch('/api/orders', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              order: newOrder,
              source: payload.source || 'storefront_checkout',
              isSimulated: Boolean(payload.isSimulated),
              firestorePersisted,
            }),
          });
          if (!orderResp.ok && (runtimeModeRef.current === 'mysql' || !firestorePersisted)) {
            const errData = (await orderResp.json().catch(() => ({}))) as { error?: string };
            return { ok: false, error: errData.error || 'Order validation failed.' };
          }
        } catch (err) {
          if (runtimeModeRef.current === 'mysql') {
            return { ok: false, error: 'Unable to persist order to server database. Please retry.' };
          }
          console.warn('Server order persistence/notification trigger warning:', err);
        }

        if (!isOnlinePayment) {
          setProducts(Array.from(updatedProductsMap.values()));
          setStockMovements((prev) => [...newMovements, ...prev]);
        }
        setCustomers((prev) => {
          const exists = prev.some((c) => c.id === customer.id);
          return exists ? prev.map((c) => (c.id === customer.id ? customer : c)) : [customer, ...prev];
        });
        setOrders((prev) => [newOrder, ...prev]);
        setPayments((prev) => [newPayment, ...prev]);
        setPaymentTransactions((prev) => [txRecord, ...prev.filter((tx) => tx.paymentId !== txRecord.paymentId)]);

        if (pricing.appliedCouponCode && matchedCoupon) {
          setCoupons((prev) =>
            prev.map((c) => (c.id === matchedCoupon.id ? { ...c, usageCount: c.usageCount + 1 } : c))
          );
        }

        // Clear cart immediately ONLY for confirmed COD orders; keep cart intact until online gateway verification succeeds
        if (!isOnlinePayment && !payload.itemsOverride?.length) {
          setCart([]);
        }

        if (isOnlinePayment) {
          pushToast(`Redirecting to official ${gatewayName.toUpperCase()} checkout...`, 'info');
        } else {
          pushToast(`Order ${orderNumber} confirmed (Cash on Delivery — UNPAID / COD PENDING).`);
        }

        return {
          ok: true,
          order: newOrder,
          isReturningCustomer: isReturning,
          paymentNotice,
          redirectUrl,
          paymentId,
          awaitingGatewayRedirect: isOnlinePayment,
        };
      } finally {
        placingOrderRef.current = false;
      }
    },
    [cart, products, coupons, orders, customers, firebaseUser, pushToast]
  );

  // =========================================================================
  // REAL MANUAL MOBILE PAYMENT ACTIONS (bKash / Nagad Personal & Merchant)
  // =========================================================================

  const updateManualPaymentMethod: StoreContextValue['updateManualPaymentMethod'] = useCallback(
    async (params) => {
      if (activeAdminRole !== 'super_admin') {
        const err = 'Only Super Admin can edit bKash/Nagad receiving account settings.';
        pushToast(err, 'error');
        return { ok: false, error: err };
      }
      try {
        const resp = await fetch('/api/manual-payments/settings', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            ...params,
            adminRole: activeAdminRole,
            updatedBy: firebaseUser?.email || activeAdminRole,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          settings?: ManualPaymentSettings;
          error?: string;
        };
        if (!resp.ok || !data.ok || !data.settings) {
          const errMsg = data.error || 'Could not update payment method settings.';
          pushToast(errMsg, 'error');
          return { ok: false, error: errMsg };
        }
        const savedMethodCfg: ManualPaymentMethodConfig = data.settings[params.method];
        if (isVerifiedStaff) {
          try {
            await fsSaveManualPaymentSetting(savedMethodCfg);
          } catch (err: any) {
            const errMsg = getFirestoreFriendlyErrorMessage(err, 'Failed to persist payment settings to Firestore database.');
            pushToast(errMsg, 'error');
            return { ok: false, error: errMsg };
          }
        }
        setManualPaymentSettings(data.settings);
        appendAudit(
          `Updated ${params.method.toUpperCase()} manual payment settings`,
          'payment_settings',
          params.method,
          `Enabled: ${savedMethodCfg.enabled ? 'Yes' : 'No'} · Account Type: ${savedMethodCfg.accountType} · Number: ${savedMethodCfg.receivingNumber || 'Not Set'}`
        );
        pushToast(`${params.method === 'bkash' ? 'bKash' : 'Nagad'} payment settings saved successfully.`);
        return { ok: true };
      } catch {
        const err = 'Unable to reach server to save payment settings.';
        pushToast(err, 'error');
        return { ok: false, error: err };
      }
    },
    [activeAdminRole, firebaseUser, isVerifiedStaff, getAuthHeaders, appendAudit, pushToast]
  );

  const updateManualCodEnabled: StoreContextValue['updateManualCodEnabled'] = useCallback(
    async (enabled) => {
      if (activeAdminRole !== 'super_admin') {
        const err = 'Only Super Admin can enable or disable Cash on Delivery.';
        pushToast(err, 'error');
        return { ok: false, error: err };
      }
      try {
        const resp = await fetch('/api/manual-payments/settings', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            codEnabled: enabled,
            adminRole: activeAdminRole,
            updatedBy: firebaseUser?.email || activeAdminRole,
          }),
        });
        const data = (await resp.json()) as { ok?: boolean; settings?: ManualPaymentSettings; error?: string };
        if (!resp.ok || !data.ok || !data.settings) {
          const errMsg = data.error || 'Could not update Cash on Delivery setting.';
          pushToast(errMsg, 'error');
          return { ok: false, error: errMsg };
        }
        setManualPaymentSettings(data.settings);
        appendAudit('Toggled Cash on Delivery availability', 'payment_settings', 'cod', enabled ? 'Enabled' : 'Disabled');
        pushToast(`Cash on Delivery ${enabled ? 'enabled' : 'disabled'}.`);
        return { ok: true };
      } catch {
        const err = 'Unable to reach server to update Cash on Delivery setting.';
        pushToast(err, 'error');
        return { ok: false, error: err };
      }
    },
    [activeAdminRole, firebaseUser, getAuthHeaders, appendAudit, pushToast]
  );

  const uploadPaymentScreenshot: StoreContextValue['uploadPaymentScreenshot'] = useCallback(
    async (file: File) => {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        return { ok: false, error: 'Only PNG, JPEG, or WebP screenshots are accepted.' };
      }
      if (file.size > 2 * 1024 * 1024) {
        return { ok: false, error: 'Payment screenshot must be 2 MB or smaller.' };
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      }).catch(() => '');

      if (!dataUrl) {
        return { ok: false, error: 'Could not read image file.' };
      }

      try {
        const resp = await fetch('/api/manual-payments/upload-proof', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl, filename: file.name }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          screenshotUrl?: string;
          previewUrl?: string;
          error?: string;
        };
        if (!resp.ok || !data.ok || !data.screenshotUrl) {
          return { ok: false, error: data.error || 'Screenshot upload failed.' };
        }
        return {
          ok: true,
          screenshotUrl: data.screenshotUrl,
          previewUrl: data.previewUrl || data.screenshotUrl,
        };
      } catch {
        return { ok: false, error: 'Unable to upload payment screenshot to server.' };
      }
    },
    []
  );

  const placeManualMobileOrder: StoreContextValue['placeManualMobileOrder'] = useCallback(
    async (payload) => {
      if (placingOrderRef.current) {
        return { ok: false, error: 'Your payment submission is already being processed. Please wait a moment.' };
      }
      placingOrderRef.current = true;
      try {
        const sourceItems = payload.itemsOverride?.length ? payload.itemsOverride : cart;
        if (sourceItems.length === 0) {
          return { ok: false, error: 'Your shopping bag is empty.' };
        }

        const orderItems = [];
        for (const item of sourceItems) {
          const prod = products.find((p) => p.id === item.productId);
          if (!prod) return { ok: false, error: 'A selected product is no longer available.' };
          const availableStock = getProductStock(prod.id).availableStock;
          if (availableStock < item.quantity) {
            return {
              ok: false,
              error: `Insufficient stock for ${prod.name}. Only ${availableStock} available.`,
            };
          }
          const effectiveUnitPrice =
            prod.discountPrice && prod.discountPrice > 0 && prod.discountPrice < prod.sellingPrice
              ? prod.discountPrice
              : prod.sellingPrice;
          orderItems.push({
            productId: prod.id,
            sku: prod.sku,
            name: prod.name,
            nameBn: getProductNameBn(prod) || undefined,
            title: getProductTitleEn(prod) || undefined,
            titleBn: getProductTitleBn(prod) || undefined,
            brand: prod.brand,
            imageUrl: prod.imageUrl,
            quantity: item.quantity,
            unitPrice: effectiveUnitPrice,
            unitPurchasePrice: prod.purchasePrice,
            lineTotal: effectiveUnitPrice * item.quantity,
          });
        }

        const matchedCoupon = payload.couponCode
          ? coupons.find((c) => c.code.toUpperCase() === payload.couponCode!.trim().toUpperCase())
          : undefined;
        const pricing = calculateOrderTotals(orderItems, payload.deliveryMethod, matchedCoupon, new Date(), {
          inside: storeSettings.insideDhakaDeliveryCharge ?? 70,
          outside: storeSettings.outsideDhakaDeliveryCharge ?? 130,
          express: storeSettings.expressDhakaDeliveryCharge ?? 140,
          freeThreshold: storeSettings.freeDeliveryThreshold ?? 5000,
        });
        if (payload.couponCode && pricing.couponError) {
          return { ok: false, error: pricing.couponError };
        }

        const normalizedPhone = normalizeBdPhone(payload.phone);
        const nowIso = new Date().toISOString();
        const orderNumber = payload.orderNumber.trim() || generateUniqueOrderNumber(orders.map((o) => o.orderNumber));
        const orderId = `ord-${Date.now()}`;

        const { customer, isReturning } = upsertCustomerFromOrder(customers, {
          userId: firebaseUser?.uid || 'demo-user',
          customerName: payload.customerName.trim(),
          phone: normalizedPhone,
          altPhone: payload.altPhone?.trim(),
          email: firebaseUser?.email || undefined,
          address: payload.address.trim(),
          district: payload.district,
          totalAmount: pricing.totalAmount,
          createdAt: nowIso,
        });

        const isAdvanceOrder =
          payload.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
          (payload.paymentPurpose !== 'FULL_ORDER_PAYMENT' && Boolean(payload.isAdvanceDeliveryCharge));
        const requiredAdvanceAmt = isAdvanceOrder
          ? payload.requiredAdvanceAmount ?? payload.advancePayableAmount ?? pricing.deliveryCharge
          : 0;

        // Validate and record payment submission on authoritative server FIRST (duplicate TrxID / amount / receiving number checks)
        let subResp: Response;
        try {
          subResp = await fetch('/api/manual-payments/submit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              orderId,
              orderNumber,
              customerId: customer.id,
              userId: firebaseUser?.uid || 'demo-user',
              customerName: payload.customerName.trim(),
              customerPhone: normalizedPhone,
              paymentMethod: payload.paymentMethod,
              paymentPurpose: isAdvanceOrder ? 'ADVANCE_DELIVERY_CHARGE' : 'FULL_ORDER_PAYMENT',
              deliveryMethod: payload.deliveryMethod,
              senderNumber: payload.senderNumber,
              receivingNumber: payload.receivingNumber,
              transactionId: payload.transactionId,
              submittedAmount: payload.submittedAmount,
              orderAmount: pricing.totalAmount,
              isAdvanceDeliveryCharge: isAdvanceOrder,
              advancePayableAmount: requiredAdvanceAmt,
              requiredAdvanceAmount: requiredAdvanceAmt,
              screenshotUrl: payload.screenshotUrl,
            }),
          });
        } catch {
          return {
            ok: false,
            error: 'Unable to reach ORLIVA verification server. Please retry submitting your payment details.',
          };
        }

        const subData = (await subResp.json().catch(() => ({}))) as {
          ok?: boolean;
          code?: string;
          message?: string;
          error?: string;
          submission?: PaymentSubmission;
        };

        if (!subResp.ok || !subData.ok || !subData.submission) {
          return {
            ok: false,
            code: subData.code,
            error: subData.error || 'Could not submit payment information for verification.',
          };
        }

        const submission = subData.submission;

        // Reserve stock logically without altering physical on-hand warehouse count until payment is verified.
        // Available Stock = Physical Stock - Reserved Stock automatically reflects this hold everywhere.
        const newOrder: Order = {
          id: orderId,
          orderNumber,
          userId: firebaseUser?.uid || 'demo-user',
          customerId: customer.id,
          customerName: payload.customerName.trim(),
          phone: normalizedPhone,
          altPhone: payload.altPhone?.trim() || undefined,
          district: payload.district,
          upazila: payload.upazila,
          address: payload.address.trim(),
          deliveryMethod: payload.deliveryMethod,
          paymentMethod: isAdvanceOrder ? 'cod' : payload.paymentMethod,
          paymentStatus: 'pending_verification',
          paymentPurpose: isAdvanceOrder ? 'ADVANCE_DELIVERY_CHARGE' : 'FULL_ORDER_PAYMENT',
          advancePaymentRequired: isAdvanceOrder,
          requiredAdvanceAmount: isAdvanceOrder ? requiredAdvanceAmt : undefined,
          advancePaymentStatus: isAdvanceOrder ? 'pending_verification' : undefined,
          advancePaidAmount: isAdvanceOrder ? 0 : undefined,
          remainingCODAmount: isAdvanceOrder ? Math.max(0, pricing.totalAmount - requiredAdvanceAmt) : undefined,
          status: 'awaiting_payment_verification',
          subtotal: pricing.subtotal,
          discount: pricing.discount,
          deliveryCharge: pricing.deliveryCharge,
          totalAmount: pricing.totalAmount,
          cogsTotal: pricing.cogsTotal,
          couponCode: pricing.appliedCouponCode,
          paymentSubmissionId: submission.paymentSubmissionId,
          gatewayName: payload.paymentMethod,
          stockDeducted: false,
          stockReserved: true,
          stockFinalized: false,
          items: orderItems,
          activityLog: [
            {
              timestamp: nowIso,
              actor: 'Customer',
              action: `Manual ${payload.paymentMethod.toUpperCase()} payment submitted (TrxID: ${submission.transactionId} · Sender: ${submission.senderNumber})`,
              note: isReturning
                ? `Returning customer · Status: PENDING_VERIFICATION (Awaiting manual verification by ORLIVA)`
                : 'Status: PENDING_VERIFICATION (Awaiting manual verification by ORLIVA)',
            },
            {
              timestamp: nowIso,
              actor: 'Inventory System',
              action: `Reserved ${orderItems.reduce((sum, i) => sum + i.quantity, 0)} unit(s) pending payment verification (Physical stock untouched until verified)`,
              note: 'Courier dispatch remains locked until Super Admin verifies actual receipt.',
            },
          ],
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const newPayment: PaymentRecord = {
          id: `pay-${Date.now()}`,
          orderId,
          orderNumber,
          customerName: newOrder.customerName,
          method: payload.paymentMethod,
          amount: newOrder.totalAmount,
          status: 'pending_verification',
          transactionId: submission.transactionId,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        let firestorePersisted = false;
        const canWriteFirestore =
          runtimeModeRef.current !== 'mysql' && Boolean(firebaseUser && firebaseUser.emailVerified);

        // Pre-validate authoritative pricing, coupon rules, delivery fee, and stock on the server BEFORE committing Firestore
        const manualOrderAuthHeaders: Record<string, string> = await getAuthHeaders();
        try {
          const preCheckResp = await independentFetch('/api/orders', {
            method: 'POST',
            headers: manualOrderAuthHeaders,
            body: JSON.stringify({
              order: newOrder,
              source: payload.source || 'storefront_checkout',
              isSimulated: Boolean(payload.isSimulated),
              validateOnly: true,
            }),
          });
          if (preCheckResp.status === 400 || preCheckResp.status === 403 || preCheckResp.status === 409) {
            const errData = (await preCheckResp.json().catch(() => ({}))) as { error?: string };
            return { ok: false, error: errData.error || 'Order validation failed.' };
          }
        } catch {
          // Allow graceful fallback if validation API is temporarily unreachable
        }

        if (canWriteFirestore) {
          try {
            await txCreateManualPaymentSubmission({
              order: newOrder,
              customer,
              payment: newPayment,
              submission,
              updatedProducts: [],
              movements: [],
              couponId: matchedCoupon?.id,
            });
            firestorePersisted = true;
          } catch (err: unknown) {
            const errMsg = err instanceof Error ? err.message : '';
            if (errMsg.includes('Insufficient live stock')) {
              return { ok: false, error: errMsg };
            }
            console.error('Firestore txCreateManualPaymentSubmission warning:', err);
          }
        }

        try {
          const headers: Record<string, string> = await getAuthHeaders();
          const orderResp = await independentFetch('/api/orders', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              order: newOrder,
              source: payload.source || 'storefront_checkout',
              isSimulated: Boolean(payload.isSimulated),
              firestorePersisted,
              paymentDetail: payload.isAdvanceDeliveryCharge
                ? 'Cash on Delivery (Advance Delivery Paid via bKash)'
                : undefined,
            }),
          });
          if (!orderResp.ok && (runtimeModeRef.current === 'mysql' || !firestorePersisted)) {
            const errData = (await orderResp.json().catch(() => ({}))) as { error?: string };
            return { ok: false, error: errData.error || 'Order validation failed.' };
          }
        } catch (err) {
          if (runtimeModeRef.current === 'mysql') {
            return { ok: false, error: 'Unable to persist manual order to server database. Please retry.' };
          }
          console.warn('Server manual order persistence/notification trigger warning:', err);
        }

        setCustomers((prev) => {
          const exists = prev.some((c) => c.id === customer.id);
          return exists ? prev.map((c) => (c.id === customer.id ? customer : c)) : [customer, ...prev];
        });
        setOrders((prev) => [newOrder, ...prev]);
        setPayments((prev) => [newPayment, ...prev]);
        setPaymentSubmissions((prev) => [submission, ...prev]);

        if (pricing.appliedCouponCode && matchedCoupon) {
          setCoupons((prev) =>
            prev.map((c) => (c.id === matchedCoupon.id ? { ...c, usageCount: c.usageCount + 1 } : c))
          );
        }

        if (!payload.itemsOverride?.length) {
          setCart([]);
        }

        pushToast('Payment details submitted for manual verification by ORLIVA.', 'info');

        return {
          ok: true,
          order: newOrder,
          submission,
          message: subData.message || PAYMENT_SUBMITTED_CUSTOMER_MESSAGE,
        };
      } finally {
        placingOrderRef.current = false;
      }
    },
    [cart, products, getProductStock, coupons, orders, customers, firebaseUser, pushToast]
  );

  const verifyManualPaymentSubmission: StoreContextValue['verifyManualPaymentSubmission'] = useCallback(
    async ({ paymentSubmissionId, adminConfirmedActualReceipt, note }) => {
      if (verifyingSubmissionIdsRef.current.has(paymentSubmissionId)) {
        return {
          ok: true,
          alreadyVerified: true,
          message: 'Verification is already in progress for this payment.',
        };
      }
      verifyingSubmissionIdsRef.current.add(paymentSubmissionId);
      try {
        const resp = await fetch('/api/manual-payments/verify', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            paymentSubmissionId,
            adminId: firebaseUser?.uid || activeAdminRole || 'admin',
            adminEmail: firebaseUser?.email || `${activeAdminRole || 'admin'}@orliva.demo`,
            adminRole: activeAdminRole || '',
            adminConfirmedActualReceipt,
            note,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          alreadyVerified?: boolean;
          code?: string;
          message?: string;
          error?: string;
          shouldFinalizeInventory?: boolean;
          shouldRecordPayment?: boolean;
          paymentPurpose?: PaymentPurpose;
          orderPaymentStatus?: PaymentStatus;
          advancePaymentStatus?: AdvancePaymentStatus;
          advancePaidAmount?: number;
          remainingCODAmount?: number;
          submission?: PaymentSubmission;
          verificationRecord?: PaymentVerificationRecord;
        };

        if (!resp.ok || !data.ok || !data.submission) {
          const errMsg = data.message || data.error || 'Verification failed.';
          pushToast(errMsg, 'error');
          return { ok: false, error: errMsg };
        }

        const verifiedSub = data.submission;
        setPaymentSubmissions((prev) =>
          prev.map((s) => (s.paymentSubmissionId === verifiedSub.paymentSubmissionId ? verifiedSub : s))
        );

        // Idempotent double-click protection: do NOT duplicate payment records or re-deduct stock
        if (data.alreadyVerified || !data.shouldRecordPayment) {
          pushToast(
            data.message || 'This payment was already verified. No duplicate changes were made.',
            'info'
          );
          return { ok: true, alreadyVerified: true, message: data.message };
        }

        if (data.verificationRecord) {
          setPaymentVerifications((prev) => [data.verificationRecord!, ...prev]);
        }

        const nowIso = verifiedSub.verifiedAt || new Date().toISOString();
        const actor = verifiedSub.verifiedByEmail || verifiedSub.verifiedBy || activeAdminRole || 'super_admin';
        const targetOrder = orders.find(
          (o) => o.id === verifiedSub.orderId || o.paymentSubmissionId === verifiedSub.paymentSubmissionId
        );
        const isAdvancePayment =
          data.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
          verifiedSub.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
          Boolean(targetOrder?.advancePaymentRequired);
        const resolvedOrderPaymentStatus: PaymentStatus =
          data.orderPaymentStatus || (isAdvancePayment ? 'partially_paid' : 'paid');

        let updatedOrderRecord: Order | undefined;
        let updatedPaymentRecord: PaymentRecord | undefined;
        const deductionMovements: StockMovement[] = [];

        if (targetOrder) {
          let nextStockDeducted = Boolean(targetOrder.stockDeducted);
          if (!nextStockDeducted) {
            const updatedProductsMap = new Map(products.map((p) => [p.id, p]));
            for (const item of targetOrder.items) {
              const prod = updatedProductsMap.get(item.productId);
              if (prod) {
                const res = deductStockForOrder(prod, item.quantity, targetOrder.orderNumber, actor, { nowIso });
                if (res.ok && res.updatedProduct && res.movement) {
                  updatedProductsMap.set(prod.id, res.updatedProduct);
                  deductionMovements.push({
                    ...res.movement,
                    reason: `Order ${targetOrder.orderNumber} verified (${verifiedSub.paymentMethod.toUpperCase()} TrxID: ${verifiedSub.transactionId})`,
                  });
                }
              }
            }
            nextStockDeducted = true;
            if (deductionMovements.length > 0) {
              setProducts(Array.from(updatedProductsMap.values()));
              setStockMovements((prev) => [...deductionMovements, ...prev]);
            }
          }

          const advPaid = isAdvancePayment
            ? data.advancePaidAmount ?? verifiedSub.submittedAmount
            : targetOrder.advancePaidAmount;
          const remCod =
            data.remainingCODAmount ??
            (isAdvancePayment ? Math.max(0, targetOrder.totalAmount - verifiedSub.submittedAmount) : 0);

          updatedOrderRecord = {
            ...targetOrder,
            paymentPurpose: data.paymentPurpose || verifiedSub.paymentPurpose || targetOrder.paymentPurpose,
            paymentStatus: resolvedOrderPaymentStatus,
            advancePaymentRequired: isAdvancePayment ? true : targetOrder.advancePaymentRequired,
            requiredAdvanceAmount: isAdvancePayment
              ? targetOrder.requiredAdvanceAmount ?? verifiedSub.requiredAdvanceAmount ?? verifiedSub.submittedAmount
              : targetOrder.requiredAdvanceAmount,
            advancePaymentStatus: isAdvancePayment
              ? data.advancePaymentStatus || 'paid'
              : targetOrder.advancePaymentStatus,
            advancePaidAmount: advPaid,
            remainingCODAmount: remCod,
            status:
              targetOrder.status === 'awaiting_payment_verification' ||
              targetOrder.status === 'awaiting_payment' ||
              targetOrder.status === 'new'
                ? 'confirmed'
                : targetOrder.status,
            verifiedTransactionId: verifiedSub.transactionId,
            paidAt: isAdvancePayment ? targetOrder.paidAt : nowIso,
            stockDeducted: nextStockDeducted,
            stockReserved: false,
            stockFinalized: true,
            updatedAt: nowIso,
            activityLog: [
              ...targetOrder.activityLog,
              {
                timestamp: nowIso,
                actor,
                action: isAdvancePayment
                  ? `Advance delivery payment verified (৳${verifiedSub.submittedAmount} · ${verifiedSub.paymentMethod.toUpperCase()} TrxID: ${verifiedSub.transactionId})`
                  : `Payment manually verified as PAID (${verifiedSub.paymentMethod.toUpperCase()} TrxID: ${verifiedSub.transactionId})`,
                note:
                  note?.trim() ||
                  (isAdvancePayment
                    ? `Order status PARTIALLY_PAID & CONFIRMED. Remaining COD payable on delivery: ৳${remCod}.`
                    : deductionMovements.length > 0
                      ? 'Super Admin confirmed receipt. Physical inventory deducted once & courier dispatch unlocked.'
                      : 'Super Admin confirmed actual receipt in receiving account. Courier dispatch unlocked.'),
              },
            ],
          };
          setOrders((prev) => prev.map((o) => (o.id === targetOrder.id ? updatedOrderRecord! : o)));
        }

        const linkedPayment = payments.find((p) => p.orderId === verifiedSub.orderId);
        if (linkedPayment) {
          updatedPaymentRecord = {
            ...linkedPayment,
            status: isAdvancePayment ? 'partially_paid' : 'paid',
            transactionId: verifiedSub.transactionId,
            updatedAt: nowIso,
          };
          setPayments((prev) => prev.map((p) => (p.id === linkedPayment.id ? updatedPaymentRecord! : p)));
        }

        if (isVerifiedStaff && updatedOrderRecord && data.verificationRecord) {
          txVerifyManualPayment({
            submission: verifiedSub,
            verificationRecord: data.verificationRecord,
            order: updatedOrderRecord,
            payment: updatedPaymentRecord,
            movements: deductionMovements,
          })
            .then((res) => {
              if (res?.committedStocks) applyCommittedStocks(res.committedStocks);
            })
            .catch((err) => console.error('Firestore txVerifyManualPayment warning:', err));
        }

        appendAudit(
          'Manually verified mobile payment receipt',
          'payment_verifications',
          verifiedSub.orderNumber,
          `${verifiedSub.paymentMethod.toUpperCase()} · TrxID ${verifiedSub.transactionId} · ৳${verifiedSub.submittedAmount} confirmed by ${actor}`
        );
        pushToast(data.message || `Payment verified for ${verifiedSub.orderNumber}.`);
        void (async () => {
          try {
            const resp = await fetch('/api/notifications/event', {
              method: 'POST',
              headers: await getAuthHeaders(),
              body: JSON.stringify({
                eventType: 'payment_received',
                title: `Payment Verified (${verifiedSub.orderNumber})`,
                message: `${verifiedSub.paymentMethod.toUpperCase()} payment ৳${verifiedSub.submittedAmount} verified (${verifiedSub.transactionId})`,
                targetModule: 'payments',
                targetSubmenu: 'history',
                entityId: verifiedSub.orderId,
                sendTelegram: true,
              }),
            });
            const d = resp.ok ? ((await resp.json()) as { item?: AdminNotificationItem }) : null;
            if (d?.item) setNotificationFeed((prev) => [d.item!, ...prev].slice(0, 120));
          } catch {
            // Non-blocking
          }
        })();
        return { ok: true, alreadyVerified: false, message: data.message };
      } catch {
        const err = 'Unable to reach verification server.';
        pushToast(err, 'error');
        return { ok: false, error: err };
      } finally {
        verifyingSubmissionIdsRef.current.delete(paymentSubmissionId);
      }
    },
    [orders, products, payments, firebaseUser, activeAdminRole, isVerifiedStaff, getAuthHeaders, applyCommittedStocks, appendAudit, pushToast]
  );

  const rejectManualPaymentSubmission: StoreContextValue['rejectManualPaymentSubmission'] = useCallback(
    async ({ paymentSubmissionId, rejectionReason }) => {
      try {
        const resp = await fetch('/api/manual-payments/reject', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            paymentSubmissionId,
            adminId: firebaseUser?.uid || activeAdminRole || 'admin',
            adminEmail: firebaseUser?.email || `${activeAdminRole || 'admin'}@orliva.demo`,
            adminRole: activeAdminRole || '',
            rejectionReason,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          code?: string;
          message?: string;
          error?: string;
          shouldReleaseReservedStock?: boolean;
          submission?: PaymentSubmission;
          verificationRecord?: PaymentVerificationRecord;
        };

        if (!resp.ok || !data.ok || !data.submission) {
          const errMsg = data.message || data.error || 'Could not reject payment submission.';
          pushToast(errMsg, 'error');
          return { ok: false, error: errMsg };
        }

        const rejectedSub = data.submission;
        const nowIso = rejectedSub.rejectedAt || new Date().toISOString();
        const actor = firebaseUser?.email || activeAdminRole || 'super_admin';

        setPaymentSubmissions((prev) =>
          prev.map((s) => (s.paymentSubmissionId === rejectedSub.paymentSubmissionId ? rejectedSub : s))
        );
        if (data.verificationRecord) {
          setPaymentVerifications((prev) => [data.verificationRecord!, ...prev]);
        }

        const targetOrder = orders.find(
          (o) => o.id === rejectedSub.orderId || o.paymentSubmissionId === rejectedSub.paymentSubmissionId
        );
        const restoreMovements: StockMovement[] = [];
        let updatedProducts = [...products];
        let updatedOrderRecord: Order | undefined;
        let updatedPaymentRecord: PaymentRecord | undefined;

        if (targetOrder) {
          if (data.shouldReleaseReservedStock && targetOrder.stockDeducted && !targetOrder.stockFinalized) {
            for (const item of targetOrder.items) {
              const idx = updatedProducts.findIndex((p) => p.id === item.productId);
              if (idx >= 0) {
                const res = restoreStockForOrder(
                  updatedProducts[idx],
                  item.quantity,
                  targetOrder.orderNumber,
                  'cancel_restore',
                  actor,
                  nowIso
                );
                if (res.ok && res.updatedProduct && res.movement) {
                  updatedProducts[idx] = res.updatedProduct;
                  restoreMovements.push({
                    ...res.movement,
                    reason: `Reserved stock released after manual payment rejection (${targetOrder.orderNumber})`,
                  });
                }
              }
            }
          }

          const isAdvanceReject =
            targetOrder.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
            Boolean(targetOrder.advancePaymentRequired);

          updatedOrderRecord = {
            ...targetOrder,
            paymentStatus: 'rejected',
            advancePaymentStatus: isAdvanceReject ? 'rejected' : targetOrder.advancePaymentStatus,
            advancePaidAmount: isAdvanceReject ? 0 : targetOrder.advancePaidAmount,
            remainingCODAmount: isAdvanceReject ? targetOrder.totalAmount : targetOrder.remainingCODAmount,
            status: 'payment_failed',
            stockDeducted: restoreMovements.length > 0 ? false : targetOrder.stockDeducted,
            stockReserved: false,
            stockFinalized: false,
            updatedAt: nowIso,
            activityLog: [
              ...targetOrder.activityLog,
              {
                timestamp: nowIso,
                actor,
                action: `Payment REJECTED (TrxID: ${rejectedSub.transactionId})`,
                note: `Reason: ${rejectedSub.rejectionReason}${restoreMovements.length > 0 ? ' · Reserved stock released' : ''}`,
              },
            ],
          };

          if (restoreMovements.length > 0) {
            setProducts(updatedProducts);
            setStockMovements((prev) => [...restoreMovements, ...prev]);
          }
          setOrders((prev) => prev.map((o) => (o.id === targetOrder.id ? updatedOrderRecord! : o)));
        }

        const linkedPayment = payments.find((p) => p.orderId === rejectedSub.orderId);
        if (linkedPayment) {
          updatedPaymentRecord = { ...linkedPayment, status: 'rejected', updatedAt: nowIso };
          setPayments((prev) => prev.map((p) => (p.id === linkedPayment.id ? updatedPaymentRecord! : p)));
        }

        if (isVerifiedStaff && updatedOrderRecord && data.verificationRecord) {
          txRejectManualPayment({
            submission: rejectedSub,
            verificationRecord: data.verificationRecord,
            order: updatedOrderRecord,
            payment: updatedPaymentRecord,
            movements: restoreMovements,
          })
            .then((res) => {
              if (res?.committedStocks) applyCommittedStocks(res.committedStocks);
            })
            .catch((err) => console.error('Firestore txRejectManualPayment warning:', err));
        }

        appendAudit(
          'Rejected manual mobile payment submission',
          'payment_verifications',
          rejectedSub.orderNumber,
          `TrxID ${rejectedSub.transactionId} · Reason: ${rejectedSub.rejectionReason}`
        );
        pushToast(data.message || `Payment rejected for ${rejectedSub.orderNumber}.`, 'info');
        return { ok: true, message: data.message };
      } catch {
        const err = 'Unable to reach server to reject payment.';
        pushToast(err, 'error');
        return { ok: false, error: err };
      }
    },
    [orders, products, payments, firebaseUser, activeAdminRole, isVerifiedStaff, getAuthHeaders, applyCommittedStocks, appendAudit, pushToast]
  );

  // Sync a server-verified payment transaction into orders, inventory, and payment ledger
  const applyVerifiedTransactionState = useCallback(
    (txRecord: PaymentTransaction) => {
      const nowIso = new Date().toISOString();
      setPaymentTransactions((prev) => {
        const exists = prev.some((t) => t.paymentId === txRecord.paymentId);
        return exists
          ? prev.map((t) => (t.paymentId === txRecord.paymentId ? txRecord : t))
          : [txRecord, ...prev];
      });

      const matchingOrder = orders.find(
        (o) => o.id === txRecord.orderId || o.paymentId === txRecord.paymentId || o.orderNumber === txRecord.orderNumber
      );

      if (matchingOrder) {
        const nextOrderStatus: OrderStatus =
          txRecord.paymentStatus === 'paid' &&
          (matchingOrder.status === 'awaiting_payment' || matchingOrder.status === 'new' || matchingOrder.status === 'payment_failed')
            ? 'confirmed'
            : txRecord.paymentStatus === 'failed' || txRecord.paymentStatus === 'expired'
              ? 'payment_failed'
              : txRecord.paymentStatus === 'cancelled'
                ? 'cancelled'
                : matchingOrder.status;

        let nextStockDeducted = Boolean(matchingOrder.stockDeducted);
        const addedMovements: StockMovement[] = [];
        const updatedProductsMap = new Map(products.map((p) => [p.id, p]));

        // Deduct stock once upon genuine server-verified payment confirmation
        if (txRecord.paymentStatus === 'paid' && !nextStockDeducted) {
          for (const item of matchingOrder.items) {
            const prod = updatedProductsMap.get(item.productId);
            if (prod && prod.currentStock >= item.quantity) {
              const res = deductStockForOrder(prod, item.quantity, matchingOrder.orderNumber, 'Verified Payment System', {
                nowIso,
              });
              if (res.ok && res.updatedProduct && res.movement) {
                updatedProductsMap.set(prod.id, res.updatedProduct);
                addedMovements.push(res.movement);
              }
            }
          }
          nextStockDeducted = true;
          if (addedMovements.length > 0) {
            setProducts(Array.from(updatedProductsMap.values()));
            setStockMovements((prev) => [...addedMovements, ...prev]);
          }
          setCart([]);
        }

        const updatedOrder: Order = {
          ...matchingOrder,
          status: nextOrderStatus,
          paymentStatus: txRecord.paymentStatus,
          verifiedTransactionId: txRecord.transactionId || matchingOrder.verifiedTransactionId,
          paidAt: txRecord.verifiedAt || matchingOrder.paidAt,
          stockDeducted: nextStockDeducted,
          stockReserved: txRecord.paymentStatus === 'paid' ? false : matchingOrder.stockReserved,
          stockFinalized: txRecord.paymentStatus === 'paid' ? true : matchingOrder.stockFinalized,
          updatedAt: nowIso,
          activityLog: [
            ...matchingOrder.activityLog,
            {
              timestamp: nowIso,
              actor: 'Payment Verification Server',
              action: `Payment status verified as ${txRecord.paymentStatus.toUpperCase()}`,
              ...(txRecord.transactionId || txRecord.investigationReason
                ? {
                    note: txRecord.transactionId
                      ? `Gateway TrxID: ${txRecord.transactionId}`
                      : txRecord.investigationReason,
                  }
                : {}),
            },
          ],
        };

        setOrders((prev) => prev.map((o) => (o.id === matchingOrder.id ? updatedOrder : o)));

        const matchingPayment = payments.find((p) => p.orderId === matchingOrder.id);
        let updatedPayment: PaymentRecord | undefined;
        if (matchingPayment) {
          updatedPayment = {
            ...matchingPayment,
            status: txRecord.paymentStatus,
            transactionId: txRecord.transactionId || matchingPayment.transactionId,
            updatedAt: nowIso,
          };
          setPayments((prev) => prev.map((p) => (p.id === matchingPayment.id ? updatedPayment! : p)));
        }

        if (isVerifiedStaff) {
          txConfirmVerifiedPayment({
            transaction: txRecord,
            order: updatedOrder,
            payment: updatedPayment,
            movements: addedMovements,
          })
            .then((res) => {
              if (res?.committedStocks) applyCommittedStocks(res.committedStocks);
            })
            .catch((err) => console.error('Firestore verified payment sync warning:', err));
        }
      }
    },
    [orders, products, payments, isVerifiedStaff, applyCommittedStocks]
  );

  const syncPaymentStatusFromServer: StoreContextValue['syncPaymentStatusFromServer'] = useCallback(
    async (paymentId: string) => {
      try {
        const resp = await fetch(`/api/payments/status/${encodeURIComponent(paymentId)}`);
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          verified?: boolean;
          transaction?: PaymentTransaction;
          error?: string;
        };
        if (!resp.ok || !data.transaction) {
          return {
            ok: false,
            verified: false,
            error: data.error || 'Payment transaction could not be verified on the server.',
          };
        }
        applyVerifiedTransactionState(data.transaction);
        return {
          ok: true,
          verified: Boolean(data.verified),
          transaction: data.transaction,
        };
      } catch {
        return {
          ok: false,
          verified: false,
          error: 'Unable to contact payment verification server.',
        };
      }
    },
    [applyVerifiedTransactionState]
  );

  const verifyPaymentWithServer: StoreContextValue['verifyPaymentWithServer'] = useCallback(
    async (paymentId: string) => {
      try {
        const resp = await fetch('/api/payments/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paymentId }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          verified?: boolean;
          transaction?: PaymentTransaction;
          message?: string;
          error?: string;
        };
        if (data.transaction) {
          applyVerifiedTransactionState(data.transaction);
        }
        return {
          ok: Boolean(resp.ok && data.ok),
          verified: Boolean(data.verified),
          transaction: data.transaction,
          message: data.message,
          error: data.error,
        };
      } catch {
        return {
          ok: false,
          verified: false,
          error: 'Failed to reach payment verification endpoint.',
        };
      }
    },
    [applyVerifiedTransactionState]
  );

  const cancelPendingPayment: StoreContextValue['cancelPendingPayment'] = useCallback(
    async (paymentId: string, reason?: string, explicitOrderNumber?: string) => {
      try {
        const matchedTx = paymentTransactions.find((t) => t.paymentId === paymentId);
        const matchedOrder = orders.find(
          (o) => o.paymentId === paymentId || (explicitOrderNumber && o.orderNumber === explicitOrderNumber)
        );
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (firebaseUser) {
          try {
            const idToken = await firebaseUser.getIdToken();
            if (idToken) headers.Authorization = `Bearer ${idToken}`;
          } catch {}
        }
        let cancelToken: string | undefined;
        try {
          cancelToken = sessionStorage.getItem(`orliva_payment_cancel_token:${paymentId}`) || undefined;
        } catch {}
        const resp = await fetch('/api/payments/cancel', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            paymentId,
            reason,
            cancelToken,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          transaction?: PaymentTransaction;
          error?: string;
        };
        if (!resp.ok || !data.transaction) {
          return { ok: false, error: data.error || 'Unable to cancel payment session.' };
        }
        applyVerifiedTransactionState(data.transaction);
        pushToast('Unpaid payment session marked as cancelled.', 'info');
        return { ok: true, transaction: data.transaction };
      } catch {
        return { ok: false, error: 'Unable to reach payment cancellation endpoint.' };
      }
    },
    [applyVerifiedTransactionState, firebaseUser, orders, paymentTransactions, pushToast]
  );

  const updatePaymentGatewayConfig: StoreContextValue['updatePaymentGatewayConfig'] = useCallback(
    async (gatewayId, patch) => {
      try {
        const resp = await fetch('/api/payments/gateways/settings', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            gatewayId,
            ...patch,
            updatedBy: firebaseUser?.email || activeAdminRole || 'super_admin',
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          gateways?: PaymentGatewayRuntimeStatus[];
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          const msg = data.error || 'Failed to update payment gateway settings.';
          pushToast(msg, 'error');
          return { ok: false, error: msg };
        }
        if (Array.isArray(data.gateways)) {
          setPaymentGatewayStatuses(data.gateways);
        }
        const updatedGateway = data.gateways?.find((g) => g.id === gatewayId);
        if (isVerifiedStaff && activeAdminRole === 'super_admin' && updatedGateway) {
          fsSavePaymentGatewaySetting({
            id: gatewayId,
            enabled: updatedGateway.enabled,
            mode: updatedGateway.mode,
            merchantLabel: updatedGateway.merchantIdMasked || updatedGateway.name,
            updatedBy: firebaseUser?.email || 'super_admin',
          }).catch((err) => console.error('Firestore payment gateway settings warning:', err));
        }
        appendAudit(
          'Updated payment gateway settings',
          'payment_gateway_settings',
          gatewayId,
          `Enabled: ${updatedGateway?.enabled ?? patch.enabled}, Mode: ${updatedGateway?.mode ?? patch.mode}`
        );
        pushToast(`Saved ${gatewayId.toUpperCase()} payment gateway settings.`);
        return { ok: true };
      } catch {
        const msg = 'Unable to reach payment gateway configuration endpoint.';
        pushToast(msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [firebaseUser, activeAdminRole, isVerifiedStaff, getAuthHeaders, appendAudit, pushToast]
  );

  const testPaymentGateway: StoreContextValue['testPaymentGateway'] = useCallback(
    async (gatewayId) => {
      try {
        const resp = await fetch('/api/payments/gateways/test-connection', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({ gatewayId }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          configured?: boolean;
          connected?: boolean;
          mode?: 'sandbox' | 'production';
          message?: string;
          missingKeys?: string[];
          error?: string;
        };
        const result = {
          ok: Boolean(resp.ok && data.ok),
          configured: Boolean(data.configured),
          connected: Boolean(data.connected),
          mode: data.mode || 'sandbox',
          message: data.message || data.error || 'Payment gateway test failed.',
          missingKeys: data.missingKeys,
        };
        pushToast(result.message, result.connected ? 'success' : 'info');
        return result;
      } catch {
        const msg = 'Unable to contact payment gateway test endpoint.';
        pushToast(msg, 'error');
        return { ok: false, configured: false, connected: false, mode: 'sandbox', message: msg };
      }
    },
    [getAuthHeaders, pushToast]
  );

  const reconcilePaymentTransaction: StoreContextValue['reconcilePaymentTransaction'] = useCallback(
    async ({ paymentId, nextStatus, reason, settlementRef }) => {
      const cleanReason = reason.trim();
      const cleanRef = settlementRef.trim();
      if (cleanReason.length < 8) {
        return { ok: false, error: 'Provide an audit reason of at least 8 characters.' };
      }
      if (cleanRef.length < 3) {
        return { ok: false, error: 'Provide a valid settlement or gateway reference ID.' };
      }

      const actor = firebaseUser?.email || activeAdminRole || 'super_admin';
      try {
        const resp = await fetch('/api/payments/reconcile', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({ paymentId, nextStatus, reason: cleanReason, settlementRef: cleanRef, actor }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          transaction?: PaymentTransaction;
          error?: string;
        };

        if (resp.ok && data.ok && data.transaction) {
          applyVerifiedTransactionState(data.transaction);
          appendAudit(
            'Manual payment reconciliation',
            'payment_transactions',
            paymentId,
            `Status -> ${nextStatus} · Ref: ${cleanRef} · Reason: ${cleanReason}`
          );
          pushToast(`Payment ${paymentId} manually reconciled to ${nextStatus.toUpperCase()}.`);
          return { ok: true };
        }

        // If record only exists in local demo/Firestore (not in fresh server memory), apply auditable local/Firestore update
        if (resp.status === 404) {
          const existingTx = paymentTransactions.find((t) => t.paymentId === paymentId);
          if (!existingTx) {
            return { ok: false, error: 'Payment transaction record not found.' };
          }
          const nowIso = new Date().toISOString();
          const updatedTx: PaymentTransaction = {
            ...existingTx,
            paymentStatus: nextStatus,
            orderStatus: resolveOrderStatusForPayment(nextStatus, existingTx.method),
            transactionId: cleanRef,
            verifiedAmount: nextStatus === 'paid' ? existingTx.requestedAmount : existingTx.verifiedAmount,
            verifiedAt: nextStatus === 'paid' ? nowIso : existingTx.verifiedAt,
            completedAt: nextStatus === 'paid' ? nowIso : existingTx.completedAt,
            reconciledManually: true,
            reconciliationReason: cleanReason,
            settlementRef: cleanRef,
            reconciledBy: actor,
            flaggedForInvestigation: false,
            updatedAt: nowIso,
            verificationLogs: [
              ...existingTx.verificationLogs,
              {
                timestamp: nowIso,
                source: 'manual_reconcile',
                outcome: nextStatus === 'paid' ? 'verified' : 'info',
                message: `Manual admin reconciliation to ${nextStatus.toUpperCase()} by ${actor} · Ref: ${cleanRef} · Reason: ${cleanReason}`,
              },
            ],
          };
          applyVerifiedTransactionState(updatedTx);
          appendAudit(
            'Manual payment reconciliation',
            'payment_transactions',
            paymentId,
            `Status -> ${nextStatus} · Ref: ${cleanRef} · Reason: ${cleanReason}`
          );
          pushToast(`Payment ${paymentId} manually reconciled to ${nextStatus.toUpperCase()}.`);
          return { ok: true };
        }

        const errMsg = data.error || 'Manual reconciliation failed.';
        pushToast(errMsg, 'error');
        return { ok: false, error: errMsg };
      } catch {
        const msg = 'Unable to reach reconciliation endpoint.';
        pushToast(msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [firebaseUser, activeAdminRole, paymentTransactions, getAuthHeaders, applyVerifiedTransactionState, appendAudit, pushToast]
  );

  // Authenticity Verification (checks active MySQL API or Firestore lookup)
  const verifyProductCode = useCallback(
    async (rawCode: string): Promise<VerificationResult> => {
      const nowIso = new Date().toISOString();
      const cleaned = rawCode.trim().toUpperCase();
      if (runtimeModeRef.current === 'mysql') {
        try {
          const resp = await independentFetch('/api/verify-serial', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: cleaned }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            valid?: boolean;
            message?: string;
            code?: VerificationCode;
          };
          if (!data.valid || !data.code) {
            return {
              status: 'invalid',
              message: data.message || 'No authentic ORLIVA product matched this serial code.',
              disclaimer: VERIFICATION_DISCLAIMER,
            };
          }
          const vc = data.code;
          setVerificationCodes((prev) =>
            prev.some((c) => c.id === vc.id) ? prev.map((c) => (c.id === vc.id ? vc : c)) : [vc, ...prev]
          );
          return {
            status: vc.scanCount === 1 ? 'verified_first' : 'verified_duplicate',
            message:
              vc.scanCount === 1
                ? `Authentic ${vc.productName} verified (First scan).`
                : `Serial verified (${vc.scanCount} scans recorded).`,
            disclaimer: VERIFICATION_DISCLAIMER,
            record: vc,
            updatedRecord: vc,
          };
        } catch {
          return {
            status: 'invalid',
            message: 'Verification service temporarily unavailable.',
            disclaimer: VERIFICATION_DISCLAIMER,
          };
        }
      }
      let pool = verificationCodes;
      const inLocal = verificationCodes.some((c) => c.code.toUpperCase() === cleaned);
      if (!inLocal && cleaned) {
        const remoteRecord = await fsGetVerificationCode(cleaned);
        if (remoteRecord) {
          pool = [remoteRecord, ...verificationCodes];
          setVerificationCodes((prev) =>
            prev.some((c) => c.id === remoteRecord.id) ? prev : [remoteRecord, ...prev]
          );
        }
      }
      const result = evaluateVerificationScan(pool, cleaned, nowIso);
      if (result.updatedRecord) {
        setVerificationCodes((prev) =>
          prev.some((c) => c.id === result.updatedRecord!.id)
            ? prev.map((c) => (c.id === result.updatedRecord!.id ? result.updatedRecord! : c))
            : [result.updatedRecord!, ...prev]
        );
        if (firebaseUser?.emailVerified) {
          txRecordVerificationScan(result.updatedRecord).catch((err) => {
            console.error('Firestore verification scan warning:', err);
          });
        }
      }
      return result;
    },
    [verificationCodes, firebaseUser]
  );

  const submitReview = useCallback(
    (productId: string, authorName: string, rating: number, comment: string) => {
      const nowIso = new Date().toISOString();
      const rev: ProductReview = {
        id: `rev-${Date.now()}`,
        productId,
        userId: firebaseUser?.uid || 'demo-user',
        authorName: authorName.trim(),
        rating,
        comment: comment.trim(),
        approved: true,
        createdAt: nowIso,
      };
      setReviews((prev) => [rev, ...prev]);
      setProducts((prev) =>
        prev.map((p) => {
          if (p.id !== productId) return p;
          const nextCount = p.reviewCount + 1;
          const nextRating = Number(((p.rating * p.reviewCount + rating) / nextCount).toFixed(1));
          return { ...p, reviewCount: nextCount, rating: nextRating };
        })
      );
      if (firebaseUser?.emailVerified) {
        fsCreateReview(rev).catch((err) => console.error('Firestore submitReview warning:', err));
      }
      pushToast('Thank you! Your product review has been published.');
    },
    [firebaseUser, pushToast]
  );

  const submitReturnRequest = useCallback(
    (orderId: string, orderNumber: string, type: 'return' | 'exchange', reason: string) => {
      const req: ReturnRequest = {
        id: `ret-${Date.now()}`,
        orderId,
        orderNumber,
        userId: firebaseUser?.uid || 'demo-user',
        type,
        reason: reason.trim(),
        status: 'pending',
        createdAt: new Date().toISOString(),
      };
      setReturnRequests((prev) => [req, ...prev]);
      if (firebaseUser?.emailVerified) {
        fsCreateReturnRequest(req).catch((err) => console.error('Firestore submitReturnRequest warning:', err));
      }
      pushToast(`${type === 'return' ? 'Return' : 'Exchange'} request submitted for ${orderNumber}.`);
    },
    [firebaseUser, pushToast]
  );

  // Admin: Product CRUD, Stock-In & Stock-Out/Adjustment (Atomic Transactions)
  const saveProduct = useCallback(
    async (
      product: Product,
      options?: { stockAdjustmentReason?: string }
    ): Promise<{ ok: boolean; error?: string; product?: Product }> => {
      if (product.name.trim().length < 2) {
        return { ok: false, error: 'Product name must be at least 2 characters.' };
      }
      if (product.sku.trim().length < 2) {
        return { ok: false, error: 'SKU must be at least 2 characters.' };
      }
      if (product.sellingPrice < 0 || product.purchasePrice < 0 || product.regularPrice < 0) {
        return { ok: false, error: 'Prices cannot be negative.' };
      }
      const parsedStock = Math.round(Number(product.currentStock));
      if (!Number.isFinite(parsedStock) || parsedStock < 0) {
        return { ok: false, error: 'Physical stock must be a valid non-negative integer.' };
      }
      const duplicateSku = products.some(
        (p) => p.id !== product.id && p.sku.toUpperCase() === product.sku.trim().toUpperCase()
      );
      if (duplicateSku) {
        return { ok: false, error: `SKU "${product.sku.trim().toUpperCase()}" already exists in catalog.` };
      }

      const nowIso = new Date().toISOString();
      const existing = products.find((p) => p.id === product.id);
      const isNew = !existing;
      const stockChanged = !isNew && Boolean(existing) && existing!.currentStock !== parsedStock;
      const actor = firebaseUser?.email || activeAdminRole || 'staff';
      const englishChanged = existing
        ? existing.name !== product.name ||
          (existing.title || '') !== (product.title || '') ||
          (existing.tags || []).join(',') !== (product.tags || []).join(',') ||
          existing.description !== product.description ||
          (existing.shortDescription || '') !== (product.shortDescription || '') ||
          (existing.aboutProduct || '') !== (product.aboutProduct || '') ||
          existing.benefits !== product.benefits ||
          (existing.features || '') !== (product.features || '') ||
          existing.howToUse !== product.howToUse ||
          (existing.importantNotes || '') !== (product.importantNotes || '') ||
          existing.ingredients !== product.ingredients ||
          (existing.ingredientBenefits || '') !== (product.ingredientBenefits || '') ||
          (existing.whyChooseThis || '') !== (product.whyChooseThis || '') ||
          (existing.suitability?.skinType || '') !== (product.suitability?.skinType || '') ||
          (existing.suitability?.hairType || '') !== (product.suitability?.hairType || '')
        : false;
      const approvalUnchanged =
        existing?.translationStatus === 'approved' &&
        product.translationStatus === 'approved' &&
        product.translationUpdatedAt === existing.translationUpdatedAt;

      let nextProd = normalizeProductRecord({
        ...product,
        sku: product.sku.trim().toUpperCase(),
        currentStock: parsedStock,
        rating: !isNew && existing ? existing.rating : product.rating,
        reviewCount: !isNew && existing ? existing.reviewCount : product.reviewCount,
        createdAt: !isNew && existing ? existing.createdAt : product.createdAt,
        englishContentUpdatedAt: englishChanged || isNew ? nowIso : product.englishContentUpdatedAt,
        translationStatus:
          approvalUnchanged && englishChanged ? 'needs_review' : product.translationStatus,
        updatedAt: nowIso,
      });

      const isPlacementOnlyUpdate =
        !isNew &&
        Boolean(existing) &&
        !englishChanged &&
        !stockChanged &&
        existing!.sellingPrice === nextProd.sellingPrice &&
        existing!.regularPrice === nextProd.regularPrice &&
        existing!.purchasePrice === nextProd.purchasePrice &&
        existing!.minStockAlert === nextProd.minStockAlert &&
        existing!.sku === nextProd.sku &&
        existing!.imageUrl === nextProd.imageUrl &&
        JSON.stringify(existing!.gallery || []) === JSON.stringify(nextProd.gallery || []) &&
        (existing!.nameBn || '') === (nextProd.nameBn || '') &&
        (existing!.titleBn || '') === (nextProd.titleBn || '') &&
        (existing!.descriptionBn || '') === (nextProd.descriptionBn || '') &&
        (existing!.aboutProductBn || '') === (nextProd.aboutProductBn || '') &&
        (existing!.benefitsBn || '') === (nextProd.benefitsBn || '') &&
        (existing!.featuresBn || '') === (nextProd.featuresBn || '') &&
        (existing!.howToUseBn || '') === (nextProd.howToUseBn || '') &&
        (existing!.importantNotesBn || '') === (nextProd.importantNotesBn || '') &&
        (existing!.ingredientsBn || '') === (nextProd.ingredientsBn || '') &&
        (existing!.ingredientBenefitsBn || '') === (nextProd.ingredientBenefitsBn || '') &&
        (existing!.whyChooseThisBn || '') === (nextProd.whyChooseThisBn || '') &&
        (existing!.featured !== nextProd.featured ||
          existing!.trending !== nextProd.trending ||
          existing!.bestSeller !== nextProd.bestSeller ||
          existing!.newArrival !== nextProd.newArrival);

      let recordedMovement: StockMovement | null = null;

      if (runtimeModeRef.current === 'mysql' && isVerifiedStaff) {
        try {
          const resp = await independentFetch('/api/admin/mysql/products', {
            method: 'POST',
            headers: await getAuthHeaders(),
            body: JSON.stringify({
              product: nextProd,
              stockAdjustmentReason: options?.stockAdjustmentReason,
            }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            ok?: boolean;
            product?: Product;
            error?: string;
          };
          if (!resp.ok || !data.ok || !data.product) {
            const msg = data.error || 'Could not save product to MySQL database.';
            pushToast(msg, 'error');
            return { ok: false, error: msg };
          }
          nextProd = normalizeProductRecord(data.product);
          productCostingMapRef.current[nextProd.id] = {
            purchasePrice: nextProd.purchasePrice,
            supplierName: nextProd.supplierName,
          };
        } catch {
          const msg = 'Unable to reach MySQL server to save product.';
          pushToast(msg, 'error');
          return { ok: false, error: msg };
        }
      } else if (isVerifiedStaff) {
        if (quotaExhaustedRef.current || isFirestoreWriteQuotaExhausted()) {
          const msg = getFirestoreFriendlyErrorMessage(
            new Error('resource-exhausted'),
            'Daily Firestore free-tier write quota exceeded.'
          );
          pushToast(msg, 'error');
          return { ok: false, error: msg };
        }
        try {
          if (isPlacementOnlyUpdate) {
            await fsUpdateProductFlags(nextProd.id, {
              featured: nextProd.featured,
              trending: nextProd.trending,
              bestSeller: nextProd.bestSeller,
              newArrival: nextProd.newArrival,
            });
          } else {
            const saved = await fsSaveProduct(nextProd, isNew, {
              stockAuditReason: options?.stockAdjustmentReason,
            });
            nextProd = { ...nextProd, currentStock: saved.savedStock };
            recordedMovement = saved.movement ?? null;
          }
          productCostingMapRef.current[nextProd.id] = {
            purchasePrice: nextProd.purchasePrice,
            supplierName: nextProd.supplierName,
          };
        } catch (err) {
          const isQuotaErr = isFirestoreQuotaExceededError(err);
          if (isQuotaErr) {
            quotaExhaustedRef.current = true;
            markFirestoreWriteQuotaExhausted(err);
          } else {
            console.error('Firestore saveProduct error:', err);
          }
          const msg = getFirestoreFriendlyErrorMessage(
            err,
            'Could not persist product changes to Firestore. Please retry.'
          );
          pushToast(msg, 'error');
          return { ok: false, error: msg };
        }
      } else if (stockChanged && existing) {
        const localRec = applyPhysicalStockReconciliation(existing, {
          targetPhysicalStock: parsedStock,
          reason: options?.stockAdjustmentReason || 'Physical stock updated from Product Edit form',
          performedBy: actor,
          nowIso,
        });
        if (localRec.ok && localRec.movement) {
          recordedMovement = localRec.movement;
        }
      }

      setProducts((prev) =>
        isNew ? [nextProd, ...prev] : prev.map((p) => (p.id === product.id ? nextProd : p))
      );
      if (recordedMovement) {
        setStockMovements((prev) => [recordedMovement!, ...prev]);
      }
      appendAudit(
        isNew ? 'Created product' : stockChanged ? 'Updated product & physical stock' : 'Updated product',
        'products',
        nextProd.id,
        `${nextProd.sku} — ${nextProd.name}${stockChanged && existing ? ` (Physical Stock: ${existing.currentStock} → ${nextProd.currentStock})` : ''}`
      );
      pushToast(
        `${isNew ? 'Added' : 'Updated'} ${nextProd.name}${stockChanged ? ` · Physical stock now ${nextProd.currentStock}` : ''}.`
      );
      return { ok: true, product: nextProd };
    },
    [products, firebaseUser, activeAdminRole, isVerifiedStaff, appendAudit, pushToast]
  );

  const migrateExistingProductsBilingualData = useCallback(async (): Promise<{
    ok: boolean;
    updatedCount: number;
    error?: string;
  }> => {
    const seedById = new Map(INITIAL_PRODUCTS.map((item) => [item.id, item]));
    const migrated = products.map((existing) => {
      const seed = seedById.get(existing.id);
      if (!seed) return normalizeProductRecord(existing);
      return normalizeProductRecord({
        ...existing,
        nameBn: existing.nameBn?.trim() || seed.nameBn,
        nameI18n: {
          en: existing.nameI18n?.en?.trim() || existing.name || seed.name,
          bn: existing.nameI18n?.bn?.trim() || existing.nameBn?.trim() || seed.nameBn,
        },
        title: existing.title?.trim() || seed.title,
        titleBn: existing.titleBn?.trim() || seed.titleBn,
        titleI18n: {
          en: existing.titleI18n?.en?.trim() || existing.title?.trim() || seed.title || '',
          bn: existing.titleI18n?.bn?.trim() || existing.titleBn?.trim() || seed.titleBn || '',
        },
        tags: existing.tags && existing.tags.length > 0 ? existing.tags : seed.tags,
        tagsBn: existing.tagsBn && existing.tagsBn.length > 0 ? existing.tagsBn : seed.tagsBn,
        tagsI18n: {
          en:
            existing.tagsI18n?.en && existing.tagsI18n.en.length > 0
              ? existing.tagsI18n.en
              : existing.tags && existing.tags.length > 0
                ? existing.tags
                : seed.tags || [],
          bn:
            existing.tagsI18n?.bn && existing.tagsI18n.bn.length > 0
              ? existing.tagsI18n.bn
              : existing.tagsBn && existing.tagsBn.length > 0
                ? existing.tagsBn
                : seed.tagsBn || [],
        },
        shortDescription: existing.shortDescription?.trim() || seed.shortDescription,
        shortDescriptionBn: existing.shortDescriptionBn?.trim() || seed.shortDescriptionBn,
        description: existing.description?.trim() || seed.description,
        descriptionBn: existing.descriptionBn?.trim() || seed.descriptionBn,
        ingredients: existing.ingredients?.trim() || seed.ingredients,
        ingredientsBn: existing.ingredientsBn?.trim() || seed.ingredientsBn,
        benefits: existing.benefits?.trim() || seed.benefits,
        benefitsBn: existing.benefitsBn?.trim() || seed.benefitsBn,
        howToUse: existing.howToUse?.trim() || seed.howToUse,
        howToUseBn: existing.howToUseBn?.trim() || seed.howToUseBn,
        importantNotes:
          existing.importantNotes?.trim() ||
          existing.usageInstructions?.en?.importantNotes?.trim() ||
          seed.usageInstructions?.en?.importantNotes ||
          '',
        importantNotesBn:
          existing.importantNotesBn?.trim() ||
          existing.usageInstructions?.bn?.importantNotes?.trim() ||
          seed.usageInstructions?.bn?.importantNotes ||
          '',
        suitability: existing.suitability || seed.suitability,
        usageInstructions: existing.usageInstructions || seed.usageInstructions,
      });
    });

    let updatedCount = 0;
    if (isVerifiedStaff) {
      if (quotaExhaustedRef.current || isFirestoreWriteQuotaExhausted()) {
        const msg = getFirestoreFriendlyErrorMessage(
          new Error('resource-exhausted'),
          'Daily Firestore free-tier write quota exceeded.'
        );
        pushToast(msg, 'error');
        return { ok: false, updatedCount: 0, error: msg };
      }
      try {
        updatedCount = await fsMigrateProductBilingualFields(migrated);
      } catch (err) {
        if (isFirestoreQuotaExceededError(err)) {
          quotaExhaustedRef.current = true;
          markFirestoreWriteQuotaExhausted(err);
        }
        const msg = getFirestoreFriendlyErrorMessage(err, 'Could not sync bilingual fields to Firestore.');
        pushToast(msg, 'error');
        return { ok: false, updatedCount: 0, error: msg };
      }
    }

    setProducts(migrated);
    if (updatedCount > 0) {
      appendAudit(
        'Synced bilingual schema & translations on existing inventory products',
        'products',
        'catalog_migration',
        `${updatedCount} existing product(s) updated without duplicates`
      );
      pushToast(`Synced bilingual product data for ${updatedCount} existing product(s).`);
    } else {
      pushToast('All existing products are already up-to-date.', 'info');
    }
    return { ok: true, updatedCount };
  }, [products, isVerifiedStaff, appendAudit, pushToast]);

  const deleteProduct = useCallback(
    (productId: string) => {
      const target = products.find((p) => p.id === productId);
      if (!target) return;
      setProducts((prev) => prev.filter((p) => p.id !== productId));
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('deleteProduct', () => fsDeleteProduct(productId));
      }
      appendAudit('Deleted product', 'products', productId, `${target.sku} — ${target.name}`);
      pushToast(`Deleted ${target.name} from catalog.`, 'info');
    },
    [products, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const recordStockIn: StoreContextValue['recordStockIn'] = useCallback(
    async (params) => {
      const target = products.find((p) => p.id === params.productId);
      if (!target) return { ok: false, error: 'Selected product not found.' };
      const res = applyStockIn(target, {
        quantity: params.quantity,
        purchasePrice: params.purchasePrice,
        supplierName: params.supplierName,
        batchNumber: params.batchNumber,
        expiryDate: params.expiryDate,
        performedBy: firebaseUser?.email || activeAdminRole || 'staff',
      });
      if (!res.ok || !res.updatedProduct || !res.movement) {
        return { ok: false, error: res.error };
      }

      let finalProduct = res.updatedProduct;
      let finalMovement = res.movement;

      if (isVerifiedStaff) {
        if (quotaExhaustedRef.current || isFirestoreWriteQuotaExhausted()) {
          const msg = getFirestoreFriendlyErrorMessage(
            new Error('resource-exhausted'),
            'Daily Firestore free-tier write quota exceeded.'
          );
          pushToast(msg, 'error');
          return { ok: false, error: msg };
        }
        try {
          const committed = await txStockMutation({ product: finalProduct, movement: finalMovement });
          finalProduct = { ...finalProduct, currentStock: committed.newStock };
          finalMovement = committed.movement;
          productCostingMapRef.current[finalProduct.id] = {
            purchasePrice: finalProduct.purchasePrice,
            supplierName: finalProduct.supplierName,
          };
        } catch (err) {
          if (isFirestoreQuotaExceededError(err)) {
            quotaExhaustedRef.current = true;
            markFirestoreWriteQuotaExhausted(err);
          }
          const msg = getFirestoreFriendlyErrorMessage(err, 'Failed to save Stock-In to Firestore.');
          pushToast(msg, 'error');
          return { ok: false, error: msg };
        }
      }

      setProducts((prev) => prev.map((p) => (p.id === target.id ? finalProduct : p)));
      setStockMovements((prev) => [finalMovement, ...prev]);
      appendAudit(
        'Recorded Stock-In',
        'stockMovements',
        finalMovement.id,
        `+${params.quantity} ${target.sku} (Batch ${params.batchNumber}) · Stock: ${finalMovement.previousStock} → ${finalProduct.currentStock}`
      );
      pushToast(`Stock-In saved: +${params.quantity} units added to ${target.name} (On Hand: ${finalProduct.currentStock}).`);
      return { ok: true, newStock: finalProduct.currentStock };
    },
    [products, firebaseUser, activeAdminRole, isVerifiedStaff, appendAudit, pushToast]
  );

  const recordStockOutOrAdjust: StoreContextValue['recordStockOutOrAdjust'] = useCallback(
    async (params) => {
      const target = products.find((p) => p.id === params.productId);
      if (!target) return { ok: false, error: 'Selected product not found.' };
      const canOverride = activeAdminRole === 'super_admin' && Boolean(params.allowNegativeOverride);
      const res = applyStockOutOrAdjust(target, {
        direction: params.direction,
        quantity: params.quantity,
        reason: params.reason,
        performedBy: firebaseUser?.email || activeAdminRole || 'staff',
        allowNegativeOverride: canOverride,
      });
      if (!res.ok || !res.updatedProduct || !res.movement) {
        return { ok: false, error: res.error };
      }

      let finalProduct = res.updatedProduct;
      let finalMovement = res.movement;

      if (isVerifiedStaff) {
        if (quotaExhaustedRef.current || isFirestoreWriteQuotaExhausted()) {
          const msg = getFirestoreFriendlyErrorMessage(
            new Error('resource-exhausted'),
            'Daily Firestore free-tier write quota exceeded.'
          );
          pushToast(msg, 'error');
          return { ok: false, error: msg };
        }
        try {
          const committed = await txStockMutation({ product: finalProduct, movement: finalMovement });
          finalProduct = { ...finalProduct, currentStock: committed.newStock };
          finalMovement = committed.movement;
        } catch (err) {
          if (isFirestoreQuotaExceededError(err)) {
            quotaExhaustedRef.current = true;
            markFirestoreWriteQuotaExhausted(err);
          }
          const msg = getFirestoreFriendlyErrorMessage(err, 'Failed to save stock adjustment to Firestore.');
          pushToast(msg, 'error');
          return { ok: false, error: msg };
        }
      }

      setProducts((prev) => prev.map((p) => (p.id === target.id ? finalProduct : p)));
      setStockMovements((prev) => [finalMovement, ...prev]);
      appendAudit(
        params.direction === 'out' ? 'Recorded Stock-Out / Adjustment' : 'Recorded Stock-In Adjustment',
        'stockMovements',
        finalMovement.id,
        `${finalMovement.quantityDelta > 0 ? '+' : ''}${finalMovement.quantityDelta} ${target.sku} — ${params.reason} · Stock: ${finalMovement.previousStock} → ${finalProduct.currentStock}`
      );
      pushToast(
        `Inventory adjusted: ${finalMovement.quantityDelta > 0 ? '+' : ''}${finalMovement.quantityDelta} units on ${target.name} (On Hand: ${finalProduct.currentStock}).`
      );
      return { ok: true, newStock: finalProduct.currentStock };
    },
    [products, firebaseUser, activeAdminRole, isVerifiedStaff, appendAudit, pushToast]
  );

  const reconcilePhysicalStock: StoreContextValue['reconcilePhysicalStock'] = useCallback(
    async ({ productId, targetPhysicalStock, reason }) => {
      const target = products.find((p) => p.id === productId);
      if (!target) return { ok: false, error: 'Selected product not found.' };
      const cleanTarget = Math.round(Number(targetPhysicalStock));
      if (!Number.isFinite(cleanTarget) || cleanTarget < 0) {
        return { ok: false, error: 'Verified physical stock count must be a non-negative integer.' };
      }
      const actor = firebaseUser?.email || activeAdminRole || 'staff';
      const cleanReason =
        reason?.trim() || `Physical warehouse stock count reconciliation (${target.sku})`;

      if (isVerifiedStaff) {
        if (quotaExhaustedRef.current || isFirestoreWriteQuotaExhausted()) {
          const msg = getFirestoreFriendlyErrorMessage(
            new Error('resource-exhausted'),
            'Daily Firestore free-tier write quota exceeded.'
          );
          pushToast(msg, 'error');
          return { ok: false, error: msg };
        }
        try {
          const committed = await txSetPhysicalStock({
            product: target,
            targetPhysicalStock: cleanTarget,
            reason: cleanReason,
            performedBy: actor,
          });
          setProducts((prev) =>
            prev.map((p) =>
              p.id === target.id
                ? { ...p, currentStock: committed.newStock, updatedAt: new Date().toISOString() }
                : p
            )
          );
          if (committed.movement) {
            setStockMovements((prev) => [committed.movement!, ...prev]);
          }
          appendAudit(
            'Reconciled physical warehouse stock',
            'products',
            target.id,
            `${target.sku}: ${committed.previousStock} → ${committed.newStock} (${cleanReason})`
          );
          pushToast(
            `Physical stock reconciled for ${target.name}: ${committed.previousStock} → ${committed.newStock} units.`
          );
          return { ok: true, previousStock: committed.previousStock, newStock: committed.newStock };
        } catch (err) {
          if (isFirestoreQuotaExceededError(err)) {
            quotaExhaustedRef.current = true;
            markFirestoreWriteQuotaExhausted(err);
          }
          const msg = getFirestoreFriendlyErrorMessage(err, 'Could not reconcile physical stock in Firestore.');
          pushToast(msg, 'error');
          return { ok: false, error: msg };
        }
      }

      const localRes = applyPhysicalStockReconciliation(target, {
        targetPhysicalStock: cleanTarget,
        reason: cleanReason,
        performedBy: actor,
      });
      if (!localRes.ok || !localRes.updatedProduct) {
        return { ok: false, error: localRes.error || 'Reconciliation failed.' };
      }
      setProducts((prev) => prev.map((p) => (p.id === target.id ? localRes.updatedProduct! : p)));
      if (localRes.movement) {
        setStockMovements((prev) => [localRes.movement!, ...prev]);
      }
      appendAudit(
        'Reconciled physical warehouse stock',
        'products',
        target.id,
        `${target.sku}: ${target.currentStock} → ${localRes.updatedProduct.currentStock} (${cleanReason})`
      );
      pushToast(
        `Physical stock reconciled for ${target.name}: ${target.currentStock} → ${localRes.updatedProduct.currentStock} units.`
      );
      return { ok: true, previousStock: target.currentStock, newStock: localRes.updatedProduct.currentStock };
    },
    [products, firebaseUser, activeAdminRole, isVerifiedStaff, appendAudit, pushToast]
  );

  // Admin: Order Status Transition + Atomic Inventory Restoration/Deduction
  const updateOrderStatus = useCallback(
    (orderId: string, nextStatus: OrderStatus, note?: string) => {
      const order = orders.find((o) => o.id === orderId);
      if (!order || order.status === nextStatus) return;
      const nowIso = new Date().toISOString();
      const actor = firebaseUser?.email || activeAdminRole || 'staff';

      let updatedProducts = [...products];
      const addedMovements: StockMovement[] = [];
      let nextStockDeducted = Boolean(order.stockDeducted);
      let nextStockReserved = Boolean(order.stockReserved);
      let nextStockFinalized = Boolean(order.stockFinalized);

      // Deduct stock ONCE if confirming an un-deducted order
      if (nextStatus === 'confirmed' && !order.stockDeducted) {
        for (const item of order.items) {
          const idx = updatedProducts.findIndex((p) => p.id === item.productId);
          if (idx >= 0) {
            const res = deductStockForOrder(updatedProducts[idx], item.quantity, order.orderNumber, actor, {
              nowIso,
            });
            if (!res.ok || !res.updatedProduct || !res.movement) {
              pushToast(res.error || 'Insufficient stock to confirm order.', 'error');
              return;
            }
            updatedProducts[idx] = res.updatedProduct;
            addedMovements.push(res.movement);
          }
        }
        nextStockDeducted = true;
        nextStockReserved = false;
        nextStockFinalized = true;
      }

      // Restore stock ONCE if cancelled or returned after stock was deducted
      if ((nextStatus === 'cancelled' || nextStatus === 'returned') && order.stockDeducted) {
        const reasonType = nextStatus === 'cancelled' ? 'cancel_restore' : 'return_restore';
        for (const item of order.items) {
          const idx = updatedProducts.findIndex((p) => p.id === item.productId);
          if (idx >= 0) {
            const res = restoreStockForOrder(
              updatedProducts[idx],
              item.quantity,
              order.orderNumber,
              reasonType,
              actor,
              nowIso
            );
            if (res.ok && res.updatedProduct && res.movement) {
              updatedProducts[idx] = res.updatedProduct;
              addedMovements.push(res.movement);
            }
          }
        }
        nextStockDeducted = false;
        nextStockReserved = false;
        nextStockFinalized = false;
      } else if (nextStatus === 'cancelled' || nextStatus === 'returned' || nextStatus === 'payment_failed') {
        nextStockReserved = false;
        nextStockFinalized = false;
      }

      if (addedMovements.length > 0) {
        setProducts(updatedProducts);
        setStockMovements((prev) => [...addedMovements, ...prev]);
      }

      const nextPaymentStatus: Order['paymentStatus'] =
        nextStatus === 'delivered' && order.paymentMethod === 'cod'
          ? 'paid'
          : nextStatus === 'returned'
            ? 'refunded'
            : order.paymentStatus;

      const updatedOrder: Order = {
        ...order,
        status: nextStatus,
        paymentStatus: nextPaymentStatus,
        stockDeducted: nextStockDeducted,
        stockReserved: nextStockReserved,
        stockFinalized: nextStockFinalized,
        updatedAt: nowIso,
        activityLog: [
          ...order.activityLog,
          {
            timestamp: nowIso,
            actor,
            action: `Status updated from ${order.status} to ${nextStatus}`,
            ...(note || addedMovements.length > 0
              ? { note: note || 'Inventory adjusted automatically.' }
              : {}),
          },
        ],
      };

      setOrders((prev) => prev.map((o) => (o.id === orderId ? updatedOrder : o)));

      let updatedCustomerRecord: Customer | undefined;
      setCustomers((prev) =>
        prev.map((c) => {
          if (c.id !== order.customerId) return c;
          updatedCustomerRecord = {
            ...c,
            deliveredOrders: nextStatus === 'delivered' ? c.deliveredOrders + 1 : c.deliveredOrders,
            cancelledOrders: nextStatus === 'cancelled' ? c.cancelledOrders + 1 : c.cancelledOrders,
            returnedOrders: nextStatus === 'returned' ? c.returnedOrders + 1 : c.returnedOrders,
            updatedAt: nowIso,
          };
          return updatedCustomerRecord;
        })
      );

      const linkedPayment = payments.find((p) => p.orderId === orderId);
      if (nextStatus === 'delivered' && order.paymentMethod === 'cod') {
        setPayments((prev) =>
          prev.map((p) => (p.orderId === orderId ? { ...p, status: 'paid', updatedAt: nowIso } : p))
        );
      }

      if (runtimeModeRef.current === 'mysql' && isVerifiedStaff) {
        void (async () => {
          try {
            const resp = await independentFetch(`/api/admin/mysql/orders/${encodeURIComponent(orderId)}/status`, {
              method: 'POST',
              headers: await getAuthHeaders(),
              body: JSON.stringify({ status: nextStatus, note }),
            });
            if (!resp.ok) {
              const errData = (await resp.json().catch(() => ({}))) as { error?: string };
              pushToast(errData.error || 'Failed to update order status in MySQL.', 'error');
              void refreshFromFirestore({ forceFresh: true });
            }
          } catch {
            pushToast('Network error updating order status in MySQL.', 'error');
          }
        })();
      } else if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('txUpdateOrderStatus', async () => {
          const res = await txUpdateOrderStatus({
            order: updatedOrder,
            nextStatus,
            movements: addedMovements,
            updatedProducts,
            updatedCustomer: updatedCustomerRecord,
            paymentId: linkedPayment?.id,
          });
          if (res?.committedStocks) applyCommittedStocks(res.committedStocks);
        });
      }

      appendAudit('Updated order status', 'orders', order.orderNumber, `${order.status} -> ${nextStatus}`);
      pushToast(`Order ${order.orderNumber} marked as ${nextStatus.replace('_', ' ')}.`);

      if (nextStatus === 'cancelled' || nextStatus === 'delivered') {
        void (async () => {
          try {
            const resp = await fetch('/api/notifications/event', {
              method: 'POST',
              headers: await getAuthHeaders(),
              body: JSON.stringify({
                eventType: nextStatus === 'cancelled' ? 'cancelled_order' : 'delivered_order',
                title: `${nextStatus === 'cancelled' ? 'Cancelled' : 'Delivered'}: ${order.orderNumber}`,
                message: `Order ${order.orderNumber} (${order.customerName}) updated to ${nextStatus}`,
                targetModule: 'orders',
                targetSubmenu: nextStatus,
                entityId: order.id,
                sendTelegram: true,
              }),
            });
            const d = resp.ok ? ((await resp.json()) as { item?: AdminNotificationItem }) : null;
            if (d?.item) setNotificationFeed((prev) => [d.item!, ...prev].slice(0, 120));
          } catch {
            // Non-blocking
          }
        })();
      }
    },
    [orders, products, payments, firebaseUser, activeAdminRole, isVerifiedStaff, getAuthHeaders, runBackgroundFirestoreWrite, applyCommittedStocks, appendAudit, pushToast]
  );

  const updateOrderCustomer: StoreContextValue['updateOrderCustomer'] = useCallback(
    (orderId, patch) => {
      const nowIso = new Date().toISOString();
      const target = orders.find((o) => o.id === orderId);
      const nextLog = target
        ? [
            ...target.activityLog,
            {
              timestamp: nowIso,
              actor: firebaseUser?.email || activeAdminRole || 'staff',
              action: 'Updated customer shipping details',
            },
          ]
        : [];
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? { ...o, ...patch, updatedAt: nowIso, activityLog: nextLog } : o
        )
      );
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('updateOrderCustomer', () =>
          fsUpdateOrderFields(orderId, { ...patch, activityLog: nextLog.slice(-50) })
        );
      }
      appendAudit('Edited order customer details', 'orders', target?.orderNumber || orderId);
      pushToast('Order customer details updated.');
    },
    [orders, firebaseUser, activeAdminRole, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const editOrderDetails: StoreContextValue['editOrderDetails'] = useCallback(
    (orderId, patch) => {
      const target = orders.find((o) => o.id === orderId);
      if (!target) return;
      const nowIso = new Date().toISOString();
      const actor = firebaseUser?.email || activeAdminRole || 'staff';
      const nextDeliveryCharge =
        patch.deliveryCharge !== undefined ? Math.max(0, Number(patch.deliveryCharge) || 0) : target.deliveryCharge;
      const nextDiscount =
        patch.discount !== undefined ? Math.max(0, Number(patch.discount) || 0) : target.discount;
      const nextTotal = Math.max(0, target.subtotal - nextDiscount + nextDeliveryCharge);
      const nextRemainingCod =
        target.advancePaymentRequired && target.advancePaymentStatus === 'paid'
          ? Math.max(0, nextTotal - (target.advancePaidAmount || 0))
          : target.remainingCODAmount;
      const nextStatus = patch.status || target.status;

      const updatedFields: Partial<Order> = {
        customerName: patch.customerName !== undefined ? patch.customerName.trim() : target.customerName,
        phone: patch.phone !== undefined ? normalizeBdPhone(patch.phone) : target.phone,
        district: patch.district !== undefined ? patch.district.trim() : target.district,
        upazila: patch.upazila !== undefined ? patch.upazila.trim() : target.upazila,
        address: patch.address !== undefined ? patch.address.trim() : target.address,
        deliveryCharge: nextDeliveryCharge,
        discount: nextDiscount,
        totalAmount: nextTotal,
        remainingCODAmount: nextRemainingCod,
        orderNotes: patch.orderNotes !== undefined ? patch.orderNotes : target.orderNotes,
        status: nextStatus,
        updatedAt: nowIso,
      };
      const nextLog = [
        ...target.activityLog,
        {
          timestamp: nowIso,
          actor,
          action: 'Edited order details & totals',
          note: patch.orderNotes ? `Note updated` : undefined,
        },
      ];
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, ...updatedFields, activityLog: nextLog } : o))
      );
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('editOrderDetails', () =>
          fsUpdateOrderFields(orderId, { ...updatedFields, activityLog: nextLog.slice(-50) })
        );
      }
      appendAudit('Edited full order record', 'orders', target.orderNumber);
      pushToast(`Order ${target.orderNumber} updated.`);
    },
    [orders, firebaseUser, activeAdminRole, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const updateOrderNotes: StoreContextValue['updateOrderNotes'] = useCallback(
    (orderId, orderNotes) => {
      const target = orders.find((o) => o.id === orderId);
      if (!target) return;
      const nowIso = new Date().toISOString();
      const actor = firebaseUser?.email || activeAdminRole || 'staff';
      const nextLog = [
        ...target.activityLog,
        { timestamp: nowIso, actor, action: 'Updated internal order notes', note: orderNotes.slice(0, 120) },
      ];
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, orderNotes, updatedAt: nowIso, activityLog: nextLog } : o))
      );
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('updateOrderNotes', () =>
          fsUpdateOrderFields(orderId, { orderNotes, activityLog: nextLog.slice(-50) })
        );
      }
      pushToast('Order note saved.');
    },
    [orders, firebaseUser, activeAdminRole, isVerifiedStaff, runBackgroundFirestoreWrite, pushToast]
  );

  const deleteOrder = useCallback(
    (orderId: string) => {
      const target = orders.find((o) => o.id === orderId);
      if (!target) return;
      setOrders((prev) => prev.filter((o) => o.id !== orderId));
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('deleteOrder', () => fsDeleteOrder(orderId));
      }
      appendAudit('Deleted order record', 'orders', target.orderNumber);
      pushToast(`Deleted order ${target.orderNumber}.`, 'info');
    },
    [orders, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const saveCustomer: StoreContextValue['saveCustomer'] = useCallback(
    (payload) => {
      const normalized = normalizeBdPhone(payload.phone);
      if (payload.fullName.trim().length < 2) {
        return { ok: false, error: 'Customer name must be at least 2 characters.' };
      }
      if (!/^01[3-9]\d{8}$/.test(normalized)) {
        return { ok: false, error: 'Enter a valid 11-digit Bangladesh mobile number (e.g., 01711223344).' };
      }
      const isNew = !payload.id || !customers.some((c) => c.id === payload.id);
      const dupPhone = customers.some(
        (c) => c.id !== payload.id && normalizeBdPhone(c.phone) === normalized
      );
      if (dupPhone) {
        return { ok: false, error: `A customer profile with phone ${normalized} already exists.` };
      }

      const nowIso = new Date().toISOString();
      const existing = payload.id ? customers.find((c) => c.id === payload.id) : undefined;
      const next: Customer = {
        id: existing?.id || `cust-${normalized}`,
        userId: existing?.userId || firebaseUser?.uid || 'admin-created',
        fullName: payload.fullName.trim(),
        phone: normalized,
        altPhone: payload.altPhone?.trim() || undefined,
        email: payload.email?.trim() || undefined,
        address: payload.address.trim(),
        district: payload.district.trim() || 'Dhaka',
        totalOrders: existing ? existing.totalOrders : payload.totalOrders || 0,
        deliveredOrders: existing ? existing.deliveredOrders : payload.deliveredOrders || 0,
        cancelledOrders: existing ? existing.cancelledOrders : payload.cancelledOrders || 0,
        returnedOrders: existing ? existing.returnedOrders : payload.returnedOrders || 0,
        totalSpending: existing ? existing.totalSpending : payload.totalSpending || 0,
        customerType: payload.customerType,
        manualRiskNote: payload.manualRiskNote?.trim() || undefined,
        firstPurchaseDate: existing?.firstPurchaseDate || nowIso,
        lastPurchaseDate: existing?.lastPurchaseDate || nowIso,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      setCustomers((prev) =>
        isNew ? [next, ...prev] : prev.map((c) => (c.id === next.id ? next : c))
      );
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('saveCustomer', () => fsSaveCustomer(next, isNew));
      }
      appendAudit(isNew ? 'Created customer CRM profile' : 'Updated customer CRM profile', 'customers', next.id, next.phone);
      pushToast(`${isNew ? 'Added' : 'Updated'} customer ${next.fullName}.`);
      return { ok: true };
    },
    [customers, firebaseUser, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const deleteCustomer = useCallback(
    (customerId: string) => {
      const target = customers.find((c) => c.id === customerId);
      if (!target) return;
      setCustomers((prev) => prev.filter((c) => c.id !== customerId));
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('deleteCustomer', () => fsDeleteCustomer(customerId));
      }
      appendAudit('Deleted customer CRM profile', 'customers', customerId, target.fullName);
      pushToast(`Removed customer ${target.fullName}.`, 'info');
    },
    [customers, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const updateCustomerRiskNote = useCallback(
    (customerId: string, customerType: Customer['customerType'], manualRiskNote: string) => {
      const nowIso = new Date().toISOString();
      const target = customers.find((c) => c.id === customerId);
      const updated = target ? { ...target, customerType, manualRiskNote, updatedAt: nowIso } : null;
      setCustomers((prev) =>
        prev.map((c) => (c.id === customerId ? { ...c, customerType, manualRiskNote, updatedAt: nowIso } : c))
      );
      if (isVerifiedStaff && updated) {
        runBackgroundFirestoreWrite('updateCustomerRiskNote', () => fsSaveCustomer(updated, false));
      }
      appendAudit('Updated customer CRM classification', 'customers', customerId, `Type: ${customerType}`);
      pushToast('Customer CRM profile updated.');
    },
    [customers, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const toggleCustomerBlocked: StoreContextValue['toggleCustomerBlocked'] = useCallback(
    (customerId, blocked, reason) => {
      const nowIso = new Date().toISOString();
      const target = customers.find((c) => c.id === customerId);
      if (!target) return;
      const updated: Customer = {
        ...target,
        blocked,
        blockedReason: blocked ? (reason?.trim() || 'Blocked by Admin') : undefined,
        blockedAt: blocked ? nowIso : undefined,
        customerType: blocked ? 'blocked' : target.customerType === 'blocked' ? 'regular' : target.customerType,
        updatedAt: nowIso,
      };
      setCustomers((prev) => prev.map((c) => (c.id === customerId ? updated : c)));
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('toggleCustomerBlocked', () => fsSaveCustomer(updated, false));
      }
      appendAudit(blocked ? 'Blocked customer account' : 'Unblocked customer account', 'customers', customerId, target.fullName);
      pushToast(blocked ? `${target.fullName} blocked.` : `${target.fullName} unblocked.`);
    },
    [customers, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const generateVerificationCodes = useCallback(
    (productId: string, batchNumber: string, count: number): VerificationCode[] => {
      const prod = products.find((p) => p.id === productId);
      if (!prod) return [];
      const created = generateUniqueVerificationCodeBatch(
        prod,
        batchNumber,
        count,
        verificationCodes.map((c) => c.code)
      );
      setVerificationCodes((prev) => [...created, ...prev]);
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('generateVerificationCodes', () =>
          fsBatchCreateVerificationCodes(created)
        );
      }
      appendAudit(
        'Generated verification serial codes',
        'verificationCodes',
        prod.sku,
        `${created.length} unique CSPRNG codes for batch ${batchNumber || prod.batchNumber}`
      );
      pushToast(`Generated ${created.length} unique QR verification code(s) for ${prod.name}.`);
      return created;
    },
    [products, verificationCodes, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const toggleVerificationFlag = useCallback(
    (codeId: string) => {
      const target = verificationCodes.find((c) => c.id === codeId);
      if (!target) return;
      const nextFlag = !target.flaggedSuspicious;
      setVerificationCodes((prev) =>
        prev.map((c) => (c.id === codeId ? { ...c, flaggedSuspicious: nextFlag } : c))
      );
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('toggleVerificationFlag', () =>
          fsUpdateVerificationFlag(codeId, nextFlag)
        );
      }
      appendAudit(
        nextFlag ? 'Flagged serial code suspicious' : 'Cleared suspicious flag',
        'verificationCodes',
        target.code
      );
      pushToast(`${target.code} ${nextFlag ? 'flagged as suspicious' : 'marked clear'}.`, 'info');
    },
    [verificationCodes, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const deleteVerificationCode = useCallback(
    (codeId: string) => {
      const target = verificationCodes.find((c) => c.id === codeId);
      if (!target) return;
      setVerificationCodes((prev) => prev.filter((c) => c.id !== codeId));
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('deleteVerificationCode', () =>
          fsDeleteVerificationCode(codeId)
        );
      }
      appendAudit('Deleted verification serial code', 'verificationCodes', target.code);
      pushToast(`Deleted serial code ${target.code}.`, 'info');
    },
    [verificationCodes, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const updateCourierSettings: StoreContextValue['updateCourierSettings'] = useCallback(
    (next) => {
      setCourierSettings(next);
      try {
        localStorage.setItem(COURIER_SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      appendAudit(
        'Updated courier operational settings',
        'settings',
        'couriers',
        `Default: ${next.defaultCarrier.toUpperCase()} · Auto-COD: ${next.autoMarkCodPaidOnDelivery ? 'On' : 'Off'} · Auto-Restore: ${next.autoRestoreStockOnReturn ? 'On' : 'Off'}`
      );
      pushToast('Courier operational & automation settings saved.');
    },
    [appendAudit, pushToast]
  );

  const testCourierConnection: StoreContextValue['testCourierConnection'] = useCallback(
    async (carrier) => {
      try {
        const resp = await fetch('/api/couriers/test-connection', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({ carrier }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          mode?: 'live' | 'simulation';
          connected?: boolean;
          message?: string;
          error?: string;
        };
        const msg = data.message || data.error || 'Connection check completed.';
        if (!resp.ok || data.ok === false) {
          pushToast(msg, 'error');
          return {
            ok: false,
            mode: data.mode || 'live',
            connected: false,
            message: msg,
          };
        }
        pushToast(msg, data.mode === 'live' ? 'success' : 'info');
        return {
          ok: true,
          mode: data.mode || 'simulation',
          connected: Boolean(data.connected),
          message: msg,
        };
      } catch {
        const msg = 'Unable to reach server courier verification endpoint.';
        pushToast(msg, 'error');
        return { ok: false, mode: 'simulation', connected: false, message: msg };
      }
    },
    [getAuthHeaders, pushToast]
  );

  const bookCourierForOrder: StoreContextValue['bookCourierForOrder'] = useCallback(
    async (orderId, carrier, deliveryArea, weightKg, note) => {
      const order = orders.find((o) => o.id === orderId);
      if (!order) return { ok: false, message: 'Order not found.' };
      const releaseCheck = canReleaseOrderForCourier(order);
      if (!releaseCheck.allowed) {
        const msg = releaseCheck.reason || `Cannot book a courier parcel for this order.`;
        pushToast(msg, 'error');
        return { ok: false, message: msg };
      }

      const nowIso = new Date().toISOString();
      const actor = firebaseUser?.email || activeAdminRole || 'staff';

      // Verify & prepare inventory deduction if order has not yet reserved stock
      let updatedProducts = [...products];
      const addedMovements: StockMovement[] = [];
      let nextStockDeducted = order.stockDeducted;
      if (!order.stockDeducted) {
        for (const item of order.items) {
          const idx = updatedProducts.findIndex((p) => p.id === item.productId);
          if (idx >= 0) {
            const res = deductStockForOrder(updatedProducts[idx], item.quantity, order.orderNumber, actor, {
              nowIso,
            });
            if (!res.ok || !res.updatedProduct || !res.movement) {
              const errMsg = res.error || `Insufficient stock for ${item.name} — dispatch blocked.`;
              pushToast(errMsg, 'error');
              return { ok: false, message: errMsg };
            }
            updatedProducts[idx] = res.updatedProduct;
            addedMovements.push(res.movement);
          }
        }
        nextStockDeducted = true;
      }

      const parcelNote = (note || courierSettings.carriers[carrier]?.defaultNote || 'ORLIVA Cosmetics Parcel').trim();

      try {
        const resp = await fetch('/api/couriers/book', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            carrier,
            orderNumber: order.orderNumber,
            recipientName: order.customerName,
            recipientPhone: order.phone,
            recipientAddress: `${order.address}, ${order.upazila}, ${order.district}`,
            deliveryArea,
            codAmount: getOrderRemainingCodAmount(order),
            weightKg,
            note: parcelNote,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          mode?: 'live' | 'simulation';
          trackingId?: string;
          status?: string;
          notice?: string;
          error?: string;
        };
        if (!resp.ok || !data.trackingId) {
          pushToast(data.error || 'Courier booking failed — no shipment created.', 'error');
          return { ok: false, message: data.error || 'Courier booking failed.' };
        }

        const effectiveMode: 'live' | 'simulation' = data.mode === 'live' ? 'live' : 'simulation';
        const nextStatus: OrderStatus =
          order.status === 'new' ||
          order.status === 'confirmed' ||
          order.status === 'processing' ||
          order.status === 'ready_to_ship'
            ? 'shipped'
            : order.status;

        const nextLog = [
          ...order.activityLog,
          {
            timestamp: nowIso,
            actor,
            action:
              effectiveMode === 'live'
                ? `Booked ${carrier.toUpperCase()} (Live API) — ${data.trackingId}`
                : `Simulated ${carrier.toUpperCase()} parcel (Simulation Mode — not a live dispatch) — ${data.trackingId}`,
            ...(addedMovements.length > 0
              ? { note: 'Inventory stock reserved automatically at dispatch.' }
              : {}),
          },
        ];

        const updatedOrder: Order = {
          ...order,
          courierName: carrier,
          courierTrackingId: data.trackingId,
          courierStatus:
            data.status || (effectiveMode === 'live' ? 'Parcel Booked' : 'Parcel Booked (Simulation Mode)'),
          courierMode: effectiveMode,
          status: nextStatus,
          stockDeducted: nextStockDeducted,
          updatedAt: nowIso,
          activityLog: nextLog,
        };

        if (addedMovements.length > 0) {
          setProducts(updatedProducts);
          setStockMovements((prev) => [...addedMovements, ...prev]);
        }
        setOrders((prev) => prev.map((o) => (o.id === orderId ? updatedOrder : o)));

        if (isVerifiedStaff) {
          if (addedMovements.length > 0) {
            txUpdateOrderStatus({
              order: updatedOrder,
              nextStatus,
              movements: addedMovements,
              updatedProducts,
              courierPatch: {
                courierName: carrier,
                courierTrackingId: data.trackingId,
                courierStatus: updatedOrder.courierStatus,
                courierMode: effectiveMode,
              },
            })
              .then((res) => {
                if (res?.committedStocks) applyCommittedStocks(res.committedStocks);
              })
              .catch((err) => console.error('Firestore txUpdateOrderStatus on bookCourier warning:', err));
          } else {
            fsUpdateOrderFields(orderId, {
              courierName: carrier,
              courierTrackingId: data.trackingId,
              courierStatus: updatedOrder.courierStatus,
              courierMode: effectiveMode,
              status: nextStatus,
              stockDeducted: nextStockDeducted,
              activityLog: nextLog.slice(-50),
            }).catch((err) => console.error('Firestore bookCourier warning:', err));
          }
        }

        appendAudit(
          effectiveMode === 'live' ? 'Booked live courier consignment' : 'Created simulated courier parcel',
          'orders',
          order.orderNumber,
          `${carrier.toUpperCase()} · ${data.trackingId} (${effectiveMode})`
        );
        pushToast(
          effectiveMode === 'live'
            ? `Live ${carrier.toUpperCase()} shipment booked: ${data.trackingId}`
            : `Simulation Mode: Generated ${carrier.toUpperCase()} tracking ${data.trackingId} (no live carrier dispatch).`,
          effectiveMode === 'live' ? 'success' : 'info'
        );
        return {
          ok: true,
          mode: effectiveMode,
          trackingId: data.trackingId,
          message: data.notice || `Tracking ID: ${data.trackingId}`,
        };
      } catch {
        pushToast('Unable to reach courier service endpoint.', 'error');
        return { ok: false, message: 'Network error.' };
      }
    },
    [orders, products, courierSettings, firebaseUser, activeAdminRole, isVerifiedStaff, getAuthHeaders, appendAudit, pushToast]
  );

  const syncCourierStatus: StoreContextValue['syncCourierStatus'] = useCallback(
    async (orderId, simulateOutcome = 'next') => {
      const order = orders.find((o) => o.id === orderId);
      if (!order || !order.courierName || !order.courierTrackingId) {
        return { ok: false, message: 'Order does not have an active courier consignment.' };
      }

      try {
        const resp = await fetch('/api/couriers/sync-status', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({
            carrier: order.courierName,
            trackingId: order.courierTrackingId,
            currentStatus: order.courierStatus,
            simulateOutcome,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          mode?: 'live' | 'simulation';
          status?: string;
          mappedOrderStatus?: OrderStatus | null;
          notice?: string;
          error?: string;
        };
        if (!resp.ok || !data.status) {
          const errMsg = data.error || 'Courier status sync failed.';
          pushToast(errMsg, 'error');
          return { ok: false, message: errMsg };
        }

        const nowIso = new Date().toISOString();
        const actor = firebaseUser?.email || activeAdminRole || 'staff';
        const effectiveMode: 'live' | 'simulation' =
          data.mode === 'live' && !isSimulatedTrackingId(order.courierTrackingId, order.courierMode)
            ? 'live'
            : 'simulation';
        const nextOrderStatus: OrderStatus = data.mappedOrderStatus || order.status;
        const statusChanged = nextOrderStatus !== order.status;

        let updatedProducts = [...products];
        const addedMovements: StockMovement[] = [];
        let nextStockDeducted = order.stockDeducted;

        // Automatic inventory restore on courier return/cancellation when configured
        if (
          statusChanged &&
          (nextOrderStatus === 'returned' || nextOrderStatus === 'cancelled') &&
          order.stockDeducted &&
          courierSettings.autoRestoreStockOnReturn
        ) {
          const reasonType = nextOrderStatus === 'cancelled' ? 'cancel_restore' : 'return_restore';
          for (const item of order.items) {
            const idx = updatedProducts.findIndex((p) => p.id === item.productId);
            if (idx >= 0) {
              const res = restoreStockForOrder(
                updatedProducts[idx],
                item.quantity,
                order.orderNumber,
                reasonType,
                actor,
                nowIso
              );
              if (res.ok && res.updatedProduct && res.movement) {
                updatedProducts[idx] = res.updatedProduct;
                addedMovements.push(res.movement);
              }
            }
          }
          nextStockDeducted = false;
        }

        const markCodPaid =
          statusChanged &&
          nextOrderStatus === 'delivered' &&
          order.paymentMethod === 'cod' &&
          courierSettings.autoMarkCodPaidOnDelivery;

        const nextPaymentStatus: Order['paymentStatus'] = markCodPaid
          ? 'paid'
          : statusChanged && nextOrderStatus === 'returned'
            ? 'refunded'
            : order.paymentStatus;

        const automationNotes: string[] = [];
        if (markCodPaid) automationNotes.push('COD automatically marked Paid');
        if (addedMovements.length > 0) automationNotes.push('Inventory stock automatically restored');

        const nextLog = [
          ...order.activityLog,
          {
            timestamp: nowIso,
            actor,
            action: `Courier sync (${effectiveMode === 'live' ? 'Live API' : 'Simulation Mode'}): ${data.status}`,
            ...(automationNotes.length > 0 ? { note: automationNotes.join(' · ') } : {}),
          },
        ];

        const updatedOrder: Order = {
          ...order,
          courierStatus: data.status,
          courierMode: effectiveMode,
          status: nextOrderStatus,
          paymentStatus: nextPaymentStatus,
          stockDeducted: nextStockDeducted,
          updatedAt: nowIso,
          activityLog: nextLog,
        };

        if (addedMovements.length > 0) {
          setProducts(updatedProducts);
          setStockMovements((prev) => [...addedMovements, ...prev]);
        }
        setOrders((prev) => prev.map((o) => (o.id === orderId ? updatedOrder : o)));

        let updatedCustomerRecord: Customer | undefined;
        if (statusChanged && (nextOrderStatus === 'delivered' || nextOrderStatus === 'returned' || nextOrderStatus === 'cancelled')) {
          setCustomers((prev) =>
            prev.map((c) => {
              if (c.id !== order.customerId) return c;
              updatedCustomerRecord = {
                ...c,
                deliveredOrders: nextOrderStatus === 'delivered' ? c.deliveredOrders + 1 : c.deliveredOrders,
                returnedOrders: nextOrderStatus === 'returned' ? c.returnedOrders + 1 : c.returnedOrders,
                cancelledOrders: nextOrderStatus === 'cancelled' ? c.cancelledOrders + 1 : c.cancelledOrders,
                updatedAt: nowIso,
              };
              return updatedCustomerRecord;
            })
          );
        }

        const linkedPayment = payments.find((p) => p.orderId === orderId);
        if (markCodPaid) {
          setPayments((prev) =>
            prev.map((p) => (p.orderId === orderId ? { ...p, status: 'paid', updatedAt: nowIso } : p))
          );
        }

        if (isVerifiedStaff) {
          if (statusChanged) {
            txUpdateOrderStatus({
              order: updatedOrder,
              nextStatus: nextOrderStatus,
              movements: addedMovements,
              updatedProducts,
              updatedCustomer: updatedCustomerRecord,
              paymentId: markCodPaid ? linkedPayment?.id : undefined,
              courierPatch: {
                courierStatus: data.status,
                courierMode: effectiveMode,
              },
            })
              .then((res) => {
                if (res?.committedStocks) applyCommittedStocks(res.committedStocks);
              })
              .catch((err) => console.error('Firestore txUpdateOrderStatus on sync warning:', err));
          } else {
            fsUpdateOrderFields(orderId, {
              courierStatus: data.status,
              courierMode: effectiveMode,
              status: nextOrderStatus,
              paymentStatus: nextPaymentStatus,
              stockDeducted: nextStockDeducted,
              activityLog: nextLog.slice(-50),
            }).catch((err) => console.error('Firestore syncCourierStatus warning:', err));
          }
        }

        appendAudit(
          'Synchronized courier tracking status',
          'orders',
          order.orderNumber,
          `${order.courierTrackingId} -> ${data.status}${automationNotes.length ? ` (${automationNotes.join(', ')})` : ''}`
        );
        pushToast(
          `${order.orderNumber}: ${data.status}${automationNotes.length ? ` — ${automationNotes.join(', ')}` : ''}`,
          effectiveMode === 'live' ? 'success' : 'info'
        );
        return {
          ok: true,
          status: data.status,
          mappedOrderStatus: nextOrderStatus,
          message: data.notice || data.status,
        };
      } catch {
        const msg = 'Unable to reach courier status sync endpoint.';
        pushToast(msg, 'error');
        return { ok: false, message: msg };
      }
    },
    [orders, products, payments, courierSettings, firebaseUser, activeAdminRole, isVerifiedStaff, getAuthHeaders, appendAudit, pushToast]
  );

  const syncAllActiveCouriers: StoreContextValue['syncAllActiveCouriers'] = useCallback(async () => {
    const active = orders.filter(
      (o) =>
        Boolean(o.courierTrackingId && o.courierName) &&
        o.status !== 'delivered' &&
        o.status !== 'returned' &&
        o.status !== 'cancelled' &&
        !(o.courierStatus || '').toLowerCase().includes('cancelled')
    );
    if (active.length === 0) {
      pushToast('No active in-transit parcels to synchronize.', 'info');
      return { synced: 0, failed: 0 };
    }

    let synced = 0;
    let failed = 0;
    for (const order of active) {
      const res = await syncCourierStatus(order.id, 'next');
      if (res.ok) synced += 1;
      else failed += 1;
    }
    pushToast(
      `Synchronized ${synced} active parcel${synced === 1 ? '' : 's'}${failed > 0 ? ` (${failed} failed)` : ''}.`,
      failed > 0 ? 'info' : 'success'
    );
    return { synced, failed };
  }, [orders, syncCourierStatus, pushToast]);

  const cancelCourierForOrder: StoreContextValue['cancelCourierForOrder'] = useCallback(
    async (orderId: string, alsoCancelOrder = false) => {
      const order = orders.find((o) => o.id === orderId);
      if (!order?.courierTrackingId) return;
      const resp = await fetch('/api/couriers/cancel', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({
          trackingId: order.courierTrackingId,
          carrier: order.courierName,
          orderNumber: order.orderNumber,
        }),
      });
      const data = (await resp.json()) as { status?: string; mode?: 'live' | 'simulation' };
      const nowIso = new Date().toISOString();
      const actor = firebaseUser?.email || activeAdminRole || 'staff';
      const cancelStatus =
        data.status ||
        (isSimulatedTrackingId(order.courierTrackingId, order.courierMode)
          ? 'Shipment Cancelled (Simulation Mode)'
          : 'Shipment Cancelled');

      let updatedProducts = [...products];
      const addedMovements: StockMovement[] = [];
      let nextStockDeducted = order.stockDeducted;
      const shouldCancelOrder = alsoCancelOrder && order.status !== 'delivered' && order.status !== 'cancelled';
      const nextOrderStatus: OrderStatus = shouldCancelOrder ? 'cancelled' : order.status;

      if (shouldCancelOrder && order.stockDeducted) {
        for (const item of order.items) {
          const idx = updatedProducts.findIndex((p) => p.id === item.productId);
          if (idx >= 0) {
            const res = restoreStockForOrder(
              updatedProducts[idx],
              item.quantity,
              order.orderNumber,
              'cancel_restore',
              actor,
              nowIso
            );
            if (res.ok && res.updatedProduct && res.movement) {
              updatedProducts[idx] = res.updatedProduct;
              addedMovements.push(res.movement);
            }
          }
        }
        nextStockDeducted = false;
      }

      const nextLog = [
        ...order.activityLog,
        {
          timestamp: nowIso,
          actor,
          action: `Cancelled courier shipment ${order.courierTrackingId}${shouldCancelOrder ? ' & cancelled order' : ''}`,
          ...(addedMovements.length > 0
            ? { note: 'Inventory stock automatically restored.' }
            : {}),
        },
      ];

      const updatedOrder: Order = {
        ...order,
        courierStatus: cancelStatus,
        status: nextOrderStatus,
        stockDeducted: nextStockDeducted,
        updatedAt: nowIso,
        activityLog: nextLog,
      };

      if (addedMovements.length > 0) {
        setProducts(updatedProducts);
        setStockMovements((prev) => [...addedMovements, ...prev]);
      }
      setOrders((prev) => prev.map((o) => (o.id === orderId ? updatedOrder : o)));

      let updatedCustomerRecord: Customer | undefined;
      if (shouldCancelOrder) {
        setCustomers((prev) =>
          prev.map((c) => {
            if (c.id !== order.customerId) return c;
            updatedCustomerRecord = {
              ...c,
              cancelledOrders: c.cancelledOrders + 1,
              updatedAt: nowIso,
            };
            return updatedCustomerRecord;
          })
        );
      }

      if (isVerifiedStaff) {
        if (shouldCancelOrder) {
          txUpdateOrderStatus({
            order: updatedOrder,
            nextStatus: 'cancelled',
            movements: addedMovements,
            updatedProducts,
            updatedCustomer: updatedCustomerRecord,
            courierPatch: {
              courierStatus: cancelStatus,
            },
          })
            .then((res) => {
              if (res?.committedStocks) applyCommittedStocks(res.committedStocks);
            })
            .catch((err) => console.error('Firestore txUpdateOrderStatus on cancelCourier warning:', err));
        } else {
          fsUpdateOrderFields(orderId, {
            courierStatus: cancelStatus,
            status: nextOrderStatus,
            stockDeducted: nextStockDeducted,
            activityLog: nextLog.slice(-50),
          }).catch((err) => console.error('Firestore cancelCourier warning:', err));
        }
      }
      appendAudit(
        'Cancelled courier shipment',
        'orders',
        order.orderNumber,
        `${order.courierTrackingId}${shouldCancelOrder ? ' (Order cancelled & stock restored)' : ''}`
      );
      pushToast(
        shouldCancelOrder
          ? `Cancelled consignment ${order.courierTrackingId} & restored order stock.`
          : `Cancelled consignment ${order.courierTrackingId}.`,
        'info'
      );
    },
    [orders, products, firebaseUser, activeAdminRole, isVerifiedStaff, getAuthHeaders, appendAudit, pushToast]
  );

  const reconcilePayment = useCallback(
    (
      paymentId: string,
      status: PaymentRecord['status'],
      courierSettlementRef?: string,
      transactionId?: string
    ) => {
      const nowIso = new Date().toISOString();
      const target = payments.find((p) => p.id === paymentId);
      if (!target) return;
      const updatedPayment: PaymentRecord = {
        ...target,
        status,
        courierSettlementRef: courierSettlementRef ?? target.courierSettlementRef,
        transactionId: transactionId ?? target.transactionId,
        updatedAt: nowIso,
      };
      setPayments((prev) => prev.map((p) => (p.id === paymentId ? updatedPayment : p)));
      setOrders((prev) =>
        prev.map((o) =>
          o.id === target.orderId
            ? {
                ...o,
                paymentStatus: status === 'reconciled' ? 'paid' : status,
                updatedAt: nowIso,
              }
            : o
        )
      );
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('txReconcilePayment', () =>
          txReconcilePayment({ payment: updatedPayment })
        );
      }
      appendAudit('Reconciled payment', 'payments', target.orderNumber, `Status: ${status}`);
      pushToast(`Payment for ${target.orderNumber} updated to ${status}.`);
    },
    [payments, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const addExpense = useCallback(
    (exp: Omit<ExpenseRecord, 'id' | 'createdAt' | 'createdBy'>) => {
      const nowIso = new Date().toISOString();
      const record: ExpenseRecord = {
        ...exp,
        id: `exp-${Date.now()}`,
        createdBy: firebaseUser?.email || activeAdminRole || 'staff',
        createdAt: nowIso,
      };
      setExpenses((prev) => [record, ...prev]);
      if (runtimeModeRef.current === 'mysql' && isVerifiedStaff) {
        void getAuthHeaders().then((headers) =>
          independentFetch('/api/admin/mysql/expenses', {
            method: 'POST',
            headers,
            body: JSON.stringify({ expense: record }),
          })
        );
      } else if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('addExpense', () => fsSaveExpense(record, true));
      }
      appendAudit('Logged business expense', 'expenses', record.id, `${record.category}: ৳${record.amount}`);
      pushToast(`Expense "${record.title}" recorded.`);
    },
    [firebaseUser, activeAdminRole, isVerifiedStaff, getAuthHeaders, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const updateExpense: StoreContextValue['updateExpense'] = useCallback(
    (expenseId, patch) => {
      const target = expenses.find((e) => e.id === expenseId);
      if (!target) return;
      const updated: ExpenseRecord = { ...target, ...patch };
      setExpenses((prev) => prev.map((e) => (e.id === expenseId ? updated : e)));
      if (runtimeModeRef.current === 'mysql' && isVerifiedStaff) {
        void getAuthHeaders().then((headers) =>
          independentFetch('/api/admin/mysql/expenses', {
            method: 'POST',
            headers,
            body: JSON.stringify({ expense: updated }),
          })
        );
      } else if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('updateExpense', () => fsSaveExpense(updated, false));
      }
      appendAudit('Updated expense entry', 'expenses', expenseId, `${updated.title}: ৳${updated.amount}`);
      pushToast(`Updated expense "${updated.title}".`);
    },
    [expenses, isVerifiedStaff, getAuthHeaders, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const deleteExpense = useCallback(
    (expenseId: string) => {
      const target = expenses.find((e) => e.id === expenseId);
      if (!target) return;
      setExpenses((prev) => prev.filter((e) => e.id !== expenseId));
      if (isVerifiedStaff && runtimeModeRef.current !== 'mysql') {
        runBackgroundFirestoreWrite('deleteExpense', () => fsDeleteExpense(expenseId));
      }
      appendAudit('Deleted expense entry', 'expenses', expenseId, target.title);
      pushToast(`Deleted expense "${target.title}".`, 'info');
    },
    [expenses, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const toggleExpenseFinalized = useCallback(
    (expenseId: string) => {
      const target = expenses.find((e) => e.id === expenseId);
      if (!target) return;
      const updated = { ...target, finalized: !target.finalized };
      setExpenses((prev) => prev.map((e) => (e.id === expenseId ? updated : e)));
      if (runtimeModeRef.current === 'mysql' && isVerifiedStaff) {
        void getAuthHeaders().then((headers) =>
          independentFetch('/api/admin/mysql/expenses', {
            method: 'POST',
            headers,
            body: JSON.stringify({ expense: updated }),
          })
        );
      } else if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('toggleExpenseFinalized', () => fsSaveExpense(updated, false));
      }
      appendAudit('Toggled accounting finalization', 'expenses', expenseId, updated.finalized ? 'Finalized' : 'Estimated');
    },
    [expenses, isVerifiedStaff, getAuthHeaders, runBackgroundFirestoreWrite, appendAudit]
  );

  const addSupplier = useCallback(
    (sup: Omit<Supplier, 'id' | 'createdAt' | 'updatedAt'>) => {
      const nowIso = new Date().toISOString();
      const next: Supplier = { ...sup, id: `sup-${Date.now()}`, createdAt: nowIso, updatedAt: nowIso };
      setSuppliers((prev) => [next, ...prev]);
      if (runtimeModeRef.current === 'mysql' && isVerifiedStaff) {
        void getAuthHeaders().then((headers) =>
          independentFetch('/api/admin/mysql/suppliers', {
            method: 'POST',
            headers,
            body: JSON.stringify({ supplier: next }),
          })
        );
      } else if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('addSupplier', () => fsSaveSupplier(next, true));
      }
      appendAudit('Added supplier', 'suppliers', next.id, next.companyName);
      pushToast(`Supplier ${next.companyName} added.`);
    },
    [isVerifiedStaff, getAuthHeaders, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const updateSupplier: StoreContextValue['updateSupplier'] = useCallback(
    (supplierId, patch) => {
      const target = suppliers.find((s) => s.id === supplierId);
      if (!target) return;
      const updated: Supplier = { ...target, ...patch, updatedAt: new Date().toISOString() };
      setSuppliers((prev) => prev.map((s) => (s.id === supplierId ? updated : s)));
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('updateSupplier', () => fsSaveSupplier(updated, false));
      }
      appendAudit('Updated supplier details', 'suppliers', supplierId, updated.companyName);
      pushToast(`Updated supplier ${updated.companyName}.`);
    },
    [suppliers, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const deleteSupplier = useCallback(
    (supplierId: string) => {
      const target = suppliers.find((s) => s.id === supplierId);
      if (!target) return;
      setSuppliers((prev) => prev.filter((s) => s.id !== supplierId));
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('deleteSupplier', () => fsDeleteSupplier(supplierId));
      }
      appendAudit('Deleted supplier', 'suppliers', supplierId, target.companyName);
      pushToast(`Removed supplier ${target.companyName}.`, 'info');
    },
    [suppliers, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const createPurchaseOrder: StoreContextValue['createPurchaseOrder'] = useCallback(
    (po) => {
      const sup = suppliers.find((s) => s.id === po.supplierId);
      const prod = products.find((p) => p.id === po.productId);
      if (!sup || !prod) return { ok: false, error: 'Please select a valid supplier and product.' };
      if (!Number.isFinite(po.quantity) || po.quantity <= 0) {
        return { ok: false, error: 'Purchase order quantity must be greater than zero.' };
      }
      if (!Number.isFinite(po.unitCost) || po.unitCost < 0) {
        return { ok: false, error: 'Unit cost cannot be negative.' };
      }
      const totalCost = po.quantity * po.unitCost;
      if (!Number.isFinite(po.paidAmount) || po.paidAmount < 0 || po.paidAmount > totalCost) {
        return { ok: false, error: `Initial paid amount must be between ৳0 and ৳${totalCost.toLocaleString()}.` };
      }
      if (!po.batchNumber.trim()) {
        return { ok: false, error: 'Batch number is required for inventory traceability.' };
      }

      const outstanding = Math.max(0, totalCost - po.paidAmount);
      const status: PurchaseOrder['status'] =
        po.paidAmount >= totalCost ? 'paid' : po.paidAmount > 0 ? 'partial' : 'pending';
      const nowIso = new Date().toISOString();

      const nextPo: PurchaseOrder = {
        id: `po-${Date.now()}`,
        supplierId: sup.id,
        supplierName: sup.companyName,
        productId: prod.id,
        productName: prod.name,
        quantity: po.quantity,
        unitCost: po.unitCost,
        totalCost,
        paidAmount: po.paidAmount,
        batchNumber: po.batchNumber.trim(),
        status,
        createdAt: nowIso,
      };
      const stockRes = applyStockIn(prod, {
        quantity: po.quantity,
        purchasePrice: po.unitCost,
        supplierName: sup.companyName,
        batchNumber: po.batchNumber.trim(),
        performedBy: firebaseUser?.email || activeAdminRole || 'staff',
        nowIso,
      });
      if (!stockRes.ok || !stockRes.updatedProduct || !stockRes.movement) {
        return { ok: false, error: stockRes.error || 'Inventory update failed.' };
      }

      setPurchases((prev) => [nextPo, ...prev]);
      setSuppliers((prev) =>
        prev.map((s) =>
          s.id === sup.id
            ? {
                ...s,
                totalPurchaseAmount: s.totalPurchaseAmount + totalCost,
                outstandingPayment: s.outstandingPayment + outstanding,
                updatedAt: nowIso,
              }
            : s
        )
      );
      productCostingMapRef.current[prod.id] = {
        purchasePrice: stockRes.updatedProduct.purchasePrice,
        supplierName: stockRes.updatedProduct.supplierName,
      };
      setProducts((prev) => prev.map((p) => (p.id === prod.id ? stockRes.updatedProduct! : p)));
      setStockMovements((prev) => [stockRes.movement!, ...prev]);

      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('txCreatePurchaseOrder', async () => {
          const res = await txCreatePurchaseOrder({
            po: nextPo,
            supplier: sup,
            updatedProduct: stockRes.updatedProduct!,
            movement: stockRes.movement!,
          });
          if (res) {
            applyCommittedStocks({ [prod.id]: res.newStock });
          }
        });
      }

      appendAudit('Created supplier purchase order', 'purchases', nextPo.id, `${po.quantity}x ${prod.sku}`);
      pushToast(`Purchase order created & +${po.quantity} units added to inventory.`);
      return { ok: true };
    },
    [suppliers, products, firebaseUser, activeAdminRole, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const recordSupplierPayment: StoreContextValue['recordSupplierPayment'] = useCallback(
    (supplierId, amount) => {
      const target = suppliers.find((s) => s.id === supplierId);
      if (!target) return { ok: false, error: 'Supplier not found.' };
      if (!Number.isFinite(amount) || amount <= 0) {
        return { ok: false, error: 'Payment amount must be greater than zero.' };
      }
      if (amount > target.outstandingPayment) {
        return {
          ok: false,
          error: `Payment exceeds outstanding balance of ৳${target.outstandingPayment.toLocaleString()}.`,
        };
      }
      const nowIso = new Date().toISOString();
      setSuppliers((prev) =>
        prev.map((s) =>
          s.id === supplierId
            ? { ...s, outstandingPayment: Math.max(0, s.outstandingPayment - amount), updatedAt: nowIso }
            : s
        )
      );
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('txRecordSupplierPayment', () =>
          txRecordSupplierPayment(supplierId, amount)
        );
      }
      appendAudit('Recorded supplier payment', 'suppliers', supplierId, `Paid ৳${amount}`);
      pushToast(`Recorded ৳${amount.toLocaleString()} payment to ${target.companyName}.`);
      return { ok: true };
    },
    [suppliers, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const addCoupon = useCallback(
    (coupon: Omit<Coupon, 'id' | 'usageCount' | 'createdAt'>) => {
      const next: Coupon = {
        ...coupon,
        id: `cpn-${Date.now()}`,
        code: coupon.code.trim().toUpperCase(),
        usageCount: 0,
        createdAt: new Date().toISOString(),
      };
      setCoupons((prev) => [next, ...prev]);
      if (runtimeModeRef.current === 'mysql' && isVerifiedStaff) {
        void getAuthHeaders().then((headers) =>
          independentFetch('/api/admin/mysql/coupons', {
            method: 'POST',
            headers,
            body: JSON.stringify({ coupon: next }),
          })
        );
      } else if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('addCoupon', () => fsSaveCoupon(next, true));
      }
      appendAudit('Created promotional coupon', 'coupons', next.code);
      pushToast(`Coupon ${next.code} published.`);
    },
    [isVerifiedStaff, getAuthHeaders, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const toggleCouponActive = useCallback(
    (couponId: string) => {
      const target = coupons.find((c) => c.id === couponId);
      if (!target) return;
      const updated = { ...target, active: !target.active };
      setCoupons((prev) => prev.map((c) => (c.id === couponId ? updated : c)));
      if (runtimeModeRef.current === 'mysql' && isVerifiedStaff) {
        void getAuthHeaders().then((headers) =>
          independentFetch('/api/admin/mysql/coupons', {
            method: 'POST',
            headers,
            body: JSON.stringify({ coupon: updated }),
          })
        );
      } else if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('toggleCoupon', () => fsSaveCoupon(updated, false));
      }
    },
    [coupons, isVerifiedStaff, getAuthHeaders, runBackgroundFirestoreWrite]
  );

  const updateStoreSettings = useCallback(
    (
      patch: Partial<StoreSettings>,
      customSuccessMessage?: string,
      options?: { onError?: (message: string) => void }
    ): Promise<boolean> => {
      const runQueuedSave = async (): Promise<boolean> => {
        const prevSettings = storeSettingsRef.current;
        const next: StoreSettings = {
          ...prevSettings,
          ...patch,
          updatedAt: new Date().toISOString(),
        };

        if (isVerifiedStaff) {
          if (activeAdminRole !== 'super_admin') {
            const permMsg =
              'Permission denied (write → storeSettings/default): Only an active Super Admin can save website settings.';
            options?.onError?.(permMsg);
            pushToast(permMsg, 'error');
            return false;
          }

          if (runtimeModeRef.current === 'mysql') {
            try {
              const resp = await independentFetch('/api/admin/store-settings', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({ settings: patch }),
              });
              const data = (await resp.json().catch(() => ({}))) as {
                ok?: boolean;
                settings?: Partial<StoreSettings>;
                error?: string;
              };
              if (!resp.ok || !data.ok) {
                const errMsg = data.error || `Failed to save website settings (HTTP ${resp.status}).`;
                options?.onError?.(errMsg);
                pushToast(errMsg, 'error');
                return false;
              }
              const confirmedSettings: StoreSettings = {
                ...next,
                ...(data.settings || {}),
              };
              storeSettingsRef.current = confirmedSettings;
              setStoreSettings(confirmedSettings);
              try {
                localStorage.setItem('orliva_custom_store_settings', JSON.stringify(confirmedSettings));
              } catch {
                // Non-blocking local cache mirror
              }
              appendAudit('Updated storefront marketing & SEO settings', 'website_settings', 'default');
              pushToast(customSuccessMessage || 'Website Settings Saved Successfully');
              return true;
            } catch {
              const errMsg = 'Network error saving website settings to MySQL server.';
              options?.onError?.(errMsg);
              pushToast(errMsg, 'error');
              return false;
            }
          }

          if (quotaExhaustedRef.current || isFirestoreWriteQuotaExhausted()) {
            const quotaMsg = getFirestoreFriendlyErrorMessage(
              new Error('resource-exhausted'),
              'Failed to save website settings.'
            );
            options?.onError?.(quotaMsg);
            pushToast(quotaMsg, 'error');
            return false;
          }
          try {
            // Ensure Firebase Auth token is fresh before writing (without retrying permission-denied errors)
            if (auth.currentUser) {
              await auth.currentUser.getIdToken();
            }
            const verifiedSettings = await runWithTransientFirestoreRetry(
              'save storeSettings/default',
              () => fsSaveStoreSettings(next, prevSettings),
              { maxRetries: 2, baseDelayMs: 600 }
            );
            const confirmedSettings: StoreSettings = {
              ...next,
              ...verifiedSettings,
            };
            storeSettingsRef.current = confirmedSettings;
            setStoreSettings(confirmedSettings);

            try {
              localStorage.setItem('orliva_custom_store_settings', JSON.stringify(confirmedSettings));
            } catch {
              // Non-blocking local cache mirror
            }

            if (patch.codAdvanceNumber) {
              try {
                const authHeaders = await getAuthHeaders();
                await fetch('/api/manual-payments/settings', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    ...authHeaders,
                  },
                  body: JSON.stringify({
                    codAdvanceNumber: patch.codAdvanceNumber,
                    adminRole: activeAdminRole || 'super_admin',
                    updatedBy: firebaseUser?.email || 'admin',
                  }),
                });
              } catch (err) {
                console.warn('Could not sync codAdvanceNumber to /api/manual-payments/settings:', err);
              }
            }

            appendAudit('Updated storefront marketing & SEO settings', 'storeSettings', 'default');
            pushToast(customSuccessMessage || 'Website Settings Saved Successfully');
            return true;
          } catch (err: unknown) {
            if (isFirestoreQuotaExceededError(err)) {
              quotaExhaustedRef.current = true;
              markFirestoreWriteQuotaExhausted(err);
            } else {
              console.error('Firestore updateStoreSettings error:', err);
            }
            const friendlyMsg = getFirestoreFriendlyErrorMessage(
              err,
              'Failed to save website settings to Firebase (storeSettings/default). Your unsaved changes remain in the editor.'
            );
            options?.onError?.(friendlyMsg);
            pushToast(friendlyMsg, 'error');
            return false;
          }
        }

        if (firebaseUser) {
          const deniedMsg =
            'Permission denied (write → storeSettings/default): This account is not an active Super Admin.';
          options?.onError?.(deniedMsg);
          pushToast(deniedMsg, 'error');
          return false;
        }

        // Local preview mode (unauthenticated local-only demo fallback)
        storeSettingsRef.current = next;
        setStoreSettings(next);
        try {
          localStorage.setItem('orliva_custom_store_settings', JSON.stringify(next));
        } catch {
          // Non-blocking local preview fallback
        }
        appendAudit('Updated storefront marketing & SEO settings', 'storeSettings', 'default');
        pushToast(customSuccessMessage || 'Website Settings Saved Successfully');
        return true;
      };

      const queuedTask = storeSettingsSaveQueueRef.current.then(runQueuedSave, runQueuedSave);
      storeSettingsSaveQueueRef.current = queuedTask.catch(() => false);
      return queuedTask;
    },
    [isVerifiedStaff, activeAdminRole, firebaseUser, getAuthHeaders, appendAudit, pushToast]
  );

  const toggleReviewApproval = useCallback(
    (reviewId: string) => {
      const target = reviews.find((r) => r.id === reviewId);
      if (!target) return;
      const nextApproved = !target.approved;
      setReviews((prev) => prev.map((r) => (r.id === reviewId ? { ...r, approved: nextApproved } : r)));
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('toggleReview', () =>
          fsToggleReviewApproval(reviewId, nextApproved)
        );
      }
    },
    [reviews, isVerifiedStaff, runBackgroundFirestoreWrite]
  );

  const updateReturnRequestStatus = useCallback(
    (requestId: string, status: ReturnRequest['status']) => {
      setReturnRequests((prev) => prev.map((r) => (r.id === requestId ? { ...r, status } : r)));
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('updateReturnStatus', () =>
          fsUpdateReturnStatus(requestId, status)
        );
      }
      appendAudit('Updated return request', 'returnRequests', requestId, `Status: ${status}`);
      pushToast(`Return request marked ${status}.`);
    },
    [isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const addAdminStaff = useCallback(
    (staff: { email: string; displayName: string; role: AdminRole }) => {
      const next: AdminUserRecord = {
        id: `adm-${Date.now()}`,
        email: staff.email.trim().toLowerCase(),
        displayName: staff.displayName.trim(),
        role: staff.role,
        active: true,
        createdAt: new Date().toISOString(),
      };
      setAdminUsers((prev) => [...prev, next]);
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('addAdminStaff', () => fsSaveAdminUser(next, true));
      }
      appendAudit('Added admin staff account', 'admins', next.email, `Role: ${next.role}`);
      pushToast(`Added ${next.displayName} (${next.role.replace('_', ' ')}).`);
    },
    [isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const updateAdminStaffRole = useCallback(
    (staffId: string, role: AdminRole, active: boolean) => {
      const target = adminUsers.find((u) => u.id === staffId);
      setAdminUsers((prev) => prev.map((u) => (u.id === staffId ? { ...u, role, active } : u)));
      if (isVerifiedStaff && target) {
        runBackgroundFirestoreWrite('updateAdminStaffRole', () =>
          fsSaveAdminUser({ ...target, role, active }, false)
        );
      }
      appendAudit('Updated staff role', 'admins', staffId, `Role: ${role}, Active: ${active}`);
      pushToast('Staff role updated.');
    },
    [adminUsers, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const resetDemoData = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setProducts(INITIAL_PRODUCTS);
    setOrders(INITIAL_ORDERS);
    setCustomers(INITIAL_CUSTOMERS);
    setStockMovements(INITIAL_STOCK_MOVEMENTS);
    setVerificationCodes(INITIAL_VERIFICATION_CODES);
    setSuppliers(INITIAL_SUPPLIERS);
    setPurchases(INITIAL_PURCHASES);
    setPayments(INITIAL_PAYMENTS);
    setPaymentTransactions(buildDemoPaymentTransactions(INITIAL_ORDERS, INITIAL_PAYMENTS));
    setExpenses(INITIAL_EXPENSES);
    setCoupons(INITIAL_COUPONS);
    setReviews(INITIAL_REVIEWS);
    setReturnRequests([]);
    setStoreSettings(INITIAL_STORE_SETTINGS);
    setAdminUsers(INITIAL_ADMIN_USERS);
    setAuditLogs(INITIAL_AUDIT_LOGS);
    setCart([]);
    setHomepageCampaigns(INITIAL_HOMEPAGE_CAMPAIGNS);
    setAdvertisingSettings(INITIAL_ADVERTISING_SETTINGS);
    pushToast('Demo workspace reset to initial seed dataset.', 'info');
  }, [pushToast]);

  const saveHomepageCampaign = useCallback(
    async (campaign: HomepageCampaign) => {
      const existingIdx = homepageCampaigns.findIndex((c) => c.id === campaign.id);
      let next: HomepageCampaign[];
      if (existingIdx >= 0) {
        next = [...homepageCampaigns];
        next[existingIdx] = { ...campaign, updatedAt: new Date().toISOString() };
      } else {
        next = [
          ...homepageCampaigns,
          {
            ...campaign,
            createdAt: campaign.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ];
      }
      next.sort((a, b) => a.displayOrder - b.displayOrder);

      if (isVerifiedStaff) {
        if (quotaExhaustedRef.current || isFirestoreWriteQuotaExhausted()) {
          pushToast(
            getFirestoreFriendlyErrorMessage(new Error('resource-exhausted'), 'Failed to save campaign.'),
            'error'
          );
          return;
        }
        try {
          await fsSaveHomepageCampaign(campaign);
        } catch (err) {
          if (isFirestoreQuotaExceededError(err)) {
            quotaExhaustedRef.current = true;
            markFirestoreWriteQuotaExhausted(err);
          }
          console.error('Firestore saveHomepageCampaign error:', err);
          pushToast(getFirestoreFriendlyErrorMessage(err, 'Failed to save campaign.'), 'error');
          return;
        }
      }
      setHomepageCampaigns(next);
      appendAudit(`Saved homepage ad campaign "${campaign.campaignName}" (${campaign.status})`, 'homepage_campaigns', campaign.id);
      pushToast(`Campaign "${campaign.campaignName}" saved.`, 'success');
    },
    [homepageCampaigns, isVerifiedStaff, appendAudit, pushToast]
  );

  const deleteHomepageCampaign = useCallback(
    async (campaignId: string) => {
      const target = homepageCampaigns.find((c) => c.id === campaignId);
      const next = homepageCampaigns.filter((c) => c.id !== campaignId);

      if (isVerifiedStaff) {
        if (quotaExhaustedRef.current || isFirestoreWriteQuotaExhausted()) {
          pushToast(
            getFirestoreFriendlyErrorMessage(new Error('resource-exhausted'), 'Failed to delete campaign.'),
            'error'
          );
          return;
        }
        try {
          await fsDeleteHomepageCampaign(campaignId);
        } catch (err) {
          if (isFirestoreQuotaExceededError(err)) {
            quotaExhaustedRef.current = true;
            markFirestoreWriteQuotaExhausted(err);
          }
          console.error('Firestore deleteHomepageCampaign error:', err);
          pushToast(getFirestoreFriendlyErrorMessage(err, 'Failed to delete campaign.'), 'error');
          return;
        }
      }
      setHomepageCampaigns(next);
      appendAudit(`Deleted homepage campaign "${target?.campaignName || campaignId}"`, 'homepage_campaigns', campaignId);
      pushToast('Campaign deleted.', 'info');
    },
    [homepageCampaigns, isVerifiedStaff, appendAudit, pushToast]
  );

  const reorderHomepageCampaigns = useCallback(
    async (orderedCampaigns: HomepageCampaign[]) => {
      const prevOrderById = new Map(homepageCampaigns.map((c) => [c.id, c.displayOrder]));
      const indexed = orderedCampaigns.map((c, idx) => ({
        ...c,
        displayOrder: idx + 1,
        updatedAt: new Date().toISOString(),
      }));
      const changedUpdates = indexed
        .filter((c) => prevOrderById.get(c.id) !== c.displayOrder)
        .map((c) => ({ id: c.id, displayOrder: c.displayOrder }));

      setHomepageCampaigns(indexed);

      if (isVerifiedStaff && changedUpdates.length > 0) {
        if (quotaExhaustedRef.current || isFirestoreWriteQuotaExhausted()) {
          pushToast(
            getFirestoreFriendlyErrorMessage(new Error('resource-exhausted'), 'Failed to save campaign order.'),
            'error'
          );
          return;
        }
        try {
          await fsReorderHomepageCampaigns(changedUpdates);
        } catch (err) {
          if (isFirestoreQuotaExceededError(err)) {
            quotaExhaustedRef.current = true;
            markFirestoreWriteQuotaExhausted(err);
          }
          console.warn('Reorder campaign write error:', err);
          pushToast(getFirestoreFriendlyErrorMessage(err, 'Failed to save campaign order.'), 'error');
          return;
        }
      }
      pushToast('Campaign sequence updated.', 'success');
    },
    [homepageCampaigns, isVerifiedStaff, pushToast]
  );

  const updateAdvertisingSettings = useCallback(
    async (settings: HomepageAdvertisingSettings) => {
      const next = { ...settings, updatedAt: new Date().toISOString() };

      if (isVerifiedStaff) {
        if (quotaExhaustedRef.current || isFirestoreWriteQuotaExhausted()) {
          pushToast(
            getFirestoreFriendlyErrorMessage(new Error('resource-exhausted'), 'Failed to save advertising settings.'),
            'error'
          );
          return;
        }
        try {
          await fsSaveAdvertisingSettings(next);
        } catch (err) {
          if (isFirestoreQuotaExceededError(err)) {
            quotaExhaustedRef.current = true;
            markFirestoreWriteQuotaExhausted(err);
          }
          console.error('Firestore saveAdvertisingSettings error:', err);
          pushToast(getFirestoreFriendlyErrorMessage(err, 'Failed to save advertising settings.'), 'error');
          return;
        }
      }
      setAdvertisingSettings(next);
      appendAudit(`Updated advertising settings (${next.activeDisplayMode})`, 'website_settings', 'advertising_settings');
      pushToast('Advertising settings saved.', 'success');
    },
    [isVerifiedStaff, appendAudit, pushToast]
  );

  const saveHomepagePromoSlot: StoreContextValue['saveHomepagePromoSlot'] = useCallback(
    async (slot, mode, options) => {
      const nowIso = new Date().toISOString();
      const actorEmail = firebaseUser?.email || activeAdminRole || 'admin';
      const normalized = normalizePromoSlotConfig(slot.slotId, slot);

      let nextSlot: HomepagePromoSlotConfig;
      if (mode === 'publish') {
        const errMsg = validatePromoSlotForSave(normalized, { requireSlides: true });
        if (errMsg) {
          options?.onError?.(errMsg);
          pushToast(errMsg, 'error');
          return { ok: false, error: errMsg };
        }
        const pubSnapshot = buildPublishedSnapshotFromSlot(normalized, actorEmail, nowIso);
        nextSlot = {
          ...normalized,
          active: true,
          status: 'published',
          publishedAt: nowIso,
          updatedAt: nowIso,
          updatedBy: actorEmail,
          publishedSnapshot: pubSnapshot,
        };
      } else if (mode === 'disable') {
        nextSlot = {
          ...normalized,
          active: false,
          status: 'disabled',
          updatedAt: nowIso,
          updatedBy: actorEmail,
          publishedSnapshot: null,
        };
      } else {
        const errMsg = validatePromoSlotForSave(normalized, { requireSlides: false });
        if (errMsg) {
          options?.onError?.(errMsg);
          pushToast(errMsg, 'error');
          return { ok: false, error: errMsg };
        }
        const existingPublished = normalized.publishedSnapshot?.status === 'published'
          ? normalized.publishedSnapshot
          : null;
        nextSlot = {
          ...normalized,
          status: existingPublished ? 'published' : 'draft',
          active: existingPublished ? normalized.active : false,
          updatedAt: nowIso,
          updatedBy: actorEmail,
          publishedSnapshot: existingPublished,
        };
      }

      const docId = PROMO_SLOT_METADATA[slot.slotId].docId;
      if (runtimeModeRef.current === 'mysql' && isVerifiedStaff) {
        try {
          const resp = await independentFetch('/api/admin/mysql/promo-slot', {
            method: 'POST',
            headers: await getAuthHeaders(),
            body: JSON.stringify({ slot: nextSlot }),
          });
          const data = (await resp.json().catch(() => ({}))) as {
            ok?: boolean;
            slot?: HomepagePromoSlotConfig;
            error?: string;
          };
          if (!resp.ok || !data.ok || !data.slot) {
            const errMsg = data.error || 'Failed to save promotional campaign in MySQL.';
            options?.onError?.(errMsg);
            pushToast(errMsg, 'error');
            return { ok: false, error: errMsg };
          }
          setHomepagePromoSlots((prev) => ({
            ...prev,
            [slot.slotId]: data.slot!,
          }));
          appendAudit(
            `${mode === 'publish' ? 'Published' : mode === 'disable' ? 'Disabled' : 'Saved draft for'} ${PROMO_SLOT_METADATA[slot.slotId].title}`,
            'website_settings',
            docId
          );
          pushToast(
            mode === 'publish'
              ? `${PROMO_SLOT_METADATA[slot.slotId].title} published live!`
              : mode === 'disable'
                ? `${PROMO_SLOT_METADATA[slot.slotId].title} disabled. Original homepage image restored.`
                : `Draft changes saved for ${PROMO_SLOT_METADATA[slot.slotId].title}.`,
            mode === 'disable' ? 'info' : 'success'
          );
          return { ok: true, saved: data.slot };
        } catch {
          const errMsg = 'Unable to reach MySQL server to save promotional campaign.';
          options?.onError?.(errMsg);
          pushToast(errMsg, 'error');
          return { ok: false, error: errMsg };
        }
      }
      if (isVerifiedStaff) {
        if (quotaExhaustedRef.current || isFirestoreWriteQuotaExhausted()) {
          const quotaMsg = getFirestoreFriendlyErrorMessage(
            new Error('resource-exhausted'),
            'Failed to save promotional campaign.'
          );
          options?.onError?.(quotaMsg);
          pushToast(quotaMsg, 'error');
          return { ok: false, error: quotaMsg };
        }
        try {
          if (auth.currentUser) {
            await auth.currentUser.getIdToken();
          }
          const verified = await runWithTransientFirestoreRetry(
            `save website_settings/${docId}`,
            () => fsSaveHomepagePromoSlot(nextSlot),
            { maxRetries: 2, baseDelayMs: 600 }
          );
          setHomepagePromoSlots((prev) => ({
            ...prev,
            [slot.slotId]: verified,
          }));
          appendAudit(
            `${mode === 'publish' ? 'Published' : mode === 'disable' ? 'Disabled' : 'Saved draft for'} ${PROMO_SLOT_METADATA[slot.slotId].title}`,
            'website_settings',
            docId
          );
          pushToast(
            mode === 'publish'
              ? `${PROMO_SLOT_METADATA[slot.slotId].title} published live!`
              : mode === 'disable'
                ? `${PROMO_SLOT_METADATA[slot.slotId].title} disabled. Original homepage image restored.`
                : `Draft changes saved for ${PROMO_SLOT_METADATA[slot.slotId].title}.`,
            mode === 'disable' ? 'info' : 'success'
          );
          return { ok: true, saved: verified };
        } catch (err) {
          if (isFirestoreQuotaExceededError(err)) {
            quotaExhaustedRef.current = true;
            markFirestoreWriteQuotaExhausted(err);
          } else {
            console.error('Firestore saveHomepagePromoSlot error:', err);
          }
          const friendlyMsg = getFirestoreFriendlyErrorMessage(
            err,
            'Failed to persist promotional campaign to Firebase. Your draft changes remain intact.'
          );
          options?.onError?.(friendlyMsg);
          pushToast(friendlyMsg, 'error');
          return { ok: false, error: friendlyMsg };
        }
      }

      setHomepagePromoSlots((prev) => ({
        ...prev,
        [slot.slotId]: nextSlot,
      }));
      pushToast(
        mode === 'publish'
          ? `${PROMO_SLOT_METADATA[slot.slotId].title} published.`
          : mode === 'disable'
            ? `${PROMO_SLOT_METADATA[slot.slotId].title} disabled.`
            : `Draft changes saved.`,
        mode === 'disable' ? 'info' : 'success'
      );
      return { ok: true, saved: nextSlot };
    },
    [isVerifiedStaff, firebaseUser, activeAdminRole, getAuthHeaders, appendAudit, pushToast]
  );

  // ============================================================================
  // CATEGORIES, STANDALONE LANDING PAGE BUILDER, NEWSLETTER, NOTIFICATIONS & LOGIN HISTORY
  // ============================================================================

  const saveCategory: StoreContextValue['saveCategory'] = useCallback(
    async (payload) => {
      const cleanName = payload.name.trim();
      if (cleanName.length < 2) {
        return { ok: false, error: 'Category name must be at least 2 characters.' };
      }
      const nowIso = new Date().toISOString();
      const categoryRecord: CategoryRecord = {
        id: payload.id || `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        slug:
          (payload.slug || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-') ||
          cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        imageUrl: payload.imageUrl || '',
        description: payload.description || '',
        subcategories: Array.isArray(payload.subcategories) ? payload.subcategories : [],
        active: payload.active !== undefined ? Boolean(payload.active) : true,
        showOnHomepage: payload.showOnHomepage !== undefined ? Boolean(payload.showOnHomepage) : true,
        displayOrder: Number.isFinite(Number(payload.displayOrder)) ? Number(payload.displayOrder) : categories.length + 1,
        createdAt: payload.createdAt || nowIso,
        updatedAt: nowIso,
      };
      if (runtimeModeRef.current === 'mysql' && isVerifiedStaff) {
        try {
          const resp = await independentFetch('/api/admin/mysql/categories', {
            method: 'POST',
            headers: await getAuthHeaders(),
            body: JSON.stringify({ category: categoryRecord }),
          });
          const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; category?: CategoryRecord; error?: string };
          if (!resp.ok || !data.ok) {
            return { ok: false, error: data.error || 'Could not save category in MySQL.' };
          }
          const savedCat = data.category || categoryRecord;
          setCategories((prev) => {
            const exists = prev.some((c) => c.id === savedCat.id);
            const next = exists ? prev.map((c) => (c.id === savedCat.id ? savedCat : c)) : [...prev, savedCat];
            return next.sort((a, b) => a.displayOrder - b.displayOrder);
          });
          appendAudit(payload.id ? 'Updated category' : 'Created category', 'categories', savedCat.id, savedCat.name);
          pushToast(`Category "${savedCat.name}" saved.`);
          return { ok: true, category: savedCat };
        } catch {
          return { ok: false, error: 'Unable to save category to MySQL.' };
        }
      }
      try {
        const resp = await independentFetch('/api/categories', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify(categoryRecord),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; categories?: CategoryRecord[]; error?: string };
        if (resp.ok && data.ok && Array.isArray(data.categories)) {
          setCategories(data.categories);
        } else {
          setCategories((prev) => {
            const exists = prev.some((c) => c.id === categoryRecord.id);
            const next = exists ? prev.map((c) => (c.id === categoryRecord.id ? categoryRecord : c)) : [...prev, categoryRecord];
            return next.sort((a, b) => a.displayOrder - b.displayOrder);
          });
        }
      } catch {
        setCategories((prev) => {
          const exists = prev.some((c) => c.id === categoryRecord.id);
          const next = exists ? prev.map((c) => (c.id === categoryRecord.id ? categoryRecord : c)) : [...prev, categoryRecord];
          return next.sort((a, b) => a.displayOrder - b.displayOrder);
        });
      }
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('saveCategory', () => fsSaveCategory(categoryRecord));
      }
      appendAudit(payload.id ? 'Updated category' : 'Created category', 'categories', categoryRecord.id, categoryRecord.name);
      pushToast(`Category "${categoryRecord.name}" saved.`);
      return { ok: true, category: categoryRecord };
    },
    [categories.length, getAuthHeaders, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const deleteCategory: StoreContextValue['deleteCategory'] = useCallback(
    async (categoryId) => {
      const target = categories.find((c) => c.id === categoryId);
      setCategories((prev) => prev.filter((c) => c.id !== categoryId));
      if (runtimeModeRef.current === 'mysql' && isVerifiedStaff) {
        try {
          await independentFetch(`/api/admin/mysql/categories/${encodeURIComponent(categoryId)}`, {
            method: 'DELETE',
            headers: await getAuthHeaders(),
          });
        } catch {
          // Non-blocking fallback
        }
        appendAudit('Deleted category', 'categories', categoryId, target?.name || categoryId);
        pushToast('Category removed.', 'info');
        return;
      }
      try {
        await independentFetch(`/api/categories/${encodeURIComponent(categoryId)}`, {
          method: 'DELETE',
          headers: await getAuthHeaders(),
        });
      } catch {
        // Ignore API failure fallback
      }
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('deleteCategory', () => fsDeleteCategory(categoryId));
      }
      appendAudit('Deleted category', 'categories', categoryId, target?.name || categoryId);
      pushToast('Category removed.', 'info');
    },
    [categories, getAuthHeaders, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const saveLandingPageDraft: StoreContextValue['saveLandingPageDraft'] = useCallback(
    async (draft) => {
      const nowIso = new Date().toISOString();
      const nextCfg: LandingPageConfig = {
        ...landingPageConfig,
        draft,
        updatedAt: nowIso,
        updatedBy: firebaseUser?.email || activeAdminRole || 'super_admin',
      };
      setLandingPageConfig(nextCfg);
      try {
        const resp = await fetch('/api/landing-page/draft', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({ draft }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; config?: LandingPageConfig };
        if (resp.ok && data.ok && data.config) setLandingPageConfig(data.config);
      } catch {
        // Local fallback already applied
      }
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('saveLandingPageDraft', () => fsSaveLandingPageConfig(nextCfg));
      }
      appendAudit('Saved landing page draft', 'landing_pages', 'main');
      pushToast('Landing page draft saved.');
      return true;
    },
    [landingPageConfig, firebaseUser, activeAdminRole, getAuthHeaders, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const publishLandingPage: StoreContextValue['publishLandingPage'] = useCallback(
    async (draftOverride) => {
      const draftToPublish = draftOverride || landingPageConfig.draft;
      const nowIso = new Date().toISOString();
      const nextCfg: LandingPageConfig = {
        ...landingPageConfig,
        status: 'published',
        draft: draftToPublish,
        published: draftToPublish,
        publishedAt: nowIso,
        updatedAt: nowIso,
        updatedBy: firebaseUser?.email || activeAdminRole || 'super_admin',
      };
      setLandingPageConfig(nextCfg);
      try {
        const resp = await fetch('/api/landing-page/publish', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify({ draft: draftToPublish }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; config?: LandingPageConfig };
        if (resp.ok && data.ok && data.config) setLandingPageConfig(data.config);
      } catch {
        // Fallback already applied
      }
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('publishLandingPage', () => fsSaveLandingPageConfig(nextCfg));
      }
      appendAudit('Published standalone landing page', 'landing_pages', 'main');
      pushToast('Landing page is now LIVE!');
      return true;
    },
    [landingPageConfig, firebaseUser, activeAdminRole, getAuthHeaders, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]
  );

  const unpublishLandingPage: StoreContextValue['unpublishLandingPage'] = useCallback(async () => {
    const nowIso = new Date().toISOString();
    const nextCfg: LandingPageConfig = {
      ...landingPageConfig,
      status: 'draft',
      updatedAt: nowIso,
      updatedBy: firebaseUser?.email || activeAdminRole || 'super_admin',
    };
    setLandingPageConfig(nextCfg);
    try {
      const resp = await fetch('/api/landing-page/unpublish', {
        method: 'POST',
        headers: await getAuthHeaders(),
      });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; config?: LandingPageConfig };
      if (resp.ok && data.ok && data.config) setLandingPageConfig(data.config);
    } catch {
      // Fallback already applied
    }
    if (isVerifiedStaff) {
      runBackgroundFirestoreWrite('unpublishLandingPage', () => fsSaveLandingPageConfig(nextCfg));
    }
    appendAudit('Unpublished standalone landing page', 'landing_pages', 'main');
    pushToast('Landing page unpublished.', 'info');
    return true;
  }, [landingPageConfig, firebaseUser, activeAdminRole, getAuthHeaders, isVerifiedStaff, runBackgroundFirestoreWrite, appendAudit, pushToast]);

  const refreshNewsletterSubscribers = useCallback(async () => {
    try {
      const resp = await fetch('/api/newsletter', { headers: await getAuthHeaders() });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; subscribers?: NewsletterSubscriber[] };
      if (resp.ok && data.ok && Array.isArray(data.subscribers)) {
        setNewsletterSubscribers(data.subscribers);
      }
    } catch {
      // Non-blocking
    }
  }, [getAuthHeaders]);

  const deleteNewsletterSubscriber: StoreContextValue['deleteNewsletterSubscriber'] = useCallback(
    async (subscriberId) => {
      setNewsletterSubscribers((prev) => prev.filter((s) => s.id !== subscriberId));
      try {
        await fetch(`/api/newsletter/${encodeURIComponent(subscriberId)}`, {
          method: 'DELETE',
          headers: await getAuthHeaders(),
        });
      } catch {
        // Ignore fallback
      }
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('deleteNewsletterSubscriber', () => fsDeleteNewsletterSubscriber(subscriberId));
      }
      pushToast('Subscriber removed.', 'info');
    },
    [getAuthHeaders, isVerifiedStaff, runBackgroundFirestoreWrite, pushToast]
  );

  const updateNotificationPreferences: StoreContextValue['updateNotificationPreferences'] = useCallback(
    async (patch) => {
      const next: NotificationPreferences = {
        ...notificationPreferences,
        ...patch,
        events: {
          ...notificationPreferences.events,
          ...(patch.events || {}),
        },
        updatedAt: new Date().toISOString(),
      };
      setNotificationPreferences(next);
      setStoreSettings((prev) => ({
        ...prev,
        adminSoundEnabled: next.soundEnabled,
        adminSoundVolume: next.soundVolume,
        telegramAlertsEnabled: next.telegramEnabled,
        notificationEvents: next.events,
      }));
      try {
        await fetch('/api/notifications/preferences', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify(next),
        });
      } catch {
        // Ignore API error
      }
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('saveNotificationPreferences', () => fsSaveNotificationPreferences(next));
      }
      pushToast('Notification preferences updated.');
      return true;
    },
    [notificationPreferences, getAuthHeaders, isVerifiedStaff, runBackgroundFirestoreWrite, pushToast]
  );

  const markNotificationsRead: StoreContextValue['markNotificationsRead'] = useCallback(async (ids) => {
    setNotificationFeed((prev) =>
      prev.map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n))
    );
    try {
      await fetch('/api/notifications/mark-read', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify({ ids }),
      });
    } catch {
      // Non-blocking
    }
  }, [getAuthHeaders]);

  const triggerAdminNotificationEvent: StoreContextValue['triggerAdminNotificationEvent'] = useCallback(
    async (params) => {
      try {
        const resp = await fetch('/api/notifications/event', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify(params),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; item?: AdminNotificationItem };
        if (resp.ok && data.ok && data.item) {
          setNotificationFeed((prev) => [data.item!, ...prev].slice(0, 120));
        }
      } catch {
        // Non-blocking
      }
    },
    [getAuthHeaders]
  );

  const recordAdminLogin: StoreContextValue['recordAdminLogin'] = useCallback(
    async (status = 'success') => {
      if (!firebaseUser || !activeAdminRole) return;
      const entry: LoginHistoryRecord = {
        id: `lh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        uid: firebaseUser.uid,
        email: firebaseUser.email || 'admin@orliva.bd',
        displayName: firebaseUser.displayName || 'ORLIVA Admin',
        role: activeAdminRole,
        status,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 180) : 'Web Browser',
        createdAt: new Date().toISOString(),
      };
      setLoginHistory((prev) => [entry, ...prev].slice(0, 80));
      try {
        await fetch('/api/admin/login-history', {
          method: 'POST',
          headers: await getAuthHeaders(),
          body: JSON.stringify(entry),
        });
      } catch {
        // Non-blocking
      }
      if (isVerifiedStaff) {
        runBackgroundFirestoreWrite('appendLoginHistory', () => fsAppendLoginHistory(entry));
      }
    },
    [firebaseUser, activeAdminRole, getAuthHeaders, isVerifiedStaff, runBackgroundFirestoreWrite]
  );

  useEffect(() => {
    if (authReady && firebaseUser && activeAdminRole && route.startsWith('/admin')) {
      const sessionKey = `${firebaseUser.uid}:${activeAdminRole}`;
      if (recordedLoginSessionRef.current !== sessionKey) {
        recordedLoginSessionRef.current = sessionKey;
        void recordAdminLogin('success');
      }
    }
  }, [authReady, firebaseUser, activeAdminRole, route, recordAdminLogin]);

  const exportFullBackupJson = useCallback(() => {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        version: 'orliva-admin-backup-v1',
        categories,
        products,
        coupons,
        suppliers,
        storeSettings,
        landingPageConfig,
        courierSettings,
        notificationPreferences,
      },
      null,
      2
    );
  }, [categories, products, coupons, suppliers, storeSettings, landingPageConfig, courierSettings, notificationPreferences]);

  const restoreFullBackupJson: StoreContextValue['restoreFullBackupJson'] = useCallback(
    async (jsonText) => {
      try {
        const parsed = JSON.parse(jsonText) as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object' || !parsed.version) {
          return { ok: false, error: 'Invalid ORLIVA backup JSON file.' };
        }
        if (Array.isArray(parsed.categories)) setCategories(parsed.categories as CategoryRecord[]);
        if (Array.isArray(parsed.products)) setProducts((parsed.products as Product[]).map(normalizeProductRecord));
        if (Array.isArray(parsed.coupons)) setCoupons(parsed.coupons as Coupon[]);
        if (Array.isArray(parsed.suppliers)) setSuppliers(parsed.suppliers as Supplier[]);
        if (parsed.storeSettings && typeof parsed.storeSettings === 'object') {
          await updateStoreSettings(parsed.storeSettings as Partial<StoreSettings>, 'Restored store settings from backup.');
        }
        if (parsed.landingPageConfig && typeof parsed.landingPageConfig === 'object') {
          const lp = parsed.landingPageConfig as LandingPageConfig;
          setLandingPageConfig(lp);
          if (lp.draft) await saveLandingPageDraft(lp.draft);
        }
        appendAudit('Restored workspace configuration from JSON backup', 'storeSettings', 'backup_restore');
        pushToast('Backup restored successfully.');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Failed to parse backup JSON.' };
      }
    },
    [updateStoreSettings, saveLandingPageDraft, appendAudit, pushToast]
  );

  return (
    <StoreContext.Provider
      value={{
        route,
        navigate,
        language,
        setLanguage,
        cartOpen,
        setCartOpen,
        quickViewProductId,
        setQuickViewProductId,
        toasts,
        pushToast,
        runtimeMode,
        mysqlUser,
        geminiConfigured,
        aiFeaturesEnabled,
        toggleAiFeatures,
        reloadRuntimeConfig,
        reloadMysqlSession,
        authReady,
        firebaseUser,
        cloudConnected,
        isDemoMode,
        syncedCollections,
        lastSyncedAt,
        firestoreQuotaPaused,
        retryFirestoreCloudWrites,
        refreshFromFirestore,
        activeAdminRole,
        setDemoAdminRole,
        loginWithGoogle,
        logout,
        seedFirestoreCatalog,
        seedingCloud,
        products,
        stockBreakdownMap,
        getProductStock,
        orders,
        customers,
        stockMovements,
        verificationCodes,
        suppliers,
        purchases,
        payments,
        paymentTransactions,
        paymentGatewayStatuses,
        manualPaymentSettings,
        paymentSubmissions,
        paymentVerifications,
        expenses,
        coupons,
        reviews,
        returnRequests,
        storeSettings,
        courierSettings,
        adminUsers,
        auditLogs,
        integrationStatus,
        categories,
        landingPageConfig,
        newsletterSubscribers,
        notificationPreferences,
        notificationFeed,
        unreadNotificationCount,
        loginHistory,
        refreshIntegrationStatus,
        refreshPaymentTransactionsFromServer,
        refreshManualPayments,
        cart,
        wishlist,
        savedAddresses,
        addToCart,
        updateCartQty,
        removeFromCart,
        clearCart,
        toggleWishlist,
        addSavedAddress,
        removeSavedAddress,
        subscribeNewsletter,
        placeOrder,
        syncPaymentStatusFromServer,
        verifyPaymentWithServer,
        cancelPendingPayment,
        updatePaymentGatewayConfig,
        testPaymentGateway,
        reconcilePaymentTransaction,
        updateManualPaymentMethod,
        updateManualCodEnabled,
        uploadPaymentScreenshot,
        placeManualMobileOrder,
        verifyManualPaymentSubmission,
        rejectManualPaymentSubmission,
        verifyProductCode,
        submitReview,
        submitReturnRequest,
        saveProduct,
        migrateExistingProductsBilingualData,
        deleteProduct,
        recordStockIn,
        recordStockOutOrAdjust,
        reconcilePhysicalStock,
        updateOrderStatus,
        updateOrderCustomer,
        editOrderDetails,
        updateOrderNotes,
        deleteOrder,
        saveCustomer,
        deleteCustomer,
        updateCustomerRiskNote,
        toggleCustomerBlocked,
        generateVerificationCodes,
        toggleVerificationFlag,
        deleteVerificationCode,
        updateCourierSettings,
        testCourierConnection,
        bookCourierForOrder,
        syncCourierStatus,
        syncAllActiveCouriers,
        cancelCourierForOrder,
        reconcilePayment,
        addExpense,
        updateExpense,
        deleteExpense,
        toggleExpenseFinalized,
        addSupplier,
        updateSupplier,
        deleteSupplier,
        createPurchaseOrder,
        recordSupplierPayment,
        addCoupon,
        toggleCouponActive,
        updateStoreSettings,
        toggleReviewApproval,
        updateReturnRequestStatus,
        addAdminStaff,
        updateAdminStaffRole,
        resetDemoData,
        homepageCampaigns,
        advertisingSettings,
        homepagePromoSlots,
        saveHomepageCampaign,
        deleteHomepageCampaign,
        reorderHomepageCampaigns,
        updateAdvertisingSettings,
        saveHomepagePromoSlot,
        saveCategory,
        deleteCategory,
        saveLandingPageDraft,
        publishLandingPage,
        unpublishLandingPage,
        refreshNewsletterSubscribers,
        deleteNewsletterSubscriber,
        updateNotificationPreferences,
        markNotificationsRead,
        triggerAdminNotificationEvent,
        recordAdminLogin,
        exportFullBackupJson,
        restoreFullBackupJson,
        adminSessionId,
        twoFactorGateRequired,
        twoFactorChecking,
        completeTwoFactorVerification,
        ensureUidAdminRecord,
        syncOwnAdminProfile,
        refreshAdminAuthUser,
        getAdminAuthHeaders: getAuthHeaders,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
};

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
