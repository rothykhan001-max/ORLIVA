import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  AuthoritativeCouponSnapshot,
  AuthoritativeDeliverySettings,
  AuthoritativeOrderContext,
  AuthoritativeProductSnapshot,
} from './orderService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const FIREBASE_CONFIG_FILE = path.resolve(PROJECT_ROOT, 'firebase-applet-config.json');

interface FirebaseConfigLite {
  projectId: string;
  firestoreDatabaseId: string;
  apiKey: string;
}

const CACHE_TTL_MS = 20_000;

interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
}

const productCache = new Map<string, CacheEntry<AuthoritativeProductSnapshot | null>>();
let deliverySettingsCache: CacheEntry<AuthoritativeDeliverySettings | null> | null = null;
let couponsListCache: CacheEntry<AuthoritativeCouponSnapshot[] | null> | null = null;

function loadFirebaseConfigLite(): FirebaseConfigLite {
  try {
    if (fs.existsSync(FIREBASE_CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_FILE, 'utf8')) as Record<string, unknown>;
      return {
        projectId: String(parsed.projectId || ''),
        firestoreDatabaseId: String(parsed.firestoreDatabaseId || '(default)'),
        apiKey: String(parsed.apiKey || ''),
      };
    }
  } catch {
    // Ignore config load errors; fall back to env vars
  }
  return {
    projectId: process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0339811319',
    firestoreDatabaseId:
      process.env.VITE_FIREBASE_DATABASE_ID || 'ai-studio-1f969c08-a0e2-4173-8f76-9c7bd31e5d79',
    apiKey: process.env.VITE_FIREBASE_API_KEY || '',
  };
}

function readNumField(fields: Record<string, any> | undefined, key: string): number | undefined {
  const f = fields?.[key];
  if (!f || typeof f !== 'object') return undefined;
  if (f.integerValue !== undefined) return Number(f.integerValue);
  if (f.doubleValue !== undefined) return Number(f.doubleValue);
  return undefined;
}

function readStrField(fields: Record<string, any> | undefined, key: string): string {
  const f = fields?.[key];
  return typeof f?.stringValue === 'string' ? f.stringValue : '';
}

function readBoolField(fields: Record<string, any> | undefined, key: string): boolean | undefined {
  const f = fields?.[key];
  return typeof f?.booleanValue === 'boolean' ? f.booleanValue : undefined;
}

function parseProductDoc(docId: string, json: any): AuthoritativeProductSnapshot | null {
  const fields = json?.fields;
  if (!fields || typeof fields !== 'object') return null;

  const sellingPrice = readNumField(fields, 'sellingPrice');
  if (sellingPrice === undefined || !Number.isFinite(sellingPrice)) return null;

  const discountPrice = readNumField(fields, 'discountPrice');
  const currentStock = readNumField(fields, 'currentStock') ?? 0;
  const purchasePrice = readNumField(fields, 'purchasePrice');

  const variantPriceOverrides: number[] = [];
  const rawVariants = fields.variants?.arrayValue?.values;
  if (Array.isArray(rawVariants)) {
    for (const v of rawVariants) {
      const override = readNumField(v?.mapValue?.fields, 'priceOverride');
      if (override !== undefined && Number.isFinite(override) && override > 0) {
        variantPriceOverrides.push(override);
      }
    }
  }

  return {
    id: readStrField(fields, 'id') || docId,
    sellingPrice,
    discountPrice,
    currentStock,
    purchasePrice,
    variantPriceOverrides: variantPriceOverrides.length > 0 ? variantPriceOverrides : undefined,
  };
}

type ProductFetchResult =
  | { status: 'found'; snapshot: AuthoritativeProductSnapshot }
  | { status: 'not_found' }
  | { status: 'unreachable' };

async function fetchProductSnapshot(
  baseUrl: string,
  apiKey: string,
  productId: string
): Promise<ProductFetchResult> {
  const cleanId = productId.trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) {
    return { status: 'not_found' };
  }

  const now = Date.now();
  const cached = productCache.get(cleanId);
  if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.value ? { status: 'found', snapshot: cached.value } : { status: 'not_found' };
  }

  try {
    const res = await fetch(`${baseUrl}/products/${encodeURIComponent(cleanId)}?key=${encodeURIComponent(apiKey)}`);
    if (!res.ok) {
      if (res.status === 404) {
        productCache.set(cleanId, { value: null, fetchedAt: now });
        return { status: 'not_found' };
      }
      return { status: 'unreachable' };
    }
    const json = await res.json();
    const parsed = parseProductDoc(cleanId, json);
    productCache.set(cleanId, { value: parsed, fetchedAt: now });
    return parsed ? { status: 'found', snapshot: parsed } : { status: 'not_found' };
  } catch {
    return { status: 'unreachable' };
  }
}

