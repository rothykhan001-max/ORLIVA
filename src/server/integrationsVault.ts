import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getOrlivaDataDir } from './dataDir.ts';

const DEFAULT_UPLOADS_DIR = getOrlivaDataDir();

export type MerchantGatewayKey = 'sslcommerz' | 'bkash' | 'nagad';
export type ManagedCourierKey = 'steadfast' | 'pathao';
export type IntegrationMode = 'sandbox' | 'production';
export type ConnectionStatus = 'not_connected' | 'connected' | 'error';

export interface SslCommerzVaultEntry {
  enabled: boolean;
  mode: IntegrationMode;
  verified: boolean;
  connectionStatus: ConnectionStatus;
  lastTestedAt?: string;
  lastTestMessage?: string;
  updatedAt?: string;
  updatedBy?: string;
  storeId: string;
  storePassword: string;
}

export interface BkashMerchantVaultEntry {
  enabled: boolean;
  mode: IntegrationMode;
  verified: boolean;
  connectionStatus: ConnectionStatus;
  lastTestedAt?: string;
  lastTestMessage?: string;
  updatedAt?: string;
  updatedBy?: string;
  appKey: string;
  appSecret: string;
  username: string;
  password: string;
}

export interface NagadMerchantVaultEntry {
  enabled: boolean;
  mode: IntegrationMode;
  verified: boolean;
  connectionStatus: ConnectionStatus;
  lastTestedAt?: string;
  lastTestMessage?: string;
  updatedAt?: string;
  updatedBy?: string;
  merchantId: string;
  merchantPrivateKey: string;
  pgPublicKey: string;
}

export interface SteadfastCourierVaultEntry {
  enabled: boolean;
  mode: IntegrationMode;
  verified: boolean;
  connectionStatus: ConnectionStatus;
  lastTestedAt?: string;
  lastTestMessage?: string;
  updatedAt?: string;
  updatedBy?: string;
  apiKey: string;
  secretKey: string;
}

export interface PathaoCourierVaultEntry {
  enabled: boolean;
  mode: IntegrationMode;
  verified: boolean;
  connectionStatus: ConnectionStatus;
  lastTestedAt?: string;
  lastTestMessage?: string;
  updatedAt?: string;
  updatedBy?: string;
  clientId: string;
  clientSecret: string;
  username: string;
  password: string;
  storeId: string;
  storeName: string;
}

export interface IntegrationsVaultData {
  merchantGateways: {
    sslcommerz: SslCommerzVaultEntry;
    bkash: BkashMerchantVaultEntry;
    nagad: NagadMerchantVaultEntry;
  };
  couriers: {
    steadfast: SteadfastCourierVaultEntry;
    pathao: PathaoCourierVaultEntry;
  };
}

interface EncryptedVaultEnvelope {
  version: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
  updatedBy: string;
}

export interface MaskedMerchantGatewayView {
  id: MerchantGatewayKey;
  name: string;
  enabled: boolean;
  mode: IntegrationMode;
  configured: boolean;
  verified: boolean;
  checkoutAvailable: boolean;
  connectionStatus: ConnectionStatus;
  credentialSource: 'vault' | 'env' | 'none';
  lastTestedAt?: string;
  lastTestMessage?: string;
  updatedAt?: string;
  updatedBy?: string;
  fields: Record<string, { configured: boolean; masked: string }>;
}

export interface PublicMerchantGatewayView {
  id: MerchantGatewayKey;
  name: string;
  enabled: boolean;
  mode: IntegrationMode;
  configured: boolean;
  verified: boolean;
  checkoutAvailable: boolean;
  connectionStatus: ConnectionStatus;
}

export interface MaskedCourierView {
  id: ManagedCourierKey;
  name: string;
  enabled: boolean;
  mode: IntegrationMode;
  configured: boolean;
  verified: boolean;
  liveReady: boolean;
  connectionStatus: ConnectionStatus;
  credentialSource: 'vault' | 'env' | 'none';
  baseUrl: string;
  lastTestedAt?: string;
  lastTestMessage?: string;
  updatedAt?: string;
  updatedBy?: string;
  storeId?: string;
  storeName?: string;
  fields: Record<string, { configured: boolean; masked: string }>;
}

