import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Download,
  Flame,
  Megaphone,
  Mail,
  Percent,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Truck,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { Coupon, Product } from '../../types/orliva';
import { formatBDT } from '../../utils/commerce';
import { exportReportToExcelCsv } from '../../utils/reportExports';
import { DataPagination } from '../../components/admin/DataPagination';
import { AdminHomepageAdvertising } from './AdminHomepageAdvertising';

type MarketingTab =
  | 'coupons'
  | 'discounts'
  | 'flash_sale'
  | 'promo_banner'
  | 'homepage_campaign'
  | 'featured'
  | 'best_sellers'
  | 'new_arrivals'
  | 'free_delivery'
  | 'newsletter';

interface AdminMarketingProps {
  activeSubmenu?: string;
}

const VALID_TABS: MarketingTab[] = [
  'coupons',
  'discounts',
  'flash_sale',
  'promo_banner',
  'homepage_campaign',
  'featured',
  'best_sellers',
  'new_arrivals',
  'free_delivery',
  'newsletter',
];

export const AdminMarketing: React.FC<AdminMarketingProps> = ({ activeSubmenu }) => {
  const {
    coupons,
    addCoupon,
    toggleCouponActive,
    storeSettings,
    updateStoreSettings,
    reviews,
    toggleReviewApproval,
    products,
    saveProduct,
    newsletterSubscribers,
    refreshNewsletterSubscribers,
    deleteNewsletterSubscriber,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<MarketingTab>('coupons');

  useEffect(() => {
    if (activeSubmenu && VALID_TABS.includes(activeSubmenu as MarketingTab)) {
      setTab(activeSubmenu as MarketingTab);
    }
  }, [activeSubmenu]);

  // Coupons form state
  const [code, setCode] = useState('');
  const [type, setType] = useState<Coupon['type']>('percentage');
  const [value, setValue] = useState(15);
  const [minOrder, setMinOrder] = useState(1500);
  const [expiresAt, setExpiresAt] = useState('2027-06-30');
  const [couponPage, setCouponPage] = useState(1);
  const [couponPageSize, setCouponPageSize] = useState(20);

  // Banner / Flash Sale / Free Delivery state
  const [heroTitle, setHeroTitle] = useState(storeSettings.heroTitle);
  const [heroSubtitle, setHeroSubtitle] = useState(storeSettings.heroSubtitle);
  const [announcement, setAnnouncement] = useState(storeSettings.announcement);
  const [flashSaleActive, setFlashSaleActive] = useState(storeSettings.flashSaleActive);
  const [flashSaleLabel, setFlashSaleLabel] = useState(storeSettings.flashSaleLabel);
  const [seoTitle, setSeoTitle] = useState(storeSettings.seoTitle);
  const [seoDescription, setSeoDescription] = useState(storeSettings.seoDescription);
  const [freeDeliveryThreshold, setFreeDeliveryThreshold] = useState<number>(
    storeSettings.freeDeliveryThreshold ?? 5000
  );

  // Discounts & product placement filters + pagination
  const [prodSearch, setProdSearch] = useState('');
  const [prodPage, setProdPage] = useState(1);
  const [prodPageSize, setProdPageSize] = useState(20);
  const [discountInputs, setDiscountInputs] = useState<Record<string, string>>({});

  // Newsletter filters + pagination
  const [subSearch, setSubSearch] = useState('');
  const [subPage, setSubPage] = useState(1);
  const [subPageSize, setSubPageSize] = useState(20);
  const [refreshingSubs, setRefreshingSubs] = useState(false);

  useEffect(() => {
    setHeroTitle(storeSettings.heroTitle);
    setHeroSubtitle(storeSettings.heroSubtitle);
    setAnnouncement(storeSettings.announcement);
    setFlashSaleActive(storeSettings.flashSaleActive);
    setFlashSaleLabel(storeSettings.flashSaleLabel);
    setSeoTitle(storeSettings.seoTitle);
    setSeoDescription(storeSettings.seoDescription);
    setFreeDeliveryThreshold(storeSettings.freeDeliveryThreshold ?? 5000);
  }, [storeSettings]);

  const handleAddCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim().length < 3) return;
    addCoupon({
      code: code.trim().toUpperCase(),
      type,
      value: type === 'free_delivery' ? 0 : Number(value),
      minOrderAmount: Number(minOrder),
      active: true,
      expiresAt,
    });
    setCode('');
  };

  const handleSaveSettings = async (e: React.FormEvent, msg?: string) => {
    e.preventDefault();
    await updateStoreSettings(
      {
        heroTitle,
        heroSubtitle,
        announcement,
        flashSaleActive,
        flashSaleLabel,
        seoTitle,
        seoDescription,
        freeDeliveryThreshold: Math.max(0, Number(freeDeliveryThreshold) || 0),
      },
      msg || 'Marketing campaign settings updated!'
    );
  };

  const pagedCoupons = useMemo(() => {
    const start = (couponPage - 1) * couponPageSize;
    return coupons.slice(start, start + couponPageSize);
  }, [coupons, couponPage, couponPageSize]);

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, prodSearch]);

  const sortedPlacementProducts = useMemo(() => {
    const list = [...filteredProducts];
    if (tab === 'featured') {
      return list.sort((a, b) => Number(b.featured) - Number(a.featured));
    }
    if (tab === 'best_sellers') {
      return list.sort((a, b) => Number(b.bestSeller) - Number(a.bestSeller));
    }
    if (tab === 'new_arrivals') {
      return list.sort((a, b) => Number(b.newArrival) - Number(a.newArrival));
    }
    if (tab === 'discounts' || tab === 'flash_sale') {
      return list.sort((a, b) => Number(Boolean(b.discountPrice)) - Number(Boolean(a.discountPrice)));
    }
    return list;
  }, [filteredProducts, tab]);

  const pagedProducts = useMemo(() => {
    const start = (prodPage - 1) * prodPageSize;
    return sortedPlacementProducts.slice(start, start + prodPageSize);
  }, [sortedPlacementProducts, prodPage, prodPageSize]);

  const filteredSubscribers = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    return newsletterSubscribers.filter((s) => {
      if (!q) return true;
      return (
        s.email.toLowerCase().includes(q) ||
        (s.name || '').toLowerCase().includes(q) ||
        (s.source || '').toLowerCase().includes(q)
      );
    });
  }, [newsletterSubscribers, subSearch]);

  const pagedSubscribers = useMemo(() => {
    const start = (subPage - 1) * subPageSize;
    return filteredSubscribers.slice(start, start + subPageSize);
  }, [filteredSubscribers, subPage, subPageSize]);

  const handleApplyDiscount = (prod: Product, nextDiscount?: number) => {
    if (nextDiscount !== undefined && nextDiscount > 0 && nextDiscount >= prod.regularPrice) {
      pushToast('Discount price must be lower than Regular Price.', 'error');
      return;
    }
    const cleaned = nextDiscount && nextDiscount > 0 ? Math.round(nextDiscount) : undefined;
    saveProduct({
      ...prod,
      discountPrice: cleaned,
      sellingPrice: cleaned ?? prod.regularPrice,
      updatedAt: new Date().toISOString(),
    });
    setDiscountInputs((prev) => {
      const copy = { ...prev };
      delete copy[prod.id];
      return copy;
    });
  };

  const handleToggleProductFlag = (
    prod: Product,
    field: 'featured' | 'bestSeller' | 'newArrival' | 'trending'
  ) => {
    saveProduct({
      ...prod,
      [field]: !prod[field],
      updatedAt: new Date().toISOString(),
    });
  };

  const handleRefreshSubscribers = async () => {
    setRefreshingSubs(true);
    try {
      await refreshNewsletterSubscribers();
    } finally {
      setRefreshingSubs(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation Strip */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['coupons', 'Coupons'],
            ['discounts', 'Discount Offers'],
            ['flash_sale', 'Flash Sale'],
            ['promo_banner', 'Promo Banner & SEO'],
            ['homepage_campaign', 'Homepage Campaign'],
            ['featured', 'Featured Products'],
            ['best_sellers', 'Best Sellers'],
            ['new_arrivals', 'New Arrivals'],
            ['free_delivery', 'Free Delivery'],
            ['newsletter', `Newsletter (${newsletterSubscribers.length})`],
          ] as Array<[MarketingTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              setProdPage(1);
            }}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors ${
              tab === id
                ? 'bg-[#123B25] text-[#FAF7F0]'
                : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 1. Coupons */}
      {tab === 'coupons' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddCoupon}
            className="lg:col-span-4 bg-white rounded-xl border border-neutral-200 p-6 space-y-4 h-fit"
          >
            <div className="flex items-center gap-2 text-[#123B25]">
              <Tag className="w-4 h-4" />
              <h2 className="font-serif text-xl font-semibold">Create Coupon / Campaign</h2>
            </div>
            <input
              type="text"
              required
              minLength={3}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Code e.g., EID15 *"
              className="w-full px-3 py-2 text-sm font-mono uppercase border border-neutral-300 rounded-lg"
            />
            <select
              value={type}
              onChange={(e) => setType(e.target.value as Coupon['type'])}
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            >
              <option value="percentage">Percentage Discount (%)</option>
              <option value="fixed">Fixed Amount Discount (BDT)</option>
              <option value="free_delivery">Free Delivery Campaign</option>
            </select>
            {type !== 'free_delivery' && (
              <input
                type="number"
                min={1}
                value={value}
                onChange={(e) => setValue(Number(e.target.value))}
                placeholder={type === 'percentage' ? 'Discount %' : 'Discount BDT'}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            )}
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                min={0}
                value={minOrder}
                onChange={(e) => setMinOrder(Number(e.target.value))}
                placeholder="Min Order BDT"
                className="px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
            >
              Publish Coupon
            </button>
          </form>

          <div className="lg:col-span-8 bg-white rounded-xl border border-neutral-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <h2 className="font-serif text-xl font-semibold text-[#123B25]">Active Coupons &amp; Campaigns</h2>
              <button
                type="button"
                onClick={() => {
                  exportReportToExcelCsv({
                    filenamePrefix: 'orliva-coupons',
                    columns: [
                      { key: 'code', label: 'Coupon Code' },
                      { key: 'type', label: 'Type' },
                      { key: 'value', label: 'Value' },
                      { key: 'minOrder', label: 'Min Order (BDT)' },
                      { key: 'usageCount', label: 'Uses' },
                      { key: 'status', label: 'Status' },
                    ],
                    rows: coupons.map((c) => ({
                      code: c.code,
                      type: c.type,
                      value: c.value,
                      minOrder: c.minOrderAmount,
                      usageCount: c.usageCount,
                      status: c.active ? 'Active' : 'Paused',
                    })),
                  });
                  pushToast('Exported coupons to CSV.');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#123B25]/25 rounded-lg text-xs font-medium text-[#123B25] hover:bg-[#FAF7F0]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">Offer</th>
                    <th className="py-3 px-4 text-right">Min Order</th>
                    <th className="py-3 px-4 text-right">Uses</th>
                    <th className="py-3 px-4">Expires</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 tabular-nums">
                  {pagedCoupons.map((c) => (
                    <tr key={c.id}>
                      <td className="py-3 px-4 font-mono font-semibold text-[#123B25]">{c.code}</td>
                      <td className="py-3 px-4">
                        {c.type === 'percentage'
                          ? `${c.value}% Off`
                          : c.type === 'fixed'
                            ? `৳${c.value} Off`
                            : 'Free Delivery'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono">৳{c.minOrderAmount}</td>
                      <td className="py-3 px-4 text-right font-mono">{c.usageCount}</td>
                      <td className="py-3 px-4 font-mono text-neutral-500">{c.expiresAt || '—'}</td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => toggleCouponActive(c.id)}
                          className={`font-medium underline ${c.active ? 'text-emerald-700' : 'text-neutral-400'}`}
                        >
                          {c.active ? 'Active' : 'Paused'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <DataPagination
              totalItems={coupons.length}
              page={couponPage}
              pageSize={couponPageSize}
              onPageChange={setCouponPage}
              onPageSizeChange={setCouponPageSize}
              itemLabel="coupons"
            />
          </div>
        </div>
      )}

      {/* 2. Discount Offers */}
      {tab === 'discounts' && (
        <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
          <div className="p-5 border-b border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[#123B25]">
              <Percent className="w-5 h-5" />
              <div>
                <h2 className="font-serif text-xl font-semibold">Product Discount Offers</h2>
                <p className="text-xs text-neutral-500">
                  Set promotional discount prices that synchronize immediately to product cards, badges, and checkout totals.
                </p>
              </div>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={prodSearch}
                onChange={(e) => {
                  setProdSearch(e.target.value);
                  setProdPage(1);
                }}
                placeholder="Search SKU or product..."
                className="w-full pl-8 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4 text-right">Regular Price</th>
                  <th className="py-3 px-4 text-right">Current Selling</th>
                  <th className="py-3 px-4 text-right">Discount %</th>
                  <th className="py-3 px-4">Set Offer Price (BDT)</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 tabular-nums">
                {pagedProducts.map((p) => {
                  const hasOffer = Boolean(p.discountPrice && p.discountPrice < p.regularPrice);
                  const pct =
                    hasOffer && p.regularPrice > 0
                      ? Math.round(((p.regularPrice - (p.discountPrice || p.sellingPrice)) / p.regularPrice) * 100)
                      : 0;
                  const draftVal = discountInputs[p.id] ?? String(p.discountPrice || '');
                  return (
                    <tr key={p.id}>
                      <td className="py-3 px-4">
                        <div className="font-medium text-neutral-900">{p.name}</div>
                        <div className="font-mono text-[11px] text-neutral-400">{p.sku} · {p.category}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono">{formatBDT(p.regularPrice)}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-[#123B25]">
                        {formatBDT(p.discountPrice || p.sellingPrice)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono">
                        {pct > 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-semibold">
                            -{pct}%
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <input
                          type="number"
                          min={0}
                          max={Math.max(1, p.regularPrice - 1)}
                          value={draftVal}
                          onChange={(e) =>
                            setDiscountInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          placeholder={`< ${p.regularPrice}`}
                          className="w-28 px-2.5 py-1.5 text-xs font-mono border border-neutral-300 rounded-lg"
                        />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => handleApplyDiscount(p, Number(draftVal))}
                          className="px-2.5 py-1 bg-[#123B25] text-[#FAF7F0] rounded-lg hover:bg-[#0B2618]"
                        >
                          Apply
                        </button>
                        {p.discountPrice && (
                          <button
                            type="button"
                            onClick={() => handleApplyDiscount(p, undefined)}
                            className="px-2.5 py-1 border border-neutral-300 text-neutral-600 rounded-lg hover:bg-neutral-50"
                          >
                            Clear
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <DataPagination
            totalItems={sortedPlacementProducts.length}
            page={prodPage}
            pageSize={prodPageSize}
            onPageChange={setProdPage}
            onPageSizeChange={setProdPageSize}
            itemLabel="products"
          />
        </div>
      )}

      {/* 3. Flash Sale */}
      {tab === 'flash_sale' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => handleSaveSettings(e, 'Flash Sale banner & schedule updated!')}
            className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[#123B25]">
                <Flame className="w-5 h-5 text-amber-600" />
                <h2 className="font-serif text-2xl font-semibold">Flash Sale Campaign Control</h2>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#123B25] cursor-pointer">
                <input
                  type="checkbox"
                  checked={flashSaleActive}
                  onChange={(e) => setFlashSaleActive(e.target.checked)}
                  className="accent-[#123B25] w-4 h-4"
                />
                <span>{flashSaleActive ? 'Flash Sale LIVE' : 'Flash Sale Paused'}</span>
              </label>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Flash Sale Hero / Banner Label
                </label>
                <input
                  type="text"
                  value={flashSaleLabel}
                  onChange={(e) => setFlashSaleLabel(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Top Storefront Announcement Strip
                </label>
                <input
                  type="text"
                  value={announcement}
                  onChange={(e) => setAnnouncement(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                />
              </div>
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
            >
              Save Flash Sale Status
            </button>
          </form>

          <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                Active Discounted Flash-Sale SKUs ({products.filter((p) => p.discountPrice).length})
              </h3>
              <button
                type="button"
                onClick={() => setTab('discounts')}
                className="text-xs font-semibold text-[#123B25] underline"
              >
                Edit Offer Prices →
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4 text-right">Regular</th>
                    <th className="py-3 px-4 text-right">Flash Price</th>
                    <th className="py-3 px-4 text-right">Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 tabular-nums">
                  {products
                    .filter((p) => p.discountPrice && p.discountPrice < p.regularPrice)
                    .map((p) => (
                      <tr key={p.id}>
                        <td className="py-3 px-4 font-medium text-neutral-900">{p.name}</td>
                        <td className="py-3 px-4 text-right font-mono line-through text-neutral-400">
                          {formatBDT(p.regularPrice)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-rose-700">
                          {formatBDT(p.discountPrice || p.sellingPrice)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono">{p.currentStock}</td>
                      </tr>
                    ))}
                  {products.filter((p) => p.discountPrice && p.discountPrice < p.regularPrice).length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-neutral-500">
                        No products currently have an active discount offer. Set one in Discount Offers.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. Promo Banner & SEO */}
      {tab === 'promo_banner' && (
        <form
          onSubmit={(e) => handleSaveSettings(e, 'Promotional banner & SEO settings saved!')}
          className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4"
        >
          <div className="flex items-center gap-2 text-[#123B25]">
            <Megaphone className="w-5 h-5" />
            <h2 className="font-serif text-2xl font-semibold">Promotional Banner &amp; Storefront SEO</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="mkt-hero-title" className="block text-xs font-medium text-neutral-700 mb-1">
                Homepage Hero Headline
              </label>
              <input
                id="mkt-hero-title"
                type="text"
                value={heroTitle}
                onChange={(e) => setHeroTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="mkt-announcement" className="block text-xs font-medium text-neutral-700 mb-1">
                Top Announcement Strip
              </label>
              <input
                id="mkt-announcement"
                type="text"
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="mkt-hero-sub" className="block text-xs font-medium text-neutral-700 mb-1">
                Hero Subheadline
              </label>
              <textarea
                id="mkt-hero-sub"
                rows={2}
                value={heroSubtitle}
                onChange={(e) => setHeroSubtitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="mkt-seo-title" className="block text-xs font-medium text-neutral-700 mb-1">
                Storefront SEO Meta Title
              </label>
              <input
                id="mkt-seo-title"
                type="text"
                value={seoTitle}
                onChange={(e) => setSeoTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="mkt-seo-desc" className="block text-xs font-medium text-neutral-700 mb-1">
                Storefront SEO Meta Description
              </label>
              <input
                id="mkt-seo-desc"
                type="text"
                value={seoDescription}
                onChange={(e) => setSeoDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          </div>

          <button
            type="submit"
            className="px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
          >
            Save Banner &amp; SEO Settings
          </button>
        </form>
      )}

      {/* 5. Homepage Campaign */}
      {tab === 'homepage_campaign' && <AdminHomepageAdvertising />}

      {/* 6-8. Featured, Best Sellers, New Arrivals */}
      {(tab === 'featured' || tab === 'best_sellers' || tab === 'new_arrivals') && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
            <div className="p-5 border-b border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[#123B25]">
                {tab === 'featured' ? (
                  <Star className="w-5 h-5 text-[#C5A34A]" />
                ) : tab === 'best_sellers' ? (
                  <Award className="w-5 h-5 text-[#123B25]" />
                ) : (
                  <Sparkles className="w-5 h-5 text-emerald-700" />
                )}
                <div>
                  <h2 className="font-serif text-xl font-semibold">
                    {tab === 'featured'
                      ? 'Featured Products Placement'
                      : tab === 'best_sellers'
                        ? 'Best Seller Section Placement'
                        : 'New Arrival Section Placement'}
                  </h2>
                  <p className="text-xs text-neutral-500">
                    Toggle homepage &amp; storefront section visibility flags per product.
                  </p>
                </div>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={prodSearch}
                  onChange={(e) => {
                    setProdSearch(e.target.value);
                    setProdPage(1);
                  }}
                  placeholder="Search products..."
                  className="w-full pl-8 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4 text-right">Price</th>
                    <th className="py-3 px-4 text-center">Featured</th>
                    <th className="py-3 px-4 text-center">Best Seller</th>
                    <th className="py-3 px-4 text-center">New Arrival</th>
                    <th className="py-3 px-4 text-center">Trending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {pagedProducts.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 px-4">
                        <div className="font-medium text-neutral-900">{p.name}</div>
                        <div className="font-mono text-[11px] text-neutral-400">{p.sku}</div>
                      </td>
                      <td className="py-3 px-4 text-neutral-600">{p.category}</td>
                      <td className="py-3 px-4 text-right font-mono">{formatBDT(p.sellingPrice)}</td>
                      <td className="py-3 px-4 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(p.featured)}
                          onChange={() => handleToggleProductFlag(p, 'featured')}
                          className="accent-[#123B25] w-4 h-4"
                        />
                      </td>
                      <td className="py-3 px-4 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(p.bestSeller)}
                          onChange={() => handleToggleProductFlag(p, 'bestSeller')}
                          className="accent-[#123B25] w-4 h-4"
                        />
                      </td>
                      <td className="py-3 px-4 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(p.newArrival)}
                          onChange={() => handleToggleProductFlag(p, 'newArrival')}
                          className="accent-[#123B25] w-4 h-4"
                        />
                      </td>
                      <td className="py-3 px-4 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(p.trending)}
                          onChange={() => handleToggleProductFlag(p, 'trending')}
                          className="accent-[#123B25] w-4 h-4"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <DataPagination
              totalItems={sortedPlacementProducts.length}
              page={prodPage}
              pageSize={prodPageSize}
              onPageChange={setProdPage}
              onPageSizeChange={setProdPageSize}
              itemLabel="products"
            />
          </div>

          {tab === 'featured' && (
            <div className="bg-white rounded-xl border border-neutral-200 p-5 space-y-3">
              <h3 className="font-serif text-xl font-semibold text-[#123B25]">Customer Review Moderation</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-72 overflow-y-auto">
                {reviews.map((r) => (
                  <div key={r.id} className="p-3 rounded-lg bg-neutral-50 border border-neutral-100 text-xs space-y-1">
                    <div className="flex justify-between items-center">
                      <span className="font-semibold text-[#123B25]">
                        {r.authorName} ({r.rating}★)
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleReviewApproval(r.id)}
                        className={`underline font-medium ${r.approved ? 'text-emerald-700' : 'text-amber-700'}`}
                      >
                        {r.approved ? 'Published (Hide)' : 'Hidden (Approve)'}
                      </button>
                    </div>
                    <p className="text-neutral-700">{r.comment}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 9. Free Delivery Campaign */}
      {tab === 'free_delivery' && (
        <form
          onSubmit={(e) => handleSaveSettings(e, 'Free delivery threshold updated!')}
          className="bg-white rounded-xl border border-neutral-200 p-6 space-y-5 max-w-2xl"
        >
          <div className="flex items-center gap-2 text-[#123B25]">
            <Truck className="w-5 h-5" />
            <h2 className="font-serif text-2xl font-semibold">Free Delivery Campaign Threshold</h2>
          </div>
          <p className="text-xs text-neutral-600 leading-relaxed">
            Orders equal to or above this cart subtotal automatically receive Free Standard Delivery at checkout (set to 0 to disable automatic threshold waiver).
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Free Delivery Threshold (BDT)
              </label>
              <input
                type="number"
                min={0}
                value={freeDeliveryThreshold}
                onChange={(e) => setFreeDeliveryThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                Announcement Strip Copy
              </label>
              <input
                type="text"
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
          >
            Save Free Delivery Rules
          </button>
        </form>
      )}

      {/* 10. Newsletter Management */}
      {tab === 'newsletter' && (
        <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
          <div className="p-5 border-b border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[#123B25]">
              <Mail className="w-5 h-5" />
              <div>
                <h2 className="font-serif text-xl font-semibold">Newsletter Subscribers</h2>
                <p className="text-xs text-neutral-500">
                  Synced from storefront newsletter signups ({newsletterSubscribers.length} total).
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={subSearch}
                  onChange={(e) => {
                    setSubSearch(e.target.value);
                    setSubPage(1);
                  }}
                  placeholder="Search email or source..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                onClick={handleRefreshSubscribers}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-neutral-300 rounded-lg text-xs font-medium hover:bg-neutral-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingSubs ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  exportReportToExcelCsv({
                    filenamePrefix: 'orliva-newsletter-subscribers',
                    columns: [
                      { key: 'email', label: 'Email' },
                      { key: 'name', label: 'Name' },
                      { key: 'source', label: 'Source' },
                      { key: 'subscribedAt', label: 'Subscribed Date' },
                    ],
                    rows: filteredSubscribers.map((s) => ({
                      email: s.email,
                      name: s.name || '',
                      source: s.source,
                      subscribedAt: s.subscribedAt.slice(0, 10),
                    })),
                  });
                  pushToast('Exported subscribers to CSV.');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#123B25] text-[#FAF7F0] rounded-lg text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5 text-[#DFC784]" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                  <th className="py-3 px-4">Email Address</th>
                  <th className="py-3 px-4">Name</th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4">Subscribed At</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {pagedSubscribers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-neutral-500">
                      No newsletter subscribers found.
                    </td>
                  </tr>
                ) : (
                  pagedSubscribers.map((sub) => (
                    <tr key={sub.id}>
                      <td className="py-3 px-4 font-mono font-medium text-[#123B25]">{sub.email}</td>
                      <td className="py-3 px-4">{sub.name || '—'}</td>
                      <td className="py-3 px-4 capitalize text-neutral-600">{sub.source}</td>
                      <td className="py-3 px-4 font-mono text-neutral-500">
                        {new Date(sub.subscribedAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => deleteNewsletterSubscriber(sub.id)}
                          aria-label={`Remove ${sub.email}`}
                          className="p-1.5 text-neutral-400 hover:text-red-700"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <DataPagination
            totalItems={filteredSubscribers.length}
            page={subPage}
            pageSize={subPageSize}
            onPageChange={setSubPage}
            onPageSizeChange={setSubPageSize}
            itemLabel="subscribers"
          />
        </div>
      )}
    </div>
  );
};
