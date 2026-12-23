import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Edit2, Plus, Search, Trash2, Wallet } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { DateFilterPreset, ExpenseCategory, ExpenseRecord } from '../../types/orliva';
import {
  calculateFinancialSummary,
  downloadCsvFile,
  exportExpensesToCsv,
  exportPaymentsToCsv,
  exportPnlToCsv,
  filterByDateRange,
  formatBDT,
} from '../../utils/commerce';
import { DataPagination } from '../../components/admin/DataPagination';

type FinanceViewTab =
  | 'all'
  | 'product_purchase'
  | 'courier'
  | 'packaging'
  | 'advertising'
  | 'other'
  | 'supplier_payments'
  | 'categories'
  | 'monthly_report'
  | 'net_profit';

interface AdminFinanceProps {
  activeSubmenu?: string;
}

const EXPENSE_CATEGORIES: Array<{ value: ExpenseCategory; label: string }> = [
  { value: 'product_purchase', label: 'Product Purchase' },
  { value: 'courier', label: 'Courier Expenses' },
  { value: 'packaging', label: 'Packaging & Ribbons' },
  { value: 'advertising', label: 'Marketing / Ads Expense' },
  { value: 'refunds', label: 'Customer Refunds' },
  { value: 'operations', label: 'Operations' },
  { value: 'other', label: 'Other Expenses' },
];

const PERIOD_LABELS: Record<DateFilterPreset, string> = {
  all: 'All Time',
  today: 'Today',
  yesterday: 'Yesterday',
  last7: 'Last 7 Days',
  last30: 'Last 30 Days',
  last90: 'Last 90 Days',
  custom: 'Custom Range',
};

const VALID_TABS: FinanceViewTab[] = [
  'all',
  'product_purchase',
  'courier',
  'packaging',
  'advertising',
  'other',
  'supplier_payments',
  'categories',
  'monthly_report',
  'net_profit',
];

