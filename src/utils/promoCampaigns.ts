import type {
  HomepagePromoAdSettings,
  HomepagePromoSchedule,
  HomepagePromoSlide,
  HomepagePromoSlideshowSettings,
  HomepagePromoSlotConfig,
  HomepagePromoSlotId,
  HomepagePromoSlotSnapshot,
  PromoImageFit,
  PromoLinkType,
  PromoSlotStatus,
} from '../types/orliva';

export interface PromoSlotMeta {
  slotId: HomepagePromoSlotId;
  docId: string;
  title: string;
  sectionName: string;
  description: string;
  recommendedRatio: string;
  desktopAspectClass: string;
}

export const PROMO_SLOT_IDS: HomepagePromoSlotId[] = [
  'campaign_01',
  'campaign_02',
  'campaign_03',
];

export const PROMO_SLOT_METADATA: Record<HomepagePromoSlotId, PromoSlotMeta> = {
  campaign_01: {
    slotId: 'campaign_01',
    docId: 'promo_campaign_01',
    title: 'Campaign 01 – Large Promotional Banner',
    sectionName: 'Daily Skincare Routine Section',
    description:
      'Controls the wide horizontal lifestyle banner above the 3-step Daily Skincare Routine cards.',
    recommendedRatio: '21:8 Wide Horizontal (e.g. 1680×640)',
    desktopAspectClass: 'aspect-[21/8] min-h-[190px]',
  },
  campaign_02: {
    slotId: 'campaign_02',
    docId: 'promo_campaign_02',
    title: 'Campaign 02 – Featured Product Promotion',
    sectionName: 'ORLIVA Product Authenticity & Unique Serial Number Section',
    description:
      'Controls the left-side editorial image beside the ORLIVA Serial & QR Authenticity verification card.',
    recommendedRatio: '4:3 or 5:4 Portrait/Square (e.g. 1000×800)',
    desktopAspectClass: 'min-h-[260px] aspect-[4/3]',
  },
  campaign_03: {
    slotId: 'campaign_03',
    docId: 'promo_campaign_03',
    title: 'Campaign 03 – Product Highlights',
    sectionName: 'Active Ingredients Section',
    description:
      'Controls the visual showcase beside the Active Ingredients library on the homepage.',
    recommendedRatio: '4:3 Landscape (e.g. 1200×900)',
    desktopAspectClass: 'aspect-[4/3]',
  },
};

export function clampSlideshowInterval(seconds: unknown): number {
  const num = Number(seconds);
  if (!Number.isFinite(num)) return 5;
  return Math.min(15, Math.max(3, Math.round(num)));
}

export function createDefaultPromoSlotConfig(
  slotId: HomepagePromoSlotId
): HomepagePromoSlotConfig {
  const meta = PROMO_SLOT_METADATA[slotId];
  return {
    id: slotId,
    slotId,
    campaignName: meta.title,
    active: false,
    status: 'disabled',
    displayMode: 'single',
    slides: [],
    slideshowSettings: {
      autoplay: true,
      intervalSeconds: 5,
      transitionEffect: 'fade',
      showArrows: true,
      showDots: true,
      pauseOnHover: true,
      loop: true,
    },
    imageFit: 'cover',
    adSettings: {
      title: '',
      subtitle: '',
      discountBadge: '',
      offerPercentage: '',
      ctaText: 'Shop Now',
      showText: true,
      showCta: true,
      imageOnlyMode: false,
      linkType: 'none',
      productId: '',
      categorySlug: '',
      customUrl: '',
    },
    schedule: {
      startDateTime: '',
      endDateTime: '',
    },
    publishedSnapshot: null,
  };
}

export function createDefaultPromoSlotsMap(): Record<
  HomepagePromoSlotId,
  HomepagePromoSlotConfig
> {
  return {
    campaign_01: createDefaultPromoSlotConfig('campaign_01'),
    campaign_02: createDefaultPromoSlotConfig('campaign_02'),
    campaign_03: createDefaultPromoSlotConfig('campaign_03'),
  };
}

