import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProductResearchFingerprint,
  computeTranslationStatus,
  getLocalizedCategoryLabel,
  getLocalizedImportantNotes,
  getLocalizedIngredientBenefits,
  getLocalizedOrderItemName,
  getLocalizedProductAbout,
  getLocalizedProductBenefitsList,
  getLocalizedProductDescription,
  getLocalizedProductFeaturesList,
  getLocalizedProductFeaturesText,
  getLocalizedProductIngredients,
  getLocalizedProductName,
  getLocalizedProductShortDescription,
  getLocalizedProductTags,
  getLocalizedProductTitle,
  getLocalizedUsageDetails,
  getLocalizedWhyChooseThis,
  isProductBengaliTranslationMissing,
  matchesMultilingualSearch,
  normalizeProductRecord,
  splitTagsText,
} from './productLocalization';
import type { OrderItem, Product } from '../types/orliva';

const baseProductA: Product = {
  id: 'prod-rose-mist',
  sku: 'ORL-MST-101',
  barcode: '8941100999001',
  name: 'Botanical Rose Hydrating Mist',
  nameBn: 'বোটানিক্যাল রোজ হাইড্রেটিং মিস্ট',
  nameI18n: {
    en: 'Botanical Rose Hydrating Mist',
    bn: 'বোটানিক্যাল রোজ হাইড্রেটিং মিস্ট',
  },
  title: 'Soothing Damask Rose Facial Mist',
  titleBn: 'প্রশান্তিদায়ক দামাস্ক রোজ ফেসিয়াল মিস্ট',
  titleI18n: {
    en: 'Soothing Damask Rose Facial Mist',
    bn: 'প্রশান্তিদায়ক দামাস্ক রোজ ফেসিয়াল মিস্ট',
  },
  tags: ['Hydrating', 'Rosewater', 'Alcohol-Free'],
  tagsBn: ['হাইড্রেটিং', 'রোজওয়াটার', 'অ্যালকোহল-মুক্ত'],
  tagsI18n: {
    en: ['Hydrating', 'Rosewater', 'Alcohol-Free'],
    bn: ['হাইড্রেটিং', 'রোজওয়াটার', 'অ্যালকোহল-মুক্ত'],
  },
  brand: 'ORLIVA Botanics',
  category: 'Serum & Toner',
  regularPrice: 1450,
  sellingPrice: 1250,
  purchasePrice: 650,
  currentStock: 20,
  minStockAlert: 5,
  supplierName: 'Seoul Derm Global Ltd.',
  batchNumber: 'ORL-B2612',
  manufacturingDate: '2026-10-01',
  expiryDate: '2028-10-01',
  imageUrl: '/mist.jpg',
  shortDescription: 'Refreshing rosewater hydrosol mist for instant skin hydration.',
  shortDescriptionBn: 'ত্বকের তাৎক্ষণিক আর্দ্রতার জন্য সতেজ রোজওয়াটার মিস্ট।',
  description: 'A weightless botanical facial mist that calms redness and replenishes moisture.',
  descriptionBn: 'হালকা বোটানিক্যাল ফেসিয়াল মিস্ট যা ত্বকের লালচেভাব কমায় ও আর্দ্রতা ফিরিয়ে আনে।',
  ingredients: 'Rosa Damascena Flower Water, Glycerin, Panthenol',
  ingredientsBn: 'দামেস্ক গোলাপের নির্যাস, গ্লিসারিন, প্যানথেনল',
  benefits: 'Instant hydration boost\nCalms stressed skin',
  benefitsBn: 'তাৎক্ষণিক আর্দ্রতা প্রদান করে\nত্বকের অস্বস্তি ও লালচেভাব কমায়',
  benefitsList: {
    en: ['Instant hydration boost', 'Calms stressed skin'],
    bn: ['তাৎক্ষণিক আর্দ্রতা প্রদান করে', 'ত্বকের অস্বস্তি ও লালচেভাব কমায়'],
  },
  howToUse: 'Mist evenly onto clean face from 20 cm away.',
  howToUseBn: 'মুখ পরিষ্কার করার পর ২০ সেমি দূর থেকে সমানভাবে স্প্রে করুন।',
  usageInstructions: {
    en: {
      howToUse: 'Mist evenly onto clean face from 20 cm away.',
      whenToUse: 'Morning, Night, or Midday Refresh',
      recommendedFrequency: '2–3 times daily',
      importantNotes: 'Keep eyes closed while spraying.',
    },
    bn: {
      howToUse: 'মুখ পরিষ্কার করার পর ২০ সেমি দূর থেকে সমানভাবে স্প্রে করুন।',
      whenToUse: 'সকাল, রাত অথবা দিনের যেকোনো সময়',
      recommendedFrequency: 'দিনে ২-৩ বার',
      importantNotes: 'স্প্রে করার সময় চোখ বন্ধ রাখুন।',
    },
  },
  size: '100ml',
  countryOfOrigin: 'South Korea',
  rating: 4.9,
  reviewCount: 12,
  featured: true,
  bestSeller: false,
  newArrival: true,
  trending: true,
  translationStatus: 'approved',
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

const baseProductB: Product = {
  ...baseProductA,
  id: 'prod-ceramide-gel',
  sku: 'ORL-GEL-202',
  barcode: '8941100999002',
  name: 'Calming Ceramide Gel Cleanser',
  nameBn: 'কামিং সেরামাইড জেল ক্লিনজার',
  nameI18n: {
    en: 'Calming Ceramide Gel Cleanser',
    bn: 'কামিং সেরামাইড জেল ক্লিনজার',
  },
  title: 'Low-pH Barrier Facial Cleanser',
  titleBn: 'লো-পিএইচ ব্যারিয়ার ফেসিয়াল ক্লিনজার',
  titleI18n: {
    en: 'Low-pH Barrier Facial Cleanser',
    bn: 'লো-পিএইচ ব্যারিয়ার ফেসিয়াল ক্লিনজার',
  },
  tags: ['Barrier Repair', 'Gentle'],
  tagsBn: ['ব্যারিয়ার মেরামত', 'কোমল'],
  tagsI18n: {
    en: ['Barrier Repair', 'Gentle'],
    bn: ['ব্যারিয়ার মেরামত', 'কোমল'],
  },
  category: 'Face Wash & Cleanser',
  shortDescription: 'Low-pH barrier cleanser.',
  shortDescriptionBn: 'লো-পিএইচ ব্যারিয়ার ক্লিনজার।',
};

test('resolves independent EN and BN product names strictly by product object with zero cross-product bleed', () => {
  assert.equal(getLocalizedProductName(baseProductA, 'en'), 'Botanical Rose Hydrating Mist');
  assert.equal(getLocalizedProductName(baseProductA, 'bn'), 'বোটানিক্যাল রোজ হাইড্রেটিং মিস্ট');
  assert.equal(getLocalizedProductName(baseProductB, 'en'), 'Calming Ceramide Gel Cleanser');
  assert.equal(getLocalizedProductName(baseProductB, 'bn'), 'কামিং সেরামাইড জেল ক্লিনজার');
});

test('normalizeProductRecord strips legacy English verbatim copy-over in nameBn/descriptionBn', () => {
  const legacyBuggyProduct: Product = {
    ...baseProductA,
    id: 'prod-legacy-copy',
    name: 'New Vitamin E Lip Balm',
    nameBn: 'New Vitamin E Lip Balm', // legacy bug copied English verbatim!
    nameI18n: undefined,
    description: 'Nourishing lip balm crafted for luminous, healthy skin.',
    descriptionBn: 'Nourishing lip balm crafted for luminous, healthy skin.',
    descriptionI18n: undefined,
    translationStatus: undefined,
  };

  const normalized = normalizeProductRecord(legacyBuggyProduct);
  assert.equal(normalized.name, 'New Vitamin E Lip Balm');
  assert.equal(normalized.nameBn, '');
  assert.equal(normalized.descriptionBn, '');
  assert.equal(normalized.translationStatus, 'not_translated');
  // Falls back safely to this exact product's English name until Bengali is added
  assert.equal(getLocalizedProductName(normalized, 'bn'), 'New Vitamin E Lip Balm');
});

test('computes translation statuses accurately across lifecycle stages', () => {
  assert.equal(computeTranslationStatus(baseProductA), 'approved');

  const generated = normalizeProductRecord({
    ...baseProductA,
    translationStatus: 'translation_generated',
  });
  assert.equal(computeTranslationStatus(generated), 'translation_generated');

  const needsReview = normalizeProductRecord({
    ...baseProductA,
    translationStatus: 'needs_review',
  });
  assert.equal(computeTranslationStatus(needsReview), 'needs_review');

  const untranslated = normalizeProductRecord({
    ...baseProductA,
    nameBn: '',
    nameI18n: { en: baseProductA.name, bn: '' },
    descriptionBn: '',
    descriptionI18n: { en: baseProductA.description, bn: '' },
    translationStatus: 'approved',
  });
  assert.equal(computeTranslationStatus(untranslated), 'not_translated');
});

test('resolves localized short description, full description, benefits list, ingredients, and structured usage', () => {
  assert.equal(getLocalizedProductShortDescription(baseProductA, 'bn'), 'ত্বকের তাৎক্ষণিক আর্দ্রতার জন্য সতেজ রোজওয়াটার মিস্ট।');
  assert.equal(getLocalizedProductDescription(baseProductA, 'bn'), 'হালকা বোটানিক্যাল ফেসিয়াল মিস্ট যা ত্বকের লালচেভাব কমায় ও আর্দ্রতা ফিরিয়ে আনে।');
  assert.deepEqual(getLocalizedProductBenefitsList(baseProductA, 'bn'), [
    'তাৎক্ষণিক আর্দ্রতা প্রদান করে',
    'ত্বকের অস্বস্তি ও লালচেভাব কমায়',
  ]);
  assert.equal(getLocalizedProductIngredients(baseProductA, 'bn'), 'দামেস্ক গোলাপের নির্যাস, গ্লিসারিন, প্যানথেনল');

  const usageBn = getLocalizedUsageDetails(baseProductA, 'bn');
  assert.equal(usageBn.whenToUse, 'সকাল, রাত অথবা দিনের যেকোনো সময়');
  assert.equal(usageBn.recommendedFrequency, 'দিনে ২-৩ বার');
  assert.equal(usageBn.importantNotes, 'স্প্রে করার সময় চোখ বন্ধ রাখুন।');
});

test('matchesMultilingualSearch matches queries in both English and Bengali across fields', () => {
  assert.equal(matchesMultilingualSearch(baseProductA, 'Hydrating Mist'), true);
  assert.equal(matchesMultilingualSearch(baseProductA, 'হাইড্রেটিং মিস্ট'), true);
  assert.equal(matchesMultilingualSearch(baseProductA, 'লালচেভাব'), true);
  assert.equal(matchesMultilingualSearch(baseProductA, 'প্যানথেনল'), true);
  assert.equal(matchesMultilingualSearch(baseProductA, 'সিরাম ও টোনার'), true);
  assert.equal(matchesMultilingualSearch(baseProductA, 'Ceramide Gel'), false);
});

test('localizes order item names and category labels dynamically across languages', () => {
  const orderItemWithBn: OrderItem = {
    productId: baseProductA.id,
    sku: baseProductA.sku,
    name: baseProductA.name,
    nameBn: baseProductA.nameBn,
    brand: baseProductA.brand,
    imageUrl: baseProductA.imageUrl,
    quantity: 1,
    unitPrice: 1250,
    unitPurchasePrice: 650,
    lineTotal: 1250,
  };
  const legacyOrderItemWithoutBn: OrderItem = {
    ...orderItemWithBn,
    productId: baseProductB.id,
    name: baseProductB.name,
    nameBn: undefined,
  };

  assert.equal(getLocalizedOrderItemName(orderItemWithBn, 'bn', [baseProductA, baseProductB]), 'বোটানিক্যাল রোজ হাইড্রেটিং মিস্ট');
  assert.equal(getLocalizedOrderItemName(legacyOrderItemWithoutBn, 'bn', [baseProductA, baseProductB]), 'কামিং সেরামাইড জেল ক্লিনজার');
  assert.equal(getLocalizedOrderItemName(legacyOrderItemWithoutBn, 'en', [baseProductA, baseProductB]), 'Calming Ceramide Gel Cleanser');
  assert.equal(getLocalizedCategoryLabel('Face Wash & Cleanser', 'bn'), 'ফেসওয়াশ ও ক্লিনজার');
});

test('resolves localized title, tags, importantNotes, splitTagsText, and missing-translation detection cleanly', () => {
  assert.equal(getLocalizedProductTitle(baseProductA, 'en'), 'Soothing Damask Rose Facial Mist');
  assert.equal(getLocalizedProductTitle(baseProductA, 'bn'), 'প্রশান্তিদায়ক দামাস্ক রোজ ফেসিয়াল মিস্ট');
  assert.equal(getLocalizedProductTitle(baseProductB, 'bn'), 'লো-পিএইচ ব্যারিয়ার ফেসিয়াল ক্লিনজার');

  assert.deepEqual(getLocalizedProductTags(baseProductA, 'en'), ['Hydrating', 'Rosewater', 'Alcohol-Free']);
  assert.deepEqual(getLocalizedProductTags(baseProductA, 'bn'), ['হাইড্রেটিং', 'রোজওয়াটার', 'অ্যালকোহল-মুক্ত']);
  assert.deepEqual(splitTagsText('Vitamin C, Brightening; Glow\nSerum'), ['Vitamin C', 'Brightening', 'Glow', 'Serum']);

  assert.equal(getLocalizedImportantNotes(baseProductA, 'en'), 'Keep eyes closed while spraying.');
  assert.equal(getLocalizedImportantNotes(baseProductA, 'bn'), 'স্প্রে করার সময় চোখ বন্ধ রাখুন।');

  assert.equal(isProductBengaliTranslationMissing(baseProductA), false);

  const missingBnProduct = normalizeProductRecord({
    ...baseProductA,
    id: 'prod-untranslated-new',
    name: 'Peptide Eye Recovery Cream',
    nameBn: 'Peptide Eye Recovery Cream',
    nameI18n: undefined,
    title: 'Under-Eye Peptide Cream',
    titleBn: 'Under-Eye Peptide Cream',
    titleI18n: undefined,
    tags: ['Peptides', 'Eye Care'],
    tagsBn: ['Peptides', 'Eye Care'],
    tagsI18n: undefined,
  });

  assert.equal(isProductBengaliTranslationMissing(missingBnProduct), true);
  assert.equal(getLocalizedProductName(missingBnProduct, 'bn'), 'Peptide Eye Recovery Cream');
  assert.equal(getLocalizedProductTitle(missingBnProduct, 'bn'), 'Under-Eye Peptide Cream');
  assert.deepEqual(getLocalizedProductTags(missingBnProduct, 'bn'), ['Peptides', 'Eye Care']);
  assert.equal(matchesMultilingualSearch(baseProductA, 'দামাস্ক রোজ'), true);
  assert.equal(matchesMultilingualSearch(baseProductA, 'অ্যালকোহল-মুক্ত'), true);
  assert.equal(matchesMultilingualSearch(baseProductA, 'চোখ বন্ধ'), true);
});

test('resolves new 11-section bilingual helpers (aboutProduct, ingredientBenefits, features, whyChooseThis) and preserves researchMeta', () => {
  const richProduct = normalizeProductRecord({
    ...baseProductA,
    aboutProduct: 'Distilled in small batches for ultra-fine soothing hydration.',
    aboutProductBn: 'ত্বকের কোমল আর্দ্রতার জন্য সূক্ষ্ম বোটানিক্যাল ডিস্টিলেশন।',
    ingredientBenefits: 'Damask Rosewater refreshes skin while Panthenol supports barrier comfort.',
    ingredientBenefitsBn: 'দামেস্ক গোলাপজল ত্বক সতেজ করে এবং প্যানথেনল স্কিন ব্যারিয়ার সুরক্ষায় সহায়তা করে।',
    features: 'Ultra-fine mist nozzle\nAlcohol-free gentle formula',
    featuresBn: 'আল্ট্রা-ফাইন মিস্ট স্প্রে\nঅ্যালকোহল-মুক্ত কোমল ফর্মুলা',
    whyChooseThis: 'Ideal daily calming mist for sensitive skin in humid climates.',
    whyChooseThisBn: 'আর্দ্র আবহাওয়ায় সংবেদনশীল ত্বকের প্রতিদিনের প্রশান্তির জন্য দারুণ উপযোগী।',
    researchMeta: {
      identifiedBrand: 'ORLIVA Botanics',
      identifiedProduct: 'Botanical Rose Hydrating Mist',
      brandCountryOfOrigin: 'South Korea',
      countryOfManufacture: 'South Korea',
      countryVerificationStatus: 'verified',
      ingredientsVerificationStatus: 'verified',
      researchConfidence: 'high',
      verificationStatus: 'verified',
      identityStatus: 'verified',
      fingerprint: buildProductResearchFingerprint({
        productId: baseProductA.id,
        nameEn: baseProductA.name,
        brand: baseProductA.brand,
        imageUrl: baseProductA.imageUrl,
      }),
      sourceUrls: [
        { title: 'Official Product Sheet', url: 'https://example.com/rose-mist' },
      ],
      visionModel: 'gemini-4-hydrogen',
      searchIntegration: 'Google Search grounding',
      researchedAt: '2026-12-13T10:00:00.000Z',
    },
  });

  assert.equal(
    getLocalizedProductAbout(richProduct, 'en'),
    'Distilled in small batches for ultra-fine soothing hydration.'
  );
  assert.equal(
    getLocalizedProductAbout(richProduct, 'bn'),
    'ত্বকের কোমল আর্দ্রতার জন্য সূক্ষ্ম বোটানিক্যাল ডিস্টিলেশন।'
  );
  assert.equal(
    getLocalizedIngredientBenefits(richProduct, 'bn'),
    'দামেস্ক গোলাপজল ত্বক সতেজ করে এবং প্যানথেনল স্কিন ব্যারিয়ার সুরক্ষায় সহায়তা করে।'
  );
  assert.deepEqual(getLocalizedProductFeaturesList(richProduct, 'en'), [
    'Ultra-fine mist nozzle',
    'Alcohol-free gentle formula',
  ]);
  assert.equal(
    getLocalizedProductFeaturesText(richProduct, 'bn'),
    'আল্ট্রা-ফাইন মিস্ট স্প্রে\nঅ্যালকোহল-মুক্ত কোমল ফর্মুলা'
  );
  assert.equal(
    getLocalizedWhyChooseThis(richProduct, 'bn'),
    'আর্দ্র আবহাওয়ায় সংবেদনশীল ত্বকের প্রতিদিনের প্রশান্তির জন্য দারুণ উপযোগী।'
  );
  assert.equal(richProduct.researchMeta?.identifiedBrand, 'ORLIVA Botanics');
  assert.equal(richProduct.researchMeta?.sourceUrls?.length, 1);
  assert.equal(matchesMultilingualSearch(richProduct, 'আল্ট্রা-ফাইন মিস্ট'), true);
  assert.equal(matchesMultilingualSearch(richProduct, 'humid climates'), true);
});

test('buildProductResearchFingerprint invalidates cleanly when product identity, brand, or image changes', () => {
  const fp1 = buildProductResearchFingerprint({
    productId: 'prod-1',
    nameEn: 'CeraVe Foaming Facial Cleanser',
    brand: 'CeraVe',
    imageUrl: 'https://cdn.example.com/cerave-1.jpg',
  });
  const fpSameNormalized = buildProductResearchFingerprint({
    productId: 'prod-1',
    nameEn: '  cerave foaming facial cleanser ',
    brand: 'CERAVE',
    imageUrl: 'https://cdn.example.com/cerave-1.jpg',
  });
  const fpChangedName = buildProductResearchFingerprint({
    productId: 'prod-1',
    nameEn: 'CeraVe Hydrating Cleanser',
    brand: 'CeraVe',
    imageUrl: 'https://cdn.example.com/cerave-1.jpg',
  });
  const fpChangedImage = buildProductResearchFingerprint({
    productId: 'prod-1',
    nameEn: 'CeraVe Foaming Facial Cleanser',
    brand: 'CeraVe',
    imageUrl: 'data:image/jpeg;base64,' + 'A'.repeat(160),
  });
  const fpChangedDataUrlTail = buildProductResearchFingerprint({
    productId: 'prod-1',
    nameEn: 'CeraVe Foaming Facial Cleanser',
    brand: 'CeraVe',
    imageUrl: 'data:image/jpeg;base64,' + 'A'.repeat(140) + 'B'.repeat(20),
  });

  assert.equal(fp1, fpSameNormalized);
  assert.notEqual(fp1, fpChangedName);
  assert.notEqual(fp1, fpChangedImage);
  assert.notEqual(fpChangedImage, fpChangedDataUrlTail);
});


