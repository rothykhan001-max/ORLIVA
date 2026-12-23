import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { independentFetch, setInMemoryCsrfToken } from '../../lib/independentApi';
import { OrlivaLogo } from '../../components/OrlivaLogo';
import { AdminAccessModal } from '../../components/AdminAccessModal';
import {
  auth,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
} from '../../lib/firebase';

export const AdminLoginPage: React.FC = () => {
  const {
    navigate,
    pushToast,
    completeTwoFactorVerification,
    runtimeMode,
    reloadMysqlSession,
    refreshFromFirestore,
  } = useStore();
  const [email, setEmail] = useState(() => localStorage.getItem('orliva_admin_remembered_email') || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberEmail, setRememberEmail] = useState(() =>
    Boolean(localStorage.getItem('orliva_admin_remembered_email'))
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [adminModalOpen, setAdminModalOpen] = useState(false);

  // One-time Super Admin Bootstrap Claim state (MySQL mode)
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [requiresBootstrapToken, setRequiresBootstrapToken] = useState(false);
  const [bootstrapName, setBootstrapName] = useState('ORLIVA Super Admin');
  const [bootstrapConfirmPassword, setBootstrapConfirmPassword] = useState('');
  const [bootstrapToken, setBootstrapToken] = useState('');

  // Two-Factor Authentication challenge state
  const [twoFactorStep, setTwoFactorStep] = useState(false);
  const [pendingSessionId, setPendingSessionId] = useState<string>('');
  const [pendingEmail, setPendingEmail] = useState<string>('');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [verifying2fa, setVerifying2fa] = useState(false);

  // Forgot Password modal state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSending, setForgotSending] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);

  useEffect(() => {
    if (runtimeMode !== 'mysql') {
      setNeedsBootstrap(false);
      return;
    }
    let cancelled = false;
    independentFetch('/api/auth/admin/bootstrap-status')
      .then((r) => r.json())
      .then((data: { needsBootstrap?: boolean; requiresBootstrapToken?: boolean }) => {
        if (!cancelled) {
          setNeedsBootstrap(Boolean(data?.needsBootstrap));
          setRequiresBootstrapToken(Boolean(data?.requiresBootstrapToken));
        }
      })
      .catch(() => {
        // Non-blocking
      });
    return () => {
      cancelled = true;
    };
  }, [runtimeMode]);

  useEffect(() => {
    if (rememberEmail && email) {
      localStorage.setItem('orliva_admin_remembered_email', email.trim().toLowerCase());
    } else {
      localStorage.removeItem('orliva_admin_remembered_email');
    }
  }, [rememberEmail, email]);

  const getFriendlyAuthError = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes('auth/invalid-credential') ||
      msg.includes('auth/wrong-password') ||
      msg.includes('auth/user-not-found')
    ) {
      return 'Invalid email address or password. Please check your credentials and try again.';
    }
    if (msg.includes('auth/too-many-requests')) {
      return 'Access temporarily blocked due to multiple failed attempts. Please try again later.';
    }
    if (msg.includes('auth/network-request-failed')) {
      return 'Network connection error. Please check your internet connection.';
    }
    if (msg.includes('auth/popup-closed-by-user')) {
      return 'Sign-in popup was closed before completing authentication.';
    }
    return msg;
  };

  const finalizePostAuthSession = async (provider: string) => {
    const user = auth.currentUser;
    if (!user) {
      navigate('/orliva-jisan/dashboard');
      return;
    }

    try {
      const token = await user.getIdToken();
      let existingSid = '';
      try {
        existingSid = sessionStorage.getItem('orliva_admin_session_id') || '';
      } catch {
        // Ignore storage error
      }
      const resp = await fetch('/api/admin/security/session/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(existingSid ? { 'x-orliva-session-id': existingSid } : {}),
        },
        body: JSON.stringify({
          sessionId: existingSid || undefined,
          provider,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        session?: { sessionId?: string };
        twoFactorRequired?: boolean;
      };

      if (resp.ok && data.ok && data.session?.sessionId) {
        try {
          sessionStorage.setItem('orliva_admin_session_id', data.session.sessionId);
        } catch {
          // Ignore storage error
        }
        if (data.twoFactorRequired) {
          setPendingSessionId(data.session.sessionId);
          setPendingEmail(user.email || email);
          setTwoFactorStep(true);
          setError('');
          return;
        }
        completeTwoFactorVerification(data.session.sessionId);
      }
    } catch {
      // Fall through to dashboard (dashboard also enforces 2FA gate if required)
    }

    pushToast('Admin authentication successful.', 'success');
    navigate('/orliva-jisan/dashboard');
  };

  const handleBootstrapClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !bootstrapName.trim()) {
      setError('Full name and Super Admin email are required.');
      return;
    }
    if (password.length < 10) {
      setError('Super Admin password must be at least 10 characters.');
      return;
    }
    if (password !== bootstrapConfirmPassword) {
      setError('Password confirmation does not match.');
      return;
    }
    setLoading(true);
    try {
      const resp = await independentFetch('/api/auth/admin/bootstrap-claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          fullName: bootstrapName.trim(),
          password,
          bootstrapToken: bootstrapToken.trim() || undefined,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        user?: { sessionId?: string };
        csrfToken?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setError(data.error || 'Could not complete initial Super Admin setup.');
        return;
      }
      if (data.csrfToken) setInMemoryCsrfToken(data.csrfToken);
      const sid = data.user?.sessionId || '';
      if (sid) {
        try {
          sessionStorage.setItem('orliva_admin_session_id', sid);
        } catch {
          // Ignore
        }
        completeTwoFactorVerification(sid);
      }
      await reloadMysqlSession();
      await refreshFromFirestore({ forceFresh: true });
      setNeedsBootstrap(false);
      pushToast('Super Admin account claimed! Bootstrap lock is now active.', 'success');
      navigate('/orliva-jisan/dashboard');
    } catch {
      setError('Unable to reach server to complete initial Super Admin setup.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = password;

    if (!cleanEmail || !cleanPass) {
      setError('Please enter both admin email address and password.');
      return;
    }

    setLoading(true);
    try {
      if (runtimeMode === 'mysql') {
        const resp = await independentFetch('/api/auth/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, password: cleanPass }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          csrfToken?: string;
          twoFactorRequired?: boolean;
          user?: { email?: string; sessionId?: string };
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          setError(data.error || 'Invalid admin email or password.');
          return;
        }
        if (data.csrfToken) setInMemoryCsrfToken(data.csrfToken);
        const sid = data.user?.sessionId || '';
        if (sid) {
          try {
            sessionStorage.setItem('orliva_admin_session_id', sid);
          } catch {
            // Ignore
          }
        }
        if (data.twoFactorRequired) {
          setPendingSessionId(sid);
          setPendingEmail(data.user?.email || cleanEmail);
          setTwoFactorStep(true);
          setError('');
          return;
        }
        if (sid) completeTwoFactorVerification(sid);
        await reloadMysqlSession();
        await refreshFromFirestore({ forceFresh: true });
        pushToast('Admin authentication successful.', 'success');
        navigate('/orliva-jisan/dashboard');
        return;
      }

      await signInWithEmail(cleanEmail, cleanPass);
      await finalizePostAuthSession('password');
    } catch (err) {
      setError(getFriendlyAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setLoading(true);
    try {
      await signInWithGoogle();
      await finalizePostAuthSession('google.com');
    } catch (err) {
      setError(getFriendlyAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanCode = twoFactorCode.trim();
    if (!cleanCode) {
      setError('Enter the 6-digit code from your Authenticator app or a recovery code.');
      return;
    }

    if (runtimeMode === 'mysql') {
      setVerifying2fa(true);
      try {
        const resp = await independentFetch('/api/auth/admin/2fa/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: cleanCode, sessionId: pendingSessionId || undefined }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          usedRecoveryCode?: boolean;
          recoveryCodesRemaining?: number;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          setError(data.error || 'Verification code was rejected. Please try again.');
          return;
        }
        completeTwoFactorVerification(pendingSessionId || undefined);
        await reloadMysqlSession();
        await refreshFromFirestore({ forceFresh: true });
        pushToast(
          data.usedRecoveryCode
            ? `Verified with recovery code (${data.recoveryCodesRemaining ?? 0} remaining).`
            : 'Two-factor authentication verified.',
          'success'
        );
        navigate('/orliva-jisan/dashboard');
      } catch {
        setError('Unable to reach verification server. Please retry.');
      } finally {
        setVerifying2fa(false);
      }
      return;
    }

    const user = auth.currentUser;
    if (!user) {
      setTwoFactorStep(false);
      setError('Your session expired. Please sign in again.');
      return;
    }

    setVerifying2fa(true);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/admin/security/2fa/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(pendingSessionId ? { 'x-orliva-session-id': pendingSessionId } : {}),
        },
        body: JSON.stringify({
          code: cleanCode,
          sessionId: pendingSessionId || undefined,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        usedRecoveryCode?: boolean;
        recoveryCodesRemaining?: number;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setError(data.error || 'Verification code was rejected. Please try again.');
        return;
      }
      completeTwoFactorVerification(pendingSessionId || undefined);
      pushToast(
        data.usedRecoveryCode
          ? `Verified with recovery code (${data.recoveryCodesRemaining ?? 0} remaining).`
          : 'Two-factor authentication verified.',
        'success'
      );
      navigate('/orliva-jisan/dashboard');
    } catch {
      setError('Unable to reach verification server. Please retry.');
    } finally {
      setVerifying2fa(false);
    }
  };

  const handleCancelTwoFactor = async () => {
    try {
      sessionStorage.removeItem('orliva_admin_session_id');
    } catch {
      // Ignore
    }
    if (runtimeMode === 'mysql') {
      await independentFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
      setInMemoryCsrfToken('');
      await reloadMysqlSession();
    } else {
      await signOutUser();
    }
    setTwoFactorStep(false);
    setTwoFactorCode('');
    setPendingSessionId('');
    setError('');
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = forgotEmail.trim().toLowerCase();
    if (!clean) {
      pushToast('Please enter your admin email address.', 'error');
      return;
    }
    setForgotSending(true);
    try {
      if (runtimeMode === 'mysql') {
        const resp = await independentFetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: clean }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
        if (!resp.ok || !data.ok) {
          pushToast(data.error || 'Could not process reset request.', 'error');
          return;
        }
        setForgotSent(true);
        pushToast('Password reset request recorded.', 'success');
        return;
      }
      await sendPasswordReset(clean);
      setForgotSent(true);
      pushToast('Password reset email sent successfully.', 'success');
    } catch (err) {
      pushToast(getFriendlyAuthError(err), 'error');
    } finally {
      setForgotSending(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#FBF9FE] text-[#232745] flex items-center justify-center p-6 no-print">
      <div className="bg-white rounded-3xl border border-[#E7E1F6] max-w-md w-full p-8 sm:p-10 space-y-6 shadow-[0_20px_50px_rgba(35,39,69,0.08)]">
        <div className="flex flex-col items-center text-center space-y-2">
          <OrlivaLogo variant="dark" size="lg" />
          <p className="text-[11px] font-semibold tracking-[0.2em] text-[#6268BF] uppercase mt-2">
            Secure Independent Merchant Portal
          </p>
          <h1 className="font-serif text-2xl font-semibold text-[#232745]">
            {twoFactorStep
              ? 'Two-Factor Verification'
              : needsBootstrap && runtimeMode === 'mysql'
                ? 'Initial Super Admin Setup'
                : 'Authorized Admin Sign-In'}
          </h1>
          <p className="text-xs text-[#595F7A]">
            {twoFactorStep
              ? `Enter the 6-digit Authenticator code or recovery code for ${pendingEmail}.`
              : needsBootstrap && runtimeMode === 'mysql'
                ? 'One-time setup to claim the Super Admin account on your independent MySQL database. Locks permanently after completion.'
                : runtimeMode === 'mysql'
                  ? 'Sign in with your independent ORLIVA staff email & password.'
                  : 'Dedicated email & password authentication or authorized staff SSO.'}
          </p>
        </div>

        {error && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-900">
            <p className="font-medium">{error}</p>
          </div>
        )}

        {twoFactorStep ? (
          <form onSubmit={handleVerifyTwoFactor} className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#EAF2FD]/70 border border-[#C6DDFC] flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#232745] text-white flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div className="text-xs text-[#232745] space-y-1">
                <p className="font-semibold">Authenticator App Protected</p>
                <p className="text-[#595F7A]">
                  Open Google Authenticator, Authy, or 1Password and enter the current 6-digit code, or use an 8-character recovery code (XXXX-XXXX).
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-2fa-code" className="block text-xs font-semibold text-[#232745]">
                Verification or Recovery Code
              </label>
              <input
                id="admin-2fa-code"
                type="text"
                inputMode="text"
                autoComplete="one-time-code"
                autoFocus
                required
                value={twoFactorCode}
                onChange={(e) => setTwoFactorCode(e.target.value)}
                placeholder="123456 or ABCD-EFGH"
                className="w-full px-4 py-3 text-center font-mono text-base tracking-[0.2em] bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF] text-[#232745]"
              />
            </div>

            <button
              type="submit"
              disabled={verifying2fa}
              className="w-full py-3.5 bg-[#232745] text-white text-sm font-medium rounded-2xl hover:bg-[#181B33] transition-colors inline-flex items-center justify-center gap-2 shadow-[0_10px_25px_rgba(35,39,69,0.2)] disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4 text-[#D9D6F7]" />
              <span>{verifying2fa ? 'Verifying Code...' : 'Verify & Open Dashboard'}</span>
            </button>

            <button
              type="button"
              onClick={handleCancelTwoFactor}
              className="w-full py-2.5 text-xs font-medium text-[#595F7A] hover:text-[#232745]"
            >
              Cancel &amp; Sign In With Another Account
            </button>
          </form>
        ) : needsBootstrap && runtimeMode === 'mysql' ? (
          <form onSubmit={handleBootstrapClaim} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="boot-name" className="block text-xs font-semibold text-[#232745]">
                Super Admin Name
              </label>
              <input
                id="boot-name"
                type="text"
                required
                value={bootstrapName}
                onChange={(e) => setBootstrapName(e.target.value)}
                className="w-full px-4 py-3 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF] text-[#232745]"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="boot-email" className="block text-xs font-semibold text-[#232745]">
                Super Admin Email
              </label>
              <input
                id="boot-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@yourdomain.com"
                className="w-full px-4 py-3 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF] text-[#232745]"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="boot-pass" className="block text-xs font-semibold text-[#232745]">
                Password (min 10 characters)
              </label>
              <input
                id="boot-pass"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={10}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-3 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF] text-[#232745]"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="boot-pass-confirm" className="block text-xs font-semibold text-[#232745]">
                Confirm Password
              </label>
              <input
                id="boot-pass-confirm"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={10}
                value={bootstrapConfirmPassword}
                onChange={(e) => setBootstrapConfirmPassword(e.target.value)}
                className="w-full px-4 py-3 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF] text-[#232745]"
              />
            </div>
            {requiresBootstrapToken && (
              <div className="space-y-1.5">
                <label htmlFor="boot-token" className="block text-xs font-semibold text-[#232745]">
                  Bootstrap Claim Token
                </label>
                <input
                  id="boot-token"
                  type="password"
                  required
                  value={bootstrapToken}
                  onChange={(e) => setBootstrapToken(e.target.value)}
                  placeholder="ADMIN_BOOTSTRAP_TOKEN from server .env"
                  className="w-full px-4 py-3 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF] text-[#232745]"
                />
              </div>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 bg-[#232745] text-white text-sm font-medium rounded-2xl hover:bg-[#181B33] transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4 text-[#D9D6F7]" />
              <span>{loading ? 'Setting Up Super Admin...' : 'Claim Super Admin Account'}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleAdminLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="admin-email" className="block text-xs font-semibold text-[#232745]">
                Admin Email Address
              </label>
              <input
                id="admin-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@yourdomain.com"
                className="w-full px-4 py-3 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF] text-[#232745]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="admin-password" className="block text-xs font-semibold text-[#232745]">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setForgotEmail(email);
                    setForgotSent(false);
                    setForgotOpen(true);
                  }}
                  className="text-xs font-medium text-[#6268BF] hover:underline"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-4 py-3 pr-11 text-sm bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF] text-[#232745]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#595F7A] hover:text-[#232745]"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-xs text-[#595F7A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberEmail}
                  onChange={(e) => setRememberEmail(e.target.checked)}
                  className="rounded border-[#E7E1F6] accent-[#232745]"
                />
                <span>Remember Email</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 bg-[#232745] text-white text-sm font-medium rounded-2xl hover:bg-[#181B33] transition-colors inline-flex items-center justify-center gap-2 shadow-[0_10px_25px_rgba(35,39,69,0.2)] disabled:opacity-50 mt-2"
            >
              <Lock className="w-4 h-4 text-[#D9D6F7]" />
              <span>{loading ? 'Authenticating...' : 'Secure Admin Login'}</span>
            </button>

            {runtimeMode !== 'mysql' && (
              <>
                <div className="relative flex py-2 items-center">
                  <div className="flex-grow border-t border-[#E7E1F6]"></div>
                  <span className="flex-shrink mx-4 text-xs text-[#595F7A]">or staff SSO</span>
                  <div className="flex-grow border-t border-[#E7E1F6]"></div>
                </div>

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleGoogleSignIn}
                  className="w-full py-3 border border-[#E7E1F6] bg-[#F3EFFB]/70 text-[#232745] text-xs font-semibold rounded-xl hover:bg-[#EAF2FD] transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4 text-[#6268BF]" />
                  <span>Sign In with Google Staff Account</span>
                </button>
              </>
            )}
          </form>
        )}

        <div className="pt-4 border-t border-[#E7E1F6] space-y-3 text-center">
          <button
            type="button"
            onClick={() => setAdminModalOpen(true)}
            className="w-full py-2.5 px-4 bg-[#F3EFFB] border border-[#D9D6F7] text-[#232745] text-xs font-semibold rounded-xl hover:bg-[#EAF2FD] transition-colors inline-flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4 text-[#6268BF]" />
            <span>Download Admin Portal Login Link &amp; Details</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1.5 text-xs text-[#595F7A] hover:text-[#232745]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Return to ORLIVA Storefront</span>
          </button>
        </div>
      </div>

      {/* Forgot Password Modal */}
      {forgotOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#232745]/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 space-y-5 border border-[#E7E1F6] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E7E1F6] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[#F3EFFB] text-[#232745]">
                  <KeyRound className="w-5 h-5 text-[#6268BF]" />
                </div>
                <h3 className="font-serif text-lg font-semibold text-[#232745]">Reset Admin Password</h3>
              </div>
              <button
                type="button"
                onClick={() => setForgotOpen(false)}
                className="w-8 h-8 rounded-full bg-[#F3EFFB] flex items-center justify-center text-[#595F7A] hover:bg-[#E7E1F6]"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            {forgotSent ? (
              <div className="p-4 bg-[#EAF2FD] border border-[#C6DDFC] rounded-2xl text-xs text-[#232745] space-y-3 text-center">
                <CheckCircle2 className="w-8 h-8 text-[#232745] mx-auto" />
                <p className="font-semibold">
                  {runtimeMode === 'mysql' ? 'Password reset request logged.' : 'Password reset email sent successfully.'}
                </p>
                <p className="text-[#595F7A]">
                  {runtimeMode === 'mysql'
                    ? 'If that admin email exists, a single-use reset token request was logged securely. Super Admin can also issue recovery links from Admin Users.'
                    : 'Check your inbox (and spam folder) for your Firebase Auth password reset link.'}
                </p>
                <button
                  type="button"
                  onClick={() => setForgotOpen(false)}
                  className="px-5 py-2 bg-[#232745] text-white rounded-xl text-xs font-medium"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleForgotPassword} className="space-y-4">
                <p className="text-xs text-[#595F7A] leading-relaxed">
                  {runtimeMode === 'mysql'
                    ? 'Enter your authorized admin email address below to request a single-use password recovery token.'
                    : 'Enter your authorized admin email address below. We will send you a secure reset link via Firebase Authentication.'}
                </p>
                <div>
                  <label className="block text-xs font-semibold text-[#232745] mb-1">Admin Email Address</label>
                  <input
                    type="email"
                    required
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="admin@yourdomain.com"
                    className="w-full px-3.5 py-2.5 text-xs bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF]"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setForgotOpen(false)}
                    className="px-4 py-2 border border-[#E7E1F6] text-xs font-medium rounded-xl hover:bg-[#F3EFFB]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={forgotSending}
                    className="px-5 py-2 bg-[#232745] text-white text-xs font-medium rounded-xl hover:bg-[#181B33] disabled:opacity-50"
                  >
                    {forgotSending ? 'Sending Link...' : 'Send Reset Link'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      <AdminAccessModal isOpen={adminModalOpen} onClose={() => setAdminModalOpen(false)} />
    </main>
  );
};