export const AdminFinance: React.FC<AdminFinanceProps> = ({ activeSubmenu }) => {
  const {
    orders,
    payments,
    expenses,
    products,
    suppliers,
    purchases,
    activeAdminRole,
    reconcilePayment,
    addExpense,
    updateExpense,
    deleteExpense,
    toggleExpenseFinalized,
    recordSupplierPayment,
    pushToast,
  } = useStore();

  const [viewTab, setViewTab] = useState<FinanceViewTab>('all');
  const [datePreset, setDatePreset] = useState<DateFilterPreset>('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [settlementRefs, setSettlementRefs] = useState<Record<string, string>>({});
  const [supplierPayInputs, setSupplierPayInputs] = useState<Record<string, string>>({});

  // Pagination
  const [expPage, setExpPage] = useState(1);
  const [expPageSize, setExpPageSize] = useState(20);
  const [payPage, setPayPage] = useState(1);
  const [payPageSize, setPayPageSize] = useState(20);

  // Payments Filters
  const [paySearch, setPaySearch] = useState('');
  const [payStatusFilter, setPayStatusFilter] = useState<string>('all');
  const [payMethodFilter, setPayMethodFilter] = useState<string>('all');

  // Expenses Filters
  const [expCategoryFilter, setExpCategoryFilter] = useState<string>('all');
  const [expStatusFilter, setExpStatusFilter] = useState<'all' | 'finalized' | 'estimated'>('all');

  // New Expense Form
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('advertising');
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState(500);
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));
  const [expFinalized, setExpFinalized] = useState(true);
  const [expNotes, setExpNotes] = useState('');
  const [expError, setExpError] = useState('');

  // Edit / Delete Expense Modals
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [editExpError, setEditExpError] = useState('');
  const [deletingExpense, setDeletingExpense] = useState<ExpenseRecord | null>(null);

  useEffect(() => {
    if (activeSubmenu && VALID_TABS.includes(activeSubmenu as FinanceViewTab)) {
      const next = activeSubmenu as FinanceViewTab;
      setViewTab(next);
      setExpPage(1);
      if (
        next === 'product_purchase' ||
        next === 'courier' ||
        next === 'packaging' ||
        next === 'advertising' ||
        next === 'other'
      ) {
        setExpCategoryFilter(next);
        setExpCategory(next);
      } else if (next === 'all') {
        setExpCategoryFilter('all');
      }
    }
  }, [activeSubmenu]);

  const periodOrders = useMemo(
    () => filterByDateRange(orders, datePreset, customStart, customEnd),
    [orders, datePreset, customStart, customEnd]
  );

  const periodExpenses = useMemo(
    () => filterByDateRange(expenses, datePreset, customStart, customEnd),
    [expenses, datePreset, customStart, customEnd]
  );

  const periodPayments = useMemo(
    () => filterByDateRange(payments, datePreset, customStart, customEnd),
    [payments, datePreset, customStart, customEnd]
  );

  const finance = useMemo(
    () => calculateFinancialSummary(periodOrders, periodExpenses, products),
    [periodOrders, periodExpenses, products]
  );

  const expenseBreakdown = useMemo(() => {
    const entries = Object.entries(finance.expensesByCategory).map(([category, amount]) => ({
      category,
      amount,
      count: periodExpenses.filter((e) => e.category === category).length,
    }));
    const total = entries.reduce((sum, e) => sum + e.amount, 0);
    return entries
      .map((e) => ({
        ...e,
        pct: total > 0 ? Math.round((e.amount / total) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [finance.expensesByCategory, periodExpenses]);

  const monthlySummary = useMemo(() => {
    const map = new Map<string, { month: string; total: number; finalized: number; entries: number }>();
    for (const exp of periodExpenses) {
      const month = (exp.date || exp.createdAt).slice(0, 7);
      const cur = map.get(month) || { month, total: 0, finalized: 0, entries: 0 };
      cur.total += exp.amount;
      cur.finalized += exp.finalized ? exp.amount : 0;
      cur.entries += 1;
      map.set(month, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.month.localeCompare(a.month));
  }, [periodExpenses]);

  const filteredPayments = useMemo(() => {
    const q = paySearch.trim().toLowerCase();
    return periodPayments.filter((p) => {
      if (payStatusFilter !== 'all' && p.status !== payStatusFilter) return false;
      if (payMethodFilter !== 'all' && p.method !== payMethodFilter) return false;
      if (q) {
        return (
          p.orderNumber.toLowerCase().includes(q) ||
          p.customerName.toLowerCase().includes(q) ||
          (p.transactionId || '').toLowerCase().includes(q) ||
          (p.courierSettlementRef || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [periodPayments, payStatusFilter, payMethodFilter, paySearch]);

  const filteredExpenses = useMemo(() => {
    return periodExpenses.filter((e) => {
      if (expCategoryFilter !== 'all') {
        if (expCategoryFilter === 'other') {
          if (e.category !== 'other' && e.category !== 'operations' && e.category !== 'refunds') return false;
        } else if (e.category !== expCategoryFilter) {
          return false;
        }
      }
      if (expStatusFilter === 'finalized' && !e.finalized) return false;
      if (expStatusFilter === 'estimated' && e.finalized) return false;
      return true;
    });
  }, [periodExpenses, expCategoryFilter, expStatusFilter]);

  const pagedExpenses = useMemo(() => {
    const start = (expPage - 1) * expPageSize;
    return filteredExpenses.slice(start, start + expPageSize);
  }, [filteredExpenses, expPage, expPageSize]);

  const pagedPayments = useMemo(() => {
    const start = (payPage - 1) * payPageSize;
    return filteredPayments.slice(start, start + payPageSize);
  }, [filteredPayments, payPage, payPageSize]);

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    setExpError('');
    if (expTitle.trim().length < 2) {
      setExpError('Enter a descriptive expense title.');
      return;
    }
    if (!Number.isFinite(expAmount) || expAmount <= 0) {
      setExpError('Expense amount must be greater than zero.');
      return;
    }
    addExpense({
      category: expCategory,
      title: expTitle.trim(),
      amount: Number(expAmount),
      finalized: expFinalized,
      date: expDate,
      notes: expNotes.trim() || undefined,
    });
    setExpTitle('');
    setExpNotes('');
  };

  const handleSaveEditExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingExpense) return;
    setEditExpError('');
    if (editingExpense.title.trim().length < 2) {
      setEditExpError('Expense title is required.');
      return;
    }
    if (editingExpense.amount <= 0) {
      setEditExpError('Amount must be greater than zero.');
      return;
    }
    updateExpense(editingExpense.id, {
      category: editingExpense.category,
      title: editingExpense.title.trim(),
      amount: Number(editingExpense.amount),
      date: editingExpense.date,
      finalized: editingExpense.finalized,
      notes: editingExpense.notes?.trim() || undefined,
    });
    setEditingExpense(null);
  };

  const periodLabel =
    datePreset === 'custom' ? `${customStart || 'Start'} to ${customEnd || 'Now'}` : PERIOD_LABELS[datePreset];

  const isExpenseListMode =
    viewTab === 'all' ||
    viewTab === 'product_purchase' ||
    viewTab === 'courier' ||
    viewTab === 'packaging' ||
    viewTab === 'advertising' ||
    viewTab === 'other';

  return (
    <div className="space-y-6">
      {/* Shared Date Range Bar */}
      <div className="bg-white rounded-xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(Object.entries(PERIOD_LABELS) as Array<[DateFilterPreset, string]>).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setDatePreset(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                datePreset === key
                  ? 'bg-[#123B25] text-[#FAF7F0]'
                  : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {datePreset === 'custom' && (
          <div className="flex items-center gap-1.5 text-xs">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              aria-label="Finance start date"
              className="px-2.5 py-1.5 border border-neutral-300 rounded-lg"
            />
            <span>to</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              aria-label="Finance end date"
              className="px-2.5 py-1.5 border border-neutral-300 rounded-lg"
            />
          </div>
        )}
      </div>

      {/* 10 Expense Submenu Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['all', `All Expenses (${periodExpenses.length})`],
              ['product_purchase', 'Product Purchase'],
              ['courier', 'Courier'],
              ['packaging', 'Packaging'],
              ['advertising', 'Marketing / Ads'],
              ['other', 'Other'],
              ['supplier_payments', `Supplier Payments (${suppliers.length})`],
              ['categories', 'Categories'],
              ['monthly_report', 'Monthly Report'],
              ['net_profit', 'Net Profit P&L'],
            ] as Array<[FinanceViewTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setViewTab(key);
                setExpPage(1);
                if (
                  key === 'product_purchase' ||
                  key === 'courier' ||
                  key === 'packaging' ||
                  key === 'advertising' ||
                  key === 'other'
                ) {
                  setExpCategoryFilter(key);
                  setExpCategory(key);
                } else if (key === 'all') {
                  setExpCategoryFilter('all');
                }
              }}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg ${
                viewTab === key
                  ? 'bg-[#123B25] text-[#FAF7F0]'
                  : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {viewTab === 'net_profit' && (
          <button
            type="button"
            onClick={() => {
              downloadCsvFile(
                exportPnlToCsv(finance, periodLabel),
                `orliva-pnl-${new Date().toISOString().slice(0, 10)}.csv`
              );
              pushToast('Exported Profit & Loss statement to CSV.', 'success');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
          >
            <Download className="w-3.5 h-3.5 text-[#DFC784]" />
            <span>Export P&amp;L CSV</span>
          </button>
        )}
      </div>

      {/* Expense Ledger Views (all + 5 category views) */}
      {isExpenseListMode && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddExpense}
            className="lg:col-span-4 bg-white rounded-xl border border-neutral-200 p-6 space-y-4 h-fit"
          >
            <div className="flex items-center gap-2 text-[#123B25]">
              <Plus className="w-4 h-4" />
              <h2 className="font-serif text-xl font-semibold">Record Expense</h2>
            </div>
            {expError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {expError}
              </p>
            )}
            <select
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
              aria-label="Expense category"
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
              placeholder="Expense description *"
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                min={1}
                required
                value={expAmount}
                onChange={(e) => setExpAmount(Number(e.target.value))}
                placeholder="Amount (BDT)"
                className="px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <textarea
              rows={2}
              value={expNotes}
              onChange={(e) => setExpNotes(e.target.value)}
              placeholder="Optional receipt reference or notes"
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
            <label className="inline-flex items-center gap-2 text-xs text-neutral-700">
              <input
                type="checkbox"
                checked={expFinalized}
                onChange={(e) => setExpFinalized(e.target.checked)}
                className="accent-[#123B25]"
              />
              <span>Finalized accounting entry</span>
            </label>
            <button
              type="submit"
              className="w-full py-2.5 bg-[#123B25] text-[#FAF7F0] text-sm font-medium rounded-lg hover:bg-[#0B2618]"
            >
              Save Expense
            </button>
          </form>

          <div className="lg:col-span-8 space-y-4">
            <div className="bg-white rounded-xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                <select
                  value={expCategoryFilter}
                  onChange={(e) => {
                    setExpCategoryFilter(e.target.value);
                    setExpPage(1);
                  }}
                  aria-label="Filter expenses by category"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                >
                  <option value="all">All Categories</option>
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <select
                  value={expStatusFilter}
                  onChange={(e) => {
                    setExpStatusFilter(e.target.value as typeof expStatusFilter);
                    setExpPage(1);
                  }}
                  aria-label="Filter expenses by status"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                >
                  <option value="all">All Entries</option>
                  <option value="finalized">Finalized Only</option>
                  <option value="estimated">Estimated Only</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => {
                  downloadCsvFile(
                    exportExpensesToCsv(filteredExpenses),
                    `orliva-expenses-${new Date().toISOString().slice(0, 10)}.csv`
                  );
                  pushToast(`Exported ${filteredExpenses.length} expense records to CSV.`, 'success');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
              >
                <Download className="w-3.5 h-3.5 text-[#DFC784]" />
                <span>Export CSV</span>
              </button>
            </div>

            <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="bg-neutral-50 border-b border-neutral-200 text-xs text-neutral-500">
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Title &amp; Category</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 tabular-nums">
                    {pagedExpenses.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 px-4 text-center text-xs text-neutral-500">
                          No operating expenses match the current filters.
                        </td>
                      </tr>
                    ) : (
                      pagedExpenses.map((e) => (
                        <tr key={e.id}>
                          <td className="py-3 px-4 font-mono text-xs text-neutral-500">{e.date}</td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-neutral-900">{e.title}</div>
                            <div className="text-xs capitalize text-neutral-500">
                              {e.category.replace('_', ' ')}
                              {e.notes ? ` · ${e.notes}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-[#123B25]">
                            {formatBDT(e.amount)}
                          </td>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => toggleExpenseFinalized(e.id)}
                              className={`text-xs font-medium underline ${
                                e.finalized ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {e.finalized ? 'Finalized' : 'Estimated (Finalize)'}
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingExpense({ ...e });
                                setEditExpError('');
                              }}
                              aria-label={`Edit expense ${e.title}`}
                              className="p-1.5 text-neutral-500 hover:text-[#123B25]"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            {activeAdminRole === 'super_admin' && (
                              <button
                                type="button"
                                onClick={() => setDeletingExpense(e)}
                                aria-label={`Delete expense ${e.title}`}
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
              <DataPagination
                totalItems={filteredExpenses.length}
                page={expPage}
                pageSize={expPageSize}
                onPageChange={setExpPage}
                onPageSizeChange={setExpPageSize}
                itemLabel="expenses"
              />
            </div>
          </div>
        </div>
      )}

      {/* Supplier Payments */}
      {viewTab === 'supplier_payments' && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center gap-2 text-[#123B25]">
              <Wallet className="w-5 h-5" />
              <h2 className="font-serif text-xl font-semibold">Supplier Payables &amp; Settlement</h2>
            </div>
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                  <th className="py-3 px-4">Supplier</th>
                  <th className="py-3 px-4">Phone</th>
                  <th className="py-3 px-4 text-right">Total Purchases</th>
                  <th className="py-3 px-4 text-right">Outstanding Payable</th>
                  <th className="py-3 px-4 text-right">Record Payment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 tabular-nums">
                {suppliers.map((sup) => (
                  <tr key={sup.id}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#123B25]">{sup.companyName}</div>
                      <div className="text-neutral-500">{sup.name}</div>
                    </td>
                    <td className="py-3 px-4 font-mono">{sup.phone}</td>
                    <td className="py-3 px-4 text-right font-mono">{formatBDT(sup.totalPurchaseAmount)}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-amber-800">
                      {formatBDT(sup.outstandingPayment)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {sup.outstandingPayment > 0 ? (
                        <div className="inline-flex items-center gap-2">
                          <input
                            type="number"
                            min={1}
                            max={sup.outstandingPayment}
                            value={supplierPayInputs[sup.id] || ''}
                            onChange={(e) =>
                              setSupplierPayInputs((prev) => ({ ...prev, [sup.id]: e.target.value }))
                            }
                            placeholder="Amount"
                            className="w-24 px-2 py-1 border border-neutral-300 rounded text-xs font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const amt = Number(supplierPayInputs[sup.id]);
                              const res = recordSupplierPayment(sup.id, amt);
                              if (!res.ok) pushToast(res.error || 'Invalid amount.', 'error');
                              else setSupplierPayInputs((prev) => ({ ...prev, [sup.id]: '' }));
                            }}
                            className="px-3 py-1 bg-[#123B25] text-[#FAF7F0] rounded hover:bg-[#0B2618]"
                          >
                            Pay
                          </button>
                        </div>
                      ) : (
                        <span className="text-emerald-700 font-medium">Settled</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
            <div className="px-5 py-4 border-b border-neutral-200">
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">Recent Purchase Order Ledger</h3>
            </div>
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Supplier</th>
                  <th className="py-3 px-4">Product (Batch)</th>
                  <th className="py-3 px-4 text-right">Total Cost</th>
                  <th className="py-3 px-4 text-right">Paid</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 tabular-nums">
                {purchases.slice(0, 20).map((po) => (
                  <tr key={po.id}>
                    <td className="py-2.5 px-4 font-mono">{po.createdAt.slice(0, 10)}</td>
                    <td className="py-2.5 px-4 font-medium">{po.supplierName}</td>
                    <td className="py-2.5 px-4">
                      {po.productName} <span className="font-mono text-neutral-400">({po.batchNumber})</span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono">{formatBDT(po.totalCost)}</td>
                    <td className="py-2.5 px-4 text-right font-mono text-emerald-700">{formatBDT(po.paidAmount)}</td>
                    <td className="py-2.5 px-4 capitalize">{po.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Expense Categories Breakdown */}
      {viewTab === 'categories' && (
        <div className="bg-white rounded-xl border border-neutral-200 p-6 space-y-5">
          <h2 className="font-serif text-2xl font-semibold text-[#123B25]">Expense Category Summary</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {EXPENSE_CATEGORIES.map((cat) => {
              const found = expenseBreakdown.find((b) => b.category === cat.value);
              return (
                <button
                  key={cat.value}
                  type="button"
                  onClick={() => {
                    setExpCategoryFilter(cat.value);
                    setExpCategory(cat.value);
                    setViewTab('all');
                  }}
                  className="text-left p-4 rounded-xl border border-neutral-200 bg-[#FAF7F0]/60 hover:border-[#123B25] transition-colors space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#123B25]">{cat.label}</span>
                    <span className="text-[11px] font-mono text-neutral-500">{found?.count || 0} entries</span>
                  </div>
                  <p className="text-xl font-mono font-bold text-[#123B25]">{formatBDT(found?.amount || 0)}</p>
                  <div className="h-1.5 bg-neutral-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#C5A34A]"
                      style={{ width: `${Math.max(4, found?.pct || 0)}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Monthly Expense Report */}
      {viewTab === 'monthly_report' && (
        <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
          <div className="px-5 py-4 border-b border-neutral-200">
            <h2 className="font-serif text-xl font-semibold text-[#123B25]">Monthly Expense Report</h2>
          </div>
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                <th className="py-3 px-4">Month</th>
                <th className="py-3 px-4 text-right">Entries</th>
                <th className="py-3 px-4 text-right">Total Expenses</th>
                <th className="py-3 px-4 text-right">Finalized</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 tabular-nums font-mono">
              {monthlySummary.map((row) => (
                <tr key={row.month}>
                  <td className="py-3 px-4 font-semibold text-[#123B25]">{row.month}</td>
                  <td className="py-3 px-4 text-right">{row.entries}</td>
                  <td className="py-3 px-4 text-right font-semibold">{formatBDT(row.total)}</td>
                  <td className="py-3 px-4 text-right text-emerald-700">{formatBDT(row.finalized)}</td>
                </tr>
              ))}
              {monthlySummary.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center font-sans text-neutral-500">
                    No monthly expense entries in selected date range.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Net Profit & P&L + COD Reconciliation */}
      {viewTab === 'net_profit' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-xs text-neutral-500">Net Sales Revenue</p>
              <p className="text-xl font-mono font-semibold text-[#123B25] mt-1">{formatBDT(finance.netSales)}</p>
              <p className="text-[11px] text-neutral-400 mt-1">
                Gross {formatBDT(finance.grossSales)} − Refunds {formatBDT(finance.refundsTotal)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-xs text-neutral-500">Cost of Goods Sold (COGS)</p>
              <p className="text-xl font-mono font-semibold text-neutral-900 mt-1">{formatBDT(finance.cogsTotal)}</p>
              <p className="text-[11px] text-neutral-400 mt-1">Based on unit purchase cost</p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-xs text-neutral-500">Gross Profit (Net − COGS)</p>
              <p className="text-xl font-mono font-semibold text-[#123B25] mt-1">{formatBDT(finance.grossProfit)}</p>
              <p className="text-[11px] text-neutral-400 mt-1">
                Operating OpEx: {formatBDT(finance.operatingExpenses)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-amber-300 p-4">
              <p className="text-xs text-amber-800">Estimated Net Profit (Active)</p>
              <p className="text-xl font-mono font-semibold text-amber-800 mt-1">
                {formatBDT(finance.estimatedNetProfit)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-1">Includes in-transit orders &amp; draft costs</p>
            </div>
            <div className="bg-white rounded-xl border border-emerald-300 p-4">
              <p className="text-xs text-emerald-800">Finalized Net Profit</p>
              <p className="text-xl font-mono font-semibold text-emerald-700 mt-1">
                {formatBDT(finance.finalizedNetProfit)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-1">Delivered orders minus finalized OpEx</p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
            <div className="p-4 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">Payment &amp; COD Settlement Ledger</h3>
              <div className="flex flex-wrap gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={paySearch}
                    onChange={(e) => {
                      setPaySearch(e.target.value);
                      setPayPage(1);
                    }}
                    placeholder="Search order #..."
                    className="pl-8 pr-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                  />
                </div>
                <select
                  value={payStatusFilter}
                  onChange={(e) => {
                    setPayStatusFilter(e.target.value);
                    setPayPage(1);
                  }}
                  className="px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg"
                >
                  <option value="all">All Statuses</option>
                  <option value="unpaid">Unpaid</option>
                  <option value="paid">Paid</option>
                  <option value="reconciled">Reconciled</option>
                </select>
                <select
                  value={payMethodFilter}
                  onChange={(e) => {
                    setPayMethodFilter(e.target.value);
                    setPayPage(1);
                  }}
                  className="px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg"
                >
                  <option value="all">All Methods</option>
                  <option value="cod">COD</option>
                  <option value="bkash">bKash</option>
                  <option value="nagad">Nagad</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    downloadCsvFile(
                      exportPaymentsToCsv(filteredPayments),
                      `orliva-payments-${new Date().toISOString().slice(0, 10)}.csv`
                    );
                    pushToast('Exported payment records.');
                  }}
                  className="px-3 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs rounded-lg"
                >
                  CSV
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500">
                    <th className="py-3 px-4">Order</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Reconcile</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 tabular-nums">
                  {pagedPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 px-4 font-mono font-semibold text-[#123B25]">{p.orderNumber}</td>
                      <td className="py-3 px-4">{p.customerName}</td>
                      <td className="py-3 px-4 uppercase">{p.method.replace('_', ' ')}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold">{formatBDT(p.amount)}</td>
                      <td className="py-3 px-4 capitalize">{p.status}</td>
                      <td className="py-3 px-4 text-right">
                        {p.status !== 'reconciled' ? (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="text"
                              placeholder="Ref #"
                              value={settlementRefs[p.id] || ''}
                              onChange={(e) =>
                                setSettlementRefs((prev) => ({ ...prev, [p.id]: e.target.value }))
                              }
                              className="w-24 px-2 py-1 text-xs font-mono border border-neutral-300 rounded"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                reconcilePayment(
                                  p.id,
                                  'reconciled',
                                  settlementRefs[p.id] || `STL-${Date.now().toString().slice(-5)}`
                                )
                              }
                              className="px-2.5 py-1 bg-[#123B25] text-[#FAF7F0] text-xs rounded"
                            >
                              Reconcile
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Settled
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <DataPagination
              totalItems={filteredPayments.length}
              page={payPage}
              pageSize={payPageSize}
              onPageChange={setPayPage}
              onPageSizeChange={setPayPageSize}
              itemLabel="payments"
            />
          </div>
        </div>
      )}

      {/* Edit Expense Modal */}
      {editingExpense && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Expense"
        >
          <form onSubmit={handleSaveEditExpense} className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h3 className="font-serif text-2xl font-semibold text-[#123B25]">Edit Expense Entry</h3>
            {editExpError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {editExpError}
              </p>
            )}
            <select
              value={editingExpense.category}
              onChange={(e) => setEditingExpense({ ...editingExpense, category: e.target.value as ExpenseCategory })}
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={editingExpense.title}
              onChange={(e) => setEditingExpense({ ...editingExpense, title: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                min={1}
                required
                value={editingExpense.amount}
                onChange={(e) => setEditingExpense({ ...editingExpense, amount: Number(e.target.value) })}
                className="px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg"
              />
              <input
                type="date"
                value={editingExpense.date}
                onChange={(e) => setEditingExpense({ ...editingExpense, date: e.target.value })}
                className="px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <textarea
              rows={2}
              value={editingExpense.notes || ''}
              onChange={(e) => setEditingExpense({ ...editingExpense, notes: e.target.value })}
              placeholder="Notes"
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
            />
            <label className="inline-flex items-center gap-2 text-xs text-neutral-700">
              <input
                type="checkbox"
                checked={editingExpense.finalized}
                onChange={(e) => setEditingExpense({ ...editingExpense, finalized: e.target.checked })}
                className="accent-[#123B25]"
              />
              <span>Finalized accounting entry</span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingExpense(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Expense Confirmation Modal */}
      {deletingExpense && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Expense"
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h3 className="font-serif text-2xl font-semibold text-[#123B25]">Delete Expense Entry?</h3>
            <p className="text-xs text-neutral-600 leading-relaxed">
              Permanently remove <strong>{deletingExpense.title}</strong> ({formatBDT(deletingExpense.amount)}) from the
              accounting ledger? P&amp;L profit calculations will recalculate immediately.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingExpense(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteExpense(deletingExpense.id);
                  setDeletingExpense(null);
                }}
                className="px-4 py-2 bg-red-700 text-white text-xs font-medium rounded-lg hover:bg-red-800"
              >
                Delete Expense
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
