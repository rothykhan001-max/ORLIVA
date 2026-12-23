import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  Save,
  Store,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { auth } from '../../lib/firebase';
import { independentFetch, readCsrfCookie } from '../../lib/independentApi';
import { PathaoLogo, SteadfastLogo } from './ProviderLogos';

type ManagedCourierId = 'steadfast' | 'pathao';
type IntegrationMode = 'sandbox' | 'production';
type ConnectionStatus = 'not_connected' | 'connected' | 'error';

interface MaskedCourierConfig {
  id: ManagedCourierId;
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
  storeId?: string;
  storeName?: string;
  fields: Record<string, { configured: boolean; masked: string }>;
}

interface PathaoPickupStore {
  storeId: string;
  storeName: string;
  storeAddress: string;
  isActive: boolean;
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

interface Props {
  onConfigUpdated?: () => void;
}

export const CourierApiCredentialsSection: React.FC<Props> = ({ onConfigUpdated }) => {
  const { activeAdminRole, pushToast } = useStore();
  const isSuperAdmin = activeAdminRole === 'super_admin';

  const [couriers, setCouriers] = useState<Record<ManagedCourierId, MaskedCourierConfig> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [sfForm, setSfForm] = useState({ apiKey: '', secretKey: '' });
  const [pathaoForm, setPathaoForm] = useState({
    clientId: '',
    clientSecret: '',
    username: '',
    password: '',
    mode: 'sandbox' as IntegrationMode,
    storeId: '',
    storeName: '',
  });

  const [pathaoStores, setPathaoStores] = useState<PathaoPickupStore[]>([]);
  const [loadingStores, setLoadingStores] = useState(false);

  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<ManagedCourierId | null>(null);
  const [testingId, setTestingId] = useState<ManagedCourierId | null>(null);
  const [togglingId, setTogglingId] = useState<ManagedCourierId | null>(null);
  const [feedback, setFeedback] = useState<
    Partial<Record<ManagedCourierId, { type: 'success' | 'error' | 'info'; message: string }>>
  >({});

  const applyServerList = useCallback((list: MaskedCourierConfig[]) => {
    const map = {} as Record<ManagedCourierId, MaskedCourierConfig>;
    for (const item of list) {
      map[item.id] = item;
    }
    setCouriers(map);
    if (map.pathao) {
      setPathaoForm((prev) => ({
        ...prev,
        mode: map.pathao.mode,
        storeId: map.pathao.storeId || prev.storeId,
        storeName: map.pathao.storeName || prev.storeName,
      }));
    }
  }, []);

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const resp = await independentFetch('/api/couriers/config', {
        headers: await getBearerHeaders(),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        couriers?: MaskedCourierConfig[];
        error?: string;
      };
      if (!resp.ok || !Array.isArray(data.couriers)) {
        setLoadError(data.error || 'Could not load courier API configuration.');
      } else {
        applyServerList(data.couriers);
      }
    } catch {
      setLoadError('Unable to reach server for courier API configuration.');
    } finally {
      setLoading(false);
    }
  }, [applyServerList]);

  useEffect(() => {
    fetchConfig();
  }, [fetchConfig]);

  const handleSave = async (carrier: ManagedCourierId) => {
    if (!isSuperAdmin) {
      pushToast('Only Super Admin can save courier API credentials.', 'error');
      return;
    }
    setSavingId(carrier);
    setFeedback((prev) => ({ ...prev, [carrier]: undefined }));

    const payload =
      carrier === 'steadfast'
        ? {
            carrier,
            mode: 'production',
            ...(sfForm.apiKey.trim() ? { apiKey: sfForm.apiKey.trim() } : {}),
            ...(sfForm.secretKey.trim() ? { secretKey: sfForm.secretKey.trim() } : {}),
          }
        : {
            carrier,
            mode: pathaoForm.mode,
            ...(pathaoForm.clientId.trim() ? { clientId: pathaoForm.clientId.trim() } : {}),
            ...(pathaoForm.clientSecret.trim() ? { clientSecret: pathaoForm.clientSecret.trim() } : {}),
            ...(pathaoForm.username.trim() ? { username: pathaoForm.username.trim() } : {}),
            ...(pathaoForm.password.trim() ? { password: pathaoForm.password.trim() } : {}),
            storeId: pathaoForm.storeId.trim(),
            storeName: pathaoForm.storeName.trim(),
          };

    try {
      const resp = await independentFetch('/api/couriers/config', {
        method: 'POST',
        headers: await getBearerHeaders(),
        body: JSON.stringify(payload),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        couriers?: MaskedCourierConfig[];
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        const msg = data.error || 'Could not save courier API settings.';
        setFeedback((prev) => ({ ...prev, [carrier]: { type: 'error', message: msg } }));
        pushToast(msg, 'error');
      } else {
        if (Array.isArray(data.couriers)) applyServerList(data.couriers);
        if (carrier === 'steadfast') {
          setSfForm({ apiKey: '', secretKey: '' });
        } else {
          setPathaoForm((prev) => ({ ...prev, clientId: '', clientSecret: '', username: '', password: '' }));
        }
        const msg = 'Encrypted courier credentials saved on server. Run "Test Connection" to verify API access.';
        setFeedback((prev) => ({ ...prev, [carrier]: { type: 'info', message: msg } }));
        pushToast('Courier API credentials saved securely.', 'success');
        onConfigUpdated?.();
      }
    } catch {
      const msg = 'Network error while saving courier API settings.';
      setFeedback((prev) => ({ ...prev, [carrier]: { type: 'error', message: msg } }));
      pushToast(msg, 'error');
    } finally {
      setSavingId(null);
    }
  };

  const handleTest = async (carrier: ManagedCourierId) => {
    setTestingId(carrier);
    setFeedback((prev) => ({ ...prev, [carrier]: undefined }));

    // Save any newly entered unsaved credentials first
    const hasUnsaved =
      (carrier === 'steadfast' && Boolean(sfForm.apiKey.trim() || sfForm.secretKey.trim())) ||
      (carrier === 'pathao' &&
        Boolean(
          pathaoForm.clientId.trim() ||
            pathaoForm.clientSecret.trim() ||
            pathaoForm.username.trim() ||
            pathaoForm.password.trim()
        ));

    if (hasUnsaved && isSuperAdmin) {
      await handleSave(carrier);
    }

    try {
      const resp = await independentFetch('/api/couriers/test-connection', {
        method: 'POST',
        headers: await getBearerHeaders(),
        body: JSON.stringify({ carrier }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        connected?: boolean;
        message?: string;
        error?: string;
      };
      await fetchConfig();
      const msg = data.message || data.error || 'Connection test completed.';
      const ok = Boolean(resp.ok && data.connected);
      setFeedback((prev) => ({ ...prev, [carrier]: { type: ok ? 'success' : 'error', message: msg } }));
      pushToast(msg, ok ? 'success' : 'error');
      onConfigUpdated?.();
    } catch {
      const msg = 'Unable to reach server for courier connection test.';
      setFeedback((prev) => ({ ...prev, [carrier]: { type: 'error', message: msg } }));
      pushToast(msg, 'error');
    } finally {
      setTestingId(null);
    }
  };

  const handleToggle = async (carrier: ManagedCourierId, nextEnabled: boolean) => {
    if (!isSuperAdmin) {
      pushToast('Only Super Admin can enable or disable courier APIs.', 'error');
      return;
    }
    setTogglingId(carrier);
    setFeedback((prev) => ({ ...prev, [carrier]: undefined }));
    try {
      const resp = await independentFetch('/api/couriers/config', {
        method: 'POST',
        headers: await getBearerHeaders(),
        body: JSON.stringify({ carrier, enabled: nextEnabled }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        couriers?: MaskedCourierConfig[];
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        const msg = data.error || 'Could not update courier API toggle.';
        setFeedback((prev) => ({ ...prev, [carrier]: { type: 'error', message: msg } }));
        pushToast(msg, 'error');
      } else {
        if (Array.isArray(data.couriers)) applyServerList(data.couriers);
        const msg = nextEnabled
          ? `${carrier === 'steadfast' ? 'Steadfast' : 'Pathao'} Live API enabled for Order dispatch.`
          : `${carrier === 'steadfast' ? 'Steadfast' : 'Pathao'} Live API disabled. Existing manual shipping remains available.`;
        setFeedback((prev) => ({ ...prev, [carrier]: { type: 'info', message: msg } }));
        pushToast(msg, 'success');
        onConfigUpdated?.();
      }
    } catch {
      pushToast('Network error while toggling courier API.', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleFetchPathaoStores = async () => {
    if (!isSuperAdmin) {
      pushToast('Only Super Admin can load Pathao pickup stores.', 'error');
      return;
    }
    setLoadingStores(true);
    setFeedback((prev) => ({ ...prev, pathao: undefined }));
    try {
      const resp = await independentFetch('/api/couriers/pathao/stores', {
        method: 'POST',
        headers: await getBearerHeaders(),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        stores?: PathaoPickupStore[];
        error?: string;
      };
      if (!resp.ok || !data.ok || !Array.isArray(data.stores)) {
        const msg = data.error || 'Could not fetch Pathao pickup stores.';
        setFeedback((prev) => ({ ...prev, pathao: { type: 'error', message: msg } }));
        pushToast(msg, 'error');
      } else {
        const loadedStores = data.stores;
        setPathaoStores(loadedStores);
        if (loadedStores.length === 0) {
          setFeedback((prev) => ({
            ...prev,
            pathao: { type: 'info', message: 'Connected to Pathao, but no pickup stores were returned for this account.' },
          }));
        } else {
          setFeedback((prev) => ({
            ...prev,
            pathao: { type: 'success', message: `Loaded ${loadedStores.length} pickup store(s) from Pathao.` },
          }));
        }
      }
    } catch {
      setFeedback((prev) => ({
        ...prev,
        pathao: { type: 'error', message: 'Unable to reach Pathao pickup stores endpoint.' },
      }));
    } finally {
      setLoadingStores(false);
    }
  };

  const renderStatusBadge = (cfg?: MaskedCourierConfig) => {
    if (!cfg || cfg.connectionStatus === 'not_connected') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-neutral-100 text-neutral-700 border border-neutral-200">
          <WifiOff className="w-3 h-3 text-neutral-500" />
          <span>Not Connected</span>
        </span>
      );
    }
    if (cfg.connectionStatus === 'error') {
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
        <span>Connected · {cfg.mode === 'production' ? 'Production' : 'Sandbox'}</span>
      </span>
    );
  };

  const sf = couriers?.steadfast;
  const pathao = couriers?.pathao;

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white rounded-xl border border-[#123B25]/20 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-lg bg-[#FAF7F0] border border-[#DFC784]/60 text-[#123B25]">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="font-serif text-xl font-semibold text-[#123B25]">
              Steadfast &amp; Pathao Courier API Integration
            </h3>
            <p className="text-xs text-neutral-600 leading-relaxed max-w-3xl">
              Save official Steadfast and Pathao API credentials encrypted on the server (never exposed in the browser).
              Both couriers stay <strong>Not Connected</strong> and disabled by default until verified with{' '}
              <strong>Test Connection</strong>. Manual shipping &amp; existing order workflows remain unaffected.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={fetchConfig}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-neutral-300 text-xs font-medium rounded-lg hover:bg-neutral-50 shrink-0 self-start sm:self-center"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Status</span>
        </button>
      </div>

      {loadError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">{loadError}</div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* ==================== STEADFAST COURIER CARD ==================== */}
        <div className="bg-white rounded-xl border-2 border-[#123B25]/15 p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-100 pb-3.5">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2.5">
                <SteadfastLogo className="h-7 w-auto" />
                <div>
                  <h4 className="font-serif text-lg font-semibold text-[#123B25]">Steadfast Courier API</h4>
                  <p className="text-[11px] font-mono text-neutral-500">{sf?.baseUrl || 'https://portal.packzy.com/api/v1'}</p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              {renderStatusBadge(sf)}
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#123B25] bg-[#FAF7F0] px-2.5 py-1.5 rounded-lg border border-[#DFC784]/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(sf?.enabled)}
                  disabled={!isSuperAdmin || togglingId === 'steadfast'}
                  onChange={(e) => handleToggle('steadfast', e.target.checked)}
                  className="rounded accent-[#123B25]"
                />
                <span>{sf?.enabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                API Key {sf?.fields?.apiKey?.configured && <span className="text-emerald-700 font-mono">({sf.fields.apiKey.masked})</span>}
              </label>
              <input
                type="text"
                value={sfForm.apiKey}
                disabled={!isSuperAdmin}
                onChange={(e) => setSfForm((p) => ({ ...p, apiKey: e.target.value }))}
                placeholder={sf?.fields?.apiKey?.configured ? 'Saved — enter to replace' : 'Enter Steadfast Api-Key'}
                autoComplete="off"
                className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Secret Key {sf?.fields?.secretKey?.configured && <span className="text-emerald-700 font-mono">(Saved)</span>}
              </label>
              <div className="relative">
                <input
                  type={showSecrets.sfSecret ? 'text' : 'password'}
                  value={sfForm.secretKey}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setSfForm((p) => ({ ...p, secretKey: e.target.value }))}
                  placeholder={sf?.fields?.secretKey?.configured ? '•••••••• (leave blank to keep)' : 'Enter Steadfast Secret-Key'}
                  autoComplete="new-password"
                  className="w-full px-3 py-2 pr-9 text-xs font-mono border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
                />
                <button
                  type="button"
                  onClick={() => setShowSecrets((p) => ({ ...p, sfSecret: !p.sfSecret }))}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                  aria-label="Toggle Steadfast Secret Key visibility"
                >
                  {showSecrets.sfSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-neutral-500">
            {sf?.lastTestMessage || 'Not connected. Enter your official Steadfast Packzy API Key & Secret Key, save, and test connection.'}
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-neutral-100">
            <button
              type="button"
              disabled={testingId === 'steadfast'}
              onClick={() => handleTest('steadfast')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#123B25] text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#FAF7F0] disabled:opacity-50"
            >
              <Wifi className="w-3.5 h-3.5" />
              <span>{testingId === 'steadfast' ? 'Testing...' : 'Test Connection'}</span>
            </button>
            {isSuperAdmin && (
              <button
                type="button"
                disabled={savingId === 'steadfast'}
                onClick={() => handleSave('steadfast')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5 text-[#DFC784]" />
                <span>{savingId === 'steadfast' ? 'Saving...' : 'Save Settings'}</span>
              </button>
            )}
          </div>

          {feedback.steadfast && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs border ${
                feedback.steadfast.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : feedback.steadfast.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-900'
                    : 'bg-[#FAF7F0] border-[#DFC784] text-[#123B25]'
              }`}
            >
              {feedback.steadfast.message}
            </div>
          )}
        </div>

        {/* ==================== PATHAO COURIER CARD ==================== */}
        <div className="bg-white rounded-xl border-2 border-[#123B25]/15 p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-100 pb-3.5">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2.5">
                <PathaoLogo className="h-7 w-auto" />
                <div>
                  <h4 className="font-serif text-lg font-semibold text-[#123B25]">Pathao Courier API</h4>
                  <p className="text-[11px] font-mono text-neutral-500">
                    {pathao?.baseUrl || 'https://courier-api-sandbox.pathao.com'}
                  </p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              {renderStatusBadge(pathao)}
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#123B25] bg-[#FAF7F0] px-2.5 py-1.5 rounded-lg border border-[#DFC784]/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(pathao?.enabled)}
                  disabled={!isSuperAdmin || togglingId === 'pathao'}
                  onChange={(e) => handleToggle('pathao', e.target.checked)}
                  className="rounded accent-[#123B25]"
                />
                <span>{pathao?.enabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Client ID {pathao?.fields?.clientId?.configured && <span className="text-emerald-700 font-mono">({pathao.fields.clientId.masked})</span>}
              </label>
              <input
                type="text"
                value={pathaoForm.clientId}
                disabled={!isSuperAdmin}
                onChange={(e) => setPathaoForm((p) => ({ ...p, clientId: e.target.value }))}
                placeholder={pathao?.fields?.clientId?.configured ? 'Saved — enter to replace' : 'Pathao Client ID'}
                autoComplete="off"
                className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Client Secret {pathao?.fields?.clientSecret?.configured && <span className="text-emerald-700 font-mono">(Saved)</span>}
              </label>
              <div className="relative">
                <input
                  type={showSecrets.pathaoSecret ? 'text' : 'password'}
                  value={pathaoForm.clientSecret}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setPathaoForm((p) => ({ ...p, clientSecret: e.target.value }))}
                  placeholder={pathao?.fields?.clientSecret?.configured ? '••••••••' : 'Pathao Client Secret'}
                  autoComplete="new-password"
                  className="w-full px-3 py-2 pr-9 text-xs font-mono border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
                />
                <button
                  type="button"
                  onClick={() => setShowSecrets((p) => ({ ...p, pathaoSecret: !p.pathaoSecret }))}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                  aria-label="Toggle Pathao Client Secret visibility"
                >
                  {showSecrets.pathaoSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Username (Email) {pathao?.fields?.username?.configured && <span className="text-emerald-700 font-mono">({pathao.fields.username.masked})</span>}
              </label>
              <input
                type="text"
                value={pathaoForm.username}
                disabled={!isSuperAdmin}
                onChange={(e) => setPathaoForm((p) => ({ ...p, username: e.target.value }))}
                placeholder={pathao?.fields?.username?.configured ? 'Saved — enter to replace' : 'merchant@example.com'}
                autoComplete="off"
                className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Password {pathao?.fields?.password?.configured && <span className="text-emerald-700 font-mono">(Saved)</span>}
              </label>
              <div className="relative">
                <input
                  type={showSecrets.pathaoPass ? 'text' : 'password'}
                  value={pathaoForm.password}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setPathaoForm((p) => ({ ...p, password: e.target.value }))}
                  placeholder={pathao?.fields?.password?.configured ? '••••••••' : 'Pathao Account Password'}
                  autoComplete="new-password"
                  className="w-full px-3 py-2 pr-9 text-xs font-mono border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
                />
                <button
                  type="button"
                  onClick={() => setShowSecrets((p) => ({ ...p, pathaoPass: !p.pathaoPass }))}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                  aria-label="Toggle Pathao Password visibility"
                >
                  {showSecrets.pathaoPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Environment Mode</label>
              <select
                value={pathaoForm.mode}
                disabled={!isSuperAdmin}
                onChange={(e) => setPathaoForm((p) => ({ ...p, mode: e.target.value as IntegrationMode }))}
                className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
              >
                <option value="sandbox">Sandbox (Testing)</option>
                <option value="production">Production (Live Dispatch)</option>
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-neutral-700">Pickup Store Selection</label>
                {isSuperAdmin && (
                  <button
                    type="button"
                    disabled={loadingStores}
                    onClick={handleFetchPathaoStores}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#123B25] hover:underline disabled:opacity-50"
                  >
                    <Store className="w-3 h-3" />
                    <span>{loadingStores ? 'Loading...' : 'Fetch Stores'}</span>
                  </button>
                )}
              </div>
              {pathaoStores.length > 0 ? (
                <select
                  value={pathaoForm.storeId}
                  disabled={!isSuperAdmin}
                  onChange={(e) => {
                    const chosen = pathaoStores.find((s) => s.storeId === e.target.value);
                    setPathaoForm((p) => ({
                      ...p,
                      storeId: e.target.value,
                      storeName: chosen?.storeName || '',
                    }));
                  }}
                  className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
                >
                  <option value="">Select Pathao Pickup Store...</option>
                  {pathaoStores.map((s) => (
                    <option key={s.storeId} value={s.storeId}>
                      {s.storeName} (ID: {s.storeId})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={pathaoForm.storeId}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setPathaoForm((p) => ({ ...p, storeId: e.target.value }))}
                  placeholder={pathao?.storeId ? `Store ID: ${pathao.storeId}` : 'Pathao Store ID (or click Fetch Stores)'}
                  className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
                />
              )}
              {pathaoForm.storeName && (
                <p className="text-[10px] text-emerald-700 mt-1">Selected hub: {pathaoForm.storeName}</p>
              )}
            </div>
          </div>

          <p className="text-[11px] text-neutral-500">
            {pathao?.lastTestMessage || 'Not connected. Save your official Pathao OAuth credentials, test connection, and select a Pickup Store.'}
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-neutral-100">
            <button
              type="button"
              disabled={testingId === 'pathao'}
              onClick={() => handleTest('pathao')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#123B25] text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#FAF7F0] disabled:opacity-50"
            >
              <Wifi className="w-3.5 h-3.5" />
              <span>{testingId === 'pathao' ? 'Testing...' : 'Test Connection'}</span>
            </button>
            {isSuperAdmin && (
              <button
                type="button"
                disabled={savingId === 'pathao'}
                onClick={() => handleSave('pathao')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5 text-[#DFC784]" />
                <span>{savingId === 'pathao' ? 'Saving...' : 'Save Settings'}</span>
              </button>
            )}
          </div>

          {feedback.pathao && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs border ${
                feedback.pathao.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : feedback.pathao.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-900'
                    : 'bg-[#FAF7F0] border-[#DFC784] text-[#123B25]'
              }`}
            >
              {feedback.pathao.message}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
