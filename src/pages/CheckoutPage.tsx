import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  Image as ImageIcon,
  Lock,
  MapPin,
  Printer,
  ShieldCheck,
  Smartphone,
  Tag,
  Truck,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { BANGLADESH_LOCATIONS, DISTRICT_LIST } from '../data/bangladeshLocations';
import { TRANSLATIONS } from '../data/i18n';
import type {
  DeliveryMethod,
  ManualPaymentMethodId,
  Order,
  PaymentSubmission,
} from '../types/orliva';
import {
  calculateOrderTotals,
  formatBDT,
  generateUniqueOrderNumber,
  isValidBdPhone,
} from '../utils/commerce';
import {
  formatAccountTypeLabel,
  getCustomerTransferTypeHint,
  isValidTrxIdFormat,
  PAYMENT_SUBMITTED_CUSTOMER_MESSAGE,
} from '../utils/manualPaymentEngine';
import {
  formatOrderStatusLabel,
  formatPaymentStatusLabel,
  PAYMENT_METHOD_LABELS,
} from '../utils/paymentEngine';
import { downloadOrderInvoicePdf, printOrderInvoice } from '../utils/printDocument';
import { OrlivaLogo } from '../components/OrlivaLogo';
import {
  getLocalizedOrderItemName,
  getProductNameBn,
  getProductTitleBn,
  getProductTitleEn,
} from '../utils/productLocalization';

type CheckoutPaymentChoice =
  | 'bkash'
  | 'nagad'
  | 'cod'
  | 'merchant_sslcommerz'
  | 'merchant_bkash'
  | 'merchant_nagad';

interface PublicMerchantGatewayItem {
  id: 'sslcommerz' | 'bkash' | 'nagad';
  name: string;
  enabled: boolean;
  mode: 'sandbox' | 'production';
  configured: boolean;
  verified: boolean;
  checkoutAvailable: boolean;
}

