import type {
  Language,
  OrderItem,
  Product,
  ProductCategory,
  ProductSuitability,
  ProductUsageDetail,
  TranslationStatus,
} from '../types/orliva.ts';

/**
 * Safely reads a string or `{ en, bn }` localized field strictly from the product object itself.
 * Never returns stale text from another product.
 */
function pickText(
  directValue: unknown,
  i18nMap: { en?: string; bn?: string } | undefined,
  lang: 'en' | 'bn'
): string {
  if (i18nMap && typeof i18nMap[lang] === 'string' && i18nMap[lang]!.trim()) {
    return i18nMap[lang]!.trim();
  }
  if (directValue && typeof directValue === 'object') {
    const map = directValue as Record<string, unknown>;
    const v = map[lang];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  if (typeof directValue === 'string' && directValue.trim()) {
    return directValue.trim();
  }
  return '';
}

function cleanStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    const trimmed = typeof item === 'string' ? item.trim() : '';
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

export function splitTagsText(raw: string): string[] {
  const parts = raw
    .split(/[\n,;•|]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return cleanStringArray(parts);
}

/**
 * Checks whether a Bengali string actually contains Bengali Unicode characters
 * or differs meaningfully from the English text (detects accidental English copy-over).
 */
export function hasBengaliScript(text: string): boolean {
  return /[\u0980-\u09FF]/.test(text);
}

function sanitizeBnString(rawBn: string, enValue: string): string {
  const trimmed = rawBn.trim();
  if (!trimmed) return '';
  if (hasBengaliScript(trimmed)) return trimmed;
  if (enValue && trimmed.toLowerCase() === enValue.trim().toLowerCase()) return '';
  return trimmed;
}

export function getProductNameEn(product: Product): string {
  return pickText(product.name, product.nameI18n, 'en');
}

export function getProductNameBn(product: Product): string {
  const bnFromI18n = product.nameI18n?.bn?.trim() || '';
  const bnFromObj =
    product.name && typeof product.name === 'object'
      ? String((product.name as unknown as Record<string, unknown>).bn || '').trim()
      : '';
  const bnFromField = typeof product.nameBn === 'string' ? product.nameBn.trim() : '';
  return bnFromI18n || bnFromObj || bnFromField;
}

export function getLocalizedProductName(product: Product, lang: Language): string {
  const en = getProductNameEn(product);
  const bn = getProductNameBn(product);
  if (lang === 'bn') {
    return bn || en;
  }
  return en || bn;
}

export function isProductBengaliTranslationMissing(product: Product): boolean {
  const en = getProductNameEn(product).trim();
  const bn = getProductNameBn(product).trim();
  if (!bn) return true;
  if (!hasBengaliScript(bn) && bn.toLowerCase() === en.toLowerCase()) return true;
  return false;
}

export function getProductTitleEn(product: Product): string {
  return pickText(product.title, product.titleI18n, 'en');
}

export function getProductTitleBn(product: Product): string {
  const bnFromI18n = product.titleI18n?.bn?.trim() || '';
  const bnFromObj =
    product.title && typeof product.title === 'object'
      ? String((product.title as unknown as Record<string, unknown>).bn || '').trim()
      : '';
  const bnFromField = typeof product.titleBn === 'string' ? product.titleBn.trim() : '';
  return bnFromI18n || bnFromObj || bnFromField;
}

export function getLocalizedProductTitle(product: Product, lang: Language): string {
  const en = getProductTitleEn(product);
  const bn = getProductTitleBn(product);
  if (lang === 'bn') {
    return bn || en;
  }
  return en || bn;
}

export function getProductTagsEn(product: Product): string[] {
  const fromI18n = cleanStringArray(product.tagsI18n?.en);
  if (fromI18n.length > 0) return fromI18n;
  return cleanStringArray(product.tags);
}

export function getProductTagsBn(product: Product): string[] {
  const fromI18n = cleanStringArray(product.tagsI18n?.bn);
  if (fromI18n.length > 0) return fromI18n;
  return cleanStringArray(product.tagsBn);
}

export function getLocalizedProductTags(product: Product, lang: Language): string[] {
  const en = getProductTagsEn(product);
  const bn = getProductTagsBn(product);
  if (lang === 'bn') {
    return bn.length > 0 ? bn : en;
  }
  return en.length > 0 ? en : bn;
}

export function getLocalizedOrderItemName(
  item: Pick<OrderItem, 'productId' | 'name' | 'nameBn'>,
  lang: Language,
  products?: Product[]
): string {
  if (lang === 'bn') {
    if (item.nameBn && item.nameBn.trim()) return item.nameBn.trim();
    const matched = products?.find((p) => p.id === item.productId);
    if (matched) {
      const bn = getProductNameBn(matched);
      if (bn) return bn;
    }
  }
  if (products) {
    const matched = products.find((p) => p.id === item.productId);
    if (matched) {
      const en = getProductNameEn(matched);
      if (en && lang === 'en') return en;
    }
  }
  return item.name;
}

export function getLocalizedProductShortDescription(product: Product, lang: Language): string {
  const en = pickText(product.shortDescription, product.shortDescriptionI18n, 'en');
  const bn = pickText(product.shortDescriptionBn, product.shortDescriptionI18n, 'bn');
  if (lang === 'bn') {
    if (bn) return bn;
    const descBn = getLocalizedProductDescription(product, 'bn');
    return descBn.length > 140 ? `${descBn.slice(0, 137)}...` : descBn;
  }
  if (en) return en;
  const descEn = getLocalizedProductDescription(product, 'en');
  return descEn.length > 140 ? `${descEn.slice(0, 137)}...` : descEn;
}

export function getLocalizedProductDescription(product: Product, lang: Language): string {
  const en = pickText(product.description, product.descriptionI18n, 'en');
  const bn = pickText(product.descriptionBn, product.descriptionI18n, 'bn');
  if (lang === 'bn') return bn || en;
  return en || bn;
}

export function getLocalizedProductIngredients(product: Product, lang: Language): string {
  const en = pickText(product.ingredients, product.ingredientsI18n, 'en');
  const bn = pickText(product.ingredientsBn, product.ingredientsI18n, 'bn');
  if (lang === 'bn') return bn || en;
  return en || bn;
}

export function getLocalizedProductBenefitsList(product: Product, lang: Language): string[] {
  const enList = cleanStringArray(product.benefitsList?.en);
  const bnList = cleanStringArray(product.benefitsList?.bn);

  if (lang === 'bn') {
    if (bnList.length > 0) return bnList;
    const bnText = pickText(product.benefitsBn, product.benefitsI18n, 'bn');
    if (bnText) {
      return splitBulletText(bnText);
    }
  }
  if (enList.length > 0) return enList;
  const enText = pickText(product.benefits, product.benefitsI18n, 'en');
  if (enText) {
    return splitBulletText(enText);
  }
  return [];
}

export function getLocalizedProductBenefitsText(product: Product, lang: Language): string {
  if (lang === 'bn') {
    const bnText = pickText(product.benefitsBn, product.benefitsI18n, 'bn');
    if (bnText) return bnText;
    const list = cleanStringArray(product.benefitsList?.bn);
    if (list.length > 0) return list.join('\n');
  }
  const enText = pickText(product.benefits, product.benefitsI18n, 'en');
  if (enText) return enText;
  const enList = cleanStringArray(product.benefitsList?.en);
  if (enList.length > 0) return enList.join('\n');
  return '';
}

export function getLocalizedProductAbout(product: Product, lang: Language): string {
  const en = pickText(product.aboutProduct, product.aboutProductI18n, 'en');
  const bn = pickText(product.aboutProductBn, product.aboutProductI18n, 'bn');
  if (lang === 'bn') return bn || en;
  return en || bn;
}

export function getLocalizedIngredientBenefits(product: Product, lang: Language): string {
  const en = pickText(product.ingredientBenefits, product.ingredientBenefitsI18n, 'en');
  const bn = pickText(product.ingredientBenefitsBn, product.ingredientBenefitsI18n, 'bn');
  if (lang === 'bn') return bn || en;
  return en || bn;
}

export function getLocalizedProductFeaturesList(product: Product, lang: Language): string[] {
  const enList = cleanStringArray(product.featuresList?.en);
  const bnList = cleanStringArray(product.featuresList?.bn);

  if (lang === 'bn') {
    if (bnList.length > 0) return bnList;
    const bnText = pickText(product.featuresBn, product.featuresI18n, 'bn');
    if (bnText) return splitBulletText(bnText);
  }
  if (enList.length > 0) return enList;
  const enText = pickText(product.features, product.featuresI18n, 'en');
  if (enText) return splitBulletText(enText);
  return [];
}

export function getLocalizedProductFeaturesText(product: Product, lang: Language): string {
  if (lang === 'bn') {
    const bnText = pickText(product.featuresBn, product.featuresI18n, 'bn');
    if (bnText) return bnText;
    const list = cleanStringArray(product.featuresList?.bn);
    if (list.length > 0) return list.join('\n');
  }
  const enText = pickText(product.features, product.featuresI18n, 'en');
  if (enText) return enText;
  const enList = cleanStringArray(product.featuresList?.en);
  if (enList.length > 0) return enList.join('\n');
  return '';
}

export function getLocalizedWhyChooseThis(product: Product, lang: Language): string {
  const en = pickText(product.whyChooseThis, product.whyChooseThisI18n, 'en');
  const bn = pickText(product.whyChooseThisBn, product.whyChooseThisI18n, 'bn');
  if (lang === 'bn') return bn || en;
  return en || bn;
}

export function buildProductResearchFingerprint(params: {
  productId?: string;
  nameEn?: string;
  brand?: string;
  imageUrl?: string;
}): string {
  const idPart = (params.productId || '').trim();
  const namePart = (params.nameEn || '').trim().toLowerCase();
  const brandPart = (params.brand || '').trim().toLowerCase();
  const rawImg = (params.imageUrl || '').trim();
  const imgPart =
    rawImg.length > 96
      ? `${rawImg.slice(0, 48)}:${rawImg.length}:${rawImg.slice(-32)}`
      : rawImg;
  return `${idPart}|${namePart}|${brandPart}|${imgPart}`;
}

export function getLocalizedImportantNotes(product: Product, lang: Language): string {
  const en =
    pickText(product.importantNotes, product.importantNotesI18n, 'en') ||
    product.usageInstructions?.en?.importantNotes?.trim() ||
    '';
  const bn =
    pickText(product.importantNotesBn, product.importantNotesI18n, 'bn') ||
    product.usageInstructions?.bn?.importantNotes?.trim() ||
    '';
  if (lang === 'bn') return bn || en;
  return en || bn;
}

export function getLocalizedUsageDetails(product: Product, lang: Language): ProductUsageDetail {
  const enStructured = product.usageInstructions?.en;
  const bnStructured = product.usageInstructions?.bn;

  const enNotes =
    pickText(product.importantNotes, product.importantNotesI18n, 'en') ||
    enStructured?.importantNotes?.trim() ||
    undefined;

  const enFallback: ProductUsageDetail = {
    howToUse: enStructured?.howToUse?.trim() || product.howToUse?.trim() || '',
    whenToUse: enStructured?.whenToUse?.trim() || undefined,
    recommendedFrequency: enStructured?.recommendedFrequency?.trim() || undefined,
    importantNotes: enNotes,
  };

  if (lang === 'bn') {
    const howBn = bnStructured?.howToUse?.trim() || product.howToUseBn?.trim() || '';
    const whenBn = bnStructured?.whenToUse?.trim() || undefined;
    const freqBn = bnStructured?.recommendedFrequency?.trim() || undefined;
    const notesBn =
      pickText(product.importantNotesBn, product.importantNotesI18n, 'bn') ||
      bnStructured?.importantNotes?.trim() ||
      undefined;

    if (howBn || whenBn || freqBn || notesBn) {
      return {
        howToUse: howBn || enFallback.howToUse,
        whenToUse: whenBn || enFallback.whenToUse,
        recommendedFrequency: freqBn || enFallback.recommendedFrequency,
        importantNotes: notesBn || enFallback.importantNotes,
      };
    }
  }

  return enFallback;
}

export function splitBulletText(raw: string): string[] {
  return raw
    .split(/\r?\n|•/)
    .map((line) => line.replace(/^[-*]\s*/, '').trim())
    .filter(Boolean);
}

export function computeTranslationStatus(product: Product): TranslationStatus {
  const nameEn = getProductNameEn(product);
  const nameBn = getProductNameBn(product);
  const descBn = pickText(product.descriptionBn, product.descriptionI18n, 'bn');

  const hasValidBnName = Boolean(nameBn && (hasBengaliScript(nameBn) || nameBn !== nameEn));
  const hasValidBnDesc = Boolean(descBn && hasBengaliScript(descBn));

  if (!hasValidBnName && !hasValidBnDesc) {
    return 'not_translated';
  }

  if (product.translationStatus === 'approved') {
    // Only stay approved if Bengali name is genuinely present
    return hasValidBnName ? 'approved' : 'needs_review';
  }
  if (product.translationStatus === 'needs_review') {
    return 'needs_review';
  }
  if (product.translationStatus === 'translation_generated') {
    return 'translation_generated';
  }
  return hasValidBnName && hasValidBnDesc ? 'translation_generated' : 'needs_review';
}

export function normalizeProductRecord(raw: Product): Product {
  const nameEn = getProductNameEn(raw) || raw.sku || 'Product';
  const cleanNameBn = sanitizeBnString(getProductNameBn(raw), nameEn);

  const titleEn = getProductTitleEn(raw);
  const cleanTitleBn = sanitizeBnString(getProductTitleBn(raw), titleEn);

  const tagsEn = getProductTagsEn(raw);
  const rawTagsBn = getProductTagsBn(raw);
  const cleanTagsBn = rawTagsBn.filter(
    (tag) => hasBengaliScript(tag) || !tagsEn.some((enTag) => enTag.toLowerCase() === tag.toLowerCase())
  );

  const shortEn = pickText(raw.shortDescription, raw.shortDescriptionI18n, 'en');
  const cleanShortBn = sanitizeBnString(
    pickText(raw.shortDescriptionBn, raw.shortDescriptionI18n, 'bn'),
    shortEn
  );

  const descEn = pickText(raw.description, raw.descriptionI18n, 'en');
  const cleanDescBn = sanitizeBnString(
    pickText(raw.descriptionBn, raw.descriptionI18n, 'bn'),
    descEn
  );

  const aboutEn = pickText(raw.aboutProduct, raw.aboutProductI18n, 'en');
  const cleanAboutBn = sanitizeBnString(
    pickText(raw.aboutProductBn, raw.aboutProductI18n, 'bn'),
    aboutEn
  );

  const ingredientsEn = pickText(raw.ingredients, raw.ingredientsI18n, 'en');
  const cleanIngredientsBn = sanitizeBnString(
    pickText(raw.ingredientsBn, raw.ingredientsI18n, 'bn'),
    ingredientsEn
  );

  const ingredientBenefitsEn = pickText(raw.ingredientBenefits, raw.ingredientBenefitsI18n, 'en');
  const cleanIngredientBenefitsBn = sanitizeBnString(
    pickText(raw.ingredientBenefitsBn, raw.ingredientBenefitsI18n, 'bn'),
    ingredientBenefitsEn
  );

  const benefitsEn = pickText(raw.benefits, raw.benefitsI18n, 'en');
  const cleanBenefitsBn = sanitizeBnString(
    pickText(raw.benefitsBn, raw.benefitsI18n, 'bn'),
    benefitsEn
  );

  const featuresEn = pickText(raw.features, raw.featuresI18n, 'en');
  const cleanFeaturesBn = sanitizeBnString(
    pickText(raw.featuresBn, raw.featuresI18n, 'bn'),
    featuresEn
  );

  const whyChooseEn = pickText(raw.whyChooseThis, raw.whyChooseThisI18n, 'en');
  const cleanWhyChooseBn = sanitizeBnString(
    pickText(raw.whyChooseThisBn, raw.whyChooseThisI18n, 'bn'),
    whyChooseEn
  );

  const howEn = (raw.howToUse || raw.usageInstructions?.en?.howToUse || '').trim();
  const cleanHowBn = sanitizeBnString(
    (raw.howToUseBn || raw.usageInstructions?.bn?.howToUse || '').trim(),
    howEn
  );

  const notesEn = (
    pickText(raw.importantNotes, raw.importantNotesI18n, 'en') ||
    raw.usageInstructions?.en?.importantNotes ||
    ''
  ).trim();
  const cleanNotesBn = sanitizeBnString(
    (
      pickText(raw.importantNotesBn, raw.importantNotesI18n, 'bn') ||
      raw.usageInstructions?.bn?.importantNotes ||
      ''
    ).trim(),
    notesEn
  );

  const clonedSuitability: ProductSuitability | undefined = raw.suitability
    ? {
        skinType: raw.suitability.skinType,
        skinTypeBn: raw.suitability.skinTypeBn,
        hairType: raw.suitability.hairType,
        hairTypeBn: raw.suitability.hairTypeBn,
        purpose: raw.suitability.purpose,
        purposeBn: raw.suitability.purposeBn,
        texture: raw.suitability.texture,
        textureBn: raw.suitability.textureBn,
      }
    : undefined;

  const clonedUsage = {
    en: {
      howToUse: raw.usageInstructions?.en?.howToUse?.trim() || howEn,
      whenToUse: raw.usageInstructions?.en?.whenToUse?.trim() || '',
      recommendedFrequency: raw.usageInstructions?.en?.recommendedFrequency?.trim() || '',
      importantNotes: notesEn,
    },
    bn: {
      howToUse: sanitizeBnString(
        raw.usageInstructions?.bn?.howToUse?.trim() || cleanHowBn,
        raw.usageInstructions?.en?.howToUse?.trim() || howEn
      ),
      whenToUse: raw.usageInstructions?.bn?.whenToUse?.trim() || '',
      recommendedFrequency: raw.usageInstructions?.bn?.recommendedFrequency?.trim() || '',
      importantNotes: cleanNotesBn,
    },
  };

  const clonedBenefitsList = {
    en: cleanStringArray(raw.benefitsList?.en?.length ? raw.benefitsList.en : splitBulletText(benefitsEn)),
    bn: cleanStringArray(raw.benefitsList?.bn?.length ? raw.benefitsList.bn : splitBulletText(cleanBenefitsBn)),
  };

  const clonedFeaturesList = {
    en: cleanStringArray(raw.featuresList?.en?.length ? raw.featuresList.en : splitBulletText(featuresEn)),
    bn: cleanStringArray(raw.featuresList?.bn?.length ? raw.featuresList.bn : splitBulletText(cleanFeaturesBn)),
  };

  const normalized: Product = {
    ...raw,
    gallery: raw.gallery ? [...raw.gallery] : undefined,
    galleryImageUrls: raw.galleryImageUrls ? [...raw.galleryImageUrls] : undefined,
    name: nameEn,
    nameBn: cleanNameBn,
    nameI18n: { en: nameEn, bn: cleanNameBn },
    title: titleEn,
    titleBn: cleanTitleBn,
    titleI18n: { en: titleEn, bn: cleanTitleBn },
    tags: tagsEn,
    tagsBn: cleanTagsBn,
    tagsI18n: { en: tagsEn, bn: cleanTagsBn },
    shortDescription: shortEn,
    shortDescriptionBn: cleanShortBn,
    shortDescriptionI18n: { en: shortEn, bn: cleanShortBn },
    description: descEn,
    descriptionBn: cleanDescBn,
    descriptionI18n: { en: descEn, bn: cleanDescBn },
    aboutProduct: aboutEn,
    aboutProductBn: cleanAboutBn,
    aboutProductI18n: { en: aboutEn, bn: cleanAboutBn },
    ingredients: ingredientsEn,
    ingredientsBn: cleanIngredientsBn,
    ingredientsI18n: { en: ingredientsEn, bn: cleanIngredientsBn },
    ingredientBenefits: ingredientBenefitsEn,
    ingredientBenefitsBn: cleanIngredientBenefitsBn,
    ingredientBenefitsI18n: { en: ingredientBenefitsEn, bn: cleanIngredientBenefitsBn },
    benefits: benefitsEn,
    benefitsBn: cleanBenefitsBn,
    benefitsI18n: { en: benefitsEn, bn: cleanBenefitsBn },
    benefitsList: clonedBenefitsList,
    features: featuresEn,
    featuresBn: cleanFeaturesBn,
    featuresI18n: { en: featuresEn, bn: cleanFeaturesBn },
    featuresList: clonedFeaturesList,
    howToUse: howEn,
    howToUseBn: cleanHowBn,
    importantNotes: notesEn,
    importantNotesBn: cleanNotesBn,
    importantNotesI18n: { en: notesEn, bn: cleanNotesBn },
    whyChooseThis: whyChooseEn,
    whyChooseThisBn: cleanWhyChooseBn,
    whyChooseThisI18n: { en: whyChooseEn, bn: cleanWhyChooseBn },
    usageInstructions: clonedUsage,
    suitability: clonedSuitability,
    researchMeta: raw.researchMeta
      ? {
          ...raw.researchMeta,
          sourceUrls: Array.isArray(raw.researchMeta.sourceUrls) ? [...raw.researchMeta.sourceUrls] : [],
          possibleMatches: Array.isArray(raw.researchMeta.possibleMatches)
            ? [...raw.researchMeta.possibleMatches]
            : undefined,
          confirmedFacts: Array.isArray(raw.researchMeta.confirmedFacts)
            ? [...raw.researchMeta.confirmedFacts]
            : undefined,
          unverifiedFields: Array.isArray(raw.researchMeta.unverifiedFields)
            ? [...raw.researchMeta.unverifiedFields]
            : undefined,
        }
      : undefined,
  };

  normalized.translationStatus = computeTranslationStatus(normalized);
  return normalized;
}

export function matchesMultilingualSearch(product: Product, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  const haystack: string[] = [
    getProductNameEn(product),
    getProductNameBn(product),
    getProductTitleEn(product),
    getProductTitleBn(product),
    ...getProductTagsEn(product),
    ...getProductTagsBn(product),
    product.brand,
    product.category,
    CATEGORY_LABELS_BN[product.category] || '',
    product.productType || '',
    product.sku,
    product.barcode,
    getLocalizedProductShortDescription(product, 'en'),
    getLocalizedProductShortDescription(product, 'bn'),
    getLocalizedProductDescription(product, 'en'),
    getLocalizedProductDescription(product, 'bn'),
    getLocalizedProductAbout(product, 'en'),
    getLocalizedProductAbout(product, 'bn'),
    getLocalizedProductBenefitsText(product, 'en'),
    getLocalizedProductBenefitsText(product, 'bn'),
    ...getLocalizedProductBenefitsList(product, 'en'),
    ...getLocalizedProductBenefitsList(product, 'bn'),
    getLocalizedProductFeaturesText(product, 'en'),
    getLocalizedProductFeaturesText(product, 'bn'),
    getLocalizedProductIngredients(product, 'en'),
    getLocalizedProductIngredients(product, 'bn'),
    getLocalizedIngredientBenefits(product, 'en'),
    getLocalizedIngredientBenefits(product, 'bn'),
    getLocalizedImportantNotes(product, 'en'),
    getLocalizedImportantNotes(product, 'bn'),
    getLocalizedWhyChooseThis(product, 'en'),
    getLocalizedWhyChooseThis(product, 'bn'),
  ];

  return haystack.some((entry) => entry && entry.toLowerCase().includes(q));
}

export const CATEGORY_LABELS_BN: Record<ProductCategory, string> = {
  Skincare: 'স্কিনকেয়ার',
  Haircare: 'হেয়ারকেয়ার',
  'Makeup & Cosmetics': 'মেকআপ ও কসমেটিকস',
  'Face Wash & Cleanser': 'ফেসওয়াশ ও ক্লিনজার',
  'Moisturizer & Sunscreen': 'ময়েশ্চারাইজার ও সানস্ক্রিন',
  'Serum & Toner': 'সিরাম ও টোনার',
  'Hair Oil & Shampoo': 'হেয়ার অয়েল ও শ্যাম্পু',
  'Body Care': 'বডি কেয়ার',
  'Beauty Accessories': 'বিউটি অ্যাক্সেসরিজ',
};

export function getLocalizedCategoryLabel(category: ProductCategory | string, lang: Language): string {
  if (lang === 'bn') {
    return CATEGORY_LABELS_BN[category as ProductCategory] || category;
  }
  return category;
}

export const TRANSLATION_STATUS_META: Record<
  TranslationStatus,
  { label: string; labelBn: string; badgeClass: string }
> = {
  not_translated: {
    label: 'Not Translated',
    labelBn: 'অনুবাদ নেই',
    badgeClass: 'bg-neutral-100 text-neutral-700 border-neutral-200',
  },
  translation_generated: {
    label: 'Translation Generated',
    labelBn: 'অনুবাদ তৈরি হয়েছে',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  needs_review: {
    label: 'Needs Review',
    labelBn: 'পর্যালোচনা প্রয়োজন',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  approved: {
    label: 'Approved',
    labelBn: 'অনুমোদিত',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
};
