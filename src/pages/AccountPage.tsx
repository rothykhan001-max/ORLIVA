import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Heart,
  KeyRound,
  LogIn,
  LogOut,
  MapPin,
  Package,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { independentFetch, setInMemoryCsrfToken } from '../lib/independentApi';
import { BANGLADESH_LOCATIONS, DISTRICT_LIST } from '../data/bangladeshLocations';
import type { Order, PaymentSubmission } from '../types/orliva';
import { formatBDT, isValidBdPhone, normalizeBdPhone } from '../utils/commerce';
import {
  getCustomerTrackingSteps,
  getOrderRemainingCodAmount,
  resolveCustomerTrackingStatus,
  resolveSubmissionPaymentMeta,
} from '../utils/manualPaymentEngine';
import { formatOrderStatusLabel, formatPaymentStatusLabel, PAYMENT_METHOD_LABELS } from '../utils/paymentEngine';
import { downloadOrderInvoicePdf, printOrderInvoice } from '../utils/printDocument';
import { ProductCard } from '../components/ProductCard';
import { OrlivaLogo } from '../components/OrlivaLogo';
import { getLocalizedOrderItemName } from '../utils/productLocalization';

type AccountTab = 'orders' | 'track' | 'addresses' | 'wishlist' | 'returns';

