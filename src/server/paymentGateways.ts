import crypto from 'node:crypto';
import type {
  PaymentGatewayId,
  PaymentGatewayRuntimeStatus,
  PaymentGatewaySettings,
  PaymentMethod,
} from '../types/orliva.ts';
import { createDefaultPaymentGatewaySettings, sanitizeGatewayResponse } from '../utils/paymentEngine.ts';
import { integrationsVault } from './integrationsVault.ts';

function getSecret(key: string): string {
  // Check encrypted server vault first (for credentials saved via Admin Panel), falling back to process.env
  switch (key) {
    case 'SSLCOMMERZ_STORE_ID':
      return integrationsVault.getMerchantGatewayCredentials('sslcommerz').credentials.storeId || '';
    case 'SSLCOMMERZ_STORE_PASSWD':
      return integrationsVault.getMerchantGatewayCredentials('sslcommerz').credentials.storePassword || '';
    case 'BKASH_APP_KEY':
      return integrationsVault.getMerchantGatewayCredentials('bkash').credentials.appKey || '';
    case 'BKASH_APP_SECRET':
      return integrationsVault.getMerchantGatewayCredentials('bkash').credentials.appSecret || '';
    case 'BKASH_USERNAME':
      return integrationsVault.getMerchantGatewayCredentials('bkash').credentials.username || '';
    case 'BKASH_PASSWORD':
      return integrationsVault.getMerchantGatewayCredentials('bkash').credentials.password || '';
    case 'NAGAD_MERCHANT_ID':
      return integrationsVault.getMerchantGatewayCredentials('nagad').credentials.merchantId || '';
    case 'NAGAD_MERCHANT_PRIVATE_KEY':
      return integrationsVault.getMerchantGatewayCredentials('nagad').credentials.merchantPrivateKey || '';
    case 'NAGAD_PG_PUBLIC_KEY':
      return integrationsVault.getMerchantGatewayCredentials('nagad').credentials.pgPublicKey || '';
    default:
      return (process.env[key] || '').trim();
  }
}

export function maskIdentifier(value: string): string | undefined {
  const clean = value.trim();
  if (!clean) return undefined;
  if (clean.length <= 4) return '••••';
  return `${clean.slice(0, 3)}•••${clean.slice(-3)}`;
}

const ALLOWED_PAYMENT_HOSTS = new Set([
  'tokenized.sandbox.bka.sh',
  'tokenized.pay.bka.sh',
  'sandbox.mynagad.com',
  'sandbox-ssl.mynagad.com',
  'api.mynagad.com',
  'sandbox.sslcommerz.com',
  'securepay.sslcommerz.com',
]);

export function resolveSafePaymentBaseUrl(envKey: string, fallbackUrl: string): string {
  const candidate = getSecret(envKey) || fallbackUrl;
  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol !== 'https:' && parsed.hostname !== 'sandbox.mynagad.com') ||
      !ALLOWED_PAYMENT_HOSTS.has(parsed.hostname.toLowerCase())
    ) {
      return fallbackUrl;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return fallbackUrl;
  }
}

export interface GatewaySpec {
  id: PaymentGatewayId;
  name: string;
  requiredKeys: string[];
  merchantIdEnv?: string;
  baseUrlEnv?: string;
  sandboxBaseUrl: string;
  productionBaseUrl: string;
  supportedMethods: PaymentMethod[];
  docsUrl: string;
}

