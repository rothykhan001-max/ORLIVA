import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Droplets,
  Headphones,
  Lock,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Sun,
  Truck,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useStore } from '../context/StoreContext';
import { TRANSLATIONS } from '../data/i18n';
import { PRODUCT_CATEGORIES, type Product } from '../types/orliva';
import { ProductCard } from '../components/ProductCard';
import { HomepageHeroMedia } from '../components/HomepageHeroMedia';
import { PromotionalCampaignSlot } from '../components/PromotionalCampaignSlot';
import { resolveActivePublishedPromo } from '../utils/promoCampaigns';
import { formatBDT, getEffectiveProductPrice } from '../utils/commerce';
import {
  getLocalizedCategoryLabel,
  getLocalizedProductName,
} from '../utils/productLocalization';
import botanicalLabImg from '../assets/images/orliva_botanical_lab_1797252487871.jpg';
import ritualEditorialImg from '../assets/images/orliva_ritual_editorial_1797252397394.jpg';
import atelierEditorialImg from '../assets/images/orliva_lavender_atelier_1797252395485.jpg';

type CollectionTab = 'featured' | 'bestSeller' | 'newArrival' | 'trending';

const LUXURY_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

interface ConcernDefinition {
  id: string;
  labelEn: string;
  labelBn: string;
  summaryEn: string;
  summaryBn: string;
  keywords: string[];
  query: string;
  tint: string;
}

const CONCERN_CATALOG: ConcernDefinition[] = [
  {
    id: 'hydration',
    labelEn: 'Hydration & Barrier Care',
    labelBn: 'আর্দ্রতা ও ব্যারিয়ার যত্ন',
    summaryEn: 'Replenish moisture and calm stressed, dehydrated skin.',
    summaryBn: 'ত্বকের আর্দ্রতা ফিরিয়ে আনুন এবং ব্যারিয়ার সুরক্ষিত রাখুন।',
    keywords: ['hydrat', 'moistur', 'ceramide', 'hyaluronic', 'barrier', 'dry'],
    query: 'hydrat',
    tint: 'bg-[#EAF2FD]',
  },
  {
    id: 'radiance',
    labelEn: 'Radiance & Brightening',
    labelBn: 'উজ্জ্বলতা ও গ্লো',
    summaryEn: 'Target dullness and uneven tone for luminous clarity.',
    summaryBn: 'নিস্তেজ ভাব দূর করে প্রাকৃতিক উজ্জ্বলতা ফিরিয়ে আনুন।',
    keywords: ['bright', 'glow', 'radiance', 'vitamin c', 'niacinamide', 'serum', 'tone'],
    query: 'serum',
    tint: 'bg-[#F3EFFB]',
  },
  {
    id: 'sun-protection',
    labelEn: 'Daily UV Protection',
    labelBn: 'প্রতিদিনের সূর্য সুরক্ষা',
    summaryEn: 'Weightless broad-spectrum defense with zero white cast.',
    summaryBn: 'হালকা ও হোয়াইট-কাস্ট মুক্ত দৈনন্দিন সান প্রোটেকশন।',
    keywords: ['spf', 'sunscreen', 'uv', 'pa+', 'sun'],
    query: 'sunscreen',
    tint: 'bg-[#EEF6FB]',
  },
  {
    id: 'gentle-cleanse',
    labelEn: 'Gentle Cleansing & Pores',
    labelBn: 'কোমল ক্লিনজিং ও পোর কেয়ার',
    summaryEn: 'Low-pH purification that respects natural skin oils.',
    summaryBn: 'লো-পিএইচ ক্লিনজার যা ত্বকের প্রাকৃতিক আর্দ্রতা বজায় রাখে।',
    keywords: ['cleans', 'face wash', 'pore', 'foam', 'gel', 'salicylic'],
    query: 'cleanser',
    tint: 'bg-[#F4F1FA]',
  },
  {
    id: 'hair-nourish',
    labelEn: 'Hair Repair & Silkiness',
    labelBn: 'চুলের পুষ্টি ও উজ্জ্বলতা',
    summaryEn: 'Botanical oils and scalp care for resilient, glossy strands.',
    summaryBn: 'চুলের গোড়া মজবুত ও মসৃণ করতে প্রাকৃতিক তেল ও শ্যাম্পু।',
    keywords: ['hair', 'argan', 'shampoo', 'scalp', 'elixir', 'keratin'],
    query: 'hair',
    tint: 'bg-[#EEF2FC]',
  },
  {
    id: 'makeup-finish',
    labelEn: 'Soft-Focus Cosmetics',
    labelBn: 'ন্যাচারাল মেকআপ ও কসমেটিকস',
    summaryEn: 'Skin-loving tints and refined color cosmetics.',
    summaryBn: 'ত্বকবান্ধব ও আধুনিক কসমেটিকস কালেকশন।',
    keywords: ['makeup', 'lip', 'tint', 'foundation', 'cosmetic', 'blush'],
    query: 'makeup',
    tint: 'bg-[#F6F0FA]',
  },
];

interface IngredientCandidate {
  name: string;
  nameBn: string;
  roleEn: string;
  roleBn: string;
  matchTerms: string[];
}

const KNOWN_ACTIVES: IngredientCandidate[] = [
  {
    name: 'Niacinamide',
    nameBn: 'নিয়াসিনামাইড',
    roleEn: 'Refines pores, balances excess oil & brightens skin tone.',
    roleBn: 'পোরস মসৃণ করে ও ত্বকের উজ্জ্বলতা বাড়ায়।',
    matchTerms: ['niacinamide', 'vitamin b3'],
  },
  {
    name: 'Hyaluronic Acid',
    nameBn: 'হায়ালুরোনিক অ্যাসিড',
    roleEn: 'Multi-weight humectant for lasting, weightless hydration.',
    roleBn: 'ত্বকে দীর্ঘস্থায়ী ও হালকা আর্দ্রতা ধরে রাখে।',
    matchTerms: ['hyaluronic', 'sodium hyaluronate'],
  },
  {
    name: 'Ceramides',
    nameBn: 'সেরামাইডস',
    roleEn: 'Fortifies the lipid moisture barrier against dryness.',
    roleBn: 'ত্বকের সুরক্ষা স্তর মজবুত ও কোমল রাখে।',
    matchTerms: ['ceramide'],
  },
  {
    name: 'Vitamin C',
    nameBn: 'ভিটামিন সি',
    roleEn: 'Antioxidant luminosity boost for visibly even radiance.',
    roleBn: 'অ্যান্টিঅক্সিডেন্ট উজ্জ্বলতা ও দাগ হালকা করতে সহায়ক।',
    matchTerms: ['vitamin c', 'ascorbic', 'ascorbyl'],
  },
  {
    name: 'Centella Asiatica',
    nameBn: 'সেন্টেলা এশিয়াটিকা',
    roleEn: 'Calms visible redness and comforts sensitive skin.',
    roleBn: 'সংবেদনশীল ত্বক শান্ত ও সতেজ রাখে।',
    matchTerms: ['centella', 'cica', 'madecassoside'],
  },
  {
    name: 'Moroccan Argan Oil',
    nameBn: 'মরক্কান আরগান অয়েল',
    roleEn: 'Cold-pressed vitamin E nourishment for silky hair & skin.',
    roleBn: 'ভিটামিন ই সমৃদ্ধ গভীর পুষ্টি ও মসৃণতা।',
    matchTerms: ['argan'],
  },
  {
    name: 'Squalane',
    nameBn: 'স্কোয়ালেইন',
    roleEn: 'Silky botanical emollient that locks in moisture lightly.',
    roleBn: 'হালকা বোটানিক্যাল ময়েশ্চার লকিং উপাদান।',
    matchTerms: ['squalane'],
  },
  {
    name: 'Salicylic Acid',
    nameBn: 'স্যালিসাইলিক অ্যাসিড',
    roleEn: 'Gentle BHA exfoliation to keep pores visibly clear.',
    roleBn: 'পোরস পরিষ্কার রাখতে কোমল বিএইচএ এক্সফোলিয়েশন।',
    matchTerms: ['salicylic', 'bha'],
  },
  {
    name: 'Peptides',
    nameBn: 'পেপটাইডস',
    roleEn: 'Supports skin elasticity and smooth, supple texture.',
    roleBn: 'ত্বকের দৃঢ়তা ও মসৃণতা বজায় রাখতে সহায়ক।',
    matchTerms: ['peptide'],
  },
  {
    name: 'Green Tea & Botanicals',
    nameBn: 'গ্রিন টি ও বোটানিক্যালস',
    roleEn: 'Soothing antioxidant protection for daily environmental calm.',
    roleBn: 'প্রতিদিনের প্রশান্তিদায়ক অ্যান্টিঅক্সিডেন্ট সুরক্ষা।',
    matchTerms: ['green tea', 'camellia', 'chamomile', 'aloe', 'rose'],
  },
];

