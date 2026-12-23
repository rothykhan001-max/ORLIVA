import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit2,
  Loader2,
  Plus,
  QrCode,
  Search,
  Sparkles,
  Star,
  Trash2,
  TrendingUp,
  Wand2,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { independentFetch, readCsrfCookie } from '../../lib/independentApi';
import { IMAGES } from '../../data/seedData';
import type { Product, ProductVariant } from '../../types/orliva';
import {
  ImageUploader,
  isLegacyLocalMediaPath,
  type UploadedImageMeta,
} from '../../components/ImageUploader';
import { ProductTranslationEditor } from '../../components/admin/ProductTranslationEditor';
import { DataPagination } from '../../components/admin/DataPagination';
import { formatBDT } from '../../utils/commerce';
import {
  getProductTitleBn,
  getProductTitleEn,
  matchesMultilingualSearch,
  normalizeProductRecord,
} from '../../utils/productLocalization';
import type { AdminModuleId } from './adminMenuConfig';

interface AdminProductsProps {
  activeSubmenu?: string;
  onNavigateModule?: (mod: AdminModuleId, sub?: string) => void;
}

interface AiAssistantResult {
  title: string;
  brand: string;
  categorySuggestion: string;
  shortDescription: string;
  description: string;
  features: string;
  tags: string[];
  seoTitle: string;
  seoDescription: string;
  modelUsed?: string;
}

