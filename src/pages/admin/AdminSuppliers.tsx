import React, { useMemo, useState } from 'react';
import { Building2, Download, Edit2, Plus, Search, Trash2 } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { Supplier } from '../../types/orliva';
import {
  downloadCsvFile,
  exportPurchasesToCsv,
  exportSuppliersToCsv,
  formatBDT,
} from '../../utils/commerce';

export const AdminSuppliers: React.FC = () => {
  const {
    suppliers,
    purchases,
    products,
    activeAdminRole,
    addSupplier,
    updateSupplier,
    deleteSupplier,
    createPurchaseOrder,
    recordSupplierPayment,
    pushToast,
  } = useStore();

  // Directory Filters
  const [supSearch, setSupSearch] = useState('');
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'payable' | 'settled'>('all');
  const [poSearch, setPoSearch] = useState('');
  const [poStatusFilter, setPoStatusFilter] = useState<string>('all');

  // Add Supplier Form
  const [supName, setSupName] = useState('');
  const [supCompany, setSupCompany] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supProducts, setSupProducts] = useState('');
  const [supFormError, setSupFormError] = useState('');

  // Create PO Form
  const [poSupplierId, setPoSupplierId] = useState(suppliers[0]?.id || '');
  const [poProductId, setPoProductId] = useState(products[0]?.id || '');
  const [poQty, setPoQty] = useState(20);
  const [poUnitCost, setPoUnitCost] = useState(products[0]?.purchasePrice || 900);
  const [poPaid, setPoPaid] = useState(10000);
  const [poBatch, setPoBatch] = useState(`PO-${new Date().getFullYear()}`);
  const [poError, setPoError] = useState('');

  const [payInputs, setPayInputs] = useState<Record<string, number>>({});
  const [payError, setPayError] = useState('');

  // Edit & Delete Supplier Modals
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [editSupError, setEditSupError] = useState('');
  const [deletingSupplier, setDeletingSupplier] = useState<Supplier | null>(null);

  const kpis = useMemo(() => {
    const totalVolume = suppliers.reduce((s, sup) => s + sup.totalPurchaseAmount, 0);
    const totalPayable = suppliers.reduce((s, sup) => s + sup.outstandingPayment, 0);
    return {
      supplierCount: suppliers.length,
      totalVolume,
      totalPayable,
      poCount: purchases.length,
    };
  }, [suppliers, purchases]);

  const filteredSuppliers = useMemo(() => {
    const q = supSearch.trim().toLowerCase();
    return suppliers.filter((s) => {
      if (balanceFilter === 'payable' && s.outstandingPayment <= 0) return false;
      if (balanceFilter === 'settled' && s.outstandingPayment > 0) return false;
      if (q) {
        return (
          s.companyName.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.phone.toLowerCase().includes(q) ||
          s.productsSupplied.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [suppliers, supSearch, balanceFilter]);

  const filteredPurchases = useMemo(() => {
    const q = poSearch.trim().toLowerCase();
    return purchases.filter((po) => {
      if (poStatusFilter !== 'all' && po.status !== poStatusFilter) return false;
      if (q) {
        return (
          po.supplierName.toLowerCase().includes(q) ||
          po.productName.toLowerCase().includes(q) ||
          po.batchNumber.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [purchases, poSearch, poStatusFilter]);

  const handleAddSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    setSupFormError('');
    if (supCompany.trim().length < 2 || supName.trim().length < 2) {
      setSupFormError('Company name and contact person are required.');
      return;
    }
    if (supPhone.trim().length < 6) {
      setSupFormError('Enter a valid supplier phone number.');
      return;
    }
    addSupplier({
      name: supName.trim(),
      companyName: supCompany.trim(),
      phone: supPhone.trim(),
      address: supAddress.trim(),
      productsSupplied: supProducts.trim(),
      totalPurchaseAmount: 0,
      outstandingPayment: 0,
    });
    setSupName('');
    setSupCompany('');
    setSupPhone('');
    setSupAddress('');
    setSupProducts('');
  };

  const handleSaveEditSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSupplier) return;
    setEditSupError('');
    if (editingSupplier.companyName.trim().length < 2 || editingSupplier.name.trim().length < 2) {
      setEditSupError('Company name and contact person are required.');
      return;
    }
    updateSupplier(editingSupplier.id, {
      companyName: editingSupplier.companyName.trim(),
      name: editingSupplier.name.trim(),
      phone: editingSupplier.phone.trim(),
      address: editingSupplier.address.trim(),
      productsSupplied: editingSupplier.productsSupplied.trim(),
    });
    setEditingSupplier(null);
  };

  const handleCreatePo = (e: React.FormEvent) => {
    e.preventDefault();
    setPoError('');
    const targetSupplier = poSupplierId || suppliers[0]?.id || '';
    const targetProduct = poProductId || products[0]?.id || '';
    const res = createPurchaseOrder({
      supplierId: targetSupplier,
      productId: targetProduct,
      quantity: Number(poQty),
      unitCost: Number(poUnitCost),
      paidAmount: Number(poPaid),
      batchNumber: poBatch,
    });
    if (!res.ok) {
      setPoError(res.error || 'Could not create purchase order.');
    }
  };

  const handleRecordPayment = (supplierId: string, outstanding: number) => {
    setPayError('');
    const amt = payInputs[supplierId] ?? outstanding;
    const res = recordSupplierPayment(supplierId, amt);
    if (!res.ok) {
      setPayError(res.error || 'Invalid payment amount.');
      return;
    }
    setPayInputs((prev) => {
      const next = { ...prev };
      delete next[supplierId];
      return next;
    });
  };

  return (
    <div className="space-y-6">
      {/* Live Supplier & Procurement KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Registered Suppliers</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-[#123B25] mt-1">{kpis.supplierCount}</p>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Total Procurement Volume</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-[#123B25] mt-1">
            {formatBDT(kpis.totalVolume)}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Total Accounts Payable</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-amber-700 mt-1">
            {formatBDT(kpis.totalPayable)}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <p className="text-xs text-neutral-500">Purchase Orders Logged</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-neutral-900 mt-1">{kpis.poCount}</p>
        </div>
      </div>

      {/* Suppliers Directory */}
      <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
        <div className="px-5 py-4 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[#123B25]">
            <Building2 className="w-5 h-5" />
            <h2 className="font-serif text-2xl font-semibold">Suppliers &amp; Payable Balances</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={supSearch}
                onChange={(e) => setSupSearch(e.target.value)}
                placeholder="Search supplier..."
                aria-label="Search suppliers"
                className="pl-8 pr-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
            <select
              value={balanceFilter}
              onChange={(e) => setBalanceFilter(e.target.value as typeof balanceFilter)}
              aria-label="Filter suppliers by balance"
              className="px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
            >
              <option value="all">All Balances</option>
              <option value="payable">Outstanding Payable</option>
              <option value="settled">Settled</option>
            </select>
            <button
              type="button"
              onClick={() => {
                downloadCsvFile(
                  exportSuppliersToCsv(filteredSuppliers),
                  `orliva-suppliers-${new Date().toISOString().slice(0, 10)}.csv`
                );
                pushToast(`Exported ${filteredSuppliers.length} suppliers to CSV.`, 'success');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
            >
              <Download className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {payError && (
          <div role="alert" className="mx-5 mt-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {payError}
          </div>
        )}

        <table className="w-full text-sm text-left border-collapse">
          <thead>
            <tr className="bg-neutral-50 border-b border-neutral-200 text-xs text-neutral-500">
              <th className="py-3 px-4">Company &amp; Contact</th>
              <th className="py-3 px-4">Products Supplied</th>
              <th className="py-3 px-4 text-right">Total Purchases</th>
              <th className="py-3 px-4 text-right">Outstanding</th>
              <th className="py-3 px-4 text-right">Record Payment</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 tabular-nums">
            {filteredSuppliers.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 px-4 text-center text-xs text-neutral-500">
                  No suppliers match the current filters.
                </td>
              </tr>
            ) : (
              filteredSuppliers.map((s) => (
                <tr key={s.id}>
                  <td className="py-3 px-4">
                    <div className="font-medium text-[#123B25]">{s.companyName}</div>
                    <div className="text-xs text-neutral-500">
                      {s.name} · <span className="font-mono">{s.phone}</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs text-neutral-600">{s.productsSupplied}</td>
                  <td className="py-3 px-4 text-right font-mono">{formatBDT(s.totalPurchaseAmount)}</td>
                  <td className="py-3 px-4 text-right font-mono font-semibold text-amber-700">
                    {formatBDT(s.outstandingPayment)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {s.outstandingPayment > 0 ? (
                      <div className="inline-flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={s.outstandingPayment}
                          value={payInputs[s.id] ?? s.outstandingPayment}
                          onChange={(e) => setPayInputs((prev) => ({ ...prev, [s.id]: Number(e.target.value) }))}
                          aria-label={`Payment amount for ${s.companyName}`}
                          className="w-24 px-2 py-1 text-xs font-mono border border-neutral-300 rounded"
                        />
                        <button
                          type="button"
                          onClick={() => handleRecordPayment(s.id, s.outstandingPayment)}
                          className="px-2.5 py-1 bg-[#123B25] text-[#FAF7F0] text-xs rounded hover:bg-[#0B2618]"
                        >
                          Pay
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-emerald-700">Settled</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSupplier({ ...s });
                        setEditSupError('');
                      }}
                      aria-label={`Edit supplier ${s.companyName}`}
                      className="p-1.5 text-neutral-500 hover:text-[#123B25]"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    {activeAdminRole === 'super_admin' && (
                      <button
                        type="button"
                        onClick={() => setDeletingSupplier(s)}
                        aria-label={`Delete supplier ${s.companyName}`}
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
      </div>

      {/* Purchase Order + Add Supplier Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleCreatePo} className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
          <div>
            <h3 className="font-serif text-xl font-semibold text-[#123B25]">Create Purchase Order (Auto Stock-In)</h3>
            <p className="text-xs text-neutral-500">
              Atomically receives stock, appends a stock-in ledger record, and updates supplier accounts payable.
            </p>
          </div>
          {poError && (
            <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {poError}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="po-supplier" className="block text-[11px] font-medium text-neutral-600 mb-1">
                Supplier
              </label>
              <select
                id="po-supplier"
                value={poSupplierId}
                onChange={(e) => setPoSupplierId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.companyName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="po-product" className="block text-[11px] font-medium text-neutral-600 mb-1">
                Product
              </label>
              <select
                id="po-product"
                value={poProductId}
                onChange={(e) => {
                  setPoProductId(e.target.value);
                  const found = products.find((p) => p.id === e.target.value);
                  if (found) setPoUnitCost(found.purchasePrice);
                }}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="po-qty" className="block text-[11px] font-medium text-neutral-600 mb-1">
                Quantity (Units)
              </label>
              <input
                id="po-qty"
                type="number"
                min={1}
                value={poQty}
                onChange={(e) => setPoQty(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="po-cost" className="block text-[11px] font-medium text-neutral-600 mb-1">
                Unit Cost (BDT)
              </label>
              <input
                id="po-cost"
                type="number"
                min={0}
                value={poUnitCost}
                onChange={(e) => setPoUnitCost(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="po-paid" className="block text-[11px] font-medium text-neutral-600 mb-1">
                Initial Paid (BDT)
              </label>
              <input
                id="po-paid"
                type="number"
                min={0}
                value={poPaid}
                onChange={(e) => setPoPaid(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="po-batch" className="block text-[11px] font-medium text-neutral-600 mb-1">
                Batch Number
              </label>
              <input
                id="po-batch"
                type="text"
                required
                value={poBatch}
                onChange={(e) => setPoBatch(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
            </div>
          </div>
          <p className="text-xs text-neutral-600 font-mono bg-[#FAF7F0] px-3 py-2 rounded-lg border border-[#C5A34A]/30">
            Total PO Cost: <strong>{formatBDT(poQty * poUnitCost)}</strong> · Balance Due:{' '}
            <strong>{formatBDT(Math.max(0, poQty * poUnitCost - poPaid))}</strong>
          </p>
          <button
            type="submit"
            className="px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
          >
            Create PO &amp; Receive Inventory
          </button>
        </form>

        <form onSubmit={handleAddSupplier} className="bg-white rounded-xl border border-neutral-200 p-6 space-y-4">
          <div className="flex items-center gap-2 text-[#123B25]">
            <Plus className="w-4 h-4" />
            <h3 className="font-serif text-xl font-semibold">Add New Supplier</h3>
          </div>
          {supFormError && (
            <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {supFormError}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={supCompany}
              onChange={(e) => setSupCompany(e.target.value)}
              placeholder="Company Name *"
              className="px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
            <input
              type="text"
              required
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
              placeholder="Contact Person *"
              className="px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
            <input
              type="tel"
              required
              value={supPhone}
              onChange={(e) => setSupPhone(e.target.value)}
              placeholder="Phone Number *"
              className="px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
            />
            <input
              type="text"
              value={supAddress}
              onChange={(e) => setSupAddress(e.target.value)}
              placeholder="Address"
              className="px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
            <input
              type="text"
              value={supProducts}
              onChange={(e) => setSupProducts(e.target.value)}
              placeholder="Products Supplied"
              className="sm:col-span-2 px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
          >
            Save Supplier
          </button>
        </form>
      </div>

      {/* Purchase History */}
      <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
        <div className="px-5 py-4 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-serif text-xl font-semibold text-[#123B25]">Purchase Order History</h3>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={poSearch}
              onChange={(e) => setPoSearch(e.target.value)}
              placeholder="Search PO supplier, product, batch..."
              aria-label="Search purchase orders"
              className="px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
            />
            <select
              value={poStatusFilter}
              onChange={(e) => setPoStatusFilter(e.target.value)}
              aria-label="Filter purchase orders by status"
              className="px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
            >
              <option value="all">All Statuses</option>
              <option value="paid">Paid</option>
              <option value="partial">Partial</option>
              <option value="unpaid">Unpaid</option>
            </select>
            <button
              type="button"
              onClick={() => {
                downloadCsvFile(
                  exportPurchasesToCsv(filteredPurchases),
                  `orliva-purchase-orders-${new Date().toISOString().slice(0, 10)}.csv`
                );
                pushToast(`Exported ${filteredPurchases.length} purchase orders to CSV.`, 'success');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
            >
              <Download className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>Export PO CSV</span>
            </button>
          </div>
        </div>
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
              <th className="py-2.5 px-4">Date</th>
              <th className="py-2.5 px-4">Supplier</th>
              <th className="py-2.5 px-4">Product &amp; Batch</th>
              <th className="py-2.5 px-4 text-right">Qty</th>
              <th className="py-2.5 px-4 text-right">Total Cost</th>
              <th className="py-2.5 px-4 text-right">Paid</th>
              <th className="py-2.5 px-4">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 tabular-nums">
            {filteredPurchases.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 px-4 text-center text-neutral-500">
                  No purchase orders match the current filters.
                </td>
              </tr>
            ) : (
              filteredPurchases.map((po) => (
                <tr key={po.id}>
                  <td className="py-2.5 px-4 font-mono text-neutral-500">{po.createdAt.slice(0, 10)}</td>
                  <td className="py-2.5 px-4 font-medium">{po.supplierName}</td>
                  <td className="py-2.5 px-4">
                    <div>{po.productName}</div>
                    <div className="font-mono text-[11px] text-neutral-400">Batch: {po.batchNumber}</div>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono">{po.quantity}</td>
                  <td className="py-2.5 px-4 text-right font-mono">{formatBDT(po.totalCost)}</td>
                  <td className="py-2.5 px-4 text-right font-mono text-emerald-700">{formatBDT(po.paidAmount)}</td>
                  <td className="py-2.5 px-4 capitalize font-medium">{po.status}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Edit Supplier Modal */}
      {editingSupplier && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Supplier"
        >
          <form onSubmit={handleSaveEditSupplier} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-serif text-2xl font-semibold text-[#123B25]">Edit Supplier Details</h3>
            {editSupError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {editSupError}
              </p>
            )}
            <input
              type="text"
              required
              value={editingSupplier.companyName}
              onChange={(e) => setEditingSupplier({ ...editingSupplier, companyName: e.target.value })}
              placeholder="Company Name"
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
            <input
              type="text"
              required
              value={editingSupplier.name}
              onChange={(e) => setEditingSupplier({ ...editingSupplier, name: e.target.value })}
              placeholder="Contact Person"
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
            <input
              type="tel"
              required
              value={editingSupplier.phone}
              onChange={(e) => setEditingSupplier({ ...editingSupplier, phone: e.target.value })}
              placeholder="Phone"
              className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
            />
            <input
              type="text"
              value={editingSupplier.address}
              onChange={(e) => setEditingSupplier({ ...editingSupplier, address: e.target.value })}
              placeholder="Address"
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
            <input
              type="text"
              value={editingSupplier.productsSupplied}
              onChange={(e) => setEditingSupplier({ ...editingSupplier, productsSupplied: e.target.value })}
              placeholder="Products Supplied"
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingSupplier(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg"
              >
                Save Supplier
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Supplier Confirmation Modal */}
      {deletingSupplier && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Supplier"
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="font-serif text-2xl font-semibold text-[#123B25]">Delete Supplier Record?</h3>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Permanently remove <strong>{deletingSupplier.companyName}</strong>? Existing purchase order history will
              remain intact for accounting audits.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingSupplier(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteSupplier(deletingSupplier.id);
                  setDeletingSupplier(null);
                }}
                className="px-4 py-2 bg-red-700 text-white text-xs font-medium rounded-lg hover:bg-red-800"
              >
                Delete Supplier
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
