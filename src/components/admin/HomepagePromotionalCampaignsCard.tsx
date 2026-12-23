import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckCircle2,
  Eye,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  Monitor,
  PauseCircle,
  Plus,
  Rocket,
  Save,
  Sliders,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import {
  PRODUCT_CATEGORIES,
  type HomepagePromoSlide,
  type HomepagePromoSlotConfig,
  type HomepagePromoSlotId,
  type PromoImageFit,
  type PromoLinkType,
} from '../../types/orliva';
import {
  clampSlideshowInterval,
  getPromoScheduleState,
  normalizePromoSlotConfig,
  PROMO_SLOT_IDS,
  PROMO_SLOT_METADATA,
  validatePromoSlotForSave,
} from '../../utils/promoCampaigns';
import { ImageUploader } from '../ImageUploader';
import { PromotionalCampaignSlot } from '../PromotionalCampaignSlot';
import botanicalLabImg from '../../assets/images/orliva_botanical_lab_1797252487871.jpg';
import ritualEditorialImg from '../../assets/images/orliva_ritual_editorial_1797252397394.jpg';
import atelierEditorialImg from '../../assets/images/orliva_lavender_atelier_1797252395485.jpg';

const SLOT_FALLBACK_IMAGES: Record<HomepagePromoSlotId, string> = {
  campaign_01: ritualEditorialImg,
  campaign_02: atelierEditorialImg,
  campaign_03: botanicalLabImg,
};

