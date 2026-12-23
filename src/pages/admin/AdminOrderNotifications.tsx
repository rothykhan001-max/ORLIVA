import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Clock,
  KeyRound,
  RefreshCw,
  RotateCw,
  Save,
  Send,
  ShieldCheck,
  Volume2,
  XCircle,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { independentFetch, readCsrfCookie } from '../../lib/independentApi';
import type { NotificationEventKey, TelegramNotificationRecord } from '../../types/orliva';
import { playNewOrderChime } from '../../utils/soundAlert';
import { DataPagination } from '../../components/admin/DataPagination';

interface TelegramSettingsResponse {
  ok?: boolean;
  error?: string;
  settings?: {
    enabled: boolean;
    chatId: string;
    tokenConfigured: boolean;
    maskedToken: string;
    envTokenConfigured?: boolean;
    updatedAt?: string;
    updatedBy?: string;
  };
}

type NotificationSubmenu =
  | 'center'
  | 'new_order'
  | 'new_customer'
  | 'payment_received'
  | 'payment_verification'
  | 'low_stock'
  | 'cancelled_order'
  | 'delivered_order'
  | 'logs';

interface AdminOrderNotificationsProps {
  activeSubmenu?: string;
}

const EVENT_METADATA: Array<{
  key: NotificationEventKey;
  label: string;
  description: string;
  targetModule: string;
  targetSubmenu: string;
  sampleTitle: string;
  sampleMessage: string;
}> = [
  {
    key: 'new_order',
    label: 'New Order Notification',
    description: 'Alert when a customer submits a new Cash on Delivery or Online order.',
    targetModule: 'orders',
    targetSubmenu: 'new',
    sampleTitle: 'New Order Placed (Test)',
    sampleMessage: 'Test alert for a new customer order ORL-TEST-1001 totaling ৳1,850.',
  },
  {
    key: 'new_customer',
    label: 'New Customer Notification',
    description: 'Notify when a first-time buyer registers or completes initial checkout.',
    targetModule: 'customers',
    targetSubmenu: 'all',
    sampleTitle: 'New Customer Registered (Test)',
    sampleMessage: 'Test alert: A new customer profile was created in the CRM.',
  },
  {
    key: 'payment_received',
    label: 'Payment Received Notification',
    description: 'Trigger when bKash, Nagad, or COD settlement payment is marked Paid.',
    targetModule: 'payments',
    targetSubmenu: 'history',
    sampleTitle: 'Payment Confirmed (Test)',
    sampleMessage: 'Test alert: Verified payment of ৳1,450 settled successfully.',
  },
  {
    key: 'payment_verification',
    label: 'Payment Verification Notification',
    description: 'Notify Super Admin immediately when a manual TrxID requires verification.',
    targetModule: 'payments',
    targetSubmenu: 'verification',
    sampleTitle: 'Payment Verification Needed (Test)',
    sampleMessage: 'Test alert: A new bKash/Nagad transaction ID is awaiting manual review.',
  },
  {
    key: 'low_stock',
    label: 'Low Stock Alert Notification',
    description: 'Trigger when any SKU falls at or below its minimum stock alert threshold.',
    targetModule: 'inventory',
    targetSubmenu: 'low_stock',
    sampleTitle: 'Low Stock Warning (Test)',
    sampleMessage: 'Test alert: Botanical Radiance Serum reached low stock threshold.',
  },
  {
    key: 'cancelled_order',
    label: 'Cancelled Order Notification',
    description: 'Notify when an order is cancelled and reserved inventory is restored.',
    targetModule: 'orders',
    targetSubmenu: 'cancelled',
    sampleTitle: 'Order Cancelled (Test)',
    sampleMessage: 'Test alert: An order was cancelled and items returned to stock.',
  },
  {
    key: 'delivered_order',
    label: 'Delivered Order Notification',
    description: 'Notify when courier delivery sync confirms parcel delivered to customer.',
    targetModule: 'orders',
    targetSubmenu: 'delivered',
    sampleTitle: 'Order Delivered (Test)',
    sampleMessage: 'Test alert: Steadfast courier confirmed parcel delivery.',
  },
];

const VALID_SUBMENUS: NotificationSubmenu[] = [
  'center',
  'new_order',
  'new_customer',
  'payment_received',
  'payment_verification',
  'low_stock',
  'cancelled_order',
  'delivered_order',
  'logs',
];

