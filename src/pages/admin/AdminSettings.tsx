import React, { useEffect, useMemo, useState } from 'react';
import {
  Coins,
  Download,
  FileSpreadsheet,
  Globe,
  History,
  KeyRound,
  Receipt,
  Save,
  Shield,
  Truck,
  Upload,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { independentFetch, readCsrfCookie } from '../../lib/independentApi';
import { sendPasswordReset, updateUserPassword } from '../../lib/firebase';
import { ImageUploader } from '../../components/ImageUploader';
import { DataPagination } from '../../components/admin/DataPagination';
import { AdminAccountSecurity } from './AdminAccountSecurity';
import { AdminSecurity } from './AdminSecurity';
import { AdminPaymentSettings } from './AdminPaymentSettings';
import { AdminCouriers } from './AdminCouriers';
import { AdminOrderNotifications } from './AdminOrderNotifications';
import { GeminiAiConfigCard } from '../../components/admin/GeminiAiConfigCard';
import type { AdminModuleId } from './adminMenuConfig';

type SettingsSubmenu =
  | 'account_security'
  | 'profile'
  | 'change_password'
  | 'admins'
  | 'rbac'
  | 'website'
  | 'currency'
  | 'delivery_charges'
  | 'payment_gateway'
  | 'courier_api'
  | 'telegram_api'
  | 'gemini_ai'
  | 'invoice'
  | 'backup_restore'
  | 'activity_logs'
  | 'login_history';

interface AdminSettingsProps {
  activeSubmenu?: string;
  onNavigateModule?: (moduleId: AdminModuleId, submenuId?: string) => void;
}

const SETTINGS_TABS: Array<{ id: SettingsSubmenu; label: string }> = [
  { id: 'account_security', label: 'Account & Security' },
  { id: 'profile', label: 'Admin Profile' },
  { id: 'change_password', label: 'Change Password' },
  { id: 'admins', label: 'Admin Management' },
  { id: 'rbac', label: 'Role & Permission' },
  { id: 'website', label: 'Website Settings' },
  { id: 'currency', label: 'Currency' },
  { id: 'delivery_charges', label: 'Delivery Charges' },
  { id: 'payment_gateway', label: 'Payment Gateways' },
  { id: 'courier_api', label: 'Courier API' },
  { id: 'telegram_api', label: 'Telegram API' },
  { id: 'gemini_ai', label: 'Gemini AI Configuration' },
  { id: 'invoice', label: 'Invoice Settings' },
  { id: 'backup_restore', label: 'Backup & Restore' },
  { id: 'activity_logs', label: 'Activity Logs' },
  { id: 'login_history', label: 'Login History' },
];

export const AdminSettings: React.FC<AdminSettingsProps> = ({
  activeSubmenu,
  onNavigateModule,
}) => {
  const {
    runtimeMode,
    geminiConfigured,
    aiFeaturesEnabled,
    toggleAiFeatures,
    getAdminAuthHeaders,
    firebaseUser,
    activeAdminRole,
    storeSettings,
    updateStoreSettings,
    auditLogs,
    loginHistory,
    exportFullBackupJson,
    restoreFullBackupJson,
    refreshFromFirestore,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<SettingsSubmenu>('account_security');

  useEffect(() => {
    if (activeSubmenu && SETTINGS_TABS.some((t) => t.id === activeSubmenu)) {
      setTab(activeSubmenu as SettingsSubmenu);
    }
  }, [activeSubmenu]);

  // Password change state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  // Currency & Delivery state
  const [currencyCode, setCurrencyCode] = useState(storeSettings.currencyCode || 'BDT');
  const [currencySymbol, setCurrencySymbol] = useState(storeSettings.currencySymbol || '৳');
  const [currencyDisplay, setCurrencyDisplay] = useState(storeSettings.currencyDisplay || 'BDT (৳)');
  const [insideDhaka, setInsideDhaka] = useState(storeSettings.insideDhakaDeliveryCharge ?? 70);
  const [outsideDhaka, setOutsideDhaka] = useState(storeSettings.outsideDhakaDeliveryCharge ?? 130);
  const [expressDhaka, setExpressDhaka] = useState(storeSettings.expressDhakaDeliveryCharge ?? 140);
  const [freeThreshold, setFreeThreshold] = useState(storeSettings.freeDeliveryThreshold ?? 5000);

  // Website quick settings state
  const [brandName, setBrandName] = useState(storeSettings.brandName);
  const [supportEmail, setSupportEmail] = useState(storeSettings.supportEmail);
  const [phone, setPhone] = useState(storeSettings.phone);

  // Invoice Settings state
  const [invCompany, setInvCompany] = useState(
    storeSettings.invoiceSettings?.companyName || 'ORLIVA Botanical Skincare'
  );
  const [invPrefix, setInvPrefix] = useState(storeSettings.invoiceSettings?.invoicePrefix || 'ORL');
  const [invAddress, setInvAddress] = useState(
    storeSettings.invoiceSettings?.address || storeSettings.addressLine1 || 'Gulshan-2, Dhaka'
  );
  const [invPhone, setInvPhone] = useState(storeSettings.invoiceSettings?.phone || storeSettings.phone);
  const [invEmail, setInvEmail] = useState(
    storeSettings.invoiceSettings?.email || storeSettings.supportEmail
  );
  const [invFooter, setInvFooter] = useState(
    storeSettings.invoiceSettings?.footerNote ||
      'Thank you for choosing ORLIVA. Every bottle carries a verifiable serial batch code.'
  );
  const [invLogo, setInvLogo] = useState(storeSettings.invoiceSettings?.logoUrl || storeSettings.logoUrl || '');

  // Pagination for logs
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(20);
  const [loginPage, setLoginPage] = useState(1);
  const [loginPageSize, setLoginPageSize] = useState(20);

  useEffect(() => {
    setCurrencyCode(storeSettings.currencyCode || 'BDT');
    setCurrencySymbol(storeSettings.currencySymbol || '৳');
    setCurrencyDisplay(storeSettings.currencyDisplay || 'BDT (৳)');
    setInsideDhaka(storeSettings.insideDhakaDeliveryCharge ?? 70);
    setOutsideDhaka(storeSettings.outsideDhakaDeliveryCharge ?? 130);
    setExpressDhaka(storeSettings.expressDhakaDeliveryCharge ?? 140);
    setFreeThreshold(storeSettings.freeDeliveryThreshold ?? 5000);
    setBrandName(storeSettings.brandName);
    setSupportEmail(storeSettings.supportEmail);
    setPhone(storeSettings.phone);
    if (storeSettings.invoiceSettings) {
      setInvCompany(storeSettings.invoiceSettings.companyName);
      setInvPrefix(storeSettings.invoiceSettings.invoicePrefix);
      setInvAddress(storeSettings.invoiceSettings.address);
      setInvPhone(storeSettings.invoiceSettings.phone);
      setInvEmail(storeSettings.invoiceSettings.email);
      setInvFooter(storeSettings.invoiceSettings.footerNote);
      setInvLogo(storeSettings.invoiceSettings.logoUrl || '');
    }
  }, [storeSettings]);

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      pushToast('Password must be at least 6 characters.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      pushToast('Passwords do not match.', 'error');
      return;
    }
    setChangingPass(true);
    try {
      await updateUserPassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      pushToast('Password updated successfully.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to update password right now. Try password reset email.', 'error');
    } finally {
      setChangingPass(false);
    }
  };

  const handleSendResetEmail = async () => {
    if (!firebaseUser?.email) {
      pushToast('Sign in with Firebase Auth first to trigger a password reset email.', 'error');
      return;
    }
    try {
      await sendPasswordReset(firebaseUser.email);
      pushToast(`Password reset email sent to ${firebaseUser.email}.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to send reset email.', 'error');
    }
  };

  const handleSaveCurrency = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateStoreSettings(
      {
        currencyCode: currencyCode.trim() || 'BDT',
        currencySymbol: currencySymbol.trim() || '৳',
        currencyDisplay: currencyDisplay.trim() || `${currencyCode} (${currencySymbol})`,
      },
      'Currency display settings saved!'
    );
  };

  const handleSaveDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateStoreSettings(
      {
        insideDhakaDeliveryCharge: Number(insideDhaka),
        outsideDhakaDeliveryCharge: Number(outsideDhaka),
        expressDhakaDeliveryCharge: Number(expressDhaka),
        freeDeliveryThreshold: Number(freeThreshold),
      },
      'Delivery charge schedule saved!'
    );
  };

  const handleSaveWebsiteCore = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateStoreSettings(
      {
        brandName: brandName.trim(),
        supportEmail: supportEmail.trim(),
        phone: phone.trim(),
      },
      'Core website identity updated!'
    );
  };

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateStoreSettings(
      {
        invoiceSettings: {
          companyName: invCompany.trim(),
          invoicePrefix: invPrefix.trim() || 'ORL',
          address: invAddress.trim(),
          phone: invPhone.trim(),
          email: invEmail.trim(),
          footerNote: invFooter.trim(),
          logoUrl: invLogo.trim() || undefined,
        },
      },
      'Invoice branding & layout settings saved!'
    );
  };

  const handleDownloadBackup = () => {
    const json = exportFullBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orliva-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Downloaded full ORLIVA workspace JSON backup.', 'success');
  };

  const [downloadingDeployZip, setDownloadingDeployZip] = useState(false);
  const [downloadingBackupKey, setDownloadingBackupKey] = useState<string | null>(null);
  const [togglingAi, setTogglingAi] = useState(false);

  // Restore confirmation modal state
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [pendingRestoreJsonText, setPendingRestoreJsonText] = useState('');
  const [pendingRestoreFileName, setPendingRestoreFileName] = useState('');
  const [restoreConfirmPhrase, setRestoreConfirmPhrase] = useState('');
  const [restoreMigratingMedia, setRestoreMigratingMedia] = useState(true);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [restoreReport, setRestoreReport] = useState<{
    ok?: boolean;
    reconciliationMatched?: boolean;
    counts?: Record<string, number>;
    errors?: string[];
  } | null>(null);

  const downloadProtectedFile = async (endpoint: string, fallbackFilename: string, busyKey: string) => {
    const csrf = readCsrfCookie();
    if (!firebaseUser && !csrf) {
      pushToast('Sign in with your verified Admin account first.', 'error');
      return;
    }
    setDownloadingBackupKey(busyKey);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await independentFetch(endpoint, { method: 'GET', headers });
      if (!resp.ok) {
        const data = (await resp.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error || `Export failed (HTTP ${resp.status})`);
      }
      const disposition = resp.headers.get('content-disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/i);
      const filename = match?.[1] || fallbackFilename;
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      pushToast(`Downloaded ${filename}.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to export backup.', 'error');
    } finally {
      setDownloadingBackupKey(null);
    }
  };

  const handleDownloadDeployZip = async () => {
    setDownloadingDeployZip(true);
    try {
      await downloadProtectedFile(
        '/api/admin/export-deploy-zip',
        'ORLIVA_PutulHost_MySQL_Production.zip',
        'deploy_zip'
      );
    } finally {
      setDownloadingDeployZip(false);
    }
  };

  const handleRestoreFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    e.target.value = '';
    setPendingRestoreJsonText(text);
    setPendingRestoreFileName(file.name);
    setRestoreConfirmPhrase('');
    setRestoreReport(null);
    setRestoreModalOpen(true);
  };

  const handleConfirmRestoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (restoreConfirmPhrase.trim() !== 'CONFIRM RESTORE') {
      pushToast('Type exact phrase "CONFIRM RESTORE" to proceed.', 'error');
      return;
    }
    setRestoringBackup(true);
    try {
      if (runtimeMode === 'mysql') {
        const parsed = JSON.parse(pendingRestoreJsonText) as unknown;
        const headers = await getAdminAuthHeaders();
        const resp = await independentFetch('/api/admin/backup/restore', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            confirmation: 'CONFIRM RESTORE',
            backup: parsed,
            migrateMedia: restoreMigratingMedia,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          reconciliationMatched?: boolean;
          counts?: Record<string, number>;
          errors?: string[];
          error?: string;
        };
        setRestoreReport(data);
        if (!resp.ok || !data.ok) {
          pushToast(data.error || 'Backup restore failed.', 'error');
          return;
        }
        await refreshFromFirestore({ forceFresh: true });
        pushToast('Backup restored into MySQL database with zero-variance reconciliation.', 'success');
      } else {
        const res = await restoreFullBackupJson(pendingRestoreJsonText);
        if (!res.ok) {
          pushToast(res.error || 'Backup restore failed.', 'error');
          return;
        }
        pushToast('Backup restored to workspace.', 'success');
        setRestoreModalOpen(false);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Invalid backup JSON file.', 'error');
    } finally {
      setRestoringBackup(false);
    }
  };

  const pagedAudits = useMemo(() => {
    const start = (auditPage - 1) * auditPageSize;
    return auditLogs.slice(start, start + auditPageSize);
  }, [auditLogs, auditPage, auditPageSize]);

  const pagedLogins = useMemo(() => {
    const start = (loginPage - 1) * loginPageSize;
    return loginHistory.slice(start, start + loginPageSize);
  }, [loginHistory, loginPage, loginPageSize]);

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {SETTINGS_TABS.filter((t) => t.id !== 'gemini_ai' || activeAdminRole === 'super_admin').map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
              tab === t.id
                ? 'bg-[#123B25] text-[#FAF7F0]'
                : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 0. Complete Account & Security Workspace */}
      {tab === 'account_security' && <AdminAccountSecurity initialSection="profile" />}

      {/* 1. Admin Profile (routes to upgraded Account & Security profile view) */}
      {tab === 'profile' && <AdminAccountSecurity initialSection="profile" />}

      {/* 2. Change Password (routes to upgraded Account & Security password view) */}
      {tab === 'change_password' && <AdminAccountSecurity initialSection="password" />}

      {/* Legacy block intentionally superseded by AdminAccountSecurity */}
      {false && (
        <form onSubmit={handleUpdatePassword} className="bg-white rounded-2xl border border-neutral-200 p-6 max-w-xl space-y-4">
          <div className="flex items-center gap-2 text-[#123B25]">
            <KeyRound className="w-5 h-5" />
            <h2 className="font-serif text-2xl font-semibold">Change Password &amp; Auth Security</h2>
          </div>
          <p className="text-xs text-neutral-600">
            Update your Firebase account password or trigger a secure password reset email.
          </p>
          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1">New Password</label>
            <input
              type="password"
              minLength={6}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1">Confirm New Password</label>
            <input
              type="password"
              minLength={6}
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
          </div>
          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="submit"
              disabled={changingPass}
              className="px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-60"
            >
              {changingPass ? 'Updating...' : 'Update Password'}
            </button>
            <button
              type="button"
              onClick={handleSendResetEmail}
              className="px-4 py-2.5 border border-[#123B25]/25 text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#FAF7F0]"
            >
              Send Reset Email
            </button>
          </div>
        </form>
      )}

      {/* 3 & 4. Admin Management & Role & Permission */}
      {(tab === 'admins' || tab === 'rbac') && <AdminSecurity />}

      {/* 5. Core Website Settings + Optional Gemini AI Toggle */}
      {tab === 'website' && (
        <div className="space-y-6 max-w-2xl">
          <form onSubmit={handleSaveWebsiteCore} className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[#123B25]">
                <Globe className="w-5 h-5" />
                <h2 className="font-serif text-2xl font-semibold">Core Website Identity</h2>
              </div>
              {onNavigateModule && (
                <button
                  type="button"
                  onClick={() => onNavigateModule('website', 'homepage')}
                  className="text-xs font-semibold text-[#123B25] underline"
                >
                  Open Full Website CMS →
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Store Brand Name</label>
                <input
                  type="text"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Support Phone</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-neutral-700 mb-1">Support Email</label>
                <input
                  type="email"
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                />
              </div>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg"
            >
              <Save className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>Save Core Settings</span>
            </button>
          </form>

          {activeAdminRole === 'super_admin' && (
            <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h3 className="font-serif text-lg font-semibold text-[#123B25]">Gemini AI Configuration</h3>
                  <p className="text-xs text-neutral-600 mt-0.5">
                    Credential status:{' '}
                    <span className={geminiConfigured ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                      {geminiConfigured ? 'Server API key active' : 'Not configured (manual mode active)'}
                    </span>
                    . Manage API keys, model selection, live connection tests, and usage diagnostics without disrupting manual store operations.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTab('gemini_ai')}
                    className="px-4 py-2 rounded-lg text-xs font-semibold border border-[#123B25]/25 text-[#123B25] hover:bg-[#FAF7F0]"
                  >
                    Open Gemini AI Configuration
                  </button>
                  <button
                    type="button"
                    disabled={togglingAi}
                    onClick={async () => {
                      setTogglingAi(true);
                      try {
                        await toggleAiFeatures(!aiFeaturesEnabled);
                      } finally {
                        setTogglingAi(false);
                      }
                    }}
                    className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                      aiFeaturesEnabled
                        ? 'bg-[#123B25] text-[#FAF7F0]'
                        : 'bg-neutral-100 text-neutral-700 border border-neutral-300'
                    }`}
                  >
                    {togglingAi ? 'Updating...' : aiFeaturesEnabled ? 'AI Enabled (Click to Disable)' : 'AI Disabled (Click to Enable)'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 6. Currency Settings */}
      {tab === 'currency' && (
        <form onSubmit={handleSaveCurrency} className="bg-white rounded-2xl border border-neutral-200 p-6 max-w-xl space-y-4">
          <div className="flex items-center gap-2 text-[#123B25]">
            <Coins className="w-5 h-5" />
            <h2 className="font-serif text-2xl font-semibold">Currency Display Settings</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Currency Code</label>
              <input
                type="text"
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Symbol</label>
              <input
                type="text"
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Footer Label</label>
              <input
                type="text"
                value={currencyDisplay}
                onChange={(e) => setCurrencyDisplay(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg"
          >
            <Save className="w-3.5 h-3.5 text-[#DFC784]" />
            <span>Save Currency Settings</span>
          </button>
        </form>
      )}

      {/* 7. Delivery Charge Settings */}
      {tab === 'delivery_charges' && (
        <form onSubmit={handleSaveDelivery} className="bg-white rounded-2xl border border-neutral-200 p-6 max-w-2xl space-y-4">
          <div className="flex items-center gap-2 text-[#123B25]">
            <Truck className="w-5 h-5" />
            <h2 className="font-serif text-2xl font-semibold">Delivery Charge Settings</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Inside Dhaka (BDT)</label>
              <input
                type="number"
                min={0}
                value={insideDhaka}
                onChange={(e) => setInsideDhaka(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Outside Dhaka (BDT)</label>
              <input
                type="number"
                min={0}
                value={outsideDhaka}
                onChange={(e) => setOutsideDhaka(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Express Same-Day Dhaka (BDT)</label>
              <input
                type="number"
                min={0}
                value={expressDhaka}
                onChange={(e) => setExpressDhaka(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Free Delivery Threshold (BDT)</label>
              <input
                type="number"
                min={0}
                value={freeThreshold}
                onChange={(e) => setFreeThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg"
          >
            <Save className="w-3.5 h-3.5 text-[#DFC784]" />
            <span>Save Delivery Charges</span>
          </button>
        </form>
      )}

      {/* 8. Payment Gateway Settings */}
      {tab === 'payment_gateway' && <AdminPaymentSettings />}

      {/* 9. Courier API Settings */}
      {tab === 'courier_api' && <AdminCouriers activeSubmenu="api_settings" />}

      {/* 10. Telegram API Settings */}
      {tab === 'telegram_api' && <AdminOrderNotifications activeSubmenu="center" />}

      {/* 10b. Gemini AI Configuration */}
      {tab === 'gemini_ai' && <GeminiAiConfigCard />}

      {/* 11. Invoice Settings */}
      {tab === 'invoice' && (
        <form onSubmit={handleSaveInvoice} className="bg-white rounded-2xl border border-neutral-200 p-6 max-w-3xl space-y-5">
          <div className="flex items-center gap-2 text-[#123B25]">
            <Receipt className="w-5 h-5" />
            <div>
              <h2 className="font-serif text-2xl font-semibold">Invoice Branding &amp; Layout Settings</h2>
              <p className="text-xs text-neutral-500">Applied automatically to printed and PDF customer invoices.</p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Company / Header Name</label>
              <input
                type="text"
                value={invCompany}
                onChange={(e) => setInvCompany(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Invoice Prefix</label>
              <input
                type="text"
                value={invPrefix}
                onChange={(e) => setInvPrefix(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Contact Phone</label>
              <input
                type="text"
                value={invPhone}
                onChange={(e) => setInvPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Contact Email</label>
              <input
                type="email"
                value={invEmail}
                onChange={(e) => setInvEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-neutral-700 mb-1">Office Address</label>
              <input
                type="text"
                value={invAddress}
                onChange={(e) => setInvAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-neutral-700 mb-1">Invoice Footer Note</label>
              <textarea
                rows={2}
                value={invFooter}
                onChange={(e) => setInvFooter(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <ImageUploader
                value={invLogo}
                onChange={setInvLogo}
                label="Invoice Brand Logo (Optional)"
                productId="invoices"
              />
            </div>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg"
          >
            <Save className="w-3.5 h-3.5 text-[#DFC784]" />
            <span>Save Invoice Settings</span>
          </button>
        </form>
      )}

      {/* 12. Backup & Restore */}
      {tab === 'backup_restore' && (
        <div className="space-y-6 max-w-4xl">
          <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5">
            <div className="flex items-center gap-2 text-[#123B25]">
              <FileSpreadsheet className="w-5 h-5" />
              <div>
                <h2 className="font-serif text-2xl font-semibold">Workspace &amp; Database Backup Center</h2>
                <p className="text-xs text-neutral-500">
                  Export full database dumps, clean PutulHost deployment archives, storefront CMS settings, inventory, financials, and public media assets — or restore safely from a backup JSON.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* 1. Clean Source ZIP */}
              {activeAdminRole === 'super_admin' && (
                <button
                  type="button"
                  disabled={downloadingDeployZip || downloadingBackupKey === 'deploy_zip'}
                  onClick={handleDownloadDeployZip}
                  className="flex items-center justify-between px-4 py-3 border border-[#C9A84C]/60 bg-[#FAF7F0] text-[#123B25] text-xs font-semibold rounded-xl hover:bg-[#F3ECE0] disabled:opacity-60 text-left"
                >
                  <div>
                    <p>1. Download Clean Source ZIP</p>
                    <p className="text-[11px] font-normal text-neutral-600">
                      ORLIVA_PutulHost_MySQL_Production.zip (zero secrets)
                    </p>
                  </div>
                  <Download className="w-4 h-4 text-[#8B6B23] shrink-0" />
                </button>
              )}

              {/* 2. Full Database Backup (JSON + SQL) */}
              {activeAdminRole === 'super_admin' && (
                <div className="flex items-center justify-between gap-2 px-4 py-3 border border-[#123B25]/20 bg-[#FAF7F0]/50 rounded-xl text-xs">
                  <div>
                    <p className="font-semibold text-[#123B25]">2. Export Full Database Backup</p>
                    <p className="text-[11px] text-neutral-600">Complete JSON or SQL table dump</p>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={downloadingBackupKey === 'db_json'}
                      onClick={() =>
                        runtimeMode === 'mysql'
                          ? void downloadProtectedFile(
                              '/api/admin/backup/database?format=json',
                              `orliva-mysql-backup-${new Date().toISOString().slice(0, 10)}.json`,
                              'db_json'
                            )
                          : handleDownloadBackup()
                      }
                      className="px-3 py-1.5 bg-[#123B25] text-[#FAF7F0] rounded-lg font-semibold hover:bg-[#0B2618] disabled:opacity-60"
                    >
                      JSON
                    </button>
                    {runtimeMode === 'mysql' && (
                      <button
                        type="button"
                        disabled={downloadingBackupKey === 'db_sql'}
                        onClick={() =>
                          void downloadProtectedFile(
                            '/api/admin/backup/database?format=sql',
                            `orliva-mysql-backup-${new Date().toISOString().slice(0, 10)}.sql`,
                            'db_sql'
                          )
                        }
                        className="px-3 py-1.5 border border-[#123B25]/30 text-[#123B25] rounded-lg font-semibold hover:bg-white disabled:opacity-60"
                      >
                        SQL
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 3. Website Settings */}
              {activeAdminRole === 'super_admin' && (
                <button
                  type="button"
                  disabled={downloadingBackupKey === 'website'}
                  onClick={() =>
                    runtimeMode === 'mysql'
                      ? void downloadProtectedFile(
                          '/api/admin/backup/website-settings',
                          `orliva-website-settings-${new Date().toISOString().slice(0, 10)}.json`,
                          'website'
                        )
                      : handleDownloadBackup()
                  }
                  className="flex items-center justify-between px-4 py-3 border border-neutral-200 bg-white text-[#123B25] text-xs font-semibold rounded-xl hover:bg-neutral-50 disabled:opacity-60 text-left"
                >
                  <div>
                    <p>3. Export Website Settings JSON</p>
                    <p className="text-[11px] font-normal text-neutral-500">Branding, hero media, promos, CMS &amp; categories</p>
                  </div>
                  <Download className="w-4 h-4 text-[#123B25] shrink-0" />
                </button>
              )}

              {/* 4. Products & Inventory */}
              {(activeAdminRole === 'super_admin' || activeAdminRole === 'inventory_manager') && (
                <button
                  type="button"
                  disabled={downloadingBackupKey === 'inventory'}
                  onClick={() =>
                    runtimeMode === 'mysql'
                      ? void downloadProtectedFile(
                          '/api/admin/backup/products-inventory',
                          `orliva-products-inventory-${new Date().toISOString().slice(0, 10)}.json`,
                          'inventory'
                        )
                      : handleDownloadBackup()
                  }
                  className="flex items-center justify-between px-4 py-3 border border-neutral-200 bg-white text-[#123B25] text-xs font-semibold rounded-xl hover:bg-neutral-50 disabled:opacity-60 text-left"
                >
                  <div>
                    <p>4. Export Products &amp; Inventory JSON</p>
                    <p className="text-[11px] font-normal text-neutral-500">Catalog, stock movements, batches &amp; suppliers</p>
                  </div>
                  <Download className="w-4 h-4 text-[#123B25] shrink-0" />
                </button>
              )}

              {/* 5. Orders & Financials */}
              {(activeAdminRole === 'super_admin' || activeAdminRole === 'accountant') && (
                <button
                  type="button"
                  disabled={downloadingBackupKey === 'financials'}
                  onClick={() =>
                    runtimeMode === 'mysql'
                      ? void downloadProtectedFile(
                          '/api/admin/backup/orders-financials',
                          `orliva-orders-financials-${new Date().toISOString().slice(0, 10)}.json`,
                          'financials'
                        )
                      : handleDownloadBackup()
                  }
                  className="flex items-center justify-between px-4 py-3 border border-neutral-200 bg-white text-[#123B25] text-xs font-semibold rounded-xl hover:bg-neutral-50 disabled:opacity-60 text-left"
                >
                  <div>
                    <p>5. Export Orders &amp; Financials JSON</p>
                    <p className="text-[11px] font-normal text-neutral-500">Orders, payments, expenses &amp; customers</p>
                  </div>
                  <Download className="w-4 h-4 text-[#123B25] shrink-0" />
                </button>
              )}

              {/* 6. Public Media ZIP */}
              {activeAdminRole === 'super_admin' && (
                <button
                  type="button"
                  disabled={downloadingBackupKey === 'media_zip'}
                  onClick={() =>
                    void downloadProtectedFile(
                      '/api/admin/backup/media-zip',
                      `orliva-media-backup-${new Date().toISOString().slice(0, 10)}.zip`,
                      'media_zip'
                    )
                  }
                  className="flex items-center justify-between px-4 py-3 border border-neutral-200 bg-white text-[#123B25] text-xs font-semibold rounded-xl hover:bg-neutral-50 disabled:opacity-60 text-left"
                >
                  <div>
                    <p>6. Download Public Media ZIP</p>
                    <p className="text-[11px] font-normal text-neutral-500">Streams persistent product/CMS media archive</p>
                  </div>
                  <Download className="w-4 h-4 text-[#123B25] shrink-0" />
                </button>
              )}
            </div>

            {/* 7. Restore From Backup JSON */}
            {activeAdminRole === 'super_admin' && (
              <div className="pt-4 border-t border-neutral-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#123B25]">7. Restore From Backup JSON</p>
                  <p className="text-[11px] text-neutral-500">
                    Requires explicit typed <code>CONFIRM RESTORE</code> verification before overwriting MySQL/workspace data.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#123B25]/25 text-[#123B25] text-xs font-semibold rounded-xl hover:bg-[#FAF7F0] cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>Select Backup JSON File</span>
                  <input type="file" accept="application/json,.json" onChange={handleRestoreFileSelected} className="hidden" />
                </label>
              </div>
            )}

            <p className="text-[11px] text-neutral-500">
              All exports enforce server-side role verification. Source archives automatically exclude <code>.env</code>, encryption keys, private vaults, runtime uploads, <code>node_modules</code>, and <code>.git</code>.
            </p>
          </div>

          {restoreModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
              <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl border border-neutral-200">
                <div className="flex items-center justify-between border-b border-neutral-200 pb-3">
                  <h3 className="font-serif text-xl font-semibold text-[#123B25]">Confirm Database Restore</h3>
                  <button
                    type="button"
                    onClick={() => setRestoreModalOpen(false)}
                    className="text-xs text-neutral-500 hover:text-neutral-900"
                  >
                    Close
                  </button>
                </div>
                <p className="text-xs text-neutral-700 leading-relaxed">
                  Selected backup file: <strong className="font-mono">{pendingRestoreFileName}</strong>. Restoring will import collections and verify counts. Type{' '}
                  <code className="px-1.5 py-0.5 bg-neutral-100 rounded font-semibold">CONFIRM RESTORE</code> below to proceed.
                </p>

                <form onSubmit={handleConfirmRestoreSubmit} className="space-y-3">
                  {runtimeMode === 'mysql' && (
                    <label className="flex items-center gap-2 text-xs text-neutral-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={restoreMigratingMedia}
                        onChange={(e) => setRestoreMigratingMedia(e.target.checked)}
                      />
                      <span>Extract inline base64 media images into persistent server files automatically</span>
                    </label>
                  )}
                  <input
                    type="text"
                    required
                    value={restoreConfirmPhrase}
                    onChange={(e) => setRestoreConfirmPhrase(e.target.value)}
                    placeholder="Type CONFIRM RESTORE"
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-neutral-300 rounded-lg"
                  />
                  {restoreReport && (
                    <div
                      className={`p-3 rounded-lg text-xs border ${
                        restoreReport.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-900'
                      }`}
                    >
                      <p className="font-semibold">
                        {restoreReport.ok
                          ? `Restore completed (Reconciliation matched: ${restoreReport.reconciliationMatched ? 'YES' : 'CHECK'}).`
                          : 'Restore encountered errors.'}
                      </p>
                      {restoreReport.counts && (
                        <p className="font-mono text-[11px] mt-1">
                          {Object.entries(restoreReport.counts)
                            .map(([k, v]) => `${k}:${v}`)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                  )}
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setRestoreModalOpen(false)}
                      className="px-4 py-2 border border-neutral-300 text-xs font-medium rounded-lg"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={restoringBackup || restoreConfirmPhrase.trim() !== 'CONFIRM RESTORE'}
                      className="px-5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg disabled:opacity-50"
                    >
                      {restoringBackup ? 'Restoring...' : 'Execute Restore'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 13. Activity Logs */}
      {tab === 'activity_logs' && (
        <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-neutral-200 flex items-center gap-2 text-[#123B25]">
            <Shield className="w-5 h-5" />
            <h2 className="font-serif text-xl font-semibold">Admin Activity Audit Logs ({auditLogs.length})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Actor &amp; Role</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Target</th>
                  <th className="py-2.5 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {pagedAudits.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono text-neutral-500">
                      {log.createdAt.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium">{log.actorEmail}</div>
                      <div className="text-neutral-400 uppercase text-[10px]">{log.actorRole.replace('_', ' ')}</div>
                    </td>
                    <td className="py-2.5 px-4 font-medium text-[#123B25]">{log.action}</td>
                    <td className="py-2.5 px-4 font-mono text-neutral-500">
                      {log.targetCollection}/{log.targetId}
                    </td>
                    <td className="py-2.5 px-4 text-neutral-600">{log.details || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DataPagination
            totalItems={auditLogs.length}
            page={auditPage}
            pageSize={auditPageSize}
            onPageChange={setAuditPage}
            onPageSizeChange={setAuditPageSize}
            itemLabel="activity logs"
          />
        </div>
      )}

      {/* 14. Login History */}
      {tab === 'login_history' && (
        <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-neutral-200 flex items-center gap-2 text-[#123B25]">
            <History className="w-5 h-5" />
            <h2 className="font-serif text-xl font-semibold">Admin Login History ({loginHistory.length})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Admin</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Device / Browser</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {pagedLogins.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-neutral-500">
                      No admin login records recorded yet.
                    </td>
                  </tr>
                ) : (
                  pagedLogins.map((rec) => (
                    <tr key={rec.id}>
                      <td className="py-2.5 px-4 font-mono text-neutral-500">
                        {new Date(rec.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-neutral-900">{rec.displayName}</div>
                        <div className="font-mono text-neutral-500">{rec.email}</div>
                      </td>
                      <td className="py-2.5 px-4 capitalize text-[#123B25] font-medium">
                        {rec.role.replace('_', ' ')}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            rec.status === 'success'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {rec.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-neutral-500 truncate max-w-xs">{rec.userAgent || 'Browser'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <DataPagination
            totalItems={loginHistory.length}
            page={loginPage}
            pageSize={loginPageSize}
            onPageChange={setLoginPage}
            onPageSizeChange={setLoginPageSize}
            itemLabel="logins"
          />
        </div>
      )}
    </div>
  );
};
