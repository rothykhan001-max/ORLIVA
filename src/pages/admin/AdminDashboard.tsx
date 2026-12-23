import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Boxes,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CloudCheck,
  CreditCard,
  Database,
  ExternalLink,
  FolderTree,
  Globe,
  Layers,
  LayoutDashboard,
  LogIn,
  LogOut,
  Megaphone,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  Settings,
  Shield,
  ShoppingBag,
  Truck,
  UploadCloud,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { independentFetch } from '../../lib/independentApi';
import {
  FIREBASE_CONSOLE_DATABASE_UPGRADE_URL,
  FIRESTORE_PRICING_URL,
} from '../../lib/firebase';
import type { AdminRole } from '../../types/orliva';
import { formatBDT, hasPermission } from '../../utils/commerce';
import { playNewOrderChime } from '../../utils/soundAlert';
import { OrlivaLogo } from '../../components/OrlivaLogo';
import { ADMIN_15_MODULES, type AdminModuleId } from './adminMenuConfig';
import { AdminOverview } from './AdminOverview';
import { AdminProducts } from './AdminProducts';
import { AdminCategories } from './AdminCategories';
import { AdminOrders } from './AdminOrders';
import { AdminInventory } from './AdminInventory';
import { AdminPaymentsHub } from './AdminPaymentsHub';
import { AdminCouriers } from './AdminCouriers';
import { AdminCustomers } from './AdminCustomers';
import { AdminMarketing } from './AdminMarketing';
import { AdminOrderNotifications } from './AdminOrderNotifications';
import { AdminReports } from './AdminReports';
import { AdminFinance } from './AdminFinance';
import { AdminWebsiteSettings } from './AdminWebsiteSettings';
import { AdminLandingPageManager } from './AdminLandingPageManager';
import { AdminSettings } from './AdminSettings';
import { AdminVerification } from './AdminVerification';

const MODULE_ICONS: Record<AdminModuleId, React.FC<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  products: Package,
  categories: FolderTree,
  orders: ShoppingBag,
  inventory: Boxes,
  payments: CreditCard,
  couriers: Truck,
  customers: Users,
  marketing: Megaphone,
  notifications: Bell,
  reports: BarChart3,
  expenses: Receipt,
  website: Globe,
  landing_page: Layers,
  settings: Settings,
  verification: QrCode,
};