export function normalizePromoSlotConfig(
  slotId: HomepagePromoSlotId,
  raw?: Partial<HomepagePromoSlotConfig> | null
): HomepagePromoSlotConfig {
  const base = createDefaultPromoSlotConfig(slotId);
  if (!raw || typeof raw !== 'object') return base;

  const normalizeSlides = (list?: HomepagePromoSlide[]): HomepagePromoSlide[] => {
    if (!Array.isArray(list)) return [];
    return list
      .filter((s) => s && typeof s === 'object')
      .map((s, idx) => ({
        id: String(s.id || `${slotId}-slide-${idx + 1}`),
        imageUrl: typeof s.imageUrl === 'string' ? s.imageUrl.trim() : '',
        altText: typeof s.altText === 'string' ? s.altText : '',
        title: typeof s.title === 'string' ? s.title : '',
        subtitle: typeof s.subtitle === 'string' ? s.subtitle : '',
        ctaText: typeof s.ctaText === 'string' ? s.ctaText : '',
        linkType: (s.linkType as PromoLinkType) || 'none',
        productId: typeof s.productId === 'string' ? s.productId : '',
        categorySlug: typeof s.categorySlug === 'string' ? s.categorySlug : '',
        customUrl: typeof s.customUrl === 'string' ? s.customUrl : '',
        displayOrder: Number.isFinite(Number(s.displayOrder)) ? Number(s.displayOrder) : idx + 1,
      }))
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((s, idx) => ({ ...s, displayOrder: idx + 1 }));
  };

  const normalizeSlideshow = (
    ss?: Partial<HomepagePromoSlideshowSettings>
  ): HomepagePromoSlideshowSettings => ({
    autoplay: ss?.autoplay ?? base.slideshowSettings.autoplay,
    intervalSeconds: clampSlideshowInterval(ss?.intervalSeconds),
    transitionEffect: ss?.transitionEffect === 'slide' ? 'slide' : 'fade',
    showArrows: ss?.showArrows ?? base.slideshowSettings.showArrows,
    showDots: ss?.showDots ?? base.slideshowSettings.showDots,
    pauseOnHover: ss?.pauseOnHover ?? base.slideshowSettings.pauseOnHover,
    loop: ss?.loop ?? base.slideshowSettings.loop,
  });

  const normalizeAd = (ad?: Partial<HomepagePromoAdSettings>): HomepagePromoAdSettings => ({
    title: typeof ad?.title === 'string' ? ad.title : '',
    subtitle: typeof ad?.subtitle === 'string' ? ad.subtitle : '',
    discountBadge: typeof ad?.discountBadge === 'string' ? ad.discountBadge : '',
    offerPercentage:
      ad?.offerPercentage !== undefined && ad?.offerPercentage !== null
        ? String(ad.offerPercentage)
        : '',
    ctaText: typeof ad?.ctaText === 'string' ? ad.ctaText : 'Shop Now',
    showText: ad?.showText ?? true,
    showCta: ad?.showCta ?? true,
    imageOnlyMode: Boolean(ad?.imageOnlyMode),
    linkType: (['none', 'product', 'category', 'custom'].includes(String(ad?.linkType))
      ? ad?.linkType
      : 'none') as PromoLinkType,
    productId: typeof ad?.productId === 'string' ? ad.productId : '',
    categorySlug: typeof ad?.categorySlug === 'string' ? ad.categorySlug : '',
    customUrl: typeof ad?.customUrl === 'string' ? ad.customUrl : '',
  });

  const normalizeSchedule = (sch?: Partial<HomepagePromoSchedule>): HomepagePromoSchedule => ({
    startDateTime: typeof sch?.startDateTime === 'string' ? sch.startDateTime : '',
    endDateTime: typeof sch?.endDateTime === 'string' ? sch.endDateTime : '',
  });

  const normalizeSnapshot = (
    snap?: Partial<HomepagePromoSlotSnapshot> | null
  ): HomepagePromoSlotSnapshot | null => {
    if (!snap || typeof snap !== 'object') return null;
    const statusVal: PromoSlotStatus =
      snap.status === 'published' || snap.status === 'draft' || snap.status === 'disabled'
        ? snap.status
        : 'disabled';
    return {
      id: slotId,
      slotId,
      campaignName:
        typeof snap.campaignName === 'string' && snap.campaignName.trim()
          ? snap.campaignName
          : base.campaignName,
      active: Boolean(snap.active),
      status: statusVal,
      displayMode: snap.displayMode === 'slideshow' ? 'slideshow' : 'single',
      slides: normalizeSlides(snap.slides),
      slideshowSettings: normalizeSlideshow(snap.slideshowSettings),
      imageFit: (['cover', 'contain', 'fill'].includes(String(snap.imageFit))
        ? snap.imageFit
        : 'cover') as PromoImageFit,
      adSettings: normalizeAd(snap.adSettings),
      schedule: normalizeSchedule(snap.schedule),
      publishedAt: snap.publishedAt,
      updatedAt: snap.updatedAt,
      updatedBy: snap.updatedBy,
    };
  };

  const statusVal: PromoSlotStatus =
    raw.status === 'published' || raw.status === 'draft' || raw.status === 'disabled'
      ? raw.status
      : base.status;

  return {
    id: slotId,
    slotId,
    campaignName:
      typeof raw.campaignName === 'string' && raw.campaignName.trim()
        ? raw.campaignName
        : base.campaignName,
    active: Boolean(raw.active),
    status: statusVal,
    displayMode: raw.displayMode === 'slideshow' ? 'slideshow' : 'single',
    slides: normalizeSlides(raw.slides),
    slideshowSettings: normalizeSlideshow(raw.slideshowSettings),
    imageFit: (['cover', 'contain', 'fill'].includes(String(raw.imageFit))
      ? raw.imageFit
      : 'cover') as PromoImageFit,
    adSettings: normalizeAd(raw.adSettings),
    schedule: normalizeSchedule(raw.schedule),
    publishedAt: raw.publishedAt,
    updatedAt: raw.updatedAt,
    updatedBy: raw.updatedBy,
    publishedSnapshot: normalizeSnapshot(raw.publishedSnapshot),
  };
}