export const PAYMENT_GATEWAY_SPECS: Record<PaymentGatewayId, GatewaySpec> = {
  bkash: {
    id: 'bkash',
    name: 'bKash Tokenized Checkout',
    requiredKeys: ['BKASH_APP_KEY', 'BKASH_APP_SECRET', 'BKASH_USERNAME', 'BKASH_PASSWORD'],
    merchantIdEnv: 'BKASH_USERNAME',
    baseUrlEnv: 'BKASH_BASE_URL',
    sandboxBaseUrl: 'https://tokenized.sandbox.bka.sh/v1.2.0-beta',
    productionBaseUrl: 'https://tokenized.pay.bka.sh/v1.2.0-beta',
    supportedMethods: ['bkash'],
    docsUrl: 'https://developer.bka.sh',
  },
  nagad: {
    id: 'nagad',
    name: 'Nagad Merchant API',
    requiredKeys: ['NAGAD_MERCHANT_ID', 'NAGAD_MERCHANT_PRIVATE_KEY', 'NAGAD_PG_PUBLIC_KEY'],
    merchantIdEnv: 'NAGAD_MERCHANT_ID',
    baseUrlEnv: 'NAGAD_BASE_URL',
    sandboxBaseUrl: 'https://sandbox-ssl.mynagad.com/remote-payment-gateway-1.0',
    productionBaseUrl: 'https://api.mynagad.com',
    supportedMethods: ['nagad'],
    docsUrl: 'https://nagad.com.bd',
  },
  sslcommerz: {
    id: 'sslcommerz',
    name: 'SSLCommerz Hosted Gateway',
    requiredKeys: ['SSLCOMMERZ_STORE_ID', 'SSLCOMMERZ_STORE_PASSWD'],
    merchantIdEnv: 'SSLCOMMERZ_STORE_ID',
    baseUrlEnv: 'SSLCOMMERZ_BASE_URL',
    sandboxBaseUrl: 'https://sandbox.sslcommerz.com',
    productionBaseUrl: 'https://securepay.sslcommerz.com',
    supportedMethods: ['card', 'internet_banking', 'mfs_other', 'online_gateway'],
    docsUrl: 'https://developer.sslcommerz.com',
  },
  cod: {
    id: 'cod',
    name: 'Cash on Delivery (COD)',
    requiredKeys: [],
    sandboxBaseUrl: '',
    productionBaseUrl: '',
    supportedMethods: ['cod'],
    docsUrl: '',
  },
};

export function getGatewayMissingKeys(gatewayId: PaymentGatewayId): string[] {
  const spec = PAYMENT_GATEWAY_SPECS[gatewayId];
  return spec.requiredKeys.filter((k) => !getSecret(k));
}

export function isGatewayConfigured(gatewayId: PaymentGatewayId): boolean {
  if (gatewayId === 'cod') return true;
  return getGatewayMissingKeys(gatewayId).length === 0;
}

export function getGatewayBaseUrl(gatewayId: PaymentGatewayId, mode: 'sandbox' | 'production'): string {
  const spec = PAYMENT_GATEWAY_SPECS[gatewayId];
  if (gatewayId === 'cod') return '';
  return mode === 'production' ? spec.productionBaseUrl : spec.sandboxBaseUrl;
}

export function buildPaymentGatewayRuntimeStatuses(
  settings: PaymentGatewaySettings,
  appOrigin: string
): PaymentGatewayRuntimeStatus[] {
  const cleanOrigin = appOrigin.replace(/\/+$/, '');
  const defaults = createDefaultPaymentGatewaySettings(cleanOrigin);
  const ids: PaymentGatewayId[] = ['bkash', 'nagad', 'sslcommerz', 'cod'];

  return ids.map((id) => {
    const spec = PAYMENT_GATEWAY_SPECS[id];
    const cfg = settings.gateways[id] || defaults.gateways[id];
    const missingKeys = getGatewayMissingKeys(id);
    const configured = id === 'cod' ? true : missingKeys.length === 0;
    const mode: 'sandbox' | 'production' =
      id === 'sslcommerz' && getSecret('SSLCOMMERZ_IS_LIVE').toLowerCase() === 'true'
        ? 'production'
        : cfg.mode;

    return {
      id,
      name: spec.name,
      configured,
      enabled: cfg.enabled,
      mode,
      statusLabel:
        id === 'cod'
          ? 'Cash on Delivery Active'
          : configured
            ? 'Configured'
            : 'Payment Gateway Not Configured',
      requiredKeys: spec.requiredKeys,
      missingKeys,
      merchantIdMasked: spec.merchantIdEnv ? maskIdentifier(getSecret(spec.merchantIdEnv)) : undefined,
      supportedMethods: spec.supportedMethods,
      callbackUrl: id === 'cod' ? 'N/A' : `${cleanOrigin}/api/payments/callback/${id}`,
      webhookUrl: id === 'cod' ? 'N/A' : `${cleanOrigin}/api/payments/ipn/${id}`,
      baseUrl: getGatewayBaseUrl(id, mode) || undefined,
      docsUrl: spec.docsUrl || undefined,
    };
  });
}

/**
 * Official SSLCommerz IPN / Callback MD5 verification per SSLCommerz documentation:
 * Computes MD5(sorted key=value pairs from verify_key + store_passwd=MD5(storePasswd))
 * and compares in constant time against verify_sign.
 */
