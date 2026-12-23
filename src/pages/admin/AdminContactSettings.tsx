import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Mail,
  MessageCircle,
  Save,
  Send,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { StoreSettings } from '../../types/orliva';

function buildContactFormData(storeSettings: StoreSettings): StoreSettings {
  return {
    ...storeSettings,
    floatingContactWidgetEnabled: storeSettings.floatingContactWidgetEnabled ?? true,
    contactWidgetHeading: storeSettings.contactWidgetHeading ?? 'How can we help you?',
    contactWidgetWelcomeMessage:
      storeSettings.contactWidgetWelcomeMessage ??
      'Chat with our skincare experts via WhatsApp, Messenger, or Email.',
    bubblePosition: storeSettings.bubblePosition || 'bottom-right',
    bubbleSize: storeSettings.bubbleSize || 'normal',
    showContactLabels: storeSettings.showContactLabels ?? true,
    mobileVisibility: storeSettings.mobileVisibility ?? true,
    desktopVisibility: storeSettings.desktopVisibility ?? true,
    widgetTheme: storeSettings.widgetTheme || 'emerald',
    whatsappCountryCode: storeSettings.whatsappCountryCode || '+880',
    whatsappGreeting:
      storeSettings.whatsappGreeting ??
      'Hello ORLIVA! I would like to inquire about your skincare products.',
    messengerEnabled: storeSettings.messengerEnabled ?? true,
    facebookPageName: storeSettings.facebookPageName ?? 'ORLIVA Skincare',
    messengerUrl: storeSettings.messengerUrl ?? 'https://m.me/orliva',
    emailEnabled: storeSettings.emailEnabled ?? true,
    defaultEmailSubject:
      storeSettings.defaultEmailSubject ?? 'Inquiry regarding ORLIVA skincare products',
    whatsapp: storeSettings.whatsapp ?? '+8801332324447',
    whatsappEnabled: storeSettings.whatsappEnabled ?? true,
    supportEmail: storeSettings.supportEmail ?? 'support@orliva.bd',
  };
}

