import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Image as ImageIcon,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { ProtectedProofImage } from '../../components/ProtectedProofImage';
import type { PaymentSubmission } from '../../types/orliva';
import { formatBDT } from '../../utils/commerce';
import {
  formatManualPaymentStatusBadge,
  resolveSubmissionPaymentMeta,
  VERIFY_CONFIRMATION_PROMPT,
} from '../../utils/manualPaymentEngine';

export const AdminPaymentVerification: React.FC = () => {
  const {
    orders,
    paymentSubmissions,
    paymentVerifications,
    refreshManualPayments,
    verifyManualPaymentSubmission,
    rejectManualPaymentSubmission,
    activeAdminRole,
  } = useStore();

  const canVerify = activeAdminRole === 'super_admin' || activeAdminRole === 'accountant';

  const getSubmissionMeta = (sub: PaymentSubmission) => {
    const matchedOrder = orders.find(
      (o) => o.id === sub.orderId || o.paymentSubmissionId === sub.paymentSubmissionId
    );
    return resolveSubmissionPaymentMeta(
      sub,
      matchedOrder
        ? {
            paymentMethod: matchedOrder.paymentMethod,
            deliveryMethod: matchedOrder.deliveryMethod,
            deliveryCharge: matchedOrder.deliveryCharge,
            totalAmount: matchedOrder.totalAmount,
            paymentPurpose: matchedOrder.paymentPurpose,
            advancePaymentRequired: matchedOrder.advancePaymentRequired,
            requiredAdvanceAmount: matchedOrder.requiredAdvanceAmount,
          }
        : undefined
    );
  };

  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'all' | 'bkash' | 'nagad'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending_verification' | 'paid' | 'rejected'>('all');

  const [verifyTarget, setVerifyTarget] = useState<PaymentSubmission | null>(null);
  const [verifyConfirmedCheckbox, setVerifyConfirmedCheckbox] = useState(false);
  const [verifyNote, setVerifyNote] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState('');

  const [rejectTarget, setRejectTarget] = useState<PaymentSubmission | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [rejectError, setRejectError] = useState('');

  const [detailTarget, setDetailTarget] = useState<PaymentSubmission | null>(null);

  useEffect(() => {
    refreshManualPayments();
  }, [refreshManualPayments]);

  const metrics = useMemo(() => {
    let pendingCount = 0;
    let pendingAmount = 0;
    let verifiedCount = 0;
    let verifiedAmount = 0;
    let rejectedCount = 0;
    for (const s of paymentSubmissions) {
      if (s.paymentStatus === 'pending_verification') {
        pendingCount += 1;
        pendingAmount += s.submittedAmount;
      } else if (s.paymentStatus === 'paid') {
        verifiedCount += 1;
        verifiedAmount += s.submittedAmount;
      } else if (s.paymentStatus === 'rejected') {
        rejectedCount += 1;
      }
    }
    return { pendingCount, pendingAmount, verifiedCount, verifiedAmount, rejectedCount };
  }, [paymentSubmissions]);

  const filteredSubmissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return paymentSubmissions.filter((s) => {
      if (methodFilter !== 'all' && s.paymentMethod !== methodFilter) return false;
      if (statusFilter !== 'all' && s.paymentStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        s.orderNumber.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        s.senderNumber.toLowerCase().includes(q) ||
        s.receivingNumber.toLowerCase().includes(q) ||
        s.transactionId.toLowerCase().includes(q)
      );
    });
  }, [paymentSubmissions, methodFilter, statusFilter, search]);

  const openVerifyModal = (sub: PaymentSubmission) => {
    setVerifyTarget(sub);
    setVerifyConfirmedCheckbox(false);
    setVerifyNote('');
    setVerifyError('');
  };

  const handleConfirmVerify = async () => {
    if (!verifyTarget) return;
    if (!verifyConfirmedCheckbox) {
      setVerifyError('You must explicitly confirm that actual payment was received in your bKash/Nagad account.');
      return;
    }
    setVerifyError('');
    setVerifying(true);
    const res = await verifyManualPaymentSubmission({
      paymentSubmissionId: verifyTarget.paymentSubmissionId,
      adminConfirmedActualReceipt: true,
      note: verifyNote.trim() || undefined,
    });
    setVerifying(false);
    if (!res.ok) {
      setVerifyError(res.error || 'Could not verify payment.');
      return;
    }
    setVerifyTarget(null);
  };

  const openRejectModal = (sub: PaymentSubmission) => {
    setRejectTarget(sub);
    setRejectReason('');
    setRejectError('');
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget) return;
    if (rejectReason.trim().length < 4) {
      setRejectError('Please enter a clear rejection reason (at least 4 characters).');
      return;
    }
    setRejectError('');
    setRejecting(true);
    const res = await rejectManualPaymentSubmission({
      paymentSubmissionId: rejectTarget.paymentSubmissionId,
      rejectionReason: rejectReason.trim(),
    });
    setRejecting(false);
    if (!res.ok) {
      setRejectError(res.error || 'Could not reject payment submission.');
      return;
    }
    setRejectTarget(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8C6D1F]">
            Manual Mobile Payment Audit
          </p>
          <h1 className="font-serif text-3xl font-semibold text-[#123B25] mt-0.5">
            Payment Verification Panel
          </h1>
          <p className="text-xs text-[#252525]/70 mt-1">
            Manually cross-check customer-submitted bKash &amp; Nagad TrxIDs against your official account statement
            before confirming payment.
          </p>
        </div>
        <button
          type="button"
          onClick={() => refreshManualPayments()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-[#123B25]/20 bg-white text-[#123B25] rounded-lg hover:bg-[#F0EBDD] transition-colors self-start"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Queue</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-amber-300/70 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">Pending Verification</p>
          <p className="text-2xl font-bold text-[#123B25] mt-1 tabular-nums">{metrics.pendingCount}</p>
          <p className="text-xs text-[#252525]/65 mt-0.5 tabular-nums">
            {formatBDT(metrics.pendingAmount)} awaiting check
          </p>
        </div>
        <div className="bg-white rounded-xl border border-emerald-200 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">Verified Paid</p>
          <p className="text-2xl font-bold text-emerald-800 mt-1 tabular-nums">{metrics.verifiedCount}</p>
          <p className="text-xs text-[#252525]/65 mt-0.5 tabular-nums">
            {formatBDT(metrics.verifiedAmount)} confirmed
          </p>
        </div>
        <div className="bg-white rounded-xl border border-red-200 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-red-700">Rejected Submissions</p>
          <p className="text-2xl font-bold text-red-700 mt-1 tabular-nums">{metrics.rejectedCount}</p>
          <p className="text-xs text-[#252525]/65 mt-0.5">Unpaid &amp; stock released</p>
        </div>
        <div className="bg-white rounded-xl border border-[#123B25]/12 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8C6D1F]">Verification Audit Logs</p>
          <p className="text-2xl font-bold text-[#123B25] mt-1 tabular-nums">{paymentVerifications.length}</p>
          <p className="text-xs text-[#252525]/65 mt-0.5">Immutable admin decisions</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-[#123B25]/10 p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#252525]/45 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Order ID, Customer, Sender, or TrxID..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#FAF7F0] border border-[#123B25]/15 rounded-lg focus:outline-none focus:border-[#123B25]"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Filter by payment method"
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value as 'all' | 'bkash' | 'nagad')}
            className="px-3 py-2 text-xs bg-[#FAF7F0] border border-[#123B25]/15 rounded-lg"
          >
            <option value="all">All Methods</option>
            <option value="bkash">bKash</option>
            <option value="nagad">Nagad</option>
          </select>
          <select
            aria-label="Filter by verification status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'pending_verification' | 'paid' | 'rejected')
            }
            className="px-3 py-2 text-xs bg-[#FAF7F0] border border-[#123B25]/15 rounded-lg"
          >
            <option value="all">All Statuses</option>
            <option value="pending_verification">Pending Verification</option>
            <option value="paid">Verified Paid</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
      </div>

      {/* Submissions Table */}
      <div className="bg-white rounded-2xl border border-[#123B25]/10 overflow-hidden shadow-[0_6px_24px_rgba(18,59,37,0.03)]">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#FAF7F0] border-b border-[#123B25]/12 text-[#123B25]/80 font-semibold">
                <th className="py-3 px-3 whitespace-nowrap">Order ID</th>
                <th className="py-3 px-3 whitespace-nowrap">Customer Name</th>
                <th className="py-3 px-3 whitespace-nowrap">Sender Number</th>
                <th className="py-3 px-3 whitespace-nowrap">Receiving Number</th>
                <th className="py-3 px-3 whitespace-nowrap">Payment / Purpose</th>
                <th className="py-3 px-3 whitespace-nowrap">TrxID</th>
                <th className="py-3 px-3 whitespace-nowrap text-right">Submitted / Required</th>
                <th className="py-3 px-3 whitespace-nowrap text-right">Order / Remaining COD</th>
                <th className="py-3 px-3 whitespace-nowrap">Screenshot</th>
                <th className="py-3 px-3 whitespace-nowrap">Submission Date</th>
                <th className="py-3 px-3 whitespace-nowrap">Verification Status</th>
                <th className="py-3 px-3 whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#123B25]/8">
              {filteredSubmissions.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-12 px-4 text-center text-[#252525]/60">
                    No manual mobile payment submissions match your current filters.
                  </td>
                </tr>
              ) : (
                filteredSubmissions.map((sub) => {
                  const meta = getSubmissionMeta(sub);
                  return (
                    <tr key={sub.paymentSubmissionId} className="hover:bg-[#FAF7F0]/70 transition-colors">
                      <td className="py-3 px-3 font-mono font-semibold text-[#123B25] whitespace-nowrap">
                        {sub.orderNumber}
                      </td>
                      <td className="py-3 px-3 font-medium text-[#123B25] whitespace-nowrap">{sub.customerName}</td>
                      <td className="py-3 px-3 font-mono text-[#252525]/85 whitespace-nowrap">{sub.senderNumber}</td>
                      <td className="py-3 px-3 font-mono text-[#252525]/85 whitespace-nowrap">{sub.receivingNumber}</td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex flex-col gap-1 items-start">
                          <span className="inline-block px-2 py-0.5 rounded bg-[#F0EBDD] text-[#123B25] font-semibold">
                            {sub.paymentMethod === 'bkash' ? 'bKash' : 'Nagad'}
                          </span>
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              meta.isAdvanceDeliveryCharge
                                ? 'bg-sky-50 text-sky-900 border border-sky-200'
                                : 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                            }`}
                          >
                            {meta.isAdvanceDeliveryCharge ? 'Advance Delivery' : 'Full Order'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono font-bold text-[#123B25] whitespace-nowrap">
                        {sub.transactionId}
                      </td>
                      <td className="py-3 px-3 font-mono text-right tabular-nums whitespace-nowrap">
                        <div className={`font-semibold ${meta.amountMatches ? 'text-[#123B25]' : 'text-red-700'}`}>
                          {formatBDT(sub.submittedAmount)}
                        </div>
                        <div className="text-[10px] text-[#252525]/60">
                          Req: {formatBDT(meta.requiredAmount)}
                          {!meta.amountMatches && <span className="text-red-700 font-bold"> · Mismatch</span>}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-right tabular-nums whitespace-nowrap">
                        <div className="text-[#252525]/85">{formatBDT(meta.orderAmount)}</div>
                        {meta.isAdvanceDeliveryCharge ? (
                          <div className="text-[10px] text-sky-900 font-semibold">
                            COD: {formatBDT(meta.remainingCODAmount)}
                          </div>
                        ) : (
                          <div className="text-[10px] text-[#252525]/50">COD: ৳0</div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {sub.screenshotUrl ? (
                          <button
                            type="button"
                            onClick={() => setDetailTarget(sub)}
                            className="inline-flex items-center gap-1 text-[#123B25] hover:text-[#8C6D1F] font-medium underline underline-offset-2"
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                        ) : (
                          <span className="text-[#252525]/45">None</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[#252525]/70 whitespace-nowrap tabular-nums">
                        {new Date(sub.submittedAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                            sub.paymentStatus === 'paid'
                              ? meta.isAdvanceDeliveryCharge
                                ? 'bg-sky-50 text-sky-900 border border-sky-200'
                                : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : sub.paymentStatus === 'rejected'
                                ? 'bg-red-50 text-red-800 border border-red-200'
                                : 'bg-amber-50 text-amber-900 border border-amber-300'
                          }`}
                        >
                          {sub.paymentStatus === 'paid' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : sub.paymentStatus === 'rejected' ? (
                            <XCircle className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          <span>{formatManualPaymentStatusBadge(sub.paymentStatus, meta.paymentPurpose)}</span>
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {sub.paymentStatus === 'pending_verification' && canVerify && (
                            <>
                              <button
                                type="button"
                                onClick={() => openVerifyModal(sub)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#123B25] text-[#FAF7F0] hover:bg-[#0B2618] font-semibold transition-colors"
                              >
                                Verify Payment
                              </button>
                              <button
                                type="button"
                                onClick={() => openRejectModal(sub)}
                                className="px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 font-semibold transition-colors"
                              >
                                Reject Payment
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setDetailTarget(sub)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#123B25]/20 text-[#123B25] hover:bg-[#F0EBDD] font-medium transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Details</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* VERIFY PAYMENT CONFIRMATION MODAL */}
      {verifyTarget && (() => {
        const verifyMeta = getSubmissionMeta(verifyTarget);
        const methodLabel = verifyTarget.paymentMethod === 'bkash' ? 'bKash' : 'Nagad';
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="verify-dialog-title"
            className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          >
            <div className="bg-white rounded-2xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-6 space-y-5 border border-[#C5A34A]/50 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#8C6D1F]">
                    {verifyMeta.isAdvanceDeliveryCharge
                      ? 'Advance Delivery Charge Verification (COD)'
                      : 'Full Order Payment Confirmation'}
                  </p>
                  <h2 id="verify-dialog-title" className="font-serif text-2xl font-semibold text-[#123B25] mt-0.5">
                    {verifyMeta.isAdvanceDeliveryCharge ? 'Verify Advance Delivery Payment' : 'Verify Manual Payment'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setVerifyTarget(null)}
                  aria-label="Close modal"
                  className="p-1 text-[#252525]/55 hover:text-[#123B25]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-2 leading-relaxed">
                <p className="font-bold text-sm text-amber-950">{VERIFY_CONFIRMATION_PROMPT}</p>
                <p>
                  A screenshot, sender number, or TrxID submitted by a customer is <strong>NOT</strong> sufficient proof
                  by itself. Check your official {methodLabel} transaction history before confirming.
                </p>
              </div>

              {!verifyMeta.amountMatches && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2.5"
                >
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                  <span>
                    <strong>Amount Mismatch:</strong> Submitted amount ({formatBDT(verifyTarget.submittedAmount)}) does
                    not match the {verifyMeta.isAdvanceDeliveryCharge ? 'required advance delivery charge' : 'required order amount'}{' '}
                    ({formatBDT(verifyMeta.requiredAmount)}). Reject this submission instead of approving.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 text-xs bg-[#FAF7F0] rounded-xl p-4 border border-[#123B25]/10">
                <div>
                  <span className="text-[#252525]/60">Order ID</span>
                  <p className="font-mono font-bold text-[#123B25] mt-0.5">{verifyTarget.orderNumber}</p>
                </div>
                <div>
                  <span className="text-[#252525]/60">Payment Purpose</span>
                  <p className="font-semibold text-[#123B25] mt-0.5">
                    {verifyMeta.isAdvanceDeliveryCharge ? 'Advance Delivery Charge' : 'Full Order Payment'}
                  </p>
                </div>
                <div>
                  <span className="text-[#252525]/60">Full Order Amount</span>
                  <p className="font-mono font-bold text-[#123B25] mt-0.5 tabular-nums">
                    {formatBDT(verifyMeta.orderAmount)}
                  </p>
                </div>
                <div>
                  <span className="text-[#252525]/60">
                    {verifyMeta.isAdvanceDeliveryCharge ? 'Required Advance Charge' : 'Required Order Amount'}
                  </span>
                  <p className="font-mono font-bold text-[#123B25] mt-0.5 tabular-nums">
                    {formatBDT(verifyMeta.requiredAmount)}
                  </p>
                </div>
                <div>
                  <span className="text-[#252525]/60">Submitted Amount</span>
                  <p
                    className={`font-mono font-bold mt-0.5 tabular-nums ${
                      verifyMeta.amountMatches ? 'text-emerald-800' : 'text-red-700'
                    }`}
                  >
                    {formatBDT(verifyTarget.submittedAmount)}
                    {verifyMeta.amountMatches ? ' ✓' : ' (Mismatch)'}
                  </p>
                </div>
                <div>
                  <span className="text-[#252525]/60">Remaining COD Amount</span>
                  <p className="font-mono font-bold text-sky-900 mt-0.5 tabular-nums">
                    {formatBDT(verifyMeta.remainingCODAmount)}
                  </p>
                </div>
                <div>
                  <span className="text-[#252525]/60">Transaction ID (TrxID)</span>
                  <p className="font-mono font-bold text-[#123B25] mt-0.5">{verifyTarget.transactionId}</p>
                </div>
                <div>
                  <span className="text-[#252525]/60">Payment Method</span>
                  <p className="font-semibold text-[#123B25] mt-0.5">{methodLabel}</p>
                </div>
                <div>
                  <span className="text-[#252525]/60">Sender Number</span>
                  <p className="font-mono font-semibold text-[#123B25] mt-0.5">{verifyTarget.senderNumber}</p>
                </div>
                <div>
                  <span className="text-[#252525]/60">Receiving Number</span>
                  <p className="font-mono font-semibold text-[#123B25] mt-0.5">{verifyTarget.receivingNumber}</p>
                </div>
              </div>

              {verifyMeta.isAdvanceDeliveryCharge && verifyMeta.amountMatches && (
                <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950 leading-relaxed">
                  <strong>Status Outcome:</strong> Approving sets <strong>Advance Delivery Payment = PAID</strong> (
                  {formatBDT(verifyTarget.submittedAmount)}), <strong>Remaining COD = {formatBDT(verifyMeta.remainingCODAmount)}</strong>,
                  and <strong>Order Payment Status = PARTIALLY_PAID</strong>. The order will NOT be marked fully PAID
                  until the courier collects the remaining COD balance.
                </div>
              )}

              <label className="flex items-start gap-2.5 text-xs text-[#123B25] cursor-pointer">
                <input
                  type="checkbox"
                  checked={verifyConfirmedCheckbox}
                  onChange={(e) => setVerifyConfirmedCheckbox(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-[#123B25] shrink-0"
                />
                <span className="font-medium leading-relaxed">
                  Yes, I have verified in my official {methodLabel} account statement that{' '}
                  <strong>{formatBDT(verifyTarget.submittedAmount)}</strong> with TrxID{' '}
                  <strong className="font-mono">{verifyTarget.transactionId}</strong> was genuinely received.
                </span>
              </label>

              <div>
                <label htmlFor="verify-note" className="block text-xs font-medium text-[#252525]/80 mb-1">
                  Verification Note (Optional)
                </label>
                <input
                  id="verify-note"
                  type="text"
                  value={verifyNote}
                  onChange={(e) => setVerifyNote(e.target.value)}
                  placeholder="e.g., Matched advance delivery receipt in bKash statement"
                  className="w-full px-3 py-2 text-xs bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg"
                />
              </div>

              {verifyError && <p className="text-xs text-red-700 font-medium">{verifyError}</p>}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setVerifyTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-[#252525]/75 hover:text-[#123B25]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={verifying || !verifyConfirmedCheckbox || !verifyMeta.amountMatches}
                  onClick={handleConfirmVerify}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#123B25] text-[#FAF7F0] text-xs font-semibold hover:bg-[#0B2618] disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4 text-[#DFC784]" />
                  <span>
                    {verifying
                      ? 'Verifying...'
                      : verifyMeta.isAdvanceDeliveryCharge
                        ? 'Verify Advance & Mark PARTIALLY PAID'
                        : 'Confirm & Mark PAID'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* REJECT PAYMENT MODAL */}
      {rejectTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-dialog-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-red-200 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-red-700">Reject Submission</p>
                <h2 id="reject-dialog-title" className="font-serif text-2xl font-semibold text-[#123B25] mt-0.5">
                  Reject Payment — {rejectTarget.orderNumber}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                aria-label="Close modal"
                className="p-1 text-[#252525]/55 hover:text-[#123B25]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-[#252525]/75 leading-relaxed">
              Rejecting this payment keeps the order <strong>UNPAID</strong>, updates the status to{' '}
              <strong>Payment Rejected</strong>, and automatically releases reserved inventory stock back to available
              stock.
            </p>

            <div>
              <label htmlFor="reject-reason" className="block text-xs font-semibold text-[#252525]/80 mb-1.5">
                Rejection Reason (Shown to Customer &amp; Logged) *
              </label>
              <textarea
                id="reject-reason"
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g., TrxID not found in bKash account statement / No funds received"
                className="w-full px-3 py-2 text-xs bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg focus:outline-none focus:border-red-600"
              />
            </div>

            {rejectError && <p className="text-xs text-red-700 font-medium">{rejectError}</p>}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 text-xs font-medium text-[#252525]/75 hover:text-[#123B25]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={rejecting}
                onClick={handleConfirmReject}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 disabled:opacity-50"
              >
                <XCircle className="w-4 h-4" />
                <span>{rejecting ? 'Rejecting...' : 'Confirm Reject Payment'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VIEW DETAILS MODAL */}
      {detailTarget && (() => {
        const detailMeta = getSubmissionMeta(detailTarget);
        return (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="detail-dialog-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 border border-[#123B25]/15 shadow-2xl">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#123B25]/10">
              <div>
                <p className="text-[11px] font-mono text-[#8C6D1F]">{detailTarget.paymentSubmissionId}</p>
                <h2 id="detail-dialog-title" className="font-serif text-2xl font-semibold text-[#123B25]">
                  Payment Proof Details — {detailTarget.orderNumber}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                aria-label="Close modal"
                className="p-1 text-[#252525]/55 hover:text-[#123B25]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#FAF7F0]">
                <span className="text-[#252525]/60">Customer</span>
                <p className="font-semibold text-[#123B25] mt-0.5">{detailTarget.customerName}</p>
              </div>
              <div className="p-3 rounded-lg bg-[#FAF7F0]">
                <span className="text-[#252525]/60">Payment Method &amp; Purpose</span>
                <p className="font-semibold text-[#123B25] mt-0.5">
                  {detailTarget.paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} ·{' '}
                  {detailMeta.isAdvanceDeliveryCharge ? 'Advance Delivery Charge' : 'Full Order Payment'}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#FAF7F0]">
                <span className="text-[#252525]/60">Full Order Amount</span>
                <p className="font-mono font-bold text-[#123B25] mt-0.5">{formatBDT(detailMeta.orderAmount)}</p>
              </div>
              <div className="p-3 rounded-lg bg-[#FAF7F0]">
                <span className="text-[#252525]/60">
                  {detailMeta.isAdvanceDeliveryCharge ? 'Required Advance Charge' : 'Required Order Amount'}
                </span>
                <p className="font-mono font-bold text-[#123B25] mt-0.5">{formatBDT(detailMeta.requiredAmount)}</p>
              </div>
              <div className="p-3 rounded-lg bg-[#FAF7F0]">
                <span className="text-[#252525]/60">Submitted Amount</span>
                <p
                  className={`font-mono font-bold mt-0.5 ${
                    detailMeta.amountMatches ? 'text-emerald-800' : 'text-red-700'
                  }`}
                >
                  {formatBDT(detailTarget.submittedAmount)}
                  {detailMeta.amountMatches ? ' (Matched)' : ' (Mismatch)'}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#FAF7F0]">
                <span className="text-[#252525]/60">Remaining COD Amount</span>
                <p className="font-mono font-bold text-sky-900 mt-0.5">
                  {formatBDT(detailMeta.remainingCODAmount)}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#FAF7F0]">
                <span className="text-[#252525]/60">Sender Mobile</span>
                <p className="font-mono font-semibold text-[#123B25] mt-0.5">{detailTarget.senderNumber}</p>
              </div>
              <div className="p-3 rounded-lg bg-[#FAF7F0]">
                <span className="text-[#252525]/60">Receiving Account</span>
                <p className="font-mono font-semibold text-[#123B25] mt-0.5">{detailTarget.receivingNumber}</p>
              </div>
              <div className="p-3 rounded-lg bg-[#FAF7F0]">
                <span className="text-[#252525]/60">Transaction ID (TrxID)</span>
                <p className="font-mono font-bold text-[#123B25] mt-0.5">{detailTarget.transactionId}</p>
              </div>
              <div className="p-3 rounded-lg bg-[#FAF7F0]">
                <span className="text-[#252525]/60">Status</span>
                <p className="font-semibold text-[#123B25] mt-0.5">
                  {formatManualPaymentStatusBadge(detailTarget.paymentStatus, detailMeta.paymentPurpose)}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[#FAF7F0] col-span-2">
                <span className="text-[#252525]/60">Submitted At</span>
                <p className="text-[#123B25] mt-0.5">{new Date(detailTarget.submittedAt).toLocaleString()}</p>
              </div>
            </div>

            {detailTarget.verifiedAt && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                <p className="font-semibold">
                  Verified by {detailTarget.verifiedByEmail || detailTarget.verifiedBy}
                </p>
                <p className="mt-0.5">Timestamp: {new Date(detailTarget.verifiedAt).toLocaleString()}</p>
              </div>
            )}

            {detailTarget.rejectionReason && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900">
                <p className="font-semibold">Rejected by {detailTarget.rejectedBy}</p>
                <p className="mt-0.5">Reason: {detailTarget.rejectionReason}</p>
              </div>
            )}

            {detailTarget.screenshotUrl && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#123B25]">Uploaded Payment Screenshot (Private Storage)</p>
                <div className="rounded-xl overflow-hidden border border-[#123B25]/15 bg-[#FAF7F0] p-2">
                  <ProtectedProofImage
                    src={detailTarget.screenshotUrl}
                    alt={`Payment proof for ${detailTarget.orderNumber}`}
                    className="max-h-80 w-full object-contain rounded-lg"
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              {detailTarget.paymentStatus === 'pending_verification' && canVerify && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const sub = detailTarget;
                      setDetailTarget(null);
                      openRejectModal(sub);
                    }}
                    className="px-4 py-2 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs font-semibold hover:bg-red-100"
                  >
                    Reject Payment
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const sub = detailTarget;
                      setDetailTarget(null);
                      openVerifyModal(sub);
                    }}
                    className="px-4 py-2 rounded-lg bg-[#123B25] text-[#FAF7F0] text-xs font-semibold hover:bg-[#0B2618]"
                  >
                    Verify Payment
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="px-4 py-2 rounded-lg border border-[#123B25]/20 text-xs font-medium text-[#123B25]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
};
