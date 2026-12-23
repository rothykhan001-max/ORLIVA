import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Menu, Search, ShieldCheck, ShoppingBag, User, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useStore } from '../context/StoreContext';
import { TRANSLATIONS } from '../data/i18n';
import { PRODUCT_CATEGORIES } from '../types/orliva';
import { getLocalizedCategoryLabel } from '../utils/productLocalization';
import { OrlivaLogo } from './OrlivaLogo';
import { AdminAccessModal } from './AdminAccessModal';

export const Navbar: React.FC = () => {
  const { route, navigate, language, setLanguage, cart, setCartOpen, storeSettings, products, categories } = useStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const t = TRANSLATIONS[language];

  const cartCount = cart.reduce((sum, i) => sum + i.quantity, 0);
  const cleanRoute = route.split('?')[0];
  const currentQuery = route.includes('?') ? new URLSearchParams(route.split('?')[1]) : null;
  const activeCategory = currentQuery?.get('category') || '';

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 44);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Keep mobile search bar synced with route query if present
  useEffect(() => {
    const q = route.includes('?') ? new URLSearchParams(route.split('?')[1]).get('q') || '' : '';
    if (q) setSearchInput(q);
  }, [route]);

  const activeCategories = useMemo(() => {
    const activeAdminCats = (categories || [])
      .filter((c) => c.active)
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((c) => c.name);
    const productCats = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));
    const combined = Array.from(new Set([...activeAdminCats, ...productCats]));
    return combined.length > 0
      ? combined
      : PRODUCT_CATEGORIES.filter((cat) => products.some((p) => p.category === cat));
  }, [categories, products]);

  const topBrands = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      if (!p.brand) continue;
      map.set(p.brand, (map.get(p.brand) || 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name]) => name);
  }, [products]);

  const navItems = [
    {
      label: t.navShop,
      path: '/shop',
      isActive: cleanRoute === '/shop' && !activeCategory,
    },
    {
      label: language === 'bn' ? 'স্কিনকেয়ার' : 'Skincare',
      path: '/shop?category=Skincare',
      isActive: cleanRoute === '/shop' && activeCategory === 'Skincare',
    },
    {
      label: language === 'bn' ? 'হেয়ারকেয়ার' : 'Haircare',
      path: '/shop?category=Haircare',
      isActive: cleanRoute === '/shop' && activeCategory === 'Haircare',
    },
    {
      label: t.navVerify,
      path: '/verify-product',
      isActive: cleanRoute === '/verify-product',
    },
    {
      label: language === 'bn' ? 'আমাদের সম্পর্কে' : 'About Us',
      path: '/#about-orliva',
      isActive: false,
      isAboutAnchor: true,
    },
  ];

  const handleLinkClick = (e: React.MouseEvent, path: string, isAboutAnchor?: boolean) => {
    e.preventDefault();
    setMobileMenuOpen(false);
    setSearchOpen(false);
    if (isAboutAnchor) {
      const targetId = window.innerWidth < 1024 ? 'about-orliva-mobile' : 'about-orliva';
      if (cleanRoute !== '/') {
        navigate('/');
        window.setTimeout(() => {
          (document.getElementById(targetId) || document.getElementById('about-orliva'))?.scrollIntoView({
            behavior: 'smooth',
          });
        }, 140);
      } else {
        (document.getElementById(targetId) || document.getElementById('about-orliva'))?.scrollIntoView({
          behavior: 'smooth',
        });
      }
      return;
    }
    navigate(path);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    setSearchOpen(false);
    setMobileMenuOpen(false);
    if (q) {
      navigate(`/shop?q=${encodeURIComponent(q)}`);
    } else {
      navigate('/shop');
    }
  };

  return (
    <>
      <div className="sticky top-0 z-40 no-print">
        {/* Slim dismissible top announcement bar driven by Admin storeSettings (Desktop lg+) */}
        {!bannerDismissed && storeSettings.announcement && (
          <div className="bg-[#232745] text-[#F3EFFB] text-xs py-2 px-4 hidden lg:flex items-center justify-center relative border-b border-white/10">
            <p className="truncate max-w-4xl tracking-wide font-normal text-[#F3EFFB]/95">
              {storeSettings.announcement}
            </p>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="Dismiss announcement"
              className="absolute right-4 text-[#D9D6F7]/70 hover:text-white transition-colors p-1 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <header
          className={`transition-all duration-300 backdrop-blur-md border-b ${
            scrolled
              ? 'bg-white/96 border-[#E5DFF5] shadow-[0_6px_22px_rgba(35,39,69,0.06)]'
              : 'bg-white/92 border-[#EFEBF8]'
          }`}
        >
          {/* COMPACT MOBILE & TABLET HEADER (< 1024px) — SHAJGOJ-inspired */}
          <div className="lg:hidden h-12 px-2.5 sm:px-4 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileMenuOpen}
                className="w-9 h-9 rounded-full text-[#1B1E32] hover:bg-[#F3EFFB] flex items-center justify-center shrink-0 transition-colors"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
              <a
                href="/"
                onClick={(e) => handleLinkClick(e, '/')}
                className="whitespace-nowrap shrink-0 rounded py-0.5 transition-opacity hover:opacity-85"
                aria-label="ORLIVA Home"
              >
                <OrlivaLogo variant="dark" size="sm" onSecretAdminTrigger={() => setAdminModalOpen(true)} />
              </a>
            </div>

            <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
              {scrolled && (
                <button
                  type="button"
                  onClick={() => setSearchOpen((v) => !v)}
                  aria-label={language === 'bn' ? 'পণ্য খুঁজুন' : 'Search products'}
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                    searchOpen
                      ? 'bg-[#F3EFFB] text-[#6268BF]'
                      : 'text-[#4B506B] hover:bg-[#F3EFFB] hover:text-[#1B1E32]'
                  }`}
                >
                  <Search className="w-[18px] h-[18px]" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setLanguage(language === 'en' ? 'bn' : 'en')}
                aria-label="Switch language between English and Bangla"
                className="px-2 py-1 rounded-full text-[11px] font-semibold text-[#4B506B] bg-[#F5F2FC] hover:bg-[#EAE4F8] hover:text-[#1B1E32] transition-colors whitespace-nowrap shrink-0"
              >
                {language === 'en' ? 'বাংলা' : 'EN'}
              </button>

              <a
                href="/account"
                onClick={(e) => handleLinkClick(e, '/account')}
                aria-label={t.navAccount}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                  cleanRoute === '/account'
                    ? 'bg-[#F3EFFB] text-[#6268BF]'
                    : 'text-[#4B506B] hover:bg-[#F3EFFB] hover:text-[#1B1E32]'
                }`}
              >
                <User className="w-[18px] h-[18px]" />
              </a>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setSearchOpen(false);
                  navigate('/cart');
                }}
                aria-label={`Open shopping bag with ${cartCount} items`}
                className="relative w-9 h-9 rounded-full bg-[#232745] text-white flex items-center justify-center active:scale-95 transition-transform shadow-xs"
              >
                <ShoppingBag className="w-[17px] h-[17px] text-[#EDEAFD]" />
                {cartCount > 0 && (
                  <motion.span
                    key={cartCount}
                    initial={{ scale: 1.25 }}
                    animate={{ scale: 1 }}
                    transition={{ duration: 0.18 }}
                    className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#6268BF] text-white text-[9px] font-bold flex items-center justify-center tabular-nums border border-white"
                  >
                    {cartCount > 99 ? '99+' : cartCount}
                  </motion.span>
                )}
              </button>
            </div>
          </div>

          {/* DESKTOP 3-ZONE LUMINA HEADER (1024px+ — Preserved Unchanged) */}
          <div className="hidden lg:flex max-w-7xl mx-auto px-8 h-16 items-center justify-between gap-6">
            {/* Zone 1: ORLIVA Brand Mark (with preserved 3-click hidden admin trigger) */}
            <a
              href="/"
              onClick={(e) => handleLinkClick(e, '/')}
              className="whitespace-nowrap shrink-0 rounded py-1 transition-opacity hover:opacity-85"
              aria-label="ORLIVA Home"
            >
              <OrlivaLogo variant="dark" size="md" onSecretAdminTrigger={() => setAdminModalOpen(true)} />
            </a>

            {/* Zone 2: Refined Single-Line Navigation */}
            <nav
              aria-label="Primary Navigation"
              className="flex items-center gap-8 text-sm font-medium text-[#4B506B]"
            >
              {navItems.map((item) => (
                <a
                  key={item.path}
                  href={item.path}
                  onClick={(e) => handleLinkClick(e, item.path, item.isAboutAnchor)}
                  aria-current={item.isActive ? 'page' : undefined}
                  className={`relative whitespace-nowrap shrink-0 py-1.5 transition-colors ${
                    item.isActive ? 'text-[#1B1E32]' : 'hover:text-[#1B1E32]'
                  }`}
                >
                  {item.label}
                  {item.isActive && (
                    <motion.span
                      layoutId="orliva-nav-underline"
                      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-x-0 -bottom-0.5 h-[2px] bg-[#6268BF] rounded-full"
                    />
                  )}
                </a>
              ))}
            </nav>

            {/* Zone 3: Search, Language, Account & Shopping Bag */}
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setSearchOpen((v) => !v)}
                aria-label={language === 'bn' ? 'পণ্য খুঁজুন' : 'Search products'}
                aria-expanded={searchOpen}
                className={`p-2 rounded-full transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center ${
                  searchOpen
                    ? 'bg-[#F3EFFB] text-[#6268BF]'
                    : 'text-[#4B506B] hover:bg-[#F3EFFB] hover:text-[#1B1E32]'
                }`}
              >
                <Search className="w-[18px] h-[18px]" />
              </button>

              <button
                type="button"
                onClick={() => setLanguage(language === 'en' ? 'bn' : 'en')}
                aria-label="Switch language between English and Bangla"
                className="inline-flex items-center justify-center px-3 py-1.5 rounded-full text-xs font-semibold tracking-wide text-[#4B506B] hover:text-[#1B1E32] hover:bg-[#F3EFFB] transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
              >
                {language === 'en' ? 'বাংলা' : 'EN'}
              </button>

              <a
                href="/account"
                onClick={(e) => handleLinkClick(e, '/account')}
                aria-label={t.navAccount}
                className={`p-2 rounded-full transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center ${
                  cleanRoute === '/account'
                    ? 'bg-[#F3EFFB] text-[#6268BF]'
                    : 'text-[#4B506B] hover:bg-[#F3EFFB] hover:text-[#1B1E32]'
                }`}
              >
                <User className="w-[18px] h-[18px]" />
              </a>

              <button
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  navigate('/cart');
                }}
                aria-label={`Open shopping bag with ${cartCount} items`}
                className="group inline-flex items-center gap-2 px-4 py-2 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 min-h-[40px] shadow-[0_6px_18px_rgba(35,39,69,0.14)]"
              >
                <ShoppingBag className="w-4 h-4 text-[#D9D6F7] transition-transform duration-200 group-hover:-translate-y-0.5" />
                <span>{language === 'bn' ? 'ব্যাগ' : 'Bag'}</span>
                <motion.span
                  key={cartCount}
                  initial={{ scale: 1.25, opacity: 0.7 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.2 }}
                  className="font-mono tabular-nums text-[#D9D6F7] font-semibold text-xs"
                >
                  ({cartCount})
                </motion.span>
              </button>
            </div>
          </div>

          {/* Slide-down Minimalist Search Bar (Desktop + Mobile scrolled quick search) */}
          <AnimatePresence>
            {searchOpen && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="border-t border-[#EFEBF8] bg-[#FBF9FE]"
              >
                <form
                  onSubmit={handleSearchSubmit}
                  className="max-w-3xl mx-auto px-3 sm:px-6 py-2.5 lg:py-3 flex items-center gap-2"
                >
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-[#737894] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      autoFocus
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder={t.searchPlaceholder}
                      className="w-full pl-10 pr-4 py-2 lg:py-2.5 text-sm bg-white border border-[#E5DFF5] rounded-full text-[#1B1E32] placeholder:text-[#737894] focus:outline-none focus:border-[#6268BF]"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 lg:px-5 py-2 lg:py-2.5 bg-[#232745] text-white text-xs font-semibold rounded-full hover:bg-[#161930] transition-colors whitespace-nowrap shrink-0"
                  >
                    {language === 'bn' ? 'খুঁজুন' : 'Search'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSearchOpen(false)}
                    aria-label="Close search"
                    className="p-2 text-[#737894] hover:text-[#1B1E32] rounded-full shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </form>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Enhanced Mobile Hamburger Drawer (< 1024px) */}
          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.nav
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                aria-label="Mobile Navigation"
                className="lg:hidden bg-white border-t border-[#EFEBF8] px-3.5 py-3.5 max-h-[78vh] overflow-y-auto space-y-4 shadow-[0_18px_40px_rgba(35,39,69,0.12)]"
              >
                {/* Primary Links */}
                <div className="space-y-1">
                  {navItems.map((item) => (
                    <a
                      key={item.path}
                      href={item.path}
                      onClick={(e) => handleLinkClick(e, item.path, item.isAboutAnchor)}
                      className={`flex items-center justify-between py-2.5 px-3.5 rounded-xl text-sm font-medium transition-colors ${
                        item.isActive
                          ? 'bg-[#232745] text-white'
                          : 'text-[#1B1E32] hover:bg-[#F3EFFB]'
                      }`}
                    >
                      <span>{item.label}</span>
                      <ChevronRight className="w-4 h-4 opacity-50" />
                    </a>
                  ))}
                  <a
                    href="/account"
                    onClick={(e) => handleLinkClick(e, '/account')}
                    className={`flex items-center justify-between py-2.5 px-3.5 rounded-xl text-sm font-medium transition-colors ${
                      cleanRoute === '/account'
                        ? 'bg-[#232745] text-white'
                        : 'text-[#1B1E32] hover:bg-[#F3EFFB]'
                    }`}
                  >
                    <span>{t.navAccount}</span>
                    <ChevronRight className="w-4 h-4 opacity-50" />
                  </a>
                </div>

                {/* Live Categories */}
                {activeCategories.length > 0 && (
                  <div className="pt-3 border-t border-[#EFEBF8]">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#737894] px-2 mb-2">
                      {language === 'bn' ? 'ক্যাটাগরি' : 'Shop by Category'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {activeCategories.map((cat) => (
                        <a
                          key={cat}
                          href={`/shop?category=${encodeURIComponent(cat)}`}
                          onClick={(e) => handleLinkClick(e, `/shop?category=${encodeURIComponent(cat)}`)}
                          className="px-3 py-1.5 rounded-full bg-[#F5F2FC] text-xs font-medium text-[#1B1E32] hover:bg-[#EAE4F8] transition-colors"
                        >
                          {getLocalizedCategoryLabel(cat, language)}
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Featured Live Brands */}
                {topBrands.length > 0 && (
                  <div className="pt-3 border-t border-[#EFEBF8]">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#737894] px-2 mb-2">
                      {language === 'bn' ? 'জনপ্রিয় ব্র্যান্ড' : 'Featured Brands'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {topBrands.map((brand) => (
                        <a
                          key={brand}
                          href={`/shop?brand=${encodeURIComponent(brand)}`}
                          onClick={(e) => handleLinkClick(e, `/shop?brand=${encodeURIComponent(brand)}`)}
                          className="px-3 py-1.5 rounded-full bg-white border border-[#E5DFF5] text-xs font-medium text-[#4B506B] hover:border-[#6268BF] hover:text-[#1B1E32] transition-colors"
                        >
                          {brand}
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Authenticity & Language Footer */}
                <div className="pt-3 border-t border-[#EFEBF8] flex items-center justify-between gap-2">
                  <a
                    href="/verify-product"
                    onClick={(e) => handleLinkClick(e, '/verify-product')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5A60B8]"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>{language === 'bn' ? 'পণ্য যাচাই করুন' : 'Verify Product'}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setLanguage(language === 'en' ? 'bn' : 'en');
                      setMobileMenuOpen(false);
                    }}
                    className="px-3 py-1.5 rounded-full bg-[#F3EFFB] text-xs font-semibold text-[#232745]"
                  >
                    {language === 'en' ? 'বাংলা ভাষা' : 'English'}
                  </button>
                </div>
              </motion.nav>
            )}
          </AnimatePresence>
        </header>
      </div>

      {/* Compact In-Flow Mobile Search Bar (< 1024px) — Visible right under compact top bar */}
      <div className="lg:hidden bg-white border-b border-[#EFEBF8] px-3 py-2 no-print">
        <form onSubmit={handleSearchSubmit} className="relative flex items-center gap-2 max-w-2xl mx-auto">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#737894] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={
                language === 'bn'
                  ? 'পণ্য, ব্র্যান্ড বা ক্যাটাগরি খুঁজুন...'
                  : 'Search products, brands, skincare...'
              }
              aria-label={language === 'bn' ? 'পণ্য খুঁজুন' : 'Search products'}
              className="w-full h-9 pl-9 pr-8 text-xs sm:text-sm bg-[#F6F3FC] border border-[#E7E1F6] rounded-full text-[#1B1E32] placeholder:text-[#737894] focus:outline-none focus:bg-white focus:border-[#6268BF] transition-colors"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[#737894] hover:text-[#1B1E32]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="h-9 px-3.5 rounded-full bg-[#232745] text-white text-xs font-semibold active:scale-95 transition-transform shrink-0"
          >
            {language === 'bn' ? 'খুঁজুন' : 'Search'}
          </button>
        </form>
      </div>

      <AdminAccessModal isOpen={adminModalOpen} onClose={() => setAdminModalOpen(false)} />
    </>
  );
};
