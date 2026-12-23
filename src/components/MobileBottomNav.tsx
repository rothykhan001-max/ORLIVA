import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  Home,
  LayoutGrid,
  ShoppingBag,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useStore } from '../context/StoreContext';
import { PRODUCT_CATEGORIES } from '../types/orliva';
import { getLocalizedCategoryLabel } from '../utils/productLocalization';

type SheetTab = 'categories' | 'brands' | null;

export const MobileBottomNav: React.FC = () => {
  const { route, navigate, language, cart, setCartOpen, products, categories } = useStore();
  const [sheetTab, setSheetTab] = useState<SheetTab>(null);

  const cleanRoute = route.split('?')[0];
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  useEffect(() => {
    setSheetTab(null);
  }, [route]);

  useEffect(() => {
    if (!sheetTab) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSheetTab(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sheetTab]);

  const categoryItems = useMemo(() => {
    const activeAdminCats = (categories || [])
      .filter((c) => c.active)
      .sort((a, b) => a.displayOrder - b.displayOrder);
    const catByName = new Map(activeAdminCats.map((c) => [c.name, c]));
    const orderedNames = Array.from(
      new Set([
        ...activeAdminCats.map((c) => c.name),
        ...products.map((p) => p.category).filter(Boolean),
        ...PRODUCT_CATEGORIES,
      ])
    );
    return orderedNames
      .map((cat) => {
        const matched = products.filter((p) => p.category === cat);
        const adminCat = catByName.get(cat);
        return {
          key: cat,
          label: getLocalizedCategoryLabel(cat, language),
          count: matched.length,
          thumb: adminCat?.imageUrl || matched[0]?.mainImageUrl || matched[0]?.imageUrl || '',
        };
      })
      .filter((item) => item.count > 0);
  }, [categories, products, language]);

  const brandItems = useMemo(() => {
    const counts = new Map<string, { count: number; thumb: string }>();
    for (const product of products) {
      const brand = (product.brand || '').trim();
      if (!brand) continue;
      const existing = counts.get(brand);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(brand, { count: 1, thumb: product.mainImageUrl || product.imageUrl || '' });
      }
    }
    return Array.from(counts.entries())
      .map(([name, meta]) => ({ name, count: meta.count, thumb: meta.thumb }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [products]);

  const goTo = (path: string) => {
    setSheetTab(null);
    navigate(path);
  };

  const isHomeActive = cleanRoute === '/' && !sheetTab;
  const isCategoriesActive = sheetTab === 'categories' || (cleanRoute === '/shop' && route.includes('category='));
  const isBrandsActive = sheetTab === 'brands' || (cleanRoute === '/shop' && route.includes('brand='));
  const isCartActive = cleanRoute === '/cart' && !sheetTab;
  const isAccountActive = cleanRoute === '/account' && !sheetTab;

  return (
    <>
      {/* Slide-Up Categories / Brands Sheet */}
      <AnimatePresence>
        {sheetTab && (
          <div className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end no-print">
            <motion.button
              type="button"
              aria-label="Close browse sheet"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSheetTab(null)}
              className="absolute inset-0 bg-[#1B1E32]/45 backdrop-blur-[2px]"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={sheetTab === 'categories' ? 'Browse Categories' : 'Browse Brands'}
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 bg-white rounded-t-3xl border-t border-[#E6E0F6] shadow-[0_-18px_40px_rgba(35,39,69,0.18)] max-h-[75vh] flex flex-col pb-safe"
            >
              {/* Drag indicator + Tabs */}
              <div className="pt-2.5 pb-3 px-4 border-b border-[#EFEBF8]">
                <div className="w-10 h-1 rounded-full bg-[#DED8F2] mx-auto mb-3" />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 bg-[#F4F1FC] p-1 rounded-full">
                    <button
                      type="button"
                      onClick={() => setSheetTab('categories')}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                        sheetTab === 'categories'
                          ? 'bg-[#232745] text-white shadow-xs'
                          : 'text-[#4B506B] hover:text-[#1B1E32]'
                      }`}
                    >
                      {language === 'bn' ? 'ক্যাটাগরি' : 'Categories'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSheetTab('brands')}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                        sheetTab === 'brands'
                          ? 'bg-[#232745] text-white shadow-xs'
                          : 'text-[#4B506B] hover:text-[#1B1E32]'
                      }`}
                    >
                      {language === 'bn' ? 'ব্র্যান্ডস' : 'Brands'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSheetTab(null)}
                    aria-label="Close"
                    className="w-8 h-8 rounded-full bg-[#F4F1FC] text-[#4B506B] flex items-center justify-center hover:text-[#1B1E32]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Scrollable Sheet Content */}
              <div className="overflow-y-auto p-4 space-y-2.5">
                {sheetTab === 'categories' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => goTo('/shop')}
                      className="w-full flex items-center justify-between px-3.5 py-3 rounded-2xl bg-[#F6F3FC] text-[#1B1E32] text-sm font-semibold active:scale-[0.99] transition-transform"
                    >
                      <span>{language === 'bn' ? 'সকল পণ্য দেখুন' : 'Shop All Products'}</span>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#5A60B8]">
                        <span>{products.length}</span>
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </button>
                    <div className="grid grid-cols-2 gap-2.5">
                      {categoryItems.map((cat) => (
                        <button
                          key={cat.key}
                          type="button"
                          onClick={() => goTo(`/shop?category=${encodeURIComponent(cat.key)}`)}
                          className="flex items-center gap-2.5 p-2.5 rounded-2xl bg-white border border-[#ECE7F7] hover:border-[#6268BF]/40 text-left active:scale-[0.99] transition-all min-w-0"
                        >
                          <div className="w-11 h-11 rounded-xl bg-[#F6F3FC] overflow-hidden shrink-0 flex items-center justify-center p-1">
                            {cat.thumb ? (
                              <img
                                src={cat.thumb}
                                alt={cat.label}
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <LayoutGrid className="w-4 h-4 text-[#6268BF]" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-[#1B1E32] leading-tight line-clamp-2">
                              {cat.label}
                            </p>
                            <p className="text-[10px] text-[#737894] mt-0.5 tabular-nums">
                              {cat.count} {language === 'bn' ? 'পণ্য' : cat.count === 1 ? 'item' : 'items'}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => goTo('/shop')}
                      className="w-full flex items-center justify-between px-3.5 py-3 rounded-2xl bg-[#F6F3FC] text-[#1B1E32] text-sm font-semibold active:scale-[0.99] transition-transform"
                    >
                      <span>{language === 'bn' ? 'সব ব্র্যান্ড দেখুন' : 'Explore All Brands'}</span>
                      <ChevronRight className="w-4 h-4 text-[#5A60B8]" />
                    </button>
                    <div className="grid grid-cols-2 gap-2.5">
                      {brandItems.map((brand) => (
                        <button
                          key={brand.name}
                          type="button"
                          onClick={() => goTo(`/shop?brand=${encodeURIComponent(brand.name)}`)}
                          className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-white border border-[#ECE7F7] hover:border-[#6268BF]/40 text-left active:scale-[0.99] transition-all min-w-0"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#1B1E32] truncate">{brand.name}</p>
                            <p className="text-[10px] text-[#737894] tabular-nums">
                              {brand.count} {language === 'bn' ? 'পণ্য' : brand.count === 1 ? 'item' : 'items'}
                            </p>
                          </div>
                          <ChevronRight className="w-3.5 h-3.5 text-[#737894] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Fixed Bottom Navigation Bar (Mobile & Tablet < 1024px) */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/96 backdrop-blur-md border-t border-[#E6E0F6] shadow-[0_-6px_24px_rgba(35,39,69,0.08)] pb-safe no-print"
      >
        <div className="grid grid-cols-5 h-[58px] max-w-xl mx-auto">
          <button
            type="button"
            onClick={() => goTo('/')}
            aria-current={isHomeActive ? 'page' : undefined}
            className={`relative flex flex-col items-center justify-center gap-0.5 transition-colors ${
              isHomeActive ? 'text-[#232745]' : 'text-[#737894] hover:text-[#1B1E32]'
            }`}
          >
            {isHomeActive && (
              <span className="absolute top-0 inset-x-3 h-[2.5px] rounded-b-full bg-[#6268BF]" />
            )}
            <Home className={`w-[19px] h-[19px] ${isHomeActive ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
            <span className={`text-[10px] leading-none ${isHomeActive ? 'font-bold' : 'font-medium'}`}>
              {language === 'bn' ? 'হোম' : 'Home'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSheetTab((prev) => (prev === 'categories' ? null : 'categories'))}
            aria-expanded={sheetTab === 'categories'}
            className={`relative flex flex-col items-center justify-center gap-0.5 transition-colors ${
              isCategoriesActive ? 'text-[#232745]' : 'text-[#737894] hover:text-[#1B1E32]'
            }`}
          >
            {isCategoriesActive && (
              <span className="absolute top-0 inset-x-3 h-[2.5px] rounded-b-full bg-[#6268BF]" />
            )}
            <LayoutGrid className={`w-[19px] h-[19px] ${isCategoriesActive ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
            <span className={`text-[10px] leading-none ${isCategoriesActive ? 'font-bold' : 'font-medium'}`}>
              {language === 'bn' ? 'ক্যাটাগরি' : 'Categories'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSheetTab((prev) => (prev === 'brands' ? null : 'brands'))}
            aria-expanded={sheetTab === 'brands'}
            className={`relative flex flex-col items-center justify-center gap-0.5 transition-colors ${
              isBrandsActive ? 'text-[#232745]' : 'text-[#737894] hover:text-[#1B1E32]'
            }`}
          >
            {isBrandsActive && (
              <span className="absolute top-0 inset-x-3 h-[2.5px] rounded-b-full bg-[#6268BF]" />
            )}
            <Sparkles className={`w-[19px] h-[19px] ${isBrandsActive ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
            <span className={`text-[10px] leading-none ${isBrandsActive ? 'font-bold' : 'font-medium'}`}>
              {language === 'bn' ? 'ব্র্যান্ড' : 'Brands'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => goTo('/cart')}
            aria-current={isCartActive ? 'page' : undefined}
            aria-label={`Open shopping bag with ${cartCount} items`}
            className={`relative flex flex-col items-center justify-center gap-0.5 transition-colors ${
              isCartActive ? 'text-[#232745]' : 'text-[#737894] hover:text-[#1B1E32]'
            }`}
          >
            {isCartActive && (
              <span className="absolute top-0 inset-x-3 h-[2.5px] rounded-b-full bg-[#6268BF]" />
            )}
            <div className="relative">
              <ShoppingBag className={`w-[19px] h-[19px] ${isCartActive ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
              {cartCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#232745] text-white text-[9px] font-bold flex items-center justify-center tabular-nums shadow-xs">
                  {cartCount > 99 ? '99+' : cartCount}
                </span>
              )}
            </div>
            <span className={`text-[10px] leading-none ${isCartActive ? 'font-bold' : 'font-medium'}`}>
              {language === 'bn' ? 'ব্যাগ' : 'Cart'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => goTo('/account')}
            aria-current={isAccountActive ? 'page' : undefined}
            className={`relative flex flex-col items-center justify-center gap-0.5 transition-colors ${
              isAccountActive ? 'text-[#232745]' : 'text-[#737894] hover:text-[#1B1E32]'
            }`}
          >
            {isAccountActive && (
              <span className="absolute top-0 inset-x-3 h-[2.5px] rounded-b-full bg-[#6268BF]" />
            )}
            <User className={`w-[19px] h-[19px] ${isAccountActive ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
            <span className={`text-[10px] leading-none ${isAccountActive ? 'font-bold' : 'font-medium'}`}>
              {language === 'bn' ? 'অ্যাকাউন্ট' : 'Account'}
            </span>
          </button>
        </div>
      </nav>
    </>
  );
};