export const AdminContactSettings: React.FC = () => {
  const { storeSettings, updateStoreSettings, pushToast } = useStore();

  const [formData, setFormData] = useState<StoreSettings>(() => buildContactFormData(storeSettings));
  const [saving, setSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [saveError, setSaveError] = useState('');
  const isDirtyRef = useRef(false);
  const savingLockRef = useRef(false);

  const lastSavedDisplay = useMemo(() => {
    if (!storeSettings.updatedAt) return null;
    const d = new Date(storeSettings.updatedAt);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }, [storeSettings.updatedAt]);

  useEffect(() => {
    if (!isDirtyRef.current) {
      setFormData(buildContactFormData(storeSettings));
      setHasUnsavedChanges(false);
    }
  }, [storeSettings]);

  const handleToggle = (field: keyof StoreSettings) => {
    isDirtyRef.current = true;
    setHasUnsavedChanges(true);
    setSaveError('');
    setFormData((prev) => ({
      ...prev,
      [field]: !prev[field as keyof StoreSettings],
    }));
  };

  const handleChange = (field: keyof StoreSettings, val: unknown) => {
    isDirtyRef.current = true;
    setHasUnsavedChanges(true);
    setSaveError('');
    setFormData((prev) => ({
      ...prev,
      [field]: val,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingLockRef.current || saving) return;

    if (formData.messengerEnabled && formData.messengerUrl?.trim()) {
      try {
        const parsed = new URL(formData.messengerUrl.trim());
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new Error('invalid protocol');
        }
      } catch {
        const msg = 'Messenger / Page URL must be a valid https:// or http:// URL.';
        setSaveError(msg);
        pushToast(msg, 'error');
        return;
      }
    }

    if (formData.emailEnabled && formData.supportEmail?.trim()) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.supportEmail.trim())) {
        const msg = 'Business Support Email address format is invalid.';
        setSaveError(msg);
        pushToast(msg, 'error');
        return;
      }
    }

    savingLockRef.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const ok = await updateStoreSettings(
        {
          floatingContactWidgetEnabled: formData.floatingContactWidgetEnabled,
          contactWidgetHeading: formData.contactWidgetHeading,
          contactWidgetWelcomeMessage: formData.contactWidgetWelcomeMessage,
          bubblePosition: formData.bubblePosition,
          bubbleSize: formData.bubbleSize,
          showContactLabels: formData.showContactLabels,
          mobileVisibility: formData.mobileVisibility,
          desktopVisibility: formData.desktopVisibility,
          widgetTheme: formData.widgetTheme,
          whatsappCountryCode: formData.whatsappCountryCode,
          whatsappGreeting: formData.whatsappGreeting,
          messengerEnabled: formData.messengerEnabled,
          facebookPageName: formData.facebookPageName,
          messengerUrl: formData.messengerUrl,
          emailEnabled: formData.emailEnabled,
          defaultEmailSubject: formData.defaultEmailSubject,
          whatsapp: formData.whatsapp,
          whatsappEnabled: formData.whatsappEnabled,
          supportEmail: formData.supportEmail,
        },
        'Website Settings Saved Successfully',
        { onError: (msg) => setSaveError(msg) }
      );
      if (ok) {
        isDirtyRef.current = false;
        setHasUnsavedChanges(false);
        setSaveError('');
      }
    } finally {
      savingLockRef.current = false;
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 max-w-5xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-serif text-3xl font-semibold text-[#123B25]">
            Contact Widget &amp; Customer Support Settings
          </h2>
          <p className="text-xs text-neutral-600 mt-1">
            Configure the floating contact widget and manage multi-channel support channels (WhatsApp Business, Facebook Messenger, and Email) across the storefront.
          </p>
          <div className="flex flex-wrap items-center gap-3 mt-2 text-[11px]">
            {hasUnsavedChanges ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                <span>Unsaved Changes</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>All Changes Saved</span>
              </span>
            )}
            {lastSavedDisplay && (
              <span className="text-neutral-500">Last Saved: {lastSavedDisplay}</span>
            )}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-xl hover:bg-[#0B2618] shadow-sm disabled:opacity-60 shrink-0"
        >
          <Save className={`w-4 h-4 text-[#DFC784] ${saving ? 'animate-spin' : ''}`} />
          <span>{saving ? 'Saving Changes...' : 'Save Contact Settings'}</span>
        </button>
      </div>

      {saveError && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-red-900">Could not save contact settings</p>
              <p className="mt-0.5">{saveError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSaveError('')}
            className="text-red-600 hover:text-red-800 font-semibold shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. General Floating Bubble Settings */}
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5 shadow-xs">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-[#FAF7F0] text-[#123B25]">
                <Settings2 className="w-5 h-5" />
              </div>
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                Floating Bubble General Settings
              </h3>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(formData.floatingContactWidgetEnabled)}
                onChange={() => handleToggle('floatingContactWidgetEnabled')}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-neutral-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#123B25]" />
            </label>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Widget Heading Title
              </label>
              <input
                type="text"
                value={formData.contactWidgetHeading || ''}
                onChange={(e) => handleChange('contactWidgetHeading', e.target.value)}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
                placeholder="How can we help you?"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Welcome Message
              </label>
              <textarea
                rows={2}
                value={formData.contactWidgetWelcomeMessage || ''}
                onChange={(e) => handleChange('contactWidgetWelcomeMessage', e.target.value)}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg focus:outline-none focus:border-[#123B25]"
                placeholder="Chat with our skincare experts via WhatsApp, Messenger, or Email."
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  Bubble Position
                </label>
                <select
                  value={formData.bubblePosition || 'bottom-right'}
                  onChange={(e) => handleChange('bubblePosition', e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
                >
                  <option value="bottom-right">Bottom Right</option>
                  <option value="bottom-left">Bottom Left</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">
                  Bubble Size
                </label>
                <select
                  value={formData.bubbleSize || 'normal'}
                  onChange={(e) => handleChange('bubbleSize', e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
                >
                  <option value="normal">Normal</option>
                  <option value="large">Large</option>
                </select>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-neutral-100">
              <label className="flex items-center gap-2.5 text-xs text-neutral-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(formData.showContactLabels)}
                  onChange={() => handleToggle('showContactLabels')}
                  className="rounded border-neutral-300 accent-[#123B25]"
                />
                <span>Show Support Label on Floating Bubble</span>
              </label>
              <label className="flex items-center gap-2.5 text-xs text-neutral-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(formData.mobileVisibility)}
                  onChange={() => handleToggle('mobileVisibility')}
                  className="rounded border-neutral-300 accent-[#123B25]"
                />
                <span>Show on Mobile Devices</span>
              </label>
              <label className="flex items-center gap-2.5 text-xs text-neutral-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(formData.desktopVisibility)}
                  onChange={() => handleToggle('desktopVisibility')}
                  className="rounded border-neutral-300 accent-[#123B25]"
                />
                <span>Show on Desktop Browsers</span>
              </label>
            </div>
          </div>
        </div>

        {/* 2. WhatsApp Business Channel Settings */}
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5 shadow-xs">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-emerald-50 text-emerald-700">
                <MessageCircle className="w-5 h-5" />
              </div>
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                WhatsApp Business Integration
              </h3>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(formData.whatsappEnabled)}
                onChange={() => handleToggle('whatsappEnabled')}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-neutral-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600" />
            </label>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Business WhatsApp Number
              </label>
              <input
                type="text"
                value={formData.whatsapp || ''}
                onChange={(e) => handleChange('whatsapp', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg focus:outline-none focus:border-emerald-600"
                placeholder="+8801332324447"
              />
              <p className="text-[11px] text-neutral-500 mt-1">
                Include country code (e.g. +880 for Bangladesh).
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Default Greeting Message
              </label>
              <textarea
                rows={3}
                value={formData.whatsappGreeting || ''}
                onChange={(e) => handleChange('whatsappGreeting', e.target.value)}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg focus:outline-none focus:border-emerald-600"
                placeholder="Hello ORLIVA! I would like to inquire about your skincare products."
              />
              <p className="text-[11px] text-neutral-500 mt-1">
                Pre-filled when customers click Chat on WhatsApp.
              </p>
            </div>
          </div>
        </div>

        {/* 3. Facebook Messenger Channel Settings */}
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5 shadow-xs">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-blue-50 text-blue-700">
                <Send className="w-5 h-5" />
              </div>
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                Facebook Messenger Integration
              </h3>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(formData.messengerEnabled)}
                onChange={() => handleToggle('messengerEnabled')}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-neutral-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600" />
            </label>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Facebook Page Name
              </label>
              <input
                type="text"
                value={formData.facebookPageName || ''}
                onChange={(e) => handleChange('facebookPageName', e.target.value)}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg focus:outline-none focus:border-blue-600"
                placeholder="ORLIVA Skincare"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Messenger / Page URL
              </label>
              <input
                type="text"
                value={formData.messengerUrl || ''}
                onChange={(e) => handleChange('messengerUrl', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg focus:outline-none focus:border-blue-600"
                placeholder="https://m.me/orliva"
              />
            </div>
          </div>
        </div>

        {/* 4. Email Support Channel Settings */}
        <div className="bg-white rounded-2xl border border-neutral-200 p-6 space-y-5 shadow-xs">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-amber-50 text-amber-800">
                <Mail className="w-5 h-5" />
              </div>
              <h3 className="font-serif text-lg font-semibold text-[#123B25]">
                Email Support Integration
              </h3>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(formData.emailEnabled)}
                onChange={() => handleToggle('emailEnabled')}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-neutral-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-700" />
            </label>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Business Support Email
              </label>
              <input
                type="email"
                value={formData.supportEmail || ''}
                onChange={(e) => handleChange('supportEmail', e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg focus:outline-none focus:border-amber-700"
                placeholder="support@orliva.bd"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 mb-1">
                Default Email Subject
              </label>
              <input
                type="text"
                value={formData.defaultEmailSubject || ''}
                onChange={(e) => handleChange('defaultEmailSubject', e.target.value)}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg focus:outline-none focus:border-amber-700"
                placeholder="Inquiry regarding ORLIVA skincare products"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Save Bar */}
      <div className="bg-white rounded-2xl border border-neutral-200 p-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs text-neutral-600">
          <ShieldCheck className="w-4 h-4 text-emerald-700" />
          <span>All contact settings persist instantly in Firebase Firestore and apply immediately across the storefront.</span>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#123B25] text-[#FAF7F0] text-xs font-medium rounded-xl hover:bg-[#0B2618] shadow-sm disabled:opacity-60"
        >
          <Save className={`w-4 h-4 text-[#DFC784] ${saving ? 'animate-spin' : ''}`} />
          <span>{saving ? 'Saving...' : 'Save Changes'}</span>
        </button>
      </div>
    </form>
  );
};
