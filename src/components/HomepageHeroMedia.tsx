import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Calendar,
  CheckCircle2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { IMAGES } from '../data/seedData';
import atelierHeroFallback from '../assets/images/orliva_lavender_atelier_1797252395485.jpg';
import type {
  CampaignPriority,
  CampaignType,
  HeroOfferSettings,
  HeroSlide,
  HeroSlideshowSettings,
  HeroVideoSettings,
  HomepageAdvertisingSettings,
  HomepageCampaign,
  HomepageHeroDisplayMode,
} from '../types/orliva';
import { formatBDT } from '../utils/commerce';
import { getLocalizedProductName } from '../utils/productLocalization';

interface HomepageHeroMediaProps {
  settingsOverride?: {
    heroMediaType?: 'slideshow' | 'video' | 'disabled';
    heroSlides?: HeroSlide[];
    heroSlideshowSettings?: HeroSlideshowSettings;
    heroVideo?: HeroVideoSettings;
    heroOffer?: HeroOfferSettings;
    flashSaleActive?: boolean;
    flashSaleLabel?: string;
    advertisingSettings?: HomepageAdvertisingSettings;
    homepageCampaigns?: HomepageCampaign[];
  };
  previewDevice?: 'desktop' | 'mobile';
  displayModeOverride?: HomepageHeroDisplayMode;
  compactMobile?: boolean;
}

const PRIORITY_WEIGHT: Record<CampaignPriority, number> = {
  high: 3,
  normal: 2,
  low: 1,
};

const CAMPAIGN_TYPE_LABELS: Record<CampaignType, string> = {
  special_offer: 'Special Offer',
  new_arrival: 'New Formulation',
  best_seller: 'Best Seller',
  product_highlight: 'Featured Product',
  customer_review: 'Verified Review',
  upcoming_product: 'Upcoming Launch',
  seasonal: 'Seasonal Edit',
  brand_awareness: 'Botanical Craft',
};

