import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Edit2,
  FolderTree,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { CategoryRecord } from '../../types/orliva';
import { ImageUploader } from '../../components/ImageUploader';
import { DataPagination } from '../../components/admin/DataPagination';

interface AdminCategoriesProps {
  activeSubmenu?: string;
}

export const AdminCategories: React.FC<AdminCategoriesProps> = ({ activeSubmenu = 'all' }) => {
  const { categories, products, saveCategory, deleteCategory, pushToast } = useStore();

  const [viewMode, setViewMode] = useState<'all' | 'add' | 'subcategories' | 'homepage'>(
    activeSubmenu === 'add' || activeSubmenu === 'subcategories' || activeSubmenu === 'homepage'
      ? activeSubmenu
      : 'all'
  );
  React.useEffect(() => {
    if (activeSubmenu === 'add' || activeSubmenu === 'subcategories' || activeSubmenu === 'homepage' || activeSubmenu === 'all') {
      setViewMode(activeSubmenu);
    }
  }, [activeSubmenu]);

  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Add / Edit Form State
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDescription, setCatDescription] = useState('');
  const [catImageUrl, setCatImageUrl] = useState('');
  const [catSubInput, setCatSubInput] = useState('');
  const [catSubcategories, setCatSubcategories] = useState<string[]>([]);
  const [catActive, setCatActive] = useState(true);
  const [catShowOnHomepage, setCatShowOnHomepage] = useState(true);
  const [catOrder, setCatOrder] = useState(1);
  const [saving, setSaving] = useState(false);

  // Subcategory Management Quick State
  const [selectedCatId, setSelectedCatId] = useState(categories[0]?.id || '');
  const [quickSubName, setQuickSubName] = useState('');

  React.useEffect(() => {
    if (categories.length > 0 && !categories.some((c) => c.id === selectedCatId)) {
      setSelectedCatId(categories[0].id);
    }
  }, [categories, selectedCatId]);

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...categories]
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.slug.toLowerCase().includes(q) ||
          (c.subcategories || []).some((s) => s.toLowerCase().includes(q))
        );
      });
  }, [categories, searchQuery]);

  const paginatedCategories = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredCategories.slice(start, start + pageSize);
  }, [filteredCategories, page, pageSize]);

  const startNewCategory = () => {
    setEditingCatId(null);
    setCatName('');
    setCatSlug('');
    setCatDescription('');
    setCatImageUrl('');
    setCatSubcategories([]);
    setCatSubInput('');
    setCatActive(true);
    setCatShowOnHomepage(true);
    setCatOrder(categories.length + 1);
    setViewMode('add');
  };

  const startEditCategory = (cat: CategoryRecord) => {
    setEditingCatId(cat.id);
    setCatName(cat.name);
    setCatSlug(cat.slug);
    setCatDescription(cat.description || '');
    setCatImageUrl(cat.imageUrl || '');
    setCatSubcategories(cat.subcategories || []);
    setCatSubInput('');
    setCatActive(cat.active);
    setCatShowOnHomepage(cat.showOnHomepage);
    setCatOrder(cat.displayOrder);
    setViewMode('add');
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await saveCategory({
        id: editingCatId || undefined,
        name: catName,
        slug: catSlug || catName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        description: catDescription,
        imageUrl: catImageUrl,
        subcategories: catSubcategories,
        active: catActive,
        showOnHomepage: catShowOnHomepage,
        displayOrder: catOrder,
      });
      if (!res.ok) {
        pushToast(res.error || 'Could not save category.', 'error');
        return;
      }
      setEditingCatId(null);
      setViewMode('all');
    } finally {
      setSaving(false);
    }
  };

  const handleMoveOrder = async (cat: CategoryRecord, delta: -1 | 1) => {
    const nextOrder = Math.max(1, cat.displayOrder + delta);
    await saveCategory({ ...cat, displayOrder: nextOrder });
  };

  const selectedCatForSubs = categories.find((c) => c.id === selectedCatId) || categories[0];

  const handleAddQuickSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCatForSubs || !quickSubName.trim()) return;
    const nextSubs = Array.from(new Set([...(selectedCatForSubs.subcategories || []), quickSubName.trim()]));
    await saveCategory({ ...selectedCatForSubs, subcategories: nextSubs });
    setQuickSubName('');
  };

  const handleRemoveQuickSub = async (cat: CategoryRecord, subName: string) => {
    const nextSubs = (cat.subcategories || []).filter((s) => s !== subName);
    await saveCategory({ ...cat, subcategories: nextSubs });
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all', label: `All Categories (${categories.length})` },
            { id: 'add', label: editingCatId ? 'Edit Category' : 'Add Category' },
            { id: 'subcategories', label: 'Subcategory Management' },
            { id: 'homepage', label: 'Homepage Display & Order' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if (tab.id === 'add' && !editingCatId) startNewCategory();
                else setViewMode(tab.id as typeof viewMode);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                viewMode === tab.id
                  ? 'bg-[#123B25] text-[#FAF7F0]'
                  : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-[#FAF7F0]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={startNewCategory}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-xl hover:bg-[#0B2618]"
        >
          <Plus className="w-3.5 h-3.5 text-[#DFC784]" />
          <span>Add Category</span>
        </button>
      </div>

      {/* ALL CATEGORIES TABLE */}
      {viewMode === 'all' && (
        <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
          <div className="p-4 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search categories or subcategories..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                  <th className="py-3 px-4">Order</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Subcategories</th>
                  <th className="py-3 px-4 text-right">Products</th>
                  <th className="py-3 px-4">Homepage</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {paginatedCategories.map((cat) => {
                  const count = products.filter((p) => p.category === cat.name).length;
                  return (
                    <tr key={cat.id} className="hover:bg-neutral-50">
                      <td className="py-3 px-4 font-mono font-semibold">{cat.displayOrder}</td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {cat.imageUrl ? (
                            <img src={cat.imageUrl} alt={cat.name} className="w-9 h-9 rounded-lg object-cover border" />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-[#FAF7F0] border border-neutral-200 flex items-center justify-center text-[#123B25]">
                              <FolderTree className="w-4 h-4" />
                            </div>
                          )}
                          <div>
                            <div className="font-semibold text-[#123B25] text-sm">{cat.name}</div>
                            <div className="font-mono text-[11px] text-neutral-400">/{cat.slug}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {(cat.subcategories || []).length === 0 ? (
                            <span className="text-neutral-400">None</span>
                          ) : (
                            cat.subcategories.map((sub) => (
                              <span key={sub} className="px-2 py-0.5 bg-[#FAF7F0] border border-[#C5A34A]/30 rounded text-[10px] text-[#123B25]">
                                {sub}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold">{count}</td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => saveCategory({ ...cat, showOnHomepage: !cat.showOnHomepage })}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                            cat.showOnHomepage ? 'bg-emerald-50 text-emerald-700' : 'bg-neutral-100 text-neutral-500'
                          }`}
                        >
                          {cat.showOnHomepage ? 'Shown' : 'Hidden'}
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => saveCategory({ ...cat, active: !cat.active })}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                            cat.active ? 'bg-[#123B25] text-[#FAF7F0]' : 'bg-neutral-200 text-neutral-600'
                          }`}
                        >
                          {cat.active ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => startEditCategory(cat)}
                          className="p-1.5 text-neutral-500 hover:text-[#123B25]"
                          title="Edit category"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteCategory(cat.id)}
                          className="p-1.5 text-neutral-400 hover:text-red-700"
                          title="Delete category"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <DataPagination
            totalItems={filteredCategories.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="categories"
          />
        </div>
      )}

      {/* ADD / EDIT CATEGORY FORM */}
      {viewMode === 'add' && (
        <form onSubmit={handleSaveCategory} className="bg-white rounded-xl border border-neutral-200 p-6 space-y-5 max-w-2xl">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-2xl font-semibold text-[#123B25]">
              {editingCatId ? 'Edit Category' : 'Add New Category'}
            </h2>
            {editingCatId && (
              <button
                type="button"
                onClick={() => setViewMode('all')}
                className="text-xs text-neutral-500 hover:text-neutral-800"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-neutral-700 mb-1">Category Name *</label>
              <input
                type="text"
                required
                value={catName}
                onChange={(e) => {
                  const val = e.target.value;
                  setCatName(val);
                  if (!editingCatId) {
                    setCatSlug(val.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
                  }
                }}
                placeholder="e.g., Eye Cream & Treatments"
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-neutral-700 mb-1">URL Slug</label>
              <input
                type="text"
                value={catSlug}
                onChange={(e) => setCatSlug(e.target.value)}
                placeholder="eye-cream-treatments"
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-neutral-700 mb-1">Description</label>
              <textarea
                rows={2}
                value={catDescription}
                onChange={(e) => setCatDescription(e.target.value)}
                placeholder="Short editorial description shown on category cards"
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <ImageUploader
                label="Category Thumbnail Image"
                value={catImageUrl}
                onChange={setCatImageUrl}
                productId="categories"
              />
            </div>

            <div className="sm:col-span-2 space-y-2">
              <label className="block font-medium text-neutral-700">Subcategories</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={catSubInput}
                  onChange={(e) => setCatSubInput(e.target.value)}
                  placeholder="Add subcategory name..."
                  className="flex-1 px-3 py-2 border border-neutral-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!catSubInput.trim()) return;
                    setCatSubcategories((prev) => Array.from(new Set([...prev, catSubInput.trim()])));
                    setCatSubInput('');
                  }}
                  className="px-4 py-2 bg-[#FAF7F0] border border-[#123B25]/25 text-[#123B25] rounded-lg font-medium"
                >
                  Add
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {catSubcategories.map((sub) => (
                  <span key={sub} className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#FAF7F0] border border-[#C5A34A]/40 rounded-lg text-xs text-[#123B25]">
                    {sub}
                    <button
                      type="button"
                      onClick={() => setCatSubcategories((prev) => prev.filter((s) => s !== sub))}
                      className="text-neutral-500 hover:text-red-600"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div>
              <label className="block font-medium text-neutral-700 mb-1">Display Order</label>
              <input
                type="number"
                min={1}
                value={catOrder}
                onChange={(e) => setCatOrder(Number(e.target.value))}
                className="w-full px-3 py-2 border border-neutral-300 rounded-lg font-mono"
              />
            </div>

            <div className="flex items-center gap-6 pt-5">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={catActive} onChange={(e) => setCatActive(e.target.checked)} />
                <span className="font-medium text-neutral-800">Active Status</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={catShowOnHomepage}
                  onChange={(e) => setCatShowOnHomepage(e.target.checked)}
                />
                <span className="font-medium text-neutral-800">Show on Homepage</span>
              </label>
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className="px-4 py-2 border border-neutral-300 rounded-lg text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-[#123B25] text-[#FAF7F0] rounded-lg text-xs font-semibold hover:bg-[#0B2618] disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingCatId ? 'Update Category' : 'Create Category'}
            </button>
          </div>
        </form>
      )}

      {/* SUBCATEGORY MANAGEMENT */}
      {viewMode === 'subcategories' && (
        <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-5">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-[#123B25]">Subcategory Management</h2>
            <p className="text-xs text-neutral-500">Select a parent category to attach or remove nested subcategories.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="space-y-1.5 border-r border-neutral-100 pr-3">
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCatId(c.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium ${
                    selectedCatForSubs?.id === c.id
                      ? 'bg-[#123B25] text-[#FAF7F0]'
                      : 'bg-neutral-50 text-neutral-700 hover:bg-[#FAF7F0]'
                  }`}
                >
                  <span>{c.name}</span>
                  <span className="font-mono opacity-80">{(c.subcategories || []).length}</span>
                </button>
              ))}
            </div>

            <div className="md:col-span-2 space-y-4">
              {selectedCatForSubs && (
                <>
                  <h3 className="font-serif text-xl font-semibold text-[#123B25]">
                    Subcategories under "{selectedCatForSubs.name}"
                  </h3>
                  <form onSubmit={handleAddQuickSub} className="flex gap-2">
                    <input
                      type="text"
                      value={quickSubName}
                      onChange={(e) => setQuickSubName(e.target.value)}
                      placeholder="New subcategory (e.g., Vitamin C Serums)"
                      className="flex-1 px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg"
                    >
                      Add Subcategory
                    </button>
                  </form>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(selectedCatForSubs.subcategories || []).length === 0 ? (
                      <p className="text-xs text-neutral-500 py-4">No subcategories configured yet.</p>
                    ) : (
                      selectedCatForSubs.subcategories.map((sub) => (
                        <div
                          key={sub}
                          className="flex items-center justify-between px-3 py-2.5 bg-[#FAF7F0] border border-[#C5A34A]/35 rounded-lg text-xs"
                        >
                          <span className="font-medium text-[#123B25]">{sub}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveQuickSub(selectedCatForSubs, sub)}
                            className="text-neutral-400 hover:text-red-700"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* HOMEPAGE DISPLAY & ORDER */}
      {viewMode === 'homepage' && (
        <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-[#123B25]">Homepage Display &amp; Order</h2>
            <p className="text-xs text-neutral-500">
              Control which categories showcase on the ORLIVA storefront navigation &amp; homepage routines.
            </p>
          </div>
          <div className="divide-y divide-neutral-100 border border-neutral-200 rounded-xl overflow-hidden">
            {filteredCategories.map((cat) => (
              <div key={cat.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-white hover:bg-neutral-50">
                <div className="flex items-center gap-3">
                  <span className="w-7 h-7 rounded-lg bg-[#123B25] text-[#DFC784] font-mono text-xs font-bold flex items-center justify-center">
                    {cat.displayOrder}
                  </span>
                  <div>
                    <p className="font-semibold text-sm text-[#123B25]">{cat.name}</p>
                    <p className="text-[11px] text-neutral-500">{cat.description || 'No description'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleMoveOrder(cat, -1)}
                    className="p-1.5 border border-neutral-200 rounded-lg hover:bg-neutral-100"
                    title="Move earlier"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveOrder(cat, 1)}
                    className="p-1.5 border border-neutral-200 rounded-lg hover:bg-neutral-100"
                    title="Move later"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => saveCategory({ ...cat, showOnHomepage: !cat.showOnHomepage })}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      cat.showOnHomepage
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-neutral-100 text-neutral-600'
                    }`}
                  >
                    {cat.showOnHomepage ? 'Visible on Storefront' : 'Hidden from Homepage'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
