import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { getOrlivaDataDir } from './dataDir.ts';
import { executeSql, isMysqlActive, queryOne } from './mysqlDb.ts';
import type { RowDataPacket } from 'mysql2/promise';

export type GeminiConnectionStatus =
  | 'not_configured'
  | 'disabled'
  | 'untested'
  | 'connected'
  | 'error';

export type GeminiKeySource = 'server_env' | 'encrypted_admin_vault' | 'none';

export interface GeminiModelOption {
  id: string;
  label: string;
  tier: 'standard' | 'paid_tier';
  description: string;
}

export const DEFAULT_GEMINI_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-4-hydrogen';

export const GEMINI_MODEL_OPTIONS: readonly GeminiModelOption[] = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    tier: 'standard',
    description: 'Fast, low-cost vision packaging analysis, product research & EN/BN translation (Recommended default).',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Flash (Hydrogen)',
    tier: 'standard',
    description: 'Balanced speed and rich e-commerce copy quality across text and multimodal inputs.',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Pro (Neon)',
    tier: 'paid_tier',
    description: 'Advanced reasoning for complex catalog synthesis and multi-attribute product research (requires paid key).',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    tier: 'paid_tier',
    description: 'Deep analytical reasoning for difficult packaging/ingredient verification tasks (requires paid key).',
  },
  {
    id: 'gemini-4-argon',
    label: 'Gemini 4 Argon',
    tier: 'paid_tier',
    description: 'High-capacity specialized reasoning model (requires paid key).',
  },
] as const;

export const ALLOWED_GEMINI_MODELS = GEMINI_MODEL_OPTIONS.map((m) => m.id);

const DEPRECATED_OR_BLOCKED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

interface StoredGeminiSecrets {
  enabled: boolean;
  model: string;
  adminApiKey: string;
  lastTestedAt?: string;
  lastVerifiedFingerprint?: string;
  lastVerifiedModel?: string;
  lastTestStatus?: 'connected' | 'error';
  lastTestMessage?: string;
  lastTestLatencyMs?: number;
}

interface EncryptedConfigEnvelope {
  version: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
  updatedBy: string;
}

export interface GeminiUsageStats {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  lastUsedAt?: string;
  lastModelUsed?: string;
  lastPromptTokens?: number;
  lastOutputTokens?: number;
  totalTokensUsed: number;
  lastErrorCode?: string;
  lastErrorMessage?: string;
  lastErrorAt?: string;
  cooldownUntil?: string;
}

export interface PublicGeminiConfig {
  enabled: boolean;
  model: string;
  fallbackModel: string;
  allowedModels: readonly GeminiModelOption[];
  keySource: GeminiKeySource;
  envKeyConfigured: boolean;
  adminKeyConfigured: boolean;
  maskedKey: string;
  connectionStatus: GeminiConnectionStatus;
  lastTestedAt?: string;
  lastVerifiedModel?: string;
  lastTestMessage?: string;
  lastTestLatencyMs?: number;
  usageStats: GeminiUsageStats;
  encryptionInfo: {
    algorithm: 'AES-256-GCM';
    keyConfiguredViaEnv: boolean;
    isolatedFromPrimaryAppKeys: boolean;
  };
  updatedAt?: string;
  updatedBy?: string;
}

