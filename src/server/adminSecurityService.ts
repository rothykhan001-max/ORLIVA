import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import type {
  AdminRole,
  AdminSecurityNotificationPrefs,
  AdminSessionRecord,
  AdminTwoFactorStatus,
  HostingMigrationEnvCheck,
  HostingMigrationReadiness,
} from '../types/orliva.ts';
import { appendAdminNotificationItemOnServer } from './adminFeaturesStore.ts';
import { escapeTelegramHtml, sendTelegramEventNotification } from './telegramService.ts';
import { getOrlivaDataDir } from './dataDir.ts';

const UPLOADS_DIR = getOrlivaDataDir();

const SECURITY_VAULT_FILE = path.resolve(UPLOADS_DIR, 'admin_security_vault.enc.json');
const SECURITY_MASTER_KEY_FILE = path.resolve(UPLOADS_DIR, '.security_master.key');
const ADMIN_SESSIONS_FILE = path.resolve(UPLOADS_DIR, 'admin_sessions.json');
const SECURITY_PREFS_FILE = path.resolve(UPLOADS_DIR, 'admin_security_prefs.json');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const MAX_SESSIONS_PER_ADMIN = 25;
const MAX_TOTAL_SESSIONS = 200;
const TWO_FACTOR_MAX_ATTEMPTS = 5;
const TWO_FACTOR_LOCKOUT_MS = 15 * 60 * 1000;

interface HashedRecoveryCode {
  id: string;
  salt: string;
  hash: string;
  used: boolean;
  usedAt?: string;
}

interface StoredUserTwoFactorRecord {
  uid: string;
  email: string;
  enabled: boolean;
  secretBase32?: string;
  pendingSecretBase32?: string;
  pendingCreatedAt?: string;
  enrolledAt?: string;
  lastVerifiedAt?: string;
  lastUsedStep?: number;
  recoveryCodes: HashedRecoveryCode[];
}

interface EncryptedVaultEnvelope {
  version: 1;
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
}

type SecurityVaultState = Record<string, StoredUserTwoFactorRecord>;

let inMemoryFallbackKey: Buffer | null = null;
const twoFactorAttempts = new Map<string, { failedCount: number; resetAt: number }>();

