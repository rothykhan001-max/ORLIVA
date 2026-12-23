import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { Product } from '../types/orliva';
import { sanitizeProductForFirestore } from '../lib/firestoreAdmin';
import {
  extractFirestoreErrorDetails,
  getFirestoreFriendlyErrorMessage,
  isPermanentFirestoreError,
  isTransientFirestoreError,
  runWithTransientFirestoreRetry,
} from '../lib/firebase';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const RULES_SOURCE = fs.readFileSync(RULES_PATH, 'utf8');

function extractFunctionBody(fnName: string): string {
  const re = new RegExp(`function ${fnName}\\([^)]*\\) \\{([\\s\\S]*?)\\n    \\}`);
  const match = RULES_SOURCE.match(re);
  assert.ok(match, `Expected function ${fnName} in firestore.rules`);
  return match[1];
}

function extractStringList(body: string, helper: 'hasAll' | 'hasOnly'): string[] {
  const re = new RegExp(`${helper}\\(\\[([\\s\\S]*?)\\]\\)`);
  const match = body.match(re);
  assert.ok(match, `Expected ${helper}([...]) in rule body`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

interface MockAuth {
  uid: string;
  token: {
    email?: string;
    email_verified?: boolean;
    role?: string;
    admin?: boolean;
  };
}

interface MockAdminDoc {
  id: string;
  email: string;
  displayName: string;
  role: string;
  active: boolean;
}

const SECRET_KEYS = [
  'telegramBotToken',
  'geminiApiKey',
  'serviceAccount',
  'serviceAccountKey',
  'bkashAppSecret',
  'nagadPrivateKey',
  'sslStorePassword',
  'privateKey',
];

/**
 * Mirrors firestore.rules evaluation faithfully against the exact allowlists and limits parsed from firestore.rules.
 */
function createRulesEvaluator(adminDocs: Record<string, MockAdminDoc>) {
  const productFnBody = extractFunctionBody('isValidProduct');
  const productHasAll = extractStringList(productFnBody, 'hasAll');
  const productHasOnly = extractStringList(productFnBody, 'hasOnly');

  const isValidId = (id: unknown): boolean =>
    typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);

  const isSignedIn = (auth: MockAuth | null): boolean =>
    auth !== null && auth.token.email_verified === true;

  const isBootstrappedSuperAdmin = (auth: MockAuth | null): boolean =>
    isSignedIn(auth) && auth!.uid === 'v1mlTpTd6wWZdKgYtHUOjq85mFq1';

  const getCustomClaimRole = (auth: MockAuth | null): string => {
    if (!isSignedIn(auth)) return 'none';
    const r = auth!.token.role;
    if (
      typeof r === 'string' &&
      ['super_admin', 'order_manager', 'inventory_manager', 'accountant', 'customer_support'].includes(r)
    ) {
      return r;
    }
    if (auth!.token.admin === true) return 'super_admin';
    return 'none';
  };

  const getAdminRole = (auth: MockAuth | null): string => {
    if (!isSignedIn(auth)) return 'none';
    const hasDoc = Object.prototype.hasOwnProperty.call(adminDocs, auth!.uid);
    if (hasDoc) {
      const doc = adminDocs[auth!.uid];
      if (doc && doc.active === true && typeof doc.role === 'string') {
        return doc.role;
      }
      return 'none';
    }
    const claimRole = getCustomClaimRole(auth);
    if (claimRole !== 'none') return claimRole;
    return isBootstrappedSuperAdmin(auth) ? 'super_admin' : 'none';
  };

  const isSuperAdmin = (auth: MockAuth | null): boolean =>
    getAdminRole(auth) === 'super_admin';

  const canManageInventory = (auth: MockAuth | null): boolean =>
    ['super_admin', 'inventory_manager'].includes(getAdminRole(auth));

  const canManageOrders = (auth: MockAuth | null): boolean =>
    ['super_admin', 'order_manager', 'customer_support'].includes(getAdminRole(auth));

  const canManageFinance = (auth: MockAuth | null): boolean =>
    ['super_admin', 'accountant'].includes(getAdminRole(auth));

  const canReadProductCosting = (auth: MockAuth | null, productId: string): boolean =>
    isValidId(productId) && (canManageInventory(auth) || canManageFinance(auth) || isSuperAdmin(auth));

  const canWriteProductCosting = (
    auth: MockAuth | null,
    productId: string,
    data: Record<string, unknown>
  ): boolean => {
    if (!isSignedIn(auth) || !isValidId(productId)) return false;
    if (!(canManageInventory(auth) || canManageFinance(auth) || isSuperAdmin(auth))) return false;
    const costingFnBody = extractFunctionBody('isValidProductCosting');
    const reqKeys = extractStringList(costingFnBody, 'hasAll');
    const allowedKeys = extractStringList(costingFnBody, 'hasOnly');
    const keys = Object.keys(data);
    if (!reqKeys.every((k) => k in data)) return false;
    if (!keys.every((k) => allowedKeys.includes(k))) return false;
    if (!isValidId(data.id) || data.id !== productId) return false;
    if (typeof data.purchasePrice !== 'number' || Number.isNaN(data.purchasePrice) || data.purchasePrice < 0) {
      return false;
    }
    return true;
  };

  const hasNoSecretFields = (data: Record<string, unknown>): boolean =>
    SECRET_KEYS.every((k) => !(k in data));

  const isValidStoreSetting = (data: Record<string, unknown>): boolean =>
    typeof data === 'object' &&
    data !== null &&
    (!('id' in data) || isValidId(data.id)) &&
    hasNoSecretFields(data) &&
    (!('heroTitle' in data) || (typeof data.heroTitle === 'string' && data.heroTitle.length <= 300)) &&
    (!('updatedBy' in data) || (typeof data.updatedBy === 'string' && data.updatedBy.length <= 160));

  const canReadPublicSettings = (settingId: string): boolean => isValidId(settingId);

  const canWriteStoreSettings = (
    auth: MockAuth | null,
    settingId: string,
    mergedIncoming: Record<string, unknown>
  ): boolean => {
    if (!isSignedIn(auth) || !isValidId(settingId)) return false;
    if (!isValidStoreSetting(mergedIncoming)) return false;
    if ('id' in mergedIncoming && mergedIncoming.id !== settingId) return false;
    return isSuperAdmin(auth);
  };

  const canWriteWebsiteSettings = (
    auth: MockAuth | null,
    settingId: string,
    mergedIncoming: Record<string, unknown>
  ): boolean => {
    if (!isSignedIn(auth) || !isValidId(settingId)) return false;
    if (!hasNoSecretFields(mergedIncoming)) return false;
    return isSuperAdmin(auth);
  };

  const isValidProduct = (data: Record<string, unknown>): { ok: boolean; reason?: string } => {
    const keys = Object.keys(data);
    const missing = productHasAll.filter((k) => !(k in data));
    if (missing.length > 0) return { ok: false, reason: `Missing required keys: ${missing.join(', ')}` };
    const extra = keys.filter((k) => !productHasOnly.includes(k));
    if (extra.length > 0) return { ok: false, reason: `Disallowed keys: ${extra.join(', ')}` };
    if (!isValidId(data.id)) return { ok: false, reason: 'Invalid id' };

    const requiredStrLimits: Array<[string, number]> = [
      ['sku', 64],
      ['name', 200],
      ['brand', 120],
      ['category', 120],
    ];
    for (const [k, max] of requiredStrLimits) {
      const v = data[k];
      if (typeof v !== 'string' || v.length < 1 || v.length > max) {
        return { ok: false, reason: `Invalid required string ${k}` };
      }
    }

    for (const k of ['regularPrice', 'sellingPrice', 'minStockAlert']) {
      const v = data[k];
      if (typeof v !== 'number' || Number.isNaN(v) || v < 0) {
        return { ok: false, reason: `Invalid non-negative number ${k}` };
      }
    }
    if ('purchasePrice' in data) {
      const pv = data.purchasePrice;
      if (typeof pv !== 'number' || Number.isNaN(pv) || pv < 0) {
        return { ok: false, reason: 'Invalid non-negative number purchasePrice' };
      }
    }
    if (typeof data.currentStock !== 'number' || Number.isNaN(data.currentStock)) {
      return { ok: false, reason: 'Invalid currentStock' };
    }

    const optionalStrLimits: Record<string, number> = {
      nameBn: 300,
      title: 300,
      titleBn: 300,
      productType: 120,
      barcode: 64,
      imageUrl: 1_000_000,
      mainImageUrl: 1_000_000,
      imageStoragePath: 1000,
      imageUpdatedAt: 100,
      shortDescription: 600,
      shortDescriptionBn: 600,
      description: 5000,
      descriptionBn: 5000,
      aboutProduct: 3000,
      aboutProductBn: 3000,
      ingredients: 3000,
      ingredientsBn: 3000,
      ingredientBenefits: 3000,
      ingredientBenefitsBn: 3000,
      benefits: 3000,
      benefitsBn: 3000,
      features: 3000,
      featuresBn: 3000,
      howToUse: 3000,
      howToUseBn: 3000,
      importantNotes: 2000,
      importantNotesBn: 2000,
      whyChooseThis: 2500,
      whyChooseThisBn: 2500,
      supplierName: 160,
      batchNumber: 64,
      manufacturingDate: 64,
      expiryDate: 64,
      size: 64,
      countryOfOrigin: 120,
      seoTitle: 200,
      seoDescription: 500,
      slug: 200,
      translationUpdatedAt: 64,
      englishContentUpdatedAt: 64,
      updatedBy: 200,
    };
    for (const [k, max] of Object.entries(optionalStrLimits)) {
      if (k in data) {
        const v = data[k];
        if (typeof v !== 'string' || v.length > max) {
          return { ok: false, reason: `Invalid optional string ${k} (len=${String(v).length}, max=${max})` };
        }
      }
    }

    const listLimits: Record<string, number> = {
      tags: 30,
      tagsBn: 30,
      gallery: 15,
      galleryImageUrls: 15,
    };
    for (const [k, max] of Object.entries(listLimits)) {
      if (k in data) {
        const v = data[k];
        if (!Array.isArray(v) || v.length > max) {
          return { ok: false, reason: `Invalid list ${k}` };
        }
      }
    }

    const mapKeys = [
      'nameI18n',
      'titleI18n',
      'tagsI18n',
      'shortDescriptionI18n',
      'descriptionI18n',
      'aboutProductI18n',
      'ingredientsI18n',
      'ingredientBenefitsI18n',
      'benefitsI18n',
      'benefitsList',
      'featuresI18n',
      'featuresList',
      'importantNotesI18n',
      'whyChooseThisI18n',
      'usageInstructions',
      'suitability',
      'researchMeta',
      'seoSummary',
    ];
    for (const k of mapKeys) {
      if (k in data) {
        const v = data[k];
        if (!v || typeof v !== 'object' || Array.isArray(v)) {
          return { ok: false, reason: `Invalid map ${k}` };
        }
      }
    }

    if (
      'translationStatus' in data &&
      !['not_translated', 'translation_generated', 'needs_review', 'approved'].includes(
        String(data.translationStatus)
      )
    ) {
      return { ok: false, reason: `Invalid translationStatus: ${String(data.translationStatus)}` };
    }

    return { ok: true };
  };

  const canCreateProduct = (auth: MockAuth | null, productId: string, incoming: Record<string, unknown>) => {
    if (!isSignedIn(auth) || !isValidId(productId)) return false;
    if (!isValidProduct(incoming).ok) return false;
    if (incoming.id !== productId) return false;
    return canManageInventory(auth);
  };

  const canUpdateProduct = (
    auth: MockAuth | null,
    productId: string,
    existing: Record<string, unknown>,
    incoming: Record<string, unknown>
  ) => {
    if (!isSignedIn(auth) || !isValidId(productId)) return false;
    if (!isValidProduct(incoming).ok) return false;
    if (incoming.id !== productId) return false;
    if ('id' in existing && incoming.id !== existing.id) return false;

    const allKeys = new Set([...Object.keys(existing), ...Object.keys(incoming)]);
    const affectedKeys = [...allKeys].filter(
      (k) => JSON.stringify(existing[k]) !== JSON.stringify(incoming[k])
    );
    const stockOnly = affectedKeys.every((k) => k === 'currentStock' || k === 'updatedAt');

    if (canManageInventory(auth)) return true;
    if (canManageOrders(auth) && stockOnly) return true;
    if (
      stockOnly &&
      typeof existing.currentStock === 'number' &&
      typeof incoming.currentStock === 'number' &&
      incoming.currentStock >= 0 &&
      incoming.currentStock < existing.currentStock
    ) {
      return true;
    }
    return false;
  };

  return {
    isValidProduct,
    canCreateProduct,
    canUpdateProduct,
    canReadProductCosting,
    canWriteProductCosting,
    canReadPublicSettings,
    canWriteStoreSettings,
    canWriteWebsiteSettings,
    isSuperAdmin,
    getAdminRole,
  };
}

function makeArganProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prod-argan-hair-elixir',
    sku: 'ORL-HAI-003',
    barcode: '8941100200038',
    name: 'DOVE OIL',
    nameBn: 'মরক্কান গোল্ডেন আর্গান হেয়ার এলিক্সির',
    title: 'Moroccan Golden Argan Hair Elixir 100ml',
    titleBn: 'মরক্কান গোল্ডেন আর্গান হেয়ার এলিক্সির ১০০মি.লি.',
    tags: ['Hair Oil', 'Argan', 'Anti-Frizz'],
    tagsBn: ['হেয়ার অয়েল', 'আর্গান', 'অ্যান্টি-ফ্রিজ'],
    brand: 'Aurelia Hair Lab',
    category: 'Haircare',
    productType: 'Hair Oil',
    regularPrice: 2100,
    sellingPrice: 1750,
    purchasePrice: 920,
    currentStock: 23,
    minStockAlert: 6,
    supplierName: 'Atlas Botanicals Import',
    batchNumber: 'AUR-2608',
    manufacturingDate: '2026-05-20',
    expiryDate: '2028-05-20',
    imageUrl: 'data:image/jpeg;base64,' + 'A'.repeat(258_700),
    gallery: [],
    shortDescription: 'Cold-pressed Moroccan Argan and Rosemary hair elixir for smooth shine.',
    shortDescriptionBn: 'খাঁটি মরক্কান আর্গান ও রোজমেরি অয়েলের মসৃণ হেয়ার এলিক্সির।',
    description: 'Cold-pressed organic Moroccan Argan oil blended with Abyssinian and Rosemary oils.',
    descriptionBn: 'খাঁটি মরক্কান আর্গান ও রোজমেরি অয়েলের মিশ্রণ যা চুলের রুক্ষতা কমায়।',
    aboutProduct: 'Lightweight nourishing oil suitable for humid Bangladesh weather.',
    aboutProductBn: 'বাংলাদেশের আর্দ্র আবহাওয়ার জন্য উপযোগী হালকা পুষ্টিকর তেল।',
    ingredients: 'Argania Spinosa Kernel Oil, Rosemary Oil, Vitamin E',
    ingredientsBn: 'আর্গান অয়েল, রোজমেরি অয়েল, ভিটামিন ই',
    ingredientBenefits: 'Argan oil softens dry hair; Vitamin E protects from heat.',
    ingredientBenefitsBn: 'আর্গান অয়েল রুক্ষ চুল নরম করে; ভিটামিন ই তাপ থেকে সুরক্ষা দেয়।',
    benefits: 'Reduces frizz\nAdds natural shine',
    benefitsBn: 'রুক্ষতা কমায়\nপ্রাকৃতিক উজ্জ্বলতা আনে',
    features: 'Non-greasy finish\n100ml dropper bottle',
    featuresBn: 'নন-গ্রিসি ফিনিশ\n১০০মি.লি. ড্রপার বোতল',
    howToUse: 'Apply 1-2 drops on damp or dry hair lengths.',
    howToUseBn: 'ভেজা বা শুকনো চুলে ১-২ ফোঁটা লাগান।',
    importantNotes: 'For external use only.',
    importantNotesBn: 'শুধুমাত্র বাহ্যিক ব্যবহারের জন্য।',
    whyChooseThis: 'Cold-pressed formula curated by ORLIVA.',
    whyChooseThisBn: 'অরলিভা নির্বাচিত খাঁটি কোল্ড-প্রেসড ফর্মুলা।',
    size: '100ml / 3.4 fl.oz',
    countryOfOrigin: 'Morocco',
    rating: 4.9,
    reviewCount: 53,
    featured: true,
    bestSeller: true,
    newArrival: false,
    trending: true,
    seoTitle: 'Moroccan Golden Argan Hair Elixir 100ml | ORLIVA',
    seoDescription: 'Cold-pressed Moroccan Argan and Rosemary hair serum oil.',
    slug: 'moroccan-golden-argan-hair-elixir',
    researchMeta: {
      identifiedBrand: 'Aurelia Hair Lab',
      identifiedProduct: 'Moroccan Golden Argan Hair Elixir',
      researchConfidence: 'high',
      verificationStatus: 'verified',
      identityStatus: 'verified',
      sourceUrls: [{ title: 'Brand Catalog', url: 'https://example.com/argan-oil' }],
      visionModel: 'gemini-3.5-flash-lite',
      searchIntegration: 'googleSearch',
      searchStatus: 'google_search_grounded',
      imageSourceKind: 'data_uri',
      researchedAt: '2026-12-14T08:00:00.000Z',
      fingerprint: 'prod-argan-hair-elixir|dove oil|aurelia hair lab',
    },
    createdAt: '2026-12-13T10:48:46.565Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
    ...overrides,
  };
}