export const AdminOrderNotifications: React.FC<AdminOrderNotificationsProps> = ({
  activeSubmenu,
}) => {
  const {
    storeSettings,
    updateStoreSettings,
    pushToast,
    activeAdminRole,
    firebaseUser,
    notificationPreferences,
    updateNotificationPreferences,
    notificationFeed,
    markNotificationsRead,
    triggerAdminNotificationEvent,
  } = useStore();

  const isSuperAdmin = activeAdminRole === 'super_admin';
  const [subTab, setSubTab] = useState<NotificationSubmenu>('center');

  useEffect(() => {
    if (activeSubmenu && VALID_SUBMENUS.includes(activeSubmenu as NotificationSubmenu)) {
      setSubTab(activeSubmenu as NotificationSubmenu);
    }
  }, [activeSubmenu]);

  // Sound alert settings (preserved unchanged)
  const [soundEnabled, setSoundEnabled] = useState(storeSettings.adminSoundEnabled ?? true);
  const [soundVolume, setSoundVolume] = useState(storeSettings.adminSoundVolume ?? 0.7);

  // Telegram Bot API settings (raw Bot Token is NEVER read from server or stored in browser storage)
  const [telegramEnabled, setTelegramEnabled] = useState(Boolean(storeSettings.telegramAlertsEnabled));
  const [telegramChatId, setTelegramChatId] = useState(storeSettings.adminTelegramChatId || '9138502085');
  const [botTokenInput, setBotTokenInput] = useState('');
  const [tokenConfigured, setTokenConfigured] = useState(false);
  const [maskedToken, setMaskedToken] = useState('');
  const [loadingSettings, setLoadingSettings] = useState(true);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [telegramFeedback, setTelegramFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [history, setHistory] = useState<TelegramNotificationRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Pagination for logs
  const [feedPage, setFeedPage] = useState(1);
  const [feedPageSize, setFeedPageSize] = useState(20);
  const [telegramPage, setTelegramPage] = useState(1);
  const [telegramPageSize, setTelegramPageSize] = useState(20);

  const getAuthHeaders = useCallback(
    async (includeJson = false): Promise<Record<string, string>> => {
      const headers: Record<string, string> = {};
      if (includeJson) {
        headers['Content-Type'] = 'application/json';
      }
      const csrf = readCsrfCookie();
      if (csrf) {
        headers['X-CSRF-Token'] = csrf;
      }
      if (firebaseUser && typeof firebaseUser.getIdToken === 'function') {
        try {
          const idToken = await firebaseUser.getIdToken();
          if (idToken) {
            headers.Authorization = `Bearer ${idToken}`;
          }
        } catch {
          // Non-blocking fallback for cookie/preview mode
        }
      }
      return headers;
    },
    [firebaseUser]
  );

  const fetchTelegramSettings = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const headers = await getAuthHeaders(false);
      const resp = await independentFetch('/api/telegram/settings', { headers });
      const data = (await resp.json().catch(() => ({}))) as TelegramSettingsResponse;
      if (resp.ok && data.ok && data.settings) {
        setTelegramEnabled(Boolean(data.settings.enabled));
        setTelegramChatId(data.settings.chatId || '9138502085');
        setTokenConfigured(Boolean(data.settings.tokenConfigured));
        setMaskedToken(data.settings.maskedToken || '');
      }
    } catch {
      // Keep current state on transient error
    } finally {
      setLoadingSettings(false);
    }
  }, [getAuthHeaders]);

  const fetchHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const headers = await getAuthHeaders(false);
      const resp = await independentFetch('/api/telegram/notifications', { headers });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        notifications?: TelegramNotificationRecord[];
      };
      if (resp.ok && data.ok && Array.isArray(data.notifications)) {
        setHistory(data.notifications);
      }
    } catch {
      // Ignore transient network errors when loading history
    } finally {
      setLoadingHistory(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    fetchTelegramSettings();
    fetchHistory();
  }, [fetchTelegramSettings, fetchHistory]);

  useEffect(() => {
    const hasPending = history.some((rec) => rec.status === 'pending');
    if (!hasPending) return;
    const timer = window.setTimeout(() => {
      void fetchHistory();
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [history, fetchHistory]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      pushToast('Only Super Admin can update notification credentials.', 'error');
      return;
    }

    const trimmedChatId = telegramChatId.trim();
    const trimmedToken = botTokenInput.trim();

    if (!trimmedChatId) {
      const msg = 'Telegram Chat ID is required.';
      setTelegramFeedback({ type: 'error', message: msg });
      pushToast(msg, 'error');
      return;
    }

    if (telegramEnabled && !trimmedToken && !tokenConfigured) {
      const msg = 'Enter and save a valid Telegram Bot Token before enabling Telegram Alerts.';
      setTelegramFeedback({ type: 'error', message: msg });
      pushToast(msg, 'error');
      return;
    }

    setSaving(true);
    setTelegramFeedback(null);

    try {
      const headers = await getAuthHeaders(true);
      const resp = await independentFetch('/api/telegram/settings', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          enabled: telegramEnabled,
          chatId: trimmedChatId,
          botToken: trimmedToken || undefined,
          adminRole: activeAdminRole,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as TelegramSettingsResponse;

      if (!resp.ok || !data.ok || !data.settings) {
        const errMsg = data.error || 'Failed to save Telegram settings on server.';
        setTelegramFeedback({ type: 'error', message: errMsg });
        pushToast(errMsg, 'error');
        setSaving(false);
        return;
      }

      setTelegramEnabled(Boolean(data.settings.enabled));
      setTelegramChatId(data.settings.chatId || trimmedChatId);
      setTokenConfigured(Boolean(data.settings.tokenConfigured));
      setMaskedToken(data.settings.maskedToken || '');
      // Always clear raw Bot Token input after saving so it never lingers in memory
      setBotTokenInput('');

      await updateStoreSettings(
        {
          telegramAlertsEnabled: Boolean(data.settings.enabled),
          adminTelegramChatId: data.settings.chatId || trimmedChatId,
          adminSoundEnabled: soundEnabled,
          adminSoundVolume: Number(soundVolume),
        },
        'Order sound alerts and Telegram Bot settings saved securely!'
      );

      await updateNotificationPreferences({
        soundEnabled,
        soundVolume: Number(soundVolume),
        telegramEnabled: Boolean(data.settings.enabled),
      });

      setTelegramFeedback({
        type: 'success',
        message: 'Telegram Bot settings encrypted and saved on the server.',
      });
    } catch {
      const msg = 'Unable to reach the server to save Telegram settings.';
      setTelegramFeedback({ type: 'error', message: msg });
      pushToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestSound = () => {
    playNewOrderChime(Number(soundVolume), true);
    pushToast('Played test notification chime.', 'info');
  };

  const handleTestTelegram = async () => {
    if (!isSuperAdmin) {
      pushToast('Only Super Admin can test Telegram notification delivery.', 'error');
      return;
    }

    const trimmedChatId = telegramChatId.trim();
    const trimmedToken = botTokenInput.trim();

    if (!trimmedToken && !tokenConfigured) {
      const msg = 'Telegram Bot Token is not configured. Paste your BotFather token first.';
      setTelegramFeedback({ type: 'error', message: msg });
      pushToast(msg, 'error');
      return;
    }

    if (!trimmedChatId) {
      const msg = 'Enter a Telegram Chat ID before testing connection.';
      setTelegramFeedback({ type: 'error', message: msg });
      pushToast(msg, 'error');
      return;
    }

    setTesting(true);
    setTelegramFeedback(null);
    try {
      const headers = await getAuthHeaders(true);
      const resp = await independentFetch('/api/telegram/test', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          chatId: trimmedChatId,
          botToken: trimmedToken || undefined,
          adminRole: activeAdminRole,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        messageId?: number | string;
        error?: string;
      };

      if (resp.ok && data.ok) {
        const okMsg = data.messageId
          ? `Test Telegram message delivered (Message ID: ${data.messageId}).`
          : 'Test Telegram message delivered successfully.';
        setTelegramFeedback({ type: 'success', message: okMsg });
        pushToast(okMsg, 'success');
      } else {
        const errMsg = data.error || 'Telegram connection test failed.';
        setTelegramFeedback({ type: 'error', message: errMsg });
        pushToast(errMsg, 'error');
      }
      await fetchHistory();
    } catch {
      const errMsg = 'Unable to reach Telegram notification server.';
      setTelegramFeedback({ type: 'error', message: errMsg });
      pushToast(errMsg, 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleRetry = async (record: TelegramNotificationRecord) => {
    if (!isSuperAdmin) return;
    setRetryingId(record.id);
    try {
      const headers = await getAuthHeaders(true);
      const resp = await independentFetch('/api/telegram/retry', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          recordId: record.id,
          adminRole: activeAdminRole,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (resp.ok && data.ok) {
        pushToast(`Successfully resent Telegram alert for ${record.orderNumber}`, 'success');
      } else {
        pushToast(data.error || 'Retry failed.', 'error');
      }
      await fetchHistory();
    } catch {
      pushToast('Network error during retry.', 'error');
    } finally {
      setRetryingId(null);
    }
  };

  const handleToggleEvent = async (key: NotificationEventKey) => {
    const current = Boolean(notificationPreferences.events?.[key]);
    await updateNotificationPreferences({
      events: {
        ...notificationPreferences.events,
        [key]: !current,
      },
    });
  };

  const selectedEventMeta = EVENT_METADATA.find((e) => e.key === subTab) || null;

  const filteredEventFeed = useMemo(() => {
    if (selectedEventMeta) {
      return notificationFeed.filter((item) => item.eventType === selectedEventMeta.key);
    }
    return notificationFeed;
  }, [notificationFeed, selectedEventMeta]);

  const pagedFeed = useMemo(() => {
    const start = (feedPage - 1) * feedPageSize;
    return notificationFeed.slice(start, start + feedPageSize);
  }, [notificationFeed, feedPage, feedPageSize]);

  const pagedTelegramHistory = useMemo(() => {
    const start = (telegramPage - 1) * telegramPageSize;
    return history.slice(start, start + telegramPageSize);
  }, [history, telegramPage, telegramPageSize]);

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8C6D1F]">
            Notifications &amp; Alerts
          </p>
          <h1 className="font-serif text-3xl font-semibold text-[#123B25] mt-0.5">
            Order Sound Alerts &amp; Telegram Bot
          </h1>
          <p className="text-xs text-neutral-600 mt-1">
            Manage real-time dashboard alert events, admin sound chimes, encrypted Telegram Bot delivery, and notification logs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => markNotificationsRead()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-[#123B25]/20 bg-white text-[#123B25] rounded-lg hover:bg-[#F0EBDD]"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>Mark All Read</span>
          </button>
          <button
            type="button"
            onClick={fetchHistory}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-[#123B25]/20 bg-white text-[#123B25] rounded-lg hover:bg-[#F0EBDD] transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} />
            <span>Refresh Alerts Log</span>
          </button>
        </div>
      </div>

      {/* Submenu Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('center')}
          className={`px-3.5 py-2 text-xs font-medium rounded-lg ${
            subTab === 'center'
              ? 'bg-[#123B25] text-[#FAF7F0]'
              : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
          }`}
        >
          Notification Center &amp; Telegram
        </button>
        {EVENT_METADATA.map((ev) => (
          <button
            key={ev.key}
            type="button"
            onClick={() => setSubTab(ev.key)}
            className={`px-3 py-2 text-xs font-medium rounded-lg ${
              subTab === ev.key
                ? 'bg-[#123B25] text-[#FAF7F0]'
                : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
            }`}
          >
            {ev.label.replace(' Notification', '')}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setSubTab('logs')}
          className={`px-3.5 py-2 text-xs font-medium rounded-lg ${
            subTab === 'logs'
              ? 'bg-[#123B25] text-[#FAF7F0]'
              : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
          }`}
        >
          Logs &amp; History ({history.length + notificationFeed.length})
        </button>
      </div>

      {/* Center Tab: Sound + Telegram + Event Matrix + Live Feed */}
      {subTab === 'center' && (
        <div className="space-y-6">
          {/* Existing Sound & Telegram Bot Form (Preserved Intact) */}
          <form onSubmit={handleSave} className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-6 shadow-xs">
            <div className="flex items-center justify-between border-b border-neutral-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-[#123B25] text-[#DFC784]">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                    Notification Preferences &amp; Telegram Configuration
                  </h3>
                  <p className="text-xs text-neutral-500">
                    Manage audio chime alerts and encrypted server-side Telegram Bot notification routing.
                  </p>
                </div>
              </div>
              <button
                type="submit"
                disabled={!isSuperAdmin || saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-xl hover:bg-[#0B2618] shadow-sm disabled:opacity-60"
              >
                <Save className={`w-4 h-4 text-[#DFC784] ${saving ? 'animate-spin' : ''}`} />
                <span>{saving ? 'Saving...' : 'Save Preferences'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Sound Settings (unchanged) */}
              <div className="space-y-4 p-5 rounded-2xl bg-[#FAF7F0]/60 border border-neutral-200/80 flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Volume2 className="w-4 h-4 text-[#123B25]" />
                      <h4 className="font-semibold text-xs text-[#123B25]">Admin Dashboard Sound Alert</h4>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={soundEnabled}
                        onChange={(e) => setSoundEnabled(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-neutral-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#123B25]" />
                    </label>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-neutral-600 mb-1">
                      <span>Notification Volume</span>
                      <span className="font-mono font-medium">{Math.round(soundVolume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0.1"
                      max="1.0"
                      step="0.05"
                      value={soundVolume}
                      onChange={(e) => setSoundVolume(Number(e.target.value))}
                      className="w-full accent-[#123B25]"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleTestSound}
                  className="w-full py-2 bg-white border border-[#123B25]/20 text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#F0EBDD] transition-colors"
                >
                  Test Notification Sound
                </button>
              </div>

              {/* Telegram Order Alerts Card */}
              <div className="space-y-4 p-5 rounded-2xl bg-[#FAF7F0]/60 border border-neutral-200/80">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Send className="w-4 h-4 text-[#123B25]" />
                    <h4 className="font-semibold text-xs text-[#123B25]">Telegram Order Alerts</h4>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer" title="Enable/Disable Telegram Alerts">
                    <input
                      type="checkbox"
                      checked={telegramEnabled}
                      onChange={(e) => setTelegramEnabled(e.target.checked)}
                      disabled={loadingSettings || !isSuperAdmin}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-neutral-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#123B25]" />
                  </label>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-neutral-700" htmlFor="telegram-bot-token-input">
                      Telegram Bot Token
                    </label>
                    {tokenConfigured ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-mono font-medium">
                        <ShieldCheck className="w-3 h-3 text-emerald-700" />
                        Configured ({maskedToken})
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-medium">
                        <KeyRound className="w-3 h-3 text-amber-700" />
                        Not Configured
                      </span>
                    )}
                  </div>
                  <input
                    id="telegram-bot-token-input"
                    type="password"
                    autoComplete="new-password"
                    value={botTokenInput}
                    onChange={(e) => setBotTokenInput(e.target.value)}
                    disabled={!isSuperAdmin}
                    placeholder={
                      tokenConfigured
                        ? 'Enter new Bot Token to replace stored token'
                        : 'Paste newly generated BotFather token'
                    }
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
                  />
                  <p className="text-[11px] text-neutral-500 mt-1">
                    Encrypted at rest on the server and never returned to the browser. Leave blank to keep existing token.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1" htmlFor="telegram-chat-id-input">
                    Telegram Chat ID
                  </label>
                  <input
                    id="telegram-chat-id-input"
                    type="text"
                    value={telegramChatId}
                    onChange={(e) => setTelegramChatId(e.target.value)}
                    disabled={!isSuperAdmin}
                    placeholder="9138502085"
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
                  />
                </div>

                {telegramFeedback && (
                  <div
                    className={`flex items-start gap-2 p-2.5 rounded-lg text-[11px] border ${
                      telegramFeedback.type === 'success'
                        ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                        : 'bg-red-50 text-red-900 border-red-200'
                    }`}
                  >
                    {telegramFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    )}
                    <span>{telegramFeedback.message}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={!isSuperAdmin || saving}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-50 transition-colors"
                  >
                    <Save className={`w-3.5 h-3.5 text-[#DFC784] ${saving ? 'animate-spin' : ''}`} />
                    <span>{saving ? 'Saving...' : 'Save Settings'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!isSuperAdmin || testing}
                    onClick={handleTestTelegram}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-white border border-[#123B25]/25 text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#F0EBDD] disabled:opacity-50 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{testing ? 'Testing...' : 'Test Telegram Connection'}</span>
                  </button>
                </div>
              </div>
            </div>
          </form>

          {/* 7 Event Routing Matrix */}
          <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-4">
            <h3 className="font-serif text-xl font-semibold text-[#123B25]">Event-Based Alert Triggers</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {EVENT_METADATA.map((ev) => {
                const enabled = Boolean(notificationPreferences.events?.[ev.key]);
                return (
                  <div
                    key={ev.key}
                    className="p-4 rounded-xl border border-neutral-200 bg-[#FAF7F0]/40 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setSubTab(ev.key)}
                        className="text-xs font-semibold text-[#123B25] hover:underline text-left"
                      >
                        {ev.label}
                      </button>
                      <p className="text-[11px] text-neutral-600 mt-0.5">{ev.description}</p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={() => handleToggleEvent(ev.key)}
                        className="sr-only peer"
                      />
                      <div className="w-10 h-5 bg-neutral-200 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#123B25]" />
                    </label>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Specific Event View */}
      {selectedEventMeta && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-serif text-2xl font-semibold text-[#123B25]">{selectedEventMeta.label}</h2>
                <p className="text-xs text-neutral-600 mt-1">{selectedEventMeta.description}</p>
              </div>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#123B25] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(notificationPreferences.events?.[selectedEventMeta.key])}
                    onChange={() => handleToggleEvent(selectedEventMeta.key)}
                    className="accent-[#123B25] w-4 h-4"
                  />
                  <span>
                    {notificationPreferences.events?.[selectedEventMeta.key] ? 'Alert Active' : 'Muted'}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    await triggerAdminNotificationEvent({
                      eventType: selectedEventMeta.key,
                      title: selectedEventMeta.sampleTitle,
                      message: selectedEventMeta.sampleMessage,
                      targetModule: selectedEventMeta.targetModule,
                      targetSubmenu: selectedEventMeta.targetSubmenu,
                    });
                    pushToast(`Triggered test ${selectedEventMeta.label}.`, 'success');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618]"
                >
                  <Bell className="w-3.5 h-3.5 text-[#DFC784]" />
                  <span>Send Test Notification</span>
                </button>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-100 flex items-center justify-between">
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                Recent {selectedEventMeta.label} Feed ({filteredEventFeed.length})
              </h3>
            </div>
            <div className="divide-y divide-neutral-100">
              {filteredEventFeed.length === 0 ? (
                <p className="py-8 text-center text-xs text-neutral-500">
                  No alerts logged for this event type yet. Use "Send Test Notification" to verify routing.
                </p>
              ) : (
                filteredEventFeed.map((item) => (
                  <div key={item.id} className="px-5 py-3.5 flex items-center justify-between gap-4 text-xs">
                    <div>
                      <p className="font-semibold text-[#123B25]">{item.title}</p>
                      <p className="text-neutral-600 mt-0.5">{item.message}</p>
                      <p className="text-[11px] text-neutral-400 mt-1">{new Date(item.createdAt).toLocaleString()}</p>
                    </div>
                    {!item.read && (
                      <button
                        type="button"
                        onClick={() => markNotificationsRead([item.id])}
                        className="px-3 py-1 bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg text-[11px] font-medium text-[#123B25]"
                      >
                        Mark Read
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Logs & History (shows in center bottom AND dedicated logs tab) */}
      {(subTab === 'logs' || subTab === 'center') && (
        <div className="space-y-6">
          {subTab === 'logs' && (
            <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden shadow-xs">
              <div className="p-5 border-b border-neutral-100 flex items-center justify-between">
                <div>
                  <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                    System Notification Center Feed
                  </h3>
                  <p className="text-xs text-neutral-500">
                    All multi-event alerts generated across orders, payments, customers, and inventory.
                  </p>
                </div>
                <span className="text-xs font-mono px-2.5 py-1 bg-neutral-100 rounded-full text-neutral-700 font-medium">
                  {notificationFeed.length} Events
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#FAF7F0] border-b border-neutral-200 text-neutral-700 font-semibold">
                      <th className="py-3 px-4">Event</th>
                      <th className="py-3 px-4">Title &amp; Message</th>
                      <th className="py-3 px-4">Time</th>
                      <th className="py-3 px-4 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {pagedFeed.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-neutral-400">
                          No system notifications recorded yet.
                        </td>
                      </tr>
                    ) : (
                      pagedFeed.map((item) => (
                        <tr key={item.id}>
                          <td className="py-3 px-4 font-mono text-[11px] uppercase text-[#8C6D1F]">
                            {item.eventType.replace('_', ' ')}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-[#123B25]">{item.title}</div>
                            <div className="text-neutral-600">{item.message}</div>
                          </td>
                          <td className="py-3 px-4 text-neutral-500 whitespace-nowrap">
                            {new Date(item.createdAt).toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {item.read ? (
                              <span className="text-neutral-400">Read</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => markNotificationsRead([item.id])}
                                className="underline font-medium text-[#123B25]"
                              >
                                Mark Read
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <DataPagination
                totalItems={notificationFeed.length}
                page={feedPage}
                pageSize={feedPageSize}
                onPageChange={setFeedPage}
                onPageSizeChange={setFeedPageSize}
                itemLabel="events"
              />
            </div>
          )}

          {/* Telegram Notification History Log */}
          <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden shadow-xs">
            <div className="p-5 border-b border-neutral-100 flex items-center justify-between">
              <div>
                <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                  Notification History &amp; New Order Alerts Log
                </h3>
                <p className="text-xs text-neutral-500">
                  Audit trail of Telegram Bot API message dispatches and connection tests.
                </p>
              </div>
              <span className="text-xs font-mono px-2.5 py-1 bg-neutral-100 rounded-full text-neutral-700 font-medium">
                {history.length} Records
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAF7F0] border-b border-neutral-200 text-neutral-700 font-semibold">
                    <th className="py-3 px-4 whitespace-nowrap">Order Number</th>
                    <th className="py-3 px-4 whitespace-nowrap">Customer Name</th>
                    <th className="py-3 px-4 whitespace-nowrap">Destination Chat ID</th>
                    <th className="py-3 px-4 whitespace-nowrap">Sent Time</th>
                    <th className="py-3 px-4 whitespace-nowrap">Telegram Message ID</th>
                    <th className="py-3 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {loadingHistory ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-neutral-400">
                        Loading notification logs...
                      </td>
                    </tr>
                  ) : pagedTelegramHistory.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-neutral-400">
                        No Telegram notifications sent yet. Configure your Bot Token above and click Test Telegram Connection.
                      </td>
                    </tr>
                  ) : (
                    pagedTelegramHistory.map((rec) => (
                      <tr key={rec.id} className="hover:bg-neutral-50/80 transition-colors">
                        <td className="py-3 px-4 font-mono font-semibold text-[#123B25]">{rec.orderNumber}</td>
                        <td className="py-3 px-4 font-medium text-neutral-900">{rec.customerName}</td>
                        <td className="py-3 px-4 font-mono text-neutral-600">{rec.chatIdMasked}</td>
                        <td className="py-3 px-4 text-neutral-500">{new Date(rec.sentAt).toLocaleString()}</td>
                        <td className="py-3 px-4 font-mono text-neutral-600">
                          {rec.telegramMessageId !== undefined && rec.telegramMessageId !== null
                            ? `#${rec.telegramMessageId}`
                            : '—'}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${
                              rec.status === 'sent'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : rec.status === 'pending'
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : 'bg-red-50 text-red-800 border border-red-200'
                            }`}
                          >
                            {rec.status === 'sent' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                            ) : rec.status === 'pending' ? (
                              <Clock className="w-3.5 h-3.5 text-amber-700" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-red-700" />
                            )}
                            <span className="capitalize">{rec.status}</span>
                          </span>
                          {rec.errorMessage && (
                            <p className="text-[10px] text-red-600 mt-0.5 truncate max-w-[220px]" title={rec.errorMessage}>
                              {rec.errorMessage}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {rec.status === 'failed' && isSuperAdmin && (
                            <button
                              type="button"
                              disabled={retryingId === rec.id}
                              onClick={() => handleRetry(rec)}
                              className="inline-flex items-center gap-1 px-3 py-1 bg-[#123B25] text-white text-[11px] font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-50 transition-colors"
                            >
                              <RotateCw className={`w-3 h-3 ${retryingId === rec.id ? 'animate-spin' : ''}`} />
                              <span>{retryingId === rec.id ? 'Retrying...' : 'Retry'}</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <DataPagination
              totalItems={history.length}
              page={telegramPage}
              pageSize={telegramPageSize}
              onPageChange={setTelegramPage}
              onPageSizeChange={setTelegramPageSize}
              itemLabel="dispatches"
            />
          </div>
        </div>
      )}
    </div>
  );
};