function createEmptyDraft(defaultCategory: string, defaultSupplier: string): Product {
  const nowIso = new Date().toISOString();
  return {
    id: `prod-${Date.now()}`,
    sku: '',
    barcode: '',
    name: '',
    nameBn: '',
    nameI18n: { en: '', bn: '' },
    title: '',
    titleBn: '',
    titleI18n: { en: '', bn: '' },
    tags: [],
    tagsBn: [],
    tagsI18n: { en: [], bn: [] },
    productType: '',
    brand: 'ORLIVA Botanics',
    category: defaultCategory || 'Skincare',
    regularPrice: 1950,
    sellingPrice: 1650,
    discountPrice: undefined,
    purchasePrice: 800,
    currentStock: 15,
    minStockAlert: 5,
    variants: [],
    supplierName: defaultSupplier || 'Seoul Derm Global Ltd.',
    batchNumber: `ORL-B${new Date().getFullYear().toString().slice(-2)}12`,
    manufacturingDate: nowIso.slice(0, 10),
    expiryDate: '2028-06-30',
    imageUrl: '',
    gallery: [],
    shortDescription: '',
    shortDescriptionBn: '',
    shortDescriptionI18n: { en: '', bn: '' },
    description: '',
    descriptionBn: '',
    descriptionI18n: { en: '', bn: '' },
    ingredients: '',
    ingredientsBn: '',
    ingredientsI18n: { en: '', bn: '' },
    benefits: '',
    benefitsBn: '',
    benefitsI18n: { en: '', bn: '' },
    benefitsList: { en: [], bn: [] },
    howToUse: '',
    howToUseBn: '',
    importantNotes: '',
    importantNotesBn: '',
    importantNotesI18n: { en: '', bn: '' },
    usageInstructions: {
      en: { howToUse: '', whenToUse: '', recommendedFrequency: '', importantNotes: '' },
      bn: { howToUse: '', whenToUse: '', recommendedFrequency: '', importantNotes: '' },
    },
    suitability: {
      skinType: '',
      skinTypeBn: '',
      hairType: '',
      hairTypeBn: '',
      purpose: '',
      purposeBn: '',
      texture: '',
      textureBn: '',
    },
    seoSummary: { en: '', bn: '' },
    translationStatus: 'not_translated',
    size: '50ml',
    countryOfOrigin: 'South Korea',
    rating: 5.0,
    reviewCount: 0,
    featured: false,
    bestSeller: false,
    newArrival: true,
    trending: false,
    seoTitle: '',
    seoDescription: '',
    slug: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export const AdminProducts: React.FC<AdminProductsProps> = ({
  activeSubmenu = 'all',
  onNavigateModule,
}) => {
  const {
    products,
    categories,
    suppliers,
    getProductStock,
    saveProduct,
    deleteProduct,
    activeAdminRole,
    firebaseUser,
    aiFeaturesEnabled,
    geminiConfigured,
    pushToast,
  } = useStore();

  const [viewTab, setViewTab] = useState<'list' | 'add' | 'ai_assistant'>('list');
  const [listFilter, setListFilter] = useState<'all' | 'featured' | 'best_selling' | 'new_arrivals' | 'out_of_stock'>('all');

  useEffect(() => {
    if (activeSubmenu === 'add') {
      setViewTab('add');
    } else if (activeSubmenu === 'ai_assistant') {
      setViewTab('ai_assistant');
    } else {
      setViewTab('list');
      if (
        activeSubmenu === 'featured' ||
        activeSubmenu === 'best_selling' ||
        activeSubmenu === 'new_arrivals' ||
        activeSubmenu === 'out_of_stock'
      ) {
        setListFilter(activeSubmenu);
      } else {
        setListFilter('all');
      }
    }
  }, [activeSubmenu]);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const availableCategoryNames = useMemo(
    () =>
      Array.from(
        new Set([
          ...categories.filter((c) => c.active !== false).map((c) => c.name),
          ...products.map((p) => p.category),
        ])
      ),
    [categories, products]
  );

  // Add / Edit Product State
  const [formKey, setFormKey] = useState(1);
  const [draft, setDraft] = useState<Product>(() =>
    createEmptyDraft(availableCategoryNames[0] || 'Skincare', suppliers[0]?.companyName || '')
  );
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [primaryImageUploading, setPrimaryImageUploading] = useState(false);
  const [galleryImageUploading, setGalleryImageUploading] = useState(false);
  const [savingImageRef, setSavingImageRef] = useState(false);
  const [formError, setFormError] = useState('');
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null);

  // AI Product Assistant State
  const [aiImageUrl, setAiImageUrl] = useState('');
  const [aiImageUploading, setAiImageUploading] = useState(false);
  const [aiNameHint, setAiNameHint] = useState('');
  const [aiBrandHint, setAiBrandHint] = useState('');
  const [aiCategoryHint, setAiCategoryHint] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiResult, setAiResult] = useState<AiAssistantResult | null>(null);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const av = getProductStock(p.id).availableStock;
      if (listFilter === 'featured' && !p.featured) return false;
      if (listFilter === 'best_selling' && !p.bestSeller) return false;
      if (listFilter === 'new_arrivals' && !p.newArrival) return false;
      if (listFilter === 'out_of_stock' && av > 0) return false;
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (searchQuery.trim() && !matchesMultilingualSearch(p, searchQuery)) return false;
      return true;
    });
  }, [products, getProductStock, listFilter, categoryFilter, searchQuery]);

  const paginatedProducts = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [filteredProducts, page, pageSize]);

  const openNewProductForm = () => {
    setEditingProductId(null);
    setPrimaryImageUploading(false);
    setGalleryImageUploading(false);
    setSavingImageRef(false);
    setDraft(createEmptyDraft(availableCategoryNames[0] || 'Skincare', suppliers[0]?.companyName || ''));
    setFormKey((k) => k + 1);
    setFormError('');
    setViewTab('add');
  };

  const openEditProductForm = (prod: Product) => {
    setEditingProductId(prod.id);
    setPrimaryImageUploading(false);
    setGalleryImageUploading(false);
    setSavingImageRef(false);
    setDraft(normalizeProductRecord({ ...prod }));
    setFormKey((k) => k + 1);
    setFormError('');
    setViewTab('add');
  };

  /**
   * Implements strict Upload -> Wait -> Retrieve Storage Reference -> Save in Firestore -> Enable AI Research
   * sequence while preserving all existing product fields untouched.
   */
  const handlePrimaryImageUploaded = async (meta: UploadedImageMeta) => {
    setDraft((prev) => ({
      ...prev,
      imageUrl: meta.url,
      mainImageUrl: meta.url.startsWith('data:') ? undefined : meta.url,
      imageStoragePath: meta.storagePath,
      imageUpdatedAt: meta.updatedAt,
      updatedAt: meta.updatedAt,
    }));

    if (editingProductId) {
      const existingSaved = products.find((p) => p.id === editingProductId);
      if (existingSaved && existingSaved.name.trim().length >= 2 && existingSaved.sku.trim().length >= 2) {
        setSavingImageRef(true);
        try {
          const persistedRecord: Product = {
            ...existingSaved,
            imageUrl: meta.url,
            mainImageUrl: meta.url.startsWith('data:') ? undefined : meta.url,
            imageStoragePath: meta.storagePath,
            imageUpdatedAt: meta.updatedAt,
            updatedAt: meta.updatedAt,
          };
          const res = await saveProduct(persistedRecord);
          if (res.ok) {
            pushToast(
              meta.provider === 'firebase_storage'
                ? 'Product image uploaded to Firebase Storage & saved to Firestore.'
                : 'Product image saved permanently to cloud storage & synced to Firestore.',
              'success'
            );
          }
        } finally {
          setSavingImageRef(false);
        }
      }
    }
  };

  const handleGalleryImagesUploaded = async (_items: UploadedImageMeta[], allUrls: string[]) => {
    const nowIso = new Date().toISOString();
    setDraft((prev) => ({
      ...prev,
      gallery: allUrls,
      galleryImageUrls: allUrls.filter((u) => !u.startsWith('data:')),
      imageUpdatedAt: nowIso,
      updatedAt: nowIso,
    }));

    if (editingProductId) {
      const existingSaved = products.find((p) => p.id === editingProductId);
      if (existingSaved && existingSaved.name.trim().length >= 2 && existingSaved.sku.trim().length >= 2) {
        setSavingImageRef(true);
        try {
          await saveProduct({
            ...existingSaved,
            gallery: allUrls,
            galleryImageUrls: allUrls.filter((u) => !u.startsWith('data:')),
            imageUpdatedAt: nowIso,
            updatedAt: nowIso,
          });
        } finally {
          setSavingImageRef(false);
        }
      }
    }
  };

  const addVariantRow = () => {
    const nextVar: ProductVariant = {
      id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      size: '',
      color: '',
      sku: draft.sku ? `${draft.sku}-${(draft.variants?.length || 0) + 1}` : '',
      stock: 5,
      priceOverride: undefined,
    };
    setDraft((prev) => ({
      ...prev,
      variants: [...(prev.variants || []), nextVar],
    }));
  };

  const updateVariantRow = (id: string, patch: Partial<ProductVariant>) => {
    setDraft((prev) => ({
      ...prev,
      variants: (prev.variants || []).map((v) => (v.id === id ? { ...v, ...patch } : v)),
    }));
  };

  const removeVariantRow = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      variants: (prev.variants || []).filter((v) => v.id !== id),
    }));
  };

  const handleSaveProductForm = async (overrideDraft?: Product) => {
    const active = overrideDraft || draft;
    setFormError('');
    const cleanName = active.name.trim();
    const cleanSku = active.sku.trim().toUpperCase();
    if (cleanName.length < 2 || !cleanSku) {
      setFormError('Product Name (English) and SKU are required.');
      return;
    }

    const nowIso = new Date().toISOString();
    const primaryImg = active.imageUrl.trim() || IMAGES.serum;
    const gallery = active.gallery && active.gallery.length > 0 ? active.gallery : [primaryImg];

    const record: Product = normalizeProductRecord({
      ...active,
      id: editingProductId || active.id || `prod-${Date.now()}`,
      sku: cleanSku,
      barcode: active.barcode.trim() || `8941100${Math.floor(100000 + Math.random() * 899999)}`,
      name: cleanName,
      nameI18n: { en: cleanName, bn: (active.nameBn || '').trim() },
      title: getProductTitleEn(active),
      titleBn: getProductTitleBn(active),
      titleI18n: { en: getProductTitleEn(active), bn: getProductTitleBn(active) },
      discountPrice:
        active.discountPrice && active.discountPrice > 0 && active.discountPrice < active.sellingPrice
          ? active.discountPrice
          : undefined,
      imageUrl: primaryImg,
      gallery,
      seoTitle: active.seoTitle?.trim() || `${cleanName} | ORLIVA Bangladesh`,
      seoDescription:
        active.seoDescription?.trim() ||
        active.shortDescription?.trim() ||
        `Shop authentic ${cleanName} at ORLIVA.`,
      slug:
        active.slug?.trim() ||
        cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
        cleanSku.toLowerCase(),
      updatedAt: nowIso,
      createdAt: editingProductId ? active.createdAt : nowIso,
    });

    setSavingProduct(true);
    try {
      const res = await saveProduct(record);
      if (!res.ok) {
        setFormError(res.error || 'Could not save product.');
        return;
      }
      setEditingProductId(null);
      setViewTab('list');
    } finally {
      setSavingProduct(false);
    }
  };

  const toggleProductFlag = async (
    prod: Product,
    flag: 'featured' | 'bestSeller' | 'newArrival'
  ) => {
    await saveProduct({
      ...prod,
      [flag]: !prod[flag],
      updatedAt: new Date().toISOString(),
    });
  };

  const handleRunAiAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiError('');
    if (!aiImageUrl.trim() && !aiNameHint.trim()) {
      setAiError('Upload a product image or provide a product name hint first.');
      return;
    }
    if (!aiFeaturesEnabled || !geminiConfigured) {
      setAiError(
        !aiFeaturesEnabled
          ? 'Gemini AI is disabled in Settings → Gemini AI Configuration. Manual product creation remains active.'
          : 'Gemini API key is not configured. Set GEMINI_API_KEY in server .env or configure it in Settings → Gemini AI Configuration. Manual product creation remains active.'
      );
      return;
    }
    setAiLoading(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const csrf = readCsrfCookie();
      if (csrf) headers['X-CSRF-Token'] = csrf;
      try {
        const token = firebaseUser && typeof firebaseUser.getIdToken === 'function' ? await firebaseUser.getIdToken() : '';
        if (token) headers.Authorization = `Bearer ${token}`;
      } catch {
        // Non-blocking
      }
      const resp = await independentFetch('/api/ai/product-assistant', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          imageUrl: aiImageUrl.trim(),
          productNameHint: aiNameHint.trim(),
          brandHint: aiBrandHint.trim(),
          categoryHint: aiCategoryHint.trim(),
          availableCategories: availableCategoryNames,
        }),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: AiAssistantResult;
        error?: string;
      };
      if (!resp.ok || !json.ok || !json.data) {
        setAiError(json.error || 'AI assistant failed to analyze product.');
        return;
      }
      setAiResult(json.data);
      pushToast('AI product listing generated! Review or click Create Product.');
    } catch {
      setAiError('Network error while contacting AI Product Assistant.');
    } finally {
      setAiLoading(false);
    }
  };

  const applyAiResultToNewProduct = () => {
    if (!aiResult) return;
    const base = createEmptyDraft(aiResult.categorySuggestion, suppliers[0]?.companyName || '');
    const skuSeed = aiResult.title
      .replace(/[^A-Za-z0-9 ]/g, '')
      .split(/\s+/)
      .slice(0, 3)
      .map((w) => w.slice(0, 3).toUpperCase())
      .join('-');
    setEditingProductId(null);
    setDraft({
      ...base,
      name: aiResult.title,
      title: aiResult.title,
      brand: aiResult.brand || 'ORLIVA Botanics',
      category: availableCategoryNames.includes(aiResult.categorySuggestion)
        ? aiResult.categorySuggestion
        : availableCategoryNames[0] || 'Skincare',
      sku: `ORL-${skuSeed || 'NEW'}-${String(Date.now()).slice(-3)}`,
      imageUrl: aiImageUrl || '',
      gallery: aiImageUrl ? [aiImageUrl] : [],
      shortDescription: aiResult.shortDescription,
      description: aiResult.description,
      benefits: aiResult.features,
      tags: aiResult.tags || [],
      seoTitle: aiResult.seoTitle,
      seoDescription: aiResult.seoDescription,
    });
    setFormKey((k) => k + 1);
    setViewTab('add');
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all', label: `All Products (${products.length})`, tab: 'list' as const },
            { id: 'add', label: editingProductId ? 'Edit Product' : 'Add Product', tab: 'add' as const },
            { id: 'featured', label: 'Featured', tab: 'list' as const },
            { id: 'best_selling', label: 'Best Selling', tab: 'list' as const },
            { id: 'new_arrivals', label: 'New Arrivals', tab: 'list' as const },
            { id: 'out_of_stock', label: 'Out of Stock', tab: 'list' as const },
            { id: 'ai_assistant', label: 'AI Product Assistant', tab: 'ai_assistant' as const },
          ].map((btn) => {
            const active =
              (btn.tab === 'add' && viewTab === 'add') ||
              (btn.tab === 'ai_assistant' && viewTab === 'ai_assistant') ||
              (btn.tab === 'list' && viewTab === 'list' && listFilter === btn.id);
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => {
                  if (btn.id === 'add' && !editingProductId) {
                    openNewProductForm();
                  } else if (btn.tab === 'ai_assistant') {
                    setViewTab('ai_assistant');
                  } else if (btn.tab === 'list') {
                    setViewTab('list');
                    setListFilter(btn.id as typeof listFilter);
                    setPage(1);
                  } else {
                    setViewTab('add');
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#123B25] text-[#FAF7F0]'
                    : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-[#FAF7F0]'
                }`}
              >
                {btn.id === 'ai_assistant' && <Sparkles className="w-3.5 h-3.5 text-[#C5A34A]" />}
                <span>{btn.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {onNavigateModule && (
            <button
              type="button"
              onClick={() => onNavigateModule('verification')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#123B25]/25 bg-white text-[#123B25] text-xs font-medium rounded-xl hover:bg-[#FAF7F0]"
            >
              <QrCode className="w-3.5 h-3.5 text-[#8C6D1F]" />
              <span>QR Serial Codes</span>
            </button>
          )}
          <button
            type="button"
            onClick={openNewProductForm}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-xl hover:bg-[#0B2618]"
          >
            <Plus className="w-3.5 h-3.5 text-[#DFC784]" />
            <span>Add Product</span>
          </button>
        </div>
      </div>

      {/* PRODUCT LISTING TABLE */}
      {viewTab === 'list' && (
        <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
          <div className="p-4 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search product name, Bengali title, SKU, or brand..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
            >
              <option value="all">All Categories</option>
              {availableCategoryNames.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4">Category &amp; Brand</th>
                  <th className="py-3 px-4 text-right">Pricing (BDT)</th>
                  <th className="py-3 px-4 text-right">Stock</th>
                  <th className="py-3 px-4">Merchandising Badges</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 tabular-nums">
                {paginatedProducts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-neutral-500">
                      No products match the selected filter.
                    </td>
                  </tr>
                ) : (
                  paginatedProducts.map((p) => {
                    const av = getProductStock(p.id).availableStock;
                    const hasDiscount = Boolean(p.discountPrice && p.discountPrice > 0 && p.discountPrice < p.sellingPrice);
                    return (
                      <tr key={p.id} className="hover:bg-neutral-50">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <img
                              src={p.imageUrl || IMAGES.serum}
                              alt={p.name}
                              className="w-11 h-11 rounded-lg object-cover border border-neutral-200 shrink-0"
                            />
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="font-semibold text-[#123B25] text-sm">{p.name}</p>
                                {isLegacyLocalMediaPath(p.imageUrl) && (
                                  <span
                                    className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-semibold"
                                    title="Legacy local image path — edit product to migrate or re-upload to cloud storage"
                                  >
                                    Re-upload Image
                                  </span>
                                )}
                              </div>
                              <p className="font-mono text-[11px] text-neutral-500">
                                SKU: {p.sku}
                                {p.variants && p.variants.length > 0 ? ` · ${p.variants.length} variants` : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-neutral-800">{p.category}</p>
                          <p className="text-[11px] text-neutral-500">{p.brand}</p>
                        </td>
                        <td className="py-3 px-4 text-right font-mono">
                          {hasDiscount ? (
                            <div>
                              <span className="font-bold text-emerald-700">{formatBDT(p.discountPrice!)}</span>
                              <span className="block text-[10px] text-neutral-400 line-through">
                                {formatBDT(p.sellingPrice)}
                              </span>
                            </div>
                          ) : (
                            <span className="font-semibold text-[#123B25]">{formatBDT(p.sellingPrice)}</span>
                          )}
                          <span className="block text-[10px] text-neutral-400">
                            Cost: {formatBDT(p.purchasePrice)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full font-mono font-semibold ${
                              av <= 0
                                ? 'bg-red-100 text-red-800'
                                : av <= p.minStockAlert
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {av} units
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap gap-1">
                            <button
                              type="button"
                              onClick={() => toggleProductFlag(p, 'featured')}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                p.featured
                                  ? 'bg-[#123B25] text-[#DFC784] border-[#123B25]'
                                  : 'bg-white text-neutral-500 border-neutral-200'
                              }`}
                            >
                              <Star className="w-2.5 h-2.5" />
                              Featured
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleProductFlag(p, 'bestSeller')}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                p.bestSeller
                                  ? 'bg-[#C5A34A] text-[#123B25] border-[#C5A34A]'
                                  : 'bg-white text-neutral-500 border-neutral-200'
                              }`}
                            >
                              <TrendingUp className="w-2.5 h-2.5" />
                              Best Seller
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleProductFlag(p, 'newArrival')}
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                p.newArrival
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-white text-neutral-500 border-neutral-200'
                              }`}
                            >
                              New
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditProductForm(p)}
                            className="p-1.5 text-neutral-600 hover:text-[#123B25]"
                            title="Edit product"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          {activeAdminRole === 'super_admin' && (
                            <button
                              type="button"
                              onClick={() => setDeletingProduct(p)}
                              className="p-1.5 text-neutral-400 hover:text-red-700"
                              title="Delete product"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <DataPagination
            totalItems={filteredProducts.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="products"
          />
        </div>
      )}

      {/* ADD / EDIT PRODUCT FORM */}
      {viewTab === 'add' && (
        <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 pb-4">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-[#123B25]">
                {editingProductId ? `Edit Product — ${draft.name}` : 'Add New Catalog Product'}
              </h2>
              <p className="text-xs text-neutral-500">
                Complete pricing, discount offers, variants, gallery images, SEO, and AI bilingual translation.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingProductId(null);
                  setViewTab('list');
                }}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Back to Catalog
              </button>
              <button
                type="button"
                disabled={savingProduct}
                onClick={() => handleSaveProductForm()}
                className="px-5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-60"
              >
                {savingProduct ? 'Saving...' : editingProductId ? 'Update Product' : 'Save Product'}
              </button>
            </div>
          </div>

          {formError && (
            <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
              {formError}
            </div>
          )}

          {/* Core Specs & Pricing */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="sm:col-span-2">
              <label className="block font-medium text-neutral-700 mb-1">Product Title (English) *</label>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value, title: e.target.value })}
                placeholder="e.g., Beauty of Joseon Glow Serum 30ml"
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-neutral-700 mb-1">SKU *</label>
              <input
                type="text"
                value={draft.sku}
                onChange={(e) => setDraft({ ...draft, sku: e.target.value.toUpperCase() })}
                placeholder="ORL-SER-001"
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-mono text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-neutral-700 mb-1">Brand *</label>
              <input
                type="text"
                value={draft.brand}
                onChange={(e) => setDraft({ ...draft, brand: e.target.value })}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block font-medium text-neutral-700 mb-1">Category *</label>
              <select
                value={draft.category}
                onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white text-sm"
              >
                {availableCategoryNames.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-neutral-700 mb-1">Regular / MRP Price (BDT)</label>
              <input
                type="number"
                min={0}
                value={draft.regularPrice}
                onChange={(e) => setDraft({ ...draft, regularPrice: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-mono text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-neutral-700 mb-1">Selling Price (BDT) *</label>
              <input
                type="number"
                min={0}
                value={draft.sellingPrice}
                onChange={(e) => setDraft({ ...draft, sellingPrice: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-mono text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-neutral-700 mb-1">Discount Offer Price (Optional)</label>
              <input
                type="number"
                min={0}
                value={draft.discountPrice ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    discountPrice: e.target.value === '' ? undefined : Number(e.target.value),
                  })
                }
                placeholder="Leave blank if no extra discount"
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-mono text-sm"
              />
            </div>

            <div>
              <label className="block font-medium text-neutral-700 mb-1">Purchase Cost (COGS)</label>
              <input
                type="number"
                min={0}
                value={draft.purchasePrice}
                onChange={(e) => setDraft({ ...draft, purchasePrice: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-mono text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-neutral-700 mb-1">Stock Quantity</label>
              <input
                type="number"
                min={0}
                value={draft.currentStock}
                onChange={(e) => setDraft({ ...draft, currentStock: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-mono text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-neutral-700 mb-1">Low Stock Alert Threshold</label>
              <input
                type="number"
                min={0}
                value={draft.minStockAlert}
                onChange={(e) => setDraft({ ...draft, minStockAlert: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-mono text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-neutral-700 mb-1">Size / Weight &amp; Origin</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={draft.size}
                  onChange={(e) => setDraft({ ...draft, size: e.target.value })}
                  placeholder="30ml"
                  className="px-2.5 py-2 border border-neutral-300 rounded-lg"
                />
                <input
                  type="text"
                  value={draft.countryOfOrigin}
                  onChange={(e) => setDraft({ ...draft, countryOfOrigin: e.target.value })}
                  placeholder="South Korea"
                  className="px-2.5 py-2 border border-neutral-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          {/* Merchandising Visibility Flags */}
          <div className="flex flex-wrap gap-6 bg-[#FAF7F0] border border-[#C5A34A]/35 rounded-xl p-4 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-[#123B25]">
              <input
                type="checkbox"
                checked={draft.featured}
                onChange={(e) => setDraft({ ...draft, featured: e.target.checked })}
              />
              <span>Featured Product</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-[#123B25]">
              <input
                type="checkbox"
                checked={draft.bestSeller}
                onChange={(e) => setDraft({ ...draft, bestSeller: e.target.checked })}
              />
              <span>Best Selling Product</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-[#123B25]">
              <input
                type="checkbox"
                checked={draft.newArrival}
                onChange={(e) => setDraft({ ...draft, newArrival: e.target.checked })}
              />
              <span>New Arrival</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-[#123B25]">
              <input
                type="checkbox"
                checked={draft.trending}
                onChange={(e) => setDraft({ ...draft, trending: e.target.checked })}
              />
              <span>Trending</span>
            </label>
          </div>

          {/* Product Variants Builder (Size / Shade / Price / Stock) */}
          <div className="border border-neutral-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[#123B25]">Variants (Size / Shade / Stock)</h3>
                <p className="text-[11px] text-neutral-500">Optional shade or volume options shown to customers.</p>
              </div>
              <button
                type="button"
                onClick={addVariantRow}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#FAF7F0] border border-[#123B25]/25 text-[#123B25] text-xs font-medium rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Variant</span>
              </button>
            </div>
            {(draft.variants || []).length > 0 && (
              <div className="space-y-2">
                {(draft.variants || []).map((v) => (
                  <div key={v.id} className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center text-xs">
                    <input
                      type="text"
                      value={v.size || ''}
                      onChange={(e) => updateVariantRow(v.id, { size: e.target.value })}
                      placeholder="Size (e.g., 50ml)"
                      className="px-2.5 py-1.5 border border-neutral-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={v.color || ''}
                      onChange={(e) => updateVariantRow(v.id, { color: e.target.value })}
                      placeholder="Shade / Color"
                      className="px-2.5 py-1.5 border border-neutral-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={v.sku || ''}
                      onChange={(e) => updateVariantRow(v.id, { sku: e.target.value })}
                      placeholder="Variant SKU"
                      className="px-2.5 py-1.5 border border-neutral-300 rounded-lg font-mono"
                    />
                    <input
                      type="number"
                      min={0}
                      value={v.stock}
                      onChange={(e) => updateVariantRow(v.id, { stock: Number(e.target.value) })}
                      placeholder="Stock"
                      className="px-2.5 py-1.5 border border-neutral-300 rounded-lg font-mono"
                    />
                    <input
                      type="number"
                      min={0}
                      value={v.priceOverride ?? ''}
                      onChange={(e) =>
                        updateVariantRow(v.id, {
                          priceOverride: e.target.value === '' ? undefined : Number(e.target.value),
                        })
                      }
                      placeholder="Price Override"
                      className="px-2.5 py-1.5 border border-neutral-300 rounded-lg font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => removeVariantRow(v.id)}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg justify-self-start"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Media Uploader (Main + Gallery) */}
          <div id="admin-prod-main-image-section" className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <ImageUploader
              label="Primary Product Image *"
              value={draft.imageUrl}
              onChange={(url) =>
                setDraft((prev) => ({
                  ...prev,
                  imageUrl: url,
                  mainImageUrl: url && !url.startsWith('data:') ? url : undefined,
                  imageStoragePath: url ? prev.imageStoragePath : undefined,
                  imageUpdatedAt: new Date().toISOString(),
                }))
              }
              onUploadingChange={setPrimaryImageUploading}
              onUploadComplete={handlePrimaryImageUploaded}
              productId={draft.id}
            />
            <ImageUploader
              label="Product Gallery Images"
              value={draft.gallery?.[0] || ''}
              multiple
              multipleValues={draft.gallery || []}
              onChange={() => {}}
              onMultipleChange={(urls) =>
                setDraft((prev) => ({
                  ...prev,
                  gallery: urls,
                  galleryImageUrls: urls.filter((u) => !u.startsWith('data:')),
                }))
              }
              onUploadingChange={setGalleryImageUploading}
              onMultipleUploadComplete={handleGalleryImagesUploaded}
              productId={draft.id}
            />
          </div>

          {/* SEO Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-neutral-50 border border-neutral-200 rounded-xl p-4">
            <div>
              <label className="block font-medium text-neutral-700 mb-1">SEO Meta Title</label>
              <input
                type="text"
                value={draft.seoTitle || ''}
                onChange={(e) => setDraft({ ...draft, seoTitle: e.target.value })}
                placeholder="Auto-generated if left blank"
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block font-medium text-neutral-700 mb-1">SEO Meta Description</label>
              <input
                type="text"
                value={draft.seoDescription || ''}
                onChange={(e) => setDraft({ ...draft, seoDescription: e.target.value })}
                placeholder="Search snippet description"
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white"
              />
            </div>
          </div>

          {/* Full Bilingual & AI Product Translation Editor */}
          <ProductTranslationEditor
            key={`${formKey}-${editingProductId || 'new'}`}
            draft={draft}
            onChange={(next) => setDraft(next)}
            onApproveAndSave={(finalProduct) => handleSaveProductForm(finalProduct)}
            savingProduct={savingProduct}
            imageUploading={primaryImageUploading || galleryImageUploading}
            imageSaving={savingImageRef}
            idPrefix="admin-prod"
          />
        </div>
      )}

      {/* AI PRODUCT ASSISTANT */}
      {viewTab === 'ai_assistant' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleRunAiAssistant}
            className="lg:col-span-5 bg-white rounded-xl border border-neutral-200 p-6 space-y-4"
          >
            <div className="flex items-center gap-2 text-[#123B25]">
              <Wand2 className="w-5 h-5 text-[#8C6D1F]" />
              <h2 className="font-serif text-2xl font-semibold">AI Product Assistant</h2>
            </div>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Upload any beauty product image (or enter a product name) to automatically generate clean product copy,
              features, category suggestions, and SEO metadata.
            </p>

            {(!aiFeaturesEnabled || !geminiConfigured) && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Gemini AI is currently{' '}
                {!aiFeaturesEnabled
                  ? 'disabled in Settings → Gemini AI Configuration'
                  : 'not configured (add GEMINI_API_KEY on server or save a key in Settings → Gemini AI Configuration)'}
                . Manual product creation, checkout, and orders work 100% independently.
              </p>
            )}

            {aiError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {aiError}
              </p>
            )}

            <ImageUploader
              label="Upload Product Image (Vision AI)"
              value={aiImageUrl}
              onChange={setAiImageUrl}
              onUploadingChange={setAiImageUploading}
              productId="ai_assistant"
            />

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-neutral-700 mb-1">Product Name Hint (Optional)</label>
                <input
                  type="text"
                  value={aiNameHint}
                  onChange={(e) => setAiNameHint(e.target.value)}
                  placeholder="e.g., COSRX Snail 96 Mucin Power Essence"
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-neutral-700 mb-1">Brand Hint</label>
                  <input
                    type="text"
                    value={aiBrandHint}
                    onChange={(e) => setAiBrandHint(e.target.value)}
                    placeholder="e.g., COSRX"
                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-neutral-700 mb-1">Category Hint</label>
                  <input
                    type="text"
                    value={aiCategoryHint}
                    onChange={(e) => setAiCategoryHint(e.target.value)}
                    placeholder="e.g., Serum & Toner"
                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={aiLoading || aiImageUploading}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-xl hover:bg-[#0B2618] disabled:opacity-60"
            >
              {aiLoading || aiImageUploading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4 text-[#DFC784]" />
              )}
              <span>
                {aiImageUploading
                  ? 'Uploading Image...'
                  : aiLoading
                    ? 'Analyzing Product...'
                    : 'Generate Product Listing with AI'}
              </span>
            </button>
          </form>

          <div className="lg:col-span-7 bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-xl font-semibold text-[#123B25]">Generated Listing Preview</h3>
              {aiResult && (
                <button
                  type="button"
                  onClick={applyAiResultToNewProduct}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-xl hover:bg-[#0B2618]"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#DFC784]" />
                  <span>Create Product From AI Result</span>
                </button>
              )}
            </div>

            {!aiResult ? (
              <div className="h-72 flex items-center justify-center text-xs text-neutral-500 bg-[#FAF7F0] rounded-xl border border-dashed border-neutral-300 p-6 text-center">
                Upload a product photo or enter a name hint on the left and click Generate to review editable AI copy here.
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block font-medium text-neutral-600 mb-1">Generated Title</label>
                    <input
                      type="text"
                      value={aiResult.title}
                      onChange={(e) => setAiResult({ ...aiResult, title: e.target.value })}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-semibold text-[#123B25]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-neutral-600 mb-1">Suggested Category</label>
                    <select
                      value={aiResult.categorySuggestion}
                      onChange={(e) => setAiResult({ ...aiResult, categorySuggestion: e.target.value })}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white"
                    >
                      {availableCategoryNames.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-neutral-600 mb-1">Short Description</label>
                  <input
                    type="text"
                    value={aiResult.shortDescription}
                    onChange={(e) => setAiResult({ ...aiResult, shortDescription: e.target.value })}
                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-neutral-600 mb-1">Full Product Description</label>
                  <textarea
                    rows={4}
                    value={aiResult.description}
                    onChange={(e) => setAiResult({ ...aiResult, description: e.target.value })}
                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-neutral-600 mb-1">Key Features &amp; Benefits</label>
                  <textarea
                    rows={3}
                    value={aiResult.features}
                    onChange={(e) => setAiResult({ ...aiResult, features: e.target.value })}
                    className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-neutral-600 mb-1">SEO Title</label>
                    <input
                      type="text"
                      value={aiResult.seoTitle}
                      onChange={(e) => setAiResult({ ...aiResult, seoTitle: e.target.value })}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-neutral-600 mb-1">SEO Description</label>
                    <input
                      type="text"
                      value={aiResult.seoDescription}
                      onChange={(e) => setAiResult({ ...aiResult, seoDescription: e.target.value })}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete Product Confirmation */}
      {deletingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="font-serif text-2xl font-semibold text-[#123B25]">Delete Product?</h3>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Permanently delete <strong>{deletingProduct.name}</strong> ({deletingProduct.sku}) from the catalog?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingProduct(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteProduct(deletingProduct.id);
                  setDeletingProduct(null);
                }}
                className="px-4 py-2 bg-red-700 text-white text-xs font-semibold rounded-lg hover:bg-red-800"
              >
                Delete Product
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