export function isPromoScheduleActive(
  schedule?: HomepagePromoSchedule | null,
  now: Date = new Date()
): boolean {
  if (!schedule) return true;
  if (schedule.startDateTime && schedule.startDateTime.trim()) {
    const start = new Date(schedule.startDateTime.trim());
    if (!Number.isNaN(start.getTime()) && now.getTime() < start.getTime()) {
      return false;
    }
  }
  if (schedule.endDateTime && schedule.endDateTime.trim()) {
    const end = new Date(schedule.endDateTime.trim());
    if (!Number.isNaN(end.getTime()) && now.getTime() > end.getTime()) {
      return false;
    }
  }
  return true;
}

export function getPromoScheduleState(
  slot: Pick<HomepagePromoSlotSnapshot, 'active' | 'status' | 'schedule'>,
  now: Date = new Date()
): 'live' | 'scheduled' | 'expired' | 'draft' | 'disabled' {
  if (!slot.active || slot.status === 'disabled') return 'disabled';
  if (slot.status === 'draft') return 'draft';
  if (slot.schedule?.endDateTime?.trim()) {
    const end = new Date(slot.schedule.endDateTime.trim());
    if (!Number.isNaN(end.getTime()) && now.getTime() > end.getTime()) {
      return 'expired';
    }
  }
  if (slot.schedule?.startDateTime?.trim()) {
    const start = new Date(slot.schedule.startDateTime.trim());
    if (!Number.isNaN(start.getTime()) && now.getTime() < start.getTime()) {
      return 'scheduled';
    }
  }
  return 'live';
}

export function isValidSlideImageUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('blob:')) return false;
  if (lower.startsWith('data:image/')) return true;
  if (lower.startsWith('store-asset://') || lower.startsWith('fs-asset://')) return false;
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function resolveActivePublishedPromo(
  slot?: HomepagePromoSlotConfig | null,
  options?: { now?: Date; previewIgnoreStatus?: boolean }
): (HomepagePromoSlotSnapshot & { activeSlides: HomepagePromoSlide[] }) | null {
  if (!slot) return null;
  const now = options?.now ?? new Date();
  const ignoreStatus = Boolean(options?.previewIgnoreStatus);

  const source: HomepagePromoSlotSnapshot = ignoreStatus
    ? slot
    : slot.publishedSnapshot && slot.publishedSnapshot.status === 'published'
      ? {
          ...slot.publishedSnapshot,
          active: slot.active && slot.publishedSnapshot.active,
          status: slot.status === 'disabled' ? 'disabled' : slot.publishedSnapshot.status,
        }
      : slot;

  if (!ignoreStatus) {
    if (!source.active || source.status !== 'published') return null;
    if (!isPromoScheduleActive(source.schedule, now)) return null;
  }

  const validSlides = (source.slides || [])
    .filter((s) => isValidSlideImageUrl(s.imageUrl))
    .sort((a, b) => a.displayOrder - b.displayOrder);

  if (validSlides.length === 0) return null;

  const activeSlides = source.displayMode === 'slideshow' ? validSlides : [validSlides[0]];

  return {
    ...source,
    slideshowSettings: {
      ...source.slideshowSettings,
      intervalSeconds: clampSlideshowInterval(source.slideshowSettings?.intervalSeconds),
    },
    activeSlides,
  };
}