export interface GeminiConnectionTestResult {
  ok: boolean;
  connectionStatus: GeminiConnectionStatus;
  message: string;
  modelTested: string;
  keySourceTested: GeminiKeySource | 'override_input';
  latencyMs: number;
  errorCode?: string;
  usageMetadata?: {
    promptTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
  config: PublicGeminiConfig;
}

const MYSQL_APP_SECRET_KEY = 'gemini_ai_config';
let inMemoryFallbackMasterKey: Buffer | null = null;

function resolvePaths() {
  const dataDir = getOrlivaDataDir();
  return {
    dataDir,
    encryptedConfigFile: path.resolve(dataDir, 'gemini_config.enc.json'),
    masterKeyFile: path.resolve(dataDir, '.gemini_master.key'),
    usageStatsFile: path.resolve(dataDir, 'gemini_usage.json'),
  };
}

function ensureDataDirSync(): void {
  const { dataDir } = resolvePaths();
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

export function getGeminiEncryptionKey(): Buffer {
  const envKey = (process.env.GEMINI_CONFIG_ENCRYPTION_KEY || '').trim();
  if (envKey) {
    return crypto.createHash('sha256').update(`orliva-gemini-vault:${envKey}`, 'utf8').digest();
  }

  const { masterKeyFile } = resolvePaths();
  try {
    ensureDataDirSync();
    if (fs.existsSync(masterKeyFile)) {
      const hex = fs.readFileSync(masterKeyFile, 'utf8').trim();
      if (/^[a-f0-9]{64}$/i.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(masterKeyFile, generated.toString('hex'), {
      encoding: 'utf8',
      mode: 0o600,
    });
    return generated;
  } catch {
    if (!inMemoryFallbackMasterKey) {
      inMemoryFallbackMasterKey = crypto.randomBytes(32);
    }
    return inMemoryFallbackMasterKey;
  }
}

export function normalizeGeminiModel(rawModel?: string | null): string {
  const clean = typeof rawModel === 'string' ? rawModel.trim() : '';
  if (!clean) return DEFAULT_GEMINI_PRIMARY_MODEL;
  if (DEPRECATED_OR_BLOCKED_MODELS.has(clean.toLowerCase())) {
    throw new Error(`Model "${clean}" is deprecated or unsupported. Choose one of: ${ALLOWED_GEMINI_MODELS.join(', ')}`);
  }
  if (!ALLOWED_GEMINI_MODELS.includes(clean)) {
    throw new Error(`Unsupported Gemini model "${clean}". Choose one of: ${ALLOWED_GEMINI_MODELS.join(', ')}`);
  }
  return clean;
}

function getSafeModelOrDefault(rawModel?: string | null): string {
  try {
    return normalizeGeminiModel(rawModel);
  } catch {
    return DEFAULT_GEMINI_PRIMARY_MODEL;
  }
}

export function resolveFallbackModelFor(primaryModel: string): string {
  if (primaryModel === DEFAULT_GEMINI_FALLBACK_MODEL) {
    return DEFAULT_GEMINI_PRIMARY_MODEL;
  }
  return DEFAULT_GEMINI_FALLBACK_MODEL;
}

export function maskGeminiApiKey(apiKey: string): string {
  const clean = (apiKey || '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••••••';
  const prefix = clean.startsWith('AIza') ? 'AIza' : clean.slice(0, 3);
  return `${prefix}••••••••${clean.slice(-4)}`;
}

export function sanitizeGeminiLogText(rawText: string, secretKeyToStrip?: string): string {
  let msg = String(rawText || '').trim();
  if (secretKeyToStrip && secretKeyToStrip.trim().length >= 6) {
    msg = msg.split(secretKeyToStrip.trim()).join('[REDACTED]');
  }
  const envKey = (process.env.GEMINI_API_KEY || '').trim();
  if (envKey.length >= 6) {
    msg = msg.split(envKey).join('[REDACTED]');
  }
  // Redact any Google API key patterns (AIza...)
  msg = msg.replace(/AIza[0-9A-Za-z_-]{16,80}/g, '[REDACTED_API_KEY]');
  return msg.slice(0, 420);
}

function computeKeyFingerprint(apiKey: string): string {
  const clean = (apiKey || '').trim();
  if (!clean) return '';
  return crypto.createHash('sha256').update(clean, 'utf8').digest('hex').slice(0, 16);
}

function encryptGeminiSecrets(payload: StoredGeminiSecrets, updatedBy: string): EncryptedConfigEnvelope {
  const key = getGeminiEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(payload);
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

function decryptGeminiEnvelope(envelope: EncryptedConfigEnvelope): StoredGeminiSecrets | null {
  try {
    if (!envelope || envelope.version !== 1 || envelope.alg !== 'aes-256-gcm') return null;
    const key = getGeminiEncryptionKey();
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as Partial<StoredGeminiSecrets>;

    const defaultEnvModel = getSafeModelOrDefault(process.env.GEMINI_MODEL);
    return {
      enabled: parsed.enabled !== false,
      model: getSafeModelOrDefault(typeof parsed.model === 'string' ? parsed.model : defaultEnvModel),
      adminApiKey: typeof parsed.adminApiKey === 'string' ? parsed.adminApiKey.trim() : '',
      lastTestedAt: typeof parsed.lastTestedAt === 'string' ? parsed.lastTestedAt : undefined,
      lastVerifiedFingerprint:
        typeof parsed.lastVerifiedFingerprint === 'string' ? parsed.lastVerifiedFingerprint : undefined,
      lastVerifiedModel: typeof parsed.lastVerifiedModel === 'string' ? parsed.lastVerifiedModel : undefined,
      lastTestStatus:
        parsed.lastTestStatus === 'connected' || parsed.lastTestStatus === 'error'
          ? parsed.lastTestStatus
          : undefined,
      lastTestMessage: typeof parsed.lastTestMessage === 'string' ? parsed.lastTestMessage : undefined,
      lastTestLatencyMs:
        typeof parsed.lastTestLatencyMs === 'number' && Number.isFinite(parsed.lastTestLatencyMs)
          ? parsed.lastTestLatencyMs
          : undefined,
    };
  } catch {
    return null;
  }
}

function getDefaultStoredSecrets(): StoredGeminiSecrets {
  return {
    enabled: true,
    model: getSafeModelOrDefault(process.env.GEMINI_MODEL),
    adminApiKey: '',
  };
}

function readStoredConfigSync(): {
  secrets: StoredGeminiSecrets;
  updatedAt?: string;
  updatedBy?: string;
} {
  const { encryptedConfigFile } = resolvePaths();
  try {
    if (fs.existsSync(encryptedConfigFile)) {
      const raw = fs.readFileSync(encryptedConfigFile, 'utf8');
      const envelope = JSON.parse(raw) as EncryptedConfigEnvelope;
      const decrypted = decryptGeminiEnvelope(envelope);
      if (decrypted) {
        return {
          secrets: decrypted,
          updatedAt: envelope.updatedAt,
          updatedBy: envelope.updatedBy,
        };
      }
    }
  } catch {
    // Fall back to safe defaults without crashing app startup
  }

  return {
    secrets: getDefaultStoredSecrets(),
  };
}

function writeStoredConfigSync(secrets: StoredGeminiSecrets, updatedBy: string): EncryptedConfigEnvelope {
  ensureDataDirSync();
  const { encryptedConfigFile } = resolvePaths();
  const envelope = encryptGeminiSecrets(secrets, updatedBy);
  fs.writeFileSync(encryptedConfigFile, JSON.stringify(envelope, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  return envelope;
}

async function syncEncryptedEnvelopeToMysql(envelope: EncryptedConfigEnvelope, updatedBy: string): Promise<void> {
  if (!isMysqlActive()) return;
  try {
    await executeSql(
      `INSERT INTO \`app_secrets_config\` (\`config_key\`, \`payload_json\`, \`encrypted\`, \`updated_by\`, \`updated_at\`)
       VALUES (?, ?, 1, ?, NOW(3))
       ON DUPLICATE KEY UPDATE
         \`payload_json\` = VALUES(\`payload_json\`),
         \`encrypted\` = 1,
         \`updated_by\` = VALUES(\`updated_by\`),
         \`updated_at\` = NOW(3)`,
      [MYSQL_APP_SECRET_KEY, JSON.stringify(envelope), updatedBy || 'super_admin']
    );
  } catch {
    // Non-fatal: disk vault remains primary
  }
}

export async function hydrateGeminiConfigFromMysqlIfMissing(): Promise<void> {
  if (!isMysqlActive()) return;
  const { encryptedConfigFile } = resolvePaths();
  if (fs.existsSync(encryptedConfigFile)) return;
  try {
    const row = await queryOne<RowDataPacket>(
      'SELECT payload_json FROM app_secrets_config WHERE config_key = ? LIMIT 1',
      [MYSQL_APP_SECRET_KEY]
    );
    if (!row?.payload_json) return;
    const envelope = JSON.parse(String(row.payload_json)) as EncryptedConfigEnvelope;
    if (decryptGeminiEnvelope(envelope)) {
      ensureDataDirSync();
      fs.writeFileSync(encryptedConfigFile, JSON.stringify(envelope, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
    }
  } catch {
    // Ignore non-blocking hydration failure
  }
}

function getDefaultUsageStats(): GeminiUsageStats {
  return {
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    totalTokensUsed: 0,
  };
}

export function readGeminiUsageStats(): GeminiUsageStats {
  const { usageStatsFile } = resolvePaths();
  try {
    if (!fs.existsSync(usageStatsFile)) return getDefaultUsageStats();
    const raw = fs.readFileSync(usageStatsFile, 'utf8');
    const parsed = JSON.parse(raw) as Partial<GeminiUsageStats>;
    return {
      totalRequests: Number.isFinite(parsed.totalRequests) ? Number(parsed.totalRequests) : 0,
      successfulRequests: Number.isFinite(parsed.successfulRequests) ? Number(parsed.successfulRequests) : 0,
      failedRequests: Number.isFinite(parsed.failedRequests) ? Number(parsed.failedRequests) : 0,
      lastUsedAt: typeof parsed.lastUsedAt === 'string' ? parsed.lastUsedAt : undefined,
      lastModelUsed: typeof parsed.lastModelUsed === 'string' ? parsed.lastModelUsed : undefined,
      lastPromptTokens:
        typeof parsed.lastPromptTokens === 'number' && Number.isFinite(parsed.lastPromptTokens)
          ? parsed.lastPromptTokens
          : undefined,
      lastOutputTokens:
        typeof parsed.lastOutputTokens === 'number' && Number.isFinite(parsed.lastOutputTokens)
          ? parsed.lastOutputTokens
          : undefined,
      totalTokensUsed: Number.isFinite(parsed.totalTokensUsed) ? Number(parsed.totalTokensUsed) : 0,
      lastErrorCode: typeof parsed.lastErrorCode === 'string' ? parsed.lastErrorCode : undefined,
      lastErrorMessage: typeof parsed.lastErrorMessage === 'string' ? parsed.lastErrorMessage : undefined,
      lastErrorAt: typeof parsed.lastErrorAt === 'string' ? parsed.lastErrorAt : undefined,
      cooldownUntil: typeof parsed.cooldownUntil === 'string' ? parsed.cooldownUntil : undefined,
    };
  } catch {
    return getDefaultUsageStats();
  }
}

function writeGeminiUsageStats(stats: GeminiUsageStats): void {
  try {
    ensureDataDirSync();
    const { usageStatsFile } = resolvePaths();
    fs.writeFileSync(usageStatsFile, JSON.stringify(stats, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Non-fatal metrics persistence failure
  }
}

export function extractTokenUsageFromResponse(resp: unknown): {
  promptTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
} {
  if (!resp || typeof resp !== 'object') return {};
  const obj = resp as Record<string, unknown>;
  const usageMeta = (obj.usageMetadata || obj.usage) as Record<string, unknown> | undefined;
  if (!usageMeta || typeof usageMeta !== 'object') return {};

  const promptRaw =
    usageMeta.promptTokenCount ??
    usageMeta.total_input_tokens ??
    usageMeta.inputTokens;
  const outputRaw =
    usageMeta.candidatesTokenCount ??
    usageMeta.total_output_tokens ??
    usageMeta.outputTokens;
  const totalRaw =
    usageMeta.totalTokenCount ??
    usageMeta.total_tokens ??
    usageMeta.totalTokens;

  const promptTokens = typeof promptRaw === 'number' && Number.isFinite(promptRaw) ? promptRaw : undefined;
  const outputTokens = typeof outputRaw === 'number' && Number.isFinite(outputRaw) ? outputRaw : undefined;
  const totalTokens =
    typeof totalRaw === 'number' && Number.isFinite(totalRaw)
      ? totalRaw
      : promptTokens !== undefined || outputTokens !== undefined
        ? (promptTokens || 0) + (outputTokens || 0)
        : undefined;

  return { promptTokens, outputTokens, totalTokens };
}

export function recordGeminiUsageEvent(event: {
  ok: boolean;
  modelUsed?: string;
  usageMetadata?: { promptTokens?: number; outputTokens?: number; totalTokens?: number };
  errorCode?: string;
  errorMessage?: string;
  cooldownUntilMs?: number;
}): void {
  const current = readGeminiUsageStats();
  const nowIso = new Date().toISOString();
  const next: GeminiUsageStats = {
    ...current,
    totalRequests: current.totalRequests + 1,
    successfulRequests: current.successfulRequests + (event.ok ? 1 : 0),
    failedRequests: current.failedRequests + (event.ok ? 0 : 1),
    lastUsedAt: nowIso,
    lastModelUsed: event.modelUsed || current.lastModelUsed,
  };

  if (event.ok) {
    if (event.usageMetadata?.promptTokens !== undefined) {
      next.lastPromptTokens = event.usageMetadata.promptTokens;
    }
    if (event.usageMetadata?.outputTokens !== undefined) {
      next.lastOutputTokens = event.usageMetadata.outputTokens;
    }
    if (event.usageMetadata?.totalTokens !== undefined) {
      next.totalTokensUsed = current.totalTokensUsed + event.usageMetadata.totalTokens;
    }
    // Clear active cooldown after a successful call
    if (next.cooldownUntil && Date.parse(next.cooldownUntil) <= Date.now()) {
      delete next.cooldownUntil;
    }
  } else {
    next.lastErrorCode = event.errorCode || 'GEMINI_ERROR';
    next.lastErrorMessage = sanitizeGeminiLogText(event.errorMessage || 'Gemini API request failed.');
    next.lastErrorAt = nowIso;
    if (event.cooldownUntilMs && event.cooldownUntilMs > Date.now()) {
      next.cooldownUntil = new Date(event.cooldownUntilMs).toISOString();
    }
  }

  writeGeminiUsageStats(next);
}

/**
 * Resolves the effective server-side Gemini runtime state.
 * Priority:
 *   1. Production server environment variable `process.env.GEMINI_API_KEY` (Preferred)
 *   2. Server-side AES-256-GCM encrypted Admin Vault key
 */
export function getEffectiveGeminiRuntime(): {
  enabled: boolean;
  model: string;
  fallbackModel: string;
  apiKey: string;
  keySource: GeminiKeySource;
  envKeyConfigured: boolean;
  adminKeyConfigured: boolean;
  effectiveFingerprint: string;
  secrets: StoredGeminiSecrets;
  updatedAt?: string;
  updatedBy?: string;
} {
  const { secrets, updatedAt, updatedBy } = readStoredConfigSync();
  const envKey = (process.env.GEMINI_API_KEY || '').trim();
  const adminKey = (secrets.adminApiKey || '').trim();

  const envKeyConfigured = Boolean(envKey);
  const adminKeyConfigured = Boolean(adminKey);

  let apiKey = '';
  let keySource: GeminiKeySource = 'none';
  if (envKeyConfigured) {
    apiKey = envKey;
    keySource = 'server_env';
  } else if (adminKeyConfigured) {
    apiKey = adminKey;
    keySource = 'encrypted_admin_vault';
  }

  return {
    enabled: secrets.enabled !== false,
    model: getSafeModelOrDefault(secrets.model),
    fallbackModel: resolveFallbackModelFor(getSafeModelOrDefault(secrets.model)),
    apiKey,
    keySource,
    envKeyConfigured,
    adminKeyConfigured,
    effectiveFingerprint: computeKeyFingerprint(apiKey),
    secrets,
    updatedAt,
    updatedBy,
  };
}

function deriveConnectionStatus(runtime: ReturnType<typeof getEffectiveGeminiRuntime>): GeminiConnectionStatus {
  if (!runtime.enabled) return 'disabled';
  if (!runtime.apiKey) return 'not_configured';

  const { secrets, effectiveFingerprint, model } = runtime;
  if (
    secrets.lastTestStatus === 'connected' &&
    secrets.lastVerifiedFingerprint &&
    secrets.lastVerifiedFingerprint === effectiveFingerprint &&
    secrets.lastVerifiedModel === model
  ) {
    return 'connected';
  }

  if (
    secrets.lastTestStatus === 'error' &&
    (!secrets.lastVerifiedFingerprint || secrets.lastVerifiedFingerprint === effectiveFingerprint) &&
    (!secrets.lastVerifiedModel || secrets.lastVerifiedModel === model)
  ) {
    return 'error';
  }

  return 'untested';
}

export function getPublicGeminiConfig(): PublicGeminiConfig {
  const runtime = getEffectiveGeminiRuntime();
  const connectionStatus = deriveConnectionStatus(runtime);
  const usageStats = readGeminiUsageStats();

  return {
    enabled: runtime.enabled,
    model: runtime.model,
    fallbackModel: runtime.fallbackModel,
    allowedModels: GEMINI_MODEL_OPTIONS,
    keySource: runtime.keySource,
    envKeyConfigured: runtime.envKeyConfigured,
    adminKeyConfigured: runtime.adminKeyConfigured,
    maskedKey: runtime.apiKey ? maskGeminiApiKey(runtime.apiKey) : '',
    connectionStatus,
    lastTestedAt: runtime.secrets.lastTestedAt,
    lastVerifiedModel: runtime.secrets.lastVerifiedModel,
    lastTestMessage: runtime.secrets.lastTestMessage,
    lastTestLatencyMs: runtime.secrets.lastTestLatencyMs,
    usageStats,
    encryptionInfo: {
      algorithm: 'AES-256-GCM',
      keyConfiguredViaEnv: Boolean((process.env.GEMINI_CONFIG_ENCRYPTION_KEY || '').trim()),
      isolatedFromPrimaryAppKeys: true,
    },
    updatedAt: runtime.updatedAt,
    updatedBy: runtime.updatedBy,
  };
}

export function isGeminiFeatureEnabled(): boolean {
  return getEffectiveGeminiRuntime().enabled;
}

export function hasEffectiveGeminiKey(): boolean {
  return Boolean(getEffectiveGeminiRuntime().apiKey);
}

export async function saveGeminiAdminConfig(params: {
  enabled?: boolean;
  model?: string;
  apiKey?: string;
  clearAdminKey?: boolean;
  updatedBy: string;
}): Promise<PublicGeminiConfig> {
  const current = readStoredConfigSync().secrets;
  const nextModel =
    typeof params.model === 'string' && params.model.trim()
      ? normalizeGeminiModel(params.model)
      : getSafeModelOrDefault(current.model);

  let nextAdminKey = current.adminApiKey;
  let credentialChanged = false;

  if (params.clearAdminKey === true) {
    if (nextAdminKey) credentialChanged = true;
    nextAdminKey = '';
  } else if (typeof params.apiKey === 'string' && params.apiKey.trim()) {
    const cleanNewKey = params.apiKey.trim();
    if (cleanNewKey.length < 16 || cleanNewKey.length > 256 || /\s/.test(cleanNewKey)) {
      throw new Error('Gemini API key format is invalid. Provide the full key without whitespace.');
    }
    if (cleanNewKey !== current.adminApiKey) {
      credentialChanged = true;
    }
    nextAdminKey = cleanNewKey;
  }

  const nextEnabled = typeof params.enabled === 'boolean' ? params.enabled : current.enabled;
  const modelChanged = nextModel !== current.model;

  const nextSecrets: StoredGeminiSecrets = {
    enabled: nextEnabled,
    model: nextModel,
    adminApiKey: nextAdminKey,
    // Reset verification status whenever key or model changes so Admin tests the live config cleanly
    lastTestedAt: credentialChanged || modelChanged ? undefined : current.lastTestedAt,
    lastVerifiedFingerprint:
      credentialChanged || modelChanged ? undefined : current.lastVerifiedFingerprint,
    lastVerifiedModel: credentialChanged || modelChanged ? undefined : current.lastVerifiedModel,
    lastTestStatus: credentialChanged || modelChanged ? undefined : current.lastTestStatus,
    lastTestMessage:
      credentialChanged || modelChanged
        ? 'Configuration updated. Click "Test API Connection" to verify live access.'
        : current.lastTestMessage,
    lastTestLatencyMs: credentialChanged || modelChanged ? undefined : current.lastTestLatencyMs,
  };

  const envelope = writeStoredConfigSync(nextSecrets, params.updatedBy);
  await syncEncryptedEnvelopeToMysql(envelope, params.updatedBy);
  return getPublicGeminiConfig();
}

function classifyConnectionTestFailure(err: unknown, keyTested: string): {
  errorCode: string;
  message: string;
} {
  const raw = err instanceof Error ? err.message : String(err || 'Gemini connection failed.');
  const safeMsg = sanitizeGeminiLogText(raw, keyTested);
  const lower = safeMsg.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('401')) {
    return {
      errorCode: 'INVALID_API_KEY',
      message: 'API key was rejected by Gemini (401 INVALID_API_KEY). Verify the key or replace it.',
    };
  }
  if (lower.includes('permission_denied') || lower.includes('403')) {
    return {
      errorCode: 'PERMISSION_DENIED',
      message: 'Gemini API access denied (403 PERMISSION_DENIED). Confirm Generative Language API and billing permissions.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('quota') || lower.includes('429')) {
    return {
      errorCode: 'QUOTA_EXCEEDED',
      message: 'Gemini API quota or rate limit exceeded (429 RESOURCE_EXHAUSTED). Check billing tier or retry later.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      errorCode: 'MODEL_UNAVAILABLE',
      message: 'Selected Gemini model was not found for this API key (404 NOT_FOUND).',
    };
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('abort')) {
    return {
      errorCode: 'NETWORK_TIMEOUT',
      message: 'Timed out waiting for Gemini API response. Verify outbound HTTPS connectivity from hosting.',
    };
  }
  return {
    errorCode: 'CONNECTION_FAILED',
    message: safeMsg || 'Could not reach Gemini API.',
  };
}

export async function testGeminiConnectionLive(params: {
  apiKeyOverride?: string;
  modelOverride?: string;
  testedBy: string;
}): Promise<GeminiConnectionTestResult> {
  const runtime = getEffectiveGeminiRuntime();
  const modelToTest =
    typeof params.modelOverride === 'string' && params.modelOverride.trim()
      ? normalizeGeminiModel(params.modelOverride)
      : runtime.model;

  const overrideKey = typeof params.apiKeyOverride === 'string' ? params.apiKeyOverride.trim() : '';
  const apiKeyToTest = overrideKey || runtime.apiKey;
  const keySourceTested: GeminiKeySource | 'override_input' = overrideKey
    ? 'override_input'
    : runtime.keySource;

  if (!apiKeyToTest) {
    const config = getPublicGeminiConfig();
    return {
      ok: false,
      connectionStatus: runtime.enabled ? 'not_configured' : 'disabled',
      message: 'No Gemini API key is configured. Set GEMINI_API_KEY on the server or save an encrypted Admin API key first.',
      modelTested: modelToTest,
      keySourceTested: 'none',
      latencyMs: 0,
      errorCode: 'MISSING_API_KEY',
      config,
    };
  }

  const startedAt = Date.now();
  try {
    const ai = new GoogleGenAI({
      apiKey: apiKeyToTest,
      httpOptions: {
        timeout: 15_000,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const interaction = await ai.interactions.create({
      model: modelToTest,
      input: 'Reply with OK',
      store: false,
    });

    const outputText = (interaction.output_text || '').trim();
    if (!outputText) {
      throw new Error('Gemini returned an empty verification response.');
    }

    const latencyMs = Math.max(1, Date.now() - startedAt);
    const usageMetadata = extractTokenUsageFromResponse(interaction);
    const nowIso = new Date().toISOString();

    recordGeminiUsageEvent({
      ok: true,
      modelUsed: modelToTest,
      usageMetadata,
    });

    const isTestingSavedEffectiveKey =
      !overrideKey || overrideKey === runtime.apiKey;

    if (isTestingSavedEffectiveKey && modelToTest === runtime.model) {
      const nextSecrets: StoredGeminiSecrets = {
        ...runtime.secrets,
        lastTestedAt: nowIso,
        lastVerifiedFingerprint: computeKeyFingerprint(apiKeyToTest),
        lastVerifiedModel: modelToTest,
        lastTestStatus: 'connected',
        lastTestMessage: `Verified live response from ${modelToTest} in ${latencyMs}ms.`,
        lastTestLatencyMs: latencyMs,
      };
      const envelope = writeStoredConfigSync(nextSecrets, params.testedBy);
      await syncEncryptedEnvelopeToMysql(envelope, params.testedBy);
    }

    const config = getPublicGeminiConfig();
    return {
      ok: true,
      connectionStatus: isTestingSavedEffectiveKey && modelToTest === runtime.model ? 'connected' : config.connectionStatus,
      message: `Connected cleanly to ${modelToTest} (${latencyMs}ms).`,
      modelTested: modelToTest,
      keySourceTested,
      latencyMs,
      usageMetadata,
      config,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const failure = classifyConnectionTestFailure(err, apiKeyToTest);
    const nowIso = new Date().toISOString();

    recordGeminiUsageEvent({
      ok: false,
      modelUsed: modelToTest,
      errorCode: failure.errorCode,
      errorMessage: failure.message,
    });

    const isTestingSavedEffectiveKey =
      !overrideKey || overrideKey === runtime.apiKey;

    if (isTestingSavedEffectiveKey) {
      const nextSecrets: StoredGeminiSecrets = {
        ...runtime.secrets,
        lastTestedAt: nowIso,
        lastVerifiedFingerprint: computeKeyFingerprint(apiKeyToTest),
        lastVerifiedModel: modelToTest,
        lastTestStatus: 'error',
        lastTestMessage: failure.message,
        lastTestLatencyMs: latencyMs,
      };
      const envelope = writeStoredConfigSync(nextSecrets, params.testedBy);
      await syncEncryptedEnvelopeToMysql(envelope, params.testedBy);
    }

    const config = getPublicGeminiConfig();
    return {
      ok: false,
      connectionStatus: 'error',
      message: failure.message,
      modelTested: modelToTest,
      keySourceTested,
      latencyMs,
      errorCode: failure.errorCode,
      config,
    };
  }
}
