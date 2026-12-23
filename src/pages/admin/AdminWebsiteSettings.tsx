import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileText,
  Film,
  HelpCircle,
  Image as ImageIcon,
  Layout,
  Loader2,
  MapPin,
  MessageCircle,
  Monitor,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Smartphone,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { auth, storage } from '../../lib/firebase';
import { useStore } from '../../context/StoreContext';
import { readCsrfCookie } from '../../lib/independentApi';
import type {
  FooterCollectionLink,
  FooterServiceClientLink,
  FooterSocialLink,
  HeroSlide,
  StoreSettings,
  WebsiteFaqItem,
} from '../../types/orliva';
import { OrlivaLogo } from '../../components/OrlivaLogo';
import { ImageUploader } from '../../components/ImageUploader';
import { HomepageHeroMedia } from '../../components/HomepageHeroMedia';
import { HomepagePromotionalCampaignsCard } from '../../components/admin/HomepagePromotionalCampaignsCard';
import { AdminContactSettings } from './AdminContactSettings';

type WebsiteSubmenu =
  | 'homepage'
  | 'branding'
  | 'slider'
  | 'about'
  | 'contact'
  | 'privacy'
  | 'terms'
  | 'refund_policy'
  | 'faq'
  | 'footer'
  | 'social'
  | 'floating_contact'
  | 'seo';

interface AdminWebsiteSettingsProps {
  activeSubmenu?: string;
}

const WEBSITE_TABS: Array<{ id: WebsiteSubmenu; label: string }> = [
  { id: 'homepage', label: 'Homepage Management' },
  { id: 'branding', label: 'Logo & Favicon' },
  { id: 'slider', label: 'Slider / Banner' },
  { id: 'about', label: 'About Us' },
  { id: 'contact', label: 'Contact Us' },
  { id: 'privacy', label: 'Privacy Policy' },
  { id: 'terms', label: 'Terms & Conditions' },
  { id: 'refund_policy', label: 'Return & Refund Policy' },
  { id: 'faq', label: 'FAQ Management' },
  { id: 'footer', label: 'Footer Management' },
  { id: 'social', label: 'Social Media Links' },
  { id: 'floating_contact', label: 'Floating Contact' },
  { id: 'seo', label: 'SEO Settings' },
];

const DEFAULT_ABOUT_US = `ORLIVA is Bangladesh's dedicated beauty & botanical skincare destination, committed to bringing 100% authentic, batch-traceable formulations straight from verified international and clinical maisons to your doorstep.

Every bottle dispatched from ORLIVA carries an individual serial & QR authentication seal so customers can verify genuineness before first use.`;

const DEFAULT_PRIVACY = `At ORLIVA, we respect your privacy and protect every personal detail you share with us.

1. Information Collection: We collect only the contact, delivery address, and order details necessary to fulfill orders and provide verification & support.
2. Payment Confidentiality: We never ask for or store your bKash/Nagad PIN or OTP. All payment submissions are securely verified by authorized staff.
3. Data Protection: Your information is never sold or shared with unauthorized third parties.`;

const DEFAULT_TERMS = `Welcome to ORLIVA. By browsing or placing an order through our storefront, you agree to the following terms:

1. Product Authenticity: All products listed are verified authentic and covered by our serial batch registry.
2. Pricing & Promotions: All prices are listed in Bangladeshi Taka (BDT). Coupons and flash offers apply according to active campaign rules.
3. Delivery & COD Policy: Nationwide courier delivery operates across all 64 districts of Bangladesh.`;

const DEFAULT_REFUND = `ORLIVA Return & Refund Guarantee:

1. Eligibility: Unopened, sealed products in original packaging may be requested for return or exchange within 7 days of delivery.
2. Damaged or Wrong Item: If you receive an incorrect or transit-damaged product, contact us within 48 hours with unboxing evidence for a priority replacement or full refund.
3. Refund Timeline: Approved refunds via bKash, Nagad, or bank transfer are settled within 3–5 business days.`;

const DEFAULT_FAQS: WebsiteFaqItem[] = [
  {
    id: 'faq-1',
    question: 'Are all ORLIVA skincare & beauty products 100% authentic?',
    answer:
      'Yes. Every product sold by ORLIVA carries an individual serial & QR verification seal that you can authenticate at /verify-product before opening.',
    enabled: true,
    displayOrder: 1,
  },
  {
    id: 'faq-2',
    question: 'How long does delivery take across Bangladesh?',
    answer:
      'Inside Dhaka Metro delivery typically arrives within 24–48 hours. Nationwide deliveries across all 64 districts take 2–4 business days.',
    enabled: true,
    displayOrder: 2,
  },
  {
    id: 'faq-3',
    question: 'Which payment methods do you support?',
    answer:
      'You can pay via bKash, Nagad, or Cash on Delivery (COD). For COD orders where advance delivery charge applies, simply submit the delivery charge TrxID at checkout.',
    enabled: true,
    displayOrder: 3,
  },
];

function buildNormalizedFormData(storeSettings: StoreSettings): StoreSettings {
  return {
    ...storeSettings,
    brandName: storeSettings.brandName ?? 'ORLIVA',
    brandDescription: storeSettings.brandDescription ?? '',
    footerTagline: storeSettings.footerTagline ?? '',
    logoUrl: storeSettings.logoUrl ?? '',
    faviconUrl: storeSettings.faviconUrl ?? '',
    aboutUsContent: storeSettings.aboutUsContent ?? DEFAULT_ABOUT_US,
    privacyPolicyContent: storeSettings.privacyPolicyContent ?? DEFAULT_PRIVACY,
    termsContent: storeSettings.termsContent ?? DEFAULT_TERMS,
    refundPolicyContent: storeSettings.refundPolicyContent ?? DEFAULT_REFUND,
    websiteFaqs: Array.isArray(storeSettings.websiteFaqs)
      ? storeSettings.websiteFaqs
      : DEFAULT_FAQS,
    seoTitle: storeSettings.seoTitle ?? 'ORLIVA | Authentic Beauty & Botanical Skincare Bangladesh',
    seoDescription:
      storeSettings.seoDescription ??
      'Shop 100% authentic Korean, European & botanical skincare in Bangladesh with QR batch verification and nationwide Cash on Delivery.',
    phone: storeSettings.phone || '',
    whatsapp: storeSettings.whatsapp || '',
    supportEmail: storeSettings.supportEmail || '',
    businessGmail: storeSettings.businessGmail || '',
    customerSupportEmail: storeSettings.customerSupportEmail || '',
    addressLine1: storeSettings.addressLine1 || '',
    addressLine2: storeSettings.addressLine2 || '',
    area: storeSettings.area || '',
    city: storeSettings.city || '',
    postalCode: storeSettings.postalCode || '',
    country: storeSettings.country || '',
    googleMapsUrl: storeSettings.googleMapsUrl || '',
    newsletterHeading: storeSettings.newsletterHeading || '',
    newsletterSubtitle: storeSettings.newsletterSubtitle || '',
    newsletterPlaceholder: storeSettings.newsletterPlaceholder || '',
    newsletterButtonText: storeSettings.newsletterButtonText || '',
    copyrightText: storeSettings.copyrightText || '',
    copyrightYear: storeSettings.copyrightYear || '',
    copyrightBrand: storeSettings.copyrightBrand || '',
    currencyDisplay: storeSettings.currencyDisplay || '',
    paymentMethodsText: storeSettings.paymentMethodsText || '',
    socialLinks: storeSettings.socialLinks || [],
    collections: storeSettings.collections || [],
    clientServices: storeSettings.clientServices || [],
    heroMediaType: storeSettings.heroMediaType || 'slideshow',
    heroSlides: storeSettings.heroSlides || [],
    heroSlideshowSettings: storeSettings.heroSlideshowSettings || {
      autoplay: true,
      duration: 5,
      transitionEffect: 'fade',
      showArrows: true,
      showDots: true,
      pauseOnHover: true,
      loop: true,
    },
    heroVideo: storeSettings.heroVideo || {
      videoUrl: '',
      posterUrl: '',
      title: '',
      description: '',
      autoplay: true,
      muted: true,
      loop: true,
      controls: true,
      enabled: false,
    },
    heroOffer: storeSettings.heroOffer || {
      enabled: true,
      label: 'Seasonal Edit',
      heading: 'Winter Hydration Edit',
      description: 'Up to 20% Off Selected Serums & Creams.',
      ctaText: 'Shop Now',
      ctaUrl: '/shop',
    },
  };
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidNavigationOrHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) return true;
  return isValidHttpUrl(trimmed);
}