export const HomepagePromotionalCampaignsCard: React.FC = () => {
  const {
    homepagePromoSlots,
    saveHomepagePromoSlot,
    products,
    categories,
    activeAdminRole,
    pushToast,
  } = useStore();
  const isSuperAdmin = activeAdminRole === 'super_admin';

  const [selectedSlotId, setSelectedSlotId] = useState<HomepagePromoSlotId>('campaign_01');
  const [drafts, setDrafts] = useState<Record<HomepagePromoSlotId, HomepagePromoSlotConfig>>(() => ({
    campaign_01: normalizePromoSlotConfig('campaign_01', homepagePromoSlots?.campaign_01),
    campaign_02: normalizePromoSlotConfig('campaign_02', homepagePromoSlots?.campaign_02),
    campaign_03: normalizePromoSlotConfig('campaign_03', homepagePromoSlots?.campaign_03),
  }));

  const [dirtySlots, setDirtySlots] = useState<Record<HomepagePromoSlotId, boolean>>({
    campaign_01: false,
    campaign_02: false,
    campaign_03: false,
  });
  const dirtySlotsRef = useRef(dirtySlots);
  dirtySlotsRef.current = dirtySlots;

  const [savingSlot, setSavingSlot] = useState<HomepagePromoSlotId | null>(null);
  const [slotErrors, setSlotErrors] = useState<Record<HomepagePromoSlotId, string>>({
    campaign_01: '',
    campaign_02: '',
    campaign_03: '',
  });
  const [uploadingCount, setUploadingCount] = useState(0);
  const [externalUrlInput, setExternalUrlInput] = useState('');
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');

  // Sync non-dirty slots when Firestore loads or refreshes
  useEffect(() => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const slotId of PROMO_SLOT_IDS) {
        if (!dirtySlotsRef.current[slotId]) {
          next[slotId] = normalizePromoSlotConfig(slotId, homepagePromoSlots?.[slotId]);
        }
      }
      return next;
    });
  }, [homepagePromoSlots]);

  const currentMeta = PROMO_SLOT_METADATA[selectedSlotId];
  const currentDraft = drafts[selectedSlotId];
  const currentPersisted = homepagePromoSlots?.[selectedSlotId] || currentDraft;

  const categoryOptions = useMemo(() => {
    const names = new Set<string>([
      ...(categories || []).filter((c) => c.active).map((c) => c.name),
      ...products.map((p) => p.category).filter(Boolean),
      ...PRODUCT_CATEGORIES,
    ]);
    return Array.from(names);
  }, [categories, products]);

  const updateSlotDraft = (
    slotId: HomepagePromoSlotId,
    updater: (prev: HomepagePromoSlotConfig) => HomepagePromoSlotConfig
  ) => {
    setDirtySlots((prev) => ({ ...prev, [slotId]: true }));
    setSlotErrors((prev) => ({ ...prev, [slotId]: '' }));
    setDrafts((prev) => ({
      ...prev,
      [slotId]: updater(prev[slotId]),
    }));
  };

  const handleAddExternalImageUrl = () => {
    const trimmed = externalUrlInput.trim();
    if (!trimmed) return;
    if (trimmed.toLowerCase().startsWith('blob:')) {
      setSlotErrors((prev) => ({
        ...prev,
        [selectedSlotId]: 'Temporary blob: URLs cannot be saved. Use Upload or an HTTPS image URL.',
      }));
      return;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('Protocol must be http or https');
      }
    } catch {
      setSlotErrors((prev) => ({
        ...prev,
        [selectedSlotId]: 'Please enter a valid external image URL starting with https://.',
      }));
      return;
    }

    const newSlide: HomepagePromoSlide = {
      id: `${selectedSlotId}-slide-${Date.now()}`,
      imageUrl: trimmed,
      altText: currentDraft.adSettings.title || currentMeta.title,
      linkType: 'none',
      displayOrder: (currentDraft.slides || []).length + 1,
    };

    updateSlotDraft(selectedSlotId, (prev) => ({
      ...prev,
      slides: [...(prev.slides || []), newSlide].map((s, idx) => ({
        ...s,
        displayOrder: idx + 1,
      })),
    }));
    setExternalUrlInput('');
    pushToast('External promotional image added to slide list.', 'info');
  };

  const handleMultipleUploads = (urls: string[]) => {
    const cleanIncoming = urls.filter(Boolean);
    const incomingSet = new Set(cleanIncoming);

    updateSlotDraft(selectedSlotId, (prev) => {
      const existingSlides = prev.slides || [];
      const keptSlides = existingSlides.filter((s) => incomingSet.has(s.imageUrl));
      const keptUrlSet = new Set(keptSlides.map((s) => s.imageUrl));
      const appended: HomepagePromoSlide[] = cleanIncoming
        .filter((u) => !keptUrlSet.has(u))
        .map((url, idx) => ({
          id: `${selectedSlotId}-slide-${Date.now()}-${idx}`,
          imageUrl: url,
          altText: prev.adSettings.title || currentMeta.title,
          linkType: 'none',
          displayOrder: keptSlides.length + idx + 1,
        }));
      const merged = [...keptSlides, ...appended].map((s, idx) => ({
        ...s,
        displayOrder: idx + 1,
      }));
      return {
        ...prev,
        displayMode: merged.length > 1 ? 'slideshow' : prev.displayMode,
        slides: merged,
      };
    });
  };

  const handleUpdateSlide = (index: number, patch: Partial<HomepagePromoSlide>) => {
    updateSlotDraft(selectedSlotId, (prev) => {
      const nextSlides = [...(prev.slides || [])];
      nextSlides[index] = { ...nextSlides[index], ...patch };
      return { ...prev, slides: nextSlides };
    });
  };

  const handleRemoveSlide = (index: number) => {
    updateSlotDraft(selectedSlotId, (prev) => ({
      ...prev,
      slides: (prev.slides || [])
        .filter((_, idx) => idx !== index)
        .map((s, idx) => ({ ...s, displayOrder: idx + 1 })),
    }));
  };

  const handleMoveSlide = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || toIdx < 0 || toIdx >= currentDraft.slides.length) return;
    updateSlotDraft(selectedSlotId, (prev) => {
      const copy = [...(prev.slides || [])];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return {
        ...prev,
        slides: copy.map((s, idx) => ({ ...s, displayOrder: idx + 1 })),
      };
    });
  };

  const handleSetFirstSlide = (index: number) => {
    if (index === 0) return;
    handleMoveSlide(index, 0);
    pushToast('Selected image moved to #1 First Slide.', 'info');
  };

  const handleSlotAction = async (mode: 'draft' | 'publish' | 'disable') => {
    if (!isSuperAdmin) {
      pushToast('Only Super Admin can modify Homepage Promotional Campaigns.', 'error');
      return;
    }
    if (uploadingCount > 0) {
      const msg = 'Please wait for image upload to finish before saving.';
      setSlotErrors((prev) => ({ ...prev, [selectedSlotId]: msg }));
      pushToast(msg, 'error');
      return;
    }
    if (savingSlot) return;

    if (mode !== 'disable') {
      const validationError = validatePromoSlotForSave(currentDraft, {
        requireSlides: mode === 'publish',
      });
      if (validationError) {
        setSlotErrors((prev) => ({ ...prev, [selectedSlotId]: validationError }));
        pushToast(validationError, 'error');
        return;
      }
    }

    setSavingSlot(selectedSlotId);
    setSlotErrors((prev) => ({ ...prev, [selectedSlotId]: '' }));
    try {
      const res = await saveHomepagePromoSlot(currentDraft, mode, {
        onError: (msg) => setSlotErrors((prev) => ({ ...prev, [selectedSlotId]: msg })),
      });
      if (res.ok && res.saved) {
        setDirtySlots((prev) => ({ ...prev, [selectedSlotId]: false }));
        setDrafts((prev) => ({
          ...prev,
          [selectedSlotId]: normalizePromoSlotConfig(selectedSlotId, res.saved),
        }));
      }
    } finally {
      setSavingSlot(null);
    }
  };

  const getSlotStatusBadge = (slot: HomepagePromoSlotConfig) => {
    const state = getPromoScheduleState(slot);
    if (state === 'live') {
      return {
        label: 'Live Published',
        cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    }
    if (state === 'scheduled') {
      return {
        label: 'Scheduled',
        cls: 'bg-blue-50 text-blue-800 border-blue-200',
      };
    }
    if (state === 'expired') {
      return {
        label: 'Schedule Expired (Fallback Active)',
        cls: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    }
    if (state === 'draft') {
      return {
        label: 'Draft Saved',
        cls: 'bg-purple-50 text-purple-800 border-purple-200',
      };
    }
    return {
      label: 'Disabled (Default Image)',
      cls: 'bg-neutral-100 text-neutral-600 border-neutral-200',
    };
  };

  const draftHasUnpublishedLiveChanges =
    Boolean(currentPersisted.publishedSnapshot) &&
    dirtySlots[selectedSlotId];

  const currentStatusBadge = getSlotStatusBadge(currentDraft);

  return (
    <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#123B25]/15 space-y-6 shadow-sm">
      {/* Card Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#123B25]/10 pb-4">
        <div>
          <div className="flex items-center gap-2 text-[#123B25]">
            <Sparkles className="w-5 h-5 text-[#8C6D1F]" />
            <h2 className="font-serif text-lg font-semibold">Homepage Promotional Campaigns</h2>
          </div>
          <p className="text-xs text-neutral-500 mt-1">
            Independently manage the three below-hero promotional image slots without altering your main Hero section, layout dimensions, or product pricing.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className={`px-2.5 py-1 rounded-full font-semibold border ${currentStatusBadge.cls}`}>
            {currentStatusBadge.label}
          </span>
          {dirtySlots[selectedSlotId] && (
            <span className="px-2.5 py-1 rounded-full font-semibold bg-amber-50 text-amber-800 border border-amber-200">
              Unsaved Edits
            </span>
          )}
        </div>
      </div>

      {/* 3 Independent Slot Tabs */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {PROMO_SLOT_IDS.map((slotId, index) => {
          const meta = PROMO_SLOT_METADATA[slotId];
          const slotData = drafts[slotId];
          const badge = getSlotStatusBadge(homepagePromoSlots?.[slotId] || slotData);
          const isSelected = selectedSlotId === slotId;

          return (
            <button
              key={slotId}
              type="button"
              onClick={() => {
                setSelectedSlotId(slotId);
                setExternalUrlInput('');
              }}
              className={`text-left p-4 rounded-xl border transition-all ${
                isSelected
                  ? 'bg-[#123B25] text-[#FAF7F0] border-[#123B25] shadow-md'
                  : 'bg-[#FAF7F0] text-[#123B25] border-[#123B25]/15 hover:border-[#123B25]/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                    isSelected ? 'bg-white/15 text-[#DFC784]' : 'bg-[#123B25]/10 text-[#123B25]'
                  }`}
                >
                  Slot 0{index + 1}
                </span>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                    isSelected
                      ? 'bg-white/10 text-white border-white/20'
                      : badge.cls
                  }`}
                >
                  {badge.label}
                </span>
              </div>
              <p className="font-serif text-sm font-semibold leading-snug">{meta.title}</p>
              <p
                className={`text-[11px] mt-1 line-clamp-2 ${
                  isSelected ? 'text-[#FAF7F0]/80' : 'text-neutral-600'
                }`}
              >
                {meta.sectionName}
              </p>
            </button>
          );
        })}
      </div>

      {/* Slot Error Banner */}
      {slotErrors[selectedSlotId] && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          <span>{slotErrors[selectedSlotId]}</span>
        </div>
      )}

      {draftHasUnpublishedLiveChanges && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
          <span>
            You have unpublished edits for <strong>{currentMeta.title}</strong>. Click{' '}
            <strong>Save &amp; Publish</strong> to push them to the live storefront.
          </span>
        </div>
      )}

      {/* Selected Campaign Header Info */}
      <div className="p-4 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[#123B25]">{currentMeta.title}</p>
          <p className="text-[11px] text-neutral-600 mt-0.5">
            {currentMeta.description} Recommended ratio: <strong>{currentMeta.recommendedRatio}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <label className="flex items-center gap-2 text-xs font-semibold text-[#123B25] cursor-pointer bg-white px-3 py-1.5 rounded-lg border border-[#123B25]/20">
            <input
              type="checkbox"
              checked={Boolean(currentDraft.active)}
              disabled={!isSuperAdmin}
              onChange={(e) =>
                updateSlotDraft(selectedSlotId, (prev) => ({
                  ...prev,
                  active: e.target.checked,
                  status: e.target.checked
                    ? prev.status === 'disabled'
                      ? 'draft'
                      : prev.status
                    : 'disabled',
                }))
              }
              className="rounded text-[#123B25]"
            />
            <span>{currentDraft.active ? 'Campaign Active' : 'Campaign Inactive'}</span>
          </label>
        </div>
      </div>

      {/* Mode, Fit & Schedule Row */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div>
          <label className="block text-xs font-medium text-neutral-700 mb-1">Display Mode</label>
          <select
            value={currentDraft.displayMode}
            disabled={!isSuperAdmin}
            onChange={(e) =>
              updateSlotDraft(selectedSlotId, (prev) => ({
                ...prev,
                displayMode: e.target.value === 'slideshow' ? 'slideshow' : 'single',
              }))
            }
            className="w-full px-3 py-2 text-xs font-medium bg-white border border-neutral-300 rounded-lg"
          >
            <option value="single">Single Image Mode</option>
            <option value="slideshow">Automatic Slideshow Mode</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-neutral-700 mb-1">Image Fit Mode</label>
          <select
            value={currentDraft.imageFit}
            disabled={!isSuperAdmin}
            onChange={(e) =>
              updateSlotDraft(selectedSlotId, (prev) => ({
                ...prev,
                imageFit: e.target.value as PromoImageFit,
              }))
            }
            className="w-full px-3 py-2 text-xs font-medium bg-white border border-neutral-300 rounded-lg"
          >
            <option value="cover">Cover (Fill Frame, Crop Edges)</option>
            <option value="contain">Contain (Show Full Poster)</option>
            <option value="fill">Fill (Stretch to Container)</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-neutral-700 mb-1">
            <Calendar className="w-3 h-3 inline mr-1 text-[#8C6D1F]" />
            Start Date &amp; Time (Optional)
          </label>
          <input
            type="datetime-local"
            value={currentDraft.schedule?.startDateTime || ''}
            disabled={!isSuperAdmin}
            onChange={(e) =>
              updateSlotDraft(selectedSlotId, (prev) => ({
                ...prev,
                schedule: { ...prev.schedule, startDateTime: e.target.value },
              }))
            }
            className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-neutral-700 mb-1">
            <Calendar className="w-3 h-3 inline mr-1 text-[#8C6D1F]" />
            End Date &amp; Time (Optional)
          </label>
          <div className="flex items-center gap-1.5">
            <input
              type="datetime-local"
              value={currentDraft.schedule?.endDateTime || ''}
              disabled={!isSuperAdmin}
              onChange={(e) =>
                updateSlotDraft(selectedSlotId, (prev) => ({
                  ...prev,
                  schedule: { ...prev.schedule, endDateTime: e.target.value },
                }))
              }
              className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
            />
            {(currentDraft.schedule?.startDateTime || currentDraft.schedule?.endDateTime) && (
              <button
                type="button"
                title="Clear Schedule"
                onClick={() =>
                  updateSlotDraft(selectedSlotId, (prev) => ({
                    ...prev,
                    schedule: { startDateTime: '', endDateTime: '' },
                  }))
                }
                className="p-2 text-neutral-500 hover:text-red-600 rounded-lg border border-neutral-200 bg-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Section A: Promotional Images & Slide Management */}
      <div className="p-4 sm:p-5 rounded-xl border border-neutral-200 bg-neutral-50/70 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-serif text-base font-semibold text-[#123B25] flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#8C6D1F]" />
              <span>Promotional Images &amp; Slide Order ({currentDraft.slides.length})</span>
            </h3>
            <p className="text-[11px] text-neutral-500">
              Upload JPG, PNG, or WEBP banners from your device or add external HTTPS image URLs. Drag slides to reorder.
            </p>
          </div>
        </div>

        {/* Multi-Image Device Upload + External URL Adder */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start bg-white p-4 rounded-xl border border-neutral-200">
          <div className="lg:col-span-7">
            <ImageUploader
              label="Upload Promotional Images from Device (Multiple Supported)"
              value=""
              onChange={() => {}}
              multiple
              multipleValues={currentDraft.slides.map((s) => s.imageUrl).filter(Boolean)}
              onMultipleChange={handleMultipleUploads}
              onUploadingChange={(isUp) =>
                setUploadingCount((c) => Math.max(0, c + (isUp ? 1 : -1)))
              }
              productId={selectedSlotId}
              mediaFolder="campaigns"
              helperText="Supports JPG, PNG, and WEBP up to 5MB each. Stored permanently in Firebase Storage."
            />
          </div>

          <div className="lg:col-span-5 space-y-2 border-t lg:border-t-0 lg:border-l border-neutral-200 pt-3 lg:pt-0 lg:pl-4">
            <label className="block text-xs font-medium text-neutral-700">
              Add External HTTPS Image URL
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                value={externalUrlInput}
                disabled={!isSuperAdmin}
                onChange={(e) => setExternalUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddExternalImageUrl();
                  }
                }}
                placeholder="https://cdn.example.com/promo-banner.webp"
                className="flex-1 px-3 py-2 text-xs bg-[#FAF7F0] border border-neutral-300 rounded-lg font-mono"
              />
              <button
                type="button"
                disabled={!isSuperAdmin || !externalUrlInput.trim()}
                onClick={handleAddExternalImageUrl}
                className="px-3 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-40 inline-flex items-center gap-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add URL</span>
              </button>
            </div>
            <p className="text-[11px] text-neutral-500">
              If no images are active or campaign is disabled/expired, the homepage automatically shows the original default image.
            </p>
          </div>
        </div>

        {/* Slides List with Drag-and-Drop & Set First Slide */}
        {currentDraft.slides.length === 0 ? (
          <div className="p-6 rounded-xl border-2 border-dashed border-neutral-300 bg-white text-center space-y-2">
            <Layers className="w-6 h-6 text-neutral-400 mx-auto" />
            <p className="text-xs font-medium text-neutral-700">
              No custom promotional slides added yet for {currentMeta.title}.
            </p>
            <p className="text-[11px] text-neutral-500">
              Upload one or more promotional images above, or paste an HTTPS URL. Until published, the storefront displays its original default image.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {currentDraft.slides.map((slide, index) => (
              <div
                key={slide.id}
                draggable={isSuperAdmin}
                onDragStart={() => setDraggedIndex(index)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverIndex !== index) setDragOverIndex(index);
                }}
                onDragLeave={() => {
                  if (dragOverIndex === index) setDragOverIndex(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (draggedIndex !== null && draggedIndex !== index) {
                    handleMoveSlide(draggedIndex, index);
                  }
                  setDraggedIndex(null);
                  setDragOverIndex(null);
                }}
                onDragEnd={() => {
                  setDraggedIndex(null);
                  setDragOverIndex(null);
                }}
                className={`p-4 rounded-xl bg-white border transition-all ${
                  dragOverIndex === index
                    ? 'border-[#123B25] ring-2 ring-[#123B25]/25'
                    : 'border-neutral-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-neutral-100">
                  <div className="flex items-center gap-2">
                    <span
                      className="cursor-grab text-neutral-400 hover:text-neutral-700"
                      title="Drag to reorder slide"
                    >
                      <GripVertical className="w-4 h-4" />
                    </span>
                    <span className="px-2 py-0.5 bg-[#123B25] text-[#FAF7F0] text-[10px] font-bold rounded-full">
                      Slide #{index + 1}
                    </span>
                    {index === 0 && (
                      <span className="px-2 py-0.5 bg-[#DFC784]/35 text-[#123B25] text-[10px] font-bold rounded-full inline-flex items-center gap-1">
                        <Star className="w-2.5 h-2.5 fill-current" />
                        <span>First Slide</span>
                      </span>
                    )}
                    {currentDraft.displayMode === 'single' && index > 0 && (
                      <span className="text-[10px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                        Hidden in Single Image Mode
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {index > 0 && (
                      <button
                        type="button"
                        disabled={!isSuperAdmin}
                        onClick={() => handleSetFirstSlide(index)}
                        className="px-2.5 py-1 text-[11px] font-medium bg-[#FAF7F0] text-[#123B25] border border-[#123B25]/20 rounded-lg hover:bg-[#123B25] hover:text-white transition-colors"
                      >
                        Select First Slide
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!isSuperAdmin || index === 0}
                      onClick={() => handleMoveSlide(index, index - 1)}
                      className="p-1.5 rounded-lg border border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100 disabled:opacity-35"
                      title="Move Up"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={!isSuperAdmin || index === currentDraft.slides.length - 1}
                      onClick={() => handleMoveSlide(index, index + 1)}
                      className="p-1.5 rounded-lg border border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-100 disabled:opacity-35"
                      title="Move Down"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={!isSuperAdmin}
                      onClick={() => handleRemoveSlide(index)}
                      className="p-1.5 rounded-lg border border-red-200 bg-red-50 text-red-600 hover:bg-red-100"
                      title="Remove Slide"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  <div className="lg:col-span-5">
                    <ImageUploader
                      label={`Slide #${index + 1} Image (Replace / Upload)`}
                      value={slide.imageUrl}
                      onChange={(url) => handleUpdateSlide(index, { imageUrl: url })}
                      onUploadingChange={(isUp) =>
                        setUploadingCount((c) => Math.max(0, c + (isUp ? 1 : -1)))
                      }
                      productId={`${selectedSlotId}-${slide.id}`}
                      mediaFolder="campaigns"
                    />
                  </div>

                  <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-neutral-700 mb-1">
                        Image URL (Cloud Storage or External HTTPS)
                      </label>
                      <input
                        type="text"
                        value={slide.imageUrl}
                        disabled={!isSuperAdmin}
                        onChange={(e) => handleUpdateSlide(index, { imageUrl: e.target.value })}
                        placeholder="https://..."
                        className="w-full px-3 py-1.5 text-xs bg-[#FAF7F0] border border-neutral-300 rounded-lg font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-neutral-700 mb-1">
                        Alt Text (Accessibility &amp; SEO)
                      </label>
                      <input
                        type="text"
                        value={slide.altText || ''}
                        disabled={!isSuperAdmin}
                        onChange={(e) => handleUpdateSlide(index, { altText: e.target.value })}
                        placeholder="e.g. ORLIVA Eid Glow Offer"
                        className="w-full px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-neutral-700 mb-1">
                        Slide Link Override (Optional)
                      </label>
                      <select
                        value={slide.linkType || 'none'}
                        disabled={!isSuperAdmin}
                        onChange={(e) =>
                          handleUpdateSlide(index, { linkType: e.target.value as PromoLinkType })
                        }
                        className="w-full px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                      >
                        <option value="none">Use Campaign Destination Link</option>
                        <option value="product">Override → Specific Product</option>
                        <option value="category">Override → Specific Category</option>
                        <option value="custom">Override → Custom URL</option>
                      </select>
                    </div>

                    {slide.linkType === 'product' && (
                      <div className="sm:col-span-2">
                        <select
                          value={slide.productId || ''}
                          disabled={!isSuperAdmin}
                          onChange={(e) => handleUpdateSlide(index, { productId: e.target.value })}
                          className="w-full px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                        >
                          <option value="">Select target product...</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.brand})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {slide.linkType === 'category' && (
                      <div className="sm:col-span-2">
                        <select
                          value={slide.categorySlug || ''}
                          disabled={!isSuperAdmin}
                          onChange={(e) => handleUpdateSlide(index, { categorySlug: e.target.value })}
                          className="w-full px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                        >
                          <option value="">Select target category...</option>
                          {categoryOptions.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {slide.linkType === 'custom' && (
                      <div className="sm:col-span-2">
                        <input
                          type="text"
                          value={slide.customUrl || ''}
                          disabled={!isSuperAdmin}
                          onChange={(e) => handleUpdateSlide(index, { customUrl: e.target.value })}
                          placeholder="/shop?q=serum or https://..."
                          className="w-full px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg font-mono"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section B: Automatic Slideshow Settings */}
      {currentDraft.displayMode === 'slideshow' && (
        <div className="p-4 sm:p-5 rounded-xl border border-neutral-200 bg-neutral-50/70 space-y-4">
          <div className="flex items-center gap-2 text-[#123B25]">
            <Sliders className="w-4 h-4 text-[#8C6D1F]" />
            <h3 className="font-serif text-base font-semibold">
              Automatic Slideshow Behavior ({currentMeta.title})
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Slide Interval (3–15 Seconds):{' '}
                <strong className="text-[#123B25]">
                  {currentDraft.slideshowSettings.intervalSeconds}s
                </strong>
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={3}
                  max={15}
                  step={1}
                  disabled={!isSuperAdmin}
                  value={currentDraft.slideshowSettings.intervalSeconds}
                  onChange={(e) =>
                    updateSlotDraft(selectedSlotId, (prev) => ({
                      ...prev,
                      slideshowSettings: {
                        ...prev.slideshowSettings,
                        intervalSeconds: clampSlideshowInterval(e.target.value),
                      },
                    }))
                  }
                  className="flex-1 accent-[#123B25]"
                />
                <input
                  type="number"
                  min={3}
                  max={15}
                  disabled={!isSuperAdmin}
                  value={currentDraft.slideshowSettings.intervalSeconds}
                  onChange={(e) =>
                    updateSlotDraft(selectedSlotId, (prev) => ({
                      ...prev,
                      slideshowSettings: {
                        ...prev.slideshowSettings,
                        intervalSeconds: clampSlideshowInterval(e.target.value),
                      },
                    }))
                  }
                  className="w-16 px-2 py-1 text-xs text-center bg-white border border-neutral-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Slide Transition Animation
              </label>
              <select
                value={currentDraft.slideshowSettings.transitionEffect}
                disabled={!isSuperAdmin}
                onChange={(e) =>
                  updateSlotDraft(selectedSlotId, (prev) => ({
                    ...prev,
                    slideshowSettings: {
                      ...prev.slideshowSettings,
                      transitionEffect: e.target.value === 'slide' ? 'slide' : 'fade',
                    },
                  }))
                }
                className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
              >
                <option value="fade">Smooth Fade</option>
                <option value="slide">Horizontal Slide</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            {[
              { key: 'autoplay', label: 'Autoplay Slideshow' },
              { key: 'showArrows', label: 'Show Navigation Arrows' },
              { key: 'showDots', label: 'Show Pagination Dots' },
              { key: 'pauseOnHover', label: 'Pause on Hover' },
              { key: 'loop', label: 'Seamless Loop' },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer"
              >
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin}
                  checked={Boolean(
                    currentDraft.slideshowSettings[
                      item.key as keyof typeof currentDraft.slideshowSettings
                    ]
                  )}
                  onChange={(e) =>
                    updateSlotDraft(selectedSlotId, (prev) => ({
                      ...prev,
                      slideshowSettings: {
                        ...prev.slideshowSettings,
                        [item.key]: e.target.checked,
                      },
                    }))
                  }
                  className="rounded text-[#123B25]"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Section C: Promotional Copy, Badges & Click Destination */}
      <div className="p-4 sm:p-5 rounded-xl border border-neutral-200 bg-neutral-50/70 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-serif text-base font-semibold text-[#123B25] flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#8C6D1F]" />
              <span>Promotional Advertisement &amp; Click Destination (EN / বাংলা)</span>
            </h3>
            <p className="text-[11px] text-neutral-500">
              Display-only promotional badges &amp; links. Never modifies actual catalog or checkout product prices.
            </p>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-[#123B25] cursor-pointer bg-white px-3 py-1.5 rounded-lg border border-[#123B25]/20">
            <input
              type="checkbox"
              disabled={!isSuperAdmin}
              checked={Boolean(currentDraft.adSettings.imageOnlyMode)}
              onChange={(e) =>
                updateSlotDraft(selectedSlotId, (prev) => ({
                  ...prev,
                  adSettings: { ...prev.adSettings, imageOnlyMode: e.target.checked },
                }))
              }
              className="rounded text-[#123B25]"
            />
            <span>Image-Only Campaign (Hide All Text &amp; Badges)</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1">
              Internal Campaign Name
            </label>
            <input
              type="text"
              disabled={!isSuperAdmin}
              value={currentDraft.campaignName}
              onChange={(e) =>
                updateSlotDraft(selectedSlotId, (prev) => ({
                  ...prev,
                  campaignName: e.target.value,
                }))
              }
              placeholder="e.g. Eid Radiance Banner 2026"
              className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1">
              Click Destination Type
            </label>
            <select
              value={currentDraft.adSettings.linkType}
              disabled={!isSuperAdmin}
              onChange={(e) =>
                updateSlotDraft(selectedSlotId, (prev) => ({
                  ...prev,
                  adSettings: {
                    ...prev.adSettings,
                    linkType: e.target.value as PromoLinkType,
                  },
                }))
              }
              className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
            >
              <option value="none">No Destination Link (Display Only)</option>
              <option value="product">Link to Specific Product</option>
              <option value="category">Link to Product Category</option>
              <option value="custom">Custom Destination URL</option>
            </select>
          </div>

          {currentDraft.adSettings.linkType === 'product' && (
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Target Product
              </label>
              <select
                value={currentDraft.adSettings.productId || ''}
                disabled={!isSuperAdmin}
                onChange={(e) =>
                  updateSlotDraft(selectedSlotId, (prev) => ({
                    ...prev,
                    adSettings: { ...prev.adSettings, productId: e.target.value },
                  }))
                }
                className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
              >
                <option value="">Select a product from inventory...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.brand} (৳{p.sellingPrice})
                  </option>
                ))}
              </select>
            </div>
          )}

          {currentDraft.adSettings.linkType === 'category' && (
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Target Category
              </label>
              <select
                value={currentDraft.adSettings.categorySlug || ''}
                disabled={!isSuperAdmin}
                onChange={(e) =>
                  updateSlotDraft(selectedSlotId, (prev) => ({
                    ...prev,
                    adSettings: { ...prev.adSettings, categorySlug: e.target.value },
                  }))
                }
                className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
              >
                <option value="">Select a category...</option>
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          )}

          {currentDraft.adSettings.linkType === 'custom' && (
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Custom Destination URL
              </label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={currentDraft.adSettings.customUrl || ''}
                onChange={(e) =>
                  updateSlotDraft(selectedSlotId, (prev) => ({
                    ...prev,
                    adSettings: { ...prev.adSettings, customUrl: e.target.value },
                  }))
                }
                placeholder="/shop?q=hydration or https://orliva.com/shop"
                className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg font-mono"
              />
            </div>
          )}

          {!currentDraft.adSettings.imageOnlyMode && (
            <>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Promotional Title (English / বাংলা)
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={currentDraft.adSettings.title}
                  onChange={(e) =>
                    updateSlotDraft(selectedSlotId, (prev) => ({
                      ...prev,
                      adSettings: { ...prev.adSettings, title: e.target.value },
                    }))
                  }
                  placeholder="e.g. Hydration Ritual · হাইড্রেশন রুটিন"
                  className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Promotional Subtitle (English / বাংলা)
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={currentDraft.adSettings.subtitle}
                  onChange={(e) =>
                    updateSlotDraft(selectedSlotId, (prev) => ({
                      ...prev,
                      adSettings: { ...prev.adSettings, subtitle: e.target.value },
                    }))
                  }
                  placeholder="Optional concise description..."
                  className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Discount Badge Label (Optional)
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={currentDraft.adSettings.discountBadge}
                  onChange={(e) =>
                    updateSlotDraft(selectedSlotId, (prev) => ({
                      ...prev,
                      adSettings: { ...prev.adSettings, discountBadge: e.target.value },
                    }))
                  }
                  placeholder="e.g. LIMITED OFFER · বিশেষ ছাড়"
                  className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Offer Percentage (Optional)
                  </label>
                  <input
                    type="text"
                    disabled={!isSuperAdmin}
                    value={currentDraft.adSettings.offerPercentage}
                    onChange={(e) =>
                      updateSlotDraft(selectedSlotId, (prev) => ({
                        ...prev,
                        adSettings: { ...prev.adSettings, offerPercentage: e.target.value },
                      }))
                    }
                    placeholder="e.g. 20%"
                    className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    CTA Button Text
                  </label>
                  <input
                    type="text"
                    disabled={!isSuperAdmin}
                    value={currentDraft.adSettings.ctaText}
                    onChange={(e) =>
                      updateSlotDraft(selectedSlotId, (prev) => ({
                        ...prev,
                        adSettings: { ...prev.adSettings, ctaText: e.target.value },
                      }))
                    }
                    placeholder="Shop Now / এখনই কিনুন"
                    className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="md:col-span-2 flex flex-wrap gap-5 pt-1">
                <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isSuperAdmin}
                    checked={Boolean(currentDraft.adSettings.showText)}
                    onChange={(e) =>
                      updateSlotDraft(selectedSlotId, (prev) => ({
                        ...prev,
                        adSettings: { ...prev.adSettings, showText: e.target.checked },
                      }))
                    }
                    className="rounded text-[#123B25]"
                  />
                  <span>Show Promotional Text Overlay</span>
                </label>

                <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isSuperAdmin}
                    checked={Boolean(currentDraft.adSettings.showCta)}
                    onChange={(e) =>
                      updateSlotDraft(selectedSlotId, (prev) => ({
                        ...prev,
                        adSettings: { ...prev.adSettings, showCta: e.target.checked },
                      }))
                    }
                    className="rounded text-[#123B25]"
                  />
                  <span>Show CTA Button</span>
                </label>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Action Buttons Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-neutral-200">
        <div className="text-[11px] text-neutral-500">
          {currentPersisted.publishedAt ? (
            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                Last published:{' '}
                {new Date(currentPersisted.publishedAt).toLocaleString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </span>
          ) : (
            <span>Not published yet. Original default storefront image is currently active.</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="px-4 py-2 text-xs font-semibold rounded-xl border border-[#123B25]/25 bg-[#FAF7F0] text-[#123B25] hover:bg-[#EFE9D8] inline-flex items-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Preview Campaign</span>
          </button>

          <button
            type="button"
            disabled={!isSuperAdmin || Boolean(savingSlot) || uploadingCount > 0}
            onClick={() => void handleSlotAction('disable')}
            className="px-4 py-2 text-xs font-semibold rounded-xl border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <PauseCircle className="w-3.5 h-3.5" />
            <span>Disable Campaign</span>
          </button>

          <button
            type="button"
            disabled={!isSuperAdmin || Boolean(savingSlot) || uploadingCount > 0}
            onClick={() => void handleSlotAction('draft')}
            className="px-4 py-2 text-xs font-semibold rounded-xl border border-[#123B25]/30 bg-white text-[#123B25] hover:bg-neutral-50 disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {savingSlot === selectedSlotId ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>Save Changes</span>
          </button>

          <button
            type="button"
            disabled={!isSuperAdmin || Boolean(savingSlot) || uploadingCount > 0}
            onClick={() => void handleSlotAction('publish')}
            className="px-5 py-2 text-xs font-semibold rounded-xl bg-[#123B25] text-[#FAF7F0] hover:bg-[#0B2618] disabled:opacity-50 inline-flex items-center gap-1.5 shadow-sm"
          >
            {savingSlot === selectedSlotId ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DFC784]" />
            ) : (
              <Rocket className="w-3.5 h-3.5 text-[#DFC784]" />
            )}
            <span>Save &amp; Publish</span>
          </button>
        </div>
      </div>

      {/* Desktop & Mobile Campaign Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#123B25]/75 backdrop-blur-sm">
          <div className="bg-[#FAF7F0] text-[#123B25] rounded-2xl border border-[#C5A34A]/50 max-w-4xl w-full p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#123B25]/15 pb-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#8C6D1F]">
                  Live Slot Preview · {currentMeta.sectionName}
                </p>
                <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                  {currentMeta.title}
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex bg-[#123B25]/10 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1 ${
                      previewDevice === 'desktop'
                        ? 'bg-[#123B25] text-[#FAF7F0]'
                        : 'text-[#123B25]/70'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>Desktop</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('mobile')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1 ${
                      previewDevice === 'mobile'
                        ? 'bg-[#123B25] text-[#FAF7F0]'
                        : 'text-[#123B25]/70'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Mobile</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="px-3 py-1.5 bg-neutral-200 hover:bg-neutral-300 rounded-lg text-xs font-semibold text-neutral-800"
                >
                  ✕ Close
                </button>
              </div>
            </div>

            {previewDevice === 'desktop' ? (
              <div className="bg-white p-5 rounded-2xl border border-[#123B25]/15">
                <PromotionalCampaignSlot
                  slotId={selectedSlotId}
                  fallbackImage={SLOT_FALLBACK_IMAGES[selectedSlotId]}
                  fallbackAlt={currentMeta.title}
                  overrideConfig={currentDraft}
                  previewIgnoreStatus
                  disableNavigation
                  containerClassName={`rounded-3xl overflow-hidden border border-[#E4DEF4] bg-[#F3EFFB] shadow-md ${
                    selectedSlotId === 'campaign_01'
                      ? 'aspect-[21/8] min-h-[190px]'
                      : selectedSlotId === 'campaign_02'
                        ? 'max-w-md mx-auto aspect-[4/3]'
                        : 'max-w-md mx-auto aspect-[4/3]'
                  }`}
                />
              </div>
            ) : (
              <div className="max-w-[340px] mx-auto bg-neutral-900 p-3.5 rounded-[2.2rem] border-4 border-neutral-700">
                <div className="bg-[#FBF9FE] rounded-[1.5rem] p-3 space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-center text-[#5A60B8]">
                    Mobile Storefront Preview
                  </p>
                  <PromotionalCampaignSlot
                    slotId={selectedSlotId}
                    fallbackImage={SLOT_FALLBACK_IMAGES[selectedSlotId]}
                    fallbackAlt={currentMeta.title}
                    overrideConfig={currentDraft}
                    previewIgnoreStatus
                    disableNavigation
                    compact
                    containerClassName={`rounded-2xl overflow-hidden border border-[#E4DEF4] bg-white ${
                      selectedSlotId === 'campaign_01' ? 'aspect-[16/9]' : 'aspect-[4/3]'
                    }`}
                  />
                </div>
              </div>
            )}

            <p className="text-[11px] text-neutral-600 text-center">
              Preview reflects your current editor state (including draft slides, image fit, overlays, and slideshow settings).
              {currentDraft.slides.length === 0 &&
                ' No custom image added yet, so preview displays the original default image.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