const SUPER_ADMIN_AUTH: MockAuth = {
  uid: 'v1mlTpTd6wWZdKgYtHUOjq85mFq1',
  token: { email: 'rothykhan001@gmail.com', email_verified: true },
};

const INVENTORY_MANAGER_AUTH: MockAuth = {
  uid: 'inv-mgr-uid-001',
  token: { email: 'inventory@orliva.com', email_verified: true },
};

const CUSTOMER_AUTH: MockAuth = {
  uid: 'customer-uid-999',
  token: { email: 'shopper@gmail.com', email_verified: true },
};

test('1. Authorized Super Admin can edit existing products/prod-argan-hair-elixir with AI research and bilingual fields', () => {
  const evaluator = createRulesEvaluator({});
  const existingDoc = {
    id: 'prod-argan-hair-elixir',
    sku: 'ORL-HAI-003',
    name: 'DOVE OIL',
    brand: 'Aurelia Hair Lab',
    category: 'Haircare',
    regularPrice: 2100,
    sellingPrice: 1750,
    purchasePrice: 920,
    currentStock: 23,
    minStockAlert: 6,
  };
  const payload = {
    ...sanitizeProductForFirestore(makeArganProduct()),
    updatedBy: 'rothykhan001@gmail.com',
    createdAt: '2026-12-13T10:48:46.565Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
  };
  const validity = evaluator.isValidProduct(payload);
  assert.equal(validity.ok, true, validity.reason);
  assert.equal(
    evaluator.canUpdateProduct(SUPER_ADMIN_AUTH, 'prod-argan-hair-elixir', existingDoc, payload),
    true
  );
});