export const CheckoutPage: React.FC = () => {
  const {
    cart,
    products,
    coupons,
    orders,
    language,
    placeOrder,
    placeManualMobileOrder,
    uploadPaymentScreenshot,
    manualPaymentSettings,
    refreshManualPayments,
    navigate,
    savedAddresses,
    firebaseUser,
    pushToast,
    storeSettings,
  } = useStore();
  const t = TRANSLATIONS[language];

  const [publicMerchantGateways, setPublicMerchantGateways] = useState<
    Partial<Record<'sslcommerz' | 'bkash' | 'nagad', PublicMerchantGatewayItem>>
  >({});

  // Refresh authoritative manual payment receiving accounts & optional verified merchant gateways on checkout mount
  useEffect(() => {
    refreshManualPayments();
    let active = true;
    fetch('/api/merchant-gateways/public-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ok?: boolean; gateways?: PublicMerchantGatewayItem[] } | null) => {
        if (!active || !data?.ok || !Array.isArray(data.gateways)) return;
        const map: Partial<Record<'sslcommerz' | 'bkash' | 'nagad', PublicMerchantGatewayItem>> = {};
        for (const gw of data.gateways) {
          map[gw.id] = gw;
        }
        setPublicMerchantGateways(map);
      })
      .catch(() => {
        // Non-blocking: manual bKash/Nagad & COD remain fully operational
      });
    return () => {
      active = false;
    };
  }, [refreshManualPayments]);

  // Stable Order Reference ID shown to customer while sending mobile payment
  const [checkoutOrderRef] = useState<string>(() =>
    generateUniqueOrderNumber(orders.map((o) => o.orderNumber))
  );

  const [customerName, setCustomerName] = useState(firebaseUser?.displayName || '');
  const [phone, setPhone] = useState('');
  const [altPhone, setAltPhone] = useState('');
  const [district, setDistrict] = useState('Dhaka');
  const [upazila, setUpazila] = useState(BANGLADESH_LOCATIONS.Dhaka[0]);
  const [address, setAddress] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('inside_dhaka');
  const [paymentMethod, setPaymentMethod] = useState<CheckoutPaymentChoice>('bkash');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState<string>('');
  const [couponFeedback, setCouponFeedback] = useState<string>('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Manual bKash / Nagad payment submission fields
  const [senderNumber, setSenderNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [submittedAmountInput, setSubmittedAmountInput] = useState('');
  const [codAdvanceMethod, setCodAdvanceMethod] = useState<ManualPaymentMethodId>('bkash');
  const [advanceAmountInput, setAdvanceAmountInput] = useState('');
  const [screenshotUrl, setScreenshotUrl] = useState<string>('');
  const [screenshotPreviewUrl, setScreenshotPreviewUrl] = useState<string>('');
  const [screenshotName, setScreenshotName] = useState<string>('');
  const [uploadingScreenshot, setUploadingScreenshot] = useState(false);
  const [copiedNumber, setCopiedNumber] = useState(false);

  // Post-submit confirmation states
  const [submittedPendingOrder, setSubmittedPendingOrder] = useState<{
    order: Order;
    submission: PaymentSubmission;
    message: string;
  } | null>(null);

  const [confirmedCodOrder, setConfirmedCodOrder] = useState<{
    order: Order;
    isReturningCustomer?: boolean;
    paymentNotice?: string;
  } | null>(null);

  const paymentOptions = useMemo(() => {
    const list: Array<{
      id: CheckoutPaymentChoice;
      index: number;
      label: string;
      subtitle: string;
      configured: boolean;
      badge: string;
      icon: React.FC<{ className?: string }>;
    }> = [];

    if (manualPaymentSettings.bkash.enabled) {
      const hasNumber = Boolean(manualPaymentSettings.bkash.receivingNumber.trim());
      list.push({
        id: 'bkash',
        index: list.length + 1,
        label: 'bKash',
        subtitle: hasNumber
          ? `${formatAccountTypeLabel(manualPaymentSettings.bkash.accountType)} · Manual Verification`
          : 'Receiving account not configured yet',
        configured: hasNumber,
        badge: hasNumber
          ? formatAccountTypeLabel(manualPaymentSettings.bkash.accountType)
          : 'Not Configured',
        icon: Smartphone,
      });
    }

    if (manualPaymentSettings.nagad.enabled) {
      const hasNumber = Boolean(manualPaymentSettings.nagad.receivingNumber.trim());
      list.push({
        id: 'nagad',
        index: list.length + 1,
        label: 'Nagad',
        subtitle: hasNumber
          ? `${formatAccountTypeLabel(manualPaymentSettings.nagad.accountType)} · Manual Verification`
          : 'Receiving account not configured yet',
        configured: hasNumber,
        badge: hasNumber
          ? formatAccountTypeLabel(manualPaymentSettings.nagad.accountType)
          : 'Not Configured',
        icon: Smartphone,
      });
    }

    if (manualPaymentSettings.codEnabled) {
      list.push({
        id: 'cod',
        index: list.length + 1,
        label: 'Cash on Delivery',
        subtitle: 'Inspect your sealed parcel & pay in cash on delivery',
        configured: true,
        badge: 'Pay on Delivery',
        icon: Banknote,
      });
    }

    // Conditionally append Official Automatic Merchant Gateways ONLY when configured, verified, AND enabled by Super Admin
    if (publicMerchantGateways.sslcommerz?.checkoutAvailable) {
      list.push({
        id: 'merchant_sslcommerz',
        index: list.length + 1,
        label: 'SSLCommerz Online Pay',
        subtitle: 'Cards, Internet Banking & Mobile Banking · Instant Official Gateway',
        configured: true,
        badge: 'Auto Verified',
        icon: CreditCard,
      });
    }

    if (publicMerchantGateways.bkash?.checkoutAvailable) {
      list.push({
        id: 'merchant_bkash',
        index: list.length + 1,
        label: 'bKash Automatic Pay',
        subtitle: 'Official bKash Tokenized Checkout · Instant Gateway Verification',
        configured: true,
        badge: 'Merchant Gateway',
        icon: Smartphone,
      });
    }

    if (publicMerchantGateways.nagad?.checkoutAvailable) {
      list.push({
        id: 'merchant_nagad',
        index: list.length + 1,
        label: 'Nagad Automatic Pay',
        subtitle: 'Official Nagad Merchant Checkout · Instant Gateway Verification',
        configured: true,
        badge: 'Merchant Gateway',
        icon: Smartphone,
      });
    }

    return list;
  }, [manualPaymentSettings, publicMerchantGateways]);

  useEffect(() => {
    if (paymentOptions.length > 0 && !paymentOptions.some((o) => o.id === paymentMethod)) {
      setPaymentMethod(paymentOptions[0].id);
    }
  }, [paymentOptions, paymentMethod]);

  const orderItems = useMemo(() => {
    return cart
      .map((item) => {
        const prod = products.find((p) => p.id === item.productId);
        if (!prod) return null;
        const unitPrice =
          typeof prod.discountPrice === 'number' && prod.discountPrice > 0 && prod.discountPrice < prod.sellingPrice
            ? prod.discountPrice
            : prod.sellingPrice;
        return {
          productId: prod.id,
          sku: prod.sku,
          name: prod.name,
          nameBn: getProductNameBn(prod) || undefined,
          title: getProductTitleEn(prod) || undefined,
          titleBn: getProductTitleBn(prod) || undefined,
          brand: prod.brand,
          imageUrl: prod.imageUrl,
          quantity: item.quantity,
          unitPrice,
          unitPurchasePrice: 0,
          lineTotal: unitPrice * item.quantity,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [cart, products]);

  const activeCoupon = useMemo(() => {
    if (!appliedCouponCode) return null;
    return coupons.find((c) => c.code.toUpperCase() === appliedCouponCode.toUpperCase()) || null;
  }, [appliedCouponCode, coupons]);

  const pricing = useMemo(
    () =>
      calculateOrderTotals(orderItems, deliveryMethod, activeCoupon, new Date(), {
        inside: storeSettings.insideDhakaDeliveryCharge ?? 70,
        outside: storeSettings.outsideDhakaDeliveryCharge ?? 130,
        express: storeSettings.expressDhakaDeliveryCharge ?? 140,
        freeThreshold: storeSettings.freeDeliveryThreshold ?? 5000,
      }),
    [orderItems, deliveryMethod, activeCoupon, storeSettings]
  );

  // Keep exact payable amount synced when total changes
  useEffect(() => {
    if (pricing.totalAmount > 0) {
      setSubmittedAmountInput(String(pricing.totalAmount));
    }
  }, [pricing.totalAmount]);

  // Keep COD advance delivery amount synced dynamically from Admin delivery settings
  useEffect(() => {
    setAdvanceAmountInput(String(pricing.deliveryCharge));
  }, [pricing.deliveryCharge]);

  const isManualMobileMethod = paymentMethod === 'bkash' || paymentMethod === 'nagad';
  const isAutomaticMerchantMethod =
    paymentMethod === 'merchant_sslcommerz' ||
    paymentMethod === 'merchant_bkash' ||
    paymentMethod === 'merchant_nagad';
  const activeManualConfig = isManualMobileMethod
    ? manualPaymentSettings[paymentMethod as ManualPaymentMethodId]
    : null;
  const manualReceivingConfigured = Boolean(activeManualConfig?.receivingNumber?.trim());
  const codAdvanceRequiredForOrder =
    storeSettings.codAdvancePaymentRequired !== false && pricing.deliveryCharge > 0;
  const canUseNagadForAdvance = Boolean(
    manualPaymentSettings.nagad.enabled && manualPaymentSettings.nagad.receivingNumber.trim()
  );
  const effectiveCodAdvanceMethod: ManualPaymentMethodId =
    codAdvanceMethod === 'nagad' && canUseNagadForAdvance ? 'nagad' : 'bkash';
  const codAdvanceReceivingNumber =
    effectiveCodAdvanceMethod === 'nagad'
      ? manualPaymentSettings.nagad.receivingNumber.trim()
      : storeSettings.codAdvanceNumber || manualPaymentSettings.bkash.receivingNumber || '01758968811';
  const codAdvanceMethodLabel = effectiveCodAdvanceMethod === 'nagad' ? 'Nagad' : 'bKash';
  const remainingCodAmount = Math.max(
    0,
    Math.round((pricing.totalAmount - pricing.deliveryCharge) * 100) / 100
  );
  const transferHint =
    isManualMobileMethod && activeManualConfig
      ? getCustomerTransferTypeHint(paymentMethod as ManualPaymentMethodId, activeManualConfig.accountType)
      : null;

  const phoneLooksValid = isValidBdPhone(phone);
  const senderLooksValid = isValidBdPhone(senderNumber);
  const shippingComplete = customerName.trim().length >= 2 && phoneLooksValid && address.trim().length >= 5;

  const handleDistrictChange = (nextDistrict: string) => {
    setDistrict(nextDistrict);
    const list = BANGLADESH_LOCATIONS[nextDistrict] || ['Sadar'];
    setUpazila(list[0]);
    if (nextDistrict === 'Dhaka' && deliveryMethod === 'outside_dhaka') {
      setDeliveryMethod('inside_dhaka');
    } else if (nextDistrict !== 'Dhaka' && deliveryMethod !== 'outside_dhaka') {
      setDeliveryMethod('outside_dhaka');
    }
  };

  const applyCouponByCode = (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) return;
    setCouponInput(code);
    const found = coupons.find((c) => c.code.toUpperCase() === code && c.active);
    if (!found) {
      setCouponFeedback(`Code "${code}" was not found or is inactive. Try ORLIVA10, GLOW300, or FREEDEL.`);
      return;
    }
    setCouponFeedback('');
    setFormError('');
    setAppliedCouponCode(found.code);
  };

  const handleApplyCoupon = () => applyCouponByCode(couponInput);

  const handleRemoveCoupon = () => {
    setAppliedCouponCode('');
    setCouponInput('');
    setCouponFeedback('');
  };

  const handleCopyReceivingNumber = async () => {
    const num = activeManualConfig?.receivingNumber?.trim();
    if (!num) return;
    try {
      await navigator.clipboard.writeText(num);
    } catch {
      // Fallback for restricted clipboard contexts
    }
    setCopiedNumber(true);
    pushToast(`Copied ORLIVA ${paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} number: ${num}`, 'info');
    window.setTimeout(() => setCopiedNumber(false), 2200);
  };

  const handleScreenshotSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    setUploadingScreenshot(true);
    const res = await uploadPaymentScreenshot(file);
    setUploadingScreenshot(false);
    if (!res.ok || !res.screenshotUrl) {
      setFormError(res.error || 'Could not upload payment screenshot.');
      return;
    }
    setScreenshotUrl(res.screenshotUrl);
    setScreenshotPreviewUrl(res.previewUrl || res.screenshotUrl);
    setScreenshotName(file.name);
    pushToast('Payment screenshot attached.', 'info');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (customerName.trim().length < 2) {
      setFormError('Please enter your full name.');
      return;
    }
    if (!isValidBdPhone(phone)) {
      setFormError('Please enter a valid 11-digit Bangladesh mobile number (e.g., 01711223344).');
      return;
    }
    if (address.trim().length < 5) {
      setFormError('Please enter your complete house, road, and area delivery address.');
      return;
    }

    if (isManualMobileMethod) {
      const methodId = paymentMethod as ManualPaymentMethodId;
      const cfg = manualPaymentSettings[methodId];
      if (!cfg.enabled || !cfg.receivingNumber.trim()) {
        setFormError(
          `ORLIVA ${methodId === 'bkash' ? 'bKash' : 'Nagad'} receiving account is not configured yet. Please select Cash on Delivery.`
        );
        return;
      }
      if (!isValidBdPhone(senderNumber)) {
        setFormError('Please enter the valid 11-digit Sender Mobile Number you paid from (e.g., 017XXXXXXXX).');
        return;
      }
      if (!isValidTrxIdFormat(transactionId)) {
        setFormError('Please enter a valid Transaction ID (TrxID) — 6 to 32 alphanumeric characters.');
        return;
      }
      const parsedAmount = Number(submittedAmountInput);
      if (!Number.isFinite(parsedAmount) || Math.abs(parsedAmount - pricing.totalAmount) > 0.01) {
        setFormError(
          `Exact Amount Sent (৳${Number.isFinite(parsedAmount) ? parsedAmount : 0}) must match the Order Total Payable Amount (৳${pricing.totalAmount}).`
        );
        return;
      }

      setSubmitting(true);
      const res = await placeManualMobileOrder({
        orderNumber: checkoutOrderRef,
        customerName,
        phone,
        altPhone,
        district,
        upazila,
        address,
        deliveryMethod,
        paymentMethod: methodId,
        paymentPurpose: 'FULL_ORDER_PAYMENT',
        senderNumber,
        receivingNumber: cfg.receivingNumber || (methodId === 'bkash' ? (storeSettings.codAdvanceNumber || '01758968811') : '01758968811'),
        transactionId: transactionId.trim().toUpperCase(),
        submittedAmount: parsedAmount,
        screenshotUrl: screenshotUrl || undefined,
        couponCode: appliedCouponCode || undefined,
        source: 'storefront_checkout',
      });
      setSubmitting(false);

      if (!res.ok || !res.order || !res.submission) {
        setFormError(res.error || 'Could not submit payment for verification.');
        return;
      }

      setSubmittedPendingOrder({
        order: res.order,
        submission: res.submission,
        message: res.message || PAYMENT_SUBMITTED_CUSTOMER_MESSAGE,
      });
      return;
    }

    // Automatic Official Merchant Payment Gateway (SSLCommerz / bKash Merchant / Nagad Merchant)
    // NEVER marks an order PAID client-side — redirects to official gateway and waits for server verification.
    if (isAutomaticMerchantMethod) {
      const mappedMethod =
        paymentMethod === 'merchant_sslcommerz'
          ? 'online_gateway'
          : paymentMethod === 'merchant_bkash'
            ? 'bkash'
            : 'nagad';
      setSubmitting(true);
      const result = await placeOrder({
        customerName,
        phone,
        altPhone,
        district,
        upazila,
        address,
        deliveryMethod,
        paymentMethod: mappedMethod,
        couponCode: appliedCouponCode || undefined,
        source: 'storefront_checkout',
      });
      setSubmitting(false);

      if (!result.ok || !result.redirectUrl) {
        setFormError(
          result.error || 'Could not initiate official online payment gateway session. Please try another method.'
        );
        return;
      }

      // Strictly allow https:// redirects to official payment gateways only
      try {
        const parsed = new URL(result.redirectUrl);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          setFormError('Invalid payment gateway redirect URL returned by server.');
          return;
        }
        window.location.assign(parsed.toString());
      } catch {
        setFormError('Invalid payment gateway redirect URL returned by server.');
      }
      return;
    }

    // Cash on Delivery + Advance Delivery Charge (dynamically read from Admin delivery settings)
    if (codAdvanceRequiredForOrder) {
      if (!isValidBdPhone(senderNumber)) {
        setFormError(
          `Please enter a valid 11-digit ${codAdvanceMethodLabel} Sender Mobile Number you paid the advance delivery charge from (e.g., 017XXXXXXXX).`
        );
        return;
      }
      if (!isValidTrxIdFormat(transactionId)) {
        setFormError(
          'Please enter a valid Transaction ID (TrxID) for the advance delivery charge — 6 to 32 alphanumeric characters.'
        );
        return;
      }
      const parsedAdvanceAmount = Number(advanceAmountInput);
      if (!Number.isFinite(parsedAdvanceAmount) || Math.abs(parsedAdvanceAmount - pricing.deliveryCharge) > 0.01) {
        setFormError(
          `Advance Delivery Amount Sent (৳${Number.isFinite(parsedAdvanceAmount) ? parsedAdvanceAmount : 0}) must match the Required Advance Delivery Charge (৳${pricing.deliveryCharge}).`
        );
        return;
      }
      const ackCheckbox = document.getElementById('cod-advance-ack') as HTMLInputElement;
      if (!ackCheckbox || !ackCheckbox.checked) {
        setFormError(
          `Please acknowledge that the advance delivery charge must be paid via ${codAdvanceMethodLabel} before order confirmation.`
        );
        return;
      }

      setSubmitting(true);
      const res = await placeManualMobileOrder({
        orderNumber: checkoutOrderRef,
        customerName,
        phone,
        altPhone,
        district,
        upazila,
        address,
        deliveryMethod,
        paymentMethod: effectiveCodAdvanceMethod,
        paymentPurpose: 'ADVANCE_DELIVERY_CHARGE',
        senderNumber,
        receivingNumber: codAdvanceReceivingNumber,
        transactionId: transactionId.trim().toUpperCase(),
        submittedAmount: parsedAdvanceAmount,
        isAdvanceDeliveryCharge: true,
        advancePayableAmount: pricing.deliveryCharge,
        requiredAdvanceAmount: pricing.deliveryCharge,
        screenshotUrl: screenshotUrl || undefined,
        couponCode: appliedCouponCode || undefined,
        source: 'storefront_checkout',
      });
      setSubmitting(false);

      if (!res.ok || !res.order || !res.submission) {
        setFormError(res.error || 'Could not submit advance delivery charge payment for verification.');
        return;
      }

      setSubmittedPendingOrder({
        order: res.order,
        submission: res.submission,
        message: `Advance delivery charge (${formatBDT(pricing.deliveryCharge, language)}) submitted via ${codAdvanceMethodLabel} for manual verification. Remaining COD (${formatBDT(remainingCodAmount, language)}) will be collected in cash upon delivery once verified.`,
      });
      return;
    }

    setSubmitting(true);
    const result = await placeOrder({
      customerName,
      phone,
      altPhone,
      district,
      upazila,
      address,
      deliveryMethod,
      paymentMethod: 'cod',
      couponCode: appliedCouponCode || undefined,
      source: 'storefront_checkout',
    });
    setSubmitting(false);

    if (!result.ok || !result.order) {
      setFormError(result.error || 'Could not confirm Cash on Delivery order.');
      return;
    }

    setConfirmedCodOrder({
      order: result.order,
      isReturningCustomer: result.isReturningCustomer,
      paymentNotice: result.paymentNotice,
    });
  };

  // =========================================================================
  // VIEW 1: MANUAL MOBILE PAYMENT SUBMITTED — STRICTLY PENDING VERIFICATION
  // (NEVER shows "Payment Successful", NEVER marks PAID, NEVER releases shipment)
  // =========================================================================
  if (submittedPendingOrder) {
    const { order, submission, message } = submittedPendingOrder;
    const methodLabel = submission.paymentMethod === 'bkash' ? 'bKash' : 'Nagad';
    const isAdvancePending =
      submission.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE' || order.paymentPurpose === 'ADVANCE_DELIVERY_CHARGE';
    const pendingRemainingCod =
      order.remainingCODAmount ??
      submission.remainingCODAmount ??
      Math.max(0, order.totalAmount - submission.submittedAmount);
    return (
      <main className="max-w-3xl mx-auto px-4 py-12">
        <div className="bg-white rounded-2xl border border-[#6268BF]/50 p-7 sm:p-10 shadow-[0_18px_48px_rgba(35,39,69,0.08)] space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b border-[#232745]/12">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold mb-3">
                <Clock className="w-4 h-4 text-amber-700" />
                <span>UNDER MANUAL VERIFICATION</span>
              </div>
              <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#232745]">
                {isAdvancePending ? 'Advance Delivery Payment Submitted' : 'Payment Information Submitted'}
              </h1>
              <p className="text-sm text-[#4B506B]/85 mt-2 leading-relaxed font-medium">
                {message}
              </p>
            </div>
            <OrlivaLogo variant="dark" size="sm" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#F9F7FE] border border-[#232745]/10 rounded-xl p-5 text-sm">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#5A60B8] font-semibold">Payment Status</p>
              <p className="font-mono font-bold text-amber-800 mt-1">PENDING_VERIFICATION</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#5A60B8] font-semibold">Order Status</p>
              <p className="font-mono font-bold text-[#232745] mt-1">AWAITING_PAYMENT_VERIFICATION</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#4B506B]/60">Order ID</p>
              <p className="font-mono font-semibold text-[#232745] mt-0.5">{order.orderNumber}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#4B506B]/60">Payment Purpose</p>
              <p className="font-semibold text-[#232745] mt-0.5">
                {isAdvancePending ? `Advance Delivery Charge (${methodLabel})` : `Full Order Payment (${methodLabel})`}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#4B506B]/60">Transaction ID (TrxID)</p>
              <p className="font-mono font-semibold text-[#232745] mt-0.5">{submission.transactionId}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#4B506B]/60">
                {isAdvancePending ? 'Advance Amount Submitted' : 'Submitted Amount'}
              </p>
              <p className="font-mono font-semibold text-[#232745] mt-0.5">
                {formatBDT(submission.submittedAmount, language)}
              </p>
            </div>
            {isAdvancePending && (
              <>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-[#4B506B]/60">Full Order Amount</p>
                  <p className="font-mono font-semibold text-[#232745] mt-0.5">
                    {formatBDT(order.totalAmount, language)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-[#4B506B]/60">
                    Remaining COD (Pay on Delivery)
                  </p>
                  <p className="font-mono font-bold text-emerald-800 mt-0.5">
                    {formatBDT(pendingRemainingCod, language)}
                  </p>
                </div>
              </>
            )}
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#4B506B]/60">Sender Mobile Number</p>
              <p className="font-mono text-[#232745] mt-0.5">{submission.senderNumber}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#4B506B]/60">ORLIVA Receiving Number</p>
              <p className="font-mono text-[#232745] mt-0.5">{submission.receivingNumber}</p>
            </div>
          </div>

          {submission.screenshotUrl && (
            <div className="flex items-center gap-4 p-4 rounded-xl border border-[#232745]/10 bg-white">
              <img
                src={screenshotPreviewUrl || submission.screenshotUrl}
                alt="Submitted payment screenshot"
                className="w-16 h-16 rounded-lg object-cover border border-[#232745]/15"
              />
              <div className="text-xs text-[#4B506B]/75">
                <p className="font-semibold text-[#232745]">Payment Screenshot Attached</p>
                <p className="mt-0.5">
                  Attached as supporting reference for ORLIVA&apos;s manual account reconciliation.
                </p>
              </div>
            </div>
          )}

          <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200 text-xs text-amber-950 flex items-start gap-2.5 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
            <span>
              <strong>Important Notice:</strong> Your items have been reserved for this order, but your order is{' '}
              <strong>not marked as PAID</strong> and will not be released for courier dispatch until ORLIVA
              verifies that the exact amount has been received in our {methodLabel} account. You can monitor live
              verification progress in <strong>My Account</strong>.
            </span>
          </div>

          <div className="pt-2 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => navigate('/account')}
              className="px-6 py-3 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930] transition-colors"
            >
              Track Verification in My Account
            </button>
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="px-5 py-3 border border-[#232745]/25 text-[#232745] text-sm font-medium rounded-lg hover:bg-[#F3EFFB] transition-colors"
            >
              Continue Shopping
            </button>
          </div>
        </div>
      </main>
    );
  }

  // =========================================================================
  // VIEW 2: CASH ON DELIVERY CONFIRMATION (UNPAID / COD PENDING)
  // =========================================================================
  if (confirmedCodOrder) {
    const { order, isReturningCustomer, paymentNotice } = confirmedCodOrder;
    return (
      <main className="max-w-3xl mx-auto px-4 py-12">
        <div className="bg-white rounded-2xl border border-[#6268BF]/40 p-7 sm:p-10 shadow-[0_18px_48px_rgba(35,39,69,0.08)]">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b border-[#232745]/12">
            <div>
              <div className="inline-flex items-center gap-2 text-[#232745] mb-2">
                <CheckCircle2 className="w-6 h-6 text-emerald-700" />
                <span className="text-sm font-semibold text-emerald-800">
                  Order Confirmed — Cash on Delivery
                </span>
              </div>
              <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#232745]">
                Thank you, {order.customerName}
              </h1>
              <p className="text-sm text-[#4B506B]/70 mt-1.5">
                Order Reference: <strong className="font-mono text-[#232745]">{order.orderNumber}</strong>
              </p>
              {isReturningCustomer && (
                <p className="text-xs text-[#5A60B8] mt-1 font-medium">
                  Welcome back! Your order has been linked to your existing ORLIVA client profile.
                </p>
              )}
              {paymentNotice && <p className="text-xs text-[#4B506B]/75 mt-1">{paymentNotice}</p>}
            </div>
            <OrlivaLogo variant="dark" size="sm" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 py-6 border-b border-[#232745]/10 text-sm">
            <div>
              <h2 className="text-xs font-semibold text-[#5A60B8] mb-1.5">Delivery Details</h2>
              <p className="font-semibold text-[#232745]">{order.customerName}</p>
              <p className="font-mono text-xs text-[#4B506B]/80 mt-0.5">{order.phone}</p>
              <p className="text-[#4B506B]/80 mt-1 leading-relaxed">
                {order.address}, {order.upazila}, {order.district}
              </p>
            </div>
            <div>
              <h2 className="text-xs font-semibold text-[#5A60B8] mb-1.5">Payment &amp; Fulfillment</h2>
              <p className="text-[#232745]">
                Method: <strong>{PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod}</strong>
              </p>
              <p className="text-[#4B506B]/85 mt-0.5">
                Payment Status:{' '}
                <strong className="text-amber-800">
                  {formatPaymentStatusLabel(order.paymentStatus, order.paymentMethod)}
                </strong>
              </p>
              <p className="text-[#4B506B]/85 mt-0.5">
                Order Status: <strong>{formatOrderStatusLabel(order.status)}</strong>
              </p>
            </div>
          </div>

          <div className="py-6 border-b border-[#232745]/10">
            <h2 className="text-xs font-semibold text-[#5A60B8] mb-3">Ordered Formulations</h2>
            <div className="space-y-3 text-sm">
              {order.items.map((item) => (
                <div key={item.productId} className="flex justify-between gap-4">
                  <span className="text-[#4B506B]/90">
                    {getLocalizedOrderItemName(item, language, products)}{' '}
                    <span className="text-[#4B506B]/55">× {item.quantity}</span>
                  </span>
                  <span className="font-mono tabular-nums font-medium text-[#232745]">
                    {formatBDT(item.lineTotal, language)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="py-5 space-y-2 text-sm tabular-nums">
            <div className="flex justify-between">
              <span className="text-[#4B506B]/70">{t.subtotal}</span>
              <span>{formatBDT(order.subtotal, language)}</span>
            </div>
            {order.discount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount ({order.couponCode})</span>
                <span>-{formatBDT(order.discount, language)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-[#4B506B]/70">{t.deliveryCharge}</span>
              <span>{order.deliveryCharge === 0 ? 'Complimentary' : formatBDT(order.deliveryCharge, language)}</span>
            </div>
            <div className="flex justify-between text-xl font-semibold text-[#232745] pt-3 border-t border-[#232745]/12">
              <span>{t.totalPayable}</span>
              <span>{formatBDT(order.totalAmount, language)}</span>
            </div>
          </div>

          <div className="pt-6 flex flex-wrap gap-3 no-print">
            <button
              type="button"
              onClick={async () => {
                const outcome = await printOrderInvoice(order);
                if (outcome === 'downloaded_fallback') {
                  pushToast(
                    'Print dialog is blocked in this preview — downloaded your PDF invoice instead.',
                    'info'
                  );
                }
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930] transition-colors"
            >
              <Printer className="w-4 h-4 text-[#D9D6F7]" />
              <span>Print Invoice</span>
            </button>
            <button
              type="button"
              onClick={() => {
                downloadOrderInvoicePdf(order);
                pushToast(`Downloaded invoice PDF for ${order.orderNumber}.`, 'success');
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#6268BF] bg-[#F9F7FE] text-[#232745] text-sm font-medium rounded-lg hover:bg-[#F3EFFB] transition-colors"
            >
              <Download className="w-4 h-4 text-[#5A60B8]" />
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/account')}
              className="px-5 py-2.5 border border-[#232745]/25 text-[#232745] text-sm font-medium rounded-lg hover:bg-[#F3EFFB] transition-colors"
            >
              Track in My Account
            </button>
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="px-5 py-2.5 text-sm text-[#4B506B]/75 hover:text-[#232745] transition-colors"
            >
              Continue Shopping
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (orderItems.length === 0) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-20 text-center space-y-5">
        <h1 className="font-serif text-4xl font-semibold text-[#232745]">{t.checkoutTitle}</h1>
        <p className="text-sm text-[#4B506B]/70">{t.emptyCart}</p>
        <button
          type="button"
          onClick={() => navigate('/shop')}
          className="px-7 py-3 bg-[#232745] text-white text-sm font-medium rounded-lg hover:bg-[#161930] transition-colors"
        >
          {t.shopNow}
        </button>
      </main>
    );
  }

  const activePromoSuggestions = coupons.filter((c) => c.active).slice(0, 3);
  const methodDisplayLabel =
    paymentMethod === 'bkash'
      ? 'bKash'
      : paymentMethod === 'nagad'
        ? 'Nagad'
        : paymentMethod === 'merchant_sslcommerz'
          ? 'SSLCommerz Online Pay'
          : paymentMethod === 'merchant_bkash'
            ? 'bKash Automatic Pay'
            : paymentMethod === 'merchant_nagad'
              ? 'Nagad Automatic Pay'
              : 'Cash on Delivery';

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-12">
      {/* Header + 3-Step Visual Progress */}
      <div className="mb-9 pb-6 border-b border-[#232745]/12 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div>
          <p className="text-xs font-medium tracking-[0.12em] text-[#5A60B8] mb-2">
            ORLIVA Express Checkout
          </p>
          <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#232745] leading-tight">
            {t.checkoutTitle}
          </h1>
        </div>

        <ol aria-label="Checkout progress" className="flex items-center gap-3 sm:gap-5 text-xs">
          <li className="flex items-center gap-2 text-[#232745] font-semibold">
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center font-mono text-[11px] ${
                shippingComplete ? 'bg-[#6268BF] text-[#232745]' : 'bg-[#232745] text-white'
              }`}
            >
              {shippingComplete ? <Check className="w-3.5 h-3.5" /> : '1'}
            </span>
            <span>Shipping</span>
          </li>
          <span aria-hidden="true" className="w-6 h-[1px] bg-[#232745]/20" />
          <li className="flex items-center gap-2 text-[#232745] font-medium">
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center font-mono text-[11px] ${
                shippingComplete ? 'bg-[#232745] text-white' : 'bg-[#F3EFFB] text-[#232745]'
              }`}
            >
              2
            </span>
            <span>Payment &amp; Proof</span>
          </li>
          <span aria-hidden="true" className="w-6 h-[1px] bg-[#232745]/20" />
          <li className="flex items-center gap-2 text-[#4B506B]/55">
            <span className="w-6 h-6 rounded-full flex items-center justify-center font-mono text-[11px] bg-[#F3EFFB] text-[#4B506B]/60">
              3
            </span>
            <span>Verification</span>
          </li>
        </ol>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* Checkout Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white rounded-2xl border border-[#232745]/10 p-6 sm:p-8 space-y-7 shadow-[0_10px_32px_rgba(35,39,69,0.03)]"
        >
          {savedAddresses.length > 0 && (
            <div className="pb-5 border-b border-[#232745]/10">
              <p className="text-xs font-medium text-[#4B506B]/70 mb-2.5">Quick-fill saved address:</p>
              <div className="flex flex-wrap gap-2">
                {savedAddresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => {
                      setCustomerName(addr.fullName);
                      setPhone(addr.phone);
                      handleDistrictChange(addr.district);
                      setUpazila(addr.upazila);
                      setAddress(addr.address);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#F3EFFB] text-[#232745] rounded-lg hover:bg-[#232745] hover:text-white transition-colors"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{addr.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {formError && (
            <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
              {formError}
            </div>
          )}

          {/* Section 1: Recipient & Address */}
          <div className="space-y-4">
            <h2 className="font-serif text-2xl font-semibold text-[#232745]">1. Recipient &amp; Shipping Address</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="chk-name" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                  Full Name *
                </label>
                <input
                  id="chk-name"
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g., Farhana Yasmin"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7FE] border border-[#232745]/20 rounded-lg focus:outline-none focus:border-[#232745] transition-colors"
                />
              </div>

              <div>
                <label htmlFor="chk-phone" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                  Mobile Number (Bangladesh) *
                </label>
                <div className="relative">
                  <input
                    id="chk-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="01711223344"
                    className={`w-full px-3.5 py-2.5 text-sm font-mono bg-[#F9F7FE] border rounded-lg focus:outline-none transition-colors ${
                      phone.length >= 4 && !phoneLooksValid
                        ? 'border-amber-600 focus:border-amber-700'
                        : 'border-[#232745]/20 focus:border-[#232745]'
                    }`}
                  />
                  {phoneLooksValid && (
                    <Check className="w-4 h-4 text-emerald-700 absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                </div>
                {phone.length >= 4 && !phoneLooksValid && (
                  <p className="text-[11px] text-amber-800 mt-1">
                    Enter 11 digits starting with 013–019 (e.g., 01711223344)
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="chk-alt-phone" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                  Alternative Phone (Optional)
                </label>
                <input
                  id="chk-alt-phone"
                  type="tel"
                  value={altPhone}
                  onChange={(e) => setAltPhone(e.target.value)}
                  placeholder="018XXXXXXXX"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#F9F7FE] border border-[#232745]/20 rounded-lg focus:outline-none focus:border-[#232745]"
                />
              </div>

              <div>
                <label htmlFor="chk-district" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                  District *
                </label>
                <select
                  id="chk-district"
                  value={district}
                  onChange={(e) => handleDistrictChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7FE] border border-[#232745]/20 rounded-lg focus:outline-none focus:border-[#232745]"
                >
                  {DISTRICT_LIST.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="chk-upazila" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                  Upazila / Area *
                </label>
                <select
                  id="chk-upazila"
                  value={upazila}
                  onChange={(e) => setUpazila(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7FE] border border-[#232745]/20 rounded-lg focus:outline-none focus:border-[#232745]"
                >
                  {(BANGLADESH_LOCATIONS[district] || ['Sadar']).map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="chk-address" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                  Full Delivery Address *
                </label>
                <textarea
                  id="chk-address"
                  required
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="House, Road, Flat, Landmark"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7FE] border border-[#232745]/20 rounded-lg focus:outline-none focus:border-[#232745]"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Delivery Speed */}
          <div className="pt-2 border-t border-[#232745]/10">
            <h2 className="font-serif text-2xl font-semibold text-[#232745] mb-3.5">2. Delivery Speed</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(
                [
                  [
                    'inside_dhaka',
                    'Inside Dhaka',
                    `24–48 hrs · ${formatBDT(storeSettings.insideDhakaDeliveryCharge ?? 70, language)}`,
                    Truck,
                  ],
                  [
                    'express_dhaka',
                    'Same-Day Dhaka',
                    `6–12 hrs · ${formatBDT(storeSettings.expressDhakaDeliveryCharge ?? 140, language)}`,
                    Zap,
                  ],
                  [
                    'outside_dhaka',
                    'Outside Dhaka',
                    `2–4 days · ${formatBDT(storeSettings.outsideDhakaDeliveryCharge ?? 130, language)}`,
                    MapPin,
                  ],
                ] as const
              ).map(([val, label, sub, Icon]) => {
                const selected = deliveryMethod === val;
                return (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setDeliveryMethod(val)}
                    className={`p-4 rounded-xl border text-left transition-all ${
                      selected
                        ? 'border-[#232745] bg-[#232745]/[0.04] ring-1 ring-[#232745]/20'
                        : 'border-[#232745]/15 hover:border-[#6268BF]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <Icon className={`w-4 h-4 ${selected ? 'text-[#5A60B8]' : 'text-[#4B506B]/50'}`} />
                      {selected && <Check className="w-4 h-4 text-[#232745]" />}
                    </div>
                    <div className="text-sm font-semibold text-[#232745]">{label}</div>
                    <div className="text-xs text-[#4B506B]/65 mt-0.5 tabular-nums">{sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section 3: SELECT PAYMENT METHOD */}
          <div className="pt-2 border-t border-[#232745]/10 space-y-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#5A60B8]">
                SELECT PAYMENT METHOD
              </p>
              <h2 className="font-serif text-2xl font-semibold text-[#232745] mt-0.5">
                3. Payment &amp; Manual Verification
              </h2>
              <p className="text-xs text-[#4B506B]/65 mt-1">
                Mobile payments (bKash / Nagad) are manually verified by ORLIVA Super Admin before orders are marked
                PAID or dispatched.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {paymentOptions.map((opt) => {
                const Icon = opt.icon;
                const selected = paymentMethod === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setPaymentMethod(opt.id);
                      setFormError('');
                      setSubmittedAmountInput(String(pricing.totalAmount));
                    }}
                    className={`p-4 rounded-xl border text-left transition-all ${
                      selected
                        ? 'border-[#232745] bg-[#232745]/[0.05] ring-1 ring-[#232745]/25'
                        : 'border-[#232745]/15 hover:border-[#6268BF]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <Icon className={`w-4 h-4 shrink-0 ${selected ? 'text-[#5A60B8]' : 'text-[#4B506B]/50'}`} />
                      {selected && <Check className="w-4 h-4 text-[#232745] shrink-0" />}
                    </div>
                    <div className="text-sm font-semibold text-[#232745]">
                      {opt.index}. {opt.label}
                    </div>
                    <div className="text-[11px] text-[#4B506B]/65 mt-1 leading-snug">{opt.subtitle}</div>
                    <div className="mt-2">
                      <span
                        className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded ${
                          opt.id === 'cod'
                            ? 'bg-[#F3EFFB] text-[#232745]'
                            : opt.configured
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {opt.badge}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Cash on Delivery + Advance Delivery Charge */}
            {paymentMethod === 'cod' && codAdvanceRequiredForOrder && (
              <div className="rounded-2xl border border-[#6268BF]/50 bg-[#F9F7FE]/80 p-5 sm:p-6 space-y-5">
                {canUseNagadForAdvance && (
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <span className="text-xs font-semibold text-[#232745]">
                      Pay Advance Delivery Charge via:
                    </span>
                    <div className="inline-flex rounded-lg border border-[#232745]/20 bg-white p-1 gap-1">
                      <button
                        type="button"
                        onClick={() => setCodAdvanceMethod('bkash')}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                          effectiveCodAdvanceMethod === 'bkash'
                            ? 'bg-[#232745] text-white'
                            : 'text-[#4B506B] hover:bg-[#F3EFFB]'
                        }`}
                      >
                        bKash
                      </button>
                      <button
                        type="button"
                        onClick={() => setCodAdvanceMethod('nagad')}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                          effectiveCodAdvanceMethod === 'nagad'
                            ? 'bg-[#232745] text-white'
                            : 'text-[#4B506B] hover:bg-[#F3EFFB]'
                        }`}
                      >
                        Nagad
                      </button>
                    </div>
                  </div>
                )}

                <div className="bg-white rounded-xl border border-[#232745]/12 p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-[#232745]/10">
                    <div>
                      <p className="text-[11px] uppercase tracking-wider font-semibold text-[#5A60B8]">
                        ORLIVA {codAdvanceMethodLabel} Number (Advance Delivery Charge)
                      </p>
                      <p className="font-mono text-2xl font-bold text-[#232745] tracking-wide mt-1">
                        {codAdvanceReceivingNumber}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(codAdvanceReceivingNumber);
                        setCopiedNumber(true);
                        setTimeout(() => setCopiedNumber(false), 2000);
                        pushToast(`${codAdvanceMethodLabel} number copied to clipboard.`, 'info');
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#232745] text-white text-xs font-semibold rounded-lg hover:bg-[#161930] transition-colors shrink-0"
                    >
                      {copiedNumber ? <Check className="w-3.5 h-3.5 text-[#D9D6F7]" /> : <Copy className="w-3.5 h-3.5 text-[#D9D6F7]" />}
                      <span>{copiedNumber ? 'Copied' : 'Copy Number'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-[#F9F7FE] border border-[#232745]/10">
                      <p className="text-[#4B506B]/60">Full Order Amount</p>
                      <p className="font-mono text-base font-bold text-[#232745] mt-0.5 tabular-nums">
                        {formatBDT(pricing.totalAmount, language)}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200">
                      <p className="text-emerald-900/75 font-medium">Required Advance Charge</p>
                      <p className="font-mono text-base font-bold text-emerald-800 mt-0.5 tabular-nums">
                        {formatBDT(pricing.deliveryCharge, language)}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-[#F9F7FE] border border-[#232745]/10">
                      <p className="text-[#4B506B]/60">Remaining COD (On Delivery)</p>
                      <p className="font-mono text-base font-bold text-[#232745] mt-0.5 tabular-nums">
                        {formatBDT(remainingCodAmount, language)}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-[#4B506B]/85 leading-relaxed">
                    {storeSettings.codAdvanceInstruction ||
                      `Please send the exact advance delivery charge (${formatBDT(pricing.deliveryCharge, language)}) to our ${codAdvanceMethodLabel} number using Send Money, then enter your Sender Number, Transaction ID (TrxID), and Amount below. The remaining ${formatBDT(remainingCodAmount, language)} will be collected in cash upon delivery.`}
                  </p>
                </div>

                <div className="space-y-4 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="cod-adv-sender" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                        1. Sender Mobile Number (11-digit {codAdvanceMethodLabel} Number) *
                      </label>
                      <input
                        id="cod-adv-sender"
                        type="tel"
                        value={senderNumber}
                        onChange={(e) => setSenderNumber(e.target.value)}
                        placeholder="017XXXXXXXX"
                        className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-[#232745]/25 rounded-lg focus:outline-none focus:border-[#232745]"
                      />
                    </div>

                    <div>
                      <label htmlFor="cod-adv-trxid" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                        2. Transaction ID (TrxID) *
                      </label>
                      <input
                        id="cod-adv-trxid"
                        type="text"
                        value={transactionId}
                        onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                        placeholder="e.g. 9G8H7F6E5D"
                        className="w-full px-3.5 py-2.5 text-sm font-mono uppercase bg-white border border-[#232745]/25 rounded-lg focus:outline-none focus:border-[#232745]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="cod-adv-amount" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                      3. Exact Advance Amount Sent (BDT) *
                    </label>
                    <input
                      id="cod-adv-amount"
                      type="number"
                      min={1}
                      step="1"
                      value={advanceAmountInput}
                      onChange={(e) => setAdvanceAmountInput(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-[#232745]/25 rounded-lg focus:outline-none focus:border-[#232745]"
                    />
                    <p className="text-[11px] text-[#4B506B]/65 mt-1">
                      Must match the required advance delivery charge:{' '}
                      <strong className="font-mono">{formatBDT(pricing.deliveryCharge, language)}</strong>{' '}
                      (Remaining COD: <strong className="font-mono">{formatBDT(remainingCodAmount, language)}</strong>)
                    </p>
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-[#232745] cursor-pointer pt-1 bg-white p-3 rounded-xl border border-[#232745]/15">
                    <input
                      type="checkbox"
                      id="cod-advance-ack"
                      className="mt-0.5 rounded border-[#232745]/30 accent-[#232745]"
                    />
                    <span>
                      I confirm I have sent the advance delivery charge of{' '}
                      <strong>{formatBDT(pricing.deliveryCharge, language)}</strong> to the {codAdvanceMethodLabel}{' '}
                      number above. I understand the remaining{' '}
                      <strong>{formatBDT(remainingCodAmount, language)}</strong> will be collected in cash upon
                      delivery.
                    </span>
                  </label>
                </div>
              </div>
            )}

            {/* bKash / Nagad Manual Payment Instructions & Submission Form */}
            {isManualMobileMethod && activeManualConfig && (
              <div className="rounded-2xl border border-[#6268BF]/50 bg-[#F9F7FE]/80 p-5 sm:p-6 space-y-5">
                {!manualReceivingConfigured ? (
                  <div
                    role="status"
                    className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2.5"
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">
                        ORLIVA {methodDisplayLabel} Receiving Account Not Configured Yet
                      </p>
                      <p className="mt-1 leading-relaxed">
                        The Super Admin has not configured an active {methodDisplayLabel} receiving number in{' '}
                        <strong>Admin Dashboard → Settings → Payment Methods</strong>. ORLIVA never uses hardcoded
                        accounts. Please select <strong>Cash on Delivery</strong> or retry once configured.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Receiving Account Card */}
                    <div className="bg-white rounded-xl border border-[#232745]/12 p-4 sm:p-5 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-[#232745]/10">
                        <div>
                          <p className="text-[11px] uppercase tracking-wider font-semibold text-[#5A60B8]">
                            ORLIVA Receiving {methodDisplayLabel} Number ({formatAccountTypeLabel(activeManualConfig.accountType)})
                          </p>
                          <p
                            data-testid="receiving-payment-number"
                            className="font-mono text-2xl font-bold text-[#232745] tracking-wide mt-1"
                          >
                            {activeManualConfig.receivingNumber}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyReceivingNumber}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#232745] text-white text-xs font-semibold rounded-lg hover:bg-[#161930] transition-colors shrink-0"
                        >
                          {copiedNumber ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#D9D6F7]" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 text-[#D9D6F7]" />
                              <span>Copy Number</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div className="p-3 rounded-lg bg-[#F9F7FE] border border-[#232745]/10">
                          <p className="text-[#4B506B]/60">Total Payable Amount</p>
                          <p className="font-mono text-base font-bold text-[#232745] mt-0.5 tabular-nums">
                            {formatBDT(pricing.totalAmount, language)}
                          </p>
                        </div>
                        <div className="p-3 rounded-lg bg-[#F9F7FE] border border-[#232745]/10">
                          <p className="text-[#4B506B]/60">Order Reference ID</p>
                          <p className="font-mono text-base font-bold text-[#232745] mt-0.5">{checkoutOrderRef}</p>
                        </div>
                      </div>

                      {transferHint && (
                        <div className="text-xs text-[#4B506B]/85 space-y-1.5">
                          <p className="font-semibold text-[#232745]">
                            Transfer Option: {transferHint.actionLabel}
                          </p>
                          <p className="leading-relaxed whitespace-pre-line">{activeManualConfig.instruction}</p>
                          {transferHint.complianceNotice && (
                            <p className="text-[11px] text-[#5A60B8] font-medium pt-1">
                              {transferHint.complianceNotice}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Zero PIN / OTP Policy */}
                    <div className="p-3.5 rounded-xl bg-white border border-emerald-800/20 text-xs text-[#232745] flex items-start gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <span>
                        <strong>Security Notice:</strong> Complete the transfer inside your official {methodDisplayLabel}{' '}
                        app. <strong>ORLIVA will NEVER ask for your {methodDisplayLabel} PIN or OTP.</strong>
                      </span>
                    </div>

                    {/* Payment Submission Form */}
                    <div className="space-y-4 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-serif text-lg font-semibold text-[#232745]">
                          Submit Payment Proof for Verification
                        </h3>
                        <span className="text-[11px] font-medium text-[#5A60B8]">All required fields *</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="pay-sender" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                            1. Sender Mobile Number *
                          </label>
                          <div className="relative">
                            <input
                              id="pay-sender"
                              type="tel"
                              required
                              value={senderNumber}
                              onChange={(e) => setSenderNumber(e.target.value)}
                              placeholder="017XXXXXXXX"
                              className={`w-full px-3.5 py-2.5 text-sm font-mono bg-white border rounded-lg focus:outline-none ${
                                senderNumber.length >= 4 && !senderLooksValid
                                  ? 'border-amber-600 focus:border-amber-700'
                                  : 'border-[#232745]/25 focus:border-[#232745]'
                              }`}
                            />
                            {senderLooksValid && (
                              <Check className="w-4 h-4 text-emerald-700 absolute right-3 top-1/2 -translate-y-1/2" />
                            )}
                          </div>
                        </div>

                        <div>
                          <label htmlFor="pay-trxid" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                            2. Transaction ID (TrxID) *
                          </label>
                          <input
                            id="pay-trxid"
                            type="text"
                            required
                            value={transactionId}
                            onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                            placeholder="e.g., BKH89A72Q1"
                            className="w-full px-3.5 py-2.5 text-sm font-mono uppercase bg-white border border-[#232745]/25 rounded-lg focus:outline-none focus:border-[#232745]"
                          />
                        </div>

                        <div>
                          <label htmlFor="pay-amount" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                            3. Exact Amount Sent (BDT) *
                          </label>
                          <input
                            id="pay-amount"
                            type="number"
                            required
                            min={1}
                            step="1"
                            value={submittedAmountInput}
                            onChange={(e) => setSubmittedAmountInput(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-[#232745]/25 rounded-lg focus:outline-none focus:border-[#232745]"
                          />
                          <p className="text-[11px] text-[#4B506B]/60 mt-1">
                            Must match exact order total: <strong className="font-mono">৳{pricing.totalAmount}</strong>
                          </p>
                        </div>

                        <div>
                          <label htmlFor="pay-method-readonly" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                            4. Payment Method
                          </label>
                          <input
                            id="pay-method-readonly"
                            type="text"
                            readOnly
                            value={methodDisplayLabel}
                            className="w-full px-3.5 py-2.5 text-sm font-medium bg-[#F3EFFB]/60 text-[#232745] border border-[#232745]/15 rounded-lg"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label htmlFor="pay-order-readonly" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                            5. Order ID / Reference
                          </label>
                          <input
                            id="pay-order-readonly"
                            type="text"
                            readOnly
                            value={checkoutOrderRef}
                            className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold bg-[#F3EFFB]/60 text-[#232745] border border-[#232745]/15 rounded-lg"
                          />
                        </div>

                        {/* Optional Payment Screenshot Upload */}
                        <div className="sm:col-span-2">
                          <label htmlFor="pay-screenshot" className="block text-xs font-medium text-[#4B506B]/80 mb-1.5">
                            Payment Screenshot (Optional — PNG, JPEG, WebP up to 2 MB)
                          </label>
                          <div className="flex flex-wrap items-center gap-3">
                            <label
                              htmlFor="pay-screenshot"
                              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-dashed border-[#232745]/35 bg-white text-xs font-medium text-[#232745] hover:border-[#232745] cursor-pointer transition-colors"
                            >
                              <Upload className="w-3.5 h-3.5 text-[#5A60B8]" />
                              <span>
                                {uploadingScreenshot
                                  ? 'Uploading screenshot...'
                                  : screenshotUrl
                                    ? 'Replace Screenshot'
                                    : 'Upload Screenshot'}
                              </span>
                              <input
                                id="pay-screenshot"
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                onChange={handleScreenshotSelect}
                                className="sr-only"
                              />
                            </label>

                            {screenshotUrl && (
                              <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-white border border-[#232745]/15 text-xs">
                                <ImageIcon className="w-4 h-4 text-emerald-700" />
                                <span className="truncate max-w-[180px] text-[#232745] font-medium">
                                  {screenshotName || 'screenshot attached'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setScreenshotUrl('');
                                    setScreenshotName('');
                                  }}
                                  aria-label="Remove screenshot"
                                  className="text-[#4B506B]/50 hover:text-red-700"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {isAutomaticMerchantMethod && (
              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Official {methodDisplayLabel} — Server-Side Verification</p>
                  <p className="mt-0.5 leading-relaxed">
                    You will be redirected to the official secure payment gateway to complete{' '}
                    <strong className="font-mono">{formatBDT(pricing.totalAmount, language)}</strong>. Your order is
                    confirmed automatically only after official server-side transaction verification.
                  </p>
                </div>
              </div>
            )}

            {paymentMethod === 'cod' && (
              <div className="p-3.5 rounded-xl bg-[#F9F7FE] border border-[#232745]/10 text-xs text-[#4B506B]/75 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#5A60B8] shrink-0 mt-0.5" />
                <span>
                  <strong>Cash on Delivery:</strong> Order is recorded as <strong>UNPAID / COD PENDING</strong> until
                  our courier collects cash upon parcel handover.
                </span>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || uploadingScreenshot || (isManualMobileMethod && !manualReceivingConfigured)}
            className="w-full py-4 px-6 bg-[#232745] text-white text-sm font-semibold rounded-xl hover:bg-[#161930] active:scale-[0.99] transition-all disabled:opacity-50 inline-flex items-center justify-center gap-2 shadow-[0_10px_24px_rgba(35,39,69,0.18)]"
          >
            <Lock className="w-4 h-4 text-[#D9D6F7]" />
            <span>
              {submitting
                ? isManualMobileMethod
                  ? 'Submitting Payment for Verification...'
                  : isAutomaticMerchantMethod
                    ? `Connecting to ${methodDisplayLabel}...`
                    : 'Confirming COD Order...'
                : isManualMobileMethod
                  ? 'SUBMIT PAYMENT FOR VERIFICATION'
                  : isAutomaticMerchantMethod
                    ? `PAY SECURELY WITH ${methodDisplayLabel.toUpperCase()} — ${formatBDT(pricing.totalAmount, language)}`
                    : `${t.placeOrder} (Cash on Delivery) — ${formatBDT(pricing.totalAmount, language)}`}
            </span>
          </button>
        </form>

        {/* Sticky Order Summary */}
        <aside className="lg:col-span-5 lg:sticky lg:top-24 space-y-6">
          <div className="bg-white rounded-2xl border border-[#232745]/10 p-6 sm:p-7 space-y-5 shadow-[0_10px_32px_rgba(35,39,69,0.04)]">
            <div className="flex items-baseline justify-between">
              <h2 className="font-serif text-2xl font-semibold text-[#232745]">{t.orderSummary}</h2>
              <span className="text-xs text-[#4B506B]/60 tabular-nums">
                {orderItems.reduce((s, i) => s + i.quantity, 0)} {language === 'bn' ? 'টি পণ্য' : 'items'}
              </span>
            </div>

            <div className="space-y-3.5 max-h-72 overflow-y-auto pr-1">
              {orderItems.map((item) => {
                const localizedName = getLocalizedOrderItemName(item, language, products);
                return (
                <div key={item.productId} className="flex items-center gap-3.5 pb-3.5 border-b border-[#232745]/8">
                  <img
                    src={item.imageUrl}
                    alt={localizedName}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-xl object-cover bg-[#F3EFFB] border border-[#232745]/8 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-[#232745] truncate">{localizedName}</p>
                    <p className="text-xs text-[#4B506B]/60 tabular-nums mt-0.5">
                      Qty {item.quantity} × {formatBDT(item.unitPrice, language)}
                    </p>
                  </div>
                  <span className="text-sm font-semibold tabular-nums text-[#232745] shrink-0">
                    {formatBDT(item.lineTotal, language)}
                  </span>
                </div>
                );
              })}
            </div>

            {/* Coupon Code + One-Click Promo Offers */}
            <div className="pt-1 space-y-2.5">
              <label htmlFor="coupon-input" className="block text-xs font-medium text-[#4B506B]/75">
                Promo / Coupon Code
              </label>
              <div className="flex gap-2">
                <input
                  id="coupon-input"
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  placeholder="Enter code"
                  className="flex-1 px-3 py-2 text-sm font-mono uppercase bg-[#F9F7FE] border border-[#232745]/20 rounded-lg focus:outline-none focus:border-[#232745]"
                />
                <button
                  type="button"
                  onClick={handleApplyCoupon}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#232745] text-white text-xs font-semibold rounded-lg hover:bg-[#161930] transition-colors"
                >
                  <Tag className="w-3.5 h-3.5 text-[#D9D6F7]" />
                  <span>Apply</span>
                </button>
              </div>

              {activePromoSuggestions.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#4B506B]/65">
                  <span>Available offers:</span>
                  {activePromoSuggestions.map((c) => {
                    const isApplied = appliedCouponCode.toUpperCase() === c.code.toUpperCase();
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => (isApplied ? handleRemoveCoupon() : applyCouponByCode(c.code))}
                        className={`font-mono font-semibold underline-offset-2 transition-colors ${
                          isApplied
                            ? 'text-emerald-800 underline'
                            : 'text-[#5A60B8] hover:text-[#232745] hover:underline'
                        }`}
                      >
                        {c.code}
                      </button>
                    );
                  })}
                </div>
              )}

              {(couponFeedback || pricing.couponError) && (
                <p className="text-xs text-red-700">{couponFeedback || pricing.couponError}</p>
              )}
              {pricing.appliedCouponCode && (
                <div className="flex items-center justify-between text-xs text-emerald-800 bg-emerald-50 border border-emerald-800/15 rounded-lg px-3 py-2">
                  <span>
                    Promo <strong className="font-mono">{pricing.appliedCouponCode}</strong> applied
                  </span>
                  <button
                    type="button"
                    onClick={handleRemoveCoupon}
                    aria-label="Remove promo code"
                    className="p-0.5 hover:text-red-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Automatic Totals */}
            <div className="space-y-2.5 pt-4 border-t border-[#232745]/12 text-sm tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#4B506B]/70">{t.subtotal}</span>
                <span>{formatBDT(pricing.subtotal, language)}</span>
              </div>
              {pricing.discount > 0 && (
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>{t.discount}</span>
                  <span>-{formatBDT(pricing.discount, language)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[#4B506B]/70">{t.deliveryCharge}</span>
                <span className={pricing.deliveryCharge === 0 ? 'text-emerald-700 font-medium' : ''}>
                  {pricing.deliveryCharge === 0 ? 'Complimentary' : formatBDT(pricing.deliveryCharge, language)}
                </span>
              </div>
              <div className="flex justify-between text-xl font-semibold text-[#232745] pt-3 border-t border-[#232745]/12">
                <span>{t.totalPayable}</span>
                <span>{formatBDT(pricing.totalAmount, language)}</span>
              </div>
            </div>

            <div className="p-4 bg-[#F9F7FE] rounded-xl border border-[#232745]/8 text-xs text-[#4B506B]/75 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#5A60B8] shrink-0 mt-0.5" />
              <span>
                Every unit ships with a unique ORLIVA serial seal. Returning mobile numbers automatically link to your
                loyalty profile.
              </span>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
};
