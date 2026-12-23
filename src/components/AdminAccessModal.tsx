import React, { useState } from 'react';
import { Download, Key, Link as LinkIcon, Lock, ShieldCheck, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';

interface AdminAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AdminAccessModal: React.FC<AdminAccessModalProps> = ({ isOpen, onClose }) => {
  const { navigate, pushToast, firebaseUser } = useStore();
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const adminUrl = `${window.location.origin}/admin/login`;
  const activeEmailLabel = firebaseUser?.email || 'Your authorized ORLIVA Admin email (UID-verified)';

  const handleCopyLink = () => {
    navigator.clipboard.writeText(adminUrl);
    setCopied(true);
    pushToast('Admin Panel login link copied to clipboard.', 'success');
    setTimeout(() => setCopied(false), 2500);
  };

  const handleDownloadLinkFile = () => {
    const fileContent = `[InternetShortcut]\nURL=${adminUrl}\n\n# ORLIVA Admin Portal Access\n# Account: ${activeEmailLabel}\n# Note: Sign in with your verified Email/Password or authorized Google Staff SSO.`;
    const blob = new Blob([fileContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'orliva-admin-login.url';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    pushToast('Admin login shortcut downloaded successfully.', 'success');
  };

  const handleDownloadJson = () => {
    const info = {
      appName: 'ORLIVA Luxury Beauty Admin Portal',
      adminLoginUrl: adminUrl,
      authModel: 'Firebase Auth UID-based RBAC (/admins/{uid}) + Optional TOTP 2FA',
      supportedRoles: ['super_admin', 'order_manager', 'inventory_manager', 'accountant', 'customer_support'],
      timestamp: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(info, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'orliva-admin-access.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    pushToast('Admin configuration downloaded as JSON.', 'success');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#232745]/60 backdrop-blur-sm no-print">
      <div className="bg-white rounded-2xl border border-[#232745]/20 max-w-lg w-full p-6 sm:p-8 space-y-6 shadow-[0_24px_64px_rgba(35,39,69,0.2)] animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-[#232745]/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#232745] text-[#D9D6F7] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#232745]">
                Admin Panel Login Link &amp; Download
              </h3>
              <p className="text-xs text-[#4B506B]/65">
                Quick access, direct link, and file download for ORLIVA Staff &amp; Super Admin.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-[#4B506B]/60 hover:text-[#232745] rounded-lg hover:bg-[#F9F7FE] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Link Box */}
        <div className="space-y-3">
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#232745]">
            Direct Admin Panel Login URL
          </label>
          <div className="flex items-center gap-2 p-3 bg-[#F9F7FE] rounded-xl border border-[#232745]/15">
            <LinkIcon className="w-4 h-4 text-[#5A60B8] shrink-0" />
            <span className="font-mono text-xs text-[#4B506B] truncate select-all flex-1">
              {adminUrl}
            </span>
            <button
              type="button"
              onClick={handleCopyLink}
              className="px-3 py-1.5 bg-[#232745] text-white text-xs font-semibold rounded-lg hover:bg-[#161930] transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? 'Copied!' : 'Copy Link'}
            </button>
          </div>
        </div>

        {/* Credentials Info */}
        <div className="p-4 rounded-xl bg-[#F9F7FE] border border-[#6268BF]/30 space-y-2 text-xs text-[#4B506B]/80">
          <div className="flex items-center gap-2 font-semibold text-[#232745]">
            <Key className="w-4 h-4 text-[#6268BF]" />
            <span>UID-Verified Admin Access</span>
          </div>
          <p className="font-mono text-[#232745] font-medium pl-6">
            {activeEmailLabel}
          </p>
          <p className="text-[#4B506B]/70 pl-6 leading-relaxed">
            Sign in with your independent admin email &amp; password or linked Google Staff account. Manage email, password, 2FA, and hosting migration under Settings → Account &amp; Security.
          </p>
        </div>

        {/* Actions / Downloads ("Dw") */}
        <div className="space-y-3 pt-2">
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#232745]">
            Download Admin Shortcut (Dw)
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleDownloadLinkFile}
              className="py-3 px-4 bg-[#F9F7FE] border border-[#232745]/20 text-[#232745] text-xs font-semibold rounded-xl hover:bg-[#F3EFFB] transition-colors inline-flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4 text-[#5A60B8]" />
              <span>Download .url Shortcut</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadJson}
              className="py-3 px-4 bg-[#F9F7FE] border border-[#232745]/20 text-[#232745] text-xs font-semibold rounded-xl hover:bg-[#F3EFFB] transition-colors inline-flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4 text-[#5A60B8]" />
              <span>Download Config (.json)</span>
            </button>
          </div>
        </div>

        {/* Direct Open Button */}
        <div className="pt-2 border-t border-[#232745]/10 flex gap-3">
          <button
            type="button"
            onClick={() => {
              onClose();
              navigate('/admin/login');
            }}
            className="flex-1 py-3 bg-[#232745] text-white text-sm font-semibold rounded-xl hover:bg-[#161930] transition-colors inline-flex items-center justify-center gap-2 shadow-sm"
          >
            <Lock className="w-4 h-4 text-[#D9D6F7]" />
            <span>Open Admin Panel Now</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="py-3 px-5 bg-gray-100 text-gray-700 text-sm font-semibold rounded-xl hover:bg-gray-200 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