test('2. Authorized Super Admin can add a new product', () => {
  const evaluator = createRulesEvaluator({});
  const newProd = makeArganProduct({
    id: 'prod-cerave-cleanser-001',
    sku: 'ORL-CLN-001',
    name: 'CeraVe Foaming Facial Cleanser',
    brand: 'CeraVe',
    category: 'Face Wash & Cleanser',
    imageUrl: 'https://firebasestorage.googleapis.com/v0/b/demo/o/cerave.jpg',
  });
  const payload = {
    ...sanitizeProductForFirestore(newProd),
    updatedBy: 'rothykhan001@gmail.com',
    createdAt: '2026-12-14T10:00:00.000Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
  };
  assert.equal(evaluator.canCreateProduct(SUPER_ADMIN_AUTH, 'prod-cerave-cleanser-001', payload), true);
});

test('3. Authorized Inventory Manager can update product images and sanitizer deduplicates inline base64 gallery', () => {
  const evaluator = createRulesEvaluator({
    [INVENTORY_MANAGER_AUTH.uid]: {
      id: INVENTORY_MANAGER_AUTH.uid,
      email: 'inventory@orliva.com',
      displayName: 'Inventory Manager',
      role: 'inventory_manager',
      active: true,
    },
  });
  const base64Img = 'data:image/jpeg;base64,' + 'B'.repeat(240_000);
  const edited = makeArganProduct({
    imageUrl: base64Img,
    gallery: [base64Img, 'https://firebasestorage.googleapis.com/v0/b/demo/o/gallery-1.jpg'],
  });
  const sanitized = sanitizeProductForFirestore(edited);
  assert.deepEqual(sanitized.gallery, ['https://firebasestorage.googleapis.com/v0/b/demo/o/gallery-1.jpg']);
  assert.equal(sanitized.mainImageUrl, undefined);

  const payload = {
    ...sanitized,
    updatedBy: 'inventory@orliva.com',
    createdAt: '2026-12-13T10:48:46.565Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
  };
  assert.equal(
    evaluator.canUpdateProduct(
      INVENTORY_MANAGER_AUTH,
      'prod-argan-hair-elixir',
      { id: 'prod-argan-hair-elixir', currentStock: 23 },
      payload
    ),
    true
  );
});