export const AdminDashboard: React.FC = () => {
  const {
    navigate,
    route,
    runtimeMode,
    firebaseUser,
    isDemoMode,
    syncedCollections,
    lastSyncedAt,
    firestoreQuotaPaused,
    retryFirestoreCloudWrites,
    refreshFromFirestore,
    seedFirestoreCatalog,
    seedingCloud,
    resetDemoData,
    activeAdminRole,
    setDemoAdminRole,
    loginWithGoogle,
    logout,
    products,
    paymentSubmissions,
    orders,
    storeSettings,
    notificationFeed,
    unreadNotificationCount,
    markNotificationsRead,
    stockBreakdownMap,
    adminSessionId,
    twoFactorGateRequired,
    completeTwoFactorVerification,
    getAdminAuthHeaders,
    pushToast,
  } = useStore();

  const [gate2faCode, setGate2faCode] = useState('');
  const [gate2faError, setGate2faError] = useState('');
  const [gate2faSubmitting, setGate2faSubmitting] = useState(false);

  const [latestNewOrder, setLatestNewOrder] = useState<{
    id: string;
    orderNumber: string;
    customerName: string;
    totalAmount: number;
  } | null>(null);
  const knownOrderIdsRef = React.useRef<Set<string>>(new Set());
  const isInitialOrderLoadRef = React.useRef(true);

  useEffect(() => {
    if (!orders || orders.length === 0) return;
    if (isInitialOrderLoadRef.current) {
      orders.forEach((o) => knownOrderIdsRef.current.add(o.id));
      isInitialOrderLoadRef.current = false;
      return;
    }

    const brandNew = orders.filter((o) => !knownOrderIdsRef.current.has(o.id));
    if (brandNew.length > 0) {
      const newest = brandNew[0];
      orders.forEach((o) => knownOrderIdsRef.current.add(o.id));
      setLatestNewOrder({
        id: newest.id,
        orderNumber: newest.orderNumber,
        customerName: newest.customerName,
        totalAmount: newest.totalAmount,
      });

      const soundOn = storeSettings.adminSoundEnabled ?? true;
      const vol = storeSettings.adminSoundVolume ?? 0.7;
      if (soundOn) {
        playNewOrderChime(vol, true);
      }
    }
  }, [orders, storeSettings]);

  const pendingManualPaymentsCount = useMemo(
    () => paymentSubmissions.filter((s) => s.paymentStatus === 'pending_verification').length,
    [paymentSubmissions]
  );

  const pendingOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'new' || o.status === 'awaiting_payment_verification').length,
    [orders]
  );

  const lowStockCount = useMemo(
    () =>
      products.filter((p) => {
        const av = stockBreakdownMap.get(p.id)?.availableStock ?? p.currentStock;
        return av <= p.minStockAlert;
      }).length,
    [products, stockBreakdownMap]
  );

  const [activeModule, setActiveModule] = useState<AdminModuleId>(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.pathname;
      if (p.includes('/admin/homepage-advertising')) return 'marketing';
      if (p.includes('/admin/website-settings')) return 'website';
      if (p.includes('/admin/landing-page')) return 'landing_page';
      if (p.includes('/admin/verification')) return 'verification';
    }
    return 'dashboard';
  });

  const [activeSubmenu, setActiveSubmenu] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.pathname;
      if (p.includes('/admin/homepage-advertising')) return 'homepage_campaign';
      if (p.includes('/admin/website-settings')) return 'homepage';
      if (p.includes('/admin/landing-page')) return 'overview';
    }
    return 'overview';
  });

  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({
    dashboard: true,
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [notificationPopoverOpen, setNotificationPopoverOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [refreshingDb, setRefreshingDb] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  useEffect(() => {
    if (route.includes('homepage-advertising')) {
      setActiveModule('marketing');
      setActiveSubmenu('homepage_campaign');
      setExpandedModules((prev) => ({ ...prev, marketing: true }));
    } else if (route.includes('/admin/landing-page')) {
      setActiveModule('landing_page');
      setExpandedModules((prev) => ({ ...prev, landing_page: true }));
    }
  }, [route]);

  const visibleModules = useMemo(
    () =>
      activeAdminRole
        ? ADMIN_15_MODULES.filter((mod) => hasPermission(activeAdminRole, mod.permission))
        : [],
    [activeAdminRole]
  );

  const safeModule: AdminModuleId =
    activeModule === 'verification'
      ? 'verification'
      : visibleModules.some((m) => m.id === activeModule)
        ? activeModule
        : visibleModules[0]?.id || 'dashboard';

  const currentModuleMeta =
    ADMIN_15_MODULES.find((m) => m.id === safeModule) || ADMIN_15_MODULES[0];

  const currentSubmenuMeta =
    currentModuleMeta.submenus.find((s) => s.id === activeSubmenu) ||
    currentModuleMeta.submenus[0];

  const selectModuleAndSubmenu = (moduleId: AdminModuleId, submenuId?: string) => {
    if (moduleId === 'verification') {
      setActiveModule('verification');
      setActiveSubmenu('codes');
      setSidebarOpen(false);
      return;
    }
    const targetMod = ADMIN_15_MODULES.find((m) => m.id === moduleId);
    const nextSub = submenuId || targetMod?.submenus[0]?.id || 'overview';
    setActiveModule(moduleId);
    setActiveSubmenu(nextSub);
    setExpandedModules((prev) => ({ ...prev, [moduleId]: true }));
    setSidebarOpen(false);
    setNotificationPopoverOpen(false);
    setProfileMenuOpen(false);
  };

  // Strict RBAC gate: block signed-in non-staff accounts and signed-out production visitors
  if (!activeAdminRole) {
    return (
      <div className="min-h-screen bg-[#FAF7F0] text-[#252525] flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-[#123B25]/15 max-w-md w-full p-8 text-center space-y-5 shadow-[0_14px_40px_rgba(18,59,37,0.08)]">
          <div className="flex justify-center">
            <OrlivaLogo variant="dark" size="md" />
          </div>
          <div className="w-12 h-12 rounded-full bg-[#123B25]/8 text-[#123B25] flex items-center justify-center mx-auto">
            <Shield className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="font-serif text-2xl font-semibold text-[#123B25]">
              {firebaseUser ? 'Admin Access Restricted' : 'ORLIVA Staff Sign-In Required'}
            </h1>
            <p className="text-sm text-[#252525]/70 leading-relaxed">
              {firebaseUser
                ? `The account ${firebaseUser.email} does not have an active ORLIVA staff role. Contact the Super Admin to assign permissions.`
                : runtimeMode === 'mysql'
                  ? 'Sign in with your authorized ORLIVA staff account on the dedicated Admin Login page to access inventory, orders, accounting, and courier operations.'
                  : 'Sign in with an authorized ORLIVA staff Google account to access inventory, orders, accounting, and courier operations.'}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            {firebaseUser ? (
              <button
                type="button"
                onClick={logout}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-sm font-medium rounded-lg hover:bg-[#0B2618]"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            ) : runtimeMode === 'mysql' ? (
              <button
                type="button"
                onClick={() => navigate('/orliva-jisan')}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-sm font-medium rounded-lg hover:bg-[#0B2618]"
              >
                <LogIn className="w-4 h-4 text-[#DFC784]" />
                <span>Admin Sign-In</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={loginWithGoogle}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-sm font-medium rounded-lg hover:bg-[#0B2618]"
              >
                <LogIn className="w-4 h-4 text-[#DFC784]" />
                <span>Sign In with Google</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/')}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 border border-[#123B25]/25 text-[#123B25] text-sm font-medium rounded-lg hover:bg-[#F0EBDD]"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Return to Storefront</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Enforce Two-Factor Authentication verification before exposing Admin Dashboard data
  if (firebaseUser && activeAdminRole && twoFactorGateRequired) {
    const handleVerifyGate2fa = async (e: React.FormEvent) => {
      e.preventDefault();
      setGate2faError('');
      const cleanCode = gate2faCode.trim();
      if (!cleanCode) {
        setGate2faError('Enter your 6-digit Authenticator code or recovery code.');
        return;
      }
      setGate2faSubmitting(true);
      try {
        const headers = await getAdminAuthHeaders();
        const resp = await independentFetch('/api/admin/security/2fa/verify', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            code: cleanCode,
            sessionId: adminSessionId || undefined,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          usedRecoveryCode?: boolean;
          recoveryCodesRemaining?: number;
          error?: string;
        };
        if (!resp.ok || !data.ok) {
          setGate2faError(data.error || 'Invalid verification code. Please try again.');
          return;
        }
        setGate2faCode('');
        completeTwoFactorVerification(adminSessionId || undefined);
        pushToast(
          data.usedRecoveryCode
            ? `2FA verified with recovery code (${data.recoveryCodesRemaining ?? 0} remaining).`
            : 'Two-factor authentication verified.',
          'success'
        );
      } catch {
        setGate2faError('Could not connect to verification server.');
      } finally {
        setGate2faSubmitting(false);
      }
    };

    return (
      <div className="min-h-screen bg-[#FBF9FE] text-[#232745] flex items-center justify-center p-6">
        <div className="bg-white rounded-3xl border border-[#E7E1F6] max-w-md w-full p-8 space-y-6 shadow-[0_20px_50px_rgba(35,39,69,0.09)]">
          <div className="flex flex-col items-center text-center space-y-2">
            <OrlivaLogo variant="dark" size="md" />
            <div className="w-12 h-12 rounded-2xl bg-[#F3EFFB] text-[#232745] flex items-center justify-center mt-2">
              <Shield className="w-6 h-6 text-[#6268BF]" />
            </div>
            <h1 className="font-serif text-2xl font-semibold text-[#232745]">
              Two-Factor Verification Required
            </h1>
            <p className="text-xs text-[#595F7A] leading-relaxed">
              This admin session for <span className="font-semibold text-[#232745]">{firebaseUser.email}</span> requires a 6-digit Authenticator code or single-use recovery code before opening the dashboard.
            </p>
          </div>

          {gate2faError && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 font-medium">
              {gate2faError}
            </div>
          )}

          <form onSubmit={handleVerifyGate2fa} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="dashboard-2fa-code" className="block text-xs font-semibold text-[#232745]">
                6-Digit Authenticator or Recovery Code
              </label>
              <input
                id="dashboard-2fa-code"
                type="text"
                autoComplete="one-time-code"
                autoFocus
                required
                value={gate2faCode}
                onChange={(e) => setGate2faCode(e.target.value)}
                placeholder="123456 or ABCD-EFGH"
                className="w-full px-4 py-3 text-center font-mono text-base tracking-[0.2em] bg-[#FBF9FE] border border-[#E7E1F6] rounded-xl focus:outline-none focus:border-[#6268BF] text-[#232745]"
              />
            </div>
            <button
              type="submit"
              disabled={gate2faSubmitting}
              className="w-full py-3 bg-[#232745] text-white text-sm font-medium rounded-xl hover:bg-[#181B33] disabled:opacity-50"
            >
              {gate2faSubmitting ? 'Verifying...' : 'Verify & Unlock Dashboard'}
            </button>
          </form>

          <div className="pt-3 border-t border-[#E7E1F6] flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 text-red-700 hover:underline font-medium"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="inline-flex items-center gap-1.5 text-[#595F7A] hover:text-[#232745]"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Storefront</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleRefreshDb = async () => {
    setRefreshingDb(true);
    try {
      await refreshFromFirestore({ forceFresh: true });
    } finally {
      setRefreshingDb(false);
    }
  };

  const getModuleBadge = (badgeType?: 'orders' | 'payments' | 'low_stock' | 'notifications'): number => {
    if (badgeType === 'orders') return pendingOrdersCount;
    if (badgeType === 'payments') return pendingManualPaymentsCount;
    if (badgeType === 'low_stock') return lowStockCount;
    if (badgeType === 'notifications') return unreadNotificationCount;
    return 0;
  };

  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#252525] flex">
      {/* Mobile Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Commercial SaaS Collapsible Sidebar (15-Module Hierarchy) */}
      <aside
        aria-label="Admin Navigation"
        className={`fixed inset-y-0 left-0 z-40 bg-[#123B25] text-[#FAF7F0] flex flex-col transition-all duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 no-print border-r border-[#0B2618] ${
          sidebarCollapsed ? 'lg:w-[76px] w-72' : 'w-72'
        } ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        {/* Brand + Collapse Header */}
        <div className="h-16 px-4 border-b border-white/10 flex items-center justify-between shrink-0">
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => selectModuleAndSubmenu('dashboard', 'overview')}
              className="flex items-center gap-2 text-left"
            >
              <OrlivaLogo variant="light" size="sm" />
            </button>
          )}
          {sidebarCollapsed && (
            <button
              type="button"
              onClick={() => selectModuleAndSubmenu('dashboard', 'overview')}
              className="mx-auto font-serif text-lg font-bold text-[#DFC784]"
              title="ORLIVA Admin"
            >
              O
            </button>
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden lg:inline-flex p-1.5 rounded-lg text-white/70 hover:text-[#DFC784] hover:bg-white/10"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close admin sidebar"
              className="lg:hidden p-1.5 text-white/75 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 15 Modules Accordion Navigation */}
        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-1">
          {visibleModules.map((mod) => {
            const Icon = MODULE_ICONS[mod.id] || LayoutDashboard;
            const isModuleActive = safeModule === mod.id;
            const isExpanded = Boolean(expandedModules[mod.id]);
            const badgeCount = getModuleBadge(mod.badgeType);
            const isSeparateLanding = mod.id === 'landing_page';

            return (
              <div key={mod.id} className="space-y-0.5">
                {isSeparateLanding && !sidebarCollapsed && (
                  <div className="px-2.5 pt-2 pb-1">
                    <span className="text-[10px] uppercase tracking-widest font-semibold text-[#DFC784]/80">
                      Standalone Builder
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  title={sidebarCollapsed ? mod.label : undefined}
                  onClick={() => {
                    if (sidebarCollapsed) {
                      selectModuleAndSubmenu(mod.id, mod.submenus[0].id);
                      return;
                    }
                    if (!isModuleActive) {
                      selectModuleAndSubmenu(mod.id, mod.submenus[0].id);
                    } else {
                      setExpandedModules((prev) => ({ ...prev, [mod.id]: !prev[mod.id] }));
                    }
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-colors ${
                    isModuleActive
                      ? 'bg-[#0B2618] text-[#DFC784] shadow-xs ring-1 ring-[#DFC784]/35'
                      : 'text-[#FAF7F0]/85 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isModuleActive ? 'text-[#DFC784]' : 'text-[#FAF7F0]/70'
                    }`}
                  />
                  {!sidebarCollapsed && (
                    <>
                      <span className="flex-1 text-left truncate">{mod.label}</span>
                      {badgeCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#DFC784] text-[#123B25] tabular-nums">
                          {badgeCount}
                        </span>
                      )}
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 opacity-70 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 opacity-70 shrink-0" />
                      )}
                    </>
                  )}
                </button>

                {/* Submenus Accordion */}
                {!sidebarCollapsed && isExpanded && (
                  <div className="ml-4 pl-3 border-l border-white/15 space-y-0.5 py-1">
                    {mod.submenus.map((sub) => {
                      const subActive = isModuleActive && activeSubmenu === sub.id;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => selectModuleAndSubmenu(mod.id, sub.id)}
                          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors ${
                            subActive
                              ? 'bg-[#DFC784] text-[#123B25] font-semibold'
                              : 'text-[#FAF7F0]/75 hover:text-white hover:bg-white/10'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              subActive ? 'bg-[#123B25]' : 'bg-white/35'
                            }`}
                          />
                          <span className="truncate">{sub.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Bottom Sidebar Footer */}
        <div className="p-3 border-t border-white/10 space-y-2.5 text-xs shrink-0">
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => selectModuleAndSubmenu('verification')}
              className={`w-full flex items-center gap-2 py-2 px-3 rounded-lg transition-colors ${
                safeModule === 'verification'
                  ? 'bg-[#DFC784] text-[#123B25] font-semibold'
                  : 'bg-white/5 text-[#FAF7F0]/80 hover:bg-white/10'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>QR Authenticity Serials</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/')}
            title="View Live Storefront"
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-[#0B2618] text-[#FAF7F0] hover:bg-[#071A10] border border-white/10 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#DFC784]" />
            {!sidebarCollapsed && <span>View Storefront</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky Modern Top Navbar */}
        <header className="sticky top-0 z-20 h-16 bg-white/95 backdrop-blur-xs border-b border-neutral-200 px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open admin navigation"
              className="lg:hidden p-2 rounded-lg text-neutral-700 hover:bg-neutral-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-neutral-500 truncate">
                <span>ORLIVA Admin</span>
                <ChevronRight className="w-3 h-3 shrink-0" />
                <span className="text-[#123B25] font-medium">
                  {safeModule === 'verification' ? 'QR Authenticity' : currentModuleMeta.label}
                </span>
                {safeModule !== 'verification' && currentSubmenuMeta && (
                  <>
                    <ChevronRight className="w-3 h-3 shrink-0" />
                    <span className="text-[#8C6D1F] font-semibold">{currentSubmenuMeta.label}</span>
                  </>
                )}
              </div>
              <h1 className="font-serif text-lg sm:text-xl font-semibold text-[#123B25] leading-tight truncate">
                {safeModule === 'verification'
                  ? 'QR Product Authenticity Verification'
                  : currentSubmenuMeta?.label || currentModuleMeta.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            {/* Notification Center Bell & Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotificationPopoverOpen((v) => !v);
                  setProfileMenuOpen(false);
                }}
                aria-label="Open notification center"
                className="relative p-2 rounded-xl border border-neutral-200 hover:bg-[#FAF7F0] text-[#123B25] transition-colors"
              >
                <Bell className="w-4 h-4" />
                {unreadNotificationCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
                  </span>
                )}
              </button>

              {notificationPopoverOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl border border-neutral-200 shadow-2xl z-50 overflow-hidden">
                  <div className="px-4 py-3 bg-[#123B25] text-[#FAF7F0] flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold">Notification Center</p>
                      <p className="text-[11px] text-[#DFC784]">
                        {unreadNotificationCount} unread alerts
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => markNotificationsRead()}
                      className="inline-flex items-center gap-1 text-[11px] bg-white/10 hover:bg-white/20 px-2.5 py-1 rounded-lg"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>Mark All Read</span>
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-neutral-100">
                    {notificationFeed.length === 0 ? (
                      <div className="p-6 text-center text-xs text-neutral-500">
                        No recent system notifications yet.
                      </div>
                    ) : (
                      notificationFeed.slice(0, 12).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            void markNotificationsRead([item.id]);
                            selectModuleAndSubmenu(
                              (item.targetModule as AdminModuleId) || 'notifications',
                              item.targetSubmenu
                            );
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-[#FAF7F0] transition-colors flex items-start gap-2.5 ${
                            !item.read ? 'bg-amber-50/40' : ''
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                              !item.read ? 'bg-[#123B25]' : 'bg-neutral-300'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-[#123B25] truncate">{item.title}</p>
                            <p className="text-[11px] text-neutral-600 line-clamp-2 mt-0.5">{item.message}</p>
                            <p className="text-[10px] text-neutral-400 mt-1">
                              {new Date(item.createdAt).toLocaleString()}
                            </p>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                  <div className="p-2.5 bg-neutral-50 border-t border-neutral-200 text-center">
                    <button
                      type="button"
                      onClick={() => selectModuleAndSubmenu('notifications', 'center')}
                      className="text-xs font-semibold text-[#123B25] hover:underline"
                    >
                      Open Notification Management →
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Admin Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen((v) => !v);
                  setNotificationPopoverOpen(false);
                }}
                className="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl border border-neutral-200 hover:bg-[#FAF7F0] transition-colors"
              >
                <div className="w-7 h-7 rounded-lg bg-[#123B25] text-[#DFC784] flex items-center justify-center text-xs font-bold">
                  {(firebaseUser?.displayName || firebaseUser?.email || 'A').charAt(0).toUpperCase()}
                </div>
                <div className="hidden md:block text-left">
                  <p className="text-xs font-semibold text-[#123B25] leading-none">
                    {firebaseUser?.displayName || 'ORLIVA Admin'}
                  </p>
                  <p className="text-[10px] text-neutral-500 capitalize mt-0.5">
                    {activeAdminRole.replace('_', ' ')}
                  </p>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-neutral-500" />
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl border border-neutral-200 shadow-2xl z-50 overflow-hidden p-2 space-y-1">
                  <div className="px-3 py-2 border-b border-neutral-100">
                    <p className="text-xs font-semibold text-[#123B25] truncate">
                      {firebaseUser?.email || 'Demo Preview Workspace'}
                    </p>
                    <p className="text-[11px] text-[#8C6D1F] capitalize">
                      Role: {activeAdminRole.replace('_', ' ')}
                    </p>
                  </div>

                  {isDemoMode && (
                    <div className="px-3 py-2 border-b border-neutral-100">
                      <label htmlFor="top-demo-role" className="block text-[10px] font-semibold text-neutral-500 uppercase mb-1">
                        Preview Role (Demo RBAC)
                      </label>
                      <select
                        id="top-demo-role"
                        value={activeAdminRole}
                        onChange={(e) => setDemoAdminRole(e.target.value as AdminRole)}
                        className="w-full px-2 py-1.5 rounded-lg border border-neutral-300 text-xs bg-white text-[#123B25]"
                      >
                        <option value="super_admin">Super Admin</option>
                        <option value="order_manager">Order Manager</option>
                        <option value="inventory_manager">Inventory Manager</option>
                        <option value="accountant">Accountant</option>
                        <option value="customer_support">Customer Support</option>
                      </select>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => selectModuleAndSubmenu('settings', 'account_security')}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-[#232745] bg-[#F3EFFB]/70 hover:bg-[#EAF2FD]"
                  >
                    <Shield className="w-3.5 h-3.5 text-[#6268BF]" />
                    <span>Account &amp; Security</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => selectModuleAndSubmenu('settings', 'profile')}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-neutral-700 hover:bg-[#FAF7F0] hover:text-[#123B25]"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Admin Profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => selectModuleAndSubmenu('settings', 'change_password')}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-neutral-700 hover:bg-[#FAF7F0] hover:text-[#123B25]"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>Change Password &amp; 2FA</span>
                  </button>

                  <div className="pt-1 border-t border-neutral-100">
                    {firebaseUser ? (
                      <button
                        type="button"
                        onClick={logout}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-red-700 hover:bg-red-50 font-medium"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign Out</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={loginWithGoogle}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs bg-[#123B25] text-[#FAF7F0] font-medium"
                      >
                        <LogIn className="w-3.5 h-3.5 text-[#DFC784]" />
                        <span>Sign In with Google</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1520px] w-full mx-auto space-y-6">
          {/* Transparent Data Source Banner: Demo Sample Data vs Live Firestore Database */}
          {isDemoMode ? (
            <div
              role="region"
              aria-label="Data Source Status"
              className="bg-white border border-[#C5A34A]/60 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print shadow-2xs"
            >
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <Database className="w-4 h-4 text-[#8C6D1F] shrink-0 mt-0.5 sm:mt-0" />
                <div className="text-xs leading-relaxed">
                  <span className="font-semibold text-[#123B25]">Demo Sample Dataset (Browser Local Storage)</span>
                  <span className="text-neutral-600">
                    {' '}
                    — Every KPI, ledger entry, and P&amp;L total is computed live from your active records. Sign in with an authorized ORLIVA staff account for atomic Firestore sync.
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#123B25]/25 bg-white text-[#123B25] text-xs font-medium rounded-lg hover:bg-[#F0EBDD] whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Demo Data</span>
                </button>
                <button
                  type="button"
                  onClick={loginWithGoogle}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5 text-[#DFC784]" />
                  <span>Connect Live Firestore</span>
                </button>
              </div>
            </div>
          ) : (
            <div
              role="region"
              aria-label="Data Source Status"
              className="bg-white border border-[#123B25]/20 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print shadow-2xs"
            >
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <CloudCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5 sm:mt-0" />
                <div className="text-xs leading-relaxed">
                  <span className="font-semibold text-[#123B25]">Live Firebase Firestore Connected</span>
                  <span className="text-neutral-600">
                    {' '}
                    — {syncedCollections.length} database collections synced
                    {lastSyncedAt ? ` · Last synced ${lastSyncedAt.slice(11, 19)} UTC` : ''}.
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleRefreshDb}
                  disabled={refreshingDb}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#123B25]/25 bg-white text-[#123B25] text-xs font-medium rounded-lg hover:bg-[#F0EBDD] disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshingDb ? 'animate-spin' : ''}`} />
                  <span>{refreshingDb ? 'Syncing...' : 'Refresh Firestore'}</span>
                </button>
                {activeAdminRole === 'super_admin' && products.length === 0 && (
                  <button
                    type="button"
                    onClick={seedFirestoreCatalog}
                    disabled={seedingCloud}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] disabled:opacity-60 whitespace-nowrap"
                  >
                    <UploadCloud className="w-3.5 h-3.5 text-[#DFC784]" />
                    <span>{seedingCloud ? 'Seeding...' : 'Seed Starter Catalog'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {!isDemoMode && firestoreQuotaPaused && (
            <div
              role="alert"
              className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 no-print"
            >
              <div className="flex items-start gap-3 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-950 leading-relaxed">
                  <span className="font-semibold">Daily Firestore Free-Tier Write Quota Reached — Cloud Saves Paused</span>
                  <span className="block text-amber-900/90 mt-0.5">
                    Free quotas reset daily (
                    <a href={FIRESTORE_PRICING_URL} target="_blank" rel="noreferrer" className="underline font-medium">
                      Spark plan limits
                    </a>
                    ), or upgrade to avoid caps.
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={FIREBASE_CONSOLE_DATABASE_UPGRADE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-900 text-white text-xs font-medium rounded-lg hover:bg-amber-950 whitespace-nowrap"
                >
                  <span>Upgrade Database</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={retryFirestoreCloudWrites}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-amber-400 bg-white text-amber-950 text-xs font-medium rounded-lg hover:bg-amber-100 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Cloud Writes</span>
                </button>
              </div>
            </div>
          )}

          {/* Dedicated 15-Module Workspace Rendering */}
          {safeModule === 'dashboard' && (
            <AdminOverview activeSubmenu={activeSubmenu} onNavigateModule={selectModuleAndSubmenu} />
          )}
          {safeModule === 'products' && (
            <AdminProducts activeSubmenu={activeSubmenu} onNavigateModule={selectModuleAndSubmenu} />
          )}
          {safeModule === 'categories' && <AdminCategories activeSubmenu={activeSubmenu} />}
          {safeModule === 'orders' && <AdminOrders activeSubmenu={activeSubmenu} />}
          {safeModule === 'inventory' && <AdminInventory activeSubmenu={activeSubmenu} />}
          {safeModule === 'payments' && <AdminPaymentsHub activeSubmenu={activeSubmenu} />}
          {safeModule === 'couriers' && <AdminCouriers activeSubmenu={activeSubmenu} />}
          {safeModule === 'customers' && <AdminCustomers activeSubmenu={activeSubmenu} />}
          {safeModule === 'marketing' && <AdminMarketing activeSubmenu={activeSubmenu} />}
          {safeModule === 'notifications' && <AdminOrderNotifications activeSubmenu={activeSubmenu} />}
          {safeModule === 'reports' && <AdminReports activeSubmenu={activeSubmenu} />}
          {safeModule === 'expenses' && <AdminFinance activeSubmenu={activeSubmenu} />}
          {safeModule === 'website' && <AdminWebsiteSettings activeSubmenu={activeSubmenu} />}
          {safeModule === 'landing_page' && <AdminLandingPageManager activeSubmenu={activeSubmenu} />}
          {safeModule === 'settings' && (
            <AdminSettings activeSubmenu={activeSubmenu} onNavigateModule={selectModuleAndSubmenu} />
          )}
          {safeModule === 'verification' && <AdminVerification />}
        </main>
      </div>

      {/* Floating New Order Alert Banner & Sound Trigger */}
      {latestNewOrder && (
        <div className="fixed top-20 right-6 z-50 bg-[#123B25] text-white p-4 rounded-2xl shadow-[0_15px_40px_rgba(18,59,37,0.35)] border border-[#DFC784]/60 flex items-center gap-4 max-w-sm">
          <div className="p-2.5 rounded-xl bg-[#DFC784] text-[#123B25]">
            <Bell className="w-5 h-5 animate-pulse" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-[#DFC784] uppercase tracking-wider">New Order Received!</p>
            <p className="text-sm font-serif font-bold text-white mt-0.5 truncate">
              {latestNewOrder.orderNumber} · {latestNewOrder.customerName}
            </p>
            <p className="text-xs text-white/80 font-mono mt-0.5">Total: {formatBDT(latestNewOrder.totalAmount)}</p>
          </div>
          <div className="flex flex-col gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                selectModuleAndSubmenu('orders', 'new');
                setLatestNewOrder(null);
              }}
              className="px-3 py-1.5 bg-[#DFC784] text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#e6ca84] transition-colors"
            >
              View Orders
            </button>
            <button
              type="button"
              onClick={() => setLatestNewOrder(null)}
              className="text-[11px] text-white/70 hover:text-white text-center"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Confirm Reset Demo Data Modal */}
      {confirmResetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Reset Demo Dataset Confirmation"
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 border border-neutral-200 shadow-xl">
            <h2 className="font-serif text-2xl font-semibold text-[#123B25]">Reset Demo Sample Data?</h2>
            <p className="text-xs text-neutral-600 leading-relaxed">
              This clears your browser local storage changes and restores the original ORLIVA demo products, orders,
              stock movements, suppliers, and accounting records. Live Firestore data is not affected.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="px-4 py-2 border border-neutral-300 text-xs font-medium rounded-lg hover:bg-neutral-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  resetDemoData();
                  setConfirmResetOpen(false);
                }}
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
              >
                Restore Demo Dataset
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
