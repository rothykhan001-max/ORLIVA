import React, { useEffect, useMemo, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { TRANSLATIONS } from '../data/i18n';
import { PRODUCT_CATEGORIES } from '../types/orliva';
import { ProductCard } from '../components/ProductCard';
import { getEffectiveProductPrice } from '../utils/commerce';
import {
  getLocalizedCategoryLabel,
  matchesMultilingualSearch,
} from '../utils/productLocalization';

export const ShopPage: React.FC = () => {
  const { products, categories, getProductStock, language, route } = useStore();
  const t = TRANSLATIONS[language];

  const availableCategories = useMemo(() => {
    const activeAdminCats = (categories || [])
      .filter((c) => c.active)
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((c) => c.name);
    const productCats = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));
    const combined = Array.from(new Set([...activeAdminCats, ...productCats]));
    return combined.length > 0 ? combined : [...PRODUCT_CATEGORIES];
  }, [categories, products]);

  const catalogMaxPrice = useMemo(() => {
    const highest = products.reduce((max, p) => Math.max(max, getEffectiveProductPrice(p) || 0), 4000);
    return Math.max(4000, Math.ceil(highest / 500) * 500);
  }, [products]);

  const [searchQuery, setSearchQuery] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('q') || '';
  });
  const [selectedCategory, setSelectedCategory] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('category') || 'All';
  });
  const [selectedBrand, setSelectedBrand] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('brand') || 'All';
  });
  const [inStockOnly, setInStockOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState<number>(catalogMaxPrice);
  const [sortBy, setSortBy] = useState<'popular' | 'price_asc' | 'price_desc' | 'newest'>('popular');

  useEffect(() => {
    setMaxPrice((prev) => (prev < catalogMaxPrice && prev === 4000 ? catalogMaxPrice : Math.min(prev, catalogMaxPrice)));
  }, [catalogMaxPrice]);

  // Keep category, brand & search filters synchronized whenever route query parameters change
  useEffect(() => {
    const queryStr = route.includes('?') ? route.split('?')[1] : '';
    const params = new URLSearchParams(queryStr);
    const urlCat = params.get('category');
    const urlBrand = params.get('brand');
    const urlQ = params.get('q');

    if (urlCat) {
      setSelectedCategory(urlCat);
    } else if (queryStr === '' || (!urlCat && (urlBrand || urlQ))) {
      setSelectedCategory('All');
    }

    if (urlBrand) {
      setSelectedBrand(urlBrand);
    } else if (queryStr === '' || (!urlBrand && (urlCat || urlQ))) {
      setSelectedBrand('All');
    }

    if (urlQ !== null) {
      setSearchQuery(urlQ);
    } else if (queryStr === '') {
      setSearchQuery('');
    }
  }, [route]);

  const brands = useMemo(() => {
    return Array.from(new Set(products.map((p) => p.brand))).sort();
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products
      .filter((p) => {
        if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
        if (selectedBrand !== 'All' && p.brand !== selectedBrand) return false;
        if (inStockOnly && getProductStock(p.id).availableStock <= 0) return false;
        if (getEffectiveProductPrice(p) > maxPrice) return false;
        if (searchQuery.trim() && !matchesMultilingualSearch(p, searchQuery)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'price_asc') return getEffectiveProductPrice(a) - getEffectiveProductPrice(b);
        if (sortBy === 'price_desc') return getEffectiveProductPrice(b) - getEffectiveProductPrice(a);
        if (sortBy === 'newest') return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        return b.reviewCount - a.reviewCount;
      });
  }, [products, getProductStock, selectedCategory, selectedBrand, inStockOnly, maxPrice, searchQuery, sortBy]);

  const hasActiveFilters =
    selectedCategory !== 'All' ||
    selectedBrand !== 'All' ||
    inStockOnly ||
    maxPrice < catalogMaxPrice ||
    searchQuery.trim().length > 0;

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('All');
    setSelectedBrand('All');
    setInStockOnly(false);
    setMaxPrice(catalogMaxPrice);
    setSortBy('popular');
  };

  return (
    <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 lg:py-14">
      <div className="mb-4 lg:mb-8 pb-4 lg:pb-7 border-b border-[#E7E1F6] flex flex-col md:flex-row md:items-end justify-between gap-2 lg:gap-4">
        <div>
          <p className="text-[10px] lg:text-xs font-semibold tracking-[0.14em] uppercase text-[#5A60B8] mb-1 lg:mb-2">
            ORLIVA Curated Apothecary
          </p>
          <h1 className="font-serif text-2xl sm:text-4xl lg:text-5xl font-semibold text-[#1B1E32] leading-tight">
            {selectedCategory === 'All'
              ? language === 'bn'
                ? 'সকল স্কিনকেয়ার ও বিউটি পণ্য'
                : 'All Beauty & Skincare'
              : getLocalizedCategoryLabel(selectedCategory, language)}
          </h1>
          {selectedBrand !== 'All' && (
            <p className="text-xs lg:text-sm text-[#5A60B8] mt-1 font-medium">Maison: {selectedBrand}</p>
          )}
          {searchQuery.trim() && (
            <p className="text-xs lg:text-sm text-[#5A60B8] mt-1 font-medium">
              {language === 'bn' ? `অনুসন্ধান: "${searchQuery}"` : `Filtering for "${searchQuery}"`}
            </p>
          )}
        </div>
        <p className="text-xs lg:text-sm text-[#4B506B] tabular-nums">
          {language === 'bn' ? (
            <>
              মোট {products.length} টির মধ্যে <strong className="text-[#1B1E32]">{filteredProducts.length}</strong> টি দেখানো হচ্ছে
            </>
          ) : (
            <>
              Showing <strong className="text-[#1B1E32]">{filteredProducts.length}</strong> of {products.length} formulations
            </>
          )}
        </p>
      </div>

      {/* Category Filter Row */}
      <div className="flex items-center gap-1.5 lg:gap-2 overflow-x-auto no-scrollbar pb-3 lg:pb-4 mb-4 lg:mb-6">
        <button
          type="button"
          onClick={() => setSelectedCategory('All')}
          aria-pressed={selectedCategory === 'All'}
          className={`px-3 py-1.5 lg:px-4 lg:py-2 text-[11px] lg:text-xs font-medium rounded-full whitespace-nowrap shrink-0 transition-all ${
            selectedCategory === 'All'
              ? 'bg-[#232745] text-white shadow-xs'
              : 'bg-[#F3EFFB] text-[#4B506B] hover:bg-[#E7E1F6] hover:text-[#1B1E32]'
          }`}
        >
          {t.allCategories}
        </button>
        {availableCategories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            aria-pressed={selectedCategory === cat}
            className={`px-3 py-1.5 lg:px-4 lg:py-2 text-[11px] lg:text-xs font-medium rounded-full whitespace-nowrap shrink-0 transition-all ${
              selectedCategory === cat
                ? 'bg-[#232745] text-white shadow-xs'
                : 'bg-[#F3EFFB] text-[#4B506B] hover:bg-[#E7E1F6] hover:text-[#1B1E32]'
            }`}
          >
            {getLocalizedCategoryLabel(cat, language)}
          </button>
        ))}
      </div>

      {/* Filter & Sort Controls */}
      <div className="bg-white rounded-2xl lg:rounded-3xl border border-[#ECE7F7] p-3 sm:p-4 lg:p-5 mb-5 lg:mb-9 shadow-[0_8px_24px_rgba(35,39,69,0.04)] grid grid-cols-2 md:grid-cols-12 gap-2.5 lg:gap-4 items-center">
        <div className="col-span-2 md:col-span-4 relative">
          <Search className="w-4 h-4 text-[#737894] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="catalog-search" className="sr-only">
            Search catalog
          </label>
          <input
            id="catalog-search"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.searchPlaceholder}
            className="w-full pl-10 pr-9 py-2.5 text-sm bg-[#F9F7FE] border border-[#E5DFF5] rounded-full text-[#1B1E32] placeholder:text-[#737894] focus:outline-none focus:border-[#6268BF] transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search query"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#737894] hover:text-[#1B1E32]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="col-span-1 md:col-span-2">
          <label htmlFor="brand-filter" className="sr-only">
            Filter by brand
          </label>
          <select
            id="brand-filter"
            value={selectedBrand}
            onChange={(e) => setSelectedBrand(e.target.value)}
            className="w-full px-3 py-2 lg:px-3.5 lg:py-2.5 text-xs lg:text-sm bg-[#F9F7FE] border border-[#E5DFF5] rounded-full text-[#1B1E32] focus:outline-none focus:border-[#6268BF]"
          >
            <option value="All">{t.allBrands}</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>

        <div className="col-span-1 md:col-span-2">
          <label htmlFor="sort-filter" className="sr-only">
            Sort products
          </label>
          <select
            id="sort-filter"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="w-full px-3 py-2 lg:px-3.5 lg:py-2.5 text-xs lg:text-sm bg-[#F9F7FE] border border-[#E5DFF5] rounded-full text-[#1B1E32] focus:outline-none focus:border-[#6268BF]"
          >
            <option value="popular">Most Popular</option>
            <option value="newest">Newest Arrivals</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </select>
        </div>

        <div className="col-span-1 md:col-span-2 flex flex-col">
          <label htmlFor="price-range" className="text-[11px] lg:text-xs text-[#4B506B] tabular-nums mb-1 font-medium">
            Up to ৳{maxPrice.toLocaleString()}
          </label>
          <input
            id="price-range"
            type="range"
            min={500}
            max={catalogMaxPrice}
            step={100}
            value={maxPrice}
            onChange={(e) => setMaxPrice(Number(e.target.value))}
            className="accent-[#6268BF]"
          />
        </div>

        <div className="col-span-1 md:col-span-2 flex items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1B1E32] cursor-pointer">
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) => setInStockOnly(e.target.checked)}
              className="accent-[#6268BF] w-4 h-4 rounded"
            />
            <span>In Stock Only</span>
          </label>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              aria-label="Reset all filters"
              className="text-xs font-medium text-[#5A60B8] hover:text-[#1B1E32] inline-flex items-center gap-1 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Product Grid */}
      {filteredProducts.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#ECE7F7] py-16 px-6 text-center space-y-4">
          <SlidersHorizontal className="w-8 h-8 text-[#6268BF] mx-auto" />
          <h2 className="text-2xl font-serif font-semibold text-[#1B1E32]">
            No formulations match your current selection
          </h2>
          <p className="text-sm text-[#4B506B] max-w-md mx-auto">
            Try widening your price ceiling or clearing category and brand filters to explore the full ORLIVA collection.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="px-6 py-2.5 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] transition-colors"
          >
            Clear All Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 lg:grid-cols-3 lg:gap-7">
          {filteredProducts.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </main>
  );
};