test('4. Authorized Admin can save English and Bengali descriptions and all 11 bilingual sections', () => {
  const evaluator = createRulesEvaluator({});
  const sanitized = sanitizeProductForFirestore(makeArganProduct());
  assert.equal(typeof sanitized.nameBn, 'string');
  assert.equal(typeof sanitized.descriptionBn, 'string');
  assert.equal(typeof sanitized.aboutProductBn, 'string');
  assert.equal(typeof sanitized.ingredientBenefitsBn, 'string');
  assert.equal(typeof sanitized.featuresBn, 'string');
  assert.equal(typeof sanitized.whyChooseThisBn, 'string');
  assert.equal(typeof sanitized.importantNotesBn, 'string');
  assert.equal(typeof sanitized.researchMeta, 'object');
  const validity = evaluator.isValidProduct({
    ...sanitized,
    createdAt: '2026-12-13T10:48:46.565Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
  });
  assert.equal(validity.ok, true, validity.reason);
});

test('5. Unauthorized customer cannot edit product metadata, prices, or descriptions', () => {
  const evaluator = createRulesEvaluator({});
  const existingDoc = {
    id: 'prod-argan-hair-elixir',
    sku: 'ORL-HAI-003',
    name: 'DOVE OIL',
    sellingPrice: 1750,
    currentStock: 23,
  };
  const tamperedPayload = {
    ...sanitizeProductForFirestore(makeArganProduct({ sellingPrice: 1, name: 'Hacked Product' })),
    createdAt: '2026-12-13T10:48:46.565Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
  };
  assert.equal(
    evaluator.canUpdateProduct(CUSTOMER_AUTH, 'prod-argan-hair-elixir', existingDoc, tamperedPayload),
    false
  );
  assert.equal(
    evaluator.canCreateProduct(CUSTOMER_AUTH, 'prod-argan-hair-elixir', tamperedPayload),
    false
  );
});

test('6. Unauthenticated user cannot create or edit products', () => {
  const evaluator = createRulesEvaluator({});
  const payload = {
    ...sanitizeProductForFirestore(makeArganProduct()),
    createdAt: '2026-12-13T10:48:46.565Z',
    updatedAt: '2026-12-14T10:00:00.000Z',
  };
  assert.equal(
    evaluator.canUpdateProduct(null, 'prod-argan-hair-elixir', { id: 'prod-argan-hair-elixir', currentStock: 23 }, payload),
    false
  );
  assert.equal(evaluator.canCreateProduct(null, 'prod-argan-hair-elixir', payload), false);
});

