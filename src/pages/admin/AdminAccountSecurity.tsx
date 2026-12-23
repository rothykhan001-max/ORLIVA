import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  Eye,
  EyeOff,
  Globe,
  History,
  KeyRound,
  Laptop,
  Link2,
  Lock,
  LogOut,
  Mail,
  Monitor,
  RefreshCw,
  Search,
  Send,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Unlink,
  UserCheck,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { independentFetch } from '../../lib/independentApi';
import {
  FIREBASE_AUTH_DOMAIN,
  getLinkedProviders,
  hasGoogleProvider,
  hasPasswordProvider,
  isRecentLoginRequiredError,
  linkEmailPasswordToCurrentUser,
  reauthenticateWithGoogle,
  reauthenticateWithPassword,
  sendPasswordReset,
  sendVerificationEmailToCurrentUser,
  sendVerifyBeforeUpdateEmail,
  unlinkGoogleProvider,
  updateAdminDisplayName,
  updateUserPassword,
} from '../../lib/firebase';
import type {
  AdminSecurityNotificationPrefs,
  AdminSecurityStatusPayload,
  AdminSessionRecord,
  AdminTwoFactorStatus,
  HostingMigrationReadiness,
  LoginHistoryRecord,
} from '../../types/orliva';
import { DataPagination } from '../../components/admin/DataPagination';

export type AccountSecuritySectionId =
  | 'profile'
  | 'password'
  | 'two_factor'
  | 'sessions'
  | 'history'
  | 'notifications'
  | 'migration';

interface AdminAccountSecurityProps {
  initialSection?: AccountSecuritySectionId;
}

const SECTION_TABS: Array<{
  id: AccountSecuritySectionId;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'profile', label: 'Profile & Email', icon: UserCheck },
  { id: 'password', label: 'Password & Reset', icon: KeyRound },
  { id: 'two_factor', label: 'Two-Factor Auth', icon: Smartphone },
  { id: 'sessions', label: 'Active Sessions', icon: Monitor },
  { id: 'history', label: 'Login History', icon: History },
  { id: 'notifications', label: 'Security Alerts', icon: Bell },
  { id: 'migration', label: 'Backup & Migration', icon: Globe },
];

interface PasswordStrengthResult {
  score: number; // 0..4
  label: string;
  barClass: string;
  checks: {
    length: boolean;
    upper: boolean;
    lower: boolean;
    number: boolean;
    symbol: boolean;
  };
}

function evaluatePasswordStrength(pw: string): PasswordStrengthResult {
  const checks = {
    length: pw.length >= 10,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    number: /\d/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw),
  };
  const passed = Object.values(checks).filter(Boolean).length;
  if (!pw) {
    return { score: 0, label: 'Enter password', barClass: 'bg-[#E7E1F6]', checks };
  }
  if (pw.length < 8 || passed <= 2) {
    return { score: 1, label: 'Weak', barClass: 'bg-red-500', checks };
  }
  if (passed === 3) {
    return { score: 2, label: 'Fair', barClass: 'bg-amber-500', checks };
  }
  if (passed === 4) {
    return { score: 3, label: 'Good', barClass: 'bg-[#6268BF]', checks };
  }
  return { score: 4, label: 'Strong', barClass: 'bg-emerald-600', checks };
}

function formatReadableTime(iso?: string): string {
  if (!iso) return '—';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso.slice(0, 19);
    return dt.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function getFriendlyFirebaseAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/wrong-password') || msg.includes('auth/invalid-credential')) {
    return 'Current password is incorrect. Please check and try again.';
  }
  if (msg.includes('auth/requires-recent-login')) {
    return 'For your security, please re-authenticate before changing email or password.';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'That email address is already registered to another Firebase account.';
  }
  if (msg.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'Password is too weak. Use at least 10 characters with mixed case, numbers, and symbols.';
  }
  if (msg.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in must be enabled in Firebase Console → Authentication → Sign-in method.';
  }
  if (msg.includes('auth/provider-already-linked')) {
    return 'Email/Password login is already linked to this admin account.';
  }
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'Google re-authentication popup was closed before finishing.';
  }
  return msg;
}