export const HomepageHeroMedia: React.FC<HomepageHeroMediaProps> = ({
  settingsOverride,
  previewDevice = 'desktop',
  displayModeOverride,
  compactMobile = false,
}) => {
  const {
    storeSettings,
    advertisingSettings: contextAdvSettings,
    homepageCampaigns: contextCampaigns,
    products,
    language,
    navigate,
    pushToast,
  } = useStore();

  const isMobile = previewDevice === 'mobile';
  const heroHeightClass = compactMobile
    ? 'min-h-[205px] h-[215px] sm:h-[260px] md:h-[310px] rounded-2xl'
    : isMobile
      ? 'min-h-[300px] rounded-3xl'
      : 'min-h-[380px] lg:min-h-[540px] rounded-3xl';

  const storeUpdatedMs = storeSettings?.updatedAt ? new Date(storeSettings.updatedAt).getTime() : 0;
  const advUpdatedMs = contextAdvSettings?.updatedAt ? new Date(contextAdvSettings.updatedAt).getTime() : 0;
  const preferStoreHeroConfig = Boolean(
    settingsOverride
      ? !settingsOverride.advertisingSettings
      : storeUpdatedMs > advUpdatedMs
  );

  // Merge override settings with context (preserves Admin Live Preview & Website Management edits)
  const advSettings: HomepageAdvertisingSettings = useMemo(() => {
    if (settingsOverride?.advertisingSettings) return settingsOverride.advertisingSettings;

    const heroSlideCfg = settingsOverride?.heroSlideshowSettings || storeSettings?.heroSlideshowSettings;
    const heroOfferCfg = settingsOverride?.heroOffer || storeSettings?.heroOffer;

    if (preferStoreHeroConfig) {
      return {
        activeDisplayMode:
          ((settingsOverride?.heroMediaType || storeSettings?.heroMediaType) as HomepageHeroDisplayMode) ||
          'slideshow',
        slideshowAutoplay: heroSlideCfg?.autoplay ?? true,
        slideshowDuration: heroSlideCfg?.duration || 5,
        transitionEffect: heroSlideCfg?.transitionEffect || 'fade',
        showNavigationArrows: heroSlideCfg?.showArrows ?? true,
        showPaginationDots: heroSlideCfg?.showDots ?? true,
        pauseOnHover: heroSlideCfg?.pauseOnHover ?? true,
        loopSlideshow: heroSlideCfg?.loop ?? true,
        offerOverlayCard: heroOfferCfg
          ? {
              enabled: heroOfferCfg.enabled,
              label: heroOfferCfg.label,
              heading: heroOfferCfg.heading,
              description: heroOfferCfg.description,
              ctaText: heroOfferCfg.ctaText,
              ctaUrl: heroOfferCfg.ctaUrl,
            }
          : contextAdvSettings?.offerOverlayCard,
      };
    }

    if (contextAdvSettings) return contextAdvSettings;
    return {
      activeDisplayMode: (settingsOverride?.heroMediaType as HomepageHeroDisplayMode) || 'mixed_campaigns',
      slideshowAutoplay: heroSlideCfg?.autoplay ?? true,
      slideshowDuration: heroSlideCfg?.duration || 5,
      transitionEffect: heroSlideCfg?.transitionEffect || 'fade',
      showNavigationArrows: heroSlideCfg?.showArrows ?? true,
      showPaginationDots: heroSlideCfg?.showDots ?? true,
      pauseOnHover: heroSlideCfg?.pauseOnHover ?? true,
      loopSlideshow: heroSlideCfg?.loop ?? true,
      offerOverlayCard: {
        enabled: true,
        label: 'Seasonal Radiance Edit',
        heading: 'Discover Curated Botanical Skincare',
        description: 'Authentic international skincare delivered across Bangladesh.',
        ctaText: 'Explore Formulations',
        ctaUrl: '/shop',
      },
    };
  }, [settingsOverride, contextAdvSettings, storeSettings, preferStoreHeroConfig]);

  const activeMode: HomepageHeroDisplayMode =
    displayModeOverride ||
    settingsOverride?.advertisingSettings?.activeDisplayMode ||
    (preferStoreHeroConfig
      ? ((settingsOverride?.heroMediaType || storeSettings?.heroMediaType) as HomepageHeroDisplayMode)
      : undefined) ||
    (settingsOverride?.heroMediaType as HomepageHeroDisplayMode) ||
    advSettings.activeDisplayMode ||
    'mixed_campaigns';

  const rawCampaigns: HomepageCampaign[] = useMemo(() => {
    return settingsOverride?.homepageCampaigns || contextCampaigns || [];
  }, [settingsOverride, contextCampaigns]);

  // Determine currently active & non-expired campaigns based on scheduling
  const activeCampaigns = useMemo(() => {
    const now = new Date();
    return rawCampaigns
      .filter((c) => {
        if (c.status === 'paused' || c.status === 'draft' || c.status === 'expired') return false;

        if (c.endDate) {
          const endStr = `${c.endDate}T${c.endTime || '23:59:59'}`;
          const endDateObj = new Date(endStr);
          if (!isNaN(endDateObj.getTime()) && now > endDateObj) {
            return false;
          }
        }

        if (c.status === 'scheduled') {
          if (c.startDate) {
            const startStr = `${c.startDate}T${c.startTime || '00:00:00'}`;
            const startDateObj = new Date(startStr);
            if (!isNaN(startDateObj.getTime()) && now < startDateObj) {
              return false;
            }
          }
        }

        return true;
      })
      .sort((a, b) => {
        const weightDiff = (PRIORITY_WEIGHT[b.priority] || 1) - (PRIORITY_WEIGHT[a.priority] || 1);
        if (weightDiff !== 0) return weightDiff;
        return a.displayOrder - b.displayOrder;
      });
  }, [rawCampaigns]);

  // Website Management hero slides (used whenever preferStoreHeroConfig or as fallback)
  const legacySlides: HeroSlide[] = useMemo(() => {
    return (settingsOverride?.heroSlides || storeSettings?.heroSlides || [])
      .filter((s) => s.enabled)
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }, [settingsOverride, storeSettings]);

  const legacySlidesAsCampaigns: HomepageCampaign[] = useMemo(() => {
    return legacySlides
      .filter((s) => Boolean(s.imageUrl))
      .map((s) => ({
        id: s.id,
        campaignName: s.title || 'Featured Slide',
        campaignType: 'seasonal' as CampaignType,
        mediaType: 'image' as const,
        imageUrl: s.imageUrl,
        title: s.title || '',
        description: s.subtitle || '',
        offerLabel: s.offerLabel || 'Featured',
        ctaText: s.ctaText || 'Shop Now',
        ctaUrl: s.ctaUrl || '/shop',
        displayOrder: s.displayOrder,
        priority: 'normal' as CampaignPriority,
        status: 'published' as const,
        createdAt: '',
        updatedAt: '',
        createdBy: 'admin',
      }));
  }, [legacySlides]);

  const legacyVideo = settingsOverride?.heroVideo || storeSettings?.heroVideo;

  const displayItems = useMemo(() => {
    if (activeMode === 'disabled') {
      return [];
    }

    if (activeMode === 'video') {
      if (preferStoreHeroConfig && legacyVideo?.videoUrl) {
        return [];
      }
      const videoCampaigns = activeCampaigns.filter((c) => c.mediaType === 'video' && c.videoUrl);
      if (videoCampaigns.length > 0) return videoCampaigns;
      return [];
    }

    if (activeMode === 'slideshow') {
      if (preferStoreHeroConfig && legacySlidesAsCampaigns.length > 0) {
        return legacySlidesAsCampaigns;
      }
      const imageCampaigns = activeCampaigns.filter((c) => c.mediaType === 'image' && c.imageUrl);
      if (imageCampaigns.length > 0) return imageCampaigns;
      if (legacySlidesAsCampaigns.length > 0) return legacySlidesAsCampaigns;
      return [];
    }

    return activeCampaigns;
  }, [activeMode, activeCampaigns, preferStoreHeroConfig, legacySlidesAsCampaigns, legacyVideo?.videoUrl]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [videoMuted, setVideoMuted] = useState(true);
  const [waitlistJoined, setWaitlistJoined] = useState<Record<string, boolean>>({});
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (currentIndex >= displayItems.length && displayItems.length > 0) {
      setCurrentIndex(0);
    }
  }, [displayItems.length, currentIndex]);

  const autoplay = advSettings.slideshowAutoplay ?? true;
  const durationSec = advSettings.slideshowDuration || 5;
  const loop = advSettings.loopSlideshow ?? true;

  useEffect(() => {
    if (
      displayItems.length <= 1 ||
      !autoplay ||
      isPaused ||
      activeMode === 'disabled' ||
      activeMode === 'video'
    ) {
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }

    timerRef.current = setInterval(() => {
      setCurrentIndex((prev) => {
        if (prev + 1 >= displayItems.length) {
          return loop ? 0 : prev;
        }
        return prev + 1;
      });
    }, durationSec * 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [displayItems.length, autoplay, isPaused, activeMode, durationSec, loop]);

  const handleWaitlist = (campaignId: string, productName: string) => {
    setWaitlistJoined((prev) => ({ ...prev, [campaignId]: true }));
    pushToast(`You are on the VIP waitlist for ${productName}! We'll notify you on launch day.`, 'info');
  };

  const offerCard = advSettings.offerOverlayCard;

  // -------------------------------------------------------------
  // MODE: DISABLED / FALLBACK TO DEFAULT EDITORIAL HERO IMAGE
  // -------------------------------------------------------------
  if (activeMode === 'disabled' || (displayItems.length === 0 && legacySlides.length === 0 && !legacyVideo?.enabled)) {
    return (
      <div className={`relative w-full h-full ${heroHeightClass} overflow-hidden bg-[#F3EFFB]`}>
        <img
          src={atelierHeroFallback}
          alt="ORLIVA luxury skincare collection"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/40 ${
            compactMobile ? 'rounded-2xl' : 'rounded-3xl'
          }`}
        />

        {offerCard?.enabled && (
          <button
            type="button"
            onClick={() => navigate(offerCard.ctaUrl || '/shop')}
            className={`group text-left absolute bg-white/94 hover:bg-white backdrop-blur-md border border-[#E5DFF5] shadow-[0_14px_34px_rgba(27,30,50,0.12)] transition-all duration-300 z-10 ${
              compactMobile
                ? 'bottom-2.5 left-2.5 right-2.5 rounded-xl px-3 py-2'
                : 'bottom-4 left-4 right-4 sm:right-auto rounded-2xl px-4 py-3.5 sm:px-5 sm:py-4 max-w-md'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] sm:text-xs font-semibold tracking-wide text-[#5A60B8] truncate">
                {offerCard.label || 'Seasonal Edit'}
              </p>
              <ArrowUpRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#232745] shrink-0 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </div>
            <p className="text-xs sm:text-sm font-semibold text-[#1B1E32] mt-0.5 leading-snug line-clamp-1">
              {offerCard.heading}
            </p>
            {offerCard.description && !compactMobile && (
              <p className="text-[11px] sm:text-xs text-[#4B506B] mt-0.5">
                {offerCard.description}
              </p>
            )}
          </button>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------
  // MODE 2: DEDICATED VIDEO ADVERTISEMENT MODE
  // -------------------------------------------------------------
  if (activeMode === 'video') {
    const videoCampaign = displayItems[0];
    const videoUrl =
      (preferStoreHeroConfig ? legacyVideo?.videoUrl : undefined) ||
      videoCampaign?.videoUrl ||
      legacyVideo?.videoUrl;
    const posterUrl =
      (preferStoreHeroConfig ? legacyVideo?.posterUrl : undefined) ||
      videoCampaign?.posterUrl ||
      legacyVideo?.posterUrl ||
      atelierHeroFallback;
    const autoplayVideo = videoCampaign?.videoSettings?.autoplay ?? legacyVideo?.autoplay ?? true;
    const loopVideo = videoCampaign?.videoSettings?.loop ?? legacyVideo?.loop ?? true;
    const showControls = videoCampaign?.videoSettings?.showControls ?? legacyVideo?.controls ?? false;

    if (!videoUrl) {
      return (
        <div
          className={`relative w-full h-full ${heroHeightClass} overflow-hidden bg-[#232745] flex flex-col items-center justify-center p-5 text-center text-white`}
        >
          <Sparkles className="w-8 h-8 text-[#D9D6F7] mb-2" />
          <h3 className="font-serif text-lg sm:text-xl font-semibold">Video Advertisement Mode Active</h3>
          <p className="text-xs text-[#D9D6F7]/80 mt-1 max-w-sm">
            Upload or specify a video URL in Admin Dashboard → Homepage Advertising to display your brand commercial here.
          </p>
        </div>
      );
    }

    return (
      <div className={`relative w-full h-full ${heroHeightClass} overflow-hidden bg-[#1B1E32] group`}>
        <video
          ref={videoRef}
          key={videoUrl}
          src={videoUrl}
          poster={posterUrl}
          autoPlay={autoplayVideo}
          muted={videoMuted}
          loop={loopVideo}
          controls={showControls}
          playsInline
          className="w-full h-full object-cover"
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/25 ${
            compactMobile ? 'rounded-2xl' : 'rounded-3xl'
          }`}
        />

        {/* Floating Sound Toggle */}
        <button
          type="button"
          onClick={() => {
            setVideoMuted(!videoMuted);
            if (videoRef.current) {
              videoRef.current.muted = !videoMuted;
            }
          }}
          aria-label={videoMuted ? 'Unmute video audio' : 'Mute video audio'}
          className={`absolute z-20 rounded-full bg-[#1B1E32]/65 text-white hover:bg-[#1B1E32]/85 backdrop-blur-md transition-all shadow-md ${
            compactMobile ? 'top-2.5 right-2.5 p-1.5' : 'top-4 right-4 p-2 sm:p-2.5'
          }`}
        >
          {videoMuted ? <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#D9D6F7]" /> : <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#A7D8F8]" />}
        </button>

        {/* Video Mode Campaign Title Tag */}
        <div
          className={`absolute z-20 flex items-center gap-1.5 bg-white/92 backdrop-blur-md border border-[#E5DFF5] rounded-full font-semibold text-[#1B1E32] ${
            compactMobile ? 'top-2.5 left-2.5 px-2.5 py-0.5 text-[10px]' : 'top-4 left-4 px-3 py-1 text-[11px]'
          }`}
        >
          <Sparkles className="w-3 h-3 text-[#6268BF]" />
          <span className="truncate max-w-[160px]">{videoCampaign?.campaignName || 'ORLIVA Film'}</span>
        </div>

        {/* Floating Offer Overlay */}
        {(videoCampaign?.ctaText || offerCard?.enabled) && (
          <button
            type="button"
            onClick={() => navigate(videoCampaign?.ctaUrl || offerCard?.ctaUrl || '/shop')}
            className={`group text-left absolute bg-white/94 hover:bg-white backdrop-blur-md border border-[#E5DFF5] shadow-[0_14px_34px_rgba(27,30,50,0.18)] transition-all duration-300 z-10 ${
              compactMobile
                ? 'bottom-2.5 left-2.5 right-2.5 rounded-xl px-3 py-2'
                : 'bottom-4 left-4 right-4 sm:right-auto rounded-2xl px-4 py-3.5 sm:px-5 sm:py-4 max-w-md'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] sm:text-xs font-semibold tracking-wide text-[#5A60B8] truncate">
                {videoCampaign?.offerLabel || offerCard?.label || 'Skincare Ritual'}
              </p>
              <ArrowUpRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#232745] shrink-0 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </div>
            <p className="text-xs sm:text-sm font-semibold text-[#1B1E32] mt-0.5 leading-snug line-clamp-1">
              {videoCampaign?.title || offerCard?.heading || 'Experience Botanical Radiance'}
            </p>
            {(videoCampaign?.description || offerCard?.description) && !compactMobile && (
              <p className="text-[11px] sm:text-xs text-[#4B506B] mt-0.5 line-clamp-2">
                {videoCampaign?.description || offerCard?.description}
              </p>
            )}
          </button>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------
  // MODE 1 & MODE 3: SLIDESHOW OR MIXED CAMPAIGN CAROUSEL
  // -------------------------------------------------------------
  const currentCampaign: HomepageCampaign | undefined = displayItems[currentIndex];
  const currentLegacySlide: HeroSlide | undefined = legacySlides[currentIndex];

  const rawImage =
    currentCampaign?.imageUrl ||
    currentCampaign?.posterUrl ||
    currentCampaign?.productHighlight?.productImage ||
    currentCampaign?.upcomingProduct?.previewImage ||
    currentLegacySlide?.imageUrl ||
    atelierHeroFallback;

  // Preserve admin-uploaded custom images; only swap default legacy warm hero placeholder if untouched
  const currentImage = rawImage === IMAGES.hero ? atelierHeroFallback : rawImage;

  const currentTitle = currentCampaign?.title || currentLegacySlide?.title || 'ORLIVA Botanical Skincare';
  const currentSubtitle = currentCampaign?.description || currentLegacySlide?.subtitle || '';
  const currentOfferLabel =
    currentCampaign?.offerLabel ||
    currentLegacySlide?.offerLabel ||
    (currentCampaign ? CAMPAIGN_TYPE_LABELS[currentCampaign.campaignType] : 'Exclusive Formulation');

  const currentCtaUrl = currentCampaign?.ctaUrl || currentLegacySlide?.ctaUrl || '/shop';

  return (
    <div
      onMouseEnter={() => advSettings.pauseOnHover && setIsPaused(true)}
      onMouseLeave={() => advSettings.pauseOnHover && setIsPaused(false)}
      className={`relative w-full h-full ${heroHeightClass} overflow-hidden bg-[#F3EFFB] group select-none`}
    >
      {/* Background Media */}
      {currentCampaign?.mediaType === 'video' && currentCampaign.videoUrl ? (
        <video
          ref={videoRef}
          key={currentCampaign.videoUrl}
          src={currentCampaign.videoUrl}
          poster={currentCampaign.posterUrl === IMAGES.hero ? atelierHeroFallback : currentCampaign.posterUrl || atelierHeroFallback}
          autoPlay={currentCampaign.videoSettings?.autoplay ?? true}
          muted={videoMuted}
          loop={currentCampaign.videoSettings?.loop ?? true}
          playsInline
          className="absolute inset-0 w-full h-full object-cover"
        />
      ) : (
        <div className="absolute inset-0 overflow-hidden">
          <img
            key={currentCampaign?.id || currentLegacySlide?.id || 'default'}
            src={currentImage}
            alt={currentTitle}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.02]"
          />
        </div>
      )}

      {/* Subtle Soft-Indigo Editorial Scrim for Readability */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#1B1E32]/50 via-[#1B1E32]/8 to-transparent pointer-events-none" />
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/35 ${
          compactMobile ? 'rounded-2xl' : 'rounded-3xl'
        }`}
      />

      {/* Top Left Quiet Campaign Label */}
      <div
        className={`absolute z-20 flex flex-wrap items-center gap-1.5 pointer-events-auto ${
          compactMobile ? 'top-2.5 left-2.5' : 'top-4 left-4 gap-2'
        }`}
      >
        {currentCampaign && !preferStoreHeroConfig && (
          <div
            className={`flex items-center gap-1 rounded-full bg-white/92 backdrop-blur-md text-[#1B1E32] border border-[#E5DFF5] font-semibold shadow-sm ${
              compactMobile ? 'px-2.5 py-0.5 text-[10px]' : 'px-3 py-1 text-[11px] gap-1.5'
            }`}
          >
            <Sparkles className="w-3 h-3 text-[#6268BF]" />
            <span>{CAMPAIGN_TYPE_LABELS[currentCampaign.campaignType] || 'Campaign'}</span>
          </div>
        )}

        {currentCampaign?.discountText && (
          <div
            className={`rounded-full bg-[#232745] text-white font-semibold tracking-wide shadow-sm ${
              compactMobile ? 'px-2.5 py-0.5 text-[10px]' : 'px-3 py-1 text-[11px]'
            }`}
          >
            {currentCampaign.discountText}
          </div>
        )}
      </div>

      {/* Video Mute Button if currently showing a video slide */}
      {currentCampaign?.mediaType === 'video' && (
        <button
          type="button"
          onClick={() => {
            setVideoMuted(!videoMuted);
            if (videoRef.current) {
              videoRef.current.muted = !videoMuted;
            }
          }}
          aria-label={videoMuted ? 'Unmute video audio' : 'Mute video audio'}
          className="absolute top-4 right-4 z-20 p-2 rounded-full bg-[#1B1E32]/65 text-white hover:bg-[#1B1E32]/85 backdrop-blur-md transition-all shadow-sm"
        >
          {videoMuted ? <VolumeX className="w-3.5 h-3.5 text-[#D9D6F7]" /> : <Volume2 className="w-3.5 h-3.5 text-[#A7D8F8]" />}
        </button>
      )}

      {/* Navigation Arrows */}
      {advSettings.showNavigationArrows && displayItems.length > 1 && (
        <div className="absolute inset-x-3.5 top-1/2 -translate-y-1/2 flex items-center justify-between pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity z-20">
          <button
            type="button"
            onClick={() => setCurrentIndex((prev) => (prev === 0 ? displayItems.length - 1 : prev - 1))}
            className="p-2.5 rounded-full bg-white/92 text-[#1B1E32] hover:bg-[#232745] hover:text-white pointer-events-auto transition-all shadow-md backdrop-blur-sm border border-[#E5DFF5]"
            aria-label="Previous campaign slide"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setCurrentIndex((prev) => (prev + 1 >= displayItems.length ? 0 : prev + 1))}
            className="p-2.5 rounded-full bg-white/92 text-[#1B1E32] hover:bg-[#232745] hover:text-white pointer-events-auto transition-all shadow-md backdrop-blur-sm border border-[#E5DFF5]"
            aria-label="Next campaign slide"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Pagination Indicators */}
      {advSettings.showPaginationDots && displayItems.length > 1 && (
        <div
          className={`absolute ${
            compactMobile
              ? currentCampaign?.mediaType === 'video'
                ? 'top-2.5 right-12 px-2 py-1'
                : 'top-2.5 right-2.5 px-2 py-1'
              : currentCampaign?.mediaType === 'video'
                ? 'top-4 right-14 px-3 py-1.5'
                : 'top-4 right-4 px-3 py-1.5'
          } z-20 flex items-center gap-1.5 bg-white/85 backdrop-blur-md rounded-full border border-[#E5DFF5]`}
        >
          {displayItems.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setCurrentIndex(idx)}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                idx === currentIndex ? 'bg-[#6268BF] w-4 sm:w-6' : 'bg-[#232745]/25 hover:bg-[#232745]/50 w-1.5'
              }`}
              aria-label={`Go to slide ${idx + 1}`}
            />
          ))}
        </div>
      )}

      {/* ------------------------------------------------------------------- */}
      {/* CAMPAIGN SPECIFIC RICH FLOATING OVERLAYS */}
      {/* ------------------------------------------------------------------- */}

      {/* 1. PRODUCT HIGHLIGHT CARD */}
      {currentCampaign?.campaignType === 'product_highlight' && currentCampaign.productHighlight ? (
        <div className="absolute bottom-4 left-4 right-4 sm:right-auto z-10 max-w-md">
          <div className="bg-white/95 hover:bg-white backdrop-blur-md border border-[#E5DFF5] rounded-2xl p-4 sm:p-5 shadow-[0_18px_44px_rgba(27,30,50,0.16)] transition-all">
            <div className="flex items-center justify-between gap-3 mb-2 text-xs text-[#5A60B8] font-medium">
              <span>Featured Formulation</span>
              {(() => {
                const linkedProduct = currentCampaign.productHighlight?.productId
                  ? products.find((p) => p.id === currentCampaign.productHighlight!.productId)
                  : undefined;
                return linkedProduct ? (
                  <span className="inline-flex items-center gap-1 text-[#4B506B] tabular-nums">
                    <Star className="w-3.5 h-3.5 fill-[#6268BF] text-[#6268BF]" />
                    <span>{linkedProduct.rating.toFixed(1)}</span>
                  </span>
                ) : null;
              })()}
            </div>

            <h4 className="font-serif text-base sm:text-lg font-semibold text-[#1B1E32] leading-snug">
              {(() => {
                const linkedProduct = currentCampaign.productHighlight?.productId
                  ? products.find((p) => p.id === currentCampaign.productHighlight!.productId)
                  : undefined;
                return linkedProduct
                  ? getLocalizedProductName(linkedProduct, language)
                  : currentCampaign.productHighlight.productName;
              })()}
            </h4>

            <p className="text-xs text-[#4B506B] mt-1 line-clamp-2">
              {currentCampaign.description}
            </p>

            <div className="flex items-center justify-between gap-4 mt-3.5 pt-3 border-t border-[#EFEBF8]">
              <div className="flex items-baseline gap-2 tabular-nums">
                <span className="font-serif text-lg font-bold text-[#1B1E32]">
                  {formatBDT(currentCampaign.productHighlight.productPrice, language)}
                </span>
                {currentCampaign.productHighlight.productRegularPrice &&
                  currentCampaign.productHighlight.productRegularPrice > currentCampaign.productHighlight.productPrice && (
                    <span className="text-xs text-[#737894] line-through">
                      {formatBDT(currentCampaign.productHighlight.productRegularPrice, language)}
                    </span>
                  )}
              </div>

              <button
                type="button"
                onClick={() =>
                  navigate(
                    currentCampaign.productHighlight?.productId
                      ? `/product/${currentCampaign.productHighlight.productId}`
                      : '/shop'
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#232745] text-white text-xs font-semibold rounded-full hover:bg-[#161930] active:scale-95 transition-all"
              >
                <ShoppingBag className="w-3.5 h-3.5 text-[#D9D6F7]" />
                <span>{language === 'bn' ? 'দেখুন' : 'View Product'}</span>
              </button>
            </div>
          </div>
        </div>
      ) : currentCampaign?.campaignType === 'customer_review' && currentCampaign.customerReview ? (
        /* 2. CUSTOMER REVIEW CARD */
        <div className="absolute bottom-4 left-4 right-4 sm:right-auto z-10 max-w-md">
          <div className="bg-white/95 hover:bg-white backdrop-blur-md border border-[#E5DFF5] rounded-2xl p-4 sm:p-5 shadow-[0_18px_44px_rgba(27,30,50,0.16)] transition-all">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-0.5 text-[#6268BF]">
                {[...Array(Math.min(5, Math.max(1, currentCampaign.customerReview.rating || 5)))].map((_, i) => (
                  <Star key={i} className="w-3.5 h-3.5 fill-[#6268BF] text-[#6268BF]" />
                ))}
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5A60B8]">
                <ShieldCheck className="w-3.5 h-3.5" />
                Verified Buyer
              </span>
            </div>

            <p className="font-serif italic text-xs sm:text-sm text-[#1B1E32] leading-relaxed">
              &ldquo;{currentCampaign.customerReview.comment}&rdquo;
            </p>

            <div className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-[#EFEBF8]">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#1B1E32] truncate">
                  {currentCampaign.customerReview.reviewerName}
                </p>
                {currentCampaign.customerReview.reviewerLocation && (
                  <p className="text-[11px] text-[#737894] truncate">
                    {currentCampaign.customerReview.reviewerLocation}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => navigate(currentCtaUrl)}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 bg-[#F3EFFB] text-[#232745] text-xs font-semibold rounded-full hover:bg-[#E7E1F6] transition-colors"
              >
                <span>Explore</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#6268BF]" />
              </button>
            </div>
          </div>
        </div>
      ) : currentCampaign?.campaignType === 'upcoming_product' && currentCampaign.upcomingProduct ? (
        /* 3. UPCOMING PRODUCT ANNOUNCEMENT CARD */
        <div className="absolute bottom-4 left-4 right-4 sm:right-auto z-10 max-w-md">
          <div className="bg-[#232745]/95 hover:bg-[#232745] backdrop-blur-md border border-[#A5ABF0]/40 rounded-2xl p-4 sm:p-5 text-white shadow-[0_18px_44px_rgba(27,30,50,0.28)] transition-all">
            <div className="flex items-center justify-between gap-2 mb-2 text-[11px] text-[#D9D6F7]">
              <span className="font-semibold tracking-wide">
                {currentCampaign.upcomingProduct.comingSoonLabel || 'Coming Soon'}
              </span>
              {currentCampaign.upcomingProduct.expectedLaunchDate && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  {currentCampaign.upcomingProduct.expectedLaunchDate}
                </span>
              )}
            </div>

            <h4 className="font-serif text-base sm:text-lg font-semibold text-white leading-snug">
              {currentCampaign.upcomingProduct.productName}
            </h4>

            <p className="text-xs text-[#D9D6F7]/85 mt-1 line-clamp-2">
              {currentCampaign.upcomingProduct.shortDescription || currentCampaign.description}
            </p>

            <div className="flex items-center justify-between gap-3 mt-3.5 pt-3 border-t border-white/15">
              <span className="text-[11px] text-[#D9D6F7]/80">Pre-launch Access</span>
              <button
                type="button"
                onClick={() =>
                  handleWaitlist(currentCampaign.id, currentCampaign.upcomingProduct?.productName || 'Formula')
                }
                disabled={waitlistJoined[currentCampaign.id]}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-white text-[#1B1E32] text-xs font-semibold rounded-full hover:bg-[#F3EFFB] active:scale-95 disabled:bg-[#6268BF] disabled:text-white transition-all"
              >
                {waitlistJoined[currentCampaign.id] ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Waitlisted</span>
                  </>
                ) : (
                  <>
                    <Bell className="w-3.5 h-3.5 text-[#6268BF]" />
                    <span>Notify Me</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* 4. STANDARD FLOATING OFFER OVERLAY */
        (offerCard?.enabled || currentCampaign?.offerLabel || currentLegacySlide?.offerLabel) && (
          <button
            type="button"
            onClick={() => navigate(currentCtaUrl)}
            className={`group text-left absolute bg-white/94 hover:bg-white backdrop-blur-md border border-[#E5DFF5] shadow-[0_14px_34px_rgba(27,30,50,0.16)] transition-all duration-300 z-10 ${
              compactMobile
                ? 'bottom-2.5 left-2.5 right-2.5 rounded-xl px-3 py-2'
                : 'bottom-4 left-4 right-4 sm:right-auto rounded-2xl px-4 py-3.5 sm:px-5 sm:py-4 max-w-md'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] sm:text-xs font-semibold tracking-wide text-[#5A60B8] truncate">
                {currentOfferLabel}
              </p>
              <ArrowUpRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#232745] shrink-0 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </div>
            <p className="text-xs sm:text-sm font-semibold text-[#1B1E32] mt-0.5 leading-snug line-clamp-1">
              {currentTitle}
            </p>
            {currentSubtitle && !compactMobile && (
              <p className="text-[11px] sm:text-xs text-[#4B506B] mt-0.5 line-clamp-2">
                {currentSubtitle}
              </p>
            )}
          </button>
        )
      )}
    </div>
  );
};
