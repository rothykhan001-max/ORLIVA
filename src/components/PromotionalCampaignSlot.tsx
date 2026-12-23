import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Sparkles } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { HomepagePromoSlotConfig, HomepagePromoSlotId } from '../types/orliva';
import {
  isExternalDestinationUrl,
  resolveActivePublishedPromo,
  resolvePromoDestinationUrl,
} from '../utils/promoCampaigns';

interface PromotionalCampaignSlotProps {
  slotId: HomepagePromoSlotId;
  fallbackImage: string;
  fallbackAlt: string;
  containerClassName?: string;
  imageClassName?: string;
  overrideConfig?: HomepagePromoSlotConfig;
  previewIgnoreStatus?: boolean;
  disableNavigation?: boolean;
  compact?: boolean;
}

export const PromotionalCampaignSlot: React.FC<PromotionalCampaignSlotProps> = ({
  slotId,
  fallbackImage,
  fallbackAlt,
  containerClassName = '',
  imageClassName = 'w-full h-full object-cover',
  overrideConfig,
  previewIgnoreStatus = false,
  disableNavigation = false,
  compact = false,
}) => {
  const { homepagePromoSlots, navigate } = useStore();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const touchStartXRef = useRef<number | null>(null);
  const touchEndXRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const sourceConfig = overrideConfig || homepagePromoSlots?.[slotId];

  const activeCampaign = useMemo(
    () =>
      resolveActivePublishedPromo(sourceConfig, {
        previewIgnoreStatus,
      }),
    [sourceConfig, previewIgnoreStatus]
  );

  const slides = activeCampaign?.activeSlides || [];
  const slideCount = slides.length;

  useEffect(() => {
    if (currentIndex >= slideCount && slideCount > 0) {
      setCurrentIndex(0);
    }
  }, [currentIndex, slideCount]);

  useEffect(() => {
    setCurrentIndex(0);
  }, [slotId, activeCampaign?.displayMode, slideCount]);

  const autoplay = activeCampaign?.slideshowSettings?.autoplay ?? true;
  const intervalSeconds = activeCampaign?.slideshowSettings?.intervalSeconds ?? 5;
  const loop = activeCampaign?.slideshowSettings?.loop ?? true;
  const pauseOnHover = activeCampaign?.slideshowSettings?.pauseOnHover ?? true;
  const transitionEffect = activeCampaign?.slideshowSettings?.transitionEffect ?? 'fade';
  const showArrows = activeCampaign?.slideshowSettings?.showArrows ?? true;
  const showDots = activeCampaign?.slideshowSettings?.showDots ?? true;

  useEffect(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (
      !activeCampaign ||
      activeCampaign.displayMode !== 'slideshow' ||
      slideCount <= 1 ||
      !autoplay ||
      isPaused
    ) {
      return;
    }

    timerRef.current = setInterval(() => {
      setCurrentIndex((prev) => {
        if (prev + 1 >= slideCount) {
          return loop ? 0 : prev;
        }
        return prev + 1;
      });
    }, intervalSeconds * 1000);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [activeCampaign, slideCount, autoplay, isPaused, intervalSeconds, loop]);

  // Fallback to original static homepage image when unconfigured, inactive, disabled, or expired
  if (!activeCampaign || slideCount === 0) {
    return (
      <div className={containerClassName}>
        <img
          src={fallbackImage}
          alt={fallbackAlt}
          loading="lazy"
          referrerPolicy="no-referrer"
          className={imageClassName}
        />
      </div>
    );
  }

  const activeSlide = slides[Math.min(currentIndex, slideCount - 1)] || slides[0];
  const { adSettings, imageFit } = activeCampaign;

  const fitClass =
    imageFit === 'contain'
      ? 'object-contain bg-white/75'
      : imageFit === 'fill'
        ? 'object-fill'
        : 'object-cover';

  const destinationUrl = resolvePromoDestinationUrl(adSettings, activeSlide);
  const isClickable = Boolean(destinationUrl) && !disableNavigation;

  const effectiveTitle = (activeSlide?.title?.trim() || adSettings.title || '').trim();
  const effectiveSubtitle = (activeSlide?.subtitle?.trim() || adSettings.subtitle || '').trim();
  const effectiveCtaText = (activeSlide?.ctaText?.trim() || adSettings.ctaText || '').trim();

  const discountLabel = (() => {
    const pct = String(adSettings.offerPercentage || '').trim();
    const badge = String(adSettings.discountBadge || '').trim();
    if (badge && pct) {
      const normalizedPct = pct.includes('%') ? pct : `${pct}%`;
      return badge.includes(pct) ? badge : `${badge} · ${normalizedPct}`;
    }
    if (badge) return badge;
    if (pct) return pct.includes('%') ? `${pct} OFF` : `${pct}% OFF`;
    return '';
  })();

  const showBadge = !adSettings.imageOnlyMode && Boolean(discountLabel);
  const showTextBlock =
    !adSettings.imageOnlyMode &&
    adSettings.showText &&
    Boolean(effectiveTitle || effectiveSubtitle);
  const showCtaButton =
    !adSettings.imageOnlyMode &&
    adSettings.showCta &&
    Boolean(effectiveCtaText) &&
    (Boolean(destinationUrl) || disableNavigation);

  const handlePrevSlide = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentIndex((prev) => {
      if (prev === 0) return loop ? slideCount - 1 : 0;
      return prev - 1;
    });
  };

  const handleNextSlide = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentIndex((prev) => {
      if (prev + 1 >= slideCount) return loop ? 0 : prev;
      return prev + 1;
    });
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (slideCount <= 1) return;
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
    touchEndXRef.current = null;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (slideCount <= 1) return;
    touchEndXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = () => {
    if (
      slideCount <= 1 ||
      touchStartXRef.current === null ||
      touchEndXRef.current === null
    ) {
      touchStartXRef.current = null;
      touchEndXRef.current = null;
      return;
    }
    const delta = touchStartXRef.current - touchEndXRef.current;
    if (Math.abs(delta) > 40) {
      if (delta > 0) {
        setCurrentIndex((prev) => (prev + 1 >= slideCount ? (loop ? 0 : prev) : prev + 1));
      } else {
        setCurrentIndex((prev) => (prev === 0 ? (loop ? slideCount - 1 : 0) : prev - 1));
      }
    }
    touchStartXRef.current = null;
    touchEndXRef.current = null;
  };

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isClickable || !destinationUrl) return;
    if (isExternalDestinationUrl(destinationUrl)) {
      return;
    }
    e.preventDefault();
    navigate(destinationUrl);
  };

  return (
    <div
      className={`relative overflow-hidden group select-none ${containerClassName}`}
      onMouseEnter={() => pauseOnHover && setIsPaused(true)}
      onMouseLeave={() => pauseOnHover && setIsPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Slideshow / Single Image Layer */}
      {slideCount === 1 ? (
        <img
          src={activeSlide.imageUrl}
          alt={activeSlide.altText || effectiveTitle || fallbackAlt}
          loading="lazy"
          referrerPolicy="no-referrer"
          className={`w-full h-full ${fitClass}`}
        />
      ) : transitionEffect === 'slide' ? (
        <div
          className="flex w-full h-full transition-transform duration-500 ease-out"
          style={{ transform: `translateX(-${currentIndex * 100}%)` }}
        >
          {slides.map((slide, idx) => (
            <div key={slide.id || idx} className="w-full h-full shrink-0 relative">
              <img
                src={slide.imageUrl}
                alt={slide.altText || effectiveTitle || fallbackAlt}
                loading={idx === 0 ? 'eager' : 'lazy'}
                referrerPolicy="no-referrer"
                className={`w-full h-full ${fitClass}`}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="relative w-full h-full">
          {slides.map((slide, idx) => {
            const isCurrent = idx === currentIndex;
            return (
              <img
                key={slide.id || idx}
                src={slide.imageUrl}
                alt={slide.altText || effectiveTitle || fallbackAlt}
                loading={idx === 0 ? 'eager' : 'lazy'}
                referrerPolicy="no-referrer"
                aria-hidden={!isCurrent}
                className={`${
                  idx === 0 ? 'relative w-full h-full' : 'absolute inset-0 w-full h-full'
                } ${fitClass} transition-opacity duration-500 ease-out ${
                  isCurrent ? 'opacity-100 z-[1]' : 'opacity-0 z-0 pointer-events-none'
                }`}
              />
            );
          })}
        </div>
      )}

      {/* Subtle Bottom Scrim only when text or CTA overlay is visible */}
      {(showTextBlock || showCtaButton) && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-t from-[#1B1E32]/78 via-[#1B1E32]/22 to-transparent"
        />
      )}

      {/* Full-Slot Clickable Destination Overlay (keeps controls clean as siblings above z-[3]) */}
      {isClickable && destinationUrl && (
        <a
          href={destinationUrl}
          target={isExternalDestinationUrl(destinationUrl) ? '_blank' : undefined}
          rel={isExternalDestinationUrl(destinationUrl) ? 'noopener noreferrer' : undefined}
          onClick={handleLinkClick}
          aria-label={effectiveTitle || fallbackAlt}
          className="absolute inset-0 z-[3] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6268BF]"
        />
      )}

      {/* Optional Discount / Offer Badge */}
      {showBadge && (
        <div
          className={`absolute z-[4] pointer-events-none inline-flex items-center gap-1 rounded-full bg-[#232745]/92 text-white backdrop-blur-md border border-white/20 shadow-md font-semibold tracking-wide ${
            compact
              ? 'top-2.5 left-2.5 px-2.5 py-0.5 text-[10px]'
              : 'top-3.5 left-3.5 px-3 py-1 text-[11px]'
          }`}
        >
          <Sparkles className="w-3 h-3 text-[#DFC784] shrink-0" />
          <span className="truncate max-w-[180px]">{discountLabel}</span>
        </div>
      )}

      {/* Optional Navigation Arrows (independent sibling buttons above link layer) */}
      {showArrows && slideCount > 1 && (
        <div className="pointer-events-none absolute inset-x-3 top-1/2 -translate-y-1/2 z-[5] flex items-center justify-between opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={handlePrevSlide}
            aria-label="Previous promotional slide"
            className="pointer-events-auto w-8 h-8 rounded-full bg-white/92 hover:bg-[#232745] text-[#1B1E32] hover:text-white border border-[#E5DFF5] shadow-md flex items-center justify-center transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleNextSlide}
            aria-label="Next promotional slide"
            className="pointer-events-auto w-8 h-8 rounded-full bg-white/92 hover:bg-[#232745] text-[#1B1E32] hover:text-white border border-[#E5DFF5] shadow-md flex items-center justify-center transition-colors"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Optional Pagination Dots */}
      {showDots && slideCount > 1 && (
        <div
          className={`absolute z-[5] flex items-center gap-1.5 rounded-full bg-white/85 backdrop-blur-md border border-[#E5DFF5] shadow-sm ${
            compact ? 'top-2.5 right-2.5 px-2 py-1' : 'top-3.5 right-3.5 px-2.5 py-1.5'
          }`}
        >
          {slides.map((s, idx) => (
            <button
              key={s.id || idx}
              type="button"
              aria-label={`Go to slide ${idx + 1}`}
              onClick={(e) => {
                e.stopPropagation();
                setCurrentIndex(idx);
              }}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                idx === currentIndex
                  ? 'bg-[#232745] w-4 sm:w-5'
                  : 'bg-[#232745]/25 hover:bg-[#232745]/50 w-1.5'
              }`}
            />
          ))}
        </div>
      )}

      {/* Optional Promotional Text & CTA Overlay */}
      {(showTextBlock || showCtaButton) && (
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 z-[4] flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 ${
            compact ? 'p-3' : 'p-4 sm:p-5 lg:p-6'
          }`}
        >
          {showTextBlock && (
            <div className="min-w-0 max-w-xl text-white">
              {effectiveTitle && (
                <p
                  className={`font-serif font-semibold leading-snug drop-shadow-sm ${
                    compact ? 'text-sm line-clamp-2' : 'text-lg sm:text-xl lg:text-2xl line-clamp-2'
                  }`}
                >
                  {effectiveTitle}
                </p>
              )}
              {effectiveSubtitle && (
                <p
                  className={`text-white/90 leading-relaxed mt-0.5 drop-shadow-sm ${
                    compact ? 'text-[11px] line-clamp-1' : 'text-xs sm:text-sm line-clamp-2'
                  }`}
                >
                  {effectiveSubtitle}
                </p>
              )}
            </div>
          )}

          {showCtaButton && (
            <span
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white text-[#1B1E32] font-semibold shadow-md group-hover:bg-[#F3EFFB] transition-colors w-fit ${
                compact ? 'px-3 py-1.5 text-[11px]' : 'px-4 py-2 text-xs'
              }`}
            >
              <span>{effectiveCtaText}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#5A60B8]" />
            </span>
          )}
        </div>
      )}
    </div>
  );
};
