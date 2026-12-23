import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatBDT } from '../../utils/commerce';
import { getOrderRemainingCodAmount, resolveSubmissionPaymentMeta } from '../../utils/manualPaymentEngine';
import { formatPaymentStatusLabel, PAYMENT_METHOD_LABELS } from '../../utils/paymentEngine';
import { DataPagination } from '../../components/admin/DataPagination';
import { exportReportToExcelCsv } from '../../utils/reportExports';
import { AdminPayments } from './AdminPayments';
import { AdminPaymentVerification } from './AdminPaymentVerification';
import { AdminPaymentSettings } from './AdminPaymentSettings';

interface AdminPaymentsHubProps {
  activeSubmenu?: string;
}

export const AdminPaymentsHub: React.FC<AdminPaymentsHubProps> = ({ activeSubmenu = 'verification' }) => {
  const {
    orders,
    paymentSubmissions,
    paymentTransactions,
    payments,
    manualPaymentSettings,
    reconcilePayment,
    reconcilePaymentTransaction,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState(activeSubmenu);
  const [search, setSearch] = useState('');
  const [trxQuery, setTrxQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [refundReasonMap, setRefundReasonMap] = useState<Record<string, string>>({});
  const [refundingId, setRefundingId] = useState<string | null>(null);

  useEffect(() => {
    setTab(activeSubmenu || 'verification');
    setSearch('');
    setPage(1);
  }, [activeSubmenu]);

  // Method filtered views (bKash, Nagad, COD)
  const methodFilteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (tab === 'bkash' && o.paymentMethod !== 'bkash') return false;
      if (tab === 'nagad' && o.paymentMethod !== 'nagad') return false;
      if (tab === 'cod' && o.paymentMethod !== 'cod') return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.phone.includes(q) ||
        (o.verifiedTransactionId || '').toLowerCase().includes(q)
      );
    });
  }, [orders, tab, search]);

  // Advance Payment records
  const advanceOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const isAdv =
        o.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' ||
        o.advancePaymentRequired ||
        o.paymentStatus === 'partially_paid' ||
        o.advancePaymentStatus === 'paid';
      if (!isAdv) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.phone.includes(q) ||
        (o.verifiedTransactionId || '').toLowerCase().includes(q)
      );
    });
  }, [orders, search]);

  // Due Payment records
  const dueOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (o.status === 'cancelled' || o.status === 'returned') return false;
      const codDue = getOrderRemainingCodAmount(o);
      const hasDue = codDue > 0 || (o.paymentStatus !== 'paid' && o.paymentStatus !== 'refunded');
      if (!hasDue) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.phone.includes(q)
      );
    });
  }, [orders, search]);

  // Refund records & refundable paid transactions
  const refundRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return paymentTransactions.filter((tx) => {
      if (tx.paymentStatus !== 'refunded' && tx.paymentStatus !== 'paid') return false;
      if (!q) return true;
      return (
        tx.orderNumber.toLowerCase().includes(q) ||
        tx.customerName.toLowerCase().includes(q) ||
        (tx.transactionId || '').toLowerCase().includes(q)
      );
    });
  }, [paymentTransactions, search]);

  // TrxID lookup matches
  const trxMatches = useMemo(() => {
    const q = trxQuery.trim().toLowerCase();
    if (!q) return paymentSubmissions.slice(0, 20);
    return paymentSubmissions.filter(
      (s) =>
        s.transactionId.toLowerCase().includes(q) ||
        s.orderNumber.toLowerCase().includes(q) ||
        s.senderNumber.toLowerCase().includes(q)
    );
  }, [paymentSubmissions, trxQuery]);

  const activeList =
    tab === 'bkash' || tab === 'nagad' || tab === 'cod'
      ? methodFilteredOrders
      : tab === 'advance'
        ? advanceOrders
        : tab === 'due'
          ? dueOrders
          : tab === 'refund'
            ? refundRows
            : [];

  const paginatedList = useMemo(() => {
    const start = (page - 1) * pageSize;
    return activeList.slice(start, start + pageSize);
  }, [activeList, page, pageSize]);

  const handleMarkDueSettled = (orderId: string, orderNumber: string) => {
    const rec = payments.find((r) => r.orderId === orderId);
    if (rec) {
      reconcilePayment(rec.id, 'paid', `COD-SETTLED-${orderNumber}`);
    } else {
      const tx = paymentTransactions.find((t) => t.orderId === orderId);
      if (tx) {
        void reconcilePaymentTransaction({
          paymentId: tx.paymentId,
          nextStatus: 'paid',
          settlementRef: `SETTLED-${orderNumber}`,
          reason: `Admin marked due balance settled for ${orderNumber}`,
        });
      }
    }
  };

  const handleProcessRefund = async (paymentId: string, orderNumber: string) => {
    const reason = refundReasonMap[paymentId]?.trim() || `Admin refund processed for ${orderNumber}`;
    setRefundingId(paymentId);
    const res = await reconcilePaymentTransaction({
      paymentId,
      nextStatus: 'refunded',
      settlementRef: `REFUND-${orderNumber}`,
      reason,
    });
    setRefundingId(null);
    if (res.ok) {
      pushToast(`Marked ${orderNumber} as Refunded.`, 'success');
    }
  };

  return (
    <div className="space-y-6">
      {/* Horizontal Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white p-2 rounded-xl border border-neutral-200">
        {[
          { id: 'verification', label: 'Payment Verification', icon: ShieldCheck },
          { id: 'trx_verification', label: 'TrxID Lookup', icon: Search },
          { id: 'bkash', label: 'bKash Payments', icon: Smartphone },
          { id: 'nagad', label: 'Nagad Payments', icon: Smartphone },
          { id: 'cod', label: 'Cash on Delivery', icon: Banknote },
          { id: 'advance', label: 'Advance Payments', icon: Clock },
          { id: 'due', label: 'Due Payments', icon: Banknote },
          { id: 'refund', label: 'Refunds', icon: RotateCcw },
          { id: 'history', label: 'Gateway Ledger', icon: CreditCard },
          { id: 'settings', label: 'Payment Settings', icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                tab === item.id
                  ? 'bg-[#123B25] text-[#FAF7F0]'
                  : 'text-neutral-700 hover:bg-[#FAF7F0]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Embedded Standard Panels */}
      {tab === 'verification' && <AdminPaymentVerification />}
      {tab === 'history' && <AdminPayments />}
      {tab === 'settings' && <AdminPaymentSettings />}

      {/* Transaction ID Verification Tool */}
      {tab === 'trx_verification' && (
        <div className="space-y-5">
          <div className="bg-white rounded-xl border border-neutral-200 p-5 space-y-3">
            <h2 className="font-serif text-xl font-semibold text-[#123B25]">
              Transaction ID (TrxID) Quick Lookup &amp; Audit
            </h2>
            <p className="text-xs text-neutral-500">
              Search any bKash or Nagad Transaction ID, sender phone number, or Order # to inspect amount accuracy before manual approval.
            </p>
            <div className="relative max-w-lg">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={trxQuery}
                onChange={(e) => setTrxQuery(e.target.value)}
                placeholder="Enter TrxID (e.g., BKS928172), sender phone, or ORL-..."
                className="w-full pl-9 pr-3 py-2.5 text-xs font-mono border border-neutral-300 rounded-lg"
              />
            </div>

            <div className="overflow-x-auto border border-neutral-200 rounded-xl">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-[#FAF7F0] border-b border-neutral-200 text-neutral-600">
                    <th className="py-2.5 px-3">TrxID</th>
                    <th className="py-2.5 px-3">Order #</th>
                    <th className="py-2.5 px-3">Method &amp; Purpose</th>
                    <th className="py-2.5 px-3">Sender → Receiver</th>
                    <th className="py-2.5 px-3 text-right">Submitted / Req</th>
                    <th className="py-2.5 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 tabular-nums">
                  {trxMatches.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-neutral-500">
                        No matching Transaction IDs found.
                      </td>
                    </tr>
                  ) : (
                    trxMatches.map((sub) => {
                      const matchedOrder = orders.find((o) => o.id === sub.orderId);
                      const meta = resolveSubmissionPaymentMeta(sub, matchedOrder);
                      return (
                        <tr key={sub.paymentSubmissionId} className="hover:bg-neutral-50">
                          <td className="py-2.5 px-3 font-mono font-bold text-[#123B25]">{sub.transactionId}</td>
                          <td className="py-2.5 px-3 font-mono">{sub.orderNumber}</td>
                          <td className="py-2.5 px-3">
                            {sub.paymentMethod.toUpperCase()} ·{' '}
                            {meta.isAdvanceDeliveryCharge ? 'Advance Delivery' : 'Full Order'}
                          </td>
                          <td className="py-2.5 px-3 font-mono">
                            {sub.senderNumber} → {sub.receivingNumber}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono">
                            <span className={meta.amountMatches ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                              {formatBDT(sub.submittedAmount)}
                            </span>{' '}
                            / {formatBDT(meta.requiredAmount)}
                          </td>
                          <td className="py-2.5 px-3 capitalize font-semibold">{sub.paymentStatus.replace(/_/g, ' ')}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <AdminPaymentVerification />
        </div>
      )}

      {/* bKash / Nagad / COD / Advance / Due Filtered Views */}
      {(tab === 'bkash' || tab === 'nagad' || tab === 'cod' || tab === 'advance' || tab === 'due') && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#123B25]">
                {tab === 'bkash'
                  ? `bKash Payment Orders (${manualPaymentSettings.bkash.receivingNumber || 'Not configured'})`
                  : tab === 'nagad'
                    ? `Nagad Payment Orders (${manualPaymentSettings.nagad.receivingNumber || 'Not configured'})`
                    : tab === 'cod'
                      ? 'Cash on Delivery Orders & Collections'
                      : tab === 'advance'
                        ? 'Advance Delivery Charge Records'
                        : 'Outstanding Due Payments'}
              </h2>
              <p className="text-xs text-neutral-500">
                {activeList.length} matching records · Total Amount:{' '}
                <strong className="font-mono text-[#123B25]">
                  {formatBDT(
                    (activeList as typeof orders).reduce((s, o) => s + o.totalAmount, 0)
                  )}
                </strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px]">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search Order #, Customer, Phone..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  exportReportToExcelCsv({
                    filenamePrefix: `orliva-payments-${tab}`,
                    columns: [
                      { key: 'orderNumber', label: 'Order #' },
                      { key: 'date', label: 'Date' },
                      { key: 'customer', label: 'Customer' },
                      { key: 'phone', label: 'Phone' },
                      { key: 'method', label: 'Method' },
                      { key: 'total', label: 'Total', align: 'right' },
                      { key: 'advancePaid', label: 'Advance Paid', align: 'right' },
                      { key: 'codDue', label: 'COD Due', align: 'right' },
                      { key: 'paymentStatus', label: 'Payment Status' },
                    ],
                    rows: (activeList as typeof orders).map((o) => ({
                      orderNumber: o.orderNumber,
                      date: o.createdAt.slice(0, 10),
                      customer: o.customerName,
                      phone: o.phone,
                      method: o.paymentMethod,
                      total: o.totalAmount,
                      advancePaid: o.advancePaidAmount || 0,
                      codDue: getOrderRemainingCodAmount(o),
                      paymentStatus: o.paymentStatus,
                    })),
                  });
                  pushToast('Exported payment records to CSV.', 'success');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg"
              >
                <Download className="w-3.5 h-3.5 text-[#DFC784]" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse tabular-nums">
              <thead>
                <tr className="bg-[#FAF7F0] border-b border-neutral-200 text-neutral-600">
                  <th className="py-3 px-4">Order # &amp; Date</th>
                  <th className="py-3 px-4">Customer &amp; Phone</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4 text-right">Order Total</th>
                  <th className="py-3 px-4 text-right">Advance Paid</th>
                  <th className="py-3 px-4 text-right">Due / COD</th>
                  <th className="py-3 px-4">Status</th>
                  {tab === 'due' && <th className="py-3 px-4 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {paginatedList.length === 0 ? (
                  <tr>
                    <td colSpan={tab === 'due' ? 8 : 7} className="py-8 text-center text-neutral-500">
                      No payment records match this view.
                    </td>
                  </tr>
                ) : (
                  (paginatedList as typeof orders).map((o) => {
                    const dueAmt = getOrderRemainingCodAmount(o);
                    return (
                      <tr key={o.id} className="hover:bg-neutral-50">
                        <td className="py-3 px-4">
                          <div className="font-mono font-semibold text-[#123B25]">{o.orderNumber}</div>
                          <div className="text-[11px] text-neutral-400">{o.createdAt.slice(0, 10)}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-neutral-900">{o.customerName}</div>
                          <div className="font-mono text-neutral-500">{o.phone}</div>
                        </td>
                        <td className="py-3 px-4">{PAYMENT_METHOD_LABELS[o.paymentMethod] || o.paymentMethod}</td>
                        <td className="py-3 px-4 text-right font-mono font-semibold">{formatBDT(o.totalAmount)}</td>
                        <td className="py-3 px-4 text-right font-mono text-emerald-700">
                          {formatBDT(o.advancePaidAmount || 0)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-amber-800">
                          {formatBDT(dueAmt)}
                        </td>
                        <td className="py-3 px-4 font-medium">
                          {formatPaymentStatusLabel(o.paymentStatus, o.paymentMethod)}
                        </td>
                        {tab === 'due' && (
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleMarkDueSettled(o.id, o.orderNumber)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#123B25] text-[#FAF7F0] text-[11px] font-medium rounded-lg hover:bg-[#0B2618]"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Mark Settled</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            <DataPagination
              totalItems={activeList.length}
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              itemLabel="records"
            />
          </div>
        </div>
      )}

      {/* Refund Management */}
      {tab === 'refund' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-neutral-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#123B25]">Refund Management</h2>
              <p className="text-xs text-neutral-500">
                Inspect refunded transactions or issue audited refunds against verified paid transactions.
              </p>
            </div>
            <div className="relative min-w-[240px]">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search Order #, Customer, TrxID..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
          </div>

          <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse tabular-nums">
              <thead>
                <tr className="bg-[#FAF7F0] border-b border-neutral-200 text-neutral-600">
                  <th className="py-3 px-4">Order #</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Method &amp; TrxID</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Refund Note &amp; Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {paginatedList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-neutral-500">
                      No paid or refunded gateway transactions found.
                    </td>
                  </tr>
                ) : (
                  (paginatedList as typeof paymentTransactions).map((tx) => (
                    <tr key={tx.paymentId} className="hover:bg-neutral-50">
                      <td className="py-3 px-4 font-mono font-semibold text-[#123B25]">{tx.orderNumber}</td>
                      <td className="py-3 px-4">{tx.customerName}</td>
                      <td className="py-3 px-4 font-mono">
                        {tx.method.toUpperCase()} · {tx.transactionId || '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold">
                        {formatBDT(tx.verifiedAmount ?? tx.requestedAmount)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                            tx.paymentStatus === 'refunded'
                              ? 'bg-purple-50 text-purple-800 border border-purple-200'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {tx.paymentStatus.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {tx.paymentStatus === 'refunded' ? (
                          <span className="text-neutral-500">Refund recorded</span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={refundReasonMap[tx.paymentId] || ''}
                              onChange={(e) =>
                                setRefundReasonMap((prev) => ({ ...prev, [tx.paymentId]: e.target.value }))
                              }
                              placeholder="Refund reason..."
                              className="px-2.5 py-1 border border-neutral-300 rounded-md text-xs w-44"
                            />
                            <button
                              type="button"
                              disabled={refundingId === tx.paymentId}
                              onClick={() => handleProcessRefund(tx.paymentId, tx.orderNumber)}
                              className="px-2.5 py-1 bg-purple-700 text-white rounded-md text-[11px] font-medium hover:bg-purple-800 disabled:opacity-50"
                            >
                              {refundingId === tx.paymentId ? 'Saving...' : 'Mark Refunded'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <DataPagination
              totalItems={refundRows.length}
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              itemLabel="transactions"
            />
          </div>
        </div>
      )}
    </div>
  );
};
