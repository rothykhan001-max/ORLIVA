import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { TelegramNotificationRecord, TelegramNotificationStatus } from '../types/orliva.ts';
import type { PersistedOrderRecord } from './orderService.ts';
import { getOrlivaDataDir } from './dataDir.ts';

const UPLOADS_DIR = getOrlivaDataDir();
const ENCRYPTED_CONFIG_FILE = path.resolve(UPLOADS_DIR, 'telegram_config.enc.json');
const MASTER_KEY_FILE = path.resolve(UPLOADS_DIR, '.telegram_master.key');
const NOTIFICATIONS_LOG_FILE = path.resolve(UPLOADS_DIR, 'telegram_notifications.json');
const OUTBOX_FILE = path.resolve(UPLOADS_DIR, 'telegram_outbox.json');

export const DEFAULT_TELEGRAM_CHAT_ID = '9138502085';
const MAX_NOTIFICATION_RECORDS = 250;
const MAX_OUTBOX_RECORDS = 300;
const MAX_OUTBOX_ATTEMPTS = 5;
const RETRY_BACKOFF_MS = [15_000, 60_000, 180_000, 600_000];
const TEST_MESSAGE_TEXT =
  'ORLIVA Telegram Notification Test Successful! Your order alert system is connected.';

interface StoredTelegramSecrets {
  enabled: boolean;
  botToken: string;
  chatId: string;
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

interface InternalTelegramLogEntry extends TelegramNotificationRecord {
  retryText?: string;
}

export interface PublicTelegramSettings {
  enabled: boolean;
  chatId: string;
  tokenConfigured: boolean;
  maskedToken: string;
  envTokenConfigured: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

let inMemoryFallbackMasterKey: Buffer | null = null;

function ensureUploadsDir(): void {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function getEncryptionKey(): Buffer {
  const envKey = (process.env.TELEGRAM_CONFIG_ENCRYPTION_KEY || '').trim();
  if (envKey) {
    return crypto.createHash('sha256').update(envKey, 'utf8').digest();
  }

  try {
    ensureUploadsDir();
    if (fs.existsSync(MASTER_KEY_FILE)) {
      const hex = fs.readFileSync(MASTER_KEY_FILE, 'utf8').trim();
      if (/^[a-f0-9]{64}$/i.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(MASTER_KEY_FILE, generated.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    if (!inMemoryFallbackMasterKey) {
      inMemoryFallbackMasterKey = crypto.randomBytes(32);
    }
    return inMemoryFallbackMasterKey;
  }
}

function encryptSecrets(payload: StoredTelegramSecrets, updatedBy: string): EncryptedConfigEnvelope {
  const key = getEncryptionKey();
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
    updatedBy: updatedBy || 'admin',
  };
}

function decryptEnvelope(envelope: EncryptedConfigEnvelope): StoredTelegramSecrets | null {
  try {
    const key = getEncryptionKey();
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as Partial<StoredTelegramSecrets>;

    return {
      enabled: Boolean(parsed.enabled),
      botToken: typeof parsed.botToken === 'string' ? parsed.botToken.trim() : '',
      chatId: typeof parsed.chatId === 'string' ? parsed.chatId.trim() : '',
    };
  } catch {
    return null;
  }
}

function readStoredConfig(): {
  secrets: StoredTelegramSecrets;
  updatedAt?: string;
  updatedBy?: string;
} {
  try {
    if (fs.existsSync(ENCRYPTED_CONFIG_FILE)) {
      const raw = fs.readFileSync(ENCRYPTED_CONFIG_FILE, 'utf8');
      const envelope = JSON.parse(raw) as EncryptedConfigEnvelope;
      if (envelope && envelope.version === 1 && envelope.alg === 'aes-256-gcm') {
        const secrets = decryptEnvelope(envelope);
        if (secrets) {
          return {
            secrets,
            updatedAt: envelope.updatedAt,
            updatedBy: envelope.updatedBy,
          };
        }
      }
    }
  } catch {
    // Ignore unreadable config and fall back to defaults/env
  }

  return {
    secrets: {
      enabled: false,
      botToken: '',
      chatId: '',
    },
  };
}

function writeStoredConfig(secrets: StoredTelegramSecrets, updatedBy: string): EncryptedConfigEnvelope {
  ensureUploadsDir();
  const envelope = encryptSecrets(secrets, updatedBy);
  fs.writeFileSync(ENCRYPTED_CONFIG_FILE, JSON.stringify(envelope, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  return envelope;
}

export function isValidTelegramBotToken(token: string): boolean {
  return /^\d{5,20}:[A-Za-z0-9_-]{20,100}$/.test(token.trim());
}

export function isValidTelegramChatId(chatId: string): boolean {
  const trimmed = chatId.trim();
  return /^-?\d{5,20}$/.test(trimmed) || /^@[A-Za-z0-9_]{5,64}$/.test(trimmed);
}

export function maskBotToken(token: string): string {
  const clean = token.trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••••••';
  return `••••••••${clean.slice(-4)}`;
}

export function maskChatId(chatId: string): string {
  const clean = chatId.trim();
  if (!clean) return '—';
  if (clean.startsWith('@')) {
    if (clean.length <= 5) return `${clean.slice(0, 2)}•••`;
    return `${clean.slice(0, 3)}••••${clean.slice(-2)}`;
  }
  if (clean.length <= 4) return '••••';
  return `${clean.slice(0, 2)}••••${clean.slice(-4)}`;
}

export function sanitizeTelegramErrorMessage(rawMessage: string, botToken?: string): string {
  let msg = String(rawMessage || 'Telegram Bot API request failed.').trim();
  if (botToken && botToken.trim()) {
    msg = msg.split(botToken.trim()).join('[REDACTED]');
  }
  msg = msg.replace(/bot\d{5,20}:[A-Za-z0-9_-]{10,120}/gi, 'bot[REDACTED]');
  msg = msg.replace(/\d{5,20}:[A-Za-z0-9_-]{20,120}/g, '[REDACTED]');
  return msg.slice(0, 300);
}

function getEnvTelegramCredentials(): { botToken: string; chatId: string } {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (
    process.env.TELEGRAM_CHAT_ID ||
    process.env.ADMIN_TELEGRAM_CHAT_ID ||
    ''
  ).trim();
  return { botToken, chatId };
}

function resolveEffectiveCredentials(): {
  enabled: boolean;
  botToken: string;
  chatId: string;
  envTokenConfigured: boolean;
  updatedAt?: string;
  updatedBy?: string;
} {
  const { secrets, updatedAt, updatedBy } = readStoredConfig();
  const env = getEnvTelegramCredentials();
  const effectiveToken = secrets.botToken || env.botToken;
  const effectiveChatId = secrets.chatId || env.chatId || DEFAULT_TELEGRAM_CHAT_ID;
  const effectiveEnabled = Boolean(secrets.enabled && effectiveToken && effectiveChatId);

  return {
    enabled: effectiveEnabled,
    botToken: effectiveToken,
    chatId: effectiveChatId,
    envTokenConfigured: Boolean(env.botToken),
    updatedAt,
    updatedBy,
  };
}

export function getPublicTelegramSettings(): PublicTelegramSettings {
  const resolved = resolveEffectiveCredentials();
  const tokenConfigured = Boolean(resolved.botToken);

  return {
    enabled: resolved.enabled,
    chatId: resolved.chatId,
    tokenConfigured,
    maskedToken: tokenConfigured ? maskBotToken(resolved.botToken) : '',
    envTokenConfigured: resolved.envTokenConfigured,
    updatedAt: resolved.updatedAt,
    updatedBy: resolved.updatedBy,
  };
}

export function updateTelegramSettings(input: {
  enabled: boolean;
  botToken?: string;
  chatId: string;
  updatedBy: string;
}): { ok: true; settings: PublicTelegramSettings } | { ok: false; status: number; error: string } {
  const desiredEnabled = Boolean(input.enabled);
  const chatId = String(input.chatId || '').trim();
  const submittedToken = typeof input.botToken === 'string' ? input.botToken.trim() : '';

  if (!chatId) {
    return {
      ok: false,
      status: 400,
      error: 'Telegram Chat ID is required.',
    };
  }

  if (!isValidTelegramChatId(chatId)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid Telegram Chat ID. Use a numeric User/Group ID (e.g., 9138502085) or @channel username.',
    };
  }

  if (submittedToken && !isValidTelegramBotToken(submittedToken)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid Telegram Bot Token format. Expected a BotFather token like 123456789:ABCdef...',
    };
  }

  const existing = readStoredConfig().secrets;
  const env = getEnvTelegramCredentials();
  const nextStoredToken = submittedToken || existing.botToken;
  const effectiveToken = nextStoredToken || env.botToken;

  if (desiredEnabled && (!effectiveToken || !chatId)) {
    return {
      ok: false,
      status: 400,
      error: 'Both Telegram Bot Token and Chat ID must be configured before enabling Telegram notifications.',
    };
  }

  writeStoredConfig(
    {
      enabled: desiredEnabled,
      botToken: nextStoredToken,
      chatId,
    },
    input.updatedBy || 'super_admin'
  );

  return {
    ok: true,
    settings: getPublicTelegramSettings(),
  };
}

export function migrateLegacyTelegramTokenIfMissing(input: {
  botToken: string;
  chatId?: string;
  enabled?: boolean;
  updatedBy: string;
}): {
  ok: boolean;
  migrated: boolean;
  alreadyConfigured: boolean;
  settings: PublicTelegramSettings;
  error?: string;
} {
  const submittedToken = String(input.botToken || '').trim();
  const existing = readStoredConfig().secrets;
  const env = getEnvTelegramCredentials();

  if (existing.botToken || env.botToken) {
    return {
      ok: true,
      migrated: false,
      alreadyConfigured: true,
      settings: getPublicTelegramSettings(),
    };
  }

  if (!submittedToken || !isValidTelegramBotToken(submittedToken)) {
    return {
      ok: false,
      migrated: false,
      alreadyConfigured: false,
      settings: getPublicTelegramSettings(),
      error: 'Legacy Telegram bot token is empty or malformed.',
    };
  }

  const candidateChatId = String(input.chatId || '').trim();
  const nextChatId = isValidTelegramChatId(candidateChatId)
    ? candidateChatId
    : existing.chatId || env.chatId || DEFAULT_TELEGRAM_CHAT_ID;

  writeStoredConfig(
    {
      enabled: input.enabled ?? existing.enabled ?? true,
      botToken: submittedToken,
      chatId: nextChatId,
    },
    input.updatedBy || 'super_admin'
  );

  return {
    ok: true,
    migrated: true,
    alreadyConfigured: false,
    settings: getPublicTelegramSettings(),
  };
}

function readInternalLogs(): InternalTelegramLogEntry[] {
  try {
    if (fs.existsSync(NOTIFICATIONS_LOG_FILE)) {
      const raw = fs.readFileSync(NOTIFICATIONS_LOG_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((item) => item && typeof item === 'object' && typeof item.id === 'string');
      }
    }
  } catch {
    // Ignore parse errors
  }
  return [];
}

function writeInternalLogs(entries: InternalTelegramLogEntry[]): void {
  try {
    ensureUploadsDir();
    const bounded = entries.slice(0, MAX_NOTIFICATION_RECORDS);
    fs.writeFileSync(NOTIFICATIONS_LOG_FILE, JSON.stringify(bounded, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch (err) {
    console.error('Failed to persist Telegram notification history:', err);
  }
}

function toPublicRecord(entry: InternalTelegramLogEntry): TelegramNotificationRecord {
  const { retryText: _retryText, ...publicFields } = entry;
  return publicFields;
}

export function listTelegramNotifications(): TelegramNotificationRecord[] {
  return readInternalLogs().map(toPublicRecord);
}

async function dispatchTelegramApiSendMessage(params: {
  botToken: string;
  chatId: string;
  text: string;
}): Promise<{
  ok: boolean;
  messageId?: number;
  errorMessage?: string;
}> {
  try {
    const response = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(params.botToken)}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: params.chatId,
          text: params.text,
          parse_mode: 'HTML',
        }),
        signal: AbortSignal.timeout(12_000),
      }
    );

    const payload = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: { message_id?: number };
      description?: string;
      error_code?: number;
    };

    if (response.ok && payload.ok && typeof payload.result?.message_id === 'number') {
      return {
        ok: true,
        messageId: payload.result.message_id,
      };
    }

    const rawErr =
      payload.description ||
      `Telegram Bot API responded with HTTP ${response.status}.`;
    return {
      ok: false,
      errorMessage: sanitizeTelegramErrorMessage(rawErr, params.botToken),
    };
  } catch (err: unknown) {
    const rawErr = err instanceof Error ? err.message : 'Network error connecting to Telegram Bot API.';
    return {
      ok: false,
      errorMessage: sanitizeTelegramErrorMessage(rawErr, params.botToken),
    };
  }
}

export async function testTelegramConnection(input: {
  botToken?: string;
  chatId?: string;
  actor?: string;
}): Promise<{
  ok: boolean;
  status: number;
  record?: TelegramNotificationRecord;
  messageId?: number;
  error?: string;
}> {
  const resolved = resolveEffectiveCredentials();
  const submittedToken = typeof input.botToken === 'string' ? input.botToken.trim() : '';
  const submittedChatId = typeof input.chatId === 'string' ? input.chatId.trim() : '';

  const tokenToUse = submittedToken || resolved.botToken;
  const chatIdToUse = submittedChatId || resolved.chatId || DEFAULT_TELEGRAM_CHAT_ID;

  if (!tokenToUse) {
    return {
      ok: false,
      status: 400,
      error: 'Telegram Bot Token is not configured. Enter a valid Bot Token before testing.',
    };
  }

  if (submittedToken && !isValidTelegramBotToken(submittedToken)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid Telegram Bot Token format. Expected a BotFather token like 123456789:ABCdef...',
    };
  }

