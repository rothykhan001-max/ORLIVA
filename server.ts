import 'dotenv/config';
import compression from 'compression';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  getNextSimulationStatus,
  isSimulatedTrackingId,
  mapCourierStatusToOrderStatus,
} from './src/utils/courierAutomation.ts';
import {
  PRODUCT_CATEGORIES,
  type AdminRole,
  type CategoryRecord,
  type LandingPageData,
  type ManualAccountType,
  type ManualPaymentMethodId,
  type ManualPaymentSettings,
  type NotificationEventKey,
  type PaymentGatewayId,
  type PaymentMethod,
  type StoreSettings,
} from './src/types/orliva.ts';
import {
  createDefaultPaymentGatewaySettings,
  PaymentVerificationStore,
  resolveGatewayForMethod,
} from './src/utils/paymentEngine.ts';
import { ManualPaymentStore } from './src/utils/manualPaymentEngine.ts';
import {
  buildPaymentGatewayRuntimeStatuses,
  initiateOfficialGatewaySession,
  isGatewayConfigured,
  testOfficialGatewayConnection,
  verifyBkashPayment,
  verifyNagadPayment,
  verifySslCommerzIpnSignature,
  verifySslCommerzPayment,
} from './src/server/paymentGateways.ts';
import {
  getCourierExternalTrackingUrl,
  integrationsVault,
  type IntegrationMode,
  type ManagedCourierKey,
  type MerchantGatewayKey,
} from './src/server/integrationsVault.ts';
import {
  assistProductListingWithAi,
  classifyProductAiError,
  generateProductContentWithAi,
  ProductAiError,
  researchProductWithAi,
  translateProductFieldsWithAi,
} from './src/server/productAi.ts';
import {
  enqueueOrderTelegramNotification,
  escapeTelegramHtml,
  getPublicTelegramSettings,
  listTelegramNotifications,
  migrateLegacyTelegramTokenIfMissing,
  retryTelegramNotification,
  sendTelegramEventNotification,
  startTelegramOutboxWorker,
  testTelegramConnection,
  updateTelegramSettings,
} from './src/server/telegramService.ts';
import {
  appendAdminNotificationItemOnServer,
  appendLoginHistoryOnServer,
  addNewsletterSubscriberToServer,
  deleteCategoryFromServer,
  deleteNewsletterSubscriberFromServer,
  getLandingPageConfigFromServer,
  getNotificationPreferencesFromServer,
  listAdminNotificationFeedFromServer,
  listCategoriesFromServer,
  listLoginHistoryFromServer,
  listNewsletterSubscribersFromServer,
  markAdminNotificationsReadOnServer,
  publishLandingPageOnServer,
  saveCategoryToServer,
  saveLandingPageDraftOnServer,
  unpublishLandingPageOnServer,
  updateNotificationPreferencesOnServer,
} from './src/server/adminFeaturesStore.ts';
import {
  getPersistedOrderById,
  listPersistedOrders,
  updatePersistedOrderOnManualRejection,
  updatePersistedOrderOnManualVerification,
  updatePersistedOrderOnPaid,
  validateAndPersistOrder,
} from './src/server/orderService.ts';
import {
  authorizePaymentCancellation,
  evaluateAdminRoleLookup,
  issueCheckoutSessionToken,
  issueGuestCancelToken,
  issueProofViewToken,
  sanitizePublicPaymentTransaction,
  verifyCheckoutSessionToken,
  verifyProofViewToken,
  type BootstrapLookupOutcome,
} from './src/server/securityHelpers.ts';
import { getOrlivaDataDir } from './src/server/dataDir.ts';
import {
  normalizePublicMediaFolder,
  parseDataUrlPayload,
  resolvePrivatePaymentProofFileForRead,
  resolvePublicMediaFileForRead,
  savePrivatePaymentProofFile,
  savePublicMediaFile,
} from './src/server/mediaStorageService.ts';
import { buildProductionDeployZipBuffer } from './src/server/deployZipService.ts';
import { fetchAuthoritativeOrderContext } from './src/server/firestoreCatalogService.ts';
import {
  beginAdminTwoFactorSetup,
  buildHostingMigrationReadiness,
  disableAdminTwoFactor,
  dispatchAdminSecurityAlert,
  enableAdminTwoFactor,
  getAdminSecurityNotificationPrefs,
  getAdminTwoFactorStatus,
  heartbeatAdminSession,
  listAdminSessionsForUid,
  markSessionTwoFactorVerified,
  parseUserAgentSummary,
  regenerateAdminRecoveryCodes,
  registerAdminSession,
  revokeAdminSession,
  revokeOtherAdminSessions,
  updateAdminSecurityNotificationPrefs,
  verifyAdminTwoFactorChallenge,
  type SecurityAlertEventKey,
} from './src/server/adminSecurityService.ts';
import {
  isMysqlActive,
  runMysqlSchemaMigrations,
} from './src/server/mysqlDb.ts';
import {
  beginMysqlTwoFactorSetup,
  disableMysqlTwoFactor,
  enableMysqlTwoFactor,
  getMysqlTwoFactorStatus,
  listSessionsForUserMysql,
  regenerateMysqlRecoveryCodes,
  resolveMysqlSessionFromRequest,
  revokeSessionMysql,
  verifyCsrfForSession,
  verifyMysqlTwoFactorChallenge,
} from './src/server/authService.ts';
import {
  createAuthoritativeOrderMysql,
  getPublicWebsiteSettingsMysql,
  recordMediaAssetMysql,
  saveWebsiteSettingsMysql,
} from './src/server/mysqlStoreService.ts';
import { appendRotatingAppLog } from './src/server/hostingDiagnostics.ts';
import { registerIndependentMysqlRoutes } from './src/server/independentRoutes.ts';
import {
  getPublicGeminiConfig,
  hydrateGeminiConfigFromMysqlIfMissing,
  isGeminiFeatureEnabled,
  saveGeminiAdminConfig,
  testGeminiConnectionLive,
} from './src/server/geminiConfigService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getSecret(key: string): string {
  return (process.env[key] || '').trim();
}

import { isValidBdPhone, normalizeBdPhone } from './src/utils/commerce.ts';

function loadFirebaseConfig(): {
  projectId: string;
  firestoreDatabaseId: string;
  apiKey: string;
  authDomain: string;
} {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as {
      projectId?: string;
      firestoreDatabaseId?: string;
      apiKey?: string;
      authDomain?: string;
    };
    return {
      projectId: getSecret('FIREBASE_PROJECT_ID') || parsed.projectId || '',
      firestoreDatabaseId: getSecret('FIREBASE_DATABASE_ID') || parsed.firestoreDatabaseId || '',
      apiKey: getSecret('FIREBASE_API_KEY') || parsed.apiKey || '',
      authDomain: parsed.authDomain || '',
    };
  } catch {
    return { projectId: '', firestoreDatabaseId: '', apiKey: '', authDomain: '' };
  }
}

function loadFirebaseApiKey(): string {
  const fromEnv = getSecret('FIREBASE_API_KEY');
  if (fromEnv) return fromEnv;
  return loadFirebaseConfig().apiKey;
}

const FIREBASE_API_KEY = loadFirebaseApiKey();
const ALLOWED_PAYMENT_METHODS = new Set<PaymentMethod>([
  'cod',
  'bkash',
  'nagad',
  'card',
  'internet_banking',
  'mfs_other',
  'online_gateway',
]);

// Authoritative server-side payment transaction ledger & gateway operational settings (zero secrets stored here)
const paymentStore = new PaymentVerificationStore();
const SERVER_DATA_DIR = getOrlivaDataDir();
const MANUAL_PAYMENT_CONFIG_FILE = path.resolve(SERVER_DATA_DIR, 'manual_payment_settings.json');