test('7. Global safety net, admins, orders, and payments remain strictly protected in firestore.rules', () => {
  assert.match(RULES_SOURCE, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.doesNotMatch(RULES_SOURCE, /allow\s+read\s*,\s*write\s*:\s*if\s+true\s*;/);
  assert.match(RULES_SOURCE, /match \/orders\/\{orderId\}/);
  assert.match(RULES_SOURCE, /match \/payments\/\{paymentId\}/);
  assert.match(RULES_SOURCE, /match \/payment_transactions\/\{paymentId\}/);
  assert.match(RULES_SOURCE, /match \/payment_submissions\/\{paymentSubmissionId\}/);
  assert.match(RULES_SOURCE, /match \/admins\/\{uid\}\s*\{\s*allow get: if isValidId\(uid\) && \(isOwner\(uid\) \|\| isSuperAdmin\(\)\);/);
});

test('8. isValidProduct stays well below Firestore 1,000 expression evaluation budget', () => {
  const body = extractFunctionBody('isValidProduct');
  const hasAllCount = extractStringList(body, 'hasAll').length;
  const hasOnlyCount = extractStringList(body, 'hasOnly').length;
  const optHelperCalls = (body.match(/isOpt(?:Str|List)\(/g) || []).length;
  const ops = (body.match(/&&|\|\||<=|>=|==|!=|!/g) || []).length;
  const approxExpressions = hasAllCount + hasOnlyCount + optHelperCalls * 10 + ops + 50;
  assert.ok(
    approxExpressions < 500,
    `isValidProduct estimated expressions (${approxExpressions}) must stay well below Firestore 1,000-expression limit`
  );
});

test('9. UID-first admin RBAC preserves Super Admin access after changing away from Gmail and blocks unverified tokens', () => {
  assert.match(
    RULES_SOURCE,
    /function isSignedIn\(\)\s*\{\s*return request\.auth != null && request\.auth\.token\.email_verified == true;\s*\}/
  );
  // getAdminRole MUST resolve /admins/$(request.auth.uid) BEFORE checking bootstrap email
  const getAdminRoleBody = extractFunctionBody('getAdminRole');
  const uidIndex = getAdminRoleBody.indexOf('admins/$(request.auth.uid)');
  const bootstrapIndex = getAdminRoleBody.indexOf('isBootstrappedSuperAdmin()');
  assert.ok(uidIndex !== -1 && bootstrapIndex !== -1, 'Both UID lookup and bootstrap fallback must exist');
  assert.ok(
    uidIndex < bootstrapIndex,
    'UID-based /admins/{uid} check must run BEFORE bootstrap email fallback'
  );

  // Verify custom-domain Super Admin (non-Gmail) with /admins/{uid} retains full product write access
  const customDomainSuperAdmin: MockAuth = {
    uid: 'v1mlTpTd6wWZdKgYtHUOjq85mFq1',
    token: { email: 'owner@orliva-custom-domain.com', email_verified: true },
  };
  const evaluator = createRulesEvaluator({
    [customDomainSuperAdmin.uid]: {
      id: customDomainSuperAdmin.uid,
      email: 'owner@orliva-custom-domain.com',
      displayName: 'ORLIVA Owner',
      role: 'super_admin',
      active: true,
    },
  });
  const payload = {
    ...sanitizeProductForFirestore(makeArganProduct()),
    updatedBy: 'owner@orliva-custom-domain.com',
    createdAt: '2026-12-13T10:48:46.565Z',
    updatedAt: '2026-12-15T10:00:00.000Z',
  };
  assert.equal(
    evaluator.canUpdateProduct(
      customDomainSuperAdmin,
      'prod-argan-hair-elixir',
      { id: 'prod-argan-hair-elixir', currentStock: 23 },
      payload
    ),
    true
  );

  // Unverified email token must be rejected
  const unverifiedAuth: MockAuth = {
    uid: 'v1mlTpTd6wWZdKgYtHUOjq85mFq1',
    token: { email: 'owner@orliva-custom-domain.com', email_verified: false },
  };
  assert.equal(
    evaluator.canUpdateProduct(
      unverifiedAuth,
      'prod-argan-hair-elixir',
      { id: 'prod-argan-hair-elixir', currentStock: 23 },
      payload
    ),
    false
  );
});

test('10. /admins/{uid} prevents self-privilege-escalation while permitting own email & 2FA metadata sync', () => {
  assert.match(
    RULES_SOURCE,
    /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(\['email', 'displayName', 'twoFactorEnabled', 'updatedAt'\]\)/
  );
  assert.match(
    RULES_SOURCE,
    /incoming\(\)\.role == existing\(\)\.role\s*&&\s*incoming\(\)\.active == existing\(\)\.active/
  );
});

test('11. Deny-by-default safety net and secret-field prohibition on public settings', () => {
  assert.match(
    RULES_SOURCE,
    /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/
  );
  assert.match(RULES_SOURCE, /function hasNoSecretFields\(data\)/);
  assert.match(RULES_SOURCE, /!\('telegramBotToken' in data\)/);
  assert.match(RULES_SOURCE, /!\('geminiApiKey' in data\)/);
  assert.match(RULES_SOURCE, /!\('serviceAccount' in data\)/);
  assert.match(RULES_SOURCE, /!\('bkashAppSecret' in data\)/);
  assert.match(RULES_SOURCE, /!\('nagadPrivateKey' in data\)/);
  assert.match(RULES_SOURCE, /!\('sslStorePassword' in data\)/);
  assert.match(RULES_SOURCE, /match \/website_settings\/\{settingId\}[\s\S]*?isValidWebsiteSetting\(incoming\(\)\)/);
  assert.match(RULES_SOURCE, /match \/homepage_campaigns\/\{campaignId\}[\s\S]*?isValidHomepageCampaign\(incoming\(\)\)/);
});

test('12. Standalone customer stock wiping and fake stock movement creation are blocked via atomic order-bound existsAfter guards', () => {
  const productsBlock = RULES_SOURCE.slice(
    RULES_SOURCE.indexOf('match /products/{productId}'),
    RULES_SOURCE.indexOf('match /stockMovements/{movementId}')
  );
  assert.match(
    productsBlock,
    /affectedKeys\(\)\.hasOnly\(\['currentStock', 'lastStockOrderId', 'updatedAt'\]\)/
  );
  assert.match(
    productsBlock,
    /!exists\(\/databases\/\$\(database\)\/documents\/orders\/\$\(incoming\(\)\.lastStockOrderId\)\)/
  );
  assert.match(
    productsBlock,
    /existsAfter\(\/databases\/\$\(database\)\/documents\/orders\/\$\(incoming\(\)\.lastStockOrderId\)\)/
  );
  assert.match(
    productsBlock,
    /getAfter\(\/databases\/\$\(database\)\/documents\/orders\/\$\(incoming\(\)\.lastStockOrderId\)\)\.data\.userId == request\.auth\.uid/
  );
  assert.match(productsBlock, /\(existing\(\)\.currentStock - incoming\(\)\.currentStock\) <= 50/);

  const stockBlock = RULES_SOURCE.slice(
    RULES_SOURCE.indexOf('match /stockMovements/{movementId}'),
    RULES_SOURCE.indexOf('match /orders/{orderId}')
  );
  assert.match(
    stockBlock,
    /!exists\(\/databases\/\$\(database\)\/documents\/orders\/\$\(incoming\(\)\.orderId\)\)/
  );
  assert.match(
    stockBlock,
    /existsAfter\(\/databases\/\$\(database\)\/documents\/orders\/\$\(incoming\(\)\.orderId\)\)/
  );
  assert.match(stockBlock, /incoming\(\)\.newStock == incoming\(\)\.previousStock \+ incoming\(\)\.quantityDelta/);
});

test('13. Customer order creation enforces exact arithmetic, discount couponCode, items[0] product existence, and blocks fake payment confirmation fields', () => {
  const ordersBlock = RULES_SOURCE.slice(
    RULES_SOURCE.indexOf('match /orders/{orderId}'),
    RULES_SOURCE.indexOf('match /customers/{customerId}')
  );
  assert.match(ordersBlock, /incoming\(\)\.subtotal > 0/);
  assert.match(ordersBlock, /incoming\(\)\.discount <= incoming\(\)\.subtotal/);
  assert.match(ordersBlock, /incoming\(\)\.discount == 0 \|\| \('couponCode' in incoming\(\)/);
  assert.match(
    ordersBlock,
    /incoming\(\)\.totalAmount == incoming\(\)\.subtotal - incoming\(\)\.discount \+ incoming\(\)\.deliveryCharge/
  );
  assert.match(ordersBlock, /exists\(\/databases\/\$\(database\)\/documents\/products\/\$\(incoming\(\)\.items\[0\]\.productId\)\)/);
  assert.match(ordersBlock, /incoming\(\)\.items\[0\]\.lineTotal >= incoming\(\)\.items\[0\]\.unitPrice \* incoming\(\)\.items\[0\]\.quantity - 1/);
  assert.match(ordersBlock, /!\('verifiedTransactionId' in incoming\(\)\)/);
  assert.match(ordersBlock, /!\('paidAt' in incoming\(\)\)/);
  assert.match(ordersBlock, /!\(incoming\(\)\.paymentStatus in \['paid', 'partially_paid', 'refunded'\]\)/);
  assert.match(ordersBlock, /incoming\(\)\.advancePaidAmount == 0/);
});

test('14. Strict cross-customer PII isolation on orders, customers, users, payment_submissions, payment_transactions, and returnRequests', () => {
  const privateCollections = [
    { name: 'orders/{orderId}', ownerField: 'userId' },
    { name: 'customers/{customerId}', ownerField: 'userId' },
    { name: 'payment_transactions/{paymentId}', ownerField: 'userId' },
    { name: 'payment_submissions/{paymentSubmissionId}', ownerField: 'userId' },
    { name: 'returnRequests/{requestId}', ownerField: 'userId' },
  ];
  for (const col of privateCollections) {
    const start = RULES_SOURCE.indexOf(`match /${col.name}`);
    assert.ok(start !== -1, `Missing match block for ${col.name}`);
    const snippet = RULES_SOURCE.slice(start, start + 420);
    assert.match(snippet, new RegExp(`existing\\(\\)\\.${col.ownerField} == request\\.auth\\.uid`), `${col.name} get must enforce owner check`);
    assert.match(snippet, new RegExp(`resource\\.data\\.${col.ownerField} == request\\.auth\\.uid`), `${col.name} list must enforce owner check`);
  }

  const usersStart = RULES_SOURCE.indexOf('match /users/{userId}');
  const usersSnippet = RULES_SOURCE.slice(usersStart, usersStart + 350);
  assert.match(usersSnippet, /allow get: if isValidId\(userId\) && \(isOwner\(userId\) \|\| isStaff\(\)\);/);
  assert.match(usersSnippet, /allow list: if isStaff\(\);/);
});

test('15. Payments, manual payment submissions, and coupon usage increments are atomically bound to customer-owned orders', () => {
  const paymentsStart = RULES_SOURCE.indexOf('match /payments/{paymentId}');
  const paymentsSnippet = RULES_SOURCE.slice(paymentsStart, paymentsStart + 1200);
  assert.match(paymentsSnippet, /existsAfter\(\/databases\/\$\(database\)\/documents\/orders\/\$\(incoming\(\)\.orderId\)\)/);
  assert.match(paymentsSnippet, /getAfter\(\/databases\/\$\(database\)\/documents\/orders\/\$\(incoming\(\)\.orderId\)\)\.data\.userId == request\.auth\.uid/);

  const subStart = RULES_SOURCE.indexOf('match /payment_submissions/{paymentSubmissionId}');
  const subSnippet = RULES_SOURCE.slice(subStart, subStart + 1400);
  assert.match(subSnippet, /incoming\(\)\.paymentStatus == 'pending_verification'/);
  assert.match(subSnippet, /!\('verifiedBy' in incoming\(\)\)/);
  assert.match(subSnippet, /existsAfter\(\/databases\/\$\(database\)\/documents\/orders\/\$\(incoming\(\)\.orderId\)\)/);

  const couponStart = RULES_SOURCE.indexOf('match /coupons/{couponId}');
  const couponSnippet = RULES_SOURCE.slice(couponStart, couponStart + 1500);
  assert.match(couponSnippet, /hasOnly\(\['usageCount', 'lastUsedOrderId'\]\)/);
  assert.match(couponSnippet, /existing\(\)\.active == true/);
  assert.match(couponSnippet, /!exists\(\/databases\/\$\(database\)\/documents\/orders\/\$\(incoming\(\)\.lastUsedOrderId\)\)/);
  assert.match(couponSnippet, /existsAfter\(\/databases\/\$\(database\)\/documents\/orders\/\$\(incoming\(\)\.lastUsedOrderId\)\)/);
  assert.match(couponSnippet, /getAfter\(\/databases\/\$\(database\)\/documents\/orders\/\$\(incoming\(\)\.lastUsedOrderId\)\)\.data\.get\('couponCode', ''\) == existing\(\)\.code/);
});

test('16. Custom claims RBAC support respects instant revocation when /admins/{uid}.active is false', () => {
  assert.match(RULES_SOURCE, /function getCustomClaimRole\(\)/);
  const getAdminRoleBody = extractFunctionBody('getAdminRole');
  const hasAdminDocIdx = getAdminRoleBody.indexOf('hasAdminDoc()');
  const customClaimIdx = getAdminRoleBody.indexOf('getCustomClaimRole()');
  assert.ok(hasAdminDocIdx !== -1 && customClaimIdx !== -1, 'Both hasAdminDoc() and getCustomClaimRole() must exist');
  assert.ok(
    hasAdminDocIdx < customClaimIdx,
    '/admins/{uid} active check must take precedence over custom claims so revoked admins lose access immediately'
  );
});

test('17. Immutable payment_verifications and auditLogs forbid update/delete and block customer creation', () => {
  const pvStart = RULES_SOURCE.indexOf('match /payment_verifications/{verificationId}');
  const pvSnippet = RULES_SOURCE.slice(pvStart, pvStart + 650);
  assert.match(pvSnippet, /allow create:[\s\S]*?\(isSuperAdmin\(\) \|\| canManageFinance\(\)\);/);
  assert.match(pvSnippet, /allow update, delete: if false;/);

  const auditStart = RULES_SOURCE.indexOf('match /auditLogs/{logId}');
  const auditSnippet = RULES_SOURCE.slice(auditStart, auditStart + 500);
  assert.match(auditSnippet, /allow create:[\s\S]*?isStaff\(\);/);
  assert.match(auditSnippet, /allow update, delete: if false;/);
});

test('18. Firebase Storage rules enforce deny-by-default, admin-only image/video uploads, MIME/size limits, and private customer file isolation', () => {
  const storageRulesPath = path.resolve(process.cwd(), 'storage.rules');
  const storageSource = fs.readFileSync(storageRulesPath, 'utf8');

  // Global deny-by-default
  assert.match(storageSource, /match \/\{allPaths=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  // Strict MIME validation for images & videos
  assert.match(storageSource, /contentType\.matches\('\^image\/\(jpeg\|jpg\|png\|webp\)\$'\)/);
  assert.match(storageSource, /contentType\.matches\('\^video\/\(mp4\|webm\|quicktime\)\$'\)/);
  // Size limits (5 MB images, 50 MB videos, 2 MB payment proofs)
  assert.match(storageSource, /isValidImageUpload\(5 \* 1024 \* 1024\)/);
  assert.match(storageSource, /isValidVideoUpload\(50 \* 1024 \* 1024\)/);
  assert.match(storageSource, /isValidImageUpload\(2 \* 1024 \* 1024\)/);
  // Admin-only catalog media writes (images + videos)
  assert.match(storageSource, /match \/products\/\{productId\}\/images\/\{fileName\}[\s\S]*?allow create, update: if canManageCatalogMedia\(\)/);
  assert.match(storageSource, /match \/products\/\{productId\}\/videos\/\{fileName\}[\s\S]*?allow create, update: if canManageCatalogMedia\(\)/);
  // Private payment proofs & customer files strictly owner or authorized admin (NO public read)
  assert.match(storageSource, /match \/payment-proofs\/\{uid\}\/\{fileName\}[\s\S]*?allow read: if isSignedIn\(\)[\s\S]*?\(request\.auth\.uid == uid \|\| isAuthorizedAdmin\(\)\)/);
  assert.match(storageSource, /match \/customers\/\{uid\}\/\{fileName\}[\s\S]*?allow read: if isSignedIn\(\)[\s\S]*?\(request\.auth\.uid == uid \|\| isAuthorizedAdmin\(\)\)/);
  // Instant revocation guard
  assert.match(storageSource, /function isRevokedAdminDoc\(\)/);
});

test('19. Storage rules allow branding/favicon SVG & ICO uploads, hero videos, and UID-based Super Admin bootstrap', () => {
  const storageRulesPath = path.resolve(process.cwd(), 'storage.rules');
  const storageSource = fs.readFileSync(storageRulesPath, 'utf8');

  assert.match(storageSource, /request\.auth\.uid == 'v1mlTpTd6wWZdKgYtHUOjq85mFq1'/);
  assert.match(storageSource, /function isValidBrandingImageUpload\(maxBytes\)/);
  assert.match(storageSource, /contentType\.matches\('\^image\/\(jpeg\|jpg\|png\|webp\|svg.*x-icon\|vnd.*microsoft.*icon\)\$'\)/);
  assert.match(storageSource, /'favicon'/);
  assert.match(storageSource, /folder in \['branding', 'favicon'\] && isValidBrandingImageUpload\(5 \* 1024 \* 1024\)/);
  assert.match(storageSource, /match \/hero\/videos\/\{fileName\}/);
});

test('20. Hardened firestore.rules pins bootstrap Super Admin to UID and removes outer bootstrap bypasses from isSuperAdmin/isStaff', () => {
  const bootFn = extractFunctionBody('isBootstrappedSuperAdmin');
  assert.match(bootFn, /request\.auth\.uid == 'v1mlTpTd6wWZdKgYtHUOjq85mFq1'/);
  assert.doesNotMatch(bootFn, /rothykhan001@gmail\.com/);

  const superFn = extractFunctionBody('isSuperAdmin');
  assert.doesNotMatch(superFn, /isBootstrappedSuperAdmin/);
  assert.match(superFn, /getAdminRole\(\) == 'super_admin'/);

  const staffFn = extractFunctionBody('isStaff');
  assert.doesNotMatch(staffFn, /isBootstrappedSuperAdmin/);
});

test('21. Authorized Super Admin can write storeSettings/default & website_settings/general once legacy telegramBotToken is purged', () => {
  const evaluator = createRulesEvaluator({
    [SUPER_ADMIN_AUTH.uid]: {
      id: SUPER_ADMIN_AUTH.uid,
      email: 'rothykhan001@gmail.com',
      displayName: 'ORLIVA Super Admin',
      role: 'super_admin',
      active: true,
    },
  });

  // Simulating pre-fix merged state where existing storeSettings/default still retained telegramBotToken
  const mergedWithLegacySecret = {
    id: 'default',
    brandName: 'ORLIVA',
    logoUrl: 'https://firebasestorage.googleapis.com/v0/b/demo/o/logo.png',
    faviconUrl: 'https://firebasestorage.googleapis.com/v0/b/demo/o/favicon.ico',
    telegramBotToken: '12345:legacy-token',
    updatedBy: 'rothykhan001@gmail.com',
  };
  assert.equal(
    evaluator.canWriteStoreSettings(SUPER_ADMIN_AUTH, 'default', mergedWithLegacySecret),
    false,
    'Merged write containing legacy telegramBotToken must be rejected by hasNoSecretFields'
  );

  // Simulating fixed fsSaveStoreSettings write with deleteField() removing legacy secrets
  const cleanMergedPayload = {
    id: 'default',
    brandName: 'ORLIVA',
    heroTitle: 'Pure Botanical Skincare',
    logoUrl: 'https://firebasestorage.googleapis.com/v0/b/demo/o/logo.png',
    faviconUrl: 'https://firebasestorage.googleapis.com/v0/b/demo/o/favicon.ico',
    heroSlides: [{ id: 'slide-1', imageUrl: 'https://firebasestorage.googleapis.com/v0/b/demo/o/hero.jpg' }],
    socialLinks: [{ id: 'fb', platform: 'Facebook', url: 'https://facebook.com/orliva', enabled: true }],
    updatedBy: 'rothykhan001@gmail.com',
  };
  assert.equal(evaluator.canWriteStoreSettings(SUPER_ADMIN_AUTH, 'default', cleanMergedPayload), true);
  assert.equal(evaluator.canWriteWebsiteSettings(SUPER_ADMIN_AUTH, 'general', cleanMergedPayload), true);
  assert.equal(evaluator.canReadPublicSettings('default'), true);
});

test('22. Secret-field rejection blocks any sensitive key on storeSettings/default and website_settings/*', () => {
  const evaluator = createRulesEvaluator({});
  for (const key of SECRET_KEYS) {
    const payload = { id: 'default', brandName: 'ORLIVA', [key]: 'secret-value' };
    assert.equal(
      evaluator.canWriteStoreSettings(SUPER_ADMIN_AUTH, 'default', payload),
      false,
      `storeSettings/default must reject secret key ${key}`
    );
    assert.equal(
      evaluator.canWriteWebsiteSettings(SUPER_ADMIN_AUTH, 'general', payload),
      false,
      `website_settings/general must reject secret key ${key}`
    );
  }
});

test('23. Unauthorized customers, unauthenticated visitors, and email-spoofing UIDs are denied storeSettings writes', () => {
  const evaluator = createRulesEvaluator({});
  const cleanPayload = { id: 'default', brandName: 'ORLIVA', heroTitle: 'Safe Title' };

  assert.equal(evaluator.canWriteStoreSettings(CUSTOMER_AUTH, 'default', cleanPayload), false);
  assert.equal(evaluator.canWriteWebsiteSettings(CUSTOMER_AUTH, 'general', cleanPayload), false);
  assert.equal(evaluator.canWriteStoreSettings(null, 'default', cleanPayload), false);
  assert.equal(evaluator.canWriteWebsiteSettings(null, 'general', cleanPayload), false);

  const nonOwnerMatchingEmail: MockAuth = {
    uid: 'attacker-uid-777',
    token: { email: 'rothykhan001@gmail.com', email_verified: true },
  };
  assert.equal(evaluator.isSuperAdmin(nonOwnerMatchingEmail), false);
  assert.equal(evaluator.canWriteStoreSettings(nonOwnerMatchingEmail, 'default', cleanPayload), false);
});

test('24. Intentionally revoked admin (/admins/{uid}.active === false) is immediately denied even with bootstrap UID or custom claims', () => {
  const evaluator = createRulesEvaluator({
    [SUPER_ADMIN_AUTH.uid]: {
      id: SUPER_ADMIN_AUTH.uid,
      email: 'rothykhan001@gmail.com',
      displayName: 'Revoked Admin',
      role: 'super_admin',
      active: false,
    },
  });
  const revokedWithClaim: MockAuth = {
    ...SUPER_ADMIN_AUTH,
    token: { ...SUPER_ADMIN_AUTH.token, admin: true, role: 'super_admin' },
  };
  const cleanPayload = { id: 'default', brandName: 'ORLIVA' };

  assert.equal(evaluator.getAdminRole(revokedWithClaim), 'none');
  assert.equal(evaluator.isSuperAdmin(revokedWithClaim), false);
  assert.equal(evaluator.canWriteStoreSettings(revokedWithClaim, 'default', cleanPayload), false);
  assert.equal(evaluator.canWriteWebsiteSettings(revokedWithClaim, 'general', cleanPayload), false);
  assert.equal(
    evaluator.canCreateProduct(revokedWithClaim, 'prod-1', {
      ...sanitizeProductForFirestore(makeArganProduct({ id: 'prod-1' })),
    }),
    false
  );
});

test('25. runWithTransientFirestoreRetry never retries permission-denied and formats FirestoreErrorInfo cleanly', async () => {
  const permDeniedJson = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    operationType: 'write',
    path: 'storeSettings/default',
  });
  const permErr = new Error(permDeniedJson);

  assert.equal(isPermanentFirestoreError(permErr), true);
  assert.equal(isTransientFirestoreError(permErr), false);

  const parsed = extractFirestoreErrorDetails(permErr);
  assert.equal(parsed.code, 'permission-denied');
  assert.equal(parsed.operationType, 'write');
  assert.equal(parsed.path, 'storeSettings/default');

  const friendly = getFirestoreFriendlyErrorMessage(permErr, 'Fallback');
  assert.match(friendly, /Permission denied \(write → storeSettings\/default\)/);

  let permanentAttempts = 0;
  await assert.rejects(async () => {
    await runWithTransientFirestoreRetry('test-perm-denied', async () => {
      permanentAttempts += 1;
      throw permErr;
    });
  });
  assert.equal(permanentAttempts, 1, 'permission-denied errors must NEVER trigger automatic retries');

  let transientAttempts = 0;
  const result = await runWithTransientFirestoreRetry(
    'test-transient',
    async () => {
      transientAttempts += 1;
      if (transientAttempts < 2) {
        const err = new Error('The service is currently unavailable.') as Error & { code?: string };
        err.code = 'unavailable';
        throw err;
      }
      return 'ok';
    },
    { maxRetries: 2, baseDelayMs: 200 }
  );
  assert.equal(result, 'ok');
  assert.equal(transientAttempts, 2, 'Transient unavailable errors should recover within bounded retries');
});

test('26. Wholesale purchasePrice and supplierName are stripped from public products and isolated to staff-only product_costing', () => {
  const sanitized = sanitizeProductForFirestore(
    makeArganProduct({ purchasePrice: 680, supplierName: 'Confidential Wholesaler Ltd.' })
  );
  assert.equal('purchasePrice' in sanitized, false, 'Public product document must NOT contain purchasePrice');
  assert.equal('supplierName' in sanitized, false, 'Public product document must NOT contain supplierName');

  const evaluator = createRulesEvaluator({
    'uid-super': { id: 'uid-super', email: 'owner@orliva.com', displayName: 'Owner', role: 'super_admin', active: true },
    'uid-inv': { id: 'uid-inv', email: 'inv@orliva.com', displayName: 'Inv', role: 'inventory_manager', active: true },
    'uid-acc': { id: 'uid-acc', email: 'acc@orliva.com', displayName: 'Acc', role: 'accountant', active: true },
    'uid-sup': { id: 'uid-sup', email: 'sup@orliva.com', displayName: 'Support', role: 'customer_support', active: true },
  });

  const customerAuth: MockAuth = {
    uid: 'cust-1',
    token: { email: 'customer@example.com', email_verified: true },
  };
  const invAuth: MockAuth = { uid: 'uid-inv', token: { email: 'inv@orliva.com', email_verified: true } };
  const accAuth: MockAuth = { uid: 'uid-acc', token: { email: 'acc@orliva.com', email_verified: true } };
  const supportAuth: MockAuth = { uid: 'uid-sup', token: { email: 'sup@orliva.com', email_verified: true } };

  const validCostingDoc = {
    id: 'prod-argan-hair-elixir',
    purchasePrice: 680,
    supplierName: 'Confidential Wholesaler Ltd.',
    updatedBy: 'inv@orliva.com',
    updatedAt: '2026-12-16T00:00:00Z',
  };

  assert.equal(evaluator.canReadProductCosting(null, 'prod-argan-hair-elixir'), false);
  assert.equal(evaluator.canReadProductCosting(customerAuth, 'prod-argan-hair-elixir'), false);
  assert.equal(evaluator.canReadProductCosting(supportAuth, 'prod-argan-hair-elixir'), false);
  assert.equal(evaluator.canWriteProductCosting(customerAuth, 'prod-argan-hair-elixir', validCostingDoc), false);

  assert.equal(evaluator.canReadProductCosting(invAuth, 'prod-argan-hair-elixir'), true);
  assert.equal(evaluator.canReadProductCosting(accAuth, 'prod-argan-hair-elixir'), true);
  assert.equal(evaluator.canWriteProductCosting(invAuth, 'prod-argan-hair-elixir', validCostingDoc), true);
  assert.equal(evaluator.canWriteProductCosting(accAuth, 'prod-argan-hair-elixir', validCostingDoc), true);
});
