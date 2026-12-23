import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ShieldCheck,
  Sparkles,
  Tag,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ProductCard } from '../components/ProductCard';
import { getLocalizedCategoryLabel } from '../utils/productLocalization';

export const LandingPage: React.FC = () => {
  const {
    landingPageConfig,
    products,
    categories,
    storeSettings,
    language,
    navigate,
  } = useStore();
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);

  const isPublished = landingPageConfig?.status === 'published' && Boolean(landingPageConfig?.published);
  const data = isPublished ? landingPageConfig.published! : null;

  useEffect(() => {
    if (!data?.seo) return;
    const prevTitle = document.title;
    if (data.seo.title?.trim()) {
      document.title = data.seo.title.trim();
    }
    const metaDesc = document.querySelector('meta[name="description"]');
    const prevDesc = metaDesc?.getAttribute('content') || '';
    if (metaDesc && data.seo.description?.trim()) {
      metaDesc.setAttribute('content', data.seo.description.trim());
    }
    return () => {
      document.title = prevTitle;
      if (metaDesc && prevDesc) {
        metaDesc.setAttribute('content', prevDesc);
      }
    };
  }, [data?.seo?.title, data?.seo?.description]);

  const featuredProducts = useMemo(() => {
    if (!data?.featuredSection?.enabled) return [];
    const selectedIds = data.featuredSection.productIds || [];
    if (selectedIds.length > 0) {
      const byId = new Map(products.map((p) => [p.id, p]));
      const matched = selectedIds
        .map((id) => byId.get(id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p));
      if (matched.length > 0) return matched.slice(0, 6);
    }
    const flagged = products.filter((p) => p.featured || p.bestSeller);
    return (flagged.length > 0 ? flagged : products).slice(0, 6);
  }, [data?.featuredSection, products]);

  const activeCategoryList = useMemo(() => {
    if (!data?.categorySection?.enabled) return [];
    const selectedIds = new Set(data.categorySection.categoryIds || []);
    const activeCats = (categories || [])
      .filter((c) => c.active)
      .sort((a, b) => a.displayOrder - b.displayOrder);
    if (selectedIds.size > 0) {
      const matched = activeCats.filter(
        (c) => selectedIds.has(c.id) || selectedIds.has(c.name) || selectedIds.has(c.slug)
      );
      if (matched.length > 0) return matched;
    }
    return activeCats.slice(0, 6);
  }, [data?.categorySection, categories]);

  const enabledBanners = useMemo(() => {
    if (!data?.banners) return [];
    return [...data.banners]
      .filter((b) => b.enabled)
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }, [data?.banners]);

  const enabledSections = useMemo(() => {
    if (!data?.sections) return [];
    return [...data.sections]
      .filter((s) => s.enabled)
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }, [data?.sections]);

  const enabledFaqs = useMemo(() => {
    if (!data?.faqSection?.enabled || !data.faqSection.items) return [];
    return [...data.faqSection.items]
      .filter((i) => i.enabled)
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }, [data?.faqSection]);

  if (!isPublished || !data) {
    return (
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-20 text-center space-y-6">
        <div className="w-14 h-14 rounded-2xl bg-[#F4F1FA] border border-[#E7E1F6] text-[#5A60B8] flex items-center justify-center mx-auto">
          <Sparkles className="w-6 h-6" />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-[0.16em] uppercase text-[#5A60B8]">
            {storeSettings.brandName || 'ORLIVA'} Campaign Showcase
          </p>
          <h1
            className="font-serif text-3xl sm:text-4xl font-semibold text-[#1B1E32]"
            style={{ textWrap: 'balance' }}
          >
            {language === 'bn'
              ? 'এই ল্যান্ডিং পেজটি বর্তমানে প্রকাশিত নয়'
              : 'This Landing Page Is Currently Offline'}
          </h1>
          <p className="text-sm text-[#4B506B] max-w-md mx-auto leading-relaxed">
            {language === 'bn'
              ? 'আমাদের কিউরেটেড স্কিনকেয়ার এবং বিউটি কালেকশন দেখতে মূল শপ ঘুরে আসুন।'
              : 'Explore our curated skincare and botanical beauty catalog while our next campaign edition is being prepared.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate('/shop')}
            className="inline-flex items-center gap-2 px-6 py-3 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] transition-colors"
          >
            <span>{language === 'bn' ? 'শপ দেখুন' : 'Browse Catalog'}</span>
            <ArrowRight className="w-4 h-4 text-[#D9D6F7]" />
          </button>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="px-6 py-3 border border-[#DCD5F2] bg-white text-[#1B1E32] text-sm font-medium rounded-full hover:bg-[#F3EFFB] transition-colors"
          >
            {language === 'bn' ? 'হোমপেজে ফিরুন' : 'Back to Home'}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="pb-20">
      {/* 1. Slim Urgency Strip */}
      {data.settings?.showUrgencyBanner && data.settings?.urgencyText?.trim() && (
        <div className="bg-[#232745] text-white px-4 py-2 text-center text-xs font-medium tracking-wide">
          <span>{data.settings.urgencyText}</span>
        </div>
      )}

      {/* 2. Campaign Hero */}
      {data.hero?.enabled && (
        <section className="relative overflow-hidden bg-gradient-to-b from-[#F4F1FA] to-[#FBF9FE] border-b border-[#E7E1F6]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
                {data.hero.badgeText?.trim() && (
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#5A60B8]">
                    {data.hero.badgeText}
                  </p>
                )}
                <h1
                  className="font-serif text-3xl sm:text-5xl font-semibold text-[#1B1E32] leading-[1.08]"
                  style={{ textWrap: 'balance' }}
                >
                  {data.hero.heading}
                </h1>
                {data.hero.subheading?.trim() && (
                  <p className="text-base sm:text-lg font-medium text-[#3C4166] leading-snug">
                    {data.hero.subheading}
                  </p>
                )}
                {data.hero.description?.trim() && (
                  <p className="text-sm sm:text-base text-[#4B506B] leading-relaxed max-w-xl">
                    {data.hero.description}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  {data.hero.primaryButtonText?.trim() && (
                    <button
                      type="button"
                      onClick={() => navigate(data.hero.primaryButtonLink || '/shop')}
                      className="inline-flex items-center gap-2 px-7 py-3.5 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] transition-colors shadow-[0_12px_28px_rgba(35,39,69,0.16)] whitespace-nowrap shrink-0"
                    >
                      <span>{data.hero.primaryButtonText}</span>
                      <ArrowRight className="w-4 h-4 text-[#D9D6F7]" />
                    </button>
                  )}
                  {data.hero.secondaryButtonText?.trim() && (
                    <button
                      type="button"
                      onClick={() => navigate(data.hero.secondaryButtonLink || '/verify-product')}
                      className="inline-flex items-center gap-2 px-6 py-3.5 bg-white border border-[#DCD5F2] text-[#1B1E32] text-sm font-medium rounded-full hover:bg-[#F3EFFB] transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>{data.hero.secondaryButtonText}</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="w-full h-full min-h-[280px] sm:min-h-[380px] rounded-3xl overflow-hidden border border-[#E7E1F6] bg-[#EAE4F8] shadow-[0_18px_46px_rgba(35,39,69,0.08)]">
                  {data.hero.heroImageUrl ? (
                    <img
                      src={data.hero.heroImageUrl}
                      alt={data.hero.heading}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-10 text-center bg-gradient-to-br from-[#EFEBF8] via-[#FBF9FE] to-[#E5ECFB]">
                      <ShieldCheck className="w-10 h-10 text-[#6268BF] mb-3" />
                      <p className="font-serif text-2xl text-[#1B1E32]">
                        {storeSettings.brandName || 'ORLIVA'}
                      </p>
                      <p className="text-xs text-[#4B506B] mt-1">
                        {data.hero.subheading || 'Authentic Botanical Skincare & Beauty'}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 3. Promotional Banners */}
      {enabledBanners.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 lg:pt-14">
          <div
            className={`grid grid-cols-1 ${
              enabledBanners.length > 1 ? 'md:grid-cols-2' : ''
            } gap-5`}
          >
            {enabledBanners.map((banner) => (
              <div
                key={banner.id}
                className="group relative rounded-3xl overflow-hidden border border-[#E7E1F6] bg-white shadow-[0_10px_28px_rgba(35,39,69,0.05)] flex flex-col sm:flex-row items-stretch"
              >
                <div className="sm:w-2/5 min-h-[180px] bg-[#F4F1FA] overflow-hidden">
                  {banner.imageUrl ? (
                    <img
                      src={banner.imageUrl}
                      alt={banner.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#ECE7FA] to-[#FBF9FE] p-6">
                      <Tag className="w-8 h-8 text-[#6268BF]" />
                    </div>
                  )}
                </div>
                <div className="flex-1 p-6 flex flex-col justify-center space-y-2.5">
                  <h2 className="font-serif text-2xl font-semibold text-[#1B1E32]">
                    {banner.title}
                  </h2>
                  {banner.subtitle && (
                    <p className="text-sm text-[#4B506B] leading-relaxed">{banner.subtitle}</p>
                  )}
                  {banner.buttonText && (
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => navigate(banner.buttonLink || '/shop')}
                        className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#232745] text-white text-xs font-medium rounded-full hover:bg-[#161930] transition-colors whitespace-nowrap"
                      >
                        <span>{banner.buttonText}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#D9D6F7]" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 4. Featured Products Grid */}
      {data.featuredSection?.enabled && featuredProducts.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 lg:pt-16">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-7">
            <div>
              {data.featuredSection.subtitle && (
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#5A60B8] mb-1">
                  {data.featuredSection.subtitle}
                </p>
              )}
              <h2 className="font-serif text-2xl sm:text-4xl font-semibold text-[#1B1E32]">
                {data.featuredSection.title || 'Featured Formulations'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="text-xs sm:text-sm font-semibold text-[#5A60B8] hover:text-[#1B1E32] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>{language === 'bn' ? 'সকল পণ্য দেখুন' : 'Explore All Products'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4 lg:gap-7">
            {featuredProducts.map((product) => (
              <ProductCard key={`lp-feat-${product.id}`} product={product} />
            ))}
          </div>
        </section>
      )}

      {/* 5. Category Display */}
      {data.categorySection?.enabled && activeCategoryList.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 lg:pt-16">
          <div className="mb-6">
            {data.categorySection.subtitle && (
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#5A60B8] mb-1">
                {data.categorySection.subtitle}
              </p>
            )}
            <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1B1E32]">
              {data.categorySection.title || 'Shop by Category'}
            </h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
            {activeCategoryList.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => navigate(`/shop?category=${encodeURIComponent(cat.name)}`)}
                className="group text-left bg-white rounded-2xl border border-[#ECE7F7] p-3.5 hover:border-[#6268BF] transition-all shadow-[0_6px_18px_rgba(35,39,69,0.03)]"
              >
                <div className="aspect-[4/3] rounded-xl overflow-hidden bg-[#F4F1FA] mb-3">
                  {cat.imageUrl ? (
                    <img
                      src={cat.imageUrl}
                      alt={cat.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#ECE7FA] to-[#FBF9FE] text-[#5A60B8] font-serif text-lg">
                      {cat.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                </div>
                <p className="text-xs sm:text-sm font-semibold text-[#1B1E32] group-hover:text-[#5A60B8] truncate">
                  {getLocalizedCategoryLabel(cat.name, language)}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 6. Promo Section */}
      {data.promoSection?.enabled && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 lg:pt-16">
          <div className="rounded-3xl overflow-hidden bg-[#232745] text-white grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-[0_20px_50px_rgba(35,39,69,0.16)]">
            <div className="lg:col-span-7 p-8 sm:p-12 flex flex-col justify-center space-y-4">
              {data.promoSection.badge && (
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#D9D6F7]">
                  {data.promoSection.badge}
                </p>
              )}
              <h2
                className="font-serif text-3xl sm:text-4xl font-semibold text-white leading-tight"
                style={{ textWrap: 'balance' }}
              >
                {data.promoSection.heading}
              </h2>
              {data.promoSection.description && (
                <p className="text-sm sm:text-base text-[#D9D6F7]/90 leading-relaxed max-w-xl">
                  {data.promoSection.description}
                </p>
              )}
              {data.promoSection.ctaText && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => navigate(data.promoSection.ctaLink || '/shop')}
                    className="inline-flex items-center gap-2 px-6 py-3 bg-white text-[#1B1E32] text-sm font-semibold rounded-full hover:bg-[#ECE7FA] transition-colors whitespace-nowrap"
                  >
                    <span>{data.promoSection.ctaText}</span>
                    <ArrowRight className="w-4 h-4 text-[#6268BF]" />
                  </button>
                </div>
              )}
            </div>
            <div className="lg:col-span-5 min-h-[240px] bg-[#1B1E32]">
              {data.promoSection.imageUrl ? (
                <img
                  src={data.promoSection.imageUrl}
                  alt={data.promoSection.heading}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center p-8 bg-gradient-to-br from-[#2B3056] to-[#1B1E32]">
                  <Sparkles className="w-12 h-12 text-[#D9D6F7]/60" />
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 7. Modular Content Sections */}
      {enabledSections.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 lg:pt-16 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {enabledSections.map((sec, idx) => (
              <div
                key={sec.id}
                className="rounded-3xl border border-[#ECE7F7] bg-white p-7 sm:p-8 flex flex-col justify-between shadow-[0_8px_24px_rgba(35,39,69,0.04)]"
                style={sec.backgroundColor ? { backgroundColor: sec.backgroundColor } : undefined}
              >
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-[#5A60B8] tabular-nums">
                    {String(idx + 1).padStart(2, '0')}. {sec.subtitle || 'Campaign Highlight'}
                  </p>
                  <h3 className="font-serif text-2xl font-semibold text-[#1B1E32]">
                    {sec.title}
                  </h3>
                  <p className="text-sm text-[#4B506B] leading-relaxed whitespace-pre-line">
                    {sec.description}
                  </p>
                </div>
                {sec.buttonText && (
                  <div className="pt-5">
                    <button
                      type="button"
                      onClick={() => navigate(sec.buttonLink || '/shop')}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#232745] hover:text-[#6268BF] transition-colors"
                    >
                      <span>{sec.buttonText}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 8. FAQ Accordion */}
      {data.faqSection?.enabled && enabledFaqs.length > 0 && (
        <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 lg:pt-16">
          <div className="text-center mb-8">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#5A60B8] mb-1">
              Questions &amp; Answers
            </p>
            <h2 className="font-serif text-2xl sm:text-4xl font-semibold text-[#1B1E32]">
              {data.faqSection.title || 'Frequently Asked Questions'}
            </h2>
          </div>
          <div className="space-y-3">
            {enabledFaqs.map((faq) => {
              const isOpen = openFaqId === faq.id;
              return (
                <div
                  key={faq.id}
                  className="bg-white rounded-2xl border border-[#ECE7F7] overflow-hidden"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                    className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 hover:bg-[#F9F7FE] transition-colors"
                  >
                    <span className="font-medium text-sm sm:text-base text-[#1B1E32]">
                      {faq.question}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#5A60B8] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-sm text-[#4B506B] leading-relaxed border-t border-[#F2EEF9] pt-3">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 9. Bottom Conversion CTA */}
      {data.ctaSection?.enabled && (
        <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 lg:pt-16">
          <div className="rounded-3xl bg-[#F4F1FA] border border-[#E2DAF5] p-8 sm:p-12 text-center space-y-4">
            <h2
              className="font-serif text-3xl sm:text-4xl font-semibold text-[#1B1E32]"
              style={{ textWrap: 'balance' }}
            >
              {data.ctaSection.heading}
            </h2>
            {data.ctaSection.description && (
              <p className="text-sm sm:text-base text-[#4B506B] max-w-2xl mx-auto leading-relaxed">
                {data.ctaSection.description}
              </p>
            )}
            {data.ctaSection.buttonText && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => navigate(data.ctaSection.buttonLink || '/shop')}
                  className="inline-flex items-center gap-2 px-7 py-3.5 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] transition-colors shadow-[0_12px_26px_rgba(35,39,69,0.16)]"
                >
                  <span>{data.ctaSection.buttonText}</span>
                  <ArrowRight className="w-4 h-4 text-[#D9D6F7]" />
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 10. Optional Sticky Quick CTA (slim to respect mobile sticky budget) */}
      {data.settings?.enableFloatingCta && data.ctaSection?.buttonText && (
        <div className="fixed bottom-[68px] lg:bottom-6 left-1/2 -translate-x-1/2 z-30 no-print">
          <button
            type="button"
            onClick={() => navigate(data.ctaSection.buttonLink || data.hero.primaryButtonLink || '/shop')}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#232745] text-white text-xs sm:text-sm font-semibold rounded-full shadow-[0_12px_30px_rgba(27,30,50,0.28)] hover:bg-[#161930] transition-all whitespace-nowrap"
          >
            <span>{data.ctaSection.buttonText || data.hero.primaryButtonText}</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#D9D6F7]" />
          </button>
        </div>
      )}
    </main>
  );
};
