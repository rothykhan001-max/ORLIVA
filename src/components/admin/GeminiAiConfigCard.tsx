import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { independentFetch } from '../../lib/independentApi';

type GeminiConnectionStatus = 'not_configured' | 'disabled' | 'untested' | 'connected' | 'error';

interface GeminiModelOption {
  id: string;
  label: string;
  tier: 'standard' | 'paid_tier';
  description: string;
}

interface GeminiUsageStats {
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

interface PublicGeminiConfig {
  enabled: boolean;
  model: string;
  fallbackModel: string;
  allowedModels: GeminiModelOption[];
  keySource: 'server_env' | 'encrypted_admin_vault' | 'none';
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

interface GeminiTestResponse {
  ok: boolean;
  connectionStatus: GeminiConnectionStatus;
  message: string;
  modelTested?: string;
  keySourceTested?: string;
  latencyMs?: number;
  errorCode?: string;
  usageMetadata?: {
    promptTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
  config?: PublicGeminiConfig;
}

const FALLBACK_MODEL_OPTIONS: GeminiModelOption[] = [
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
];

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString();
}

export const GeminiAiConfigCard: React.FC = () => {
  const { activeAdminRole, getAdminAuthHeaders, reloadRuntimeConfig, pushToast } = useStore();
  const isSuperAdmin = activeAdminRole === 'super_admin';

  const [config, setConfig] = useState<PublicGeminiConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removingKey, setRemovingKey] = useState(false);

  const [enabled, setEnabled] = useState(true);
  const [selectedModel, setSelectedModel] = useState('gemini-3.5-flash-lite');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKeyInputText, setShowKeyInputText] = useState(false);
  const [replaceMode, setReplaceMode] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [loadError, setLoadError] = useState('');

  const applyServerConfig = useCallback((cfg: PublicGeminiConfig) => {
    setConfig(cfg);
    setEnabled(cfg.enabled);
    setSelectedModel(cfg.model || 'gemini-3.5-flash-lite');
    if (!cfg.adminKeyConfigured && !cfg.envKeyConfigured) {
      setReplaceMode(true);
    } else {
      setReplaceMode(false);
    }
  }, []);

