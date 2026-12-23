import React, { useEffect, useState } from 'react';
import { Minus, Plus, ShoppingBag, Star, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useStore } from '../context/StoreContext';
import { TRANSLATIONS } from '../data/i18n';
import { formatBDT, getEffectiveProductPrice } from '../utils/commerce';
import {
  getLocalizedCategoryLabel,
  getLocalizedProductDescription,
  getLocalizedProductName,
  getLocalizedProductTags,
  getLocalizedProductTitle,
  isProductBengaliTranslationMissing,
} from '../utils/productLocalization';

export const QuickViewModal: React.FC = () => {
  const { quickViewProductId, setQuickViewProductId, products, getProductStock, language, addToCart, navigate } = useStore();
  const [qty, setQty] = useState(1);
  const t = TRANSLATIONS[language];

  const product = quickViewProductId ? products.find((p) => p.id === quickViewProductId) : null;
  const effectivePrice = product ? getEffectiveProductPrice(product) : 0;
  const compareAtPrice = product ? Math.max(product.regularPrice, product.sellingPrice) : 0;
  const availableStock = product ? getProductStock(product.id).availableStock : 0;
  const displayName = product ? getLocalizedProductName(product, language) : '';
  const displayTitle = product ? getLocalizedProductTitle(product, language) : '';
  const displayTags = product ? getLocalizedProductTags(product, language) : [];
  const displayDescription = product ? getLocalizedProductDescription(product, language) : '';
  const missingBnTranslation = product ? language === 'bn' && isProductBengaliTranslationMissing(product) : false;

  useEffect(() => {
    setQty(1);
  }, [quickViewProductId]);

  useEffect(() => {
    if (!quickViewProductId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuickViewProductId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickViewProductId, setQuickViewProductId]);

  return (
    <AnimatePresence>
      {product && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={() => setQuickViewProductId(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B1E32]/40 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Quick view ${displayName}`}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-3xl w-full overflow-hidden shadow-2xl border border-[#E7E1F6] grid grid-cols-1 md:grid-cols-2"
          >
            <div className="bg-[#F4F1FA] aspect-[4/3] md:aspect-auto">
              <img
                src={product.imageUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="p-6 md:p-8 flex flex-col">
              <div className="flex items-start justify-between gap-4 mb-2">
                <span className="text-xs font-medium text-[#5A60B8]">
                  {product.brand} · {getLocalizedCategoryLabel(product.category, language)} · {product.countryOfOrigin}
                </span>
                <button
                  type="button"
                  onClick={() => setQuickViewProductId(null)}
                  aria-label="Close quick view"
                  className="p-1.5 rounded-full text-[#737894] hover:bg-[#F3EFFB] hover:text-[#1B1E32] transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1B1E32] leading-snug mb-1.5">
                {displayName}
              </h2>

              {displayTitle && displayTitle.toLowerCase() !== displayName.toLowerCase() && (
                <p className="text-xs font-medium text-[#5A60B8] mb-2">{displayTitle}</p>
              )}

              {missingBnTranslation && (
                <p className="text-xs font-medium text-amber-800 bg-amber-50/80 border border-amber-700/20 rounded-xl px-2.5 py-1.5 mb-2.5">
                  বাংলা অনুবাদ প্রয়োজন — এই পণ্যের মূল ইংরেজি তথ্য দেখানো হচ্ছে।
                </p>
              )}

              <div className="flex items-center gap-2 text-xs text-[#4B506B] mb-4 tabular-nums">
                <Star className="w-4 h-4 text-[#6268BF] fill-[#6268BF]" />
                <span>{product.rating.toFixed(1)}</span>
                <span aria-hidden="true">·</span>
                <span>{product.reviewCount} {t.reviewsWord}</span>
                <span aria-hidden="true">·</span>
                <span>{product.size}</span>
              </div>

              <p className="text-sm text-[#4B506B] leading-relaxed mb-4 line-clamp-4">
                {displayDescription}
              </p>

              {displayTags.length > 0 && (
                <p className="text-[11px] font-medium text-[#5A60B8] mb-4">
                  {displayTags.join(' · ')}
                </p>
              )}

              <div className="text-2xl font-semibold tabular-nums text-[#1B1E32] mb-6">
                {formatBDT(effectivePrice, language)}
                {compareAtPrice > effectivePrice && (
                  <span className="ml-3 text-sm text-[#737894] line-through font-normal">
                    {formatBDT(compareAtPrice, language)}
                  </span>
                )}
              </div>

              <div className="mt-auto space-y-3">
                <div className="flex items-center gap-3">
                  <div className="inline-flex items-center border border-[#DDD6F3] rounded-full bg-[#FBF9FE] h-11">
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                      aria-label="Decrease quantity"
                      className="px-3 h-full text-[#1B1E32] hover:bg-[#F3EFFB] rounded-l-full"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-3 font-mono text-xs tabular-nums font-medium">{qty}</span>
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.min(Math.max(1, availableStock), q + 1))}
                      aria-label="Increase quantity"
                      className="px-3 h-full text-[#1B1E32] hover:bg-[#F3EFFB] rounded-r-full"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={availableStock <= 0}
                    onClick={() => {
                      const added = addToCart(product.id, qty);
                      if (added) {
                        setQuickViewProductId(null);
                        navigate('/cart');
                      }
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-5 h-11 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] disabled:opacity-40 transition-colors"
                  >
                    <ShoppingBag className="w-4 h-4 text-[#D9D6F7]" />
                    <span>{t.addToCart}</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={availableStock <= 0}
                    onClick={() => {
                      const added = addToCart(product.id, qty);
                      if (added) {
                        setQuickViewProductId(null);
                        navigate('/checkout');
                      }
                    }}
                    className="py-2.5 px-4 bg-[#ECE7FA] text-[#1B1E32] text-xs font-semibold rounded-full hover:bg-[#DFD7F6] disabled:opacity-40 transition-colors"
                  >
                    {t.buyNow}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickViewProductId(null);
                      navigate(`/product/${product.id}`);
                    }}
                    className="py-2.5 px-4 border border-[#DDD6F3] text-[#1B1E32] text-xs font-medium rounded-full hover:bg-[#F3EFFB] transition-colors"
                  >
                    {t.fullDetails}
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
