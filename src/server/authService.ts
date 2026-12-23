import crypto from 'crypto';
import QRCode from 'qrcode';
import type { Request, Response } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import type { AdminRole } from '../types/orliva.ts';
import {
  executeSql,
  fromMysqlDateTime,
  mysqlDateTime,
  queryOne,
  queryRows,
  withMysqlTransaction,
} from './mysqlDb.ts';
import {
  buildOtpAuthUri,
  computeTotpCode,
  generateRecoveryCodeBatch,
  generateTotpSecret,
  parseUserAgentSummary,
  verifyTotpCode,
} from './adminSecurityService.ts';

export const SESSION_COOKIE_NAME = 'orliva_session';
export const CSRF_COOKIE_NAME = 'orliva_csrf';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

const VALID_ROLES = new Set<AdminRole>([
  'super_admin',
  'order_manager',
  'inventory_manager',
  'accountant',
  'customer_support',
]);

// ============================================================================
// CRYPTOGRAPHIC HELPERS (scrypt, SHA-256, AES-256-GCM, CSRF, Cookies)
// ============================================================================

export function getAuthEncryptionSecret(): Buffer {
  const raw =
    (process.env.SESSION_SECRET || '').trim() ||
    (process.env.SECURITY_ENCRYPTION_KEY || '').trim() ||
    (process.env.PAYMENT_CANCEL_TOKEN_SECRET || '').trim();
  if (raw) {
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }
  // Ephemeral fallback ONLY when unset (tests / dev) — hosting readiness warns if SESSION_SECRET missing
  if (!ephemeralFallbackSecret) {
    ephemeralFallbackSecret = crypto.randomBytes(32);
  }
  return ephemeralFallbackSecret;
}

let ephemeralFallbackSecret: Buffer | null = null;

export function hashTokenSha256(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export async function hashPasswordScrypt(password: string): Promise<{ salt: string; hash: string }> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return { salt, hash: derived.toString('hex') };
}

export async function verifyPasswordScrypt(
  password: string,
  salt: string | null | undefined,
  expectedHashHex: string | null | undefined
): Promise<boolean> {
  if (!password || !salt || !expectedHashHex || !/^[a-f0-9]+$/i.test(expectedHashHex)) {
    return false;
  }
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  const expectedBuf = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function encryptSmallPayload(plaintext: string): string {
  const key = getAuthEncryptionSecret();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
  });
}

export function decryptSmallPayload(envelopeJson: string | null | undefined): string | null {
  if (!envelopeJson) return null;
  try {
    const parsed = JSON.parse(envelopeJson) as { v?: number; iv?: string; tag?: string; ct?: string };
    if (!parsed || parsed.v !== 1 || !parsed.iv || !parsed.tag || !parsed.ct) return null;
    const key = getAuthEncryptionSecret();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parsed.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
    const out = Buffer.concat([
      decipher.update(Buffer.from(parsed.ct, 'base64')),
      decipher.final(),
    ]);
    return out.toString('utf8');
  } catch {
    return null;
  }
}

export function parseCookies(req: Request): Record<string, string> {
  const header = String(req.headers.cookie || '');
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[name] = decodeURIComponent(rawVal);
    } catch {
      out[name] = rawVal;
    }
  }
  return out;
}

function isRequestHttps(req: Request): boolean {
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return Boolean(req.secure || fwdProto === 'https');
}

export function setAuthCookies(
  req: Request,
  res: Response,
  sessionToken: string,
  csrfToken: string,
  maxAgeMs: number
): void {
  const https = isRequestHttps(req);
  const crossSiteIframe = String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site';
  const sameSiteAttr = https && crossSiteIframe ? 'None; Partitioned' : 'Lax';
  const secureAttr = https ? '; Secure' : '';
  const maxAgeSec = Math.max(60, Math.floor(maxAgeMs / 1000));

  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken)}; Path=/; HttpOnly; SameSite=${sameSiteAttr}${secureAttr}; Max-Age=${maxAgeSec}`,
    `${CSRF_COOKIE_NAME}=${encodeURIComponent(csrfToken)}; Path=/; SameSite=${sameSiteAttr}${secureAttr}; Max-Age=${maxAgeSec}`,
  ]);
}

export function clearAuthCookies(req: Request, res: Response): void {
  const https = isRequestHttps(req);
  const crossSiteIframe = String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site';
  const sameSiteAttr = https && crossSiteIframe ? 'None; Partitioned' : 'Lax';
  const secureAttr = https ? '; Secure' : '';
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=${sameSiteAttr}${secureAttr}; Max-Age=0`,
    `${CSRF_COOKIE_NAME}=; Path=/; SameSite=${sameSiteAttr}${secureAttr}; Max-Age=0`,
  ]);
}

// ============================================================================
// LOGIN RATE LIMITING
// ============================================================================

const loginAttemptBuckets = new Map<string, { failed: number; resetAt: number }>();

export function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const bucket = loginAttemptBuckets.get(key);
  if (!bucket || now > bucket.resetAt) return { allowed: true };
  if (bucket.failed >= LOGIN_MAX_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function recordLoginAttemptFailure(key: string): void {
  const now = Date.now();
  const bucket = loginAttemptBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    loginAttemptBuckets.set(key, { failed: 1, resetAt: now + LOGIN_LOCKOUT_MS });
  } else {
    bucket.failed += 1;
  }
}

export function clearLoginAttemptFailures(key: string): void {
  loginAttemptBuckets.delete(key);
}

// ============================================================================
// MYSQL SESSION & USER TYPES
// ============================================================================

