import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { WebsiteFaqItem } from '../types/orliva';

export type CmsPageKey = 'about' | 'privacy' | 'terms' | 'refund_policy' | 'faq';

interface CmsContentPageProps {
  pageKey: CmsPageKey;
}

const DEFAULT_ABOUT_US = `ORLIVA is Bangladesh's dedicated beauty & botanical skincare destination, committed to bringing 100% authentic, batch-traceable formulations straight from verified international and clinical maisons to your doorstep.

Every bottle dispatched from ORLIVA carries an individual serial & QR authentication seal so customers can verify genuineness before first use.`;

const DEFAULT_PRIVACY = `At ORLIVA, we respect your privacy and protect every personal detail you share with us.

1. Information Collection: We collect only the contact, delivery address, and order details necessary to fulfill orders and provide verification & support.
2. Payment Confidentiality: We never ask for or store your bKash/Nagad PIN or OTP. All payment submissions are securely verified by authorized staff.
3. Data Protection: Your information is never sold or shared with unauthorized third parties.`;

const DEFAULT_TERMS = `Welcome to ORLIVA. By browsing or placing an order through our storefront, you agree to the following terms:

1. Product Authenticity: All products listed are verified authentic and covered by our serial batch registry.
2. Pricing & Promotions: All prices are listed in Bangladeshi Taka (BDT). Coupons and flash offers apply according to active campaign rules.
3. Delivery & COD Policy: Nationwide courier delivery operates across all 64 districts of Bangladesh.`;

const DEFAULT_REFUND = `ORLIVA Return & Refund Guarantee:

1. Eligibility: Unopened, sealed products in original packaging may be requested for return or exchange within 7 days of delivery.
2. Damaged or Wrong Item: If you receive an incorrect or transit-damaged product, contact us within 48 hours with unboxing evidence for a priority replacement or full refund.
3. Refund Timeline: Approved refunds via bKash, Nagad, or bank transfer are settled within 3–5 business days.`;

const DEFAULT_FAQS: WebsiteFaqItem[] = [
  {
    id: 'faq-1',
    question: 'Are all ORLIVA skincare & beauty products 100% authentic?',
    answer:
      'Yes. Every product sold by ORLIVA carries an individual serial & QR verification seal that you can authenticate at /verify-product before opening.',
    enabled: true,
    displayOrder: 1,
  },
  {
    id: 'faq-2',
    question: 'How long does delivery take across Bangladesh?',
    answer:
      'Inside Dhaka Metro delivery typically arrives within 24–48 hours. Nationwide deliveries across all 64 districts take 2–4 business days.',
    enabled: true,
    displayOrder: 2,
  },
  {
    id: 'faq-3',
    question: 'Which payment methods do you support?',
    answer:
      'We accept Cash on Delivery (with advance delivery confirmation), bKash, Nagad, and online payment methods.',
    enabled: true,
    displayOrder: 3,
  },
];

const CMS_LINKS: Array<{ key: CmsPageKey; label: string; path: string }> = [
  { key: 'about', label: 'About Us', path: '/about' },
  { key: 'privacy', label: 'Privacy Policy', path: '/privacy-policy' },
  { key: 'terms', label: 'Terms & Conditions', path: '/terms' },
  { key: 'refund_policy', label: 'Return & Refund Policy', path: '/refund-policy' },
  { key: 'faq', label: 'Frequently Asked Questions', path: '/faq' },
];