function validateWebsiteSettingsForm(data: StoreSettings): string | null {
  const mediaUrlsToCheck: Array<{ label: string; value?: string }> = [
    { label: 'Storefront Logo', value: data.logoUrl },
    { label: 'Browser Tab Favicon', value: data.faviconUrl },
    { label: 'Hero Video URL', value: data.heroVideo?.videoUrl },
    { label: 'Hero Video Poster', value: data.heroVideo?.posterUrl },
    ...(data.heroSlides || []).map((slide, idx) => ({
      label: `Slide #${idx + 1} image`,
      value: slide.imageUrl,
    })),
  ];

  for (const item of mediaUrlsToCheck) {
    if (typeof item.value === 'string' && item.value.trim().toLowerCase().startsWith('blob:')) {
      return `${item.label} uses a temporary browser blob URL. Please upload the image again so it saves permanently.`;
    }
  }

  if (data.heroOffer?.ctaUrl && !isValidNavigationOrHttpUrl(data.heroOffer.ctaUrl)) {
    return 'Hero Offer CTA URL must start with "/" or "https://".';
  }

  for (let i = 0; i < (data.heroSlides || []).length; i += 1) {
    const slide = data.heroSlides![i];
    if (slide.ctaUrl && !isValidNavigationOrHttpUrl(slide.ctaUrl)) {
      return `Slide #${i + 1} CTA URL must start with "/" or "https://".`;
    }
  }

  if (data.heroMediaType === 'video' && data.heroVideo?.videoUrl?.trim()) {
    if (!isValidHttpUrl(data.heroVideo.videoUrl)) {
      return 'Promotional Video URL must be a valid http(s):// URL.';
    }
  }

  if (data.googleMapsUrl?.trim() && !isValidHttpUrl(data.googleMapsUrl)) {
    return 'Google Maps URL must be a valid http(s):// link.';
  }

  for (const social of data.socialLinks || []) {
    if (social.enabled && social.url?.trim() && !isValidHttpUrl(social.url)) {
      return `${social.platform.toUpperCase()} social URL must start with https:// or http://.`;
    }
  }

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (data.supportEmail?.trim() && !emailPattern.test(data.supportEmail.trim())) {
    return 'Support Email address format is invalid.';
  }
  if (data.businessGmail?.trim() && !emailPattern.test(data.businessGmail.trim())) {
    return 'Business Gmail address format is invalid.';
  }

  return null;
}

