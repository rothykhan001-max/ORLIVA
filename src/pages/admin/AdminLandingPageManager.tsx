import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileCheck2,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Megaphone,
  Monitor,
  MousePointerClick,
  Plus,
  Rocket,
  Save,
  Search,
  Settings2,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type {
  LandingBannerItem,
  LandingContentSection,
  LandingFaqItem,
  LandingPageData,
} from '../../types/orliva';
import { formatBDT, getEffectiveProductPrice } from '../../utils/commerce';
import { ImageUploader } from '../../components/ImageUploader';

type LandingSubmenu =
  | 'overview'
  | 'editor'
  | 'hero'
  | 'banners'
  | 'sections'
  | 'featured'
  | 'categories'
  | 'promo'
  | 'cta'
  | 'faq'
  | 'seo'
  | 'preview'
  | 'publish'
  | 'settings';

interface AdminLandingPageManagerProps {
  activeSubmenu?: string;
}

const LANDING_TABS: Array<{ id: LandingSubmenu; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'editor', label: 'Quick Editor' },
  { id: 'hero', label: 'Hero Section' },
  { id: 'banners', label: 'Banners' },
  { id: 'sections', label: 'Content Sections' },
  { id: 'featured', label: 'Featured Products' },
  { id: 'categories', label: 'Category Display' },
  { id: 'promo', label: 'Promotional Section' },
  { id: 'cta', label: 'Call-to-Action' },
  { id: 'faq', label: 'FAQ Section' },
  { id: 'seo', label: 'SEO Settings' },
  { id: 'preview', label: 'Live Preview' },
  { id: 'publish', label: 'Publish / Unpublish' },
  { id: 'settings', label: 'Settings' },
];