export function resolvePromoDestinationUrl(
  adSettings?: Partial<HomepagePromoAdSettings> | null,
  activeSlide?: Partial<HomepagePromoSlide> | null
): string | null {
  const useSlideOverride = Boolean(activeSlide?.linkType && activeSlide.linkType !== 'none');
  const linkType: PromoLinkType = useSlideOverride
    ? (activeSlide!.linkType as PromoLinkType)
    : (adSettings?.linkType as PromoLinkType) || 'none';

  const productId = (useSlideOverride ? activeSlide?.productId : adSettings?.productId)?.trim() || '';
  const categorySlug =
    (useSlideOverride ? activeSlide?.categorySlug : adSettings?.categorySlug)?.trim() || '';
  const customUrl = (useSlideOverride ? activeSlide?.customUrl : adSettings?.customUrl)?.trim() || '';

  if (linkType === 'product') {
    return productId ? `/product/${encodeURIComponent(productId)}` : null;
  }
  if (linkType === 'category') {
    return categorySlug ? `/shop?category=${encodeURIComponent(categorySlug)}` : null;
  }
  if (linkType === 'custom') {
    if (!customUrl) return null;
    if (customUrl.startsWith('/') || customUrl.startsWith('#')) return customUrl;
    try {
      const parsed = new URL(customUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return customUrl;
    } catch {
      return null;
    }
    return null;
  }
  return null;
}

export function isExternalDestinationUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

export function validatePromoSlotForSave(
  config: HomepagePromoSlotConfig,
  options?: { requireSlides?: boolean }
): string | null {
  const slides = config.slides || [];

  for (let i = 0; i < slides.length; i += 1) {
    const slide = slides[i];
    const url = (slide.imageUrl || '').trim();
    if (!url) {
      return `Slide #${i + 1} is missing an image. Upload an image, paste a valid HTTPS URL, or remove the empty slide.`;
    }
    if (url.toLowerCase().startsWith('blob:')) {
      return `Slide #${i + 1} uses a temporary browser blob URL. Please re-upload the image so it persists in Firebase.`;
    }
    if (!isValidSlideImageUrl(url)) {
      return `Slide #${i + 1} has an invalid image URL. Use an uploaded image or a valid http(s):// image link.`;
    }
    if (slide.linkType === 'custom' && slide.customUrl?.trim()) {
      const target = slide.customUrl.trim();
      const validCustom =
        target.startsWith('/') ||
        target.startsWith('#') ||
        (() => {
          try {
            const p = new URL(target);
            return p.protocol === 'https:' || p.protocol === 'http:';
          } catch {
            return false;
          }
        })();
      if (!validCustom) {
        return `Slide #${i + 1} custom URL must start with "/" or "https://".`;
      }
    }
  }

  if (options?.requireSlides && slides.filter((s) => isValidSlideImageUrl(s.imageUrl)).length === 0) {
    return 'Please upload or add at least one promotional image before publishing this campaign.';
  }

  if (config.adSettings.linkType === 'product' && !config.adSettings.productId?.trim()) {
    return 'Please select a target product or switch Click Destination to another option.';
  }
  if (config.adSettings.linkType === 'category' && !config.adSettings.categorySlug?.trim()) {
    return 'Please select a target category or switch Click Destination to another option.';
  }
  if (config.adSettings.linkType === 'custom') {
    const customUrl = (config.adSettings.customUrl || '').trim();
    if (!customUrl) {
      return 'Please enter a custom destination URL (e.g. /shop or https://...).';
    }
    if (!resolvePromoDestinationUrl(config.adSettings)) {
      return 'Custom destination URL must start with "/", "#", or "https://".';
    }
  }

  const startRaw = config.schedule?.startDateTime?.trim();
  const endRaw = config.schedule?.endDateTime?.trim();
  if (startRaw && endRaw) {
    const startMs = new Date(startRaw).getTime();
    const endMs = new Date(endRaw).getTime();
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs <= startMs) {
      return 'Campaign End Date & Time must be after the Start Date & Time.';
    }
  }

  const interval = Number(config.slideshowSettings?.intervalSeconds);
  if (Number.isFinite(interval) && (interval < 3 || interval > 15)) {
    return 'Slideshow interval must be between 3 and 15 seconds.';
  }

  return null;
}

export function buildPublishedSnapshotFromSlot(
  slot: HomepagePromoSlotConfig,
  publishedBy: string,
  nowIso: string
): HomepagePromoSlotSnapshot {
  return {
    id: slot.slotId,
    slotId: slot.slotId,
    campaignName: slot.campaignName,
    active: true,
    status: 'published',
    displayMode: slot.displayMode,
    slides: (slot.slides || []).map((s, idx) => ({ ...s, displayOrder: idx + 1 })),
    slideshowSettings: {
      ...slot.slideshowSettings,
      intervalSeconds: clampSlideshowInterval(slot.slideshowSettings.intervalSeconds),
    },
    imageFit: slot.imageFit,
    adSettings: { ...slot.adSettings },
    schedule: { ...slot.schedule },
    publishedAt: nowIso,
    updatedAt: nowIso,
    updatedBy: publishedBy,
  };
}