function defaultVaultData(): IntegrationsVaultData {
  return {
    merchantGateways: {
      sslcommerz: {
        enabled: false,
        mode: 'sandbox',
        verified: false,
        connectionStatus: 'not_connected',
        storeId: '',
        storePassword: '',
      },
      bkash: {
        enabled: false,
        mode: 'sandbox',
        verified: false,
        connectionStatus: 'not_connected',
        appKey: '',
        appSecret: '',
        username: '',
        password: '',
      },
      nagad: {
        enabled: false,
        mode: 'sandbox',
        verified: false,
        connectionStatus: 'not_connected',
        merchantId: '',
        merchantPrivateKey: '',
        pgPublicKey: '',
      },
    },
    couriers: {
      steadfast: {
        enabled: false,
        mode: 'production',
        verified: false,
        connectionStatus: 'not_connected',
        apiKey: '',
        secretKey: '',
      },
      pathao: {
        enabled: false,
        mode: 'sandbox',
        verified: false,
        connectionStatus: 'not_connected',
        clientId: '',
        clientSecret: '',
        username: '',
        password: '',
        storeId: '',
        storeName: '',
      },
    },
  };
}

export function maskSecretValue(value: string, visibleEdges = 3): string {
  const clean = (value || '').trim();
  if (!clean) return '';
  if (clean.includes('BEGIN ') && clean.includes('KEY')) {
    return 'PEM Key Saved (••••••)';
  }
  if (clean.length <= visibleEdges * 2) {
    return '••••••';
  }
  return `${clean.slice(0, visibleEdges)}••••${clean.slice(-visibleEdges)}`;
}

function sanitizeCredential(value: unknown, maxLen = 4096): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function getEnvVal(name: string): string {
  return (process.env[name] || '').trim();
}

export function getCourierExternalTrackingUrl(carrier: string, trackingId: string): string | null {
  const cleanTracking = (trackingId || '').trim();
  if (!cleanTracking) return null;
  if (/^[A-Z]{2,4}-SIM-/i.test(cleanTracking)) return null;
  const encoded = encodeURIComponent(cleanTracking);
  switch (carrier.toLowerCase()) {
    case 'steadfast':
      return `https://steadfast.com.bd/t/${encoded}`;
    case 'pathao':
      return `https://merchant.pathao.com/tracking?consignment_id=${encoded}`;
    case 'redx':
      return `https://redx.com.bd/track-global-parcel/?trackingId=${encoded}`;
    case 'paperfly':
      return `https://go.paperfly.com.bd/track/${encoded}`;
    default:
      return null;
  }
}

export function getPathaoBaseUrlForMode(mode: IntegrationMode): string {
  const envUrl = getEnvVal('PATHAO_BASE_URL');
  if (envUrl && mode === 'production') {
    try {
      const parsed = new URL(envUrl);
      if (parsed.protocol === 'https:' && parsed.hostname === 'api-hermes.pathao.com') {
        return envUrl.replace(/\/+$/, '');
      }
    } catch {
      // ignore invalid env override
    }
  }
  return mode === 'production'
    ? 'https://api-hermes.pathao.com'
    : 'https://courier-api-sandbox.pathao.com';
}

export function getSteadfastBaseUrl(): string {
  const envUrl = getEnvVal('STEADFAST_BASE_URL');
  if (envUrl) {
    try {
      const parsed = new URL(envUrl);
      if (parsed.protocol === 'https:' && parsed.hostname === 'portal.packzy.com') {
        return envUrl.replace(/\/+$/, '');
      }
    } catch {
      // ignore
    }
  }
  return 'https://portal.packzy.com/api/v1';
}

export class IntegrationsVault {
  private readonly dirPath: string;
  private readonly vaultFile: string;
  private readonly masterKeyFile: string;
  private inMemoryFallbackKey: Buffer | null = null;
  private cachedData: IntegrationsVaultData | null = null;

  constructor(storageDir: string = DEFAULT_UPLOADS_DIR) {
    this.dirPath = path.resolve(storageDir);
    this.vaultFile = path.resolve(this.dirPath, 'integrations_vault.enc.json');
    this.masterKeyFile = path.resolve(this.dirPath, '.integrations_master.key');
  }

  private ensureDir(): void {
    if (!fs.existsSync(this.dirPath)) {
      fs.mkdirSync(this.dirPath, { recursive: true });
    }
  }

