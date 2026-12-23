import React, { useEffect, useState } from 'react';
import { useStore } from '../context/StoreContext';

interface OrlivaLogoProps {
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  onSecretAdminTrigger?: () => void;
}

export const OrlivaLogo: React.FC<OrlivaLogoProps> = ({
  variant = 'dark',
  size = 'md',
  onSecretAdminTrigger,
}) => {
  const { storeSettings } = useStore();
  const [clickCount, setClickCount] = useState(0);
  const [lastClickTime, setLastClickTime] = useState(0);
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    setLogoError(false);
  }, [storeSettings.logoUrl]);

  const iconSize = size === 'sm' ? 24 : size === 'lg' ? 36 : 28;
  const textClass =
    size === 'sm'
      ? 'text-lg tracking-[0.22em]'
      : size === 'lg'
        ? 'text-3xl tracking-[0.26em]'
        : 'text-2xl tracking-[0.24em]';
  const strokeColor = variant === 'light' ? '#D9D6F7' : '#1B1E32';
  const accentColor = variant === 'light' ? '#A5ABF0' : '#6268BF';
  const textColor = variant === 'light' ? 'text-white' : 'text-[#1B1E32]';
  const brandLabel = storeSettings.brandName?.trim() || 'ORLIVA';
  const customLogoUrl = storeSettings.logoUrl?.trim();

  const handleSvgClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const now = Date.now();
    if (now - lastClickTime < 600) {
      const nextCount = clickCount + 1;
      setClickCount(nextCount);
      if (nextCount >= 2) {
        setClickCount(0);
        if (onSecretAdminTrigger) {
          onSecretAdminTrigger();
        }
      }
    } else {
      setClickCount(0);
    }
    setLastClickTime(now);
  };

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      {customLogoUrl && !logoError ? (
        <img
          src={customLogoUrl}
          alt={brandLabel}
          referrerPolicy="no-referrer"
          onClick={handleSvgClick}
          onError={() => setLogoError(true)}
          style={{ height: iconSize, width: 'auto', maxWidth: iconSize * 2.5 }}
          className="object-contain rounded cursor-pointer transition-transform active:scale-95 hover:opacity-90"
        />
      ) : (
        <svg
          onClick={handleSvgClick}
          width={iconSize}
          height={iconSize}
          viewBox="0 0 36 36"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="ORLIVA Logo Icon"
          role="button"
          className="cursor-pointer transition-transform active:scale-95 hover:opacity-90"
        >
          <circle cx="18" cy="18" r="16" stroke={strokeColor} strokeWidth="1.35" />
          <circle cx="18" cy="18" r="12.5" stroke={accentColor} strokeWidth="0.9" strokeOpacity="0.75" />
          <path
            d="M18 9C14.5 13.5 14.5 21.5 18 27C21.5 21.5 21.5 13.5 18 9Z"
            stroke={strokeColor}
            strokeWidth="1.2"
            fill={accentColor}
            fillOpacity="0.18"
          />
          <path d="M18 11V25" stroke={strokeColor} strokeWidth="1" />
        </svg>
      )}
      <span className={`font-serif font-semibold leading-none ${textClass} ${textColor}`}>
        {brandLabel}
      </span>
    </span>
  );
};
