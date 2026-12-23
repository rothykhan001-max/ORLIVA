import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Phone, QrCode, Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { VERIFICATION_DISCLAIMER, type VerificationResult } from '../utils/commerce';
import {
  getLocalizedProductName,
  isProductBengaliTranslationMissing,
} from '../utils/productLocalization';

export const VerifyProductPage: React.FC = () => {
  const { verifyProductCode, verificationCodes, products, language, storeSettings } = useStore();
  const supportPhoneDisplay = storeSettings.phone || storeSettings.whatsapp || '+880 1332-324447';
  const supportPhoneHref = `tel:${supportPhoneDisplay.replace(/[^\d+]/g, '') || '+8801332324447'}`;
  const [codeInput, setCodeInput] = useState('');
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [verifiedAt, setVerifiedAt] = useState<string>('');

  // Auto-verify if opened via QR link `/verify-product?code=...`
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qrCode = params.get('code');
    if (qrCode) {
      setCodeInput(qrCode);
      verifyProductCode(qrCode).then((res) => {
        setResult(res);
        setVerifiedAt(new Date().toLocaleString());
      });
    }
  }, []);

  const runVerification = async (code: string) => {
    setCodeInput(code);
    const res = await verifyProductCode(code);
    setResult(res);
    setVerifiedAt(new Date().toLocaleString());
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    await runVerification(codeInput);
  };

  const sampleCodes = verificationCodes.slice(0, 3);

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
      <div className="text-center max-w-2xl mx-auto mb-10">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#232745] text-[#D9D6F7] mb-4 shadow-[0_12px_28px_rgba(35,39,69,0.16)]">
          <QrCode className="w-7 h-7" />
        </div>
        <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#1B1E32] mb-3">
          Verify Product Authenticity
        </h1>
        <p className="text-sm text-[#4B506B] leading-relaxed">
          Scan the ORLIVA QR seal on your packaging or enter the unique serial verification code below to confirm your product’s sales registration record.
        </p>
      </div>

      {/* Verification Input Box */}
      <form
        onSubmit={handleVerify}
        className="bg-white rounded-3xl border border-[#ECE7F7] p-6 sm:p-8 shadow-[0_14px_36px_rgba(35,39,69,0.05)] mb-8"
      >
        <label htmlFor="serial-code-input" className="block text-xs font-medium text-[#4B506B] mb-2">
          ORLIVA Serial Verification Code
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="serial-code-input"
            type="text"
            required
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="e.g., ORL-SER-2026-0001"
            className="flex-1 px-4 py-3 text-base font-mono uppercase bg-[#F9F7FE] border border-[#E2DBF4] rounded-full text-[#1B1E32] focus:outline-none focus:border-[#6268BF]"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 px-7 py-3 bg-[#232745] text-white text-sm font-medium rounded-full hover:bg-[#161930] transition-colors whitespace-nowrap"
          >
            <Search className="w-4 h-4 text-[#D9D6F7]" />
            <span>Verify Code</span>
          </button>
        </div>

        {/* Helpful quick-test registered serials */}
        {sampleCodes.length > 0 && (
          <div className="mt-4 pt-4 border-t border-[#EFEBF8] flex flex-wrap items-center gap-2.5 text-xs text-[#737894]">
            <span>Quick-verify registered serials:</span>
            {sampleCodes.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => runVerification(c.code)}
                className="font-mono font-medium text-[#1B1E32] underline underline-offset-2 hover:text-[#5A60B8] transition-colors"
              >
                {c.code}
              </button>
            ))}
          </div>
        )}
      </form>

      {/* Verification Result Card */}
      {result && (
        <section
          aria-live="polite"
          className={`rounded-3xl border p-6 sm:p-8 mb-8 ${
            result.status === 'verified_first'
              ? 'bg-emerald-50/75 border-emerald-800/20'
              : result.status === 'verified_duplicate'
                ? 'bg-amber-50/80 border-amber-700/25'
                : 'bg-rose-50/80 border-rose-700/25'
          }`}
        >
          <div className="flex items-start gap-4">
            {result.status === 'verified_first' && (
              <CheckCircle2 className="w-7 h-7 text-emerald-700 shrink-0 mt-0.5" />
            )}
            {result.status === 'verified_duplicate' && (
              <AlertTriangle className="w-7 h-7 text-amber-700 shrink-0 mt-0.5" />
            )}
            {result.status === 'invalid' && (
              <ShieldAlert className="w-7 h-7 text-rose-700 shrink-0 mt-0.5" />
            )}

            <div className="flex-1 space-y-4">
              <div>
                <h2 className="font-serif text-2xl font-semibold text-[#1B1E32]">
                  {result.status === 'verified_first'
                    ? 'Authenticity Verified'
                    : result.status === 'verified_duplicate'
                      ? 'Duplicate Scan Warning'
                      : 'Code Not Recognized'}
                </h2>
                <p className="text-sm text-[#4B506B] mt-1 leading-relaxed">{result.message}</p>
              </div>

              {result.updatedRecord && (() => {
                const matchedProd = products.find((p) => p.id === result.updatedRecord!.productId);
                const localizedProdName = matchedProd
                  ? getLocalizedProductName(matchedProd, language)
                  : result.updatedRecord.productName;
                return (
                  <div className="bg-white rounded-2xl border border-[#ECE7F7] p-5 flex flex-col sm:flex-row gap-5 items-start sm:items-center">
                    <img
                      src={matchedProd?.imageUrl || result.updatedRecord.productImage}
                      alt={localizedProdName}
                      referrerPolicy="no-referrer"
                      className="w-24 h-24 rounded-xl object-cover bg-[#F4F1FA] shrink-0"
                    />
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm flex-1">
                      <div>
                        <dt className="text-xs text-[#737894]">Product Name</dt>
                        <dd className="font-serif font-semibold text-base text-[#1B1E32]">
                          {localizedProdName}
                        </dd>
                        {matchedProd && language === 'bn' && isProductBengaliTranslationMissing(matchedProd) && (
                          <p className="text-[11px] text-amber-800/90 mt-0.5">
                            বাংলা অনুবাদ প্রয়োজন (ইংরেজি নাম দেখানো হচ্ছে)
                          </p>
                        )}
                      </div>
                      <div>
                        <dt className="text-xs text-[#737894]">Serial Code</dt>
                        <dd className="font-mono text-xs text-[#1B1E32]">{result.updatedRecord.code}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[#737894]">Batch Number &amp; SKU</dt>
                        <dd className="font-mono text-xs text-[#4B506B]">
                          {result.updatedRecord.batchNumber} · {result.updatedRecord.sku}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[#737894]">Verification Date &amp; Scan Count</dt>
                        <dd className="text-xs text-[#4B506B] tabular-nums">
                          {verifiedAt} (Total scans: {result.updatedRecord.scanCount})
                        </dd>
                      </div>
                    </dl>
                  </div>
                );
              })()}

              {(result.status === 'verified_duplicate' || result.status === 'invalid') && (
                <div className="bg-white rounded-2xl border border-[#ECE7F7] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-medium text-[#1B1E32]">Need Verification Assistance?</p>
                    <p className="text-xs text-[#4B506B]">
                      Share your purchase invoice and bottle photo with ORLIVA Client Care.
                    </p>
                  </div>
                  <a
                    href={supportPhoneHref}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#232745] text-white text-xs font-medium rounded-full whitespace-nowrap"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Contact Support ({supportPhoneDisplay})</span>
                  </a>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Mandatory Transparency & Scope Notice */}
      <div className="bg-[#F4F1FA] rounded-2xl p-5 border border-[#E7E1F6] flex items-start gap-3 text-xs text-[#4B506B] leading-relaxed">
        <ShieldCheck className="w-5 h-5 text-[#6268BF] shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold text-[#1B1E32] mb-1">Important Scope of Verification</p>
          <p>{VERIFICATION_DISCLAIMER}</p>
        </div>
      </div>
    </main>
  );
};