export interface MysqlAuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  userType: 'customer' | 'staff';
  emailVerified: boolean;
  adminRole: AdminRole | null;
  adminActive: boolean;
  twoFactorEnabled: boolean;
  twoFactorVerified: boolean;
  sessionId: string;
  csrfToken: string;
}

interface SessionLookupRow extends RowDataPacket {
  session_id: string;
  user_id: string;
  csrf_token: string;
  role: string | null;
  auth_scope: 'customer' | 'admin';
  two_factor_verified: number;
  revoked: number;
  expires_at: string | Date;
  email: string;
  full_name: string;
  phone: string | null;
  user_type: 'customer' | 'staff';
  email_verified: number;
  blocked: number;
  admin_role: string | null;
  admin_active: number | null;
  two_factor_enabled: number | null;
}

function extractClientIp(req: Request): string {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return (fwd || req.ip || req.socket.remoteAddress || 'unknown').slice(0, 80);
}

export async function recordLoginHistoryMysql(params: {
  uid: string;
  email: string;
  displayName: string;
  role: string;
  status: 'success' | 'denied' | '2fa_failed' | 'revoked';
  provider?: string;
  twoFactorUsed?: boolean;
  ipAddress?: string;
  eventType?: string;
  userAgent?: string;
}): Promise<void> {
  try {
    await executeSql(
      `INSERT INTO login_history
        (id, uid, email, display_name, role, status, provider, two_factor_used, ip_address, event_type, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `lh-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        params.uid,
        params.email,
        params.displayName,
        params.role,
        params.status,
        params.provider || 'mysql_password',
        params.twoFactorUsed ? 1 : 0,
        params.ipAddress || '',
        params.eventType || 'login',
        (params.userAgent || '').slice(0, 500),
        mysqlDateTime(),
      ]
    );
  } catch (err) {
    console.warn('Could not write MySQL login_history:', err);
  }
}

export async function appendAuditLogMysql(params: {
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetCollection: string;
  targetId: string;
  details?: string;
  ipAddress?: string;
}): Promise<void> {
  try {
    await executeSql(
      `INSERT INTO audit_logs
        (id, actor_uid, actor_email, actor_role, action, target_collection, target_id, details, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `aud-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        params.actorUid,
        params.actorEmail,
        params.actorRole,
        params.action,
        params.targetCollection,
        params.targetId,
        params.details || null,
        params.ipAddress || null,
        mysqlDateTime(),
      ]
    );
  } catch (err) {
    console.warn('Could not write MySQL audit_logs:', err);
  }
}

async function createSessionRow(params: {
  userId: string;
  role: AdminRole | null;
  authScope: 'customer' | 'admin';
  twoFactorVerified: boolean;
  req: Request;
}): Promise<{ sessionId: string; sessionToken: string; csrfToken: string; ttlMs: number }> {
  const sessionId = `sess-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const sessionToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashTokenSha256(sessionToken);
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const ttlMs = params.authScope === 'admin' ? ADMIN_SESSION_TTL_MS : SESSION_TTL_MS;
  const expiresAt = mysqlDateTime(new Date(Date.now() + ttlMs));
  const ua = parseUserAgentSummary(String(params.req.headers['user-agent'] || ''));
  const ip = extractClientIp(params.req);
  const hostOrigin = String(params.req.headers.origin || params.req.get('host') || '').slice(0, 200);

  await executeSql(
    `INSERT INTO auth_sessions
      (session_id, user_id, token_hash, csrf_token, role, auth_scope, two_factor_verified, device_label, browser, os, ip_address, host_origin, revoked, expires_at, last_active_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    [
      sessionId,
      params.userId,
      tokenHash,
      csrfToken,
      params.role,
      params.authScope,
      params.twoFactorVerified ? 1 : 0,
      ua.deviceLabel,
      ua.browser,
      ua.os,
      ip,
      hostOrigin,
      expiresAt,
      mysqlDateTime(),
      mysqlDateTime(),
    ]
  );

  return { sessionId, sessionToken, csrfToken, ttlMs };
}

export async function resolveMysqlSessionFromRequest(
  req: Request
): Promise<MysqlAuthenticatedUser | null> {
  const cookies = parseCookies(req);
  const rawToken = cookies[SESSION_COOKIE_NAME] || '';
  if (!rawToken || rawToken.length < 32) return null;

  const tokenHash = hashTokenSha256(rawToken);
  const row = await queryOne<SessionLookupRow>(
    `SELECT
        s.session_id, s.user_id, s.csrf_token, s.role, s.auth_scope,
        s.two_factor_verified, s.revoked, s.expires_at,
        u.email, u.full_name, u.phone, u.user_type, u.email_verified, u.blocked,
        a.role AS admin_role, a.active AS admin_active,
        t.enabled AS two_factor_enabled
      FROM auth_sessions s
      INNER JOIN users u ON u.id = s.user_id
      LEFT JOIN admins a ON a.user_id = u.id
      LEFT JOIN two_factor_auth t ON t.user_id = u.id
      WHERE s.token_hash = ?
      LIMIT 1`,
    [tokenHash]
  );

  if (!row || row.revoked === 1 || row.blocked === 1) return null;
  const expiresMs = new Date(fromMysqlDateTime(row.expires_at)).getTime();
  if (!Number.isFinite(expiresMs) || Date.now() > expiresMs) {
    return null;
  }

  // Non-blocking heartbeat update
  void executeSql('UPDATE auth_sessions SET last_active_at = ? WHERE session_id = ?', [
    mysqlDateTime(),
    row.session_id,
  ]).catch(() => {});

  const adminRole =
    row.admin_active === 1 && row.admin_role && VALID_ROLES.has(row.admin_role as AdminRole)
      ? (row.admin_role as AdminRole)
      : null;

  return {
    id: row.user_id,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone || '',
    userType: row.user_type,
    emailVerified: row.email_verified === 1,
    adminRole,
    adminActive: row.admin_active === 1,
    twoFactorEnabled: row.two_factor_enabled === 1,
    twoFactorVerified: row.two_factor_verified === 1,
    sessionId: row.session_id,
    csrfToken: row.csrf_token,
  };
}

