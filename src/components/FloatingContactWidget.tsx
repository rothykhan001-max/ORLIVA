import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Mail, MessageCircle, Send, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';

export const FloatingContactWidget: React.FC = () => {
  const { storeSettings, route } = useStore();
  const [isOpen, setIsOpen] = useState(false);

  // Hide on admin routes
  if (route.startsWith('/admin')) {
    return null;
  }

  // Check if floating widget is explicitly disabled by admin (strict false check)
  if (storeSettings.floatingContactWidgetEnabled === false) {
    return null;
  }

  const mobileVis = storeSettings.mobileVisibility ?? true;
  const desktopVis = storeSettings.desktopVisibility ?? true;

  // Visibility classes based on settings
  const visibilityClass = !mobileVis && !desktopVis ? 'hidden' : !mobileVis ? 'hidden md:block' : !desktopVis ? 'block md:hidden' : 'block';

  const isBottomLeft = storeSettings.bubblePosition === 'bottom-left';
  const isLarge = storeSettings.bubbleSize === 'large';
  const showLabels = storeSettings.showContactLabels ?? true;

  const heading = storeSettings.contactWidgetHeading || 'How can we help you?';
  const welcomeMsg = storeSettings.contactWidgetWelcomeMessage || 'Chat with our skincare experts via WhatsApp, Messenger, or Email.';

  const whatsappEnabled = storeSettings.whatsappEnabled !== false;
  const rawWhatsapp = storeSettings.whatsapp?.trim() ? storeSettings.whatsapp : '+8801332324447';
  const greeting = storeSettings.whatsappGreeting || 'Hello ORLIVA! I would like to inquire about your skincare products.';

  const messengerEnabled = storeSettings.messengerEnabled !== false;
  const fbPageName = storeSettings.facebookPageName || 'ORLIVA Skincare';
  const messengerUrl = storeSettings.messengerUrl || 'https://m.me/orliva';

  const emailEnabled = storeSettings.emailEnabled !== false;
  const supportEmail = storeSettings.supportEmail || storeSettings.businessGmail || 'support@orliva.bd';
  const emailSubject = storeSettings.defaultEmailSubject || 'Inquiry regarding ORLIVA skincare products';

  // Format WhatsApp number safely
  const cleanNumber = rawWhatsapp.replace(/[^\d+]/g, '');
  const whatsappUrl = `https://wa.me/${cleanNumber}?text=${encodeURIComponent(greeting)}`;
  const mailtoUrl = `mailto:${supportEmail}?subject=${encodeURIComponent(emailSubject)}`;

  return (
    <div
      className={`fixed z-50 pointer-events-auto no-print bottom-20 sm:bottom-6 ${
        isBottomLeft ? 'left-4 sm:left-6' : 'right-4 sm:right-6'
      } ${visibilityClass}`}
    >
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 16 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className={`absolute bottom-16 sm:bottom-20 ${
              isBottomLeft ? 'left-0' : 'right-0'
            } w-[320px] sm:w-[350px] bg-white rounded-3xl shadow-[0_20px_50px_rgba(18,59,37,0.18)] border border-[#DFC784]/40 overflow-hidden text-neutral-800`}
          >
            {/* Header */}
            <div className="bg-gradient-to-br from-[#123B25] to-[#0A2417] text-[#FAF7F0] p-5 relative">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
                aria-label="Close support menu"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2.5 mb-1.5">
                <div className="w-8 h-8 rounded-full bg-[#DFC784]/20 border border-[#DFC784]/50 flex items-center justify-center text-[#DFC784]">
                  <MessageCircle className="w-4 h-4" />
                </div>
                <h3 className="font-serif text-lg font-semibold text-[#FAF7F0]">{heading}</h3>
              </div>
              <p className="text-xs text-[#FAF7F0]/80 leading-relaxed pr-6">{welcomeMsg}</p>
            </div>

            {/* Options List */}
            <div className="p-4 space-y-2.5 bg-[#FAF7F0]/40">
              {/* WhatsApp Business Option - Guaranteed to display first and permanently */}
              {whatsappEnabled && (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setIsOpen(false)}
                  className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-white hover:bg-emerald-50/80 border border-neutral-200/80 hover:border-emerald-300 transition-all group shadow-xs"
                >
                  <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold text-neutral-900 group-hover:text-emerald-900">
                      Chat on WhatsApp
                    </div>
                    <div className="text-[11px] text-neutral-500 truncate">
                      {rawWhatsapp} · Instant reply
                    </div>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-medium">
                    WhatsApp
                  </span>
                </a>
              )}

              {/* Facebook Messenger Option */}
              {messengerEnabled && (
                <a
                  href={messengerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setIsOpen(false)}
                  className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-white hover:bg-blue-50/80 border border-neutral-200/80 hover:border-blue-300 transition-all group shadow-xs"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <Send className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold text-neutral-900 group-hover:text-blue-900">
                      Message on Facebook
                    </div>
                    <div className="text-[11px] text-neutral-500 truncate">
                      {fbPageName}
                    </div>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-medium">
                    Messenger
                  </span>
                </a>
              )}

              {/* Email Support Option */}
              {emailEnabled && (
                <a
                  href={mailtoUrl}
                  onClick={() => setIsOpen(false)}
                  className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-white hover:bg-amber-50/80 border border-neutral-200/80 hover:border-amber-300 transition-all group shadow-xs"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#F0EBDD] text-[#123B25] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <Mail className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold text-neutral-900 group-hover:text-[#123B25]">
                      Email Our Team
                    </div>
                    <div className="text-[11px] text-neutral-500 truncate">
                      {supportEmail}
                    </div>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#F0EBDD] text-[#123B25] font-medium">
                    Email
                  </span>
                </a>
              )}
            </div>

            {/* Footer Brand Note */}
            <div className="px-5 py-3 bg-white border-t border-neutral-100 text-[10px] text-center text-neutral-400 font-medium tracking-wide uppercase">
              ORLIVA Customer Care · Available 24/7
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Floating Bubble Button */}
      <motion.button
        type="button"
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.94 }}
        onClick={() => setIsOpen(!isOpen)}
        className={`relative flex items-center gap-2.5 rounded-full bg-[#123B25] text-[#FAF7F0] shadow-[0_10px_30px_rgba(18,59,37,0.35)] border-2 border-[#DFC784]/60 transition-colors ${
          isLarge ? 'p-4 sm:px-5 sm:py-4' : 'p-3.5 sm:px-4 sm:py-3.5'
        }`}
        aria-label="Open contact and support menu"
      >
        <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-[#DFC784] rounded-full border-2 border-[#123B25] animate-pulse" />
        {isOpen ? (
          <X className={`w-5 h-5 text-[#DFC784] shrink-0`} />
        ) : (
          <MessageCircle className={`w-5 h-5 text-[#DFC784] shrink-0`} />
        )}
        {showLabels && (
          <span className="text-xs font-serif font-semibold tracking-wide hidden sm:inline-block pr-1 text-[#FAF7F0]">
            {isOpen ? 'Close' : 'Support'}
          </span>
        )}
      </motion.button>
    </div>
  );
};