export const AdminWebsiteSettings: React.FC<AdminWebsiteSettingsProps> = ({ activeSubmenu }) => {
  const { storeSettings, updateStoreSettings, activeAdminRole, pushToast, navigate, runtimeMode } = useStore();
  const isSuperAdmin = activeAdminRole === 'super_admin';

  const [formData, setFormData] = useState<StoreSettings>(() => buildNormalizedFormData(storeSettings));
  const [activeTab, setActiveTab] = useState<WebsiteSubmenu>('homepage');
  const [saving, setSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [mediaUploadingCount, setMediaUploadingCount] = useState(0);
  const [showLivePreviewModal, setShowLivePreviewModal] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [previewTab, setPreviewTab] = useState<'hero' | 'footer'>('hero');
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoError, setVideoError] = useState('');

  // Guard against background storeSettings sync wiping out active user edits & uploaded media
  const isDirtyRef = useRef(false);
  const savingLockRef = useRef(false);

  const lastSavedDisplay = useMemo(() => {
    if (!storeSettings.updatedAt) return null;
    const d = new Date(storeSettings.updatedAt);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }, [storeSettings.updatedAt]);

  useEffect(() => {
    if (activeSubmenu && WEBSITE_TABS.some((t) => t.id === activeSubmenu)) {
      setActiveTab(activeSubmenu as WebsiteSubmenu);
    }
  }, [activeSubmenu]);

  useEffect(() => {
    if (!isDirtyRef.current) {
      setFormData(buildNormalizedFormData(storeSettings));
      setHasUnsavedChanges(false);
    }
  }, [storeSettings]);

  const updateFormData = (updater: (prev: StoreSettings) => StoreSettings) => {
    isDirtyRef.current = true;
    setHasUnsavedChanges(true);
    setSaveError('');
    setFormData(updater);
  };

  const handleTextChange = (field: keyof StoreSettings, val: unknown) => {
    updateFormData((prev) => ({ ...prev, [field]: val }));
  };

  const handleQuickMediaSave = async (
    field: 'logoUrl' | 'faviconUrl',
    url: string,
    successMessage: string
  ) => {
    const trimmed = (url || '').trim();
    if (trimmed.toLowerCase().startsWith('blob:')) {
      const msg = 'Temporary browser blob URLs cannot be saved. Please re-upload the image file.';
      setSaveError(msg);
      pushToast(msg, 'error');
      return;
    }

    const wasDirtyBefore = isDirtyRef.current;
    updateFormData((prev) => ({ ...prev, [field]: trimmed }));

    if (!isSuperAdmin) return;

    setSaving(true);
    setSaveError('');
    try {
      const ok = await updateStoreSettings({ [field]: trimmed }, successMessage, {
        onError: (msg) => setSaveError(msg),
      });
      if (ok && !wasDirtyBefore) {
        isDirtyRef.current = false;
        setHasUnsavedChanges(false);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isSuperAdmin) {
      pushToast('Only Super Admin can update website settings.', 'error');
      return;
    }
    if (savingLockRef.current || saving) {
      return;
    }
    if (mediaUploadingCount > 0 || videoUploading) {
      const waitMsg = 'Please wait for the active media upload to complete before saving.';
      setSaveError(waitMsg);
      pushToast(waitMsg, 'error');
      return;
    }

    const validationError = validateWebsiteSettingsForm(formData);
    if (validationError) {
      setSaveError(validationError);
      pushToast(validationError, 'error');
      return;
    }

    savingLockRef.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const ok = await updateStoreSettings(formData, 'Website Settings Saved Successfully', {
        onError: (msg) => setSaveError(msg),
      });
      if (ok) {
        isDirtyRef.current = false;
        setHasUnsavedChanges(false);
        setSaveError('');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save website settings.';
      setSaveError(msg);
      pushToast(msg, 'error');
    } finally {
      savingLockRef.current = false;
      setSaving(false);
    }
  };

  const handleReset = () => {
    isDirtyRef.current = false;
    setHasUnsavedChanges(false);
    setSaveError('');
    setFormData(buildNormalizedFormData(storeSettings));
    pushToast('Unsaved changes discarded.', 'info');
  };

  const handleAddSlide = () => {
    const newSlide: HeroSlide = {
      id: `slide-${Date.now()}`,
      imageUrl: '',
      title: 'New Hero Slide',
      subtitle: 'Add descriptive subtitle here',
      offerLabel: 'Featured',
      ctaText: 'Shop Now',
      ctaUrl: '/shop',
      enabled: true,
      displayOrder: (formData.heroSlides || []).length + 1,
    };
    updateFormData((prev) => ({ ...prev, heroSlides: [...(prev.heroSlides || []), newSlide] }));
  };

  const handleSlideChange = (index: number, patch: Partial<HeroSlide>) => {
    updateFormData((prev) => {
      const updated = [...(prev.heroSlides || [])];
      updated[index] = { ...updated[index], ...patch };
      return { ...prev, heroSlides: updated };
    });
  };

  const handleDeleteSlide = (id: string) => {
    updateFormData((prev) => {
      const remaining = (prev.heroSlides || []).filter((s) => s.id !== id).map((s, idx) => ({
        ...s,
        displayOrder: idx + 1,
      }));
      return { ...prev, heroSlides: remaining };
    });
  };

  const handleMoveSlide = (index: number, direction: 'up' | 'down') => {
    updateFormData((prev) => {
      const slides = [...(prev.heroSlides || [])];
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= slides.length) return prev;
      const temp = slides[index];
      slides[index] = slides[targetIndex];
      slides[targetIndex] = temp;
      return {
        ...prev,
        heroSlides: slides.map((s, idx) => ({ ...s, displayOrder: idx + 1 })),
      };
    });
  };

  const handleSetFirstSlide = (index: number) => {
    if (index === 0) return;
    updateFormData((prev) => {
      const slides = [...(prev.heroSlides || [])];
      const [selected] = slides.splice(index, 1);
      slides.unshift(selected);
      return {
        ...prev,
        heroSlides: slides.map((s, idx) => ({ ...s, displayOrder: idx + 1 })),
      };
    });
    pushToast('Slide set as initial first slide.', 'info');
  };

  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['video/mp4', 'video/webm'].includes(file.type)) {
      setVideoError('Please upload a valid MP4 or WEBM video file.');
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      setVideoError('Video file size exceeds 50MB limit. Please compress the video.');
      return;
    }

    const csrfToken = readCsrfCookie();
    if (runtimeMode === 'mysql') {
      if (!activeAdminRole || !csrfToken) {
        setVideoError('Please sign in with your verified Super Admin account to upload video.');
        return;
      }
      setVideoUploading(true);
      setVideoProgress(5);
      setVideoError('');
      try {
        const uploadedUrl = await new Promise<string>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', '/api/media/upload-binary?folder=videos&prefix=hero');
          xhr.withCredentials = true;
          xhr.setRequestHeader('X-CSRF-Token', csrfToken);
          xhr.setRequestHeader('Content-Type', file.type);
          xhr.upload.onprogress = (evt) => {
            if (evt.lengthComputable && evt.total > 0) {
              const pct = Math.min(95, Math.max(10, Math.round((evt.loaded / evt.total) * 95)));
              setVideoProgress(pct);
            }
          };
          xhr.onload = () => {
            try {
              const parsed = JSON.parse(xhr.responseText || '{}') as { ok?: boolean; url?: string; error?: string };
              if (xhr.status >= 200 && xhr.status < 300 && parsed.ok && parsed.url) {
                setVideoProgress(100);
                resolve(parsed.url);
                return;
              }
              reject(new Error(parsed.error || `Video upload failed (HTTP ${xhr.status}).`));
            } catch {
              reject(new Error(`Video upload failed (HTTP ${xhr.status}).`));
            }
          };
          xhr.onerror = () => reject(new Error('Network error while uploading video file.'));
          xhr.send(file);
        });
        updateFormData((prev) => ({
          ...prev,
          heroVideo: { ...prev.heroVideo!, videoUrl: uploadedUrl, enabled: true },
        }));
        pushToast('Video uploaded to server storage. Click Save Changes to persist.', 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to upload video. Previous video URL preserved.';
        setVideoError(msg);
        pushToast(msg, 'error');
      } finally {
        setVideoUploading(false);
        setVideoProgress(0);
        if (e.target) e.target.value = '';
      }
      return;
    }

    if (!auth.currentUser || !auth.currentUser.emailVerified) {
      setVideoError('Please sign in with your verified Super Admin Firebase account to upload video.');
      return;
    }

    setVideoUploading(true);
    setVideoProgress(5);
    setVideoError('');

    try {
      const timestamp = Date.now();
      const cleanName = file.name.replace(/[^a-zA-Z0-9_.-]/g, '_');
      const storageRef = ref(storage, `media/videos/${timestamp}_${cleanName}`);
      const uploadTask = uploadBytesResumable(storageRef, file, { contentType: file.type });

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let stallTimer: ReturnType<typeof setTimeout> | null = null;
        const maxTimer = setTimeout(() => {
          if (!settled) {
            settled = true;
            try { uploadTask.cancel(); } catch {}
            reject(new Error('Video upload exceeded time limit. Please try a smaller file or direct HTTPS MP4/WEBM URL.'));
          }
        }, 180_000);

        const resetStallTimer = () => {
          if (stallTimer) clearTimeout(stallTimer);
          stallTimer = setTimeout(() => {
            if (!settled) {
              settled = true;
              try { uploadTask.cancel(); } catch {}
              reject(new Error('Video upload stalled. Please check your connection or use a direct HTTPS MP4/WEBM URL.'));
            }
          }, 30_000);
        };

        resetStallTimer();
        uploadTask.on(
          'state_changed',
          (snapshot) => {
            resetStallTimer();
            const prog = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
            setVideoProgress(prog > 0 ? prog : 10);
          },
          (error) => {
            if (stallTimer) clearTimeout(stallTimer);
            clearTimeout(maxTimer);
            if (!settled) {
              settled = true;
              console.warn('Firebase storage video upload failed:', error);
              reject(
                new Error('Video upload to Firebase Storage failed. Please verify storage permissions or use a direct HTTPS MP4/WEBM URL.')
              );
            }
          },
          async () => {
            if (stallTimer) clearTimeout(stallTimer);
            clearTimeout(maxTimer);
            if (settled) return;
            try {
              const url = await getDownloadURL(uploadTask.snapshot.ref);
              settled = true;
              updateFormData((prev) => ({
                ...prev,
                heroVideo: { ...prev.heroVideo!, videoUrl: url, enabled: true },
              }));
              resolve();
            } catch (err) {
              settled = true;
              reject(err);
            }
          }
        );
      });
      pushToast('Video uploaded. Click Save Changes to persist to live storefront.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to upload video. Previous video URL preserved.';
      setVideoError(msg);
      pushToast(msg, 'error');
    } finally {
      setVideoUploading(false);
      setVideoProgress(0);
      if (e.target) e.target.value = '';
    }
  };

  const handleInsertSampleVideo = () => {
    updateFormData((prev) => ({
      ...prev,
      heroVideo: {
        ...prev.heroVideo!,
        videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-skincare-product-dropper-bottle-in-water-43306-large.mp4',
        posterUrl: 'https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?auto=format&fit=crop&q=80&w=1200',
        title: 'Botanical Radiance Ritual',
        description: 'Cold-pressed botanical actives distilled for radiant cellular renewal.',
        autoplay: true,
        muted: true,
        loop: true,
        controls: true,
        enabled: true,
      },
    }));
    pushToast('Sample luxury skincare video loaded. Click Save Changes to publish.', 'info');
  };

  const handleSocialChange = (index: number, patch: Partial<FooterSocialLink>) => {
    updateFormData((prev) => {
      const updated = [...(prev.socialLinks || [])];
      updated[index] = { ...updated[index], ...patch };
      return { ...prev, socialLinks: updated };
    });
  };

  const handleAddCollection = () => {
    const newItem: FooterCollectionLink = {
      id: `col-${Date.now()}`,
      name: 'New Collection',
      path: '/shop',
      enabled: true,
      displayOrder: (formData.collections || []).length + 1,
    };
    updateFormData((prev) => ({ ...prev, collections: [...(prev.collections || []), newItem] }));
  };

  const handleDeleteCollection = (id: string) => {
    updateFormData((prev) => ({ ...prev, collections: (prev.collections || []).filter((c) => c.id !== id) }));
  };

  const handleAddService = () => {
    const newItem: FooterServiceClientLink = {
      id: `srv-${Date.now()}`,
      name: 'New Service Link',
      path: '/about',
      enabled: true,
      displayOrder: (formData.clientServices || []).length + 1,
    };
    updateFormData((prev) => ({ ...prev, clientServices: [...(prev.clientServices || []), newItem] }));
  };

  const handleDeleteService = (id: string) => {
    updateFormData((prev) => ({ ...prev, clientServices: (prev.clientServices || []).filter((s) => s.id !== id) }));
  };

  const handleAddFaq = () => {
    const nextFaq: WebsiteFaqItem = {
      id: `faq-${Date.now()}`,
      question: '',
      answer: '',
      enabled: true,
      displayOrder: (formData.websiteFaqs || []).length + 1,
    };
    updateFormData((prev) => ({ ...prev, websiteFaqs: [...(prev.websiteFaqs || []), nextFaq] }));
  };

  const handleFaqChange = (index: number, patch: Partial<WebsiteFaqItem>) => {
    updateFormData((prev) => {
      const list = [...(prev.websiteFaqs || [])];
      list[index] = { ...list[index], ...patch };
      return { ...prev, websiteFaqs: list };
    });
  };

  const handleMoveFaq = (index: number, dir: 'up' | 'down') => {
    updateFormData((prev) => {
      const list = [...(prev.websiteFaqs || [])];
      const target = dir === 'up' ? index - 1 : index + 1;
      if (target < 0 || target >= list.length) return prev;
      [list[index], list[target]] = [list[target], list[index]];
      return {
        ...prev,
        websiteFaqs: list.map((f, idx) => ({ ...f, displayOrder: idx + 1 })),
      };
    });
  };

  const handleDeleteFaq = (id: string) => {
    updateFormData((prev) => {
      const remaining = (prev.websiteFaqs || [])
        .filter((f) => f.id !== id)
        .map((f, idx) => ({ ...f, displayOrder: idx + 1 }));
      return { ...prev, websiteFaqs: remaining };
    });
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-6 rounded-2xl border border-[#123B25]/15 shadow-sm">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-[#8C6D1F]">
            <Settings className="w-4 h-4" />
            <span>Website Management · Storefront CMS</span>
          </div>
          <h1 className="font-serif text-2xl font-semibold text-[#123B25] mt-1">
            Website CMS, Storefront Content &amp; Footer Control
          </h1>
          <p className="text-xs text-[#252525]/65 mt-0.5">
            Configure homepage content, logo &amp; favicon, hero sliders/video, policy pages, FAQs, footer, floating contact, and SEO.
          </p>
          <div className="flex flex-wrap items-center gap-3 mt-2 text-[11px]">
            {hasUnsavedChanges ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                <span>Unsaved Changes</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>All Changes Saved</span>
              </span>
            )}
            {lastSavedDisplay && (
              <span className="text-[#252525]/55">Last Saved: {lastSavedDisplay}</span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleReset}
            className="px-4 py-2.5 bg-gray-100 text-gray-700 text-xs font-semibold rounded-xl hover:bg-gray-200 transition-colors inline-flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Reset Unsaved</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPreviewTab('hero');
              setShowLivePreviewModal(true);
            }}
            className="px-4 py-2.5 bg-[#FAF7F0] border border-[#123B25]/20 text-[#123B25] text-xs font-semibold rounded-xl hover:bg-[#F0EBDD] transition-colors inline-flex items-center gap-2"
          >
            <Eye className="w-4 h-4 text-[#8C6D1F]" />
            <span>Live Preview</span>
          </button>
          {activeTab !== 'floating_contact' && (
            <button
              type="button"
              disabled={!isSuperAdmin || saving || mediaUploadingCount > 0 || videoUploading}
              onClick={() => handleSave()}
              className="px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-xl hover:bg-[#0B2618] transition-colors inline-flex items-center gap-2 disabled:opacity-50 shadow-sm"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 text-[#DFC784] animate-spin" />
              ) : (
                <Save className="w-4 h-4 text-[#DFC784]" />
              )}
              <span>{saving ? 'Saving Changes...' : 'Save Changes'}</span>
            </button>
          )}
        </div>
      </div>

      {saveError && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-red-900">Could not save website settings</p>
              <p className="mt-0.5 leading-relaxed">{saveError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSaveError('')}
            className="text-red-600 hover:text-red-800 font-semibold shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {!isSuperAdmin && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            <strong>Read-Only Access:</strong> You are signed in as ({activeAdminRole}). Only Super Admins can save website CMS settings.
          </span>
        </div>
      )}

      {/* Navigation Tabs matching all 13 Website Management submenus */}
      <div className="flex flex-wrap gap-1.5">
        {WEBSITE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
              activeTab === tab.id
                ? 'bg-[#123B25] text-[#FAF7F0] shadow-xs'
                : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Floating Contact Button renders its own standalone form cleanly outside main form */}
      {activeTab === 'floating_contact' ? (
        <div className="bg-white p-6 rounded-2xl border border-[#123B25]/15 shadow-sm">
          <AdminContactSettings />
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          {/* 1. Homepage Management */}
          {activeTab === 'homepage' && (
            <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#123B25]/15 space-y-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-[#123B25]/10 pb-3">
                <div className="flex items-center gap-2 text-[#123B25]">
                  <Layout className="w-5 h-5" />
                  <h2 className="font-serif text-lg font-semibold">Homepage Hero Copy &amp; Announcement</h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#123B25] hover:underline"
                >
                  <span>View Storefront</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Top Announcement Bar Text
                  </label>
                  <input
                    type="text"
                    value={formData.announcement || ''}
                    onChange={(e) => handleTextChange('announcement', e.target.value)}
                    disabled={!isSuperAdmin}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                    placeholder="Free delivery across Bangladesh on orders over ৳5,000..."
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Homepage Hero Title</label>
                  <input
                    type="text"
                    value={formData.heroTitle || ''}
                    onChange={(e) => handleTextChange('heroTitle', e.target.value)}
                    disabled={!isSuperAdmin}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Hero Display Mode</label>
                  <select
                    value={formData.heroMediaType || 'slideshow'}
                    onChange={(e) => handleTextChange('heroMediaType', e.target.value)}
                    disabled={!isSuperAdmin}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                  >
                    <option value="slideshow">Image Slideshow</option>
                    <option value="video">Promotional Video</option>
                    <option value="disabled">Static Default</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Homepage Hero Subtitle</label>
                  <textarea
                    rows={3}
                    value={formData.heroSubtitle || ''}
                    onChange={(e) => handleTextChange('heroSubtitle', e.target.value)}
                    disabled={!isSuperAdmin}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                  />
                </div>
              </div>

              {/* Quick Floating Offer Overlay Card */}
              <div className="space-y-4 pt-4 border-t border-neutral-200">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-serif text-base font-semibold text-[#123B25]">Hero Offer Overlay Card</h3>
                    <p className="text-xs text-neutral-500">Highlighted seasonal promotion overlaid on homepage hero.</p>
                  </div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-neutral-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(formData.heroOffer?.enabled)}
                      onChange={(e) =>
                        updateFormData((prev) => ({
                          ...prev,
                          heroOffer: { ...prev.heroOffer!, enabled: e.target.checked },
                        }))
                      }
                      className="rounded text-[#123B25]"
                    />
                    <span>Show Offer Card</span>
                  </label>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-neutral-50 border border-neutral-200">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">Offer Badge</label>
                    <input
                      type="text"
                      value={formData.heroOffer?.label || ''}
                      onChange={(e) =>
                        updateFormData((prev) => ({
                          ...prev,
                          heroOffer: { ...prev.heroOffer!, label: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">Offer Heading</label>
                    <input
                      type="text"
                      value={formData.heroOffer?.heading || ''}
                      onChange={(e) =>
                        updateFormData((prev) => ({
                          ...prev,
                          heroOffer: { ...prev.heroOffer!, heading: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">CTA Text</label>
                    <input
                      type="text"
                      value={formData.heroOffer?.ctaText || ''}
                      onChange={(e) =>
                        updateFormData((prev) => ({
                          ...prev,
                          heroOffer: { ...prev.heroOffer!, ctaText: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">CTA URL</label>
                    <input
                      type="text"
                      value={formData.heroOffer?.ctaUrl || ''}
                      onChange={(e) =>
                        updateFormData((prev) => ({
                          ...prev,
                          heroOffer: { ...prev.heroOffer!, ctaUrl: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg font-mono text-xs"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-neutral-700 mb-1">Offer Description</label>
                    <input
                      type="text"
                      value={formData.heroOffer?.description || ''}
                      onChange={(e) =>
                        updateFormData((prev) => ({
                          ...prev,
                          heroOffer: { ...prev.heroOffer!, description: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. Logo & Favicon Upload */}
          {activeTab === 'branding' && (
            <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#123B25]/15 space-y-6 shadow-sm">
              <div className="flex items-center gap-2 text-[#123B25] border-b border-[#123B25]/10 pb-3">
                <ImageIcon className="w-5 h-5" />
                <h2 className="font-serif text-lg font-semibold">Logo, Favicon &amp; Brand Identity</h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="p-4 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15">
                  <ImageUploader
                    label="Storefront Header & Footer Logo"
                    value={formData.logoUrl || ''}
                    onChange={(url) => {
                      void handleQuickMediaSave(
                        'logoUrl',
                        url,
                        'Storefront logo updated and saved permanently!'
                      );
                    }}
                    onUploadingChange={(isUp) =>
                      setMediaUploadingCount((c) => Math.max(0, c + (isUp ? 1 : -1)))
                    }
                    productId="branding"
                    mediaFolder="branding"
                    allowIco
                    helperText="PNG, SVG, WEBP or JPG. Leave empty to use ORLIVA signature SVG crest."
                  />
                </div>

                <div className="p-4 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15">
                  <ImageUploader
                    label="Browser Tab Favicon (.ico / .png / .svg)"
                    value={formData.faviconUrl || ''}
                    onChange={(url) => {
                      void handleQuickMediaSave(
                        'faviconUrl',
                        url,
                        'Browser tab favicon updated and saved permanently!'
                      );
                    }}
                    onUploadingChange={(isUp) =>
                      setMediaUploadingCount((c) => Math.max(0, c + (isUp ? 1 : -1)))
                    }
                    productId="favicon"
                    mediaFolder="favicon"
                    allowIco
                    helperText="Recommended 64×64 PNG, SVG, or ICO icon."
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#252525]/80 mb-1">Brand Name</label>
                  <input
                    type="text"
                    value={formData.brandName || ''}
                    onChange={(e) => handleTextChange('brandName', e.target.value)}
                    disabled={!isSuperAdmin}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#252525]/80 mb-1">Footer Tagline</label>
                  <input
                    type="text"
                    value={formData.footerTagline || ''}
                    onChange={(e) => handleTextChange('footerTagline', e.target.value)}
                    disabled={!isSuperAdmin}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#252525]/80 mb-1">
                    Brand Description (Homepage &amp; Footer Column 1)
                  </label>
                  <textarea
                    rows={3}
                    value={formData.brandDescription || ''}
                    onChange={(e) => handleTextChange('brandDescription', e.target.value)}
                    disabled={!isSuperAdmin}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 3. Slider / Banner */}
          {activeTab === 'slider' && (
            <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#123B25]/15 space-y-8 shadow-sm">
              <div className="border-b border-[#123B25]/10 pb-4">
                <h2 className="font-serif text-lg font-semibold text-[#123B25]">
                  Homepage Slider, Promotional Banner &amp; Video Showcase
                </h2>
                <p className="text-xs text-[#252525]/65 mt-1">
                  Choose between Image Slideshow, Promotional Video, or Disable Hero Media for the storefront hero area.
                </p>
              </div>

              <div className="space-y-3">
                <label className="block text-xs font-semibold text-[#123B25]">Active Hero Display Mode</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {[
                    { id: 'slideshow', title: 'Image Slideshow', desc: 'Auto-playing image carousel with custom captions & offers' },
                    { id: 'video', title: 'Promotional Video', desc: 'Looping MP4/WEBM video showcase with muted autoplay' },
                    { id: 'disabled', title: 'Disable / Static Default', desc: 'Static default hero image & flash sale banner' },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => handleTextChange('heroMediaType', mode.id)}
                      className={`p-4 rounded-xl border text-left transition-all ${
                        formData.heroMediaType === mode.id
                          ? 'border-[#123B25] bg-[#123B25]/5 shadow-xs'
                          : 'border-neutral-200 hover:border-[#C5A34A] bg-white'
                      }`}
                    >
                      <div className="font-serif font-semibold text-sm text-[#123B25]">{mode.title}</div>
                      <div className="text-xs text-neutral-600 mt-1">{mode.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {formData.heroMediaType === 'slideshow' && (
                <div className="space-y-6 pt-4 border-t border-neutral-200">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <h3 className="font-serif text-base font-semibold text-[#123B25]">Slideshow Images &amp; Captions</h3>
                      <p className="text-xs text-neutral-500">Configure slides, reorder display sequence, and manage CTA links.</p>
                    </div>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={handleAddSlide}
                        className="px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] inline-flex items-center gap-1.5"
                      >
                        <Plus className="w-4 h-4 text-[#DFC784]" />
                        <span>Add Slide</span>
                      </button>
                    )}
                  </div>

                  <div className="space-y-4">
                    {(formData.heroSlides || []).map((slide, index) => (
                      <div key={slide.id} className="p-5 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#123B25]/10 pb-3">
                          <div className="flex items-center gap-2">
                            <span className="font-serif font-semibold text-sm text-[#123B25]">Slide #{index + 1}</span>
                            {index === 0 && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#8C6D1F]/15 text-[#8C6D1F] border border-[#8C6D1F]/25">
                                Initial First Slide
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            {isSuperAdmin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleSetFirstSlide(index)}
                                  disabled={index === 0}
                                  className="px-2 py-1 text-[11px] font-medium text-neutral-600 hover:text-[#123B25] bg-white disabled:opacity-40 rounded border border-neutral-200 inline-flex items-center gap-1"
                                >
                                  <Star className="w-3 h-3 text-[#C5A34A]" />
                                  <span>Set First</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleMoveSlide(index, 'up')}
                                  disabled={index === 0}
                                  className="p-1 text-neutral-600 bg-white disabled:opacity-40 rounded border border-neutral-200"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleMoveSlide(index, 'down')}
                                  disabled={index === (formData.heroSlides || []).length - 1}
                                  className="p-1 text-neutral-600 bg-white disabled:opacity-40 rounded border border-neutral-200"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            <label className="flex items-center gap-1.5 text-xs font-medium text-neutral-700 cursor-pointer ml-1">
                              <input
                                type="checkbox"
                                checked={Boolean(slide.enabled)}
                                onChange={(e) => handleSlideChange(index, { enabled: e.target.checked })}
                                disabled={!isSuperAdmin}
                                className="rounded text-[#123B25]"
                              />
                              <span>Active</span>
                            </label>
                            {isSuperAdmin && (
                              <button
                                type="button"
                                onClick={() => handleDeleteSlide(slide.id)}
                                className="p-1 text-red-600 hover:bg-red-50 rounded"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="md:col-span-2">
                            <ImageUploader
                              label="Slide Image"
                              value={slide.imageUrl || ''}
                              onChange={(url) => handleSlideChange(index, { imageUrl: url })}
                              onUploadingChange={(isUp) =>
                                setMediaUploadingCount((c) => Math.max(0, c + (isUp ? 1 : -1)))
                              }
                              productId="hero_slides"
                              mediaFolder="hero"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-neutral-700 mb-1">Slide Title</label>
                            <input
                              type="text"
                              value={slide.title || ''}
                              onChange={(e) => handleSlideChange(index, { title: e.target.value })}
                              disabled={!isSuperAdmin}
                              className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-neutral-700 mb-1">Slide Subtitle</label>
                            <input
                              type="text"
                              value={slide.subtitle || ''}
                              onChange={(e) => handleSlideChange(index, { subtitle: e.target.value })}
                              disabled={!isSuperAdmin}
                              className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-neutral-700 mb-1">Offer Label Badge</label>
                            <input
                              type="text"
                              value={slide.offerLabel || ''}
                              onChange={(e) => handleSlideChange(index, { offerLabel: e.target.value })}
                              disabled={!isSuperAdmin}
                              className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-neutral-700 mb-1">CTA URL</label>
                            <input
                              type="text"
                              value={slide.ctaUrl || ''}
                              onChange={(e) => handleSlideChange(index, { ctaUrl: e.target.value })}
                              disabled={!isSuperAdmin}
                              className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg font-mono text-xs"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Slideshow Playback Settings */}
                  <div className="p-5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-4">
                    <h4 className="font-serif font-semibold text-sm text-[#123B25]">Slideshow Playback Settings</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(formData.heroSlideshowSettings?.autoplay)}
                          onChange={(e) =>
                            updateFormData((prev) => ({
                              ...prev,
                              heroSlideshowSettings: { ...prev.heroSlideshowSettings!, autoplay: e.target.checked },
                            }))
                          }
                          className="rounded text-[#123B25]"
                        />
                        <span>Autoplay Slideshow</span>
                      </label>
                      <div>
                        <label className="block text-xs font-medium text-neutral-700 mb-1">Slide Duration</label>
                        <select
                          value={formData.heroSlideshowSettings?.duration || 5}
                          onChange={(e) =>
                            updateFormData((prev) => ({
                              ...prev,
                              heroSlideshowSettings: { ...prev.heroSlideshowSettings!, duration: Number(e.target.value) },
                            }))
                          }
                          className="w-full px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                        >
                          <option value={3}>3 Seconds</option>
                          <option value={5}>5 Seconds</option>
                          <option value={7}>7 Seconds</option>
                          <option value={10}>10 Seconds</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-neutral-700 mb-1">Transition Effect</label>
                        <select
                          value={formData.heroSlideshowSettings?.transitionEffect || 'fade'}
                          onChange={(e) =>
                            updateFormData((prev) => ({
                              ...prev,
                              heroSlideshowSettings: {
                                ...prev.heroSlideshowSettings!,
                                transitionEffect: e.target.value as 'fade' | 'slide',
                              },
                            }))
                          }
                          className="w-full px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                        >
                          <option value="fade">Smooth Fade</option>
                          <option value="slide">Horizontal Slide</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {formData.heroMediaType === 'video' && (
                <div className="space-y-6 pt-4 border-t border-neutral-200">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <h3 className="font-serif text-base font-semibold text-[#123B25]">Promotional Video Showcase</h3>
                      <p className="text-xs text-neutral-500">Upload or paste a direct MP4/WEBM video URL.</p>
                    </div>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={handleInsertSampleVideo}
                        className="px-3 py-1.5 bg-[#FAF7F0] border border-[#123B25]/20 text-[#123B25] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                      >
                        <Film className="w-3.5 h-3.5 text-[#8C6D1F]" />
                        <span>Load Sample Skincare Video</span>
                      </button>
                    )}
                  </div>

                  <div className="p-5 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15 space-y-4">
                    {videoError && (
                      <div className="p-3 bg-red-50 text-red-700 text-xs rounded-lg border border-red-200">{videoError}</div>
                    )}
                    <div className="flex flex-col sm:flex-row gap-3">
                      <label className="cursor-pointer inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-xl shrink-0">
                        {videoUploading ? <Loader2 className="w-4 h-4 animate-spin text-[#DFC784]" /> : <Upload className="w-4 h-4 text-[#DFC784]" />}
                        <span>{videoUploading ? `Uploading (${videoProgress}%)` : 'Upload Video'}</span>
                        <input type="file" accept="video/mp4,video/webm" onChange={handleVideoUpload} disabled={videoUploading} className="hidden" />
                      </label>
                      <input
                        type="url"
                        value={formData.heroVideo?.videoUrl || ''}
                        onChange={(e) =>
                          updateFormData((prev) => ({
                            ...prev,
                            heroVideo: { ...prev.heroVideo!, videoUrl: e.target.value, enabled: true },
                          }))
                        }
                        className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-neutral-300 rounded-lg"
                        placeholder="https://...mp4"
                      />
                    </div>
                    <ImageUploader
                      label="Video Poster Thumbnail"
                      value={formData.heroVideo?.posterUrl || ''}
                      onChange={(url) =>
                        updateFormData((prev) => ({
                          ...prev,
                          heroVideo: { ...prev.heroVideo!, posterUrl: url },
                        }))
                      }
                      onUploadingChange={(isUp) =>
                        setMediaUploadingCount((c) => Math.max(0, c + (isUp ? 1 : -1)))
                      }
                      productId="hero_video"
                      mediaFolder="hero"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 4. About Us */}
          {activeTab === 'about' && (
            <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#123B25]/15 space-y-5 shadow-sm">
              <div className="flex items-center justify-between border-b border-[#123B25]/10 pb-3">
                <div className="flex items-center gap-2 text-[#123B25]">
                  <FileText className="w-5 h-5" />
                  <h2 className="font-serif text-lg font-semibold">About Us Page Content (/about)</h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/about')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#123B25] hover:underline"
                >
                  <span>Preview /about Page</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
              <textarea
                rows={12}
                value={formData.aboutUsContent || ''}
                onChange={(e) => handleTextChange('aboutUsContent', e.target.value)}
                disabled={!isSuperAdmin}
                className="w-full px-4 py-3 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-xl leading-relaxed"
                placeholder="Write your brand story, mission, authenticity standards, and botanical skincare philosophy..."
              />
            </div>
          )}

          {/* 5. Contact Us (Channels + Business Address) */}
          {activeTab === 'contact' && (
            <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#123B25]/15 space-y-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-[#123B25]/10 pb-3">
                <div className="flex items-center gap-2 text-[#123B25]">
                  <MapPin className="w-5 h-5" />
                  <h2 className="font-serif text-lg font-semibold">Contact Us Details &amp; Store Address</h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/contact')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#123B25] hover:underline"
                >
                  <span>Open Contact Dialog</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="p-4 rounded-xl bg-[#FAF7F0] border border-[#123B25]/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#123B25]">Business Phone Number</label>
                    <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(formData.phoneEnabled)}
                        onChange={(e) => handleTextChange('phoneEnabled', e.target.checked)}
                      />
                      <span>Enabled</span>
                    </label>
                  </div>
                  <input
                    type="text"
                    value={formData.phone || ''}
                    onChange={(e) => handleTextChange('phone', e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>

                <div className="p-4 rounded-xl bg-[#FAF7F0] border border-[#123B25]/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#123B25]">WhatsApp Number</label>
                    <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(formData.whatsappEnabled)}
                        onChange={(e) => handleTextChange('whatsappEnabled', e.target.checked)}
                      />
                      <span>Enabled</span>
                    </label>
                  </div>
                  <input
                    type="text"
                    value={formData.whatsapp || ''}
                    onChange={(e) => handleTextChange('whatsapp', e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>

                <div className="p-4 rounded-xl bg-[#FAF7F0] border border-[#123B25]/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#123B25]">Support Email</label>
                    <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(formData.supportEmailEnabled)}
                        onChange={(e) => handleTextChange('supportEmailEnabled', e.target.checked)}
                      />
                      <span>Enabled</span>
                    </label>
                  </div>
                  <input
                    type="email"
                    value={formData.supportEmail || ''}
                    onChange={(e) => handleTextChange('supportEmail', e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>

                <div className="p-4 rounded-xl bg-[#FAF7F0] border border-[#123B25]/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#123B25]">Business Gmail</label>
                    <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(formData.businessGmailEnabled)}
                        onChange={(e) => handleTextChange('businessGmailEnabled', e.target.checked)}
                      />
                      <span>Enabled</span>
                    </label>
                  </div>
                  <input
                    type="email"
                    value={formData.businessGmail || ''}
                    onChange={(e) => handleTextChange('businessGmail', e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Address Line 1</label>
                  <input
                    type="text"
                    value={formData.addressLine1 || ''}
                    onChange={(e) => handleTextChange('addressLine1', e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Area / Neighborhood</label>
                  <input
                    type="text"
                    value={formData.area || ''}
                    onChange={(e) => handleTextChange('area', e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">City &amp; Postal Code</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={formData.city || ''}
                      onChange={(e) => handleTextChange('city', e.target.value)}
                      placeholder="City"
                      className="w-full px-3 py-2 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                    />
                    <input
                      type="text"
                      value={formData.postalCode || ''}
                      onChange={(e) => handleTextChange('postalCode', e.target.value)}
                      placeholder="Postal Code"
                      className="w-full px-3 py-2 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Google Maps URL</label>
                  <input
                    type="url"
                    value={formData.googleMapsUrl || ''}
                    onChange={(e) => handleTextChange('googleMapsUrl', e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 6. Privacy Policy */}
          {activeTab === 'privacy' && (
            <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#123B25]/15 space-y-5 shadow-sm">
              <div className="flex items-center justify-between border-b border-[#123B25]/10 pb-3">
                <div className="flex items-center gap-2 text-[#123B25]">
                  <ShieldCheck className="w-5 h-5" />
                  <h2 className="font-serif text-lg font-semibold">Privacy Policy (/privacy-policy)</h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/privacy-policy')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#123B25] hover:underline"
                >
                  <span>Preview /privacy-policy</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
              <textarea
                rows={14}
                value={formData.privacyPolicyContent || ''}
                onChange={(e) => handleTextChange('privacyPolicyContent', e.target.value)}
                disabled={!isSuperAdmin}
                className="w-full px-4 py-3 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-xl leading-relaxed"
              />
            </div>
          )}

          {/* 7. Terms & Conditions */}
          {activeTab === 'terms' && (
            <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#123B25]/15 space-y-5 shadow-sm">
              <div className="flex items-center justify-between border-b border-[#123B25]/10 pb-3">
                <div className="flex items-center gap-2 text-[#123B25]">
                  <FileText className="w-5 h-5" />
                  <h2 className="font-serif text-lg font-semibold">Terms &amp; Conditions (/terms)</h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/terms')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#123B25] hover:underline"
                >
                  <span>Preview /terms</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
              <textarea
                rows={14}
                value={formData.termsContent || ''}
                onChange={(e) => handleTextChange('termsContent', e.target.value)}
                disabled={!isSuperAdmin}
                className="w-full px-4 py-3 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-xl leading-relaxed"
              />
            </div>
          )}

          {/* 8. Return & Refund Policy */}
          {activeTab === 'refund_policy' && (
            <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#123B25]/15 space-y-5 shadow-sm">
              <div className="flex items-center justify-between border-b border-[#123B25]/10 pb-3">
                <div className="flex items-center gap-2 text-[#123B25]">
                  <RefreshCw className="w-5 h-5" />
                  <h2 className="font-serif text-lg font-semibold">Return &amp; Refund Policy (/refund-policy)</h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/refund-policy')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#123B25] hover:underline"
                >
                  <span>Preview /refund-policy</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
              <textarea
                rows={14}
                value={formData.refundPolicyContent || ''}
                onChange={(e) => handleTextChange('refundPolicyContent', e.target.value)}
                disabled={!isSuperAdmin}
                className="w-full px-4 py-3 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-xl leading-relaxed"
              />
            </div>
          )}

          {/* 9. FAQ Management */}
          {activeTab === 'faq' && (
            <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#123B25]/15 space-y-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#123B25]/10 pb-3">
                <div className="flex items-center gap-2 text-[#123B25]">
                  <HelpCircle className="w-5 h-5" />
                  <h2 className="font-serif text-lg font-semibold">Storefront FAQ Management (/faq)</h2>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => navigate('/faq')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#123B25] hover:underline"
                  >
                    <span>Preview /faq</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={handleAddFaq}
                      className="px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#DFC784]" />
                      <span>Add FAQ</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                {(formData.websiteFaqs || []).map((faq, idx) => (
                  <div key={faq.id} className="p-4 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#123B25]">FAQ #{idx + 1}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleMoveFaq(idx, 'up')}
                          disabled={idx === 0}
                          className="p-1 bg-white rounded border border-neutral-200 disabled:opacity-40"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveFaq(idx, 'down')}
                          disabled={idx === (formData.websiteFaqs || []).length - 1}
                          className="p-1 bg-white rounded border border-neutral-200 disabled:opacity-40"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <label className="flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={faq.enabled}
                            onChange={(e) => handleFaqChange(idx, { enabled: e.target.checked })}
                          />
                          <span>Visible</span>
                        </label>
                        {isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDeleteFaq(faq.id)}
                            className="p-1 text-red-600 hover:bg-red-50 rounded"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="text"
                      value={faq.question}
                      onChange={(e) => handleFaqChange(idx, { question: e.target.value })}
                      placeholder="Question..."
                      className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg font-medium"
                    />
                    <textarea
                      rows={2}
                      value={faq.answer}
                      onChange={(e) => handleFaqChange(idx, { answer: e.target.value })}
                      placeholder="Detailed answer..."
                      className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 10. Footer Management */}
          {activeTab === 'footer' && (
            <div className="space-y-6">
              {/* Collections */}
              <div className="bg-white p-6 rounded-2xl border border-[#123B25]/15 space-y-4 shadow-sm">
                <div className="flex items-center justify-between border-b border-[#123B25]/10 pb-3">
                  <h2 className="font-serif text-lg font-semibold text-[#123B25]">Footer Collections Column</h2>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={handleAddCollection}
                      className="px-3 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#DFC784]" />
                      <span>Add Link</span>
                    </button>
                  )}
                </div>
                <div className="space-y-2.5">
                  {(formData.collections || []).map((col, index) => (
                    <div key={col.id} className="p-3 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                      <input
                        type="text"
                        value={col.name || ''}
                        onChange={(e) => {
                          updateFormData((prev) => {
                            const updated = [...(prev.collections || [])];
                            updated[index] = { ...updated[index], name: e.target.value };
                            return { ...prev, collections: updated };
                          });
                        }}
                        className="sm:col-span-4 px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                      />
                      <input
                        type="text"
                        value={col.path || ''}
                        onChange={(e) => {
                          updateFormData((prev) => {
                            const updated = [...(prev.collections || [])];
                            updated[index] = { ...updated[index], path: e.target.value };
                            return { ...prev, collections: updated };
                          });
                        }}
                        className="sm:col-span-5 px-3 py-2 text-xs font-mono bg-white border border-neutral-300 rounded-lg"
                      />
                      <div className="sm:col-span-3 flex items-center justify-between">
                        <label className="flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={Boolean(col.enabled)}
                            onChange={(e) => {
                              updateFormData((prev) => {
                                const updated = [...(prev.collections || [])];
                                updated[index] = { ...updated[index], enabled: e.target.checked };
                                return { ...prev, collections: updated };
                              });
                            }}
                          />
                          <span>Active</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => handleDeleteCollection(col.id)}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Client Services */}
              <div className="bg-white p-6 rounded-2xl border border-[#123B25]/15 space-y-4 shadow-sm">
                <div className="flex items-center justify-between border-b border-[#123B25]/10 pb-3">
                  <h2 className="font-serif text-lg font-semibold text-[#123B25]">Client Services Column</h2>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={handleAddService}
                      className="px-3 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#DFC784]" />
                      <span>Add Link</span>
                    </button>
                  )}
                </div>
                <div className="space-y-2.5">
                  {(formData.clientServices || []).map((srv, index) => (
                    <div key={srv.id} className="p-3 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                      <input
                        type="text"
                        value={srv.name || ''}
                        onChange={(e) => {
                          updateFormData((prev) => {
                            const updated = [...(prev.clientServices || [])];
                            updated[index] = { ...updated[index], name: e.target.value };
                            return { ...prev, clientServices: updated };
                          });
                        }}
                        className="sm:col-span-4 px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                      />
                      <input
                        type="text"
                        value={srv.path || ''}
                        onChange={(e) => {
                          updateFormData((prev) => {
                            const updated = [...(prev.clientServices || [])];
                            updated[index] = { ...updated[index], path: e.target.value };
                            return { ...prev, clientServices: updated };
                          });
                        }}
                        className="sm:col-span-5 px-3 py-2 text-xs font-mono bg-white border border-neutral-300 rounded-lg"
                      />
                      <div className="sm:col-span-3 flex items-center justify-between">
                        <label className="flex items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={Boolean(srv.enabled)}
                            onChange={(e) => {
                              updateFormData((prev) => {
                                const updated = [...(prev.clientServices || [])];
                                updated[index] = { ...updated[index], enabled: e.target.checked };
                                return { ...prev, clientServices: updated };
                              });
                            }}
                          />
                          <span>Active</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => handleDeleteService(srv.id)}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Newsletter + Copyright */}
              <div className="bg-white p-6 rounded-2xl border border-[#123B25]/15 space-y-5 shadow-sm">
                <h2 className="font-serif text-lg font-semibold text-[#123B25] border-b border-[#123B25]/10 pb-3">
                  Footer Newsletter &amp; Copyright Bar
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">Newsletter Heading</label>
                    <input
                      type="text"
                      value={formData.newsletterHeading || ''}
                      onChange={(e) => handleTextChange('newsletterHeading', e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">Subscribe Button Label</label>
                    <input
                      type="text"
                      value={formData.newsletterButtonText || ''}
                      onChange={(e) => handleTextChange('newsletterButtonText', e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-neutral-700 mb-1">Newsletter Subtitle</label>
                    <input
                      type="text"
                      value={formData.newsletterSubtitle || ''}
                      onChange={(e) => handleTextChange('newsletterSubtitle', e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">Copyright Year</label>
                    <input
                      type="text"
                      value={formData.copyrightYear || ''}
                      onChange={(e) => handleTextChange('copyrightYear', e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">Copyright Brand</label>
                    <input
                      type="text"
                      value={formData.copyrightBrand || ''}
                      onChange={(e) => handleTextChange('copyrightBrand', e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">Currency Display</label>
                    <input
                      type="text"
                      value={formData.currencyDisplay || ''}
                      onChange={(e) => handleTextChange('currencyDisplay', e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">Payment Methods Line</label>
                    <input
                      type="text"
                      value={formData.paymentMethodsText || ''}
                      onChange={(e) => handleTextChange('paymentMethodsText', e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 11. Social Media Links */}
          {activeTab === 'social' && (
            <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#123B25]/15 space-y-5 shadow-sm">
              <div className="flex items-center gap-2 text-[#123B25] border-b border-[#123B25]/10 pb-3">
                <Share2 className="w-5 h-5" />
                <h2 className="font-serif text-lg font-semibold">Social Media Profiles</h2>
              </div>
              <div className="space-y-3">
                {(formData.socialLinks || []).map((social, index) => (
                  <div key={social.platform} className="p-4 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15 grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                    <div className="sm:col-span-3 flex items-center gap-2 font-serif font-semibold text-[#123B25] capitalize">
                      <span className="w-8 h-8 rounded-lg bg-[#123B25] text-[#DFC784] flex items-center justify-center text-xs">
                        {social.platform[0].toUpperCase()}
                      </span>
                      <span>{social.platform}</span>
                    </div>
                    <div className="sm:col-span-6">
                      <input
                        type="url"
                        value={social.url || ''}
                        onChange={(e) => handleSocialChange(index, { url: e.target.value })}
                        placeholder={`https://${social.platform}.com/...`}
                        className="w-full px-3.5 py-2 text-sm bg-white border border-[#123B25]/20 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-3 flex items-center justify-end">
                      <label className="flex items-center gap-2 text-xs font-medium text-[#252525]/80 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(social.enabled)}
                          onChange={(e) => handleSocialChange(index, { enabled: e.target.checked })}
                        />
                        <span>Show on Footer</span>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 13. Website SEO Settings */}
          {activeTab === 'seo' && (
            <div className="bg-white p-6 sm:p-8 rounded-2xl border border-[#123B25]/15 space-y-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-[#123B25]/10 pb-3">
                <div className="flex items-center gap-2 text-[#123B25]">
                  <Search className="w-5 h-5" />
                  <h2 className="font-serif text-lg font-semibold">Website Meta Title &amp; SEO Settings</h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#123B25] hover:underline"
                >
                  <span>Inspect Live Tab Title</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Default Storefront Page Title (60 chars recommended)
                  </label>
                  <input
                    type="text"
                    value={formData.seoTitle || ''}
                    onChange={(e) => handleTextChange('seoTitle', e.target.value)}
                    disabled={!isSuperAdmin}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Meta Description (150–160 chars recommended)
                  </label>
                  <textarea
                    rows={3}
                    value={formData.seoDescription || ''}
                    onChange={(e) => handleTextChange('seoDescription', e.target.value)}
                    disabled={!isSuperAdmin}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                  />
                </div>

                {/* Google SERP Preview */}
                <div className="p-5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1">
                  <p className="text-[10px] uppercase tracking-wider font-semibold text-neutral-500">
                    Search Engine Result Preview
                  </p>
                  <p className="text-xs text-emerald-800 font-mono">https://orliva.com</p>
                  <p className="text-base font-medium text-blue-700 leading-snug">
                    {formData.seoTitle || 'ORLIVA | Authentic Beauty & Botanical Skincare Bangladesh'}
                  </p>
                  <p className="text-xs text-neutral-600 line-clamp-2">
                    {formData.seoDescription ||
                      'Shop 100% authentic beauty and botanical skincare across Bangladesh.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Persistent Save Row inside form */}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!isSuperAdmin || saving || mediaUploadingCount > 0 || videoUploading}
              className="px-6 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-xl hover:bg-[#0B2618] inline-flex items-center gap-2 disabled:opacity-50 shadow-sm"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 text-[#DFC784] animate-spin" />
              ) : (
                <Save className="w-4 h-4 text-[#DFC784]" />
              )}
              <span>{saving ? 'Saving Changes...' : 'Save Website Settings'}</span>
            </button>
          </div>
        </form>
      )}

      {activeTab === 'homepage' && <HomepagePromotionalCampaignsCard />}

      {/* Quick Public CMS Links Strip */}
      <div className="bg-white p-4 rounded-xl border border-[#123B25]/15 flex flex-wrap items-center justify-between gap-3 text-xs">
        <span className="font-medium text-[#123B25] flex items-center gap-1.5">
          <MessageCircle className="w-4 h-4 text-[#8C6D1F]" />
          <span>Public Storefront CMS Routes:</span>
        </span>
        <div className="flex flex-wrap gap-2">
          {[
            { label: '/about', path: '/about' },
            { label: '/privacy-policy', path: '/privacy-policy' },
            { label: '/terms', path: '/terms' },
            { label: '/refund-policy', path: '/refund-policy' },
            { label: '/faq', path: '/faq' },
          ].map((link) => (
            <button
              key={link.path}
              type="button"
              onClick={() => navigate(link.path)}
              className="px-2.5 py-1 rounded-lg bg-[#FAF7F0] border border-[#123B25]/15 text-[#123B25] font-mono hover:bg-[#F0EBDD]"
            >
              {link.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Preview Modal */}
      {showLivePreviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#123B25]/75 backdrop-blur-sm no-print">
          <div className="bg-[#FAF7F0] text-[#123B25] rounded-2xl border border-[#C5A34A]/50 max-w-5xl w-full p-6 sm:p-8 space-y-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#123B25]/15 pb-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#8C6D1F]">
                  <Eye className="w-4 h-4" />
                  <span>Real-Time Storefront Preview</span>
                </div>
                <h3 className="font-serif text-xl font-semibold text-[#123B25] mt-0.5">
                  {previewTab === 'hero' ? 'Homepage Hero Media Area' : 'Website Footer Preview'}
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex bg-[#123B25]/10 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setPreviewTab('hero')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${
                      previewTab === 'hero' ? 'bg-[#123B25] text-[#FAF7F0]' : 'text-[#123B25]/70'
                    }`}
                  >
                    Hero Media
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewTab('footer')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${
                      previewTab === 'footer' ? 'bg-[#123B25] text-[#FAF7F0]' : 'text-[#123B25]/70'
                    }`}
                  >
                    Footer
                  </button>
                </div>

                {previewTab === 'hero' && (
                  <div className="flex bg-[#123B25]/10 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('desktop')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1 ${
                        previewDevice === 'desktop' ? 'bg-[#123B25] text-[#FAF7F0]' : 'text-[#123B25]/70'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>Desktop</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('mobile')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1 ${
                        previewDevice === 'mobile' ? 'bg-[#123B25] text-[#FAF7F0]' : 'text-[#123B25]/70'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>Mobile</span>
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowLivePreviewModal(false)}
                  className="px-3 py-1.5 bg-neutral-200 hover:bg-neutral-300 rounded-lg text-xs font-semibold text-neutral-700"
                >
                  ✕ Close
                </button>
              </div>
            </div>

            {previewTab === 'hero' ? (
              <div className="space-y-4">
                {previewDevice === 'desktop' ? (
                  <div className="bg-white rounded-2xl border border-[#123B25]/20 p-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                    <div className="lg:col-span-5 space-y-4">
                      <h1 className="font-serif text-3xl font-semibold text-[#123B25]">
                        {formData.heroTitle || 'Clinical Botanical Radiance'}
                      </h1>
                      <p className="text-xs text-[#252525]/75 leading-relaxed">
                        {formData.heroSubtitle}
                      </p>
                    </div>
                    <div className="lg:col-span-7">
                      <HomepageHeroMedia settingsOverride={formData} previewDevice="desktop" />
                    </div>
                  </div>
                ) : (
                  <div className="max-w-[360px] mx-auto bg-neutral-900 p-4 rounded-[2.5rem] border-4 border-neutral-700 space-y-3">
                    <div className="bg-[#FAF7F0] rounded-[1.8rem] overflow-hidden p-3.5 space-y-3">
                      <h3 className="font-serif text-sm font-semibold text-[#123B25] text-center">
                        {formData.heroTitle || 'Clinical Botanical Radiance'}
                      </h3>
                      <HomepageHeroMedia settingsOverride={formData} previewDevice="mobile" />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-[#123B25] text-[#FAF7F0] p-6 rounded-xl space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                  <div className="space-y-3">
                    <OrlivaLogo variant="light" size="md" />
                    <p className="text-xs text-[#FAF7F0]/80">{formData.brandDescription}</p>
                  </div>
                  <div>
                    <h4 className="font-serif text-sm text-[#DFC784] mb-2">Collections</h4>
                    <ul className="space-y-1 text-xs text-[#FAF7F0]/80">
                      {(formData.collections || []).filter((c) => c.enabled).map((c) => (
                        <li key={c.id}>{c.name}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h4 className="font-serif text-sm text-[#DFC784] mb-2">Client Services</h4>
                    <ul className="space-y-1 text-xs text-[#FAF7F0]/80">
                      {(formData.clientServices || []).filter((s) => s.enabled).map((s) => (
                        <li key={s.id}>{s.name}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h4 className="font-serif text-sm text-[#DFC784] mb-2">{formData.newsletterHeading}</h4>
                    <p className="text-xs text-[#FAF7F0]/70">{formData.newsletterSubtitle}</p>
                  </div>
                </div>
                <div className="pt-4 border-t border-white/15 flex justify-between text-xs text-white/60">
                  <p>© {formData.copyrightYear} {formData.copyrightBrand}. {formData.copyrightText}</p>
                  <p>{formData.currencyDisplay}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