export function verifyCsrfForSession(req: Request, user: MysqlAuthenticatedUser): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const headerToken = String(req.headers['x-csrf-token'] || '');
  const cookies = parseCookies(req);
  const cookieToken = cookies[CSRF_COOKIE_NAME] || '';
  if (!headerToken || !cookieToken) return false;
  const a = Buffer.from(headerToken, 'utf8');
  const b = Buffer.from(user.csrfToken, 'utf8');
  const c = Buffer.from(cookieToken, 'utf8');
  if (a.length !== b.length || b.length !== c.length) return false;
  return crypto.timingSafeEqual(a, b) && crypto.timingSafeEqual(b, c);
}

// ============================================================================
// CUSTOMER REGISTRATION & LOGIN
// ============================================================================

export async function registerCustomerMysql(
  req: Request,
  res: Response,
  payload: { email?: unknown; password?: unknown; fullName?: unknown; phone?: unknown }
): Promise<{ ok: true; user: MysqlAuthenticatedUser } | { ok: false; status: number; error: string }> {
  const email = String(payload.email || '').trim().toLowerCase();
  const password = String(payload.password || '');
  const fullName = String(payload.fullName || '').trim();
  const phone = String(payload.phone || '').trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, status: 400, error: 'Please enter a valid email address.' };
  }
  if (fullName.length < 2) {
    return { ok: false, status: 400, error: 'Full name must be at least 2 characters.' };
  }
  if (password.length < 8) {
    return { ok: false, status: 400, error: 'Password must be at least 8 characters long.' };
  }

  const existing = await queryOne<RowDataPacket>('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
  if (existing) {
    return { ok: false, status: 409, error: 'An account with this email already exists.' };
  }

  const userId = `usr-${Date.now()}-${crypto.randomBytes(5).toString('hex')}`;
  const { salt, hash } = await hashPasswordScrypt(password);
  const nowSql = mysqlDateTime();

  await executeSql(
    `INSERT INTO users
      (id, email, phone, full_name, password_hash, password_salt, password_algo, password_claim_required, email_verified, user_type, customer_type, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'scrypt-v1', 0, 1, 'customer', 'new', ?, ?)`,
    [userId, email, phone || null, fullName, hash, salt, nowSql, nowSql]
  );

  const session = await createSessionRow({
    userId,
    role: null,
    authScope: 'customer',
    twoFactorVerified: true,
    req,
  });
  setAuthCookies(req, res, session.sessionToken, session.csrfToken, session.ttlMs);

  return {
    ok: true,
    user: {
      id: userId,
      email,
      fullName,
      phone,
      userType: 'customer',
      emailVerified: true,
      adminRole: null,
      adminActive: false,
      twoFactorEnabled: false,
      twoFactorVerified: true,
      sessionId: session.sessionId,
      csrfToken: session.csrfToken,
    },
  };
}

export async function loginCustomerMysql(
  req: Request,
  res: Response,
  payload: { email?: unknown; password?: unknown }
): Promise<
  | { ok: true; user: MysqlAuthenticatedUser }
  | { ok: false; status: number; code?: string; error: string }
> {
  const email = String(payload.email || '').trim().toLowerCase();
  const password = String(payload.password || '');
  const ip = extractClientIp(req);
  const rateKey = `cust:${ip}:${email}`;

  const rl = checkLoginRateLimit(rateKey);
  if (!rl.allowed) {
    return {
      ok: false,
      status: 429,
      error: `Too many failed login attempts. Try again in ${rl.retryAfterSec || 60} seconds.`,
    };
  }

  if (!email || !password) {
    return { ok: false, status: 400, error: 'Email and password are required.' };
  }

  interface UserLoginRow extends RowDataPacket {
    id: string;
    email: string;
    phone: string | null;
    full_name: string;
    password_hash: string | null;
    password_salt: string | null;
    password_claim_required: number;
    blocked: number;
    user_type: 'customer' | 'staff';
  }

  const user = await queryOne<UserLoginRow>(
    `SELECT id, email, phone, full_name, password_hash, password_salt, password_claim_required, blocked, user_type
       FROM users WHERE email = ? LIMIT 1`,
    [email]
  );

  if (!user) {
    recordLoginAttemptFailure(rateKey);
    return { ok: false, status: 401, error: 'Invalid email address or password.' };
  }
  if (user.blocked === 1) {
    return { ok: false, status: 403, error: 'This account has been suspended. Contact ORLIVA support.' };
  }
  if (user.password_claim_required === 1 || !user.password_hash || !user.password_salt) {
    return {
      ok: false,
      status: 409,
      code: 'PASSWORD_CLAIM_REQUIRED',
      error:
        'Your migrated account needs an independent password setup first. Use "Forgot / Claim Password" below to set your password securely.',
    };
  }

  const valid = await verifyPasswordScrypt(password, user.password_salt, user.password_hash);
  if (!valid) {
    recordLoginAttemptFailure(rateKey);
    return { ok: false, status: 401, error: 'Invalid email address or password.' };
  }

  clearLoginAttemptFailures(rateKey);
  const session = await createSessionRow({
    userId: user.id,
    role: null,
    authScope: 'customer',
    twoFactorVerified: true,
    req,
  });
  setAuthCookies(req, res, session.sessionToken, session.csrfToken, session.ttlMs);

  return {
    ok: true,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      phone: user.phone || '',
      userType: user.user_type,
      emailVerified: true,
      adminRole: null,
      adminActive: false,
      twoFactorEnabled: false,
      twoFactorVerified: true,
      sessionId: session.sessionId,
      csrfToken: session.csrfToken,
    },
  };
}

