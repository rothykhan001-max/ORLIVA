import React from 'react';

interface LogoProps {
  className?: string;
}

export const SslCommerzLogo: React.FC<LogoProps> = ({ className = 'h-7 w-auto' }) => (
  <svg viewBox="0 0 156 36" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-label="SSLCommerz">
    <rect x="0.5" y="0.5" width="155" height="35" rx="8" fill="#0B3D91" stroke="#0B3D91" />
    <path d="M18 11.5C15.5 11.5 13.5 13.2 13.5 15.4V17H12V24.5H24V17H22.5V15.4C22.5 13.2 20.5 11.5 18 11.5ZM15.5 15.4C15.5 14.2 16.6 13.3 18 13.3C19.4 13.3 20.5 14.2 20.5 15.4V17H15.5V15.4Z" fill="#5CE1E6" />
    <text x="31" y="23" fill="#FFFFFF" fontFamily="ui-sans-serif, system-ui, sans-serif" fontSize="13.5" fontWeight="800" letterSpacing="0.02em">
      SSL
    </text>
    <text x="58" y="23" fill="#5CE1E6" fontFamily="ui-sans-serif, system-ui, sans-serif" fontSize="13.5" fontWeight="700" letterSpacing="0.01em">
      COMMERZ
    </text>
  </svg>
);

export const BkashMerchantLogo: React.FC<LogoProps> = ({ className = 'h-7 w-auto' }) => (
  <svg viewBox="0 0 124 36" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-label="bKash">
    <rect x="0.5" y="0.5" width="123" height="35" rx="8" fill="#E2136E" stroke="#E2136E" />
    <path d="M14 23.5L22.5 11L26.5 18.5L18.5 23.5H14Z" fill="#FFFFFF" />
    <path d="M22.5 11L30 15.2L26.5 18.5L22.5 11Z" fill="#FFD1E6" />
    <path d="M26.5 18.5L24.5 25L18.5 23.5L26.5 18.5Z" fill="#FF9BC7" />
    <text x="38" y="23.5" fill="#FFFFFF" fontFamily="ui-sans-serif, system-ui, sans-serif" fontSize="15.5" fontWeight="800" letterSpacing="0.01em">
      bKash
    </text>
  </svg>
);

export const NagadMerchantLogo: React.FC<LogoProps> = ({ className = 'h-7 w-auto' }) => (
  <svg viewBox="0 0 124 36" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-label="Nagad">
    <rect x="0.5" y="0.5" width="123" height="35" rx="8" fill="#F26522" stroke="#F26522" />
    <circle cx="21" cy="18" r="8.5" fill="#FFFFFF" />
    <path d="M17.5 15.2C18.8 13.4 21.8 13.1 23.4 14.8C24.8 16.3 24.4 19.2 22.2 20.6C20.5 21.6 18.4 21.2 17.5 19.8" stroke="#E31837" strokeWidth="2.4" strokeLinecap="round" />
    <circle cx="21" cy="18" r="2.2" fill="#F26522" />
    <text x="37" y="23.5" fill="#FFFFFF" fontFamily="ui-sans-serif, system-ui, sans-serif" fontSize="15.5" fontWeight="800" letterSpacing="0.01em">
      Nagad
    </text>
  </svg>
);

export const SteadfastLogo: React.FC<LogoProps> = ({ className = 'h-7 w-auto' }) => (
  <svg viewBox="0 0 144 36" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-label="Steadfast Courier">
    <rect x="0.5" y="0.5" width="143" height="35" rx="8" fill="#00A884" stroke="#00A884" />
    <path d="M12 22.5L17.5 12.5H25L19.5 22.5H12Z" fill="#FFFFFF" />
    <path d="M21.5 22.5L25 16H30.5L27 22.5H21.5Z" fill="#C7F9EC" />
    <text x="37" y="23" fill="#FFFFFF" fontFamily="ui-sans-serif, system-ui, sans-serif" fontSize="14.5" fontWeight="800" letterSpacing="0.01em">
      Steadfast
    </text>
  </svg>
);

export const PathaoLogo: React.FC<LogoProps> = ({ className = 'h-7 w-auto' }) => (
  <svg viewBox="0 0 128 36" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-label="Pathao Courier">
    <rect x="0.5" y="0.5" width="127" height="35" rx="8" fill="#E83330" stroke="#E83330" />
    <circle cx="21" cy="18" r="8" fill="#FFFFFF" />
    <path d="M18.5 22V14H22.2C23.9 14 25 15 25 16.6C25 18.2 23.9 19.2 22.2 19.2H20.5V22H18.5ZM20.5 17.5H22C22.7 17.5 23.1 17.1 23.1 16.6C23.1 16 22.7 15.7 22 15.7H20.5V17.5Z" fill="#E83330" />
    <text x="36" y="23.5" fill="#FFFFFF" fontFamily="ui-sans-serif, system-ui, sans-serif" fontSize="15.5" fontWeight="800" letterSpacing="0.01em">
      Pathao
    </text>
  </svg>
);

export function buildCourierTrackingUrl(carrier?: string, trackingId?: string): string | null {
  if (!carrier || !trackingId) return null;
  const clean = trackingId.trim();
  if (!clean || /^[A-Z]{2,4}-SIM-/i.test(clean)) return null;
  const encoded = encodeURIComponent(clean);
  switch (carrier.toLowerCase()) {
    case 'steadfast':
      return `https://steadfast.com.bd/t/${encoded}`;
    case 'pathao':
      return `https://merchant.pathao.com/tracking?consignment_id=${encoded}`;
    case 'redx':
      return `https://redx.com.bd/track-global-parcel/?trackingId=${encoded}`;
    case 'paperfly':
      return `https://go.paperfly.com.bd/track/${encoded}`;
    default:
      return null;
  }
}
