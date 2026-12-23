import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Eye,
  Lock,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Wifi,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { PaymentGatewayId, PaymentTransaction } from '../../types/orliva';
import { downloadCsvFile, formatBDT } from '../../utils/commerce';
import {
  calculatePaymentMetrics,
  exportPaymentTransactionsToCsv,
  formatOrderStatusLabel,
  formatPaymentStatusLabel,
  PAYMENT_GATEWAY_LABELS,
  PAYMENT_METHOD_LABELS,
} from '../../utils/paymentEngine';

type PaymentsSubTab = 'transactions' | 'gateways';

export const AdminPayments: React.FC = () => {
  const {
    paymentTransactions,
    paymentGatewayStatuses,
    activeAdminRole,
    refreshIntegrationStatus,
    refreshPaymentTransactionsFromServer,
    verifyPaymentWithServer,
    updatePaymentGatewayConfig,
    testPaymentGateway,
    reconcilePaymentTransaction,
    pushToast,
  } = useStore();

  const [subTab, setSubTab] = useState<PaymentsSubTab>('transactions');
  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [refreshing, setRefreshing] = useState(false);

  const [inspectTx, setInspectTx] = useState<PaymentTransaction | null>(null);
  const [reconcileTx, setReconcileTx] = useState<PaymentTransaction | null>(null);
  const [recStatus, setRecStatus] = useState<'paid' | 'failed' | 'cancelled' | 'refunded'>('paid');
  const [recRef, setRecRef] = useState('');
  const [recReason, setRecReason] = useState('');
  const [recError, setRecError] = useState('');
  const [recSubmitting, setRecSubmitting] = useState(false);

  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [testingGatewayId, setTestingGatewayId] = useState<PaymentGatewayId | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; configured: boolean; connected: boolean; message: string }>
  >({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const isSuperAdmin = activeAdminRole === 'super_admin';

  const metrics = useMemo(() => calculatePaymentMetrics(paymentTransactions), [paymentTransactions]);

  const filteredTransactions = useMemo(() => {
    return paymentTransactions.filter((tx) => {
      if (methodFilter !== 'all' && tx.method !== methodFilter) return false;
      if (statusFilter !== 'all' && tx.paymentStatus !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          tx.orderNumber.toLowerCase().includes(q) ||
          tx.paymentId.toLowerCase().includes(q) ||
          tx.merchantInvoice.toLowerCase().includes(q) ||
          tx.customerName.toLowerCase().includes(q) ||
          (tx.customerPhone || '').toLowerCase().includes(q) ||
          (tx.transactionId || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [paymentTransactions, methodFilter, statusFilter, searchQuery]);

  const handleRefreshAll = async () => {
    setRefreshing(true);
    await Promise.all([refreshIntegrationStatus(), refreshPaymentTransactionsFromServer()]);
    setRefreshing(false);
    pushToast('Payment ledger and gateway runtime statuses refreshed.', 'info');
  };

  const handleExportCsv = () => {
    downloadCsvFile(
      exportPaymentTransactionsToCsv(filteredTransactions),
      `orliva-payments-${new Date().toISOString().slice(0, 10)}.csv`
    );
    pushToast(`Exported ${filteredTransactions.length} payment transaction(s) to CSV.`, 'success');
  };

  const handleServerReverify = async (tx: PaymentTransaction) => {
    setVerifyingId(tx.paymentId);
    const res = await verifyPaymentWithServer(tx.paymentId);
    setVerifyingId(null);
    if (res.verified) {
      pushToast(`Gateway verified payment for ${tx.orderNumber}.`, 'success');
    } else {
      pushToast(res.message || res.error || 'Payment not verified by gateway.', 'info');
    }
  };

  const openReconcileModal = (tx: PaymentTransaction) => {
    setReconcileTx(tx);
    setRecStatus(tx.paymentStatus === 'paid' ? 'refunded' : 'paid');
    setRecRef(tx.transactionId || '');
    setRecReason('');
    setRecError('');
  };

  const handleSubmitReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcileTx) return;
    setRecError('');
    setRecSubmitting(true);
    const res = await reconcilePaymentTransaction({
      paymentId: reconcileTx.paymentId,
      nextStatus: recStatus,
      settlementRef: recRef,
      reason: recReason,
    });
    setRecSubmitting(false);
    if (!res.ok) {
      setRecError(res.error || 'Reconciliation failed.');
      return;
    }
    setReconcileTx(null);
  };

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      pushToast('Unable to copy to clipboard in this browser.', 'info');
    }
  };

  const handleTestGateway = async (gatewayId: PaymentGatewayId) => {
    setTestingGatewayId(gatewayId);
    const res = await testPaymentGateway(gatewayId);
    setTestResults((prev) => ({
      ...prev,
      [gatewayId]: {
        ok: res.ok,
        configured: res.configured,
        connected: res.connected,
        message: res.message,
      },
    }));
    setTestingGatewayId(null);
  };

  const statusTone = (status: PaymentTransaction['paymentStatus']) => {
    if (status === 'paid') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    if (status === 'failed' || status === 'expired') return 'bg-red-50 text-red-800 border-red-200';
    if (status === 'refunded') return 'bg-purple-50 text-purple-800 border-purple-200';
    if (status === 'cancelled') return 'bg-neutral-100 text-neutral-700 border-neutral-200';
    return 'bg-amber-50 text-amber-900 border-amber-200';
  };

  return (
    <div className="space-y-6">
      {/* Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('transactions')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              subTab === 'transactions'
                ? 'bg-[#123B25] text-[#FAF7F0]'
                : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>Transactions &amp; Verification Ledger</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('gateways')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              subTab === 'gateways'
                ? 'bg-[#123B25] text-[#FAF7F0]'
                : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Payment Gateway Settings</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleRefreshAll}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-neutral-300 bg-white text-neutral-700 text-xs font-medium rounded-lg hover:bg-neutral-50 disabled:opacity-50 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'Refreshing...' : 'Sync Server Ledger'}</span>
        </button>
      </div>

      {/* SUB-TAB 1: PAYMENT TRANSACTIONS & MONITORING */}
      {subTab === 'transactions' && (
        <div className="space-y-6">
          {/* 6 KPI Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-xs text-neutral-500">Successful Payments</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-emerald-700 mt-1">
                {formatBDT(metrics.totalSuccessfulAmount)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5 tabular-nums">
                {metrics.totalSuccessfulCount} verified tx
              </p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-xs text-neutral-500">Pending / Unpaid</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-amber-700 mt-1">
                {formatBDT(metrics.totalPendingAmount)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5 tabular-nums">
                {metrics.totalPendingCount} awaiting settlement
              </p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-xs text-neutral-500">Failed / Expired</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-red-700 mt-1">
                {formatBDT(metrics.totalFailedAmount)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5 tabular-nums">
                {metrics.totalFailedCount} failed attempts
              </p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-xs text-neutral-500">Refunded Payments</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-purple-700 mt-1">
                {formatBDT(metrics.totalRefundedAmount)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5 tabular-nums">
                {metrics.totalRefundedCount} refunded tx
              </p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-xs text-neutral-500">Today&apos;s Collection</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-[#123B25] mt-1">
                {formatBDT(metrics.todayCollectionAmount)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5">Verified paid today</p>
            </div>
            <div className="bg-white rounded-xl border border-neutral-200 p-4">
              <p className="text-xs text-neutral-500">Monthly Collection</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-[#123B25] mt-1">
                {formatBDT(metrics.monthlyCollectionAmount)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5">Current month verified</p>
            </div>
          </div>

          {metrics.flaggedCount > 0 && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex items-center gap-3"
            >
              <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" />
              <span>
                <strong>{metrics.flaggedCount} payment transaction(s)</strong> are flagged for investigation due to an
                amount mismatch or duplicate transaction ID replay attempt. Inspect and resolve before shipping.
              </span>
            </div>
          )}

          {/* Filter & Export Controls */}
          <div className="bg-white rounded-xl border border-neutral-200 p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Order ID, Customer, Invoice, or TrxID..."
                aria-label="Search payment transactions"
                className="w-full pl-9 pr-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              aria-label="Filter by payment method"
              className="px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
            >
              <option value="all">All Methods</option>
              <option value="bkash">bKash</option>
              <option value="nagad">Nagad</option>
              <option value="card">Debit / Credit Card</option>
              <option value="internet_banking">Internet Banking</option>
              <option value="mfs_other">Other MFS</option>
              <option value="cod">Cash on Delivery</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by payment status"
              className="px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
            >
              <option value="all">All Statuses</option>
              <option value="paid">Paid (Verified)</option>
              <option value="pending">Pending</option>
              <option value="initiated">Initiated</option>
              <option value="processing">Processing</option>
              <option value="unpaid">Unpaid / COD Pending</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
              <option value="expired">Expired</option>
              <option value="refunded">Refunded</option>
            </select>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>Export CSV</span>
            </button>
          </div>

          {/* Payment Transactions Table */}
          <div className="bg-white rounded-xl border border-neutral-200 overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 text-xs text-neutral-500 bg-neutral-50">
                  <th className="py-3 px-4 whitespace-nowrap">Order ID</th>
                  <th className="py-3 px-4 whitespace-nowrap">Customer</th>
                  <th className="py-3 px-4 whitespace-nowrap">Gateway</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Amount</th>
                  <th className="py-3 px-4 whitespace-nowrap">Transaction ID</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 whitespace-nowrap">Date</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 tabular-nums text-xs">
                {filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 px-4 text-center text-neutral-500">
                      No payment transactions match the current filter criteria.
                    </td>
                  </tr>
                ) : (
                  filteredTransactions.map((tx) => (
                    <tr key={tx.paymentId} className="hover:bg-neutral-50">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-semibold text-[#123B25]">{tx.orderNumber}</div>
                        <div className="font-mono text-[10px] text-neutral-400">{tx.merchantInvoice}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-neutral-900">{tx.customerName}</div>
                        {tx.customerPhone && (
                          <div className="font-mono text-[11px] text-neutral-500">{tx.customerPhone}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-neutral-900">{PAYMENT_GATEWAY_LABELS[tx.gatewayName]}</div>
                        <div className="text-[11px] text-neutral-500">
                          {PAYMENT_METHOD_LABELS[tx.method] || tx.method}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="font-mono font-semibold text-[#123B25]">
                          {formatBDT(tx.requestedAmount)}
                        </div>
                        {tx.verifiedAmount !== undefined && tx.verifiedAmount !== tx.requestedAmount && (
                          <div className="font-mono text-[10px] text-red-700">
                            Verified: {formatBDT(tx.verifiedAmount)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {tx.transactionId ? (
                          <span className="font-mono text-neutral-800">{tx.transactionId}</span>
                        ) : (
                          <span className="text-neutral-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold ${statusTone(
                            tx.paymentStatus
                          )}`}
                        >
                          {tx.flaggedForInvestigation && <AlertTriangle className="w-3 h-3" />}
                          <span>{formatPaymentStatusLabel(tx.paymentStatus, tx.method)}</span>
                        </span>
                        <div className="text-[10px] text-neutral-500 mt-0.5">
                          Order: {formatOrderStatusLabel(tx.orderStatus)}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-neutral-600 whitespace-nowrap">
                        {(tx.verifiedAt || tx.initiatedAt || '').slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setInspectTx(tx)}
                          aria-label={`Inspect payment ${tx.paymentId}`}
                          className="p-1.5 text-neutral-500 hover:text-[#123B25]"
                          title="Inspect verification logs & gateway response"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {tx.gatewayName !== 'cod' &&
                          (tx.paymentStatus === 'pending' ||
                            tx.paymentStatus === 'initiated' ||
                            tx.paymentStatus === 'processing') && (
                            <button
                              type="button"
                              disabled={verifyingId === tx.paymentId}
                              onClick={() => handleServerReverify(tx)}
                              aria-label={`Re-verify payment ${tx.paymentId}`}
                              className="p-1.5 text-neutral-500 hover:text-[#123B25] disabled:opacity-40"
                              title="Verify with Official Payment Gateway"
                            >
                              <RefreshCw
                                className={`w-4 h-4 ${verifyingId === tx.paymentId ? 'animate-spin' : ''}`}
                              />
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={() => openReconcileModal(tx)}
                          aria-label={`Reconcile payment ${tx.paymentId}`}
                          className="p-1.5 text-neutral-500 hover:text-[#8C6D1F]"
                          title="Auditable Manual Reconciliation"
                        >
                          <SlidersHorizontal className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: PAYMENT GATEWAY SETTINGS */}
      {subTab === 'gateways' && (
        <div className="space-y-5">
          <div className="bg-[#FAF7F0] border border-[#C5A34A]/50 rounded-xl p-4 flex items-start gap-3 text-xs text-[#252525]/85">
            <Lock className="w-4 h-4 text-[#8C6D1F] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-[#123B25]">
                Zero-Secret Browser Security Architecture
              </p>
              <p className="leading-relaxed">
                Merchant API secrets, app passwords, and RSA private keys are stored strictly in server environment
                variables (<code className="font-mono">.env</code>) and are never sent to browser JavaScript or saved in
                Firestore. From this panel you can activate or deactivate payment methods, toggle Sandbox vs Production
                mode, copy official Callback &amp; IPN URLs, and test gateway connectivity.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {paymentGatewayStatuses.map((gw) => {
              const testRes = testResults[gw.id];
              const isCod = gw.id === 'cod';
              return (
                <div
                  key={gw.id}
                  className="bg-white rounded-xl border border-neutral-200 p-5 space-y-4 flex flex-col justify-between"
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-serif text-xl font-semibold text-[#123B25]">{gw.name}</h3>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          Supported methods:{' '}
                          {gw.supportedMethods.map((m) => PAYMENT_METHOD_LABELS[m]).join(', ')}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-1 rounded border whitespace-nowrap ${
                          gw.configured
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-900 border-amber-200'
                        }`}
                      >
                        {gw.configured ? (isCod ? 'Always Active' : 'Configured') : 'Payment Gateway Not Configured'}
                      </span>
                    </div>

                    {/* Enable / Mode Controls */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-lg bg-neutral-50 border border-neutral-200/80 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-neutral-700">Checkout Availability</span>
                        <button
                          type="button"
                          disabled={!isSuperAdmin}
                          onClick={() => updatePaymentGatewayConfig(gw.id, { enabled: !gw.enabled })}
                          aria-pressed={gw.enabled}
                          className={`px-3 py-1 rounded-md font-semibold transition-colors disabled:opacity-50 ${
                            gw.enabled
                              ? 'bg-[#123B25] text-[#FAF7F0]'
                              : 'bg-neutral-200 text-neutral-600'
                          }`}
                        >
                          {gw.enabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </div>

                      {!isCod && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-neutral-700">Environment</span>
                          <select
                            aria-label={`${gw.name} mode`}
                            disabled={!isSuperAdmin}
                            value={gw.mode}
                            onChange={(e) =>
                              updatePaymentGatewayConfig(gw.id, {
                                mode: e.target.value as 'sandbox' | 'production',
                              })
                            }
                            className="px-2.5 py-1 rounded-md border border-neutral-300 bg-white text-xs font-medium disabled:opacity-50"
                          >
                            <option value="sandbox">Sandbox</option>
                            <option value="production">Production (Live)</option>
                          </select>
                        </div>
                      )}
                    </div>

                    {!isCod && (
                      <div className="space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-neutral-500">Masked Merchant Identifier:</span>
                          <span className="font-mono font-medium text-neutral-800">
                            {gw.merchantIdMasked || 'Not configured on server'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-neutral-500">Official Gateway Host:</span>
                          <span className="font-mono text-[11px] text-neutral-700 truncate max-w-[260px]">
                            {gw.baseUrl}
                          </span>
                        </div>

                        {/* Callback & IPN URLs */}
                        <div className="space-y-1.5 pt-1">
                          <div>
                            <span className="text-[11px] font-medium text-neutral-600">Callback URL</span>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <code className="flex-1 px-2.5 py-1.5 rounded bg-[#FAF7F0] border border-neutral-200 font-mono text-[11px] truncate">
                                {gw.callbackUrl}
                              </code>
                              <button
                                type="button"
                                onClick={() => handleCopyText(`${gw.id}-cb`, gw.callbackUrl)}
                                aria-label={`Copy ${gw.name} callback URL`}
                                className="p-1.5 rounded border border-neutral-300 hover:bg-neutral-50"
                              >
                                {copiedKey === `${gw.id}-cb` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5 text-neutral-600" />
                                )}
                              </button>
                            </div>
                          </div>
                          <div>
                            <span className="text-[11px] font-medium text-neutral-600">IPN / Webhook URL</span>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <code className="flex-1 px-2.5 py-1.5 rounded bg-[#FAF7F0] border border-neutral-200 font-mono text-[11px] truncate">
                                {gw.webhookUrl}
                              </code>
                              <button
                                type="button"
                                onClick={() => handleCopyText(`${gw.id}-ipn`, gw.webhookUrl)}
                                aria-label={`Copy ${gw.name} IPN URL`}
                                className="p-1.5 rounded border border-neutral-300 hover:bg-neutral-50"
                              >
                                {copiedKey === `${gw.id}-ipn` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5 text-neutral-600" />
                                )}
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Required Server Env Keys */}
                        <div className="pt-1">
                          <span className="text-[11px] font-medium text-neutral-600">
                            Required Server Environment Variables:
                          </span>
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {gw.requiredKeys.map((key) => {
                              const missing = gw.missingKeys.includes(key);
                              return (
                                <span
                                  key={key}
                                  className={`font-mono text-[10px] px-2 py-0.5 rounded border ${
                                    missing
                                      ? 'bg-amber-50 text-amber-900 border-amber-200'
                                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  }`}
                                >
                                  {missing ? 'Missing: ' : 'Set: '}
                                  {key}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {isCod && (
                      <div className="space-y-2.5 text-xs bg-[#FAF7F0] rounded-lg p-3.5 border border-[#123B25]/10 text-neutral-700">
                        <p className="font-semibold text-[#123B25]">Nationwide Courier Cash Settlement Policy</p>
                        <ul className="space-y-1.5 text-[11px] leading-relaxed text-neutral-600">
                          <li>
                            • Orders placed via COD are strictly recorded as{' '}
                            <strong className="text-amber-800">UNPAID / COD PENDING</strong> until cash is collected.
                          </li>
                          <li>
                            • Never marked as paid upon checkout submission; settled only after courier delivery
                            confirmation or auditable finance reconciliation.
                          </li>
                          <li>
                            • Compatible with Pathao, Steadfast, REDX, and Paperfly across all 64 districts of
                            Bangladesh.
                          </li>
                        </ul>
                      </div>
                    )}

                    {testRes && (
                      <div
                        className={`p-3 rounded-lg text-xs border flex items-start gap-2 ${
                          testRes.connected
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        {testRes.connected ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        )}
                        <span>{testRes.message}</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-neutral-100 flex items-center justify-between gap-3">
                    {gw.docsUrl ? (
                      <a
                        href={gw.docsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-[#8C6D1F] hover:text-[#123B25] underline underline-offset-2"
                      >
                        Official Merchant Docs
                      </a>
                    ) : (
                      <span className="text-xs text-neutral-500">Courier cash settlement</span>
                    )}
                    <button
                      type="button"
                      disabled={testingGatewayId === gw.id}
                      onClick={() => handleTestGateway(gw.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#123B25]/25 bg-[#FAF7F0] text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#F0EBDD] disabled:opacity-50"
                    >
                      <Wifi className="w-3.5 h-3.5 text-[#8C6D1F]" />
                      <span>
                        {testingGatewayId === gw.id ? 'Testing...' : 'Test Gateway Connection'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* INSPECT TRANSACTION AUDIT MODAL */}
      {inspectTx && (
        <div
          onClick={() => setInspectTx(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect Payment ${inspectTx.paymentId}`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-5 max-h-[88vh] overflow-y-auto shadow-2xl border border-neutral-200"
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-neutral-200">
              <div>
                <h3 className="font-serif text-2xl font-semibold text-[#123B25]">
                  Payment Verification Audit — {inspectTx.orderNumber}
                </h3>
                <p className="font-mono text-xs text-neutral-500 mt-0.5">
                  {inspectTx.paymentId} · {inspectTx.merchantInvoice}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectTx(null)}
                aria-label="Close payment inspection modal"
                className="p-1.5 text-neutral-400 hover:text-neutral-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {inspectTx.flaggedForInvestigation && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Flagged for Fraud / Discrepancy Investigation</p>
                  <p className="mt-0.5">{inspectTx.investigationReason}</p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-[#FAF7F0] rounded-xl p-4 border border-[#123B25]/10">
              <div className="space-y-1.5">
                <p>
                  <span className="text-neutral-500">Customer:</span>{' '}
                  <strong className="text-neutral-900">{inspectTx.customerName}</strong>
                </p>
                <p>
                  <span className="text-neutral-500">Gateway:</span>{' '}
                  <strong className="text-neutral-900">{PAYMENT_GATEWAY_LABELS[inspectTx.gatewayName]}</strong>
                </p>
                <p>
                  <span className="text-neutral-500">Method:</span>{' '}
                  <strong>{PAYMENT_METHOD_LABELS[inspectTx.method]}</strong>
                </p>
                <p>
                  <span className="text-neutral-500">Gateway Reference:</span>{' '}
                  <span className="font-mono">{inspectTx.gatewayReference || '—'}</span>
                </p>
                <p>
                  <span className="text-neutral-500">Verified TrxID:</span>{' '}
                  <span className="font-mono font-semibold text-emerald-800">{inspectTx.transactionId || '—'}</span>
                </p>
              </div>
              <div className="space-y-1.5">
                <p>
                  <span className="text-neutral-500">Requested Amount:</span>{' '}
                  <strong className="font-mono">{formatBDT(inspectTx.requestedAmount)} BDT</strong>
                </p>
                <p>
                  <span className="text-neutral-500">Verified Amount:</span>{' '}
                  <strong className="font-mono">
                    {inspectTx.verifiedAmount !== undefined ? `${formatBDT(inspectTx.verifiedAmount)} BDT` : 'Not verified'}
                  </strong>
                </p>
                <p>
                  <span className="text-neutral-500">Payment Status:</span>{' '}
                  <strong>{formatPaymentStatusLabel(inspectTx.paymentStatus, inspectTx.method)}</strong>
                </p>
                <p>
                  <span className="text-neutral-500">Order Status:</span>{' '}
                  <strong>{formatOrderStatusLabel(inspectTx.orderStatus)}</strong>
                </p>
                <p className="font-mono text-[11px] text-neutral-500">
                  Initiated: {inspectTx.initiatedAt.slice(0, 19).replace('T', ' ')}
                </p>
                {inspectTx.verifiedAt && (
                  <p className="font-mono text-[11px] text-emerald-800">
                    Verified: {inspectTx.verifiedAt.slice(0, 19).replace('T', ' ')}
                  </p>
                )}
              </div>
            </div>

            {/* Verification Timeline */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-[#123B25]">Verification &amp; Callback Audit Log</h4>
              <ul className="space-y-2 text-xs">
                {inspectTx.verificationLogs.map((log, idx) => (
                  <li key={idx} className="p-3 rounded-lg border border-neutral-200 bg-neutral-50/70">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-neutral-900 uppercase tracking-wide text-[11px]">
                        {log.source.replace(/_/g, ' ')} · {log.outcome}
                      </span>
                      <span className="font-mono text-[10px] text-neutral-500">
                        {log.timestamp.slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>
                    <p className="text-neutral-700 mt-1">{log.message}</p>
                  </li>
                ))}
              </ul>
            </div>

            {inspectTx.gatewayResponse && Object.keys(inspectTx.gatewayResponse).length > 0 && (
              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold text-[#123B25]">Sanitized Gateway Response</h4>
                <pre className="p-3 rounded-lg bg-[#0E2418] text-[#FAF7F0] font-mono text-[11px] overflow-x-auto">
                  {JSON.stringify(inspectTx.gatewayResponse, null, 2)}
                </pre>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setInspectTx(null)}
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-lg hover:bg-[#0B2618]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AUDITABLE MANUAL RECONCILIATION MODAL */}
      {reconcileTx && (
        <div
          onClick={() => setReconcileTx(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Manual Payment Reconciliation ${reconcileTx.orderNumber}`}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmitReconcile}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-neutral-200"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-serif text-2xl font-semibold text-[#123B25]">Manual Reconciliation</h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Order <span className="font-mono font-semibold">{reconcileTx.orderNumber}</span> ·{' '}
                  {formatBDT(reconcileTx.requestedAmount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReconcileTx(null)}
                aria-label="Close reconciliation modal"
                className="p-1 text-neutral-400 hover:text-neutral-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Use manual reconciliation only after verifying funds in your official bKash/Nagad/SSLCommerz merchant
                portal or courier COD settlement statement. Every change is permanently audit-logged.
              </span>
            </div>

            {recError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {recError}
              </p>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label htmlFor="rec-status" className="block font-medium text-neutral-700 mb-1">
                  Verified Target Status *
                </label>
                <select
                  id="rec-status"
                  value={recStatus}
                  onChange={(e) => setRecStatus(e.target.value as 'paid' | 'failed' | 'cancelled' | 'refunded')}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white"
                >
                  <option value="paid">PAID (Verified Settlement Received)</option>
                  <option value="refunded">REFUNDED</option>
                  <option value="failed">FAILED</option>
                  <option value="cancelled">CANCELLED</option>
                </select>
              </div>
              <div>
                <label htmlFor="rec-ref" className="block font-medium text-neutral-700 mb-1">
                  Official Gateway TrxID / Settlement Reference *
                </label>
                <input
                  id="rec-ref"
                  type="text"
                  required
                  value={recRef}
                  onChange={(e) => setRecRef(e.target.value)}
                  placeholder="e.g., BKASH-TRX89231 or COD-SETTLE-441"
                  className="w-full px-3 py-2 font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="rec-reason" className="block font-medium text-neutral-700 mb-1">
                  Audit Justification (min 8 chars) *
                </label>
                <textarea
                  id="rec-reason"
                  required
                  rows={3}
                  value={recReason}
                  onChange={(e) => setRecReason(e.target.value)}
                  placeholder="e.g., Confirmed settlement credit in bKash merchant portal statement #1042"
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReconcileTx(null)}
                className="px-4 py-2 border border-neutral-300 text-xs rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={recSubmitting}
                className="px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-50"
              >
                {recSubmitting ? 'Saving...' : 'Confirm Audited Update'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