// ============================================================================
// ADMIN AUTHENTICATION, ONE-TIME SUPER ADMIN BOOTSTRAP & 2FA
// ============================================================================

export async function getAdminBootstrapStatusMysql(): Promise<{
  needsBootstrap: boolean;
  migratedClaimEmail?: string;
  requiresBootstrapToken: boolean;
}> {
  interface CountRow extends RowDataPacket {
    cnt: number;
  }
  const activeWithPassword = await queryOne<CountRow>(
    `SELECT COUNT(*) AS cnt
       FROM admins a
       INNER JOIN users u ON u.id = a.user_id
       WHERE a.active = 1 AND u.password_hash IS NOT NULL AND u.password_claim_required = 0`
  );
  const activeCount = Number(activeWithPassword?.cnt || 0);
  if (activeCount > 0) {
    return {
      needsBootstrap: false,
      requiresBootstrapToken: Boolean((process.env.ADMIN_BOOTSTRAP_TOKEN || '').trim()),
    };
  }

  interface PendingAdminRow extends RowDataPacket {
    email: string;
  }
  const pendingAdmin = await queryOne<PendingAdminRow>(
    `SELECT email FROM admins WHERE active = 1 AND role = 'super_admin' LIMIT 1`
  );
  return {
    needsBootstrap: true,
    migratedClaimEmail: pendingAdmin?.email,
    requiresBootstrapToken: Boolean((process.env.ADMIN_BOOTSTRAP_TOKEN || '').trim()),
  };
}

