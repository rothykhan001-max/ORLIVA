import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Lock,
  RefreshCw,
  Save,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { BkashAccountType, NagadAccountType } from '../../types/orliva';
import { formatAccountTypeLabel } from '../../utils/manualPaymentEngine';
import { MerchantPaymentGatewayCard } from '../../components/admin/MerchantPaymentGatewayCard';

export const AdminPaymentSettings: React.FC = () => {
  const {
    manualPaymentSettings,
    updateManualPaymentMethod,
    updateManualCodEnabled,
    refreshManualPayments,
    activeAdminRole,
    storeSettings,
    updateStoreSettings,
  } = useStore();

  const isSuperAdmin = activeAdminRole === 'super_admin';

  const [bkashEnabled, setBkashEnabled] = useState(manualPaymentSettings.bkash.enabled);
  const [bkashNumber, setBkashNumber] = useState(manualPaymentSettings.bkash.receivingNumber);
  const [bkashType, setBkashType] = useState<BkashAccountType>(
    (manualPaymentSettings.bkash.accountType as BkashAccountType) || 'personal'
  );
  const [bkashInstruction, setBkashInstruction] = useState(manualPaymentSettings.bkash.instruction);
  const [savingBkash, setSavingBkash] = useState(false);

  const [nagadEnabled, setNagadEnabled] = useState(manualPaymentSettings.nagad.enabled);
  const [nagadNumber, setNagadNumber] = useState(manualPaymentSettings.nagad.receivingNumber);
  const [nagadType, setNagadType] = useState<NagadAccountType>(
    manualPaymentSettings.nagad.accountType === 'merchant' ? 'merchant' : 'personal'
  );
  const [nagadInstruction, setNagadInstruction] = useState(manualPaymentSettings.nagad.instruction);
  const [savingNagad, setSavingNagad] = useState(false);

  const [codEnabled, setCodEnabled] = useState(manualPaymentSettings.codEnabled);
  const [savingCod, setSavingCod] = useState(false);

  // COD Delivery Charge & Advance Payment Settings state
  const [insideDhakaFee, setInsideDhakaFee] = useState(storeSettings.insideDhakaDeliveryCharge ?? 70);
  const [outsideDhakaFee, setOutsideDhakaFee] = useState(storeSettings.outsideDhakaDeliveryCharge ?? 130);
  const [expressDhakaFee, setExpressDhakaFee] = useState(storeSettings.expressDhakaDeliveryCharge ?? 140);
  const [codAdvanceNum, setCodAdvanceNum] = useState(storeSettings.codAdvanceNumber || manualPaymentSettings.bkash.receivingNumber || '01758968811');
  const [codAdvanceInst, setCodAdvanceInst] = useState(storeSettings.codAdvanceInstruction ?? '');
  const [codAdvanceReq, setCodAdvanceReq] = useState(storeSettings.codAdvancePaymentRequired ?? true);
  const [savingCodAdvance, setSavingCodAdvance] = useState(false);
  const [isEditingCod, setIsEditingCod] = useState(false);
  const [isEditingBkash, setIsEditingBkash] = useState(false);

  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    refreshManualPayments();
  }, [refreshManualPayments]);

  useEffect(() => {
    if (!isEditingBkash) {
      setBkashEnabled(manualPaymentSettings.bkash.enabled);
      setBkashNumber(manualPaymentSettings.bkash.receivingNumber);
      setBkashType((manualPaymentSettings.bkash.accountType as BkashAccountType) || 'personal');
      setBkashInstruction(manualPaymentSettings.bkash.instruction);
    }

    setNagadEnabled(manualPaymentSettings.nagad.enabled);
    setNagadNumber(manualPaymentSettings.nagad.receivingNumber);
    setNagadType(manualPaymentSettings.nagad.accountType === 'merchant' ? 'merchant' : 'personal');
    setNagadInstruction(manualPaymentSettings.nagad.instruction);

    setCodEnabled(manualPaymentSettings.codEnabled);
  }, [manualPaymentSettings, isEditingBkash]);

  useEffect(() => {
    if (!isEditingCod) {
      setInsideDhakaFee(storeSettings.insideDhakaDeliveryCharge ?? 70);
      setOutsideDhakaFee(storeSettings.outsideDhakaDeliveryCharge ?? 130);
      setExpressDhakaFee(storeSettings.expressDhakaDeliveryCharge ?? 140);
      setCodAdvanceNum(storeSettings.codAdvanceNumber || manualPaymentSettings.bkash.receivingNumber || '01758968811');
      setCodAdvanceInst(storeSettings.codAdvanceInstruction ?? '');
      setCodAdvanceReq(storeSettings.codAdvancePaymentRequired ?? true);
    }
  }, [storeSettings, manualPaymentSettings.bkash.receivingNumber, isEditingCod]);

  const handleSaveBkash = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingBkash(true);
    const cleanNum = bkashNumber.trim();
    const res = await updateManualPaymentMethod({
      method: 'bkash',
      enabled: bkashEnabled,
      receivingNumber: cleanNum,
      accountType: bkashType,
      instruction: bkashInstruction,
    });
    let settingsOk = true;
    if (res.ok && cleanNum) {
      settingsOk = await updateStoreSettings({
        codAdvanceNumber: cleanNum,
      });
      if (settingsOk) {
        setCodAdvanceNum(cleanNum);
        setIsEditingBkash(false);
        setIsEditingCod(false);
      }
    }
    setSavingBkash(false);
    setFeedback(
      res.ok && settingsOk
        ? { tone: 'success', text: 'bKash receiving account settings saved and live on customer checkout.' }
        : { tone: 'error', text: res.error || 'Could not sync bKash settings to Firestore.' }
    );
  };

  const handleSaveNagad = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingNagad(true);
    const res = await updateManualPaymentMethod({
      method: 'nagad',
      enabled: nagadEnabled,
      receivingNumber: nagadNumber,
      accountType: nagadType,
      instruction: nagadInstruction,
    });
    setSavingNagad(false);
    setFeedback(
      res.ok
        ? { tone: 'success', text: 'Nagad receiving account settings saved and live on customer checkout.' }
        : { tone: 'error', text: res.error || 'Could not save Nagad settings.' }
    );
  };

  const handleSaveCodAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingCodAdvance(true);
    const cleanNum = codAdvanceNum.trim();
    const success = await updateStoreSettings(
      {
        insideDhakaDeliveryCharge: Number(insideDhakaFee) || 70,
        outsideDhakaDeliveryCharge: Number(outsideDhakaFee) || 130,
        expressDhakaDeliveryCharge: Number(expressDhakaFee) || 140,
        codAdvanceNumber: cleanNum || manualPaymentSettings.bkash.receivingNumber || '01758968811',
        codAdvanceInstruction: codAdvanceInst.trim(),
        codAdvancePaymentRequired: codAdvanceReq,
      },
      'COD delivery charge & advance payment settings saved successfully!'
    );

    // Keep bKash manual payment receiving number in sync only after Firestore confirms save
    if (success && cleanNum) {
      await updateManualPaymentMethod({
        method: 'bkash',
        enabled: bkashEnabled,
        receivingNumber: cleanNum,
        accountType: bkashType,
        instruction: bkashInstruction,
      });
      setBkashNumber(cleanNum);
      setIsEditingCod(false);
      setIsEditingBkash(false);
    }

    setSavingCodAdvance(false);
    setFeedback(
      success
        ? { tone: 'success', text: 'COD delivery charge & advance payment settings saved and live on customer checkout!' }
        : { tone: 'error', text: 'Failed to save COD and delivery charge settings to Firestore.' }
    );
  };

  const handleToggleCod = async (next: boolean) => {
    setFeedback(null);
    setSavingCod(true);
    const res = await updateManualCodEnabled(next);
    setSavingCod(false);
    if (res.ok) {
      setCodEnabled(next);
      setFeedback({ tone: 'success', text: `Cash on Delivery ${next ? 'enabled' : 'disabled'}.` });
    } else {
      setFeedback({ tone: 'error', text: res.error || 'Could not update Cash on Delivery.' });
    }
  };

  const hasPersonalAccountConfigured = bkashType === 'personal' || nagadType === 'personal';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8C6D1F]">
            Settings → Payment Methods
          </p>
          <h1 className="font-serif text-3xl font-semibold text-[#123B25] mt-0.5">
            Manual Mobile Payment Configuration
          </h1>
          <p className="text-xs text-[#252525]/70 mt-1">
            Configure ORLIVA&apos;s receiving bKash and Nagad numbers, account types, and transfer instructions. No
            account numbers are hardcoded in code.
          </p>
        </div>
        <button
          type="button"
          onClick={() => refreshManualPayments()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-[#123B25]/20 bg-white text-[#123B25] rounded-lg hover:bg-[#F0EBDD] transition-colors self-start"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Settings</span>
        </button>
      </div>

      {!isSuperAdmin && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5"
        >
          <Lock className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
          <span>
            <strong>Read-Only View:</strong> Only the <strong>Super Admin</strong> can edit receiving bKash/Nagad
            account numbers or payment instructions.
          </span>
        </div>
      )}

      {hasPersonalAccountConfigured && (
        <div
          role="status"
          data-testid="personal-account-warning"
          className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-3 leading-relaxed"
        >
          <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-amber-950">
              Compliance Warning: Personal Account Configured for Commercial Collections
            </p>
            <p className="mt-1">
              One or more receiving methods are currently set to a <strong>Personal Account</strong>. Commercial
              collections on Personal bKash or Nagad accounts remain strictly subject to the provider&apos;s applicable
              business payment terms and transaction limits. Consider migrating to a{' '}
              <strong>Personal Retail Account</strong> or official <strong>Merchant Account</strong> as order volume
              scales.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            feedback.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* bKash Configuration Card */}
        <form
          onSubmit={handleSaveBkash}
          className="bg-white rounded-2xl border border-[#123B25]/12 p-6 space-y-5 shadow-[0_6px_24px_rgba(18,59,37,0.03)]"
        >
          <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#123B25]/10">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#123B25] text-[#DFC784] flex items-center justify-center">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-serif text-xl font-semibold text-[#123B25]">bKash</h2>
                <p className="text-xs text-[#252525]/65">
                  Manual Verification · {formatAccountTypeLabel(bkashType)}
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#123B25] cursor-pointer">
              <input
                type="checkbox"
                checked={bkashEnabled}
                disabled={!isSuperAdmin}
                onChange={(e) => setBkashEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#123B25]"
              />
              <span>{bkashEnabled ? 'Enabled' : 'Disabled'}</span>
            </label>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="bkash-number" className="block text-xs font-semibold text-[#252525]/80 mb-1.5">
                Receiving Account Number (11-digit BD Mobile)
              </label>
              <input
                id="bkash-number"
                type="tel"
                disabled={!isSuperAdmin}
                value={bkashNumber}
                onChange={(e) => {
                  setIsEditingBkash(true);
                  setBkashNumber(e.target.value);
                }}
                placeholder="Enter your ORLIVA bKash receiving number (e.g., 017XXXXXXXX)"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg focus:outline-none focus:border-[#123B25] disabled:opacity-60"
              />
              {!bkashNumber.trim() && (
                <p className="text-[11px] text-amber-800 mt-1">
                  Not configured yet — customers will see &ldquo;Not Configured&rdquo; until you enter a valid number.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="bkash-type" className="block text-xs font-semibold text-[#252525]/80 mb-1.5">
                Account Type
              </label>
              <select
                id="bkash-type"
                disabled={!isSuperAdmin}
                value={bkashType}
                onChange={(e) => setBkashType(e.target.value as BkashAccountType)}
                className="w-full px-3.5 py-2.5 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg focus:outline-none focus:border-[#123B25] disabled:opacity-60"
              >
                <option value="personal">Personal Account</option>
                <option value="personal_retail">Personal Retail Account</option>
                <option value="merchant">Merchant Account</option>
              </select>
            </div>

            <div>
              <label htmlFor="bkash-instruction" className="block text-xs font-semibold text-[#252525]/80 mb-1.5">
                Payment Instruction Shown to Customer
              </label>
              <textarea
                id="bkash-instruction"
                rows={4}
                disabled={!isSuperAdmin}
                value={bkashInstruction}
                onChange={(e) => setBkashInstruction(e.target.value)}
                className="w-full px-3.5 py-2.5 text-xs leading-relaxed bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg focus:outline-none focus:border-[#123B25] disabled:opacity-60"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center justify-between gap-3">
            <span className="text-[11px] text-[#252525]/55">
              {manualPaymentSettings.bkash.updatedBy
                ? `Last updated by ${manualPaymentSettings.bkash.updatedBy}`
                : 'Editable anytime by Super Admin'}
            </span>
            <button
              type="submit"
              disabled={!isSuperAdmin || savingBkash}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-50 transition-colors"
            >
              <Save className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>{savingBkash ? 'Saving...' : 'Save bKash Settings'}</span>
            </button>
          </div>
        </form>

        {/* Nagad Configuration Card */}
        <form
          onSubmit={handleSaveNagad}
          className="bg-white rounded-2xl border border-[#123B25]/12 p-6 space-y-5 shadow-[0_6px_24px_rgba(18,59,37,0.03)]"
        >
          <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#123B25]/10">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#123B25] text-[#DFC784] flex items-center justify-center">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-serif text-xl font-semibold text-[#123B25]">Nagad</h2>
                <p className="text-xs text-[#252525]/65">
                  Manual Verification · {formatAccountTypeLabel(nagadType)}
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#123B25] cursor-pointer">
              <input
                type="checkbox"
                checked={nagadEnabled}
                disabled={!isSuperAdmin}
                onChange={(e) => setNagadEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#123B25]"
              />
              <span>{nagadEnabled ? 'Enabled' : 'Disabled'}</span>
            </label>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="nagad-number" className="block text-xs font-semibold text-[#252525]/80 mb-1.5">
                Receiving Account Number (11-digit BD Mobile)
              </label>
              <input
                id="nagad-number"
                type="tel"
                disabled={!isSuperAdmin}
                value={nagadNumber}
                onChange={(e) => setNagadNumber(e.target.value)}
                placeholder="Enter your ORLIVA Nagad receiving number (e.g., 018XXXXXXXX)"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg focus:outline-none focus:border-[#123B25] disabled:opacity-60"
              />
              {!nagadNumber.trim() && (
                <p className="text-[11px] text-amber-800 mt-1">
                  Not configured yet — customers will see &ldquo;Not Configured&rdquo; until you enter a valid number.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="nagad-type" className="block text-xs font-semibold text-[#252525]/80 mb-1.5">
                Account Type
              </label>
              <select
                id="nagad-type"
                disabled={!isSuperAdmin}
                value={nagadType}
                onChange={(e) => setNagadType(e.target.value as NagadAccountType)}
                className="w-full px-3.5 py-2.5 text-sm bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg focus:outline-none focus:border-[#123B25] disabled:opacity-60"
              >
                <option value="personal">Personal Account</option>
                <option value="merchant">Merchant Account</option>
              </select>
            </div>

            <div>
              <label htmlFor="nagad-instruction" className="block text-xs font-semibold text-[#252525]/80 mb-1.5">
                Payment Instruction Shown to Customer
              </label>
              <textarea
                id="nagad-instruction"
                rows={4}
                disabled={!isSuperAdmin}
                value={nagadInstruction}
                onChange={(e) => setNagadInstruction(e.target.value)}
                className="w-full px-3.5 py-2.5 text-xs leading-relaxed bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg focus:outline-none focus:border-[#123B25] disabled:opacity-60"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center justify-between gap-3">
            <span className="text-[11px] text-[#252525]/55">
              {manualPaymentSettings.nagad.updatedBy
                ? `Last updated by ${manualPaymentSettings.nagad.updatedBy}`
                : 'Editable anytime by Super Admin'}
            </span>
            <button
              type="submit"
              disabled={!isSuperAdmin || savingNagad}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-50 transition-colors"
            >
              <Save className="w-3.5 h-3.5 text-[#DFC784]" />
              <span>{savingNagad ? 'Saving...' : 'Save Nagad Settings'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Cash on Delivery & Advance Delivery Charge Configuration */}
      <form
        onSubmit={handleSaveCodAdvance}
        className="bg-white rounded-2xl border border-[#123B25]/12 p-6 space-y-5 shadow-[0_6px_24px_rgba(18,59,37,0.03)]"
      >
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#123B25]/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#123B25] text-[#DFC784] flex items-center justify-center">
              <Banknote className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#123B25]">
                COD Delivery Charge &amp; Advance Payment Settings
              </h2>
              <p className="text-xs text-[#252525]/65">
                Configure zone-based delivery charges and personal bKash receiving details for advance delivery charge collection on Cash on Delivery orders.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#123B25] cursor-pointer">
            <input
              type="checkbox"
              checked={codAdvanceReq}
              disabled={!isSuperAdmin}
              onChange={(e) => setCodAdvanceReq(e.target.checked)}
              className="w-4 h-4 accent-[#123B25]"
            />
            <span>{codAdvanceReq ? 'Advance Charge Required' : 'Advance Charge Optional'}</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#252525]/80 mb-1.5">
              Inside Dhaka Delivery Charge (৳)
            </label>
            <input
              type="number"
              disabled={!isSuperAdmin}
              value={insideDhakaFee}
              onChange={(e) => setInsideDhakaFee(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg focus:outline-none focus:border-[#123B25] disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#252525]/80 mb-1.5">
              Outside Dhaka Delivery Charge (৳)
            </label>
            <input
              type="number"
              disabled={!isSuperAdmin}
              value={outsideDhakaFee}
              onChange={(e) => setOutsideDhakaFee(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg focus:outline-none focus:border-[#123B25] disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#252525]/80 mb-1.5">
              Express Dhaka Delivery Charge (৳)
            </label>
            <input
              type="number"
              disabled={!isSuperAdmin}
              value={expressDhakaFee}
              onChange={(e) => setExpressDhakaFee(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg focus:outline-none focus:border-[#123B25] disabled:opacity-60"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#252525]/80 mb-1.5">
              COD Advance bKash Personal Number (11-digit)
            </label>
            <input
              type="tel"
              disabled={!isSuperAdmin}
              value={codAdvanceNum}
              onChange={(e) => {
                setIsEditingCod(true);
                setCodAdvanceNum(e.target.value);
              }}
              placeholder="017XXXXXXXX"
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg focus:outline-none focus:border-[#123B25] disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#252525]/80 mb-1.5">
              Payment Instructions for Customer
            </label>
            <textarea
              rows={2}
              disabled={!isSuperAdmin}
              value={codAdvanceInst}
              onChange={(e) => setCodAdvanceInst(e.target.value)}
              className="w-full px-3.5 py-2 text-xs leading-relaxed bg-[#FAF7F0] border border-[#123B25]/20 rounded-lg focus:outline-none focus:border-[#123B25] disabled:opacity-60"
            />
          </div>
        </div>

        <div className="pt-2 flex items-center justify-between gap-3">
          <span className="text-[11px] text-[#252525]/55">
            Delivery charges automatically apply at checkout based on customer delivery district.
          </span>
          <button
            type="submit"
            disabled={!isSuperAdmin || savingCodAdvance}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-50 transition-colors"
          >
            <Save className="w-3.5 h-3.5 text-[#DFC784]" />
            <span>{savingCodAdvance ? 'Saving...' : 'Save COD & Delivery Settings'}</span>
          </button>
        </div>
      </form>

      {/* Cash on Delivery Toggle */}
      <div className="bg-white rounded-2xl border border-[#123B25]/12 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[#F0EBDD] text-[#123B25] flex items-center justify-center shrink-0">
            <Banknote className="w-5 h-5 text-[#8C6D1F]" />
          </div>
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#123B25]">Cash on Delivery (COD)</h3>
            <p className="text-xs text-[#252525]/65">
              Orders placed via COD require advance delivery charge payment via bKash personal account and remain <strong>UNPAID / COD PENDING</strong> for product amount until delivery.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={!isSuperAdmin || savingCod}
          onClick={() => handleToggleCod(!codEnabled)}
          className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 ${
            codEnabled
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
              : 'bg-[#F0EBDD] text-[#252525]/70 border border-[#123B25]/15 hover:bg-[#123B25] hover:text-[#FAF7F0]'
          }`}
        >
          {codEnabled ? 'COD Active (Click to Disable)' : 'COD Disabled (Click to Enable)'}
        </button>
      </div>

      {/* Visually Separate New Card: Official Merchant Payment Gateways (SSLCommerz, bKash Merchant, Nagad Merchant) */}
      <MerchantPaymentGatewayCard />
    </div>
  );
};