async function fetchDeliverySettings(
  baseUrl: string,
  apiKey: string
): Promise<AuthoritativeDeliverySettings | null> {
  const now = Date.now();
  if (deliverySettingsCache && now - deliverySettingsCache.fetchedAt < CACHE_TTL_MS) {
    return deliverySettingsCache.value;
  }

  try {
    const [storeRes, generalRes] = await Promise.all([
      fetch(`${baseUrl}/storeSettings/default?key=${encodeURIComponent(apiKey)}`).catch(() => null),
      fetch(`${baseUrl}/website_settings/general?key=${encodeURIComponent(apiKey)}`).catch(() => null),
    ]);

    let insideDhaka = 70;
    let outsideDhaka = 130;
    let expressDhaka = 150;
    let freeDeliveryThreshold = 2500;
    let foundAny = false;

    if (storeRes && storeRes.ok) {
      const docJson = (await storeRes.json()) as { fields?: Record<string, any> };
      const fields = docJson.fields;
      if (fields) {
        foundAny = true;
        insideDhaka = readNumField(fields, 'insideDhakaDeliveryCharge') ?? insideDhaka;
        outsideDhaka = readNumField(fields, 'outsideDhakaDeliveryCharge') ?? outsideDhaka;
        expressDhaka = readNumField(fields, 'expressDhakaDeliveryCharge') ?? expressDhaka;
        freeDeliveryThreshold = readNumField(fields, 'freeDeliveryThreshold') ?? freeDeliveryThreshold;
      }
    }

    if (generalRes && generalRes.ok) {
      const genJson = (await generalRes.json()) as { fields?: Record<string, any> };
      const dcFields = genJson.fields?.deliveryCharges?.mapValue?.fields;
      if (dcFields) {
        foundAny = true;
        insideDhaka = readNumField(dcFields, 'insideDhaka') ?? insideDhaka;
        outsideDhaka = readNumField(dcFields, 'outsideDhaka') ?? outsideDhaka;
        expressDhaka = readNumField(dcFields, 'expressDhaka') ?? expressDhaka;
        freeDeliveryThreshold = readNumField(dcFields, 'freeDeliveryThreshold') ?? freeDeliveryThreshold;
      }
    }

    const value: AuthoritativeDeliverySettings | null = foundAny
      ? { insideDhaka, outsideDhaka, expressDhaka, freeDeliveryThreshold }
      : null;
    deliverySettingsCache = { value, fetchedAt: now };
    return value;
  } catch {
    return null;
  }
}

async function fetchCouponsList(
  baseUrl: string,
  apiKey: string
): Promise<AuthoritativeCouponSnapshot[] | null> {
  const now = Date.now();
  if (couponsListCache && now - couponsListCache.fetchedAt < CACHE_TTL_MS) {
    return couponsListCache.value;
  }

  try {
    const res = await fetch(`${baseUrl}:runQuery?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'coupons' }],
          limit: 50,
        },
      }),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ document?: { fields?: Record<string, any> } }>;
    const coupons: AuthoritativeCouponSnapshot[] = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      const f = row.document?.fields;
      if (!f) continue;
      const code = readStrField(f, 'code').trim().toUpperCase();
      const type = readStrField(f, 'type');
      const value = readNumField(f, 'value');
      const minOrderAmount = readNumField(f, 'minOrderAmount') ?? 0;
      const active = readBoolField(f, 'active') ?? false;
      const expiresAt = readStrField(f, 'expiresAt') || undefined;
      if (
        code &&
        (type === 'percentage' || type === 'fixed' || type === 'free_delivery') &&
        value !== undefined
      ) {
        coupons.push({ code, type, value, minOrderAmount, active, expiresAt });
      }
    }
    couponsListCache = { value: coupons, fetchedAt: now };
    return coupons;
  } catch {
    return null;
  }
}

export async function fetchAuthoritativeOrderContext(
  productIds: string[],
  couponCode?: string
): Promise<AuthoritativeOrderContext> {
  const { projectId, firestoreDatabaseId, apiKey } = loadFirebaseConfigLite();
  if (!projectId || !apiKey) {
    return { productsById: {}, couponsLoaded: false, catalogReachable: false };
  }

  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents`;
  const uniqueIds = Array.from(new Set(productIds.map((id) => id.trim()).filter(Boolean))).slice(0, 50);

  const [productEntries, deliverySettings, couponsList] = await Promise.all([
    Promise.all(
      uniqueIds.map(async (id) => [id, await fetchProductSnapshot(baseUrl, apiKey, id)] as const)
    ),
    fetchDeliverySettings(baseUrl, apiKey),
    couponCode ? fetchCouponsList(baseUrl, apiKey) : Promise.resolve(null),
  ]);

  const productsById: Record<string, AuthoritativeProductSnapshot> = {};
  const missingProductIds: string[] = [];
  let anyReachable = deliverySettings !== null;

  for (const [id, result] of productEntries) {
    if (result.status === 'found') {
      productsById[id] = result.snapshot;
      anyReachable = true;
    } else if (result.status === 'not_found') {
      missingProductIds.push(id);
      anyReachable = true;
    }
  }

  const normalizedCode = couponCode ? couponCode.trim().toUpperCase() : '';
  const matchedCoupon =
    normalizedCode && Array.isArray(couponsList)
      ? couponsList.find((c) => c.code === normalizedCode) || null
      : undefined;

  return {
    productsById,
    missingProductIds,
    catalogReachable: anyReachable,
    deliverySettings: deliverySettings || undefined,
    matchedCoupon,
    couponsLoaded: Array.isArray(couponsList),
  };
}