  if (!chatIdToUse || !isValidTelegramChatId(chatIdToUse)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid Telegram Chat ID. Enter a valid numeric Chat ID or @channel username.',
    };
  }

  const dispatch = await dispatchTelegramApiSendMessage({
    botToken: tokenToUse,
    chatId: chatIdToUse,
    text: TEST_MESSAGE_TEXT,
  });

  const status: TelegramNotificationStatus = dispatch.ok ? 'sent' : 'failed';
  const entry: InternalTelegramLogEntry = {
    id: `tg-test-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    orderId: `test-${Date.now()}`,
    orderNumber: 'TEST-CONNECTION',
    customerName: input.actor ? `Admin Test (${input.actor})` : 'Admin Connection Test',
    chatIdMasked: maskChatId(chatIdToUse),
    sentAt: new Date().toISOString(),
    telegramMessageId: dispatch.messageId,
    status,
    errorMessage: dispatch.errorMessage,
    kind: 'test',
    retryText: TEST_MESSAGE_TEXT,
  };

  const logs = readInternalLogs();
  logs.unshift(entry);
  writeInternalLogs(logs);

  const publicRecord = toPublicRecord(entry);

  if (!dispatch.ok) {
    return {
      ok: false,
      status: 502,
      record: publicRecord,
      error: dispatch.errorMessage || 'Telegram Bot API rejected the test message.',
    };
  }

  return {
    ok: true,
    status: 200,
    record: publicRecord,
    messageId: dispatch.messageId,
  };
}

export async function retryTelegramNotification(input: {
  recordId: string;
  actor?: string;
}): Promise<{
  ok: boolean;
  status: number;
  record?: TelegramNotificationRecord;
  error?: string;
}> {
  const recordId = String(input.recordId || '').trim();
  if (!recordId) {
    return { ok: false, status: 400, error: 'Notification record ID is required.' };
  }

  const logs = readInternalLogs();
  const idx = logs.findIndex((item) => item.id === recordId);
  if (idx === -1) {
    return { ok: false, status: 404, error: 'Notification record not found.' };
  }

  const existing = logs[idx];
  if (existing.status === 'sent' && existing.telegramMessageId) {
    return {
      ok: true,
      status: 200,
      record: toPublicRecord(existing),
    };
  }

  const resolved = resolveEffectiveCredentials();

  if (!resolved.botToken) {
    return {
      ok: false,
      status: 400,
      error: 'Telegram Bot Token is not configured on the server.',
    };
  }

  if (!resolved.chatId || !isValidTelegramChatId(resolved.chatId)) {
    return {
      ok: false,
      status: 400,
      error: 'Telegram Chat ID is not configured or invalid.',
    };
  }

  if (existing.kind === 'order' && !resolved.enabled) {
    return {
      ok: false,
      status: 400,
      error: 'Enable Telegram Order Alerts and click Save Settings before retrying order notifications.',
    };
  }

  const messageText = existing.retryText || TEST_MESSAGE_TEXT;
  const dispatch = await dispatchTelegramApiSendMessage({
    botToken: resolved.botToken,
    chatId: resolved.chatId,
    text: messageText,
  });

  const nowIso = new Date().toISOString();
  const updated: InternalTelegramLogEntry = {
    ...existing,
    chatIdMasked: maskChatId(resolved.chatId),
    sentAt: nowIso,
    telegramMessageId: dispatch.ok ? dispatch.messageId : existing.telegramMessageId,
    status: dispatch.ok ? 'sent' : 'failed',
    errorMessage: dispatch.ok ? undefined : dispatch.errorMessage,
  };

  logs[idx] = updated;
  writeInternalLogs(logs);

  // Keep outbox synchronized on manual retry
  const outbox = readOutboxEntries();
  const outIdx = outbox.findIndex((e) => e.orderId === existing.orderId);
  if (outIdx !== -1) {
    outbox[outIdx] = {
      ...outbox[outIdx],
      status: dispatch.ok ? 'sent' : 'failed',
      telegramMessageId: dispatch.ok ? dispatch.messageId : outbox[outIdx].telegramMessageId,
      lastError: dispatch.ok ? undefined : dispatch.errorMessage,
      sentAt: dispatch.ok ? nowIso : outbox[outIdx].sentAt,
      updatedAt: nowIso,
    };
    writeOutboxEntries(outbox);
  }

  const publicRecord = toPublicRecord(updated);
  if (!dispatch.ok) {
    return {
      ok: false,
      status: 502,
      record: publicRecord,
      error: dispatch.errorMessage || 'Retry failed.',
    };
  }

  return {
    ok: true,
    status: 200,
    record: publicRecord,
  };
}

// ===========================================================================
// ORDER ALERT FORMATTING & PERSISTENT NOTIFICATION OUTBOX
// ===========================================================================

interface TelegramOutboxEntry {
  id: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  messageText: string;
  status: 'pending' | 'processing' | 'sent' | 'failed';
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string;
  telegramMessageId?: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
  sentAt?: string;
}

const inFlightOrderIds = new Set<string>();
let outboxWorkerTimer: ReturnType<typeof setInterval> | null = null;

export function escapeTelegramHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatOrderPaymentLabel(order: PersistedOrderRecord): string {
  if (order.paymentDetail) return order.paymentDetail;
  const methodNames: Record<string, string> = {
    cod: 'Cash on Delivery',
    bkash: 'bKash',
    nagad: 'Nagad',
    card: 'Card / SSLCommerz',
    internet_banking: 'Internet Banking',
    mfs_other: 'Mobile Banking',
    online_gateway: 'Online Payment',
  };
  const label = methodNames[order.paymentMethod] || order.paymentMethod.toUpperCase();
  if (order.paymentStatus === 'paid') return `${label} (Paid)`;
  if (order.paymentStatus === 'partially_paid') {
    const advPaid = Number(order.advancePaidAmount ?? order.requiredAdvanceAmount ?? 0);
    const remCod =
      typeof order.remainingCODAmount === 'number'
        ? order.remainingCODAmount
        : Math.max(0, Number(order.totalAmount || 0) - advPaid);
    return `${label} (Partially Paid — Advance ৳${advPaid.toLocaleString()} Paid, Remaining COD ৳${remCod.toLocaleString()})`;
  }
  if (order.paymentStatus === 'pending_verification') {
    if (order.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' || order.advancePaymentRequired) {
      const reqAdv = Number(order.requiredAdvanceAmount ?? order.deliveryCharge ?? 0);
      return `${label} (Advance Delivery ৳${reqAdv.toLocaleString()} Pending Verification)`;
    }
    return `${label} (Pending Verification)`;
  }
  if (order.paymentMethod === 'cod') return `${label} (COD Pending)`;
  return label;
}

export function formatNewOrderTelegramMessage(order: PersistedOrderRecord): string {
  const fullAddressParts = [order.address, order.upazila, order.district]
    .map((p) => String(p || '').trim())
    .filter(Boolean);
  const fullAddress = fullAddressParts.join(', ');

  const itemsLines = order.items
    .map((item) => {
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      return `• ${escapeTelegramHtml(item.name)} × ${qty}`;
    })
    .join('\n');

  const formattedTotal = Number(order.totalAmount || 0).toLocaleString('en-US');

  return [
    '🚨 <b>New Order Alert (ORLIVA BEAUTY)</b>',
    '',
    `<b>Order Number:</b> ${escapeTelegramHtml(order.orderNumber)}`,
    `<b>Customer Name:</b> ${escapeTelegramHtml(order.customerName)}`,
    `<b>Phone Number:</b> ${escapeTelegramHtml(order.phone)}`,
    `<b>Delivery Address:</b> ${escapeTelegramHtml(fullAddress)}`,
    '',
    '<b>Ordered Items:</b>',
    itemsLines,
    '',
    `<b>Total Price:</b> ৳${escapeTelegramHtml(formattedTotal)}`,
    `<b>Payment:</b> ${escapeTelegramHtml(formatOrderPaymentLabel(order))}`,
  ].join('\n');
}

function readOutboxEntries(): TelegramOutboxEntry[] {
  try {
    if (fs.existsSync(OUTBOX_FILE)) {
      const raw = fs.readFileSync(OUTBOX_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item) => item && typeof item === 'object' && typeof item.id === 'string' && typeof item.orderId === 'string'
        ) as TelegramOutboxEntry[];
      }
    }
  } catch {
    // Ignore parse errors
  }
  return [];
}

function writeOutboxEntries(entries: TelegramOutboxEntry[]): void {
  try {
    ensureUploadsDir();
    const bounded = entries.slice(0, MAX_OUTBOX_RECORDS);
    fs.writeFileSync(OUTBOX_FILE, JSON.stringify(bounded, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch (err) {
    console.error('Failed to persist Telegram outbox:', err);
  }
}

function upsertOrderNotificationLog(entry: InternalTelegramLogEntry): void {
  const logs = readInternalLogs();
  const idx = logs.findIndex(
    (item) => item.id === entry.id || (item.kind === 'order' && item.orderId === entry.orderId)
  );
  if (idx !== -1) {
    logs[idx] = { ...logs[idx], ...entry };
  } else {
    logs.unshift(entry);
  }
  writeInternalLogs(logs);
}

function isOrderEligibleForTelegramAlert(order: PersistedOrderRecord): boolean {
  if (order.isSimulated || order.source === 'simulation') return false;
  if (
    order.status === 'awaiting_payment' ||
    order.status === 'payment_failed' ||
    order.status === 'cancelled' ||
    order.status === 'returned'
  ) {
    return false;
  }
  if (
    order.paymentStatus === 'failed' ||
    order.paymentStatus === 'rejected' ||
    order.paymentStatus === 'cancelled' ||
    order.paymentStatus === 'expired'
  ) {
    return false;
  }
  return true;
}

export async function processTelegramOutboxEntry(outboxId: string): Promise<void> {
  const outbox = readOutboxEntries();
  const idx = outbox.findIndex((e) => e.id === outboxId);
  if (idx === -1) return;

  const entry = outbox[idx];
  if (entry.status === 'sent' || entry.status === 'failed') return;
  if (inFlightOrderIds.has(entry.orderId)) return;

  inFlightOrderIds.add(entry.orderId);
  try {
    // Double-check notification log deduplication before sending
    const existingSentLog = readInternalLogs().find(
      (log) =>
        log.kind === 'order' &&
        (log.orderId === entry.orderId || log.orderNumber === entry.orderNumber) &&
        log.status === 'sent' &&
        Boolean(log.telegramMessageId)
    );
    if (existingSentLog) {
      const nowIso = new Date().toISOString();
      const latest = readOutboxEntries();
      const lIdx = latest.findIndex((e) => e.id === outboxId);
      if (lIdx !== -1) {
        latest[lIdx] = {
          ...latest[lIdx],
          status: 'sent',
          telegramMessageId: Number(existingSentLog.telegramMessageId) || undefined,
          sentAt: existingSentLog.sentAt,
          updatedAt: nowIso,
        };
        writeOutboxEntries(latest);
      }
      return;
    }

    const resolved = resolveEffectiveCredentials();
    const nowIso = new Date().toISOString();
    const logId = `tg-ord-${entry.orderId}`;

    if (!resolved.botToken || !resolved.chatId || !isValidTelegramChatId(resolved.chatId)) {
      const errMsg = !resolved.botToken
        ? 'Telegram Bot Token is not configured on the server.'
        : 'Telegram Chat ID is not configured or invalid.';
      const latest = readOutboxEntries();
      const lIdx = latest.findIndex((e) => e.id === outboxId);
      if (lIdx !== -1) {
        latest[lIdx] = {
          ...latest[lIdx],
          status: 'failed',
          attempts: latest[lIdx].attempts + 1,
          lastError: errMsg,
          updatedAt: nowIso,
        };
        writeOutboxEntries(latest);
      }
      upsertOrderNotificationLog({
        id: logId,
        orderId: entry.orderId,
        orderNumber: entry.orderNumber,
        customerName: entry.customerName,
        chatIdMasked: resolved.chatId ? maskChatId(resolved.chatId) : 'Not Configured',
        sentAt: nowIso,
        status: 'failed',
        errorMessage: errMsg,
        kind: 'order',
        retryText: entry.messageText,
      });
      return;
    }

    if (!resolved.enabled) {
      const errMsg = 'Telegram Order Alerts are disabled in Admin Settings.';
      const latest = readOutboxEntries();
      const lIdx = latest.findIndex((e) => e.id === outboxId);
      if (lIdx !== -1) {
        latest[lIdx] = {
          ...latest[lIdx],
          status: 'failed',
          attempts: latest[lIdx].attempts + 1,
          lastError: errMsg,
          updatedAt: nowIso,
        };
        writeOutboxEntries(latest);
      }
      upsertOrderNotificationLog({
        id: logId,
        orderId: entry.orderId,
        orderNumber: entry.orderNumber,
        customerName: entry.customerName,
        chatIdMasked: maskChatId(resolved.chatId),
        sentAt: nowIso,
        status: 'failed',
        errorMessage: errMsg,
        kind: 'order',
        retryText: entry.messageText,
      });
      return;
    }

    const dispatch = await dispatchTelegramApiSendMessage({
      botToken: resolved.botToken,
      chatId: resolved.chatId,
      text: entry.messageText,
    });

    const finishedIso = new Date().toISOString();
    const latest = readOutboxEntries();
    const lIdx = latest.findIndex((e) => e.id === outboxId);

    if (dispatch.ok && dispatch.messageId) {
      if (lIdx !== -1) {
        latest[lIdx] = {
          ...latest[lIdx],
          status: 'sent',
          attempts: latest[lIdx].attempts + 1,
          telegramMessageId: dispatch.messageId,
          lastError: undefined,
          sentAt: finishedIso,
          updatedAt: finishedIso,
        };
        writeOutboxEntries(latest);
      }

      upsertOrderNotificationLog({
        id: logId,
        orderId: entry.orderId,
        orderNumber: entry.orderNumber,
        customerName: entry.customerName,
        chatIdMasked: maskChatId(resolved.chatId),
        sentAt: finishedIso,
        telegramMessageId: dispatch.messageId,
        status: 'sent',
        errorMessage: undefined,
        kind: 'order',
        retryText: entry.messageText,
      });
      return;
    }

    // Dispatch failed — schedule automatic retry if attempts remain, and log failed status with real error
    const nextAttempt = (lIdx !== -1 ? latest[lIdx].attempts : entry.attempts) + 1;
    const maxAttempts = lIdx !== -1 ? latest[lIdx].maxAttempts : entry.maxAttempts;
    const exhausted = nextAttempt >= maxAttempts;
    const backoffDelay =
      RETRY_BACKOFF_MS[Math.min(nextAttempt - 1, RETRY_BACKOFF_MS.length - 1)] || 600_000;
    const nextRetryIso = new Date(Date.now() + backoffDelay).toISOString();

    if (lIdx !== -1) {
      latest[lIdx] = {
        ...latest[lIdx],
        status: exhausted ? 'failed' : 'pending',
        attempts: nextAttempt,
        nextRetryAt: nextRetryIso,
        lastError: dispatch.errorMessage,
        updatedAt: finishedIso,
      };
      writeOutboxEntries(latest);
    }

    upsertOrderNotificationLog({
      id: logId,
      orderId: entry.orderId,
      orderNumber: entry.orderNumber,
      customerName: entry.customerName,
      chatIdMasked: maskChatId(resolved.chatId),
      sentAt: finishedIso,
      status: 'failed',
      errorMessage: dispatch.errorMessage || 'Telegram Bot API request failed.',
      kind: 'order',
      retryText: entry.messageText,
    });
  } catch (err) {
    console.error('Telegram outbox dispatch error:', err);
  } finally {
    inFlightOrderIds.delete(entry.orderId);
  }
}

export function enqueueOrderTelegramNotification(order: PersistedOrderRecord): {
  queued: boolean;
  reason?: string;
} {
  if (!isOrderEligibleForTelegramAlert(order)) {
    return {
      queued: false,
      reason: order.isSimulated ? 'Simulated order skipped.' : 'Order status does not trigger alert.',
    };
  }

  // Deduplicate against outbox & historical logs by orderId and orderNumber
  const outbox = readOutboxEntries();
  const existingOutbox = outbox.find(
    (e) =>
      (e.orderId === order.id || e.orderNumber === order.orderNumber) &&
      (e.status === 'sent' || e.status === 'pending' || e.status === 'processing')
  );
  if (existingOutbox) {
    return { queued: false, reason: 'Notification already queued or sent for this order.' };
  }

  const existingSentLog = readInternalLogs().find(
    (log) =>
      log.kind === 'order' &&
      (log.orderId === order.id || log.orderNumber === order.orderNumber) &&
      log.status === 'sent'
  );
  if (existingSentLog) {
    return { queued: false, reason: 'Notification already sent for this order.' };
  }

  const resolved = resolveEffectiveCredentials();
  const nowIso = new Date().toISOString();
  const messageText = formatNewOrderTelegramMessage(order);
  const outboxId = `outbox-${order.id}`;

  const outboxEntry: TelegramOutboxEntry = {
    id: outboxId,
    orderId: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    messageText,
    status: 'pending',
    attempts: 0,
    maxAttempts: MAX_OUTBOX_ATTEMPTS,
    nextRetryAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  outbox.unshift(outboxEntry);
  writeOutboxEntries(outbox);

  upsertOrderNotificationLog({
    id: `tg-ord-${order.id}`,
    orderId: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    chatIdMasked: resolved.chatId ? maskChatId(resolved.chatId) : 'Not Configured',
    sentAt: nowIso,
    status: 'pending',
    kind: 'order',
    retryText: messageText,
  });

  // Fire-and-forget background dispatch so checkout never blocks or fails due to Telegram
  setImmediate(() => {
    void processTelegramOutboxEntry(outboxId);
  });

  return { queued: true };
}

export async function processDueTelegramOutboxEntries(): Promise<void> {
  const now = Date.now();
  const due = readOutboxEntries().filter(
    (e) => e.status === 'pending' && Date.parse(e.nextRetryAt || '0') <= now
  );
  for (const entry of due) {
    await processTelegramOutboxEntry(entry.id);
  }
}

export function startTelegramOutboxWorker(): void {
  if (outboxWorkerTimer) return;
  outboxWorkerTimer = setInterval(() => {
    void processDueTelegramOutboxEntries();
  }, 15_000);
  if (typeof outboxWorkerTimer.unref === 'function') {
    outboxWorkerTimer.unref();
  }
  // Sweep any leftover pending entries shortly after startup
  setTimeout(() => {
    void processDueTelegramOutboxEntries();
  }, 2_000).unref();
}

export async function sendTelegramEventNotification(input: {
  eventType: string;
  orderNumber: string;
  customerName: string;
  headline: string;
  bodyHtml: string;
}): Promise<{ ok: boolean; record?: TelegramNotificationRecord; error?: string }> {
  const resolved = resolveEffectiveCredentials();
  const nowIso = new Date().toISOString();
  const fullHtml = `<b>${escapeTelegramHtml(input.headline)}</b>\n\n${input.bodyHtml}`;
  const entryBase: InternalTelegramLogEntry = {
    id: `tg-evt-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    orderId: `${input.eventType}-${Date.now()}`,
    orderNumber: input.orderNumber || input.eventType.toUpperCase(),
    customerName: input.customerName || 'System Event',
    chatIdMasked: resolved.chatId ? maskChatId(resolved.chatId) : 'Not Configured',
    sentAt: nowIso,
    status: 'failed',
    kind: 'order',
    retryText: fullHtml,
  };

  if (!resolved.enabled || !resolved.botToken || !resolved.chatId) {
    return { ok: false, error: 'Telegram alerts disabled or credentials not configured.' };
  }

  const dispatch = await dispatchTelegramApiSendMessage({
    botToken: resolved.botToken,
    chatId: resolved.chatId,
    text: fullHtml,
  });

  const savedEntry: InternalTelegramLogEntry = {
    ...entryBase,
    status: dispatch.ok ? 'sent' : 'failed',
    telegramMessageId: dispatch.messageId,
    errorMessage: dispatch.errorMessage,
  };

  const logs = readInternalLogs();
  logs.unshift(savedEntry);
  writeInternalLogs(logs);

  return {
    ok: dispatch.ok,
    record: toPublicRecord(savedEntry),
    error: dispatch.errorMessage,
  };
}