function ensureUploadsDir(): void {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function getSecurityEncryptionKey(): Buffer {
  const envKey = (process.env.SECURITY_ENCRYPTION_KEY || '').trim();
  if (envKey) {
    return crypto.createHash('sha256').update(envKey, 'utf8').digest();
  }
  try {
    ensureUploadsDir();
    if (fs.existsSync(SECURITY_MASTER_KEY_FILE)) {
      const hex = fs.readFileSync(SECURITY_MASTER_KEY_FILE, 'utf8').trim();
      if (/^[a-f0-9]{64}$/i.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(SECURITY_MASTER_KEY_FILE, generated.toString('hex'), {
      encoding: 'utf8',
      mode: 0o600,
    });
    return generated;
  } catch {
    if (!inMemoryFallbackKey) {
      inMemoryFallbackKey = crypto.randomBytes(32);
    }
    return inMemoryFallbackKey;
  }
}

export function encryptSecurityVault(state: SecurityVaultState): EncryptedVaultEnvelope {
  const key = getSecurityEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(state);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    version: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    updatedAt: new Date().toISOString(),
  };
}

export function decryptSecurityVault(envelope: EncryptedVaultEnvelope): SecurityVaultState | null {
  try {
    const key = getSecurityEncryptionKey();
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted);
    return parsed && typeof parsed === 'object' ? (parsed as SecurityVaultState) : {};
  } catch {
    return null;
  }
}

function readSecurityVault(): SecurityVaultState {
  try {
    if (fs.existsSync(SECURITY_VAULT_FILE)) {
      const raw = fs.readFileSync(SECURITY_VAULT_FILE, 'utf8');
      const envelope = JSON.parse(raw) as EncryptedVaultEnvelope;
      if (envelope && envelope.version === 1 && envelope.alg === 'aes-256-gcm') {
        const decoded = decryptSecurityVault(envelope);
        if (decoded) return decoded;
      }
    }
  } catch (err) {
    console.warn('Could not read admin security vault:', err);
  }
  return {};
}

function writeSecurityVault(state: SecurityVaultState): void {
  ensureUploadsDir();
  const envelope = encryptSecurityVault(state);
  fs.writeFileSync(SECURITY_VAULT_FILE, JSON.stringify(envelope, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

// ============================================================================
// RFC 6238 TOTP (HMAC-SHA1, 6 DIGITS, 30s PERIOD)
// ============================================================================

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buffer.length; i += 1) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function computeTotpCode(secretBase32: string, stepCounter: number): string {
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(stepCounter / 0x100000000);
  const low = stepCounter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const otp = binary % 10 ** TOTP_DIGITS;
  return String(otp).padStart(TOTP_DIGITS, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  submittedCode: string,
  nowMs = Date.now(),
  lastUsedStep?: number
): { valid: boolean; matchedStep?: number; replayed?: boolean } {
  const normalized = submittedCode.replace(/\s+/g, '').trim();
  if (!/^\d{6}$/.test(normalized)) {
    return { valid: false };
  }

  const currentStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
  const submittedBuf = Buffer.from(normalized, 'utf8');

  for (const offset of [-1, 0, 1]) {
    const step = currentStep + offset;
    const expected = computeTotpCode(secretBase32, step);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      expectedBuf.length === submittedBuf.length &&
      crypto.timingSafeEqual(expectedBuf, submittedBuf)
    ) {
      if (typeof lastUsedStep === 'number' && step <= lastUsedStep) {
        return { valid: false, replayed: true };
      }
      return { valid: true, matchedStep: step };
    }
  }
  return { valid: false };
}

export function buildOtpAuthUri(email: string, secretBase32: string): string {
  const cleanEmail = email.trim() || 'admin@orliva.com';
  const label = encodeURIComponent(`ORLIVA Admin:${cleanEmail}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=ORLIVA%20Admin&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD_SECONDS}`;
}

// ============================================================================
// SINGLE-USE RECOVERY CODES (SCRYPT HASHED)
// ============================================================================

function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function hashRecoveryCode(normalizedCode: string, salt: string): string {
  return crypto.scryptSync(normalizedCode, salt, 32).toString('hex');
}

export function generateRecoveryCodeBatch(count = 10): {
  plaintextCodes: string[];
  hashedRecords: HashedRecoveryCode[];
} {
  const plaintextCodes: string[] = [];
  const hashedRecords: HashedRecoveryCode[] = [];

  for (let i = 0; i < count; i += 1) {
    const rawBytes = crypto.randomBytes(8);
    let chars = '';
    for (let j = 0; j < 8; j += 1) {
      chars += RECOVERY_ALPHABET[rawBytes[j] % RECOVERY_ALPHABET.length];
    }
    const formatted = `${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashRecoveryCode(chars, salt);
    plaintextCodes.push(formatted);
    hashedRecords.push({
      id: `rc-${i + 1}-${crypto.randomBytes(3).toString('hex')}`,
      salt,
      hash,
      used: false,
    });
  }

  return { plaintextCodes, hashedRecords };
}

function consumeRecoveryCode(
  records: HashedRecoveryCode[],
  candidate: string
): { matched: boolean } {
  const normalized = normalizeRecoveryCode(candidate);
  if (normalized.length !== 8) return { matched: false };

  for (const rec of records) {
    if (rec.used) continue;
    const candidateHash = hashRecoveryCode(normalized, rec.salt);
    const a = Buffer.from(candidateHash, 'hex');
    const b = Buffer.from(rec.hash, 'hex');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      rec.used = true;
      rec.usedAt = new Date().toISOString();
      return { matched: true };
    }
  }
  return { matched: false };
}

// ============================================================================
// PER-UID 2FA BRUTE-FORCE RATE LIMITER
// ============================================================================

function checkTwoFactorRateLimit(uid: string): { allowed: boolean; retryAfterSeconds?: number } {
  const now = Date.now();
  const entry = twoFactorAttempts.get(uid);
  if (!entry || now > entry.resetAt) {
    return { allowed: true };
  }
  if (entry.failedCount >= TWO_FACTOR_MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true };
}

function recordTwoFactorFailure(uid: string): number {
  const now = Date.now();
  const entry = twoFactorAttempts.get(uid);
  if (!entry || now > entry.resetAt) {
    twoFactorAttempts.set(uid, { failedCount: 1, resetAt: now + TWO_FACTOR_LOCKOUT_MS });
    return 1;
  }
  entry.failedCount += 1;
  return entry.failedCount;
}

function clearTwoFactorFailures(uid: string): void {
  twoFactorAttempts.delete(uid);
}

// ============================================================================
// 2FA PUBLIC SERVICE OPERATIONS
// ============================================================================

export function getAdminTwoFactorStatus(uid: string): AdminTwoFactorStatus {
  const vault = readSecurityVault();
  const rec = vault[uid];
  if (!rec) {
    return {
      enabled: false,
      method: 'none',
      recoveryCodesRemaining: 0,
      pendingSetup: false,
    };
  }
  const remaining = (rec.recoveryCodes || []).filter((c) => !c.used).length;
  return {
    enabled: Boolean(rec.enabled && rec.secretBase32),
    method: rec.enabled && rec.secretBase32 ? 'totp' : 'none',
    enrolledAt: rec.enrolledAt,
    lastVerifiedAt: rec.lastVerifiedAt,
    recoveryCodesRemaining: remaining,
    pendingSetup: Boolean(!rec.enabled && rec.pendingSecretBase32),
  };
}

export async function beginAdminTwoFactorSetup(
  uid: string,
  email: string
): Promise<{
  secretKey: string;
  formattedKey: string;
  otpAuthUri: string;
  qrCodeDataUrl: string;
}> {
  const vault = readSecurityVault();
  const secretKey = generateTotpSecret();
  const existing = vault[uid];

  vault[uid] = {
    uid,
    email: email.trim().toLowerCase(),
    enabled: Boolean(existing?.enabled && existing?.secretBase32),
    secretBase32: existing?.secretBase32,
    pendingSecretBase32: secretKey,
    pendingCreatedAt: new Date().toISOString(),
    enrolledAt: existing?.enrolledAt,
    lastVerifiedAt: existing?.lastVerifiedAt,
    lastUsedStep: existing?.lastUsedStep,
    recoveryCodes: existing?.recoveryCodes || [],
  };
  writeSecurityVault(vault);

  const otpAuthUri = buildOtpAuthUri(email, secretKey);
  const qrCodeDataUrl = await QRCode.toDataURL(otpAuthUri, {
    width: 220,
    margin: 2,
    color: { dark: '#232745', light: '#FFFFFF' },
  });
  const formattedKey = secretKey.replace(/(.{4})/g, '$1 ').trim();

  return { secretKey, formattedKey, otpAuthUri, qrCodeDataUrl };
}

export function enableAdminTwoFactor(
  uid: string,
  email: string,
  code: string
): {
  ok: boolean;
  error?: string;
  recoveryCodes?: string[];
  status?: AdminTwoFactorStatus;
} {
  const vault = readSecurityVault();
  const rec = vault[uid];
  if (!rec || !rec.pendingSecretBase32) {
    return {
      ok: false,
      error: 'Start Authenticator setup first to generate a QR code before verifying.',
    };
  }

  const check = verifyTotpCode(rec.pendingSecretBase32, code);
  if (!check.valid) {
    return {
      ok: false,
      error: 'Invalid 6-digit verification code. Confirm your phone clock is synced and try again.',
    };
  }

  const { plaintextCodes, hashedRecords } = generateRecoveryCodeBatch(10);
  const now = new Date().toISOString();

  vault[uid] = {
    uid,
    email: email.trim().toLowerCase(),
    enabled: true,
    secretBase32: rec.pendingSecretBase32,
    pendingSecretBase32: undefined,
    pendingCreatedAt: undefined,
    enrolledAt: now,
    lastVerifiedAt: now,
    lastUsedStep: check.matchedStep,
    recoveryCodes: hashedRecords,
  };
  writeSecurityVault(vault);
  clearTwoFactorFailures(uid);

  return {
    ok: true,
    recoveryCodes: plaintextCodes,
    status: getAdminTwoFactorStatus(uid),
  };
}

export function verifyAdminTwoFactorChallenge(
  uid: string,
  code: string
): {
  ok: boolean;
  usedRecoveryCode?: boolean;
  recoveryCodesRemaining?: number;
  error?: string;
  lockedSeconds?: number;
} {
  const limitCheck = checkTwoFactorRateLimit(uid);
  if (!limitCheck.allowed) {
    return {
      ok: false,
      lockedSeconds: limitCheck.retryAfterSeconds,
      error: `Too many failed verification attempts. Try again in ${Math.ceil(
        (limitCheck.retryAfterSeconds || 60) / 60
      )} minute(s).`,
    };
  }

  const vault = readSecurityVault();
  const rec = vault[uid];
  if (!rec || !rec.enabled || !rec.secretBase32) {
    return { ok: true, usedRecoveryCode: false, recoveryCodesRemaining: 0 };
  }

  const totp = verifyTotpCode(rec.secretBase32, code, Date.now(), rec.lastUsedStep);
  if (totp.valid) {
    rec.lastVerifiedAt = new Date().toISOString();
    rec.lastUsedStep = totp.matchedStep;
    writeSecurityVault(vault);
    clearTwoFactorFailures(uid);
    return {
      ok: true,
      usedRecoveryCode: false,
      recoveryCodesRemaining: (rec.recoveryCodes || []).filter((c) => !c.used).length,
    };
  }

  if (totp.replayed) {
    return {
      ok: false,
      error: 'That 6-digit code was already used. Wait for the next code in your Authenticator app.',
    };
  }

  // Fallback: check single-use recovery code
  const recovery = consumeRecoveryCode(rec.recoveryCodes || [], code);
  if (recovery.matched) {
    rec.lastVerifiedAt = new Date().toISOString();
    writeSecurityVault(vault);
    clearTwoFactorFailures(uid);
    return {
      ok: true,
      usedRecoveryCode: true,
      recoveryCodesRemaining: (rec.recoveryCodes || []).filter((c) => !c.used).length,
    };
  }

  const attempts = recordTwoFactorFailure(uid);
  const remainingAttempts = Math.max(0, TWO_FACTOR_MAX_ATTEMPTS - attempts);
  return {
    ok: false,
    error:
      remainingAttempts > 0
        ? `Invalid Authenticator or recovery code. ${remainingAttempts} attempt(s) remaining.`
        : 'Too many failed verification attempts. Verification is temporarily locked for 15 minutes.',
  };
}

export function disableAdminTwoFactor(
  uid: string,
  code: string
): { ok: boolean; error?: string; status?: AdminTwoFactorStatus } {
  const vault = readSecurityVault();
  const rec = vault[uid];
  if (!rec || !rec.enabled || !rec.secretBase32) {
    return { ok: true, status: getAdminTwoFactorStatus(uid) };
  }

  const verified = verifyAdminTwoFactorChallenge(uid, code);
  if (!verified.ok) {
    return { ok: false, error: verified.error || 'Verification code is invalid.' };
  }

  const freshVault = readSecurityVault();
  delete freshVault[uid];
  writeSecurityVault(freshVault);

  return { ok: true, status: getAdminTwoFactorStatus(uid) };
}

export function regenerateAdminRecoveryCodes(
  uid: string,
  totpCode: string
): { ok: boolean; recoveryCodes?: string[]; error?: string } {
  const vault = readSecurityVault();
  const rec = vault[uid];
  if (!rec || !rec.enabled || !rec.secretBase32) {
    return { ok: false, error: 'Two-factor authentication is not enabled.' };
  }

  const totp = verifyTotpCode(rec.secretBase32, totpCode, Date.now(), rec.lastUsedStep);
  if (!totp.valid) {
    return {
      ok: false,
      error: totp.replayed
        ? 'That code was just used. Wait for the next 30-second code and retry.'
        : 'Enter a valid 6-digit Authenticator code to regenerate recovery codes.',
    };
  }

  const { plaintextCodes, hashedRecords } = generateRecoveryCodeBatch(10);
  rec.recoveryCodes = hashedRecords;
  rec.lastVerifiedAt = new Date().toISOString();
  rec.lastUsedStep = totp.matchedStep;
  writeSecurityVault(vault);

  return { ok: true, recoveryCodes: plaintextCodes };
}

// ============================================================================
// ACTIVE ADMIN SESSIONS REGISTRY
// ============================================================================

function readAdminSessions(): AdminSessionRecord[] {
  try {
    if (fs.existsSync(ADMIN_SESSIONS_FILE)) {
      const raw = fs.readFileSync(ADMIN_SESSIONS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as AdminSessionRecord[];
    }
  } catch (err) {
    console.warn('Could not read admin sessions store:', err);
  }
  return [];
}

function writeAdminSessions(sessions: AdminSessionRecord[]): void {
  ensureUploadsDir();
  const trimmed = sessions.slice(0, MAX_TOTAL_SESSIONS);
  fs.writeFileSync(ADMIN_SESSIONS_FILE, JSON.stringify(trimmed, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

export function parseUserAgentSummary(uaRaw: string): {
  browser: string;
  os: string;
  deviceLabel: string;
} {
  const ua = String(uaRaw || '');
  let browser = 'Web Browser';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Google Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Mozilla Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Apple Safari';

  let os = 'Desktop';
  if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  const isMobile = /Mobile|Android|iPhone|iPad/i.test(ua);
  const deviceLabel = `${browser} on ${os}${isMobile ? ' (Mobile)' : ''}`;
  return { browser, os, deviceLabel };
}

export function registerAdminSession(params: {
  uid: string;
  email: string;
  role: AdminRole;
  provider: string;
  userAgent: string;
  ipAddress: string;
  hostOrigin: string;
  existingSessionId?: string;
}): {
  session: AdminSessionRecord;
  isNewSession: boolean;
  twoFactorRequired: boolean;
} {
  const sessions = readAdminSessions();
  const twoFactor = getAdminTwoFactorStatus(params.uid);
  const now = new Date().toISOString();
  const parsedUa = parseUserAgentSummary(params.userAgent);

  if (params.existingSessionId) {
    const existing = sessions.find(
      (s) => s.sessionId === params.existingSessionId && s.uid === params.uid
    );
    if (existing && !existing.revoked) {
      existing.email = params.email;
      existing.role = params.role;
      existing.lastActiveAt = now;
      existing.ipAddress = params.ipAddress || existing.ipAddress;
      existing.hostOrigin = params.hostOrigin || existing.hostOrigin;
      if (!twoFactor.enabled) {
        existing.twoFactorVerified = true;
      }
      writeAdminSessions(sessions);
      return {
        session: existing,
        isNewSession: false,
        twoFactorRequired: twoFactor.enabled && !existing.twoFactorVerified,
      };
    }
  }

  const sessionId = `sess_${crypto.randomBytes(24).toString('hex')}`;
  const created: AdminSessionRecord = {
    sessionId,
    uid: params.uid,
    email: params.email,
    role: params.role,
    provider: params.provider || 'firebase',
    deviceLabel: parsedUa.deviceLabel,
    browser: parsedUa.browser,
    os: parsedUa.os,
    ipAddress: params.ipAddress || 'unknown',
    hostOrigin: params.hostOrigin || '',
    twoFactorVerified: !twoFactor.enabled,
    revoked: false,
    createdAt: now,
    lastActiveAt: now,
  };

  // Keep per-UID session list bounded
  const others = sessions.filter((s) => s.uid !== params.uid);
  const mine = sessions.filter((s) => s.uid === params.uid).slice(0, MAX_SESSIONS_PER_ADMIN - 1);
  writeAdminSessions([created, ...mine, ...others]);

  return {
    session: created,
    isNewSession: true,
    twoFactorRequired: twoFactor.enabled,
  };
}

export function heartbeatAdminSession(
  uid: string,
  sessionId: string
): {
  found: boolean;
  revoked: boolean;
  revokedReason?: string;
  twoFactorRequired: boolean;
  twoFactorVerified: boolean;
  session?: AdminSessionRecord;
} {
  const sessions = readAdminSessions();
  const twoFactor = getAdminTwoFactorStatus(uid);
  const found = sessions.find((s) => s.sessionId === sessionId && s.uid === uid);

  if (!found) {
    return {
      found: false,
      revoked: false,
      twoFactorRequired: twoFactor.enabled,
      twoFactorVerified: !twoFactor.enabled,
    };
  }

  if (found.revoked) {
    return {
      found: true,
      revoked: true,
      revokedReason: found.revokedReason || 'Session was signed out from Security Settings.',
      twoFactorRequired: twoFactor.enabled,
      twoFactorVerified: false,
      session: found,
    };
  }

  found.lastActiveAt = new Date().toISOString();
  if (!twoFactor.enabled) {
    found.twoFactorVerified = true;
  }
  writeAdminSessions(sessions);

  return {
    found: true,
    revoked: false,
    twoFactorRequired: twoFactor.enabled && !found.twoFactorVerified,
    twoFactorVerified: found.twoFactorVerified,
    session: found,
  };
}

export function markSessionTwoFactorVerified(uid: string, sessionId: string): boolean {
  if (!sessionId) return false;
  const sessions = readAdminSessions();
  const found = sessions.find((s) => s.sessionId === sessionId && s.uid === uid && !s.revoked);
  if (!found) return false;
  found.twoFactorVerified = true;
  found.lastActiveAt = new Date().toISOString();
  writeAdminSessions(sessions);
  return true;
}

export function listAdminSessionsForUid(
  uid: string,
  currentSessionId?: string
): AdminSessionRecord[] {
  const sessions = readAdminSessions()
    .filter((s) => s.uid === uid)
    .sort((a, b) => (b.lastActiveAt || b.createdAt).localeCompare(a.lastActiveAt || a.createdAt));

  return sessions.map((s) => ({
    ...s,
    isCurrent: Boolean(currentSessionId && s.sessionId === currentSessionId),
  }));
}

export function revokeAdminSession(
  uid: string,
  targetSessionId: string,
  reason = 'Revoked by administrator'
): { ok: boolean; revokedCount: number } {
  const sessions = readAdminSessions();
  const target = sessions.find((s) => s.sessionId === targetSessionId && s.uid === uid);
  if (!target) return { ok: false, revokedCount: 0 };
  if (target.revoked) return { ok: true, revokedCount: 0 };
  target.revoked = true;
  target.revokedAt = new Date().toISOString();
  target.revokedReason = reason;
  writeAdminSessions(sessions);
  return { ok: true, revokedCount: 1 };
}

export function revokeOtherAdminSessions(
  uid: string,
  keepSessionId?: string,
  reason = 'Signed out other sessions from Account & Security'
): { revokedCount: number } {
  const sessions = readAdminSessions();
  const now = new Date().toISOString();
  let revokedCount = 0;

  for (const s of sessions) {
    if (s.uid !== uid || s.revoked) continue;
    if (keepSessionId && s.sessionId === keepSessionId) continue;
    s.revoked = true;
    s.revokedAt = now;
    s.revokedReason = reason;
    revokedCount += 1;
  }
  if (revokedCount > 0) {
    writeAdminSessions(sessions);
  }
  return { revokedCount };
}

// ============================================================================
// SECURITY NOTIFICATION PREFERENCES & ALERTS
// ============================================================================

export function createDefaultSecurityNotificationPrefs(): AdminSecurityNotificationPrefs {
  return {
    emailChanged: true,
    passwordChanged: true,
    twoFactorChanged: true,
    newLogin: true,
    failedLogin: true,
    sessionsRevoked: true,
    providerChanged: true,
    deliverViaTelegram: true,
    updatedAt: new Date().toISOString(),
  };
}

function readAllSecurityPrefs(): Record<string, AdminSecurityNotificationPrefs> {
  try {
    if (fs.existsSync(SECURITY_PREFS_FILE)) {
      const raw = fs.readFileSync(SECURITY_PREFS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed as Record<string, AdminSecurityNotificationPrefs>;
      }
    }
  } catch {
    // Ignore read error
  }
  return {};
}

export function getAdminSecurityNotificationPrefs(uid: string): AdminSecurityNotificationPrefs {
  const all = readAllSecurityPrefs();
  return all[uid]
    ? { ...createDefaultSecurityNotificationPrefs(), ...all[uid] }
    : createDefaultSecurityNotificationPrefs();
}

export function updateAdminSecurityNotificationPrefs(
  uid: string,
  patch: Partial<AdminSecurityNotificationPrefs>
): AdminSecurityNotificationPrefs {
  const all = readAllSecurityPrefs();
  const current = getAdminSecurityNotificationPrefs(uid);
  const next: AdminSecurityNotificationPrefs = {
    emailChanged: patch.emailChanged ?? current.emailChanged,
    passwordChanged: patch.passwordChanged ?? current.passwordChanged,
    twoFactorChanged: patch.twoFactorChanged ?? current.twoFactorChanged,
    newLogin: patch.newLogin ?? current.newLogin,
    failedLogin: patch.failedLogin ?? current.failedLogin,
    sessionsRevoked: patch.sessionsRevoked ?? current.sessionsRevoked,
    providerChanged: patch.providerChanged ?? current.providerChanged,
    deliverViaTelegram: patch.deliverViaTelegram ?? current.deliverViaTelegram,
    updatedAt: new Date().toISOString(),
  };
  all[uid] = next;
  ensureUploadsDir();
  fs.writeFileSync(SECURITY_PREFS_FILE, JSON.stringify(all, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  return next;
}

export type SecurityAlertEventKey =
  | 'emailChanged'
  | 'passwordChanged'
  | 'twoFactorChanged'
  | 'newLogin'
  | 'failedLogin'
  | 'sessionsRevoked'
  | 'providerChanged';

export async function dispatchAdminSecurityAlert(params: {
  uid: string;
  email: string;
  eventKey: SecurityAlertEventKey;
  title: string;
  summary: string;
  ipAddress?: string;
  deviceLabel?: string;
  forceDeliver?: boolean;
}): Promise<{ deliveredTelegram: boolean }> {
  const prefs = getAdminSecurityNotificationPrefs(params.uid);
  const shouldTrigger = params.forceDeliver || Boolean(prefs[params.eventKey]);
  if (!shouldTrigger) {
    return { deliveredTelegram: false };
  }

  appendAdminNotificationItemOnServer({
    eventType: 'new_customer',
    title: `Security: ${params.title}`,
    message: params.summary,
    targetModule: 'settings',
    targetSubmenu: 'account_security',
  });

  if (!prefs.deliverViaTelegram) {
    return { deliveredTelegram: false };
  }

  const lines = [
    `<b>Event:</b> ${escapeTelegramHtml(params.title)}`,
    `<b>Account:</b> ${escapeTelegramHtml(params.email)}`,
    `<b>Details:</b> ${escapeTelegramHtml(params.summary)}`,
  ];
  if (params.deviceLabel) {
    lines.push(`<b>Device:</b> ${escapeTelegramHtml(params.deviceLabel)}`);
  }
  if (params.ipAddress) {
    lines.push(`<b>IP / Origin:</b> ${escapeTelegramHtml(params.ipAddress)}`);
  }
  lines.push(`<b>Time (UTC):</b> ${escapeTelegramHtml(new Date().toISOString().replace('T', ' ').slice(0, 19))}`);

  const sent = await sendTelegramEventNotification({
    eventType: 'security_alert',
    orderNumber: params.uid.slice(0, 16),
    customerName: params.email,
    headline: `ORLIVA Admin Security Alert: ${params.title}`,
    bodyHtml: lines.join('\n'),
  });

  return { deliveredTelegram: Boolean(sent.ok) };
}

// ============================================================================
// HOSTING MIGRATION READINESS DIAGNOSTICS
// ============================================================================

export function buildHostingMigrationReadiness(params: {
  firebaseProjectId: string;
  firestoreDatabaseId: string;
  authDomain: string;
  currentHost: string;
  uidRoleVerified: boolean;
  uidRoleSource: 'firestore_uid' | 'bootstrap_fallback' | 'none';
  activeRole: AdminRole | 'none';
}): HostingMigrationReadiness {
  const hasEnv = (key: string): boolean => {
    const val = (process.env[key] || '').trim();
    return Boolean(val && val !== 'MY_APP_URL');
  };

  const envChecks: HostingMigrationEnvCheck[] = [
    {
      key: 'APP_URL',
      category: 'Core',
      configured: hasEnv('APP_URL'),
      requiredForProduction: true,
      description: 'Public HTTPS URL of your production domain (e.g. https://orliva.com) for callbacks and links.',
    },
    {
      key: 'SECURITY_ENCRYPTION_KEY',
      category: 'Security',
      configured: hasEnv('SECURITY_ENCRYPTION_KEY'),
      requiredForProduction: true,
      description: '32+ char secret key used to encrypt 2FA authenticator secrets consistently across restarts & hosts.',
    },
    {
      key: 'TELEGRAM_CONFIG_ENCRYPTION_KEY',
      category: 'Telegram',
      configured: hasEnv('TELEGRAM_CONFIG_ENCRYPTION_KEY'),
      requiredForProduction: true,
      description: 'Encryption key for stored Telegram bot credentials when deploying to a new server.',
    },
    {
      key: 'TELEGRAM_BOT_TOKEN',
      category: 'Telegram',
      configured: hasEnv('TELEGRAM_BOT_TOKEN'),
      requiredForProduction: false,
      description: 'Optional env override for your Telegram order & security alert bot token.',
    },
    {
      key: 'GEMINI_API_KEY',
      category: 'AI',
      configured: hasEnv('GEMINI_API_KEY'),
      requiredForProduction: true,
      description: 'Server-side Gemini API key for AI Vision product research and bilingual descriptions.',
    },
    {
      key: 'BKASH_APP_KEY',
      category: 'Payments',
      configured: hasEnv('BKASH_APP_KEY'),
      requiredForProduction: false,
      description: 'Optional official bKash Tokenized Checkout API credentials (if using automated gateway).',
    },
    {
      key: 'STEADFAST_API_KEY',
      category: 'Couriers',
      configured: hasEnv('STEADFAST_API_KEY'),
      requiredForProduction: false,
      description: 'Steadfast Courier live consignment dispatch API credentials.',
    },
  ];

  const authorizedDomainsChecklist = [
    'Firebase Console → Authentication → Settings → Authorized domains: add your production domain (e.g. orliva.com and www.orliva.com).',
    'Firebase Console → Authentication → Sign-in method: ensure Email/Password is Enabled (so independent admin password login works on any host).',
    'Keep the same firebase-applet-config.json projectId and firestoreDatabaseId so all products, orders, customers, and /admins/{uid} roles stay intact.',
    'Set APP_URL, GEMINI_API_KEY, SECURITY_ENCRYPTION_KEY, and TELEGRAM_CONFIG_ENCRYPTION_KEY as server environment variables on your new host.',
    'Deploy firestore.rules and storage.rules to the same Firebase project before switching DNS traffic.',
  ];

  return {
    firebaseProjectId: params.firebaseProjectId,
    firestoreDatabaseId: params.firestoreDatabaseId,
    authDomain: params.authDomain,
    currentHost: params.currentHost,
    uidRoleVerified: params.uidRoleVerified,
    uidRoleSource: params.uidRoleSource,
    activeRole: params.activeRole,
    envChecks,
    authorizedDomainsChecklist,
    generatedAt: new Date().toISOString(),
  };
}
