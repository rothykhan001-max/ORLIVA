import React from 'react';
import { ExternalLink, Lock, LogIn, ShieldAlert } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { OrlivaLogo } from '../../components/OrlivaLogo';

export const AdminAccessDenied: React.FC = () => {
  const { navigate, firebaseUser, loginWithGoogle, logout } = useStore();

  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#252525] flex items-center justify-center p-6 no-print">
      <div className="bg-white rounded-2xl border border-[#123B25]/15 max-w-md w-full p-8 text-center space-y-6 shadow-[0_16px_48px_rgba(18,59,37,0.08)]">
        <div className="flex justify-center">
          <OrlivaLogo variant="dark" size="md" />
        </div>
        <div className="w-14 h-14 rounded-full bg-red-50 border border-red-200 text-red-700 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-[0.15em] text-red-700 uppercase">
            Restricted Area
          </p>
          <h1 className="font-serif text-2xl font-semibold text-[#123B25]">
            Access Denied
          </h1>
          <p className="text-sm text-[#252525]/70 leading-relaxed">
            {firebaseUser
              ? `The signed-in account (${firebaseUser.email}) does not have merchant staff permissions. The ORLIVA Merchant Admin Portal is strictly restricted to authorized administrative personnel.`
              : 'You must sign in with an authorized ORLIVA merchant staff account to access the Merchant Admin Portal.'}
          </p>
        </div>

        <div className="flex flex-col gap-3 pt-2">
          {firebaseUser ? (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => navigate('/admin/login')}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#123B25] text-[#FAF7F0] text-sm font-medium rounded-lg hover:bg-[#0B2618] transition-colors"
              >
                <Lock className="w-4 h-4 text-[#DFC784]" />
                <span>Sign in with Admin Account</span>
              </button>
              <button
                type="button"
                onClick={logout}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 border border-[#123B25]/25 text-[#123B25] text-sm font-medium rounded-lg hover:bg-[#F0EBDD] transition-colors"
              >
                <span>Sign Out Current Account</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/admin/login')}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#123B25] text-[#FAF7F0] text-sm font-medium rounded-lg hover:bg-[#0B2618] transition-colors"
            >
              <LogIn className="w-4 h-4 text-[#DFC784]" />
              <span>Go to Admin Login</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate('/')}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 border border-[#C5A34A] bg-[#FAF7F0] text-[#123B25] text-sm font-medium rounded-lg hover:bg-[#F0EBDD] transition-colors"
          >
            <ExternalLink className="w-4 h-4 text-[#8C6D1F]" />
            <span>Return to ORLIVA Storefront</span>
          </button>
        </div>
      </div>
    </div>
  );
};