export const CmsContentPage: React.FC<CmsContentPageProps> = ({ pageKey }) => {
  const { storeSettings, navigate, language } = useStore();
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);

  const meta = useMemo(() => {
    switch (pageKey) {
      case 'about':
        return {
          eyebrow: `${storeSettings.brandName || 'ORLIVA'} Maison`,
          title: language === 'bn' ? 'আমাদের সম্পর্কে' : 'About ORLIVA',
          content: storeSettings.aboutUsContent?.trim() || DEFAULT_ABOUT_US,
        };
      case 'privacy':
        return {
          eyebrow: 'Legal & Privacy',
          title: language === 'bn' ? 'প্রাইভেসি পলিসি' : 'Privacy Policy',
          content: storeSettings.privacyPolicyContent?.trim() || DEFAULT_PRIVACY,
        };
      case 'terms':
        return {
          eyebrow: 'Client Terms',
          title: language === 'bn' ? 'শর্তাবলী' : 'Terms & Conditions',
          content: storeSettings.termsContent?.trim() || DEFAULT_TERMS,
        };
      case 'refund_policy':
        return {
          eyebrow: 'Client Care Guarantee',
          title: language === 'bn' ? 'রিটার্ন ও রিফান্ড নীতি' : 'Return & Refund Policy',
          content: storeSettings.refundPolicyContent?.trim() || DEFAULT_REFUND,
        };
      case 'faq':
        return {
          eyebrow: 'Help Center',
          title: language === 'bn' ? 'সচরাচর জিজ্ঞাসিত প্রশ্ন' : 'Frequently Asked Questions',
          content: '',
        };
    }
  }, [pageKey, storeSettings, language]);

  const faqs = useMemo(() => {
    const source =
      storeSettings.websiteFaqs && storeSettings.websiteFaqs.length > 0
        ? storeSettings.websiteFaqs
        : DEFAULT_FAQS;
    return [...source]
      .filter((f) => f.enabled)
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }, [storeSettings.websiteFaqs]);

  const paragraphs = meta.content
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-14">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-[#737894] mb-6">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-1.5 text-[#1B1E32] hover:text-[#5A60B8] font-medium transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{language === 'bn' ? 'হোম' : 'Home'}</span>
        </button>
        <ChevronRight className="w-3.5 h-3.5 text-[#B4B8CC]" />
        <span className="text-[#1B1E32] font-medium">{meta.title}</span>
      </nav>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Main Editorial Article */}
        <article className="lg:col-span-8 bg-white rounded-3xl border border-[#ECE7F7] p-6 sm:p-10 shadow-[0_12px_32px_rgba(35,39,69,0.04)] space-y-6">
          <header className="pb-5 border-b border-[#EFEBF8] space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#5A60B8]">
              {meta.eyebrow}
            </p>
            <h1
              className="font-serif text-3xl sm:text-4xl font-semibold text-[#1B1E32]"
              style={{ textWrap: 'balance' }}
            >
              {meta.title}
            </h1>
          </header>

          {pageKey === 'faq' ? (
            <div className="space-y-3">
              {faqs.map((faq) => {
                const isOpen = openFaqId === faq.id;
                return (
                  <div
                    key={faq.id}
                    className="rounded-2xl border border-[#ECE7F7] bg-[#FBF9FE] overflow-hidden"
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                      className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 hover:bg-[#F3EFFB] transition-colors"
                    >
                      <span className="font-medium text-sm sm:text-base text-[#1B1E32]">
                        {faq.question}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#5A60B8] shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-4 pt-2 text-sm text-[#4B506B] leading-relaxed border-t border-[#ECE7F7]">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-4 text-sm sm:text-[15px] text-[#4B506B] leading-relaxed">
              {paragraphs.map((para, idx) => (
                <p key={idx} className="whitespace-pre-line">
                  {para}
                </p>
              ))}
            </div>
          )}

          <div className="pt-5 border-t border-[#EFEBF8] flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/shop')}
              className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#232745] text-white text-xs sm:text-sm font-medium rounded-full hover:bg-[#161930] transition-colors"
            >
              <span>{language === 'bn' ? 'ক্যাটালগ দেখুন' : 'Explore Collection'}</span>
              <ArrowRight className="w-4 h-4 text-[#D9D6F7]" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/verify-product')}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#F4F1FA] text-[#1B1E32] text-xs sm:text-sm font-medium rounded-full hover:bg-[#EAE4F8] transition-colors"
            >
              <ShieldCheck className="w-4 h-4 text-[#6268BF]" />
              <span>{language === 'bn' ? 'পণ্য যাচাই করুন' : 'Verify Product'}</span>
            </button>
          </div>
        </article>

        {/* Sidebar Navigation & Contact Card */}
        <aside className="lg:col-span-4 space-y-5">
          <div className="bg-white rounded-3xl border border-[#ECE7F7] p-6 space-y-3">
            <h2 className="font-serif text-lg font-semibold text-[#1B1E32]">
              Client Information
            </h2>
            <nav aria-label="Information pages" className="space-y-1">
              {CMS_LINKS.map((link) => {
                const active = link.key === pageKey;
                return (
                  <button
                    key={link.key}
                    type="button"
                    onClick={() => navigate(link.path)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium transition-colors flex items-center justify-between ${
                      active
                        ? 'bg-[#232745] text-white'
                        : 'text-[#4B506B] hover:bg-[#F4F1FA] hover:text-[#1B1E32]'
                    }`}
                  >
                    <span>{link.label}</span>
                    <ChevronRight className="w-3.5 h-3.5 opacity-70" />
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="bg-[#F4F1FA] rounded-3xl border border-[#E7E1F6] p-6 space-y-3 text-xs text-[#4B506B]">
            <h3 className="font-serif text-base font-semibold text-[#1B1E32]">
              Need Direct Assistance?
            </h3>
            {storeSettings.phone && (
              <p className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-[#6268BF] shrink-0" />
                <a href={`tel:${storeSettings.phone}`} className="hover:text-[#1B1E32] font-medium">
                  {storeSettings.phone}
                </a>
              </p>
            )}
            {(storeSettings.supportEmail || storeSettings.businessGmail) && (
              <p className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-[#6268BF] shrink-0" />
                <a
                  href={`mailto:${storeSettings.supportEmail || storeSettings.businessGmail}`}
                  className="hover:text-[#1B1E32] font-medium truncate"
                >
                  {storeSettings.supportEmail || storeSettings.businessGmail}
                </a>
              </p>
            )}
            <p className="flex items-start gap-2">
              <MapPin className="w-4 h-4 text-[#6268BF] shrink-0 mt-0.5" />
              <span>
                {storeSettings.addressLine1 || 'Mouchak'}, {storeSettings.city || 'Dhaka'}{' '}
                {storeSettings.postalCode || '1217'}, {storeSettings.country || 'Bangladesh'}
              </span>
            </p>
          </div>
        </aside>
      </div>
    </main>
  );
};