export const AccountPage: React.FC = () => {
  const {
    navigate,
    runtimeMode,
    reloadMysqlSession,
    refreshFromFirestore,
    firebaseUser,
    loginWithGoogle,
    logout,
    orders,
    paymentSubmissions,
    refreshManualPayments,
    products,
    wishlist,
    savedAddresses,
    addSavedAddress,
    removeSavedAddress,
    returnRequests,
    submitReturnRequest,
    language,
    pushToast,
  } = useStore();

  const [activeTab, setActiveTab] = useState<AccountTab>('orders');
  const [trackQuery, setTrackQuery] = useState('');
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);
  const [refreshingStatus, setRefreshingStatus] = useState(false);

  // MySQL Independent Customer Auth state
  const [authModalMode, setAuthModalMode] = useState<'closed' | 'login' | 'register' | 'forgot' | 'change_password' | 'reset'>(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('resetToken')) return 'reset';
    }
    return 'closed';
  });
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authCurrentPassword, setAuthCurrentPassword] = useState('');
  const [authNewPassword, setAuthNewPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [resetToken, setResetToken] = useState(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('resetToken') || '' : ''
  );
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');

  // New Address Form
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrName, setAddrName] = useState(firebaseUser?.displayName || '');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrDistrict, setAddrDistrict] = useState('Dhaka');
  const [addrUpazila, setAddrUpazila] = useState(BANGLADESH_LOCATIONS.Dhaka[0]);
  const [addrLine, setAddrLine] = useState('');

  // Return Request Form
  const [retOrderId, setRetOrderId] = useState(orders[0]?.id || '');
  const [retType, setRetType] = useState<'return' | 'exchange'>('return');
  const [retReason, setRetReason] = useState('');

  // Always reconcile payment verification statuses from authoritative backend on page load/refresh
  useEffect(() => {
    void refreshManualPayments();
  }, [refreshManualPayments]);

  useEffect(() => {
    if (orders.length > 0 && !orders.some((o) => o.id === retOrderId)) {
      setRetOrderId(orders[0].id);
    }
  }, [orders, retOrderId]);

  const getOrderSubmission = (order: Order): PaymentSubmission | null => {
    return (
      paymentSubmissions.find(
        (s) =>
          s.orderId === order.id ||
          (order.paymentSubmissionId ? s.paymentSubmissionId === order.paymentSubmissionId : false)
      ) || null
    );
  };

  const getOrderAdvanceDisplay = (order: Order, submission: PaymentSubmission | null) => {
    const resolvedSubMeta = submission
      ? resolveSubmissionPaymentMeta(submission, {
          paymentMethod: order.paymentMethod,
          deliveryMethod: order.deliveryMethod,
          deliveryCharge: order.deliveryCharge,
          totalAmount: order.totalAmount,
          paymentPurpose: order.paymentPurpose,
          advancePaymentRequired: order.advancePaymentRequired,
          requiredAdvanceAmount: order.requiredAdvanceAmount,
        })
      : null;
    const isAdvance =
      order.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
      Boolean(order.advancePaymentRequired) ||
      order.paymentStatus === 'partially_paid' ||
      Boolean(resolvedSubMeta?.isAdvanceDeliveryCharge);
    const requiredAdvance =
      order.requiredAdvanceAmount ??
      resolvedSubMeta?.requiredAmount ??
      order.deliveryCharge;
    const advanceStatus =
      order.advancePaymentStatus ||
      (order.paymentStatus === 'partially_paid' || (isAdvance && order.paymentStatus === 'paid')
        ? 'paid'
        : order.paymentStatus === 'rejected'
          ? 'rejected'
          : submission?.paymentStatus === 'paid'
            ? 'paid'
            : submission?.paymentStatus === 'rejected'
              ? 'rejected'
              : 'pending_verification');
    const advancePaid =
      advanceStatus === 'paid'
        ? order.advancePaidAmount ?? submission?.submittedAmount ?? requiredAdvance
        : 0;
    const remainingCod = getOrderRemainingCodAmount(order);
    return {
      isAdvance,
      requiredAdvance,
      advanceStatus,
      advancePaid,
      remainingCod,
    };
  };

  const handleRefreshPaymentStatus = async () => {
    setRefreshingStatus(true);
    try {
      await refreshManualPayments();
      pushToast('Synced latest order & payment verification status.', 'info');
    } finally {
      setRefreshingStatus(false);
    }
  };

  const wishlistProducts = products.filter((p) => wishlist.includes(p.id));
  const trackedOrders = trackQuery.trim()
    ? orders.filter(
        (o) =>
          o.orderNumber.toLowerCase().includes(trackQuery.trim().toLowerCase()) ||
          normalizeBdPhone(o.phone).includes(normalizeBdPhone(trackQuery.trim()))
      )
    : orders.slice(0, 3);

  const handleAddAddress = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addrName.trim() || !addrPhone.trim() || !addrLine.trim()) return;
    if (!isValidBdPhone(addrPhone)) {
      pushToast('Please enter a valid 11-digit Bangladesh mobile number (e.g., 01711223344).', 'error');
      return;
    }
    addSavedAddress({
      label: addrLabel.trim() || 'Home',
      fullName: addrName.trim(),
      phone: normalizeBdPhone(addrPhone),
      district: addrDistrict,
      upazila: addrUpazila,
      address: addrLine.trim(),
    });
    setAddrPhone('');
    setAddrLine('');
  };

  const handleReturnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const order = orders.find((o) => o.id === retOrderId);
    if (!order || retReason.trim().length < 4) return;
    submitReturnRequest(order.id, order.orderNumber, retType, retReason);
    setRetReason('');
  };

  const handleMysqlAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    setAuthBusy(true);
    try {
      if (authModalMode === 'login') {
        const resp = await independentFetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: authEmail.trim(), password: authPassword }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; csrfToken?: string; error?: string };
        if (!resp.ok || !data.ok) {
          setAuthError(data.error || 'Invalid email or password.');
          return;
        }
        if (data.csrfToken) setInMemoryCsrfToken(data.csrfToken);
        await reloadMysqlSession();
        await refreshFromFirestore({ forceFresh: true });
        setAuthPassword('');
        setAuthModalMode('closed');
        pushToast('Signed in to your ORLIVA account.', 'success');
      } else if (authModalMode === 'register') {
        if (authPassword.length < 8) {
          setAuthError('Password must be at least 8 characters.');
          return;
        }
        const resp = await independentFetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: authEmail.trim(),
            password: authPassword,
            fullName: authName.trim(),
            phone: authPhone.trim(),
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; csrfToken?: string; error?: string };
        if (!resp.ok || !data.ok) {
          setAuthError(data.error || 'Registration failed.');
          return;
        }
        if (data.csrfToken) setInMemoryCsrfToken(data.csrfToken);
        await reloadMysqlSession();
        await refreshFromFirestore({ forceFresh: true });
        setAuthPassword('');
        setAuthModalMode('closed');
        pushToast('Account created and signed in!', 'success');
      } else if (authModalMode === 'forgot') {
        const resp = await independentFetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: authEmail.trim() }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
        if (!resp.ok || !data.ok) {
          setAuthError(data.error || 'Unable to process password reset request.');
          return;
        }
        setAuthNotice(data.message || 'Password reset request logged. Contact ORLIVA support for recovery link assistance if needed.');
      } else if (authModalMode === 'change_password') {
        if (authNewPassword.length < 8) {
          setAuthError('New password must be at least 8 characters.');
          return;
        }
        if (authNewPassword !== authConfirmPassword) {
          setAuthError('New password and confirmation do not match.');
          return;
        }
        const resp = await independentFetch('/api/auth/change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentPassword: authCurrentPassword,
            newPassword: authNewPassword,
            revokeOtherSessions: true,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!resp.ok || !data.ok) {
          setAuthError(data.error || 'Could not update password.');
          return;
        }
        setAuthCurrentPassword('');
        setAuthNewPassword('');
        setAuthConfirmPassword('');
        setAuthModalMode('closed');
        pushToast('Password updated successfully.', 'success');
      } else if (authModalMode === 'reset') {
        if (authNewPassword.length < 8) {
          setAuthError('New password must be at least 8 characters.');
          return;
        }
        if (authNewPassword !== authConfirmPassword) {
          setAuthError('Passwords do not match.');
          return;
        }
        const resp = await independentFetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: resetToken, newPassword: authNewPassword }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
        if (!resp.ok || !data.ok) {
          setAuthError(data.error || 'Invalid or expired reset token.');
          return;
        }
        setAuthNewPassword('');
        setAuthConfirmPassword('');
        setResetToken('');
        if (typeof window !== 'undefined' && window.history?.replaceState) {
          window.history.replaceState({}, '', '/account');
        }
        setAuthModalMode('login');
        setAuthNotice(data.message || 'Password updated. Sign in with your new password.');
      }
    } catch {
      setAuthError('Network error while contacting authentication server.');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Header & Auth Card */}
      <div className="bg-white rounded-2xl border border-[#232745]/10 p-6 sm:p-8 mb-8 flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-[0_8px_28px_rgba(35,39,69,0.03)]">
        <div>
          <p className="text-xs font-medium tracking-[0.12em] text-[#5A60B8] mb-1.5">
            ORLIVA Client Portal
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#232745]">
            {firebaseUser ? `Welcome, ${firebaseUser.displayName || firebaseUser.email}` : 'My Account & Order History'}
          </h1>
          <p className="text-sm text-[#4B506B]/70 mt-1">
            {firebaseUser
              ? `Signed in as ${firebaseUser.email} — synced with your ORLIVA ${runtimeMode === 'mysql' ? 'account' : 'cloud profile'}.`
              : runtimeMode === 'mysql'
                ? 'Sign in or create an ORLIVA account to view your orders, saved addresses, and favourites.'
                : 'Sign in with Google to sync your orders, addresses, and favourites across devices (currently showing local demo preview).'}
          </p>
        </div>

        <div className="shrink-0 flex flex-wrap items-center gap-2.5">
          {firebaseUser ? (
            <>
              {runtimeMode === 'mysql' && (
                <button
                  type="button"
                  onClick={() => {
                    setAuthError('');
                    setAuthNotice('');
                    setAuthModalMode(authModalMode === 'change_password' ? 'closed' : 'change_password');
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 border border-[#232745]/20 text-[#232745] text-sm font-medium rounded-lg hover:bg-[#F3EFFB]"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>Change Password</span>
                </button>
              )}
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#232745]/25 text-[#232745] text-sm font-medium rounded-lg hover:bg-[#F3EFFB]"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </>
          ) : runtimeMode === 'mysql' ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setAuthError('');
                  setAuthNotice('');
                  setAuthModalMode(authModalMode === 'login' ? 'closed' : 'login');
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930]"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthError('');
                  setAuthNotice('');
                  setAuthModalMode(authModalMode === 'register' ? 'closed' : 'register');
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#232745]/25 text-[#232745] text-sm font-medium rounded-lg hover:bg-[#F3EFFB]"
              >
                <span>Create Account</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={loginWithGoogle}
              className="inline-flex items-center gap-2 px-6 py-3 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930]"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign In / Register with Google</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Independent Auth Card (MySQL Mode) */}
      {runtimeMode === 'mysql' && authModalMode !== 'closed' && (
        <div className="bg-white rounded-2xl border border-[#232745]/15 p-6 mb-8 max-w-xl shadow-[0_8px_28px_rgba(35,39,69,0.05)] space-y-4">
          <div className="flex items-center justify-between border-b border-[#232745]/10 pb-3">
            <h2 className="font-serif text-xl font-semibold text-[#232745]">
              {authModalMode === 'login'
                ? 'Customer Sign In'
                : authModalMode === 'register'
                  ? 'Create Your ORLIVA Account'
                  : authModalMode === 'forgot'
                    ? 'Reset Account Password'
                    : authModalMode === 'reset'
                      ? 'Set New Password'
                      : 'Change Password'}
            </h2>
            <button
              type="button"
              onClick={() => setAuthModalMode('closed')}
              className="text-xs text-[#4B506B]/70 hover:text-[#232745]"
            >
              Close
            </button>
          </div>

          {authError && (
            <p role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {authError}
            </p>
          )}
          {authNotice && (
            <p className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              {authNotice}
            </p>
          )}

          <form onSubmit={handleMysqlAuthSubmit} className="space-y-3.5 text-sm">
            {authModalMode === 'register' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  placeholder="Full Name"
                  className="w-full px-3.5 py-2.5 bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
                />
                <input
                  type="tel"
                  value={authPhone}
                  onChange={(e) => setAuthPhone(e.target.value)}
                  placeholder="Mobile (017XXXXXXXX)"
                  className="w-full px-3.5 py-2.5 bg-[#F9F7FE] border border-[#232745]/20 rounded-lg font-mono"
                />
              </div>
            )}

            {(authModalMode === 'login' || authModalMode === 'register' || authModalMode === 'forgot') && (
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="Email address"
                className="w-full px-3.5 py-2.5 bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
              />
            )}

            {(authModalMode === 'login' || authModalMode === 'register') && (
              <input
                type="password"
                required
                minLength={authModalMode === 'register' ? 8 : 1}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder={authModalMode === 'register' ? 'Password (min 8 characters)' : 'Password'}
                className="w-full px-3.5 py-2.5 bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
              />
            )}

            {authModalMode === 'change_password' && (
              <>
                <input
                  type="password"
                  required
                  value={authCurrentPassword}
                  onChange={(e) => setAuthCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  className="w-full px-3.5 py-2.5 bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={authNewPassword}
                  onChange={(e) => setAuthNewPassword(e.target.value)}
                  placeholder="New password (min 8 characters)"
                  className="w-full px-3.5 py-2.5 bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={authConfirmPassword}
                  onChange={(e) => setAuthConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className="w-full px-3.5 py-2.5 bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
                />
              </>
            )}

            {authModalMode === 'reset' && (
              <>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={authNewPassword}
                  onChange={(e) => setAuthNewPassword(e.target.value)}
                  placeholder="New password (min 8 characters)"
                  className="w-full px-3.5 py-2.5 bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={authConfirmPassword}
                  onChange={(e) => setAuthConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className="w-full px-3.5 py-2.5 bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
                />
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="submit"
                disabled={authBusy}
                className="px-5 py-2.5 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930] disabled:opacity-50"
              >
                {authBusy
                  ? 'Please wait...'
                  : authModalMode === 'login'
                    ? 'Sign In'
                    : authModalMode === 'register'
                      ? 'Create Account'
                      : authModalMode === 'forgot'
                        ? 'Request Reset'
                        : 'Save Password'}
              </button>

              {authModalMode === 'login' && (
                <div className="flex items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => setAuthModalMode('forgot')}
                    className="text-[#5A60B8] hover:underline"
                  >
                    Forgot password?
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthModalMode('register')}
                    className="text-[#232745] font-medium hover:underline"
                  >
                    Create account
                  </button>
                </div>
              )}
              {(authModalMode === 'register' || authModalMode === 'forgot') && (
                <button
                  type="button"
                  onClick={() => setAuthModalMode('login')}
                  className="text-xs text-[#5A60B8] hover:underline"
                >
                  Back to Sign In
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-4 mb-6 border-b border-[#232745]/12">
        {(
          [
            ['orders', 'Order History', Package],
            ['track', 'Track Order', Search],
            ['addresses', 'Saved Addresses', MapPin],
            ['wishlist', `Favourites (${wishlistProducts.length})`, Heart],
            ['returns', 'Returns & Exchanges', RotateCcw],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              activeTab === key
                ? 'bg-[#232745] text-white'
                : 'text-[#4B506B]/75 hover:bg-[#F3EFFB]'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Tab 1: Orders */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          {orders.length > 0 && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-[#4B506B]/65">
                Showing {orders.length} order{orders.length === 1 ? '' : 's'} with live payment verification status.
              </p>
              <button
                type="button"
                onClick={handleRefreshPaymentStatus}
                disabled={refreshingStatus}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#232745]/20 bg-white text-[#232745] text-xs font-medium rounded-lg hover:bg-[#F3EFFB] disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingStatus ? 'animate-spin' : ''}`} />
                <span>Refresh Status</span>
              </button>
            </div>
          )}

          {orders.length === 0 ? (
            <div className="bg-white rounded-xl border border-[#232745]/10 p-10 text-center space-y-3">
              <p className="font-serif text-2xl font-semibold text-[#232745]">No Orders Placed Yet</p>
              <p className="text-sm text-[#4B506B]/65">
                Explore authentic ORLIVA skincare, cosmetics, and luxury perfumes to place your first order.
              </p>
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930]"
              >
                Browse Collection
              </button>
            </div>
          ) : (
            orders.map((order) => {
              const submission = getOrderSubmission(order);
              const trackingStage = resolveCustomerTrackingStatus(order, submission);
              const advanceInfo = getOrderAdvanceDisplay(order, submission);
              const badgeToneClass =
                trackingStage.tone === 'emerald'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : trackingStage.tone === 'red'
                    ? 'bg-red-50 text-red-800 border-red-200'
                    : trackingStage.tone === 'blue'
                      ? 'bg-sky-50 text-sky-900 border-sky-200'
                      : trackingStage.tone === 'amber'
                        ? 'bg-amber-50 text-amber-900 border-amber-300'
                        : 'bg-neutral-100 text-neutral-700 border-neutral-200';

              return (
                <div
                  key={order.id}
                  data-testid={`account-order-${order.orderNumber}`}
                  className="bg-white rounded-xl border border-[#232745]/10 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#4B506B]/65">
                      <span className="font-mono font-semibold text-[#232745]">{order.orderNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{order.createdAt.slice(0, 10)}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        data-testid={`order-tracking-badge-${order.orderNumber}`}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold ${badgeToneClass}`}
                      >
                        {trackingStage.tone === 'emerald' ? (
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                        ) : trackingStage.tone === 'red' ? (
                          <XCircle className="w-3 h-3 shrink-0" />
                        ) : (
                          <Clock className="w-3 h-3 shrink-0" />
                        )}
                        <span>{trackingStage.label}</span>
                      </span>
                      {order.courierTrackingId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">
                            {order.courierName?.toUpperCase()}: {order.courierTrackingId}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-[#4B506B]/85">
                      {order.items
                        .map((i) => `${getLocalizedOrderItemName(i, language, products)} (×${i.quantity})`)
                        .join(', ')}
                    </p>
                    <p className="text-xs text-[#4B506B]/60">
                      Delivering to: {order.customerName}, {order.address}, {order.upazila}, {order.district}
                    </p>
                    {advanceInfo.isAdvance && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs">
                        <div className="px-3 py-2 rounded-lg bg-[#F9F7FE] border border-[#232745]/10">
                          <span className="text-[10px] uppercase tracking-wider text-[#4B506B]/65 block">
                            Advance Delivery Payment
                          </span>
                          <span
                            className={`font-semibold ${
                              advanceInfo.advanceStatus === 'paid'
                                ? 'text-emerald-700'
                                : advanceInfo.advanceStatus === 'rejected'
                                  ? 'text-red-700'
                                  : 'text-amber-800'
                            }`}
                          >
                            {advanceInfo.advanceStatus === 'paid'
                              ? `PAID (${formatBDT(advanceInfo.advancePaid, language)})`
                              : advanceInfo.advanceStatus === 'rejected'
                                ? `REJECTED (${formatBDT(advanceInfo.requiredAdvance, language)})`
                                : `PENDING VERIFICATION (${formatBDT(advanceInfo.requiredAdvance, language)})`}
                          </span>
                        </div>
                        <div className="px-3 py-2 rounded-lg bg-[#F9F7FE] border border-[#232745]/10">
                          <span className="text-[10px] uppercase tracking-wider text-[#4B506B]/65 block">
                            Remaining COD Amount
                          </span>
                          <span className="font-mono font-bold text-[#232745]">
                            {formatBDT(advanceInfo.remainingCod, language)}
                          </span>
                        </div>
                        <div className="px-3 py-2 rounded-lg bg-[#F9F7FE] border border-[#232745]/10">
                          <span className="text-[10px] uppercase tracking-wider text-[#4B506B]/65 block">
                            Order Status
                          </span>
                          <span className="font-semibold text-[#232745]">
                            {formatOrderStatusLabel(order.status)}
                          </span>
                        </div>
                      </div>
                    )}
                    {submission && (
                      <p className="text-xs text-[#4B506B]/70">
                        Submitted TrxID:{' '}
                        <span className="font-mono font-semibold text-[#232745]">{submission.transactionId}</span>
                        {submission.verifiedAt && (
                          <span className="text-emerald-700">
                            {' '}
                            · Verified {submission.verifiedAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        )}
                        {submission.rejectionReason && (
                          <span className="text-red-700"> · Reason: {submission.rejectionReason}</span>
                        )}
                      </p>
                    )}
                    <p className="text-[11px] text-[#4B506B]/60">{trackingStage.description}</p>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="text-right tabular-nums">
                      <div className="text-base font-semibold text-[#232745]">
                        {formatBDT(order.totalAmount, language)}
                      </div>
                      <div className="text-xs text-[#4B506B]/70">
                        {PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod} ·{' '}
                        <span
                          className={
                            order.paymentStatus === 'paid'
                              ? 'text-emerald-700 font-semibold'
                              : order.paymentStatus === 'partially_paid'
                                ? 'text-sky-800 font-semibold'
                                : order.paymentStatus === 'failed' ||
                                    order.paymentStatus === 'expired' ||
                                    order.paymentStatus === 'rejected'
                                  ? 'text-red-700 font-semibold'
                                  : 'text-amber-800 font-semibold'
                          }
                        >
                          {formatPaymentStatusLabel(order.paymentStatus, order.paymentMethod)}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#4B506B]/55">
                        Order: {formatOrderStatusLabel(order.status)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInvoiceOrder(order)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 border border-[#232745]/25 text-[#232745] text-xs font-medium rounded-lg hover:bg-[#F3EFFB]"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Invoice</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 2: Live Order Tracker */}
      {activeTab === 'track' && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-[#232745]/10 p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex-1">
              <label htmlFor="track-order-input" className="block text-xs font-medium text-[#4B506B]/75 mb-2">
                Search by Order ID (e.g. ORL-20261211-1003) or Mobile Number
              </label>
              <input
                id="track-order-input"
                type="text"
                value={trackQuery}
                onChange={(e) => setTrackQuery(e.target.value)}
                placeholder="Enter Order ID or 017XXXXXXXX"
                className="w-full max-w-md px-4 py-2.5 text-sm font-mono bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
              />
            </div>
            <button
              type="button"
              onClick={handleRefreshPaymentStatus}
              disabled={refreshingStatus}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 border border-[#232745]/20 bg-[#F9F7FE] text-[#232745] text-xs font-medium rounded-lg hover:bg-[#F3EFFB] disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingStatus ? 'animate-spin' : ''}`} />
              <span>Sync Verification Status</span>
            </button>
          </div>

          {trackedOrders.map((order) => {
            const submission = getOrderSubmission(order);
            const trackingStage = resolveCustomerTrackingStatus(order, submission);
            const steps = getCustomerTrackingSteps(order, submission);
            const advanceInfo = getOrderAdvanceDisplay(order, submission);

            return (
              <div key={order.id} className="bg-white rounded-xl border border-[#232745]/10 p-6 space-y-5">
                <div className="flex flex-wrap justify-between gap-2 pb-4 border-b border-[#232745]/10">
                  <div>
                    <h2 className="font-mono text-base font-semibold text-[#232745]">{order.orderNumber}</h2>
                    <p className="text-xs text-[#4B506B]/65">
                      {order.customerName} · {order.phone} · {PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-[#232745]">{trackingStage.label}</p>
                    <p className="text-xs text-[#4B506B]/65">
                      {formatPaymentStatusLabel(order.paymentStatus, order.paymentMethod)}
                    </p>
                    {order.courierTrackingId && (
                      <p className="text-xs font-mono text-[#5A60B8] mt-0.5">
                        {order.courierName?.toUpperCase()} · {order.courierTrackingId} ({order.courierStatus})
                      </p>
                    )}
                  </div>
                </div>

                {advanceInfo.isAdvance && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-[#F9F7FE] border border-[#232745]/10">
                      <p className="text-[10px] uppercase tracking-wider text-[#4B506B]/65">
                        Advance Delivery Payment
                      </p>
                      <p
                        className={`font-semibold mt-0.5 ${
                          advanceInfo.advanceStatus === 'paid'
                            ? 'text-emerald-700'
                            : advanceInfo.advanceStatus === 'rejected'
                              ? 'text-red-700'
                              : 'text-amber-800'
                        }`}
                      >
                        {advanceInfo.advanceStatus === 'paid'
                          ? `PAID (${formatBDT(advanceInfo.advancePaid, language)})`
                          : advanceInfo.advanceStatus === 'rejected'
                            ? `REJECTED (${formatBDT(advanceInfo.requiredAdvance, language)})`
                            : `PENDING VERIFICATION (${formatBDT(advanceInfo.requiredAdvance, language)})`}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-[#F9F7FE] border border-[#232745]/10">
                      <p className="text-[10px] uppercase tracking-wider text-[#4B506B]/65">
                        Remaining COD Amount
                      </p>
                      <p className="font-mono font-bold text-[#232745] mt-0.5">
                        {formatBDT(advanceInfo.remainingCod, language)}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-[#F9F7FE] border border-[#232745]/10">
                      <p className="text-[10px] uppercase tracking-wider text-[#4B506B]/65">Order Status</p>
                      <p className="font-semibold text-[#232745] mt-0.5">
                        {formatOrderStatusLabel(order.status)}
                      </p>
                    </div>
                  </div>
                )}

                {/* Multi-step Payment & Fulfillment Progress Timeline */}
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {steps.map((step, index) => {
                      const stepClasses =
                        step.state === 'done'
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                          : step.state === 'rejected'
                            ? 'bg-red-50 border-red-300 text-red-900'
                            : step.state === 'current'
                              ? 'bg-amber-50 border-amber-400 text-amber-950 ring-1 ring-amber-300'
                              : 'bg-[#F9F7FE] border-[#232745]/10 text-[#4B506B]/50';

                      return (
                        <div key={`${order.id}-step-${index}`} className={`rounded-lg border p-2.5 text-xs ${stepClasses}`}>
                          <div className="flex items-center gap-1.5 font-semibold">
                            {step.state === 'done' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            ) : step.state === 'rejected' ? (
                              <XCircle className="w-3.5 h-3.5 text-red-700 shrink-0" />
                            ) : (
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span className="truncate">{step.label}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="text-xs text-[#4B506B]/75 bg-[#F9F7FE] border border-[#232745]/10 rounded-lg px-3.5 py-2.5">
                    {trackingStage.description}
                    {submission && (
                      <span className="block font-mono text-[11px] text-[#232745] mt-1">
                        TrxID: {submission.transactionId} · Sender: {submission.senderNumber} · Amount:{' '}
                        {formatBDT(submission.submittedAmount, language)}
                      </span>
                    )}
                  </p>
                </div>

                <ol className="space-y-2.5 text-sm">
                  {order.activityLog.map((act, idx) => (
                    <li key={idx} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                      <span className="text-[#232745] font-medium">{act.action}</span>
                      <span className="text-[#4B506B]/55 font-mono">
                        {act.timestamp.slice(0, 16).replace('T', ' ')} · {act.actor}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            );
          })}
        </div>
      )}

      {/* Tab 3: Saved Addresses */}
      {activeTab === 'addresses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 space-y-4">
            {savedAddresses.map((addr) => (
              <div
                key={addr.id}
                className="bg-white rounded-xl border border-[#232745]/10 p-5 flex items-start justify-between gap-4"
              >
                <div>
                  <p className="font-serif text-lg font-semibold text-[#232745]">{addr.label}</p>
                  <p className="text-sm text-[#4B506B]/85">
                    {addr.fullName} · <span className="font-mono text-xs">{addr.phone}</span>
                  </p>
                  <p className="text-xs text-[#4B506B]/65 mt-1">
                    {addr.address}, {addr.upazila}, {addr.district}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeSavedAddress(addr.id)}
                  aria-label={`Delete address ${addr.label}`}
                  className="p-2 text-[#4B506B]/45 hover:text-red-700"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddAddress}
            className="lg:col-span-5 bg-white rounded-xl border border-[#232745]/10 p-6 space-y-4 h-fit"
          >
            <h2 className="font-serif text-2xl font-semibold text-[#232745]">Add New Address</h2>
            <input
              type="text"
              required
              value={addrLabel}
              onChange={(e) => setAddrLabel(e.target.value)}
              placeholder="Label (e.g., Office — Banani)"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
            />
            <input
              type="text"
              required
              value={addrName}
              onChange={(e) => setAddrName(e.target.value)}
              placeholder="Recipient Name"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
            />
            <input
              type="tel"
              required
              value={addrPhone}
              onChange={(e) => setAddrPhone(e.target.value)}
              placeholder="Mobile Number (017XXXXXXXX)"
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={addrDistrict}
                onChange={(e) => {
                  setAddrDistrict(e.target.value);
                  setAddrUpazila(BANGLADESH_LOCATIONS[e.target.value]?.[0] || 'Sadar');
                }}
                className="px-3 py-2.5 text-sm bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
              >
                {DISTRICT_LIST.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <select
                value={addrUpazila}
                onChange={(e) => setAddrUpazila(e.target.value)}
                className="px-3 py-2.5 text-sm bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
              >
                {(BANGLADESH_LOCATIONS[addrDistrict] || ['Sadar']).map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              required
              rows={2}
              value={addrLine}
              onChange={(e) => setAddrLine(e.target.value)}
              placeholder="Full Street / House Address"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
            />
            <button
              type="submit"
              className="w-full py-2.5 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930]"
            >
              Save Address
            </button>
          </form>
        </div>
      )}

      {/* Tab 4: Wishlist */}
      {activeTab === 'wishlist' && (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-3 lg:gap-7">
          {wishlistProducts.length === 0 ? (
            <p className="col-span-full text-sm text-[#4B506B]/65">No favourite products saved yet.</p>
          ) : (
            wishlistProducts.map((p) => <ProductCard key={p.id} product={p} />)
          )}
        </div>
      )}

      {/* Tab 5: Returns & Exchanges */}
      {activeTab === 'returns' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <form
            onSubmit={handleReturnSubmit}
            className="lg:col-span-5 bg-white rounded-xl border border-[#232745]/10 p-6 space-y-4 h-fit"
          >
            <h2 className="font-serif text-2xl font-semibold text-[#232745]">Request Return or Exchange</h2>
            <div>
              <label htmlFor="ret-order" className="block text-xs font-medium text-[#4B506B]/75 mb-1">
                Select Order
              </label>
              <select
                id="ret-order"
                value={retOrderId}
                onChange={(e) => setRetOrderId(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
              >
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} ({formatBDT(o.totalAmount, language)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ret-type" className="block text-xs font-medium text-[#4B506B]/75 mb-1">
                Request Type
              </label>
              <select
                id="ret-type"
                value={retType}
                onChange={(e) => setRetType(e.target.value as 'return' | 'exchange')}
                className="w-full px-3 py-2.5 text-sm bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
              >
                <option value="return">Return &amp; Refund</option>
                <option value="exchange">Product Exchange</option>
              </select>
            </div>
            <div>
              <label htmlFor="ret-reason" className="block text-xs font-medium text-[#4B506B]/75 mb-1">
                Reason
              </label>
              <textarea
                id="ret-reason"
                required
                minLength={4}
                rows={3}
                value={retReason}
                onChange={(e) => setRetReason(e.target.value)}
                placeholder="Describe seal condition or issue..."
                className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7FE] border border-[#232745]/20 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930]"
            >
              Submit Request
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            <h2 className="font-serif text-2xl font-semibold text-[#232745]">Your Return History</h2>
            {returnRequests.length === 0 ? (
              <p className="text-sm text-[#4B506B]/65">No return or exchange requests submitted yet.</p>
            ) : (
              returnRequests.map((req) => (
                <div key={req.id} className="bg-white rounded-xl border border-[#232745]/10 p-5">
                  <div className="flex justify-between items-center mb-1">
                    <span className="font-mono text-sm font-semibold text-[#232745]">{req.orderNumber}</span>
                    <span className="text-xs font-medium capitalize text-[#5A60B8]">{req.status}</span>
                  </div>
                  <p className="text-xs text-[#4B506B]/60 capitalize mb-2">Type: {req.type}</p>
                  <p className="text-sm text-[#4B506B]/85">{req.reason}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Printable Invoice Modal */}
      {invoiceOrder && (
        <div
          onClick={() => setInvoiceOrder(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#232745]/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Invoice ${invoiceOrder.orderNumber}`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-2xl w-full p-8 shadow-2xl border border-[#6268BF]/35 space-y-5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between pb-4 border-b border-[#232745]/15">
              <div>
                <OrlivaLogo variant="dark" size="sm" />
                <p className="text-xs text-[#4B506B]/60 mt-1">Gulshan Avenue, Dhaka 1212, Bangladesh</p>
              </div>
              <div className="text-right">
                <h2 className="font-serif text-2xl font-semibold text-[#232745]">TAX INVOICE</h2>
                <p className="font-mono text-xs">{invoiceOrder.orderNumber}</p>
                <p className="text-xs text-[#4B506B]/60">{invoiceOrder.createdAt.slice(0, 10)}</p>
              </div>
            </div>

            <div className="text-sm">
              <p className="font-semibold text-[#232745]">{invoiceOrder.customerName}</p>
              <p className="font-mono text-xs">{invoiceOrder.phone}</p>
              <p className="text-[#4B506B]/80">
                {invoiceOrder.address}, {invoiceOrder.upazila}, {invoiceOrder.district}
              </p>
            </div>

            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[#232745]/15 text-left text-xs text-[#4B506B]/60">
                  <th className="py-2">Item</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Rate</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {invoiceOrder.items.map((item) => (
                  <tr key={item.productId} className="border-b border-[#232745]/8">
                    <td className="py-2.5">{getLocalizedOrderItemName(item, language, products)}</td>
                    <td className="py-2.5 text-right">{item.quantity}</td>
                    <td className="py-2.5 text-right">{formatBDT(item.unitPrice, language)}</td>
                    <td className="py-2.5 text-right font-medium">{formatBDT(item.lineTotal, language)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="text-sm space-y-1.5 text-right tabular-nums">
              <p>Subtotal: {formatBDT(invoiceOrder.subtotal)}</p>
              {invoiceOrder.discount > 0 && <p>Discount: -{formatBDT(invoiceOrder.discount)}</p>}
              <p>Delivery: {formatBDT(invoiceOrder.deliveryCharge)}</p>
              <p className="text-lg font-semibold text-[#232745]">
                Total Order Amount: {formatBDT(invoiceOrder.totalAmount)}
              </p>
              {(invoiceOrder.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
                invoiceOrder.advancePaymentRequired ||
                invoiceOrder.paymentStatus === 'partially_paid') && (
                <>
                  {invoiceOrder.advancePaymentStatus === 'paid' && (
                    <p className="text-emerald-700 font-medium">
                      Advance Delivery Paid: -{formatBDT(invoiceOrder.advancePaidAmount ?? invoiceOrder.requiredAdvanceAmount ?? invoiceOrder.deliveryCharge)}
                    </p>
                  )}
                  <p className="text-base font-bold text-sky-900">
                    Remaining COD Payable on Delivery: {formatBDT(getOrderRemainingCodAmount(invoiceOrder))}
                  </p>
                </>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-3 pt-4 no-print">
              <button
                type="button"
                onClick={() => setInvoiceOrder(null)}
                className="px-4 py-2 border border-[#232745]/25 text-sm rounded-lg hover:bg-[#F3EFFB] transition-colors"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadOrderInvoicePdf(invoiceOrder);
                  pushToast(`Downloaded invoice PDF for ${invoiceOrder.orderNumber}.`, 'success');
                }}
                className="inline-flex items-center gap-2 px-4 py-2 border border-[#6268BF] bg-[#F9F7FE] text-[#232745] text-sm font-medium rounded-lg hover:bg-[#F3EFFB] transition-colors"
              >
                <Download className="w-4 h-4 text-[#5A60B8]" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const outcome = await printOrderInvoice(invoiceOrder);
                  if (outcome === 'downloaded_fallback') {
                    pushToast(
                      'Print dialog is blocked in this preview — downloaded PDF invoice instead.',
                      'info'
                    );
                  }
                }}
                className="inline-flex items-center gap-2 px-5 py-2 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930] transition-colors"
              >
                <Printer className="w-4 h-4 text-[#D9D6F7]" />
                <span>Print Invoice</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