  private getEncryptionKey(): Buffer {
    const envKey = getEnvVal('INTEGRATIONS_MASTER_KEY') || getEnvVal('SECURITY_ENCRYPTION_KEY');
    if (envKey) {
      return crypto.createHash('sha256').update(envKey, 'utf8').digest();
    }

    try {
      this.ensureDir();
      if (fs.existsSync(this.masterKeyFile)) {
        const hex = fs.readFileSync(this.masterKeyFile, 'utf8').trim();
        if (/^[a-f0-9]{64}$/i.test(hex)) {
          return Buffer.from(hex, 'hex');
        }
      }
      const generated = crypto.randomBytes(32);
      fs.writeFileSync(this.masterKeyFile, generated.toString('hex'), { encoding: 'utf8', mode: 0o600 });
      return generated;
    } catch {
      if (!this.inMemoryFallbackKey) {
        this.inMemoryFallbackKey = crypto.randomBytes(32);
      }
      return this.inMemoryFallbackKey;
    }
  }

  private encrypt(data: IntegrationsVaultData, updatedBy: string): EncryptedVaultEnvelope {
    const key = this.getEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = JSON.stringify(data);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      version: 1,
      alg: 'aes-256-gcm',
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: encrypted.toString('base64'),
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy || 'super_admin',
    };
  }

  private decrypt(envelope: EncryptedVaultEnvelope): IntegrationsVaultData | null {
    try {
      const key = this.getEncryptionKey();
      const iv = Buffer.from(envelope.iv, 'base64');
      const tag = Buffer.from(envelope.tag, 'base64');
      const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      const parsed = JSON.parse(decrypted) as Partial<IntegrationsVaultData>;
      const defaults = defaultVaultData();
      return {
        merchantGateways: {
          sslcommerz: { ...defaults.merchantGateways.sslcommerz, ...(parsed.merchantGateways?.sslcommerz || {}) },
          bkash: { ...defaults.merchantGateways.bkash, ...(parsed.merchantGateways?.bkash || {}) },
          nagad: { ...defaults.merchantGateways.nagad, ...(parsed.merchantGateways?.nagad || {}) },
        },
        couriers: {
          steadfast: { ...defaults.couriers.steadfast, ...(parsed.couriers?.steadfast || {}) },
          pathao: { ...defaults.couriers.pathao, ...(parsed.couriers?.pathao || {}) },
        },
      };
    } catch {
      return null;
    }
  }

  public load(): IntegrationsVaultData {
    if (this.cachedData) {
      return this.cachedData;
    }
    try {
      if (fs.existsSync(this.vaultFile)) {
        const raw = fs.readFileSync(this.vaultFile, 'utf8');
        const envelope = JSON.parse(raw) as EncryptedVaultEnvelope;
        const decrypted = this.decrypt(envelope);
        if (decrypted) {
          this.cachedData = decrypted;
          return decrypted;
        }
      }
    } catch {
      // Fall back to safe defaults (all disabled, not connected)
    }
    this.cachedData = defaultVaultData();
    return this.cachedData;
  }

  public reloadFromDisk(): IntegrationsVaultData {
    this.cachedData = null;
    return this.load();
  }

  private persist(data: IntegrationsVaultData, updatedBy: string): void {
    this.cachedData = data;
    this.ensureDir();
    const envelope = this.encrypt(data, updatedBy);
    const tmpFile = `${this.vaultFile}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(envelope, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, this.vaultFile);
  }

  // ---- Effective Credential Resolvers (Vault first, process.env fallback) ----

  public getMerchantGatewayCredentials(gatewayId: MerchantGatewayKey): {
    mode: IntegrationMode;
    enabled: boolean;
    verified: boolean;
    source: 'vault' | 'env' | 'none';
    credentials: Record<string, string>;
    configured: boolean;
  } {
    const data = this.load();

    if (gatewayId === 'sslcommerz') {
      const entry = data.merchantGateways.sslcommerz;
      const storeId = entry.storeId || getEnvVal('SSLCOMMERZ_STORE_ID');
      const storePassword = entry.storePassword || getEnvVal('SSLCOMMERZ_STORE_PASSWD');
      const hasVault = Boolean(entry.storeId || entry.storePassword);
      const hasEnv = Boolean(getEnvVal('SSLCOMMERZ_STORE_ID') || getEnvVal('SSLCOMMERZ_STORE_PASSWD'));
      const configured = Boolean(storeId && storePassword);
      return {
        mode: entry.mode,
        enabled: entry.enabled && configured && entry.verified,
        verified: entry.verified,
        source: hasVault ? 'vault' : hasEnv ? 'env' : 'none',
        credentials: { storeId, storePassword },
        configured,
      };
    }

    if (gatewayId === 'bkash') {
      const entry = data.merchantGateways.bkash;
      const appKey = entry.appKey || getEnvVal('BKASH_APP_KEY');
      const appSecret = entry.appSecret || getEnvVal('BKASH_APP_SECRET');
      const username = entry.username || getEnvVal('BKASH_USERNAME');
      const password = entry.password || getEnvVal('BKASH_PASSWORD');
      const hasVault = Boolean(entry.appKey || entry.appSecret || entry.username || entry.password);
      const hasEnv = Boolean(
        getEnvVal('BKASH_APP_KEY') || getEnvVal('BKASH_APP_SECRET') || getEnvVal('BKASH_USERNAME') || getEnvVal('BKASH_PASSWORD')
      );
      const configured = Boolean(appKey && appSecret && username && password);
      return {
        mode: entry.mode,
        enabled: entry.enabled && configured && entry.verified,
        verified: entry.verified,
        source: hasVault ? 'vault' : hasEnv ? 'env' : 'none',
        credentials: { appKey, appSecret, username, password },
        configured,
      };
    }

    const entry = data.merchantGateways.nagad;
    const merchantId = entry.merchantId || getEnvVal('NAGAD_MERCHANT_ID');
    const merchantPrivateKey = entry.merchantPrivateKey || getEnvVal('NAGAD_MERCHANT_PRIVATE_KEY');
    const pgPublicKey = entry.pgPublicKey || getEnvVal('NAGAD_PG_PUBLIC_KEY');
    const hasVault = Boolean(entry.merchantId || entry.merchantPrivateKey || entry.pgPublicKey);
    const hasEnv = Boolean(
      getEnvVal('NAGAD_MERCHANT_ID') || getEnvVal('NAGAD_MERCHANT_PRIVATE_KEY') || getEnvVal('NAGAD_PG_PUBLIC_KEY')
    );
    const configured = Boolean(merchantId && merchantPrivateKey && pgPublicKey);
    return {
      mode: entry.mode,
      enabled: entry.enabled && configured && entry.verified,
      verified: entry.verified,
      source: hasVault ? 'vault' : hasEnv ? 'env' : 'none',
      credentials: { merchantId, merchantPrivateKey, pgPublicKey },
      configured,
    };
  }

  public getCourierCredentials(carrier: ManagedCourierKey): {
    mode: IntegrationMode;
    enabled: boolean;
    verified: boolean;
    source: 'vault' | 'env' | 'none';
    baseUrl: string;
    credentials: Record<string, string>;
    configured: boolean;
    liveReady: boolean;
  } {
    const data = this.load();

    if (carrier === 'steadfast') {
      const entry = data.couriers.steadfast;
      const apiKey = entry.apiKey || getEnvVal('STEADFAST_API_KEY');
      const secretKey = entry.secretKey || getEnvVal('STEADFAST_SECRET_KEY');
      const hasVault = Boolean(entry.apiKey || entry.secretKey);
      const hasEnv = Boolean(getEnvVal('STEADFAST_API_KEY') || getEnvVal('STEADFAST_SECRET_KEY'));
      const configured = Boolean(apiKey && secretKey);
      // If configured via vault, require enabled; if purely env-configured and vault not touched, allow live when enabled or env-set
      const liveReady = configured && (hasVault ? entry.enabled : entry.enabled || hasEnv);
      return {
        mode: entry.mode,
        enabled: entry.enabled,
        verified: entry.verified,
        source: hasVault ? 'vault' : hasEnv ? 'env' : 'none',
        baseUrl: getSteadfastBaseUrl(),
        credentials: { apiKey, secretKey },
        configured,
        liveReady,
      };
    }

    const entry = data.couriers.pathao;
    const clientId = entry.clientId || getEnvVal('PATHAO_CLIENT_ID');
    const clientSecret = entry.clientSecret || getEnvVal('PATHAO_CLIENT_SECRET');
    const username = entry.username || getEnvVal('PATHAO_USERNAME');
    const password = entry.password || getEnvVal('PATHAO_PASSWORD');
    const storeId = entry.storeId || getEnvVal('PATHAO_STORE_ID');
    const storeName = entry.storeName || '';
    const hasVault = Boolean(entry.clientId || entry.clientSecret || entry.username || entry.password || entry.storeId);
    const hasEnv = Boolean(
      getEnvVal('PATHAO_CLIENT_ID') || getEnvVal('PATHAO_CLIENT_SECRET') || getEnvVal('PATHAO_USERNAME') || getEnvVal('PATHAO_PASSWORD')
    );
    const configured = Boolean(clientId && clientSecret && username && password);
    const liveReady = configured && (hasVault ? entry.enabled : entry.enabled || hasEnv);
    return {
      mode: entry.mode,
      enabled: entry.enabled,
      verified: entry.verified,
      source: hasVault ? 'vault' : hasEnv ? 'env' : 'none',
      baseUrl: getPathaoBaseUrlForMode(entry.mode),
      credentials: { clientId, clientSecret, username, password, storeId, storeName },
      configured,
      liveReady,
    };
  }

  // ---- Save & Update Operations ----

  public saveMerchantGatewayConfig(
    gatewayId: MerchantGatewayKey,
    input: {
      mode?: IntegrationMode;
      enabled?: boolean;
      clearSecrets?: boolean;
      storeId?: string;
      storePassword?: string;
      appKey?: string;
      appSecret?: string;
      username?: string;
      password?: string;
      merchantId?: string;
      merchantPrivateKey?: string;
      pgPublicKey?: string;
    },
    updatedBy: string
  ): { ok: boolean; error?: string; view?: MaskedMerchantGatewayView } {
    const data = this.load();
    const nowIso = new Date().toISOString();
    const nextMode: IntegrationMode | undefined =
      input.mode === 'production' || input.mode === 'sandbox' ? input.mode : undefined;

    if (gatewayId === 'sslcommerz') {
      const current = data.merchantGateways.sslcommerz;
      const nextStoreId = input.clearSecrets ? '' : sanitizeCredential(input.storeId, 256) || current.storeId;
      const nextStorePassword = input.clearSecrets ? '' : sanitizeCredential(input.storePassword, 256) || current.storePassword;
      const modeVal = nextMode ?? current.mode;
      const credsChanged =
        nextStoreId !== current.storeId ||
        nextStorePassword !== current.storePassword ||
        modeVal !== current.mode;

      const nextVerified = credsChanged ? false : current.verified;
      const effectiveConfigured = Boolean(
        (nextStoreId || getEnvVal('SSLCOMMERZ_STORE_ID')) &&
          (nextStorePassword || getEnvVal('SSLCOMMERZ_STORE_PASSWD'))
      );

      if (input.enabled === true && (!effectiveConfigured || !nextVerified)) {
        return {
          ok: false,
          error:
            'SSLCommerz cannot be enabled until valid Store ID & Store Password are saved and verified with Test Connection.',
        };
      }

      data.merchantGateways.sslcommerz = {
        ...current,
        mode: modeVal,
        storeId: nextStoreId,
        storePassword: nextStorePassword,
        verified: nextVerified,
        connectionStatus: credsChanged ? 'not_connected' : current.connectionStatus,
        enabled: typeof input.enabled === 'boolean' ? input.enabled : credsChanged ? false : current.enabled,
        updatedAt: nowIso,
        updatedBy,
      };
    } else if (gatewayId === 'bkash') {
      const current = data.merchantGateways.bkash;
      const nextAppKey = input.clearSecrets ? '' : sanitizeCredential(input.appKey, 256) || current.appKey;
      const nextAppSecret = input.clearSecrets ? '' : sanitizeCredential(input.appSecret, 512) || current.appSecret;
      const nextUsername = input.clearSecrets ? '' : sanitizeCredential(input.username, 256) || current.username;
      const nextPassword = input.clearSecrets ? '' : sanitizeCredential(input.password, 256) || current.password;
      const modeVal = nextMode ?? current.mode;
      const credsChanged =
        nextAppKey !== current.appKey ||
        nextAppSecret !== current.appSecret ||
        nextUsername !== current.username ||
        nextPassword !== current.password ||
        modeVal !== current.mode;

      const nextVerified = credsChanged ? false : current.verified;
      const effectiveConfigured = Boolean(
        (nextAppKey || getEnvVal('BKASH_APP_KEY')) &&
          (nextAppSecret || getEnvVal('BKASH_APP_SECRET')) &&
          (nextUsername || getEnvVal('BKASH_USERNAME')) &&
          (nextPassword || getEnvVal('BKASH_PASSWORD'))
      );

      if (input.enabled === true && (!effectiveConfigured || !nextVerified)) {
        return {
          ok: false,
          error:
            'bKash Merchant Gateway cannot be enabled until official credentials are saved and verified with Test Connection.',
        };
      }

      data.merchantGateways.bkash = {
        ...current,
        mode: modeVal,
        appKey: nextAppKey,
        appSecret: nextAppSecret,
        username: nextUsername,
        password: nextPassword,
        verified: nextVerified,
        connectionStatus: credsChanged ? 'not_connected' : current.connectionStatus,
        enabled: typeof input.enabled === 'boolean' ? input.enabled : credsChanged ? false : current.enabled,
        updatedAt: nowIso,
        updatedBy,
      };
    } else {
      const current = data.merchantGateways.nagad;
      const nextMerchantId = input.clearSecrets ? '' : sanitizeCredential(input.merchantId, 256) || current.merchantId;
      const nextPrivateKey = input.clearSecrets
        ? ''
        : sanitizeCredential(input.merchantPrivateKey, 8192) || current.merchantPrivateKey;
      const nextPublicKey = input.clearSecrets ? '' : sanitizeCredential(input.pgPublicKey, 8192) || current.pgPublicKey;
      const modeVal = nextMode ?? current.mode;
      const credsChanged =
        nextMerchantId !== current.merchantId ||
        nextPrivateKey !== current.merchantPrivateKey ||
        nextPublicKey !== current.pgPublicKey ||
        modeVal !== current.mode;

      const nextVerified = credsChanged ? false : current.verified;
      const effectiveConfigured = Boolean(
        (nextMerchantId || getEnvVal('NAGAD_MERCHANT_ID')) &&
          (nextPrivateKey || getEnvVal('NAGAD_MERCHANT_PRIVATE_KEY')) &&
          (nextPublicKey || getEnvVal('NAGAD_PG_PUBLIC_KEY'))
      );

      if (input.enabled === true && (!effectiveConfigured || !nextVerified)) {
        return {
          ok: false,
          error:
            'Nagad Merchant Gateway cannot be enabled until official credentials are saved and verified with Test Connection.',
        };
      }

      data.merchantGateways.nagad = {
        ...current,
        mode: modeVal,
        merchantId: nextMerchantId,
        merchantPrivateKey: nextPrivateKey,
        pgPublicKey: nextPublicKey,
        verified: nextVerified,
        connectionStatus: credsChanged ? 'not_connected' : current.connectionStatus,
        enabled: typeof input.enabled === 'boolean' ? input.enabled : credsChanged ? false : current.enabled,
        updatedAt: nowIso,
        updatedBy,
      };
    }

    this.persist(data, updatedBy);
    return { ok: true, view: this.getMaskedMerchantGateway(gatewayId) };
  }

  public recordMerchantGatewayTestResult(
    gatewayId: MerchantGatewayKey,
    result: { connected: boolean; message: string },
    actor: string
  ): MaskedMerchantGatewayView {
    const data = this.load();
    const nowIso = new Date().toISOString();
    const entry = data.merchantGateways[gatewayId];
    entry.verified = result.connected;
    entry.connectionStatus = result.connected ? 'connected' : 'error';
    entry.lastTestedAt = nowIso;
    entry.lastTestMessage = result.message.slice(0, 400);
    if (!result.connected) {
      entry.enabled = false;
    }
    this.persist(data, actor);
    return this.getMaskedMerchantGateway(gatewayId);
  }

  public saveCourierConfig(
    carrier: ManagedCourierKey,
    input: {
      mode?: IntegrationMode;
      enabled?: boolean;
      clearSecrets?: boolean;
      apiKey?: string;
      secretKey?: string;
      clientId?: string;
      clientSecret?: string;
      username?: string;
      password?: string;
      storeId?: string;
      storeName?: string;
    },
    updatedBy: string
  ): { ok: boolean; error?: string; view?: MaskedCourierView } {
    const data = this.load();
    const nowIso = new Date().toISOString();
    const nextMode: IntegrationMode | undefined =
      input.mode === 'production' || input.mode === 'sandbox' ? input.mode : undefined;

    if (carrier === 'steadfast') {
      const current = data.couriers.steadfast;
      const nextApiKey = input.clearSecrets ? '' : sanitizeCredential(input.apiKey, 256) || current.apiKey;
      const nextSecretKey = input.clearSecrets ? '' : sanitizeCredential(input.secretKey, 256) || current.secretKey;
      const modeVal = nextMode ?? current.mode;
      const credsChanged = nextApiKey !== current.apiKey || nextSecretKey !== current.secretKey || modeVal !== current.mode;
      const nextVerified = credsChanged ? false : current.verified;
      const effectiveConfigured = Boolean(
        (nextApiKey || getEnvVal('STEADFAST_API_KEY')) && (nextSecretKey || getEnvVal('STEADFAST_SECRET_KEY'))
      );

      if (input.enabled === true && (!effectiveConfigured || !nextVerified)) {
        return {
          ok: false,
          error:
            'Steadfast Courier API cannot be enabled until valid API Key & Secret Key are saved and verified with Test Connection.',
        };
      }

      data.couriers.steadfast = {
        ...current,
        mode: modeVal,
        apiKey: nextApiKey,
        secretKey: nextSecretKey,
        verified: nextVerified,
        connectionStatus: credsChanged ? 'not_connected' : current.connectionStatus,
        enabled: typeof input.enabled === 'boolean' ? input.enabled : credsChanged ? false : current.enabled,
        updatedAt: nowIso,
        updatedBy,
      };
    } else {
      const current = data.couriers.pathao;
      const nextClientId = input.clearSecrets ? '' : sanitizeCredential(input.clientId, 256) || current.clientId;
      const nextClientSecret = input.clearSecrets ? '' : sanitizeCredential(input.clientSecret, 512) || current.clientSecret;
      const nextUsername = input.clearSecrets ? '' : sanitizeCredential(input.username, 256) || current.username;
      const nextPassword = input.clearSecrets ? '' : sanitizeCredential(input.password, 256) || current.password;
      const nextStoreId =
        typeof input.storeId === 'string' ? sanitizeCredential(input.storeId, 64) : current.storeId;
      const nextStoreName =
        typeof input.storeName === 'string' ? sanitizeCredential(input.storeName, 128) : current.storeName;
      const modeVal = nextMode ?? current.mode;
      const credsChanged =
        nextClientId !== current.clientId ||
        nextClientSecret !== current.clientSecret ||
        nextUsername !== current.username ||
        nextPassword !== current.password ||
        modeVal !== current.mode;
      const nextVerified = credsChanged ? false : current.verified;
      const effectiveConfigured = Boolean(
        (nextClientId || getEnvVal('PATHAO_CLIENT_ID')) &&
          (nextClientSecret || getEnvVal('PATHAO_CLIENT_SECRET')) &&
          (nextUsername || getEnvVal('PATHAO_USERNAME')) &&
          (nextPassword || getEnvVal('PATHAO_PASSWORD'))
      );

      if (input.enabled === true && (!effectiveConfigured || !nextVerified)) {
        return {
          ok: false,
          error:
            'Pathao Courier API cannot be enabled until valid OAuth credentials are saved and verified with Test Connection.',
        };
      }

      data.couriers.pathao = {
        ...current,
        mode: modeVal,
        clientId: nextClientId,
        clientSecret: nextClientSecret,
        username: nextUsername,
        password: nextPassword,
        storeId: nextStoreId,
        storeName: nextStoreName,
        verified: nextVerified,
        connectionStatus: credsChanged ? 'not_connected' : current.connectionStatus,
        enabled: typeof input.enabled === 'boolean' ? input.enabled : credsChanged ? false : current.enabled,
        updatedAt: nowIso,
        updatedBy,
      };
    }

    this.persist(data, updatedBy);
    return { ok: true, view: this.getMaskedCourier(carrier) };
  }

  public recordCourierTestResult(
    carrier: ManagedCourierKey,
    result: { connected: boolean; message: string },
    actor: string
  ): MaskedCourierView {
    const data = this.load();
    const nowIso = new Date().toISOString();
    const entry = data.couriers[carrier];
    entry.verified = result.connected;
    entry.connectionStatus = result.connected ? 'connected' : 'error';
    entry.lastTestedAt = nowIso;
    entry.lastTestMessage = result.message.slice(0, 400);
    if (!result.connected) {
      entry.enabled = false;
    }
    this.persist(data, actor);
    return this.getMaskedCourier(carrier);
  }

  // ---- Masked Read Views (NEVER expose raw secrets) ----

  public getMaskedMerchantGateway(gatewayId: MerchantGatewayKey): MaskedMerchantGatewayView {
    const data = this.load();
    const resolved = this.getMerchantGatewayCredentials(gatewayId);
    const entry = data.merchantGateways[gatewayId];
    const nameMap: Record<MerchantGatewayKey, string> = {
      sslcommerz: 'SSLCommerz Merchant Gateway',
      bkash: 'bKash Merchant Payment Gateway',
      nagad: 'Nagad Merchant Payment Gateway',
    };

    const fields: Record<string, { configured: boolean; masked: string }> = {};
    for (const [k, v] of Object.entries(resolved.credentials)) {
      fields[k] = {
        configured: Boolean(v),
        masked: maskSecretValue(v),
      };
    }

    const connectionStatus: ConnectionStatus = !resolved.configured
      ? 'not_connected'
      : entry.verified
        ? 'connected'
        : entry.connectionStatus === 'error'
          ? 'error'
          : 'not_connected';

    return {
      id: gatewayId,
      name: nameMap[gatewayId],
      enabled: Boolean(entry.enabled && resolved.configured && entry.verified),
      mode: entry.mode,
      configured: resolved.configured,
      verified: Boolean(entry.verified && resolved.configured),
      checkoutAvailable: Boolean(entry.enabled && resolved.configured && entry.verified),
      connectionStatus,
      credentialSource: resolved.source,
      lastTestedAt: entry.lastTestedAt,
      lastTestMessage: entry.lastTestMessage,
      updatedAt: entry.updatedAt,
      updatedBy: entry.updatedBy,
      fields,
    };
  }

  public getAllMaskedMerchantGateways(): MaskedMerchantGatewayView[] {
    return [
      this.getMaskedMerchantGateway('sslcommerz'),
      this.getMaskedMerchantGateway('bkash'),
      this.getMaskedMerchantGateway('nagad'),
    ];
  }

  public getPublicMerchantGatewaysStatus(): PublicMerchantGatewayView[] {
    return this.getAllMaskedMerchantGateways().map((g) => ({
      id: g.id,
      name: g.name,
      enabled: g.enabled,
      mode: g.mode,
      configured: g.configured,
      verified: g.verified,
      checkoutAvailable: g.checkoutAvailable,
      connectionStatus: g.connectionStatus,
    }));
  }

  public getMaskedCourier(carrier: ManagedCourierKey): MaskedCourierView {
    const data = this.load();
    const resolved = this.getCourierCredentials(carrier);
    const entry = data.couriers[carrier];
    const name = carrier === 'steadfast' ? 'Steadfast Courier' : 'Pathao Courier';

    const fields: Record<string, { configured: boolean; masked: string }> = {};
    for (const [k, v] of Object.entries(resolved.credentials)) {
      if (k === 'storeId' || k === 'storeName') continue;
      fields[k] = {
        configured: Boolean(v),
        masked: maskSecretValue(v),
      };
    }

    const connectionStatus: ConnectionStatus = !resolved.configured
      ? 'not_connected'
      : entry.verified
        ? 'connected'
        : entry.connectionStatus === 'error'
          ? 'error'
          : 'not_connected';

    return {
      id: carrier,
      name,
      enabled: Boolean(entry.enabled && resolved.configured && entry.verified),
      mode: entry.mode,
      configured: resolved.configured,
      verified: Boolean(entry.verified && resolved.configured),
      liveReady: Boolean(entry.enabled && resolved.configured && entry.verified),
      connectionStatus,
      credentialSource: resolved.source,
      baseUrl: resolved.baseUrl,
      lastTestedAt: entry.lastTestedAt,
      lastTestMessage: entry.lastTestMessage,
      updatedAt: entry.updatedAt,
      updatedBy: entry.updatedBy,
      ...(carrier === 'pathao'
        ? {
            storeId: resolved.credentials.storeId || '',
            storeName: resolved.credentials.storeName || '',
          }
        : {}),
      fields,
    };
  }

  public getAllMaskedCouriers(): MaskedCourierView[] {
    return [this.getMaskedCourier('steadfast'), this.getMaskedCourier('pathao')];
  }
}

export const integrationsVault = new IntegrationsVault();
