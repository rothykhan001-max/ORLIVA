import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit2,
  FileSpreadsheet,
  Languages,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { IMAGES } from '../../data/seedData';
import {
  PRODUCT_CATEGORIES,
  type Product,
  type ProductCategory,
  type TranslationStatus,
} from '../../types/orliva';
import { ImageUploader, type UploadedImageMeta } from '../../components/ImageUploader';
import { ProductTranslationEditor } from '../../components/admin/ProductTranslationEditor';
import { DataPagination } from '../../components/admin/DataPagination';
import { AdminSuppliers } from './AdminSuppliers';
import {
  computeTranslationStatus,
  getProductNameBn,
  getProductTitleBn,
  getProductTitleEn,
  matchesMultilingualSearch,
  normalizeProductRecord,
  TRANSLATION_STATUS_META,
} from '../../utils/productLocalization';
import {
  downloadCsvFile,
  exportInventoryToCsv,
  exportPurchasesToCsv,
  exportStockMovementsToCsv,
  formatBDT,
  getInventoryHealth,
} from '../../utils/commerce';
import { exportReportToExcelCsv, exportReportToPdf } from '../../utils/reportExports';

function createEmptyProductDraft(defaultSupplierName: string, defaultBatchNumber: string): Product {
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
    category: 'Skincare',
    regularPrice: 1950,
    sellingPrice: 1650,
    purchasePrice: 800,
    currentStock: 15,
    minStockAlert: 5,
    supplierName: defaultSupplierName,
    batchNumber: defaultBatchNumber,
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

const STOCK_OUT_PRESETS = [
  'Damaged during handling',
  'Expired batch write-off',
  'Promotional / influencer sample',
  'Physical audit shrinkage',
  'Physical audit count correction',
];

interface AdminInventoryProps {
  activeSubmenu?: string;
}

type InventorySubTab =
  | 'stock'
  | 'reconcile'
  | 'stock_in'
  | 'stock_out'
  | 'ledger'
  | 'purchase_history'
  | 'suppliers'
  | 'stock_report'
  | 'add_product';

export const AdminInventory: React.FC<AdminInventoryProps> = ({ activeSubmenu = 'current_stock' }) => {
  const {
    products,
    orders,
    stockMovements,
    suppliers,
    purchases,
    activeAdminRole,
    getProductStock,
    recordStockIn,
    recordStockOutOrAdjust,
    reconcilePhysicalStock,
    refreshFromFirestore,
    saveProduct,
    migrateExistingProductsBilingualData,
    deleteProduct,
    pushToast,
  } = useStore();

  const [subTab, setSubTab] = useState<InventorySubTab>('stock');

  // Inventory Table Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [stockStatusFilter, setStockStatusFilter] = useState<'all' | 'healthy' | 'low' | 'out' | 'expiring'>('all');
  const [translationFilter, setTranslationFilter] = useState<'all' | TranslationStatus>('all');
  const [stockPage, setStockPage] = useState(1);
  const [stockPageSize, setStockPageSize] = useState(20);

  // Movement Ledger Filters
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<string>('all');
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerPageSize, setLedgerPageSize] = useState(20);

  // Purchase History Filters
  const [purchaseSearch, setPurchaseSearch] = useState('');
  const [purchasePage, setPurchasePage] = useState(1);
  const [purchasePageSize, setPurchasePageSize] = useState(20);

  // Stock Report Pagination
  const [reportPage, setReportPage] = useState(1);
  const [reportPageSize, setReportPageSize] = useState(20);

  // Stock-In Form State
  const [selectedProductId, setSelectedProductId] = useState(products[0]?.id || '');
  const [supplierName, setSupplierName] = useState(suppliers[0]?.companyName || 'Seoul Derm Global Ltd.');
  const [quantity, setQuantity] = useState(10);
  const [purchasePrice, setPurchasePrice] = useState(products[0]?.purchasePrice || 900);
  const [batchNumber, setBatchNumber] = useState(`ORL-B${new Date().getFullYear().toString().slice(-2)}12`);
  const [expiryDate, setExpiryDate] = useState('2028-12-31');
  const [stockInError, setStockInError] = useState('');
  const [savingStockIn, setSavingStockIn] = useState(false);

  // Stock-Out / Adjustment Form State
  const [adjProductId, setAdjProductId] = useState(products[0]?.id || '');
  const [adjDirection, setAdjDirection] = useState<'out' | 'in'>('out');
  const [adjQty, setAdjQty] = useState(1);
  const [adjReason, setAdjReason] = useState(STOCK_OUT_PRESETS[0]);
  const [adjAllowNegative, setAdjAllowNegative] = useState(false);
  const [adjError, setAdjError] = useState('');
  const [savingStockOut, setSavingStockOut] = useState(false);

  // Physical Stock Reconciliation State (keyed by productId)
  const [reconcileSearch, setReconcileSearch] = useState('');
  const [reconcileDraftCounts, setReconcileDraftCounts] = useState<Record<string, string>>({});
  const [reconcileReasons, setReconcileReasons] = useState<Record<string, string>>({});
  const [reconcilingProductId, setReconcilingProductId] = useState<string | null>(null);
  const [refreshingStock, setRefreshingStock] = useState(false);

  // Keep product selectors synchronized once Firestore products load
  useEffect(() => {
    if (products.length === 0) return;
    if (!selectedProductId || !products.some((p) => p.id === selectedProductId)) {
      setSelectedProductId(products[0].id);
      setPurchasePrice(products[0].purchasePrice);
    }
    if (!adjProductId || !products.some((p) => p.id === adjProductId)) {
      setAdjProductId(products[0].id);
    }
  }, [products, selectedProductId, adjProductId]);

  // New Product Form State
  const [addDraftKey, setAddDraftKey] = useState(1);
  const [newProductDraft, setNewProductDraft] = useState<Product>(() =>
    createEmptyProductDraft(
      suppliers[0]?.companyName || 'Seoul Derm Global Ltd.',
      `ORL-B${new Date().getFullYear().toString().slice(-2)}12`
    )
  );
  const [newProductError, setNewProductError] = useState('');
  const [savingNewProduct, setSavingNewProduct] = useState(false);
  const [addImageUploading, setAddImageUploading] = useState(false);

  // Edit, Translate & Delete Product Modal State
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editingOriginalStock, setEditingOriginalStock] = useState<number>(0);
  const [editStockReason, setEditStockReason] = useState('');
  const [editError, setEditError] = useState('');
  const [savingEditProduct, setSavingEditProduct] = useState(false);
  const [editImageUploading, setEditImageUploading] = useState(false);
  const [savingEditImage, setSavingEditImage] = useState(false);
  const [syncingBilingualCatalog, setSyncingBilingualCatalog] = useState(false);
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null);

  const handleEditPrimaryImageUploaded = async (meta: UploadedImageMeta) => {
    const targetId = editingProduct?.id;
    if (!targetId) return;
    setEditingProduct((prev) =>
      prev && prev.id === targetId
        ? {
            ...prev,
            imageUrl: meta.url,
            mainImageUrl: meta.url.startsWith('data:') ? undefined : meta.url,
            imageStoragePath: meta.storagePath,
            imageUpdatedAt: meta.updatedAt,
            updatedAt: meta.updatedAt,
          }
        : prev
    );
    const existingSaved = products.find((p) => p.id === targetId);
    if (existingSaved) {
      setSavingEditImage(true);
      try {
        const res = await saveProduct({
          ...existingSaved,
          imageUrl: meta.url,
          mainImageUrl: meta.url.startsWith('data:') ? undefined : meta.url,
          imageStoragePath: meta.storagePath,
          imageUpdatedAt: meta.updatedAt,
          updatedAt: meta.updatedAt,
        });
        if (res.ok) {
          pushToast(
            meta.provider === 'firebase_storage'
              ? 'Product image uploaded to Firebase Storage & saved to Firestore.'
              : 'Product image saved permanently to cloud storage & synced to Firestore.',
            'success'
          );
        }
      } finally {
        setSavingEditImage(false);
      }
    }
  };

  // Sync activeSubmenu prop to subTab & stockStatusFilter
  useEffect(() => {
    switch (activeSubmenu) {
      case 'current_stock':
        setSubTab('stock');
        setStockStatusFilter('all');
        break;
      case 'low_stock':
        setSubTab('stock');
        setStockStatusFilter('low');
        break;
      case 'out_of_stock':
        setSubTab('stock');
        setStockStatusFilter('out');
        break;
      case 'stock_in':
        setSubTab('stock_in');
        break;
      case 'stock_out':
        setSubTab('stock_out');
        setAdjDirection('out');
        break;
      case 'adjustment':
        setSubTab('stock_out');
        setAdjDirection('in');
        break;
      case 'reconciliation':
        setSubTab('reconcile');
        break;
      case 'purchase_history':
        setSubTab('purchase_history');
        break;
      case 'suppliers':
        setSubTab('suppliers');
        break;
      case 'movement_history':
        setSubTab('ledger');
        break;
      case 'stock_report':
        setSubTab('stock_report');
        break;
      default:
        setSubTab('stock');
        setStockStatusFilter('all');
        break;
    }
    setStockPage(1);
    setLedgerPage(1);
    setPurchasePage(1);
    setReportPage(1);
  }, [activeSubmenu]);

  const health = useMemo(
    () => getInventoryHealth(products, stockMovements, new Date(), orders),
    [products, stockMovements, orders]
  );

  const expiringIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of health.nearExpiryProducts) ids.add(p.id);
    for (const p of health.expiredProducts) ids.add(p.id);
    return ids;
  }, [health]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const breakdown = getProductStock(p.id);
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (stockStatusFilter === 'out' && breakdown.availableStock > 0) return false;
      if (stockStatusFilter === 'low' && !(breakdown.availableStock > 0 && breakdown.availableStock <= p.minStockAlert)) return false;
      if (stockStatusFilter === 'healthy' && breakdown.availableStock <= p.minStockAlert) return false;
      if (stockStatusFilter === 'expiring' && !expiringIds.has(p.id)) return false;
      if (translationFilter !== 'all' && computeTranslationStatus(p) !== translationFilter) return false;
      if (searchQuery.trim() && !matchesMultilingualSearch(p, searchQuery) && !p.batchNumber.toLowerCase().includes(searchQuery.trim().toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [products, getProductStock, categoryFilter, stockStatusFilter, translationFilter, searchQuery, expiringIds]);

  const paginatedProducts = useMemo(() => {
    const start = (stockPage - 1) * stockPageSize;
    return filteredProducts.slice(start, start + stockPageSize);
  }, [filteredProducts, stockPage, stockPageSize]);

  useEffect(() => {
    setStockPage(1);
  }, [categoryFilter, stockStatusFilter, translationFilter, searchQuery]);

  const filteredReconcileProducts = useMemo(() => {
    const q = reconcileSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (!q) return true;
      return (
        matchesMultilingualSearch(p, q) ||
        p.id.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
      );
    });
  }, [products, reconcileSearch]);

  const filteredMovements = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return stockMovements.filter((m) => {
      if (ledgerTypeFilter !== 'all' && m.type !== ledgerTypeFilter) return false;
      if (q) {
        return (
          m.productName.toLowerCase().includes(q) ||
          m.sku.toLowerCase().includes(q) ||
          m.reason.toLowerCase().includes(q) ||
          m.performedBy.toLowerCase().includes(q) ||
          (m.batchNumber || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [stockMovements, ledgerTypeFilter, ledgerSearch]);

  const paginatedMovements = useMemo(() => {
    const start = (ledgerPage - 1) * ledgerPageSize;
    return filteredMovements.slice(start, start + ledgerPageSize);
  }, [filteredMovements, ledgerPage, ledgerPageSize]);

  useEffect(() => {
    setLedgerPage(1);
  }, [ledgerTypeFilter, ledgerSearch]);

  const filteredPurchases = useMemo(() => {
    const q = purchaseSearch.trim().toLowerCase();
    return purchases.filter((p) => {
      if (!q) return true;
      return (
        (p.poNumber || p.id).toLowerCase().includes(q) ||
        p.supplierName.toLowerCase().includes(q) ||
        p.productName.toLowerCase().includes(q) ||
        p.batchNumber.toLowerCase().includes(q)
      );
    });
  }, [purchases, purchaseSearch]);

  const paginatedPurchases = useMemo(() => {
    const start = (purchasePage - 1) * purchasePageSize;
    return filteredPurchases.slice(start, start + purchasePageSize);
  }, [filteredPurchases, purchasePage, purchasePageSize]);

  const stockValuationRows = useMemo(() => {
    return filteredProducts.map((p) => {
      const breakdown = getProductStock(p.id);
      const soldUnits = health.soldByProductId[p.id] || 0;
      return {
        product: p,
        physical: breakdown.physicalStock,
        reserved: breakdown.reservedStock,
        available: breakdown.availableStock,
        soldUnits,
        costValue: breakdown.physicalStock * p.purchasePrice,
        retailValue: breakdown.physicalStock * p.sellingPrice,
      };
    });
  }, [filteredProducts, getProductStock, health.soldByProductId]);

  const paginatedReportRows = useMemo(() => {
    const start = (reportPage - 1) * reportPageSize;
    return stockValuationRows.slice(start, start + reportPageSize);
  }, [stockValuationRows, reportPage, reportPageSize]);

  const activeAdjProduct = useMemo(
    () => products.find((p) => p.id === adjProductId) || products[0],
    [products, adjProductId]
  );

  const handleRefreshLiveStock = async () => {
    setRefreshingStock(true);
    try {
      await refreshFromFirestore({ forceFresh: true });
      pushToast('Synchronized live physical stock from Firestore.');
    } finally {
      setRefreshingStock(false);
    }
  };

  const handleStockInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStockInError('');
    setSavingStockIn(true);
    try {
      const res = await recordStockIn({
        productId: selectedProductId || products[0]?.id || '',
        supplierName,
        quantity: Number(quantity),
        purchasePrice: Number(purchasePrice),
        batchNumber,
        expiryDate,
      });
      if (!res.ok) {
        setStockInError(res.error || 'Failed to record stock-in.');
        return;
      }
      setSubTab('ledger');
    } finally {
      setSavingStockIn(false);
    }
  };

  const handleStockOutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdjError('');
    setSavingStockOut(true);
    try {
      const targetId = adjProductId || products[0]?.id || '';
      const res = await recordStockOutOrAdjust({
        productId: targetId,
        direction: adjDirection,
        quantity: Number(adjQty),
        reason: adjReason,
        allowNegativeOverride: activeAdminRole === 'super_admin' && adjAllowNegative,
      });
      if (!res.ok) {
        setAdjError(res.error || 'Failed to record stock adjustment.');
        return;
      }
      setAdjQty(1);
      setAdjAllowNegative(false);
      setSubTab('ledger');
    } finally {
      setSavingStockOut(false);
    }
  };

  const handleApplyReconcile = async (product: Product) => {
    const rawVal = reconcileDraftCounts[product.id];
    const targetVal = rawVal !== undefined && rawVal.trim() !== '' ? Number(rawVal) : product.currentStock;
    if (!Number.isFinite(targetVal) || targetVal < 0) {
      pushToast('Enter a valid non-negative physical stock quantity.', 'error');
      return;
    }
    const cleanTarget = Math.round(targetVal);
    if (cleanTarget === product.currentStock) {
      pushToast(`${product.name} already matches ${cleanTarget} physical units.`, 'info');
      return;
    }
    setReconcilingProductId(product.id);
    try {
      const res = await reconcilePhysicalStock({
        productId: product.id,
        targetPhysicalStock: cleanTarget,
        reason:
          reconcileReasons[product.id]?.trim() ||
          `Physical warehouse audit correction (${product.currentStock} → ${cleanTarget})`,
      });
      if (res.ok) {
        setReconcileDraftCounts((prev) => {
          const next = { ...prev };
          delete next[product.id];
          return next;
        });
        setReconcileReasons((prev) => {
          const next = { ...prev };
          delete next[product.id];
          return next;
        });
      }
    } finally {
      setReconcilingProductId(null);
    }
  };

  const submitNewProduct = async (draftOverride?: Product) => {
    const activeDraft = draftOverride || newProductDraft;
    setNewProductError('');
    const cleanNameEn = activeDraft.name.trim();
    const cleanSku = activeDraft.sku.trim().toUpperCase();
    if (!cleanNameEn || !cleanSku) {
      setNewProductError('Product Name (English) and SKU are required.');
      return;
    }
    const nowIso = new Date().toISOString();
    const primaryImage = activeDraft.imageUrl.trim() || IMAGES.serum;
    const galleryImages =
      activeDraft.gallery && activeDraft.gallery.length > 0
        ? activeDraft.gallery
        : [primaryImage];

    const product: Product = normalizeProductRecord({
      ...activeDraft,
      id: activeDraft.id || `prod-${Date.now()}`,
      sku: cleanSku,
      barcode: activeDraft.barcode.trim() || `8941100${Math.floor(100000 + Math.random() * 899999)}`,
      name: cleanNameEn,
      nameBn: (activeDraft.nameBn || '').trim(),
      nameI18n: { en: cleanNameEn, bn: (activeDraft.nameBn || '').trim() },
      title: getProductTitleEn(activeDraft),
      titleBn: getProductTitleBn(activeDraft),
      titleI18n: {
        en: getProductTitleEn(activeDraft),
        bn: getProductTitleBn(activeDraft),
      },
      brand: activeDraft.brand.trim() || 'ORLIVA',
      supplierName: activeDraft.supplierName || supplierName,
      batchNumber: activeDraft.batchNumber || batchNumber,
      manufacturingDate: nowIso.slice(0, 10),
      imageUrl: primaryImage,
      gallery: galleryImages,
      seoTitle: activeDraft.seoTitle?.trim() || `${cleanNameEn} | ORLIVA Bangladesh`,
      seoDescription:
        activeDraft.seoSummary?.en?.trim() ||
        activeDraft.seoDescription?.trim() ||
        activeDraft.shortDescription?.trim() ||
        `Shop authentic ${cleanNameEn} at ORLIVA.`,
      slug: cleanNameEn.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || cleanSku.toLowerCase(),
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    setSavingNewProduct(true);
    try {
      const res = await saveProduct(product);
      if (!res.ok) {
        setNewProductError(res.error || 'Could not save product.');
        return;
      }

      setNewProductDraft(createEmptyProductDraft(supplierName, batchNumber));
      setAddDraftKey((k) => k + 1);
      setSubTab('stock');
    } finally {
      setSavingNewProduct(false);
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitNewProduct();
  };

  const submitEditProduct = async (draftOverride?: Product) => {
    const activeProduct = draftOverride || editingProduct;
    if (!activeProduct) return;
    setEditError('');
    setSavingEditProduct(true);
    try {
      const res = await saveProduct(
        {
          ...activeProduct,
          updatedAt: new Date().toISOString(),
        },
        {
          stockAdjustmentReason:
            editStockReason.trim() ||
            `Product Edit form physical stock update (${editingOriginalStock} → ${activeProduct.currentStock})`,
        }
      );
      if (!res.ok) {
        setEditError(res.error || 'Validation failed.');
        return;
      }
      setEditingProduct(null);
      setEditStockReason('');
    } finally {
      setSavingEditProduct(false);
    }
  };

  const handleSaveEditProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitEditProduct();
  };

  const handleSyncExistingBilingualCatalog = async () => {
    setSyncingBilingualCatalog(true);
    try {
      await migrateExistingProductsBilingualData();
    } finally {
      setSyncingBilingualCatalog(false);
    }
  };

  const handleExportInventory = () => {
    downloadCsvFile(
      exportInventoryToCsv(filteredProducts, orders),
      `orliva-inventory-${new Date().toISOString().slice(0, 10)}.csv`
    );
    pushToast(`Exported ${filteredProducts.length} inventory SKUs to CSV.`, 'success');
  };

  const handleExportLedger = () => {
    downloadCsvFile(
      exportStockMovementsToCsv(filteredMovements),
      `orliva-stock-ledger-${new Date().toISOString().slice(0, 10)}.csv`
    );
    pushToast(`Exported ${filteredMovements.length} stock ledger movements to CSV.`, 'success');
  };

  return (
    <div className="space-y-6">
      {/* Ledger Discrepancy Alert Banner (shown only if a product's currentStock differs from its latest ledger balance) */}
      {health.discrepancyProducts.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-amber-950">
                Stock Audit Alert: {health.discrepancyProducts.length} product
                {health.discrepancyProducts.length === 1 ? '' : 's'} differ from the latest ledger movement
              </p>
              <p className="text-xs text-amber-900/80 mt-0.5">
                Review physical warehouse counts against Firestore records in Physical Stock Audit before making manual corrections.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSubTab('reconcile')}
            className="px-3.5 py-2 bg-amber-800 text-white text-xs font-medium rounded-lg hover:bg-amber-900 whitespace-nowrap"
          >
            Open Physical Stock Audit
          </button>
        </div>
      )}

      {/* Inventory Valuation & Authoritative Stock Health Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Physical Stock (On Hand)</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-[#123B25] mt-1">
            {health.totalPhysicalUnits}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5">Authoritative warehouse count</p>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Reserved Stock</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-amber-700 mt-1">
            {health.totalReservedUnits}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5">Pending verification holds</p>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Available to Sell</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-emerald-700 mt-1">
            {health.totalAvailableUnits}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5">Physical − Reserved</p>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Stock Value (Cost)</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-[#123B25] mt-1">
            {formatBDT(health.totalPurchaseCostValue)}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5">Retail: {formatBDT(health.totalRetailValue)}</p>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Low / Out (Available)</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-amber-700 mt-1">
            {health.lowStockProducts.length} / <span className="text-red-700">{health.outOfStockProducts.length}</span>
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5">Sold: {health.totalUnitsSold} units</p>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Near / Expired</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-amber-700 mt-1">
            {health.nearExpiryProducts.length} / {health.expiredProducts.length}
          </p>
          <p className="text-[11px] text-neutral-400 mt-0.5">Within 60 days / expired</p>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['stock', `Current Stock (${products.length})`],
              ['stock_in', 'Stock In (+)'],
              ['stock_out', 'Stock Out / Adjust'],
              ['reconcile', `Audit${health.discrepancyProducts.length > 0 ? ` (${health.discrepancyProducts.length})` : ''}`],
              ['purchase_history', `Purchases (${purchases.length})`],
              ['suppliers', `Suppliers (${suppliers.length})`],
              ['ledger', `Ledger (${stockMovements.length})`],
              ['stock_report', 'Stock Report'],
              ['add_product', 'Add Product'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                if (key === 'add_product' && subTab !== 'add_product' && !newProductDraft.name && !newProductDraft.sku) {
                  setNewProductDraft(createEmptyProductDraft(supplierName, batchNumber));
                  setAddDraftKey((k) => k + 1);
                }
                setSubTab(key);
              }}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap ${
                subTab === key
                  ? 'bg-[#123B25] text-[#FAF7F0]'
                  : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={refreshingStock}
            onClick={handleRefreshLiveStock}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-neutral-300 text-[#123B25] text-xs font-medium rounded-lg hover:bg-neutral-50 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingStock ? 'animate-spin' : ''}`} />
            <span>{refreshingStock ? 'Syncing...' : 'Refresh Live Stock'}</span>
          </button>
          <button
            type="button"
            disabled={syncingBilingualCatalog}
            onClick={handleSyncExistingBilingualCatalog}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FAF7F0] border border-[#C5A34A]/50 text-[#123B25] text-xs font-medium rounded-lg hover:bg-[#F3EEE2] disabled:opacity-60"
          >
            <Languages className="w-3.5 h-3.5 text-[#8C6D1F]" />
            <span>{syncingBilingualCatalog ? 'Syncing Bilingual Data...' : 'Sync Existing Bilingual Data'}</span>
          </button>
        </div>
      </div>

      {/* Tab 1: Current Inventory Table with Search, Filter, CRUD & Export */}
      {subTab === 'stock' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-neutral-200 p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            <div className="md:col-span-4 relative">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search EN/বাংলা name, SKU, barcode, or batch..."
                aria-label="Search inventory products"
                className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter inventory by category"
              className="md:col-span-2 px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            >
              <option value="all">All Categories</option>
              {PRODUCT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={stockStatusFilter}
              onChange={(e) => setStockStatusFilter(e.target.value as typeof stockStatusFilter)}
              aria-label="Filter inventory by stock health"
              className="md:col-span-2 px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            >
              <option value="all">All Stock Levels</option>
              <option value="healthy">Healthy Stock</option>
              <option value="low">Low Stock Alert</option>
              <option value="out">Out of Stock</option>
              <option value="expiring">Near Expiry / Expired</option>
            </select>
            <select
              value={translationFilter}
              onChange={(e) => setTranslationFilter(e.target.value as typeof translationFilter)}
              aria-label="Filter inventory by Bengali translation status"
              className="md:col-span-2 px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            >
              <option value="all">All Translations</option>
              <option value="approved">Approved বাংলা</option>
              <option value="translation_generated">Generated (Review)</option>
              <option value="needs_review">Needs Review</option>
              <option value="not_translated">Not Translated</option>
            </select>
            <button
              type="button"
              onClick={handleExportInventory}
              className="md:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>Export CSV</span>
            </button>
          </div>

          <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 text-xs text-neutral-500 bg-neutral-50">
                  <th className="py-3 px-4">Product &amp; SKU</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Translation</th>
                  <th className="py-3 px-4">Batch / Expiry</th>
                  <th className="py-3 px-4 text-right">Purchase</th>
                  <th className="py-3 px-4 text-right">Selling</th>
                  <th className="py-3 px-4 text-right">Physical</th>
                  <th className="py-3 px-4 text-right">Reserved</th>
                  <th className="py-3 px-4 text-right">Available</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 tabular-nums">
                {paginatedProducts.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-8 px-4 text-center text-xs text-neutral-500">
                      No inventory products match the current filters.
                    </td>
                  </tr>
                ) : (
                  paginatedProducts.map((p) => {
                    const breakdown = getProductStock(p.id);
                    const isLow = breakdown.availableStock > 0 && breakdown.availableStock <= p.minStockAlert;
                    const isOut = breakdown.availableStock <= 0;
                    const trStatus = computeTranslationStatus(p);
                    const trMeta = TRANSLATION_STATUS_META[trStatus];
                    const bnTitle = getProductNameBn(p);
                    return (
                      <tr key={p.id} className="hover:bg-neutral-50">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-lg overflow-hidden bg-neutral-100 border border-neutral-200 shrink-0">
                              {p.imageUrl ? (
                                <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-neutral-400 text-[10px]">IMG</div>
                              )}
                            </div>
                            <div>
                              <div className="font-medium text-[#123B25]">{p.name}</div>
                              {bnTitle ? (
                                <div className="text-xs text-[#8C6D1F]">{bnTitle}</div>
                              ) : (
                                <div className="text-[11px] text-neutral-400 italic">No Bengali name yet</div>
                              )}
                              <div className="text-xs text-neutral-500 font-mono">
                                {p.sku} · {p.barcode}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-neutral-600">{p.category}</td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-full border whitespace-nowrap ${trMeta.badgeClass}`}
                          >
                            <Languages className="w-3 h-3" />
                            <span>{trMeta.label}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs font-mono text-neutral-600">
                          {p.batchNumber}
                          <div className="text-neutral-400">Exp: {p.expiryDate}</div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono">{formatBDT(p.purchasePrice)}</td>
                        <td className="py-3 px-4 text-right font-mono font-medium">{formatBDT(p.sellingPrice)}</td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-[#123B25]">
                          {breakdown.physicalStock}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-amber-700">
                          {breakdown.reservedStock}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-700">
                          {breakdown.availableStock}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium">
                          {isOut ? (
                            <span className="text-red-700">Out of Stock</span>
                          ) : isLow ? (
                            <span className="text-amber-700">Low Stock (Min {p.minStockAlert})</span>
                          ) : (
                            <span className="text-emerald-700">Healthy</span>
                          )}
                          {breakdown.hasLedgerDiscrepancy && (
                            <div className="text-[10px] text-amber-700 font-mono mt-0.5">
                              Ledger: {breakdown.latestLedgerStock}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct(normalizeProductRecord(p));
                                setEditingOriginalStock(p.currentStock);
                                setEditStockReason('');
                                setEditError('');
                              }}
                              aria-label={`Translate ${p.name}`}
                              title="Translate & Edit Bilingual Descriptions"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#123B25] bg-[#FAF7F0] border border-[#C5A34A]/40 rounded-md hover:bg-[#F3EEE2]"
                            >
                              <Languages className="w-3 h-3 text-[#8C6D1F]" />
                              <span>Translate</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct(normalizeProductRecord(p));
                                setEditingOriginalStock(p.currentStock);
                                setEditStockReason('');
                                setEditError('');
                              }}
                              aria-label={`Edit Product ${p.name}`}
                              title="Edit Product, Physical Stock, Prices, Images & Bilingual Fields"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#123B25] bg-white border border-neutral-300 rounded-md hover:bg-neutral-50"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            {activeAdminRole === 'super_admin' && (
                              <button
                                type="button"
                                onClick={() => setDeletingProduct(p)}
                                aria-label={`Delete ${p.name}`}
                                className="p-1.5 text-neutral-400 hover:text-red-700"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            <DataPagination
              totalItems={filteredProducts.length}
              page={stockPage}
              pageSize={stockPageSize}
              onPageChange={setStockPage}
              onPageSizeChange={setStockPageSize}
              itemLabel="SKUs"
            />
          </div>
        </div>
      )}

      {/* Tab 1B: Safe Physical Stock Reconciliation & Discrepancy Audit */}
      {subTab === 'reconcile' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-neutral-200 p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-[#123B25]">
                  <ClipboardCheck className="w-5 h-5" />
                  <h2 className="font-serif text-2xl font-semibold">Physical Warehouse Stock Reconciliation</h2>
                </div>
                <p className="text-xs text-neutral-600 mt-1 max-w-3xl leading-relaxed">
                  Verify and align Firestore physical stock (<code className="font-mono">products.currentStock</code>)
                  with your real warehouse shelf count. Applying a verified count updates <strong>only</strong> the
                  selected product&apos;s physical stock and appends an immutable ledger entry — prices, SKUs, images,
                  and all other products remain untouched.
                </p>
              </div>
              <div className="relative min-w-[240px]">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={reconcileSearch}
                  onChange={(e) => setReconcileSearch(e.target.value)}
                  placeholder="Filter by product, SKU, or ID..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 text-xs text-neutral-500 bg-neutral-50">
                  <th className="py-3 px-4">Product, SKU &amp; Doc ID</th>
                  <th className="py-3 px-4 text-right">Firestore Physical</th>
                  <th className="py-3 px-4 text-right">Reserved</th>
                  <th className="py-3 px-4 text-right">Available</th>
                  <th className="py-3 px-4 text-right">Latest Ledger</th>
                  <th className="py-3 px-4">Verified Warehouse Count</th>
                  <th className="py-3 px-4">Audit Note</th>
                  <th className="py-3 px-4 text-right">Apply</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 tabular-nums">
                {filteredReconcileProducts.map((p) => {
                  const breakdown = getProductStock(p.id);
                  const draftStr =
                    reconcileDraftCounts[p.id] !== undefined
                      ? reconcileDraftCounts[p.id]
                      : String(breakdown.physicalStock);
                  const parsedDraft = Number(draftStr);
                  const validDraft = draftStr.trim() !== '' && Number.isFinite(parsedDraft) && parsedDraft >= 0;
                  const delta = validDraft ? Math.round(parsedDraft) - breakdown.physicalStock : 0;
                  const isBusy = reconcilingProductId === p.id;
                  return (
                    <tr
                      key={p.id}
                      className={breakdown.hasLedgerDiscrepancy ? 'bg-amber-50/50 hover:bg-amber-50' : 'hover:bg-neutral-50'}
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#123B25]">{p.name}</div>
                        <div className="text-[11px] font-mono text-neutral-500">
                          SKU: {p.sku} · ID: {p.id}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-[#123B25]">
                        {breakdown.physicalStock}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-amber-700">
                        {breakdown.reservedStock}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-700">
                        {breakdown.availableStock}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs">
                        {breakdown.latestLedgerStock === null ? (
                          <span className="text-neutral-400">—</span>
                        ) : breakdown.hasLedgerDiscrepancy ? (
                          <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            {breakdown.latestLedgerStock}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {breakdown.latestLedgerStock}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={draftStr}
                            onChange={(e) =>
                              setReconcileDraftCounts((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                            aria-label={`Verified warehouse count for ${p.name}`}
                            className="w-24 px-2.5 py-1.5 text-sm font-mono border border-neutral-300 rounded-lg bg-white"
                          />
                          {validDraft && delta !== 0 && (
                            <span
                              className={`text-xs font-mono font-semibold ${
                                delta > 0 ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {delta > 0 ? `+${delta}` : delta}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <input
                          type="text"
                          value={reconcileReasons[p.id] ?? ''}
                          onChange={(e) =>
                            setReconcileReasons((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          placeholder="e.g. Warehouse shelf count"
                          aria-label={`Audit reason for ${p.name}`}
                          className="w-44 px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
                        />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={isBusy || !validDraft || delta === 0}
                          onClick={() => handleApplyReconcile(p)}
                          className="px-3 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] disabled:opacity-40"
                        >
                          {isBusy ? 'Saving...' : 'Apply Count'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Stock-In Entry Form */}
      {subTab === 'stock_in' && (
        <form
          onSubmit={handleStockInSubmit}
          className="bg-white rounded-xl border border-neutral-200 p-6 max-w-2xl space-y-4"
        >
          <div className="flex items-center gap-2 text-[#123B25]">
            <ArrowDownToLine className="w-5 h-5" />
            <h2 className="font-serif text-2xl font-semibold">Record Stock-In Purchase</h2>
          </div>
          <p className="text-xs text-neutral-600">
            Atomically increases available stock, updates batch/expiry cost records, and appends an immutable ledger
            entry.
          </p>
          {stockInError && (
            <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {stockInError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="si-product" className="block text-xs font-medium text-neutral-700 mb-1">
                Product *
              </label>
              <select
                id="si-product"
                value={selectedProductId}
                onChange={(e) => {
                  setSelectedProductId(e.target.value);
                  const found = products.find((p) => p.id === e.target.value);
                  if (found) setPurchasePrice(found.purchasePrice);
                }}
                className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku}) — Current: {p.currentStock}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="si-supplier" className="block text-xs font-medium text-neutral-700 mb-1">
                Supplier Name *
              </label>
              <input
                id="si-supplier"
                list="orliva-suppliers-list"
                type="text"
                required
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg"
              />
              <datalist id="orliva-suppliers-list">
                {suppliers.map((s) => (
                  <option key={s.id} value={s.companyName} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="si-qty" className="block text-xs font-medium text-neutral-700 mb-1">
                Quantity Purchased *
              </label>
              <input
                id="si-qty"
                type="number"
                min={1}
                required
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="w-full px-3 py-2.5 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="si-price" className="block text-xs font-medium text-neutral-700 mb-1">
                Unit Purchase Price (BDT) *
              </label>
              <input
                id="si-price"
                type="number"
                min={0}
                required
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(Number(e.target.value))}
                className="w-full px-3 py-2.5 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="si-batch" className="block text-xs font-medium text-neutral-700 mb-1">
                Batch Number *
              </label>
              <input
                id="si-batch"
                type="text"
                required
                value={batchNumber}
                onChange={(e) => setBatchNumber(e.target.value)}
                className="w-full px-3 py-2.5 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="si-expiry" className="block text-xs font-medium text-neutral-700 mb-1">
                Expiry Date
              </label>
              <input
                id="si-expiry"
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          </div>

          <p className="text-xs font-mono text-neutral-600 bg-[#FAF7F0] px-3 py-2 rounded-lg border border-[#C5A34A]/30">
            Total Stock-In Cost: <strong>{formatBDT(Math.max(0, quantity * purchasePrice))}</strong>
          </p>

          <button
            type="submit"
            disabled={savingStockIn}
            className="px-6 py-2.5 bg-[#123B25] text-[#FAF7F0] text-sm font-medium rounded-lg hover:bg-[#0B2618] disabled:opacity-60"
          >
            {savingStockIn ? 'Saving Stock-In...' : 'Save Stock-In & Update Inventory'}
          </button>
        </form>
      )}

      {/* Tab 3: Stock-Out & Adjustments Form */}
      {subTab === 'stock_out' && (
        <form
          onSubmit={handleStockOutSubmit}
          className="bg-white rounded-xl border border-neutral-200 p-6 max-w-2xl space-y-4"
        >
          <div className="flex items-center gap-2 text-[#123B25]">
            <ArrowUpFromLine className="w-5 h-5" />
            <h2 className="font-serif text-2xl font-semibold">Stock-Out &amp; Inventory Adjustments</h2>
          </div>
          <p className="text-xs text-neutral-600">
            Record damaged goods, expired write-offs, promotional samples, or physical count adjustments. Every entry
            executes atomically and is logged in the immutable stock ledger.
          </p>

          {adjError && (
            <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {adjError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="so-product" className="block text-xs font-medium text-neutral-700 mb-1">
                Product *
              </label>
              <select
                id="so-product"
                value={adjProductId}
                onChange={(e) => setAdjProductId(e.target.value)}
                className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg"
              >
                {products.map((p) => {
                  const stockInfo = getProductStock(p.id);
                  return (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.sku}) — Physical: {stockInfo.physicalStock} · Available: {stockInfo.availableStock}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label htmlFor="so-direction" className="block text-xs font-medium text-neutral-700 mb-1">
                Adjustment Direction *
              </label>
              <select
                id="so-direction"
                value={adjDirection}
                onChange={(e) => setAdjDirection(e.target.value as 'out' | 'in')}
                className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg"
              >
                <option value="out">Stock-Out (− Deduct Units)</option>
                <option value="in">Count Correction (+ Add Units)</option>
              </select>
            </div>

            <div>
              <label htmlFor="so-qty" className="block text-xs font-medium text-neutral-700 mb-1">
                Quantity *
              </label>
              <input
                id="so-qty"
                type="number"
                min={1}
                required
                value={adjQty}
                onChange={(e) => setAdjQty(Number(e.target.value))}
                className="w-full px-3 py-2.5 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2 space-y-2">
              <label htmlFor="so-reason" className="block text-xs font-medium text-neutral-700">
                Audit Reason / Reference *
              </label>
              <div className="flex flex-wrap gap-1.5">
                {STOCK_OUT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAdjReason(preset)}
                    className={`px-2.5 py-1 text-[11px] rounded-md border ${
                      adjReason === preset
                        ? 'bg-[#123B25] text-[#FAF7F0] border-[#123B25]'
                        : 'bg-[#FAF7F0] text-neutral-700 border-neutral-200 hover:bg-[#F0EBDD]'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input
                id="so-reason"
                type="text"
                required
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Enter detailed adjustment reason..."
                className="w-full px-3 py-2.5 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          </div>

          {activeAdjProduct && (
            <div className="text-xs font-mono bg-[#FAF7F0] px-3 py-2.5 rounded-lg border border-[#C5A34A]/35 flex flex-wrap justify-between gap-2">
              <span>Current Stock: {activeAdjProduct.currentStock}</span>
              <span>
                Projected Stock:{' '}
                <strong
                  className={
                    adjDirection === 'out' && activeAdjProduct.currentStock - adjQty < 0
                      ? 'text-red-700'
                      : 'text-[#123B25]'
                  }
                >
                  {adjDirection === 'out'
                    ? activeAdjProduct.currentStock - adjQty
                    : activeAdjProduct.currentStock + adjQty}
                </strong>
              </span>
            </div>
          )}

          {activeAdminRole === 'super_admin' && adjDirection === 'out' && (
            <label className="inline-flex items-center gap-2 text-xs text-neutral-700">
              <input
                type="checkbox"
                checked={adjAllowNegative}
                onChange={(e) => setAdjAllowNegative(e.target.checked)}
                className="accent-[#123B25]"
              />
              <span>Super Admin Override: allow stock to drop below zero</span>
            </label>
          )}

          <div>
            <button
              type="submit"
              disabled={savingStockOut}
              className="px-6 py-2.5 bg-[#123B25] text-[#FAF7F0] text-sm font-medium rounded-lg hover:bg-[#0B2618] disabled:opacity-60"
            >
              {savingStockOut ? 'Committing Adjustment...' : 'Commit Stock Adjustment'}
            </button>
          </div>
        </form>
      )}

      {/* Tab 4: Immutable Stock Movement Ledger with Search, Type Filter & CSV Export */}
      {subTab === 'ledger' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-neutral-200 p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            <div className="md:col-span-6 relative">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Search product, SKU, batch, reason, or staff..."
                aria-label="Search stock ledger"
                className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
            <select
              value={ledgerTypeFilter}
              onChange={(e) => setLedgerTypeFilter(e.target.value)}
              aria-label="Filter ledger by movement type"
              className="md:col-span-4 px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            >
              <option value="all">All Movement Types</option>
              <option value="stock_in">Stock-In (+)</option>
              <option value="order_deduction">Order Deduction (−)</option>
              <option value="cancel_restore">Cancel Restore (+)</option>
              <option value="return_restore">Return Restore (+)</option>
              <option value="adjustment">Manual Stock-Out / Adjustment</option>
            </select>
            <button
              type="button"
              onClick={handleExportLedger}
              className="md:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>Export CSV</span>
            </button>
          </div>

          <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 text-xs text-neutral-500 bg-neutral-50">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4 text-right">Delta</th>
                  <th className="py-3 px-4 text-right">New Stock</th>
                  <th className="py-3 px-4">Reason / Reference</th>
                  <th className="py-3 px-4">User</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 tabular-nums">
                {paginatedMovements.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 px-4 text-center text-xs text-neutral-500">
                      No stock ledger entries match the current filter.
                    </td>
                  </tr>
                ) : (
                  paginatedMovements.map((m) => (
                    <tr key={m.id}>
                      <td className="py-3 px-4 text-xs font-mono text-neutral-500">
                        {m.createdAt.slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#123B25]">{m.productName}</div>
                        <div className="text-xs font-mono text-neutral-500">{m.sku}</div>
                      </td>
                      <td className="py-3 px-4 text-xs capitalize">{m.type.replace(/_/g, ' ')}</td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-semibold ${
                          m.quantityDelta > 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </td>
                      <td className="py-3 px-4 text-right font-mono">{m.newStock}</td>
                      <td className="py-3 px-4 text-xs text-neutral-700">{m.reason}</td>
                      <td className="py-3 px-4 text-xs text-neutral-500">{m.performedBy}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <DataPagination
              totalItems={filteredMovements.length}
              page={ledgerPage}
              pageSize={ledgerPageSize}
              onPageChange={setLedgerPage}
              onPageSizeChange={setLedgerPageSize}
              itemLabel="movements"
            />
          </div>
        </div>
      )}

      {/* Purchase History Tab */}
      {subTab === 'purchase_history' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={purchaseSearch}
                onChange={(e) => {
                  setPurchaseSearch(e.target.value);
                  setPurchasePage(1);
                }}
                placeholder="Search PO number, supplier, product, or batch..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                downloadCsvFile(
                  exportPurchasesToCsv(filteredPurchases),
                  `orliva-purchases-${new Date().toISOString().slice(0, 10)}.csv`
                );
                pushToast(`Exported ${filteredPurchases.length} purchase orders to CSV.`, 'success');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
            >
              <Download className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>Export Purchases CSV</span>
            </button>
          </div>

          <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 text-xs text-neutral-500 bg-neutral-50">
                  <th className="py-3 px-4">PO &amp; Date</th>
                  <th className="py-3 px-4">Supplier</th>
                  <th className="py-3 px-4">Product &amp; Batch</th>
                  <th className="py-3 px-4 text-right">Qty</th>
                  <th className="py-3 px-4 text-right">Total Cost</th>
                  <th className="py-3 px-4 text-right">Paid</th>
                  <th className="py-3 px-4 text-right">Due</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 tabular-nums">
                {paginatedPurchases.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 px-4 text-center text-xs text-neutral-500">
                      No purchase orders found.
                    </td>
                  </tr>
                ) : (
                  paginatedPurchases.map((po) => (
                    <tr key={po.id} className="hover:bg-neutral-50">
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-semibold text-[#123B25]">{po.poNumber || po.id}</div>
                        <div className="text-[11px] text-neutral-400">{po.createdAt.slice(0, 10)}</div>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-neutral-800">{po.supplierName}</td>
                      <td className="py-3 px-4">
                        <div className="text-xs font-medium text-[#123B25]">{po.productName}</div>
                        <div className="text-[11px] font-mono text-neutral-500">Batch: {po.batchNumber}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono">{po.quantity}</td>
                      <td className="py-3 px-4 text-right font-mono">{formatBDT(po.totalCost)}</td>
                      <td className="py-3 px-4 text-right font-mono text-emerald-700">{formatBDT(po.paidAmount)}</td>
                      <td className="py-3 px-4 text-right font-mono text-amber-700">
                        {formatBDT(po.dueAmount ?? Math.max(0, po.totalCost - po.paidAmount))}
                      </td>
                      <td className="py-3 px-4 text-xs capitalize font-medium">{po.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <DataPagination
              totalItems={filteredPurchases.length}
              page={purchasePage}
              pageSize={purchasePageSize}
              onPageChange={setPurchasePage}
              onPageSizeChange={setPurchasePageSize}
              itemLabel="purchase orders"
            />
          </div>
        </div>
      )}

      {/* Supplier Management Submodule */}
      {subTab === 'suppliers' && <AdminSuppliers />}

      {/* Product-wise Stock Valuation Report */}
      {subTab === 'stock_report' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#123B25]">
                Product-wise Stock Valuation Report
              </h2>
              <p className="text-xs text-neutral-500">
                Physical inventory valuation at purchase cost vs retail value, reserved holds, and total units sold.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  exportReportToExcelCsv({
                    filenamePrefix: 'orliva-product-stock-report',
                    columns: [
                      { key: 'sku', label: 'SKU' },
                      { key: 'product', label: 'Product' },
                      { key: 'category', label: 'Category' },
                      { key: 'physical', label: 'Physical', align: 'right' },
                      { key: 'reserved', label: 'Reserved', align: 'right' },
                      { key: 'available', label: 'Available', align: 'right' },
                      { key: 'sold', label: 'Sold', align: 'right' },
                      { key: 'unitCost', label: 'Unit Cost', align: 'right' },
                      { key: 'sellingPrice', label: 'Selling Price', align: 'right' },
                      { key: 'costVal', label: 'Cost Valuation', align: 'right' },
                      { key: 'retailVal', label: 'Retail Valuation', align: 'right' },
                    ],
                    rows: stockValuationRows.map((r) => ({
                      sku: r.product.sku,
                      product: r.product.name,
                      category: r.product.category,
                      physical: r.physical,
                      reserved: r.reserved,
                      available: r.available,
                      sold: r.soldUnits,
                      unitCost: r.product.purchasePrice,
                      sellingPrice: r.product.sellingPrice,
                      costVal: r.costValue,
                      retailVal: r.retailValue,
                    })),
                  });
                  pushToast('Exported Product-wise Stock Report (CSV/Excel).', 'success');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#123B25]/25 bg-white text-[#123B25] text-xs font-medium rounded-lg hover:bg-[#FAF7F0]"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span>Excel / CSV</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  exportReportToPdf({
                    title: 'Product-wise Stock Valuation Report',
                    subtitle: `Total SKUs: ${stockValuationRows.length}`,
                    filenamePrefix: 'orliva-product-stock-report',
                    summaryStats: [
                      { label: 'Physical Units', value: String(health.totalPhysicalUnits) },
                      { label: 'Available Units', value: String(health.totalAvailableUnits) },
                      { label: 'Cost Valuation', value: formatBDT(health.totalPurchaseCostValue) },
                      { label: 'Retail Valuation', value: formatBDT(health.totalRetailValue) },
                    ],
                    columns: [
                      { key: 'sku', label: 'SKU' },
                      { key: 'product', label: 'Product' },
                      { key: 'category', label: 'Category' },
                      { key: 'physical', label: 'Phys', align: 'right' },
                      { key: 'available', label: 'Avail', align: 'right' },
                      { key: 'sold', label: 'Sold', align: 'right' },
                      { key: 'costVal', label: 'Cost Val', align: 'right' },
                      { key: 'retailVal', label: 'Retail Val', align: 'right' },
                    ],
                    rows: stockValuationRows.map((r) => ({
                      sku: r.product.sku,
                      product: r.product.name,
                      category: r.product.category,
                      physical: r.physical,
                      available: r.available,
                      sold: r.soldUnits,
                      costVal: formatBDT(r.costValue),
                      retailVal: formatBDT(r.retailValue),
                    })),
                  });
                  pushToast('Downloaded Product-wise Stock Report PDF.', 'success');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
              >
                <Download className="w-3.5 h-3.5 text-[#DFC784]" />
                <span>Download PDF</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 text-xs text-neutral-500 bg-neutral-50">
                  <th className="py-3 px-4">Product &amp; SKU</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-right">Physical</th>
                  <th className="py-3 px-4 text-right">Reserved</th>
                  <th className="py-3 px-4 text-right">Available</th>
                  <th className="py-3 px-4 text-right">Units Sold</th>
                  <th className="py-3 px-4 text-right">Cost Value</th>
                  <th className="py-3 px-4 text-right">Retail Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 tabular-nums">
                {paginatedReportRows.map((row) => (
                  <tr key={row.product.id} className="hover:bg-neutral-50">
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#123B25]">{row.product.name}</div>
                      <div className="text-xs font-mono text-neutral-500">{row.product.sku}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-neutral-600">{row.product.category}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-[#123B25]">{row.physical}</td>
                    <td className="py-3 px-4 text-right font-mono text-amber-700">{row.reserved}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-700">{row.available}</td>
                    <td className="py-3 px-4 text-right font-mono">{row.soldUnits}</td>
                    <td className="py-3 px-4 text-right font-mono">{formatBDT(row.costValue)}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-[#123B25]">
                      {formatBDT(row.retailValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <DataPagination
              totalItems={stockValuationRows.length}
              page={reportPage}
              pageSize={reportPageSize}
              onPageChange={setReportPage}
              onPageSizeChange={setReportPageSize}
              itemLabel="SKUs"
            />
          </div>
        </div>
      )}

      {/* Tab 5: Add New Product Form with Bilingual Studio & AI Generation */}
      {subTab === 'add_product' && (
        <form
          onSubmit={handleAddProduct}
          className="bg-white rounded-xl border border-neutral-200 p-6 max-w-5xl space-y-6"
        >
          <div className="flex items-center gap-2 text-[#123B25]">
            <Plus className="w-5 h-5" />
            <h2 className="font-serif text-2xl font-semibold">Add New Catalog Product</h2>
          </div>

          {newProductError && (
            <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {newProductError}
            </p>
          )}

          {/* Core SKU, Category, Pricing & Stock */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="np-sku" className="block text-xs font-medium text-neutral-700 mb-1">
                Unique SKU *
              </label>
              <input
                id="np-sku"
                type="text"
                required
                value={newProductDraft.sku}
                onChange={(e) => setNewProductDraft({ ...newProductDraft, sku: e.target.value.toUpperCase() })}
                placeholder="ORL-LIP-011"
                className="w-full px-3.5 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="np-barcode" className="block text-xs font-medium text-neutral-700 mb-1">
                Barcode (Auto if blank)
              </label>
              <input
                id="np-barcode"
                type="text"
                value={newProductDraft.barcode}
                onChange={(e) => setNewProductDraft({ ...newProductDraft, barcode: e.target.value })}
                placeholder="8941100..."
                className="w-full px-3.5 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="np-brand" className="block text-xs font-medium text-neutral-700 mb-1">
                Brand *
              </label>
              <input
                id="np-brand"
                type="text"
                required
                value={newProductDraft.brand}
                onChange={(e) => setNewProductDraft({ ...newProductDraft, brand: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="np-cat" className="block text-xs font-medium text-neutral-700 mb-1">
                Category *
              </label>
              <select
                id="np-cat"
                value={newProductDraft.category}
                onChange={(e) =>
                  setNewProductDraft({ ...newProductDraft, category: e.target.value as ProductCategory })
                }
                className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-lg"
              >
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="np-purchase" className="block text-xs font-medium text-neutral-700 mb-1">
                Purchase Cost (BDT) *
              </label>
              <input
                id="np-purchase"
                type="number"
                min={0}
                required
                value={newProductDraft.purchasePrice}
                onChange={(e) => setNewProductDraft({ ...newProductDraft, purchasePrice: Number(e.target.value) })}
                className="w-full px-3.5 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="np-selling" className="block text-xs font-medium text-neutral-700 mb-1">
                Selling Price (BDT) *
              </label>
              <input
                id="np-selling"
                type="number"
                min={1}
                required
                value={newProductDraft.sellingPrice}
                onChange={(e) => setNewProductDraft({ ...newProductDraft, sellingPrice: Number(e.target.value) })}
                className="w-full px-3.5 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="np-regular" className="block text-xs font-medium text-neutral-700 mb-1">
                Regular Price (BDT) *
              </label>
              <input
                id="np-regular"
                type="number"
                min={1}
                required
                value={newProductDraft.regularPrice}
                onChange={(e) => setNewProductDraft({ ...newProductDraft, regularPrice: Number(e.target.value) })}
                className="w-full px-3.5 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="np-stock" className="block text-xs font-medium text-neutral-700 mb-1">
                Initial Stock *
              </label>
              <input
                id="np-stock"
                type="number"
                min={0}
                required
                value={newProductDraft.currentStock}
                onChange={(e) => setNewProductDraft({ ...newProductDraft, currentStock: Number(e.target.value) })}
                className="w-full px-3.5 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="np-alert" className="block text-xs font-medium text-neutral-700 mb-1">
                Min Stock Alert *
              </label>
              <input
                id="np-alert"
                type="number"
                min={0}
                required
                value={newProductDraft.minStockAlert}
                onChange={(e) => setNewProductDraft({ ...newProductDraft, minStockAlert: Number(e.target.value) })}
                className="w-full px-3.5 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="np-origin" className="block text-xs font-medium text-neutral-700 mb-1">
                Country of Origin
              </label>
              <input
                id="np-origin"
                type="text"
                value={newProductDraft.countryOfOrigin}
                onChange={(e) => setNewProductDraft({ ...newProductDraft, countryOfOrigin: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="np-size" className="block text-xs font-medium text-neutral-700 mb-1">
                Size / Volume
              </label>
              <input
                id="np-size"
                type="text"
                value={newProductDraft.size}
                onChange={(e) => setNewProductDraft({ ...newProductDraft, size: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="np-expiry" className="block text-xs font-medium text-neutral-700 mb-1">
                Expiry Date
              </label>
              <input
                id="np-expiry"
                type="date"
                value={newProductDraft.expiryDate}
                onChange={(e) => setNewProductDraft({ ...newProductDraft, expiryDate: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          </div>

          {/* Bilingual Copy & Gemini AI Description Studio */}
          <ProductTranslationEditor
            key={addDraftKey}
            draft={newProductDraft}
            onChange={setNewProductDraft}
            onApproveAndSave={submitNewProduct}
            savingProduct={savingNewProduct}
            imageUploading={addImageUploading}
            idPrefix="add-prod"
          />

          <div id="add-prod-main-image-section" className="space-y-4 pt-2 border-t border-neutral-200">
            <ImageUploader
              label="Main Product Image"
              value={newProductDraft.imageUrl}
              productId={newProductDraft.id}
              onUploadingChange={setAddImageUploading}
              onChange={(url) =>
                setNewProductDraft((prev) => ({
                  ...prev,
                  imageUrl: url,
                  mainImageUrl: url && !url.startsWith('data:') ? url : undefined,
                  imageStoragePath: url ? prev.imageStoragePath : undefined,
                  imageUpdatedAt: new Date().toISOString(),
                }))
              }
              onUploadComplete={(meta) =>
                setNewProductDraft((prev) => ({
                  ...prev,
                  imageUrl: meta.url,
                  mainImageUrl: meta.url.startsWith('data:') ? undefined : meta.url,
                  imageStoragePath: meta.storagePath,
                  imageUpdatedAt: meta.updatedAt,
                }))
              }
              helperText="Primary product catalog image."
            />

            <ImageUploader
              label="Additional Product Gallery Images"
              value=""
              productId={newProductDraft.id}
              onChange={() => {}}
              onUploadingChange={setAddImageUploading}
              multiple={true}
              multipleValues={newProductDraft.gallery || []}
              onMultipleChange={(urls) =>
                setNewProductDraft((prev) => ({
                  ...prev,
                  gallery: urls,
                  galleryImageUrls: urls.filter((u) => !u.startsWith('data:')),
                }))
              }
              helperText="Add extra angle/detail shots for product gallery."
            />
          </div>

          <button
            type="submit"
            disabled={savingNewProduct || addImageUploading}
            className="px-6 py-2.5 bg-[#123B25] text-[#FAF7F0] text-sm font-medium rounded-lg hover:bg-[#0B2618] disabled:opacity-60"
          >
            {savingNewProduct ? 'Saving Product...' : addImageUploading ? 'Uploading Image...' : 'Save Product to Catalog'}
          </button>
        </form>
      )}

      {/* Edit Product Modal */}
      {editingProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Edit ${editingProduct.name}`}
        >
          <form
            key={editingProduct.id}
            onSubmit={handleSaveEditProduct}
            className="bg-white rounded-xl max-w-5xl w-full p-6 space-y-5 max-h-[92vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-3">
              <div>
                <h3 className="font-serif text-2xl font-semibold text-[#123B25]">
                  Edit Product — {editingProduct.sku}
                </h3>
                <p className="text-xs text-neutral-500 font-mono">
                  ID: {editingProduct.id} · Physical: {editingProduct.currentStock} · Reserved:{' '}
                  {getProductStock(editingProduct.id).reservedStock} · Available:{' '}
                  {Math.max(0, editingProduct.currentStock - getProductStock(editingProduct.id).reservedStock)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="px-3 py-1.5 border border-neutral-300 text-xs rounded-lg hover:bg-neutral-50"
              >
                Close
              </button>
            </div>

            {editError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {editError}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
              <div>
                <label className="block text-xs text-neutral-600 mb-1">SKU *</label>
                <input
                  type="text"
                  required
                  value={editingProduct.sku}
                  onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Brand *</label>
                <input
                  type="text"
                  required
                  value={editingProduct.brand}
                  onChange={(e) => setEditingProduct({ ...editingProduct, brand: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Category *</label>
                <select
                  value={editingProduct.category}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, category: e.target.value as ProductCategory })
                  }
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                >
                  {PRODUCT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Purchase Cost (BDT) *</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={editingProduct.purchasePrice}
                  onChange={(e) => setEditingProduct({ ...editingProduct, purchasePrice: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Selling Price (BDT) *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={editingProduct.sellingPrice}
                  onChange={(e) => setEditingProduct({ ...editingProduct, sellingPrice: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Regular Price (BDT) *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={editingProduct.regularPrice}
                  onChange={(e) => setEditingProduct({ ...editingProduct, regularPrice: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#123B25] mb-1">
                  Physical Stock (On Hand) *
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={editingProduct.currentStock}
                  onChange={(e) =>
                    setEditingProduct({
                      ...editingProduct,
                      currentStock: Math.max(0, Math.round(Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full px-3 py-2 font-mono font-semibold border border-[#123B25]/40 bg-[#FAF7F0] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Min Stock Alert *</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={editingProduct.minStockAlert}
                  onChange={(e) => setEditingProduct({ ...editingProduct, minStockAlert: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Size / Volume</label>
                <input
                  type="text"
                  value={editingProduct.size}
                  onChange={(e) => setEditingProduct({ ...editingProduct, size: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Country of Origin</label>
                <input
                  type="text"
                  value={editingProduct.countryOfOrigin}
                  onChange={(e) => setEditingProduct({ ...editingProduct, countryOfOrigin: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Batch Number</label>
                <input
                  type="text"
                  value={editingProduct.batchNumber}
                  onChange={(e) => setEditingProduct({ ...editingProduct, batchNumber: e.target.value })}
                  className="w-full px-3 py-2 font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-600 mb-1">Expiry Date</label>
                <input
                  type="date"
                  value={editingProduct.expiryDate}
                  onChange={(e) => setEditingProduct({ ...editingProduct, expiryDate: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                />
              </div>
              {editingProduct.currentStock !== editingOriginalStock && (
                <div className="sm:col-span-2 lg:col-span-4 bg-[#FAF7F0] border border-[#C5A34A]/50 rounded-lg p-3 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#123B25]">
                      Physical Stock Change: {editingOriginalStock} → {editingProduct.currentStock} (
                      {editingProduct.currentStock - editingOriginalStock > 0 ? '+' : ''}
                      {editingProduct.currentStock - editingOriginalStock} units)
                    </span>
                    <span className="font-mono text-neutral-600">
                      New Available: {Math.max(0, editingProduct.currentStock - getProductStock(editingProduct.id).reservedStock)}
                    </span>
                  </div>
                  <input
                    type="text"
                    value={editStockReason}
                    onChange={(e) => setEditStockReason(e.target.value)}
                    placeholder="Reason for stock adjustment (recorded automatically in Stock Movement Ledger)..."
                    className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-md bg-white"
                  />
                </div>
              )}
            </div>

            {/* Bilingual Names, Descriptions, Benefits, Usage & AI Studio */}
            <ProductTranslationEditor
              key={editingProduct.id}
              draft={editingProduct}
              onChange={setEditingProduct}
              onApproveAndSave={submitEditProduct}
              savingProduct={savingEditProduct}
              imageUploading={editImageUploading}
              imageSaving={savingEditImage}
              idPrefix={`edit-${editingProduct.id}`}
            />

            <div id={`edit-${editingProduct.id}-main-image-section`} className="space-y-4 border-t border-neutral-200 pt-4">
              <h4 className="font-serif text-base font-semibold text-[#123B25]">Product Image Management</h4>
              <ImageUploader
                label="Main Product Image"
                value={editingProduct.imageUrl || ''}
                productId={editingProduct.id}
                onUploadingChange={setEditImageUploading}
                onChange={(url) =>
                  setEditingProduct((prev) =>
                    prev
                      ? {
                          ...prev,
                          imageUrl: url,
                          mainImageUrl: url && !url.startsWith('data:') ? url : undefined,
                          imageStoragePath: url ? prev.imageStoragePath : undefined,
                          imageUpdatedAt: new Date().toISOString(),
                        }
                      : prev
                  )
                }
                onUploadComplete={handleEditPrimaryImageUploaded}
                helperText="Upload, change, or replace main product image."
              />
              <ImageUploader
                label="Product Gallery Images"
                value=""
                productId={editingProduct.id}
                onUploadingChange={setEditImageUploading}
                onChange={() => {}}
                multiple={true}
                multipleValues={editingProduct.gallery || []}
                onMultipleChange={(urls) =>
                  setEditingProduct((prev) =>
                    prev
                      ? {
                          ...prev,
                          gallery: urls,
                          galleryImageUrls: urls.filter((u) => !u.startsWith('data:')),
                        }
                      : prev
                  )
                }
                helperText="Upload additional angles or packaging views."
              />
            </div>

            <p className="text-[11px] text-neutral-500">
              Any change to Physical Stock (On Hand) is committed atomically to Firestore and automatically logged in the Stock Movement Ledger.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={savingEditProduct}
                onClick={() => setEditingProduct(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEditProduct}
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] disabled:opacity-60"
              >
                {savingEditProduct ? 'Saving Changes...' : 'Save Product Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Product Confirmation Modal */}
      {deletingProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Product"
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="font-serif text-2xl font-semibold text-[#123B25]">Delete Product from Catalog?</h3>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Permanently remove <strong>{deletingProduct.name}</strong> ({deletingProduct.sku})? Historical order and
              stock ledger entries will be preserved for audit compliance.
            </p>
            <div className="flex justify-end gap-2 pt-2">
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
                className="px-4 py-2 bg-red-700 text-white text-xs font-medium rounded-lg hover:bg-red-800"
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