export async function claimInitialSuperAdminMysql(
  req: Request,
  res: Response,
  payload: {
    email?: unknown;
    password?: unknown;
    displayName?: unknown;
    bootstrapToken?: unknown;
  }
): Promise<{ ok: true; user: MysqlAuthenticatedUser } | { ok: false; status: number; error: string }> {
  const status = await getAdminBootstrapStatusMysql();
  if (!status.needsBootstrap) {
    return {
      ok: false,
      status: 403,
      error: 'Initial Super Admin setup has already been completed and permanently locked.',
    };
  }

  const configuredToken = (process.env.ADMIN_BOOTSTRAP_TOKEN || '').trim();
  if (configuredToken) {
    const submitted = String(payload.bootstrapToken || '').trim();
    const a = Buffer.from(submitted, 'utf8');
    const b = Buffer.from(configuredToken, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, status: 403, error: 'Invalid ADMIN_BOOTSTRAP_TOKEN.' };
    }
  }

  const email = String(payload.email || status.migratedClaimEmail || '').trim().toLowerCase();
  const password = String(payload.password || '');
  const displayName = String(payload.displayName || 'ORLIVA Super Admin').trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, status: 400, error: 'Valid Super Admin email address is required.' };
  }
  if (password.length < 10) {
    return {
      ok: false,
      status: 400,
      error: 'Super Admin password must be at least 10 characters long.',
    };
  }

  const { salt, hash } = await hashPasswordScrypt(password);
  const nowSql = mysqlDateTime();

  const userId = await withMysqlTransaction(async (conn) => {
    const [existingUsers] = await conn.query<RowDataPacket[]>(
      'SELECT id FROM users WHERE email = ? LIMIT 1 FOR UPDATE',
      [email]
    );
    const uid =
      existingUsers[0]?.id ? String(existingUsers[0].id) : `adm-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    if (existingUsers[0]?.id) {
      await conn.execute(
        `UPDATE users
            SET full_name = ?, password_hash = ?, password_salt = ?, password_algo = 'scrypt-v1',
                password_claim_required = 0, email_verified = 1, user_type = 'staff', blocked = 0, updated_at = ?
          WHERE id = ?`,
        [displayName, hash, salt, nowSql, uid]
      );
    } else {
      await conn.execute(
        `INSERT INTO users
          (id, email, full_name, password_hash, password_salt, password_algo, password_claim_required, email_verified, user_type, customer_type, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'scrypt-v1', 0, 1, 'staff', 'vip', ?, ?)`,
        [uid, email, displayName, hash, salt, nowSql, nowSql]
      );
    }

    await conn.execute(
      `INSERT INTO admins (id, user_id, email, display_name, role, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'super_admin', 1, ?, ?)
       ON DUPLICATE KEY UPDATE email = VALUES(email), display_name = VALUES(display_name), role = 'super_admin', active = 1, updated_at = VALUES(updated_at)`,
      [uid, uid, email, displayName, nowSql, nowSql]
    );

    return uid;
  });

  await appendAuditLogMysql({
    actorUid: userId,
    actorEmail: email,
    actorRole: 'super_admin',
    action: 'Completed one-time Super Admin independent password setup',
    targetCollection: 'admins',
    targetId: userId,
    ipAddress: extractClientIp(req),
  });

  const session = await createSessionRow({
    userId,
    role: 'super_admin',
    authScope: 'admin',
    twoFactorVerified: true,
    req,
  });
  setAuthCookies(req, res, session.sessionToken, session.csrfToken, session.ttlMs);

  return {
    ok: true,
    user: {
      id: userId,
      email,
      fullName: displayName,
      phone: '',
      userType: 'staff',
      emailVerified: true,
      adminRole: 'super_admin',
      adminActive: true,
      twoFactorEnabled: false,
      twoFactorVerified: true,
      sessionId: session.sessionId,
      csrfToken: session.csrfToken,
    },
  };
}

export async function loginAdminMysql(
  req: Request,
  res: Response,
  payload: { email?: unknown; password?: unknown }
): Promise<
  | { ok: true; user: MysqlAuthenticatedUser; twoFactorRequired: boolean }
  | { ok: false; status: number; code?: string; error: string }
> {
  const email = String(payload.email || '').trim().toLowerCase();
  const password = String(payload.password || '');
  const ip = extractClientIp(req);
  const ua = String(req.headers['user-agent'] || '');
  const rateKey = `admin:${ip}:${email}`;

  const rl = checkLoginRateLimit(rateKey);
  if (!rl.allowed) {
    return {
      ok: false,
      status: 429,
      error: `Too many failed admin login attempts. Wait ${rl.retryAfterSec || 60} seconds before retrying.`,
    };
  }

  if (!email || !password) {
    return { ok: false, status: 400, error: 'Admin email and password are required.' };
  }

  interface AdminLoginRow extends RowDataPacket {
    id: string;
    email: string;
    full_name: string;
    phone: string | null;
    password_hash: string | null;
    password_salt: string | null;
    password_claim_required: number;
    blocked: number;
    role: AdminRole;
    active: number;
    two_factor_enabled: number | null;
  }

  const row = await queryOne<AdminLoginRow>(
    `SELECT u.id, u.email, u.full_name, u.phone, u.password_hash, u.password_salt, u.password_claim_required, u.blocked,
            a.role, a.active, t.enabled AS two_factor_enabled
       FROM admins a
       INNER JOIN users u ON u.id = a.user_id
       LEFT JOIN two_factor_auth t ON t.user_id = u.id
       WHERE a.email = ?
       LIMIT 1`,
    [email]
  );

  if (!row || row.active !== 1 || row.blocked === 1) {
    recordLoginAttemptFailure(rateKey);
    await recordLoginHistoryMysql({
      uid: row?.id || 'unknown',
      email,
      displayName: row?.full_name || email,
      role: row?.role || 'unauthorized',
      status: 'denied',
      ipAddress: ip,
      userAgent: ua,
      eventType: 'admin_login_denied',
    });
    return { ok: false, status: 401, error: 'Invalid admin credentials or inactive staff account.' };
  }

  if (row.password_claim_required === 1 || !row.password_hash || !row.password_salt) {
    return {
      ok: false,
      status: 409,
      code: 'ADMIN_PASSWORD_CLAIM_REQUIRED',
      error:
        'This migrated admin account has not set an independent password yet. Complete Super Admin setup or use Password Reset.',
    };
  }

  const valid = await verifyPasswordScrypt(password, row.password_salt, row.password_hash);
  if (!valid) {
    recordLoginAttemptFailure(rateKey);
    await recordLoginHistoryMysql({
      uid: row.id,
      email: row.email,
      displayName: row.full_name,
      role: row.role,
      status: 'denied',
      ipAddress: ip,
      userAgent: ua,
      eventType: 'admin_bad_password',
    });
    return { ok: false, status: 401, error: 'Invalid admin credentials.' };
  }

  clearLoginAttemptFailures(rateKey);
  const tfaEnabled = row.two_factor_enabled === 1;
  const session = await createSessionRow({
    userId: row.id,
    role: row.role,
    authScope: 'admin',
    twoFactorVerified: !tfaEnabled,
    req,
  });
  setAuthCookies(req, res, session.sessionToken, session.csrfToken, session.ttlMs);

  await recordLoginHistoryMysql({
    uid: row.id,
    email: row.email,
    displayName: row.full_name,
    role: row.role,
    status: 'success',
    twoFactorUsed: tfaEnabled,
    ipAddress: ip,
    userAgent: ua,
    eventType: tfaEnabled ? 'admin_login_pending_2fa' : 'admin_login',
  });

  return {
    ok: true,
    twoFactorRequired: tfaEnabled,
    user: {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      phone: row.phone || '',
      userType: 'staff',
      emailVerified: true,
      adminRole: row.role,
      adminActive: true,
      twoFactorEnabled: tfaEnabled,
      twoFactorVerified: !tfaEnabled,
      sessionId: session.sessionId,
      csrfToken: session.csrfToken,
    },
  };
}

// ============================================================================
// MYSQL TOTP 2FA ENROLLMENT, CHALLENGE & RECOVERY CODES
// ============================================================================

interface TwoFactorRow extends RowDataPacket {
  user_id: string;
  enabled: number;
  encrypted_secret_json: string | null;
  pending_secret_json: string | null;
  recovery_codes_json: string | null;
  last_used_step: number | null;
  enrolled_at: string | Date | null;
  last_verified_at: string | Date | null;
}

interface RecoveryRecord {
  id: string;
  salt: string;
  hash: string;
  used: boolean;
  usedAt?: string;
}

export async function getMysqlTwoFactorStatus(userId: string) {
  const row = await queryOne<TwoFactorRow>('SELECT * FROM two_factor_auth WHERE user_id = ? LIMIT 1', [
    userId,
  ]);
  const codes: RecoveryRecord[] = row?.recovery_codes_json
    ? (JSON.parse(row.recovery_codes_json) as RecoveryRecord[])
    : [];
  return {
    enabled: row?.enabled === 1,
    method: row?.enabled === 1 ? ('totp' as const) : ('none' as const),
    enrolledAt: row?.enrolled_at ? fromMysqlDateTime(row.enrolled_at) : undefined,
    lastVerifiedAt: row?.last_verified_at ? fromMysqlDateTime(row.last_verified_at) : undefined,
    recoveryCodesRemaining: codes.filter((c) => !c.used).length,
    pendingSetup: Boolean(row?.pending_secret_json),
  };
}

export async function beginMysqlTwoFactorSetup(userId: string, email: string) {
  const secretBase32 = generateTotpSecret();
  const formattedKey = secretBase32.match(/.{1,4}/g)?.join(' ') || secretBase32;
  const otpAuthUri = buildOtpAuthUri(email, secretBase32);
  const qrCodeDataUrl = await QRCode.toDataURL(otpAuthUri, { width: 220, margin: 1 });
  const encryptedPending = encryptSmallPayload(secretBase32);

  await executeSql(
    `INSERT INTO two_factor_auth (user_id, enabled, method, pending_secret_json, updated_at)
     VALUES (?, 0, 'totp', ?, ?)
     ON DUPLICATE KEY UPDATE pending_secret_json = VALUES(pending_secret_json), updated_at = VALUES(updated_at)`,
    [userId, encryptedPending, mysqlDateTime()]
  );

  return { formattedKey, otpAuthUri, qrCodeDataUrl };
}

export async function enableMysqlTwoFactor(userId: string, sessionId: string, code: string) {
  const row = await queryOne<TwoFactorRow>('SELECT * FROM two_factor_auth WHERE user_id = ? LIMIT 1', [
    userId,
  ]);
  const pendingSecret = decryptSmallPayload(row?.pending_secret_json);
  if (!pendingSecret) {
    return { ok: false as const, error: '2FA setup session expired. Click Setup 2FA again.' };
  }
  const verify = verifyTotpCode(pendingSecret, code);
  if (!verify.valid) {
    return { ok: false as const, error: 'Invalid 6-digit Authenticator code.' };
  }

  const batch = generateRecoveryCodeBatch(10);
  const encryptedSecret = encryptSmallPayload(pendingSecret);
  const nowSql = mysqlDateTime();

  await withMysqlTransaction(async (conn) => {
    await conn.execute(
      `UPDATE two_factor_auth
          SET enabled = 1, method = 'totp', encrypted_secret_json = ?, pending_secret_json = NULL,
              recovery_codes_json = ?, last_used_step = ?, enrolled_at = ?, last_verified_at = ?, updated_at = ?
        WHERE user_id = ?`,
      [
        encryptedSecret,
        JSON.stringify(batch.hashedRecords),
        verify.matchedStep ?? null,
        nowSql,
        nowSql,
        nowSql,
        userId,
      ]
    );
    await conn.execute('UPDATE admins SET two_factor_enabled = 1, updated_at = ? WHERE user_id = ?', [
      nowSql,
      userId,
    ]);
    if (sessionId) {
      await conn.execute('UPDATE auth_sessions SET two_factor_verified = 1 WHERE session_id = ?', [
        sessionId,
      ]);
    }
  });

  return { ok: true as const, recoveryCodes: batch.plaintextCodes };
}

export async function verifyMysqlTwoFactorChallenge(userId: string, sessionId: string, code: string) {
  const row = await queryOne<TwoFactorRow>('SELECT * FROM two_factor_auth WHERE user_id = ? LIMIT 1', [
    userId,
  ]);
  if (!row || row.enabled !== 1) {
    await executeSql('UPDATE auth_sessions SET two_factor_verified = 1 WHERE session_id = ?', [sessionId]);
    return { ok: true as const, usedRecoveryCode: false, recoveryCodesRemaining: 0 };
  }

  const secret = decryptSmallPayload(row.encrypted_secret_json);
  const normalizedCode = code.trim();
  const recoveryRecords: RecoveryRecord[] = row.recovery_codes_json
    ? (JSON.parse(row.recovery_codes_json) as RecoveryRecord[])
    : [];

  if (secret && /^\d{6}$/.test(normalizedCode.replace(/\s+/g, ''))) {
    const check = verifyTotpCode(secret, normalizedCode, Date.now(), row.last_used_step ?? undefined);
    if (check.valid) {
      const nowSql = mysqlDateTime();
      await executeSql(
        'UPDATE two_factor_auth SET last_used_step = ?, last_verified_at = ? WHERE user_id = ?',
        [check.matchedStep ?? null, nowSql, userId]
      );
      await executeSql('UPDATE auth_sessions SET two_factor_verified = 1 WHERE session_id = ?', [sessionId]);
      return {
        ok: true as const,
        usedRecoveryCode: false,
        recoveryCodesRemaining: recoveryRecords.filter((c) => !c.used).length,
      };
    }
  }

  // Try recovery code
  const stripped = normalizedCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (stripped.length === 8) {
    for (const rec of recoveryRecords) {
      if (rec.used) continue;
      const derived = crypto.scryptSync(stripped, rec.salt, 32);
      const expected = Buffer.from(rec.hash, 'hex');
      if (derived.length === expected.length && crypto.timingSafeEqual(derived, expected)) {
        rec.used = true;
        rec.usedAt = new Date().toISOString();
        await executeSql(
          'UPDATE two_factor_auth SET recovery_codes_json = ?, last_verified_at = ? WHERE user_id = ?',
          [JSON.stringify(recoveryRecords), mysqlDateTime(), userId]
        );
        await executeSql('UPDATE auth_sessions SET two_factor_verified = 1 WHERE session_id = ?', [sessionId]);
        return {
          ok: true as const,
          usedRecoveryCode: true,
          recoveryCodesRemaining: recoveryRecords.filter((c) => !c.used).length,
        };
      }
    }
  }

  return { ok: false as const, error: 'Invalid or expired 2FA verification code.' };
}

export async function disableMysqlTwoFactor(userId: string, code: string) {
  const row = await queryOne<TwoFactorRow>('SELECT * FROM two_factor_auth WHERE user_id = ? LIMIT 1', [
    userId,
  ]);
  if (!row || row.enabled !== 1) return { ok: true as const };
  const secret = decryptSmallPayload(row.encrypted_secret_json);
  if (!secret) return { ok: false as const, error: '2FA secret unavailable.' };
  const check = verifyTotpCode(secret, code, Date.now(), row.last_used_step ?? undefined);
  if (!check.valid) return { ok: false as const, error: 'Current 2FA code is required to disable 2FA.' };

  const nowSql = mysqlDateTime();
  await withMysqlTransaction(async (conn) => {
    await conn.execute(
      `UPDATE two_factor_auth
          SET enabled = 0, method = 'none', encrypted_secret_json = NULL, pending_secret_json = NULL, recovery_codes_json = NULL, updated_at = ?
        WHERE user_id = ?`,
      [nowSql, userId]
    );
    await conn.execute('UPDATE admins SET two_factor_enabled = 0, updated_at = ? WHERE user_id = ?', [
      nowSql,
      userId,
    ]);
  });
  return { ok: true as const };
}

export async function regenerateMysqlRecoveryCodes(userId: string, code: string) {
  const row = await queryOne<TwoFactorRow>('SELECT * FROM two_factor_auth WHERE user_id = ? LIMIT 1', [
    userId,
  ]);
  if (!row || row.enabled !== 1) return { ok: false as const, error: '2FA is not enabled.' };
  const secret = decryptSmallPayload(row.encrypted_secret_json);
  if (!secret) return { ok: false as const, error: '2FA secret unavailable.' };
  const check = verifyTotpCode(secret, code, Date.now(), row.last_used_step ?? undefined);
  if (!check.valid) return { ok: false as const, error: 'Valid 6-digit 2FA code required.' };

  const batch = generateRecoveryCodeBatch(10);
  await executeSql('UPDATE two_factor_auth SET recovery_codes_json = ?, updated_at = ? WHERE user_id = ?', [
    JSON.stringify(batch.hashedRecords),
    mysqlDateTime(),
    userId,
  ]);
  return { ok: true as const, recoveryCodes: batch.plaintextCodes };
}

// ============================================================================
// PASSWORD CHANGE, PASSWORD RESET TOKENS & SESSION MANAGEMENT
// ============================================================================

export async function changePasswordMysql(params: {
  userId: string;
  currentPassword: string;
  newPassword: string;
  minLength: number;
  revokeOtherSessions: boolean;
  currentSessionId: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (params.newPassword.length < params.minLength) {
    return {
      ok: false,
      status: 400,
      error: `New password must be at least ${params.minLength} characters long.`,
    };
  }
  interface PassRow extends RowDataPacket {
    password_hash: string | null;
    password_salt: string | null;
  }
  const row = await queryOne<PassRow>('SELECT password_hash, password_salt FROM users WHERE id = ? LIMIT 1', [
    params.userId,
  ]);
  if (!row) return { ok: false, status: 404, error: 'Account not found.' };

  if (row.password_hash && row.password_salt) {
    const ok = await verifyPasswordScrypt(params.currentPassword, row.password_salt, row.password_hash);
    if (!ok) {
      return { ok: false, status: 401, error: 'Current password is incorrect.' };
    }
  }

  const { salt, hash } = await hashPasswordScrypt(params.newPassword);
  const nowSql = mysqlDateTime();
  await executeSql(
    `UPDATE users SET password_hash = ?, password_salt = ?, password_algo = 'scrypt-v1', password_claim_required = 0, updated_at = ? WHERE id = ?`,
    [hash, salt, nowSql, params.userId]
  );

  if (params.revokeOtherSessions && params.currentSessionId) {
    await executeSql(
      `UPDATE auth_sessions SET revoked = 1, revoked_at = ?, revoked_reason = 'password_changed'
        WHERE user_id = ? AND session_id <> ? AND revoked = 0`,
      [nowSql, params.userId, params.currentSessionId]
    );
  }

  return { ok: true };
}

export async function createPasswordResetTokenMysql(params: {
  email: string;
  ipAddress?: string;
  purpose?: 'password_reset' | 'migrated_account_claim';
}): Promise<{
  created: boolean;
  userId?: string;
  rawToken?: string;
  expiresAt?: string;
}> {
  const email = params.email.trim().toLowerCase();
  if (!email) return { created: false };

  interface URow extends RowDataPacket {
    id: string;
    password_claim_required: number;
  }
  const user = await queryOne<URow>(
    'SELECT id, password_claim_required FROM users WHERE email = ? AND blocked = 0 LIMIT 1',
    [email]
  );
  if (!user) return { created: false };

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashTokenSha256(rawToken);
  const expiresAtIso = new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString();

  await executeSql(
    `INSERT INTO password_reset_tokens (id, user_id, email, token_hash, purpose, expires_at, requested_ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      `prt-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      user.id,
      email,
      tokenHash,
      params.purpose || (user.password_claim_required === 1 ? 'migrated_account_claim' : 'password_reset'),
      mysqlDateTime(expiresAtIso),
      params.ipAddress || null,
      mysqlDateTime(),
    ]
  );

  return { created: true, userId: user.id, rawToken, expiresAt: expiresAtIso };
}

export async function consumePasswordResetTokenMysql(params: {
  rawToken: string;
  newPassword: string;
}): Promise<{ ok: true; email: string } | { ok: false; status: number; error: string }> {
  const token = params.rawToken.trim();
  if (!token || token.length < 32) {
    return { ok: false, status: 400, error: 'Invalid password reset token.' };
  }
  if (params.newPassword.length < 8) {
    return { ok: false, status: 400, error: 'New password must be at least 8 characters long.' };
  }

  const tokenHash = hashTokenSha256(token);
  interface TokenRow extends RowDataPacket {
    id: string;
    user_id: string;
    email: string;
    expires_at: string | Date;
    used_at: string | Date | null;
    user_type: 'customer' | 'staff';
  }

  const row = await queryOne<TokenRow>(
    `SELECT prt.id, prt.user_id, prt.email, prt.expires_at, prt.used_at, u.user_type
       FROM password_reset_tokens prt
       INNER JOIN users u ON u.id = prt.user_id
       WHERE prt.token_hash = ?
       LIMIT 1`,
    [tokenHash]
  );

  if (!row || row.used_at) {
    return { ok: false, status: 400, error: 'Password reset token is invalid or has already been used.' };
  }
  const expMs = new Date(fromMysqlDateTime(row.expires_at)).getTime();
  if (!Number.isFinite(expMs) || Date.now() > expMs) {
    return { ok: false, status: 400, error: 'Password reset token has expired. Request a new link.' };
  }
  if (row.user_type === 'staff' && params.newPassword.length < 10) {
    return { ok: false, status: 400, error: 'Admin accounts require at least 10 characters.' };
  }

  const { salt, hash } = await hashPasswordScrypt(params.newPassword);
  const nowSql = mysqlDateTime();

  await withMysqlTransaction(async (conn) => {
    await conn.execute(
      `UPDATE users SET password_hash = ?, password_salt = ?, password_algo = 'scrypt-v1', password_claim_required = 0, updated_at = ? WHERE id = ?`,
      [hash, salt, nowSql, row.user_id]
    );
    await conn.execute('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?', [nowSql, row.id]);
    await conn.execute(
      `UPDATE auth_sessions SET revoked = 1, revoked_at = ?, revoked_reason = 'password_reset' WHERE user_id = ? AND revoked = 0`,
      [nowSql, row.user_id]
    );
  });

  return { ok: true, email: row.email };
}

export async function listSessionsForUserMysql(userId: string, currentSessionId?: string) {
  const rows = await queryRows<RowDataPacket>(
    `SELECT session_id, user_id, role, device_label, browser, os, ip_address, host_origin,
            two_factor_verified, revoked, revoked_at, revoked_reason, created_at, last_active_at
       FROM auth_sessions
      WHERE user_id = ?
      ORDER BY created_at DESC
      LIMIT 25`,
    [userId]
  );

  return rows.map((r) => ({
    sessionId: String(r.session_id),
    uid: String(r.user_id),
    email: '',
    role: (r.role || 'customer_support') as AdminRole,
    provider: 'mysql_session',
    deviceLabel: String(r.device_label || 'Browser'),
    browser: String(r.browser || 'Unknown'),
    os: String(r.os || 'Unknown'),
    ipAddress: String(r.ip_address || 'unknown'),
    hostOrigin: String(r.host_origin || ''),
    twoFactorVerified: r.two_factor_verified === 1,
    revoked: r.revoked === 1,
    revokedAt: r.revoked_at ? fromMysqlDateTime(r.revoked_at) : undefined,
    revokedReason: r.revoked_reason ? String(r.revoked_reason) : undefined,
    createdAt: fromMysqlDateTime(r.created_at),
    lastActiveAt: fromMysqlDateTime(r.last_active_at),
    isCurrent: Boolean(currentSessionId && String(r.session_id) === currentSessionId),
  }));
}

export async function revokeSessionMysql(params: {
  userId: string;
  sessionId?: string;
  revokeAll?: boolean;
  revokeAllOthers?: boolean;
  currentSessionId?: string;
  reason?: string;
}): Promise<number> {
  const nowSql = mysqlDateTime();
  const reason = params.reason || 'user_revoked';
  if (params.revokeAll) {
    const res = await executeSql(
      `UPDATE auth_sessions SET revoked = 1, revoked_at = ?, revoked_reason = ? WHERE user_id = ? AND revoked = 0`,
      [nowSql, reason, params.userId]
    );
    return res.affectedRows || 0;
  }
  if (params.revokeAllOthers && params.currentSessionId) {
    const res = await executeSql(
      `UPDATE auth_sessions SET revoked = 1, revoked_at = ?, revoked_reason = ? WHERE user_id = ? AND session_id <> ? AND revoked = 0`,
      [nowSql, reason, params.userId, params.currentSessionId]
    );
    return res.affectedRows || 0;
  }
  if (params.sessionId) {
    const res = await executeSql(
      `UPDATE auth_sessions SET revoked = 1, revoked_at = ?, revoked_reason = ? WHERE user_id = ? AND session_id = ? AND revoked = 0`,
      [nowSql, reason, params.userId, params.sessionId]
    );
    return res.affectedRows || 0;
  }
  return 0;
}

export function buildTotpSmokeCheck(secretBase32: string): string {
  return computeTotpCode(secretBase32, Math.floor(Date.now() / 1000 / 30));
}
