import React, { Suspense, lazy, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StoreProvider, useStore } from './context/StoreContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { MobileBottomNav } from './components/MobileBottomNav';
import { CartDrawer } from './components/CartDrawer';
import { QuickViewModal } from './components/QuickViewModal';
import { HomePage } from './pages/HomePage';
import { FloatingContactWidget } from './components/FloatingContactWidget';
import { FooterInfoModal } from './components/FooterInfoModal';

const ShopPage = lazy(() => import('./pages/ShopPage').then((m) => ({ default: m.ShopPage })));
const ProductDetailPage = lazy(() =>
  import('./pages/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage }))
);
const CartPage = lazy(() => import('./pages/CartPage').then((m) => ({ default: m.CartPage })));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage').then((m) => ({ default: m.CheckoutPage })));
const PaymentResultPage = lazy(() =>
  import('./pages/PaymentResultPage').then((m) => ({ default: m.PaymentResultPage }))
);
const VerifyProductPage = lazy(() =>
  import('./pages/VerifyProductPage').then((m) => ({ default: m.VerifyProductPage }))
);
const AccountPage = lazy(() => import('./pages/AccountPage').then((m) => ({ default: m.AccountPage })));
const LandingPage = lazy(() => import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const CmsContentPage = lazy(() =>
  import('./pages/CmsContentPage').then((m) => ({ default: m.CmsContentPage }))
);
const AdminDashboard = lazy(() =>
  import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const AdminLoginPage = lazy(() =>
  import('./pages/admin/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage }))
);
const AdminAccessDenied = lazy(() =>
  import('./pages/admin/AdminAccessDenied').then((m) => ({ default: m.AdminAccessDenied }))
);

const RouteFallback: React.FC = () => (
  <div className="min-h-[55vh] flex items-center justify-center bg-[#FBF9FE] text-[#232745] text-sm">
    <span className="animate-pulse font-serif tracking-wide">Loading ORLIVA...</span>
  </div>
);

const ToastRack: React.FC = () => {
  const { toasts } = useStore();
  return (
    <div
      aria-live="polite"
      className="fixed bottom-20 right-3 left-3 sm:left-auto sm:right-5 lg:bottom-5 z-50 flex flex-col gap-2 max-w-sm ml-auto no-print pointer-events-none"
    >
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className={`pointer-events-auto px-4 py-3 rounded-2xl shadow-[0_14px_36px_rgba(35,39,69,0.16)] text-xs sm:text-sm font-medium border backdrop-blur-md ${
              t.tone === 'error'
                ? 'bg-red-950/95 text-white border-red-700/50'
                : t.tone === 'info'
                  ? 'bg-[#232745]/95 text-white border-[#D9D6F7]/25'
                  : 'bg-[#1B1E32]/95 text-white border-[#8B91DF]/40'
            }`}
          >
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};

const RouterView: React.FC = () => {
  const { route, activeAdminRole, storeSettings, landingPageConfig } = useStore();
  const cleanPath = route.split('?')[0];

  const customLandingSlug = (landingPageConfig?.published?.settings?.customSlug || '')
    .trim()
    .replace(/^\/+/, '');
  const normalizedCustomLandingPath = customLandingSlug ? `/${customLandingSlug}` : '';
  const isLandingRoute =
    cleanPath === '/landing' ||
    (Boolean(normalizedCustomLandingPath) && cleanPath === normalizedCustomLandingPath);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [cleanPath]);

  const isAdminLoginRoute =
    cleanPath === '/admin/login' ||
    cleanPath === '/orliva-jisan/login' ||
    cleanPath === '/orliva-secure/login' ||
    cleanPath === '/orliva-control/login';

  const isAdminDashboardRoute =
    cleanPath.startsWith('/admin') ||
    cleanPath.startsWith('/orliva-jisan') ||
    cleanPath.startsWith('/orliva-secure') ||
    cleanPath.startsWith('/orliva-control');

  useEffect(() => {
    if (isAdminLoginRoute || isAdminDashboardRoute || isLandingRoute) return;
    if (storeSettings.seoTitle?.trim()) {
      document.title = storeSettings.seoTitle.trim();
    }
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && storeSettings.seoDescription?.trim()) {
      metaDesc.setAttribute('content', storeSettings.seoDescription.trim());
    }
  }, [
    isAdminLoginRoute,
    isAdminDashboardRoute,
    isLandingRoute,
    storeSettings.seoTitle,
    storeSettings.seoDescription,
  ]);

  useEffect(() => {
    const favicon = storeSettings.faviconUrl?.trim();
    if (!favicon) return;
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = favicon;
  }, [storeSettings.faviconUrl]);

  if (isAdminLoginRoute) {
    return (
      <>
        <Suspense fallback={<RouteFallback />}>
          <AdminLoginPage />
        </Suspense>
        <ToastRack />
      </>
    );
  }

  if (isAdminDashboardRoute) {
    if (!activeAdminRole) {
      return (
        <>
          <Suspense fallback={<RouteFallback />}>
            <AdminAccessDenied />
          </Suspense>
          <ToastRack />
        </>
      );
    }
    return (
      <>
        <Suspense fallback={<RouteFallback />}>
          <AdminDashboard />
        </Suspense>
        <ToastRack />
      </>
    );
  }

  const isFooterModalRoute = ['/privacy', '/contact', '/shipping', '/tracking', '/cod'].includes(cleanPath);

  let page: React.ReactNode;
  if (cleanPath === '/' || cleanPath === '' || isFooterModalRoute) {
    page = <HomePage />;
  } else if (isLandingRoute) {
    page = <LandingPage />;
  } else if (cleanPath === '/shop') {
    page = <ShopPage />;
  } else if (cleanPath.startsWith('/product/')) {
    const productId = cleanPath.replace('/product/', '');
    page = <ProductDetailPage productId={productId} />;
  } else if (cleanPath === '/cart') {
    page = <CartPage />;
  } else if (cleanPath === '/checkout') {
    page = <CheckoutPage />;
  } else if (cleanPath === '/payment/result') {
    page = <PaymentResultPage />;
  } else if (cleanPath === '/verify-product') {
    page = <VerifyProductPage />;
  } else if (cleanPath === '/account') {
    page = <AccountPage />;
  } else if (cleanPath === '/about') {
    page = <CmsContentPage pageKey="about" />;
  } else if (cleanPath === '/privacy-policy') {
    page = <CmsContentPage pageKey="privacy" />;
  } else if (cleanPath === '/terms') {
    page = <CmsContentPage pageKey="terms" />;
  } else if (cleanPath === '/refund-policy') {
    page = <CmsContentPage pageKey="refund_policy" />;
  } else if (cleanPath === '/faq') {
    page = <CmsContentPage pageKey="faq" />;
  } else {
    page = (
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-20 text-center space-y-5">
        <p className="text-xs font-mono uppercase tracking-[0.22em] text-[#6268BF]">404 · Page Not Found</p>
        <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#1B1E32]">
          We couldn&rsquo;t find that page
        </h1>
        <p className="text-sm text-[#4B506B] leading-relaxed">
          The page <span className="font-mono text-[#1B1E32]">{cleanPath}</span> may have moved or no longer exists.
          Explore our curated skincare and cosmetics collection below.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <a
            href="/"
            className="px-6 py-3 rounded-full bg-[#232745] text-white text-sm font-medium hover:bg-[#161930] transition-colors"
          >
            Back to Home
          </a>
          <a
            href="/shop"
            className="px-6 py-3 rounded-full border border-[#D8D1EE] bg-white text-[#1B1E32] text-sm font-medium hover:bg-[#F5F2FC] transition-colors"
          >
            Browse Shop
          </a>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FBF9FE] text-[#1B1E32] overflow-x-clip pb-[60px] lg:pb-0">
      <Navbar />
      <motion.div
        key={cleanPath}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="flex-1"
      >
        <Suspense fallback={<RouteFallback />}>{page}</Suspense>
      </motion.div>
      <Footer />
      <MobileBottomNav />
      <CartDrawer />
      <QuickViewModal />
      <FloatingContactWidget />
      <FooterInfoModal />
      <ToastRack />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <StoreProvider>
        <RouterView />
      </StoreProvider>
    </ErrorBoundary>
  );
}