function getProductSearchBlob(p: Product): string {
  return [
    p.name,
    p.title,
    p.category,
    p.shortDescription,
    p.description,
    p.ingredients,
    ...(p.tags || []),
    ...(p.benefits || []),
    p.suitability?.purpose,
    p.suitability?.skinType,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export const HomePage: React.FC = () => {
  const {
    products,
    categories,
    getProductStock,
    reviews,
    language,
    navigate,
    storeSettings,
    addToCart,
    homepageCampaigns,
    advertisingSettings,
    homepagePromoSlots,
  } = useStore();
  const [activeTab, setActiveTab] = useState<CollectionTab>('featured');
  const [addedRoutineId, setAddedRoutineId] = useState<string | null>(null);
  const t = TRANSLATIONS[language];

  const activeMobilePromo01 = useMemo(
    () => resolveActivePublishedPromo(homepagePromoSlots?.campaign_01),
    [homepagePromoSlots]
  );
  const activeMobilePromo02 = useMemo(
    () => resolveActivePublishedPromo(homepagePromoSlots?.campaign_02),
    [homepagePromoSlots]
  );
  const activeMobilePromo03 = useMemo(
    () => resolveActivePublishedPromo(homepagePromoSlots?.campaign_03),
    [homepagePromoSlots]
  );

  const filteredCollection = useMemo(() => {
    const matched = products.filter((p) => p[activeTab]).slice(0, 6);
    return matched.length > 0 ? matched : products.slice(0, 6);
  }, [products, activeTab]);

  const visibleReviews = useMemo(
    () => reviews.filter((r) => r.approved).slice(0, 3),
    [reviews]
  );

  // Dynamically derive active concerns strictly from real existing inventory
  const activeConcerns = useMemo(() => {
    return CONCERN_CATALOG.map((concern) => {
      const matchingProducts = products.filter((p) => {
        const blob = getProductSearchBlob(p);
        return concern.keywords.some((kw) => blob.includes(kw));
      });
      return { ...concern, count: matchingProducts.length };
    })
      .filter((c) => c.count > 0)
      .slice(0, 6);
  }, [products]);

  // Dynamically extract real active ingredients actually present in catalog products
  const dynamicIngredients = useMemo(() => {
    const matched = KNOWN_ACTIVES.map((active) => {
      const count = products.filter((p) => {
        const ing = `${p.ingredients || ''} ${p.description || ''}`.toLowerCase();
        return active.matchTerms.some((term) => ing.includes(term));
      }).length;
      return { ...active, count };
    }).filter((item) => item.count > 0);
    return matched.slice(0, 6);
  }, [products]);

  // Real categories with real cover image from Admin Categories or existing catalog
  const categoryCards = useMemo(() => {
    const activeAdminCats = (categories || [])
      .filter((c) => c.active)
      .sort((a, b) => a.displayOrder - b.displayOrder);
    const orderedNames = Array.from(
      new Set([
        ...activeAdminCats.map((c) => c.name),
        ...products.map((p) => p.category).filter(Boolean),
        ...PRODUCT_CATEGORIES,
      ])
    );
    const catByName = new Map(activeAdminCats.map((c) => [c.name, c]));
    return orderedNames
      .map((category) => {
        const items = products.filter((p) => p.category === category);
        const adminCat = catByName.get(category);
        return {
          category,
          count: items.length,
          coverImage: adminCat?.imageUrl || items[0]?.imageUrl || '',
        };
      })
      .filter((c) => c.count > 0);
  }, [categories, products]);

  // Dynamic brand list from real inventory
  const activeBrands = useMemo(() => {
    return Array.from(new Set(products.map((p) => p.brand).filter(Boolean))).slice(0, 6);
  }, [products]);

  // 3-Step Daily Routine strictly mapped to real in-stock catalog products
  const routineSteps = useMemo(() => {
    const inStock = products.filter((p) => getProductStock(p.id).availableStock > 0);
    const pool = inStock.length > 0 ? inStock : products;
    const findMatch = (keywords: string[], fallbackIdx: number) =>
      pool.find((p) => {
        const blob = `${p.category} ${p.name}`.toLowerCase();
        return keywords.some((kw) => blob.includes(kw));
      }) || pool[fallbackIdx];

    const step1 = findMatch(['cleans', 'face wash', 'wash'], 0);
    const step2 = findMatch(['serum', 'toner', 'elixir', 'essence'], 1);
    const step3 = findMatch(['moistur', 'sunscreen', 'cream', 'spf'], 2);

    return [
      {
        stepNumber: '01',
        titleEn: 'Cleanse & Prep',
        titleBn: 'ক্লিনজিং ও প্রস্তুতি',
        hintEn: 'Sweep away impurities while keeping skin calm and balanced.',
        hintBn: 'ত্বক পরিষ্কার ও সতেজ রাখুন প্রাকৃতিক আর্দ্রতা বজায় রেখে।',
        product: step1,
      },
      {
        stepNumber: '02',
        titleEn: 'Treat & Replenish',
        titleBn: 'ট্রিটমেন্ট ও পুষ্টি',
        hintEn: 'Deliver concentrated botanical actives where skin needs them most.',
        hintBn: 'গভীর পুষ্টি ও উজ্জ্বলতার জন্য কার্যকর সিরাম বা এসেন্স।',
        product: step2 && step2.id !== step1?.id ? step2 : pool.find((p) => p.id !== step1?.id),
      },
      {
        stepNumber: '03',
        titleEn: 'Seal & Protect',
        titleBn: 'আর্দ্রতা ও সুরক্ষা',
        hintEn: 'Lock in hydration and shield your barrier through the day.',
        hintBn: 'সারা দিনের জন্য আর্দ্রতা ধরে রাখুন ও ত্বক সুরক্ষিত রাখুন।',
        product:
          step3 && step3.id !== step1?.id && step3.id !== step2?.id
            ? step3
            : pool.find((p) => p.id !== step1?.id && p.id !== step2?.id),
      },
    ].filter((s): s is typeof s & { product: Product } => Boolean(s.product));
  }, [products, getProductStock]);

  const handleQuickRoutineAdd = (productId: string) => {
    const added = addToCart(productId, 1);
    if (!added) return;
    setAddedRoutineId(productId);
    window.setTimeout(() => {
      setAddedRoutineId((curr) => (curr === productId ? null : curr));
    }, 1200);
    navigate('/cart');
  };

  // =========================================================================
  // MOBILE STOREFRONT DYNAMIC DATASETS (100% live Firestore & Admin Settings)
  // =========================================================================
  const activeAdminCampaigns = useMemo(() => {
    const now = new Date();
    const priorityRank = { high: 3, normal: 2, low: 1 } as const;
    return (homepageCampaigns || [])
      .filter((c) => {
        if (c.status === 'paused' || c.status === 'draft' || c.status === 'expired') return false;
        if (c.endDate) {
          const end = new Date(`${c.endDate}T${c.endTime || '23:59:59'}`);
          if (!isNaN(end.getTime()) && now > end) return false;
        }
        if (c.status === 'scheduled' && c.startDate) {
          const start = new Date(`${c.startDate}T${c.startTime || '00:00:00'}`);
          if (!isNaN(start.getTime()) && now < start) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const diff = (priorityRank[b.priority] || 1) - (priorityRank[a.priority] || 1);
        return diff !== 0 ? diff : a.displayOrder - b.displayOrder;
      });
  }, [homepageCampaigns]);

  const dealsBanners = useMemo(() => {
    interface DealBannerItem {
      id: string;
      title: string;
      badge: string;
      subtitle: string;
      image: string;
      url: string;
      isProductImage?: boolean;
    }

    const items: DealBannerItem[] = [];

    for (const camp of activeAdminCampaigns) {
      const img =
        camp.imageUrl ||
        camp.posterUrl ||
        camp.productHighlight?.productImage ||
        camp.upcomingProduct?.previewImage;
      if (!img) continue;
      items.push({
        id: `camp-${camp.id}`,
        title: camp.title || camp.campaignName,
        badge: camp.discountText || camp.offerLabel || (language === 'bn' ? 'বিশেষ অফার' : 'Special Offer'),
        subtitle: camp.description || camp.offerLabel || '',
        image: img,
        url: camp.ctaUrl || (camp.productHighlight?.productId ? `/product/${camp.productHighlight.productId}` : '/shop'),
      });
      if (items.length >= 4) break;
    }

    if (items.length < 2) {
      const enabledSlides = (storeSettings.heroSlides || [])
        .filter((s) => s.enabled && s.imageUrl)
        .sort((a, b) => a.displayOrder - b.displayOrder);
      for (const slide of enabledSlides) {
        if (items.length >= 4) break;
        items.push({
          id: `slide-${slide.id}`,
          title: slide.title || (language === 'bn' ? 'বিশেষ কালেকশন' : 'Exclusive Edit'),
          badge: slide.offerLabel || (language === 'bn' ? 'অফার' : 'Hot Deal'),
          subtitle: slide.subtitle || '',
          image: slide.imageUrl,
          url: slide.ctaUrl || '/shop',
        });
      }
    }

    // Supplement dynamically from real discounted / featured Firestore products if fewer than 2 banners exist
    if (items.length < 2) {
      const discounted = [...products]
        .filter((p) => {
          const eff = getEffectiveProductPrice(p);
          const cmp = Math.max(p.regularPrice, p.sellingPrice);
          return cmp > eff && (p.mainImageUrl || p.imageUrl);
        })
        .sort((a, b) => {
          const cmpA = Math.max(a.regularPrice, a.sellingPrice);
          const cmpB = Math.max(b.regularPrice, b.sellingPrice);
          return (cmpB - getEffectiveProductPrice(b)) / cmpB - (cmpA - getEffectiveProductPrice(a)) / cmpA;
        });
      const pool = discounted.length >= 2 ? discounted : products.filter((p) => p.mainImageUrl || p.imageUrl);
      for (const p of pool) {
        if (items.length >= 4) break;
        const eff = getEffectiveProductPrice(p);
        const cmp = Math.max(p.regularPrice, p.sellingPrice);
        const pct = cmp > eff ? Math.round(((cmp - eff) / cmp) * 100) : 0;
        items.push({
          id: `prod-deal-${p.id}`,
          title: getLocalizedProductName(p, language),
          badge: pct > 0 ? `${pct}% OFF` : p.brand,
          subtitle: formatBDT(eff, language),
          image: p.mainImageUrl || p.imageUrl,
          url: `/product/${p.id}`,
          isProductImage: true,
        });
      }
    }

    return items.slice(0, 4);
  }, [activeAdminCampaigns, storeSettings.heroSlides, products, language]);

  const brandSummaries = useMemo(() => {
    const map = new Map<string, { name: string; count: number; maxDiscount: number; image: string }>();
    for (const p of products) {
      const brand = (p.brand || '').trim();
      if (!brand) continue;
      const eff = getEffectiveProductPrice(p);
      const cmp = Math.max(p.regularPrice, p.sellingPrice);
      const pct = cmp > eff ? Math.round(((cmp - eff) / cmp) * 100) : 0;
      const existing = map.get(brand);
      if (existing) {
        existing.count += 1;
        existing.maxDiscount = Math.max(existing.maxDiscount, pct);
        if (!existing.image && (p.mainImageUrl || p.imageUrl)) {
          existing.image = p.mainImageUrl || p.imageUrl;
        }
      } else {
        map.set(brand, {
          name: brand,
          count: 1,
          maxDiscount: pct,
          image: p.mainImageUrl || p.imageUrl || '',
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [products]);

  const topOffersBanners = useMemo(() => {
    interface PromoStripItem {
      id: string;
      eyebrow: string;
      title: string;
      subtitle: string;
      url: string;
      image?: string;
      accent: 'navy' | 'lavender' | 'sky';
    }
    const list: PromoStripItem[] = [];

    if (storeSettings.flashSaleActive && storeSettings.flashSaleLabel) {
      list.push({
        id: 'flash-sale-banner',
        eyebrow: language === 'bn' ? 'ফ্ল্যাশ সেল' : 'Flash Offer',
        title: storeSettings.flashSaleLabel,
        subtitle: language === 'bn' ? 'সীমিত সময়ের বিশেষ ছাড়' : 'Limited-time storewide savings',
        url: '/shop',
        accent: 'navy',
      });
    }

    const storeUpdatedMs = storeSettings?.updatedAt ? new Date(storeSettings.updatedAt).getTime() : 0;
    const advUpdatedMs = advertisingSettings?.updatedAt ? new Date(advertisingSettings.updatedAt).getTime() : 0;
    const activeOffer =
      storeUpdatedMs > advUpdatedMs && storeSettings?.heroOffer
        ? storeSettings.heroOffer
        : advertisingSettings?.offerOverlayCard || storeSettings?.heroOffer;

    if (activeOffer?.enabled && activeOffer.heading) {
      list.push({
        id: 'adv-offer-card',
        eyebrow: activeOffer.label || (language === 'bn' ? 'বিশেষ অফার' : 'Featured Offer'),
        title: activeOffer.heading,
        subtitle: activeOffer.description || '',
        url: activeOffer.ctaUrl || '/shop',
        accent: 'lavender',
      });
    }

    for (const brand of brandSummaries.slice(0, 6)) {
      list.push({
        id: `brand-offer-${brand.name}`,
        eyebrow:
          brand.maxDiscount > 0
            ? language === 'bn'
              ? `সর্বোচ্চ ${brand.maxDiscount}% ছাড়`
              : `Up to ${brand.maxDiscount}% Off`
            : language === 'bn'
              ? '১০০% অথেনটিক'
              : '100% Authentic',
        title: brand.name,
        subtitle:
          language === 'bn'
            ? `${brand.count} টি পণ্য উপলব্ধ`
            : `${brand.count} curated ${brand.count === 1 ? 'formulation' : 'formulations'}`,
        url: `/shop?brand=${encodeURIComponent(brand.name)}`,
        image: brand.image,
        accent: list.length % 2 === 0 ? 'sky' : 'lavender',
      });
    }

    return list.slice(0, 8);
  }, [
    storeSettings.flashSaleActive,
    storeSettings.flashSaleLabel,
    storeSettings.updatedAt,
    storeSettings.heroOffer,
    advertisingSettings,
    brandSummaries,
    language,
  ]);

  const bestSellersMobile = useMemo(() => {
    const flagged = products.filter((p) => p.bestSeller);
    const base = flagged.length >= 2 ? flagged : [...products].sort((a, b) => b.reviewCount - a.reviewCount);
    return base.slice(0, 6);
  }, [products]);

  const newArrivalsMobile = useMemo(() => {
    const flagged = products.filter((p) => p.newArrival);
    const base =
      flagged.length >= 2
        ? flagged
        : [...products].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return base.slice(0, 8);
  }, [products]);

  const trendingMobile = useMemo(() => {
    const flagged = products.filter((p) => p.trending);
    const base = flagged.length >= 2 ? flagged : [...products].sort((a, b) => b.rating - a.rating);
    return base.slice(0, 8);
  }, [products]);

  const specialOffersMobile = useMemo(() => {
    return products
      .filter((p) => Math.max(p.regularPrice, p.sellingPrice) > getEffectiveProductPrice(p))
      .sort((a, b) => {
        const cmpA = Math.max(a.regularPrice, a.sellingPrice);
        const cmpB = Math.max(b.regularPrice, b.sellingPrice);
        return (cmpB - getEffectiveProductPrice(b)) / cmpB - (cmpA - getEffectiveProductPrice(a)) / cmpA;
      })
      .slice(0, 6);
  }, [products]);

  const recommendedMobile = useMemo(() => {
    const flagged = products.filter((p) => p.featured);
    return (flagged.length >= 2 ? flagged : products).slice(0, 6);
  }, [products]);

  return (
    <main>
      {/* ================================================================= */}
      {/* MOBILE & TABLET STOREFRONT (< 1024px) — SHAJGOJ-INSPIRED LAYOUT   */}
      {/* ================================================================= */}
      <div className="lg:hidden bg-[#FBF9FE] pb-4 space-y-6">
        {/* 1. COMPACT MOBILE HERO SECTION (Preserves Admin Hero Media/Slideshow/Video) */}
        <section className="px-3 sm:px-5 pt-3">
          <div className="rounded-2xl overflow-hidden bg-[#F3EFFB] shadow-[0_10px_28px_rgba(35,39,69,0.08)] ring-1 ring-[#E7E1F6]">
            <HomepageHeroMedia compactMobile />
          </div>

          <div className="mt-3 bg-white rounded-2xl border border-[#ECE7F7] px-3.5 py-3 shadow-[0_6px_18px_rgba(35,39,69,0.04)]">
            <h1 className="font-serif text-xl sm:text-2xl font-semibold text-[#1B1E32] leading-snug">
              {language === 'en' ? storeSettings.heroTitle : t.heroHeadline}
            </h1>
            <p className="text-xs sm:text-sm text-[#4B506B] mt-1 line-clamp-2 leading-relaxed">
              {language === 'en' ? storeSettings.heroSubtitle : t.heroSubtitle}
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-4 bg-[#232745] text-white text-xs font-semibold rounded-full active:scale-[0.98] transition-all"
              >
                <span>{t.shopNow}</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#D9D6F7]" />
              </button>
              <button
                type="button"
                onClick={() => navigate('/verify-product')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 bg-[#F3EFFB] text-[#232745] text-xs font-semibold rounded-full border border-[#E2DBF4] active:scale-[0.98] transition-all"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#6268BF] shrink-0" />
                <span className="truncate">{t.verifyProduct}</span>
              </button>
            </div>
            <div className="mt-2.5 pt-2.5 border-t border-[#F1ECFA] grid grid-cols-3 gap-1 text-center text-[10px] font-medium text-[#4B506B]">
              <span className="truncate">{language === 'bn' ? '১০০% আসল' : '100% Verified'}</span>
              <span className="truncate border-x border-[#EFEBF8]">
                {language === 'bn' ? '৬৪ জেলায় ডেলিভারি' : '64 Districts BD'}
              </span>
              <span className="truncate">COD · bKash · Nagad</span>
            </div>
          </div>
        </section>

        {/* 2. PROMOTIONAL BANNERS BELOW HERO — DEALS YOU CANNOT MISS */}
        {dealsBanners.length > 0 && (
          <section className="px-3 sm:px-5">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="font-sans text-xs sm:text-sm font-bold tracking-[0.08em] uppercase text-[#1B1E32]">
                {language === 'bn' ? 'সেরা ডিলস ও অফার' : 'DEALS YOU CANNOT MISS'}
              </h2>
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="text-[11px] font-semibold text-[#5A60B8] inline-flex items-center gap-0.5"
              >
                <span>{language === 'bn' ? 'সব দেখুন' : 'View All'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              {dealsBanners.map((deal) => (
                <button
                  key={deal.id}
                  type="button"
                  onClick={() => navigate(deal.url)}
                  className="group relative rounded-xl overflow-hidden aspect-[4/3] bg-[#F3EFFB] border border-[#E7E1F6] text-left shadow-[0_4px_14px_rgba(35,39,69,0.05)] active:scale-[0.98] transition-transform"
                >
                  <img
                    src={deal.image}
                    alt={deal.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className={`w-full h-full ${
                      deal.isProductImage ? 'object-contain p-3 bg-white' : 'object-cover'
                    } transition-transform duration-300 group-hover:scale-[1.03]`}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#1B1E32]/82 via-[#1B1E32]/20 to-transparent" />
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#232745]/92 text-white text-[9px] font-bold tracking-wide uppercase max-w-[85%] truncate">
                    {deal.badge}
                  </span>
                  <div className="absolute inset-x-2 bottom-2 text-white">
                    <p className="text-[11px] sm:text-xs font-semibold leading-tight line-clamp-2">
                      {deal.title}
                    </p>
                    {deal.subtitle && (
                      <p className="text-[10px] text-[#E6E2FA] mt-0.5 truncate">{deal.subtitle}</p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* 3. TOP BRANDS & OFFERS — HORIZONTAL SWIPEABLE BANNERS + BRAND CHIPS */}
        {topOffersBanners.length > 0 && (
          <section className="space-y-2.5">
            <div className="px-3 sm:px-5 flex items-center justify-between">
              <h2 className="font-sans text-xs sm:text-sm font-bold tracking-[0.08em] uppercase text-[#1B1E32]">
                {language === 'bn' ? 'শীর্ষ ব্র্যান্ড ও অফার' : 'TOP BRANDS & OFFERS'}
              </h2>
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="text-[11px] font-semibold text-[#5A60B8] inline-flex items-center gap-0.5"
              >
                <span>{language === 'bn' ? 'সব ব্র্যান্ড' : 'All Brands'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory no-scrollbar px-3 sm:px-5 pb-1">
              {topOffersBanners.map((offer) => (
                <button
                  key={offer.id}
                  type="button"
                  onClick={() => navigate(offer.url)}
                  className={`snap-start shrink-0 w-[236px] sm:w-[260px] rounded-2xl p-3 text-left flex items-center justify-between gap-2.5 border active:scale-[0.98] transition-transform ${
                    offer.accent === 'navy'
                      ? 'bg-[#232745] text-white border-[#232745]'
                      : offer.accent === 'sky'
                        ? 'bg-gradient-to-br from-[#EDF4FE] to-white text-[#1B1E32] border-[#DCE7FA]'
                        : 'bg-gradient-to-br from-[#F3EFFB] to-white text-[#1B1E32] border-[#E6DFF6]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <span
                      className={`inline-block text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full mb-1.5 ${
                        offer.accent === 'navy'
                          ? 'bg-white/15 text-[#E8E5FA]'
                          : 'bg-[#232745]/8 text-[#5A60B8]'
                      }`}
                    >
                      {offer.eyebrow}
                    </span>
                    <p className="font-serif text-base font-semibold leading-tight line-clamp-1">
                      {offer.title}
                    </p>
                    {offer.subtitle && (
                      <p
                        className={`text-[11px] mt-0.5 line-clamp-1 ${
                          offer.accent === 'navy' ? 'text-[#D9D6F7]' : 'text-[#4B506B]'
                        }`}
                      >
                        {offer.subtitle}
                      </p>
                    )}
                  </div>
                  {offer.image ? (
                    <div className="w-14 h-14 rounded-xl bg-white border border-[#ECE7F7] p-1.5 shrink-0 flex items-center justify-center">
                      <img
                        src={offer.image}
                        alt={offer.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  ) : (
                    <div
                      className={`w-10 h-10 rounded-xl shrink-0 flex items-center justify-center ${
                        offer.accent === 'navy' ? 'bg-white/12 text-[#D9D6F7]' : 'bg-white text-[#6268BF]'
                      }`}
                    >
                      <ArrowUpRight className="w-4 h-4" />
                    </div>
                  )}
                </button>
              ))}
            </div>

            {brandSummaries.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-3 sm:px-5">
                {brandSummaries.slice(0, 10).map((b) => (
                  <button
                    key={b.name}
                    type="button"
                    onClick={() => navigate(`/shop?brand=${encodeURIComponent(b.name)}`)}
                    className="shrink-0 px-3 py-1.5 rounded-full bg-white border border-[#E7E1F6] text-[11px] font-semibold text-[#1B1E32] hover:border-[#6268BF] transition-colors whitespace-nowrap"
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* 4. SHOP BY CATEGORY — COMPACT HORIZONTAL VISUAL CARDS */}
        {categoryCards.length > 0 && (
          <section className="space-y-2.5">
            <div className="px-3 sm:px-5 flex items-center justify-between">
              <h2 className="font-sans text-xs sm:text-sm font-bold tracking-[0.08em] uppercase text-[#1B1E32]">
                {language === 'bn' ? 'ক্যাটাগরি অনুযায়ী শপ করুন' : 'SHOP BY CATEGORY'}
              </h2>
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="text-[11px] font-semibold text-[#5A60B8] inline-flex items-center gap-0.5"
              >
                <span>{language === 'bn' ? 'সব দেখুন' : 'See All'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="flex gap-2.5 overflow-x-auto no-scrollbar px-3 sm:px-5 pb-1">
              {categoryCards.map((cat) => (
                <button
                  key={cat.category}
                  type="button"
                  onClick={() => navigate(`/shop?category=${encodeURIComponent(cat.category)}`)}
                  className="shrink-0 w-[86px] sm:w-[98px] flex flex-col items-center text-center group active:scale-[0.97] transition-transform"
                >
                  <div className="w-full aspect-square rounded-2xl bg-white border border-[#E8E2F6] p-2 flex items-center justify-center overflow-hidden shadow-[0_4px_12px_rgba(35,39,69,0.04)] group-hover:border-[#6268BF]">
                    <img
                      src={cat.coverImage || atelierEditorialImg}
                      alt={getLocalizedCategoryLabel(cat.category, language)}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <span className="mt-1.5 text-[11px] font-semibold text-[#1B1E32] leading-tight line-clamp-2 w-full">
                    {getLocalizedCategoryLabel(cat.category, language)}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* 5. BEST SELLERS — COMPACT 2-COLUMN MOBILE PRODUCT GRID */}
        {bestSellersMobile.length > 0 && (
          <section className="px-3 sm:px-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-sans text-xs sm:text-sm font-bold tracking-[0.08em] uppercase text-[#1B1E32]">
                {t.bestSellersTitle}
              </h2>
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="text-[11px] font-semibold text-[#5A60B8] inline-flex items-center gap-0.5"
              >
                <span>{language === 'bn' ? 'সব দেখুন' : 'See All'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3">
              {bestSellersMobile.map((product) => (
                <ProductCard key={`bs-${product.id}`} product={product} />
              ))}
            </div>
          </section>
        )}

        {/* 6. NEW ARRIVALS — HORIZONTAL COMPACT PRODUCT CAROUSEL */}
        {newArrivalsMobile.length > 0 && (
          <section className="space-y-2.5">
            <div className="px-3 sm:px-5 flex items-center justify-between">
              <h2 className="font-sans text-xs sm:text-sm font-bold tracking-[0.08em] uppercase text-[#1B1E32]">
                {t.newArrivalsTitle}
              </h2>
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="text-[11px] font-semibold text-[#5A60B8] inline-flex items-center gap-0.5"
              >
                <span>{language === 'bn' ? 'সব দেখুন' : 'See All'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory no-scrollbar px-3 sm:px-5 pb-1">
              {newArrivalsMobile.map((product) => (
                <div key={`na-${product.id}`} className="w-[156px] sm:w-[176px] shrink-0 snap-start">
                  <ProductCard product={product} compact />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 7. TRENDING PRODUCTS — HORIZONTAL COMPACT PRODUCT CAROUSEL */}
        {trendingMobile.length > 0 && (
          <section className="space-y-2.5">
            <div className="px-3 sm:px-5 flex items-center justify-between">
              <h2 className="font-sans text-xs sm:text-sm font-bold tracking-[0.08em] uppercase text-[#1B1E32]">
                {t.trendingTitle}
              </h2>
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="text-[11px] font-semibold text-[#5A60B8] inline-flex items-center gap-0.5"
              >
                <span>{language === 'bn' ? 'সব দেখুন' : 'See All'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory no-scrollbar px-3 sm:px-5 pb-1">
              {trendingMobile.map((product) => (
                <div key={`tr-${product.id}`} className="w-[156px] sm:w-[176px] shrink-0 snap-start">
                  <ProductCard product={product} compact />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 8. SPECIAL OFFERS — DISCOUNTED LIVE FIRESTORE PRODUCTS */}
        {specialOffersMobile.length > 0 && (
          <section className="px-3 sm:px-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-sans text-xs sm:text-sm font-bold tracking-[0.08em] uppercase text-[#1B1E32]">
                {language === 'bn' ? 'স্পেশাল অফার' : 'SPECIAL OFFERS'}
              </h2>
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="text-[11px] font-semibold text-[#5A60B8] inline-flex items-center gap-0.5"
              >
                <span>{language === 'bn' ? 'সব দেখুন' : 'See All'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3">
              {specialOffersMobile.map((product) => (
                <ProductCard key={`so-${product.id}`} product={product} />
              ))}
            </div>
          </section>
        )}

        {/* 8b. ACTIVE PROMOTIONAL BANNER (CAMPAIGN 01 & 03) ON MOBILE WHEN PUBLISHED */}
        {activeMobilePromo03 && (
          <section className="px-3 sm:px-5">
            <PromotionalCampaignSlot
              slotId="campaign_03"
              fallbackImage={botanicalLabImg}
              fallbackAlt="ORLIVA Botanical Ingredient Library"
              compact
              containerClassName="rounded-2xl overflow-hidden bg-[#EAF2FD] border border-[#E4DEF4] shadow-[0_6px_18px_rgba(35,39,69,0.06)] aspect-[4/3]"
            />
          </section>
        )}

        {activeMobilePromo01 && (
          <section className="px-3 sm:px-5">
            <PromotionalCampaignSlot
              slotId="campaign_01"
              fallbackImage={ritualEditorialImg}
              fallbackAlt="ORLIVA Daily Skincare Ritual"
              compact
              containerClassName="rounded-2xl overflow-hidden border border-[#E4DEF4] bg-white shadow-[0_6px_18px_rgba(35,39,69,0.06)] aspect-[16/9]"
            />
          </section>
        )}

        {/* 9. RECOMMENDED FOR YOU — 2-COLUMN COMPACT GRID */}
        {recommendedMobile.length > 0 && (
          <section className="px-3 sm:px-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-sans text-xs sm:text-sm font-bold tracking-[0.08em] uppercase text-[#1B1E32]">
                {language === 'bn' ? 'আপনার জন্য নির্বাচিত' : 'RECOMMENDED FOR YOU'}
              </h2>
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="text-[11px] font-semibold text-[#5A60B8] inline-flex items-center gap-0.5"
              >
                <span>{language === 'bn' ? 'সব পণ্য' : 'Full Catalog'}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3">
              {recommendedMobile.map((product) => (
                <ProductCard key={`rec-${product.id}`} product={product} />
              ))}
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="w-full py-2.5 px-4 bg-white border border-[#DCD5F2] text-[#1B1E32] text-xs font-semibold rounded-full hover:bg-[#232745] hover:text-white transition-colors inline-flex items-center justify-center gap-1.5"
              >
                <span>
                  {language === 'bn'
                    ? `সম্পূর্ণ কালেকশন দেখুন (${products.length} টি পণ্য)`
                    : `Explore Full Catalog (${products.length} Products)`}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </section>
        )}

        {/* 10. AUTHENTICITY VERIFICATION & REAL APPROVED REVIEWS (MOBILE) */}
        <section id="about-orliva-mobile" className="px-3 sm:px-5 space-y-4">
          <div className="bg-white rounded-2xl border border-[#E7E1F6] p-4 shadow-[0_6px_18px_rgba(35,39,69,0.04)]">
            {activeMobilePromo02 && (
              <PromotionalCampaignSlot
                slotId="campaign_02"
                fallbackImage={atelierEditorialImg}
                fallbackAlt="About ORLIVA Authentic Skincare"
                compact
                containerClassName="mb-3 rounded-xl overflow-hidden bg-[#F3EFFB] border border-[#E7E1F6] aspect-[4/3]"
              />
            )}
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.12em] text-[#5A60B8] mb-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'ORLIVA অথেনটিসিটি' : 'ORLIVA Authenticity Registry'}</span>
            </div>
            <h2 className="font-serif text-xl font-semibold text-[#1B1E32] leading-snug">
              {language === 'bn'
                ? 'প্রতিটি পণ্যে ইউনিক ORLIVA সিরিয়াল ও কিউআর কোড।'
                : 'Every Unit Carries a Unique Serial & QR Code.'}
            </h2>
            <p className="text-xs text-[#4B506B] mt-1.5 leading-relaxed">
              {storeSettings.brandDescription ||
                'Scan the QR seal or enter the serial number on your bottle to verify authenticity before first use.'}
            </p>
            <button
              type="button"
              onClick={() => navigate('/verify-product')}
              className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 bg-[#232745] text-white text-xs font-semibold rounded-full active:scale-[0.98] transition-all"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#D9D6F7]" />
              <span>{language === 'bn' ? 'সিরিয়াল কোড যাচাই করুন' : 'Verify a Serial Code'}</span>
            </button>
          </div>

          {visibleReviews.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="font-sans text-xs sm:text-sm font-bold tracking-[0.08em] uppercase text-[#1B1E32]">
                {t.customerReviews}
              </h2>
              <div className="flex gap-2.5 overflow-x-auto snap-x no-scrollbar pb-1">
                {visibleReviews.map((review) => (
                  <div
                    key={`m-rev-${review.id}`}
                    className="snap-start shrink-0 w-[250px] bg-white rounded-2xl p-3.5 border border-[#ECE7F7] flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center gap-0.5 mb-2">
                        {Array.from({ length: Math.min(5, Math.max(1, review.rating)) }).map((_, idx) => (
                          <Star key={idx} className="w-3.5 h-3.5 text-[#6268BF] fill-[#6268BF]" />
                        ))}
                      </div>
                      <p className="text-xs text-[#4B506B] leading-relaxed line-clamp-3">{review.comment}</p>
                    </div>
                    <p className="mt-3 pt-2 border-t border-[#F1ECFA] text-[11px] font-semibold text-[#1B1E32] truncate">
                      {review.authorName} ·{' '}
                      <span className="font-normal text-[#737894]">
                        {language === 'bn' ? 'যাচাইকৃত ক্রেতা' : 'Verified'}
                      </span>
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* ================================================================= */}
      {/* DESKTOP STOREFRONT (1024px+ / lg:) — PRESERVED LUMINA DESIGN      */}
      {/* ================================================================= */}
      <div className="hidden lg:block">
      {/* ================================================================= */}
      {/* SECTION 1: LUMINA-INSPIRED SPLIT-SCREEN EDITORIAL HERO            */}
      {/* ================================================================= */}
      <section className="relative overflow-hidden bg-gradient-to-br from-white via-[#F9F7FE] to-[#EDF3FC] border-b border-[#ECE7F7]">
        {/* Soft atmospheric lavender & sky ambient washes */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-[#E8E2F9]/55 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 right-12 w-96 h-96 rounded-full bg-[#DCEAFB]/50 blur-3xl"
        />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16 lg:pt-14 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, ease: LUXURY_EASE }}
              className="lg:col-span-5 flex flex-col justify-center"
            >
              <div className="flex items-center gap-3 mb-5">
                <span aria-hidden="true" className="w-8 h-[1px] bg-[#6268BF]" />
                <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#5A60B8]">
                  {t.tagline}
                </p>
              </div>

              <h1
                className="font-serif text-4xl sm:text-5xl lg:text-[3.75rem] font-semibold text-[#1B1E32] leading-[1.06] tracking-[-0.015em] mb-6"
                style={{ textWrap: 'balance' }}
              >
                {language === 'en' ? storeSettings.heroTitle : t.heroHeadline}
              </h1>

              <p className="text-base text-[#4B506B] leading-relaxed mb-9 max-w-lg">
                {language === 'en' ? storeSettings.heroSubtitle : t.heroSubtitle}
              </p>

              <div className="flex flex-wrap items-center gap-3.5 mb-12">
                <button
                  type="button"
                  onClick={() => navigate('/shop')}
                  className="group inline-flex items-center gap-2.5 px-7 py-3.5 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] active:scale-[0.98] transition-all min-h-[48px] shadow-[0_12px_28px_rgba(35,39,69,0.18)]"
                >
                  <span>{t.shopNow}</span>
                  <ArrowRight className="w-4 h-4 text-[#D9D6F7] transition-transform duration-300 group-hover:translate-x-0.5" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/verify-product')}
                  className="inline-flex items-center gap-2 px-6 py-3.5 bg-white/90 border border-[#DDD6F3] text-[#1B1E32] text-sm font-medium rounded-full hover:bg-[#F3EFFB] hover:border-[#B9B0E6] transition-colors min-h-[48px]"
                >
                  <ShieldCheck className="w-4 h-4 text-[#6268BF]" />
                  <span>{t.verifyProduct}</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-6 border-t border-[#E4DEF4] text-xs text-[#737894]">
                <div>
                  <div className="font-serif text-2xl font-semibold text-[#1B1E32] tabular-nums">100%</div>
                  <div className="mt-0.5">{language === 'bn' ? 'সিরিয়াল নিবন্ধিত' : 'Serial Verified'}</div>
                </div>
                <div>
                  <div className="font-serif text-2xl font-semibold text-[#1B1E32] tabular-nums">64</div>
                  <div className="mt-0.5">{language === 'bn' ? 'জেলায় ডেলিভারি' : 'Districts Covered'}</div>
                </div>
                <div>
                  <div className="font-serif text-2xl font-semibold text-[#1B1E32] tabular-nums">COD</div>
                  <div className="mt-0.5">bKash &amp; Nagad</div>
                </div>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.65, ease: LUXURY_EASE }}
              className="lg:col-span-7 relative rounded-3xl overflow-hidden bg-[#F3EFFB] min-h-[380px] lg:min-h-[540px] shadow-[0_28px_64px_rgba(35,39,69,0.1)] ring-1 ring-[#E4DEF4]"
            >
              <HomepageHeroMedia />
            </motion.div>
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* SECTION 2: TRUST & BRAND ASSURANCE STRIP                          */}
      {/* ================================================================= */}
      <section className="bg-white border-b border-[#EFEBF8]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8">
            {[
              {
                icon: ShieldCheck,
                titleEn: 'Authentic Formulations',
                titleBn: '১০০% আসল পণ্য',
                descEn: 'QR & serial verification on every bottle',
                descBn: 'প্রতিটি পণ্যে সিরিয়াল ও কিউআর যাচাই',
              },
              {
                icon: Lock,
                titleEn: 'Secure Checkout',
                titleBn: 'নিরাপদ পেমেন্ট',
                descEn: 'Cash on Delivery, bKash & Nagad supported',
                descBn: 'ক্যাশ অন ডেলিভারি, বিকাশ ও নগদ',
              },
              {
                icon: Truck,
                titleEn: 'Nationwide Delivery',
                titleBn: 'সারা দেশে ডেলিভারি',
                descEn: 'Dhaka 24–48h · All 64 districts across BD',
                descBn: 'ঢাকায় ২৪–৪৮ ঘণ্টায় এবং ৬৪ জেলায়',
              },
              {
                icon: Headphones,
                titleEn: 'Dedicated Client Care',
                titleBn: 'গ্রাহক সহায়তা',
                descEn: 'Bilingual guidance in English & বাংলা',
                descBn: 'ইংরেজি ও বাংলায় সার্বক্ষণিক সহায়তা',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.titleEn} className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-2xl bg-[#F3EFFB] text-[#5A60B8] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-sans text-sm font-semibold text-[#1B1E32] leading-snug">
                      {language === 'bn' ? item.titleBn : item.titleEn}
                    </h2>
                    <p className="text-xs text-[#737894] mt-0.5 leading-relaxed">
                      {language === 'bn' ? item.descBn : item.descEn}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* SECTION 3: RECOMMENDED / CURATED COLLECTION SHOWCASE              */}
      {/* ================================================================= */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-22">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div>
            <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#5A60B8] mb-2">
              {language === 'bn' ? 'নির্বাচিত ফর্মুলেশন' : 'Recommended For You'}
            </p>
            <h2
              className="font-serif text-3xl sm:text-4xl lg:text-[2.6rem] font-semibold text-[#1B1E32] leading-tight"
              style={{ textWrap: 'balance' }}
            >
              {activeTab === 'featured'
                ? t.featuredTitle
                : activeTab === 'bestSeller'
                  ? t.bestSellersTitle
                  : activeTab === 'newArrival'
                    ? t.newArrivalsTitle
                    : t.trendingTitle}
            </h2>
          </div>

          <div
            role="tablist"
            aria-label="Product collections"
            className="inline-flex flex-wrap items-center gap-1 p-1.5 bg-[#F3EFFB] rounded-full border border-[#E6E0F6]"
          >
            {(
              [
                ['featured', t.featuredTitle],
                ['bestSeller', t.bestSellersTitle],
                ['newArrival', t.newArrivalsTitle],
                ['trending', t.trendingTitle],
              ] as const
            ).map(([key, label]) => {
              const isSelected = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveTab(key)}
                  className={`relative px-4 py-2 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                    isSelected ? 'text-white' : 'text-[#4B506B] hover:text-[#1B1E32]'
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="orliva-collection-tab"
                      transition={{ duration: 0.25, ease: LUXURY_EASE }}
                      className="absolute inset-0 bg-[#232745] rounded-full"
                    />
                  )}
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: LUXURY_EASE }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7"
        >
          {filteredCollection.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </motion.div>

        <div className="mt-12 text-center">
          <button
            type="button"
            onClick={() => navigate('/shop')}
            className="group inline-flex items-center gap-2.5 px-7 py-3.5 bg-white border border-[#DCD5F2] text-[#1B1E32] text-sm font-medium rounded-full hover:bg-[#232745] hover:text-white hover:border-[#232745] transition-all shadow-[0_6px_20px_rgba(35,39,69,0.04)]"
          >
            <span>
              {language === 'bn'
                ? `সম্পূর্ণ কালেকশন দেখুন (${products.length} টি পণ্য)`
                : `Explore Full Catalog (${products.length} Products)`}
            </span>
            <ArrowRight className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-0.5" />
          </button>
        </div>
      </section>

      {/* ================================================================= */}
      {/* SECTION 4: SHOP BY CONCERN (DYNAMICALLY MATCHED TO CATALOG)       */}
      {/* ================================================================= */}
      {activeConcerns.length > 0 && (
        <section className="bg-white border-y border-[#EFEBF8] py-16 lg:py-22">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
              <div>
                <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#5A60B8] mb-2">
                  {language === 'bn' ? 'আপনার প্রয়োজন অনুযায়ী বাছাই করুন' : 'Targeted Care'}
                </p>
                <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#1B1E32]">
                  {language === 'bn' ? 'ত্বক ও চুলের ধরন অনুযায়ী শপ করুন' : 'Shop by Concern'}
                </h2>
              </div>
              <p className="text-sm text-[#4B506B] max-w-md leading-relaxed">
                {language === 'bn'
                  ? 'আপনার ত্বক ও চুলের নির্দিষ্ট যত্নের জন্য বাছাইকৃত আসল ফর্মুলেশন।'
                  : 'Curated directly from ORLIVA’s live inventory to address your daily hydration, glow, and protection goals.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {activeConcerns.map((concern) => (
                <button
                  key={concern.id}
                  type="button"
                  onClick={() => navigate(`/shop?q=${encodeURIComponent(concern.query)}`)}
                  className={`group text-left p-6 sm:p-7 rounded-3xl ${concern.tint} border border-[#E8E2F6] hover:border-[#B9B0E6] hover:-translate-y-0.5 hover:shadow-[0_16px_36px_rgba(35,39,69,0.06)] transition-all duration-200 flex flex-col justify-between min-h-[156px]`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <h3 className="font-serif text-2xl font-semibold text-[#1B1E32] leading-snug group-hover:text-[#4F55B0] transition-colors">
                        {language === 'bn' ? concern.labelBn : concern.labelEn}
                      </h3>
                      <span className="w-8 h-8 rounded-full bg-white/85 flex items-center justify-center text-[#5A60B8] shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
                        <ArrowUpRight className="w-4 h-4" />
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-[#4B506B] leading-relaxed">
                      {language === 'bn' ? concern.summaryBn : concern.summaryEn}
                    </p>
                  </div>
                  <div className="mt-5 pt-3 border-t border-[#1B1E32]/8 text-xs font-medium text-[#5A60B8] tabular-nums">
                    {concern.count}{' '}
                    {language === 'bn'
                      ? 'টি পণ্য উপলব্ধ'
                      : concern.count === 1
                        ? 'matching formulation'
                        : 'matching formulations'}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* SECTION 5: SHOP BY CATEGORY + CURATED BRANDS                      */}
      {/* ================================================================= */}
      {categoryCards.length > 0 && (
        <section className="bg-[#F4F1FA] py-16 lg:py-22 border-b border-[#E7E1F6]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
              <div>
                <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#5A60B8] mb-2">
                  {language === 'bn' ? 'আপনার প্রতিদিনের রুটিন' : 'Curated Categories'}
                </p>
                <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#1B1E32]">
                  {t.shopByCategory}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#232745] hover:text-[#5A60B8] transition-colors self-start md:self-auto"
              >
                <span>{language === 'bn' ? 'সব ক্যাটাগরি দেখুন' : 'Browse all categories'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-14">
              {categoryCards.slice(0, 8).map((cat) => (
                <button
                  key={cat.category}
                  type="button"
                  onClick={() => navigate(`/shop?category=${encodeURIComponent(cat.category)}`)}
                  className="group text-left bg-white rounded-3xl overflow-hidden border border-[#E7E1F6] hover:border-[#B9B0E6] hover:-translate-y-1 hover:shadow-[0_18px_40px_rgba(35,39,69,0.08)] transition-all duration-300 flex flex-col"
                >
                  <div className="aspect-[4/3] w-full bg-[#ECE7F8] overflow-hidden">
                    <img
                      src={cat.coverImage || atelierEditorialImg}
                      alt={getLocalizedCategoryLabel(cat.category, language)}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.05]"
                    />
                  </div>
                  <div className="p-5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-serif text-lg font-semibold text-[#1B1E32] leading-snug block truncate group-hover:text-[#5A60B8] transition-colors">
                        {getLocalizedCategoryLabel(cat.category, language)}
                      </span>
                      <span className="text-xs text-[#737894] tabular-nums mt-0.5 block">
                        {cat.count}{' '}
                        {language === 'bn'
                          ? 'টি পণ্য'
                          : cat.count === 1
                            ? 'formulation'
                            : 'formulations'}
                      </span>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-[#6268BF] shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </div>
                </button>
              ))}
            </div>

            {/* Curated Brands Strip — Derived Dynamically from Real Inventory */}
            {activeBrands.length > 0 && (
              <div className="pt-10 border-t border-[#E1DAF4]">
                <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#5A60B8] text-center mb-6">
                  {t.internationalBrands}
                </p>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 text-center">
                  {activeBrands.map((brand) => (
                    <button
                      key={brand}
                      type="button"
                      onClick={() => navigate(`/shop?brand=${encodeURIComponent(brand)}`)}
                      className="py-3.5 px-4 font-serif text-lg text-[#1B1E32]/85 hover:text-[#1B1E32] bg-white/75 hover:bg-white border border-transparent hover:border-[#CFC7EC] rounded-2xl transition-all"
                    >
                      {brand}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* SECTION 6: INGREDIENT LIBRARY (EXTRACTED FROM LIVE CATALOG)       */}
      {/* ================================================================= */}
      {dynamicIngredients.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-22">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-5">
              <PromotionalCampaignSlot
                slotId="campaign_03"
                fallbackImage={botanicalLabImg}
                fallbackAlt="ORLIVA Botanical Ingredient Library"
                containerClassName="rounded-3xl overflow-hidden bg-[#EAF2FD] border border-[#E4DEF4] shadow-[0_22px_52px_rgba(35,39,69,0.08)] aspect-[4/3]"
              />
            </div>

            <div className="lg:col-span-7">
              <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#5A60B8] mb-2">
                {language === 'bn' ? 'স্বচ্ছ উপাদান তালিকা' : 'Ingredient Library'}
              </p>
              <h2
                className="font-serif text-3xl sm:text-4xl font-semibold text-[#1B1E32] leading-tight mb-3"
                style={{ textWrap: 'balance' }}
              >
                {language === 'bn'
                  ? 'আমাদের পণ্যে ব্যবহৃত কার্যকর উপাদানসমূহ'
                  : 'Botanical & Dermatological Actives in Our Catalog'}
              </h2>
              <p className="text-sm text-[#4B506B] leading-relaxed mb-7 max-w-2xl">
                {language === 'bn'
                  ? 'প্রতিটি উপাদানে ক্লিক করে আমাদের স্টকে থাকা সংশ্লিষ্ট আসল পণ্যগুলো দেখুন।'
                  : 'Explore key active ingredients found inside ORLIVA’s current formulations. Select any active to filter matching products.'}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {dynamicIngredients.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    onClick={() => navigate(`/shop?q=${encodeURIComponent(item.matchTerms[0])}`)}
                    className="group text-left p-5 bg-white rounded-2xl border border-[#ECE7F7] hover:border-[#B9B0E6] hover:bg-[#FBF9FE] transition-all flex flex-col justify-between"
                  >
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <span className="font-serif text-xl font-semibold text-[#1B1E32] group-hover:text-[#5A60B8] transition-colors">
                        {language === 'bn' ? item.nameBn : item.name}
                      </span>
                      <span className="text-[11px] font-medium text-[#5A60B8] tabular-nums shrink-0 mt-1">
                        {item.count} {language === 'bn' ? 'টি পণ্য' : item.count === 1 ? 'item' : 'items'}
                      </span>
                    </div>
                    <p className="text-xs text-[#4B506B] leading-relaxed">
                      {language === 'bn' ? item.roleBn : item.roleEn}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* SECTION 7: BUILD YOUR DAILY ROUTINE (REAL INVENTORY STEPS)        */}
      {/* ================================================================= */}
      {routineSteps.length >= 2 && (
        <section className="bg-gradient-to-b from-[#F4F1FA] to-[#EDF3FC]/65 border-y border-[#E7E1F6] py-16 lg:py-22">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end mb-10">
              <div className="lg:col-span-7">
                <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#5A60B8] mb-2">
                  {language === 'bn' ? '৩-ধাপের দৈনন্দিন যত্ন' : 'Build Your Routine'}
                </p>
                <h2
                  className="font-serif text-3xl sm:text-4xl font-semibold text-[#1B1E32] leading-tight"
                  style={{ textWrap: 'balance' }}
                >
                  {language === 'bn'
                    ? 'একটি সহজ ও কার্যকর দৈনন্দিন স্কিনকেয়ার রুটিন'
                    : 'A Calm Three-Step Ritual for Everyday Radiance'}
                </h2>
              </div>
              <div className="lg:col-span-5 lg:text-right">
                <button
                  type="button"
                  onClick={() => navigate('/shop')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-white border border-[#DCD5F2] text-[#1B1E32] text-xs font-semibold rounded-full hover:bg-[#232745] hover:text-white hover:border-[#232745] transition-colors"
                >
                  <span>{language === 'bn' ? 'সব পণ্য দেখুন' : 'Customize in Catalog'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Wide Editorial Lifestyle Anchor Banner (Campaign 01) */}
            <PromotionalCampaignSlot
              slotId="campaign_01"
              fallbackImage={ritualEditorialImg}
              fallbackAlt="ORLIVA Daily Skincare Ritual"
              containerClassName="rounded-3xl overflow-hidden border border-[#E4DEF4] mb-8 aspect-[21/8] min-h-[190px] bg-white shadow-[0_16px_40px_rgba(35,39,69,0.06)]"
            />

            {/* 3 Interactive Real-Catalog Routine Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {routineSteps.map((step) => {
                const localizedName = getLocalizedProductName(step.product, language);
                const isAdded = addedRoutineId === step.product.id;
                return (
                  <div
                    key={step.stepNumber}
                    className="bg-white rounded-3xl p-6 border border-[#E7E1F6] shadow-[0_10px_30px_rgba(35,39,69,0.04)] flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <span className="font-mono text-xs font-semibold text-[#5A60B8]">
                          STEP {step.stepNumber}
                        </span>
                        {step.stepNumber === '01' ? (
                          <Droplets className="w-4 h-4 text-[#6268BF]" />
                        ) : step.stepNumber === '02' ? (
                          <Sparkles className="w-4 h-4 text-[#6268BF]" />
                        ) : (
                          <Sun className="w-4 h-4 text-[#6268BF]" />
                        )}
                      </div>

                      <h3 className="font-serif text-2xl font-semibold text-[#1B1E32] mb-1">
                        {language === 'bn' ? step.titleBn : step.titleEn}
                      </h3>
                      <p className="text-xs text-[#4B506B] leading-relaxed mb-5">
                        {language === 'bn' ? step.hintBn : step.hintEn}
                      </p>

                      {/* Linked Live Product Preview */}
                      <a
                        href={`/product/${step.product.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(`/product/${step.product.id}`);
                        }}
                        className="group flex items-center gap-3.5 p-3 rounded-2xl bg-[#F9F7FE] border border-[#ECE7F7] hover:border-[#C2B9EA] transition-colors mb-4"
                      >
                        <img
                          src={step.product.imageUrl}
                          alt={localizedName}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-16 h-16 rounded-xl object-cover bg-[#F3EFFB] shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-medium text-[#5A60B8] truncate">
                            {step.product.brand}
                          </p>
                          <p className="font-serif text-base font-semibold text-[#1B1E32] truncate group-hover:text-[#5A60B8] transition-colors">
                            {localizedName}
                          </p>
                          <p className="text-xs font-semibold text-[#1B1E32] tabular-nums mt-0.5">
                            {formatBDT(getEffectiveProductPrice(step.product), language)}
                          </p>
                        </div>
                      </a>
                    </div>

                    <div className="flex items-center gap-2.5 pt-2">
                      <button
                        type="button"
                        disabled={getProductStock(step.product.id).availableStock <= 0}
                        onClick={() => handleQuickRoutineAdd(step.product.id)}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold rounded-full transition-all disabled:opacity-40 ${
                          isAdded
                            ? 'bg-[#6268BF] text-white'
                            : 'bg-[#232745] text-white hover:bg-[#161930]'
                        }`}
                      >
                        {isAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>{language === 'bn' ? 'যোগ হয়েছে' : 'Added'}</span>
                          </>
                        ) : (
                          <>
                            <ShoppingBag className="w-3.5 h-3.5 text-[#D9D6F7]" />
                            <span>{t.addToCart}</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate(`/product/${step.product.id}`)}
                        className="py-2.5 px-4 text-xs font-medium text-[#1B1E32] border border-[#E2DBF4] rounded-full hover:bg-[#F3EFFB] transition-colors whitespace-nowrap"
                      >
                        {t.fullDetails}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* SECTION 8: ABOUT ORLIVA + AUTHENTICITY REGISTRY + REAL REVIEWS    */}
      {/* ================================================================= */}
      <section id="about-orliva" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-22">
        {/* About ORLIVA & Serial Authenticity Split Card */}
        <div className="bg-white rounded-3xl border border-[#E7E1F6] overflow-hidden shadow-[0_20px_54px_rgba(35,39,69,0.06)] mb-16 grid grid-cols-1 lg:grid-cols-12">
          <PromotionalCampaignSlot
            slotId="campaign_02"
            fallbackImage={atelierEditorialImg}
            fallbackAlt="About ORLIVA Authentic Skincare"
            containerClassName="lg:col-span-5 bg-[#F3EFFB] min-h-[260px] h-full"
          />
          <div className="lg:col-span-7 p-8 sm:p-10 lg:p-12 flex flex-col justify-center space-y-4">
            <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#5A60B8]">
              {language === 'bn' ? 'আমাদের প্রতিশ্রুতি · ORLIVA অথেনটিসিটি' : 'About ORLIVA · Authenticity Registry'}
            </p>
            <h2
              className="font-serif text-3xl sm:text-4xl font-semibold text-[#1B1E32] leading-tight"
              style={{ textWrap: 'balance' }}
            >
              {language === 'bn'
                ? 'প্রতিটি পণ্যে ইউনিক ORLIVA সিরিয়াল ও কিউআর কোড।'
                : 'Every Unit Carries a Unique ORLIVA Serial & QR Code.'}
            </h2>
            <p className="text-sm text-[#4B506B] leading-relaxed max-w-2xl">
              {storeSettings.brandDescription ||
                'Scan the QR seal or enter the serial number on your bottle to confirm it is registered in ORLIVA’s verified sales batch inventory before first use.'}
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => navigate('/verify-product')}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] active:scale-[0.98] transition-all whitespace-nowrap"
              >
                <ShieldCheck className="w-4 h-4 text-[#D9D6F7]" />
                <span>{language === 'bn' ? 'সিরিয়াল কোড যাচাই করুন' : 'Verify a Serial Code'}</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/shop')}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[#F3EFFB] text-[#232745] text-sm font-medium rounded-full hover:bg-[#E7E1F6] transition-colors whitespace-nowrap"
              >
                <span>{t.shopNow}</span>
                <ArrowRight className="w-4 h-4 text-[#6268BF]" />
              </button>
            </div>
          </div>
        </div>

        {/* Real Approved Customer Reviews (Only renders if real approved reviews exist) */}
        {visibleReviews.length > 0 && (
          <div>
            <div className="mb-9">
              <p className="text-xs font-semibold tracking-[0.14em] uppercase text-[#5A60B8] mb-2">
                {language === 'bn' ? 'আমাদের গ্রাহকদের বাস্তব অভিজ্ঞতা' : 'Trusted Across Bangladesh'}
              </p>
              <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#1B1E32]">
                {t.customerReviews}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {visibleReviews.map((review) => (
                <div
                  key={review.id}
                  className="bg-white rounded-3xl p-6 sm:p-7 border border-[#ECE7F7] flex flex-col justify-between hover:border-[#C8C0EB] transition-colors shadow-[0_8px_28px_rgba(35,39,69,0.03)]"
                >
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-0.5">
                        {Array.from({ length: Math.min(5, Math.max(1, review.rating)) }).map((_, idx) => (
                          <Star key={idx} className="w-4 h-4 text-[#6268BF] fill-[#6268BF]" />
                        ))}
                      </div>
                      <span aria-hidden="true" className="font-serif text-3xl leading-none text-[#CBC3EC]">
                        “
                      </span>
                    </div>
                    <p className="text-sm text-[#4B506B] leading-relaxed mb-6">{review.comment}</p>
                  </div>
                  <div className="pt-4 border-t border-[#EFEBF8] text-xs text-[#737894]">
                    <span className="font-semibold text-[#1B1E32]">{review.authorName}</span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span>{language === 'bn' ? 'যাচাইকৃত ক্রেতা' : 'Verified Buyer'}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
      </div>
    </main>
  );
};