export const AdminLandingPageManager: React.FC<AdminLandingPageManagerProps> = ({ activeSubmenu }) => {
  const {
    landingPageConfig,
    saveLandingPageDraft,
    publishLandingPage,
    unpublishLandingPage,
    products,
    categories,
    navigate,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<LandingSubmenu>('overview');
  const [draft, setDraft] = useState<LandingPageData>(() => landingPageConfig.draft);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [copiedSlug, setCopiedSlug] = useState(false);

  useEffect(() => {
    if (activeSubmenu && LANDING_TABS.some((t) => t.id === activeSubmenu)) {
      setTab(activeSubmenu as LandingSubmenu);
    }
  }, [activeSubmenu]);

  useEffect(() => {
    setDraft(landingPageConfig.draft);
  }, [landingPageConfig]);

  const publicSlug = useMemo(() => {
    const raw = (draft.settings?.customSlug || '/landing').trim();
    return raw.startsWith('/') ? raw : `/${raw}`;
  }, [draft.settings?.customSlug]);

  const isPublished = landingPageConfig.status === 'published' && Boolean(landingPageConfig.published);

  const handleSaveDraft = async () => {
    setSaving(true);
    try {
      await saveLandingPageDraft(draft);
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    setPublishing(true);
    try {
      await publishLandingPage(draft);
    } finally {
      setPublishing(false);
    }
  };

  const handleUnpublish = async () => {
    setPublishing(true);
    try {
      await unpublishLandingPage();
    } finally {
      setPublishing(false);
    }
  };

  const handleCopyUrl = () => {
    const fullUrl = `${window.location.origin}${publicSlug}`;
    navigator.clipboard.writeText(fullUrl);
    setCopiedSlug(true);
    setTimeout(() => setCopiedSlug(false), 1800);
    pushToast(`Copied landing page URL: ${fullUrl}`, 'info');
  };

  // Banners helpers
  const addBanner = () => {
    const item: LandingBannerItem = {
      id: `lban-${Date.now()}`,
      title: 'Limited Botanical Offer',
      subtitle: 'Curated skincare formulas with verified authenticity.',
      imageUrl: products[0]?.imageUrl || '',
      buttonText: 'Explore Collection',
      buttonLink: '/shop',
      enabled: true,
      displayOrder: (draft.banners || []).length + 1,
    };
    setDraft((prev) => ({ ...prev, banners: [...(prev.banners || []), item] }));
  };

  const updateBanner = (idx: number, patch: Partial<LandingBannerItem>) => {
    const list = [...(draft.banners || [])];
    list[idx] = { ...list[idx], ...patch };
    setDraft((prev) => ({ ...prev, banners: list }));
  };

  const removeBanner = (id: string) => {
    setDraft((prev) => ({ ...prev, banners: (prev.banners || []).filter((b) => b.id !== id) }));
  };

  // Sections helpers
  const addSection = () => {
    const item: LandingContentSection = {
      id: `lsec-${Date.now()}`,
      type: 'content',
      title: 'Why Choose ORLIVA Formulations',
      subtitle: 'Serial Verified Authenticity',
      description: 'Every formulation is cold-pressed, dermatologically tested, and traceable.',
      imageUrl: products[1]?.imageUrl || '',
      buttonText: 'Verify Authenticity',
      buttonLink: '/verify-product',
      enabled: true,
      displayOrder: (draft.sections || []).length + 1,
    };
    setDraft((prev) => ({ ...prev, sections: [...(prev.sections || []), item] }));
  };

  const updateSection = (idx: number, patch: Partial<LandingContentSection>) => {
    const list = [...(draft.sections || [])];
    list[idx] = { ...list[idx], ...patch };
    setDraft((prev) => ({ ...prev, sections: list }));
  };

  const moveSection = (idx: number, dir: 'up' | 'down') => {
    const list = [...(draft.sections || [])];
    const target = dir === 'up' ? idx - 1 : idx + 1;
    if (target < 0 || target >= list.length) return;
    [list[idx], list[target]] = [list[target], list[idx]];
    list.forEach((s, i) => {
      s.displayOrder = i + 1;
    });
    setDraft((prev) => ({ ...prev, sections: list }));
  };

  const removeSection = (id: string) => {
    setDraft((prev) => ({ ...prev, sections: (prev.sections || []).filter((s) => s.id !== id) }));
  };

  // FAQ helpers
  const addFaq = () => {
    const item: LandingFaqItem = {
      id: `lfaq-${Date.now()}`,
      question: '',
      answer: '',
      enabled: true,
      displayOrder: (draft.faqSection?.items || []).length + 1,
    };
    setDraft((prev) => ({
      ...prev,
      faqSection: { ...prev.faqSection, items: [...(prev.faqSection?.items || []), item] },
    }));
  };

  const updateFaq = (idx: number, patch: Partial<LandingFaqItem>) => {
    const list = [...(draft.faqSection?.items || [])];
    list[idx] = { ...list[idx], ...patch };
    setDraft((prev) => ({ ...prev, faqSection: { ...prev.faqSection, items: list } }));
  };

  const removeFaq = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      faqSection: {
        ...prev.faqSection,
        items: (prev.faqSection?.items || []).filter((f) => f.id !== id),
      },
    }));
  };

  const toggleFeaturedProduct = (productId: string) => {
    const current = draft.featuredSection?.productIds || [];
    const next = current.includes(productId)
      ? current.filter((id) => id !== productId)
      : [...current, productId];
    setDraft((prev) => ({
      ...prev,
      featuredSection: { ...prev.featuredSection, productIds: next },
    }));
  };

  const toggleCategoryDisplay = (categoryId: string) => {
    const current = draft.categorySection?.categoryIds || [];
    const next = current.includes(categoryId)
      ? current.filter((id) => id !== categoryId)
      : [...current, categoryId];
    setDraft((prev) => ({
      ...prev,
      categorySection: { ...prev.categorySection, categoryIds: next },
    }));
  };

  const selectedFeaturedProducts = useMemo(() => {
    const ids = draft.featuredSection?.productIds || [];
    const matched = products.filter((p) => ids.includes(p.id));
    return matched.length > 0 ? matched : products.filter((p) => p.featured).slice(0, 4);
  }, [draft.featuredSection?.productIds, products]);

  const selectedLandingCategories = useMemo(() => {
    const ids = draft.categorySection?.categoryIds || [];
    const matched = categories.filter((c) => ids.includes(c.id) || ids.includes(c.name));
    return matched.length > 0 ? matched : categories.filter((c) => c.active).slice(0, 4);
  }, [draft.categorySection?.categoryIds, categories]);

  return (
    <div className="space-y-6 pb-16">
      {/* Top Builder Bar */}
      <div className="bg-white rounded-2xl border border-[#123B25]/15 p-5 sm:p-6 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-[#8C6D1F]">
              <Layers className="w-4 h-4" />
              <span>Standalone Landing Page Builder</span>
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide ${
                isPublished
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-100 text-amber-800 border border-amber-200'
              }`}
            >
              {isPublished ? 'Published Live' : 'Draft Mode'}
            </span>
          </div>
          <h1 className="font-serif text-2xl font-semibold text-[#123B25] mt-1">
            Campaign Landing Page Studio ({publicSlug})
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            Strictly independent from your main storefront. Draft edits remain safe until you publish live.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyUrl}
            className="px-3.5 py-2 bg-[#FAF7F0] border border-[#123B25]/20 text-[#123B25] text-xs font-semibold rounded-xl hover:bg-[#F0EBDD] inline-flex items-center gap-1.5"
          >
            {copiedSlug ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5 text-[#8C6D1F]" />}
            <span>{copiedSlug ? 'Copied URL' : `Copy ${publicSlug}`}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate(publicSlug)}
            className="px-3.5 py-2 bg-white border border-neutral-300 text-neutral-800 text-xs font-semibold rounded-xl hover:bg-neutral-50 inline-flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#123B25]" />
            <span>View {publicSlug}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleSaveDraft}
            className="px-4 py-2 bg-[#FAF7F0] border border-[#123B25]/25 text-[#123B25] text-xs font-semibold rounded-xl hover:bg-[#F0EBDD] inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5 text-[#8C6D1F]" />
            <span>{saving ? 'Saving...' : 'Save Draft'}</span>
          </button>

          <button
            type="button"
            disabled={publishing}
            onClick={handlePublish}
            className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-xl hover:bg-[#0B2618] inline-flex items-center gap-1.5 disabled:opacity-50 shadow-sm"
          >
            <Rocket className="w-3.5 h-3.5 text-[#DFC784]" />
            <span>{publishing ? 'Publishing...' : 'Publish Live'}</span>
          </button>
        </div>
      </div>

      {/* Submenu Pill Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {LANDING_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
              tab === t.id
                ? 'bg-[#123B25] text-[#FAF7F0]'
                : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. Overview */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-neutral-200 p-6 space-y-5">
            <h2 className="font-serif text-xl font-semibold text-[#123B25]">Landing Page Status &amp; Structure</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-[#FAF7F0] border border-neutral-200">
                <p className="text-neutral-500">Status</p>
                <p className="font-semibold text-[#123B25] mt-1">{isPublished ? 'Published' : 'Draft Only'}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF7F0] border border-neutral-200">
                <p className="text-neutral-500">Banners</p>
                <p className="font-mono font-bold text-[#123B25] mt-1">{(draft.banners || []).length}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF7F0] border border-neutral-200">
                <p className="text-neutral-500">Sections</p>
                <p className="font-mono font-bold text-[#123B25] mt-1">{(draft.sections || []).length}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF7F0] border border-neutral-200">
                <p className="text-neutral-500">FAQs</p>
                <p className="font-mono font-bold text-[#123B25] mt-1">{(draft.faqSection?.items || []).length}</p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 text-xs space-y-1.5">
              <p><strong>Public URL Route:</strong> <span className="font-mono text-[#123B25]">{publicSlug}</span></p>
              <p><strong>Last Draft Update:</strong> {new Date(landingPageConfig.updatedAt).toLocaleString()}</p>
              <p><strong>Last Published:</strong> {landingPageConfig.publishedAt ? new Date(landingPageConfig.publishedAt).toLocaleString() : 'Not published yet'}</p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button type="button" onClick={() => setTab('hero')} className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg">
                Edit Hero Section
              </button>
              <button type="button" onClick={() => setTab('featured')} className="px-4 py-2 border border-neutral-300 text-xs font-semibold rounded-lg hover:bg-neutral-50">
                Select Featured Products
              </button>
              <button type="button" onClick={() => setTab('preview')} className="px-4 py-2 border border-neutral-300 text-xs font-semibold rounded-lg hover:bg-neutral-50">
                Preview Layout
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-4">
            <h3 className="font-serif text-lg font-semibold text-[#123B25]">Quick Publication Actions</h3>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Your landing page renders live at <strong>{publicSlug}</strong> when published, ideal for Facebook/Instagram ads and seasonal launches.
            </p>
            <button
              type="button"
              disabled={publishing}
              onClick={handlePublish}
              className="w-full py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-xl hover:bg-[#0B2618]"
            >
              Publish Draft to Live
            </button>
            {isPublished && (
              <button
                type="button"
                disabled={publishing}
                onClick={handleUnpublish}
                className="w-full py-2.5 border border-red-200 text-red-700 text-xs font-semibold rounded-xl hover:bg-red-50"
              >
                Unpublish (Revert to Draft)
              </button>
            )}
          </div>
        </div>
      )}

      {/* 2. Quick All-in-One Editor */}
      {tab === 'editor' && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <h2 className="font-serif text-xl font-semibold text-[#123B25]">Quick Campaign Editor</h2>
            <button
              type="button"
              onClick={handleSaveDraft}
              className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>Save Draft</span>
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Hero Badge</label>
              <input
                type="text"
                value={draft.hero.badgeText}
                onChange={(e) => setDraft((p) => ({ ...p, hero: { ...p.hero, badgeText: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Hero Heading</label>
              <input
                type="text"
                value={draft.hero.heading}
                onChange={(e) => setDraft((p) => ({ ...p, hero: { ...p.hero, heading: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-neutral-700 mb-1">Hero Description</label>
              <textarea
                rows={2}
                value={draft.hero.description}
                onChange={(e) => setDraft((p) => ({ ...p, hero: { ...p.hero, description: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Promo Banner Heading</label>
              <input
                type="text"
                value={draft.promoSection.heading}
                onChange={(e) => setDraft((p) => ({ ...p, promoSection: { ...p.promoSection, heading: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Bottom CTA Heading</label>
              <input
                type="text"
                value={draft.ctaSection.heading}
                onChange={(e) => setDraft((p) => ({ ...p, ctaSection: { ...p.ctaSection, heading: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* 3. Hero Section Management */}
      {tab === 'hero' && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <h2 className="font-serif text-xl font-semibold text-[#123B25]">Landing Page Hero Section</h2>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={draft.hero.enabled}
                onChange={(e) => setDraft((p) => ({ ...p, hero: { ...p.hero, enabled: e.target.checked } }))}
              />
              <span>Hero Enabled</span>
            </label>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Badge Text</label>
              <input
                type="text"
                value={draft.hero.badgeText}
                onChange={(e) => setDraft((p) => ({ ...p, hero: { ...p.hero, badgeText: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Hero Heading</label>
              <input
                type="text"
                value={draft.hero.heading}
                onChange={(e) => setDraft((p) => ({ ...p, hero: { ...p.hero, heading: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-neutral-700 mb-1">Hero Subheading</label>
              <input
                type="text"
                value={draft.hero.subheading}
                onChange={(e) => setDraft((p) => ({ ...p, hero: { ...p.hero, subheading: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-neutral-700 mb-1">Hero Description</label>
              <textarea
                rows={3}
                value={draft.hero.description}
                onChange={(e) => setDraft((p) => ({ ...p, hero: { ...p.hero, description: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Primary CTA Button Text</label>
              <input
                type="text"
                value={draft.hero.primaryButtonText}
                onChange={(e) => setDraft((p) => ({ ...p, hero: { ...p.hero, primaryButtonText: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Primary CTA Link</label>
              <input
                type="text"
                value={draft.hero.primaryButtonLink}
                onChange={(e) => setDraft((p) => ({ ...p, hero: { ...p.hero, primaryButtonLink: e.target.value } }))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Secondary CTA Button Text</label>
              <input
                type="text"
                value={draft.hero.secondaryButtonText}
                onChange={(e) => setDraft((p) => ({ ...p, hero: { ...p.hero, secondaryButtonText: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Secondary CTA Link</label>
              <input
                type="text"
                value={draft.hero.secondaryButtonLink}
                onChange={(e) => setDraft((p) => ({ ...p, hero: { ...p.hero, secondaryButtonLink: e.target.value } }))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <ImageUploader
                label="Landing Hero Visual"
                value={draft.hero.heroImageUrl}
                onChange={(url) => setDraft((p) => ({ ...p, hero: { ...p.hero, heroImageUrl: url } }))}
                productId="landing_hero"
              />
            </div>
          </div>
        </div>
      )}

      {/* 4. Banners */}
      {tab === 'banners' && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div className="flex items-center gap-2 text-[#123B25]">
              <ImageIcon className="w-5 h-5" />
              <h2 className="font-serif text-xl font-semibold">Landing Page Banners ({(draft.banners || []).length})</h2>
            </div>
            <button
              type="button"
              onClick={addBanner}
              className="px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>Add Banner</span>
            </button>
          </div>
          <div className="space-y-4">
            {(draft.banners || []).length === 0 ? (
              <p className="text-xs text-neutral-500 py-6 text-center">No banners added yet. Click Add Banner to create one.</p>
            ) : (
              (draft.banners || []).map((ban, idx) => (
                <div key={ban.id} className="p-4 rounded-xl bg-[#FAF7F0] border border-neutral-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#123B25]">Banner #{idx + 1}</span>
                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1.5 text-xs">
                        <input
                          type="checkbox"
                          checked={ban.enabled}
                          onChange={(e) => updateBanner(idx, { enabled: e.target.checked })}
                        />
                        <span>Enabled</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => removeBanner(ban.id)}
                        className="p-1 text-red-600 hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={ban.title}
                      onChange={(e) => updateBanner(idx, { title: e.target.value })}
                      placeholder="Banner Title"
                      className="px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={ban.subtitle}
                      onChange={(e) => updateBanner(idx, { subtitle: e.target.value })}
                      placeholder="Banner Subtitle"
                      className="px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={ban.buttonText}
                      onChange={(e) => updateBanner(idx, { buttonText: e.target.value })}
                      placeholder="Button Text"
                      className="px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={ban.buttonLink}
                      onChange={(e) => updateBanner(idx, { buttonLink: e.target.value })}
                      placeholder="Button URL"
                      className="px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                    />
                    <div className="md:col-span-2">
                      <ImageUploader
                        label="Banner Image"
                        value={ban.imageUrl}
                        onChange={(url) => updateBanner(idx, { imageUrl: url })}
                        productId="landing_banners"
                      />
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 5. Content Section Management */}
      {tab === 'sections' && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <h2 className="font-serif text-xl font-semibold text-[#123B25]">Modular Content Sections</h2>
            <button
              type="button"
              onClick={addSection}
              className="px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>Add Content Section</span>
            </button>
          </div>
          <div className="space-y-4">
            {(draft.sections || []).map((sec, idx) => (
              <div key={sec.id} className="p-4 rounded-xl bg-[#FAF7F0] border border-neutral-200 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#123B25]">Section #{idx + 1}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSection(idx, 'up')}
                      className="p-1 bg-white rounded border border-neutral-200 disabled:opacity-40"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === (draft.sections || []).length - 1}
                      onClick={() => moveSection(idx, 'down')}
                      className="p-1 bg-white rounded border border-neutral-200 disabled:opacity-40"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={sec.enabled}
                        onChange={(e) => updateSection(idx, { enabled: e.target.checked })}
                      />
                      <span>Visible</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => removeSection(sec.id)}
                      className="p-1 text-red-600 hover:bg-red-50 rounded"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <select
                    value={sec.type}
                    onChange={(e) => updateSection(idx, { type: e.target.value as LandingContentSection['type'] })}
                    className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                  >
                    <option value="content">Editorial Content</option>
                    <option value="trust">Trust &amp; Authenticity</option>
                    <option value="promo">Promo Block</option>
                    <option value="testimonial">Testimonial Highlight</option>
                    <option value="cta">Action Block</option>
                  </select>
                  <input
                    type="text"
                    value={sec.title}
                    onChange={(e) => updateSection(idx, { title: e.target.value })}
                    placeholder="Section Title"
                    className="px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                  <input
                    type="text"
                    value={sec.subtitle}
                    onChange={(e) => updateSection(idx, { subtitle: e.target.value })}
                    placeholder="Subtitle / Eyebrow"
                    className="px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                  <textarea
                    rows={2}
                    value={sec.description}
                    onChange={(e) => updateSection(idx, { description: e.target.value })}
                    placeholder="Section body copy..."
                    className="md:col-span-3 px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6. Featured Product Sections */}
      {tab === 'featured' && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <h2 className="font-serif text-xl font-semibold text-[#123B25]">Curated Featured Products</h2>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={draft.featuredSection.enabled}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    featuredSection: { ...p.featuredSection, enabled: e.target.checked },
                  }))
                }
              />
              <span>Show Featured Products</span>
            </label>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input
              type="text"
              value={draft.featuredSection.title}
              onChange={(e) =>
                setDraft((p) => ({ ...p, featuredSection: { ...p.featuredSection, title: e.target.value } }))
              }
              placeholder="Section Heading"
              className="px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
            <input
              type="text"
              value={draft.featuredSection.subtitle}
              onChange={(e) =>
                setDraft((p) => ({ ...p, featuredSection: { ...p.featuredSection, subtitle: e.target.value } }))
              }
              placeholder="Section Subtitle"
              className="px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
          </div>

          <p className="text-xs font-semibold text-neutral-600">
            Select Products to Highlight ({(draft.featuredSection.productIds || []).length} chosen):
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-96 overflow-y-auto p-1">
            {products.map((prod) => {
              const checked = (draft.featuredSection.productIds || []).includes(prod.id);
              return (
                <button
                  key={prod.id}
                  type="button"
                  onClick={() => toggleFeaturedProduct(prod.id)}
                  className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-colors ${
                    checked
                      ? 'border-[#123B25] bg-[#123B25]/5'
                      : 'border-neutral-200 hover:bg-neutral-50'
                  }`}
                >
                  <img src={prod.imageUrl} alt={prod.name} className="w-11 h-11 rounded-lg object-cover bg-neutral-100 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-neutral-900 truncate">{prod.name}</p>
                    <p className="text-[11px] font-mono text-neutral-500">
                      {formatBDT(getEffectiveProductPrice(prod))}
                    </p>
                  </div>
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-xs ${
                      checked ? 'bg-[#123B25] text-white' : 'bg-neutral-200 text-transparent'
                    }`}
                  >
                    <Check className="w-3 h-3" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 7. Category Display Sections */}
      {tab === 'categories' && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <h2 className="font-serif text-xl font-semibold text-[#123B25]">Category Display Section</h2>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={draft.categorySection.enabled}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    categorySection: { ...p.categorySection, enabled: e.target.checked },
                  }))
                }
              />
              <span>Show Category Strip</span>
            </label>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input
              type="text"
              value={draft.categorySection.title}
              onChange={(e) =>
                setDraft((p) => ({ ...p, categorySection: { ...p.categorySection, title: e.target.value } }))
              }
              placeholder="Category Section Heading"
              className="px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
            <input
              type="text"
              value={draft.categorySection.subtitle}
              onChange={(e) =>
                setDraft((p) => ({ ...p, categorySection: { ...p.categorySection, subtitle: e.target.value } }))
              }
              placeholder="Category Section Subtitle"
              className="px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {categories.map((cat) => {
              const checked = (draft.categorySection.categoryIds || []).includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => toggleCategoryDisplay(cat.id)}
                  className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 ${
                    checked ? 'border-[#123B25] bg-[#123B25]/5' : 'border-neutral-200 hover:bg-neutral-50'
                  }`}
                >
                  <span className="text-xs font-semibold text-neutral-900 truncate">{cat.name}</span>
                  <span
                    className={`w-4 h-4 rounded flex items-center justify-center ${
                      checked ? 'bg-[#123B25] text-white' : 'border border-neutral-300'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 8. Promotional Section */}
      {tab === 'promo' && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div className="flex items-center gap-2 text-[#123B25]">
              <Megaphone className="w-5 h-5" />
              <h2 className="font-serif text-xl font-semibold">Promotional Feature Section</h2>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={draft.promoSection.enabled}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, promoSection: { ...p.promoSection, enabled: e.target.checked } }))
                }
              />
              <span>Promo Section Enabled</span>
            </label>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Badge Label</label>
              <input
                type="text"
                value={draft.promoSection.badge}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, promoSection: { ...p.promoSection, badge: e.target.value } }))
                }
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Heading</label>
              <input
                type="text"
                value={draft.promoSection.heading}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, promoSection: { ...p.promoSection, heading: e.target.value } }))
                }
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-neutral-700 mb-1">Description</label>
              <textarea
                rows={3}
                value={draft.promoSection.description}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, promoSection: { ...p.promoSection, description: e.target.value } }))
                }
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">CTA Button Text</label>
              <input
                type="text"
                value={draft.promoSection.ctaText}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, promoSection: { ...p.promoSection, ctaText: e.target.value } }))
                }
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">CTA Link</label>
              <input
                type="text"
                value={draft.promoSection.ctaLink}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, promoSection: { ...p.promoSection, ctaLink: e.target.value } }))
                }
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <ImageUploader
                label="Promo Visual"
                value={draft.promoSection.imageUrl}
                onChange={(url) =>
                  setDraft((p) => ({ ...p, promoSection: { ...p.promoSection, imageUrl: url } }))
                }
                productId="landing_promo"
              />
            </div>
          </div>
        </div>
      )}

      {/* 9. Call-To-Action Management */}
      {tab === 'cta' && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5 max-w-3xl">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div className="flex items-center gap-2 text-[#123B25]">
              <MousePointerClick className="w-5 h-5" />
              <h2 className="font-serif text-xl font-semibold">Bottom Conversion Call-To-Action</h2>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={draft.ctaSection.enabled}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, ctaSection: { ...p.ctaSection, enabled: e.target.checked } }))
                }
              />
              <span>Enabled</span>
            </label>
          </div>
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">CTA Heading</label>
              <input
                type="text"
                value={draft.ctaSection.heading}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, ctaSection: { ...p.ctaSection, heading: e.target.value } }))
                }
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">CTA Description</label>
              <textarea
                rows={3}
                value={draft.ctaSection.description}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, ctaSection: { ...p.ctaSection, description: e.target.value } }))
                }
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Button Label</label>
                <input
                  type="text"
                  value={draft.ctaSection.buttonText}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, ctaSection: { ...p.ctaSection, buttonText: e.target.value } }))
                  }
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Button Link</label>
                <input
                  type="text"
                  value={draft.ctaSection.buttonLink}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, ctaSection: { ...p.ctaSection, buttonLink: e.target.value } }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 10. FAQ Section */}
      {tab === 'faq' && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 pb-3">
            <div className="flex items-center gap-2 text-[#123B25]">
              <HelpCircle className="w-5 h-5" />
              <h2 className="font-serif text-xl font-semibold">Landing Page FAQ Accordion</h2>
            </div>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.faqSection.enabled}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, faqSection: { ...p.faqSection, enabled: e.target.checked } }))
                  }
                />
                <span>FAQ Enabled</span>
              </label>
              <button
                type="button"
                onClick={addFaq}
                className="px-3 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5 text-[#DFC784]" />
                <span>Add Question</span>
              </button>
            </div>
          </div>

          <input
            type="text"
            value={draft.faqSection.title}
            onChange={(e) =>
              setDraft((p) => ({ ...p, faqSection: { ...p.faqSection, title: e.target.value } }))
            }
            placeholder="FAQ Section Heading"
            className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
          />

          <div className="space-y-3">
            {(draft.faqSection.items || []).map((f, idx) => (
              <div key={f.id} className="p-4 rounded-xl bg-[#FAF7F0] border border-neutral-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#123B25]">Question #{idx + 1}</span>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={f.enabled}
                        onChange={(e) => updateFaq(idx, { enabled: e.target.checked })}
                      />
                      <span>Visible</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => removeFaq(f.id)}
                      className="p-1 text-red-600 hover:bg-red-50 rounded"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={f.question}
                  onChange={(e) => updateFaq(idx, { question: e.target.value })}
                  placeholder="Question"
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                />
                <textarea
                  rows={2}
                  value={f.answer}
                  onChange={(e) => updateFaq(idx, { answer: e.target.value })}
                  placeholder="Answer"
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 11. SEO Settings */}
      {tab === 'seo' && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5 max-w-3xl">
          <div className="flex items-center gap-2 text-[#123B25] border-b border-neutral-100 pb-3">
            <Search className="w-5 h-5" />
            <h2 className="font-serif text-xl font-semibold">Landing Page SEO Metadata</h2>
          </div>
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">SEO Title</label>
              <input
                type="text"
                value={draft.seo.title}
                onChange={(e) => setDraft((p) => ({ ...p, seo: { ...p.seo, title: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">SEO Description</label>
              <textarea
                rows={3}
                value={draft.seo.description}
                onChange={(e) => setDraft((p) => ({ ...p, seo: { ...p.seo, description: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Keywords (Comma separated)</label>
              <input
                type="text"
                value={draft.seo.keywords || ''}
                onChange={(e) => setDraft((p) => ({ ...p, seo: { ...p.seo, keywords: e.target.value } }))}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* 12. Interactive Live Preview */}
      {tab === 'preview' && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 pb-3">
            <div className="flex items-center gap-2 text-[#123B25]">
              <Eye className="w-5 h-5" />
              <h2 className="font-serif text-xl font-semibold">Interactive Draft Preview</h2>
            </div>
            <div className="flex bg-neutral-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setPreviewDevice('desktop')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1 ${
                  previewDevice === 'desktop' ? 'bg-[#123B25] text-white' : 'text-neutral-600'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Desktop</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice('mobile')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1 ${
                  previewDevice === 'mobile' ? 'bg-[#123B25] text-white' : 'text-neutral-600'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Mobile</span>
              </button>
            </div>
          </div>

          <div
            className={`mx-auto bg-[#FBF9FE] border border-[#E7E1F6] rounded-2xl overflow-hidden shadow-inner transition-all ${
              previewDevice === 'mobile' ? 'max-w-[380px]' : 'w-full'
            }`}
          >
            {draft.settings.showUrgencyBanner && draft.settings.urgencyText && (
              <div className="bg-[#232745] text-[#F3EFFB] text-[11px] py-2 px-4 text-center font-medium">
                {draft.settings.urgencyText}
              </div>
            )}
            {draft.hero.enabled && (
              <div className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                <div className="md:col-span-6 space-y-3">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F3EFFB] text-[10px] font-semibold text-[#5A60B8]">
                    <Sparkles className="w-3 h-3" />
                    {draft.hero.badgeText}
                  </span>
                  <h3 className="font-serif text-2xl sm:text-3xl font-semibold text-[#1B1E32]">
                    {draft.hero.heading}
                  </h3>
                  <p className="text-xs text-[#4B506B]">{draft.hero.description}</p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <span className="px-4 py-2 bg-[#232745] text-white text-xs font-semibold rounded-full">
                      {draft.hero.primaryButtonText}
                    </span>
                    <span className="px-4 py-2 bg-white border border-[#E2DBF4] text-[#232745] text-xs font-semibold rounded-full">
                      {draft.hero.secondaryButtonText}
                    </span>
                  </div>
                </div>
                <div className="md:col-span-6">
                  {draft.hero.heroImageUrl && (
                    <img
                      src={draft.hero.heroImageUrl}
                      alt={draft.hero.heading}
                      className="w-full h-56 object-cover rounded-2xl border border-[#E7E1F6]"
                    />
                  )}
                </div>
              </div>
            )}

            {draft.featuredSection.enabled && selectedFeaturedProducts.length > 0 && (
              <div className="px-6 py-6 bg-white border-t border-[#EFEBF8]">
                <h4 className="font-serif text-xl font-semibold text-[#1B1E32] mb-3">
                  {draft.featuredSection.title}
                </h4>
                <div className={`grid gap-3 ${previewDevice === 'mobile' ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'}`}>
                  {selectedFeaturedProducts.slice(0, 4).map((p) => (
                    <div key={p.id} className="p-2.5 rounded-xl border border-[#ECE7F7] bg-[#FBF9FE] space-y-1.5">
                      <img src={p.imageUrl} alt={p.name} className="w-full aspect-square object-cover rounded-lg bg-white" />
                      <p className="text-xs font-semibold text-[#1B1E32] truncate">{p.name}</p>
                      <p className="text-xs font-mono text-[#5A60B8]">{formatBDT(getEffectiveProductPrice(p))}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {draft.categorySection.enabled && selectedLandingCategories.length > 0 && (
              <div className="px-6 py-5 border-t border-[#EFEBF8]">
                <h4 className="font-serif text-lg font-semibold text-[#1B1E32] mb-2">
                  {draft.categorySection.title}
                </h4>
                <div className="flex flex-wrap gap-2">
                  {selectedLandingCategories.map((c) => (
                    <span key={c.id} className="px-3 py-1 rounded-full bg-white border border-[#E5DFF5] text-xs font-medium text-[#1B1E32]">
                      {c.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {draft.ctaSection.enabled && (
              <div className="p-6 bg-[#232745] text-white text-center space-y-2">
                <h4 className="font-serif text-xl font-semibold">{draft.ctaSection.heading}</h4>
                <p className="text-xs text-[#D9D6F7] max-w-md mx-auto">{draft.ctaSection.description}</p>
                <span className="inline-block mt-2 px-5 py-2 bg-white text-[#232745] text-xs font-semibold rounded-full">
                  {draft.ctaSection.buttonText}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 13. Publish / Unpublish */}
      {tab === 'publish' && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5 max-w-3xl">
          <div className="flex items-center gap-2 text-[#123B25] border-b border-neutral-100 pb-3">
            <FileCheck2 className="w-5 h-5" />
            <h2 className="font-serif text-xl font-semibold">Publish &amp; Visibility Control</h2>
          </div>

          <div className="p-4 rounded-xl bg-[#FAF7F0] border border-neutral-200 space-y-2 text-xs">
            <p>
              <strong>Live Visibility:</strong>{' '}
              {isPublished ? `Currently LIVE at ${publicSlug}` : 'Currently UNPUBLISHED (Draft Only)'}
            </p>
            <p className="text-neutral-600">
              Publishing snapshots your current draft to the public Firestore landing configuration so storefront visitors see your updated campaign immediately.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveDraft}
              className="px-5 py-2.5 border border-[#123B25]/25 text-[#123B25] text-xs font-semibold rounded-xl hover:bg-[#FAF7F0]"
            >
              Save Draft Only
            </button>
            <button
              type="button"
              disabled={publishing}
              onClick={handlePublish}
              className="px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-xl hover:bg-[#0B2618] inline-flex items-center gap-2"
            >
              <Globe className="w-4 h-4 text-[#DFC784]" />
              <span>Publish Live Now</span>
            </button>
            {isPublished && (
              <button
                type="button"
                disabled={publishing}
                onClick={handleUnpublish}
                className="px-5 py-2.5 bg-red-50 text-red-700 border border-red-200 text-xs font-semibold rounded-xl hover:bg-red-100"
              >
                Unpublish Landing Page
              </button>
            )}
          </div>
        </div>
      )}

      {/* 14. Landing Page Settings */}
      {tab === 'settings' && (
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5 max-w-2xl">
          <div className="flex items-center gap-2 text-[#123B25] border-b border-neutral-100 pb-3">
            <Settings2 className="w-5 h-5" />
            <h2 className="font-serif text-xl font-semibold">Landing Page Settings</h2>
          </div>
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Public Route Slug</label>
              <input
                type="text"
                value={draft.settings.customSlug}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, settings: { ...p.settings, customSlug: e.target.value } }))
                }
                placeholder="/landing"
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-neutral-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.settings.showUrgencyBanner}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    settings: { ...p.settings, showUrgencyBanner: e.target.checked },
                  }))
                }
              />
              <span>Show Top Urgency Announcement Strip</span>
            </label>

            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Urgency Banner Text</label>
              <input
                type="text"
                value={draft.settings.urgencyText}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, settings: { ...p.settings, urgencyText: e.target.value } }))
                }
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-neutral-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.settings.enableFloatingCta}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    settings: { ...p.settings, enableFloatingCta: e.target.checked },
                  }))
                }
              />
              <span>Enable Floating Sticky Bottom CTA Button</span>
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
