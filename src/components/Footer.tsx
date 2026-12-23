import React, { useState } from 'react';
import {
  Check,
  Facebook,
  Globe,
  Instagram,
  Linkedin,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
  Youtube,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { TRANSLATIONS } from '../data/i18n';
import { OrlivaLogo } from './OrlivaLogo';
import { AdminAccessModal } from './AdminAccessModal';

export const Footer: React.FC = () => {
  const { language, navigate, subscribeNewsletter, storeSettings } = useStore();
  const [email, setEmail] = useState('');
  const [subscribed, setSubscribed] = useState(false);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const t = TRANSLATIONS[language];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    subscribeNewsletter(email);
    setEmail('');
    setSubscribed(true);
  };

  const getSocialIcon = (platform: string) => {
    switch (platform) {
      case 'facebook':
        return <Facebook className="w-4 h-4" />;
      case 'instagram':
        return <Instagram className="w-4 h-4" />;
      case 'youtube':
        return <Youtube className="w-4 h-4" />;
      case 'linkedin':
        return <Linkedin className="w-4 h-4" />;
      case 'whatsapp':
        return <MessageCircle className="w-4 h-4" />;
      case 'tiktok':
        return (
          <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
            <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 0 0-.79-.05 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.33-6.34V8.69a8.18 8.18 0 0 0 4.78 1.52V6.74a4.85 4.85 0 0 1-1.01-.05Z" />
          </svg>
        );
      case 'pinterest':
        return (
          <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
            <path d="M12 2a10 10 0 0 0-3.64 19.31c-.1-.81-.19-2.06.04-2.95.21-.8 1.33-5.64 1.33-5.64s-.34-.68-.34-1.69c0-1.58.92-2.76 2.06-2.76.97 0 1.44.73 1.44 1.6 0 .97-.62 2.43-.94 3.78-.27 1.13.57 2.05 1.68 2.05 2.02 0 3.57-2.13 3.57-5.2 0-2.72-1.95-4.62-4.74-4.62-3.23 0-5.13 2.42-5.13 4.92 0 .98.38 2.02.85 2.59a.34.34 0 0 1 .08.33c-.09.36-.28 1.13-.32 1.29-.05.21-.17.25-.39.15-1.44-.67-2.34-2.78-2.34-4.47 0-3.64 2.64-6.98 7.62-6.98 4 0 7.11 2.85 7.11 6.66 0 3.97-2.5 7.17-5.98 7.17-1.17 0-2.27-.61-2.64-1.32l-.72 2.74c-.26 1-.96 2.25-1.43 3.01A10 10 0 1 0 12 2Z" />
          </svg>
        );
      default:
        return <Globe className="w-4 h-4" />;
    }
  };

  return (
    <footer className="bg-[#F2EFFA] text-[#1B1E32] mt-10 lg:mt-20 border-t border-[#E4DEF4] no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-20">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-8 lg:gap-10 pb-8 lg:pb-12 border-b border-[#DED6F2]">
          {/* Brand Column */}
          <div className="lg:col-span-4 space-y-4">
            <OrlivaLogo variant="dark" size="md" onSecretAdminTrigger={() => setAdminModalOpen(true)} />
            <p className="text-sm text-[#4B506B] leading-relaxed max-w-xs">
              {storeSettings.brandDescription || t.tagline}
            </p>
            <div className="space-y-2 text-xs text-[#4B506B]">
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-[#6268BF] shrink-0 mt-0.5" />
                <span>
                  {storeSettings.addressLine1 || 'Mouchak'}, {storeSettings.city || 'Dhaka'}{' '}
                  {storeSettings.postalCode || '1217'}, {storeSettings.country || 'Bangladesh'}
                </span>
              </div>
              {storeSettings.phoneEnabled !== false && (storeSettings.phone ?? '+880 1732-324447') && (
                <div className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-[#6268BF] shrink-0" />
                  <a
                    href={`tel:${storeSettings.phone ?? '+880 1732-324447'}`}
                    className="hover:text-[#1B1E32] hover:underline"
                  >
                    {storeSettings.phone ?? '+880 1732-324447'}
                  </a>
                </div>
              )}
              {storeSettings.businessGmailEnabled !== false && (storeSettings.businessGmail ?? 'rothykhan001@gmail.com') && (
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#6268BF] shrink-0" />
                  <a
                    href={`mailto:${storeSettings.businessGmail ?? 'rothykhan001@gmail.com'}`}
                    className="hover:text-[#1B1E32] hover:underline"
                  >
                    {storeSettings.businessGmail ?? 'rothykhan001@gmail.com'}
                  </a>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2.5 pt-2">
              {(storeSettings.socialLinks || [])
                .filter((s) => s.enabled && s.url)
                .sort((a, b) => a.displayOrder - b.displayOrder)
                .map((s) => (
                  <a
                    key={s.platform}
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`ORLIVA ${s.platform}`}
                    className="w-9 h-9 rounded-full bg-white border border-[#E2DBF4] flex items-center justify-center text-[#4B506B] hover:border-[#6268BF] hover:text-[#6268BF] transition-colors"
                  >
                    {getSocialIcon(s.platform)}
                  </a>
                ))}
            </div>
          </div>

          {/* Collections Column */}
          <div className="lg:col-span-2">
            <h3 className="font-serif text-lg font-semibold text-[#1B1E32] mb-4">
              {language === 'bn' ? 'কালেকশন' : 'Collections'}
            </h3>
            <ul className="space-y-2.5 text-sm text-[#4B506B]">
              {(() => {
                const defaultCollections = [
                  { id: 'col-1', name: 'Skincare', path: '/shop?category=Skincare', enabled: true, displayOrder: 1 },
                  { id: 'col-2', name: 'Serum & Toner', path: '/shop?category=Serum+%26+Toner', enabled: true, displayOrder: 2 },
                  { id: 'col-3', name: 'Moisturizer & Sunscreen', path: '/shop?category=Moisturizer+%26+Sunscreen', enabled: true, displayOrder: 3 },
                  { id: 'col-4', name: 'Haircare', path: '/shop?category=Haircare', enabled: true, displayOrder: 4 },
                  { id: 'col-5', name: 'Makeup & Cosmetics', path: '/shop?category=Makeup+%26+Cosmetics', enabled: true, displayOrder: 5 },
                ];
                const list = (storeSettings.collections && storeSettings.collections.length > 0)
                  ? storeSettings.collections
                  : defaultCollections;
                return list
                  .filter((c) => c.enabled)
                  .sort((a, b) => a.displayOrder - b.displayOrder)
                  .map((col) => (
                    <li key={col.id}>
                      <a
                        href={col.path}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(col.path);
                        }}
                        className="hover:text-[#5A60B8] transition-colors"
                      >
                        {col.name}
                      </a>
                    </li>
                  ));
              })()}
            </ul>
          </div>

          {/* Client Services Column */}
          <div className="lg:col-span-2">
            <h3 className="font-serif text-lg font-semibold text-[#1B1E32] mb-4">
              {language === 'bn' ? 'গ্রাহক সেবা' : 'Client Services'}
            </h3>
            <ul className="space-y-2.5 text-sm text-[#4B506B]">
              {(() => {
                const defaultClientServices = [
                  { id: 'srv-1', name: 'Privacy Policy', path: '/privacy', enabled: true, displayOrder: 1 },
                  { id: 'srv-2', name: 'Contact Us', path: '/contact', enabled: true, displayOrder: 2 },
                  { id: 'srv-3', name: 'Cash on Delivery', path: '/cod', enabled: true, displayOrder: 3 },
                  { id: 'srv-4', name: 'Shipping & Delivery', path: '/shipping', enabled: true, displayOrder: 4 },
                  { id: 'srv-5', name: 'Order Tracking', path: '/tracking', enabled: true, displayOrder: 5 },
                ];
                const list = (storeSettings.clientServices && storeSettings.clientServices.length > 0)
                  ? storeSettings.clientServices
                  : defaultClientServices;
                return list
                  .filter((s) => s.enabled)
                  .sort((a, b) => a.displayOrder - b.displayOrder)
                  .map((srv) => (
                    <li key={srv.id}>
                      <a
                        href={srv.path}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(srv.path);
                        }}
                        className="inline-flex items-center gap-1.5 hover:text-[#5A60B8] transition-colors"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-[#6268BF] shrink-0" />
                        <span>{srv.name}</span>
                      </a>
                    </li>
                  ));
              })()}
            </ul>
          </div>

          {/* Newsletter Column */}
          <div className="lg:col-span-4">
            <h3 className="font-serif text-lg font-semibold text-[#1B1E32] mb-2.5">
              {storeSettings.newsletterHeading || t.newsletterTitle}
            </h3>
            <p className="text-sm text-[#4B506B] mb-4 leading-relaxed">
              {storeSettings.newsletterSubtitle || t.newsletterSubtitle}
            </p>
            {subscribed ? (
              <div className="p-3.5 rounded-2xl bg-white border border-[#DCD5F2] text-xs text-[#232745] flex items-center gap-2">
                <Check className="w-4 h-4 text-[#6268BF] shrink-0" />
                <span>Welcome to the ORLIVA Journal. You&rsquo;re subscribed.</span>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex gap-2">
                <label htmlFor="footer-newsletter" className="sr-only">
                  Email address
                </label>
                <input
                  id="footer-newsletter"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={storeSettings.newsletterPlaceholder || 'you@example.com'}
                  className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-white border border-[#E2DBF4] text-sm text-[#1B1E32] placeholder:text-[#737894] focus:outline-none focus:border-[#6268BF]"
                />
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] transition-colors whitespace-nowrap shrink-0"
                >
                  {storeSettings.newsletterButtonText || t.subscribe}
                </button>
              </form>
            )}
          </div>
        </div>

        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#737894]">
          <p>
            © {storeSettings.copyrightYear || new Date().getFullYear()}{' '}
            {storeSettings.copyrightBrand || 'ORLIVA Cosmetics Bangladesh'}.{' '}
            {storeSettings.copyrightText || 'All rights reserved.'}
          </p>
          <p>
            {storeSettings.currencyDisplay || 'Currency: Bangladeshi Taka (BDT ৳)'} ·{' '}
            {storeSettings.paymentMethodsText || 'Cash on Delivery, bKash, Nagad & Online Cards'}
          </p>
        </div>
      </div>
      <AdminAccessModal isOpen={adminModalOpen} onClose={() => setAdminModalOpen(false)} />
    </footer>
  );
};