export const AdminAccountSecurity: React.FC<AdminAccountSecurityProps> = ({
  initialSection = 'profile',
}) => {
  const {
    runtimeMode,
    reloadMysqlSession,
    firebaseUser,
    activeAdminRole,
    adminSessionId,
    loginHistory: contextLoginHistory,
    exportFullBackupJson,
    ensureUidAdminRecord,
    syncOwnAdminProfile,
    refreshAdminAuthUser,
    getAdminAuthHeaders,
    pushToast,
    logout,
  } = useStore();

  const [section, setSection] = useState<AccountSecuritySectionId>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // Live security status from server
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [twoFactor, setTwoFactor] = useState<AdminTwoFactorStatus>({
    enabled: false,
    method: 'none',
    recoveryCodesRemaining: 0,
    pendingSetup: false,
  });
  const [sessions, setSessions] = useState<AdminSessionRecord[]>([]);
  const [notifPrefs, setNotifPrefs] = useState<AdminSecurityNotificationPrefs>({
    emailChanged: true,
    passwordChanged: true,
    twoFactorChanged: true,
    newLogin: true,
    failedLogin: true,
    sessionsRevoked: true,
    providerChanged: true,
    deliverViaTelegram: true,
    updatedAt: '',
  });
  const [migration, setMigration] = useState<HostingMigrationReadiness | null>(null);
  const [serverHistory, setServerHistory] = useState<LoginHistoryRecord[]>([]);

  // Profile & Email states
  const [displayName, setDisplayName] = useState(firebaseUser?.displayName || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailReauthPassword, setEmailReauthPassword] = useState('');
  const [showEmailPass, setShowEmailPass] = useState(false);
  const [updatingEmail, setUpdatingEmail] = useState(false);
  const [pendingEmailNotice, setPendingEmailNotice] = useState('');
  const [unlinkingGoogle, setUnlinkingGoogle] = useState(false);

  // Link Independent Password (for Google-only admin accounts)
  const [linkPass, setLinkPass] = useState('');
  const [linkPassConfirm, setLinkPassConfirm] = useState('');
  const [showLinkPass, setShowLinkPass] = useState(false);
  const [linkingPassword, setLinkingPassword] = useState(false);

  // Change Password states
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [revokeOthersOnPassChange, setRevokeOthersOnPassChange] = useState(true);
  const [changingPassword, setChangingPassword] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [resetSentEmail, setResetSentEmail] = useState('');

  // 2FA setup / manage states
  const [setupPayload, setSetupPayload] = useState<{
    formattedKey: string;
    otpAuthUri: string;
    qrCodeDataUrl: string;
  } | null>(null);
  const [setupCode, setSetupCode] = useState('');
  const [busy2fa, setBusy2fa] = useState(false);
  const [freshRecoveryCodes, setFreshRecoveryCodes] = useState<string[] | null>(null);
  const [regenCode, setRegenCode] = useState('');
  const [disableCode, setDisableCode] = useState('');

  // Sessions & Notifications states
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [sendingTestAlert, setSendingTestAlert] = useState(false);
  const [ensuringUidDoc, setEnsuringUidDoc] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Login History filters & pagination
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('all');
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(12);

  const [hostingDiag, setHostingDiag] = useState<{
    checkedAt?: string;
    nodeVersion?: string;
    platform?: string;
    providerMode?: string;
    dataDir?: string;
    dataDirWritable?: boolean;
    mysql?: { configured?: boolean; connected?: boolean; latencyMs?: number; serverVersion?: string; error?: string };
    securityKeys?: { sessionSecretConfigured?: boolean; securityEncryptionKeyConfigured?: boolean };
    memoryMb?: { rss?: number; heapUsed?: number };
  } | null>(null);
  const [runningDiag, setRunningDiag] = useState(false);

  useEffect(() => {
    setDisplayName(firebaseUser?.displayName || '');
  }, [firebaseUser?.displayName]);

  const linkedProviders = useMemo(() => getLinkedProviders(firebaseUser), [firebaseUser]);
  const passwordLinked = runtimeMode === 'mysql' ? true : hasPasswordProvider(firebaseUser);
  const googleLinked = runtimeMode === 'mysql' ? false : hasGoogleProvider(firebaseUser);

  const loadSecurityStatus = useCallback(async () => {
    if (!firebaseUser || (!firebaseUser.emailVerified && runtimeMode !== 'mysql')) return;
    setLoadingStatus(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await independentFetch('/api/admin/security/status', { headers });
      const data = (await resp.json().catch(() => ({}))) as Partial<AdminSecurityStatusPayload> & {
        ok?: boolean;
        loginHistory?: LoginHistoryRecord[];
      };
      if (resp.ok && data.ok) {
        if (data.twoFactor) setTwoFactor(data.twoFactor);
        if (Array.isArray(data.sessions)) setSessions(data.sessions);
        if (data.notificationPrefs) setNotifPrefs(data.notificationPrefs);
        if (data.migration) setMigration(data.migration);
        if (Array.isArray(data.loginHistory)) setServerHistory(data.loginHistory);
      }
    } catch {
      // Keep last known state
    } finally {
      setLoadingStatus(false);
    }
  }, [firebaseUser, runtimeMode, getAdminAuthHeaders]);

  useEffect(() => {
    void loadSecurityStatus();
  }, [loadSecurityStatus]);

  const notifySecurityEvent = useCallback(
    async (params: {
      eventKey:
        | 'emailChanged'
        | 'passwordChanged'
        | 'twoFactorChanged'
        | 'newLogin'
        | 'failedLogin'
        | 'sessionsRevoked'
        | 'providerChanged';
      title: string;
      summary: string;
      revokeOtherSessions?: boolean;
      forceDeliver?: boolean;
    }) => {
      if (!firebaseUser) return null;
      try {
        const headers = await getAdminAuthHeaders();
        const resp = await independentFetch('/api/admin/security/events/notify', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ...params,
            currentSessionId: adminSessionId || undefined,
          }),
        });
        return (await resp.json().catch(() => null)) as {
          ok?: boolean;
          deliveredTelegram?: boolean;
          revokedOtherCount?: number;
        } | null;
      } catch {
        return null;
      }
    },
    [firebaseUser, adminSessionId, getAdminAuthHeaders]
  );

  const copyText = (text: string, id: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    pushToast(`${label} copied to clipboard.`, 'success');
    window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
  };

  // ---------------------------------------------------------------------------
  // HANDLERS: PROFILE, EMAIL & PROVIDER INDEPENDENCE
  // ---------------------------------------------------------------------------

  const handleSaveDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      pushToast('Sign in with Firebase Auth to update your admin profile.', 'error');
      return;
    }
    const clean = displayName.trim();
    if (clean.length < 2) {
      pushToast('Display name must be at least 2 characters.', 'error');
      return;
    }
    setSavingProfile(true);
    try {
      if (runtimeMode === 'mysql') {
        await syncOwnAdminProfile({ displayName: clean, email: firebaseUser.email || undefined });
        await reloadMysqlSession();
        pushToast('Admin display name updated.', 'success');
        return;
      }
      await updateAdminDisplayName(clean);
      await syncOwnAdminProfile({ displayName: clean, email: firebaseUser.email || undefined });
      await refreshAdminAuthUser();
      pushToast('Admin display name updated.', 'success');
    } catch (err) {
      pushToast(getFriendlyFirebaseAuthError(err), 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleLinkIndependentPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser?.email) {
      pushToast('Sign in with your admin account first.', 'error');
      return;
    }
    if (linkPass.length < 10) {
      pushToast('Use at least 10 characters for your independent admin password.', 'error');
      return;
    }
    if (linkPass !== linkPassConfirm) {
      pushToast('Password confirmation does not match.', 'error');
      return;
    }
    setLinkingPassword(true);
    try {
      try {
        await linkEmailPasswordToCurrentUser(linkPass);
      } catch (err) {
        if (isRecentLoginRequiredError(err) && googleLinked) {
          await reauthenticateWithGoogle();
          await linkEmailPasswordToCurrentUser(linkPass);
        } else {
          throw err;
        }
      }
      await refreshAdminAuthUser();
      await ensureUidAdminRecord();
      setLinkPass('');
      setLinkPassConfirm('');
      await notifySecurityEvent({
        eventKey: 'providerChanged',
        title: 'Independent Admin Password Linked',
        summary: `Email/Password login was linked to UID ${firebaseUser.uid.slice(0, 8)}... (${firebaseUser.email}).`,
      });
      pushToast('Independent admin password linked! Your Firebase UID & Super Admin role are unchanged.', 'success');
      await loadSecurityStatus();
    } catch (err) {
      pushToast(getFriendlyFirebaseAuthError(err), 'error');
    } finally {
      setLinkingPassword(false);
    }
  };

  const handleChangeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser?.email) {
      pushToast('Sign in with Firebase Auth first.', 'error');
      return;
    }
    const targetEmail = newEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      pushToast('Enter a valid new email address.', 'error');
      return;
    }
    if (targetEmail === firebaseUser.email.trim().toLowerCase()) {
      pushToast('New email must be different from your current login email.', 'error');
      return;
    }

    setUpdatingEmail(true);
    setPendingEmailNotice('');
    try {
      // Ensure UID-keyed /admins/{uid} exists BEFORE changing email so role never breaks!
      await ensureUidAdminRecord();

      if (passwordLinked) {
        if (!emailReauthPassword) {
          pushToast('Enter your current admin password to verify this email change.', 'error');
          setUpdatingEmail(false);
          return;
        }
        await reauthenticateWithPassword(emailReauthPassword);
      } else if (googleLinked) {
        await reauthenticateWithGoogle();
      }

      await sendVerifyBeforeUpdateEmail(targetEmail);
      setPendingEmailNotice(targetEmail);
      setEmailReauthPassword('');
      await notifySecurityEvent({
        eventKey: 'emailChanged',
        title: 'Admin Login Email Change Requested',
        summary: `Verification link sent to ${targetEmail} (previous email: ${firebaseUser.email}). UID preserved.`,
      });
      pushToast(`Verification email sent to ${targetEmail}. Click the link in that inbox to finalize.`, 'success');
    } catch (err) {
      pushToast(getFriendlyFirebaseAuthError(err), 'error');
    } finally {
      setUpdatingEmail(false);
    }
  };

  const handleUnlinkGoogle = async () => {
    if (!firebaseUser) return;
    if (!passwordLinked) {
      pushToast('Set an independent admin password first before disconnecting Google.', 'error');
      return;
    }
    setUnlinkingGoogle(true);
    try {
      await ensureUidAdminRecord();
      await unlinkGoogleProvider();
      await refreshAdminAuthUser();
      await notifySecurityEvent({
        eventKey: 'providerChanged',
        title: 'Google Sign-In Unlinked From Admin Account',
        summary: `Google provider removed. Account now signs in independently via Email/Password (${firebaseUser.email}).`,
      });
      pushToast('Google account unlinked. You can now sign in independently with your email & password.', 'success');
      await loadSecurityStatus();
    } catch (err) {
      pushToast(getFriendlyFirebaseAuthError(err), 'error');
    } finally {
      setUnlinkingGoogle(false);
    }
  };

  const handleRefreshVerification = async () => {
    await refreshAdminAuthUser();
    await loadSecurityStatus();
    pushToast('Refreshed Firebase Auth profile and synced /admins/{uid}.', 'info');
  };

  // ---------------------------------------------------------------------------
  // HANDLERS: PASSWORD & FORGOT PASSWORD
  // ---------------------------------------------------------------------------

  const passwordStrength = useMemo(() => evaluatePasswordStrength(newPassword), [newPassword]);
  const linkPasswordStrength = useMemo(() => evaluatePasswordStrength(linkPass), [linkPass]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      pushToast('Sign in with Firebase Auth first.', 'error');
      return;
    }
    if (!passwordLinked) {
      pushToast('Link an independent password first below.', 'error');
      return;
    }
    if (!currentPassword) {
      pushToast('Enter your current password to confirm this change.', 'error');
      return;
    }
    if (newPassword.length < 10) {
      pushToast('New password must be at least 10 characters.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      pushToast('New password and confirmation do not match.', 'error');
      return;
    }
    if (newPassword === currentPassword) {
      pushToast('New password must be different from your current password.', 'error');
      return;
    }

    setChangingPassword(true);
    try {
      if (runtimeMode === 'mysql') {
        const resp = await independentFetch('/api/auth/change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentPassword,
            newPassword,
            revokeOtherSessions: revokeOthersOnPassChange,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!resp.ok || !data.ok) {
          pushToast(data.error || 'Could not update password.', 'error');
          return;
        }
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        pushToast('Admin password updated successfully.', 'success');
        await loadSecurityStatus();
        return;
      }
      await reauthenticateWithPassword(currentPassword);
      await updateUserPassword(newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      const alertRes = await notifySecurityEvent({
        eventKey: 'passwordChanged',
        title: 'Admin Password Changed',
        summary: `Admin password was updated for ${firebaseUser.email}.`,
        revokeOtherSessions: revokeOthersOnPassChange,
      });
      const revokedMsg =
        alertRes?.revokedOtherCount && alertRes.revokedOtherCount > 0
          ? ` ${alertRes.revokedOtherCount} other session(s) signed out.`
          : '';
      pushToast(`Admin password updated successfully.${revokedMsg}`, 'success');
      await loadSecurityStatus();
    } catch (err) {
      pushToast(getFriendlyFirebaseAuthError(err), 'error');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleSendPasswordReset = async () => {
    if (!firebaseUser?.email) {
      pushToast('Sign in first to trigger a password reset.', 'error');
      return;
    }
    setSendingReset(true);
    try {
      if (runtimeMode === 'mysql') {
        const resp = await independentFetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: firebaseUser.email }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!resp.ok || !data.ok) {
          pushToast(data.error || 'Failed to log password reset request.', 'error');
          return;
        }
        setResetSentEmail(firebaseUser.email);
        pushToast('Single-use password reset token request logged.', 'success');
        return;
      }
      await sendPasswordReset(firebaseUser.email);
      setResetSentEmail(firebaseUser.email);
      pushToast(`Password reset link sent to ${firebaseUser.email}.`, 'success');
    } catch (err) {
      pushToast(getFriendlyFirebaseAuthError(err), 'error');
    } finally {
      setSendingReset(false);
    }
  };

  // ---------------------------------------------------------------------------
  // HANDLERS: TWO-FACTOR AUTHENTICATION (RFC 6238 TOTP)
  // ---------------------------------------------------------------------------

  const handleStart2faSetup = async () => {
    if (!firebaseUser) {
      pushToast('Sign in with Firebase Auth to configure Two-Factor Authentication.', 'error');
      return;
    }
    setBusy2fa(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await independentFetch('/api/admin/security/2fa/setup', { method: 'POST', headers });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        formattedKey?: string;
        otpAuthUri?: string;
        qrCodeDataUrl?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.qrCodeDataUrl) {
        pushToast(data.error || 'Could not start Authenticator setup.', 'error');
        return;
      }
      setSetupPayload({
        formattedKey: data.formattedKey || '',
        otpAuthUri: data.otpAuthUri || '',
        qrCodeDataUrl: data.qrCodeDataUrl,
      });
      setSetupCode('');
      setFreshRecoveryCodes(null);
    } finally {
      setBusy2fa(false);
    }
  };

  const handleEnable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupCode.trim()) {
      pushToast('Enter the 6-digit code from your Authenticator app.', 'error');
      return;
    }
    setBusy2fa(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await independentFetch('/api/admin/security/2fa/enable', {
        method: 'POST',
        headers,
        body: JSON.stringify({ code: setupCode.trim(), sessionId: adminSessionId || undefined }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        recoveryCodes?: string[];
        status?: AdminTwoFactorStatus;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        pushToast(data.error || 'Could not verify Authenticator code.', 'error');
        return;
      }
      if (data.status) setTwoFactor(data.status);
      if (Array.isArray(data.recoveryCodes)) setFreshRecoveryCodes(data.recoveryCodes);
      setSetupPayload(null);
      setSetupCode('');
      await syncOwnAdminProfile({ twoFactorEnabled: true });
      pushToast('Two-Factor Authentication enabled! Save your 10 recovery codes securely.', 'success');
      await loadSecurityStatus();
    } finally {
      setBusy2fa(false);
    }
  };

  const handleRegenerateRecoveryCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regenCode.trim()) {
      pushToast('Enter your current 6-digit Authenticator code first.', 'error');
      return;
    }
    setBusy2fa(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await independentFetch('/api/admin/security/2fa/recovery-codes/regenerate', {
        method: 'POST',
        headers,
        body: JSON.stringify({ code: regenCode.trim() }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        recoveryCodes?: string[];
        twoFactor?: AdminTwoFactorStatus;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        pushToast(data.error || 'Could not regenerate recovery codes.', 'error');
        return;
      }
      if (Array.isArray(data.recoveryCodes)) setFreshRecoveryCodes(data.recoveryCodes);
      if (data.twoFactor) setTwoFactor(data.twoFactor);
      setRegenCode('');
      pushToast('Issued 10 new single-use recovery codes. Old codes are now invalid.', 'success');
    } finally {
      setBusy2fa(false);
    }
  };

  const handleDisable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disableCode.trim()) {
      pushToast('Enter a valid 6-digit Authenticator code or recovery code to disable 2FA.', 'error');
      return;
    }
    setBusy2fa(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await independentFetch('/api/admin/security/2fa/disable', {
        method: 'POST',
        headers,
        body: JSON.stringify({ code: disableCode.trim() }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: AdminTwoFactorStatus;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        pushToast(data.error || 'Could not disable 2FA.', 'error');
        return;
      }
      if (data.status) setTwoFactor(data.status);
      setDisableCode('');
      setFreshRecoveryCodes(null);
      await syncOwnAdminProfile({ twoFactorEnabled: false });
      pushToast('Two-Factor Authentication has been disabled.', 'info');
      await loadSecurityStatus();
    } finally {
      setBusy2fa(false);
    }
  };

  const handleDownloadRecoveryCodes = (codes: string[]) => {
    const content = [
      'ORLIVA ADMIN — TWO-FACTOR AUTHENTICATION RECOVERY CODES',
      `Account: ${firebaseUser?.email || 'Admin'}`,
      `Generated: ${new Date().toISOString()}`,
      '-------------------------------------------------------',
      'Each recovery code can be used ONCE if you lose access to your Authenticator app.',
      'Store this file offline in a secure password manager.',
      '',
      ...codes.map((c, idx) => `${String(idx + 1).padStart(2, '0')}. ${c}`),
      '',
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orliva-2fa-recovery-codes-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Recovery codes downloaded.', 'success');
  };

  // ---------------------------------------------------------------------------
  // HANDLERS: ACTIVE SESSIONS, SECURITY ALERTS & MIGRATION
  // ---------------------------------------------------------------------------

  const handleRevokeSession = async (sessionId: string) => {
    setRevokingSessionId(sessionId);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await independentFetch('/api/admin/security/session/revoke', {
        method: 'POST',
        headers,
        body: JSON.stringify({ sessionId }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        sessions?: AdminSessionRecord[];
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        pushToast(data.error || 'Failed to revoke session.', 'error');
        return;
      }
      if (Array.isArray(data.sessions)) setSessions(data.sessions);
      pushToast('Admin session revoked.', 'success');
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleRevokeOtherSessions = async () => {
    setRevokingSessionId('others');
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await independentFetch('/api/admin/security/session/revoke', {
        method: 'POST',
        headers,
        body: JSON.stringify({ revokeOthers: true, currentSessionId: adminSessionId || undefined }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        revokedCount?: number;
        sessions?: AdminSessionRecord[];
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        pushToast(data.error || 'Could not revoke other sessions.', 'error');
        return;
      }
      if (Array.isArray(data.sessions)) setSessions(data.sessions);
      pushToast(
        data.revokedCount
          ? `Signed out ${data.revokedCount} other active admin session(s).`
          : 'No other active admin sessions were open.',
        'success'
      );
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleSaveNotifPrefs = async () => {
    setSavingPrefs(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await independentFetch('/api/admin/security/notifications/preferences', {
        method: 'POST',
        headers,
        body: JSON.stringify(notifPrefs),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        notificationPrefs?: AdminSecurityNotificationPrefs;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        pushToast(data.error || 'Failed to save security alert preferences.', 'error');
        return;
      }
      if (data.notificationPrefs) setNotifPrefs(data.notificationPrefs);
      pushToast('Security notification preferences saved.', 'success');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleSendTestSecurityAlert = async () => {
    setSendingTestAlert(true);
    try {
      const res = await notifySecurityEvent({
        eventKey: 'newLogin',
        title: 'Security Alert Channel Test',
        summary: `Verified security alert test triggered from Account & Security for ${firebaseUser?.email || 'Admin'}.`,
        forceDeliver: true,
      });
      if (res?.ok) {
        pushToast(
          res.deliveredTelegram
            ? 'Test security alert delivered to Notification Center and Telegram!'
            : 'Test security alert logged in Notification Center (configure Telegram Bot to also receive Telegram pings).',
          'success'
        );
      } else {
        pushToast('Unable to send test security alert.', 'error');
      }
    } finally {
      setSendingTestAlert(false);
    }
  };

  const handleEnsureUidAdmin = async () => {
    setEnsuringUidDoc(true);
    try {
      const res = await ensureUidAdminRecord();
      if (res.ok) {
        pushToast('UID-based /admins/{uid} Super Admin record verified & synced.', 'success');
        await loadSecurityStatus();
      } else {
        pushToast(res.error || 'Could not update /admins/{uid} record.', 'error');
      }
    } finally {
      setEnsuringUidDoc(false);
    }
  };

  const handleRunHostingDiagnostics = async () => {
    setRunningDiag(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await independentFetch('/api/admin/hosting-compatibility', { headers });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; report?: typeof hostingDiag; error?: string };
      if (!resp.ok || !data.ok || !data.report) {
        pushToast(data.error || 'Could not run PutulHost environment diagnostics.', 'error');
        return;
      }
      setHostingDiag(data.report);
      pushToast('PutulHost & database diagnostics refreshed.', 'success');
    } catch {
      pushToast('Unable to reach server diagnostics endpoint.', 'error');
    } finally {
      setRunningDiag(false);
    }
  };

  const handleDownloadWorkspaceBackup = () => {
    const json = exportFullBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orliva-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Full ORLIVA JSON backup downloaded.', 'success');
  };

  const handleDownloadMigrationGuide = () => {
    const lines = [
      'ORLIVA — PRODUCTION HOSTING MIGRATION & ACCOUNT CONTINUITY GUIDE',
      `Generated: ${new Date().toISOString()}`,
      '=================================================================',
      '',
      '1. PRESERVED FIREBASE ARCHITECTURE (DO NOT CREATE A NEW PROJECT)',
      `   - Firebase Project ID:   ${migration?.firebaseProjectId || 'See firebase-applet-config.json'}`,
      `   - Firestore Database ID: ${migration?.firestoreDatabaseId || 'See firebase-applet-config.json'}`,
      `   - Firebase Auth Domain:  ${migration?.authDomain || FIREBASE_AUTH_DOMAIN}`,
      `   - Admin UID (RBAC Key):  ${firebaseUser?.uid || 'Sign in to view UID'}`,
      `   - Active Login Email:    ${firebaseUser?.email || 'Not signed in'}`,
      `   - UID /admins/{uid} Doc: ${migration?.uidRoleVerified ? 'VERIFIED' : 'RUN ENSURE UID RECORD BEFORE MIGRATING'}`,
      '',
      '2. FIREBASE CONSOLE STEPS FOR YOUR CUSTOM DOMAIN',
      ...(migration?.authorizedDomainsChecklist || []).map((item, idx) => `   ${idx + 1}. ${item}`),
      '',
      '3. SERVER ENVIRONMENT VARIABLES TO CONFIGURE ON NEW HOST (VALUES NOT EXPORTED)',
      ...(migration?.envChecks || []).map(
        (c) => `   - ${c.key} [${c.requiredForProduction ? 'REQUIRED' : 'OPTIONAL'}]: ${c.description}`
      ),
      '',
      '4. DEPLOYMENT COMMANDS',
      '   - Install: npm install',
      '   - Build:   npm run build',
      '   - Start:   NODE_ENV=production npm start (listens on PORT or 3000)',
      '',
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orliva-hosting-migration-guide-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('Hosting migration guide downloaded.', 'success');
  };

  // Combined Login History
  const mergedHistory = useMemo(() => {
    const map = new Map<string, LoginHistoryRecord>();
    for (const h of [...serverHistory, ...contextLoginHistory]) {
      if (!map.has(h.id)) map.set(h.id, h);
    }
    return Array.from(map.values()).sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
  }, [serverHistory, contextLoginHistory]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return mergedHistory.filter((item) => {
      if (historyStatusFilter !== 'all' && item.status !== historyStatusFilter) return false;
      if (!q) return true;
      return (
        item.email.toLowerCase().includes(q) ||
        (item.displayName || '').toLowerCase().includes(q) ||
        (item.userAgent || '').toLowerCase().includes(q) ||
        (item.ipAddress || '').toLowerCase().includes(q) ||
        (item.eventType || '').toLowerCase().includes(q)
      );
    });
  }, [mergedHistory, historySearch, historyStatusFilter]);

  const pagedHistory = useMemo(() => {
    const start = (historyPage - 1) * historyPageSize;
    return filteredHistory.slice(start, start + historyPageSize);
  }, [filteredHistory, historyPage, historyPageSize]);

  const activeSessions = useMemo(() => sessions.filter((s) => !s.revoked), [sessions]);
  const revokedSessions = useMemo(() => sessions.filter((s) => s.revoked).slice(0, 8), [sessions]);

  const readinessScore = useMemo(() => {
    let score = 0;
    if (migration?.uidRoleVerified) score += 1;
    if (passwordLinked) score += 1;
    if (twoFactor.enabled) score += 1;
    if (firebaseUser?.emailVerified) score += 1;
    return score;
  }, [migration?.uidRoleVerified, passwordLinked, twoFactor.enabled, firebaseUser?.emailVerified]);

  return (
    <div className="bg-[#FBF9FE] rounded-3xl border border-[#E7E1F6] p-4 sm:p-6 lg:p-8 space-y-6 text-[#232745]">
      {/* Header Banner */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b border-[#E7E1F6]">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6268BF]">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Settings · Account &amp; Security</span>
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#232745]">
            Admin Account Security &amp; Migration Control
          </h2>
          <p className="text-xs sm:text-sm text-[#595F7A] max-w-2xl">
            Manage your independent admin login email, password, Authenticator 2FA, active sessions, and custom-domain hosting continuity without resetting your Firebase database.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadSecurityStatus()}
            disabled={loadingStatus}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#E7E1F6] text-xs font-semibold text-[#232745] hover:bg-[#F3EFFB] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#6268BF] ${loadingStatus ? 'animate-spin' : ''}`} />
            <span>Refresh Status</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('migration')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#232745] text-white text-xs font-semibold hover:bg-[#181B33]"
          >
            <Globe className="w-3.5 h-3.5 text-[#D9D6F7]" />
            <span>Migration Readiness ({readinessScore}/4)</span>
          </button>
        </div>
      </div>

      {/* Demo mode warning if not signed in via Firebase Auth */}
      {!firebaseUser && (
        <div className="rounded-2xl bg-[#EAF2FD] border border-[#C6DDFC] p-4 flex items-start gap-3 text-xs text-[#232745]">
          <AlertTriangle className="w-4 h-4 text-[#232745] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Live Firebase Authentication Required for Account Changes</p>
            <p className="text-[#595F7A]">
              You are viewing local Demo Preview mode. Sign in with your verified ORLIVA Admin account to change email, update passwords, enable 2FA, or inspect live sessions.
            </p>
          </div>
        </div>
      )}

      {/* 4-Metric Security Posture Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-2xl border border-[#E7E1F6] p-4 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#595F7A]">Identity &amp; RBAC</p>
          <p className="text-sm font-semibold text-[#232745] truncate">
            {firebaseUser?.email || 'Not Signed In'}
          </p>
          <p className="text-xs text-[#595F7A]">
            <span className="capitalize font-medium text-[#232745]">
              {(activeAdminRole || 'none').replace('_', ' ')}
            </span>
            {' · '}
            {migration?.uidRoleVerified ? (
              <span className="text-emerald-700 font-medium">UID Verified</span>
            ) : (
              <span className="text-amber-700 font-medium">Needs UID Sync</span>
            )}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E7E1F6] p-4 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#595F7A]">Sign-In Independence</p>
          <p className="text-sm font-semibold text-[#232745]">
            {passwordLinked ? 'Independent Password Active' : 'Google Sign-In Only'}
          </p>
          <p className="text-xs text-[#595F7A]">
            {passwordLinked && googleLinked
              ? 'Email/Password + Google linked'
              : passwordLinked
                ? 'Email/Password independent'
                : 'Link a password to decouple Gmail'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E7E1F6] p-4 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#595F7A]">Two-Factor Auth</p>
          <p className={`text-sm font-semibold ${twoFactor.enabled ? 'text-emerald-700' : 'text-[#232745]'}`}>
            {twoFactor.enabled ? 'Authenticator Active' : 'Not Enabled'}
          </p>
          <p className="text-xs text-[#595F7A] tabular-nums">
            {twoFactor.enabled
              ? `${twoFactor.recoveryCodesRemaining} recovery code(s) left`
              : 'Recommended for Super Admin'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E7E1F6] p-4 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#595F7A]">Active Sessions</p>
          <p className="text-sm font-semibold text-[#232745] tabular-nums">
            {activeSessions.length} Active Device{activeSessions.length === 1 ? '' : 's'}
          </p>
          <p className="text-xs text-[#595F7A] tabular-nums">
            {mergedHistory.length} recorded security event{mergedHistory.length === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Section Navigation */}
      <div className="flex flex-wrap gap-2 border-b border-[#E7E1F6] pb-3">
        {SECTION_TABS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[#232745] text-white shadow-xs'
                  : 'bg-white border border-[#E7E1F6] text-[#232745] hover:bg-[#F3EFFB]'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#D9D6F7]' : 'text-[#6268BF]'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* ===================================================================== */}
      {/* 1. PROFILE & CHANGE LOGIN EMAIL                                       */}
      {/* ===================================================================== */}
      {section === 'profile' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {/* Admin Profile & UID Identity */}
          <div className="bg-white rounded-2xl border border-[#E7E1F6] p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-serif text-xl font-semibold text-[#232745]">Admin Profile &amp; Login Identity</h3>
                <p className="text-xs text-[#595F7A] mt-0.5">
                  Permissions are anchored to your permanent Firebase UID—never to a single Gmail address.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRefreshVerification}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F3EFFB] text-xs font-semibold text-[#232745] hover:bg-[#EAF2FD]"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#6268BF]" />
                <span>Sync Auth</span>
              </button>
            </div>

            <form onSubmit={handleSaveDisplayName} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="sec-display-name" className="block text-xs font-semibold text-[#232745]">
                  Admin Display Name
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="sec-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="ORLIVA Super Admin"
                    className="flex-1 px-3.5 py-2.5 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF]"
                  />
                  <button
                    type="submit"
                    disabled={savingProfile || !firebaseUser}
                    className="px-4 py-2.5 bg-[#232745] text-white text-xs font-semibold rounded-xl hover:bg-[#181B33] disabled:opacity-50"
                  >
                    {savingProfile ? 'Saving...' : 'Save Name'}
                  </button>
                </div>
              </div>
            </form>

            <div className="space-y-3 pt-2 border-t border-[#E7E1F6] text-xs">
              <div className="flex items-center justify-between gap-3 py-1.5">
                <span className="text-[#595F7A]">Current Login Email</span>
                <span className="font-semibold text-[#232745] truncate">{firebaseUser?.email || '—'}</span>
              </div>
              <div className="flex items-center justify-between gap-3 py-1.5 border-t border-[#F3EFFB]">
                <span className="text-[#595F7A]">Email Verification</span>
                <div className="flex items-center gap-2">
                  <span
                    className={`font-semibold ${
                      firebaseUser?.emailVerified ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {firebaseUser?.emailVerified ? 'Verified' : 'Unverified'}
                  </span>
                  {firebaseUser && !firebaseUser.emailVerified && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await sendVerificationEmailToCurrentUser();
                          pushToast('Verification email sent to your inbox.', 'success');
                        } catch (err) {
                          pushToast(getFriendlyFirebaseAuthError(err), 'error');
                        }
                      }}
                      className="text-[#6268BF] underline font-semibold"
                    >
                      Resend
                    </button>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 py-1.5 border-t border-[#F3EFFB]">
                <span className="text-[#595F7A]">Permanent Admin UID</span>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-[11px] text-[#232745] truncate max-w-[180px]">
                    {firebaseUser?.uid || '—'}
                  </span>
                  {firebaseUser?.uid && (
                    <button
                      type="button"
                      onClick={() => copyText(firebaseUser.uid, 'uid', 'Admin UID')}
                      className="p-1 text-[#6268BF] hover:bg-[#F3EFFB] rounded-md"
                      aria-label="Copy UID"
                    >
                      {copiedId === 'uid' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 py-1.5 border-t border-[#F3EFFB]">
                <span className="text-[#595F7A]">Linked Sign-In Methods</span>
                <span className="font-medium text-[#232745]">
                  {linkedProviders.length > 0
                    ? linkedProviders
                        .map((p) =>
                          p.providerId === 'password'
                            ? 'Email/Password'
                            : p.providerId === 'google.com'
                              ? 'Google SSO'
                              : p.providerId
                        )
                        .join(' · ')
                    : '—'}
                </span>
              </div>
            </div>

            {/* Safe unlink of old Google provider once Email/Password is active */}
            {googleLinked && (
              <div className="rounded-xl bg-[#F3EFFB]/70 border border-[#E7E1F6] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-[#6268BF]" />
                    <span className="text-xs font-semibold text-[#232745]">Google Sign-In Provider</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleUnlinkGoogle}
                    disabled={!passwordLinked || unlinkingGoogle}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#232745]/20 bg-white text-xs font-semibold text-[#232745] hover:bg-red-50 hover:text-red-700 hover:border-red-200 disabled:opacity-45"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>{unlinkingGoogle ? 'Unlinking...' : 'Disconnect Google'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-[#595F7A] leading-relaxed">
                  {passwordLinked
                    ? 'Email/Password sign-in is active. You may safely disconnect your personal Google account whenever you want fully independent email & password login.'
                    : 'Set an independent admin password first so you never lose access before disconnecting Google.'}
                </p>
              </div>
            )}
          </div>

          {/* Change Login Email + Link Password if Google-only */}
          <div className="bg-white rounded-2xl border border-[#E7E1F6] p-6 space-y-5">
            {runtimeMode === 'mysql' ? (
              <div className="space-y-3">
                <h3 className="font-serif text-xl font-semibold text-[#232745]">Independent MySQL Credentials Active</h3>
                <p className="text-xs text-[#595F7A] leading-relaxed">
                  This server is running in <strong>Independent MySQL &amp; HttpOnly Cookie Session</strong> mode. Google OAuth and Firebase dependencies are disabled. You can update your password anytime under the <strong>Password &amp; Reset</strong> tab.
                </p>
                <button
                  type="button"
                  onClick={() => setSection('password')}
                  className="px-4 py-2 bg-[#232745] text-white text-xs font-semibold rounded-xl hover:bg-[#181B33]"
                >
                  Open Password &amp; Reset
                </button>
              </div>
            ) : (
              <>
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#232745]">Change Admin Login Email</h3>
              <p className="text-xs text-[#595F7A] mt-0.5">
                Switch from a personal Gmail to your custom business email (e.g. admin@orliva.com). Firebase verifies your new inbox before replacing your login email while keeping the exact same UID and data.
              </p>
            </div>

            {firebaseUser && !passwordLinked && (
              <form
                onSubmit={handleLinkIndependentPassword}
                className="rounded-2xl bg-[#EAF2FD]/75 border border-[#C6DDFC] p-4 space-y-3"
              >
                <div className="flex items-start gap-2.5">
                  <KeyRound className="w-4 h-4 text-[#232745] shrink-0 mt-0.5" />
                  <div className="text-xs space-y-0.5">
                    <p className="font-semibold text-[#232745]">
                      Step 1 (Recommended): Link an Independent ORLIVA Password
                    </p>
                    <p className="text-[#595F7A]">
                      Your account currently signs in via Google only. Linking an independent password lets you sign in on any future custom domain without depending on Gmail.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="relative">
                    <input
                      type={showLinkPass ? 'text' : 'password'}
                      required
                      value={linkPass}
                      onChange={(e) => setLinkPass(e.target.value)}
                      placeholder="New independent password (10+ chars)"
                      className="w-full px-3 py-2 pr-9 text-xs bg-white border border-[#C6DDFC] rounded-xl focus:outline-none focus:border-[#6268BF]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLinkPass((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#595F7A]"
                      aria-label={showLinkPass ? 'Hide password' : 'Show password'}
                    >
                      {showLinkPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <input
                    type={showLinkPass ? 'text' : 'password'}
                    required
                    value={linkPassConfirm}
                    onChange={(e) => setLinkPassConfirm(e.target.value)}
                    placeholder="Confirm password"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#C6DDFC] rounded-xl focus:outline-none focus:border-[#6268BF]"
                  />
                </div>
                {linkPass && (
                  <div className="flex items-center gap-2 text-[11px]">
                    <div className="flex-1 h-1.5 rounded-full bg-white overflow-hidden">
                      <div
                        className={`h-full transition-all ${linkPasswordStrength.barClass}`}
                        style={{ width: `${(linkPasswordStrength.score / 4) * 100}%` }}
                      />
                    </div>
                    <span className="font-semibold text-[#232745]">{linkPasswordStrength.label}</span>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={linkingPassword}
                  className="px-4 py-2 bg-[#232745] text-white text-xs font-semibold rounded-xl hover:bg-[#181B33] disabled:opacity-50"
                >
                  {linkingPassword ? 'Linking Password...' : 'Link Independent Password'}
                </button>
              </form>
            )}

            <form onSubmit={handleChangeEmail} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#232745]">Current Login Email</label>
                <input
                  type="email"
                  readOnly
                  value={firebaseUser?.email || ''}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F3EFFB]/60 border border-[#E7E1F6] rounded-xl text-[#595F7A]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="sec-new-email" className="block text-xs font-semibold text-[#232745]">
                  New Login Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#6268BF] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="sec-new-email"
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="admin@yourdomain.com"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF]"
                  />
                </div>
              </div>

              {passwordLinked && (
                <div className="space-y-1.5">
                  <label htmlFor="sec-email-pass" className="block text-xs font-semibold text-[#232745]">
                    Current Admin Password (Required to Confirm)
                  </label>
                  <div className="relative">
                    <input
                      id="sec-email-pass"
                      type={showEmailPass ? 'text' : 'password'}
                      required
                      value={emailReauthPassword}
                      onChange={(e) => setEmailReauthPassword(e.target.value)}
                      placeholder="Enter your current ORLIVA admin password"
                      className="w-full px-3.5 py-2.5 pr-10 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEmailPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#595F7A]"
                      aria-label={showEmailPass ? 'Hide password' : 'Show password'}
                    >
                      {showEmailPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {pendingEmailNotice && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1.5">
                  <p className="font-semibold">Verification link sent to {pendingEmailNotice}</p>
                  <p className="text-emerald-900/80">
                    Open that inbox and click the confirmation link. Once clicked, sign back in with{' '}
                    <span className="font-semibold">{pendingEmailNotice}</span> or click &ldquo;Sync Auth&rdquo; to update your `/admins/{'{uid}'}` record automatically.
                  </p>
                </div>
              )}

              <button
                type="submit"
                disabled={updatingEmail || !firebaseUser}
                className="w-full sm:w-auto px-5 py-2.5 bg-[#232745] text-white text-xs font-semibold rounded-xl hover:bg-[#181B33] disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                <Mail className="w-3.5 h-3.5 text-[#D9D6F7]" />
                <span>{updatingEmail ? 'Sending Verification...' : 'Save Changes & Verify New Email'}</span>
              </button>
            </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 2. CHANGE PASSWORD & FORGOT PASSWORD                                  */}
      {/* ===================================================================== */}
      {section === 'password' && (
        <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
          <div className="xl:col-span-3 bg-white rounded-2xl border border-[#E7E1F6] p-6 space-y-5">
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#232745]">Change Admin Password</h3>
              <p className="text-xs text-[#595F7A] mt-0.5">
                Your ORLIVA Admin password is completely separate from your Gmail password and stored solely as a salted hash by Firebase Authentication.
              </p>
            </div>

            {!passwordLinked && firebaseUser ? (
              <form onSubmit={handleLinkIndependentPassword} className="space-y-4">
                <div className="p-4 rounded-xl bg-[#EAF2FD] border border-[#C6DDFC] text-xs text-[#232745]">
                  Your account currently authenticates via Google SSO only. Set your dedicated ORLIVA Admin password below to enable independent Email/Password login.
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#232745]">New Independent Password</label>
                  <div className="relative">
                    <input
                      type={showLinkPass ? 'text' : 'password'}
                      required
                      value={linkPass}
                      onChange={(e) => setLinkPass(e.target.value)}
                      placeholder="At least 10 characters with letters, numbers & symbols"
                      className="w-full px-3.5 py-2.5 pr-10 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLinkPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#595F7A]"
                    >
                      {showLinkPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#232745]">Confirm Password</label>
                  <input
                    type={showLinkPass ? 'text' : 'password'}
                    required
                    value={linkPassConfirm}
                    onChange={(e) => setLinkPassConfirm(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={linkingPassword}
                  className="px-5 py-2.5 bg-[#232745] text-white text-xs font-semibold rounded-xl hover:bg-[#181B33] disabled:opacity-50"
                >
                  {linkingPassword ? 'Saving Password...' : 'Set Independent Admin Password'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleChangePassword} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="sec-cur-pass" className="block text-xs font-semibold text-[#232745]">
                    Current Password
                  </label>
                  <div className="relative">
                    <input
                      id="sec-cur-pass"
                      type={showCurrentPass ? 'text' : 'password'}
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      className="w-full px-3.5 py-2.5 pr-10 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#595F7A]"
                      aria-label={showCurrentPass ? 'Hide current password' : 'Show current password'}
                    >
                      {showCurrentPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="sec-new-pass" className="block text-xs font-semibold text-[#232745]">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      id="sec-new-pass"
                      type={showNewPass ? 'text' : 'password'}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 10 characters"
                      className="w-full px-3.5 py-2.5 pr-10 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#595F7A]"
                      aria-label={showNewPass ? 'Hide new password' : 'Show new password'}
                    >
                      {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {/* Strength Indicator */}
                  <div className="pt-1 space-y-2">
                    <div className="flex items-center gap-2">
                      <div className="grid grid-cols-4 gap-1.5 flex-1">
                        {[1, 2, 3, 4].map((seg) => (
                          <div
                            key={seg}
                            className={`h-1.5 rounded-full transition-colors ${
                              passwordStrength.score >= seg ? passwordStrength.barClass : 'bg-[#E7E1F6]'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] font-semibold text-[#232745] min-w-[60px] text-right">
                        {passwordStrength.label}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1 text-[11px]">
                      {[
                        { ok: passwordStrength.checks.length, text: '10+ characters' },
                        { ok: passwordStrength.checks.upper, text: 'Uppercase letter' },
                        { ok: passwordStrength.checks.lower, text: 'Lowercase letter' },
                        { ok: passwordStrength.checks.number, text: 'Number (0-9)' },
                        { ok: passwordStrength.checks.symbol, text: 'Special symbol' },
                      ].map((rule) => (
                        <span
                          key={rule.text}
                          className={`inline-flex items-center gap-1 ${
                            rule.ok ? 'text-emerald-700 font-medium' : 'text-[#595F7A]'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          <span>{rule.text}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="sec-confirm-pass" className="block text-xs font-semibold text-[#232745]">
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <input
                      id="sec-confirm-pass"
                      type={showConfirmPass ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="w-full px-3.5 py-2.5 pr-10 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#595F7A]"
                      aria-label={showConfirmPass ? 'Hide confirm password' : 'Show confirm password'}
                    >
                      {showConfirmPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2.5 text-xs text-[#232745] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={revokeOthersOnPassChange}
                    onChange={(e) => setRevokeOthersOnPassChange(e.target.checked)}
                    className="rounded border-[#E7E1F6] accent-[#232745]"
                  />
                  <span>Sign out all other active admin sessions automatically after saving</span>
                </label>

                <button
                  type="submit"
                  disabled={changingPassword || !firebaseUser}
                  className="px-5 py-2.5 bg-[#232745] text-white text-xs font-semibold rounded-xl hover:bg-[#181B33] disabled:opacity-50 inline-flex items-center gap-2"
                >
                  <Lock className="w-3.5 h-3.5 text-[#D9D6F7]" />
                  <span>{changingPassword ? 'Updating Password...' : 'Update Admin Password'}</span>
                </button>
              </form>
            )}
          </div>

          {/* Forgot Password Card */}
          <div className="xl:col-span-2 bg-white rounded-2xl border border-[#E7E1F6] p-6 space-y-4 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="w-10 h-10 rounded-xl bg-[#F3EFFB] text-[#232745] flex items-center justify-center">
                <Mail className="w-5 h-5 text-[#6268BF]" />
              </div>
              <h3 className="font-serif text-xl font-semibold text-[#232745]">Forgot Password Recovery</h3>
              <p className="text-xs text-[#595F7A] leading-relaxed">
                Need to reset your password via email? Send a one-time encrypted Firebase Authentication reset link directly to your verified admin email address.
              </p>
              <div className="p-3.5 rounded-xl bg-[#FBF9FE] border border-[#E7E1F6] text-xs">
                <p className="text-[#595F7A]">Recovery Destination</p>
                <p className="font-semibold text-[#232745] mt-0.5 break-all">
                  {firebaseUser?.email || 'Sign in first'}
                </p>
              </div>
              {resetSentEmail && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  Reset email dispatched to <span className="font-semibold">{resetSentEmail}</span>. Check your inbox or spam folder.
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleSendPasswordReset}
              disabled={sendingReset || !firebaseUser?.email}
              className="w-full py-2.5 px-4 bg-[#EAF2FD] border border-[#C6DDFC] text-[#232745] text-xs font-semibold rounded-xl hover:bg-[#DCEBFC] disabled:opacity-50 inline-flex items-center justify-center gap-2"
            >
              <Send className="w-3.5 h-3.5 text-[#232745]" />
              <span>{sendingReset ? 'Sending Reset Link...' : 'Send Password Reset Email'}</span>
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 3. TWO-FACTOR AUTHENTICATION (RFC 6238 TOTP + RECOVERY CODES)         */}
      {/* ===================================================================== */}
      {section === 'two_factor' && (
        <div className="space-y-6">
          {/* Newly issued single-use recovery codes (shown ONCE) */}
          {freshRecoveryCodes && freshRecoveryCodes.length > 0 && (
            <div className="bg-white rounded-2xl border-2 border-[#6268BF] p-6 space-y-4 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#6268BF]">
                    Save Your Backup Recovery Codes Now
                  </p>
                  <h3 className="font-serif text-xl font-semibold text-[#232745]">
                    10 Single-Use Emergency Recovery Codes
                  </h3>
                  <p className="text-xs text-[#595F7A]">
                    For security, these plaintext codes are shown only once and are stored encrypted/hashed on the server.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(freshRecoveryCodes.join('\n'), 'recovery', 'Recovery codes')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F3EFFB] text-xs font-semibold text-[#232745] hover:bg-[#EAF2FD]"
                  >
                    {copiedId === 'recovery' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>Copy All</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadRecoveryCodes(freshRecoveryCodes)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#232745] text-white text-xs font-semibold hover:bg-[#181B33]"
                  >
                    <Download className="w-3.5 h-3.5 text-[#D9D6F7]" />
                    <span>Download .txt</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {freshRecoveryCodes.map((code) => (
                  <div
                    key={code}
                    className="px-3 py-2 rounded-xl bg-[#FBF9FE] border border-[#E7E1F6] font-mono text-xs font-semibold text-center text-[#232745] tracking-wider"
                  >
                    {code}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Status & Setup Panel */}
            <div className="bg-white rounded-2xl border border-[#E7E1F6] p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-serif text-xl font-semibold text-[#232745]">
                    Authenticator App Two-Factor Authentication
                  </h3>
                  <p className="text-xs text-[#595F7A] mt-0.5">
                    Works with Google Authenticator, Authy, 1Password, and Apple Passwords (RFC 6238 TOTP).
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold px-3 py-1 rounded-lg ${
                    twoFactor.enabled
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-[#F3EFFB] text-[#232745] border border-[#E7E1F6]'
                  }`}
                >
                  {twoFactor.enabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>

              {!twoFactor.enabled && !setupPayload && (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-[#EAF2FD]/75 border border-[#C6DDFC] text-xs text-[#232745] space-y-1.5">
                    <p className="font-semibold">Why enable Authenticator 2FA?</p>
                    <p className="text-[#595F7A] leading-relaxed">
                      Even if someone obtains your password, they cannot open your ORLIVA Admin Panel without the 6-digit rotating code on your phone. Your secret key is encrypted with AES-256-GCM on the server.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleStart2faSetup}
                    disabled={busy2fa || !firebaseUser}
                    className="px-5 py-2.5 bg-[#232745] text-white text-xs font-semibold rounded-xl hover:bg-[#181B33] disabled:opacity-50 inline-flex items-center gap-2"
                  >
                    <Smartphone className="w-4 h-4 text-[#D9D6F7]" />
                    <span>{busy2fa ? 'Generating QR Code...' : 'Set Up Authenticator App'}</span>
                  </button>
                </div>
              )}

              {setupPayload && (
                <form onSubmit={handleEnable2fa} className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <div className="flex flex-col items-center p-4 rounded-2xl bg-[#FBF9FE] border border-[#E7E1F6]">
                      <img
                        src={setupPayload.qrCodeDataUrl}
                        alt="ORLIVA Admin 2FA Authenticator QR Code"
                        className="w-44 h-44 rounded-xl bg-white p-2 border border-[#E7E1F6]"
                      />
                      <span className="text-[11px] text-[#595F7A] mt-2">Scan with Authenticator App</span>
                    </div>
                    <div className="space-y-3 text-xs">
                      <p className="font-semibold text-[#232745]">Step 1: Scan or Enter Setup Key</p>
                      <p className="text-[#595F7A]">
                        If you cannot scan the QR code, enter this secret key manually as a Time-based (TOTP) account:
                      </p>
                      <div className="p-3 rounded-xl bg-[#F3EFFB] border border-[#E7E1F6] font-mono text-xs text-[#232745] break-all flex items-center justify-between gap-2">
                        <span>{setupPayload.formattedKey}</span>
                        <button
                          type="button"
                          onClick={() => copyText(setupPayload.formattedKey.replace(/\s+/g, ''), 'totp-key', 'Setup key')}
                          className="p-1.5 rounded-lg bg-white text-[#232745] shrink-0"
                          aria-label="Copy setup key"
                        >
                          {copiedId === 'totp-key' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label htmlFor="sec-2fa-verify" className="block text-xs font-semibold text-[#232745]">
                      Step 2: Enter the 6-Digit Verification Code From Your App
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        id="sec-2fa-verify"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={setupCode}
                        onChange={(e) => setSetupCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-full sm:w-48 px-4 py-2.5 text-center font-mono text-base tracking-[0.25em] bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF]"
                      />
                      <button
                        type="submit"
                        disabled={busy2fa || setupCode.length !== 6}
                        className="px-5 py-2.5 bg-[#232745] text-white text-xs font-semibold rounded-xl hover:bg-[#181B33] disabled:opacity-50"
                      >
                        {busy2fa ? 'Activating...' : 'Verify & Enable 2FA'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSetupPayload(null)}
                        className="px-4 py-2.5 border border-[#E7E1F6] text-xs font-semibold rounded-xl hover:bg-[#F3EFFB]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {twoFactor.enabled && (
                <div className="space-y-3 pt-2 border-t border-[#E7E1F6] text-xs">
                  <div className="flex justify-between py-1">
                    <span className="text-[#595F7A]">Method</span>
                    <span className="font-semibold text-[#232745]">Authenticator App (TOTP · SHA-1 · 30s)</span>
                  </div>
                  <div className="flex justify-between py-1 border-t border-[#F3EFFB]">
                    <span className="text-[#595F7A]">Enrolled On</span>
                    <span className="font-medium text-[#232745] tabular-nums">{formatReadableTime(twoFactor.enrolledAt)}</span>
                  </div>
                  <div className="flex justify-between py-1 border-t border-[#F3EFFB]">
                    <span className="text-[#595F7A]">Last Verified</span>
                    <span className="font-medium text-[#232745] tabular-nums">{formatReadableTime(twoFactor.lastVerifiedAt)}</span>
                  </div>
                  <div className="flex justify-between py-1 border-t border-[#F3EFFB]">
                    <span className="text-[#595F7A]">Unused Recovery Codes</span>
                    <span className="font-semibold text-[#232745] tabular-nums">
                      {twoFactor.recoveryCodesRemaining} / 10
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Manage Recovery Codes & Disable 2FA */}
            <div className="bg-white rounded-2xl border border-[#E7E1F6] p-6 space-y-6">
              <div className="space-y-3">
                <h3 className="font-serif text-lg font-semibold text-[#232745]">Regenerate Recovery Codes</h3>
                <p className="text-xs text-[#595F7A]">
                  Generate 10 fresh single-use backup codes (immediately invalidates any previous unused codes). Requires a current 6-digit Authenticator code.
                </p>
                <form onSubmit={handleRegenerateRecoveryCodes} className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    disabled={!twoFactor.enabled}
                    value={regenCode}
                    onChange={(e) => setRegenCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6-digit code"
                    className="w-full sm:w-40 px-3.5 py-2 text-center font-mono text-sm tracking-[0.2em] bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={!twoFactor.enabled || busy2fa || regenCode.length !== 6}
                    className="px-4 py-2 bg-[#EAF2FD] border border-[#C6DDFC] text-[#232745] text-xs font-semibold rounded-xl hover:bg-[#DCEBFC] disabled:opacity-50"
                  >
                    Regenerate 10 Codes
                  </button>
                </form>
              </div>

              <div className="pt-5 border-t border-[#E7E1F6] space-y-3">
                <div className="flex items-center gap-2 text-red-800">
                  <ShieldAlert className="w-4 h-4" />
                  <h3 className="font-serif text-lg font-semibold">Disable Two-Factor Authentication</h3>
                </div>
                <p className="text-xs text-[#595F7A]">
                  To turn off 2FA, confirm with your current 6-digit Authenticator code or an unused backup recovery code.
                </p>
                <form onSubmit={handleDisable2fa} className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    disabled={!twoFactor.enabled}
                    value={disableCode}
                    onChange={(e) => setDisableCode(e.target.value)}
                    placeholder="123456 or XXXX-XXXX"
                    className="w-full sm:w-48 px-3.5 py-2 text-center font-mono text-xs tracking-wider bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={!twoFactor.enabled || busy2fa || !disableCode.trim()}
                    className="px-4 py-2 bg-red-50 border border-red-200 text-red-800 text-xs font-semibold rounded-xl hover:bg-red-100 disabled:opacity-50"
                  >
                    Turn Off 2FA
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 4. ACTIVE SESSIONS                                                    */}
      {/* ===================================================================== */}
      {section === 'sessions' && (
        <div className="bg-white rounded-2xl border border-[#E7E1F6] p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[#E7E1F6]">
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#232745]">Active Admin Sessions</h3>
              <p className="text-xs text-[#595F7A] mt-0.5">
                Every browser session signed into your admin account is tracked and checked automatically. Revoked devices are signed out on their next activity check.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleRevokeOtherSessions}
                disabled={revokingSessionId === 'others' || activeSessions.length <= 1}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#232745] text-white text-xs font-semibold hover:bg-[#181B33] disabled:opacity-45"
              >
                <LogOut className="w-3.5 h-3.5 text-[#D9D6F7]" />
                <span>{revokingSessionId === 'others' ? 'Revoking...' : 'Sign Out All Other Sessions'}</span>
              </button>
              {firebaseUser && (
                <button
                  type="button"
                  onClick={logout}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 text-red-800 text-xs font-semibold hover:bg-red-100"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out This Device</span>
                </button>
              )}
            </div>
          </div>

          {activeSessions.length === 0 ? (
            <p className="text-xs text-[#595F7A] py-6 text-center">
              No active server-tracked sessions found yet. Click Refresh Status after signing in with Firebase Auth.
            </p>
          ) : (
            <div className="divide-y divide-[#F3EFFB]">
              {activeSessions.map((sess) => (
                <div
                  key={sess.sessionId}
                  className="py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        sess.isCurrent ? 'bg-[#232745] text-white' : 'bg-[#F3EFFB] text-[#6268BF]'
                      }`}
                    >
                      <Laptop className="w-5 h-5" />
                    </div>
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-[#232745]">{sess.deviceLabel}</p>
                        {sess.isCurrent && (
                          <span className="text-[11px] font-semibold text-[#6268BF]">· Current Device</span>
                        )}
                      </div>
                      <p className="text-xs text-[#595F7A] break-all">
                        IP: <span className="font-mono">{sess.ipAddress}</span>
                        {' · '}Provider: <span className="font-medium text-[#232745]">{sess.provider}</span>
                        {' · '}2FA:{' '}
                        <span className={sess.twoFactorVerified ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                          {sess.twoFactorVerified ? 'Verified' : 'Pending'}
                        </span>
                      </p>
                      <p className="text-[11px] text-[#595F7A] tabular-nums">
                        Signed in {formatReadableTime(sess.createdAt)} · Last active {formatReadableTime(sess.lastActiveAt)}
                      </p>
                    </div>
                  </div>

                  {!sess.isCurrent && (
                    <button
                      type="button"
                      onClick={() => handleRevokeSession(sess.sessionId)}
                      disabled={revokingSessionId === sess.sessionId}
                      className="self-start md:self-center px-3.5 py-1.5 rounded-xl border border-red-200 bg-white text-red-700 text-xs font-semibold hover:bg-red-50 disabled:opacity-50"
                    >
                      {revokingSessionId === sess.sessionId ? 'Revoking...' : 'Revoke'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {revokedSessions.length > 0 && (
            <div className="pt-4 border-t border-[#E7E1F6] space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#595F7A]">
                Recently Revoked Sessions
              </p>
              <div className="divide-y divide-[#F3EFFB] text-xs">
                {revokedSessions.map((sess) => (
                  <div key={sess.sessionId} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-[#595F7A]">
                    <span>
                      <span className="font-medium text-[#232745]">{sess.deviceLabel}</span> · {sess.ipAddress}
                    </span>
                    <span className="tabular-nums">
                      Revoked {formatReadableTime(sess.revokedAt)} ({sess.revokedReason || 'Signed out'})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* 5. LOGIN HISTORY                                                      */}
      {/* ===================================================================== */}
      {section === 'history' && (
        <div className="bg-white rounded-2xl border border-[#E7E1F6] p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#232745]">Admin Login &amp; Verification History</h3>
              <p className="text-xs text-[#595F7A]">
                Audit trail of successful sign-ins, 2FA verifications, failed attempts, and session revocations.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#595F7A] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => {
                    setHistorySearch(e.target.value);
                    setHistoryPage(1);
                  }}
                  placeholder="Search email, IP, device..."
                  className="pl-8 pr-3 py-2 text-xs bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF]"
                />
              </div>
              <select
                value={historyStatusFilter}
                onChange={(e) => {
                  setHistoryStatusFilter(e.target.value);
                  setHistoryPage(1);
                }}
                className="px-3 py-2 text-xs bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl text-[#232745]"
              >
                <option value="all">All Statuses</option>
                <option value="success">Success</option>
                <option value="2fa_failed">2FA Failed</option>
                <option value="revoked">Revoked</option>
                <option value="denied">Denied</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E7E1F6] text-[11px] uppercase tracking-wider text-[#595F7A]">
                  <th className="py-2.5 pr-4 font-semibold">Timestamp</th>
                  <th className="py-2.5 pr-4 font-semibold">Account &amp; Role</th>
                  <th className="py-2.5 pr-4 font-semibold">Event / Provider</th>
                  <th className="py-2.5 pr-4 font-semibold">IP / Device</th>
                  <th className="py-2.5 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EFFB]">
                {pagedHistory.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#595F7A]">
                      No login history entries match your filter.
                    </td>
                  </tr>
                ) : (
                  pagedHistory.map((item) => (
                    <tr key={item.id} className="hover:bg-[#FBF9FE]">
                      <td className="py-3 pr-4 whitespace-nowrap tabular-nums text-[#232745]">
                        {formatReadableTime(item.createdAt)}
                      </td>
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-[#232745]">{item.email}</p>
                        <p className="text-[11px] text-[#595F7A] capitalize">
                          {(item.role || 'admin').replace('_', ' ')}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-[#232745]">
                        <span>{item.eventType ? item.eventType.replace(/_/g, ' ') : 'admin sign-in'}</span>
                        {item.provider && (
                          <span className="text-[#595F7A]"> · {item.provider}</span>
                        )}
                        {item.twoFactorUsed && (
                          <span className="text-emerald-700 font-medium"> · 2FA</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 max-w-[240px]">
                        <p className="font-mono text-[11px] text-[#232745]">{item.ipAddress || '—'}</p>
                        <p className="text-[11px] text-[#595F7A] truncate">{item.userAgent || 'Web Browser'}</p>
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <span
                          className={`inline-block font-semibold capitalize ${
                            item.status === 'success'
                              ? 'text-emerald-700'
                              : item.status === 'revoked'
                                ? 'text-[#6268BF]'
                                : 'text-red-700'
                          }`}
                        >
                          {item.status.replace('_', ' ')}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <DataPagination
            page={historyPage}
            totalItems={filteredHistory.length}
            pageSize={historyPageSize}
            onPageChange={setHistoryPage}
            onPageSizeChange={(size) => {
              setHistoryPageSize(size);
              setHistoryPage(1);
            }}
          />
        </div>
      )}

      {/* ===================================================================== */}
      {/* 6. SECURITY NOTIFICATIONS                                             */}
      {/* ===================================================================== */}
      {section === 'notifications' && (
        <div className="bg-white rounded-2xl border border-[#E7E1F6] p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[#E7E1F6]">
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#232745]">Security Alert Notifications</h3>
              <p className="text-xs text-[#595F7A] mt-0.5">
                Receive instant alerts in your Admin Notification Center and connected ORLIVA Telegram Bot whenever sensitive account events occur.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSendTestSecurityAlert}
              disabled={sendingTestAlert || !firebaseUser}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#EAF2FD] border border-[#C6DDFC] text-xs font-semibold text-[#232745] hover:bg-[#DCEBFC] disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendingTestAlert ? 'Sending...' : 'Send Test Security Alert'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {(
              [
                {
                  key: 'emailChanged',
                  label: 'Login Email Changed',
                  desc: 'Alert when a login email verification or update is requested.',
                },
                {
                  key: 'passwordChanged',
                  label: 'Admin Password Updated',
                  desc: 'Alert immediately whenever the admin password is changed.',
                },
                {
                  key: 'twoFactorChanged',
                  label: 'Two-Factor Authentication Changes',
                  desc: 'Alert when 2FA is enabled, disabled, or recovery codes are regenerated.',
                },
                {
                  key: 'newLogin',
                  label: 'New Admin Device Sign-In',
                  desc: 'Alert when a brand-new browser session signs into the Admin Panel.',
                },
                {
                  key: 'failedLogin',
                  label: 'Failed 2FA / Verification Attempts',
                  desc: 'Alert if invalid Authenticator or recovery codes are entered.',
                },
                {
                  key: 'sessionsRevoked',
                  label: 'Active Sessions Revoked',
                  desc: 'Alert when devices are signed out remotely.',
                },
                {
                  key: 'providerChanged',
                  label: 'Sign-In Provider Linked / Unlinked',
                  desc: 'Alert when Email/Password is linked or Google SSO is disconnected.',
                },
                {
                  key: 'deliverViaTelegram',
                  label: 'Also Deliver Alerts to Telegram Bot',
                  desc: 'Forward enabled security alerts using your configured ORLIVA Telegram Bot.',
                },
              ] as Array<{ key: keyof AdminSecurityNotificationPrefs; label: string; desc: string }>
            ).map((item) => {
              const checked = Boolean(notifPrefs[item.key]);
              return (
                <label
                  key={item.key}
                  className="flex items-start justify-between gap-4 p-4 rounded-xl bg-[#FBF9FE] border border-[#E7E1F6] cursor-pointer hover:border-[#6268BF]/60"
                >
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-[#232745]">{item.label}</p>
                    <p className="text-[11px] text-[#595F7A]">{item.desc}</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setNotifPrefs((prev) => ({
                        ...prev,
                        [item.key]: e.target.checked,
                      }))
                    }
                    className="mt-0.5 h-4 w-4 rounded border-[#E7E1F6] accent-[#232745]"
                  />
                </label>
              );
            })}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={handleSaveNotifPrefs}
              disabled={savingPrefs || !firebaseUser}
              className="px-5 py-2.5 bg-[#232745] text-white text-xs font-semibold rounded-xl hover:bg-[#181B33] disabled:opacity-50"
            >
              {savingPrefs ? 'Saving Preferences...' : 'Save Security Alert Preferences'}
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 7. BACKUP & HOSTING MIGRATION                                         */}
      {/* ===================================================================== */}
      {section === 'migration' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Migration Readiness Checklist */}
            <div className="bg-white rounded-2xl border border-[#E7E1F6] p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-serif text-xl font-semibold text-[#232745]">
                    Custom Domain &amp; Hosting Migration Readiness
                  </h3>
                  <p className="text-xs text-[#595F7A] mt-0.5">
                    Complete these checks before moving ORLIVA from preview hosting to your production domain so your Admin login works seamlessly on day one.
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#6268BF] tabular-nums whitespace-nowrap">
                  {readinessScore} / 4 Ready
                </span>
              </div>

              <div className="divide-y divide-[#F3EFFB] text-xs">
                {/* Check 1: UID-based /admins/{uid} */}
                <div className="py-3.5 flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[#232745] flex items-center gap-2">
                      {migration?.uidRoleVerified ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      )}
                      <span>UID-Based Super Admin Record (/admins/{'{uid}'})</span>
                    </p>
                    <p className="text-[#595F7A] pl-6">
                      {migration?.uidRoleVerified
                        ? 'Verified! Your role is bound to your Firebase UID and survives email & domain changes.'
                        : 'Click to materialize your UID document in Firestore before changing email or host.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleEnsureUidAdmin}
                    disabled={ensuringUidDoc || !firebaseUser}
                    className="px-3 py-1.5 rounded-lg bg-[#F3EFFB] text-[#232745] font-semibold hover:bg-[#EAF2FD] whitespace-nowrap disabled:opacity-50"
                  >
                    {ensuringUidDoc ? 'Syncing...' : migration?.uidRoleVerified ? 'Re-Verify' : 'Ensure UID Record'}
                  </button>
                </div>

                {/* Check 2: Independent Email/Password */}
                <div className="py-3.5 flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[#232745] flex items-center gap-2">
                      {passwordLinked ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      )}
                      <span>Independent Email &amp; Password Login</span>
                    </p>
                    <p className="text-[#595F7A] pl-6">
                      {passwordLinked
                        ? 'Active. You can sign in directly with your email and password on any production domain.'
                        : 'Link an independent password so you do not depend on Google popup domains.'}
                    </p>
                  </div>
                  {!passwordLinked && (
                    <button
                      type="button"
                      onClick={() => setSection('profile')}
                      className="px-3 py-1.5 rounded-lg bg-[#EAF2FD] text-[#232745] font-semibold hover:bg-[#DCEBFC] whitespace-nowrap"
                    >
                      Link Password
                    </button>
                  )}
                </div>

                {/* Check 3: 2FA Enabled */}
                <div className="py-3.5 flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[#232745] flex items-center gap-2">
                      {twoFactor.enabled ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      ) : (
                        <Shield className="w-4 h-4 text-[#6268BF] shrink-0" />
                      )}
                      <span>Authenticator Two-Factor Protection (2FA)</span>
                    </p>
                    <p className="text-[#595F7A] pl-6">
                      {twoFactor.enabled
                        ? `Enabled with ${twoFactor.recoveryCodesRemaining} backup recovery code(s) available.`
                        : 'Recommended before exposing your custom production domain publicly.'}
                    </p>
                  </div>
                  {!twoFactor.enabled && (
                    <button
                      type="button"
                      onClick={() => setSection('two_factor')}
                      className="px-3 py-1.5 rounded-lg bg-[#EAF2FD] text-[#232745] font-semibold hover:bg-[#DCEBFC] whitespace-nowrap"
                    >
                      Enable 2FA
                    </button>
                  )}
                </div>
              </div>

              {/* Backup & Guide Downloads */}
              <div className="pt-3 border-t border-[#E7E1F6] flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handleDownloadWorkspaceBackup}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#232745] text-white text-xs font-semibold hover:bg-[#181B33]"
                >
                  <Download className="w-3.5 h-3.5 text-[#D9D6F7]" />
                  <span>Download Full JSON Backup</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadMigrationGuide}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#EAF2FD] border border-[#C6DDFC] text-[#232745] text-xs font-semibold hover:bg-[#DCEBFC]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Migration Checklist (.txt)</span>
                </button>
              </div>
            </div>

            {/* Preserved Firebase Architecture & Authorized Domains */}
            <div className="bg-white rounded-2xl border border-[#E7E1F6] p-6 space-y-5">
              <div className="flex items-center gap-2.5">
                <Cloud className="w-5 h-5 text-[#6268BF]" />
                <div>
                  <h3 className="font-serif text-xl font-semibold text-[#232745]">Preserved Firebase Project</h3>
                  <p className="text-xs text-[#595F7A]">
                    Keep these exact identifiers on your new host so zero orders, products, or accounts are lost.
                  </p>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                {[
                  { label: 'Firebase Project ID', value: migration?.firebaseProjectId || '—', id: 'proj' },
                  { label: 'Firestore Database ID', value: migration?.firestoreDatabaseId || '—', id: 'db' },
                  { label: 'Firebase Auth Domain', value: migration?.authDomain || FIREBASE_AUTH_DOMAIN, id: 'auth' },
                  { label: 'Current App Origin', value: migration?.currentHost || window.location.origin, id: 'host' },
                ].map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FBF9FE] border border-[#E7E1F6]"
                  >
                    <span className="text-[#595F7A]">{row.label}</span>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono text-[11px] font-semibold text-[#232745] truncate max-w-[210px]">
                        {row.value}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText(row.value, row.id, row.label)}
                        className="p-1 text-[#6268BF] hover:bg-[#F3EFFB] rounded"
                        aria-label={`Copy ${row.label}`}
                      >
                        {copiedId === row.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-2 border-t border-[#E7E1F6]">
                <p className="text-xs font-semibold text-[#232745]">Firebase Console &amp; Custom Domain Steps</p>
                <ol className="space-y-2 text-xs text-[#595F7A] list-decimal pl-4">
                  {(migration?.authorizedDomainsChecklist || [
                    'Firebase Console → Authentication → Settings → Authorized domains: add your production custom domain.',
                    'Firebase Console → Authentication → Sign-in method: confirm Email/Password is Enabled.',
                    'Preserve firebase-applet-config.json on your production server.',
                  ]).map((step, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {step}
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>

          {/* Server Environment Variable Readiness + PutulHost Diagnostics (Boolean Status Only — Zero Secrets) */}
          <div className="bg-white rounded-2xl border border-[#E7E1F6] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Server className="w-5 h-5 text-[#6268BF]" />
                <div>
                  <h3 className="font-serif text-xl font-semibold text-[#232745]">
                    PutulHost Environment &amp; Database Diagnostics
                  </h3>
                  <p className="text-xs text-[#595F7A]">
                    Shows whether MySQL, persistent media disk, and required security keys are configured (zero secrets exposed).
                  </p>
                </div>
              </div>
              {activeAdminRole === 'super_admin' && (
                <button
                  type="button"
                  disabled={runningDiag}
                  onClick={handleRunHostingDiagnostics}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#232745] text-white text-xs font-semibold hover:bg-[#181B33] disabled:opacity-50 shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${runningDiag ? 'animate-spin' : ''}`} />
                  <span>{runningDiag ? 'Checking...' : 'Run PutulHost Environment Diagnostics'}</span>
                </button>
              )}
            </div>

            {hostingDiag && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-[#FBF9FE] border border-[#E7E1F6]">
                  <p className="text-[#595F7A]">Data Provider Mode</p>
                  <p className="font-mono font-semibold text-[#232745] mt-0.5">{hostingDiag.providerMode?.toUpperCase()}</p>
                </div>
                <div className="p-3 rounded-xl bg-[#FBF9FE] border border-[#E7E1F6]">
                  <p className="text-[#595F7A]">MySQL / MariaDB</p>
                  <p className={`font-semibold mt-0.5 ${hostingDiag.mysql?.connected ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {hostingDiag.mysql?.connected
                      ? `Connected (${hostingDiag.mysql.serverVersion || 'MySQL'} · ${hostingDiag.mysql.latencyMs ?? 0}ms)`
                      : hostingDiag.mysql?.configured
                        ? `Configured (Not Connected${hostingDiag.mysql.error ? `: ${hostingDiag.mysql.error}` : ''})`
                        : 'Not Configured'}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-[#FBF9FE] border border-[#E7E1F6]">
                  <p className="text-[#595F7A]">ORLIVA_DATA_DIR</p>
                  <p className={`font-semibold mt-0.5 ${hostingDiag.dataDirWritable ? 'text-emerald-700' : 'text-red-700'}`}>
                    {hostingDiag.dataDirWritable ? 'Writable' : 'Not Writable'}
                  </p>
                  <p className="font-mono text-[10px] text-[#595F7A] truncate">{hostingDiag.dataDir}</p>
                </div>
                <div className="p-3 rounded-xl bg-[#FBF9FE] border border-[#E7E1F6]">
                  <p className="text-[#595F7A]">Runtime &amp; Memory</p>
                  <p className="font-mono font-semibold text-[#232745] mt-0.5">
                    {hostingDiag.nodeVersion} · {hostingDiag.memoryMb?.rss ?? 0} MB RSS
                  </p>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E7E1F6] text-[11px] uppercase tracking-wider text-[#595F7A]">
                    <th className="py-2.5 pr-4 font-semibold">Variable Name</th>
                    <th className="py-2.5 pr-4 font-semibold">Category</th>
                    <th className="py-2.5 pr-4 font-semibold">Purpose</th>
                    <th className="py-2.5 font-semibold text-right">Current Server</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3EFFB]">
                  {(migration?.envChecks || []).map((check) => (
                    <tr key={check.key}>
                      <td className="py-3 pr-4 font-mono font-semibold text-[#232745] whitespace-nowrap">
                        {check.key}
                        {check.requiredForProduction && (
                          <span className="ml-1.5 font-sans text-[10px] text-[#6268BF]">(Prod)</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-[#595F7A] whitespace-nowrap">{check.category}</td>
                      <td className="py-3 pr-4 text-[#595F7A]">{check.description}</td>
                      <td className="py-3 text-right whitespace-nowrap font-semibold">
                        {check.configured ? (
                          <span className="text-emerald-700">Configured</span>
                        ) : (
                          <span className={check.requiredForProduction ? 'text-amber-700' : 'text-[#595F7A]'}>
                            Not Set
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
