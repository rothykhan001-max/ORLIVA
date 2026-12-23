import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Download,
  Edit2,
  History,
  PhoneCall,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { DISTRICT_LIST } from '../../data/bangladeshLocations';
import type { Customer, CustomerType } from '../../types/orliva';
import {
  downloadCsvFile,
  exportCustomersToCsv,
  formatBDT,
  normalizeBdPhone,
} from '../../utils/commerce';
import { DataPagination } from '../../components/admin/DataPagination';

interface AdminCustomersProps {
  activeSubmenu?: string;
}

export const AdminCustomers: React.FC<AdminCustomersProps> = ({ activeSubmenu = 'all' }) => {
  const {
    customers,
    orders,
    activeAdminRole,
    saveCustomer,
    deleteCustomer,
    updateCustomerRiskNote,
    toggleCustomerBlocked,
    pushToast,
  } = useStore();

  const [phoneLookup, setPhoneLookup] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [notesOnly, setNotesOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'spend' | 'orders' | 'recent'>('spend');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  // Modals
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [editType, setEditType] = useState<CustomerType>('regular');
  const [editNote, setEditNote] = useState('');

  const [historyCustomer, setHistoryCustomer] = useState<Customer | null>(null);
  const [deletingCustomer, setDeletingCustomer] = useState<Customer | null>(null);
  const [blockTarget, setBlockTarget] = useState<Customer | null>(null);
  const [blockReason, setBlockReason] = useState('');

  useEffect(() => {
    setPage(1);
    if (activeSubmenu === 'blocked') {
      setCategoryFilter('blocked');
      setNotesOnly(false);
    } else if (activeSubmenu === 'notes') {
      setCategoryFilter('all');
      setNotesOnly(true);
    } else {
      setCategoryFilter('all');
      setNotesOnly(false);
    }
  }, [activeSubmenu]);

  // Add / Edit Customer Form Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formAltPhone, setFormAltPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formDistrict, setFormDistrict] = useState('Dhaka');
  const [formAddress, setFormAddress] = useState('');
  const [formType, setFormType] = useState<CustomerType>('new');
  const [formNote, setFormNote] = useState('');
  const [formError, setFormError] = useState('');

  const lookupResult = useMemo(() => {
    const clean = normalizeBdPhone(phoneLookup);
    if (clean.length < 6) return null;
    const customer = customers.find((c) => normalizeBdPhone(c.phone).includes(clean));
    if (!customer) return { found: false as const };
    const history = orders.filter(
      (o) => o.customerId === customer.id || normalizeBdPhone(o.phone) === normalizeBdPhone(customer.phone)
    );
    return { found: true as const, customer, history };
  }, [phoneLookup, customers, orders]);

  const kpis = useMemo(() => {
    const totalSpend = customers.reduce((sum, c) => sum + c.totalSpending, 0);
    const vipAndRepeat = customers.filter(
      (c) => c.customerType === 'vip' || c.customerType === 'repeat' || c.totalOrders >= 2
    ).length;
    const highRisk = customers.filter((c) => c.customerType === 'high_risk').length;
    return {
      total: customers.length,
      vipAndRepeat,
      totalSpend,
      highRisk,
    };
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = customers.filter((c) => {
      if (categoryFilter === 'blocked') {
        if (!c.blocked && c.customerType !== 'blocked') return false;
      } else if (categoryFilter !== 'all' && c.customerType !== categoryFilter) {
        return false;
      }
      if (notesOnly && !(c.manualRiskNote || '').trim()) return false;
      if (q) {
        return (
          c.fullName.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          c.district.toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q) ||
          c.address.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'orders') return b.totalOrders - a.totalOrders;
      if (sortBy === 'recent') return b.lastPurchaseDate.localeCompare(a.lastPurchaseDate);
      return b.totalSpending - a.totalSpending;
    });
  }, [customers, categoryFilter, notesOnly, searchQuery, sortBy]);

  const paginatedCustomers = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredCustomers.slice(start, start + pageSize);
  }, [filteredCustomers, page, pageSize]);

  useEffect(() => {
    setPage(1);
  }, [categoryFilter, notesOnly, searchQuery, sortBy]);

  const historyOrders = useMemo(() => {
    if (!historyCustomer) return [];
    const norm = normalizeBdPhone(historyCustomer.phone);
    return orders.filter((o) => o.customerId === historyCustomer.id || normalizeBdPhone(o.phone) === norm);
  }, [historyCustomer, orders]);

  const openAddModal = () => {
    setEditingId(undefined);
    setFormName('');
    setFormPhone('');
    setFormAltPhone('');
    setFormEmail('');
    setFormDistrict('Dhaka');
    setFormAddress('');
    setFormType('new');
    setFormNote('');
    setFormError('');
    setFormOpen(true);
  };

  const openEditModal = (c: Customer) => {
    setEditingId(c.id);
    setFormName(c.fullName);
    setFormPhone(c.phone);
    setFormAltPhone(c.altPhone || '');
    setFormEmail(c.email || '');
    setFormDistrict(c.district || 'Dhaka');
    setFormAddress(c.address || '');
    setFormType(c.customerType);
    setFormNote(c.manualRiskNote || '');
    setFormError('');
    setFormOpen(true);
  };

  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const existing = editingId ? customers.find((c) => c.id === editingId) : undefined;
    const nowIso = new Date().toISOString();
    const res = saveCustomer({
      id: editingId,
      fullName: formName.trim(),
      phone: formPhone.trim(),
      altPhone: formAltPhone.trim() || undefined,
      email: formEmail.trim() || undefined,
      district: formDistrict.trim() || 'Dhaka',
      address: formAddress.trim(),
      totalOrders: existing?.totalOrders ?? 0,
      deliveredOrders: existing?.deliveredOrders ?? 0,
      cancelledOrders: existing?.cancelledOrders ?? 0,
      returnedOrders: existing?.returnedOrders ?? 0,
      totalSpending: existing?.totalSpending ?? 0,
      firstPurchaseDate: existing?.firstPurchaseDate ?? nowIso,
      lastPurchaseDate: existing?.lastPurchaseDate ?? nowIso,
      customerType: formType,
      manualRiskNote: formNote.trim() || undefined,
    });
    if (!res.ok) {
      setFormError(res.error || 'Could not save customer profile.');
      return;
    }
    setFormOpen(false);
  };

  const openReview = (c: Customer) => {
    setSelectedCustomer(c);
    setEditType(c.customerType);
    setEditNote(c.manualRiskNote || '');
  };

  const handleSaveReview = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer) return;
    updateCustomerRiskNote(selectedCustomer.id, editType, editNote);
    setSelectedCustomer(null);
  };

  const handleExportCustomers = () => {
    downloadCsvFile(
      exportCustomersToCsv(filteredCustomers),
      `orliva-customers-${new Date().toISOString().slice(0, 10)}.csv`
    );
    pushToast(`Exported ${filteredCustomers.length} customer CRM records to CSV.`, 'success');
  };

  return (
    <div className="space-y-6">
      {/* Live CRM Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Total CRM Profiles</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-[#123B25] mt-1">{kpis.total}</p>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">VIP &amp; Repeat Buyers</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-[#8C6D1F] mt-1">{kpis.vipAndRepeat}</p>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Cumulative Customer LTV</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-emerald-700 mt-1">
            {formatBDT(kpis.totalSpend)}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Manual Risk Watchlist</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-red-700 mt-1">{kpis.highRisk}</p>
        </div>
      </div>

      {/* Phone Number-Based Customer Identification Box */}
      <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
        <div className="flex items-center gap-2 text-[#123B25]">
          <PhoneCall className="w-5 h-5" />
          <h2 className="font-serif text-2xl font-semibold">Phone-Based Customer Verification &amp; History</h2>
        </div>
        <p className="text-xs text-neutral-600">
          Enter any Bangladesh mobile number to instantly check repeat buyer history, delivery success rate, and manual
          admin notes. Customers are never auto-flagged fraudulent for cancellations.
        </p>

        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="tel"
            value={phoneLookup}
            onChange={(e) => setPhoneLookup(e.target.value)}
            placeholder="Lookup mobile e.g., 01711223344 or 01912445566"
            aria-label="Lookup customer by mobile number"
            className="w-full pl-10 pr-4 py-2.5 text-sm font-mono border border-neutral-300 rounded-lg"
          />
        </div>

        {lookupResult && (
          <div className="p-4 rounded-xl bg-[#FAF7F0] border border-[#123B25]/15">
            {!lookupResult.found ? (
              <p className="text-sm text-neutral-700">
                No existing profile found — this number will be registered as a <strong>New Customer</strong> on next
                order.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-serif text-xl font-semibold text-[#123B25]">
                      {lookupResult.customer.fullName}
                    </p>
                    <p className="text-xs font-mono text-neutral-600">
                      {lookupResult.customer.phone} · {lookupResult.customer.district} · Type:{' '}
                      <strong className="uppercase">{lookupResult.customer.customerType.replace('_', ' ')}</strong>
                    </p>
                  </div>
                  <div className="flex gap-5 text-xs tabular-nums">
                    <div>
                      <span className="text-neutral-500 block">Orders</span>
                      <strong className="font-mono text-sm">{lookupResult.customer.totalOrders}</strong>
                    </div>
                    <div>
                      <span className="text-neutral-500 block">Delivered</span>
                      <strong className="font-mono text-sm text-emerald-700">
                        {lookupResult.customer.deliveredOrders}
                      </strong>
                    </div>
                    <div>
                      <span className="text-neutral-500 block">Cancelled</span>
                      <strong className="font-mono text-sm text-amber-700">
                        {lookupResult.customer.cancelledOrders}
                      </strong>
                    </div>
                    <div>
                      <span className="text-neutral-500 block">Total Spend</span>
                      <strong className="font-mono text-sm text-[#123B25]">
                        {formatBDT(lookupResult.customer.totalSpending)}
                      </strong>
                    </div>
                  </div>
                </div>
                {lookupResult.customer.manualRiskNote && (
                  <p className="text-xs text-neutral-700 bg-white p-3 rounded-lg border border-neutral-200">
                    <strong>Admin Review Note:</strong> {lookupResult.customer.manualRiskNote}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {activeSubmenu === 'order_history' && (
          <div className="pt-2 border-t border-neutral-100 text-xs text-neutral-600">
            Click the <History className="w-3.5 h-3.5 inline text-[#123B25]" /> Order History button on any customer row below to inspect their complete purchase timeline.
          </div>
        )}
      </div>

      {/* Directory Toolbar: Search, Segment Filters, Sort, Add Customer & Export CSV */}
      <div className="bg-white rounded-xl border border-neutral-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, phone, district, or email..."
              aria-label="Search customer directory"
              className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              aria-label="Sort customers"
              className="px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            >
              <option value="spend">Sort: Highest Spend</option>
              <option value="orders">Sort: Most Orders</option>
              <option value="recent">Sort: Most Recent</option>
            </select>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#C5A34A] bg-[#FAF7F0] text-[#123B25] text-xs font-medium rounded-lg hover:bg-[#F0EBDD] whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-[#8C6D1F]" />
              <span>Add Customer</span>
            </button>
            <button
              type="button"
              onClick={handleExportCustomers}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'vip', 'regular', 'repeat', 'new', 'high_risk', 'blocked'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg ${cat === 'vip' ? 'uppercase' : 'capitalize'} ${
                categoryFilter === cat
                  ? 'bg-[#123B25] text-[#FAF7F0]'
                  : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
              }`}
            >
              {cat.replace('_', ' ')}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setNotesOnly((n) => !n)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
              notesOnly ? 'bg-[#8C6D1F] text-white' : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
            }`}
          >
            With Notes Only
          </button>
        </div>
      </div>

      {/* Customer Directory Table */}
      <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
        <table className="w-full min-w-[920px] text-sm text-left border-collapse">
          <thead>
            <tr className="border-b border-neutral-200 text-xs font-medium text-neutral-500 bg-neutral-50">
              <th className="py-3 px-4 whitespace-nowrap">Customer</th>
              <th className="py-3 px-4 whitespace-nowrap">Phone &amp; Address</th>
              <th className="py-3 px-4 text-right whitespace-nowrap">Orders (Del / Can / Ret)</th>
              <th className="py-3 px-4 text-right whitespace-nowrap">Total Spend</th>
              <th className="py-3 px-4 whitespace-nowrap">Segment</th>
              <th className="py-3 px-4 whitespace-nowrap">Review Note</th>
              <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 tabular-nums">
            {paginatedCustomers.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 px-4 text-center text-xs text-neutral-500">
                  No customer profiles match the current filters.
                </td>
              </tr>
            ) : (
              paginatedCustomers.map((c) => (
                <tr key={c.id} className="hover:bg-neutral-50">
                  <td className="py-3 px-4 max-w-[210px]">
                    <div className="font-medium text-[#123B25] truncate">{c.fullName}</div>
                    <div className="text-xs text-neutral-400 truncate">
                      Since {c.firstPurchaseDate.slice(0, 10)}
                      {c.email ? ` · ${c.email}` : ''}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs max-w-[220px]">
                    <div className="font-mono whitespace-nowrap">{c.phone}</div>
                    <div className="text-neutral-500 truncate">
                      {c.address}, {c.district}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs whitespace-nowrap">
                    <strong className="text-[#123B25]">{c.totalOrders}</strong>{' '}
                    <span className="text-neutral-500">
                      (<span className="text-emerald-700">{c.deliveredOrders}</span> /{' '}
                      <span className={c.cancelledOrders > 0 ? 'text-amber-700' : ''}>{c.cancelledOrders}</span> /{' '}
                      <span className={c.returnedOrders > 0 ? 'text-red-700' : ''}>{c.returnedOrders}</span>)
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-semibold text-[#123B25] whitespace-nowrap">
                    {formatBDT(c.totalSpending)}
                  </td>
                  <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                    <span
                      className={
                        c.customerType === 'vip'
                          ? 'text-[#8C6D1F] uppercase'
                          : c.customerType === 'high_risk'
                            ? 'text-red-700 capitalize'
                            : 'text-neutral-700 capitalize'
                      }
                    >
                      {c.customerType === 'vip' ? 'VIP' : c.customerType.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs text-neutral-600 max-w-[170px] truncate" title={c.manualRiskNote || ''}>
                    {c.manualRiskNote || '—'}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setHistoryCustomer(c)}
                      aria-label={`View order history for ${c.fullName}`}
                      className="p-1.5 text-neutral-500 hover:text-[#123B25]"
                    >
                      <History className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      aria-label={`Edit profile for ${c.fullName}`}
                      className="p-1.5 text-neutral-500 hover:text-[#123B25]"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openReview(c)}
                      aria-label={`Review risk tier for ${c.fullName}`}
                      className="p-1.5 text-neutral-500 hover:text-[#123B25]"
                    >
                      <UserCheck className="w-4 h-4" />
                    </button>
                    {c.blocked || c.customerType === 'blocked' ? (
                      <button
                        type="button"
                        onClick={() => toggleCustomerBlocked(c.id, false)}
                        aria-label={`Unblock ${c.fullName}`}
                        title="Unblock customer"
                        className="p-1.5 text-emerald-700 hover:text-emerald-900"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setBlockTarget(c);
                          setBlockReason(c.blockedReason || '');
                        }}
                        aria-label={`Block ${c.fullName}`}
                        title="Block customer"
                        className="p-1.5 text-neutral-400 hover:text-amber-700"
                      >
                        <Ban className="w-4 h-4" />
                      </button>
                    )}
                    {activeAdminRole === 'super_admin' && (
                      <button
                        type="button"
                        onClick={() => setDeletingCustomer(c)}
                        aria-label={`Delete ${c.fullName}`}
                        className="p-1.5 text-neutral-400 hover:text-red-700"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <DataPagination
          totalItems={filteredCustomers.length}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="customers"
        />
      </div>

      {/* Add / Edit Customer Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingId ? 'Edit Customer Profile' : 'Add Customer Profile'}
        >
          <form onSubmit={handleSaveCustomer} className="bg-white rounded-xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-2xl font-semibold text-[#123B25]">
                {editingId ? 'Edit Customer Profile' : 'Add New Customer'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Close customer form"
                className="p-1 text-neutral-400 hover:text-neutral-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {formError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {formError}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <label htmlFor="cust-name" className="block text-xs font-medium text-neutral-700 mb-1">
                  Full Name *
                </label>
                <input
                  id="cust-name"
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="cust-phone" className="block text-xs font-medium text-neutral-700 mb-1">
                  Primary Mobile (BD) *
                </label>
                <input
                  id="cust-phone"
                  type="tel"
                  required
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="01711223344"
                  className="w-full px-3 py-2 font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="cust-alt" className="block text-xs font-medium text-neutral-700 mb-1">
                  Alternate Mobile
                </label>
                <input
                  id="cust-alt"
                  type="tel"
                  value={formAltPhone}
                  onChange={(e) => setFormAltPhone(e.target.value)}
                  className="w-full px-3 py-2 font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="cust-email" className="block text-xs font-medium text-neutral-700 mb-1">
                  Email
                </label>
                <input
                  id="cust-email"
                  type="email"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="cust-district" className="block text-xs font-medium text-neutral-700 mb-1">
                  District *
                </label>
                <select
                  id="cust-district"
                  value={formDistrict}
                  onChange={(e) => setFormDistrict(e.target.value)}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                >
                  {DISTRICT_LIST.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="cust-seg" className="block text-xs font-medium text-neutral-700 mb-1">
                  CRM Segment
                </label>
                <select
                  id="cust-seg"
                  value={formType}
                  onChange={(e) => setFormType(e.target.value as CustomerType)}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                >
                  <option value="new">New Customer</option>
                  <option value="repeat">Repeat Customer</option>
                  <option value="regular">Regular Customer</option>
                  <option value="vip">VIP Customer</option>
                  <option value="high_risk">High-Risk Watchlist</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="cust-address" className="block text-xs font-medium text-neutral-700 mb-1">
                  Delivery Address *
                </label>
                <input
                  id="cust-address"
                  type="text"
                  required
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="cust-note" className="block text-xs font-medium text-neutral-700 mb-1">
                  Admin Note
                </label>
                <textarea
                  id="cust-note"
                  rows={2}
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
              >
                {editingId ? 'Save Profile Changes' : 'Create Customer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Customer Order History Modal */}
      {historyCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Order history for ${historyCustomer.fullName}`}
        >
          <div className="bg-white rounded-xl max-w-xl w-full p-6 space-y-4 max-h-[85vh] overflow-y-auto shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-serif text-2xl font-semibold text-[#123B25]">{historyCustomer.fullName}</h3>
                <p className="text-xs font-mono text-neutral-500">
                  {historyCustomer.phone} · {historyCustomer.district} · Lifetime Spend:{' '}
                  {formatBDT(historyCustomer.totalSpending)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryCustomer(null)}
                aria-label="Close order history"
                className="p-1 text-neutral-400 hover:text-neutral-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {historyOrders.length === 0 ? (
              <p className="text-xs text-neutral-500 bg-[#FAF7F0] rounded-lg p-4 border border-neutral-200">
                No orders linked to this customer yet.
              </p>
            ) : (
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200 text-neutral-500 bg-neutral-50">
                    <th className="py-2 px-3">Order #</th>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 tabular-nums">
                  {historyOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="py-2 px-3 font-mono font-semibold text-[#123B25]">{o.orderNumber}</td>
                      <td className="py-2 px-3 font-mono text-neutral-500">{o.createdAt.slice(0, 10)}</td>
                      <td className="py-2 px-3 capitalize">{o.status.replace(/_/g, ' ')}</td>
                      <td className="py-2 px-3 text-right font-mono font-semibold">{formatBDT(o.totalAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setHistoryCustomer(null)}
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Admin Risk & Classification Review Modal */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveReview} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="font-serif text-2xl font-semibold text-[#123B25]">
              Manual CRM Review — {selectedCustomer.fullName}
            </h3>
            <p className="text-xs text-neutral-600">
              Adjust customer tier or add an authorized risk verification note after speaking with the buyer.
            </p>
            <div>
              <label htmlFor="crm-type" className="block text-xs font-medium text-neutral-700 mb-1">
                Customer Category
              </label>
              <select
                id="crm-type"
                value={editType}
                onChange={(e) => setEditType(e.target.value as CustomerType)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              >
                <option value="new">New Customer</option>
                <option value="repeat">Repeat Customer</option>
                <option value="regular">Regular Customer</option>
                <option value="vip">VIP Customer</option>
                <option value="high_risk">High-Risk Customer (Manual Review)</option>
              </select>
            </div>
            <div>
              <label htmlFor="crm-note" className="block text-xs font-medium text-neutral-700 mb-1">
                Admin Verification Note
              </label>
              <textarea
                id="crm-note"
                rows={3}
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Record call confirmation or delivery feedback..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg"
              >
                Save Review
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Block Customer Modal */}
      {blockTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Block Customer"
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="font-serif text-2xl font-semibold text-[#123B25]">Block Customer Account?</h3>
            <p className="text-xs text-neutral-600">
              Block <strong>{blockTarget.fullName}</strong> ({blockTarget.phone}) from placing automated storefront orders?
            </p>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Block Reason</label>
              <input
                type="text"
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                placeholder="e.g., Repeated fake TrxID submissions"
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBlockTarget(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleCustomerBlocked(blockTarget.id, true, blockReason);
                  setBlockTarget(null);
                }}
                className="px-4 py-2 bg-amber-700 text-white text-xs font-medium rounded-lg hover:bg-amber-800"
              >
                Block Customer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Customer Confirmation Modal */}
      {deletingCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Customer"
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="font-serif text-2xl font-semibold text-[#123B25]">Delete Customer Profile?</h3>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Permanently remove <strong>{deletingCustomer.fullName}</strong> ({deletingCustomer.phone}) from the CRM
              directory? Existing orders remain archived.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingCustomer(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteCustomer(deletingCustomer.id);
                  setDeletingCustomer(null);
                }}
                className="px-4 py-2 bg-red-700 text-white text-xs font-medium rounded-lg hover:bg-red-800"
              >
                Delete Customer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