export function verifySslCommerzIpnSignature(
  payload: Record<string, unknown>,
  storePasswd: string
): boolean {
  const verifySign = String(payload.verify_sign || '').trim().toLowerCase();
  const verifyKey = String(payload.verify_key || '').trim();
  if (!verifySign || !verifyKey || !storePasswd) return false;

  const keys = verifyKey
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  if (keys.length === 0) return false;

  const hashedPasswd = crypto.createHash('md5').update(storePasswd, 'utf8').digest('hex');
  const pairs: Record<string, string> = { store_passwd: hashedPasswd };
  for (const key of keys) {
    pairs[key] = payload[key] !== undefined && payload[key] !== null ? String(payload[key]) : '';
  }

  const sortedKeys = Object.keys(pairs).sort();
  const hashString = sortedKeys.map((k) => `${k}=${pairs[k]}&`).join('');
  const computed = crypto.createHash('md5').update(hashString, 'utf8').digest('hex').toLowerCase();

  try {
    const a = Buffer.from(computed, 'hex');
    const b = Buffer.from(verifySign, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export interface GatewaySessionInitParams {
  gatewayId: Exclude<PaymentGatewayId, 'cod'>;
  mode: 'sandbox' | 'production';
  method: PaymentMethod;
  paymentId: string;
  merchantInvoice: string;
  orderNumber: string;
  amount: number;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerAddress: string;
  customerDistrict: string;
  appOrigin: string;
}

export interface GatewaySessionInitResult {
  ok: boolean;
  configured: boolean;
  gatewayUrl?: string;
  gatewayReference?: string;
  rawResponse?: Record<string, unknown>;
  error?: string;
}

export interface GatewayVerifyResult {
  ok: boolean;
  verifiedByGateway: boolean;
  gatewayStatus: string;
  transactionId?: string;
  gatewayReference?: string;
  verifiedAmount?: number;
  currency?: string;
  merchantInvoice?: string;
  rawGatewayResponse?: Record<string, unknown>;
  error?: string;
}

// --- 1. bKash Official Tokenized Checkout API ---

async function grantBkashToken(baseUrl: string): Promise<{ ok: boolean; idToken?: string; error?: string }> {
  try {
    const resp = await fetch(`${baseUrl}/tokenized/checkout/token/grant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        username: getSecret('BKASH_USERNAME'),
        password: getSecret('BKASH_PASSWORD'),
      },
      body: JSON.stringify({
        app_key: getSecret('BKASH_APP_KEY'),
        app_secret: getSecret('BKASH_APP_SECRET'),
      }),
    });
    const data = (await resp.json()) as { id_token?: string; statusMessage?: string; msg?: string };
    if (!resp.ok || !data.id_token) {
      return {
        ok: false,
        error: data.statusMessage || data.msg || `bKash token grant failed (HTTP ${resp.status}).`,
      };
    }
    return { ok: true, idToken: data.id_token };
  } catch {
    return { ok: false, error: 'Unable to reach official bKash Tokenized Checkout API.' };
  }
}

async function initiateBkashSession(params: GatewaySessionInitParams): Promise<GatewaySessionInitResult> {
  const baseUrl = getGatewayBaseUrl('bkash', params.mode);
  const tokenRes = await grantBkashToken(baseUrl);
  if (!tokenRes.ok || !tokenRes.idToken) {
    return { ok: false, configured: true, error: tokenRes.error };
  }

  const callbackURL = `${params.appOrigin.replace(/\/+$/, '')}/api/payments/callback/bkash?paymentId=${encodeURIComponent(params.paymentId)}`;
  try {
    const resp = await fetch(`${baseUrl}/tokenized/checkout/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: tokenRes.idToken,
        'X-APP-Key': getSecret('BKASH_APP_KEY'),
      },
      body: JSON.stringify({
        mode: '0011',
        payerReference: params.customerPhone.replace(/[^\d]/g, '').slice(0, 15) || 'ORLIVA',
        callbackURL,
        amount: params.amount.toFixed(2),
        currency: 'BDT',
        intent: 'sale',
        merchantInvoiceNumber: params.merchantInvoice,
      }),
    });
    const data = (await resp.json()) as {
      paymentID?: string;
      bkashURL?: string;
      statusCode?: string;
      statusMessage?: string;
    };
    if (!resp.ok || !data.bkashURL || !data.paymentID) {
      return {
        ok: false,
        configured: true,
        error: data.statusMessage || `bKash payment creation failed (HTTP ${resp.status}).`,
        rawResponse: sanitizeGatewayResponse(data),
      };
    }
    return {
      ok: true,
      configured: true,
      gatewayUrl: data.bkashURL,
      gatewayReference: data.paymentID,
      rawResponse: sanitizeGatewayResponse(data),
    };
  } catch {
    return { ok: false, configured: true, error: 'Failed to create bKash checkout session.' };
  }
}

export async function verifyBkashPayment(
  bkashPaymentId: string,
  mode: 'sandbox' | 'production'
): Promise<GatewayVerifyResult> {
  if (!isGatewayConfigured('bkash')) {
    return {
      ok: false,
      verifiedByGateway: false,
      gatewayStatus: 'NOT_CONFIGURED',
      error: 'Payment Gateway Not Configured.',
    };
  }
  const baseUrl = getGatewayBaseUrl('bkash', mode);
  const tokenRes = await grantBkashToken(baseUrl);
  if (!tokenRes.ok || !tokenRes.idToken) {
    return {
      ok: false,
      verifiedByGateway: false,
      gatewayStatus: 'AUTH_FAILED',
      error: tokenRes.error,
    };
  }

  try {
    // 1. Execute payment on bKash server
    const execResp = await fetch(`${baseUrl}/tokenized/checkout/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: tokenRes.idToken,
        'X-APP-Key': getSecret('BKASH_APP_KEY'),
      },
      body: JSON.stringify({ paymentID: bkashPaymentId }),
    });
    let data = (await execResp.json()) as {
      paymentID?: string;
      trxID?: string;
      transactionStatus?: string;
      amount?: string | number;
      currency?: string;
      merchantInvoiceNumber?: string;
      statusCode?: string;
      statusMessage?: string;
    };

    // 2. If execute already ran or timed out, verify via official Query Payment Status API
    if (!data.trxID || String(data.transactionStatus || '').toLowerCase() !== 'completed') {
      const queryResp = await fetch(`${baseUrl}/tokenized/checkout/payment/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: tokenRes.idToken,
          'X-APP-Key': getSecret('BKASH_APP_KEY'),
        },
        body: JSON.stringify({ paymentID: bkashPaymentId }),
      });
      if (queryResp.ok) {
        data = (await queryResp.json()) as typeof data;
      }
    }

    const status = String(data.transactionStatus || data.statusMessage || 'FAILED');
    return {
      ok: true,
      verifiedByGateway: true,
      gatewayStatus: status,
      transactionId: data.trxID,
      gatewayReference: data.paymentID || bkashPaymentId,
      verifiedAmount: data.amount !== undefined ? Number(data.amount) : undefined,
      currency: data.currency || 'BDT',
      merchantInvoice: data.merchantInvoiceNumber,
      rawGatewayResponse: sanitizeGatewayResponse(data),
    };
  } catch {
    return {
      ok: false,
      verifiedByGateway: false,
      gatewayStatus: 'VERIFY_ERROR',
      error: 'Unable to verify transaction with official bKash API.',
    };
  }
}

