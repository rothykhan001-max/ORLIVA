import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  Globe,
  Image as ImageIcon,
  Languages,
  Loader2,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { isFirebaseStorageUrl, isLegacyLocalMediaPath } from '../ImageUploader';
import { useStore } from '../../context/StoreContext';
import { independentFetch, readCsrfCookie } from '../../lib/independentApi';
import type {
  Product,
  ProductResearchMatchCandidate,
  ProductResearchMeta,
  TranslationStatus,
} from '../../types/orliva';
import {
  buildProductResearchFingerprint,
  computeTranslationStatus,
  getLocalizedImportantNotes,
  getProductNameBn,
  getProductNameEn,
  getProductTagsBn,
  getProductTagsEn,
  getProductTitleBn,
  getProductTitleEn,
  splitBulletText,
  splitTagsText,
  TRANSLATION_STATUS_META,
} from '../../utils/productLocalization';

interface ProductTranslationEditorProps {
  draft: Product;
  onChange: (next: Product) => void;
  onApproveAndSave?: (productToSave: Product) => Promise<void> | void;
  savingProduct?: boolean;
  imageUploading?: boolean;
  imageSaving?: boolean;
  idPrefix?: string;
}

type PendingAiOverwriteAction = 'research_and_generate' | 'regenerate' | 'en_to_bn' | null;

function isSafeHttpUrl(url: string | undefined): boolean {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
}

async function prepareImageInputForServer(rawUrl: string): Promise<string> {
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('blob:')) return trimmed;
  const resp = await fetch(trimmed);
  if (!resp.ok) {
    throw new Error(`Unable to read local browser image preview (HTTP ${resp.status}). Please re-upload the image.`);
  }
  const blob = await resp.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to encode uploaded image to base64 for Gemini Vision.'));
    reader.readAsDataURL(blob);
  });
}

function formatApiFailure(
  resp: Response,
  rawJson: { error?: string; errorCode?: string; stage?: string },
  rawText: string,
  actionLabel: string
): string {
  if (rawJson.error) {
    const meta = [rawJson.errorCode, rawJson.stage ? `stage: ${rawJson.stage}` : '']
      .filter(Boolean)
      .join(' · ');
    return meta ? `${rawJson.error} [${meta}]` : rawJson.error;
  }
  if (resp.status === 413) {
    return 'Product image payload exceeded the server request size limit (HTTP 413). Upload a smaller JPEG/PNG/WebP image under 5MB.';
  }
  if (resp.status === 401 || resp.status === 403) {
    return `Authentication or permission denied (HTTP ${resp.status}). Sign in again with a verified ORLIVA staff account.`;
  }
  if (resp.status === 429) {
    return 'AI rate limit or daily quota reached (HTTP 429). Wait a few seconds or check Gemini API billing in Settings > Secrets.';
  }
  if (resp.status === 504) {
    return `${actionLabel} timed out at the gateway (HTTP 504). Please retry.`;
  }
  const snippet = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
  return `${actionLabel} failed (HTTP ${resp.status}${resp.statusText ? ` ${resp.statusText}` : ''})${
    snippet ? `: ${snippet}` : '.'
  } You can still enter descriptions manually.`;
}

