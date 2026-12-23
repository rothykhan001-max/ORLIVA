import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useStore } from '../context/StoreContext';
import { TRANSLATIONS } from '../data/i18n';
import { PRODUCT_CATEGORIES } from '../types/orliva';
import { formatBDT, getEffectiveProductPrice } from '../utils/commerce';
import {
  getLocalizedCategoryLabel,
  getLocalizedProductName,
  isProductBengaliTranslationMissing,
} from '../utils/productLocalization';
import { ProductCard } from '../components/ProductCard';

export const CartPage: React.FC = () => {
  const {
    cart,
    products,
    categories,
    getProductStock,
    storeSettings,
    language,
    updateCartQty,
    removeFromCart,
    clearCart,
    navigate,
    pushToast,
  } = useStore();
  const [browseCategory, setBrowseCategory] = useState<string>('All');
  const t = TRANSLATIONS[language];
  const freeShippingThreshold = storeSettings.freeDeliveryThreshold ?? 5000;

  const lineItems = useMemo(() => {
    return cart
      .map((item) => {
        const product = products.find((p) => p.id === item.productId);
        if (!product) return null;
        const availableStock = getProductStock(product.id).availableStock;
        const unitPrice = getEffectiveProductPrice(product);
        const compareAtPrice = Math.max(product.regularPrice, product.sellingPrice);
        return {
          productId: item.productId,
          quantity: item.quantity,
          product,
          unitPrice,
          compareAtPrice,
          availableStock,
          lineSubtotal: unitPrice * item.quantity,
          lineSavings:
            compareAtPrice > unitPrice
              ? (compareAtPrice - unitPrice) * item.quantity
              : 0,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [cart, products, getProductStock]);

  const totalQuantity = useMemo(
    () => lineItems.reduce((sum, item) => sum + item.quantity, 0),
    [lineItems]
  );

  const subtotal = useMemo(
    () => lineItems.reduce((sum, item) => sum + item.lineSubtotal, 0),
    [lineItems]
  );

  const totalSavings = useMemo(
    () => lineItems.reduce((sum, item) => sum + item.lineSavings, 0),
    [lineItems]
  );

  const hasStockIssue = useMemo(
    () => lineItems.some((item) => item.availableStock <= 0 || item.quantity > item.availableStock),
    [lineItems]
  );

  const remainingForFreeShipping = freeShippingThreshold > 0 ? Math.max(0, freeShippingThreshold - subtotal) : 0;
  const progressRatio = freeShippingThreshold > 0 ? Math.min(1, subtotal / freeShippingThreshold) : 0;

  const cartProductIds = useMemo(() => new Set(lineItems.map((i) => i.productId)), [lineItems]);
  const cartCategories = useMemo(() => new Set(lineItems.map((i) => i.product.category)), [lineItems]);

  // Recommended products: live in-stock products not already in the cart
  const recommendedProducts = useMemo(() => {
    const candidates = products.filter(
      (p) => getProductStock(p.id).availableStock > 0 && !cartProductIds.has(p.id)
    );
    const prioritized = [...candidates].sort((a, b) => {
      const aScore =
        (cartCategories.has(a.category) ? 4 : 0) +
        (a.bestSeller ? 3 : 0) +
        (a.featured ? 2 : 0) +
        (a.trending ? 1 : 0);
      const bScore =
        (cartCategories.has(b.category) ? 4 : 0) +
        (b.bestSeller ? 3 : 0) +
        (b.featured ? 2 : 0) +
        (b.trending ? 1 : 0);
      if (bScore !== aScore) return bScore - aScore;
      return b.reviewCount - a.reviewCount;
    });
    return prioritized.slice(0, 6);
  }, [products, getProductStock, cartProductIds, cartCategories]);

  // Active categories for "Shop More Products" quick browser
  const availableCategories = useMemo(() => {
    const activeAdminCats = (categories || [])
      .filter((c) => c.active)
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((c) => c.name);
    const productCats = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));
    const combined = Array.from(new Set([...activeAdminCats, ...productCats, ...PRODUCT_CATEGORIES]));
    return combined.filter((cat) =>
      products.some((p) => p.category === cat && getProductStock(p.id).availableStock > 0)
    );
  }, [categories, products, getProductStock]);

  const shopMoreProducts = useMemo(() => {
    const recommendedIds = new Set(recommendedProducts.map((p) => p.id));
    const pool = products.filter((p) => {
      if (getProductStock(p.id).availableStock <= 0) return false;
      if (browseCategory !== 'All' && p.category !== browseCategory) return false;
      return true;
    });
    if (browseCategory === 'All') {
      const fresh = pool.filter((p) => !recommendedIds.has(p.id));
      return (fresh.length >= 2 ? fresh : pool).slice(0, 8);
    }
    return pool.slice(0, 8);
  }, [products, getProductStock, browseCategory, recommendedProducts]);

  const handleProceedToCheckout = () => {
    if (lineItems.length === 0) {
      pushToast(
        language === 'bn' ? 'আপনার শপিং ব্যাগ খালি।' : 'Your shopping bag is empty.',
        'error'
      );
      return;
    }
    if (hasStockIssue) {
      pushToast(
        language === 'bn'
          ? 'চেকআউটে যাওয়ার আগে অনুগ্রহ করে স্টকের পরিমাণ সামঞ্জস্য করুন।'
          : 'Please adjust out-of-stock or over-limit items before proceeding to checkout.',
        'error'
      );
      return;
    }
    navigate('/checkout');
  };

  return (
    <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 lg:py-12 pb-32 lg:pb-16">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-[#737894] mb-4 lg:mb-6">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="hover:text-[#1B1E32] transition-colors"
        >
          {language === 'bn' ? 'হোম' : 'Home'}
        </button>
        <ChevronRight className="w-3.5 h-3.5 text-[#B4B8CC]" />
        <span className="text-[#1B1E32] font-medium">{t.cartTitle}</span>
      </nav>

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 lg:pb-6 mb-5 lg:mb-8 border-b border-[#E7E1F6]">
        <div>
          <p className="text-[10px] lg:text-xs font-semibold tracking-[0.14em] uppercase text-[#5A60B8] mb-1">
            ORLIVA Curated Bag
          </p>
          <h1 className="font-serif text-2xl sm:text-4xl font-semibold text-[#1B1E32] leading-tight flex items-center gap-2.5">
            <span>{t.cartTitle}</span>
            <span className="text-sm sm:text-lg font-sans font-semibold text-[#5A60B8] bg-[#F3EFFB] px-2.5 py-0.5 rounded-full tabular-nums">
              {totalQuantity} {language === 'bn' ? 'টি পণ্য' : totalQuantity === 1 ? 'item' : 'items'}
            </span>
          </h1>
        </div>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-[#DCD5F2] text-xs sm:text-sm font-medium text-[#1B1E32] hover:bg-[#F3EFFB] hover:border-[#B9B0E6] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#5A60B8]" />
          <span>{language === 'bn' ? 'আরো শপিং করুন' : 'Continue Shopping'}</span>
        </button>
      </div>

      {/* Free Delivery Progress Bar */}
      {lineItems.length > 0 && freeShippingThreshold > 0 && (
        <div className="mb-5 lg:mb-8 rounded-2xl bg-[#F4F1FA] border border-[#E7E1F6] px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="flex items-center justify-between gap-2 text-xs sm:text-sm text-[#1B1E32] font-medium mb-2">
            <span className="inline-flex items-center gap-2">
              <Truck className="w-4 h-4 text-[#6268BF] shrink-0" />
              <span>
                {remainingForFreeShipping > 0
                  ? language === 'bn'
                    ? `ফ্রি ডেলিভারির জন্য আরও ${formatBDT(remainingForFreeShipping, language)} যোগ করুন।`
                    : `Add ${formatBDT(remainingForFreeShipping, language)} more for complimentary nationwide delivery.`
                  : language === 'bn'
                    ? 'অভিনন্দন! সারা বাংলাদেশে ফ্রি স্ট্যান্ডার্ড ডেলিভারি আনলক হয়েছে।'
                    : 'Complimentary standard delivery unlocked across Bangladesh.'}
              </span>
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[#5A60B8] shrink-0">
              {Math.round(progressRatio * 100)}%
            </span>
          </div>
          <div className="h-1.5 w-full bg-[#DFD9F2] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#6268BF] origin-left transition-transform duration-300 ease-out"
              style={{ transform: `scaleX(${progressRatio})` }}
            />
          </div>
        </div>
      )}

      {/* Main Cart Content */}
      {lineItems.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#ECE7F7] px-5 py-12 sm:py-16 text-center shadow-[0_12px_34px_rgba(35,39,69,0.04)] mb-10 lg:mb-14">
          <div className="w-16 h-16 rounded-2xl bg-[#F3EFFB] text-[#6268BF] flex items-center justify-center mx-auto mb-4">
            <ShoppingBag className="w-8 h-8" />
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1B1E32]">
            {t.emptyCart}
          </h2>
          <p className="text-xs sm:text-sm text-[#4B506B] max-w-md mx-auto mt-2 leading-relaxed">
            {language === 'bn'
              ? 'আপনার শপিং ব্যাগে এখনো কোনো পণ্য যোগ করা হয়নি। নিচের পছন্দের পণ্যগুলো দেখুন বা সম্পূর্ণ ক্যাটালগ ঘুরে আসুন।'
              : 'Your shopping bag is currently empty. Explore our authentic skincare and beauty formulations below or visit the full catalog.'}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="inline-flex items-center gap-2 px-6 py-3 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] transition-colors shadow-[0_10px_24px_rgba(35,39,69,0.16)]"
            >
              <span>{language === 'bn' ? 'শপিং শুরু করুন' : 'Continue Shopping'}</span>
              <ArrowRight className="w-4 h-4 text-[#D9D6F7]" />
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start mb-12 lg:mb-16">
          {/* Left Column: Cart Items */}
          <div className="lg:col-span-8 space-y-3 sm:space-y-4">
            <AnimatePresence initial={false}>
              {lineItems.map((item) => {
                const { product, quantity, availableStock, lineSubtotal, unitPrice, compareAtPrice } = item;
                const localizedName = getLocalizedProductName(product, language);
                const isOutOfStock = availableStock <= 0;
                const exceedsStock = !isOutOfStock && quantity > availableStock;
                const atMaxStock = !isOutOfStock && quantity >= availableStock;
                const hasDiscount = compareAtPrice > unitPrice;

                return (
                  <motion.div
                    key={product.id}
                    layout
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                    transition={{ duration: 0.22 }}
                    className={`bg-white rounded-2xl lg:rounded-3xl border p-3 sm:p-5 shadow-[0_6px_22px_rgba(35,39,69,0.04)] ${
                      isOutOfStock || exceedsStock ? 'border-rose-300 bg-rose-50/20' : 'border-[#ECE7F7]'
                    }`}
                  >
                    <div className="flex gap-3 sm:gap-5">
                      {/* Product Image */}
                      <a
                        href={`/product/${product.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(`/product/${product.id}`);
                        }}
                        className="w-20 h-20 sm:w-28 sm:h-28 rounded-xl sm:rounded-2xl bg-[#F7F5FC] border border-[#ECE7F7] p-1.5 sm:p-2 shrink-0 flex items-center justify-center overflow-hidden"
                      >
                        <img
                          src={product.mainImageUrl || product.imageUrl}
                          alt={localizedName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                      </a>

                      {/* Details + Controls */}
                      <div className="flex-1 min-w-0 flex flex-col">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[10px] sm:text-xs font-medium text-[#5A60B8] truncate">
                              {product.brand}
                              {product.size ? ` · ${product.size}` : ''}
                            </p>
                            <a
                              href={`/product/${product.id}`}
                              onClick={(e) => {
                                e.preventDefault();
                                navigate(`/product/${product.id}`);
                              }}
                              className="font-serif text-base sm:text-xl font-semibold text-[#1B1E32] hover:text-[#5A60B8] leading-snug line-clamp-2 transition-colors mt-0.5 block"
                            >
                              {localizedName}
                            </a>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeFromCart(product.id)}
                            aria-label={`Remove ${localizedName} from bag`}
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-full text-xs text-[#737894] hover:text-rose-700 hover:bg-rose-50 transition-colors shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span className="hidden sm:inline font-medium">
                              {language === 'bn' ? 'মুছুন' : 'Remove'}
                            </span>
                          </button>
                        </div>

                        {language === 'bn' && isProductBengaliTranslationMissing(product) && (
                          <p className="text-[10px] text-amber-800 font-medium mt-0.5">
                            বাংলা অনুবাদ প্রয়োজন
                          </p>
                        )}

                        {/* Unit Price & Live Stock Badge */}
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1.5 text-xs tabular-nums">
                          <span className="font-semibold text-[#1B1E32]">
                            {formatBDT(unitPrice, language)}
                          </span>
                          {hasDiscount && (
                            <span className="text-[#737894] line-through">
                              {formatBDT(compareAtPrice, language)}
                            </span>
                          )}
                          <span aria-hidden="true" className="text-[#D4CEE8]">
                            |
                          </span>
                          {isOutOfStock ? (
                            <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {language === 'bn' ? 'স্টক শেষ' : 'Out of Stock'}
                            </span>
                          ) : exceedsStock ? (
                            <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {language === 'bn'
                                ? `মাত্র ${availableStock}টি স্টকে আছে`
                                : `Only ${availableStock} left in stock`}
                            </span>
                          ) : availableStock <= product.minStockAlert ? (
                            <span className="text-amber-700 font-medium">
                              {language === 'bn'
                                ? `মাত্র ${availableStock}টি বাকি`
                                : `Only ${availableStock} left`}
                            </span>
                          ) : (
                            <span className="text-emerald-700 font-medium">
                              {language === 'bn' ? 'স্টকে আছে' : 'In Stock'}
                            </span>
                          )}
                        </div>

                        {exceedsStock && (
                          <button
                            type="button"
                            onClick={() => updateCartQty(product.id, availableStock)}
                            className="self-start mt-1.5 text-[11px] font-semibold text-[#5A60B8] underline hover:text-[#1B1E32]"
                          >
                            {language === 'bn'
                              ? `পরিমাণ ${availableStock}টি করুন`
                              : `Adjust quantity to ${availableStock}`}
                          </button>
                        )}

                        {/* Quantity Controls + Line Subtotal */}
                        <div className="mt-3 pt-2.5 border-t border-[#F2EEF9] flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <div className="inline-flex items-center border border-[#DDD6F3] rounded-full bg-[#FBF9FE]">
                              <button
                                type="button"
                                onClick={() => updateCartQty(product.id, quantity - 1)}
                                aria-label={`Decrease quantity of ${localizedName}`}
                                className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center text-[#1B1E32] hover:bg-[#F3EFFB] rounded-l-full transition-colors"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="min-w-[28px] text-center text-xs sm:text-sm font-mono font-semibold tabular-nums text-[#1B1E32]">
                                {quantity}
                              </span>
                              <button
                                type="button"
                                disabled={isOutOfStock || atMaxStock}
                                onClick={() => updateCartQty(product.id, quantity + 1)}
                                aria-label={`Increase quantity of ${localizedName}`}
                                title={
                                  atMaxStock
                                    ? `Maximum available stock (${availableStock}) reached`
                                    : 'Increase quantity'
                                }
                                className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center text-[#1B1E32] hover:bg-[#F3EFFB] rounded-r-full disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {atMaxStock && !isOutOfStock && (
                              <span className="hidden sm:inline text-[11px] text-[#737894]">
                                {language === 'bn' ? 'সর্বোচ্চ স্টক' : 'Max stock'}
                              </span>
                            )}
                          </div>

                          <div className="text-right tabular-nums">
                            <p className="text-[10px] uppercase tracking-wider text-[#737894]">
                              {language === 'bn' ? 'সাবটোটাল' : 'Subtotal'}
                            </p>
                            <p className="text-sm sm:text-lg font-bold text-[#1B1E32]">
                              {formatBDT(lineSubtotal, language)}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>

            {/* Bottom Utility Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#5A60B8] hover:text-[#1B1E32] transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{language === 'bn' ? 'আরো পণ্য দেখুন' : 'Continue Shopping'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  clearCart();
                  pushToast(
                    language === 'bn' ? 'আপনার ব্যাগ খালি করা হয়েছে।' : 'Your bag has been cleared.',
                    'info'
                  );
                }}
                className="text-xs font-medium text-[#737894] hover:text-rose-700 transition-colors"
              >
                {language === 'bn' ? 'ব্যাগ খালি করুন' : 'Clear Bag'}
              </button>
            </div>
          </div>

          {/* Right Column: Order Summary */}
          <aside className="lg:col-span-4 lg:sticky lg:top-24">
            <div className="bg-white rounded-2xl lg:rounded-3xl border border-[#E7E1F6] p-5 sm:p-6 shadow-[0_14px_38px_rgba(35,39,69,0.06)] space-y-4">
              <h2 className="font-serif text-2xl font-semibold text-[#1B1E32] pb-3 border-b border-[#EFEBF8]">
                {language === 'bn' ? 'অর্ডার সারাংশ' : 'Order Summary'}
              </h2>

              <div className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between text-[#4B506B]">
                  <span>{language === 'bn' ? 'মোট পণ্যের সংখ্যা' : 'Total Items'}</span>
                  <span className="font-semibold text-[#1B1E32] tabular-nums">
                    {totalQuantity} {language === 'bn' ? 'টি' : totalQuantity === 1 ? 'unit' : 'units'}
                  </span>
                </div>

                <div className="flex items-center justify-between text-[#4B506B]">
                  <span>{t.subtotal}</span>
                  <span className="font-semibold text-[#1B1E32] tabular-nums">
                    {formatBDT(subtotal, language)}
                  </span>
                </div>

                {totalSavings > 0 && (
                  <div className="flex items-center justify-between text-emerald-700 text-xs sm:text-sm font-medium">
                    <span>{language === 'bn' ? 'মোট সাশ্রয়' : 'You Save'}</span>
                    <span className="tabular-nums">- {formatBDT(totalSavings, language)}</span>
                  </div>
                )}

                <div className="flex items-center justify-between text-[#4B506B] text-xs sm:text-sm">
                  <span>{language === 'bn' ? 'ডেলিভারি চার্জ' : 'Delivery'}</span>
                  <span className="text-[#5A60B8] font-medium">
                    {freeShippingThreshold > 0 && remainingForFreeShipping === 0
                      ? language === 'bn'
                        ? 'ফ্রি'
                        : 'Free'
                      : language === 'bn'
                        ? 'চেকআউটে হিসাব হবে'
                        : 'Calculated at checkout'}
                  </span>
                </div>
              </div>

              <div className="pt-3.5 border-t border-[#EFEBF8] flex items-baseline justify-between">
                <span className="text-sm font-semibold text-[#1B1E32]">
                  {language === 'bn' ? 'মোট মূল্য' : 'Estimated Total'}
                </span>
                <span className="text-2xl font-bold text-[#1B1E32] tabular-nums">
                  {formatBDT(subtotal, language)}
                </span>
              </div>

              {hasStockIssue && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {language === 'bn'
                      ? 'আপনার ব্যাগের কিছু পণ্যের স্টক পরিবর্তন হয়েছে। চেকআউটে যাওয়ার আগে পরিমাণ ঠিক করুন।'
                      : 'One or more items exceed available stock. Please adjust quantities before checkout.'}
                  </span>
                </div>
              )}

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={hasStockIssue || lineItems.length === 0}
                  onClick={handleProceedToCheckout}
                  className="group w-full py-3.5 px-6 bg-[#232745] text-white text-sm font-semibold rounded-full hover:bg-[#161930] active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed transition-all inline-flex items-center justify-center gap-2 shadow-[0_10px_26px_rgba(35,39,69,0.16)]"
                >
                  <span>{t.proceedToCheckout}</span>
                  <ArrowRight className="w-4 h-4 text-[#D9D6F7] transition-transform duration-200 group-hover:translate-x-0.5" />
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/shop')}
                  className="w-full py-2.5 px-5 bg-[#F4F1FA] text-[#1B1E32] text-xs sm:text-sm font-semibold rounded-full hover:bg-[#EAE4F8] transition-colors"
                >
                  {language === 'bn' ? 'আরো পণ্য যোগ করুন' : 'Continue Shopping'}
                </button>
              </div>

              <div className="pt-3 border-t border-[#F1ECFA] space-y-2 text-[11px] text-[#737894]">
                <p className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#6268BF] shrink-0" />
                  <span>
                    {language === 'bn'
                      ? '১০০% আসল পণ্য · ক্যাশ অন ডেলিভারি, বিকাশ ও নগদ'
                      : '100% Authentic · Cash on Delivery, bKash & Nagad'}
                  </span>
                </p>
                <p>
                  {language === 'bn'
                    ? 'কুপন কোড (ORLIVA10, GLOW300, FREEDEL) চেকআউট পেজে ব্যবহার করতে পারবেন।'
                    : 'Apply promo codes (ORLIVA10, GLOW300, FREEDEL) on the checkout page.'}
                </p>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* ================================================================= */}
      {/* RECOMMENDED PRODUCTS — ADD MORE WITHOUT LEAVING CART              */}
      {/* ================================================================= */}
      {recommendedProducts.length > 0 && (
        <section className="pt-8 lg:pt-12 border-t border-[#E7E1F6] mb-10 lg:mb-14">
          <div className="flex items-end justify-between gap-3 mb-4 lg:mb-7">
            <div>
              <p className="text-[10px] lg:text-xs font-semibold tracking-[0.14em] uppercase text-[#5A60B8] mb-1 inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{language === 'bn' ? 'আপনার ব্যাগের সাথে মানানসই' : 'Recommended For You'}</span>
              </p>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1B1E32]">
                {language === 'bn' ? 'আপনার পছন্দের আরও পণ্য' : 'Recommended Products'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="text-xs sm:text-sm font-semibold text-[#5A60B8] hover:text-[#1B1E32] inline-flex items-center gap-1 shrink-0"
            >
              <span>{language === 'bn' ? 'সব দেখুন' : 'View All'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-3 lg:gap-7">
            {recommendedProducts.map((product) => (
              <ProductCard
                key={`cart-rec-${product.id}`}
                product={product}
                redirectToCartOnAdd={false}
              />
            ))}
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* SHOP MORE PRODUCTS — BROWSE & ADD DIRECTLY FROM CART PAGE         */}
      {/* ================================================================= */}
      {shopMoreProducts.length > 0 && (
        <section className="pt-8 lg:pt-12 border-t border-[#E7E1F6]">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-4 lg:mb-6">
            <div>
              <p className="text-[10px] lg:text-xs font-semibold tracking-[0.14em] uppercase text-[#5A60B8] mb-1">
                {language === 'bn' ? 'আরো শপিং করুন' : 'Build Your Ritual'}
              </p>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1B1E32]">
                {language === 'bn' ? 'আরো পণ্য দেখুন ও ব্যাগে যোগ করুন' : 'Shop More Products'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="self-start sm:self-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white border border-[#DCD5F2] text-xs font-semibold text-[#1B1E32] hover:bg-[#232745] hover:text-white hover:border-[#232745] transition-colors"
            >
              <span>{language === 'bn' ? 'সম্পূর্ণ ক্যাটালগ' : 'Browse Full Catalog'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {availableCategories.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-3 mb-4">
              <button
                type="button"
                onClick={() => setBrowseCategory('All')}
                className={`px-3 py-1.5 text-[11px] lg:text-xs font-medium rounded-full whitespace-nowrap shrink-0 transition-colors ${
                  browseCategory === 'All'
                    ? 'bg-[#232745] text-white'
                    : 'bg-[#F3EFFB] text-[#4B506B] hover:bg-[#E7E1F6]'
                }`}
              >
                {t.allCategories}
              </button>
              {availableCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setBrowseCategory(cat)}
                  className={`px-3 py-1.5 text-[11px] lg:text-xs font-medium rounded-full whitespace-nowrap shrink-0 transition-colors ${
                    browseCategory === cat
                      ? 'bg-[#232745] text-white'
                      : 'bg-[#F3EFFB] text-[#4B506B] hover:bg-[#E7E1F6]'
                  }`}
                >
                  {getLocalizedCategoryLabel(cat, language)}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-3 lg:gap-7">
            {shopMoreProducts.map((product) => (
              <ProductCard
                key={`cart-more-${product.id}`}
                product={product}
                redirectToCartOnAdd={false}
              />
            ))}
          </div>
        </section>
      )}

      {/* Mobile Sticky Checkout Summary Bar (above MobileBottomNav) */}
      {lineItems.length > 0 && (
        <div className="lg:hidden fixed inset-x-0 bottom-[calc(58px+env(safe-area-inset-bottom,0px))] z-30 bg-white/96 backdrop-blur-md border-t border-[#E7E1F6] px-3.5 py-2 flex items-center justify-between gap-3 shadow-[0_-6px_20px_rgba(35,39,69,0.08)] no-print">
          <div className="min-w-0 tabular-nums">
            <div className="text-[10px] text-[#737894]">
              {totalQuantity} {language === 'bn' ? 'টি পণ্য · মোট' : totalQuantity === 1 ? 'item · Total' : 'items · Total'}
            </div>
            <div className="text-sm font-bold text-[#1B1E32] leading-tight">
              {formatBDT(subtotal, language)}
            </div>
          </div>
          <button
            type="button"
            disabled={hasStockIssue}
            onClick={handleProceedToCheckout}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#232745] text-white text-xs font-semibold rounded-full disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <span>{t.proceedToCheckout}</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#D9D6F7]" />
          </button>
        </div>
      )}
    </main>
  );
};