  const fetchConfig = useCallback(async () => {
    if (!isSuperAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await independentFetch('/api/admin/gemini/config', { headers });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        config?: PublicGeminiConfig;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.config) {
        setLoadError(data.error || 'Could not load Gemini AI Configuration.');
        return;
      }
      applyServerConfig(data.config);
    } catch {
      setLoadError('Unable to reach server to load Gemini AI Configuration.');
    } finally {
      setLoading(false);
    }
  }, [applyServerConfig, getAdminAuthHeaders, isSuperAdmin]);

  useEffect(() => {
    void fetchConfig();
  }, [fetchConfig]);

  if (!isSuperAdmin) {
    return (
      <div className="bg-white rounded-2xl border border-neutral-200 p-6 max-w-4xl">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-amber-50 text-amber-700 border border-amber-200">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-serif text-2xl font-semibold text-[#123B25]">Gemini AI Configuration</h2>
            <p className="text-xs text-neutral-600 mt-1">
              Access restricted. Only verified Super Admins can view or modify Gemini AI credentials and model settings.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const modelOptions =
    config?.allowedModels && config.allowedModels.length > 0
      ? config.allowedModels
      : FALLBACK_MODEL_OPTIONS;
  const activeModelMeta = modelOptions.find((m) => m.id === selectedModel);
  const connectionStatus: GeminiConnectionStatus = config?.connectionStatus || 'not_configured';

  const statusBadge = (() => {
    switch (connectionStatus) {
      case 'connected':
        return {
          label: 'Connected',
          cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
          icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />,
        };
      case 'error':
        return {
          label: 'Connection Error',
          cls: 'bg-red-50 text-red-800 border-red-200',
          icon: <XCircle className="w-3.5 h-3.5 text-red-600" />,
        };
      case 'disabled':
        return {
          label: 'Disabled',
          cls: 'bg-neutral-100 text-neutral-700 border-neutral-300',
          icon: <Lock className="w-3.5 h-3.5 text-neutral-500" />,
        };
      case 'untested':
        return {
          label: 'Untested',
          cls: 'bg-amber-50 text-amber-800 border-amber-200',
          icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />,
        };
      default:
        return {
          label: 'Not Configured',
          cls: 'bg-amber-50 text-amber-800 border-amber-200',
          icon: <KeyRound className="w-3.5 h-3.5 text-amber-600" />,
        };
    }
  })();

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setTestFeedback(null);
    try {
      const headers = await getAdminAuthHeaders();
      const bodyPayload: Record<string, unknown> = {
        enabled,
        model: selectedModel,
      };
      if (apiKeyInput.trim()) {
        bodyPayload.apiKey = apiKeyInput.trim();
      }
      const resp = await independentFetch('/api/admin/gemini/config', {
        method: 'PUT',
        headers,
        body: JSON.stringify(bodyPayload),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        config?: PublicGeminiConfig;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.config) {
        pushToast(data.error || 'Failed to save Gemini AI configuration.', 'error');
        return;
      }
      applyServerConfig(data.config);
      setApiKeyInput('');
      setShowKeyInputText(false);
      await reloadRuntimeConfig();
      pushToast('Gemini AI Configuration saved securely on the server.', 'success');
    } catch {
      pushToast('Network error while saving Gemini AI configuration.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestFeedback(null);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await independentFetch('/api/admin/gemini/test', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: selectedModel,
          apiKey: apiKeyInput.trim() || undefined,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as GeminiTestResponse;
      if (data.config) {
        setConfig(data.config);
      }
      await reloadRuntimeConfig();
      setTestFeedback({
        ok: Boolean(data.ok),
        text: data.message || (data.ok ? 'Gemini API connection verified.' : 'Gemini API test failed.'),
      });
      pushToast(
        data.ok ? data.message : data.message || 'Gemini API connection test failed.',
        data.ok ? 'success' : 'error'
      );
    } catch {
      setTestFeedback({ ok: false, text: 'Network error while testing Gemini API connection.' });
      pushToast('Unable to reach server for Gemini API connection test.', 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleRemoveAdminKey = async () => {
    setRemovingKey(true);
    setTestFeedback(null);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await independentFetch('/api/admin/gemini/config', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ clearAdminKey: true }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        config?: PublicGeminiConfig;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.config) {
        pushToast(data.error || 'Could not remove stored Admin API key.', 'error');
        return;
      }
      applyServerConfig(data.config);
      setApiKeyInput('');
      await reloadRuntimeConfig();
      pushToast('Encrypted Admin Gemini API key removed from server vault.', 'info');
    } catch {
      pushToast('Unable to reach server to remove saved key.', 'error');
    } finally {
      setRemovingKey(false);
    }
  };

  const cooldownActive =
    config?.usageStats?.cooldownUntil &&
    Date.parse(config.usageStats.cooldownUntil) > Date.now();

  return (
    <div className="space-y-6 max-w-4xl">
      <form
        onSubmit={handleSaveSettings}
        className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-6 shadow-xs"
      >
        {/* Header & Live Status */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-neutral-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-[#FAF7F0] text-[#123B25] border border-[#DFC784]/60 shrink-0">
              <Sparkles className="w-5 h-5 text-[#8C6D1F]" />
            </div>
            <div>
              <h2 className="font-serif text-2xl font-semibold text-[#123B25]">
                Gemini AI Configuration
              </h2>
              <p className="text-xs text-neutral-600 mt-1 leading-relaxed max-w-2xl">
                Manage AI product image analysis, catalog descriptions, AI Product Assistant, and English/Bengali translations independently for PutulHost &amp; MySQL. All storefront browsing, checkout, orders, and manual editing continue normally even if AI is disabled or unconfigured.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold ${statusBadge.cls}`}
            >
              {statusBadge.icon}
              <span>{statusBadge.label}</span>
            </span>
            <button
              type="button"
              onClick={() => void fetchConfig()}
              disabled={loading}
              title="Refresh configuration and usage stats"
              className="p-2 rounded-lg border border-neutral-200 text-neutral-600 hover:bg-neutral-50 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {loadError && (
          <div role="alert" className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
            {loadError}
          </div>
        )}

        {/* Enable / Disable Switch */}
        <div className="flex flex-wrap items-center justify-between gap-4 bg-[#FAF7F0] border border-[#E5DEC9] rounded-xl px-4 py-3.5">
          <div>
            <p className="text-sm font-semibold text-[#123B25]">Enable Gemini AI Features</p>
            <p className="text-xs text-neutral-600 mt-0.5">
              Controls AI product descriptions, packaging vision analysis, AI Assistant, and EN/BN translations across Admin Panel.
            </p>
          </div>
          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-neutral-300 rounded-full peer peer-checked:bg-[#123B25] relative transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-5" />
            <span className="text-xs font-semibold text-[#123B25] min-w-[60px]">
              {enabled ? 'Enabled' : 'Disabled'}
            </span>
          </label>
        </div>

        {/* Credential Source & Replace API Key */}
        <div className="rounded-xl border border-neutral-200 p-4 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#123B25] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#8C6D1F]" />
                <span>Server API Key Configuration</span>
              </h3>
              <p className="text-xs text-neutral-600 mt-0.5">
                Production <code className="px-1 py-0.5 bg-neutral-100 rounded text-[11px]">GEMINI_API_KEY</code> server environment variable is preferred automatically when set. Otherwise, ORLIVA uses your encrypted Admin Vault key.
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span>AES-256-GCM Isolated Vault</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-neutral-50 border border-neutral-200 p-3">
              <p className="text-neutral-500 font-medium">Active Credential Source</p>
              <p className="text-sm font-semibold text-[#123B25] mt-0.5">
                {config?.keySource === 'server_env'
                  ? 'Server Environment (.env Preferred)'
                  : config?.keySource === 'encrypted_admin_vault'
                    ? 'Encrypted Admin Vault (Server Disk)'
                    : 'Not Configured'}
              </p>
              <p className="text-[11px] text-neutral-500 mt-1">
                Masked Active Key:{' '}
                <span className="font-mono font-semibold text-neutral-800">
                  {config?.maskedKey || 'None'}
                </span>
              </p>
            </div>

            <div className="rounded-lg bg-neutral-50 border border-neutral-200 p-3">
              <p className="text-neutral-500 font-medium">Encryption Key Isolation</p>
              <p className="text-sm font-semibold text-[#123B25] mt-0.5">
                {config?.encryptionInfo?.keyConfiguredViaEnv
                  ? 'GEMINI_CONFIG_ENCRYPTION_KEY (.env)'
                  : 'Dedicated Server Master Key (.gemini_master.key)'}
              </p>
              <p className="text-[11px] text-neutral-500 mt-1">
                Admin Vault Key:{' '}
                <span className="font-semibold text-neutral-800">
                  {config?.adminKeyConfigured ? 'Saved & Encrypted' : 'Not Stored'}
                </span>
                {config?.envKeyConfigured && config?.adminKeyConfigured
                  ? ' (fallback while .env key is active)'
                  : ''}
              </p>
            </div>
          </div>

          {config?.envKeyConfigured && (
            <div className="text-xs text-[#123B25] bg-[#FAF7F0] border border-[#DFC784]/70 rounded-lg px-3.5 py-2.5">
              <strong>Server Environment Priority:</strong> <code className="text-[11px]">GEMINI_API_KEY</code> is configured on your Node.js host and takes precedence over the Admin Vault key. Saving an Admin key here stores an encrypted fallback if <code className="text-[11px]">GEMINI_API_KEY</code> is later removed from <code className="text-[11px]">.env</code>.
            </div>
          )}

          {/* Replace / Enter Key Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            {!replaceMode ? (
              <button
                type="button"
                onClick={() => setReplaceMode(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#123B25]/25 text-[#123B25] hover:bg-[#FAF7F0]"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{config?.adminKeyConfigured ? 'Replace API Key' : 'Enter Admin API Key'}</span>
              </button>
            ) : (
              <div className="w-full space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="orliva-gemini-api-key" className="block text-xs font-medium text-neutral-700">
                    {config?.adminKeyConfigured ? 'Replacement Gemini API Key (Stored Encrypted)' : 'New Gemini API Key (Stored Encrypted)'}
                  </label>
                  {(config?.adminKeyConfigured || config?.envKeyConfigured) && (
                    <button
                      type="button"
                      onClick={() => {
                        setReplaceMode(false);
                        setApiKeyInput('');
                        setShowKeyInputText(false);
                      }}
                      className="text-[11px] font-medium text-neutral-500 hover:text-neutral-800"
                    >
                      Cancel Key Entry
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="orliva-gemini-api-key"
                    type={showKeyInputText ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder="Paste Gemini API key (never returned to browser after saving)"
                    className="w-full pr-10 pl-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#123B25]/25"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKeyInputText((prev) => !prev)}
                    aria-label={showKeyInputText ? 'Hide API key input' : 'Show API key input'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-800"
                  >
                    {showKeyInputText ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-neutral-500">
                  Leave empty to keep your existing server key unchanged. The key is encrypted with AES-256-GCM before storage and never sent back in API responses.
                </p>
              </div>
            )}

            {config?.adminKeyConfigured && (
              <button
                type="button"
                disabled={removingKey}
                onClick={() => void handleRemoveAdminKey()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{removingKey ? 'Removing...' : 'Remove Saved Admin Key'}</span>
              </button>
            )}
          </div>
        </div>

        {/* AI Model Selection */}
        <div className="space-y-2">
          <label htmlFor="orliva-gemini-model" className="flex items-center gap-2 text-sm font-semibold text-[#123B25]">
            <Cpu className="w-4 h-4 text-[#8C6D1F]" />
            <span>AI Model Selection</span>
          </label>
          <select
            id="orliva-gemini-model"
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-900 focus:outline-none focus:ring-2 focus:ring-[#123B25]/25"
          >
            {modelOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} ({m.id}){m.tier === 'paid_tier' ? ' — Paid Key Required' : ''}
              </option>
            ))}
          </select>
          {activeModelMeta && (
            <p className="text-xs text-neutral-600">
              {activeModelMeta.description} Fallback model:{' '}
              <span className="font-mono text-[11px]">{config?.fallbackModel || 'gemini-4-hydrogen'}</span>.
            </p>
          )}
        </div>

        {/* Live Test Feedback */}
        {testFeedback && (
          <div
            role={testFeedback.ok ? 'status' : 'alert'}
            className={`rounded-xl border px-4 py-3 text-xs flex items-start gap-2.5 ${
              testFeedback.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {testFeedback.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            )}
            <span>{testFeedback.text}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-100">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={testing || saving}
              onClick={() => void handleTestConnection()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 border border-[#123B25] text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#FAF7F0] disabled:opacity-50"
            >
              <Activity className={`w-3.5 h-3.5 ${testing ? 'animate-pulse' : ''}`} />
              <span>{testing ? 'Testing Live Connection...' : 'Test API Connection'}</span>
            </button>

            <button
              type="submit"
              disabled={saving || testing}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>{saving ? 'Saving Settings...' : 'Save Settings'}</span>
            </button>
          </div>

          {config?.updatedAt && (
            <p className="text-[11px] text-neutral-500">
              Last updated {formatDateTime(config.updatedAt)}
              {config.updatedBy ? ` by ${config.updatedBy}` : ''}
            </p>
          )}
        </div>
      </form>

      {/* API Usage & Error Diagnostics Card */}
      <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[#123B25]">
            <Activity className="w-4 h-4 text-[#8C6D1F]" />
            <h3 className="font-serif text-lg font-semibold">API Usage &amp; Connection Diagnostics</h3>
          </div>
          {config?.lastTestedAt && (
            <span className="text-[11px] text-neutral-500">
              Last tested: {formatDateTime(config.lastTestedAt)}
              {typeof config.lastTestLatencyMs === 'number' ? ` (${config.lastTestLatencyMs}ms)` : ''}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl bg-[#FAF7F0] border border-[#E5DEC9] p-3">
            <p className="text-neutral-500">Total API Calls</p>
            <p className="text-lg font-bold text-[#123B25] mt-0.5">
              {config?.usageStats?.totalRequests ?? 0}
            </p>
          </div>
          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3">
            <p className="text-emerald-800">Successful Calls</p>
            <p className="text-lg font-bold text-emerald-900 mt-0.5">
              {config?.usageStats?.successfulRequests ?? 0}
            </p>
          </div>
          <div className="rounded-xl bg-red-50/60 border border-red-200 p-3">
            <p className="text-red-800">Failed Calls</p>
            <p className="text-lg font-bold text-red-900 mt-0.5">
              {config?.usageStats?.failedRequests ?? 0}
            </p>
          </div>
          <div className="rounded-xl bg-neutral-50 border border-neutral-200 p-3">
            <p className="text-neutral-500">Tokens Used</p>
            <p className="text-lg font-bold text-[#123B25] mt-0.5">
              {(config?.usageStats?.totalTokensUsed ?? 0).toLocaleString()}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-neutral-700">
          <div className="rounded-lg border border-neutral-200 px-3.5 py-2.5 space-y-1">
            <p>
              <span className="text-neutral-500">Verified Model:</span>{' '}
              <span className="font-mono font-medium">
                {config?.lastVerifiedModel || 'Not yet tested'}
              </span>
            </p>
            <p>
              <span className="text-neutral-500">Last Used:</span>{' '}
              <span>{formatDateTime(config?.usageStats?.lastUsedAt)}</span>
              {config?.usageStats?.lastModelUsed ? (
                <span className="font-mono text-[11px] text-neutral-500">
                  {' '}
                  ({config.usageStats.lastModelUsed})
                </span>
              ) : null}
            </p>
            {(config?.usageStats?.lastPromptTokens !== undefined ||
              config?.usageStats?.lastOutputTokens !== undefined) && (
              <p>
                <span className="text-neutral-500">Last Call Tokens:</span>{' '}
                <span>
                  {config?.usageStats?.lastPromptTokens ?? 0} in / {config?.usageStats?.lastOutputTokens ?? 0} out
                </span>
              </p>
            )}
          </div>

          <div className="rounded-lg border border-neutral-200 px-3.5 py-2.5 space-y-1">
            <p>
              <span className="text-neutral-500">Last Verification Note:</span>{' '}
              <span>{config?.lastTestMessage || 'Run "Test API Connection" to verify live access.'}</span>
            </p>
            {cooldownActive && (
              <p className="text-amber-800 font-medium">
                Quota Cooldown Active Until: {formatDateTime(config?.usageStats?.cooldownUntil)}
              </p>
            )}
          </div>
        </div>

        {config?.usageStats?.lastErrorMessage && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-900 space-y-1">
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span>
                Last API Error
                {config.usageStats.lastErrorCode ? ` (${config.usageStats.lastErrorCode})` : ''}
              </span>
              <span className="font-normal text-[11px] text-red-700">
                {formatDateTime(config.usageStats.lastErrorAt)}
              </span>
            </div>
            <p className="leading-relaxed">{config.usageStats.lastErrorMessage}</p>
          </div>
        )}
      </div>
    </div>
  );
};