export const ProductTranslationEditor: React.FC<ProductTranslationEditorProps> = ({
  draft,
  onChange,
  onApproveAndSave,
  savingProduct = false,
  imageUploading = false,
  imageSaving = false,
  idPrefix = 'pte',
}) => {
  const { firebaseUser, pushToast, aiFeaturesEnabled, geminiConfigured } = useStore();

  const [viewMode, setViewMode] = useState<'side_by_side' | 'en' | 'bn'>('side_by_side');
  const [refineOpen, setRefineOpen] = useState(false);
  const [refineInstructions, setRefineInstructions] = useState('');

  // Local text state for comma-separated tags so typing commas doesn't flicker
  const [tagsEnInput, setTagsEnInput] = useState(() => getProductTagsEn(draft).join(', '));
  const [tagsBnInput, setTagsBnInput] = useState(() => getProductTagsBn(draft).join(', '));

  const [aiLoadingAction, setAiLoadingAction] = useState<string | null>(null);
  const [aiError, setAiError] = useState('');
  const [pendingOverwriteAction, setPendingOverwriteAction] = useState<PendingAiOverwriteAction>(null);
  const [pendingMatchCandidate, setPendingMatchCandidate] = useState<ProductResearchMatchCandidate | undefined>(
    undefined
  );

  // Strict race-condition & cross-product leakage protection
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const latestDraftRef = useRef(draft);
  latestDraftRef.current = draft;

  const nameEn = getProductNameEn(draft);
  const nameBn = getProductNameBn(draft);
  const titleEn = getProductTitleEn(draft);
  const titleBn = getProductTitleBn(draft);
  const tagsEn = getProductTagsEn(draft);
  const tagsBn = getProductTagsBn(draft);

  const primaryImageUrl = (draft.imageUrl || draft.gallery?.[0] || '').trim();
  const activeFingerprint = useMemo(
    () =>
      buildProductResearchFingerprint({
        productId: draft.id,
        nameEn,
        brand: draft.brand,
        imageUrl: primaryImageUrl,
      }),
    [draft.id, nameEn, draft.brand, primaryImageUrl]
  );
  const activeFingerprintRef = useRef(activeFingerprint);
  activeFingerprintRef.current = activeFingerprint;

  // Cancel in-flight requests and reset local editor controls strictly when switching products
  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestSeqRef.current += 1;
    setAiLoadingAction(null);
    setAiError('');
    setPendingOverwriteAction(null);
    setPendingMatchCandidate(undefined);
    setRefineInstructions('');
    setTagsEnInput(getProductTagsEn(draft).join(', '));
    setTagsBnInput(getProductTagsBn(draft).join(', '));
  }, [draft.id]);

  // Cancel stale in-flight request if name, brand, or image changes mid-flight
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const shortEn = draft.shortDescriptionI18n?.en ?? draft.shortDescription ?? '';
  const shortBn = draft.shortDescriptionI18n?.bn ?? draft.shortDescriptionBn ?? '';
  const descEn = draft.descriptionI18n?.en ?? draft.description ?? '';
  const descBn = draft.descriptionI18n?.bn ?? draft.descriptionBn ?? '';
  const aboutEn = draft.aboutProductI18n?.en ?? draft.aboutProduct ?? '';
  const aboutBn = draft.aboutProductI18n?.bn ?? draft.aboutProductBn ?? '';

  const benefitsEnText =
    draft.benefits ??
    draft.benefitsI18n?.en ??
    (draft.benefitsList?.en?.length ? draft.benefitsList.en.join('\n') : '');
  const benefitsBnText =
    draft.benefitsBn ??
    draft.benefitsI18n?.bn ??
    (draft.benefitsList?.bn?.length ? draft.benefitsList.bn.join('\n') : '');

  const featuresEnText =
    draft.features ??
    draft.featuresI18n?.en ??
    (draft.featuresList?.en?.length ? draft.featuresList.en.join('\n') : '');
  const featuresBnText =
    draft.featuresBn ??
    draft.featuresI18n?.bn ??
    (draft.featuresList?.bn?.length ? draft.featuresList.bn.join('\n') : '');

  const ingredientsEn = draft.ingredientsI18n?.en ?? draft.ingredients ?? '';
  const ingredientsBn = draft.ingredientsI18n?.bn ?? draft.ingredientsBn ?? '';
  const ingredientBenefitsEn = draft.ingredientBenefitsI18n?.en ?? draft.ingredientBenefits ?? '';
  const ingredientBenefitsBn = draft.ingredientBenefitsI18n?.bn ?? draft.ingredientBenefitsBn ?? '';
  const whyChooseEn = draft.whyChooseThisI18n?.en ?? draft.whyChooseThis ?? '';
  const whyChooseBn = draft.whyChooseThisI18n?.bn ?? draft.whyChooseThisBn ?? '';

  const usageEn = {
    howToUse: draft.usageInstructions?.en?.howToUse ?? draft.howToUse ?? '',
    whenToUse: draft.usageInstructions?.en?.whenToUse ?? '',
    recommendedFrequency: draft.usageInstructions?.en?.recommendedFrequency ?? '',
    importantNotes:
      draft.importantNotes ??
      draft.importantNotesI18n?.en ??
      draft.usageInstructions?.en?.importantNotes ??
      '',
  };

  const usageBn = {
    howToUse: draft.usageInstructions?.bn?.howToUse ?? draft.howToUseBn ?? '',
    whenToUse: draft.usageInstructions?.bn?.whenToUse ?? '',
    recommendedFrequency: draft.usageInstructions?.bn?.recommendedFrequency ?? '',
    importantNotes:
      draft.importantNotesBn ??
      draft.importantNotesI18n?.bn ??
      draft.usageInstructions?.bn?.importantNotes ??
      '',
  };

  const suitability = draft.suitability || {};
  const researchMeta = draft.researchMeta;
  const isResearchStale = Boolean(
    researchMeta && researchMeta.fingerprint && researchMeta.fingerprint !== activeFingerprint
  );

  const effectiveStatus: TranslationStatus = computeTranslationStatus(draft);
  const statusMeta = TRANSLATION_STATUS_META[effectiveStatus];

  const hasApprovedBengali =
    effectiveStatus === 'approved' && Boolean(nameBn.trim() || descBn.trim());

  const getAuthHeaders = async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const csrf = readCsrfCookie();
    if (csrf) {
      headers['X-CSRF-Token'] = csrf;
    }
    if (firebaseUser && typeof firebaseUser.getIdToken === 'function') {
      try {
        const token = await firebaseUser.getIdToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      } catch {
        // Non-blocking fallback
      }
    }
    return headers;
  };

  const updateEnglishText = (patch: Partial<Product>, updatedStatus?: TranslationStatus) => {
    const nextStatus =
      updatedStatus ??
      (draft.translationStatus === 'approved' && (nameBn.trim() || descBn.trim())
        ? 'needs_review'
        : draft.translationStatus);

    onChange({
      ...draft,
      ...patch,
      translationStatus: nextStatus,
      englishContentUpdatedAt: new Date().toISOString(),
    });
  };

  const updateBengaliText = (patch: Partial<Product>) => {
    const nowIso = new Date().toISOString();
    const candidate: Product = {
      ...draft,
      ...patch,
      translationUpdatedAt: nowIso,
    };
    const nextStatus =
      draft.translationStatus === 'approved'
        ? 'approved'
        : computeTranslationStatus({
            ...candidate,
            translationStatus: 'translation_generated',
          });
    onChange({
      ...candidate,
      translationStatus: nextStatus,
    });
  };

  const handleTagsInputChange = (lang: 'en' | 'bn', rawText: string) => {
    const parsed = splitTagsText(rawText);
    if (lang === 'en') {
      setTagsEnInput(rawText);
      updateEnglishText({
        tags: parsed,
        tagsI18n: { en: parsed, bn: tagsBn },
      });
    } else {
      setTagsBnInput(rawText);
      updateBengaliText({
        tagsBn: parsed,
        tagsI18n: { en: tagsEn, bn: parsed },
      });
    }
  };

  const handleBenefitsTextChange = (lang: 'en' | 'bn', rawText: string) => {
    const items = splitBulletText(rawText);
    if (lang === 'en') {
      updateEnglishText({
        benefits: rawText,
        benefitsI18n: { en: rawText, bn: benefitsBnText },
        benefitsList: {
          en: items,
          bn: draft.benefitsList?.bn || splitBulletText(benefitsBnText),
        },
      });
    } else {
      updateBengaliText({
        benefitsBn: rawText,
        benefitsI18n: { en: benefitsEnText, bn: rawText },
        benefitsList: {
          en: draft.benefitsList?.en || splitBulletText(benefitsEnText),
          bn: items,
        },
      });
    }
  };

  const handleFeaturesTextChange = (lang: 'en' | 'bn', rawText: string) => {
    const items = splitBulletText(rawText);
    if (lang === 'en') {
      updateEnglishText({
        features: rawText,
        featuresI18n: { en: rawText, bn: featuresBnText },
        featuresList: {
          en: items,
          bn: draft.featuresList?.bn || splitBulletText(featuresBnText),
        },
      });
    } else {
      updateBengaliText({
        featuresBn: rawText,
        featuresI18n: { en: featuresEnText, bn: rawText },
        featuresList: {
          en: draft.featuresList?.en || splitBulletText(featuresEnText),
          bn: items,
        },
      });
    }
  };

  const handleUsageChange = (
    lang: 'en' | 'bn',
    field: 'howToUse' | 'whenToUse' | 'recommendedFrequency' | 'importantNotes',
    value: string
  ) => {
    const nextUsage = {
      en: { ...usageEn },
      bn: { ...usageBn },
    };
    nextUsage[lang][field] = value;

    if (lang === 'en') {
      updateEnglishText({
        howToUse: nextUsage.en.howToUse,
        importantNotes: nextUsage.en.importantNotes,
        importantNotesI18n: {
          en: nextUsage.en.importantNotes,
          bn: nextUsage.bn.importantNotes,
        },
        usageInstructions: nextUsage,
      });
    } else {
      updateBengaliText({
        howToUseBn: nextUsage.bn.howToUse,
        importantNotesBn: nextUsage.bn.importantNotes,
        importantNotesI18n: {
          en: nextUsage.en.importantNotes,
          bn: nextUsage.bn.importantNotes,
        },
        usageInstructions: nextUsage,
      });
    }
  };

  const handleSuitabilityFieldChange = (
    field: 'skinType' | 'hairType' | 'purpose' | 'texture',
    lang: 'en' | 'bn',
    value: string
  ) => {
    const key = lang === 'en' ? field : (`${field}Bn` as const);
    const nextSuitability = {
      ...suitability,
      [key]: value,
    };
    if (lang === 'en') {
      updateEnglishText({ suitability: nextSuitability });
    } else {
      updateBengaliText({ suitability: nextSuitability });
    }
  };

  const executeProductResearch = async (
    mode: 'research_and_generate' | 'regenerate' | 'refine',
    options?: {
      forceOverwriteBn?: boolean;
      selectedCandidate?: ProductResearchMatchCandidate;
    }
  ) => {
    const cleanNameEn = nameEn.trim();
    if (imageUploading || imageSaving) {
      setAiError(
        'Please wait until the product image upload finishes and saves before running AI Vision Research.'
      );
      return;
    }
    if (!cleanNameEn) {
      setAiError('Product Name (English) is required before starting AI Product Research.');
      return;
    }
    if (!primaryImageUrl) {
      setAiError(
        'Main Product Image is required for multimodal visual recognition. Upload or select an image below first.'
      );
      return;
    }
    if (mode !== 'refine' && hasApprovedBengali && !options?.forceOverwriteBn) {
      setPendingMatchCandidate(options?.selectedCandidate);
      setPendingOverwriteAction(mode);
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++requestSeqRef.current;
    const requestProductId = draft.id;
    const requestFingerprint = activeFingerprint;

    setPendingOverwriteAction(null);
    setPendingMatchCandidate(undefined);
    setAiError('');
    setAiLoadingAction(mode);

    try {
      const preparedPrimaryImage = await prepareImageInputForServer(primaryImageUrl);
      const preparedGallery = await Promise.all(
        (draft.gallery || [])
          .filter(Boolean)
          .slice(0, 3)
          .map((u) => prepareImageInputForServer(u).catch(() => u))
      );

      const payload: Record<string, unknown> = {
        productId: requestProductId,
        nameEn: cleanNameEn,
        imageUrl: preparedPrimaryImage,
        imageStoragePath: draft.imageStoragePath || undefined,
        galleryImages: preparedGallery,
        brand: draft.brand,
        category: draft.category,
        productType: draft.productType,
        size: draft.size,
        countryOfOrigin: draft.countryOfOrigin,
        titleEn: titleEn || undefined,
        tagsEn: tagsEn.length > 0 ? tagsEn : undefined,
        selectedMatchCandidate: options?.selectedCandidate,
        mode,
        fingerprint: requestFingerprint,
      };

      if (mode === 'refine') {
        payload.refineInstructions =
          refineInstructions.trim() ||
          'Polish clarity, e-commerce formatting, and natural Bengali customer phrasing while preserving verified facts.';
        payload.existingDraftForRefine = {
          titleEn,
          shortDescriptionEn: shortEn,
          descriptionEn: descEn,
          aboutProductEn: aboutEn,
          benefitsEn: splitBulletText(benefitsEnText),
          featuresEn: splitBulletText(featuresEnText),
          ingredientsEn,
          ingredientBenefitsEn,
          howToUseEn: usageEn.howToUse,
          importantNotesEn: usageEn.importantNotes,
          whyChooseThisEn: whyChooseEn,
        };
      }

      if (!aiFeaturesEnabled || !geminiConfigured) {
        throw new Error(
          !aiFeaturesEnabled
            ? 'Gemini AI is disabled in Settings → Gemini AI Configuration. You can fill all fields manually.'
            : 'Gemini API key is not configured (server GEMINI_API_KEY or Settings → Gemini AI Configuration). You can fill all fields manually.'
        );
      }
      const resp = await independentFetch('/api/ai/research-product', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const rawText = await resp.text();
      let rawJson: {
        ok?: boolean;
        error?: string;
        errorCode?: string;
        stage?: string;
        data?: {
          productId: string;
          fingerprint: string;
          content: {
            nameBn?: string;
            titleEn?: string;
            titleBn?: string;
            tagsEn?: string[];
            tagsBn?: string[];
            shortDescriptionEn?: string;
            shortDescriptionBn?: string;
            descriptionEn?: string;
            descriptionBn?: string;
            aboutProductEn?: string;
            aboutProductBn?: string;
            benefitsEn?: string[];
            benefitsBn?: string[];
            featuresEn?: string[];
            featuresBn?: string[];
            howToUseEn?: string;
            whenToUseEn?: string;
            recommendedFrequencyEn?: string;
            importantNotesEn?: string;
            howToUseBn?: string;
            whenToUseBn?: string;
            recommendedFrequencyBn?: string;
            importantNotesBn?: string;
            whyChooseThisEn?: string;
            whyChooseThisBn?: string;
            skinTypeEn?: string;
            skinTypeBn?: string;
            hairTypeEn?: string;
            hairTypeBn?: string;
            purposeEn?: string;
            purposeBn?: string;
            textureEn?: string;
            textureBn?: string;
            ingredientsEn?: string;
            ingredientsBn?: string;
            ingredientBenefitsEn?: string;
            ingredientBenefitsBn?: string;
            seoSummaryEn?: string;
            seoSummaryBn?: string;
          };
          researchMeta: ProductResearchMeta;
        };
      } = {};
      try {
        rawJson = rawText ? (JSON.parse(rawText) as typeof rawJson) : {};
      } catch {
        rawJson = {};
      }

      // Strictly discard response if request was superseded or draft name/image/product changed mid-flight
      if (
        seq !== requestSeqRef.current ||
        requestFingerprint !== activeFingerprintRef.current ||
        latestDraftRef.current.id !== requestProductId
      ) {
        return;
      }

      if (!resp.ok || !rawJson.ok || !rawJson.data) {
        setAiError(formatApiFailure(resp, rawJson, rawText, 'AI product research'));
        return;
      }

      const currentDraft = latestDraftRef.current;
      const { content: c, researchMeta: meta } = rawJson.data;
      const nowIso = new Date().toISOString();

      // If image was completely unclear, update researchMeta only without wiping manual text
      if (meta.identityStatus === 'unclear_image') {
        onChange({
          ...currentDraft,
          researchMeta: meta,
        });
        setAiError(
          meta.unclearImageReason ||
            'Uploaded image is unclear. Please upload a sharper front photo of the product.'
        );
        return;
      }

      const nextTagsEn = c.tagsEn && c.tagsEn.length > 0 ? c.tagsEn : tagsEn;
      const nextTagsBn = c.tagsBn && c.tagsBn.length > 0 ? c.tagsBn : tagsBn;
      const nextBenefitsEn = c.benefitsEn || [];
      const nextBenefitsBn = c.benefitsBn || [];
      const nextFeaturesEn = c.featuresEn || [];
      const nextFeaturesBn = c.featuresBn || [];

      const nextNameBn = c.nameBn || nameBn;
      const nextTitleEn = c.titleEn || titleEn;
      const nextTitleBn = c.titleBn || titleBn;
      const nextShortEn = c.shortDescriptionEn || '';
      const nextShortBn = c.shortDescriptionBn || '';
      const nextDescEn = c.descriptionEn || '';
      const nextDescBn = c.descriptionBn || '';
      const nextAboutEn = c.aboutProductEn || '';
      const nextAboutBn = c.aboutProductBn || '';
      const nextIngredientsEn = c.ingredientsEn || '';
      const nextIngredientsBn = c.ingredientsBn || '';
      const nextIngBenefitsEn = c.ingredientBenefitsEn || '';
      const nextIngBenefitsBn = c.ingredientBenefitsBn || '';
      const nextWhyEn = c.whyChooseThisEn || '';
      const nextWhyBn = c.whyChooseThisBn || '';

      const nextUsageEn = {
        howToUse: c.howToUseEn || '',
        whenToUse: c.whenToUseEn || '',
        recommendedFrequency: c.recommendedFrequencyEn || '',
        importantNotes: c.importantNotesEn || '',
      };
      const nextUsageBn = {
        howToUse: c.howToUseBn || '',
        whenToUse: c.whenToUseBn || '',
        recommendedFrequency: c.recommendedFrequencyBn || '',
        importantNotes: c.importantNotesBn || '',
      };

      setTagsEnInput(nextTagsEn.join(', '));
      setTagsBnInput(nextTagsBn.join(', '));

      onChange({
        ...currentDraft,
        nameBn: nextNameBn,
        nameI18n: { en: cleanNameEn, bn: nextNameBn },
        title: nextTitleEn,
        titleBn: nextTitleBn,
        titleI18n: { en: nextTitleEn, bn: nextTitleBn },
        tags: nextTagsEn,
        tagsBn: nextTagsBn,
        tagsI18n: { en: nextTagsEn, bn: nextTagsBn },
        shortDescription: nextShortEn,
        shortDescriptionBn: nextShortBn,
        shortDescriptionI18n: { en: nextShortEn, bn: nextShortBn },
        description: nextDescEn,
        descriptionBn: nextDescBn,
        descriptionI18n: { en: nextDescEn, bn: nextDescBn },
        aboutProduct: nextAboutEn,
        aboutProductBn: nextAboutBn,
        aboutProductI18n: { en: nextAboutEn, bn: nextAboutBn },
        benefits: nextBenefitsEn.join('\n'),
        benefitsBn: nextBenefitsBn.join('\n'),
        benefitsI18n: { en: nextBenefitsEn.join('\n'), bn: nextBenefitsBn.join('\n') },
        benefitsList: { en: nextBenefitsEn, bn: nextBenefitsBn },
        features: nextFeaturesEn.join('\n'),
        featuresBn: nextFeaturesBn.join('\n'),
        featuresI18n: { en: nextFeaturesEn.join('\n'), bn: nextFeaturesBn.join('\n') },
        featuresList: { en: nextFeaturesEn, bn: nextFeaturesBn },
        howToUse: nextUsageEn.howToUse,
        howToUseBn: nextUsageBn.howToUse,
        importantNotes: nextUsageEn.importantNotes,
        importantNotesBn: nextUsageBn.importantNotes,
        importantNotesI18n: { en: nextUsageEn.importantNotes, bn: nextUsageBn.importantNotes },
        whyChooseThis: nextWhyEn,
        whyChooseThisBn: nextWhyBn,
        whyChooseThisI18n: { en: nextWhyEn, bn: nextWhyBn },
        usageInstructions: { en: nextUsageEn, bn: nextUsageBn },
        ingredients: nextIngredientsEn,
        ingredientsBn: nextIngredientsBn,
        ingredientsI18n: { en: nextIngredientsEn, bn: nextIngredientsBn },
        ingredientBenefits: nextIngBenefitsEn,
        ingredientBenefitsBn: nextIngBenefitsBn,
        ingredientBenefitsI18n: { en: nextIngBenefitsEn, bn: nextIngBenefitsBn },
        suitability: {
          skinType: c.skinTypeEn || '',
          skinTypeBn: c.skinTypeBn || '',
          hairType: c.hairTypeEn || '',
          hairTypeBn: c.hairTypeBn || '',
          purpose: c.purposeEn || '',
          purposeBn: c.purposeBn || '',
          texture: c.textureEn || '',
          textureBn: c.textureBn || '',
        },
        seoSummary: {
          en: c.seoSummaryEn || currentDraft.seoSummary?.en || '',
          bn: c.seoSummaryBn || currentDraft.seoSummary?.bn || '',
        },
        seoDescription: c.seoSummaryEn || currentDraft.seoDescription,
        researchMeta: meta,
        translationStatus: 'translation_generated',
        translationUpdatedAt: nowIso,
        englishContentUpdatedAt: nowIso,
      });

      if (meta.identityStatus === 'mismatch') {
        pushToast(
          'Product researched, but a visual/name mismatch was detected. Please review the Research panel carefully.',
          'info'
        );
      } else if (meta.identityStatus === 'ambiguous_matches') {
        pushToast(
          'Multiple possible product matches found. Review candidates in the Research panel or edit descriptions directly.',
          'info'
        );
      } else if (meta.searchStatus === 'vision_only_search_failed') {
        pushToast(
          'Image analyzed via Gemini Vision and cautious bilingual copy generated. Live web search found no external listing—review unverified fields before saving.',
          'info'
        );
      } else {
        pushToast(
          mode === 'refine'
            ? 'Researched product descriptions refined.'
            : meta.searchStatus === 'public_web_fallback'
              ? 'Product analyzed via Gemini Vision + Live Public Web Search & bilingual descriptions generated.'
              : 'Product researched via Vision + Live Google Search & bilingual descriptions generated.',
          'success'
        );
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      if (seq === requestSeqRef.current) {
        const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
        setAiError(
          `Network or client error while contacting the AI product research server${detail}. You can still enter or edit descriptions manually.`
        );
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setAiLoadingAction(null);
      }
    }
  };

  const executeTranslate = async (direction: 'en_to_bn' | 'bn_to_en', forceOverwriteBn = false) => {
    if (direction === 'en_to_bn' && !nameEn.trim() && !titleEn.trim() && !descEn.trim()) {
      setAiError('Enter English product name, title, or description before translating to Bengali.');
      return;
    }
    if (direction === 'bn_to_en' && !nameBn.trim() && !titleBn.trim() && !descBn.trim()) {
      setAiError('Enter Bengali product name, title, or description before translating to English.');
      return;
    }
    if (direction === 'en_to_bn' && hasApprovedBengali && !forceOverwriteBn) {
      setPendingOverwriteAction('en_to_bn');
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++requestSeqRef.current;
    const requestFingerprint = activeFingerprint;

    setPendingOverwriteAction(null);
    setAiError('');
    setAiLoadingAction(direction);

    try {
      const sourcePayload =
        direction === 'en_to_bn'
          ? {
              direction,
              name: nameEn,
              title: titleEn,
              tags: tagsEn,
              brand: draft.brand,
              category: draft.category,
              shortDescription: shortEn,
              description: descEn,
              aboutProduct: aboutEn,
              benefits: splitBulletText(benefitsEnText),
              features: splitBulletText(featuresEnText),
              ingredients: ingredientsEn,
              ingredientBenefits: ingredientBenefitsEn,
              howToUse: usageEn.howToUse,
              whenToUse: usageEn.whenToUse,
              recommendedFrequency: usageEn.recommendedFrequency,
              importantNotes: usageEn.importantNotes,
              whyChooseThis: whyChooseEn,
              skinType: suitability.skinType || '',
              hairType: suitability.hairType || '',
              purpose: suitability.purpose || '',
              texture: suitability.texture || '',
              seoSummary: draft.seoSummary?.en || draft.seoDescription || '',
            }
          : {
              direction,
              name: nameBn,
              title: titleBn,
              tags: tagsBn,
              brand: draft.brand,
              category: draft.category,
              shortDescription: shortBn,
              description: descBn,
              aboutProduct: aboutBn,
              benefits: splitBulletText(benefitsBnText),
              features: splitBulletText(featuresBnText),
              ingredients: ingredientsBn,
              ingredientBenefits: ingredientBenefitsBn,
              howToUse: usageBn.howToUse,
              whenToUse: usageBn.whenToUse,
              recommendedFrequency: usageBn.recommendedFrequency,
              importantNotes: usageBn.importantNotes,
              whyChooseThis: whyChooseBn,
              skinType: suitability.skinTypeBn || '',
              hairType: suitability.hairTypeBn || '',
              purpose: suitability.purposeBn || '',
              texture: suitability.textureBn || '',
              seoSummary: draft.seoSummary?.bn || '',
            };

      if (!aiFeaturesEnabled || !geminiConfigured) {
        throw new Error(
          !aiFeaturesEnabled
            ? 'Gemini AI translation is disabled in Settings → Gemini AI Configuration. You can translate manually.'
            : 'Gemini API key is not configured (server GEMINI_API_KEY or Settings → Gemini AI Configuration). You can translate manually.'
        );
      }
      const resp = await independentFetch('/api/ai/translate-product', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify(sourcePayload),
        signal: controller.signal,
      });

      const rawText = await resp.text();
      let rawJson: {
        ok?: boolean;
        error?: string;
        errorCode?: string;
        stage?: string;
        data?: {
          name?: string;
          title?: string;
          tags?: string[];
          shortDescription?: string;
          description?: string;
          aboutProduct?: string;
          benefits?: string[];
          features?: string[];
          ingredients?: string;
          ingredientBenefits?: string;
          howToUse?: string;
          whenToUse?: string;
          recommendedFrequency?: string;
          importantNotes?: string;
          whyChooseThis?: string;
          skinType?: string;
          hairType?: string;
          purpose?: string;
          texture?: string;
          seoSummary?: string;
        };
      } = {};
      try {
        rawJson = rawText ? (JSON.parse(rawText) as typeof rawJson) : {};
      } catch {
        rawJson = {};
      }

      if (seq !== requestSeqRef.current || requestFingerprint !== activeFingerprintRef.current) {
        return;
      }

      const tr = rawJson.data;
      if (!resp.ok || !rawJson.ok || !tr) {
        setAiError(formatApiFailure(resp, rawJson, rawText, 'AI translation'));
        return;
      }

      const currentDraft = latestDraftRef.current;
      const nowIso = new Date().toISOString();

      if (direction === 'en_to_bn') {
        const nextNameBn = tr.name || nameBn;
        const nextTitleBn = tr.title || titleBn;
        const nextTagsBn = tr.tags && tr.tags.length > 0 ? tr.tags : tagsBn;
        const nextShortBn = tr.shortDescription || shortBn;
        const nextDescBn = tr.description || descBn;
        const nextAboutBn = tr.aboutProduct || aboutBn;
        const nextBenefitsBn =
          tr.benefits && tr.benefits.length > 0 ? tr.benefits : splitBulletText(benefitsBnText);
        const nextFeaturesBn =
          tr.features && tr.features.length > 0 ? tr.features : splitBulletText(featuresBnText);
        const nextNotesBn = tr.importantNotes || usageBn.importantNotes;
        const nextWhyBn = tr.whyChooseThis || whyChooseBn;
        const nextIngBn = tr.ingredients || ingredientsBn;
        const nextIngBenefitsBn = tr.ingredientBenefits || ingredientBenefitsBn;

        setTagsBnInput(nextTagsBn.join(', '));

        onChange({
          ...currentDraft,
          nameBn: nextNameBn,
          nameI18n: { en: nameEn, bn: nextNameBn },
          titleBn: nextTitleBn,
          titleI18n: { en: titleEn, bn: nextTitleBn },
          tagsBn: nextTagsBn,
          tagsI18n: { en: tagsEn, bn: nextTagsBn },
          shortDescriptionBn: nextShortBn,
          shortDescriptionI18n: { en: shortEn, bn: nextShortBn },
          descriptionBn: nextDescBn,
          descriptionI18n: { en: descEn, bn: nextDescBn },
          aboutProductBn: nextAboutBn,
          aboutProductI18n: { en: aboutEn, bn: nextAboutBn },
          benefitsBn: nextBenefitsBn.join('\n'),
          benefitsI18n: { en: benefitsEnText, bn: nextBenefitsBn.join('\n') },
          benefitsList: { en: splitBulletText(benefitsEnText), bn: nextBenefitsBn },
          featuresBn: nextFeaturesBn.join('\n'),
          featuresI18n: { en: featuresEnText, bn: nextFeaturesBn.join('\n') },
          featuresList: { en: splitBulletText(featuresEnText), bn: nextFeaturesBn },
          howToUseBn: tr.howToUse || usageBn.howToUse,
          importantNotesBn: nextNotesBn,
          importantNotesI18n: { en: usageEn.importantNotes, bn: nextNotesBn },
          whyChooseThisBn: nextWhyBn,
          whyChooseThisI18n: { en: whyChooseEn, bn: nextWhyBn },
          usageInstructions: {
            en: usageEn,
            bn: {
              howToUse: tr.howToUse || usageBn.howToUse,
              whenToUse: tr.whenToUse || usageBn.whenToUse,
              recommendedFrequency: tr.recommendedFrequency || usageBn.recommendedFrequency,
              importantNotes: nextNotesBn,
            },
          },
          ingredientsBn: nextIngBn,
          ingredientsI18n: { en: ingredientsEn, bn: nextIngBn },
          ingredientBenefitsBn: nextIngBenefitsBn,
          ingredientBenefitsI18n: { en: ingredientBenefitsEn, bn: nextIngBenefitsBn },
          suitability: {
            skinType: suitability.skinType || '',
            skinTypeBn: tr.skinType || suitability.skinTypeBn || '',
            hairType: suitability.hairType || '',
            hairTypeBn: tr.hairType || suitability.hairTypeBn || '',
            purpose: suitability.purpose || '',
            purposeBn: tr.purpose || suitability.purposeBn || '',
            texture: suitability.texture || '',
            textureBn: tr.texture || suitability.textureBn || '',
          },
          seoSummary: {
            en: currentDraft.seoSummary?.en || currentDraft.seoDescription || '',
            bn: tr.seoSummary || currentDraft.seoSummary?.bn || '',
          },
          translationStatus: 'translation_generated',
          translationUpdatedAt: nowIso,
        });
        pushToast('Generated natural Bengali translations from English product fields. Review & save when ready.');
      } else {
        const nextNameEn = tr.name || nameEn;
        const nextTitleEn = tr.title || titleEn;
        const nextTagsEn = tr.tags && tr.tags.length > 0 ? tr.tags : tagsEn;
        const nextShortEn = tr.shortDescription || shortEn;
        const nextDescEn = tr.description || descEn;
        const nextAboutEn = tr.aboutProduct || aboutEn;
        const nextBenefitsEn =
          tr.benefits && tr.benefits.length > 0 ? tr.benefits : splitBulletText(benefitsEnText);
        const nextFeaturesEn =
          tr.features && tr.features.length > 0 ? tr.features : splitBulletText(featuresEnText);
        const nextNotesEn = tr.importantNotes || usageEn.importantNotes;
        const nextWhyEn = tr.whyChooseThis || whyChooseEn;
        const nextIngEn = tr.ingredients || ingredientsEn;
        const nextIngBenefitsEn = tr.ingredientBenefits || ingredientBenefitsEn;

        setTagsEnInput(nextTagsEn.join(', '));

        onChange({
          ...currentDraft,
          name: nextNameEn,
          nameI18n: { en: nextNameEn, bn: nameBn },
          title: nextTitleEn,
          titleI18n: { en: nextTitleEn, bn: titleBn },
          tags: nextTagsEn,
          tagsI18n: { en: nextTagsEn, bn: tagsBn },
          shortDescription: nextShortEn,
          shortDescriptionI18n: { en: nextShortEn, bn: shortBn },
          description: nextDescEn,
          descriptionI18n: { en: nextDescEn, bn: descBn },
          aboutProduct: nextAboutEn,
          aboutProductI18n: { en: nextAboutEn, bn: aboutBn },
          benefits: nextBenefitsEn.join('\n'),
          benefitsI18n: { en: nextBenefitsEn.join('\n'), bn: benefitsBnText },
          benefitsList: { en: nextBenefitsEn, bn: splitBulletText(benefitsBnText) },
          features: nextFeaturesEn.join('\n'),
          featuresI18n: { en: nextFeaturesEn.join('\n'), bn: featuresBnText },
          featuresList: { en: nextFeaturesEn, bn: splitBulletText(featuresBnText) },
          howToUse: tr.howToUse || usageEn.howToUse,
          importantNotes: nextNotesEn,
          importantNotesI18n: { en: nextNotesEn, bn: usageBn.importantNotes },
          whyChooseThis: nextWhyEn,
          whyChooseThisI18n: { en: nextWhyEn, bn: whyChooseBn },
          usageInstructions: {
            en: {
              howToUse: tr.howToUse || usageEn.howToUse,
              whenToUse: tr.whenToUse || usageEn.whenToUse,
              recommendedFrequency: tr.recommendedFrequency || usageEn.recommendedFrequency,
              importantNotes: nextNotesEn,
            },
            bn: usageBn,
          },
          ingredients: nextIngEn,
          ingredientsI18n: { en: nextIngEn, bn: ingredientsBn },
          ingredientBenefits: nextIngBenefitsEn,
          ingredientBenefitsI18n: { en: nextIngBenefitsEn, bn: ingredientBenefitsBn },
          suitability: {
            skinType: tr.skinType || suitability.skinType || '',
            skinTypeBn: suitability.skinTypeBn || '',
            hairType: tr.hairType || suitability.hairType || '',
            hairTypeBn: suitability.hairTypeBn || '',
            purpose: tr.purpose || suitability.purpose || '',
            purposeBn: suitability.purposeBn || '',
            texture: tr.texture || suitability.texture || '',
            textureBn: suitability.textureBn || '',
          },
          seoSummary: {
            en: tr.seoSummary || currentDraft.seoSummary?.en || '',
            bn: currentDraft.seoSummary?.bn || '',
          },
          englishContentUpdatedAt: nowIso,
        });
        pushToast('Translated Bengali fields to English.');
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      if (seq === requestSeqRef.current) {
        setAiError('Unable to reach the AI translation server. You can enter translations manually.');
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setAiLoadingAction(null);
      }
    }
  };

  const handleApproveAndSave = async () => {
    if (!nameEn.trim()) {
      setAiError('Product Name (English) is required before approving and saving.');
      return;
    }
    if (!nameBn.trim()) {
      setAiError('Provide a Product Name (Bengali) before approving. Click TRANSLATE TO BENGALI or type it manually.');
      return;
    }
    setAiError('');
    const nowIso = new Date().toISOString();
    const approvedDraft: Product = {
      ...draft,
      translationStatus: 'approved',
      translationUpdatedAt: nowIso,
      researchMeta: draft.researchMeta
        ? {
            ...draft.researchMeta,
            approvedByAdmin: true,
            approvedAt: nowIso,
            verificationStatus:
              draft.researchMeta.identityStatus === 'verified' ? 'verified' : draft.researchMeta.verificationStatus,
          }
        : undefined,
    };
    onChange(approvedDraft);

    if (onApproveAndSave) {
      await onApproveAndSave(approvedDraft);
    } else {
      pushToast('Approved bilingual product descriptions. Save product to persist changes.', 'success');
    }
  };

  const showEn = viewMode === 'side_by_side' || viewMode === 'en';
  const showBn = viewMode === 'side_by_side' || viewMode === 'bn';
  const gridColsClass =
    viewMode === 'side_by_side' ? 'grid grid-cols-1 lg:grid-cols-2 gap-4' : 'grid grid-cols-1 gap-4';

  const scrollToImageUploader = () => {
    const el = document.getElementById(`${idPrefix}-main-image-section`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="space-y-6 border border-[#C5A34A]/35 rounded-xl p-4 sm:p-5 bg-[#FAF7F0]/55">
      {/* 1. BILINGUAL PRODUCT IDENTITY: NAME, TITLE, TAGS & LANGUAGE VIEW SWITCH */}
      <div className="flex flex-col gap-3 border-b border-neutral-200 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Languages className="w-5 h-5 text-[#123B25]" />
            <div>
              <h4 className="font-serif text-lg font-semibold text-[#123B25]">
                Bilingual Product Identity &amp; Translation (EN / বাংলা)
              </h4>
              <p className="text-[11px] text-neutral-600">
                Isolated strictly to product <code className="font-mono">{draft.id}</code> — research &amp; translations never carry over across products.
              </p>
            </div>
            <span
              className={`px-2.5 py-0.5 text-[11px] font-medium rounded-full border ${statusMeta.badgeClass}`}
            >
              {statusMeta.label}
            </span>
          </div>

          <div className="flex items-center gap-1 bg-white border border-neutral-200 rounded-lg p-0.5 text-xs">
            {(
              [
                ['side_by_side', 'EN | বাংলা'],
                ['en', 'English Only'],
                ['bn', 'বাংলা Only'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  viewMode === mode ? 'bg-[#123B25] text-[#FAF7F0]' : 'text-neutral-600 hover:bg-neutral-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Product Name (EN / BN), Product Title (EN / BN), Product Tags (EN / BN) & Type */}
      <div className={gridColsClass}>
        {showEn && (
          <div className="space-y-3 bg-white p-3.5 rounded-lg border border-neutral-200">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#123B25]">
              English Name, Title &amp; Tags
            </p>
            <div>
              <label htmlFor={`${idPrefix}-name-en`} className="block text-xs font-medium text-neutral-700 mb-1">
                Product Name (English) *
              </label>
              <input
                id={`${idPrefix}-name-en`}
                type="text"
                required
                value={nameEn}
                onChange={(e) =>
                  updateEnglishText({
                    name: e.target.value,
                    nameI18n: { en: e.target.value, bn: nameBn },
                  })
                }
                placeholder="e.g., CeraVe Foaming Facial Cleanser"
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor={`${idPrefix}-title-en`} className="block text-xs font-medium text-neutral-700 mb-1">
                Product Title / Subtitle (English)
              </label>
              <input
                id={`${idPrefix}-title-en`}
                type="text"
                value={titleEn}
                onChange={(e) =>
                  updateEnglishText({
                    title: e.target.value,
                    titleI18n: { en: e.target.value, bn: titleBn },
                  })
                }
                placeholder="e.g., Daily Oil-Control Ceramide Gel Wash"
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${idPrefix}-tags-en`} className="block text-xs font-medium text-neutral-700 mb-1">
                  Product Tags (English — comma separated)
                </label>
                <input
                  id={`${idPrefix}-tags-en`}
                  type="text"
                  value={tagsEnInput}
                  onChange={(e) => handleTagsInputChange('en', e.target.value)}
                  placeholder="Niacinamide, Ceramides, Oil Control"
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor={`${idPrefix}-type`} className="block text-xs font-medium text-neutral-700 mb-1">
                  Product Type / Format
                </label>
                <input
                  id={`${idPrefix}-type`}
                  type="text"
                  value={draft.productType || ''}
                  onChange={(e) => updateEnglishText({ productType: e.target.value })}
                  placeholder="e.g., Facial Cleanser"
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                />
              </div>
            </div>
          </div>
        )}

        {showBn && (
          <div className="space-y-3 bg-white p-3.5 rounded-lg border border-neutral-200">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8C6D1F]">
              বাংলা নাম, টাইটেল ও ট্যাগ (Bengali)
            </p>
            <div>
              <label htmlFor={`${idPrefix}-name-bn`} className="block text-xs font-medium text-neutral-700 mb-1">
                Product Name (Bengali / বাংলা)
              </label>
              <input
                id={`${idPrefix}-name-bn`}
                type="text"
                value={nameBn}
                onChange={(e) =>
                  updateBengaliText({
                    nameBn: e.target.value,
                    nameI18n: { en: nameEn, bn: e.target.value },
                  })
                }
                placeholder="যেমন: সিরাভি ফোমিং ফেসিয়াল ক্লিনজার"
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor={`${idPrefix}-title-bn`} className="block text-xs font-medium text-neutral-700 mb-1">
                Product Title (Bengali / বাংলা)
              </label>
              <input
                id={`${idPrefix}-title-bn`}
                type="text"
                value={titleBn}
                onChange={(e) =>
                  updateBengaliText({
                    titleBn: e.target.value,
                    titleI18n: { en: titleEn, bn: e.target.value },
                  })
                }
                placeholder="যেমন: তৈলাক্ত ও স্বাভাবিক ত্বকের জন্য সেরামাইড ক্লিনজার"
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor={`${idPrefix}-tags-bn`} className="block text-xs font-medium text-neutral-700 mb-1">
                Product Tags (Bengali / বাংলা — কমা দিয়ে আলাদা করুন)
              </label>
              <input
                id={`${idPrefix}-tags-bn`}
                type="text"
                value={tagsBnInput}
                onChange={(e) => handleTagsInputChange('bn', e.target.value)}
                placeholder="নায়াসিনামাইড, সেরামাইড, অয়েল কন্ট্রোল"
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          </div>
        )}
      </div>

      {/* 2. AI PRODUCT RESEARCH, VISION RECOGNITION & DESCRIPTION GENERATOR */}
      <div className="space-y-4 pt-3 border-t border-[#C5A34A]/35">
        <div className="bg-white border border-[#123B25]/20 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <Sparkles className="w-4 h-4 text-[#C5A34A]" />
                <h4 className="font-serif text-lg font-bold tracking-wide text-[#123B25]">
                  PRODUCT DESCRIPTION &amp; BENEFITS — AI VISION &amp; LIVE RESEARCH
                </h4>
              </div>
              <p className="text-xs text-neutral-600">
                Inspects the actual uploaded product image with multimodal vision and verifies brand, manufacturer, ingredients, and usage via live internet search before generating English &amp; Bengali copy.
              </p>
            </div>

            {/* Required Visual Input Readiness Chip */}
            <div className="flex items-center gap-3 bg-[#FAF7F0] border border-neutral-200 rounded-lg px-3 py-2 shrink-0">
              {imageUploading || imageSaving ? (
                <div className="w-10 h-10 rounded-md bg-amber-50 border border-amber-300 flex items-center justify-center text-amber-700 shrink-0">
                  <Loader2 className="w-4 h-4 animate-spin" />
                </div>
              ) : primaryImageUrl ? (
                <img
                  src={primaryImageUrl}
                  alt={nameEn || 'Product preview'}
                  className="w-10 h-10 rounded-md object-cover border border-neutral-300 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-md bg-neutral-100 border border-dashed border-neutral-300 flex items-center justify-center text-neutral-400">
                  <ImageIcon className="w-4 h-4" />
                </div>
              )}
              <div className="text-[11px]">
                <div className="font-semibold text-[#123B25]">
                  {imageUploading
                    ? 'Uploading Product Image...'
                    : imageSaving
                      ? 'Saving Image Reference...'
                      : !primaryImageUrl
                        ? 'Product Image Required'
                        : isLegacyLocalMediaPath(primaryImageUrl)
                          ? 'Legacy Local Image — Migrate Recommended'
                          : isFirebaseStorageUrl(primaryImageUrl)
                            ? 'Firebase Storage Image Ready'
                            : 'Cloud Image Ready for Vision'}
                </div>
                {imageUploading || imageSaving ? (
                  <div className="text-amber-700">AI Research unlocks once upload completes</div>
                ) : primaryImageUrl ? (
                  <div className="text-neutral-600 flex items-center gap-1.5 flex-wrap">
                    <span>
                      {draft.brand || 'Brand auto-detect'} · {draft.size || 'Size auto-detect'}
                    </span>
                    {isLegacyLocalMediaPath(primaryImageUrl) && (
                      <button
                        type="button"
                        onClick={scrollToImageUploader}
                        className="text-amber-700 underline font-medium"
                      >
                        Migrate / Re-upload
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={scrollToImageUploader}
                    className="text-[#8C6D1F] underline font-medium"
                  >
                    Upload image first
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 5 Required Research & Description Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={Boolean(aiLoadingAction) || savingProduct || imageUploading || imageSaving || !primaryImageUrl}
              onClick={() => executeProductResearch('research_and_generate')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold tracking-wide rounded-lg hover:bg-[#0B2618] disabled:opacity-60"
            >
              {imageUploading || imageSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DFC784]" />
              ) : (
                <Search className={`w-3.5 h-3.5 text-[#DFC784] ${aiLoadingAction === 'research_and_generate' ? 'animate-pulse' : ''}`} />
              )}
              <span>
                {imageUploading
                  ? 'UPLOADING IMAGE...'
                  : imageSaving
                    ? 'SAVING IMAGE...'
                    : aiLoadingAction === 'research_and_generate'
                      ? 'RESEARCHING PRODUCT...'
                      : 'RESEARCH PRODUCT & GENERATE DESCRIPTION'}
              </span>
            </button>

            <button
              type="button"
              disabled={Boolean(aiLoadingAction) || savingProduct || imageUploading || imageSaving || !primaryImageUrl}
              onClick={() => executeProductResearch('regenerate')}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#123B25]/25 text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#F3EEE2] disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${aiLoadingAction === 'regenerate' ? 'animate-spin' : ''}`} />
              <span>{aiLoadingAction === 'regenerate' ? 'REGENERATING...' : 'REGENERATE DESCRIPTION'}</span>
            </button>

            <button
              type="button"
              disabled={Boolean(aiLoadingAction) || savingProduct || imageUploading || imageSaving}
              onClick={() => executeTranslate('en_to_bn')}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#C5A34A]/60 text-[#123B25] text-xs font-semibold rounded-lg hover:bg-[#FAF7F0] disabled:opacity-60"
            >
              <Languages className="w-3.5 h-3.5 text-[#8C6D1F]" />
              <span>{aiLoadingAction === 'en_to_bn' ? 'TRANSLATING...' : 'TRANSLATE TO BENGALI'}</span>
            </button>

            <button
              type="button"
              disabled={Boolean(aiLoadingAction) || savingProduct || imageUploading || imageSaving || !primaryImageUrl}
              onClick={() => setRefineOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 border text-xs font-semibold rounded-lg disabled:opacity-60 ${
                refineOpen
                  ? 'bg-[#FAF7F0] border-[#123B25] text-[#123B25]'
                  : 'bg-white border-neutral-300 text-neutral-700 hover:bg-neutral-50'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>REFINE DESCRIPTION</span>
            </button>

            <button
              type="button"
              disabled={Boolean(aiLoadingAction) || savingProduct || imageUploading || imageSaving}
              onClick={() => executeTranslate('bn_to_en')}
              title="Translate Bengali back into English"
              className="inline-flex items-center gap-1 px-2.5 py-2 bg-white border border-neutral-200 text-neutral-600 text-[11px] font-medium rounded-lg hover:bg-neutral-50 disabled:opacity-60"
            >
              <ArrowLeftRight className="w-3 h-3" />
              <span>BN → EN</span>
            </button>

            <button
              type="button"
              disabled={Boolean(aiLoadingAction) || savingProduct || imageUploading || imageSaving}
              onClick={handleApproveAndSave}
              className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-semibold tracking-wide rounded-lg hover:bg-emerald-800 disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingProduct ? 'SAVING...' : 'APPROVE & SAVE'}</span>
            </button>
          </div>

          {/* Optional Refine Instructions Drawer */}
          {refineOpen && (
            <div className="bg-[#FAF7F0] border border-[#123B25]/15 rounded-lg p-3 space-y-2">
              <label htmlFor={`${idPrefix}-refine-input`} className="block text-xs font-medium text-[#123B25]">
                Refinement Instructions (e.g., &ldquo;Make tone warmer for sensitive skin&rdquo; or &ldquo;Shorten bullet points&rdquo;)
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id={`${idPrefix}-refine-input`}
                  type="text"
                  value={refineInstructions}
                  onChange={(e) => setRefineInstructions(e.target.value)}
                  placeholder="Describe how you want the researched descriptions refined..."
                  className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                />
                <button
                  type="button"
                  disabled={Boolean(aiLoadingAction)}
                  onClick={() => executeProductResearch('refine')}
                  className="px-3.5 py-1.5 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-lg hover:bg-[#0B2618] disabled:opacity-60"
                >
                  {aiLoadingAction === 'refine' ? 'Refining...' : 'Apply Refinement'}
                </button>
              </div>
            </div>
          )}

          {/* Protection Warning before overwriting Approved Bengali Copy */}
          {pendingOverwriteAction && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 bg-amber-50 border border-amber-300 text-amber-900 rounded-lg px-3 py-2.5 text-xs"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  This product already has an <strong>Approved</strong> Bengali translation. Confirming will replace
                  existing fields with newly researched copy and mark them for review.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPendingOverwriteAction(null);
                    setPendingMatchCandidate(undefined);
                  }}
                  className="px-2.5 py-1 bg-white border border-amber-300 rounded-md text-xs font-medium"
                >
                  Keep Existing
                </button>
                <button
                  type="button"
                  onClick={() =>
                    pendingOverwriteAction === 'en_to_bn'
                      ? executeTranslate('en_to_bn', true)
                      : executeProductResearch(pendingOverwriteAction, {
                          forceOverwriteBn: true,
                          selectedCandidate: pendingMatchCandidate,
                        })
                  }
                  className="px-2.5 py-1 bg-amber-700 text-white rounded-md text-xs font-medium hover:bg-amber-800"
                >
                  Confirm Replace
                </button>
              </div>
            </div>
          )}

          {aiError && (
            <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {aiError}
            </p>
          )}
        </div>

        {/* RESEARCH TRANSPARENCY, MISMATCH ALERTS & VERIFIED SOURCES PANEL */}
        {researchMeta && (
          <div className="bg-white border border-[#123B25]/20 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-2.5">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#123B25]" />
                <h5 className="font-serif text-base font-semibold text-[#123B25]">
                  Research Information &amp; Verified Sources
                </h5>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span
                  className={`px-2 py-0.5 rounded-full font-medium border ${
                    researchMeta.researchConfidence === 'high'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : researchMeta.researchConfidence === 'medium'
                        ? 'bg-sky-50 text-sky-800 border-sky-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  Confidence: {researchMeta.researchConfidence.toUpperCase()}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium border ${
                    researchMeta.verificationStatus === 'verified'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : researchMeta.verificationStatus === 'needs_review'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-neutral-100 text-neutral-700 border-neutral-200'
                  }`}
                >
                  {researchMeta.verificationStatus === 'verified' ? (
                    <ShieldCheck className="w-3 h-3" />
                  ) : (
                    <ShieldAlert className="w-3 h-3" />
                  )}
                  <span>
                    Status:{' '}
                    {researchMeta.verificationStatus === 'verified'
                      ? 'Verified'
                      : researchMeta.verificationStatus === 'needs_review'
                        ? 'Needs Admin Review'
                        : 'Unverified / Partial'}
                  </span>
                </span>
              </div>
            </div>

            {isResearchStale && (
              <div
                role="alert"
                className="flex items-center justify-between gap-3 bg-amber-50 border border-amber-300 text-amber-900 rounded-lg px-3 py-2 text-xs"
              >
                <span>
                  Product name, brand, or image changed since this research ran. Re-run <strong>RESEARCH PRODUCT &amp; GENERATE DESCRIPTION</strong> to refresh verified details.
                </span>
                <button
                  type="button"
                  disabled={Boolean(aiLoadingAction)}
                  onClick={() => executeProductResearch('research_and_generate')}
                  className="px-2.5 py-1 bg-amber-700 text-white rounded-md text-[11px] font-medium shrink-0"
                >
                  Re-Research Now
                </button>
              </div>
            )}

            {researchMeta.identityStatus === 'unclear_image' && (
              <div
                role="alert"
                className="flex items-start gap-2.5 bg-red-50 border border-red-200 text-red-800 rounded-lg p-3 text-xs"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong>Image Recognition Warning:</strong> {researchMeta.unclearImageReason}
                </div>
              </div>
            )}

            {researchMeta.identityStatus === 'mismatch' && (
              <div
                role="alert"
                className="flex items-start gap-2.5 bg-amber-50 border border-amber-300 text-amber-900 rounded-lg p-3 text-xs"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <strong>Image vs. Name/Brand Mismatch Detected:</strong>{' '}
                  {researchMeta.mismatchWarning ||
                    'The uploaded image packaging differs from the entered English product name or brand. Verify before approving.'}
                </div>
              </div>
            )}

            {researchMeta.identityStatus === 'ambiguous_matches' &&
              researchMeta.possibleMatches &&
              researchMeta.possibleMatches.length > 0 && (
                <div className="bg-[#FAF7F0] border border-[#C5A34A]/50 rounded-lg p-3 space-y-2">
                  <p className="text-xs font-semibold text-[#123B25]">
                    Multiple Possible Product Matches Found — Confirm the Exact Product:
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {researchMeta.possibleMatches.map((cand) => (
                      <div
                        key={cand.id}
                        className="flex items-center justify-between gap-2 bg-white border border-neutral-200 rounded-lg p-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#123B25] truncate">
                            {cand.brand} — {cand.productName}
                          </div>
                          <div className="text-[11px] text-neutral-600 truncate">
                            {[cand.variant, cand.size, cand.reason].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(aiLoadingAction)}
                          onClick={() =>
                            executeProductResearch('research_and_generate', {
                              forceOverwriteBn: true,
                              selectedCandidate: cand,
                            })
                          }
                          className="px-2.5 py-1.5 bg-[#123B25] text-[#FAF7F0] rounded-md text-[11px] font-medium shrink-0 hover:bg-[#0B2618]"
                        >
                          Select &amp; Research
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            {/* Identified Product Metadata Summary */}
            <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
              <div className="bg-[#FAF7F0] rounded-lg p-2.5 border border-neutral-200/70">
                <dt className="text-[10px] uppercase tracking-wider text-neutral-500">Identified Brand</dt>
                <dd className="font-semibold text-[#123B25] mt-0.5">{researchMeta.identifiedBrand || 'Not Verified'}</dd>
              </div>
              <div className="bg-[#FAF7F0] rounded-lg p-2.5 border border-neutral-200/70 sm:col-span-2">
                <dt className="text-[10px] uppercase tracking-wider text-neutral-500">Identified Product</dt>
                <dd className="font-semibold text-[#123B25] mt-0.5">
                  {researchMeta.identifiedProduct || nameEn}
                  {researchMeta.detectedVariant ? ` (${researchMeta.detectedVariant})` : ''}
                </dd>
              </div>
              <div className="bg-[#FAF7F0] rounded-lg p-2.5 border border-neutral-200/70">
                <dt className="text-[10px] uppercase tracking-wider text-neutral-500">Manufacturer</dt>
                <dd className="font-medium text-neutral-800 mt-0.5">{researchMeta.manufacturer || 'Not Verified'}</dd>
              </div>
              <div className="bg-[#FAF7F0] rounded-lg p-2.5 border border-neutral-200/70">
                <dt className="text-[10px] uppercase tracking-wider text-neutral-500">Brand Country</dt>
                <dd className="font-medium text-neutral-800 mt-0.5">
                  {researchMeta.brandCountryOfOrigin || 'Not Verified'}
                </dd>
              </div>
              <div className="bg-[#FAF7F0] rounded-lg p-2.5 border border-neutral-200/70">
                <dt className="text-[10px] uppercase tracking-wider text-neutral-500">Country of Manufacture</dt>
                <dd className="font-medium text-neutral-800 mt-0.5">
                  {researchMeta.countryOfManufacture || 'Not Verified'}
                </dd>
              </div>
            </dl>

            {researchMeta.visionSummary && (
              <div className="flex items-start gap-2 text-xs text-neutral-700 bg-neutral-50 border border-neutral-200 rounded-lg px-3 py-2">
                <Eye className="w-3.5 h-3.5 text-[#123B25] shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-[#123B25]">Vision Recognition:</span> {researchMeta.visionSummary}
                </div>
              </div>
            )}

            {(researchMeta.confirmedFacts?.length || researchMeta.unverifiedFields?.length) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {researchMeta.confirmedFacts && researchMeta.confirmedFacts.length > 0 && (
                  <div className="bg-emerald-50/50 border border-emerald-200/70 rounded-lg p-2.5 space-y-1">
                    <div className="font-semibold text-emerald-900">Confirmed Facts</div>
                    <ul className="list-disc pl-4 space-y-0.5 text-emerald-900/90">
                      {researchMeta.confirmedFacts.map((fact, idx) => (
                        <li key={idx}>{fact}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {researchMeta.unverifiedFields && researchMeta.unverifiedFields.length > 0 && (
                  <div className="bg-amber-50/50 border border-amber-200/70 rounded-lg p-2.5 space-y-1">
                    <div className="font-semibold text-amber-900">Unverified / Check Packaging</div>
                    <ul className="list-disc pl-4 space-y-0.5 text-amber-900/90">
                      {researchMeta.unverifiedFields.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {researchMeta.searchWarning && (
              <div
                role="status"
                className="flex items-start gap-2.5 bg-amber-50 border border-amber-300 text-amber-900 rounded-lg p-3 text-xs"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <strong>
                    {researchMeta.searchStatus === 'public_web_fallback'
                      ? 'Web Search Notice (Public Catalog Fallback Used):'
                      : 'Live Web Search Warning (Vision Findings Preserved):'}
                  </strong>{' '}
                  {researchMeta.searchWarning}
                </div>
              </div>
            )}

            {/* Verified Grounding Source Links */}
            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] font-semibold text-neutral-600 uppercase tracking-wider">
                Live Internet Search Sources ({researchMeta.sourceUrls?.length || 0})
              </div>
              {researchMeta.sourceUrls && researchMeta.sourceUrls.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {researchMeta.sourceUrls
                    .filter((src) => isSafeHttpUrl(src.url))
                    .map((src, idx) => (
                      <a
                        key={`${src.url}-${idx}`}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#FAF7F0] border border-[#123B25]/20 rounded-md text-[11px] text-[#123B25] hover:bg-[#F3EEE2] max-w-xs"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0 text-[#8C6D1F]" />
                        <span className="truncate">{src.title || src.url}</span>
                      </a>
                    ))}
                </div>
              ) : (
                <p className="text-xs text-neutral-500">
                  No external web links were verified for this query. Review generated fields carefully before approval.
                </p>
              )}
              <div className="text-[10px] text-neutral-400">
                Vision Model: <span className="font-mono">{researchMeta.visionModel}</span> · Search:{' '}
                <span>{researchMeta.searchIntegration}</span> · Category Detected:{' '}
                <span>{researchMeta.detectedCategory || draft.category}</span>
              </div>
            </div>
          </div>
        )}

        {/* ALL 11 BILINGUAL DESCRIPTION FIELDS (EDITABLE BEFORE APPROVE & SAVE) */}

        {/* 1. Short Product Description */}
        <div className={gridColsClass}>
          {showEn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-short-en`} className="block text-xs font-semibold text-[#123B25]">
                1. Short Product Description (English)
              </label>
              <textarea
                id={`${idPrefix}-short-en`}
                rows={2}
                value={shortEn}
                onChange={(e) =>
                  updateEnglishText({
                    shortDescription: e.target.value,
                    shortDescriptionI18n: { en: e.target.value, bn: shortBn },
                  })
                }
                placeholder="Concise 1–2 line summary displayed on storefront cards..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}

          {showBn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-short-bn`} className="block text-xs font-semibold text-[#8C6D1F]">
                1. Short Product Description (Bengali / বাংলা)
              </label>
              <textarea
                id={`${idPrefix}-short-bn`}
                rows={2}
                value={shortBn}
                onChange={(e) =>
                  updateBengaliText({
                    shortDescriptionBn: e.target.value,
                    shortDescriptionI18n: { en: shortEn, bn: e.target.value },
                  })
                }
                placeholder="পণ্য কার্ডে প্রদর্শনের জন্য ১–২ লাইনের সংক্ষিপ্ত বাংলা বিবরণ..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}
        </div>

        {/* 2. Full Product Description */}
        <div className={gridColsClass}>
          {showEn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-desc-en`} className="block text-xs font-semibold text-[#123B25]">
                2. Full Product Description (English)
              </label>
              <textarea
                id={`${idPrefix}-desc-en`}
                rows={4}
                value={descEn}
                onChange={(e) =>
                  updateEnglishText({
                    description: e.target.value,
                    descriptionI18n: { en: e.target.value, bn: descBn },
                  })
                }
                placeholder="Comprehensive description of what the product does, formulation quality, and customer experience..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}

          {showBn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-desc-bn`} className="block text-xs font-semibold text-[#8C6D1F]">
                2. Full Product Description (Bengali / বাংলা)
              </label>
              <textarea
                id={`${idPrefix}-desc-bn`}
                rows={4}
                value={descBn}
                onChange={(e) =>
                  updateBengaliText({
                    descriptionBn: e.target.value,
                    descriptionI18n: { en: descEn, bn: e.target.value },
                  })
                }
                placeholder="পণ্যটি কী কাজ করে, এর কার্যকারিতা ও ব্যবহার অভিজ্ঞতা বিস্তারিত বাংলায় লিখুন..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}
        </div>

        {/* 3. About This Product */}
        <div className={gridColsClass}>
          {showEn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-about-en`} className="block text-xs font-semibold text-[#123B25]">
                3. About This Product (English)
              </label>
              <textarea
                id={`${idPrefix}-about-en`}
                rows={3}
                value={aboutEn}
                onChange={(e) =>
                  updateEnglishText({
                    aboutProduct: e.target.value,
                    aboutProductI18n: { en: e.target.value, bn: aboutBn },
                  })
                }
                placeholder="Product positioning, brand formulation story, and target concern overview..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}

          {showBn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-about-bn`} className="block text-xs font-semibold text-[#8C6D1F]">
                3. About This Product (Bengali / বাংলা)
              </label>
              <textarea
                id={`${idPrefix}-about-bn`}
                rows={3}
                value={aboutBn}
                onChange={(e) =>
                  updateBengaliText({
                    aboutProductBn: e.target.value,
                    aboutProductI18n: { en: aboutEn, bn: e.target.value },
                  })
                }
                placeholder="পণ্যটি সম্পর্কে মূল ধারণা ও ফর্মুলেশনের সংক্ষিপ্ত পরিচিতি..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}
        </div>

        {/* 4. Key Product Benefits */}
        <div className={gridColsClass}>
          {showEn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-benefits-en`} className="block text-xs font-semibold text-[#123B25]">
                4. Key Product Benefits (English — one benefit per line)
              </label>
              <textarea
                id={`${idPrefix}-benefits-en`}
                rows={4}
                value={benefitsEnText}
                onChange={(e) => handleBenefitsTextChange('en', e.target.value)}
                placeholder={'Cleanses oil without stripping moisture\nHelps maintain skin barrier balance'}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}

          {showBn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-benefits-bn`} className="block text-xs font-semibold text-[#8C6D1F]">
                4. Key Product Benefits (Bengali / বাংলা — প্রতি লাইনে একটি উপকারিতা)
              </label>
              <textarea
                id={`${idPrefix}-benefits-bn`}
                rows={4}
                value={benefitsBnText}
                onChange={(e) => handleBenefitsTextChange('bn', e.target.value)}
                placeholder={'ত্বকের স্বাভাবিক আর্দ্রতা ধরে রেখে অতিরিক্ত তেল পরিষ্কার করে\nস্কিন ব্যারিয়ার সুরক্ষিত রাখে'}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}
        </div>

        {/* 5. Main Ingredients */}
        <div className={gridColsClass}>
          {showEn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-ing-en`} className="block text-xs font-semibold text-[#123B25]">
                5. Main Ingredients (English — verified only)
              </label>
              <textarea
                id={`${idPrefix}-ing-en`}
                rows={3}
                value={ingredientsEn}
                onChange={(e) =>
                  updateEnglishText({
                    ingredients: e.target.value,
                    ingredientsI18n: { en: e.target.value, bn: ingredientsBn },
                  })
                }
                placeholder="Verified active and key ingredients (or 'Not Verified' if unavailable)..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}

          {showBn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-ing-bn`} className="block text-xs font-semibold text-[#8C6D1F]">
                5. Main Ingredients (Bengali / বাংলা)
              </label>
              <textarea
                id={`${idPrefix}-ing-bn`}
                rows={3}
                value={ingredientsBn}
                onChange={(e) =>
                  updateBengaliText({
                    ingredientsBn: e.target.value,
                    ingredientsI18n: { en: ingredientsEn, bn: e.target.value },
                  })
                }
                placeholder="যাচাইকৃত মূল উপাদানসমূহ বাংলায় লিখুন..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}
        </div>

        {/* 6. Ingredient Benefits */}
        <div className={gridColsClass}>
          {showEn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-ingben-en`} className="block text-xs font-semibold text-[#123B25]">
                6. Ingredient Benefits (English)
              </label>
              <textarea
                id={`${idPrefix}-ingben-en`}
                rows={3}
                value={ingredientBenefitsEn}
                onChange={(e) =>
                  updateEnglishText({
                    ingredientBenefits: e.target.value,
                    ingredientBenefitsI18n: { en: e.target.value, bn: ingredientBenefitsBn },
                  })
                }
                placeholder="How the verified key ingredients benefit the skin or hair..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}

          {showBn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-ingben-bn`} className="block text-xs font-semibold text-[#8C6D1F]">
                6. Ingredient Benefits (Bengali / বাংলা)
              </label>
              <textarea
                id={`${idPrefix}-ingben-bn`}
                rows={3}
                value={ingredientBenefitsBn}
                onChange={(e) =>
                  updateBengaliText({
                    ingredientBenefitsBn: e.target.value,
                    ingredientBenefitsI18n: { en: ingredientBenefitsEn, bn: e.target.value },
                  })
                }
                placeholder="মূল উপাদানগুলোর কার্যকারিতা ও উপকারিতা বাংলায় লিখুন..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}
        </div>

        {/* 7. Suitable Skin Type or Hair Type (+ Purpose & Texture) */}
        <div className={gridColsClass}>
          {showEn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor={`${idPrefix}-skin-en`} className="block text-xs font-semibold text-[#123B25] mb-1">
                    7. Suitable Skin Type (English)
                  </label>
                  <input
                    id={`${idPrefix}-skin-en`}
                    type="text"
                    value={suitability.skinType || ''}
                    onChange={(e) => handleSuitabilityFieldChange('skinType', 'en', e.target.value)}
                    placeholder="e.g., Normal to Oily Skin"
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor={`${idPrefix}-hair-en`} className="block text-xs font-semibold text-[#123B25] mb-1">
                    7. Suitable Hair Type (English)
                  </label>
                  <input
                    id={`${idPrefix}-hair-en`}
                    type="text"
                    value={suitability.hairType || ''}
                    onChange={(e) => handleSuitabilityFieldChange('hairType', 'en', e.target.value)}
                    placeholder="e.g., Dry, Frizzy Hair (or N/A)"
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-neutral-600 mb-1">Product Purpose</label>
                  <input
                    type="text"
                    value={suitability.purpose || ''}
                    onChange={(e) => handleSuitabilityFieldChange('purpose', 'en', e.target.value)}
                    placeholder="Oil control, barrier care..."
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-600 mb-1">Texture / Finish</label>
                  <input
                    type="text"
                    value={suitability.texture || ''}
                    onChange={(e) => handleSuitabilityFieldChange('texture', 'en', e.target.value)}
                    placeholder="Refreshing foaming gel..."
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-md"
                  />
                </div>
              </div>
            </div>
          )}

          {showBn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor={`${idPrefix}-skin-bn`} className="block text-xs font-semibold text-[#8C6D1F] mb-1">
                    7. Suitable Skin Type (Bengali / বাংলা)
                  </label>
                  <input
                    id={`${idPrefix}-skin-bn`}
                    type="text"
                    value={suitability.skinTypeBn || ''}
                    onChange={(e) => handleSuitabilityFieldChange('skinType', 'bn', e.target.value)}
                    placeholder="যেমন: স্বাভাবিক ও তৈলাক্ত ত্বক"
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor={`${idPrefix}-hair-bn`} className="block text-xs font-semibold text-[#8C6D1F] mb-1">
                    7. Suitable Hair Type (Bengali / বাংলা)
                  </label>
                  <input
                    id={`${idPrefix}-hair-bn`}
                    type="text"
                    value={suitability.hairTypeBn || ''}
                    onChange={(e) => handleSuitabilityFieldChange('hairType', 'bn', e.target.value)}
                    placeholder="যেমন: শুষ্ক ও রুক্ষ চুল (অথবা প্রযোজ্য নয়)"
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-neutral-600 mb-1">মূল কার্যকারিতা (বাংলা)</label>
                  <input
                    type="text"
                    value={suitability.purposeBn || ''}
                    onChange={(e) => handleSuitabilityFieldChange('purpose', 'bn', e.target.value)}
                    placeholder="অয়েল কন্ট্রোল ও ব্যারিয়ার কেয়ার..."
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-600 mb-1">টেক্সচার / ধরন (বাংলা)</label>
                  <input
                    type="text"
                    value={suitability.textureBn || ''}
                    onChange={(e) => handleSuitabilityFieldChange('texture', 'bn', e.target.value)}
                    placeholder="হালকা ফোমিং জেল..."
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-md"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 8. Product Features */}
        <div className={gridColsClass}>
          {showEn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-features-en`} className="block text-xs font-semibold text-[#123B25]">
                8. Product Features (English — one feature per line)
              </label>
              <textarea
                id={`${idPrefix}-features-en`}
                rows={3}
                value={featuresEnText}
                onChange={(e) => handleFeaturesTextChange('en', e.target.value)}
                placeholder={'Fragrance-free formula\nNon-comedogenic & gentle foaming action'}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}

          {showBn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-features-bn`} className="block text-xs font-semibold text-[#8C6D1F]">
                8. Product Features (Bengali / বাংলা — প্রতি লাইনে একটি বৈশিষ্ট্য)
              </label>
              <textarea
                id={`${idPrefix}-features-bn`}
                rows={3}
                value={featuresBnText}
                onChange={(e) => handleFeaturesTextChange('bn', e.target.value)}
                placeholder={'সুগন্ধিমুক্ত ফর্মুলা\nনন-কমেডোজেনিক ও কোমল ক্লিনজিং'}
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}
        </div>

        {/* 9. How to Use */}
        <div className={gridColsClass}>
          {showEn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-2.5">
              <label htmlFor={`${idPrefix}-how-en`} className="block text-xs font-semibold text-[#123B25]">
                9. How to Use (English)
              </label>
              <textarea
                id={`${idPrefix}-how-en`}
                rows={3}
                value={usageEn.howToUse}
                onChange={(e) => handleUsageChange('en', 'howToUse', e.target.value)}
                placeholder="Step-by-step application directions..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label htmlFor={`${idPrefix}-when-en`} className="block text-[11px] text-neutral-600 mb-1">
                    When to Use
                  </label>
                  <input
                    id={`${idPrefix}-when-en`}
                    type="text"
                    value={usageEn.whenToUse}
                    onChange={(e) => handleUsageChange('en', 'whenToUse', e.target.value)}
                    placeholder="Morning & Night"
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor={`${idPrefix}-freq-en`} className="block text-[11px] text-neutral-600 mb-1">
                    Recommended Frequency
                  </label>
                  <input
                    id={`${idPrefix}-freq-en`}
                    type="text"
                    value={usageEn.recommendedFrequency}
                    onChange={(e) => handleUsageChange('en', 'recommendedFrequency', e.target.value)}
                    placeholder="Twice daily"
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-md"
                  />
                </div>
              </div>
            </div>
          )}

          {showBn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-2.5">
              <label htmlFor={`${idPrefix}-how-bn`} className="block text-xs font-semibold text-[#8C6D1F]">
                9. How to Use (Bengali / বাংলা)
              </label>
              <textarea
                id={`${idPrefix}-how-bn`}
                rows={3}
                value={usageBn.howToUse}
                onChange={(e) => handleUsageChange('bn', 'howToUse', e.target.value)}
                placeholder="ধাপে ধাপে ব্যবহারের সঠিক নিয়ম বাংলায় লিখুন..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label htmlFor={`${idPrefix}-when-bn`} className="block text-[11px] text-neutral-600 mb-1">
                    কখন ব্যবহার করবেন
                  </label>
                  <input
                    id={`${idPrefix}-when-bn`}
                    type="text"
                    value={usageBn.whenToUse}
                    onChange={(e) => handleUsageChange('bn', 'whenToUse', e.target.value)}
                    placeholder="সকাল ও রাতে"
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-md"
                  />
                </div>
                <div>
                  <label htmlFor={`${idPrefix}-freq-bn`} className="block text-[11px] text-neutral-600 mb-1">
                    কতবার ব্যবহার করবেন
                  </label>
                  <input
                    id={`${idPrefix}-freq-bn`}
                    type="text"
                    value={usageBn.recommendedFrequency}
                    onChange={(e) => handleUsageChange('bn', 'recommendedFrequency', e.target.value)}
                    placeholder="দিনে ২ বার"
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-md"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 10. Important Notes */}
        <div className={gridColsClass}>
          {showEn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-notes-en`} className="block text-xs font-semibold text-[#123B25]">
                10. Important Notes (English)
              </label>
              <textarea
                id={`${idPrefix}-notes-en`}
                rows={2}
                value={usageEn.importantNotes}
                onChange={(e) => handleUsageChange('en', 'importantNotes', e.target.value)}
                placeholder="Patch test instructions, storage precautions, sun protection reminders..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}

          {showBn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-notes-bn`} className="block text-xs font-semibold text-[#8C6D1F]">
                10. Important Notes (Bengali / বাংলা)
              </label>
              <textarea
                id={`${idPrefix}-notes-bn`}
                rows={2}
                value={usageBn.importantNotes}
                onChange={(e) => handleUsageChange('bn', 'importantNotes', e.target.value)}
                placeholder="প্যাচ টেস্ট, সংরক্ষণ সতর্কতা বা দিনের বেলা সানস্ক্রিন ব্যবহারের পরামর্শ..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}
        </div>

        {/* 11. Why Choose This Product? */}
        <div className={gridColsClass}>
          {showEn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-why-en`} className="block text-xs font-semibold text-[#123B25]">
                11. Why Choose This Product? (English)
              </label>
              <textarea
                id={`${idPrefix}-why-en`}
                rows={3}
                value={whyChooseEn}
                onChange={(e) =>
                  updateEnglishText({
                    whyChooseThis: e.target.value,
                    whyChooseThisI18n: { en: e.target.value, bn: whyChooseBn },
                  })
                }
                placeholder="Key reasons customers value this specific formulation..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}

          {showBn && (
            <div className="bg-white p-3.5 rounded-lg border border-neutral-200 space-y-1.5">
              <label htmlFor={`${idPrefix}-why-bn`} className="block text-xs font-semibold text-[#8C6D1F]">
                11. Why Choose This Product? (Bengali / বাংলা)
              </label>
              <textarea
                id={`${idPrefix}-why-bn`}
                rows={3}
                value={whyChooseBn}
                onChange={(e) =>
                  updateBengaliText({
                    whyChooseThisBn: e.target.value,
                    whyChooseThisI18n: { en: whyChooseEn, bn: e.target.value },
                  })
                }
                placeholder="কেন এই পণ্যটি আপনার দৈনন্দিন যত্নের জন্য সেরা পছন্দ তা বাংলায় লিখুন..."
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
