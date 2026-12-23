import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { PaymentTransaction } from '../types/orliva';
import { formatBDT } from '../utils/commerce';
import {
  formatOrderStatusLabel,
  formatPaymentStatusLabel,
  PAYMENT_GATEWAY_LABELS,
  PAYMENT_METHOD_LABELS,
} from '../utils/paymentEngine';
import { downloadOrderInvoicePdf, printOrderInvoice } from '../utils/printDocument';
import { OrlivaLogo } from '../components/OrlivaLogo';

export const PaymentResultPage: React.FC = () => {
  const {
    navigate,
    orders,
    language,
    syncPaymentStatusFromServer,
    verifyPaymentWithServer,
    cancelPendingPayment,
    pushToast,
  } = useStore();

  const searchParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const paymentId = (searchParams.get('paymentId') || '').trim();

  // Detect manually injected client query parameters (never trusted as proof of payment!)
  const tamperedClientParams = useMemo(() => {
    const suspicious = ['status', 'paid', 'trxID', 'transactionId', 'amount', 'success', 'verified'];
    return suspicious.filter((key) => searchParams.has(key));
  }, [searchParams]);

  const [loading, setLoading] = useState(true);
  const [rechecking, setRechecking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [transaction, setTransaction] = useState<PaymentTransaction | null>(null);
  const [serverError, setServerError] = useState<string>('');
  const [serverNote, setServerNote] = useState<string>('');

  useEffect(() => {
    let active = true;
    async function loadServerStatus() {
      if (!paymentId) {
        setLoading(false);
        setServerError('No payment reference ID was supplied. Payment cannot be verified.');
        return;
      }
      setLoading(true);
      const res = await syncPaymentStatusFromServer(paymentId);
      if (!active) return;
      if (res.ok && res.transaction) {
        setTransaction(res.transaction);
        setServerError('');
      } else {
        setTransaction(null);
        setServerError(res.error || 'Payment record could not be found or verified on the server.');
      }
      setLoading(false);
    }
    loadServerStatus();
    return () => {
      active = false;
    };
  }, [paymentId, syncPaymentStatusFromServer]);

  const linkedOrder = useMemo(() => {
    if (!transaction) return null;
    return (
      orders.find(
        (o) =>
          o.id === transaction.orderId ||
          o.paymentId === transaction.paymentId ||
          o.orderNumber === transaction.orderNumber
      ) || null
    );
  }, [orders, transaction]);

  const handleReverify = async () => {
    if (!paymentId) return;
    setRechecking(true);
    setServerNote('');
    const res = await verifyPaymentWithServer(paymentId);
    if (res.transaction) {
      setTransaction(res.transaction);
    }
    if (res.message) {
      setServerNote(res.message);
    } else if (res.error) {
      setServerNote(res.error);
    }
    setRechecking(false);
  };

  const handleCancelUnpaid = async () => {
    if (!paymentId) return;
    setCancelling(true);
    const res = await cancelPendingPayment(
      paymentId,
      'Cancelled by customer on payment verification screen',
      transaction?.orderNumber
    );
    if (res.ok && res.transaction) {
      setTransaction(res.transaction);
      setServerNote('Payment session cancelled. No funds were captured by ORLIVA.');
    } else if (res.error) {
      setServerNote(res.error);
    }
    setCancelling(false);
  };

  const isVerifiedPaid = Boolean(
    transaction && transaction.paymentStatus === 'paid' && transaction.verifiedAt && transaction.transactionId
  );
  const isPending = Boolean(
    transaction &&
      (transaction.paymentStatus === 'pending' ||
        transaction.paymentStatus === 'initiated' ||
        transaction.paymentStatus === 'processing')
  );
  const isFailed = Boolean(
    transaction && (transaction.paymentStatus === 'failed' || transaction.paymentStatus === 'expired')
  );
  const isCancelled = Boolean(transaction && transaction.paymentStatus === 'cancelled');

  return (
    <main className="max-w-3xl mx-auto px-4 py-12 space-y-6">
      {tamperedClientParams.length > 0 && (
        <div
          role="status"
          className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5"
        >
          <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">URL Query Parameters Ignored for Security</p>
            <p className="mt-0.5 leading-relaxed">
              Client-side return parameters ({tamperedClientParams.join(', ')}) are never trusted as proof of payment.
              ORLIVA always verifies payment status directly with the server and official payment gateway.
            </p>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-[#6268BF]/40 p-7 sm:p-10 shadow-[0_18px_48px_rgba(35,39,69,0.08)]">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b border-[#232745]/12">
          <div>
            <p className="text-xs font-medium tracking-[0.12em] text-[#5A60B8] mb-1.5">
              SERVER-SIDE PAYMENT VERIFICATION
            </p>
            {loading ? (
              <h1 className="font-serif text-3xl font-semibold text-[#232745] inline-flex items-center gap-2.5">
                <RefreshCw className="w-6 h-6 animate-spin text-[#5A60B8]" />
                <span>Verifying Transaction with Gateway...</span>
              </h1>
            ) : isVerifiedPaid ? (
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-emerald-800 text-sm font-semibold">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                  <span>Verified Payment Receipt</span>
                </div>
                <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#232745]">
                  Payment Verified &amp; Order Confirmed
                </h1>
              </div>
            ) : isPending ? (
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-amber-800 text-sm font-semibold">
                  <Clock className="w-5 h-5 text-amber-700" />
                  <span>Payment Not Yet Verified</span>
                </div>
                <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#232745]">
                  Order Awaiting Payment Verification
                </h1>
              </div>
            ) : isCancelled ? (
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-neutral-700 text-sm font-semibold">
                  <XCircle className="w-5 h-5 text-neutral-600" />
                  <span>Payment Cancelled</span>
                </div>
                <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#232745]">
                  Payment Was Cancelled
                </h1>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-red-800 text-sm font-semibold">
                  <AlertTriangle className="w-5 h-5 text-red-700" />
                  <span>Payment Verification Failed</span>
                </div>
                <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#232745]">
                  Payment Could Not Be Verified
                </h1>
              </div>
            )}
          </div>
          <OrlivaLogo variant="dark" size="sm" />
        </div>

        {!loading && !transaction && (
          <div className="py-8 space-y-5">
            <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
              {serverError || 'Payment session not found. No order has been marked as paid.'}
            </div>
            <p className="text-xs text-[#4B506B]/70 leading-relaxed">
              If you were charged by your mobile wallet or bank, keep your SMS Transaction ID and contact ORLIVA
              support with your order reference. Never retry payment until you check your account history.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => navigate('/checkout')}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930]"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Return to Checkout</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/account')}
                className="px-5 py-2.5 border border-[#232745]/25 text-[#232745] text-sm font-medium rounded-lg hover:bg-[#F3EFFB]"
              >
                Check My Account Orders
              </button>
            </div>
          </div>
        )}

        {!loading && transaction && (
          <div className="space-y-6 pt-6">
            {transaction.flaggedForInvestigation && (
              <div
                role="alert"
                className="p-4 rounded-xl bg-red-50 border border-red-300 text-xs text-red-900 flex items-start gap-2.5"
              >
                <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Security Hold — Flagged for Investigation</p>
                  <p className="mt-0.5 leading-relaxed">
                    {transaction.investigationReason ||
                      'A verification discrepancy (such as amount or invoice mismatch) was detected. Your order has been held for finance team review.'}
                  </p>
                </div>
              </div>
            )}

            {isFailed && !transaction.flaggedForInvestigation && (
              <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                <strong>Gateway Verification Message:</strong>{' '}
                {transaction.investigationReason || 'The payment gateway did not confirm a successful deduction.'}
              </div>
            )}

            {serverNote && (
              <div className="p-3.5 rounded-xl bg-[#F9F7FE] border border-[#232745]/15 text-xs text-[#232745]">
                {serverNote}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm bg-[#F9F7FE] rounded-xl p-5 border border-[#232745]/10">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#5A60B8]">Transaction Reference</p>
                <p className="text-xs text-[#4B506B]/70">
                  Order Number: <strong className="font-mono text-[#232745]">{transaction.orderNumber}</strong>
                </p>
                <p className="text-xs text-[#4B506B]/70">
                  Payment ID: <strong className="font-mono text-[#232745]">{transaction.paymentId}</strong>
                </p>
                <p className="text-xs text-[#4B506B]/70">
                  Merchant Invoice: <strong className="font-mono text-[#232745]">{transaction.merchantInvoice}</strong>
                </p>
                {transaction.transactionId && (
                  <p className="text-xs text-[#4B506B]/70">
                    Gateway TrxID:{' '}
                    <strong className="font-mono text-emerald-800">{transaction.transactionId}</strong>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#5A60B8]">Verification Summary</p>
                <p className="text-xs text-[#4B506B]/70">
                  Gateway:{' '}
                  <strong className="text-[#232745]">
                    {PAYMENT_GATEWAY_LABELS[transaction.gatewayName]} (
                    {PAYMENT_METHOD_LABELS[transaction.method]})
                  </strong>
                </p>
                <p className="text-xs text-[#4B506B]/70">
                  Requested Amount:{' '}
                  <strong className="font-mono tabular-nums text-[#232745]">
                    {formatBDT(transaction.requestedAmount, language)} {transaction.currency}
                  </strong>
                </p>
                {transaction.verifiedAmount !== undefined && (
                  <p className="text-xs text-[#4B506B]/70">
                    Verified Paid Amount:{' '}
                    <strong className="font-mono tabular-nums text-emerald-800">
                      {formatBDT(transaction.verifiedAmount, language)} {transaction.currency}
                    </strong>
                  </p>
                )}
                <p className="text-xs text-[#4B506B]/70">
                  Payment Status:{' '}
                  <strong
                    className={
                      isVerifiedPaid ? 'text-emerald-700' : isFailed ? 'text-red-700' : 'text-amber-800'
                    }
                  >
                    {formatPaymentStatusLabel(transaction.paymentStatus, transaction.method)}
                  </strong>
                </p>
                <p className="text-xs text-[#4B506B]/70">
                  Order Status: <strong className="text-[#232745]">{formatOrderStatusLabel(transaction.orderStatus)}</strong>
                </p>
                {transaction.verifiedAt && (
                  <p className="text-xs text-[#4B506B]/60 font-mono">
                    Verified At: {transaction.verifiedAt.slice(0, 19).replace('T', ' ')} UTC
                  </p>
                )}
              </div>
            </div>

            {isVerifiedPaid && (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>
                  This receipt was generated only after server-side confirmation from{' '}
                  <strong>{PAYMENT_GATEWAY_LABELS[transaction.gatewayName]}</strong> matching the exact order amount
                  and merchant invoice.
                </span>
              </div>
            )}

            <div className="flex flex-wrap gap-3 pt-2 no-print">
              {isPending && (
                <>
                  <button
                    type="button"
                    disabled={rechecking}
                    onClick={handleReverify}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930] disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 text-[#D9D6F7] ${rechecking ? 'animate-spin' : ''}`} />
                    <span>{rechecking ? 'Checking Gateway...' : 'Re-verify with Payment Gateway'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={handleCancelUnpaid}
                    className="px-5 py-2.5 border border-red-300 text-red-800 text-sm font-medium rounded-lg hover:bg-red-50 disabled:opacity-50"
                  >
                    {cancelling ? 'Cancelling...' : 'Cancel Unpaid Attempt'}
                  </button>
                </>
              )}

              {isVerifiedPaid && linkedOrder && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      const outcome = await printOrderInvoice(linkedOrder);
                      if (outcome === 'downloaded_fallback') {
                        pushToast('Print dialog blocked — downloaded PDF receipt instead.', 'info');
                      }
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930]"
                  >
                    <Printer className="w-4 h-4 text-[#D9D6F7]" />
                    <span>Print Verified Receipt</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadOrderInvoicePdf(linkedOrder);
                      pushToast(`Downloaded verified receipt PDF for ${linkedOrder.orderNumber}.`, 'success');
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#6268BF] bg-[#F9F7FE] text-[#232745] text-sm font-medium rounded-lg hover:bg-[#F3EFFB]"
                  >
                    <Download className="w-4 h-4 text-[#5A60B8]" />
                    <span>Download PDF</span>
                  </button>
                </>
              )}

              {(isFailed || isCancelled) && (
                <button
                  type="button"
                  onClick={() => navigate('/checkout')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930]"
                >
                  <ArrowLeft className="w-4 h-4 text-[#D9D6F7]" />
                  <span>Retry Checkout or Choose COD</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => navigate('/account')}
                className="px-5 py-2.5 border border-[#232745]/25 text-[#232745] text-sm font-medium rounded-lg hover:bg-[#F3EFFB]"
              >
                View My Orders
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
};