// --- 2. Nagad Official Merchant Checkout API ---

function formatPemKey(raw: string, type: 'PUBLIC' | 'PRIVATE'): string {
  const cleaned = raw.replace(/\\n/g, '\n').trim();
  if (cleaned.includes('BEGIN ')) return cleaned;
  const header = type === 'PUBLIC' ? '-----BEGIN PUBLIC KEY-----' : '-----BEGIN PRIVATE KEY-----';
  const footer = type === 'PUBLIC' ? '-----END PUBLIC KEY-----' : '-----END PRIVATE KEY-----';
  return `${header}\n${cleaned}\n${footer}`;
}

function nagadEncryptWithPublicKey(plainText: string, pgPublicKey: string): string {
  const key = formatPemKey(pgPublicKey, 'PUBLIC');
  return crypto
    .publicEncrypt({ key, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(plainText, 'utf8'))
    .toString('base64');
}

function nagadDecryptWithPrivateKey(cipherBase64: string, merchantPrivateKey: string): string {
  const key = formatPemKey(merchantPrivateKey, 'PRIVATE');
  return crypto
    .privateDecrypt({ key, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(cipherBase64, 'base64'))
    .toString('utf8');
}

function nagadSignWithPrivateKey(plainText: string, merchantPrivateKey: string): string {
  const key = formatPemKey(merchantPrivateKey, 'PRIVATE');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(plainText, 'utf8');
  signer.end();
  return signer.sign(key, 'base64');
}

async function initiateNagadSession(params: GatewaySessionInitParams): Promise<GatewaySessionInitResult> {
  const baseUrl = getGatewayBaseUrl('nagad', params.mode);
  const merchantId = getSecret('NAGAD_MERCHANT_ID');
  const merchantPrivateKey = getSecret('NAGAD_MERCHANT_PRIVATE_KEY');
  const pgPublicKey = getSecret('NAGAD_PG_PUBLIC_KEY');
  const cleanOrderId = params.merchantInvoice.replace(/[^A-Za-z0-9]/g, '').slice(0, 20);
  const now = new Date();
  const dateTime = now
    .toISOString()
    .replace(/[-:T.Z]/g, '')
    .slice(0, 14);
  const challenge = crypto.randomBytes(20).toString('hex').slice(0, 40);

  try {
    const initSensitive = JSON.stringify({
      merchantId,
      datetime: dateTime,
      orderId: cleanOrderId,
      challenge,
    });
    const initResp = await fetch(
      `${baseUrl}/api/dfs/check-out/initialize/${encodeURIComponent(merchantId)}/${encodeURIComponent(cleanOrderId)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-KM-Api-Version': 'v-0.2.0',
          'X-KM-IP-V4': '127.0.0.1',
          'X-KM-Client-Type': 'PC_WEB',
        },
        body: JSON.stringify({
          dateTime,
          sensitiveData: nagadEncryptWithPublicKey(initSensitive, pgPublicKey),
          signature: nagadSignWithPrivateKey(initSensitive, merchantPrivateKey),
        }),
      }
    );
    const initData = (await initResp.json()) as {
      sensitiveData?: string;
      message?: string;
      reason?: string;
    };
    if (!initResp.ok || !initData.sensitiveData) {
      return {
        ok: false,
        configured: true,
        error: initData.message || initData.reason || `Nagad initialize failed (HTTP ${initResp.status}).`,
        rawResponse: sanitizeGatewayResponse(initData),
      };
    }

    const decrypted = JSON.parse(
      nagadDecryptWithPrivateKey(initData.sensitiveData, merchantPrivateKey)
    ) as { paymentReferenceId?: string; challenge?: string };

    if (!decrypted.paymentReferenceId || !decrypted.challenge) {
      return { ok: false, configured: true, error: 'Nagad initialize response missing paymentReferenceId.' };
    }

    const completeSensitive = JSON.stringify({
      merchantId,
      orderId: cleanOrderId,
      currencyCode: '050', // BDT ISO-4217 numeric code
      amount: params.amount.toFixed(2),
      challenge: decrypted.challenge,
    });

    const callbackUrl = `${params.appOrigin.replace(/\/+$/, '')}/api/payments/callback/nagad?paymentId=${encodeURIComponent(params.paymentId)}`;
    const completeResp = await fetch(
      `${baseUrl}/api/dfs/check-out/complete/${encodeURIComponent(decrypted.paymentReferenceId)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-KM-Api-Version': 'v-0.2.0',
          'X-KM-IP-V4': '127.0.0.1',
          'X-KM-Client-Type': 'PC_WEB',
        },
        body: JSON.stringify({
          sensitiveData: nagadEncryptWithPublicKey(completeSensitive, pgPublicKey),
          signature: nagadSignWithPrivateKey(completeSensitive, merchantPrivateKey),
          merchantCallbackURL: callbackUrl,
          additionalMerchantInfo: { paymentId: params.paymentId, merchantInvoice: params.merchantInvoice },
        }),
      }
    );
    const completeData = (await completeResp.json()) as {
      callBackUrl?: string;
      status?: string;
      message?: string;
    };
    if (!completeResp.ok || !completeData.callBackUrl) {
      return {
        ok: false,
        configured: true,
        error: completeData.message || `Nagad checkout completion failed (HTTP ${completeResp.status}).`,
        rawResponse: sanitizeGatewayResponse(completeData),
      };
    }

    return {
      ok: true,
      configured: true,
      gatewayUrl: completeData.callBackUrl,
      gatewayReference: decrypted.paymentReferenceId,
      rawResponse: sanitizeGatewayResponse(completeData),
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      error: err instanceof Error ? `Nagad API error: ${err.message}` : 'Unable to reach official Nagad API.',
    };
  }
}

export async function verifyNagadPayment(
  paymentRefId: string,
  mode: 'sandbox' | 'production'
): Promise<GatewayVerifyResult> {
  if (!isGatewayConfigured('nagad')) {
    return {
      ok: false,
      verifiedByGateway: false,
      gatewayStatus: 'NOT_CONFIGURED',
      error: 'Payment Gateway Not Configured.',
    };
  }
  const baseUrl = getGatewayBaseUrl('nagad', mode);
  try {
    const resp = await fetch(`${baseUrl}/api/dfs/verify/payment/${encodeURIComponent(paymentRefId)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = (await resp.json()) as {
      status?: string;
      issuerPaymentRefNo?: string;
      paymentRefId?: string;
      amount?: string | number;
      orderId?: string;
      additionalMerchantInfo?: { merchantInvoice?: string };
    };
    return {
      ok: resp.ok,
      verifiedByGateway: resp.ok,
      gatewayStatus: String(data.status || 'FAILED'),
      transactionId: data.issuerPaymentRefNo,
      gatewayReference: data.paymentRefId || paymentRefId,
      verifiedAmount: data.amount !== undefined ? Number(data.amount) : undefined,
      currency: 'BDT',
      merchantInvoice: data.additionalMerchantInfo?.merchantInvoice,
      rawGatewayResponse: sanitizeGatewayResponse(data),
    };
  } catch {
    return {
      ok: false,
      verifiedByGateway: false,
      gatewayStatus: 'VERIFY_ERROR',
      error: 'Unable to verify transaction with official Nagad API.',
    };
  }
}

// --- 3. SSLCommerz Official Hosted Payment Gateway ---

async function initiateSslCommerzSession(params: GatewaySessionInitParams): Promise<GatewaySessionInitResult> {
  const baseUrl = getGatewayBaseUrl('sslcommerz', params.mode);
  const origin = params.appOrigin.replace(/\/+$/, '');
  const callbackBase = `${origin}/api/payments/callback/sslcommerz?paymentId=${encodeURIComponent(params.paymentId)}`;
  const ipnUrl = `${origin}/api/payments/ipn/sslcommerz`;

  const multiCardMap: Partial<Record<PaymentMethod, string>> = {
    card: 'visacard,mastercard,amexcard',
    internet_banking: 'internetbank',
    mfs_other: 'mobilebank',
  };

  const form = new URLSearchParams({
    store_id: getSecret('SSLCOMMERZ_STORE_ID'),
    store_passwd: getSecret('SSLCOMMERZ_STORE_PASSWD'),
    total_amount: params.amount.toFixed(2),
    currency: 'BDT',
    tran_id: params.merchantInvoice,
    success_url: `${callbackBase}&outcome=success`,
    fail_url: `${callbackBase}&outcome=fail`,
    cancel_url: `${callbackBase}&outcome=cancel`,
    ipn_url: ipnUrl,
    shipping_method: 'Courier',
    product_name: `ORLIVA Order ${params.orderNumber}`,
    product_category: 'Cosmetics & Skincare',
    product_profile: 'physical-goods',
    cus_name: params.customerName,
    cus_email: params.customerEmail || 'client@orliva.com.bd',
    cus_add1: params.customerAddress,
    cus_city: params.customerDistrict,
    cus_postcode: '1212',
    cus_country: 'Bangladesh',
    cus_phone: params.customerPhone,
    ship_name: params.customerName,
    ship_add1: params.customerAddress,
    ship_city: params.customerDistrict,
    ship_postcode: '1212',
    ship_country: 'Bangladesh',
    value_a: params.paymentId,
    value_b: params.orderNumber,
  });

  const multiCard = multiCardMap[params.method];
  if (multiCard) {
    form.set('multi_card_name', multiCard);
  }

  try {
    const resp = await fetch(`${baseUrl}/gwprocess/v4/api.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const data = (await resp.json()) as {
      status?: string;
      GatewayPageURL?: string;
      sessionkey?: string;
      failedreason?: string;
    };
    if (!resp.ok || data.status !== 'SUCCESS' || !data.GatewayPageURL) {
      return {
        ok: false,
        configured: true,
        error: data.failedreason || `SSLCommerz session initiation failed (HTTP ${resp.status}).`,
        rawResponse: sanitizeGatewayResponse(data),
      };
    }
    return {
      ok: true,
      configured: true,
      gatewayUrl: data.GatewayPageURL,
      gatewayReference: data.sessionkey,
      rawResponse: sanitizeGatewayResponse(data),
    };
  } catch {
    return { ok: false, configured: true, error: 'Unable to reach official SSLCommerz API.' };
  }
}

export async function verifySslCommerzPayment(
  valId: string,
  mode: 'sandbox' | 'production'
): Promise<GatewayVerifyResult> {
  if (!isGatewayConfigured('sslcommerz')) {
    return {
      ok: false,
      verifiedByGateway: false,
      gatewayStatus: 'NOT_CONFIGURED',
      error: 'Payment Gateway Not Configured.',
    };
  }
  const baseUrl = getGatewayBaseUrl('sslcommerz', mode);
  const query = new URLSearchParams({
    val_id: valId,
    store_id: getSecret('SSLCOMMERZ_STORE_ID'),
    store_passwd: getSecret('SSLCOMMERZ_STORE_PASSWD'),
    format: 'json',
  });

  try {
    const resp = await fetch(`${baseUrl}/validator/api/validationserverAPI.php?${query.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = (await resp.json()) as {
      status?: string;
      tran_id?: string;
      val_id?: string;
      bank_tran_id?: string;
      amount?: string | number;
      currency?: string;
      currency_type?: string;
    };
    return {
      ok: resp.ok,
      verifiedByGateway: resp.ok,
      gatewayStatus: String(data.status || 'FAILED'),
      transactionId: data.bank_tran_id || data.val_id,
      gatewayReference: data.val_id || valId,
      verifiedAmount: data.amount !== undefined ? Number(data.amount) : undefined,
      currency: data.currency_type || data.currency || 'BDT',
      merchantInvoice: data.tran_id,
      rawGatewayResponse: sanitizeGatewayResponse(data),
    };
  } catch {
    return {
      ok: false,
      verifiedByGateway: false,
      gatewayStatus: 'VERIFY_ERROR',
      error: 'Unable to validate transaction with official SSLCommerz Validation API.',
    };
  }
}

// --- Unified Dispatchers ---

export async function initiateOfficialGatewaySession(
  params: GatewaySessionInitParams
): Promise<GatewaySessionInitResult> {
  if (!isGatewayConfigured(params.gatewayId)) {
    const missing = getGatewayMissingKeys(params.gatewayId);
    return {
      ok: false,
      configured: false,
      error: `Payment Gateway Not Configured. Missing server credentials for ${PAYMENT_GATEWAY_SPECS[params.gatewayId].name}: ${missing.join(', ')}.`,
    };
  }

  if (params.gatewayId === 'bkash') {
    return initiateBkashSession(params);
  }
  if (params.gatewayId === 'nagad') {
    return initiateNagadSession(params);
  }
  return initiateSslCommerzSession(params);
}

export async function testOfficialGatewayConnection(
  gatewayId: PaymentGatewayId,
  mode: 'sandbox' | 'production'
): Promise<{
  ok: boolean;
  configured: boolean;
  connected: boolean;
  mode: 'sandbox' | 'production';
  missingKeys: string[];
  message: string;
}> {
  if (gatewayId === 'cod') {
    return {
      ok: true,
      configured: true,
      connected: true,
      mode: 'production',
      missingKeys: [],
      message: 'Cash on Delivery (COD) is active and ready for nationwide courier settlement.',
    };
  }

  const missingKeys = getGatewayMissingKeys(gatewayId);
  const spec = PAYMENT_GATEWAY_SPECS[gatewayId];
  if (missingKeys.length > 0) {
    return {
      ok: false,
      configured: false,
      connected: false,
      mode,
      missingKeys,
      message: `Payment Gateway Not Configured — add ${missingKeys.join(', ')} to server environment secrets to activate ${spec.name} (${mode} mode).`,
    };
  }

  const baseUrl = getGatewayBaseUrl(gatewayId, mode);

  if (gatewayId === 'bkash') {
    const tokenRes = await grantBkashToken(baseUrl);
    if (!tokenRes.ok) {
      return {
        ok: false,
        configured: true,
        connected: false,
        mode,
        missingKeys: [],
        message: tokenRes.error || 'bKash authentication test failed.',
      };
    }
    return {
      ok: true,
      configured: true,
      connected: true,
      mode,
      missingKeys: [],
      message: `Connected to ${spec.name} (${mode} mode) via official Token Grant API.`,
    };
  }

  if (gatewayId === 'sslcommerz') {
    try {
      const resp = await fetch(
        `${baseUrl}/validator/api/merchantTransIDvalidationAPI.php?tran_id=ORLIVA-HEALTHCHECK&store_id=${encodeURIComponent(
          getSecret('SSLCOMMERZ_STORE_ID')
        )}&store_passwd=${encodeURIComponent(getSecret('SSLCOMMERZ_STORE_PASSWD'))}&format=json`
      );
      if (resp.status === 401 || resp.status === 403 || !resp.ok) {
        return {
          ok: false,
          configured: true,
          connected: false,
          mode,
          missingKeys: [],
          message: `SSLCommerz rejected store credentials (HTTP ${resp.status}).`,
        };
      }
      const rawText = await resp.text();
      const lower = rawText.toLowerCase();
      let parsed: { APIConnect?: string; status?: string; failedreason?: string } = {};
      try {
        parsed = JSON.parse(rawText) as { APIConnect?: string; status?: string; failedreason?: string };
      } catch {
        // Non-JSON response means unexpected/invalid endpoint response
      }
      const apiConnect = String(parsed.APIConnect || '').toUpperCase();
      const failedReason = String(parsed.failedreason || '');
      const hasCredentialFailure =
        apiConnect === 'INVALID_REQUEST' ||
        apiConnect === 'FAILED' ||
        lower.includes('credential') ||
        lower.includes('invalid store') ||
        lower.includes('de-active') ||
        lower.includes('authentication fail') ||
        lower.includes('wrong store');

      if (hasCredentialFailure || (apiConnect !== 'DONE' && parsed.status?.toUpperCase() === 'FAILED')) {
        return {
          ok: false,
          configured: true,
          connected: false,
          mode,
          missingKeys: [],
          message: failedReason
            ? `SSLCommerz rejected credentials: ${failedReason}`
            : 'SSLCommerz rejected Store ID or Store Password.',
        };
      }

      if (apiConnect !== 'DONE') {
        return {
          ok: false,
          configured: true,
          connected: false,
          mode,
          missingKeys: [],
          message: 'SSLCommerz did not confirm APIConnect=DONE. Verify your Store ID, Password, and Sandbox/Production mode.',
        };
      }

      return {
        ok: true,
        configured: true,
        connected: true,
        mode,
        missingKeys: [],
        message: `Connected to ${spec.name} (${mode} mode) Validation API.`,
      };
    } catch {
      return {
        ok: false,
        configured: true,
        connected: false,
        mode,
        missingKeys: [],
        message: 'Unable to reach official SSLCommerz API endpoint.',
      };
    }
  }

  // Nagad RSA keypair validation + official endpoint reachability verification
  try {
    const probe = 'ORLIVA_HEALTH_CHECK';
    nagadSignWithPrivateKey(probe, getSecret('NAGAD_MERCHANT_PRIVATE_KEY'));
    nagadEncryptWithPublicKey(probe, getSecret('NAGAD_PG_PUBLIC_KEY'));
  } catch {
    return {
      ok: false,
      configured: true,
      connected: false,
      mode,
      missingKeys: [],
      message: 'Nagad RSA public/private key pair format is invalid. Verify PEM keys.',
    };
  }

  try {
    const merchantId = getSecret('NAGAD_MERCHANT_ID');
    const orderId = `ORLIVAHEALTH${Date.now().toString().slice(-8)}`;
    const dateTime = new Date()
      .toISOString()
      .replace(/[-:T.Z]/g, '')
      .slice(0, 14);
    const challenge = crypto.randomBytes(16).toString('hex');
    const sensitiveObj = { merchantId, datetime: dateTime, orderId, challenge };
    const sensitiveData = nagadEncryptWithPublicKey(JSON.stringify(sensitiveObj), getSecret('NAGAD_PG_PUBLIC_KEY'));
    const signature = nagadSignWithPrivateKey(JSON.stringify(sensitiveObj), getSecret('NAGAD_MERCHANT_PRIVATE_KEY'));

    const initUrl = `${baseUrl}/api/dfs/check-out/initialize/${encodeURIComponent(merchantId)}/${encodeURIComponent(orderId)}`;
    const resp = await fetch(initUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-KM-Api-Version': 'v-0.2.0',
        'X-KM-IP-V4': '127.0.0.1',
        'X-KM-Client-Type': 'PC_WEB',
      },
      body: JSON.stringify({ dateTime, sensitiveData, signature }),
    });
    const payload = (await resp.json().catch(() => ({}))) as {
      sensitiveData?: string;
      message?: string;
      reason?: string;
    };
    if (!resp.ok || !payload.sensitiveData) {
      return {
        ok: false,
        configured: true,
        connected: false,
        mode,
        missingKeys: [],
        message:
          payload.message ||
          payload.reason ||
          `Nagad API rejected initialization handshake (HTTP ${resp.status}). Verify Merchant ID, PEM keys, and Sandbox/Production mode.`,
      };
    }
    return {
      ok: true,
      configured: true,
      connected: true,
      mode,
      missingKeys: [],
      message: `Connected to ${spec.name} (${mode} mode) via official signed initialize handshake.`,
    };
  } catch {
    return {
      ok: false,
      configured: true,
      connected: false,
      mode,
      missingKeys: [],
      message: `Unable to reach official Nagad ${mode} API endpoint (${baseUrl}).`,
    };
  }
}
