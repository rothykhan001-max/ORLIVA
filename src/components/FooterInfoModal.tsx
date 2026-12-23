import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Clock, Mail, MapPin, Package, Phone, ShieldCheck, Truck, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { getOrderRemainingCodAmount } from '../utils/manualPaymentEngine';
import type { Order } from '../types/orliva';

export const FooterInfoModal: React.FC = () => {
  const { route, navigate, storeSettings, orders } = useStore();
  const cleanPath = route.split('?')[0];

  const isInfoRoute = ['/privacy', '/contact', '/shipping', '/tracking', '/cod'].includes(cleanPath);

  const [trackQuery, setTrackQuery] = useState('');
  const [trackedOrder, setTrackedOrder] = useState<
    Order | { notFound: true; query: string } | null
  >(null);
  const [trackingSearched, setTrackingSearched] = useState(false);

  if (!isInfoRoute) return null;

  const handleClose = () => {
    navigate('/');
  };

  const handleTrackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = trackQuery.trim();
    if (!q) return;
    setTrackingSearched(true);
    const qLower = q.toLowerCase();
    const digitsOnly = q.replace(/\D/g, '');
    const found = orders.find((o) => {
      const orderPhoneDigits = (o.phone || '').replace(/\D/g, '');
      return (
        o.orderNumber.toLowerCase() === qLower ||
        o.courierTrackingId?.toLowerCase() === qLower ||
        (digitsOnly.length >= 6 && orderPhoneDigits.includes(digitsOnly))
      );
    });
    setTrackedOrder(found || { notFound: true, query: q });
  };

  const getTitle = () => {
    switch (cleanPath) {
      case '/privacy':
        return 'Privacy Policy & Data Security';
      case '/contact':
        return 'Contact ORLIVA Support';
      case '/shipping':
        return 'Shipping & Nationwide Delivery';
      case '/tracking':
        return 'Order Tracking & Shipment Status';
      case '/cod':
        return 'Cash on Delivery (COD) Policy';
      default:
        return 'ORLIVA Client Services';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto no-print"
      role="dialog"
      aria-modal="true"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 16 }}
        className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-8 space-y-6 border border-[#DFC784]/40 shadow-[0_25px_60px_rgba(18,59,37,0.2)] text-neutral-800 relative my-8 max-h-[90vh] overflow-y-auto"
      >
        {/* Close button */}
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-5 right-5 w-9 h-9 rounded-full bg-neutral-100 hover:bg-neutral-200 flex items-center justify-center text-neutral-700 transition-colors"
          aria-label="Close dialog"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 border-b border-neutral-100 pb-4 pr-10">
          <div className="w-10 h-10 rounded-2xl bg-[#123B25] text-[#DFC784] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-serif text-2xl font-semibold text-[#123B25]">{getTitle()}</h2>
            <p className="text-xs text-neutral-500 mt-0.5">ORLIVA Client Services · Official Information</p>
          </div>
        </div>

        {/* Content Body based on route */}
        <div className="space-y-4 text-xs sm:text-sm text-neutral-600 leading-relaxed">
          {cleanPath === '/privacy' && (
            <div className="space-y-3">
              {storeSettings.privacyPolicyContent?.trim() ? (
                storeSettings.privacyPolicyContent
                  .trim()
                  .split(/\n{2,}/)
                  .map((paragraph, idx) => (
                    <p key={idx} className="whitespace-pre-line">
                      {paragraph.trim()}
                    </p>
                  ))
              ) : (
                <>
                  <p>
                    At <strong>ORLIVA</strong>, we deeply respect your privacy and are committed to protecting your personal information. This Privacy Policy outlines how we collect, use, and safeguard your data when you visit our website or place an order.
                  </p>
                  <h4 className="font-semibold text-neutral-900 pt-1">1. Information We Collect</h4>
                  <p>
                    We collect your name, delivery address, phone number, and email when you place an order or create an account to facilitate nationwide courier delivery and customer support.
                  </p>
                  <h4 className="font-semibold text-neutral-900 pt-1">2. Secure Payment Processing</h4>
                  <p>
                    All online payments via bKash, Nagad, and SSLCommerz are processed through secure, tokenized API gateways. We never store your PIN or full credit card credentials on our servers.
                  </p>
                  <h4 className="font-semibold text-neutral-900 pt-1">3. Data Usage &amp; Confidentiality</h4>
                  <p>
                    Your contact details are used strictly for order fulfillment, courier dispatch updates, and occasional curated skincare recommendations. We never sell or share your data with third-party advertisers.
                  </p>
                </>
              )}
            </div>
          )}

          {cleanPath === '/contact' && (
            <div className="space-y-4">
              <p>
                Our skincare experts and support team are available 24/7 to help you choose the right products, check your order status, or assist with delivery inquiries.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div className="p-4 rounded-2xl bg-[#FAF7F0] border border-[#DFC784]/40 space-y-2">
                  <div className="flex items-center gap-2 text-[#123B25] font-semibold text-xs uppercase tracking-wider">
                    <Phone className="w-4 h-4 text-[#8C6D1F]" />
                    <span>WhatsApp &amp; Phone</span>
                  </div>
                  <p className="text-xs font-mono font-medium text-neutral-800">
                    {storeSettings.whatsapp || '+880 1332-324447'}
                  </p>
                  <a
                    href={`https://wa.me/${(storeSettings.whatsapp || '+8801332324447').replace(/[^\d+]/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:underline pt-1"
                  >
                    <span>Start WhatsApp Chat</span>
                  </a>
                </div>

                <div className="p-4 rounded-2xl bg-[#FAF7F0] border border-[#DFC784]/40 space-y-2">
                  <div className="flex items-center gap-2 text-[#123B25] font-semibold text-xs uppercase tracking-wider">
                    <Mail className="w-4 h-4 text-[#8C6D1F]" />
                    <span>Support Email</span>
                  </div>
                  <p className="text-xs font-mono font-medium text-neutral-800">
                    {storeSettings.supportEmail || 'support@orliva.bd'}
                  </p>
                  <a
                    href={`mailto:${storeSettings.supportEmail || 'support@orliva.bd'}`}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#123B25] hover:underline pt-1"
                  >
                    <span>Send Email Message</span>
                  </a>
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200 text-xs text-neutral-600 flex items-start gap-3">
                <MapPin className="w-4 h-4 text-[#123B25] shrink-0 mt-0.5" />
                <div>
                  <strong className="text-neutral-900 block mb-0.5">Corporate Office &amp; Warehouse</strong>
                  <span>
                    {storeSettings.addressLine1 || 'Mouchak'}, {storeSettings.city || 'Dhaka'}{' '}
                    {storeSettings.postalCode || '1217'}, {storeSettings.country || 'Bangladesh'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {cleanPath === '/shipping' && (
            <div className="space-y-3">
              <p>
                ORLIVA provides fast, reliable nationwide courier delivery across all 64 districts of Bangladesh in partnership with leading couriers (Pathao, Steadfast, REDX, and Paperfly).
              </p>
              <h4 className="font-semibold text-neutral-900 pt-1">Delivery Timelines</h4>
              <ul className="list-disc pl-5 space-y-1.5 text-xs text-neutral-600">
                <li><strong>Dhaka Metro / City:</strong> 24 to 48 hours after order confirmation.</li>
                <li><strong>Outside Dhaka / Divisional Hubs:</strong> 2 to 3 business days.</li>
                <li><strong>Remote Upazilas:</strong> 3 to 5 business days.</li>
              </ul>
              <h4 className="font-semibold text-neutral-900 pt-1">Shipping Charges</h4>
              <p>
                Standard delivery is ৳{storeSettings.insideDhakaDeliveryCharge ?? 70} inside Dhaka, ৳
                {storeSettings.outsideDhakaDeliveryCharge ?? 130} outside Dhaka, and ৳
                {storeSettings.expressDhakaDeliveryCharge ?? 140} for Express Dhaka delivery.
                {(storeSettings.freeDeliveryThreshold ?? 5000) > 0
                  ? ` Enjoy complimentary standard delivery on orders above ৳${(
                      storeSettings.freeDeliveryThreshold ?? 5000
                    ).toLocaleString()}!`
                  : ''}
              </p>
            </div>
          )}

          {cleanPath === '/cod' && (
            <div className="space-y-3">
              <p>
                Shop with 100% peace of mind using our secure <strong>Cash on Delivery (COD)</strong> service across Bangladesh.
              </p>
              <h4 className="font-semibold text-neutral-900 pt-1">How COD Works at ORLIVA</h4>
              <ol className="list-decimal pl-5 space-y-1.5 text-xs text-neutral-600">
                <li>Place your order online by selecting <strong>Cash on Delivery</strong> at checkout.</li>
                <li>Our support team confirms your order via phone call or SMS.</li>
                <li>Your products are securely packed and dispatched with our trusted courier partners.</li>
                <li>Inspect your parcel upon delivery, pay the exact invoice amount in cash to the delivery agent, and enjoy your genuine skincare products!</li>
              </ol>
            </div>
          )}

          {cleanPath === '/tracking' && (
            <div className="space-y-4">
              <p>
                Enter your ORLIVA Order Number (e.g., <code className="font-mono bg-neutral-100 px-1 py-0.5 rounded">ORD-...</code>), phone number, or courier tracking code below to check your live shipment status:
              </p>
              <form onSubmit={handleTrackSubmit} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={trackQuery}
                  onChange={(e) => setTrackQuery(e.target.value)}
                  placeholder="Enter Order # or Phone (e.g. ORD-179...)"
                  className="flex-1 px-4 py-2.5 text-xs border border-neutral-300 rounded-xl focus:outline-none focus:border-[#123B25]"
                />
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-xl hover:bg-[#0B2618] whitespace-nowrap"
                >
                  Track Parcel
                </button>
              </form>

              {trackingSearched && trackedOrder && (
                <div className="mt-4 p-4 rounded-2xl bg-[#FAF7F0] border border-[#DFC784]/60 space-y-3">
                  {'notFound' in trackedOrder ? (
                    <p className="text-xs text-amber-900 font-medium">
                      No matching order or shipment found for &ldquo;{trackedOrder.query}&rdquo;. Please verify your order number or contact support.
                    </p>
                  ) : (
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between border-b border-neutral-200 pb-2">
                        <span className="font-mono font-semibold text-[#123B25]">
                          Order #{trackedOrder.orderNumber}
                        </span>
                        <span className="uppercase px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">
                          {trackedOrder.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-neutral-600">
                        <div>Customer: {trackedOrder.customerName}</div>
                        <div>Destination: {trackedOrder.district}</div>
                        <div>Total: ৳{trackedOrder.totalAmount.toLocaleString()}</div>
                        <div>
                          Payment: <span className="uppercase font-medium">{trackedOrder.paymentStatus.replace(/_/g, ' ')}</span>
                        </div>
                        {trackedOrder.paymentStatus === 'partially_paid' && (
                          <div className="col-span-2 text-emerald-800 font-medium">
                            Advance Paid: ৳{(trackedOrder.advancePaidAmount ?? 0).toLocaleString()} · Remaining COD: ৳
                            {getOrderRemainingCodAmount(trackedOrder).toLocaleString()}
                          </div>
                        )}
                      </div>
                      {trackedOrder.courierTrackingId && (
                        <div className="pt-1 font-mono text-[11px] text-neutral-700">
                          Tracking ID: <strong>{trackedOrder.courierTrackingId}</strong> ({trackedOrder.courierStatus || 'Dispatched'})
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-neutral-100">
          <button
            type="button"
            onClick={handleClose}
            className="px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-xl hover:bg-[#0B2618]"
          >
            Close &amp; Return to Shop
          </button>
        </div>
      </motion.div>
    </div>
  );
};
