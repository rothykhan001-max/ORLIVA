import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  Save,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { auth } from '../../lib/firebase';
import { independentFetch, readCsrfCookie } from '../../lib/independentApi';
import { BkashMerchantLogo, NagadMerchantLogo, SslCommerzLogo } from './ProviderLogos';

type GatewayId = 'sslcommerz' | 'bkash' | 'nagad';
type ModeType = 'sandbox' | 'production';
type ConnectionStatus = 'not_connected' | 'connected' | 'error';

interface MaskedGatewayConfig {
  id: GatewayId;
  name: string;
  enabled: boolean;
  mode: ModeType;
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

async function getBearerHeaders(): Promise<HeadersInit> {
  const token = await auth.currentUser?.getIdToken().catch(() => undefined);
  const csrf = readCsrfCookie();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
  };
}

export const MerchantPaymentGatewayCard: React.FC = () => {
  const { activeAdminRole, pushToast } = useStore();
  const isSuperAdmin = activeAdminRole === 'super_admin';

  const [gateways, setGateways] = useState<Record<GatewayId, MaskedGatewayConfig> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Independent draft state per gateway (secrets are write-only — blank preserves saved encrypted value)
  const [sslForm, setSslForm] = useState({ storeId: '', storePassword: '', mode: 'sandbox' as ModeType });
  const [bkashForm, setBkashForm] = useState({
    appKey: '',
    appSecret: '',
    username: '',
    password: '',
    mode: 'sandbox' as ModeType,
  });
  const [nagadForm, setNagadForm] = useState({
    merchantId: '',
    merchantPrivateKey: '',
    pgPublicKey: '',
    mode: 'sandbox' as ModeType,
  });

  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<GatewayId | null>(null);
  const [testingId, setTestingId] = useState<GatewayId | null>(null);
  const [togglingId, setTogglingId] = useState<GatewayId | null>(null);
  const [feedback, setFeedback] = useState<
    Partial<Record<GatewayId, { type: 'success' | 'error' | 'info'; message: string }>>
  >({});

  const applyServerList = useCallback((list: MaskedGatewayConfig[]) => {
    const map = {} as Record<GatewayId, MaskedGatewayConfig>;
    for (const item of list) {
      map[item.id] = item;
    }
    setGateways(map);
    if (map.sslcommerz) {
      setSslForm((prev) => ({ ...prev, mode: map.sslcommerz.mode }));
    }
    if (map.bkash) {
      setBkashForm((prev) => ({ ...prev, mode: map.bkash.mode }));
    }
    if (map.nagad) {
      setNagadForm((prev) => ({ ...prev, mode: map.nagad.mode }));
    }
  }, []);

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const endpoint = isSuperAdmin ? '/api/merchant-gateways/config' : '/api/merchant-gateways/public-status';
      const resp = await independentFetch(endpoint, {
        headers: isSuperAdmin ? await getBearerHeaders() : { 'Content-Type': 'application/json' },
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        gateways?: MaskedGatewayConfig[];
        error?: string;
      };
      if (!resp.ok || !Array.isArray(data.gateways)) {
        setLoadError(data.error || 'Could not load merchant payment gateway settings.');
      } else {
        applyServerList(data.gateways);
      }
    } catch {
      setLoadError('Unable to reach server for merchant payment gateway settings.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, applyServerList]);

  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  const handleSave = async (gatewayId: GatewayId) => {
    if (!isSuperAdmin) {
      pushToast('Only Super Admin can save merchant gateway credentials.', 'error');
      return;
    }
    setSavingId(gatewayId);
    setFeedback((prev) => ({ ...prev, [gatewayId]: undefined }));

    let payload: Record<string, unknown> = { gatewayId };
    if (gatewayId === 'sslcommerz') {
      payload = {
        gatewayId,
        mode: sslForm.mode,
        ...(sslForm.storeId.trim() ? { storeId: sslForm.storeId.trim() } : {}),
        ...(sslForm.storePassword.trim() ? { storePassword: sslForm.storePassword.trim() } : {}),
      };
    } else if (gatewayId === 'bkash') {
      payload = {
        gatewayId,
        mode: bkashForm.mode,
        ...(bkashForm.appKey.trim() ? { appKey: bkashForm.appKey.trim() } : {}),
        ...(bkashForm.appSecret.trim() ? { appSecret: bkashForm.appSecret.trim() } : {}),
        ...(bkashForm.username.trim() ? { username: bkashForm.username.trim() } : {}),
        ...(bkashForm.password.trim() ? { password: bkashForm.password.trim() } : {}),
      };
    } else {
      payload = {
        gatewayId,
        mode: nagadForm.mode,
        ...(nagadForm.merchantId.trim() ? { merchantId: nagadForm.merchantId.trim() } : {}),
        ...(nagadForm.merchantPrivateKey.trim() ? { merchantPrivateKey: nagadForm.merchantPrivateKey.trim() } : {}),
        ...(nagadForm.pgPublicKey.trim() ? { pgPublicKey: nagadForm.pgPublicKey.trim() } : {}),
      };
    }

    try {
      const resp = await independentFetch('/api/merchant-gateways/config', {
        method: 'POST',
        headers: await getBearerHeaders(),
        body: JSON.stringify(payload),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        gateways?: MaskedGatewayConfig[];
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        const errMsg = data.error || 'Could not save gateway configuration.';
        setFeedback((prev) => ({ ...prev, [gatewayId]: { type: 'error', message: errMsg } }));
        pushToast(errMsg, 'error');
      } else {
        if (Array.isArray(data.gateways)) applyServerList(data.gateways);
        // Clear plaintext inputs after encrypted server save
        if (gatewayId === 'sslcommerz') setSslForm((p) => ({ ...p, storeId: '', storePassword: '' }));
        if (gatewayId === 'bkash') setBkashForm((p) => ({ ...p, appKey: '', appSecret: '', username: '', password: '' }));
        if (gatewayId === 'nagad') setNagadForm((p) => ({ ...p, merchantId: '', merchantPrivateKey: '', pgPublicKey: '' }));
        const okMsg = 'Encrypted configuration saved on server. Run "Test Connection" to verify credentials before enabling.';
        setFeedback((prev) => ({ ...prev, [gatewayId]: { type: 'info', message: okMsg } }));
        pushToast('Merchant gateway configuration saved securely.', 'success');
      }
    } catch {
      const errMsg = 'Network error while saving merchant gateway configuration.';
      setFeedback((prev) => ({ ...prev, [gatewayId]: { type: 'error', message: errMsg } }));
      pushToast(errMsg, 'error');
    } finally {
      setSavingId(null);
    }
  };

  const handleTest = async (gatewayId: GatewayId) => {
    if (!isSuperAdmin) {
      pushToast('Only Super Admin can test merchant gateway connections.', 'error');
      return;
    }
    setTestingId(gatewayId);
    setFeedback((prev) => ({ ...prev, [gatewayId]: undefined }));

    // Save any typed unsaved credentials first before testing
    const hasUnsaved =
      (gatewayId === 'sslcommerz' && Boolean(sslForm.storeId.trim() || sslForm.storePassword.trim())) ||
      (gatewayId === 'bkash' &&
        Boolean(bkashForm.appKey.trim() || bkashForm.appSecret.trim() || bkashForm.username.trim() || bkashForm.password.trim())) ||
      (gatewayId === 'nagad' &&
        Boolean(nagadForm.merchantId.trim() || nagadForm.merchantPrivateKey.trim() || nagadForm.pgPublicKey.trim()));

    if (hasUnsaved) {
      await handleSave(gatewayId);
    }

    const mode = gatewayId === 'sslcommerz' ? sslForm.mode : gatewayId === 'bkash' ? bkashForm.mode : nagadForm.mode;
    try {
      const resp = await independentFetch('/api/merchant-gateways/test', {
        method: 'POST',
        headers: await getBearerHeaders(),
        body: JSON.stringify({ gatewayId, mode }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        connected?: boolean;
        message?: string;
        error?: string;
        gateways?: MaskedGatewayConfig[];
      };
      if (Array.isArray(data.gateways)) applyServerList(data.gateways);
      const msg = data.message || data.error || 'Connection test finished.';
      const success = Boolean(resp.ok && data.connected);
      setFeedback((prev) => ({ ...prev, [gatewayId]: { type: success ? 'success' : 'error', message: msg } }));
      pushToast(msg, success ? 'success' : 'error');
    } catch {
      const msg = 'Unable to reach server to test gateway connection.';
      setFeedback((prev) => ({ ...prev, [gatewayId]: { type: 'error', message: msg } }));
      pushToast(msg, 'error');
    } finally {
      setTestingId(null);
    }
  };

  const handleToggleEnabled = async (gatewayId: GatewayId, nextEnabled: boolean) => {
    if (!isSuperAdmin) {
      pushToast('Only Super Admin can enable or disable merchant gateways.', 'error');
      return;
    }
    setTogglingId(gatewayId);
    setFeedback((prev) => ({ ...prev, [gatewayId]: undefined }));
    try {
      const resp = await independentFetch('/api/merchant-gateways/config', {
        method: 'POST',
        headers: await getBearerHeaders(),
        body: JSON.stringify({ gatewayId, enabled: nextEnabled }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        gateways?: MaskedGatewayConfig[];
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        const msg = data.error || 'Could not update gateway status.';
        setFeedback((prev) => ({ ...prev, [gatewayId]: { type: 'error', message: msg } }));
        pushToast(msg, 'error');
      } else {
        if (Array.isArray(data.gateways)) applyServerList(data.gateways);
        const msg = nextEnabled
          ? 'Automatic merchant gateway enabled for customer checkout.'
          : 'Automatic merchant gateway disabled. Manual bKash, Manual Nagad, and COD remain unaffected.';
        setFeedback((prev) => ({ ...prev, [gatewayId]: { type: 'info', message: msg } }));
        pushToast(msg, 'success');
      }
    } catch {
      pushToast('Network error while toggling merchant gateway.', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const renderStatusBadge = (gw?: MaskedGatewayConfig) => {
    if (!gw || gw.connectionStatus === 'not_connected') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-neutral-100 text-neutral-700 border border-neutral-200">
          <WifiOff className="w-3 h-3 text-neutral-500" />
          <span>Not Connected</span>
        </span>
      );
    }
    if (gw.connectionStatus === 'error') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-red-50 text-red-800 border border-red-200">
          <AlertCircle className="w-3 h-3 text-red-600" />
          <span>Connection Failed</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
        <span>Connected · {gw.mode === 'production' ? 'Production' : 'Sandbox'}</span>
      </span>
    );
  };

  const toggleReveal = (key: string) => {
    setShowSecrets((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const ssl = gateways?.sslcommerz;
  const bkash = gateways?.bkash;
  const nagad = gateways?.nagad;

  return (
    <section
      aria-labelledby="merchant-payment-gateway-heading"
      className="bg-white rounded-2xl border-2 border-[#123B25]/20 shadow-sm overflow-hidden"
    >
      {/* Visually Separate Header */}
      <div className="bg-gradient-to-r from-[#123B25] via-[#17492E] to-[#123B25] px-6 py-5 text-[#FAF7F0] flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#DFC784]">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Official Automatic Online Payment APIs</span>
          </div>
          <h3 id="merchant-payment-gateway-heading" className="font-serif text-2xl sm:text-3xl font-semibold">
            Merchant Payment Gateway
          </h3>
          <p className="text-xs text-[#FAF7F0]/80 max-w-2xl leading-relaxed">
            Configure official SSLCommerz, bKash Merchant, and Nagad Merchant APIs independently. These settings are
            stored encrypted on the server and remain completely separate from Personal bKash, Personal Nagad, and COD
            Advance Delivery Charge settings above.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchConfig}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FAF7F0]/10 hover:bg-[#FAF7F0]/20 border border-[#DFC784]/40 text-xs font-medium text-[#FAF7F0] disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#DFC784] ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Status</span>
        </button>
      </div>

      {/* Security & Preservation Notice */}
      <div className="px-6 pt-5">
        <div className="rounded-xl border border-[#DFC784]/60 bg-[#FAF7F0] px-4 py-3 flex items-start gap-3 text-xs text-[#123B25]">
          <Lock className="w-4 h-4 text-[#8C6D1F] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Strict Checkout Protection:</strong> All merchant gateways stay <strong>disabled by default</strong>{' '}
            and remain hidden from customer checkout until credentials are saved, verified via{' '}
            <strong>Test Connection</strong>, and explicitly enabled. Orders are never marked paid without server-side
            gateway verification.
          </p>
        </div>
        {loadError && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            {loadError}
          </div>
        )}
      </div>

      {/* Three Independent Gateway Sections */}
      <div className="p-6 space-y-6">
        {/* ================= A. SSLCOMMERZ INTEGRATION ================= */}
        <div className="rounded-xl border border-neutral-200 bg-neutral-50/40 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-200/80 pb-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-3">
                <SslCommerzLogo className="h-8 w-auto" />
                <div>
                  <h4 className="font-serif text-xl font-semibold text-[#123B25]">
                    A. SSLCommerz Integration
                  </h4>
                  <p className="text-[11px] text-neutral-500">
                    Accept Visa, Mastercard, Amex, Mobile Banking &amp; Net Banking via SSLCommerz Hosted Checkout.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {renderStatusBadge(ssl)}
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#123B25] bg-white px-3 py-1.5 rounded-lg border border-neutral-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(ssl?.enabled)}
                  disabled={!isSuperAdmin || togglingId === 'sslcommerz'}
                  onChange={(e) => handleToggleEnabled('sslcommerz', e.target.checked)}
                  className="rounded accent-[#123B25]"
                />
                <span>{ssl?.enabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Store ID {ssl?.fields?.storeId?.configured && <span className="text-emerald-700 font-mono">({ssl.fields.storeId.masked})</span>}
              </label>
              <input
                type="text"
                value={sslForm.storeId}
                disabled={!isSuperAdmin}
                onChange={(e) => setSslForm((p) => ({ ...p, storeId: e.target.value }))}
                placeholder={ssl?.fields?.storeId?.configured ? 'Saved — enter new value to replace' : 'e.g. orlivabd_live'}
                autoComplete="off"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Store Password {ssl?.fields?.storePassword?.configured && <span className="text-emerald-700 font-mono">(Saved)</span>}
              </label>
              <div className="relative">
                <input
                  type={showSecrets.sslPass ? 'text' : 'password'}
                  value={sslForm.storePassword}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setSslForm((p) => ({ ...p, storePassword: e.target.value }))}
                  placeholder={ssl?.fields?.storePassword?.configured ? '•••••••• (leave blank to keep)' : 'Enter Store Password'}
                  autoComplete="new-password"
                  className="w-full px-3 py-2 pr-9 text-xs font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
                />
                <button
                  type="button"
                  onClick={() => toggleReveal('sslPass')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                  aria-label="Toggle Store Password visibility"
                >
                  {showSecrets.sslPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Environment Mode</label>
              <select
                value={sslForm.mode}
                disabled={!isSuperAdmin}
                onChange={(e) => setSslForm((p) => ({ ...p, mode: e.target.value as ModeType }))}
                className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
              >
                <option value="sandbox">Sandbox (Test Mode)</option>
                <option value="production">Production (Live Payments)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-neutral-500">
              {ssl?.lastTestMessage || 'Not verified yet. Enter Store ID & Password, save, then test connection.'}
            </p>
            {isSuperAdmin && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={testingId === 'sslcommerz'}
                  onClick={() => handleTest('sslcommerz')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#123B25] bg-white text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#FAF7F0] disabled:opacity-50"
                >
                  <Wifi className="w-3.5 h-3.5" />
                  <span>{testingId === 'sslcommerz' ? 'Testing...' : 'Test Connection'}</span>
                </button>
                <button
                  type="button"
                  disabled={savingId === 'sslcommerz'}
                  onClick={() => handleSave('sslcommerz')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5 text-[#DFC784]" />
                  <span>{savingId === 'sslcommerz' ? 'Saving...' : 'Save Configuration'}</span>
                </button>
              </div>
            )}
          </div>

          {feedback.sslcommerz && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs border ${
                feedback.sslcommerz.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : feedback.sslcommerz.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-900'
                    : 'bg-[#FAF7F0] border-[#DFC784] text-[#123B25]'
              }`}
            >
              {feedback.sslcommerz.message}
            </div>
          )}
        </div>

        {/* ================= B. BKASH MERCHANT GATEWAY ================= */}
        <div className="rounded-xl border border-neutral-200 bg-neutral-50/40 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-200/80 pb-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-3">
                <BkashMerchantLogo className="h-8 w-auto" />
                <div>
                  <h4 className="font-serif text-xl font-semibold text-[#123B25]">
                    B. bKash Merchant Payment Gateway
                  </h4>
                  <p className="text-[11px] text-neutral-500">
                    Official bKash Tokenized Checkout API (completely separate from Personal bKash manual payments).
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {renderStatusBadge(bkash)}
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#123B25] bg-white px-3 py-1.5 rounded-lg border border-neutral-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(bkash?.enabled)}
                  disabled={!isSuperAdmin || togglingId === 'bkash'}
                  onChange={(e) => handleToggleEnabled('bkash', e.target.checked)}
                  className="rounded accent-[#123B25]"
                />
                <span>{bkash?.enabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                App Key {bkash?.fields?.appKey?.configured && <span className="text-emerald-700 font-mono">({bkash.fields.appKey.masked})</span>}
              </label>
              <input
                type="text"
                value={bkashForm.appKey}
                disabled={!isSuperAdmin}
                onChange={(e) => setBkashForm((p) => ({ ...p, appKey: e.target.value }))}
                placeholder={bkash?.fields?.appKey?.configured ? 'Saved — replace optional' : 'bKash App Key'}
                autoComplete="off"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                App Secret {bkash?.fields?.appSecret?.configured && <span className="text-emerald-700 font-mono">(Saved)</span>}
              </label>
              <div className="relative">
                <input
                  type={showSecrets.bkashSecret ? 'text' : 'password'}
                  value={bkashForm.appSecret}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setBkashForm((p) => ({ ...p, appSecret: e.target.value }))}
                  placeholder={bkash?.fields?.appSecret?.configured ? '••••••••' : 'bKash App Secret'}
                  autoComplete="new-password"
                  className="w-full px-3 py-2 pr-9 text-xs font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
                />
                <button
                  type="button"
                  onClick={() => toggleReveal('bkashSecret')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                  aria-label="Toggle bKash App Secret visibility"
                >
                  {showSecrets.bkashSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Username {bkash?.fields?.username?.configured && <span className="text-emerald-700 font-mono">({bkash.fields.username.masked})</span>}
              </label>
              <input
                type="text"
                value={bkashForm.username}
                disabled={!isSuperAdmin}
                onChange={(e) => setBkashForm((p) => ({ ...p, username: e.target.value }))}
                placeholder={bkash?.fields?.username?.configured ? 'Saved — replace optional' : 'Merchant Username'}
                autoComplete="off"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Password {bkash?.fields?.password?.configured && <span className="text-emerald-700 font-mono">(Saved)</span>}
              </label>
              <div className="relative">
                <input
                  type={showSecrets.bkashPass ? 'text' : 'password'}
                  value={bkashForm.password}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setBkashForm((p) => ({ ...p, password: e.target.value }))}
                  placeholder={bkash?.fields?.password?.configured ? '••••••••' : 'Merchant Password'}
                  autoComplete="new-password"
                  className="w-full px-3 py-2 pr-9 text-xs font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
                />
                <button
                  type="button"
                  onClick={() => toggleReveal('bkashPass')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                  aria-label="Toggle bKash Password visibility"
                >
                  {showSecrets.bkashPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Environment Mode</label>
              <select
                value={bkashForm.mode}
                disabled={!isSuperAdmin}
                onChange={(e) => setBkashForm((p) => ({ ...p, mode: e.target.value as ModeType }))}
                className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
              >
                <option value="sandbox">Sandbox (Test Mode)</option>
                <option value="production">Production (Live Payments)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-neutral-500">
              {bkash?.lastTestMessage || 'Not verified yet. Save official bKash Tokenized Checkout credentials and test connection.'}
            </p>
            {isSuperAdmin && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={testingId === 'bkash'}
                  onClick={() => handleTest('bkash')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#123B25] bg-white text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#FAF7F0] disabled:opacity-50"
                >
                  <Wifi className="w-3.5 h-3.5" />
                  <span>{testingId === 'bkash' ? 'Testing...' : 'Test Connection'}</span>
                </button>
                <button
                  type="button"
                  disabled={savingId === 'bkash'}
                  onClick={() => handleSave('bkash')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5 text-[#DFC784]" />
                  <span>{savingId === 'bkash' ? 'Saving...' : 'Save Configuration'}</span>
                </button>
              </div>
            )}
          </div>

          {feedback.bkash && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs border ${
                feedback.bkash.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : feedback.bkash.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-900'
                    : 'bg-[#FAF7F0] border-[#DFC784] text-[#123B25]'
              }`}
            >
              {feedback.bkash.message}
            </div>
          )}
        </div>

        {/* ================= C. NAGAD MERCHANT GATEWAY ================= */}
        <div className="rounded-xl border border-neutral-200 bg-neutral-50/40 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-200/80 pb-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-3">
                <NagadMerchantLogo className="h-8 w-auto" />
                <div>
                  <h4 className="font-serif text-xl font-semibold text-[#123B25]">
                    C. Nagad Merchant Payment Gateway
                  </h4>
                  <p className="text-[11px] text-neutral-500">
                    Official Nagad Merchant Payment Gateway API (completely separate from Personal Nagad manual payments).
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {renderStatusBadge(nagad)}
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#123B25] bg-white px-3 py-1.5 rounded-lg border border-neutral-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(nagad?.enabled)}
                  disabled={!isSuperAdmin || togglingId === 'nagad'}
                  onChange={(e) => handleToggleEnabled('nagad', e.target.checked)}
                  className="rounded accent-[#123B25]"
                />
                <span>{nagad?.enabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Merchant ID {nagad?.fields?.merchantId?.configured && <span className="text-emerald-700 font-mono">({nagad.fields.merchantId.masked})</span>}
              </label>
              <input
                type="text"
                value={nagadForm.merchantId}
                disabled={!isSuperAdmin}
                onChange={(e) => setNagadForm((p) => ({ ...p, merchantId: e.target.value }))}
                placeholder={nagad?.fields?.merchantId?.configured ? 'Saved — enter new value to replace' : 'e.g. 683002007104225'}
                autoComplete="off"
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Environment Mode</label>
              <select
                value={nagadForm.mode}
                disabled={!isSuperAdmin}
                onChange={(e) => setNagadForm((p) => ({ ...p, mode: e.target.value as ModeType }))}
                className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
              >
                <option value="sandbox">Sandbox (Test Mode)</option>
                <option value="production">Production (Live Payments)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Merchant Private Key (PEM){' '}
                {nagad?.fields?.merchantPrivateKey?.configured && <span className="text-emerald-700 font-mono">(Saved)</span>}
              </label>
              <textarea
                rows={3}
                value={nagadForm.merchantPrivateKey}
                disabled={!isSuperAdmin}
                onChange={(e) => setNagadForm((p) => ({ ...p, merchantPrivateKey: e.target.value }))}
                placeholder={
                  nagad?.fields?.merchantPrivateKey?.configured
                    ? 'PEM Private Key saved securely on server — leave blank to keep'
                    : '-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----'
                }
                className="w-full px-3 py-2 text-[11px] font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Nagad PG Public Key (PEM){' '}
                {nagad?.fields?.pgPublicKey?.configured && <span className="text-emerald-700 font-mono">(Saved)</span>}
              </label>
              <textarea
                rows={3}
                value={nagadForm.pgPublicKey}
                disabled={!isSuperAdmin}
                onChange={(e) => setNagadForm((p) => ({ ...p, pgPublicKey: e.target.value }))}
                placeholder={
                  nagad?.fields?.pgPublicKey?.configured
                    ? 'Nagad Public Key saved securely on server — leave blank to keep'
                    : '-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----'
                }
                className="w-full px-3 py-2 text-[11px] font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-neutral-500">
              {nagad?.lastTestMessage || 'Not verified yet. Save official Nagad Merchant ID & RSA PEM keys and test connection.'}
            </p>
            {isSuperAdmin && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={testingId === 'nagad'}
                  onClick={() => handleTest('nagad')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#123B25] bg-white text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#FAF7F0] disabled:opacity-50"
                >
                  <Wifi className="w-3.5 h-3.5" />
                  <span>{testingId === 'nagad' ? 'Testing...' : 'Test Connection'}</span>
                </button>
                <button
                  type="button"
                  disabled={savingId === 'nagad'}
                  onClick={() => handleSave('nagad')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5 text-[#DFC784]" />
                  <span>{savingId === 'nagad' ? 'Saving...' : 'Save Configuration'}</span>
                </button>
              </div>
            )}
          </div>

          {feedback.nagad && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs border ${
                feedback.nagad.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : feedback.nagad.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-900'
                    : 'bg-[#FAF7F0] border-[#DFC784] text-[#123B25]'
              }`}
            >
              {feedback.nagad.message}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
