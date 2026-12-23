import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Heart,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Star,
  Truck,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useStore } from '../context/StoreContext';
import { TRANSLATIONS } from '../data/i18n';
import { formatBDT, getEffectiveProductPrice } from '../utils/commerce';
import { ProductCard } from '../components/ProductCard';
import {
  getLocalizedCategoryLabel,
  getLocalizedIngredientBenefits,
  getLocalizedProductAbout,
  getLocalizedProductBenefitsList,
  getLocalizedProductDescription,
  getLocalizedProductFeaturesList,
  getLocalizedProductIngredients,
  getLocalizedProductName,
  getLocalizedProductShortDescription,
  getLocalizedProductTags,
  getLocalizedProductTitle,
  getLocalizedUsageDetails,
  getLocalizedWhyChooseThis,
  isProductBengaliTranslationMissing,
} from '../utils/productLocalization';

interface ProductDetailPageProps {
  productId: string;
}

export const ProductDetailPage: React.FC<ProductDetailPageProps> = ({ productId }) => {
  const {
    products,
    getProductStock,
    reviews,
    language,
    navigate,
    addToCart,
    wishlist,
    toggleWishlist,
    submitReview,
    firebaseUser,
    storeSettings,
  } = useStore();
  const t = TRANSLATIONS[language];

  const product = products.find((p) => p.id === productId);
  const availableStock = product ? getProductStock(product.id).availableStock : 0;
  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  const [activeInfoTab, setActiveInfoTab] = useState<'all' | 'benefits' | 'howToUse' | 'ingredients' | 'suitability'>('all');
  const [reviewAuthor, setReviewAuthor] = useState(firebaseUser?.displayName || '');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const addedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSelectedImageIdx(0);
    setQty(1);
    setJustAdded(false);
    setActiveInfoTab('all');
  }, [productId]);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current) window.clearTimeout(addedTimerRef.current);
    };
  }, []);

  if (!product) {
    return (
      <main className="max-w-4xl mx-auto px-4 py-20 text-center space-y-4">
        <h1 className="font-serif text-3xl text-[#1B1E32]">Product Not Found</h1>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="px-6 py-2.5 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930]"
        >
          Return to Catalog
        </button>
      </main>
    );
  }

  const gallery = product.gallery?.length ? product.gallery : [product.imageUrl];
  const productReviews = reviews.filter((r) => r.productId === product.id && r.approved);
  const relatedProducts = products
    .filter((p) => p.id !== product.id && (p.category === product.category || p.brand === product.brand))
    .slice(0, 3);
  const isWishlisted = wishlist.includes(product.id);
  const effectivePrice = getEffectiveProductPrice(product);
  const compareAtPrice = Math.max(product.regularPrice, product.sellingPrice);
  const discountPct =
    compareAtPrice > effectivePrice
      ? Math.round(((compareAtPrice - effectivePrice) / compareAtPrice) * 100)
      : 0;

  const displayName = getLocalizedProductName(product, language);
  const displayTitle = getLocalizedProductTitle(product, language);
  const displayTags = getLocalizedProductTags(product, language);
  const missingBnTranslation = language === 'bn' && isProductBengaliTranslationMissing(product);
  const displayCategory = getLocalizedCategoryLabel(product.category, language);
  const shortDesc = getLocalizedProductShortDescription(product, language);
  const fullDesc = getLocalizedProductDescription(product, language);
  const aboutText = getLocalizedProductAbout(product, language);
  const benefitsBullets = getLocalizedProductBenefitsList(product, language);
  const featuresBullets = getLocalizedProductFeaturesList(product, language);
  const usageDetails = getLocalizedUsageDetails(product, language);
  const ingredientsText = getLocalizedProductIngredients(product, language);
  const ingredientBenefitsText = getLocalizedIngredientBenefits(product, language);
  const whyChooseText = getLocalizedWhyChooseThis(product, language);
  const suitability = product.suitability;
  const pickSuit = (enVal?: string, bnVal?: string) =>
    language === 'bn' ? bnVal?.trim() || enVal?.trim() || '' : enVal?.trim() || bnVal?.trim() || '';
  const skinTypeText = pickSuit(suitability?.skinType, suitability?.skinTypeBn);
  const hairTypeText = pickSuit(suitability?.hairType, suitability?.hairTypeBn);
  const purposeText = pickSuit(suitability?.purpose, suitability?.purposeBn);
  const textureText = pickSuit(suitability?.texture, suitability?.textureBn);

  const handleAdd = () => {
    const added = addToCart(product.id, qty);
    if (!added) return;
    setJustAdded(true);
    if (addedTimerRef.current) window.clearTimeout(addedTimerRef.current);
    addedTimerRef.current = window.setTimeout(() => setJustAdded(false), 1400);
    navigate('/cart');
  };

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewAuthor.trim() || reviewComment.trim().length < 4) return;
    submitReview(product.id, reviewAuthor, reviewRating, reviewComment);
    setReviewComment('');
  };

  return (
    <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 lg:py-8 pb-32 lg:pb-14">
      {/* Breadcrumb Navigation */}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs text-[#737894] mb-4 lg:mb-7">
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="inline-flex items-center gap-1.5 text-[#1B1E32] hover:text-[#5A60B8] transition-colors font-medium"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Catalog</span>
        </button>
        <ChevronRight className="w-3.5 h-3.5 text-[#B4B8CC]" />
        <button
          type="button"
          onClick={() => navigate(`/shop?category=${encodeURIComponent(product.category)}`)}
          className="hover:text-[#1B1E32] transition-colors"
        >
          {displayCategory}
        </button>
        <ChevronRight className="w-3.5 h-3.5 text-[#B4B8CC]" />
        <span className="text-[#1B1E32] font-medium truncate max-w-[180px] sm:max-w-none">
          {displayName}
        </span>
      </nav>

      {/* Contiguous Purchase Module */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 mb-12 lg:mb-16 items-start">
        {/* Left Sticky Gallery */}
        <div className="lg:col-span-6 lg:sticky lg:top-24 space-y-3 lg:space-y-4">
          <div className="group aspect-square max-h-[340px] sm:max-h-[420px] lg:max-h-none lg:aspect-[4/3] mx-auto w-full rounded-2xl lg:rounded-3xl overflow-hidden bg-white lg:bg-[#F4F1FA] border border-[#ECE7F7] shadow-[0_10px_28px_rgba(35,39,69,0.05)] lg:shadow-[0_18px_46px_rgba(35,39,69,0.06)]">
            <motion.img
              key={gallery[selectedImageIdx] || product.imageUrl}
              initial={{ opacity: 0.4, scale: 1.02 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.28 }}
              src={gallery[selectedImageIdx] || product.imageUrl}
              alt={displayName}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain p-3 lg:p-0 lg:object-cover transition-transform duration-500 ease-out group-hover:scale-[1.035]"
            />
          </div>
          {gallery.length > 1 && (
            <div className="grid grid-cols-4 gap-3">
              {gallery.map((img, idx) => (
                <button
                  key={`${img}-${idx}`}
                  type="button"
                  onClick={() => setSelectedImageIdx(idx)}
                  aria-label={`View product image ${idx + 1}`}
                  aria-pressed={selectedImageIdx === idx}
                  className={`aspect-[4/3] rounded-2xl overflow-hidden border-2 transition-all bg-[#F4F1FA] ${
                    selectedImageIdx === idx
                      ? 'border-[#6268BF] ring-2 ring-[#6268BF]/20'
                      : 'border-transparent opacity-70 hover:opacity-100'
                  }`}
                >
                  <img src={img} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Purchase Panel */}
        <div className="lg:col-span-6 flex flex-col">
          <div className="text-xs text-[#737894] mb-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate(`/shop?brand=${encodeURIComponent(product.brand)}`)}
              className="font-semibold text-[#5A60B8] hover:text-[#1B1E32] transition-colors"
            >
              {product.brand}
            </button>
            <span aria-hidden="true">·</span>
            <span>{displayCategory}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[#737894]">{product.sku}</span>
          </div>

          <h1
            className="font-serif text-3xl sm:text-4xl lg:text-[2.65rem] font-semibold text-[#1B1E32] leading-[1.12] mb-2"
            style={{ textWrap: 'balance' }}
          >
            {displayName}
          </h1>

          {displayTitle && displayTitle.toLowerCase() !== displayName.toLowerCase() && (
            <p className="text-sm sm:text-base font-medium text-[#5A60B8] leading-snug mb-2">
              {displayTitle}
            </p>
          )}

          {missingBnTranslation && (
            <p className="text-xs text-amber-900 bg-amber-50/80 border border-amber-700/20 rounded-xl px-3 py-2 mb-3">
              বাংলা অনুবাদ প্রয়োজন — আপাতত এই পণ্যের মূল ইংরেজি তথ্য দেখানো হচ্ছে।
            </p>
          )}

          {shortDesc && shortDesc !== fullDesc && (
            <p className="text-sm font-medium text-[#5A60B8] leading-relaxed mb-3">
              {shortDesc}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 text-sm text-[#4B506B] mb-5 tabular-nums">
            <span className="inline-flex items-center gap-1">
              <Star className="w-4 h-4 text-[#6268BF] fill-[#6268BF]" />
              <strong className="text-[#1B1E32]">{product.rating.toFixed(1)}</strong>
            </span>
            <span className="text-[#737894]">({product.reviewCount} {t.reviewsWord})</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                availableStock <= 0
                  ? 'text-rose-700 font-medium'
                  : availableStock <= product.minStockAlert
                    ? 'text-amber-700 font-medium'
                    : 'text-[#5A60B8] font-medium'
              }
            >
              {availableStock <= 0
                ? t.outOfStock
                : `${availableStock} ${t.unitsAvailable}`}
            </span>
          </div>

          <div className="flex items-baseline gap-3 mb-6 tabular-nums">
            <span className="text-3xl font-semibold text-[#1B1E32]">
              {formatBDT(effectivePrice, language)}
            </span>
            {discountPct > 0 && (
              <>
                <span className="text-base text-[#737894] line-through">
                  {formatBDT(compareAtPrice, language)}
                </span>
                <span className="text-sm font-semibold text-[#5A60B8]">
                  {t.saveWord} {discountPct}%
                </span>
              </>
            )}
          </div>

          <p className="text-sm sm:text-[15px] text-[#4B506B] leading-relaxed mb-6">
            {fullDesc}
          </p>

          {/* Product Specification Grid */}
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 py-4 border-y border-[#E7E1F6] text-xs mb-6">
            <div>
              <dt className="text-[#737894]">{t.netVolumeLabel}</dt>
              <dd className="font-semibold text-[#1B1E32] mt-0.5">{product.size}</dd>
            </div>
            <div>
              <dt className="text-[#737894]">{t.originLabel}</dt>
              <dd className="font-semibold text-[#1B1E32] mt-0.5">{product.countryOfOrigin}</dd>
            </div>
            <div>
              <dt className="text-[#737894]">{t.batchExpiryLabel}</dt>
              <dd className="font-mono text-[#1B1E32] mt-0.5">
                {product.batchNumber} · {product.expiryDate}
              </dd>
            </div>
            {displayTags.length > 0 && (
              <div className="col-span-2 sm:col-span-3 pt-2 border-t border-[#EFEBF8]">
                <dt className="text-[#737894]">{language === 'bn' ? 'মূল বৈশিষ্ট্য / ট্যাগ' : 'Highlights & Tags'}</dt>
                <dd className="font-medium text-[#5A60B8] mt-0.5">
                  {displayTags.join(' · ')}
                </dd>
              </div>
            )}
          </dl>

          {/* Quantity + Action Buttons */}
          <div className="flex flex-wrap items-center gap-3 mb-6">
            <div className="inline-flex items-center border border-[#DDD6F3] rounded-full bg-white h-12">
              <button
                type="button"
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                aria-label="Decrease quantity"
                className="px-3.5 h-full text-[#1B1E32] hover:bg-[#F3EFFB] rounded-l-full transition-colors"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="px-4 font-mono text-sm tabular-nums font-medium text-[#1B1E32]">{qty}</span>
              <button
                type="button"
                onClick={() => setQty((q) => Math.min(Math.max(1, availableStock), q + 1))}
                aria-label="Increase quantity"
                className="px-3.5 h-full text-[#1B1E32] hover:bg-[#F3EFFB] rounded-r-full transition-colors"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              disabled={availableStock <= 0}
              onClick={handleAdd}
              className={`flex-1 inline-flex items-center justify-center gap-2 px-6 h-12 text-sm font-medium rounded-full transition-all disabled:opacity-40 whitespace-nowrap active:scale-[0.98] ${
                justAdded
                  ? 'bg-[#6268BF] text-white font-semibold'
                  : 'bg-[#232745] text-white hover:bg-[#161930] shadow-[0_10px_24px_rgba(35,39,69,0.16)]'
              }`}
            >
              {justAdded ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>{language === 'bn' ? 'ব্যাগে যোগ হয়েছে' : 'Added to Bag'}</span>
                </>
              ) : (
                <>
                  <ShoppingBag className="w-4 h-4 text-[#D9D6F7]" />
                  <span>{t.addToCart}</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={availableStock <= 0}
              onClick={() => {
                const added = addToCart(product.id, qty);
                if (added) navigate('/checkout');
              }}
              className="px-6 h-12 bg-[#ECE7FA] text-[#1B1E32] text-sm font-semibold rounded-full hover:bg-[#DFD7F6] active:scale-[0.98] transition-all disabled:opacity-40 whitespace-nowrap"
            >
              {t.buyNow}
            </button>

            <button
              type="button"
              onClick={() => toggleWishlist(product.id)}
              aria-label={isWishlisted ? 'Remove from favourites' : 'Save to favourites'}
              aria-pressed={isWishlisted}
              className={`h-12 w-12 rounded-full border flex items-center justify-center transition-colors ${
                isWishlisted
                  ? 'bg-[#232745] border-[#232745] text-[#D9D6F7]'
                  : 'border-[#DDD6F3] bg-white text-[#1B1E32] hover:bg-[#F3EFFB]'
              }`}
            >
              <Heart className={`w-5 h-5 ${isWishlisted ? 'fill-current' : ''}`} />
            </button>
          </div>

          {/* Authenticity & Delivery Assurance Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
            <div className="p-4 rounded-2xl bg-[#F4F1FA] text-xs text-[#1B1E32] flex items-start gap-3 border border-[#E7E1F6]">
              <ShieldCheck className="w-4 h-4 text-[#6268BF] shrink-0 mt-0.5" />
              <div>
                <strong>ORLIVA Authenticity Sealed:</strong> Verifiable serial &amp; QR code at{' '}
                <button
                  type="button"
                  onClick={() => navigate('/verify-product')}
                  className="underline font-semibold text-[#5A60B8] hover:text-[#1B1E32]"
                >
                  /verify-product
                </button>
                .
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[#EAF2FD]/70 border border-[#DBE7F9] text-xs text-[#1B1E32] flex items-start gap-3">
              <Truck className="w-4 h-4 text-[#5A60B8] shrink-0 mt-0.5" />
              <div>
                <strong>Nationwide Delivery:</strong> Dhaka 24–48h (৳{storeSettings.insideDhakaDeliveryCharge ?? 70}) · Nationwide 2–4 days (৳{storeSettings.outsideDhakaDeliveryCharge ?? 130})
                {(storeSettings.freeDeliveryThreshold ?? 5000) > 0
                  ? ` · Complimentary above ৳${(storeSettings.freeDeliveryThreshold ?? 5000).toLocaleString()}.`
                  : '.'}
              </div>
            </div>
          </div>

          {/* Formulation & Product Description Details */}
          <div className="mt-7">
            <div role="tablist" aria-label="Product formulation details" className="flex flex-wrap border-b border-[#E7E1F6] gap-5">
              {(
                [
                  ['all', t.allDetailsLabel],
                  ['benefits', t.benefitsLabel],
                  ['suitability', t.suitableForHeading],
                  ['ingredients', t.ingredientsLabel],
                  ['howToUse', t.howToUseLabel],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  role="tab"
                  aria-selected={activeInfoTab === tabKey}
                  onClick={() => setActiveInfoTab(tabKey)}
                  className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                    activeInfoTab === tabKey
                      ? 'border-[#6268BF] text-[#1B1E32]'
                      : 'border-transparent text-[#737894] hover:text-[#1B1E32]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <motion.div
              key={`${activeInfoTab}-${language}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="pt-5 text-sm text-[#4B506B] leading-relaxed space-y-5"
            >
              {activeInfoTab === 'all' && (
                <>
                  {/* 1. About This Product */}
                  <section aria-labelledby="pdp-about-heading" className="space-y-1.5">
                    <h2 id="pdp-about-heading" className="font-serif text-lg font-semibold text-[#1B1E32]">
                      {t.aboutThisProduct}
                    </h2>
                    <p className="text-sm text-[#4B506B] leading-relaxed whitespace-pre-line">
                      {aboutText || fullDesc || shortDesc || (language === 'bn' ? 'তথ্য শীঘ্রই যুক্ত করা হবে।' : 'Details coming soon.')}
                    </p>
                  </section>

                  {/* 2. Key Benefits */}
                  <section aria-labelledby="pdp-benefits-heading" className="space-y-2 pt-4 border-t border-[#EFEBF8]">
                    <h2 id="pdp-benefits-heading" className="font-serif text-lg font-semibold text-[#1B1E32]">
                      {t.benefitsLabel}
                    </h2>
                    {benefitsBullets.length > 0 ? (
                      <ul className="space-y-2">
                        {benefitsBullets.map((benefit, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <Check className="w-4 h-4 text-[#6268BF] shrink-0 mt-0.5" />
                            <span>{benefit}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-[#737894]">
                        {language === 'bn' ? 'কোনো উপকারিতা তথ্য যোগ করা হয়নি।' : 'Details coming soon.'}
                      </p>
                    )}
                  </section>

                  {/* 3. Product Features */}
                  {featuresBullets.length > 0 && (
                    <section aria-labelledby="pdp-features-heading" className="space-y-2 pt-4 border-t border-[#EFEBF8]">
                      <h2 id="pdp-features-heading" className="font-serif text-lg font-semibold text-[#1B1E32]">
                        {t.productFeaturesLabel}
                      </h2>
                      <ul className="space-y-1.5">
                        {featuresBullets.map((feat, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <Check className="w-4 h-4 text-[#5A60B8] shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {/* 4. Suitable For */}
                  <section aria-labelledby="pdp-suitable-heading" className="space-y-2 pt-4 border-t border-[#EFEBF8]">
                    <h2 id="pdp-suitable-heading" className="font-serif text-lg font-semibold text-[#1B1E32]">
                      {t.suitableForHeading}
                    </h2>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {skinTypeText && (
                        <div className="bg-[#F9F7FE] rounded-2xl p-3.5 border border-[#ECE7F7]">
                          <dt className="text-[#5A60B8] font-semibold">{t.skinTypeLabel}</dt>
                          <dd className="text-[#1B1E32] mt-0.5">{skinTypeText}</dd>
                        </div>
                      )}
                      {hairTypeText && (
                        <div className="bg-[#F9F7FE] rounded-2xl p-3.5 border border-[#ECE7F7]">
                          <dt className="text-[#5A60B8] font-semibold">{t.hairTypeLabel}</dt>
                          <dd className="text-[#1B1E32] mt-0.5">{hairTypeText}</dd>
                        </div>
                      )}
                      {purposeText && (
                        <div className="bg-[#F9F7FE] rounded-2xl p-3.5 border border-[#ECE7F7]">
                          <dt className="text-[#5A60B8] font-semibold">{t.purposeLabel}</dt>
                          <dd className="text-[#1B1E32] mt-0.5">{purposeText}</dd>
                        </div>
                      )}
                      {textureText && (
                        <div className="bg-[#F9F7FE] rounded-2xl p-3.5 border border-[#ECE7F7]">
                          <dt className="text-[#5A60B8] font-semibold">{t.textureLabel}</dt>
                          <dd className="text-[#1B1E32] mt-0.5">{textureText}</dd>
                        </div>
                      )}
                      {!skinTypeText && !hairTypeText && !purposeText && !textureText && (
                        <p className="text-sm text-[#737894]">
                          {displayCategory} · {product.brand}
                        </p>
                      )}
                    </dl>
                  </section>

                  {/* 5. Key Ingredients & Ingredient Benefits */}
                  <section aria-labelledby="pdp-ingredients-heading" className="space-y-2 pt-4 border-t border-[#EFEBF8]">
                    <h2 id="pdp-ingredients-heading" className="font-serif text-lg font-semibold text-[#1B1E32]">
                      {t.ingredientsLabel}
                    </h2>
                    <p className="text-sm text-[#4B506B] leading-relaxed">
                      {ingredientsText || (language === 'bn' ? 'উপাদান তালিকা শীঘ্রই যুক্ত করা হবে।' : 'Details coming soon.')}
                    </p>
                    {ingredientBenefitsText && (
                      <div className="bg-[#F4F1FA] rounded-2xl p-4 border border-[#E7E1F6] space-y-1">
                        <h3 className="text-xs font-semibold text-[#5A60B8]">{t.ingredientBenefitsLabel}</h3>
                        <p className="text-xs sm:text-sm text-[#4B506B] leading-relaxed whitespace-pre-line">
                          {ingredientBenefitsText}
                        </p>
                      </div>
                    )}
                  </section>

                  {/* 6. How to Use */}
                  <section aria-labelledby="pdp-how-heading" className="space-y-2 pt-4 border-t border-[#EFEBF8]">
                    <h2 id="pdp-how-heading" className="font-serif text-lg font-semibold text-[#1B1E32]">
                      {t.howToUseLabel}
                    </h2>
                    <p className="leading-relaxed">
                      {usageDetails.howToUse || (language === 'bn' ? 'ব্যবহারবিধি শীঘ্রই যুক্ত করা হবে।' : 'Details coming soon.')}
                    </p>
                    {(usageDetails.whenToUse || usageDetails.recommendedFrequency) && (
                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
                        {usageDetails.whenToUse && (
                          <div className="bg-[#F9F7FE] rounded-2xl p-3.5 border border-[#ECE7F7]">
                            <dt className="text-[#5A60B8] font-semibold">{t.whenToUseLabel}</dt>
                            <dd className="text-[#1B1E32] mt-0.5">{usageDetails.whenToUse}</dd>
                          </div>
                        )}
                        {usageDetails.recommendedFrequency && (
                          <div className="bg-[#F9F7FE] rounded-2xl p-3.5 border border-[#ECE7F7]">
                            <dt className="text-[#5A60B8] font-semibold">{t.frequencyLabel}</dt>
                            <dd className="text-[#1B1E32] mt-0.5">{usageDetails.recommendedFrequency}</dd>
                          </div>
                        )}
                      </dl>
                    )}
                  </section>

                  {/* 7. Why Choose This Product? */}
                  {whyChooseText && (
                    <section aria-labelledby="pdp-why-heading" className="bg-[#EAF2FD]/65 rounded-2xl p-4 border border-[#DBE7F9] space-y-1">
                      <h2 id="pdp-why-heading" className="font-serif text-base font-semibold text-[#1B1E32]">
                        {t.whyChooseThisLabel}
                      </h2>
                      <p className="text-xs sm:text-sm text-[#4B506B] leading-relaxed whitespace-pre-line">
                        {whyChooseText}
                      </p>
                    </section>
                  )}

                  {/* 8. Important Notes */}
                  {usageDetails.importantNotes && (
                    <section aria-labelledby="pdp-notes-heading" className="bg-amber-50/75 rounded-2xl p-4 border border-amber-700/15 space-y-1">
                      <h2 id="pdp-notes-heading" className="font-serif text-base font-semibold text-amber-900">
                        {t.importantNotesLabel}
                      </h2>
                      <p className="text-xs sm:text-sm text-amber-900/90 leading-relaxed">
                        {usageDetails.importantNotes}
                      </p>
                    </section>
                  )}
                </>
              )}

              {activeInfoTab === 'benefits' && (
                benefitsBullets.length > 0 ? (
                  <ul className="space-y-2">
                    {benefitsBullets.map((benefit, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-[#6268BF] shrink-0 mt-0.5" />
                        <span>{benefit}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>{language === 'bn' ? 'কোনো তথ্য যোগ করা হয়নি।' : 'Details coming soon.'}</p>
                )
              )}

              {activeInfoTab === 'howToUse' && (
                <div className="space-y-3">
                  <p className="leading-relaxed">{usageDetails.howToUse}</p>
                  {(usageDetails.whenToUse || usageDetails.recommendedFrequency || usageDetails.importantNotes) && (
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#EFEBF8] text-xs">
                      {usageDetails.whenToUse && (
                        <div className="bg-[#F9F7FE] rounded-2xl p-3.5 border border-[#ECE7F7]">
                          <dt className="text-[#5A60B8] font-semibold">{t.whenToUseLabel}</dt>
                          <dd className="text-[#1B1E32] mt-0.5">{usageDetails.whenToUse}</dd>
                        </div>
                      )}
                      {usageDetails.recommendedFrequency && (
                        <div className="bg-[#F9F7FE] rounded-2xl p-3.5 border border-[#ECE7F7]">
                          <dt className="text-[#5A60B8] font-semibold">{t.frequencyLabel}</dt>
                          <dd className="text-[#1B1E32] mt-0.5">{usageDetails.recommendedFrequency}</dd>
                        </div>
                      )}
                      {usageDetails.importantNotes && (
                        <div className="sm:col-span-2 bg-amber-50/75 rounded-2xl p-3.5 border border-amber-700/15">
                          <dt className="text-amber-900 font-semibold">{t.importantNotesLabel}</dt>
                          <dd className="text-amber-900/90 mt-0.5">{usageDetails.importantNotes}</dd>
                        </div>
                      )}
                    </dl>
                  )}
                </div>
              )}

              {activeInfoTab === 'ingredients' && <p>{ingredientsText}</p>}

              {activeInfoTab === 'suitability' && (
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {skinTypeText && (
                    <div className="bg-[#F9F7FE] rounded-2xl p-3.5 border border-[#ECE7F7]">
                      <dt className="text-[#5A60B8] font-semibold">{t.skinTypeLabel}</dt>
                      <dd className="text-[#1B1E32] mt-0.5">{skinTypeText}</dd>
                    </div>
                  )}
                  {hairTypeText && (
                    <div className="bg-[#F9F7FE] rounded-2xl p-3.5 border border-[#ECE7F7]">
                      <dt className="text-[#5A60B8] font-semibold">{t.hairTypeLabel}</dt>
                      <dd className="text-[#1B1E32] mt-0.5">{hairTypeText}</dd>
                    </div>
                  )}
                  {purposeText && (
                    <div className="bg-[#F9F7FE] rounded-2xl p-3.5 border border-[#ECE7F7]">
                      <dt className="text-[#5A60B8] font-semibold">{t.purposeLabel}</dt>
                      <dd className="text-[#1B1E32] mt-0.5">{purposeText}</dd>
                    </div>
                  )}
                  {textureText && (
                    <div className="bg-[#F9F7FE] rounded-2xl p-3.5 border border-[#ECE7F7]">
                      <dt className="text-[#5A60B8] font-semibold">{t.textureLabel}</dt>
                      <dd className="text-[#1B1E32] mt-0.5">{textureText}</dd>
                    </div>
                  )}
                  {!skinTypeText && !hairTypeText && !purposeText && !textureText && (
                    <p className="text-sm text-[#737894]">
                      {displayCategory} · {product.brand}
                    </p>
                  )}
                </dl>
              )}
            </motion.div>
          </div>
        </div>
      </div>

      {/* Reviews Section */}
      <section className="py-12 border-t border-[#E7E1F6] grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-7 space-y-5">
          <h2 className="font-serif text-3xl font-semibold text-[#1B1E32]">
            {t.customerReviewsHeading} ({productReviews.length})
          </h2>
          {productReviews.length === 0 ? (
            <p className="text-sm text-[#737894]">
              {language === 'bn'
                ? 'এই পণ্য সম্পর্কে আপনার অভিজ্ঞতা সবার আগে শেয়ার করুন।'
                : 'Be the first to share your experience with this product.'}
            </p>
          ) : (
            productReviews.map((rev) => (
              <div key={rev.id} className="bg-white rounded-3xl p-6 border border-[#ECE7F7]">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-semibold text-sm text-[#1B1E32]">{rev.authorName}</span>
                  <span className="inline-flex items-center gap-0.5">
                    {Array.from({ length: rev.rating }).map((_, idx) => (
                      <Star key={idx} className="w-3.5 h-3.5 text-[#6268BF] fill-[#6268BF]" />
                    ))}
                  </span>
                </div>
                <p className="text-sm text-[#4B506B] leading-relaxed">{rev.comment}</p>
              </div>
            ))
          )}
        </div>

        <form
          onSubmit={handleReviewSubmit}
          className="lg:col-span-5 bg-white rounded-3xl p-6 sm:p-7 border border-[#ECE7F7] space-y-4 h-fit shadow-[0_10px_28px_rgba(35,39,69,0.04)]"
        >
          <h3 className="font-serif text-2xl font-semibold text-[#1B1E32]">{t.writeReviewHeading}</h3>
          <div>
            <label htmlFor="review-author" className="block text-xs font-medium text-[#4B506B] mb-1">
              Your Name
            </label>
            <input
              id="review-author"
              type="text"
              required
              value={reviewAuthor}
              onChange={(e) => setReviewAuthor(e.target.value)}
              placeholder="e.g., Samira Rahman"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7FE] border border-[#E5DFF5] rounded-xl text-[#1B1E32] focus:outline-none focus:border-[#6268BF]"
            />
          </div>
          <div>
            <span className="block text-xs font-medium text-[#4B506B] mb-1.5">Your Rating</span>
            <div className="inline-flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((starVal) => (
                <button
                  key={starVal}
                  type="button"
                  onClick={() => setReviewRating(starVal)}
                  aria-label={`Rate ${starVal} out of 5 stars`}
                  aria-pressed={reviewRating === starVal}
                  className="p-1 rounded hover:bg-[#F3EFFB] transition-colors"
                >
                  <Star
                    className={`w-5 h-5 ${
                      starVal <= reviewRating
                        ? 'text-[#6268BF] fill-[#6268BF]'
                        : 'text-[#CFCBE0]'
                    }`}
                  />
                </button>
              ))}
              <span className="text-xs text-[#737894] ml-1.5 tabular-nums">{reviewRating} / 5</span>
            </div>
          </div>
          <div>
            <label htmlFor="review-comment" className="block text-xs font-medium text-[#4B506B] mb-1">
              Review Comment
            </label>
            <textarea
              id="review-comment"
              required
              minLength={4}
              rows={3}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Share texture, absorption, and results..."
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7FE] border border-[#E5DFF5] rounded-xl text-[#1B1E32] focus:outline-none focus:border-[#6268BF]"
            />
          </div>
          <button
            type="submit"
            className="w-full py-3 px-5 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] transition-colors inline-flex items-center justify-center gap-2"
          >
            <Check className="w-4 h-4 text-[#D9D6F7]" />
            <span>Submit Review</span>
          </button>
        </form>
      </section>

      {/* Related Products */}
      {relatedProducts.length > 0 && (
        <section className="pt-8 lg:pt-12 border-t border-[#E7E1F6]">
          <h2 className="font-serif text-2xl lg:text-3xl font-semibold text-[#1B1E32] mb-4 lg:mb-7">{t.completeYourRitual}</h2>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-3 lg:gap-7">
            {relatedProducts.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {/* Slim Mobile Quick-Add Bar positioned cleanly above MobileBottomNav */}
      <div className="lg:hidden fixed inset-x-0 bottom-[calc(58px+env(safe-area-inset-bottom,0px))] z-30 bg-white/96 backdrop-blur-md border-t border-[#E7E1F6] px-3.5 py-2 flex items-center justify-between gap-3 shadow-[0_-6px_20px_rgba(35,39,69,0.08)] no-print">
        <div className="min-w-0 tabular-nums">
          <div className="text-sm font-bold text-[#1B1E32] leading-tight">
            {formatBDT(effectivePrice, language)}
          </div>
          <div className="text-[11px] text-[#737894] truncate">{product.size}</div>
        </div>
        <button
          type="button"
          disabled={availableStock <= 0}
          onClick={handleAdd}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#232745] text-white text-xs font-semibold rounded-full disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <ShoppingBag className="w-3.5 h-3.5 text-[#D9D6F7]" />
          <span>{justAdded ? (language === 'bn' ? 'যোগ হয়েছে' : 'Added') : t.addToCart}</span>
        </button>
      </div>
    </main>
  );
};