function loadPersistedManualPaymentSettings(): ManualPaymentSettings | undefined {
  try {
    if (fs.existsSync(MANUAL_PAYMENT_CONFIG_FILE)) {
      const raw = fs.readFileSync(MANUAL_PAYMENT_CONFIG_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as ManualPaymentSettings;
    }
  } catch (err) {
    console.warn('Could not load persisted manual payment settings:', err);
  }
  return undefined;
}

function persistManualPaymentSettings(settings: ManualPaymentSettings): void {
  try {
    const dir = path.dirname(MANUAL_PAYMENT_CONFIG_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(MANUAL_PAYMENT_CONFIG_FILE, JSON.stringify(settings, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to persist manual payment settings to file:', err);
  }
}

const STORE_SETTINGS_CONFIG_FILE = path.resolve(SERVER_DATA_DIR, 'store_settings.json');

function loadPersistedStoreSettings(): Record<string, unknown> | null {
  try {
    if (fs.existsSync(STORE_SETTINGS_CONFIG_FILE)) {
      const raw = fs.readFileSync(STORE_SETTINGS_CONFIG_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch (err) {
    console.warn('Could not load persisted store settings:', err);
  }
  return null;
}

function persistStoreSettings(settings: Record<string, unknown>): void {
  try {
    const dir = path.dirname(STORE_SETTINGS_CONFIG_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const existing = loadPersistedStoreSettings() || {};
    const merged = {
      ...existing,
      ...settings,
      updatedAt:
        typeof settings.updatedAt === 'string' && settings.updatedAt
          ? settings.updatedAt
          : new Date().toISOString(),
    };
    fs.writeFileSync(STORE_SETTINGS_CONFIG_FILE, JSON.stringify(merged, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to persist store settings to file:', err);
  }
}

const manualPaymentStore = new ManualPaymentStore(loadPersistedManualPaymentSettings());

let firestoreSettingsCache: { settings: ManualPaymentSettings; fetchedAt: number } | null = null;

async function syncManualPaymentSettingsWithFirestore(): Promise<ManualPaymentSettings> {
  const now = Date.now();
  if (firestoreSettingsCache && now - firestoreSettingsCache.fetchedAt < 10000) {
    return firestoreSettingsCache.settings;
  }

  const { projectId, firestoreDatabaseId, apiKey } = loadFirebaseConfig();
  if (!projectId || !firestoreDatabaseId || !apiKey) {
    return manualPaymentStore.getSettings();
  }

  try {
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${firestoreDatabaseId}/documents`;
    const [bkashRes, nagadRes, storeRes] = await Promise.all([
      fetch(`${baseUrl}/payment_settings/bkash?key=${apiKey}`).catch(() => null),
      fetch(`${baseUrl}/payment_settings/nagad?key=${apiKey}`).catch(() => null),
      fetch(`${baseUrl}/storeSettings/default?key=${apiKey}`).catch(() => null),
    ]);

    let bkashNum = '';
    let bkashEnabled = true;
    let bkashType: ManualAccountType = 'personal';
    let bkashInst = '';

    if (bkashRes && bkashRes.ok) {
      const data = (await bkashRes.json()) as any;
      bkashNum = data.fields?.receivingNumber?.stringValue || '';
      bkashEnabled = data.fields?.enabled?.booleanValue ?? true;
      bkashType = (data.fields?.accountType?.stringValue as ManualAccountType) || 'personal';
      bkashInst = data.fields?.instruction?.stringValue || '';
    }

    let nagadNum = '';
    let nagadEnabled = true;
    let nagadType: ManualAccountType = 'personal';
    let nagadInst = '';

    if (nagadRes && nagadRes.ok) {
      const data = (await nagadRes.json()) as any;
      nagadNum = data.fields?.receivingNumber?.stringValue || '';
      nagadEnabled = data.fields?.enabled?.booleanValue ?? true;
      nagadType = (data.fields?.accountType?.stringValue as ManualAccountType) || 'personal';
      nagadInst = data.fields?.instruction?.stringValue || '';
    }

    let codAdvanceNum = '';
    if (storeRes && storeRes.ok) {
      const data = (await storeRes.json()) as any;
      codAdvanceNum = data.fields?.codAdvanceNumber?.stringValue || '';
    }

    if (!bkashNum && codAdvanceNum) {
      bkashNum = codAdvanceNum;
    }

    const currentLocal = manualPaymentStore.getSettings();
    const finalBkash = bkashNum ? normalizeBdPhone(bkashNum) : currentLocal.bkash?.receivingNumber || '';
    const finalNagad = nagadNum ? normalizeBdPhone(nagadNum) : currentLocal.nagad?.receivingNumber || '';
    const finalCodAdv = codAdvanceNum ? normalizeBdPhone(codAdvanceNum) : ((currentLocal as any).codAdvanceNumber || finalBkash);

    if (finalBkash) {
      manualPaymentStore.updateMethodSettings({
        method: 'bkash',
        enabled: bkashEnabled,
        receivingNumber: finalBkash,
        accountType: bkashType,
        instruction: bkashInst || currentLocal.bkash?.instruction || '',
      });
    }

    if (finalNagad) {
      manualPaymentStore.updateMethodSettings({
        method: 'nagad',
        enabled: nagadEnabled,
        receivingNumber: finalNagad,
        accountType: nagadType,
        instruction: nagadInst || currentLocal.nagad?.instruction || '',
      });
    }

    const updated: ManualPaymentSettings = {
      ...manualPaymentStore.getSettings(),
      codAdvanceNumber: finalCodAdv,
      updatedAt: new Date().toISOString(),
    };

    firestoreSettingsCache = { settings: updated, fetchedAt: now };
    persistManualPaymentSettings(updated);
    return updated;
  } catch (err) {
    console.warn('Could not sync payment settings with Firestore:', err);
    return manualPaymentStore.getSettings();
  }
}

// Warm up authoritative Firestore payment cache on server start
syncManualPaymentSettingsWithFirestore().catch(() => {});

const PAYMENT_PROOFS_DIR = path.resolve(SERVER_DATA_DIR, 'payment-proofs');
const PAYMENT_CANCEL_KEY_FILE = path.resolve(SERVER_DATA_DIR, '.payment_cancel_master.key');
let inMemoryPaymentCancelSecret = '';

function getPaymentCancelTokenSecret(): string {
  const fromEnv = getSecret('PAYMENT_CANCEL_TOKEN_SECRET') || getSecret('SECURITY_ENCRYPTION_KEY');
  if (fromEnv) return fromEnv;
  if (inMemoryPaymentCancelSecret) return inMemoryPaymentCancelSecret;
  try {
    if (!fs.existsSync(SERVER_DATA_DIR)) {
      fs.mkdirSync(SERVER_DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(PAYMENT_CANCEL_KEY_FILE)) {
      const hex = fs.readFileSync(PAYMENT_CANCEL_KEY_FILE, 'utf8').trim();
      if (/^[a-f0-9]{64}$/i.test(hex)) {
        inMemoryPaymentCancelSecret = hex;
        return hex;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(PAYMENT_CANCEL_KEY_FILE, generated, { encoding: 'utf8', mode: 0o600 });
    inMemoryPaymentCancelSecret = generated;
    return generated;
  } catch {
    inMemoryPaymentCancelSecret = crypto.randomBytes(32).toString('hex');
    return inMemoryPaymentCancelSecret;
  }
}

let paymentGatewaySettings = createDefaultPaymentGatewaySettings(getSecret('APP_URL'));

function resolveAppOrigin(req: Request): string {
  const configured = getSecret('APP_URL');
  if (configured && configured !== 'MY_APP_URL' && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
}

// Lightweight in-memory per-IP rate limiter for transactional API endpoints
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.path}`;
    const now = Date.now();
    const bucket = rateLimitBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment before retrying.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

const VALID_ADMIN_ROLES = new Set<AdminRole>([
  'super_admin',
  'order_manager',
  'inventory_manager',
  'accountant',
  'customer_support',
]);

function extractClientIp(req: Request): string {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return (fwd || req.ip || req.socket.remoteAddress || 'unknown').slice(0, 80);
}

interface VerifiedStaffContext {
  ok: true;
  email: string;
  uid: string;
  displayName: string;
  role: AdminRole;
  uidRoleVerified: boolean;
  uidRoleSource: 'firestore_uid' | 'bootstrap_fallback';
  providers: string[];
  sessionId?: string;
}

async function resolveAdminRoleByUid(
  uid: string,
  idToken: string
): Promise<
  | { ok: true; role: AdminRole; uidRoleVerified: boolean; uidRoleSource: 'firestore_uid' | 'bootstrap_fallback' }
  | { ok: false; status: number; error: string }
> {
  const { projectId, firestoreDatabaseId } = loadFirebaseConfig();
  let outcome: BootstrapLookupOutcome = { kind: 'unreachable' };

  if (projectId && firestoreDatabaseId && uid) {
    try {
      const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/admins/${encodeURIComponent(uid)}`;
      const docRes = await fetch(docUrl, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (docRes.ok) {
        const docData = (await docRes.json()) as {
          fields?: {
            role?: { stringValue?: string };
            active?: { booleanValue?: boolean };
          };
        };
        const active = docData.fields?.active?.booleanValue;
        const role = docData.fields?.role?.stringValue as AdminRole | undefined;
        if (active === false) {
          outcome = { kind: 'deactivated' };
        } else if (active === true && role && VALID_ADMIN_ROLES.has(role)) {
          outcome = { kind: 'ok', role };
        } else {
          outcome = { kind: 'invalid_doc' };
        }
      } else if (docRes.status === 404) {
        outcome = { kind: 'not_found' };
      } else if (docRes.status === 403 || docRes.status === 401) {
        outcome = { kind: 'forbidden' };
      }
    } catch {
      outcome = { kind: 'unreachable' };
    }
  }

  return evaluateAdminRoleLookup(uid, outcome);
}

async function verifyFirebaseStaffRequest(
  req: Request
): Promise<VerifiedStaffContext | { ok: false; status: number; error: string }> {
  // 1. In Independent MySQL mode (or active MySQL session cookie), validate HttpOnly session + CSRF
  if (isMysqlActive()) {
    try {
      const mysqlUser = await resolveMysqlSessionFromRequest(req);
      if (mysqlUser) {
        if (!verifyCsrfForSession(req, mysqlUser)) {
          return { ok: false, status: 403, error: 'Security validation failed: missing or invalid CSRF token.' };
        }
        if (!mysqlUser.adminActive || !mysqlUser.adminRole) {
          return { ok: false, status: 403, error: 'Active staff privileges are required for this action.' };
        }
        const isTwoFactorEndpoint = req.path.startsWith('/api/admin/security/2fa/') || req.path === '/api/auth/admin/2fa/verify';
        if (mysqlUser.twoFactorEnabled && !mysqlUser.twoFactorVerified && !isTwoFactorEndpoint) {
          return { ok: false, status: 403, error: 'Two-factor authentication verification is required.' };
        }
        return {
          ok: true,
          email: mysqlUser.email,
          uid: mysqlUser.id,
          displayName: mysqlUser.fullName,
          role: mysqlUser.adminRole,
          uidRoleVerified: true,
          uidRoleSource: 'firestore_uid',
          providers: ['mysql_session'],
          sessionId: mysqlUser.sessionId,
        };
      }
    } catch (err) {
      appendRotatingAppLog('ERROR', `MySQL session verification failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return { ok: false, status: 401, error: 'Verified staff authentication is required.' };
  }
  if (isMysqlActive() && !FIREBASE_API_KEY) {
    return { ok: false, status: 401, error: 'Please sign in with your independent admin session.' };
  }
  if (!FIREBASE_API_KEY) {
    return { ok: false, status: 500, error: 'Server authentication configuration is incomplete.' };
  }
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      }
    );
    if (!resp.ok) {
      return { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
    }
    const payload = (await resp.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        displayName?: string;
        emailVerified?: boolean;
        disabled?: boolean;
        providerUserInfo?: Array<{ providerId?: string }>;
      }>;
    };
    const user = payload.users?.[0];
    if (!user || user.disabled || !user.email || !user.localId) {
      return { ok: false, status: 403, error: 'Valid staff account is required to execute administrative actions.' };
    }
    if (!user.emailVerified) {
      return {
        ok: false,
        status: 403,
        error: 'Verified email address is required to execute administrative actions.',
      };
    }

    const roleCheck = await resolveAdminRoleByUid(user.localId, token);
    if (!roleCheck.ok) {
      return roleCheck;
    }

    const providers = Array.isArray(user.providerUserInfo)
      ? user.providerUserInfo.map((p) => String(p.providerId || '')).filter(Boolean)
      : [];

    return {
      ok: true,
      email: user.email,
      uid: user.localId,
      displayName: user.displayName || user.email.split('@')[0] || 'Admin',
      role: roleCheck.role,
      uidRoleVerified: roleCheck.uidRoleVerified,
      uidRoleSource: roleCheck.uidRoleSource,
      providers,
    };
  } catch {
    return { ok: false, status: 502, error: 'Unable to verify authentication token.' };
  }
}

type VerifiedStaffAuth = Extract<Awaited<ReturnType<typeof verifyFirebaseStaffRequest>>, { ok: true }>;

async function requireVerifiedStaff(
  req: Request,
  res: Response,
  allowedRoles?: AdminRole[],
  forbiddenMessage?: string
): Promise<VerifiedStaffAuth | null> {
  const authCheck = await verifyFirebaseStaffRequest(req);
  if (!authCheck.ok) {
    res.status(authCheck.status).json({ ok: false, error: authCheck.error });
    return null;
  }
  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(authCheck.role)) {
    res.status(403).json({
      ok: false,
      error: forbiddenMessage || 'Insufficient administrative permissions for this operation.',
    });
    return null;
  }
  return authCheck;
}

async function verifyOptionalFirebaseUid(req: Request): Promise<string | undefined> {
  if (isMysqlActive()) {
    const mysqlUser = await resolveMysqlSessionFromRequest(req).catch(() => null);
    if (mysqlUser) return mysqlUser.id;
  }
  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token || !FIREBASE_API_KEY) return undefined;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      }
    );
    if (!resp.ok) return undefined;
    const payload = (await resp.json()) as {
      users?: Array<{ localId?: string; disabled?: boolean }>;
    };
    const user = payload.users?.[0];
    if (!user || user.disabled || !user.localId) return undefined;
    return user.localId;
  } catch {
    return undefined;
  }
}

const ALLOWED_CARRIER_HOSTS = new Set([
  'api-hermes.pathao.com',
  'courier-api-sandbox.pathao.com',
  'portal.packzy.com',
  'openapi.redx.com.bd',
  'sandbox.redx.com.bd',
  'api.paperfly.com.bd',
  'sandbox.paperfly.com.bd',
]);

function resolveSafeCarrierBaseUrl(envKey: string, fallbackUrl: string): string {
  const candidate = getSecret(envKey) || fallbackUrl;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' || !ALLOWED_CARRIER_HOSTS.has(parsed.hostname.toLowerCase())) {
      return fallbackUrl;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return fallbackUrl;
  }
}

const COURIER_DEFINITIONS = [
  {
    id: 'pathao',
    name: 'Pathao Courier',
    requiredKeys: ['PATHAO_CLIENT_ID', 'PATHAO_CLIENT_SECRET', 'PATHAO_USERNAME', 'PATHAO_PASSWORD'],
    baseUrlEnv: 'PATHAO_BASE_URL',
    defaultBaseUrl: 'https://api-hermes.pathao.com',
    docsUrl: 'https://merchant.pathao.com',
  },
  {
    id: 'steadfast',
    name: 'Steadfast Courier',
    requiredKeys: ['STEADFAST_API_KEY', 'STEADFAST_SECRET_KEY'],
    baseUrlEnv: 'STEADFAST_BASE_URL',
    defaultBaseUrl: 'https://portal.packzy.com/api/v1',
    docsUrl: 'https://portal.packzy.com',
  },
  {
    id: 'redx',
    name: 'REDX Logistics',
    requiredKeys: ['REDX_API_TOKEN'],
    baseUrlEnv: 'REDX_BASE_URL',
    defaultBaseUrl: 'https://openapi.redx.com.bd/v1.0.0-beta',
    docsUrl: 'https://redx.com.bd',
  },
  {
    id: 'paperfly',
    name: 'Paperfly Express',
    requiredKeys: ['PAPERFLY_USERNAME', 'PAPERFLY_PASSWORD'],
    baseUrlEnv: 'PAPERFLY_BASE_URL',
    defaultBaseUrl: 'https://api.paperfly.com.bd',
    docsUrl: 'https://paperfly.com.bd',
  },
] as const;

type ValidCarrier = (typeof COURIER_DEFINITIONS)[number]['id'];

function getCarrierDef(carrier: string) {
  return COURIER_DEFINITIONS.find((c) => c.id === carrier);
}

function isManagedCourier(carrier: string): carrier is ManagedCourierKey {
  return carrier === 'steadfast' || carrier === 'pathao';
}

function isCarrierConfigured(carrier: ValidCarrier): boolean {
  if (isManagedCourier(carrier)) {
    return integrationsVault.getCourierCredentials(carrier).configured;
  }
  const def = getCarrierDef(carrier);
  if (!def) return false;
  return def.requiredKeys.every((k) => Boolean(getSecret(k)));
}

function isCarrierLiveEnabled(carrier: ValidCarrier): boolean {
  if (isManagedCourier(carrier)) {
    const info = integrationsVault.getCourierCredentials(carrier);
    return info.configured && info.liveReady;
  }
  return isCarrierConfigured(carrier);
}

function getEffectiveCarrierBaseUrl(carrier: ValidCarrier): string {
  if (isManagedCourier(carrier)) {
    return integrationsVault.getCourierCredentials(carrier).baseUrl;
  }
  const def = getCarrierDef(carrier);
  if (!def) return '';
  return resolveSafeCarrierBaseUrl(def.baseUrlEnv, def.defaultBaseUrl);
}

function getIntegrationStatus(appOrigin = '') {
  return {
    couriers: COURIER_DEFINITIONS.map((c) => {
      const configured = isCarrierConfigured(c.id);
      const missingKeys = configured ? [] : c.requiredKeys.filter((k) => !getSecret(k));
      const vaultView = isManagedCourier(c.id) ? integrationsVault.getMaskedCourier(c.id) : null;
      return {
        id: c.id,
        name: c.name,
        configured,
        verified: vaultView ? vaultView.verified : false,
        enabled: vaultView ? vaultView.enabled : false,
        connectionStatus: vaultView ? vaultView.connectionStatus : configured ? 'connected' : 'not_connected',
        mode: vaultView ? (vaultView.liveReady ? 'live' : 'simulation') : configured ? 'live' : 'simulation',
        requiredKeys: c.requiredKeys,
        missingKeys,
        baseUrl: getEffectiveCarrierBaseUrl(c.id),
        docsUrl: c.docsUrl,
      };
    }),
    payments: buildPaymentGatewayRuntimeStatuses(paymentGatewaySettings, appOrigin),
  };
}

function calculateCarrierRate(carrier: string, deliveryArea: string, weightKg: number): number {
  const normalizedArea = deliveryArea.toLowerCase();
  const isDhaka = normalizedArea.includes('dhaka') && !normalizedArea.includes('outside');
  const clampedWeight = Math.min(30, Math.max(0.1, Number.isFinite(weightKg) ? weightKg : 0.5));
  const extraKg = Math.max(0, Math.ceil(clampedWeight) - 1);
  const baseRates: Record<string, { dhaka: number; outside: number; extra: number }> = {
    pathao: { dhaka: 60, outside: 120, extra: 20 },
    steadfast: { dhaka: 60, outside: 110, extra: 15 },
    redx: { dhaka: 65, outside: 125, extra: 20 },
    paperfly: { dhaka: 70, outside: 130, extra: 20 },
  };
  const cfg = baseRates[carrier] || baseRates.steadfast;
  return (isDhaka ? cfg.dhaka : cfg.outside) + extraKg * cfg.extra;
}

async function fetchPathaoAccessToken(baseUrl: string): Promise<string | null> {
  const creds = integrationsVault.getCourierCredentials('pathao').credentials;
  const resp = await fetch(`${baseUrl}/aladdin/api/v1/issue-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      username: creds.username,
      password: creds.password,
      grant_type: 'password',
    }),
  });
  if (!resp.ok) return null;
  const data = (await resp.json()) as { access_token?: string };
  return data.access_token || null;
}

// Server-side duplicate courier booking prevention registry (keyed by orderNumber)
const bookedOrderConsignments = new Map<
  string,
  { carrier: string; trackingId: string; consignmentId: string; mode: string; trackingUrl: string | null }
>();

async function startServer() {
  if (isMysqlActive()) {
    const mig = await runMysqlSchemaMigrations();
    if (!mig.ok) {
      appendRotatingAppLog('WARN', `MySQL startup migration check: ${mig.error || 'unknown error'}`);
      console.warn('MySQL startup migration check warning:', mig.error);
    } else if (mig.appliedVersions.length > 0) {
      appendRotatingAppLog('INFO', `Applied MySQL migrations: ${mig.appliedVersions.join(', ')}`);
    }
    await hydrateGeminiConfigFromMysqlIfMissing();
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(compression({ threshold: 1024 }));
  app.use('/api/ai', express.json({ limit: '12mb' }));
  app.use('/api/uploads', express.json({ limit: '8mb' }));
  app.use('/api/media/upload', express.json({ limit: '8mb' }));
  app.use(
    '/api/media/upload-binary',
    express.raw({
      type: [
        'video/mp4',
        'video/webm',
        'video/quicktime',
        'image/png',
        'image/jpeg',
        'image/webp',
        'image/x-icon',
        'image/vnd.microsoft.icon',
        'image/svg+xml',
      ],
      limit: '52mb',
    })
  );
  app.use('/api/manual-payments/upload-proof', express.json({ limit: '4mb' }));
  app.use('/api/landing-page', express.json({ limit: '2mb' }));
  app.use('/api/categories', express.json({ limit: '2mb' }));
  app.use('/api/admin/store-settings', express.json({ limit: '4mb' }));
  app.use(express.json({ limit: '512kb' }));
  app.use(express.urlencoded({ extended: true, limit: '512kb' }));

  // Ensure body-parser errors (e.g., 413 Payload Too Large or malformed JSON) return structured JSON rather than HTML
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!err || typeof err !== 'object') {
      next(err);
      return;
    }
    const bodyErr = err as { type?: string; status?: number; message?: string };
    if (bodyErr.type === 'entity.too.large' || bodyErr.status === 413) {
      const isAiRoute = req.path.startsWith('/api/ai');
      res.status(413).json({
        ok: false,
        errorCode: 'PAYLOAD_TOO_LARGE',
        stage: isAiRoute ? 'image_input' : 'request_body',
        error: isAiRoute
          ? 'Uploaded product image payload is too large for the AI request limit (12MB). Compress or upload a smaller JPEG/PNG/WebP image under 5MB.'
          : 'Request payload exceeds the endpoint upload size limit.',
      });
      return;
    }
    if (bodyErr.type === 'entity.parse.failed' || bodyErr.status === 400) {
      res.status(400).json({
        ok: false,
        errorCode: 'INVALID_REQUEST_JSON',
        stage: 'image_input',
        error: 'Malformed JSON request body sent to server.',
      });
      return;
    }
    next(err);
  });

  // Baseline HTTP security headers
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if (process.env.NODE_ENV === 'production' && (req.secure || forwardedProto === 'https')) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.path.startsWith('/api/') && !req.path.startsWith('/api/media/public/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  const apiLimiter = createRateLimiter(60, 60_000);
  app.use('/api/couriers', apiLimiter);
  app.use('/api/payments', apiLimiter);
  app.use('/api/merchant-gateways', apiLimiter);
  app.use('/api/manual-payments', apiLimiter);

  // Health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'orliva-api', mysqlActive: isMysqlActive() });
  });

  registerIndependentMysqlRoutes({
    app,
    requireVerifiedStaff,
    createRateLimiter,
  });

  // Public integration mode metadata (returns ONLY configured/not-configured status, NEVER secret values)
  app.get('/api/integrations/status', (req: Request, res: Response) => {
    res.json(getIntegrationStatus(resolveAppOrigin(req)));
  });

  // Courier fee calculator
  app.post('/api/couriers/calculate-fee', (req: Request, res: Response) => {
    const { carrier = 'steadfast', deliveryArea = 'Dhaka Metro', weightKg = 0.5 } = req.body || {};
    const validCarrier = getCarrierDef(String(carrier).toLowerCase())?.id || 'steadfast';
    const charge = calculateCarrierRate(validCarrier, String(deliveryArea).slice(0, 120), Number(weightKg) || 0.5);
    res.json({ carrier: validCarrier, deliveryArea: String(deliveryArea).slice(0, 120), charge });
  });

  // Test server-side courier API connection without exposing secrets
  // =========================================================================
  // ENCRYPTED COURIER API SETTINGS (Steadfast & Pathao — Super Admin managed)
  // =========================================================================
  app.get('/api/couriers/config', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    res.json({
      ok: true,
      couriers: integrationsVault.getAllMaskedCouriers(),
    });
  });

  app.post('/api/couriers/config', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can configure courier API credentials.'
    );
    if (!authCheck) return;

    const carrierRaw = String(req.body?.carrier || '').toLowerCase();
    if (!isManagedCourier(carrierRaw)) {
      res.status(400).json({ ok: false, error: 'Unsupported courier carrier. Use steadfast or pathao.' });
      return;
    }

    const modeVal = req.body?.mode === 'production' || req.body?.mode === 'sandbox' ? (req.body.mode as IntegrationMode) : undefined;
    const saved = integrationsVault.saveCourierConfig(
      carrierRaw,
      {
        mode: modeVal,
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
        clearSecrets: Boolean(req.body?.clearSecrets),
        apiKey: typeof req.body?.apiKey === 'string' ? req.body.apiKey : undefined,
        secretKey: typeof req.body?.secretKey === 'string' ? req.body.secretKey : undefined,
        clientId: typeof req.body?.clientId === 'string' ? req.body.clientId : undefined,
        clientSecret: typeof req.body?.clientSecret === 'string' ? req.body.clientSecret : undefined,
        username: typeof req.body?.username === 'string' ? req.body.username : undefined,
        password: typeof req.body?.password === 'string' ? req.body.password : undefined,
        storeId: typeof req.body?.storeId === 'string' ? req.body.storeId : undefined,
        storeName: typeof req.body?.storeName === 'string' ? req.body.storeName : undefined,
      },
      authCheck.email || 'super_admin'
    );

    if (!saved.ok) {
      res.status(400).json({ ok: false, error: saved.error || 'Could not save courier configuration.' });
      return;
    }

    res.json({
      ok: true,
      courier: saved.view,
      couriers: integrationsVault.getAllMaskedCouriers(),
    });
  });

  app.post('/api/couriers/pathao/stores', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can fetch Pathao pickup stores.'
    );
    if (!authCheck) return;

    const creds = integrationsVault.getCourierCredentials('pathao');
    if (!creds.configured) {
      res.status(400).json({
        ok: false,
        error: 'Pathao Courier credentials are not configured yet. Save Client ID, Client Secret, Username, and Password first.',
      });
      return;
    }

    try {
      const token = await fetchPathaoAccessToken(creds.baseUrl);
      if (!token) {
        res.status(502).json({ ok: false, error: 'Pathao OAuth authentication failed. Verify credentials and Sandbox/Production mode.' });
        return;
      }
      const resp = await fetch(`${creds.baseUrl}/aladdin/api/v1/stores`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      const payload = (await resp.json().catch(() => ({}))) as {
        data?: { data?: Array<{ store_id?: number | string; store_name?: string; store_address?: string; is_active?: number }> };
        message?: string;
      };
      if (!resp.ok) {
        res.status(502).json({ ok: false, error: payload.message || `Pathao stores API returned HTTP ${resp.status}.` });
        return;
      }
      const rawList = Array.isArray(payload.data?.data) ? payload.data.data : [];
      const stores = rawList.map((s) => ({
        storeId: String(s.store_id ?? ''),
        storeName: String(s.store_name || `Store #${s.store_id}`),
        storeAddress: String(s.store_address || ''),
        isActive: s.is_active !== 0,
      })).filter((s) => Boolean(s.storeId));

      res.json({ ok: true, stores });
    } catch {
      res.status(502).json({ ok: false, error: 'Unable to reach Pathao pickup stores endpoint.' });
    }
  });

  app.post('/api/couriers/test-connection', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;

    const carrierRaw = String(req.body?.carrier || '').toLowerCase();
    const def = getCarrierDef(carrierRaw);
    if (!def) {
      res.status(400).json({ ok: false, error: 'Unsupported courier carrier.' });
      return;
    }

    const baseUrl = getEffectiveCarrierBaseUrl(def.id);
    if (!isCarrierConfigured(def.id)) {
      const missing = def.requiredKeys.filter((k) => !getSecret(k));
      const msg = `${def.name} is Not Connected — configure official API credentials in Settings → Courier API to enable live dispatch.`;
      const updatedView = isManagedCourier(def.id)
        ? integrationsVault.recordCourierTestResult(def.id, { connected: false, message: msg }, authCheck.email || 'admin')
        : undefined;
      res.json({
        ok: true,
        carrier: def.id,
        mode: 'simulation',
        connected: false,
        baseUrl,
        missingKeys: missing,
        courier: updatedView,
        message: msg,
      });
      return;
    }

    try {
      if (def.id === 'steadfast') {
        const creds = integrationsVault.getCourierCredentials('steadfast').credentials;
        const resp = await fetch(`${baseUrl}/get_balance`, {
          headers: {
            'Api-Key': creds.apiKey,
            'Secret-Key': creds.secretKey,
          },
        });
        const payload = (await resp.json().catch(() => ({}))) as {
          status?: number;
          current_balance?: number;
          message?: string;
        };
        if (!resp.ok || (payload.status !== undefined && payload.status !== 200) || payload.current_balance === undefined) {
          const errMsg = payload.message || `Steadfast API rejected credentials (HTTP ${resp.status}).`;
          const updatedView = integrationsVault.recordCourierTestResult(
            'steadfast',
            { connected: false, message: errMsg },
            authCheck.email || 'admin'
          );
          res.status(502).json({ ok: false, mode: 'live', connected: false, courier: updatedView, error: errMsg });
          return;
        }
        const okMsg = `Connected to Steadfast Live API (Balance: ৳${payload.current_balance}).`;
        const updatedView = integrationsVault.recordCourierTestResult(
          'steadfast',
          { connected: true, message: okMsg },
          authCheck.email || 'admin'
        );
        res.json({
          ok: true,
          carrier: def.id,
          mode: 'live',
          connected: true,
          baseUrl,
          courier: updatedView,
          message: okMsg,
        });
        return;
      }

      if (def.id === 'pathao') {
        const pathaoInfo = integrationsVault.getCourierCredentials('pathao');
        const token = await fetchPathaoAccessToken(pathaoInfo.baseUrl);
        if (!token) {
          const errMsg = `Pathao OAuth token authentication failed (${pathaoInfo.mode} mode). Check Client ID, Secret, Username, and Password.`;
          const updatedView = integrationsVault.recordCourierTestResult(
            'pathao',
            { connected: false, message: errMsg },
            authCheck.email || 'admin'
          );
          res.status(502).json({ ok: false, mode: 'live', connected: false, courier: updatedView, error: errMsg });
          return;
        }
        const okMsg = `Connected to Pathao ${pathaoInfo.mode === 'production' ? 'Production' : 'Sandbox'} API via OAuth token verification.`;
        const updatedView = integrationsVault.recordCourierTestResult(
          'pathao',
          { connected: true, message: okMsg },
          authCheck.email || 'admin'
        );
        res.json({
          ok: true,
          carrier: def.id,
          mode: 'live',
          connected: true,
          baseUrl: pathaoInfo.baseUrl,
          courier: updatedView,
          message: okMsg,
        });
        return;
      }

      if (def.id === 'redx') {
        const resp = await fetch(`${baseUrl}/areas`, {
          headers: { 'API-ACCESS-TOKEN': `Bearer ${getSecret('REDX_API_TOKEN')}` },
        });
        if (!resp.ok) {
          res.status(502).json({ ok: false, mode: 'live', connected: false, error: `REDX API returned HTTP ${resp.status}.` });
          return;
        }
        res.json({
          ok: true,
          carrier: def.id,
          mode: 'live',
          connected: true,
          baseUrl,
          message: 'Connected to REDX Live API.',
        });
        return;
      }

      if (def.id === 'paperfly') {
        const basic = Buffer.from(`${getSecret('PAPERFLY_USERNAME')}:${getSecret('PAPERFLY_PASSWORD')}`).toString('base64');
        const resp = await fetch(`${baseUrl}/API-Order-Tracking`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Basic ${basic}`,
            ...(getSecret('PAPERFLY_KEY') ? { paperflykey: getSecret('PAPERFLY_KEY') } : {}),
          },
          body: JSON.stringify({ ReferenceNumber: 'ORLIVA-HEALTHCHECK' }),
        });
        if (resp.status === 401 || resp.status === 403) {
          res.status(502).json({ ok: false, mode: 'live', connected: false, error: 'Paperfly authentication rejected credentials.' });
          return;
        }
        res.json({
          ok: true,
          carrier: def.id,
          mode: 'live',
          connected: true,
          baseUrl,
          message: 'Connected to Paperfly Live API.',
        });
        return;
      }
    } catch {
      const errMsg = `Unable to reach ${def.name} API endpoint.`;
      const updatedView = isManagedCourier(def.id)
        ? integrationsVault.recordCourierTestResult(def.id, { connected: false, message: errMsg }, authCheck.email || 'admin')
        : undefined;
      res.status(502).json({ ok: false, mode: 'live', connected: false, courier: updatedView, error: errMsg });
    }
  });

  // One-click courier consignment booking (Live API ONLY when credentials configured & enabled; prevents duplicate bookings)
  app.post('/api/couriers/book', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;

    const {
      carrier,
      orderNumber,
      recipientName,
      recipientPhone,
      recipientAddress,
      deliveryArea,
      codAmount,
      weightKg = 0.5,
      note,
      requireLive = false,
      allowDuplicate = false,
    } = req.body || {};

    if (!carrier || !orderNumber || !recipientName || !recipientPhone || !recipientAddress) {
      res.status(400).json({ error: 'Missing required shipment fields.' });
      return;
    }

    const def = getCarrierDef(String(carrier).toLowerCase());
    if (!def) {
      res.status(400).json({ error: 'Unsupported courier carrier.' });
      return;
    }

    const cleanOrderNo = String(orderNumber).trim().slice(0, 64);

    // Server-side duplicate consignment booking prevention
    const existingBooking = bookedOrderConsignments.get(cleanOrderNo);
    if (existingBooking && !allowDuplicate) {
      res.status(409).json({
        ok: false,
        errorCode: 'DUPLICATE_CONSIGNMENT',
        error: `Order ${cleanOrderNo} is already booked with ${existingBooking.carrier.toUpperCase()} (${existingBooking.trackingId}). Cancel the existing consignment before re-booking.`,
        existingBooking,
      });
      return;
    }

    const cleanName = String(recipientName).trim().slice(0, 120);
    const cleanPhone = String(recipientPhone).trim().slice(0, 24);
    const cleanAddress = String(recipientAddress).trim().slice(0, 320);
    const cleanArea = String(deliveryArea || 'Dhaka').trim().slice(0, 120);
    const cleanNote = String(note || 'ORLIVA Cosmetics Parcel').trim().slice(0, 200);
    const safeCod = Math.max(0, Number(codAmount) || 0);
    const safeWeight = Math.min(30, Math.max(0.1, Number(weightKg) || 0.5));
    const deliveryCharge = calculateCarrierRate(def.id, cleanArea, safeWeight);
    const baseUrl = getEffectiveCarrierBaseUrl(def.id);

    // Live API execution ONLY when official server credentials are present, enabled, AND staff auth token is verified
    if (isCarrierLiveEnabled(def.id)) {
      try {
        if (def.id === 'steadfast') {
          const creds = integrationsVault.getCourierCredentials('steadfast').credentials;
          const resp = await fetch(`${baseUrl}/create_order`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Api-Key': creds.apiKey,
              'Secret-Key': creds.secretKey,
            },
            body: JSON.stringify({
              invoice: cleanOrderNo,
              recipient_name: cleanName,
              recipient_phone: cleanPhone,
              recipient_address: cleanAddress,
              cod_amount: safeCod,
              note: cleanNote,
            }),
          });
          const payload = (await resp.json().catch(() => ({}))) as {
            consignment?: { consignment_id?: string | number; tracking_code?: string; status?: string };
            message?: string;
          };
          if (resp.ok && payload.consignment?.tracking_code) {
            const trackingCode = payload.consignment.tracking_code;
            const consignmentId = String(payload.consignment.consignment_id || trackingCode);
            const trackingUrl = getCourierExternalTrackingUrl('steadfast', trackingCode);
            bookedOrderConsignments.set(cleanOrderNo, {
              carrier: 'steadfast',
              trackingId: trackingCode,
              consignmentId,
              mode: 'live',
              trackingUrl,
            });
            res.json({
              ok: true,
              mode: 'live',
              carrier: 'steadfast',
              consignmentId,
              trackingId: trackingCode,
              trackingUrl,
              status: payload.consignment.status || 'in_review',
              deliveryCharge,
            });
            return;
          }
          res.status(502).json({ error: payload.message || 'Steadfast API rejected consignment request.' });
          return;
        }

        if (def.id === 'pathao') {
          const pathaoInfo = integrationsVault.getCourierCredentials('pathao');
          const token = await fetchPathaoAccessToken(pathaoInfo.baseUrl);
          if (!token) {
            res.status(502).json({ error: 'Pathao OAuth authentication failed — shipment was NOT booked.' });
            return;
          }
          const storeId = Number(pathaoInfo.credentials.storeId) || Number(getSecret('PATHAO_STORE_ID')) || 1;
          const resp = await fetch(`${pathaoInfo.baseUrl}/aladdin/api/v1/orders`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              store_id: storeId,
              merchant_order_id: cleanOrderNo,
              recipient_name: cleanName,
              recipient_phone: cleanPhone,
              recipient_address: cleanAddress,
              delivery_type: 48,
              item_type: 2,
              item_quantity: 1,
              item_weight: safeWeight,
              amount_to_collect: safeCod,
              special_instruction: cleanNote,
            }),
          });
          const payload = (await resp.json().catch(() => ({}))) as {
            data?: { consignment_id?: string; order_status?: string; delivery_fee?: number };
            message?: string;
          };
          if (resp.ok && payload.data?.consignment_id) {
            const cid = payload.data.consignment_id;
            const trackingUrl = getCourierExternalTrackingUrl('pathao', cid);
            bookedOrderConsignments.set(cleanOrderNo, {
              carrier: 'pathao',
              trackingId: cid,
              consignmentId: cid,
              mode: 'live',
              trackingUrl,
            });
            res.json({
              ok: true,
              mode: 'live',
              carrier: 'pathao',
              consignmentId: cid,
              trackingId: cid,
              trackingUrl,
              status: payload.data.order_status || 'Pending',
              deliveryCharge: payload.data.delivery_fee ?? deliveryCharge,
            });
            return;
          }
          res.status(502).json({ error: payload.message || 'Pathao API rejected parcel booking.' });
          return;
        }

        if (def.id === 'redx') {
          const resp = await fetch(`${baseUrl}/parcel`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'API-ACCESS-TOKEN': `Bearer ${getSecret('REDX_API_TOKEN')}`,
            },
            body: JSON.stringify({
              customer_name: cleanName,
              customer_phone: cleanPhone,
              delivery_area: cleanArea,
              customer_address: cleanAddress,
              merchant_invoice_id: cleanOrderNo,
              cash_collection_amount: safeCod,
              parcel_weight: Math.round(safeWeight * 1000),
              instruction: cleanNote,
            }),
          });
          const payload = (await resp.json()) as { tracking_id?: string; message?: string };
          if (resp.ok && payload.tracking_id) {
            res.json({
              ok: true,
              mode: 'live',
              carrier: 'redx',
              consignmentId: payload.tracking_id,
              trackingId: payload.tracking_id,
              status: 'Pickup Pending',
              deliveryCharge,
            });
            return;
          }
          res.status(502).json({ error: payload.message || 'REDX API rejected parcel booking.' });
          return;
        }

        if (def.id === 'paperfly') {
          const basic = Buffer.from(`${getSecret('PAPERFLY_USERNAME')}:${getSecret('PAPERFLY_PASSWORD')}`).toString('base64');
          const resp = await fetch(`${baseUrl}/OrderPlacement`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Basic ${basic}`,
              ...(getSecret('PAPERFLY_KEY') ? { paperflykey: getSecret('PAPERFLY_KEY') } : {}),
            },
            body: JSON.stringify({
              merOrderRef: cleanOrderNo,
              customerName: cleanName,
              customerPhone: cleanPhone,
              customerAddress: cleanAddress,
              customerDistrict: cleanArea.split(' ')[0] || 'Dhaka',
              packagePrice: String(safeCod),
              max_weight: String(safeWeight),
              productBrief: cleanNote,
            }),
          });
          const payload = (await resp.json()) as { success?: { tracking_number?: string }; error?: { message?: string } };
          if (resp.ok && payload.success?.tracking_number) {
            res.json({
              ok: true,
              mode: 'live',
              carrier: 'paperfly',
              consignmentId: payload.success.tracking_number,
              trackingId: payload.success.tracking_number,
              status: 'Order Placed',
              deliveryCharge,
            });
            return;
          }
          res.status(502).json({ error: payload.error?.message || 'Paperfly API rejected parcel booking.' });
          return;
        }
      } catch {
        res.status(502).json({ error: `Unable to reach ${def.name} API — no live shipment was booked.` });
        return;
      }
    }

    if (requireLive) {
      res.status(400).json({
        ok: false,
        mode: 'not_connected',
        error: `${def.name} Live API is Not Connected or disabled. Configure and verify API credentials under Settings → Courier API before live dispatch.`,
      });
      return;
    }

    // Clearly labelled Simulation Mode when official credentials are NOT configured/enabled on server
    const prefixMap: Record<ValidCarrier, string> = {
      pathao: 'PTH',
      steadfast: 'SF',
      redx: 'RDX',
      paperfly: 'PFL',
    };
    const randomSuffix = Math.floor(100000 + Math.random() * 900000);
    const trackingId = `${prefixMap[def.id]}-SIM-${randomSuffix}`;

    res.json({
      ok: true,
      mode: 'simulation',
      simulated: true,
      carrier: def.id,
      consignmentId: `SIM-CNS-${randomSuffix}`,
      trackingId,
      trackingUrl: null,
      status: 'Parcel Booked (Simulation Mode)',
      deliveryCharge,
      notice: `Simulation Mode: No live ${def.name} API shipment was created. Configure & enable credentials in Settings → Courier API for real parcel dispatch.`,
    });
  });

  // Courier tracking status synchronization (live carrier API or clearly labelled Simulation Mode)
  app.post('/api/couriers/sync-status', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;

    const { carrier, trackingId, currentStatus, simulateOutcome = 'next' } = req.body || {};
    const def = getCarrierDef(String(carrier || '').toLowerCase());
    if (!def || !trackingId) {
      res.status(400).json({ error: 'Valid carrier and trackingId are required.' });
      return;
    }

    const cleanTracking = String(trackingId).trim().slice(0, 80);
    const simulated = isSimulatedTrackingId(cleanTracking);
    const syncedAt = new Date().toISOString();

    if (simulated) {
      const outcome: 'next' | 'delivered' | 'returned' =
        simulateOutcome === 'delivered' || simulateOutcome === 'returned' ? simulateOutcome : 'next';
      const next = getNextSimulationStatus(String(currentStatus || ''), outcome);
      res.json({
        ok: true,
        mode: 'simulation',
        carrier: def.id,
        trackingId: cleanTracking,
        status: next.courierStatus,
        mappedOrderStatus: next.mappedOrderStatus,
        syncedAt,
        notice: `Simulation Mode sync — advanced simulated tracking state to "${next.courierStatus}".`,
      });
      return;
    }

    // Live tracking ID requires live server credentials + verified staff token — never fake live status!
    if (!isCarrierConfigured(def.id)) {
      res.status(400).json({
        error: `${def.name} credentials are not configured on the server; cannot verify live tracking ID ${cleanTracking}.`,
      });
      return;
    }

    const baseUrl = getEffectiveCarrierBaseUrl(def.id);
    try {
      let rawCarrierStatus = '';

      if (def.id === 'steadfast') {
        const creds = integrationsVault.getCourierCredentials('steadfast').credentials;
        const resp = await fetch(`${baseUrl}/status_by_trackingcode/${encodeURIComponent(cleanTracking)}`, {
          headers: {
            'Api-Key': creds.apiKey,
            'Secret-Key': creds.secretKey,
          },
        });
        const payload = (await resp.json().catch(() => ({}))) as { delivery_status?: string; message?: string };
        if (!resp.ok || !payload.delivery_status) {
          res.status(502).json({ error: payload.message || 'Steadfast tracking query failed.' });
          return;
        }
        rawCarrierStatus = payload.delivery_status;
      } else if (def.id === 'pathao') {
        const pathaoInfo = integrationsVault.getCourierCredentials('pathao');
        const token = await fetchPathaoAccessToken(pathaoInfo.baseUrl);
        if (!token) {
          res.status(502).json({ error: 'Pathao OAuth authentication failed during status sync.' });
          return;
        }
        const resp = await fetch(`${pathaoInfo.baseUrl}/aladdin/api/v1/orders/${encodeURIComponent(cleanTracking)}/info`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        });
        const payload = (await resp.json().catch(() => ({}))) as { data?: { order_status?: string }; message?: string };
        if (!resp.ok || !payload.data?.order_status) {
          res.status(502).json({ error: payload.message || 'Pathao tracking query failed.' });
          return;
        }
        rawCarrierStatus = payload.data.order_status;
      } else if (def.id === 'redx') {
        const resp = await fetch(`${baseUrl}/parcel/track/${encodeURIComponent(cleanTracking)}`, {
          headers: { 'API-ACCESS-TOKEN': `Bearer ${getSecret('REDX_API_TOKEN')}` },
        });
        const payload = (await resp.json()) as { tracking?: Array<{ status?: string }>; message?: string };
        const latest = payload.tracking?.[0]?.status;
        if (!resp.ok || !latest) {
          res.status(502).json({ error: payload.message || 'REDX tracking query failed.' });
          return;
        }
        rawCarrierStatus = latest;
      } else if (def.id === 'paperfly') {
        const basic = Buffer.from(`${getSecret('PAPERFLY_USERNAME')}:${getSecret('PAPERFLY_PASSWORD')}`).toString('base64');
        const resp = await fetch(`${baseUrl}/API-Order-Tracking`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Basic ${basic}`,
            ...(getSecret('PAPERFLY_KEY') ? { paperflykey: getSecret('PAPERFLY_KEY') } : {}),
          },
          body: JSON.stringify({ ReferenceNumber: cleanTracking }),
        });
        const payload = (await resp.json()) as { success?: { trackingStatus?: Array<{ status?: string }> } };
        const latest = payload.success?.trackingStatus?.[0]?.status;
        if (!resp.ok || !latest) {
          res.status(502).json({ error: 'Paperfly tracking query failed.' });
          return;
        }
        rawCarrierStatus = latest;
      }

      res.json({
        ok: true,
        mode: 'live',
        carrier: def.id,
        trackingId: cleanTracking,
        trackingUrl: getCourierExternalTrackingUrl(def.id, cleanTracking),
        status: rawCarrierStatus,
        mappedOrderStatus: mapCourierStatusToOrderStatus(rawCarrierStatus),
        syncedAt,
      });
    } catch {
      res.status(502).json({ error: `Unable to reach ${def.name} tracking API.` });
    }
  });

  // Cancel courier consignment
  app.post('/api/couriers/cancel', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;

    const { trackingId, carrier, orderNumber } = req.body || {};
    if (!trackingId) {
      res.status(400).json({ error: 'Tracking ID is required.' });
      return;
    }
    const cleanTracking = String(trackingId).trim().slice(0, 80);
    if (orderNumber) {
      bookedOrderConsignments.delete(String(orderNumber).trim());
    } else {
      for (const [ordNo, rec] of bookedOrderConsignments.entries()) {
        if (rec.trackingId === cleanTracking) bookedOrderConsignments.delete(ordNo);
      }
    }
    const simulated = isSimulatedTrackingId(cleanTracking);
    res.json({
      ok: true,
      mode: simulated ? 'simulation' : 'live',
      carrier: String(carrier || 'unknown').slice(0, 32),
      trackingId: cleanTracking,
      status: simulated ? 'Shipment Cancelled (Simulation Mode)' : 'Shipment Cancelled',
    });
  });

  // =========================================================================
  // MERCHANT PAYMENT GATEWAYS (Independent from Manual bKash/Nagad & COD)
  // Encrypted server-side vault — NEVER exposes raw keys/secrets/passwords
  // =========================================================================
  app.get('/api/merchant-gateways/public-status', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      gateways: integrationsVault.getPublicMerchantGatewaysStatus(),
    });
  });

  app.get('/api/merchant-gateways/config', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can view merchant payment gateway configuration.'
    );
    if (!authCheck) return;

    res.json({
      ok: true,
      gateways: integrationsVault.getAllMaskedMerchantGateways(),
    });
  });

  app.post('/api/merchant-gateways/config', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can configure merchant payment gateways.'
    );
    if (!authCheck) return;

    const gatewayRaw = String(req.body?.gatewayId || '').toLowerCase();
    if (gatewayRaw !== 'sslcommerz' && gatewayRaw !== 'bkash' && gatewayRaw !== 'nagad') {
      res.status(400).json({ ok: false, error: 'Invalid merchant gateway ID. Use sslcommerz, bkash, or nagad.' });
      return;
    }

    const gatewayId = gatewayRaw as MerchantGatewayKey;
    const modeVal = req.body?.mode === 'production' || req.body?.mode === 'sandbox' ? (req.body.mode as IntegrationMode) : undefined;
    const saved = integrationsVault.saveMerchantGatewayConfig(
      gatewayId,
      {
        mode: modeVal,
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
        clearSecrets: Boolean(req.body?.clearSecrets),
        storeId: typeof req.body?.storeId === 'string' ? req.body.storeId : undefined,
        storePassword: typeof req.body?.storePassword === 'string' ? req.body.storePassword : undefined,
        appKey: typeof req.body?.appKey === 'string' ? req.body.appKey : undefined,
        appSecret: typeof req.body?.appSecret === 'string' ? req.body.appSecret : undefined,
        username: typeof req.body?.username === 'string' ? req.body.username : undefined,
        password: typeof req.body?.password === 'string' ? req.body.password : undefined,
        merchantId: typeof req.body?.merchantId === 'string' ? req.body.merchantId : undefined,
        merchantPrivateKey: typeof req.body?.merchantPrivateKey === 'string' ? req.body.merchantPrivateKey : undefined,
        pgPublicKey: typeof req.body?.pgPublicKey === 'string' ? req.body.pgPublicKey : undefined,
      },
      authCheck.email || 'super_admin'
    );

    if (!saved.ok || !saved.view) {
      res.status(400).json({ ok: false, error: saved.error || 'Could not save merchant gateway configuration.' });
      return;
    }

    // Keep runtime paymentGatewaySettings synced with vault state
    const nowIso = new Date().toISOString();
    paymentGatewaySettings = {
      ...paymentGatewaySettings,
      updatedAt: nowIso,
      gateways: {
        ...paymentGatewaySettings.gateways,
        [gatewayId]: {
          ...paymentGatewaySettings.gateways[gatewayId],
          enabled: saved.view.enabled,
          mode: saved.view.mode,
          updatedAt: nowIso,
        },
      },
    };

    res.json({
      ok: true,
      gateway: saved.view,
      gateways: integrationsVault.getAllMaskedMerchantGateways(),
    });
  });

  app.post('/api/merchant-gateways/test', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can test merchant payment gateway connections.'
    );
    if (!authCheck) return;

    const gatewayRaw = String(req.body?.gatewayId || '').toLowerCase();
    if (gatewayRaw !== 'sslcommerz' && gatewayRaw !== 'bkash' && gatewayRaw !== 'nagad') {
      res.status(400).json({ ok: false, error: 'Invalid merchant gateway ID. Use sslcommerz, bkash, or nagad.' });
      return;
    }

    const gatewayId = gatewayRaw as MerchantGatewayKey;
    const current = integrationsVault.getMerchantGatewayCredentials(gatewayId);
    const mode: IntegrationMode =
      req.body?.mode === 'production' || req.body?.mode === 'sandbox' ? req.body.mode : current.mode;

    const result = await testOfficialGatewayConnection(gatewayId, mode);
    const updatedView = integrationsVault.recordMerchantGatewayTestResult(
      gatewayId,
      { connected: Boolean(result.ok && result.connected), message: result.message },
      authCheck.email || 'super_admin'
    );

    // Sync runtime setting (if test failed, ensure disabled)
    paymentGatewaySettings = {
      ...paymentGatewaySettings,
      updatedAt: new Date().toISOString(),
      gateways: {
        ...paymentGatewaySettings.gateways,
        [gatewayId]: {
          ...paymentGatewaySettings.gateways[gatewayId],
          enabled: updatedView.enabled,
          mode: updatedView.mode,
        },
      },
    };

    res.status(result.connected ? 200 : 400).json({
      ok: Boolean(result.ok && result.connected),
      connected: Boolean(result.connected),
      configured: Boolean(result.configured),
      mode,
      message: result.message,
      gateway: updatedView,
      gateways: integrationsVault.getAllMaskedMerchantGateways(),
    });
  });

  // =========================================================================
  // REAL BANGLADESH PAYMENT GATEWAY INTEGRATION & SERVER-SIDE VERIFICATION
  // =========================================================================

  // 1. Public gateway runtime status (NEVER exposes API secrets, tokens, or private keys)
  app.get('/api/payments/gateways/status', (req: Request, res: Response) => {
    res.json({
      ok: true,
      gateways: buildPaymentGatewayRuntimeStatuses(paymentGatewaySettings, resolveAppOrigin(req)),
      updatedAt: paymentGatewaySettings.updatedAt,
    });
  });

  // 2. Update gateway operational toggles (enable/disable, sandbox vs production mode)
  app.post('/api/payments/gateways/settings', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can configure payment gateway operational settings.'
    );
    if (!authCheck) return;

    const { gatewayId, enabled, mode, merchantIdLabel } = req.body || {};
    const validIds = new Set<PaymentGatewayId>(['bkash', 'nagad', 'sslcommerz', 'cod']);
    if (!validIds.has(gatewayId)) {
      res.status(400).json({ ok: false, error: 'Invalid payment gateway ID.' });
      return;
    }

    const id = gatewayId as PaymentGatewayId;
    const current = paymentGatewaySettings.gateways[id];
    const nowIso = new Date().toISOString();
    paymentGatewaySettings = {
      ...paymentGatewaySettings,
      updatedAt: nowIso,
      gateways: {
        ...paymentGatewaySettings.gateways,
        [id]: {
          ...current,
          enabled: typeof enabled === 'boolean' ? enabled : current.enabled,
          mode: mode === 'production' || mode === 'sandbox' ? mode : current.mode,
          merchantIdLabel:
            typeof merchantIdLabel === 'string' && merchantIdLabel.trim()
              ? merchantIdLabel.trim().slice(0, 80)
              : current.merchantIdLabel,
          updatedAt: nowIso,
        },
      },
    };

    res.json({
      ok: true,
      gateways: buildPaymentGatewayRuntimeStatuses(paymentGatewaySettings, resolveAppOrigin(req)),
      updatedAt: nowIso,
    });
  });

  // 3. Test official gateway connection (checks server credentials & performs non-charging handshake)
  app.post('/api/payments/gateways/test-connection', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;

    const gatewayId = String(req.body?.gatewayId || '').toLowerCase() as PaymentGatewayId;
    const validIds = new Set<PaymentGatewayId>(['bkash', 'nagad', 'sslcommerz', 'cod']);
    if (!validIds.has(gatewayId)) {
      res.status(400).json({ ok: false, error: 'Unsupported payment gateway.' });
      return;
    }
    const mode = paymentGatewaySettings.gateways[gatewayId]?.mode || 'sandbox';
    const result = await testOfficialGatewayConnection(gatewayId, mode);
    res.json(result);
  });

  // 4. Payment Initiation (NEVER marks online payments as PAID — creates official gateway session or returns Payment Gateway Not Configured)
  const paymentInitiateLimiter = createRateLimiter(20, 60_000);
  app.post('/api/payments/initiate', paymentInitiateLimiter, async (req: Request, res: Response) => {
    const {
      method,
      amount,
      currency = 'BDT',
      orderId,
      orderNumber,
      customerId,
      customerName,
      customerPhone,
      customerEmail,
      customerAddress,
      customerDistrict,
      checkoutSessionToken,
    } = req.body || {};

    const normalizedMethod = String(method || '').trim().toLowerCase() as PaymentMethod;
    const cleanOrderId = String(orderId || '').trim().slice(0, 128);
    const cleanOrderNumber = String(orderNumber || '').trim().slice(0, 64);
    const cleanCurrency = String(currency || 'BDT').trim().toUpperCase();
    const numericAmount = Number(amount);

    if (
      !ALLOWED_PAYMENT_METHODS.has(normalizedMethod) ||
      !cleanOrderNumber ||
      !/^[A-Za-z0-9_-]{3,128}$/.test(cleanOrderId) ||
      !Number.isFinite(numericAmount) ||
      numericAmount <= 0 ||
      numericAmount > 5_000_000
    ) {
      res.status(400).json({
        ok: false,
        error: 'Valid payment method, orderId, orderNumber, and positive BDT amount are required.',
      });
      return;
    }

    if (cleanCurrency !== 'BDT') {
      res.status(400).json({ ok: false, error: 'Only BDT currency is supported.' });
      return;
    }

    // Require an authorized checkout session token (issued only after server catalog validation),
    // verified staff authentication, or verified Firebase owner UID matching an existing persisted order.
    // This prevents arbitrary unauthenticated callers from forging sessions or minting guest cancelTokens.
    const staffCheck = req.headers.authorization
      ? await verifyFirebaseStaffRequest(req)
      : { ok: false as const };
    const isVerifiedStaff = staffCheck.ok;
    const verifiedFirebaseUid = isVerifiedStaff ? staffCheck.uid : await verifyOptionalFirebaseUid(req);
    const existingServerOrder = getPersistedOrderById(cleanOrderId);

    if (existingServerOrder && Math.abs(existingServerOrder.totalAmount - numericAmount) > 1) {
      res.status(400).json({
        ok: false,
        errorCode: 'AMOUNT_MISMATCH',
        error: 'Requested payment amount does not match the authoritative order total on the server.',
      });
      return;
    }

    const isVerifiedOrderOwner = Boolean(
      existingServerOrder &&
        verifiedFirebaseUid &&
        existingServerOrder.userId &&
        existingServerOrder.userId !== 'guest' &&
        existingServerOrder.userId !== 'demo-user' &&
        existingServerOrder.userId === verifiedFirebaseUid &&
        existingServerOrder.orderNumber === cleanOrderNumber
    );

    if (!isVerifiedStaff && !isVerifiedOrderOwner) {
      const tokenCheck = verifyCheckoutSessionToken({
        token: typeof checkoutSessionToken === 'string' ? checkoutSessionToken : '',
        expectedOrderId: cleanOrderId,
        expectedOrderNumber: cleanOrderNumber,
        expectedAmount: numericAmount,
        verifiedFirebaseUid,
        secret: getPaymentCancelTokenSecret(),
      });
      if (!tokenCheck.ok) {
        res.status(403).json({
          ok: false,
          errorCode: 'CHECKOUT_SESSION_REQUIRED',
          error: tokenCheck.error,
        });
        return;
      }
    }

    // Never trust client-supplied userId; bind session ownership strictly to verified Firebase UID (or undefined for guest)
    const authoritativeUserId = verifiedFirebaseUid || undefined;

    const gatewayId = resolveGatewayForMethod(normalizedMethod);
    const gatewayCfg = paymentGatewaySettings.gateways[gatewayId];

    // Cash on Delivery is handled strictly as UNPAID / COD PENDING (never PAID on submit)
    if (normalizedMethod === 'cod') {
      const tx = paymentStore.createSession({
        orderId: cleanOrderId,
        orderNumber: cleanOrderNumber,
        customerId: String(customerId || 'guest').slice(0, 128),
        customerName: String(customerName || 'Customer').slice(0, 120),
        customerPhone: String(customerPhone || '').slice(0, 24),
        userId: authoritativeUserId,
        method: 'cod',
        requestedAmount: numericAmount,
        currency: 'BDT',
        mode: 'cod',
      });
      const cancelToken = issueGuestCancelToken({
        paymentId: tx.paymentId,
        orderId: tx.orderId,
        secret: getPaymentCancelTokenSecret(),
      });
      res.json({
        ok: true,
        configured: true,
        gatewayName: 'cod',
        mode: 'cod',
        paymentId: tx.paymentId,
        merchantInvoice: tx.merchantInvoice,
        cancelToken,
        paymentStatus: 'unpaid',
        orderStatus: 'confirmed',
        transaction: tx,
        notice: 'Cash on Delivery order confirmed. Payment remains UNPAID / COD PENDING until courier cash settlement.',
      });
      return;
    }

    // Online Merchant Gateways (SSLCommerz / bKash Merchant / Nagad Merchant) MUST be configured, verified, AND enabled
    const merchantGatewayKey = gatewayId as MerchantGatewayKey;
    const vaultGw = integrationsVault.getMaskedMerchantGateway(merchantGatewayKey);
    if (!vaultGw.configured) {
      res.status(503).json({
        ok: false,
        configured: false,
        gatewayName: gatewayId,
        paymentStatus: 'failed',
        orderStatus: 'payment_failed',
        error:
          'Payment Gateway Not Configured. Official merchant credentials are not configured yet. Please select Cash on Delivery or Manual bKash/Nagad.',
      });
      return;
    }

    if (!vaultGw.checkoutAvailable) {
      res.status(400).json({
        ok: false,
        configured: vaultGw.configured,
        gatewayName: gatewayId,
        paymentStatus: 'failed',
        orderStatus: 'payment_failed',
        error: `${vaultGw.name} is currently disabled or not verified by the store administrator.`,
      });
      return;
    }

    const mode = vaultGw.mode || gatewayCfg?.mode || 'sandbox';
    const session = paymentStore.createSession({
      orderId: cleanOrderId,
      orderNumber: cleanOrderNumber,
      customerId: String(customerId || 'guest').slice(0, 128),
      customerName: String(customerName || 'Customer').slice(0, 120),
      customerPhone: String(customerPhone || '').slice(0, 24),
      userId: authoritativeUserId,
      method: normalizedMethod,
      requestedAmount: numericAmount,
      currency: 'BDT',
      mode,
    });

    if (gatewayId === 'cod') {
      res.status(400).json({ ok: false, error: 'COD does not use an online gateway session.' });
      return;
    }

    const initResult = await initiateOfficialGatewaySession({
      gatewayId,
      mode,
      method: normalizedMethod,
      paymentId: session.paymentId,
      merchantInvoice: session.merchantInvoice,
      orderNumber: cleanOrderNumber,
      amount: numericAmount,
      customerName: String(customerName || 'ORLIVA Customer').slice(0, 120),
      customerPhone: String(customerPhone || '01700000000').slice(0, 24),
      customerEmail: customerEmail ? String(customerEmail).slice(0, 160) : undefined,
      customerAddress: String(customerAddress || 'Dhaka, Bangladesh').slice(0, 320),
      customerDistrict: String(customerDistrict || 'Dhaka').slice(0, 64),
      appOrigin: resolveAppOrigin(req),
    });

    if (!initResult.ok || !initResult.gatewayUrl) {
      paymentStore.verifyGatewayConfirmation({
        paymentId: session.paymentId,
        gatewayName: gatewayId,
        source: 'server_verify',
        gatewayStatus: 'FAILED',
        verifiedByGateway: true,
        rawGatewayResponse: initResult.rawResponse,
      });
      res.status(initResult.configured ? 502 : 503).json({
        ok: false,
        configured: initResult.configured,
        gatewayName: gatewayId,
        paymentId: session.paymentId,
        paymentStatus: 'failed',
        orderStatus: 'payment_failed',
        error: initResult.error || 'Could not initiate official payment session.',
      });
      return;
    }

    const updatedSession = initResult.gatewayReference
      ? paymentStore.attachGatewayReference(session.paymentId, initResult.gatewayReference, initResult.rawResponse) || session
      : session;

    const cancelToken = issueGuestCancelToken({
      paymentId: updatedSession.paymentId,
      orderId: updatedSession.orderId,
      secret: getPaymentCancelTokenSecret(),
    });

    res.json({
      ok: true,
      configured: true,
      gatewayName: gatewayId,
      mode,
      paymentId: updatedSession.paymentId,
      merchantInvoice: updatedSession.merchantInvoice,
      cancelToken,
      gatewayUrl: initResult.gatewayUrl,
      gatewayReference: updatedSession.gatewayReference,
      paymentStatus: 'initiated',
      orderStatus: 'awaiting_payment',
      transaction: updatedSession,
      notice: `Redirecting to official ${gatewayCfg?.gatewayName || gatewayId} checkout (${mode} mode). Order will be confirmed ONLY after server-side payment verification.`,
    });
  });

  // 5. Official Gateway Return Callback Handler (NEVER trusts browser query params — always verifies server-side!)
  const handleGatewayCallback = async (req: Request, res: Response) => {
    const gatewayParam = String(req.params.gateway || '').toLowerCase() as PaymentGatewayId;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const queryParams = (req.query && typeof req.query === 'object' ? req.query : {}) as Record<string, unknown>;
    const paymentId = String(queryParams.paymentId || body.value_a || '').trim();
    const merchantInvoice = String(body.tran_id || queryParams.merchantInvoice || '').trim();

    const existingTx =
      (paymentId ? paymentStore.getByPaymentId(paymentId) : null) ||
      (merchantInvoice ? paymentStore.getByMerchantInvoice(merchantInvoice) : null);

    if (!existingTx) {
      res.redirect(302, `/payment/result?paymentId=${encodeURIComponent(paymentId || 'unknown')}`);
      return;
    }

    const mode = existingTx.mode === 'production' ? 'production' : 'sandbox';
    const rawStatus = String(queryParams.status || queryParams.outcome || body.status || '').toLowerCase();

    // Explicit customer cancellation
    if (rawStatus === 'cancel' || rawStatus === 'cancelled' || rawStatus === 'canceled') {
      paymentStore.markCancelled(existingTx.paymentId, `Customer cancelled payment on ${gatewayParam.toUpperCase()} checkout.`);
      res.redirect(302, `/payment/result?paymentId=${encodeURIComponent(existingTx.paymentId)}`);
      return;
    }

    // Explicit failure callback
    if (rawStatus === 'failure' || rawStatus === 'fail' || rawStatus === 'failed') {
      paymentStore.verifyGatewayConfirmation({
        paymentId: existingTx.paymentId,
        gatewayName: existingTx.gatewayName,
        source: 'callback',
        gatewayStatus: 'FAILED',
        verifiedByGateway: true,
        rawGatewayResponse: { ...queryParams, ...body },
      });
      res.redirect(302, `/payment/result?paymentId=${encodeURIComponent(existingTx.paymentId)}`);
      return;
    }

    const notifyIfPaid = (outcome: {
      ok: boolean;
      idempotent?: boolean;
      transaction?: { orderId: string; paymentStatus: string; transactionId?: string; verifiedAt?: string };
    }) => {
      if (!outcome.ok || !outcome.transaction || outcome.transaction.paymentStatus !== 'paid') return;
      try {
        const updatedOrder = updatePersistedOrderOnPaid({
          orderId: outcome.transaction.orderId,
          transactionId: outcome.transaction.transactionId,
          paidAt: outcome.transaction.verifiedAt,
        });
        if (updatedOrder) {
          enqueueOrderTelegramNotification(updatedOrder);
        }
      } catch (err) {
        console.warn('Non-blocking Telegram notification warning on payment callback:', err);
      }
    };

    // Server-side verification directly with the official gateway API
    if (gatewayParam === 'bkash') {
      const bkashPaymentId = String(queryParams.paymentID || existingTx.gatewayReference || '').trim();
      if (bkashPaymentId) {
        const verified = await verifyBkashPayment(bkashPaymentId, mode);
        const outcome = paymentStore.verifyGatewayConfirmation({
          paymentId: existingTx.paymentId,
          merchantInvoice: verified.merchantInvoice,
          gatewayName: 'bkash',
          source: 'callback',
          gatewayStatus: verified.gatewayStatus,
          verifiedByGateway: verified.verifiedByGateway,
          transactionId: verified.transactionId,
          gatewayReference: verified.gatewayReference,
          verifiedAmount: verified.verifiedAmount,
          currency: verified.currency,
          rawGatewayResponse: verified.rawGatewayResponse,
        });
        notifyIfPaid(outcome);
      }
    } else if (gatewayParam === 'nagad') {
      const paymentRefId = String(queryParams.payment_ref_id || existingTx.gatewayReference || '').trim();
      if (paymentRefId) {
        const verified = await verifyNagadPayment(paymentRefId, mode);
        const outcome = paymentStore.verifyGatewayConfirmation({
          paymentId: existingTx.paymentId,
          merchantInvoice: verified.merchantInvoice,
          gatewayName: 'nagad',
          source: 'callback',
          gatewayStatus: verified.gatewayStatus,
          verifiedByGateway: verified.verifiedByGateway,
          transactionId: verified.transactionId,
          gatewayReference: verified.gatewayReference,
          verifiedAmount: verified.verifiedAmount,
          currency: verified.currency,
          rawGatewayResponse: verified.rawGatewayResponse,
        });
        notifyIfPaid(outcome);
      }
    } else if (gatewayParam === 'sslcommerz') {
      const valId = String(body.val_id || queryParams.val_id || '').trim();
      const storePasswd = getSecret('SSLCOMMERZ_STORE_PASSWD');
      const signatureValid =
        !body.verify_sign || verifySslCommerzIpnSignature(body, storePasswd);
      if (valId && signatureValid) {
        const verified = await verifySslCommerzPayment(valId, mode);
        const outcome = paymentStore.verifyGatewayConfirmation({
          paymentId: existingTx.paymentId,
          merchantInvoice: verified.merchantInvoice,
          gatewayName: 'sslcommerz',
          source: 'callback',
          gatewayStatus: verified.gatewayStatus,
          verifiedByGateway: verified.verifiedByGateway,
          transactionId: verified.transactionId,
          gatewayReference: verified.gatewayReference,
          verifiedAmount: verified.verifiedAmount,
          currency: verified.currency,
          rawGatewayResponse: verified.rawGatewayResponse,
        });
        notifyIfPaid(outcome);
      }
    }

    // Redirect with ONLY paymentId — PaymentResultPage fetches authoritative verified state from server
    res.redirect(302, `/payment/result?paymentId=${encodeURIComponent(existingTx.paymentId)}`);
  };

  app.get('/api/payments/callback/:gateway', handleGatewayCallback);
  app.post('/api/payments/callback/:gateway', handleGatewayCallback);

  // 6. Server-to-Server IPN / Webhook Listener (updates orders reliably even if customer closed browser)
  app.post('/api/payments/ipn/:gateway', async (req: Request, res: Response) => {
    const gatewayParam = String(req.params.gateway || '').toLowerCase() as PaymentGatewayId;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

    if (gatewayParam === 'sslcommerz') {
      const storePasswd = getSecret('SSLCOMMERZ_STORE_PASSWD');
      if (!storePasswd || !verifySslCommerzIpnSignature(body, storePasswd)) {
        res.status(401).json({ ok: false, error: 'Invalid SSLCommerz IPN signature.' });
        return;
      }
      const valId = String(body.val_id || '').trim();
      const tranId = String(body.tran_id || '').trim();
      const paymentId = String(body.value_a || '').trim();
      const existingTx =
        (paymentId ? paymentStore.getByPaymentId(paymentId) : null) ||
        (tranId ? paymentStore.getByMerchantInvoice(tranId) : null);

      if (!existingTx || !valId) {
        res.status(404).json({ ok: false, error: 'Matching payment session not found.' });
        return;
      }

      const mode = existingTx.mode === 'production' ? 'production' : 'sandbox';
      const verified = await verifySslCommerzPayment(valId, mode);
      const outcome = paymentStore.verifyGatewayConfirmation({
        paymentId: existingTx.paymentId,
        merchantInvoice: verified.merchantInvoice,
        gatewayName: 'sslcommerz',
        source: 'ipn',
        gatewayStatus: verified.gatewayStatus,
        verifiedByGateway: verified.verifiedByGateway,
        transactionId: verified.transactionId,
        gatewayReference: verified.gatewayReference,
        verifiedAmount: verified.verifiedAmount,
        currency: verified.currency,
        rawGatewayResponse: verified.rawGatewayResponse,
      });
      if (outcome.ok && outcome.transaction?.paymentStatus === 'paid') {
        try {
          const updatedOrder = updatePersistedOrderOnPaid({
            orderId: outcome.transaction.orderId,
            transactionId: outcome.transaction.transactionId,
            paidAt: outcome.transaction.verifiedAt,
          });
          if (updatedOrder) enqueueOrderTelegramNotification(updatedOrder);
        } catch (err) {
          console.warn('Non-blocking Telegram notification warning on SSLCommerz IPN:', err);
        }
      }
      res.json({ ok: outcome.ok, code: outcome.code, idempotent: outcome.idempotent, transaction: outcome.transaction });
      return;
    }

    if (gatewayParam === 'bkash') {
      const bkashPaymentId = String(body.paymentID || body.paymentId || '').trim();
      const existingTx = bkashPaymentId
        ? paymentStore.getByGatewayReference(bkashPaymentId) || paymentStore.getByPaymentId(bkashPaymentId)
        : null;
      if (!existingTx || !existingTx.gatewayReference) {
        res.status(404).json({ ok: false, error: 'Matching bKash payment session not found.' });
        return;
      }
      const mode = existingTx.mode === 'production' ? 'production' : 'sandbox';
      const verified = await verifyBkashPayment(existingTx.gatewayReference, mode);
      const outcome = paymentStore.verifyGatewayConfirmation({
        paymentId: existingTx.paymentId,
        merchantInvoice: verified.merchantInvoice,
        gatewayName: 'bkash',
        source: 'ipn',
        gatewayStatus: verified.gatewayStatus,
        verifiedByGateway: verified.verifiedByGateway,
        transactionId: verified.transactionId,
        gatewayReference: verified.gatewayReference,
        verifiedAmount: verified.verifiedAmount,
        currency: verified.currency,
        rawGatewayResponse: verified.rawGatewayResponse,
      });
      if (outcome.ok && outcome.transaction?.paymentStatus === 'paid') {
        try {
          const updatedOrder = updatePersistedOrderOnPaid({
            orderId: outcome.transaction.orderId,
            transactionId: outcome.transaction.transactionId,
            paidAt: outcome.transaction.verifiedAt,
          });
          if (updatedOrder) enqueueOrderTelegramNotification(updatedOrder);
        } catch (err) {
          console.warn('Non-blocking Telegram notification warning on bKash IPN:', err);
        }
      }
      res.json({ ok: outcome.ok, code: outcome.code, idempotent: outcome.idempotent, transaction: outcome.transaction });
      return;
    }

    if (gatewayParam === 'nagad') {
      const paymentRefId = String(body.payment_ref_id || body.paymentRefId || '').trim();
      const existingTx = paymentRefId ? paymentStore.getByGatewayReference(paymentRefId) : null;
      if (!existingTx || !existingTx.gatewayReference) {
        res.status(404).json({ ok: false, error: 'Matching Nagad payment session not found.' });
        return;
      }
      const mode = existingTx.mode === 'production' ? 'production' : 'sandbox';
      const verified = await verifyNagadPayment(existingTx.gatewayReference, mode);
      const outcome = paymentStore.verifyGatewayConfirmation({
        paymentId: existingTx.paymentId,
        merchantInvoice: verified.merchantInvoice,
        gatewayName: 'nagad',
        source: 'ipn',
        gatewayStatus: verified.gatewayStatus,
        verifiedByGateway: verified.verifiedByGateway,
        transactionId: verified.transactionId,
        gatewayReference: verified.gatewayReference,
        verifiedAmount: verified.verifiedAmount,
        currency: verified.currency,
        rawGatewayResponse: verified.rawGatewayResponse,
      });
      if (outcome.ok && outcome.transaction?.paymentStatus === 'paid') {
        try {
          const updatedOrder = updatePersistedOrderOnPaid({
            orderId: outcome.transaction.orderId,
            transactionId: outcome.transaction.transactionId,
            paidAt: outcome.transaction.verifiedAt,
          });
          if (updatedOrder) enqueueOrderTelegramNotification(updatedOrder);
        } catch (err) {
          console.warn('Non-blocking Telegram notification warning on Nagad IPN:', err);
        }
      }
      res.json({ ok: outcome.ok, code: outcome.code, idempotent: outcome.idempotent, transaction: outcome.transaction });
      return;
    }

    res.status(400).json({ ok: false, error: 'Unsupported payment gateway webhook.' });
  });

  // 7. Explicit Server-Side Re-Verification (rejects fake transaction IDs — always queries official gateway API)
  app.post('/api/payments/verify', async (req: Request, res: Response) => {
    const paymentId = String(req.body?.paymentId || '').trim();
    const existingTx = paymentStore.getByPaymentId(paymentId);
    if (!existingTx) {
      res.status(404).json({ ok: false, code: 'PAYMENT_NOT_FOUND', error: 'Payment session not found.' });
      return;
    }

    if (existingTx.paymentStatus === 'paid') {
      res.json({
        ok: true,
        code: 'ALREADY_PAID_IDEMPOTENT',
        idempotent: true,
        transaction: existingTx,
      });
      return;
    }

    if (existingTx.gatewayName === 'cod') {
      res.json({
        ok: true,
        code: 'COD_PENDING',
        transaction: existingTx,
        message: 'Cash on Delivery remains UNPAID / COD PENDING until courier cash settlement.',
      });
      return;
    }

    if (!isGatewayConfigured(existingTx.gatewayName)) {
      res.status(503).json({
        ok: false,
        code: 'GATEWAY_NOT_CONFIGURED',
        error: 'Payment Gateway Not Configured. Cannot verify transaction without official server credentials.',
        transaction: existingTx,
      });
      return;
    }

    const mode = existingTx.mode === 'production' ? 'production' : 'sandbox';
    const ref = existingTx.gatewayReference || String(req.body?.gatewayReference || '').trim();
    if (!ref) {
      res.status(400).json({
        ok: false,
        code: 'MISSING_GATEWAY_REFERENCE',
        error: 'No official gateway reference exists for this session. Payment remains unverified.',
        transaction: existingTx,
      });
      return;
    }

    let verified;
    if (existingTx.gatewayName === 'bkash') {
      verified = await verifyBkashPayment(ref, mode);
    } else if (existingTx.gatewayName === 'nagad') {
      verified = await verifyNagadPayment(ref, mode);
    } else {
      verified = await verifySslCommerzPayment(ref, mode);
    }

    const outcome = paymentStore.verifyGatewayConfirmation({
      paymentId: existingTx.paymentId,
      merchantInvoice: verified.merchantInvoice,
      gatewayName: existingTx.gatewayName,
      source: 'server_verify',
      gatewayStatus: verified.gatewayStatus,
      verifiedByGateway: verified.verifiedByGateway,
      transactionId: verified.transactionId,
      gatewayReference: verified.gatewayReference,
      verifiedAmount: verified.verifiedAmount,
      currency: verified.currency,
      rawGatewayResponse: verified.rawGatewayResponse,
    });

    if (outcome.ok && outcome.transaction?.paymentStatus === 'paid') {
      try {
        const updatedOrder = updatePersistedOrderOnPaid({
          orderId: outcome.transaction.orderId,
          transactionId: outcome.transaction.transactionId,
          paidAt: outcome.transaction.verifiedAt,
        });
        if (updatedOrder) enqueueOrderTelegramNotification(updatedOrder);
      } catch (err) {
        console.warn('Non-blocking Telegram notification warning on payment verify:', err);
      }
    }

    res.status(outcome.ok ? 200 : 400).json({
      ok: outcome.ok,
      code: outcome.code,
      message: outcome.message,
      transaction: outcome.transaction,
    });
  });

  // 8. Cancel an uncompleted payment session (never downgrades a verified PAID session)
  app.post('/api/payments/cancel', async (req: Request, res: Response) => {
    const paymentId = String(req.body?.paymentId || '').trim();
    const cancelToken = typeof req.body?.cancelToken === 'string' ? req.body.cancelToken.trim() : undefined;
    const reason = String(req.body?.reason || 'Payment cancelled by customer.').slice(0, 200);

    const existing = paymentStore.getByPaymentId(paymentId);
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Payment session not found.' });
      return;
    }

    const staffCheck = req.headers.authorization
      ? await verifyFirebaseStaffRequest(req)
      : { ok: false as const };
    const isVerifiedStaff = staffCheck.ok;
    const verifiedUid = isVerifiedStaff ? staffCheck.uid : await verifyOptionalFirebaseUid(req);

    const authz = authorizePaymentCancellation({
      tx: existing,
      isVerifiedStaff,
      verifiedFirebaseUid: verifiedUid,
      cancelToken,
      cancelTokenSecret: getPaymentCancelTokenSecret(),
    });
    if (!authz.ok) {
      res.status(authz.status).json({ ok: false, error: authz.error });
      return;
    }

    const updated = paymentStore.markCancelled(paymentId, reason);
    if (!updated) {
      res.status(404).json({ ok: false, error: 'Payment session not found.' });
      return;
    }
    res.json({
      ok: true,
      transaction: sanitizePublicPaymentTransaction(updated, isVerifiedStaff),
    });
  });

  // 9. Authoritative Server-Verified Status Lookup (explicitly ignores untrusted frontend query flags & strips PII for public callers!)
  app.get('/api/payments/status/:paymentId', async (req: Request, res: Response) => {
    const paymentId = String(req.params.paymentId || '').trim();
    const untrustedQuery: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(req.query || {})) {
      untrustedQuery[k] = typeof v === 'string' ? v : undefined;
    }
    const tx = paymentStore.inspectClientReturnWithoutTrust(paymentId, untrustedQuery);
    if (!tx) {
      res.status(404).json({
        ok: false,
        verified: false,
        error: 'Payment session not found on server. Never trust URL parameters without server verification.',
      });
      return;
    }
    const staffCheck = req.headers.authorization
      ? await verifyFirebaseStaffRequest(req)
      : { ok: false as const };
    res.json({
      ok: true,
      verified: tx.paymentStatus === 'paid',
      transaction: sanitizePublicPaymentTransaction(tx, staffCheck.ok),
    });
  });

  // 10. Server Payment Transaction Ledger (Admin monitoring)
  app.get('/api/payments/transactions', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    res.json({ ok: true, transactions: paymentStore.listAll() });
  });

  // 11. Controlled, Auditable Manual Reconciliation (Admin / Accountant only)
  app.post('/api/payments/reconcile', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin', 'accountant'],
      'Only Super Admin or Accountant can manually reconcile payments.'
    );
    if (!authCheck) return;

    const actor = authCheck.email;
    const { paymentId, nextStatus, reason, settlementRef } = req.body || {};
    if (!['paid', 'refunded', 'failed'].includes(String(nextStatus))) {
      res.status(400).json({ ok: false, error: 'Reconciliation target status must be paid, refunded, or failed.' });
      return;
    }
    const result = paymentStore.manualReconcile({
      paymentId: String(paymentId || ''),
      nextStatus: nextStatus as 'paid' | 'refunded' | 'failed',
      actor,
      reason: String(reason || ''),
      settlementRef: String(settlementRef || ''),
    });
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    if (nextStatus === 'paid' && result.transaction) {
      updatePersistedOrderOnPaid({
        orderId: result.transaction.orderId,
        transactionId:
          result.transaction.transactionId ||
          result.transaction.settlementRef ||
          result.transaction.paymentId,
        paidAt: result.transaction.verifiedAt || new Date().toISOString(),
      });
    }
    res.json(result);
  });

  // =========================================================================
  // REAL MANUAL MOBILE PAYMENT COLLECTION & SUPER ADMIN VERIFICATION SYSTEM
  // (bKash / Nagad Personal or Merchant Accounts — ZERO automatic approval)
  // =========================================================================

  // 1. Public manual payment settings (authoritative from Firestore — never stale or hardcoded)
  app.get('/api/manual-payments/settings', async (_req: Request, res: Response) => {
    const liveSettings = await syncManualPaymentSettingsWithFirestore();
    res.json({ ok: true, settings: liveSettings });
  });

  // 2. Super Admin update manual payment settings (bKash / Nagad / COD)
  app.post('/api/manual-payments/settings', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can configure ORLIVA receiving payment numbers and instructions.'
    );
    if (!authCheck) return;
    const actor = authCheck.email;

    let settingsUpdated = false;

    if (typeof req.body?.codEnabled === 'boolean') {
      manualPaymentStore.updateCodEnabled(req.body.codEnabled);
      settingsUpdated = true;
    }

    if (typeof req.body?.codAdvanceNumber === 'string') {
      const cleanCodAdv = req.body.codAdvanceNumber.trim() ? normalizeBdPhone(req.body.codAdvanceNumber) : '';
      if (cleanCodAdv && !isValidBdPhone(cleanCodAdv)) {
        res.status(400).json({ ok: false, error: 'COD advance receiving number must be a valid 11-digit Bangladesh mobile number.' });
        return;
      }
      manualPaymentStore.updateCodAdvanceNumber(cleanCodAdv);
      settingsUpdated = true;
    }

    const methodRaw = String(req.body?.method || '').toLowerCase();
    if (methodRaw) {
      if (methodRaw !== 'bkash' && methodRaw !== 'nagad') {
        res.status(400).json({ ok: false, error: 'Payment method must be bkash or nagad.' });
        return;
      }
      const method = methodRaw as ManualPaymentMethodId;
      const accountType = String(req.body?.accountType || 'personal') as ManualAccountType;
      if (!['personal', 'personal_retail', 'merchant'].includes(accountType)) {
        res.status(400).json({ ok: false, error: 'Invalid account type.' });
        return;
      }

      const receivingNumber = String(req.body?.receivingNumber || '');
      const result = manualPaymentStore.updateMethodSettings({
        method,
        enabled: Boolean(req.body?.enabled),
        receivingNumber,
        accountType,
        instruction: String(req.body?.instruction || ''),
        updatedBy: actor,
      });

      if (!result.ok) {
        res.status(400).json({ ok: false, error: result.error });
        return;
      }

      if (method === 'bkash' && receivingNumber.trim()) {
        const cleanBkash = normalizeBdPhone(receivingNumber);
        if (cleanBkash && isValidBdPhone(cleanBkash)) {
          manualPaymentStore.updateCodAdvanceNumber(cleanBkash);
        }
      }
      settingsUpdated = true;
    }

    if (!settingsUpdated) {
      res.status(400).json({ ok: false, error: 'No valid payment settings provided to update.' });
      return;
    }

    firestoreSettingsCache = null;
    const updatedSettings = manualPaymentStore.getSettings();
    persistManualPaymentSettings(updatedSettings);
    res.json({ ok: true, settings: updatedSettings });
  });

  // 3. Private payment screenshot upload (stored strictly under ORLIVA_DATA_DIR/private/payment-proofs/)
  const paymentUploadLimiter = createRateLimiter(12, 60_000);
  const manualPaymentSubmitLimiter = createRateLimiter(15, 60_000);
  app.post(
    '/api/manual-payments/upload-proof',
    paymentUploadLimiter,
    (req: Request, res: Response) => {
      const parsed = parseDataUrlPayload(String(req.body?.dataUrl || ''));
      if (!parsed.ok) {
        res.status(400).json({
          ok: false,
          error: 'Only PNG, JPEG, or WebP payment screenshots are accepted.',
        });
        return;
      }

      const saved = savePrivatePaymentProofFile({
        buffer: parsed.buffer,
        declaredMime: parsed.mimeType,
      });
      if (!saved.ok) {
        res.status(saved.status).json({
          ok: false,
          code: saved.code,
          error: saved.error,
        });
        return;
      }

      const previewToken = issueProofViewToken({
        filename: saved.filename,
        secret: getPaymentCancelTokenSecret(),
      });

      res.json({
        ok: true,
        screenshotUrl: saved.screenshotUrl,
        previewUrl: `${saved.screenshotUrl}?token=${encodeURIComponent(previewToken)}`,
        previewToken,
      });
    }
  );

  // 4. Serve private payment proofs ONLY to verified staff OR callers with a valid short-lived scoped proof token
  const servePrivatePaymentProof = async (req: Request, res: Response) => {
    const rawName = String(req.params.filename || '').trim();
    if (!/^[a-zA-Z0-9_-]{4,160}\.(png|jpg|jpeg|webp)$/.test(rawName)) {
      res.status(400).json({ ok: false, error: 'Invalid screenshot filename.' });
      return;
    }

    const queryToken = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
    const hasAuthHeader = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ');

    let authorized = false;
    if (hasAuthHeader) {
      const staffAuth = await verifyFirebaseStaffRequest(req);
      if (staffAuth.ok) {
        authorized = true;
      }
    }
    if (!authorized && queryToken) {
      const tokenCheck = verifyProofViewToken({
        token: queryToken,
        expectedFilename: rawName,
        secret: getPaymentCancelTokenSecret(),
      });
      if (tokenCheck.ok) {
        authorized = true;
      }
    }

    if (!authorized) {
      res.status(hasAuthHeader || queryToken ? 403 : 401).json({
        ok: false,
        code: 'PRIVATE_PROOF_AUTH_REQUIRED',
        error: 'Verified staff authentication or a valid payment proof access token is required.',
      });
      return;
    }

    const resolved = resolvePrivatePaymentProofFileForRead({ filename: rawName });
    if (!resolved.ok) {
      res.status(resolved.status).json({ ok: false, error: resolved.error });
      return;
    }

    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolved.filePath);
  };

  app.get('/api/manual-payments/proofs/:filename', servePrivatePaymentProof);
  app.get('/api/media/private/payment-proofs/:filename', servePrivatePaymentProof);

  // 5. Customer submits manual bKash / Nagad payment proof (ALWAYS creates PENDING_VERIFICATION — NEVER PAID!)
  app.post('/api/manual-payments/submit', manualPaymentSubmitLimiter, async (req: Request, res: Response) => {
    const body = req.body || {};
    const paymentMethod = String(body.paymentMethod || '').toLowerCase() as ManualPaymentMethodId;
    if (paymentMethod !== 'bkash' && paymentMethod !== 'nagad') {
      res.status(400).json({ ok: false, error: 'Invalid manual mobile payment method.' });
      return;
    }

    // Authoritative payment settings directly from Firestore (no stale/hardcoded local fallback)
    const authoritative = await syncManualPaymentSettingsWithFirestore();
    const configuredReceiving = normalizeBdPhone(authoritative[paymentMethod]?.receivingNumber || '');
    const altCodAdvance = paymentMethod === 'bkash' && authoritative.codAdvanceNumber
      ? normalizeBdPhone(authoritative.codAdvanceNumber)
      : '';
    const activeNumber = configuredReceiving || altCodAdvance;

    if (!activeNumber || !isValidBdPhone(activeNumber)) {
      res.status(503).json({
        ok: false,
        code: 'RECEIVING_NUMBER_NOT_CONFIGURED',
        error: `ORLIVA ${paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} receiving account number has not been configured yet in Admin Settings. Please select Cash on Delivery.`,
      });
      return;
    }

    const rawSubmitted = String(body.receivingNumber || '').trim();
    const submittedReceiving = rawSubmitted ? normalizeBdPhone(rawSubmitted) : activeNumber;

    const allowedReceiving = new Set<string>();
    if (configuredReceiving) allowedReceiving.add(configuredReceiving);
    if (altCodAdvance) allowedReceiving.add(altCodAdvance);

    if (!allowedReceiving.has(submittedReceiving)) {
      res.status(400).json({
        ok: false,
        code: 'RECEIVING_NUMBER_MISMATCH',
        error: `Receiving account number (${rawSubmitted || 'not provided'}) does not match the active ORLIVA ${paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} receiving account. Please send payment to ${activeNumber}.`,
      });
      return;
    }

    const isAdvance =
      body.paymentPurpose === 'FULL_ORDER_PAYMENT'
        ? false
        : Boolean(
            body.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
            body.isAdvancePayment ||
            body.isAdvanceDeliveryCharge ||
            (Number(body.submittedAmount) > 0 && Number(body.submittedAmount) === Number(body.advancePayableAmount))
          );

    const result = manualPaymentStore.submitPayment({
      orderId: String(body.orderId || ''),
      orderNumber: String(body.orderNumber || ''),
      customerId: String(body.customerId || 'guest'),
      userId: body.userId ? String(body.userId) : undefined,
      customerName: String(body.customerName || ''),
      customerPhone: body.customerPhone ? String(body.customerPhone) : undefined,
      paymentMethod,
      paymentPurpose: isAdvance ? 'ADVANCE_DELIVERY_CHARGE' : 'FULL_ORDER_PAYMENT',
      deliveryMethod: body.deliveryMethod ? String(body.deliveryMethod) as any : undefined,
      senderNumber: String(body.senderNumber || ''),
      receivingNumber: submittedReceiving,
      transactionId: String(body.transactionId || ''),
      submittedAmount: Number(body.submittedAmount),
      orderAmount: Number(body.orderAmount),
      isAdvancePayment: isAdvance,
      advancePayableAmount: body.advancePayableAmount ? Number(body.advancePayableAmount) : undefined,
      requiredAdvanceAmount: body.requiredAdvanceAmount ? Number(body.requiredAdvanceAmount) : undefined,
      screenshotUrl: body.screenshotUrl ? String(body.screenshotUrl) : undefined,
    });

    if (!result.ok) {
      const status =
        result.code === 'DUPLICATE_TRX_ID' || result.code === 'DUPLICATE_ORDER_SUBMISSION'
          ? 409
          : result.code === 'RECEIVING_NUMBER_NOT_CONFIGURED'
            ? 503
            : 400;
      res.status(status).json({
        ok: false,
        code: result.code,
        error: result.message,
      });
      return;
    }

    // Record internal admin dashboard notification server-side (prevents unauthenticated notification spam)
    if (result.submission) {
      const sub = result.submission;
      try {
        const prefs = getNotificationPreferencesFromServer();
        appendAdminNotificationItemOnServer({
          eventType: 'payment_verification',
          title: `Payment Verification Required (${sub.orderNumber})`,
          message: `${sub.customerName} submitted ৳${sub.submittedAmount} via ${sub.paymentMethod.toUpperCase()} (TrxID: ${sub.transactionId})`,
          targetModule: 'payments',
          targetSubmenu: 'verification',
          entityId: sub.paymentSubmissionId,
        });
        if (prefs.events.payment_verification && prefs.telegramEnabled) {
          void sendTelegramEventNotification({
            eventType: 'payment_verification',
            orderNumber: sub.orderNumber,
            customerName: sub.customerName,
            headline: `Payment Verification Required (${sub.orderNumber})`,
            bodyHtml: escapeTelegramHtml(
              `${sub.customerName} submitted ৳${sub.submittedAmount} via ${sub.paymentMethod.toUpperCase()} (TrxID: ${sub.transactionId})`
            ),
          });
        }
      } catch {
        // Non-blocking notification warning
      }
    }

    res.json({
      ok: true,
      code: result.code,
      message: result.message,
      paymentStatus: 'pending_verification',
      orderStatus: 'awaiting_payment_verification',
      submission: result.submission,
    });
  });

  // 6. List manual payment submissions & verification audit history (Admin Panel)
  app.get('/api/manual-payments/submissions', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;

    res.json({
      ok: true,
      submissions: manualPaymentStore.listSubmissions(),
      verifications: manualPaymentStore.listVerifications(),
    });
  });

  // 7. Authoritative server status lookup by Order ID (sanitized — never leaks sender phone/PII)
  app.get('/api/manual-payments/status/:orderId', (req: Request, res: Response) => {
    const orderId = String(req.params.orderId || '').trim();
    const submission = manualPaymentStore.getLatestSubmissionByOrderId(orderId);
    if (!submission) {
      res.status(404).json({ ok: false, error: 'No manual payment submission found for this order.' });
      return;
    }
    res.json({
      ok: true,
      paymentStatus: submission.paymentStatus,
      orderStatus: submission.orderStatus,
      paymentPurpose: submission.paymentPurpose || 'FULL_ORDER_PAYMENT',
      requiredAdvanceAmount: submission.requiredAdvanceAmount,
      remainingCODAmount: submission.remainingCODAmount,
      verifiedAt: submission.verifiedAt,
      rejectionReason: submission.rejectionReason,
    });
  });

  // 8. Admin Verify Payment (requires verified Super Admin or Accountant + explicit confirmation of actual receipt)
  app.post('/api/manual-payments/verify', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin', 'accountant'],
      'Only Super Admin or Accountant can verify manual payments.'
    );
    if (!authCheck) return;

    const result = manualPaymentStore.verifySubmission({
      paymentSubmissionId: String(req.body?.paymentSubmissionId || ''),
      adminId: authCheck.uid || authCheck.email,
      adminEmail: authCheck.email,
      adminRole: authCheck.role,
      adminConfirmedActualReceipt: Boolean(req.body?.adminConfirmedActualReceipt),
      note: req.body?.note ? String(req.body.note).slice(0, 400) : undefined,
      orderContext: req.body?.orderContext,
    });

    if (!result.ok) {
      const status =
        result.code === 'UNAUTHORIZED_ADMIN'
          ? 403
          : result.code === 'SUBMISSION_NOT_FOUND'
            ? 404
            : 400;
      res.status(status).json(result);
      return;
    }

    if (result.submission) {
      updatePersistedOrderOnManualVerification({
        orderId: result.submission.orderId,
        paymentPurpose: result.paymentPurpose || result.submission.paymentPurpose || 'FULL_ORDER_PAYMENT',
        orderPaymentStatus: result.orderPaymentStatus || result.submission.paymentStatus,
        advancePaymentStatus: result.advancePaymentStatus,
        advancePaidAmount: result.advancePaidAmount ?? 0,
        remainingCODAmount: result.remainingCODAmount ?? 0,
        transactionId: result.submission.transactionId,
        verifiedAt: result.submission.verifiedAt,
      });
    }

    res.json(result);
  });

  // 9. Admin Reject Payment (requires verified Super Admin or Accountant + rejection reason; keeps order unpaid & signals stock release)
  app.post('/api/manual-payments/reject', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin', 'accountant'],
      'Only Super Admin or Accountant can reject manual payments.'
    );
    if (!authCheck) return;

    const result = manualPaymentStore.rejectSubmission({
      paymentSubmissionId: String(req.body?.paymentSubmissionId || ''),
      adminId: authCheck.uid || authCheck.email,
      adminEmail: authCheck.email,
      adminRole: authCheck.role,
      rejectionReason: String(req.body?.rejectionReason || ''),
    });

    if (!result.ok) {
      const status =
        result.code === 'UNAUTHORIZED_ADMIN'
          ? 403
          : result.code === 'SUBMISSION_NOT_FOUND'
            ? 404
            : 400;
      res.status(status).json(result);
      return;
    }

    if (result.submission) {
      updatePersistedOrderOnManualRejection({
        orderId: result.submission.orderId,
        paymentPurpose: result.submission.paymentPurpose,
      });
    }

    res.json(result);
  });

  // =========================================================================
  // SECURE TELEGRAM BOT API SETTINGS, TEST DISPATCH & NOTIFICATION HISTORY
  // =========================================================================
  const telegramTestLimiter = createRateLimiter(20, 60_000);

  app.get('/api/telegram/settings', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    res.json({ ok: true, settings: getPublicTelegramSettings() });
  });

  app.post('/api/telegram/settings', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can update Telegram notification credentials.'
    );
    if (!authCheck) return;

    const body = (req.body || {}) as Record<string, unknown>;
    const result = updateTelegramSettings({
      enabled: Boolean(body.enabled),
      botToken: typeof body.botToken === 'string' ? body.botToken : undefined,
      chatId: typeof body.chatId === 'string' ? body.chatId : '',
      updatedBy: authCheck.email,
    });

    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }

    res.json({ ok: true, settings: result.settings });
  });

  app.post('/api/telegram/migrate-legacy', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can migrate legacy Telegram credentials.'
    );
    if (!authCheck) return;

    const body = (req.body || {}) as Record<string, unknown>;
    const outcome = migrateLegacyTelegramTokenIfMissing({
      botToken: typeof body.telegramBotToken === 'string' ? body.telegramBotToken : '',
      chatId: typeof body.adminTelegramChatId === 'string' ? body.adminTelegramChatId : undefined,
      enabled: typeof body.telegramAlertsEnabled === 'boolean' ? body.telegramAlertsEnabled : undefined,
      updatedBy: authCheck.email,
    });

    if (!outcome.ok) {
      res.status(400).json({ ok: false, error: outcome.error });
      return;
    }

    res.json({
      ok: true,
      migrated: outcome.migrated,
      alreadyConfigured: outcome.alreadyConfigured,
      settings: outcome.settings,
    });
  });

  app.post('/api/telegram/test', telegramTestLimiter, async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can test Telegram notification delivery.'
    );
    if (!authCheck) return;

    const body = (req.body || {}) as Record<string, unknown>;
    const outcome = await testTelegramConnection({
      botToken: typeof body.botToken === 'string' ? body.botToken : undefined,
      chatId: typeof body.chatId === 'string' ? body.chatId : undefined,
      actor: authCheck.email,
    });

    res.status(outcome.status).json({
      ok: outcome.ok,
      messageId: outcome.messageId,
      record: outcome.record,
      error: outcome.error,
    });
  });

  app.get('/api/telegram/notifications', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    res.json({ ok: true, notifications: listTelegramNotifications() });
  });

  app.post('/api/telegram/retry', telegramTestLimiter, async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can retry Telegram notification delivery.'
    );
    if (!authCheck) return;

    const body = (req.body || {}) as Record<string, unknown>;
    const outcome = await retryTelegramNotification({
      recordId: typeof body.recordId === 'string' ? body.recordId : '',
      actor: authCheck.email,
    });

    res.status(outcome.status).json({
      ok: outcome.ok,
      record: outcome.record,
      error: outcome.error,
    });
  });

  // =========================================================================
  // SERVER-SIDE ORDER PERSISTENCE & AUTOMATIC TELEGRAM ORDER NOTIFICATION
  // =========================================================================
  const orderSubmissionLimiter = createRateLimiter(30, 60_000);

  app.get('/api/orders', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    res.json({ ok: true, orders: listPersistedOrders() });
  });

  app.post('/api/orders', orderSubmissionLimiter, async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const rawOrder = body.order && typeof body.order === 'object' ? (body.order as Record<string, unknown>) : null;
    const rawSource = String(body.source || '').trim();
    const wantsStaffPrivilege = rawSource === 'admin_manual' || rawSource === 'simulation' || Boolean(body.isSimulated);

    let isStaffVerified = false;
    const hasAuthHeader = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ');
    if (hasAuthHeader || wantsStaffPrivilege) {
      const staffAuth = await verifyFirebaseStaffRequest(req);
      if (staffAuth.ok) {
        isStaffVerified = true;
      } else if (wantsStaffPrivilege) {
        res.status(staffAuth.status === 401 ? 401 : 403).json({
          ok: false,
          code: 'STAFF_AUTH_REQUIRED',
          error: 'Only verified administrators can submit admin manual or simulated orders.',
        });
        return;
      }
    }

    const validateOnly = Boolean(body.validateOnly);

    if (isMysqlActive() && rawOrder) {
      const mysqlItems = Array.isArray(rawOrder.items)
        ? rawOrder.items.map((it: any) => ({
            productId: String(it?.productId || ''),
            quantity: Number(it?.quantity || 0),
          }))
        : [];
      const customerUid = isStaffVerified ? undefined : await verifyOptionalFirebaseUid(req);
      const mysqlRes = await createAuthoritativeOrderMysql({
        items: mysqlItems,
        customerName: String(rawOrder.customerName || ''),
        phone: String(rawOrder.phone || ''),
        altPhone: typeof rawOrder.altPhone === 'string' ? rawOrder.altPhone : undefined,
        district: String(rawOrder.district || ''),
        upazila: String(rawOrder.upazila || ''),
        address: String(rawOrder.address || ''),
        deliveryMethod: (String(rawOrder.deliveryMethod || 'inside_dhaka') as any),
        paymentMethod: (String(rawOrder.paymentMethod || 'cod') as any),
        couponCode: typeof rawOrder.couponCode === 'string' ? rawOrder.couponCode : undefined,
        userId: customerUid,
        orderNumber: typeof rawOrder.orderNumber === 'string' ? rawOrder.orderNumber : undefined,
        orderNotes: typeof rawOrder.orderNotes === 'string' ? rawOrder.orderNotes : undefined,
        source: rawSource || 'storefront_checkout',
        isSimulated: Boolean(body.isSimulated),
        validateOnly,
        cancelTokenSecret: getPaymentCancelTokenSecret(),
      });

      if (!mysqlRes.ok) {
        res.status(mysqlRes.status).json({ ok: false, code: mysqlRes.code, error: mysqlRes.error });
        return;
      }

      if (validateOnly) {
        res.json({
          ok: true,
          validated: true,
          orderId: mysqlRes.order.id,
          orderNumber: mysqlRes.order.orderNumber,
          totalAmount: mysqlRes.order.totalAmount,
          checkoutSessionToken: mysqlRes.checkoutSessionToken,
        });
        return;
      }

      try {
        enqueueOrderTelegramNotification({
          id: mysqlRes.order.id,
          orderNumber: mysqlRes.order.orderNumber,
          customerName: mysqlRes.order.customerName,
          phone: mysqlRes.order.phone,
          district: mysqlRes.order.district,
          upazila: mysqlRes.order.upazila,
          address: mysqlRes.order.address,
          deliveryMethod: mysqlRes.order.deliveryMethod,
          paymentMethod: mysqlRes.order.paymentMethod,
          paymentStatus: mysqlRes.order.paymentStatus,
          status: mysqlRes.order.status,
          subtotal: mysqlRes.order.subtotal,
          discount: mysqlRes.order.discount,
          deliveryCharge: mysqlRes.order.deliveryCharge,
          totalAmount: mysqlRes.order.totalAmount,
          cogsTotal: mysqlRes.order.cogsTotal,
          items: mysqlRes.order.items,
          createdAt: mysqlRes.order.createdAt,
          updatedAt: mysqlRes.order.updatedAt,
          isSimulated: Boolean(body.isSimulated),
          source: rawSource || 'storefront_checkout',
          persistedVia: 'mysql',
        } as any);
      } catch {
        // Non-blocking Telegram enqueue
      }

      res.status(201).json({
        ok: true,
        alreadyExisted: false,
        orderId: mysqlRes.order.id,
        orderNumber: mysqlRes.order.orderNumber,
        order: mysqlRes.order,
        committedStocks: mysqlRes.committedStocks,
        checkoutSessionToken: mysqlRes.checkoutSessionToken,
        guestCancelToken: mysqlRes.guestCancelToken,
        isSimulated: Boolean(body.isSimulated),
      });
      return;
    }

    let authoritative;
    if (!isStaffVerified && rawOrder && Array.isArray(rawOrder.items)) {
      const productIds = rawOrder.items
        .map((it: any) => (it && typeof it.productId === 'string' ? it.productId.trim() : ''))
        .filter(Boolean);
      const couponCode = typeof rawOrder.couponCode === 'string' ? rawOrder.couponCode.trim() : undefined;
      authoritative = await fetchAuthoritativeOrderContext(productIds, couponCode);
    }

    const validation = validateAndPersistOrder({
      order: body.order,
      source: body.source,
      isSimulated: body.isSimulated,
      firestorePersisted: body.firestorePersisted,
      paymentDetail: body.paymentDetail,
      isStaffVerified,
      authoritative,
      skipPersist: validateOnly,
    });

    if (!validation.ok) {
      res.status(validation.status).json({ ok: false, code: validation.code, error: validation.error });
      return;
    }

    const verifiedCustomerUid = isStaffVerified ? undefined : await verifyOptionalFirebaseUid(req);
    const checkoutSessionToken = issueCheckoutSessionToken({
      orderId: validation.record.id,
      orderNumber: validation.record.orderNumber,
      totalAmount: validation.record.totalAmount,
      userId: verifiedCustomerUid,
      secret: getPaymentCancelTokenSecret(),
    });

    if (validateOnly) {
      res.json({
        ok: true,
        validated: true,
        orderId: validation.record.id,
        orderNumber: validation.record.orderNumber,
        totalAmount: validation.record.totalAmount,
        checkoutSessionToken,
      });
      return;
    }

    const { record, alreadyExisted } = validation;
    let notificationResult: { queued: boolean; reason?: string } = {
      queued: false,
      reason: 'Not triggered',
    };

    try {
      notificationResult = enqueueOrderTelegramNotification(record);
    } catch (err) {
      console.warn('Telegram notification enqueue warning (order saved successfully):', err);
      notificationResult = { queued: false, reason: 'Telegram outbox enqueue warning' };
    }

    if (!alreadyExisted && !record.isSimulated) {
      try {
        appendAdminNotificationItemOnServer({
          eventType: 'new_order',
          title: `New Order ${record.orderNumber}`,
          message: `${record.customerName} placed ${record.paymentMethod.toUpperCase()} order totaling ৳${record.totalAmount.toLocaleString()}`,
          targetModule: 'orders',
          targetSubmenu: 'new',
          entityId: record.id,
        });
      } catch {
        // Non-blocking notification feed warning
      }
    }

    res.status(alreadyExisted ? 200 : 201).json({
      ok: true,
      alreadyExisted,
      orderId: record.id,
      orderNumber: record.orderNumber,
      checkoutSessionToken,
      isSimulated: record.isSimulated,
      notificationQueued: notificationResult.queued,
      notificationReason: notificationResult.reason,
    });
  });

  startTelegramOutboxWorker();

  // =========================================================================
  // SERVER-SIDE GEMINI AI PRODUCT CONTENT & MULTILINGUAL TRANSLATION API
  // =========================================================================

  const aiRateLimiter = createRateLimiter(25, 60_000);

  const ensureAiFeatureEnabled = async (res: Response): Promise<boolean> => {
    if (!isGeminiFeatureEnabled()) {
      res.status(403).json({
        ok: false,
        errorCode: 'AI_DISABLED_BY_ADMIN',
        error: 'Gemini AI features are disabled in Admin Panel → Settings → Gemini AI Configuration.',
      });
      return false;
    }
    if (isMysqlActive()) {
      const ws = await getPublicWebsiteSettingsMysql().catch(() => null);
      if (ws && ws.aiFeaturesEnabled === false) {
        res.status(403).json({
          ok: false,
          errorCode: 'AI_DISABLED_BY_ADMIN',
          error: 'Gemini AI features are disabled in Admin Panel → Settings → Gemini AI Configuration.',
        });
        return false;
      }
    }
    return true;
  };

  app.get('/api/admin/gemini/config', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can view or manage Gemini AI Configuration.'
    );
    if (!authCheck) return;
    res.json({ ok: true, config: getPublicGeminiConfig() });
  });

  app.put('/api/admin/gemini/config', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can save Gemini AI Configuration.'
    );
    if (!authCheck) return;

    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const config = await saveGeminiAdminConfig({
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        model: typeof body.model === 'string' ? body.model : undefined,
        apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
        clearAdminKey: body.clearAdminKey === true,
        updatedBy: authCheck.email,
      });

      if (isMysqlActive()) {
        await saveWebsiteSettingsMysql({
          patch: {},
          aiFeaturesEnabled: config.enabled,
          updatedBy: authCheck.email,
        }).catch(() => {});
      }

      appendRotatingAppLog(
        'INFO',
        `Gemini AI configuration updated by ${authCheck.email} (enabled=${config.enabled}, model=${config.model}, source=${config.keySource}).`
      );
      res.json({ ok: true, config });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not save Gemini AI configuration.',
      });
    }
  });

  app.post('/api/admin/gemini/test', aiRateLimiter, async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can test Gemini API connectivity.'
    );
    if (!authCheck) return;

    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const result = await testGeminiConnectionLive({
        apiKeyOverride: typeof body.apiKey === 'string' ? body.apiKey : undefined,
        modelOverride: typeof body.model === 'string' ? body.model : undefined,
        testedBy: authCheck.email,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        connectionStatus: 'error',
        errorCode: 'VALIDATION_ERROR',
        message: err instanceof Error ? err.message : 'Invalid Gemini test configuration.',
        config: getPublicGeminiConfig(),
      });
    }
  });

  app.post('/api/ai/research-product', aiRateLimiter, async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    if (!(await ensureAiFeatureEnabled(res))) return;

    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const nameEn = typeof body.nameEn === 'string' ? body.nameEn.trim() : '';
      if (!nameEn) {
        res.status(400).json({ ok: false, error: 'Product Name (English) is required.' });
        return;
      }

      const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';
      const galleryImages = Array.isArray(body.galleryImages)
        ? body.galleryImages.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())).slice(0, 3)
        : [];
      if (!imageUrl && galleryImages.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'Product Image is required for visual recognition. Please upload or select a product image first.',
        });
        return;
      }

      const selectedRaw =
        body.selectedMatchCandidate && typeof body.selectedMatchCandidate === 'object'
          ? (body.selectedMatchCandidate as Record<string, unknown>)
          : null;

      const selectedMatchCandidate =
        selectedRaw && typeof selectedRaw.brand === 'string' && typeof selectedRaw.productName === 'string'
          ? {
              id: typeof selectedRaw.id === 'string' ? selectedRaw.id.slice(0, 80) : 'selected-1',
              brand: selectedRaw.brand.slice(0, 120),
              productName: selectedRaw.productName.slice(0, 200),
              variant: typeof selectedRaw.variant === 'string' ? selectedRaw.variant.slice(0, 120) : undefined,
              category: typeof selectedRaw.category === 'string' ? selectedRaw.category.slice(0, 120) : undefined,
              size: typeof selectedRaw.size === 'string' ? selectedRaw.size.slice(0, 80) : undefined,
              reason: typeof selectedRaw.reason === 'string' ? selectedRaw.reason.slice(0, 240) : undefined,
            }
          : undefined;

      const result = await researchProductWithAi({
        productId: typeof body.productId === 'string' ? body.productId.slice(0, 128) : undefined,
        nameEn,
        imageUrl,
        imageStoragePath: typeof body.imageStoragePath === 'string' ? body.imageStoragePath.slice(0, 1000) : undefined,
        galleryImages,
        brand: typeof body.brand === 'string' ? body.brand.slice(0, 120) : undefined,
        category: typeof body.category === 'string' ? body.category.slice(0, 120) : undefined,
        productType: typeof body.productType === 'string' ? body.productType.slice(0, 120) : undefined,
        size: typeof body.size === 'string' ? body.size.slice(0, 80) : undefined,
        countryOfOrigin: typeof body.countryOfOrigin === 'string' ? body.countryOfOrigin.slice(0, 100) : undefined,
        titleEn: typeof body.titleEn === 'string' ? body.titleEn.slice(0, 300) : undefined,
        tagsEn: Array.isArray(body.tagsEn)
          ? body.tagsEn.filter((x): x is string => typeof x === 'string').slice(0, 20)
          : undefined,
        selectedMatchCandidate,
        refineInstructions:
          typeof body.refineInstructions === 'string' ? body.refineInstructions.slice(0, 1000) : undefined,
        existingDraftForRefine:
          body.existingDraftForRefine && typeof body.existingDraftForRefine === 'object'
            ? (body.existingDraftForRefine as Record<string, unknown>)
            : undefined,
        mode:
          body.mode === 'regenerate' || body.mode === 'refine'
            ? body.mode
            : 'research_and_generate',
        fingerprint: typeof body.fingerprint === 'string' ? body.fingerprint.slice(0, 320) : undefined,
      });

      res.json({ ok: true, data: result });
    } catch (err) {
      const classified =
        err instanceof ProductAiError ? err : classifyProductAiError(err, 'synthesis');
      console.error(
        `[AI Research Error] code=${classified.code} stage=${classified.stage} status=${classified.httpStatus}: ${classified.message}`
      );
      res.status(classified.httpStatus).json({
        ok: false,
        errorCode: classified.code,
        stage: classified.stage,
        error: classified.message,
      });
    }
  });

  app.post('/api/ai/generate-product-content', aiRateLimiter, async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    if (!(await ensureAiFeatureEnabled(res))) return;

    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const nameEn = typeof body.nameEn === 'string' ? body.nameEn.trim() : '';
      if (!nameEn) {
        res.status(400).json({ ok: false, error: 'Product Name (English) is required.' });
        return;
      }

      const generated = await generateProductContentWithAi({
        nameEn,
        titleEn: typeof body.titleEn === 'string' ? body.titleEn.slice(0, 300) : undefined,
        tagsEn: Array.isArray(body.tagsEn)
          ? body.tagsEn.filter((x): x is string => typeof x === 'string').slice(0, 20)
          : undefined,
        brand: typeof body.brand === 'string' ? body.brand.slice(0, 120) : undefined,
        category: typeof body.category === 'string' ? body.category.slice(0, 120) : undefined,
        productType: typeof body.productType === 'string' ? body.productType.slice(0, 120) : undefined,
        size: typeof body.size === 'string' ? body.size.slice(0, 80) : undefined,
        countryOfOrigin: typeof body.countryOfOrigin === 'string' ? body.countryOfOrigin.slice(0, 80) : undefined,
        keyIngredients: typeof body.keyIngredients === 'string' ? body.keyIngredients.slice(0, 1500) : undefined,
        targetAudience: typeof body.targetAudience === 'string' ? body.targetAudience.slice(0, 300) : undefined,
        suitableFor: typeof body.suitableFor === 'string' ? body.suitableFor.slice(0, 300) : undefined,
        existingNotes: typeof body.existingNotes === 'string' ? body.existingNotes.slice(0, 1000) : undefined,
        existingDescriptionEn:
          typeof body.existingDescriptionEn === 'string' ? body.existingDescriptionEn.slice(0, 3000) : undefined,
        action:
          body.action === 'rewrite_en' || body.action === 'generate_bn_from_en'
            ? body.action
            : 'generate_full',
      });

      res.json({ ok: true, data: generated });
    } catch (err) {
      const classified =
        err instanceof ProductAiError ? err : classifyProductAiError(err, 'synthesis');
      console.error(
        `[AI Generate Error] code=${classified.code} stage=${classified.stage} status=${classified.httpStatus}: ${classified.message}`
      );
      res.status(classified.httpStatus).json({
        ok: false,
        errorCode: classified.code,
        stage: classified.stage,
        error: classified.message,
      });
    }
  });

  app.post('/api/ai/translate-product', aiRateLimiter, async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    if (!(await ensureAiFeatureEnabled(res))) return;

    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const direction = body.direction === 'bn_to_en' ? 'bn_to_en' : 'en_to_bn';
      const translated = await translateProductFieldsWithAi({
        direction,
        name: typeof body.name === 'string' ? body.name.slice(0, 300) : undefined,
        title: typeof body.title === 'string' ? body.title.slice(0, 300) : undefined,
        tags: Array.isArray(body.tags)
          ? body.tags.filter((x): x is string => typeof x === 'string').slice(0, 20)
          : undefined,
        brand: typeof body.brand === 'string' ? body.brand.slice(0, 120) : undefined,
        category: typeof body.category === 'string' ? body.category.slice(0, 120) : undefined,
        shortDescription:
          typeof body.shortDescription === 'string' ? body.shortDescription.slice(0, 600) : undefined,
        description: typeof body.description === 'string' ? body.description.slice(0, 4000) : undefined,
        aboutProduct: typeof body.aboutProduct === 'string' ? body.aboutProduct.slice(0, 3000) : undefined,
        benefits: Array.isArray(body.benefits)
          ? body.benefits.filter((x): x is string => typeof x === 'string').slice(0, 20)
          : undefined,
        features: Array.isArray(body.features)
          ? body.features.filter((x): x is string => typeof x === 'string').slice(0, 20)
          : undefined,
        ingredients: typeof body.ingredients === 'string' ? body.ingredients.slice(0, 2000) : undefined,
        ingredientBenefits:
          typeof body.ingredientBenefits === 'string' ? body.ingredientBenefits.slice(0, 2500) : undefined,
        howToUse: typeof body.howToUse === 'string' ? body.howToUse.slice(0, 2000) : undefined,
        whenToUse: typeof body.whenToUse === 'string' ? body.whenToUse.slice(0, 300) : undefined,
        recommendedFrequency:
          typeof body.recommendedFrequency === 'string' ? body.recommendedFrequency.slice(0, 300) : undefined,
        importantNotes: typeof body.importantNotes === 'string' ? body.importantNotes.slice(0, 1000) : undefined,
        whyChooseThis: typeof body.whyChooseThis === 'string' ? body.whyChooseThis.slice(0, 2000) : undefined,
        skinType: typeof body.skinType === 'string' ? body.skinType.slice(0, 300) : undefined,
        hairType: typeof body.hairType === 'string' ? body.hairType.slice(0, 300) : undefined,
        purpose: typeof body.purpose === 'string' ? body.purpose.slice(0, 300) : undefined,
        texture: typeof body.texture === 'string' ? body.texture.slice(0, 300) : undefined,
        seoSummary: typeof body.seoSummary === 'string' ? body.seoSummary.slice(0, 500) : undefined,
      });

      res.json({ ok: true, data: translated });
    } catch (err) {
      const classified =
        err instanceof ProductAiError ? err : classifyProductAiError(err, 'translation');
      console.error(
        `[AI Translate Error] code=${classified.code} stage=${classified.stage} status=${classified.httpStatus}: ${classified.message}`
      );
      res.status(classified.httpStatus).json({
        ok: false,
        errorCode: classified.code,
        stage: classified.stage,
        error: classified.message,
      });
    }
  });

  // One-click AI Product Assistant for Product Management (image -> title, descriptions, features, category, SEO)
  app.post('/api/ai/product-assistant', aiRateLimiter, async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    if (!(await ensureAiFeatureEnabled(res))) return;

    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';
      const productNameHint = typeof body.productNameHint === 'string' ? body.productNameHint.trim() : '';
      if (!imageUrl && !productNameHint) {
        res.status(400).json({
          ok: false,
          error: 'Upload a product image or enter a product name hint so the AI Product Assistant can generate details.',
        });
        return;
      }

      const result = await assistProductListingWithAi({
        imageUrl,
        productNameHint,
        brandHint: typeof body.brandHint === 'string' ? body.brandHint.slice(0, 120) : undefined,
        categoryHint: typeof body.categoryHint === 'string' ? body.categoryHint.slice(0, 120) : undefined,
        availableCategories: Array.isArray(body.availableCategories)
          ? body.availableCategories.filter((c): c is string => typeof c === 'string').slice(0, 40)
          : undefined,
      });
      res.json({ ok: true, data: result });
    } catch (err) {
      const classified = err instanceof ProductAiError ? err : classifyProductAiError(err, 'synthesis');
      res.status(classified.httpStatus).json({
        ok: false,
        errorCode: classified.code,
        stage: classified.stage,
        error: classified.message,
      });
    }
  });

  // =========================================================================
  // PERSISTENT EXTERNAL HOSTING MEDIA STORAGE (ORLIVA_DATA_DIR/public/*)
  // Makes Firebase Cloud Storage optional — zero mandatory Blaze Storage upgrade
  // =========================================================================
  const mediaUploadLimiter = createRateLimiter(30, 60_000);

  // 1. Authenticated staff JSON/dataUrl image upload (products, categories, branding, favicon, hero, campaigns)
  app.post('/api/media/upload', mediaUploadLimiter, async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;

    const folder = normalizePublicMediaFolder(typeof req.body?.folder === 'string' ? req.body.folder : 'products');
    const prefix = typeof req.body?.prefix === 'string' ? req.body.prefix : folder;
    const parsed = parseDataUrlPayload(String(req.body?.dataUrl || ''));
    if (!parsed.ok) {
      res.status(400).json({ ok: false, code: 'INVALID_DATA_URL', error: parsed.error });
      return;
    }

    const saved = savePublicMediaFile({
      folder,
      buffer: parsed.buffer,
      declaredMime: parsed.mimeType,
      prefix,
    });
    if (!saved.ok) {
      res.status(saved.status).json({ ok: false, code: saved.code, error: saved.error });
      return;
    }

    if (isMysqlActive()) {
      await recordMediaAssetMysql({
        scope: 'public',
        folder: saved.folder,
        filename: saved.filename,
        publicUrl: saved.url,
        relativePath: `public/${saved.folder}/${saved.filename}`,
        mimeType: saved.mimeType,
        byteSize: saved.sizeBytes,
        uploadedBy: authCheck.email,
      });
    }

    res.json({
      ok: true,
      provider: 'external_disk',
      url: saved.url,
      folder: saved.folder,
      filename: saved.filename,
      mimeType: saved.mimeType,
      sizeBytes: saved.sizeBytes,
      storagePath: saved.storagePath,
    });
  });

  // 2. Authenticated staff raw binary upload (supports MP4/WebM/QuickTime videos up to 50MB and images up to 5MB)
  app.post('/api/media/upload-binary', mediaUploadLimiter, async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;

    const folder = normalizePublicMediaFolder(
      typeof req.query?.folder === 'string' ? req.query.folder : 'videos'
    );
    const prefix = typeof req.query?.prefix === 'string' ? req.query.prefix : folder;
    const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

    const saved = savePublicMediaFile({
      folder,
      buffer,
      declaredMime: contentType,
      prefix,
    });
    if (!saved.ok) {
      res.status(saved.status).json({ ok: false, code: saved.code, error: saved.error });
      return;
    }

    if (isMysqlActive()) {
      await recordMediaAssetMysql({
        scope: 'public',
        folder: saved.folder,
        filename: saved.filename,
        publicUrl: saved.url,
        relativePath: `public/${saved.folder}/${saved.filename}`,
        mimeType: saved.mimeType,
        byteSize: saved.sizeBytes,
        uploadedBy: authCheck.email,
      });
    }

    res.json({
      ok: true,
      provider: 'external_disk',
      url: saved.url,
      folder: saved.folder,
      filename: saved.filename,
      mimeType: saved.mimeType,
      sizeBytes: saved.sizeBytes,
      storagePath: saved.storagePath,
    });
  });

  // 3. Public storefront media serving (strict folder + filename allowlist, immutable cache, range support for video)
  app.get('/api/media/public/:folder/:filename', (req: Request, res: Response) => {
    const folder = String(req.params.folder || '');
    const filename = String(req.params.filename || '');
    const resolved = resolvePublicMediaFileForRead({ folder, filename });
    if (!resolved.ok) {
      res.status(resolved.status).json({ ok: false, error: resolved.error });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Accept-Ranges', 'bytes');
    if (resolved.ext === 'svg') {
      res.setHeader('Content-Security-Policy', 'sandbox');
    }
    res.sendFile(resolved.filePath);
  });

  // Legacy media upload/read compatibility (/api/uploads/media/*)
  const MEDIA_UPLOADS_DIR = path.resolve(SERVER_DATA_DIR, 'media');
  app.post('/api/uploads/media', mediaUploadLimiter, async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    const parsed = parseDataUrlPayload(String(req.body?.dataUrl || ''));
    if (!parsed.ok) {
      res.status(400).json({ ok: false, error: parsed.error });
      return;
    }
    const saved = savePublicMediaFile({
      folder: normalizePublicMediaFolder(typeof req.body?.folder === 'string' ? req.body.folder : 'products'),
      buffer: parsed.buffer,
      declaredMime: parsed.mimeType,
      prefix: 'media',
    });
    if (!saved.ok) {
      res.status(saved.status).json({ ok: false, error: saved.error });
      return;
    }
    res.json({ ok: true, url: saved.url });
  });

  app.get('/api/uploads/media/:filename', (req: Request, res: Response) => {
    const rawName = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|ico)$/.test(rawName)) {
      res.status(400).json({ ok: false, error: 'Invalid media filename.' });
      return;
    }
    const resolvedPath = path.resolve(MEDIA_UPLOADS_DIR, rawName);
    if (!resolvedPath.startsWith(MEDIA_UPLOADS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ ok: false, error: 'Media file not found.' });
      return;
    }
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolvedPath);
  });

  // =========================================================================
  // CATEGORY MANAGEMENT API
  // =========================================================================
  app.get('/api/categories', (_req: Request, res: Response) => {
    res.json({ ok: true, categories: listCategoriesFromServer(PRODUCT_CATEGORIES) });
  });

  app.post('/api/categories', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    const body = (req.body || {}) as Partial<CategoryRecord>;
    const cleanName = String(body.name || '').trim().slice(0, 80);
    if (cleanName.length < 2) {
      res.status(400).json({ ok: false, error: 'Category name is required (min 2 chars).' });
      return;
    }
    const now = new Date().toISOString();
    const record: CategoryRecord = {
      id: body.id ? String(body.id).slice(0, 128) : `cat-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      name: cleanName,
      slug:
        String(body.slug || '')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-') ||
        cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      imageUrl: String(body.imageUrl || '').slice(0, 1000000),
      description: String(body.description || '').slice(0, 500),
      subcategories: Array.isArray(body.subcategories)
        ? body.subcategories.map((s) => String(s).trim()).filter(Boolean).slice(0, 40)
        : [],
      active: body.active !== undefined ? Boolean(body.active) : true,
      showOnHomepage: body.showOnHomepage !== undefined ? Boolean(body.showOnHomepage) : true,
      displayOrder: Number.isFinite(Number(body.displayOrder)) ? Number(body.displayOrder) : 1,
      createdAt: body.createdAt || now,
      updatedAt: now,
    };
    const updated = saveCategoryToServer(record, PRODUCT_CATEGORIES);
    res.json({ ok: true, category: record, categories: updated });
  });

  app.delete('/api/categories/:id', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    const categories = deleteCategoryFromServer(String(req.params.id || ''), PRODUCT_CATEGORIES);
    res.json({ ok: true, categories });
  });

  // =========================================================================
  // STANDALONE LANDING PAGE BUILDER API (Draft vs Published Isolation)
  // =========================================================================
  app.get('/api/landing-page', async (req: Request, res: Response) => {
    const scope = String(req.query.scope || 'public');
    const cfg = getLandingPageConfigFromServer();
    if (scope === 'admin') {
      const authCheck = await requireVerifiedStaff(req, res);
      if (!authCheck) return;
      res.json({ ok: true, config: cfg });
      return;
    }
    res.json({
      ok: true,
      config: {
        id: cfg.id,
        status: cfg.status,
        published: cfg.status === 'published' ? cfg.published || null : null,
        publishedAt: cfg.publishedAt,
      },
    });
  });

  app.post('/api/landing-page/draft', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res, ['super_admin']);
    if (!authCheck) return;
    const draft = req.body?.draft as LandingPageData | undefined;
    if (!draft || typeof draft !== 'object') {
      res.status(400).json({ ok: false, error: 'Landing page draft payload is required.' });
      return;
    }
    const updated = saveLandingPageDraftOnServer(draft, authCheck.email);
    res.json({ ok: true, config: updated });
  });

  app.post('/api/landing-page/publish', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res, ['super_admin']);
    if (!authCheck) return;
    const updated = publishLandingPageOnServer(req.body?.draft as LandingPageData | undefined, authCheck.email);
    res.json({ ok: true, config: updated });
  });

  app.post('/api/landing-page/unpublish', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res, ['super_admin']);
    if (!authCheck) return;
    const updated = unpublishLandingPageOnServer(authCheck.email);
    res.json({ ok: true, config: updated });
  });

  // =========================================================================
  // STOREFRONT & WEBSITE SETTINGS RESILIENT SYNC API
  // =========================================================================
  app.get('/api/store-settings', async (_req: Request, res: Response) => {
    if (isMysqlActive()) {
      try {
        const ws = await getPublicWebsiteSettingsMysql();
        if (ws.storeSettings) {
          res.json({
            ok: true,
            settings: ws.storeSettings,
            advertisingSettings: ws.advertisingSettings,
            homepagePromoSlots: ws.homepagePromoSlots,
            aiFeaturesEnabled: ws.aiFeaturesEnabled,
          });
          return;
        }
      } catch (err) {
        console.warn('MySQL store-settings read fallback warning:', err);
      }
    }
    const settings = loadPersistedStoreSettings();
    res.json({ ok: true, settings: settings || null });
  });

  app.post('/api/admin/store-settings', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can update storefront branding and website settings.'
    );
    if (!authCheck) return;

    const rawSettings = (req.body?.settings || req.body) as Record<string, unknown> | undefined;
    if (!rawSettings || typeof rawSettings !== 'object') {
      res.status(400).json({ ok: false, error: 'Valid settings object is required.' });
      return;
    }

    const prohibitedSecrets = [
      'telegramBotToken',
      'geminiApiKey',
      'serviceAccount',
      'serviceAccountKey',
      'bkashAppSecret',
      'nagadPrivateKey',
      'sslStorePassword',
      'privateKey',
    ];
    for (const secret of prohibitedSecrets) {
      if (secret in rawSettings) {
        res.status(400).json({ ok: false, error: `Store settings must not contain secret field: ${secret}` });
        return;
      }
    }

    // Persist to server disk and MySQL (when active) so settings survive reloads, deployments, and restarts
    persistStoreSettings(rawSettings);

    let committedSettings: Record<string, unknown> | StoreSettings = loadPersistedStoreSettings() || rawSettings;
    if (isMysqlActive()) {
      const saved = await saveWebsiteSettingsMysql({
        patch: rawSettings as Partial<StoreSettings>,
        updatedBy: authCheck.email,
      });
      committedSettings = saved.storeSettings;
    }

    if (typeof rawSettings.codAdvanceNumber === 'string' && rawSettings.codAdvanceNumber.trim()) {
      manualPaymentStore.updateCodAdvanceNumber(rawSettings.codAdvanceNumber.trim());
      firestoreSettingsCache = null;
    }

    res.json({
      ok: true,
      message: 'Storefront website settings saved and synchronized.',
      settings: committedSettings,
    });
  });

  // =========================================================================
  // NEWSLETTER SUBSCRIBERS API
  // =========================================================================
  app.get('/api/newsletter', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    res.json({ ok: true, subscribers: listNewsletterSubscribersFromServer() });
  });

  const newsletterLimiter = createRateLimiter(10, 60_000);
  app.post('/api/newsletter', newsletterLimiter, (req: Request, res: Response) => {
    const out = addNewsletterSubscriberToServer({
      email: String(req.body?.email || ''),
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
      source: typeof req.body?.source === 'string' ? req.body.source : 'storefront_footer',
    });
    if (!out.ok) {
      res.status(400).json(out);
      return;
    }
    res.json(out);
  });

  app.delete('/api/newsletter/:id', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res, ['super_admin']);
    if (!authCheck) return;
    const subscribers = deleteNewsletterSubscriberFromServer(String(req.params.id || ''));
    res.json({ ok: true, subscribers });
  });

  // =========================================================================
  // NOTIFICATION PREFERENCES, DASHBOARD FEED & MULTI-EVENT DISPATCH
  // =========================================================================
  app.get('/api/notifications/preferences', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    res.json({ ok: true, preferences: getNotificationPreferencesFromServer() });
  });

  app.post('/api/notifications/preferences', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res, ['super_admin']);
    if (!authCheck) return;
    const preferences = updateNotificationPreferencesOnServer(req.body || {});
    res.json({ ok: true, preferences });
  });

  app.get('/api/notifications/feed', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    res.json({ ok: true, feed: listAdminNotificationFeedFromServer() });
  });

  app.post('/api/notifications/mark-read', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : undefined;
    res.json({ ok: true, feed: markAdminNotificationsReadOnServer(ids) });
  });

  app.post('/api/notifications/event', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;

    const eventType = String(req.body?.eventType || '') as NotificationEventKey;
    const validEvents: NotificationEventKey[] = [
      'new_order',
      'new_customer',
      'payment_received',
      'payment_verification',
      'low_stock',
      'cancelled_order',
      'delivered_order',
    ];
    if (!validEvents.includes(eventType)) {
      res.status(400).json({ ok: false, error: 'Unsupported notification event type.' });
      return;
    }

    const prefs = getNotificationPreferencesFromServer();
    const title = String(req.body?.title || 'ORLIVA Alert').slice(0, 140);
    const message = String(req.body?.message || '').slice(0, 400);
    const item = appendAdminNotificationItemOnServer({
      eventType,
      title,
      message,
      targetModule: String(req.body?.targetModule || 'notifications'),
      targetSubmenu: typeof req.body?.targetSubmenu === 'string' ? req.body.targetSubmenu : undefined,
      entityId: typeof req.body?.entityId === 'string' ? req.body.entityId : undefined,
    });

    if (prefs.events[eventType] && prefs.telegramEnabled && req.body?.sendTelegram !== false) {
      void sendTelegramEventNotification({
        eventType,
        orderNumber: String(req.body?.reference || eventType.toUpperCase()),
        customerName: String(req.body?.actorName || authCheck.email || 'ORLIVA Store'),
        headline: title,
        bodyHtml: escapeTelegramHtml(message),
      });
    }

    res.json({ ok: true, item, notification: item });
  });

  // =========================================================================
  // ADMIN LOGIN HISTORY API
  // =========================================================================
  app.get('/api/admin/login-history', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;
    res.json({ ok: true, history: listLoginHistoryFromServer() });
  });

  app.post('/api/admin/login-history', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(req, res);
    if (!authCheck) return;

    const allowedStatuses = new Set(['success', 'denied', '2fa_failed', 'revoked']);
    const rawStatus = String(req.body?.status || 'success');
    const status = (allowedStatuses.has(rawStatus) ? rawStatus : 'success') as
      | 'success'
      | 'denied'
      | '2fa_failed'
      | 'revoked';
    const entry = appendLoginHistoryOnServer({
      uid: authCheck.uid,
      email: authCheck.email,
      displayName: authCheck.displayName || 'Admin',
      role: authCheck.role,
      status,
      userAgent: String(req.headers['user-agent'] || '').slice(0, 240),
      provider: typeof req.body?.provider === 'string' ? req.body.provider.slice(0, 48) : undefined,
      twoFactorUsed: typeof req.body?.twoFactorUsed === 'boolean' ? req.body.twoFactorUsed : undefined,
      ipAddress: extractClientIp(req),
      eventType: typeof req.body?.eventType === 'string' ? req.body.eventType.slice(0, 64) : undefined,
    });
    res.json({ ok: true, entry });
  });

  // =========================================================================
  // ADMIN ACCOUNT SECURITY, 2FA (TOTP), ACTIVE SESSIONS & MIGRATION API
  // =========================================================================
  const securityRateLimiter = createRateLimiter(45, 60 * 1000);
  const twoFactorVerifyLimiter = createRateLimiter(12, 5 * 60 * 1000);

  app.get('/api/admin/security/status', securityRateLimiter, async (req: Request, res: Response) => {
    const auth = await verifyFirebaseStaffRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error });
      return;
    }

    const currentSessionId = String(
      auth.sessionId || req.headers['x-orliva-session-id'] || req.query.sessionId || ''
    ).trim();
    const fbCfg = loadFirebaseConfig();
    const twoFactor = isMysqlActive()
      ? await getMysqlTwoFactorStatus(auth.uid)
      : getAdminTwoFactorStatus(auth.uid);
    const sessions = isMysqlActive()
      ? await listSessionsForUserMysql(auth.uid, currentSessionId || undefined)
      : listAdminSessionsForUid(auth.uid, currentSessionId || undefined);
    const notificationPrefs = getAdminSecurityNotificationPrefs(auth.uid);
    const migration = buildHostingMigrationReadiness({
      firebaseProjectId: fbCfg.projectId,
      firestoreDatabaseId: fbCfg.firestoreDatabaseId,
      authDomain: fbCfg.authDomain,
      currentHost: resolveAppOrigin(req),
      uidRoleVerified: auth.uidRoleVerified,
      uidRoleSource: auth.uidRoleSource,
      activeRole: auth.role,
    });

    res.json({
      ok: true,
      twoFactor,
      sessions,
      notificationPrefs,
      migration,
      loginHistory: listLoginHistoryFromServer(),
    });
  });

  app.post('/api/admin/security/session/register', securityRateLimiter, async (req: Request, res: Response) => {
    const auth = await verifyFirebaseStaffRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error });
      return;
    }

    if (isMysqlActive() && auth.sessionId) {
      const twoFactor = await getMysqlTwoFactorStatus(auth.uid);
      const sessions = await listSessionsForUserMysql(auth.uid, auth.sessionId);
      const current = sessions.find((s) => s.isCurrent) || sessions[0];
      res.json({
        ok: true,
        session: current || {
          sessionId: auth.sessionId,
          uid: auth.uid,
          email: auth.email,
          role: auth.role,
          provider: 'mysql_session',
          twoFactorVerified: true,
        },
        isNewSession: false,
        twoFactorRequired: twoFactor.enabled && !(current?.twoFactorVerified ?? true),
        twoFactor,
      });
      return;
    }

    const existingSessionId = String(req.body?.sessionId || req.headers['x-orliva-session-id'] || '').trim();
    const provider =
      typeof req.body?.provider === 'string' && req.body.provider.trim()
        ? req.body.provider.trim().slice(0, 48)
        : auth.providers[0] || 'firebase';
    const userAgent = String(req.headers['user-agent'] || '');
    const ipAddress = extractClientIp(req);
    const hostOrigin = resolveAppOrigin(req);

    const registered = registerAdminSession({
      uid: auth.uid,
      email: auth.email,
      role: auth.role,
      provider,
      userAgent,
      ipAddress,
      hostOrigin,
      existingSessionId: existingSessionId || undefined,
    });

    if (registered.isNewSession) {
      appendLoginHistoryOnServer({
        uid: auth.uid,
        email: auth.email,
        displayName: auth.displayName,
        role: auth.role,
        status: 'success',
        userAgent: userAgent.slice(0, 240),
        provider,
        twoFactorUsed: !registered.twoFactorRequired && getAdminTwoFactorStatus(auth.uid).enabled,
        ipAddress,
        eventType: 'admin_login',
      });

      void dispatchAdminSecurityAlert({
        uid: auth.uid,
        email: auth.email,
        eventKey: 'newLogin',
        title: 'New Admin Sign-In Detected',
        summary: `Signed in via ${provider}${registered.twoFactorRequired ? ' (awaiting 2FA verification)' : ''}.`,
        deviceLabel: registered.session.deviceLabel,
        ipAddress,
      });
    }

    res.json({
      ok: true,
      session: registered.session,
      isNewSession: registered.isNewSession,
      twoFactorRequired: registered.twoFactorRequired,
      twoFactor: getAdminTwoFactorStatus(auth.uid),
    });
  });

  app.post('/api/admin/security/session/heartbeat', securityRateLimiter, async (req: Request, res: Response) => {
    const auth = await verifyFirebaseStaffRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error });
      return;
    }

    if (isMysqlActive() && auth.sessionId) {
      res.json({ ok: true, active: true, sessionId: auth.sessionId });
      return;
    }

    const sessionId = String(req.body?.sessionId || req.headers['x-orliva-session-id'] || '').trim();
    if (!sessionId) {
      res.status(400).json({ ok: false, error: 'Session ID is required.' });
      return;
    }

    const state = heartbeatAdminSession(auth.uid, sessionId);
    res.json({ ok: true, ...state });
  });

  app.post('/api/admin/security/session/revoke', securityRateLimiter, async (req: Request, res: Response) => {
    const auth = await verifyFirebaseStaffRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error });
      return;
    }

    const currentSessionId = String(
      auth.sessionId || req.headers['x-orliva-session-id'] || req.body?.currentSessionId || ''
    ).trim();
    const targetSessionId = String(req.body?.sessionId || '').trim();
    const revokeOthers = Boolean(req.body?.revokeOthers);
    const revokeAll = Boolean(req.body?.revokeAll);
    const reason = String(req.body?.reason || 'Signed out from Account & Security Settings').slice(0, 160);
    const ipAddress = extractClientIp(req);
    const parsedUa = parseUserAgentSummary(String(req.headers['user-agent'] || ''));

    let revokedCount = 0;
    if (isMysqlActive()) {
      revokedCount = await revokeSessionMysql({
        userId: auth.uid,
        sessionId: targetSessionId || undefined,
        revokeAll,
        revokeAllOthers: revokeOthers,
        currentSessionId: currentSessionId || undefined,
        reason,
      });
    } else if (revokeAll) {
      revokedCount = revokeOtherAdminSessions(auth.uid, undefined, reason).revokedCount;
    } else if (revokeOthers) {
      revokedCount = revokeOtherAdminSessions(auth.uid, currentSessionId || undefined, reason).revokedCount;
    } else if (targetSessionId) {
      revokedCount = revokeAdminSession(auth.uid, targetSessionId, reason).revokedCount;
    } else {
      res.status(400).json({ ok: false, error: 'Specify sessionId, revokeOthers, or revokeAll.' });
      return;
    }

    if (revokedCount > 0) {
      appendLoginHistoryOnServer({
        uid: auth.uid,
        email: auth.email,
        displayName: auth.displayName,
        role: auth.role,
        status: 'revoked',
        userAgent: String(req.headers['user-agent'] || '').slice(0, 240),
        ipAddress,
        eventType: revokeAll ? 'revoke_all_sessions' : revokeOthers ? 'revoke_other_sessions' : 'revoke_session',
      });

      void dispatchAdminSecurityAlert({
        uid: auth.uid,
        email: auth.email,
        eventKey: 'sessionsRevoked',
        title: 'Admin Sessions Revoked',
        summary: `Revoked ${revokedCount} active admin session(s). Reason: ${reason}`,
        deviceLabel: parsedUa.deviceLabel,
        ipAddress,
      });
    }

    res.json({
      ok: true,
      revokedCount,
      sessions: isMysqlActive()
        ? await listSessionsForUserMysql(auth.uid, currentSessionId || undefined)
        : listAdminSessionsForUid(auth.uid, currentSessionId || undefined),
    });
  });

  app.post('/api/admin/security/2fa/setup', securityRateLimiter, async (req: Request, res: Response) => {
    const auth = await verifyFirebaseStaffRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error });
      return;
    }

    try {
      const setup = isMysqlActive()
        ? await beginMysqlTwoFactorSetup(auth.uid, auth.email)
        : await beginAdminTwoFactorSetup(auth.uid, auth.email);
      res.json({ ok: true, ...setup });
    } catch (err) {
      console.error('2FA setup failed:', err);
      res.status(500).json({ ok: false, error: 'Could not initialize Authenticator setup.' });
    }
  });

  app.post('/api/admin/security/2fa/enable', twoFactorVerifyLimiter, async (req: Request, res: Response) => {
    const auth = await verifyFirebaseStaffRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error });
      return;
    }

    const code = String(req.body?.code || '').trim();
    const sessionId = String(
      auth.sessionId || req.body?.sessionId || req.headers['x-orliva-session-id'] || ''
    ).trim();
    const result = isMysqlActive()
      ? await enableMysqlTwoFactor(auth.uid, sessionId, code)
      : enableAdminTwoFactor(auth.uid, auth.email, code);
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }

    if (!isMysqlActive() && sessionId) {
      markSessionTwoFactorVerified(auth.uid, sessionId);
    }

    const parsedUa = parseUserAgentSummary(String(req.headers['user-agent'] || ''));
    void dispatchAdminSecurityAlert({
      uid: auth.uid,
      email: auth.email,
      eventKey: 'twoFactorChanged',
      title: 'Two-Factor Authentication Enabled',
      summary: 'Authenticator App (TOTP) 2FA and 10 single-use recovery codes were activated.',
      deviceLabel: parsedUa.deviceLabel,
      ipAddress: extractClientIp(req),
    });

    res.json(result);
  });

  app.post('/api/admin/security/2fa/verify', twoFactorVerifyLimiter, async (req: Request, res: Response) => {
    const auth = await verifyFirebaseStaffRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error });
      return;
    }

    const code = String(req.body?.code || '').trim();
    const sessionId = String(
      auth.sessionId || req.body?.sessionId || req.headers['x-orliva-session-id'] || ''
    ).trim();
    const ipAddress = extractClientIp(req);
    const parsedUa = parseUserAgentSummary(String(req.headers['user-agent'] || ''));

    const result = isMysqlActive()
      ? await verifyMysqlTwoFactorChallenge(auth.uid, sessionId, code)
      : verifyAdminTwoFactorChallenge(auth.uid, code);
    if (!result.ok) {
      appendLoginHistoryOnServer({
        uid: auth.uid,
        email: auth.email,
        displayName: auth.displayName,
        role: auth.role,
        status: '2fa_failed',
        userAgent: String(req.headers['user-agent'] || '').slice(0, 240),
        twoFactorUsed: true,
        ipAddress,
        eventType: '2fa_verification_failed',
      });

      void dispatchAdminSecurityAlert({
        uid: auth.uid,
        email: auth.email,
        eventKey: 'failedLogin',
        title: 'Failed 2FA Verification Attempt',
        summary: result.error || 'An invalid Authenticator or recovery code was entered.',
        deviceLabel: parsedUa.deviceLabel,
        ipAddress,
      });

      const lockedSeconds = 'lockedSeconds' in result ? result.lockedSeconds : undefined;
      res.status(lockedSeconds ? 429 : 400).json(result);
      return;
    }

    if (!isMysqlActive() && sessionId) {
      markSessionTwoFactorVerified(auth.uid, sessionId);
    }

    appendLoginHistoryOnServer({
      uid: auth.uid,
      email: auth.email,
      displayName: auth.displayName,
      role: auth.role,
      status: 'success',
      userAgent: String(req.headers['user-agent'] || '').slice(0, 240),
      twoFactorUsed: true,
      ipAddress,
      eventType: result.usedRecoveryCode ? '2fa_recovery_code_used' : '2fa_verified',
    });

    res.json({
      ...result,
      twoFactor: isMysqlActive()
        ? await getMysqlTwoFactorStatus(auth.uid)
        : getAdminTwoFactorStatus(auth.uid),
    });
  });

  app.post('/api/admin/security/2fa/disable', twoFactorVerifyLimiter, async (req: Request, res: Response) => {
    const auth = await verifyFirebaseStaffRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error });
      return;
    }

    const code = String(req.body?.code || '').trim();
    const result = isMysqlActive()
      ? await disableMysqlTwoFactor(auth.uid, code)
      : disableAdminTwoFactor(auth.uid, code);
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }

    const parsedUa = parseUserAgentSummary(String(req.headers['user-agent'] || ''));
    void dispatchAdminSecurityAlert({
      uid: auth.uid,
      email: auth.email,
      eventKey: 'twoFactorChanged',
      title: 'Two-Factor Authentication Disabled',
      summary: 'Authenticator App (TOTP) 2FA was turned off for this admin account.',
      deviceLabel: parsedUa.deviceLabel,
      ipAddress: extractClientIp(req),
    });

    res.json(result);
  });

  app.post(
    '/api/admin/security/2fa/recovery-codes/regenerate',
    twoFactorVerifyLimiter,
    async (req: Request, res: Response) => {
      const auth = await verifyFirebaseStaffRequest(req);
      if (!auth.ok) {
        res.status(auth.status).json({ ok: false, error: auth.error });
        return;
      }

      const code = String(req.body?.code || '').trim();
      const result = isMysqlActive()
        ? await regenerateMysqlRecoveryCodes(auth.uid, code)
        : regenerateAdminRecoveryCodes(auth.uid, code);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }

      const parsedUa = parseUserAgentSummary(String(req.headers['user-agent'] || ''));
      void dispatchAdminSecurityAlert({
        uid: auth.uid,
        email: auth.email,
        eventKey: 'twoFactorChanged',
        title: '2FA Recovery Codes Regenerated',
        summary: 'All previous 2FA backup recovery codes were invalidated and 10 new codes were issued.',
        deviceLabel: parsedUa.deviceLabel,
        ipAddress: extractClientIp(req),
      });

      res.json({
        ...result,
        twoFactor: isMysqlActive()
          ? await getMysqlTwoFactorStatus(auth.uid)
          : getAdminTwoFactorStatus(auth.uid),
      });
    }
  );

  app.post('/api/admin/security/notifications/preferences', securityRateLimiter, async (req: Request, res: Response) => {
    const auth = await verifyFirebaseStaffRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const updated = updateAdminSecurityNotificationPrefs(auth.uid, {
      emailChanged: typeof body.emailChanged === 'boolean' ? body.emailChanged : undefined,
      passwordChanged: typeof body.passwordChanged === 'boolean' ? body.passwordChanged : undefined,
      twoFactorChanged: typeof body.twoFactorChanged === 'boolean' ? body.twoFactorChanged : undefined,
      newLogin: typeof body.newLogin === 'boolean' ? body.newLogin : undefined,
      failedLogin: typeof body.failedLogin === 'boolean' ? body.failedLogin : undefined,
      sessionsRevoked: typeof body.sessionsRevoked === 'boolean' ? body.sessionsRevoked : undefined,
      providerChanged: typeof body.providerChanged === 'boolean' ? body.providerChanged : undefined,
      deliverViaTelegram: typeof body.deliverViaTelegram === 'boolean' ? body.deliverViaTelegram : undefined,
    });

    res.json({ ok: true, notificationPrefs: updated });
  });

  app.post('/api/admin/security/events/notify', securityRateLimiter, async (req: Request, res: Response) => {
    const auth = await verifyFirebaseStaffRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error });
      return;
    }

    const allowedKeys = new Set<SecurityAlertEventKey>([
      'emailChanged',
      'passwordChanged',
      'twoFactorChanged',
      'newLogin',
      'failedLogin',
      'sessionsRevoked',
      'providerChanged',
    ]);
    const rawKey = String(req.body?.eventKey || '');
    if (!allowedKeys.has(rawKey as SecurityAlertEventKey)) {
      res.status(400).json({ ok: false, error: 'Unsupported security event key.' });
      return;
    }

    const title = String(req.body?.title || 'Admin Security Update').slice(0, 120);
    const summary = String(req.body?.summary || 'An account security setting was updated.').slice(0, 360);
    const forceDeliver = Boolean(req.body?.forceDeliver);
    const revokeOthers = Boolean(req.body?.revokeOtherSessions);
    const currentSessionId = String(req.headers['x-orliva-session-id'] || req.body?.currentSessionId || '').trim();
    const ipAddress = extractClientIp(req);
    const parsedUa = parseUserAgentSummary(String(req.headers['user-agent'] || ''));

    let revokedOtherCount = 0;
    if (revokeOthers) {
      revokedOtherCount = revokeOtherAdminSessions(
        auth.uid,
        currentSessionId || undefined,
        `Automatically signed out after ${title}`
      ).revokedCount;
    }

    const delivery = await dispatchAdminSecurityAlert({
      uid: auth.uid,
      email: auth.email,
      eventKey: rawKey as SecurityAlertEventKey,
      title,
      summary:
        revokedOtherCount > 0
          ? `${summary} (${revokedOtherCount} other active session(s) signed out.)`
          : summary,
      deviceLabel: parsedUa.deviceLabel,
      ipAddress,
      forceDeliver,
    });

    res.json({
      ok: true,
      deliveredTelegram: delivery.deliveredTelegram,
      revokedOtherCount,
    });
  });

  // Super-Admin-only secret-free deployment source ZIP download
  app.get('/api/admin/export-deploy-zip', async (req: Request, res: Response) => {
    const authCheck = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can download the clean deployment source archive.'
    );
    if (!authCheck) return;

    try {
      const { buffer, files } = buildProductionDeployZipBuffer();
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="ORLIVA_PutulHost_MySQL_Production.zip"');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Included-Files', String(files.length));
      res.send(buffer);
    } catch (err) {
      console.error('Deployment ZIP export error:', err);
      res.status(500).json({ ok: false, error: 'Failed to generate clean deployment archive.' });
    }
  });

  // Serve Vite dev middleware in development or static dist in production
  if (process.env.NODE_ENV !== 'production') {
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
let lastInsertedStyle;
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    if (style.parentNode) style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
    decline: noop,
  };
}
export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const search = url.slice(pathname.length).replace(/#.*$/, '');
  const hash = url.slice(pathname.length + search.length);
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + hash;
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const assetsPath = path.join(distPath, 'assets');
    app.use('/api/*', (_req: Request, res: Response) => {
      res.status(404).json({ ok: false, error: 'API endpoint not found.' });
    });
    app.get('/sitemap.xml', (req: Request, res: Response, next: NextFunction) => {
      const sitemapFile = path.join(distPath, 'sitemap.xml');
      if (!fs.existsSync(sitemapFile)) {
        next();
        return;
      }
      const origin = resolveAppOrigin(req);
      const xml = fs.readFileSync(sitemapFile, 'utf8').replace(/<loc>(\/[^<]*)<\/loc>/g, `<loc>${origin}$1</loc>`);
      res.type('application/xml').send(xml);
    });
    if (fs.existsSync(assetsPath)) {
      app.use('/assets', express.static(assetsPath, { maxAge: '1y', immutable: true, fallthrough: false }));
    }
    app.use(express.static(distPath, { index: false, maxAge: '1h' }));
    app.get('*', (req: Request, res: Response) => {
      const reqPath = req.path || '';
      if (
        reqPath.startsWith('/assets/') ||
        /\.(js|mjs|css|map|png|jpe?g|webp|svg|ico|woff2?|ttf|json)$/i.test(reqPath)
      ) {
        res.status(404).end('Not Found');
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const rawPort = (process.env.PORT || '3000').trim();
  const bindHost = (process.env.HOST || '0.0.0.0').trim();
  const isNumericPort = /^\d+$/.test(rawPort);
  const listenCallback = () => {
    console.log(
      `ORLIVA platform listening on ${isNumericPort ? `http://${bindHost}:${rawPort}` : rawPort}`
    );
  };
  if (isNumericPort) {
    app.listen(Number(rawPort), bindHost, listenCallback);
  } else {
    // Support Phusion Passenger / cPanel UNIX socket or named pipe bindings
    app.listen(rawPort, listenCallback);
  }
}

startServer();
