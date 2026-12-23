import React, { useEffect, useRef, useState } from 'react';
import { Check, Eye, Heart, ShoppingBag, Star } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { TRANSLATIONS } from '../data/i18n';
import type { Product } from '../types/orliva';
import { formatBDT, getEffectiveProductPrice } from '../utils/commerce';
import {
  getLocalizedProductName,
  getLocalizedProductShortDescription,
  getLocalizedProductTitle,
  isProductBengaliTranslationMissing,
} from '../utils/productLocalization';

interface ProductCardProps {
  product: Product;
  compact?: boolean;
  redirectToCartOnAdd?: boolean;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  compact = false,
  redirectToCartOnAdd = true,
}) => {
  const {
    language,
    navigate,
    addToCart,
    setCartOpen,
    wishlist,
    toggleWishlist,
    setQuickViewProductId,
    getProductStock,
  } = useStore();
  const [imgError, setImgError] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const timerRef = useRef<number | null>(null);
  const addLockRef = useRef(false);
  const t = TRANSLATIONS[language];

  useEffect(() => {
    setImgError(false);
  }, [product.id, product.imageUrl]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const isWishlisted = wishlist.includes(product.id);
  const effectivePrice = getEffectiveProductPrice(product);
  const compareAtPrice = Math.max(product.regularPrice, product.sellingPrice);
  const discountPct =
    compareAtPrice > effectivePrice
      ? Math.round(((compareAtPrice - effectivePrice) / compareAtPrice) * 100)
      : 0;
  const displayName = getLocalizedProductName(product, language);
  const displayTitle = getLocalizedProductTitle(product, language);
  const shortSummary = getLocalizedProductShortDescription(product, language);
  const missingBnTranslation = language === 'bn' && isProductBengaliTranslationMissing(product);

  const availableStock = getProductStock(product.id).availableStock;
  const isOutOfStock = availableStock <= 0;
  const isLowStock = availableStock > 0 && availableStock <= product.minStockAlert;

  const stockLabel = isOutOfStock
    ? t.outOfStock
    : isLowStock
      ? `${t.lowStock} (${availableStock})`
      : t.inStock;

  // Single concise compact badge on mobile (max 1 badge — never a cluttered cluster)
  const mobileBadge = isOutOfStock
    ? { label: language === 'bn' ? 'স্টক শেষ' : 'Sold Out', tone: 'bg-[#1B1E32]/85 text-white' }
    : discountPct >= 5
      ? { label: `-${discountPct}%`, tone: 'bg-[#6268BF] text-white' }
      : isLowStock
        ? { label: language === 'bn' ? 'সীমিত স্টক' : 'Low Stock', tone: 'bg-amber-600 text-white' }
        : product.newArrival
          ? { label: language === 'bn' ? 'নতুন' : 'New', tone: 'bg-[#232745] text-white' }
          : null;

  const handleOpenProduct = (e: React.MouseEvent) => {
    e.preventDefault();
    navigate(`/product/${product.id}`);
  };

  const handleAddToCart = () => {
    if (addLockRef.current || isOutOfStock) return;
    addLockRef.current = true;
    window.setTimeout(() => {
      addLockRef.current = false;
    }, 400);

    const added = addToCart(product.id, 1);
    if (!added) return;

    if (redirectToCartOnAdd) {
      setCartOpen(false);
      navigate('/cart');
      return;
    }

    setJustAdded(true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setJustAdded(false), 1200);
  };

  return (
    <article
      className={`group min-w-0 bg-white border border-[#ECE7F7] overflow-hidden flex flex-col transition-all duration-300 lg:hover:-translate-y-1 hover:border-[#CBC2EC] hover:shadow-[0_12px_28px_rgba(35,39,69,0.07)] lg:hover:shadow-[0_22px_48px_rgba(35,39,69,0.08)] ${
        compact ? 'rounded-2xl' : 'rounded-2xl lg:rounded-3xl'
      }`}
    >
      {/* Mobile: Compact 1:1 stage with object-contain so packaging is never cropped/oversized.
          Desktop (lg+): Exact preserved 4:3 studio product stage. */}
      <div
        className={`relative overflow-hidden bg-[#F7F5FC] lg:bg-[#F4F1FA] ${
          compact ? 'aspect-square' : 'aspect-square lg:aspect-[4/3]'
        }`}
      >
        <a
          href={`/product/${product.id}`}
          onClick={handleOpenProduct}
          aria-label={`View details for ${displayName}`}
          className="block w-full h-full"
        >
          {!imgError && product.imageUrl ? (
            <img
              src={product.imageUrl}
              alt={displayName}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className={
                compact
                  ? 'w-full h-full object-contain p-2 sm:p-2.5 transition-transform duration-300 ease-out group-hover:scale-[1.03]'
                  : 'w-full h-full object-contain p-2 sm:p-2.5 lg:p-0 lg:object-cover transition-transform duration-500 ease-out group-hover:scale-[1.045]'
              }
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-3 lg:p-6 text-center bg-gradient-to-br from-[#F4F1FA] via-[#FBF9FE] to-[#EAF2FD]">
              <span className="font-serif text-sm lg:text-xl text-[#1B1E32] line-clamp-1">{product.brand}</span>
              <span className="text-[11px] lg:text-xs text-[#4B506B] mt-1 line-clamp-2">{displayName}</span>
            </div>
          )}
          <div
            aria-hidden="true"
            className="hidden lg:block pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#232745]/12 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300"
          />
        </a>

        {/* Single compact mobile badge (Sale / New / Low Stock) */}
        {mobileBadge && (
          <span
            className={`lg:hidden pointer-events-none absolute top-2 left-2 px-1.5 py-0.5 rounded-md text-[10px] font-semibold tracking-tight leading-none shadow-xs ${mobileBadge.tone}`}
          >
            {mobileBadge.label}
          </span>
        )}

        {/* Corner interactive affordances (compact wishlist on mobile, full wishlist + quick view on desktop) */}
        <div
          className={`absolute flex flex-col ${
            compact ? 'top-1.5 right-1.5 gap-1' : 'top-1.5 right-1.5 lg:top-3.5 lg:right-3.5 gap-1 lg:gap-2'
          }`}
        >
          <button
            type="button"
            onClick={() => toggleWishlist(product.id)}
            aria-label={isWishlisted ? `Remove ${displayName} from wishlist` : `Save ${displayName} to wishlist`}
            aria-pressed={isWishlisted}
            className={`rounded-full flex items-center justify-center backdrop-blur-md shadow-[0_3px_10px_rgba(27,30,50,0.08)] transition-all duration-200 active:scale-95 ${
              compact ? 'w-7 h-7' : 'w-7 h-7 lg:w-9 lg:h-9'
            } ${
              isWishlisted
                ? 'bg-[#232745] text-[#D9D6F7]'
                : 'bg-white/92 text-[#1B1E32] hover:bg-[#232745] hover:text-white'
            }`}
          >
            <Heart className={`${compact ? 'w-3.5 h-3.5' : 'w-3.5 h-3.5 lg:w-4 lg:h-4'} ${isWishlisted ? 'fill-current' : ''}`} />
          </button>
          {!compact && (
            <button
              type="button"
              onClick={() => setQuickViewProductId(product.id)}
              aria-label={`Quick view ${displayName}`}
              className="hidden lg:flex w-9 h-9 rounded-full bg-white/92 backdrop-blur-md shadow-[0_4px_14px_rgba(27,30,50,0.08)] text-[#1B1E32] hover:bg-[#232745] hover:text-white items-center justify-center transition-all duration-200 active:scale-95"
            >
              <Eye className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Product Details */}
      <div
        className={`flex flex-col flex-1 min-w-0 ${
          compact ? 'p-2.5 sm:p-3' : 'p-2.5 sm:p-3 lg:p-6'
        }`}
      >
        {/* Brand & Rating row */}
        <div
          className={`flex items-center justify-between gap-1.5 text-[#737894] ${
            compact ? 'text-[10px] mb-1' : 'text-[10px] sm:text-[11px] lg:text-xs mb-1 lg:mb-1.5'
          }`}
        >
          <span className="truncate font-medium text-[#5A60B8]">{product.brand}</span>
          <span className="inline-flex items-center gap-0.5 lg:gap-1 tabular-nums shrink-0 text-[#4B506B]">
            <Star className="w-2.5 h-2.5 lg:w-3.5 lg:h-3.5 text-[#6268BF] fill-[#6268BF]" />
            <span className="font-medium text-[#1B1E32]">{product.rating.toFixed(1)}</span>
            <span className={compact ? 'hidden' : 'hidden lg:inline text-[#737894]'}>({product.reviewCount})</span>
          </span>
        </div>

        {/* Product Name — strictly max 2 lines on mobile, editorial serif on desktop */}
        <h3
          className={`font-sans font-semibold text-[#1B1E32] leading-snug ${
            compact
              ? 'text-[12px] sm:text-[13px] min-h-[2.15rem] mb-1'
              : 'text-[12.5px] sm:text-[13px] min-h-[2.2rem] mb-1 lg:font-serif lg:text-[1.32rem] lg:min-h-0'
          }`}
        >
          <a
            href={`/product/${product.id}`}
            onClick={handleOpenProduct}
            className="hover:text-[#5A60B8] transition-colors line-clamp-2"
          >
            {displayName}
          </a>
        </h3>

        {/* Desktop-only extended editorial details */}
        {!compact && displayTitle && displayTitle.toLowerCase() !== displayName.toLowerCase() && (
          <p className="hidden lg:block text-[11px] font-medium text-[#5A60B8] truncate mb-1">
            {displayTitle}
          </p>
        )}

        {!compact && missingBnTranslation && (
          <p className="hidden lg:block text-[11px] font-medium text-amber-800/90 mb-1.5">
            বাংলা অনুবাদ প্রয়োজন (ইংরেজি নাম দেখানো হচ্ছে)
          </p>
        )}

        {!compact && shortSummary && (
          <p className="hidden lg:block text-xs text-[#4B506B] line-clamp-2 leading-relaxed mb-3">
            {shortSummary}
          </p>
        )}

        {/* Desktop metadata strip */}
        {!compact && (
          <div className="hidden lg:flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#737894] mb-5">
            <span>{product.size}</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                isOutOfStock
                  ? 'text-rose-700 font-medium'
                  : isLowStock
                    ? 'text-amber-700 font-medium'
                    : 'text-[#4B506B]'
              }
            >
              {stockLabel}
            </span>
            {discountPct > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#5A60B8] font-semibold">
                  {t.saveWord} {discountPct}%
                </span>
              </>
            )}
          </div>
        )}

        {/* Mobile/Compact size + subtle stock line */}
        <div
          className={`${compact ? 'flex' : 'flex lg:hidden'} items-center gap-1.5 text-[10px] text-[#737894] mb-1.5 truncate`}
        >
          {product.size && <span className="truncate">{product.size}</span>}
          {product.size && isLowStock && <span aria-hidden="true">·</span>}
          {isLowStock && (
            <span className="text-amber-700 font-medium shrink-0">
              {language === 'bn' ? `বাকি ${availableStock}টি` : `${availableStock} left`}
            </span>
          )}
        </div>

        {/* Mobile/Compact stacked Price + Compact Add to Cart Button */}
        <div className={`${compact ? 'flex' : 'flex lg:hidden'} flex-col mt-auto pt-1.5 border-t border-[#F2EEF9]`}>
          <div className="flex items-baseline flex-wrap gap-x-1.5 gap-y-0.5 tabular-nums mb-2">
            <span className="text-[13.5px] sm:text-sm font-bold text-[#1B1E32] leading-tight">
              {formatBDT(effectivePrice, language)}
            </span>
            {discountPct > 0 && (
              <span className="text-[10.5px] text-[#737894] line-through leading-tight">
                {formatBDT(compareAtPrice, language)}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={isOutOfStock}
            onClick={handleAddToCart}
            aria-label={`Add ${displayName} to bag`}
            className={`w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold rounded-xl transition-all duration-200 whitespace-nowrap min-h-[34px] active:scale-[0.97] ${
              isOutOfStock
                ? 'bg-[#F3EFFB] text-[#737894] cursor-not-allowed'
                : justAdded
                  ? 'bg-[#6268BF] text-white'
                  : 'bg-[#232745] text-white hover:bg-[#161930]'
            }`}
          >
            {justAdded ? (
              <>
                <Check className="w-3 h-3 shrink-0" />
                <span>{language === 'bn' ? 'যোগ হয়েছে' : 'Added'}</span>
              </>
            ) : (
              <>
                <ShoppingBag className="w-3 h-3 text-[#D9D6F7] shrink-0" />
                <span className="truncate">{isOutOfStock ? t.outOfStock : t.addToCart}</span>
              </>
            )}
          </button>
        </div>

        {/* Desktop (lg+) Preserved Side-by-Side Price & Rounded CTA */}
        {!compact && (
          <div className="hidden lg:flex mt-auto pt-4 border-t border-[#EFEBF8] items-center justify-between gap-3">
            <div className="tabular-nums">
              <div className="text-lg font-semibold text-[#1B1E32] leading-tight">
                {formatBDT(effectivePrice, language)}
              </div>
              {discountPct > 0 && (
                <div className="text-xs text-[#737894] line-through mt-0.5">
                  {formatBDT(compareAtPrice, language)}
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={isOutOfStock}
              onClick={handleAddToCart}
              aria-label={`Add ${displayName} to bag`}
              className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-full transition-all duration-200 whitespace-nowrap shrink-0 min-h-[40px] active:scale-[0.97] ${
                isOutOfStock
                  ? 'bg-[#F3EFFB] text-[#737894] cursor-not-allowed'
                  : justAdded
                    ? 'bg-[#6268BF] text-white font-semibold'
                    : 'bg-[#232745] text-white hover:bg-[#161930]'
              }`}
            >
              {justAdded ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'যোগ হয়েছে' : 'Added'}</span>
                </>
              ) : (
                <>
                  <ShoppingBag className="w-3.5 h-3.5 text-[#D9D6F7]" />
                  <span>{isOutOfStock ? t.outOfStock : t.addToCart}</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </article>
  );
};
