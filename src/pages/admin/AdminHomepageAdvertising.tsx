import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  Film,
  Filter,
  Image as ImageIcon,
  Layers,
  Layout,
  Loader2,
  Megaphone,
  Monitor,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { auth, storage } from '../../lib/firebase';
import { useStore } from '../../context/StoreContext';
import { readCsrfCookie } from '../../lib/independentApi';
import {
  CampaignMediaType,
  CampaignPriority,
  CampaignStatus,
  CampaignType,
  HomepageAdvertisingSettings,
  HomepageCampaign,
  HomepageHeroDisplayMode,
} from '../../types/orliva';
import { ImageUploader } from '../../components/ImageUploader';
import { HomepageHeroMedia } from '../../components/HomepageHeroMedia';

export const AdminHomepageAdvertising: React.FC = () => {
  const {
    homepageCampaigns,
    advertisingSettings,
    saveHomepageCampaign,
    deleteHomepageCampaign,
    reorderHomepageCampaigns,
    updateAdvertisingSettings,
    products,
    activeAdminRole,
    runtimeMode,
    pushToast,
    navigate,
  } = useStore();

  const isSuperAdmin = activeAdminRole === 'super_admin';

  // Active module section
  const [activeTab, setActiveTab] = useState<
    | 'dashboard'
    | 'slideshow'
    | 'video'
    | 'campaigns'
    | 'highlights'
    | 'reviews'
    | 'upcoming'
    | 'scheduling'
    | 'preview'
  >('dashboard');

  // Filter & Search
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Editor Modal / Drawer state
  const [isEditing, setIsEditing] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState<Partial<HomepageCampaign>>({
    campaignName: '',
    campaignType: 'special_offer',
    mediaType: 'image',
    title: '',
    description: '',
    offerLabel: 'Featured Promotion',
    discountText: '',
    ctaText: 'Shop Now',
    ctaUrl: '/shop',
    displayOrder: 1,
    priority: 'normal',
    status: 'draft',
    startDate: '',
    endDate: '',
    startTime: '00:00',
    endTime: '23:59',
  });

  // Video file upload state
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoError, setVideoError] = useState('');

  // Live preview device frame toggle inside preview tab
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [previewSpecificCampaignId, setPreviewSpecificCampaignId] = useState<string>('all');

  // Filtered campaigns
  const filteredCampaigns = useMemo(() => {
    return homepageCampaigns.filter((c) => {
      if (typeFilter !== 'all' && c.campaignType !== typeFilter) return false;
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = c.title?.toLowerCase().includes(q);
        const matchName = c.campaignName?.toLowerCase().includes(q);
        const matchDesc = c.description?.toLowerCase().includes(q);
        if (!matchTitle && !matchName && !matchDesc) return false;
      }
      return true;
    });
  }, [homepageCampaigns, typeFilter, statusFilter, searchQuery]);

  // Statistics
  const stats = useMemo(() => {
    const total = homepageCampaigns.length;
    const published = homepageCampaigns.filter((c) => c.status === 'published').length;
    const scheduled = homepageCampaigns.filter((c) => c.status === 'scheduled').length;
    const paused = homepageCampaigns.filter((c) => c.status === 'paused').length;
    const drafts = homepageCampaigns.filter((c) => c.status === 'draft').length;
    const imageCount = homepageCampaigns.filter((c) => c.mediaType === 'image' || c.mediaType === 'slideshow').length;
    const videoCount = homepageCampaigns.filter((c) => c.mediaType === 'video').length;
    return { total, published, scheduled, paused, drafts, imageCount, videoCount };
  }, [homepageCampaigns]);

  // Handle Video upload (persistent ORLIVA_DATA_DIR media storage; Firebase Storage optional)
  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>, campaignId: string) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    const resolvedMime =
      file.type && ['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)
        ? file.type
        : /\.webm$/i.test(lowerName)
          ? 'video/webm'
          : /\.mov$/i.test(lowerName)
            ? 'video/quicktime'
            : /\.mp4$/i.test(lowerName)
              ? 'video/mp4'
              : '';

    if (!resolvedMime) {
      setVideoError('Please upload an MP4, WEBM, or MOV video file.');
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      setVideoError('Video file exceeds 50MB. Please use a compressed web-optimized video.');
      return;
    }

    setVideoUploading(true);
    setVideoProgress(5);
    setVideoError('');

    try {
      const preferFirebaseStorage =
        runtimeMode !== 'mysql' &&
        String((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_ENABLE_FIREBASE_STORAGE || '').toLowerCase() === 'true';

      if (preferFirebaseStorage) {
        try {
          const timestamp = Date.now();
          const cleanName = file.name.replace(/[^a-zA-Z0-9_.-]/g, '_');
          const storagePath = `media/videos/${campaignId || 'campaign'}_${timestamp}_${cleanName}`;
          const storageRef = ref(storage, storagePath);
          const uploadTask = uploadBytesResumable(storageRef, file, { contentType: resolvedMime });

          const url = await new Promise<string>((resolve, reject) => {
            uploadTask.on(
              'state_changed',
              (snapshot) => {
                const prog = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
                setVideoProgress(prog > 0 ? prog : 15);
              },
              (error) => reject(error),
              async () => {
                try {
                  resolve(await getDownloadURL(uploadTask.snapshot.ref));
                } catch (err) {
                  reject(err);
                }
              }
            );
          });
          setEditingCampaign((prev) => ({ ...prev, videoUrl: url }));
          pushToast('Promotional video uploaded to Firebase Storage.', 'success');
          return;
        } catch {
          // Fall through to persistent server media storage
        }
      }

      const csrfToken = readCsrfCookie();
      if (!auth.currentUser && !csrfToken) {
        throw new Error('Administrator sign-in is required to upload videos.');
      }
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
      const safePrefix = (campaignId || 'campaign').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'campaign';

      const uploadedUrl = await new Promise<string>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `/api/media/upload-binary?folder=videos&prefix=${encodeURIComponent(safePrefix)}`);
        xhr.withCredentials = true;
        if (idToken) {
          xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
        }
        if (csrfToken) {
          xhr.setRequestHeader('X-CSRF-Token', csrfToken);
        }
        xhr.setRequestHeader('Content-Type', resolvedMime);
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

      setEditingCampaign((prev) => ({ ...prev, videoUrl: uploadedUrl }));
      pushToast('Promotional video saved permanently to ORLIVA media storage.', 'success');
    } catch (err: unknown) {
      console.error('Video upload failed:', err);
      setVideoError(
        err instanceof Error && err.message
          ? err.message
          : 'Failed to upload video file. Please check file format or use a direct HTTPS URL.'
      );
    } finally {
      setVideoUploading(false);
      setVideoProgress(0);
      if (e.target) e.target.value = '';
    }
  };

  // Open Create Campaign
  const handleOpenCreate = (presetType?: CampaignType, presetMedia?: CampaignMediaType) => {
    setEditingCampaign({
      id: `camp-${Date.now()}`,
      campaignName: 'New Campaign',
      campaignType: presetType || 'special_offer',
      mediaType: presetMedia || 'image',
      title: 'Luxury Botanical Showcase',
      description: 'Handcrafted bioactive skincare formulations certified for purity.',
      offerLabel: 'Special Edit',
      discountText: '',
      ctaText: 'Explore Collection',
      ctaUrl: '/shop',
      displayOrder: homepageCampaigns.length + 1,
      priority: 'normal',
      status: 'draft',
      startDate: new Date().toISOString().split('T')[0],
      endDate: '',
      startTime: '00:00',
      endTime: '23:59',
      videoSettings: {
        autoplay: true,
        muted: true,
        loop: true,
        showControls: true,
      },
    });
    setVideoError('');
    setIsEditing(true);
  };

  // Open Edit Campaign
  const handleOpenEdit = (campaign: HomepageCampaign) => {
    setEditingCampaign({ ...campaign });
    setVideoError('');
    setIsEditing(true);
  };

  // Save Campaign
  const handleSaveCampaign = async (statusOverride?: CampaignStatus) => {
    if (!isSuperAdmin) {
      pushToast('Only Super Admin can save advertising campaigns.', 'error');
      return;
    }

    if (!editingCampaign.title || !editingCampaign.campaignName) {
      pushToast('Please provide a campaign title and name.', 'error');
      return;
    }

    const campaignToSave: HomepageCampaign = {
      id: editingCampaign.id || `camp-${Date.now()}`,
      campaignName: editingCampaign.campaignName || 'Untitled Campaign',
      campaignType: editingCampaign.campaignType || 'special_offer',
      mediaType: editingCampaign.mediaType || 'image',
      imageUrl: editingCampaign.imageUrl || '',
      galleryImageUrls: editingCampaign.galleryImageUrls || [],
      videoUrl: editingCampaign.videoUrl || '',
      mobileVideoUrl: editingCampaign.mobileVideoUrl || '',
      posterUrl: editingCampaign.posterUrl || '',
      title: editingCampaign.title || '',
      description: editingCampaign.description || '',
      offerLabel: editingCampaign.offerLabel || '',
      discountText: editingCampaign.discountText || '',
      ctaText: editingCampaign.ctaText || 'Shop Now',
      ctaUrl: editingCampaign.ctaUrl || '/shop',
      startDate: editingCampaign.startDate || '',
      endDate: editingCampaign.endDate || '',
      startTime: editingCampaign.startTime || '',
      endTime: editingCampaign.endTime || '',
      displayOrder: Number(editingCampaign.displayOrder) || homepageCampaigns.length + 1,
      priority: editingCampaign.priority || 'normal',
      status: statusOverride || editingCampaign.status || 'draft',
      productHighlight: editingCampaign.productHighlight,
      customerReview: editingCampaign.customerReview,
      upcomingProduct: editingCampaign.upcomingProduct,
      videoSettings: editingCampaign.videoSettings || {
        autoplay: true,
        muted: true,
        loop: true,
        showControls: true,
      },
    };

    await saveHomepageCampaign(campaignToSave);
    setIsEditing(false);
  };

  // Quick Action Handlers
  const handlePublishNow = async (campaign: HomepageCampaign) => {
    if (!isSuperAdmin) return;
    await saveHomepageCampaign({ ...campaign, status: 'published' });
  };

  const handlePauseCampaign = async (campaign: HomepageCampaign) => {
    if (!isSuperAdmin) return;
    await saveHomepageCampaign({ ...campaign, status: 'paused' });
  };

  const handleDelete = async (campaignId: string) => {
    if (!isSuperAdmin) return;
    if (confirm('Are you sure you want to permanently delete this advertising campaign?')) {
      await deleteHomepageCampaign(campaignId);
    }
  };

  // Reordering
  const handleMoveCampaign = (index: number, direction: 'up' | 'down') => {
    const list = [...homepageCampaigns];
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= list.length) return;
    const temp = list[index];
    list[index] = list[target];
    list[target] = temp;
    reorderHomepageCampaigns(list);
  };

  // Product Selector for Product Highlight
  const handleSelectHighlightProduct = (productId: string) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;

    setEditingCampaign((prev) => ({
      ...prev,
      campaignName: `${prod.name} Product Spotlight`,
      title: prod.name,
      description: prod.description || `Experience ${prod.name} with certified botanical actives.`,
      imageUrl: prod.mainImageUrl || prod.imageUrl,
      offerLabel: 'Product Highlight',
      discountText: `৳${prod.sellingPrice.toLocaleString()}`,
      ctaText: 'View Product Details',
      ctaUrl: `/shop?category=${encodeURIComponent(prod.category)}`,
      productHighlight: {
        productId: prod.id,
        productName: prod.name,
        productImage: prod.mainImageUrl || prod.imageUrl,
        productPrice: prod.sellingPrice,
        productRegularPrice: prod.regularPrice,
        productCategory: prod.category,
        productUrl: `/shop?category=${encodeURIComponent(prod.category)}`,
      },
    }));
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-6 rounded-2xl border border-[#123B25]/15 shadow-sm">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-[#8C6D1F]">
            <Megaphone className="w-4 h-4 text-[#C5A34A]" />
            <span>Storefront Promotion Engine</span>
          </div>
          <h1 className="font-serif text-2xl font-semibold text-[#123B25] mt-1">
            Homepage Hero Advertising &amp; Campaigns
          </h1>
          <p className="text-xs text-[#252525]/70 mt-0.5">
            Manage right-side promotional posters, slideshows, advertising videos, product highlights, customer reviews, and campaign schedules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className="px-4 py-2.5 bg-[#FAF7F0] border border-[#123B25]/20 text-[#123B25] text-xs font-semibold rounded-xl hover:bg-[#F0EBDD] transition-colors inline-flex items-center gap-2"
          >
            <Eye className="w-4 h-4 text-[#8C6D1F]" />
            <span>Live Storefront Preview</span>
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => handleOpenCreate()}
              className="px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-xl hover:bg-[#0B2618] transition-colors inline-flex items-center gap-2 shadow-sm"
            >
              <Plus className="w-4 h-4 text-[#DFC784]" />
              <span>Create Campaign</span>
            </button>
          )}
        </div>
      </div>

      {!isSuperAdmin && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            <strong>Read-Only Mode:</strong> Only Super Admins can publish, schedule, or modify homepage advertising campaigns.
          </span>
        </div>
      )}

      {/* Module Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-[#123B25]/15 overflow-x-auto pb-px">
        {[
          { id: 'dashboard', label: '1. Hero Media Dashboard', icon: Layout },
          { id: 'slideshow', label: '2. Image Slideshow Manager', icon: ImageIcon },
          { id: 'video', label: '3. Video Advertisement Manager', icon: Video },
          { id: 'campaigns', label: '4. Campaign Manager', icon: Layers },
          { id: 'highlights', label: '5. Product Highlights', icon: Tag },
          { id: 'reviews', label: '6. Customer Reviews', icon: Star },
          { id: 'upcoming', label: '7. Upcoming Products', icon: Sparkles },
          { id: 'scheduling', label: '8. Campaign Scheduling', icon: Clock },
          { id: 'preview', label: '9. Homepage Live Preview', icon: Eye },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-4 py-2.5 text-xs font-semibold rounded-t-xl whitespace-nowrap transition-colors border-b-2 inline-flex items-center gap-2 ${
                activeTab === tab.id
                  ? 'bg-white text-[#123B25] border-[#123B25] shadow-xs'
                  : 'text-[#252525]/70 hover:text-[#123B25] border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5 text-[#8C6D1F]" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ========================================================================= */}
      {/* SECTION 1: HERO MEDIA DASHBOARD */}
      {/* ========================================================================= */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          {/* Quick Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-xl border border-neutral-200">
              <span className="text-xs text-neutral-500 font-medium">Published &amp; Live</span>
              <div className="font-serif text-2xl font-semibold text-[#123B25] mt-1">{stats.published}</div>
              <span className="text-[11px] text-emerald-600 mt-1 inline-block">Visible on homepage</span>
            </div>
            <div className="bg-white p-5 rounded-xl border border-neutral-200">
              <span className="text-xs text-neutral-500 font-medium">Scheduled Campaigns</span>
              <div className="font-serif text-2xl font-semibold text-amber-700 mt-1">{stats.scheduled}</div>
              <span className="text-[11px] text-neutral-500 mt-1 inline-block">Timed activation</span>
            </div>
            <div className="bg-white p-5 rounded-xl border border-neutral-200">
              <span className="text-xs text-neutral-500 font-medium">Slideshow Images</span>
              <div className="font-serif text-2xl font-semibold text-[#123B25] mt-1">{stats.imageCount}</div>
              <span className="text-[11px] text-neutral-500 mt-1 inline-block">Poster creatives</span>
            </div>
            <div className="bg-white p-5 rounded-xl border border-neutral-200">
              <span className="text-xs text-neutral-500 font-medium">Video Ads</span>
              <div className="font-serif text-2xl font-semibold text-[#123B25] mt-1">{stats.videoCount}</div>
              <span className="text-[11px] text-neutral-500 mt-1 inline-block">MP4 / WEBM showcases</span>
            </div>
          </div>

          {/* Active Display Mode Switcher */}
          <div className="bg-white p-6 rounded-2xl border border-[#123B25]/15 space-y-4 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-100 pb-3">
              <div>
                <h3 className="font-serif text-base font-semibold text-[#123B25]">
                  Active Homepage Hero Display Mode
                </h3>
                <p className="text-xs text-neutral-500">
                  Select which media stream powers the right side of the homepage hero section.
                </p>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-semibold bg-[#123B25]/10 text-[#123B25]">
                Current Mode: {advertisingSettings.activeDisplayMode.replace('_', ' ').toUpperCase()}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              {[
                {
                  id: 'mixed_campaigns',
                  title: 'Mode 3: Mixed Campaign Carousel',
                  desc: 'Rotates all published advertising campaigns (posters, video highlights, reviews & upcoming teasers) in scheduled sequence.',
                  icon: Layers,
                  recommended: true,
                },
                {
                  id: 'slideshow',
                  title: 'Mode 1: Image Slideshow',
                  desc: 'Displays only promotional poster images with smooth transitions, offer badges, and CTA buttons.',
                  icon: ImageIcon,
                  recommended: false,
                },
                {
                  id: 'video',
                  title: 'Mode 2: Video Advertisement',
                  desc: 'Showcases your high-impact promotional video with muted autoplay, controls, and floating offer card.',
                  icon: Video,
                  recommended: false,
                },
                {
                  id: 'disabled',
                  title: 'Static Default Fallback',
                  desc: 'Displays the original static skincare product image with the seasonal flash sale button.',
                  icon: Layout,
                  recommended: false,
                },
              ].map((mode) => {
                const Icon = mode.icon;
                const isSelected = advertisingSettings.activeDisplayMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    disabled={!isSuperAdmin}
                    onClick={() =>
                      updateAdvertisingSettings({
                        ...advertisingSettings,
                        activeDisplayMode: mode.id as HomepageHeroDisplayMode,
                      })
                    }
                    className={`p-5 rounded-xl border text-left transition-all relative ${
                      isSelected
                        ? 'border-[#123B25] bg-[#123B25]/5 shadow-xs ring-1 ring-[#123B25]'
                        : 'border-neutral-200 hover:border-[#C5A34A] bg-white'
                    }`}
                  >
                    {mode.recommended && (
                      <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#8C6D1F]/15 text-[#8C6D1F]">
                        Recommended
                      </span>
                    )}
                    <div className="flex items-center gap-2 mb-2">
                      <Icon className={`w-4 h-4 ${isSelected ? 'text-[#123B25]' : 'text-neutral-500'}`} />
                      <span className="font-serif font-semibold text-sm text-[#123B25]">{mode.title}</span>
                    </div>
                    <p className="text-xs text-neutral-600 leading-relaxed">{mode.desc}</p>
                    <div className="mt-3 flex items-center gap-1.5 text-xs font-semibold">
                      {isSelected ? (
                        <span className="text-emerald-700 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Active on Storefront
                        </span>
                      ) : (
                        <span className="text-neutral-500 hover:text-[#123B25]">Click to Activate</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Creator Shortcuts */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => handleOpenCreate('special_offer', 'image')}
              className="p-4 rounded-xl border border-neutral-200 hover:border-[#123B25] bg-white text-left transition-colors flex items-center justify-between"
            >
              <div>
                <span className="text-xs font-semibold text-[#123B25]">✦ New Special Offer Poster</span>
                <p className="text-[11px] text-neutral-500">Seasonal discount banner &amp; CTA</p>
              </div>
              <Plus className="w-4 h-4 text-[#8C6D1F]" />
            </button>

            <button
              type="button"
              onClick={() => handleOpenCreate('product_highlight', 'image')}
              className="p-4 rounded-xl border border-neutral-200 hover:border-[#123B25] bg-white text-left transition-colors flex items-center justify-between"
            >
              <div>
                <span className="text-xs font-semibold text-[#123B25]">✦ Product Highlight</span>
                <p className="text-[11px] text-neutral-500">Link directly to inventory item</p>
              </div>
              <Tag className="w-4 h-4 text-[#8C6D1F]" />
            </button>

            <button
              type="button"
              onClick={() => handleOpenCreate('brand_awareness', 'video')}
              className="p-4 rounded-xl border border-neutral-200 hover:border-[#123B25] bg-white text-left transition-colors flex items-center justify-between"
            >
              <div>
                <span className="text-xs font-semibold text-[#123B25]">✦ Upload Video Ad</span>
                <p className="text-[11px] text-neutral-500">MP4 / WEBM promotional video</p>
              </div>
              <Film className="w-4 h-4 text-[#8C6D1F]" />
            </button>

            <button
              type="button"
              onClick={() => handleOpenCreate('upcoming_product', 'image')}
              className="p-4 rounded-xl border border-neutral-200 hover:border-[#123B25] bg-white text-left transition-colors flex items-center justify-between"
            >
              <div>
                <span className="text-xs font-semibold text-[#123B25]">✦ Upcoming Announcement</span>
                <p className="text-[11px] text-neutral-500">Teaser launch date &amp; waitlist</p>
              </div>
              <Sparkles className="w-4 h-4 text-[#8C6D1F]" />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 2: IMAGE SLIDESHOW MANAGER */}
      {/* ========================================================================= */}
      {activeTab === 'slideshow' && (
        <div className="bg-white p-6 rounded-2xl border border-[#123B25]/15 space-y-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-100 pb-4">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                Promotional Image Slideshow Manager
              </h3>
              <p className="text-xs text-neutral-500">
                Manage promotional poster slides, reorder display order, and configure transitions.
              </p>
            </div>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => handleOpenCreate('special_offer', 'image')}
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4 text-[#DFC784]" />
                <span>Add Promotional Slide</span>
              </button>
            )}
          </div>

          <div className="space-y-4">
            {homepageCampaigns
              .filter((c) => c.mediaType === 'image' || c.mediaType === 'slideshow')
              .map((camp, index) => (
                <div
                  key={camp.id}
                  className="p-5 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15 flex flex-col md:flex-row gap-5 items-start md:items-center justify-between"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-24 h-24 rounded-xl overflow-hidden bg-white border border-neutral-200 shrink-0 relative">
                      {camp.imageUrl ? (
                        <img src={camp.imageUrl} alt={camp.title} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-neutral-400">
                          <ImageIcon className="w-6 h-6" />
                        </div>
                      )}
                      <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded text-[10px] bg-black/60 text-white font-mono">
                        #{index + 1}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#123B25]/10 text-[#123B25] uppercase">
                          {camp.campaignType.replace('_', ' ')}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            camp.status === 'published'
                              ? 'bg-emerald-100 text-emerald-800'
                              : camp.status === 'scheduled'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-neutral-100 text-neutral-700'
                          }`}
                        >
                          {camp.status.toUpperCase()}
                        </span>
                      </div>
                      <h4 className="font-serif font-semibold text-base text-[#123B25]">{camp.title}</h4>
                      <p className="text-xs text-neutral-600 line-clamp-1">{camp.description}</p>
                      <div className="text-[11px] text-neutral-500 flex items-center gap-3 pt-1">
                        <span>Badge: <strong>{camp.offerLabel || 'None'}</strong></span>
                        <span>CTA: <strong>{camp.ctaText}</strong> ({camp.ctaUrl})</span>
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    {isSuperAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleMoveCampaign(index, 'up')}
                          disabled={index === 0}
                          title="Move Up"
                          className="p-2 bg-white hover:bg-neutral-100 disabled:opacity-40 rounded-lg border border-neutral-200"
                        >
                          <ArrowUp className="w-4 h-4 text-neutral-700" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveCampaign(index, 'down')}
                          disabled={index === homepageCampaigns.length - 1}
                          title="Move Down"
                          className="p-2 bg-white hover:bg-neutral-100 disabled:opacity-40 rounded-lg border border-neutral-200"
                        >
                          <ArrowDown className="w-4 h-4 text-neutral-700" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(camp)}
                          className="px-3 py-2 bg-white hover:bg-neutral-100 text-neutral-700 text-xs font-semibold rounded-lg border border-neutral-200 inline-flex items-center gap-1.5"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        {camp.status === 'published' ? (
                          <button
                            type="button"
                            onClick={() => handlePauseCampaign(camp)}
                            className="px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold rounded-lg border border-amber-200"
                          >
                            Pause
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handlePublishNow(camp)}
                            className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold rounded-lg border border-emerald-200"
                          >
                            Publish Now
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(camp.id)}
                          className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                          title="Delete Slide"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 3: VIDEO ADVERTISEMENT MANAGER */}
      {/* ========================================================================= */}
      {activeTab === 'video' && (
        <div className="bg-white p-6 rounded-2xl border border-[#123B25]/15 space-y-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-100 pb-4">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                Promotional Video Advertisement Manager
              </h3>
              <p className="text-xs text-neutral-500">
                Upload or link an MP4/WEBM promotional skincare video with muted autoplay and controls.
              </p>
            </div>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => handleOpenCreate('brand_awareness', 'video')}
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4 text-[#DFC784]" />
                <span>Create Video Ad</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {homepageCampaigns
              .filter((c) => c.mediaType === 'video')
              .map((camp) => (
                <div key={camp.id} className="p-5 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15 space-y-4">
                  <div className="relative rounded-xl overflow-hidden bg-black aspect-video flex items-center justify-center">
                    {camp.videoUrl ? (
                      <video
                        src={camp.videoUrl}
                        poster={camp.posterUrl || camp.imageUrl}
                        controls
                        muted
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-neutral-500 flex flex-col items-center gap-2">
                        <Video className="w-8 h-8" />
                        <span className="text-xs">No video URL provided</span>
                      </div>
                    )}
                    <span className="absolute top-2 right-2 px-2 py-0.5 rounded text-[10px] font-semibold bg-black/75 text-white">
                      {camp.status.toUpperCase()}
                    </span>
                  </div>

                  <div>
                    <h4 className="font-serif font-semibold text-base text-[#123B25]">{camp.title}</h4>
                    <p className="text-xs text-neutral-600 mt-0.5">{camp.description}</p>
                    <div className="text-[11px] text-neutral-500 mt-2 flex flex-wrap gap-2">
                      <span className="px-2 py-0.5 bg-white rounded border border-neutral-200">
                        Autoplay: {camp.videoSettings?.autoplay ? 'Muted' : 'Disabled'}
                      </span>
                      <span className="px-2 py-0.5 bg-white rounded border border-neutral-200">
                        Loop: {camp.videoSettings?.loop ? 'Enabled' : 'Disabled'}
                      </span>
                      <span className="px-2 py-0.5 bg-white rounded border border-neutral-200">
                        Controls: {camp.videoSettings?.showControls ? 'Visible' : 'Hidden'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[#123B25]/10">
                    <span className="text-xs text-neutral-500">
                      CTA: <strong>{camp.ctaText}</strong>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(camp)}
                        className="px-3 py-1.5 bg-white hover:bg-neutral-100 text-neutral-700 text-xs font-semibold rounded-lg border border-neutral-200 inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      {camp.status === 'published' ? (
                        <button
                          type="button"
                          onClick={() => handlePauseCampaign(camp)}
                          className="px-3 py-1.5 bg-amber-50 text-amber-800 text-xs font-semibold rounded-lg border border-amber-200"
                        >
                          Pause
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handlePublishNow(camp)}
                          className="px-3 py-1.5 bg-emerald-50 text-emerald-800 text-xs font-semibold rounded-lg border border-emerald-200"
                        >
                          Publish
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDelete(camp.id)}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 4: PROMOTIONAL CAMPAIGN MANAGER */}
      {/* ========================================================================= */}
      {activeTab === 'campaigns' && (
        <div className="bg-white p-6 rounded-2xl border border-[#123B25]/15 space-y-6 shadow-sm">
          {/* Filters & Search */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 border-b border-neutral-100 pb-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search campaigns..."
                  className="pl-9 pr-3 py-1.5 text-xs bg-neutral-50 border border-neutral-200 rounded-lg focus:outline-none focus:border-[#C5A34A]"
                />
              </div>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="px-3 py-1.5 text-xs bg-neutral-50 border border-neutral-200 rounded-lg"
              >
                <option value="all">All Campaign Types</option>
                <option value="special_offer">Special Offers</option>
                <option value="new_arrival">New Arrivals</option>
                <option value="best_seller">Best Sellers</option>
                <option value="product_highlight">Product Highlights</option>
                <option value="customer_review">Customer Reviews</option>
                <option value="upcoming_product">Upcoming Products</option>
                <option value="seasonal">Seasonal Campaigns</option>
                <option value="brand_awareness">Brand Awareness</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 text-xs bg-neutral-50 border border-neutral-200 rounded-lg"
              >
                <option value="all">All Statuses</option>
                <option value="published">Published</option>
                <option value="scheduled">Scheduled</option>
                <option value="draft">Draft</option>
                <option value="paused">Paused</option>
                <option value="expired">Expired</option>
              </select>
            </div>

            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => handleOpenCreate()}
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] inline-flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4 text-[#DFC784]" />
                <span>Create Campaign</span>
              </button>
            )}
          </div>

          {/* Campaign Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAF7F0] text-[#123B25] font-serif border-b border-[#123B25]/10">
                <tr>
                  <th className="py-3 px-3">Order</th>
                  <th className="py-3 px-3">Creative</th>
                  <th className="py-3 px-3">Campaign Name &amp; Title</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3">Schedule</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {filteredCampaigns.map((camp, index) => (
                  <tr key={camp.id} className="hover:bg-neutral-50/80 transition-colors">
                    <td className="py-3 px-3 font-mono text-neutral-500">#{index + 1}</td>
                    <td className="py-3 px-3">
                      <div className="w-12 h-12 rounded-lg overflow-hidden bg-neutral-100 border border-neutral-200 shrink-0">
                        {camp.mediaType === 'video' ? (
                          <div className="w-full h-full bg-neutral-800 text-white flex items-center justify-center">
                            <Video className="w-4 h-4" />
                          </div>
                        ) : (
                          <img
                            src={camp.imageUrl || camp.posterUrl}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#123B25] text-sm">{camp.campaignName}</div>
                      <div className="text-neutral-600 line-clamp-1">{camp.title}</div>
                    </td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#123B25]/10 text-[#123B25]">
                        {camp.campaignType.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-neutral-600">
                      {camp.startDate ? (
                        <span>
                          {camp.startDate} {camp.endDate ? `→ ${camp.endDate}` : ''}
                        </span>
                      ) : (
                        <span className="text-neutral-400">Always Active</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          camp.status === 'published'
                            ? 'bg-emerald-100 text-emerald-800'
                            : camp.status === 'scheduled'
                            ? 'bg-amber-100 text-amber-800'
                            : camp.status === 'paused'
                            ? 'bg-orange-100 text-orange-800'
                            : 'bg-neutral-100 text-neutral-700'
                        }`}
                      >
                        {camp.status.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(camp)}
                          className="p-1 text-neutral-600 hover:text-[#123B25] rounded hover:bg-neutral-100"
                          title="Edit"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {camp.status === 'published' ? (
                          <button
                            type="button"
                            onClick={() => handlePauseCampaign(camp)}
                            className="px-2 py-1 text-[11px] bg-amber-50 text-amber-800 rounded hover:bg-amber-100 font-medium"
                          >
                            Pause
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handlePublishNow(camp)}
                            className="px-2 py-1 text-[11px] bg-emerald-50 text-emerald-800 rounded hover:bg-emerald-100 font-medium"
                          >
                            Publish
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(camp.id)}
                          className="p-1 text-red-600 hover:bg-red-50 rounded"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 5: PRODUCT HIGHLIGHTS */}
      {/* ========================================================================= */}
      {activeTab === 'highlights' && (
        <div className="bg-white p-6 rounded-2xl border border-[#123B25]/15 space-y-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-100 pb-4">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                Inventory Product Highlights
              </h3>
              <p className="text-xs text-neutral-500">
                Select an existing product from your catalog to spotlight on the homepage with authentic pricing and link.
              </p>
            </div>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => handleOpenCreate('product_highlight', 'image')}
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4 text-[#DFC784]" />
                <span>Create Product Spotlight</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            {homepageCampaigns
              .filter((c) => c.campaignType === 'product_highlight')
              .map((camp) => (
                <div key={camp.id} className="p-5 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15 space-y-3">
                  <div className="w-full h-44 rounded-xl overflow-hidden bg-white border border-neutral-200">
                    <img src={camp.imageUrl} alt="" className="w-full h-full object-cover" />
                  </div>
                  <div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#8C6D1F]/15 text-[#8C6D1F]">
                      {camp.discountText || 'Spotlight Product'}
                    </span>
                    <h4 className="font-serif font-semibold text-sm text-[#123B25] mt-1">{camp.title}</h4>
                    <p className="text-xs text-neutral-600 line-clamp-2 mt-0.5">{camp.description}</p>
                  </div>
                  <div className="pt-2 flex items-center justify-between border-t border-[#123B25]/10">
                    <span className="text-xs font-semibold text-emerald-800">{camp.status.toUpperCase()}</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(camp)}
                        className="px-2.5 py-1 bg-white border border-neutral-200 text-xs font-semibold rounded hover:bg-neutral-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(camp.id)}
                        className="p-1 text-red-600 hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 6: CUSTOMER REVIEW HIGHLIGHTS */}
      {/* ========================================================================= */}
      {activeTab === 'reviews' && (
        <div className="bg-white p-6 rounded-2xl border border-[#123B25]/15 space-y-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-100 pb-4">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                Customer Review Testimonial Highlights
              </h3>
              <p className="text-xs text-neutral-500">
                Display genuine verified customer feedback, patron ratings, and approved photos on the hero advertising area.
              </p>
            </div>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => handleOpenCreate('customer_review', 'image')}
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4 text-[#DFC784]" />
                <span>Add Review Highlight</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {homepageCampaigns
              .filter((c) => c.campaignType === 'customer_review')
              .map((camp) => (
                <div key={camp.id} className="p-5 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15 space-y-4">
                  <div className="flex items-center gap-3">
                    <img
                      src={camp.customerReview?.reviewerAvatar || camp.imageUrl}
                      alt=""
                      className="w-12 h-12 rounded-full object-cover border border-[#123B25]/20"
                    />
                    <div>
                      <div className="font-serif font-semibold text-sm text-[#123B25]">
                        {camp.customerReview?.reviewerName || 'Valued Patron'}
                      </div>
                      <div className="text-[11px] text-neutral-500">
                        {camp.customerReview?.reviewerLocation || 'Bangladesh'} · Verified Buyer
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 text-amber-500 text-xs">
                    {[...Array(camp.customerReview?.rating || 5)].map((_, i) => (
                      <Star key={i} className="w-3.5 h-3.5 fill-current" />
                    ))}
                  </div>

                  <blockquote className="text-xs text-[#252525]/80 italic leading-relaxed">
                    "{camp.customerReview?.comment || camp.description}"
                  </blockquote>

                  <div className="pt-2 flex items-center justify-between border-t border-[#123B25]/10 text-xs">
                    <span className="font-medium text-neutral-500">{camp.status.toUpperCase()}</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(camp)}
                        className="px-2.5 py-1 bg-white border border-neutral-200 text-xs font-semibold rounded hover:bg-neutral-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(camp.id)}
                        className="p-1 text-red-600 hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 7: UPCOMING PRODUCT ANNOUNCEMENTS */}
      {/* ========================================================================= */}
      {activeTab === 'upcoming' && (
        <div className="bg-white p-6 rounded-2xl border border-[#123B25]/15 space-y-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-100 pb-4">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                Upcoming Product Launch Announcements
              </h3>
              <p className="text-xs text-neutral-500">
                Generate pre-launch anticipation with countdowns, launch dates, and VIP waitlist CTAs.
              </p>
            </div>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => handleOpenCreate('upcoming_product', 'image')}
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4 text-[#DFC784]" />
                <span>Create Pre-Launch Teaser</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {homepageCampaigns
              .filter((c) => c.campaignType === 'upcoming_product')
              .map((camp) => (
                <div key={camp.id} className="p-5 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15 space-y-4">
                  <div className="w-full h-48 rounded-xl overflow-hidden bg-neutral-900 relative">
                    <img src={camp.imageUrl} alt="" className="w-full h-full object-cover opacity-85" />
                    <span className="absolute top-3 left-3 px-3 py-1 rounded-full text-xs font-semibold bg-[#8C6D1F] text-white">
                      {camp.upcomingProduct?.comingSoonLabel || 'Coming Soon'}
                    </span>
                    <span className="absolute bottom-3 right-3 px-3 py-1 rounded-lg text-xs font-mono bg-black/75 text-white">
                      Expected: {camp.upcomingProduct?.expectedLaunchDate || 'Spring 2027'}
                    </span>
                  </div>

                  <div>
                    <h4 className="font-serif font-semibold text-base text-[#123B25]">{camp.title}</h4>
                    <p className="text-xs text-neutral-600 mt-1">{camp.description}</p>
                  </div>

                  <div className="pt-2 flex items-center justify-between border-t border-[#123B25]/10 text-xs">
                    <span className="text-neutral-500">CTA: <strong>{camp.ctaText}</strong></span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(camp)}
                        className="px-2.5 py-1 bg-white border border-neutral-200 text-xs font-semibold rounded hover:bg-neutral-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(camp.id)}
                        className="p-1 text-red-600 hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 8: CAMPAIGN SCHEDULING SYSTEM */}
      {/* ========================================================================= */}
      {activeTab === 'scheduling' && (
        <div className="bg-white p-6 rounded-2xl border border-[#123B25]/15 space-y-6 shadow-sm">
          <div className="border-b border-neutral-100 pb-4">
            <h3 className="font-serif text-lg font-semibold text-[#123B25]">
              Campaign Scheduling &amp; Timed Publishing
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              Automate campaign appearance with start and end dates. Expired campaigns are automatically deactivated.
            </p>
          </div>

          <div className="space-y-4">
            {homepageCampaigns.map((camp) => (
              <div
                key={camp.id}
                className="p-4 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-serif font-semibold text-sm text-[#123B25]">{camp.campaignName}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-neutral-200 text-neutral-700">
                      Priority: {camp.priority.toUpperCase()}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-neutral-600">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-[#8C6D1F]" />
                      Start: {camp.startDate || 'Immediate'} {camp.startTime || ''}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#8C6D1F]" />
                      End: {camp.endDate || 'No expiration'} {camp.endTime || ''}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-semibold ${
                      camp.status === 'published'
                        ? 'bg-emerald-100 text-emerald-800'
                        : camp.status === 'scheduled'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-neutral-100 text-neutral-700'
                    }`}
                  >
                    {camp.status.toUpperCase()}
                  </span>

                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(camp)}
                      className="px-3 py-1.5 bg-white border border-neutral-200 text-xs font-semibold rounded-lg hover:bg-neutral-50"
                    >
                      Reschedule
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 9: HOMEPAGE LIVE PREVIEW */}
      {/* ========================================================================= */}
      {activeTab === 'preview' && (
        <div className="bg-white p-6 rounded-2xl border border-[#123B25]/15 space-y-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-100 pb-4">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                Real-Time Homepage Hero Simulation
              </h3>
              <p className="text-xs text-neutral-500 mt-0.5">
                Exact render of your active advertising campaigns in the right-side hero media area with desktop &amp; mobile testing.
              </p>
            </div>

            <div className="flex items-center gap-3">
              {/* Device Selector */}
              <div className="flex bg-[#123B25]/10 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 ${
                    previewDevice === 'desktop' ? 'bg-[#123B25] text-white' : 'text-[#123B25]/70'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>Desktop View</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 ${
                    previewDevice === 'mobile' ? 'bg-[#123B25] text-white' : 'text-[#123B25]/70'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Mobile View</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => navigate('/')}
                className="px-4 py-2 bg-[#FAF7F0] border border-[#123B25]/20 text-[#123B25] text-xs font-semibold rounded-xl hover:bg-[#F0EBDD] inline-flex items-center gap-2"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#8C6D1F]" />
                <span>Visit Storefront</span>
              </button>
            </div>
          </div>

          {/* Render Preview Frame */}
          {previewDevice === 'desktop' ? (
            <div className="bg-[#FAF7F0] rounded-2xl border border-[#123B25]/20 overflow-hidden shadow-xl">
              {/* Browser Bar */}
              <div className="bg-[#123B25]/10 px-4 py-2.5 border-b border-[#123B25]/15 flex items-center justify-between text-xs text-[#123B25]/70">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                  <span className="ml-3 font-mono text-[11px] bg-white px-3 py-0.5 rounded border border-[#123B25]/10 text-neutral-600">
                    https://orliva.com · Hero Section
                  </span>
                </div>
                <span className="text-[11px] text-[#8C6D1F] font-semibold">Desktop 1280px Simulation</span>
              </div>

              <div className="p-8 bg-white">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                  {/* Left Column (Always Untouched) */}
                  <div className="lg:col-span-5 space-y-4">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#123B25]/5 border border-[#123B25]/10 text-xs font-medium text-[#8C6D1F]">
                      <span>✦ Certified Serial Authenticity</span>
                    </div>
                    <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#123B25] leading-tight">
                      Discover Your Natural Beauty.
                    </h1>
                    <p className="text-xs sm:text-sm text-[#252525]/75 leading-relaxed">
                      Curated botanical skincare, dermatological sun care, and luxury international cosmetics — authenticated and delivered across Bangladesh.
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <span className="px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg shadow-sm">
                        Shop Now →
                      </span>
                      <span className="px-4 py-2.5 border border-[#123B25]/25 text-[#123B25] text-xs font-semibold rounded-lg">
                        Verify Authenticity
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-4 border-t border-[#123B25]/10 text-[10px] text-neutral-600">
                      <div><strong>100%</strong> Serial Reg.</div>
                      <div><strong>64</strong> Districts</div>
                      <div><strong>COD</strong> bKash / Nagad</div>
                    </div>
                  </div>

                  {/* Right Column (Dynamic Advertising Media Area) */}
                  <div className="lg:col-span-7">
                    <HomepageHeroMedia previewDevice="desktop" />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="max-w-[360px] mx-auto bg-neutral-900 p-4 rounded-[2.5rem] border-4 border-neutral-700 shadow-2xl space-y-3">
              <div className="w-24 h-3.5 bg-neutral-800 rounded-full mx-auto" />
              <div className="bg-[#FAF7F0] rounded-[1.8rem] overflow-hidden p-3.5 space-y-3">
                <div className="text-center space-y-1 pt-1">
                  <span className="text-[10px] font-semibold text-[#8C6D1F] uppercase tracking-wider">✦ Serial Authenticated</span>
                  <h3 className="font-serif text-sm font-semibold text-[#123B25] leading-snug">
                    Discover Your Natural Beauty.
                  </h3>
                </div>
                <div className="rounded-xl overflow-hidden shadow-sm">
                  <HomepageHeroMedia previewDevice="mobile" />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* CAMPAIGN EDITOR MODAL / DRAWER */}
      {/* ========================================================================= */}
      {isEditing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm no-print">
          <div className="bg-white rounded-2xl border border-[#123B25]/20 max-w-2xl w-full p-6 sm:p-8 space-y-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-4">
              <div>
                <span className="text-xs font-semibold tracking-wider text-[#8C6D1F] uppercase">Campaign Creator</span>
                <h3 className="font-serif text-xl font-semibold text-[#123B25] mt-0.5">
                  {editingCampaign.id ? 'Edit Advertising Campaign' : 'Create New Campaign'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="p-1.5 text-neutral-500 hover:bg-neutral-100 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              {/* Campaign Type & Media Type */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-neutral-700 mb-1">Campaign Type</label>
                  <select
                    value={editingCampaign.campaignType}
                    onChange={(e) =>
                      setEditingCampaign((prev) => ({
                        ...prev,
                        campaignType: e.target.value as CampaignType,
                      }))
                    }
                    className="w-full px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-lg text-xs"
                  >
                    <option value="special_offer">Special Offers</option>
                    <option value="new_arrival">New Arrivals</option>
                    <option value="best_seller">Best Sellers</option>
                    <option value="product_highlight">Product Highlight (from Catalog)</option>
                    <option value="customer_review">Customer Review Highlight</option>
                    <option value="upcoming_product">Upcoming Product Pre-Launch</option>
                    <option value="seasonal">Seasonal Campaign</option>
                    <option value="brand_awareness">Brand Awareness</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-neutral-700 mb-1">Media Format</label>
                  <select
                    value={editingCampaign.mediaType}
                    onChange={(e) =>
                      setEditingCampaign((prev) => ({
                        ...prev,
                        mediaType: e.target.value as CampaignMediaType,
                      }))
                    }
                    className="w-full px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-lg text-xs"
                  >
                    <option value="image">Promotional Image Poster</option>
                    <option value="video">Promotional Video</option>
                    <option value="slideshow">Multi-Image Slide</option>
                  </select>
                </div>
              </div>

              {/* Product Highlight Selector */}
              {editingCampaign.campaignType === 'product_highlight' && (
                <div className="p-4 rounded-xl bg-[#FAF7F0] border border-[#123B25]/20 space-y-2">
                  <label className="block font-semibold text-[#123B25]">
                    Link to Existing Catalog Product
                  </label>
                  <select
                    value={editingCampaign.productHighlight?.productId || ''}
                    onChange={(e) => handleSelectHighlightProduct(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-xs"
                  >
                    <option value="">-- Choose Product from Inventory --</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (৳{p.sellingPrice.toLocaleString()} · {p.category})
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-neutral-500">
                    Automatically pulls verified product image, price, and category link without duplicating records.
                  </p>
                </div>
              )}

              {/* Campaign Name & Main Title */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-neutral-700 mb-1">Campaign Internal Name</label>
                  <input
                    type="text"
                    value={editingCampaign.campaignName || ''}
                    onChange={(e) => setEditingCampaign((prev) => ({ ...prev, campaignName: e.target.value }))}
                    className="w-full px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-lg text-xs"
                    placeholder="e.g. Winter Hydration Promo 2026"
                  />
                </div>
                <div>
                  <label className="block font-medium text-neutral-700 mb-1">Public Main Heading</label>
                  <input
                    type="text"
                    value={editingCampaign.title || ''}
                    onChange={(e) => setEditingCampaign((prev) => ({ ...prev, title: e.target.value }))}
                    className="w-full px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-lg text-xs font-serif"
                    placeholder="e.g. Discover Your Natural Glow"
                  />
                </div>
              </div>

              {/* Short Description */}
              <div>
                <label className="block font-medium text-neutral-700 mb-1">Short Description</label>
                <textarea
                  rows={2}
                  value={editingCampaign.description || ''}
                  onChange={(e) => setEditingCampaign((prev) => ({ ...prev, description: e.target.value }))}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-lg text-xs"
                  placeholder="e.g. Cold-pressed botanical actives distilled for radiant cellular renewal."
                />
              </div>

              {/* Media Upload Area */}
              {editingCampaign.mediaType === 'video' ? (
                <div className="space-y-3 p-4 rounded-xl bg-neutral-50 border border-neutral-200">
                  <label className="block font-semibold text-neutral-800">Promotional Video</label>
                  {videoError && <p className="text-xs text-red-600">{videoError}</p>}

                  <div className="flex flex-col sm:flex-row gap-3">
                    <label className="cursor-pointer px-4 py-2 bg-[#123B25] text-white text-xs font-semibold rounded-lg hover:bg-[#0B2618] inline-flex items-center gap-2 shrink-0">
                      {videoUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                      <span>{videoUploading ? `Uploading (${videoProgress}%)` : 'Upload Video File'}</span>
                      <input
                        type="file"
                        accept="video/mp4,video/webm"
                        onChange={(e) => handleVideoUpload(e, editingCampaign.id || 'hero')}
                        disabled={videoUploading}
                        className="hidden"
                      />
                    </label>
                    <input
                      type="url"
                      value={editingCampaign.videoUrl || ''}
                      onChange={(e) => setEditingCampaign((prev) => ({ ...prev, videoUrl: e.target.value }))}
                      className="flex-1 px-3 py-2 bg-white border border-neutral-300 rounded-lg text-xs font-mono"
                      placeholder="Or enter direct video URL: https://...mp4"
                    />
                  </div>

                  <ImageUploader
                    label="Video Poster / Thumbnail Image"
                    value={editingCampaign.posterUrl || ''}
                    onChange={(url) => setEditingCampaign((prev) => ({ ...prev, posterUrl: url }))}
                    helperText="High-resolution poster displayed before video playback starts."
                  />
                </div>
              ) : (
                <div>
                  <ImageUploader
                    label="Promotional Poster Image"
                    value={editingCampaign.imageUrl || ''}
                    onChange={(url) => setEditingCampaign((prev) => ({ ...prev, imageUrl: url }))}
                    helperText="Upload JPG, PNG, or WEBP promotional poster (up to 5MB)."
                  />
                </div>
              )}

              {/* Offer Badge & CTA Links */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-medium text-neutral-700 mb-1">Offer Label Badge</label>
                  <input
                    type="text"
                    value={editingCampaign.offerLabel || ''}
                    onChange={(e) => setEditingCampaign((prev) => ({ ...prev, offerLabel: e.target.value }))}
                    className="w-full px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-lg text-xs"
                    placeholder="Seasonal Edit"
                  />
                </div>
                <div>
                  <label className="block font-medium text-neutral-700 mb-1">Discount Tag (Optional)</label>
                  <input
                    type="text"
                    value={editingCampaign.discountText || ''}
                    onChange={(e) => setEditingCampaign((prev) => ({ ...prev, discountText: e.target.value }))}
                    className="w-full px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-lg text-xs"
                    placeholder="Up to 20% Off"
                  />
                </div>
                <div>
                  <label className="block font-medium text-neutral-700 mb-1">Button Text</label>
                  <input
                    type="text"
                    value={editingCampaign.ctaText || ''}
                    onChange={(e) => setEditingCampaign((prev) => ({ ...prev, ctaText: e.target.value }))}
                    className="w-full px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-lg text-xs"
                    placeholder="Shop Now"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-neutral-700 mb-1">CTA Destination URL</label>
                <input
                  type="text"
                  value={editingCampaign.ctaUrl || ''}
                  onChange={(e) => setEditingCampaign((prev) => ({ ...prev, ctaUrl: e.target.value }))}
                  className="w-full px-3 py-2 bg-neutral-50 border border-neutral-300 rounded-lg text-xs font-mono"
                  placeholder="/shop or /verify-product"
                />
              </div>

              {/* Scheduling Settings */}
              <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-3">
                <h4 className="font-semibold text-neutral-800">Schedule &amp; Priority</h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] text-neutral-600 mb-1">Start Date</label>
                    <input
                      type="date"
                      value={editingCampaign.startDate || ''}
                      onChange={(e) => setEditingCampaign((prev) => ({ ...prev, startDate: e.target.value }))}
                      className="w-full px-2 py-1.5 bg-white border border-neutral-300 rounded text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-neutral-600 mb-1">End Date</label>
                    <input
                      type="date"
                      value={editingCampaign.endDate || ''}
                      onChange={(e) => setEditingCampaign((prev) => ({ ...prev, endDate: e.target.value }))}
                      className="w-full px-2 py-1.5 bg-white border border-neutral-300 rounded text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-neutral-600 mb-1">Priority</label>
                    <select
                      value={editingCampaign.priority || 'normal'}
                      onChange={(e) =>
                        setEditingCampaign((prev) => ({
                          ...prev,
                          priority: e.target.value as CampaignPriority,
                        }))
                      }
                      className="w-full px-2 py-1.5 bg-white border border-neutral-300 rounded text-xs"
                    >
                      <option value="high">High Priority</option>
                      <option value="normal">Normal Priority</option>
                      <option value="low">Low Priority</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-neutral-600 mb-1">Display Order</label>
                    <input
                      type="number"
                      min={1}
                      value={editingCampaign.displayOrder || 1}
                      onChange={(e) =>
                        setEditingCampaign((prev) => ({
                          ...prev,
                          displayOrder: Number(e.target.value),
                        }))
                      }
                      className="w-full px-2 py-1.5 bg-white border border-neutral-300 rounded text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-neutral-200">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="w-full sm:w-auto px-4 py-2 border border-neutral-300 text-xs font-semibold rounded-lg hover:bg-neutral-50"
              >
                Cancel
              </button>

              <div className="flex items-center gap-3 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => handleSaveCampaign('draft')}
                  className="flex-1 sm:flex-initial px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-xs font-semibold rounded-lg"
                >
                  Save as Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveCampaign('scheduled')}
                  className="flex-1 sm:flex-initial px-4 py-2 bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-900 text-xs font-semibold rounded-lg"
                >
                  Schedule Campaign
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveCampaign('published')}
                  className="flex-1 sm:flex-initial px-5 py-2 bg-[#123B25] hover:bg-[#0B2618] text-[#FAF7F0] text-xs font-semibold rounded-lg shadow-sm"
                >
                  Publish Now
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
