import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildPublishedSnapshotFromSlot,
  clampSlideshowInterval,
  createDefaultPromoSlotConfig,
  createDefaultPromoSlotsMap,
  getPromoScheduleState,
  isExternalDestinationUrl,
  isPromoScheduleActive,
  isValidSlideImageUrl,
  normalizePromoSlotConfig,
  PROMO_SLOT_IDS,
  PROMO_SLOT_METADATA,
  resolveActivePublishedPromo,
  resolvePromoDestinationUrl,
  validatePromoSlotForSave,
} from './promoCampaigns';
import type { HomepagePromoSlide } from '../types/orliva';

function makeSlide(idx: number, overrides: Partial<HomepagePromoSlide> = {}): HomepagePromoSlide {
  return {
    id: `slide-${idx}`,
    imageUrl: `https://firebasestorage.googleapis.com/v0/b/gen-lang-client-0339811319.firebasestorage.app/o/media%2Fcampaigns%2Fbanner-${idx}.webp?alt=media`,
    altText: `Promo banner ${idx}`,
    title: `Offer ${idx}`,
    subtitle: `Subtitle ${idx}`,
    ctaText: 'Shop Now',
    linkType: 'none',
    displayOrder: idx,
    ...overrides,
  };
}

test('1. Default promo slots map defines exactly 3 independent slots matching website_settings/promo_campaign_01..03', () => {
  assert.deepEqual(PROMO_SLOT_IDS, ['campaign_01', 'campaign_02', 'campaign_03']);
  const defaults = createDefaultPromoSlotsMap();
  assert.equal(PROMO_SLOT_METADATA.campaign_01.docId, 'promo_campaign_01');
  assert.equal(PROMO_SLOT_METADATA.campaign_02.docId, 'promo_campaign_02');
  assert.equal(PROMO_SLOT_METADATA.campaign_03.docId, 'promo_campaign_03');

  for (const slotId of PROMO_SLOT_IDS) {
    assert.equal(defaults[slotId].slotId, slotId);
    assert.equal(defaults[slotId].active, false);
    assert.equal(defaults[slotId].status, 'disabled');
    assert.equal(defaults[slotId].displayMode, 'single');
    assert.equal(defaults[slotId].slideshowSettings.intervalSeconds, 5);
    assert.equal(defaults[slotId].publishedSnapshot, null);
    // Unconfigured default returns null so storefront renders original static image fallback
    assert.equal(resolveActivePublishedPromo(defaults[slotId]), null);
  }
});

test('2. Slideshow interval clamps strictly between 3 and 15 seconds', () => {
  assert.equal(clampSlideshowInterval(1), 3);
  assert.equal(clampSlideshowInterval(2.4), 3);
  assert.equal(clampSlideshowInterval(7), 7);
  assert.equal(clampSlideshowInterval(15), 15);
  assert.equal(clampSlideshowInterval(45), 15);
  assert.equal(clampSlideshowInterval(NaN), 5);
  assert.equal(clampSlideshowInterval('9'), 9);
});

test('3. normalizePromoSlotConfig sorts slides by displayOrder and reindexes cleanly', () => {
  const normalized = normalizePromoSlotConfig('campaign_02', {
    displayMode: 'slideshow',
    slideshowSettings: {
      autoplay: true,
      intervalSeconds: 99,
      transitionEffect: 'slide',
      showArrows: false,
      showDots: true,
      pauseOnHover: true,
      loop: false,
    },
    slides: [
      makeSlide(3, { displayOrder: 30 }),
      makeSlide(1, { displayOrder: 1 }),
      makeSlide(2, { displayOrder: 5 }),
    ],
  });

  assert.equal(normalized.slideshowSettings.intervalSeconds, 15);
  assert.equal(normalized.slideshowSettings.transitionEffect, 'slide');
  assert.deepEqual(
    normalized.slides.map((s) => s.id),
    ['slide-1', 'slide-2', 'slide-3']
  );
  assert.deepEqual(
    normalized.slides.map((s) => s.displayOrder),
    [1, 2, 3]
  );
});

test('4. Published snapshot isolates live storefront from unsaved/saved draft edits until republished', () => {
  const slot = createDefaultPromoSlotConfig('campaign_01');
  slot.active = true;
  slot.status = 'published';
  slot.displayMode = 'slideshow';
  slot.slides = [makeSlide(1), makeSlide(2)];

  const snapshot = buildPublishedSnapshotFromSlot(
    slot,
    'rothykhan001@gmail.com',
    '2026-12-16T10:00:00.000Z'
  );
  slot.publishedSnapshot = snapshot;

  // Admin later edits draft title & adds a 3rd slide and saves as draft
  slot.status = 'draft';
  slot.adSettings.title = 'Draft Unreleased Title';
  slot.slides = [
    makeSlide(3, { displayOrder: 1 }),
    makeSlide(1, { displayOrder: 2 }),
    makeSlide(2, { displayOrder: 3 }),
  ];

  const live = resolveActivePublishedPromo(slot);
  assert.ok(live, 'Previously published snapshot should remain live while draft edits are prepared');
  assert.equal(live.adSettings.title, '');
  assert.equal(live.activeSlides.length, 2);
  assert.equal(live.activeSlides[0].id, 'slide-1');

  // Preview mode shows the draft changes immediately for admin preview
  const preview = resolveActivePublishedPromo(slot, { previewIgnoreStatus: true });
  assert.ok(preview);
  assert.equal(preview.adSettings.title, 'Draft Unreleased Title');
  assert.equal(preview.activeSlides.length, 3);
  assert.equal(preview.activeSlides[0].id, 'slide-3');
});

test('5. Disabling a campaign immediately falls back to default image (returns null)', () => {
  const slot = createDefaultPromoSlotConfig('campaign_03');
  slot.active = true;
  slot.status = 'published';
  slot.slides = [makeSlide(1)];
  slot.publishedSnapshot = buildPublishedSnapshotFromSlot(
    slot,
    'rothykhan001@gmail.com',
    '2026-12-16T10:00:00.000Z'
  );

  assert.ok(resolveActivePublishedPromo(slot));

  // Admin clicks Disable Campaign
  slot.active = false;
  slot.status = 'disabled';
  assert.equal(resolveActivePublishedPromo(slot), null);
  assert.equal(getPromoScheduleState(slot), 'disabled');
});

test('6. Single image mode displays only the first ordered slide even when multiple slides exist', () => {
  const slot = createDefaultPromoSlotConfig('campaign_01');
  slot.active = true;
  slot.status = 'published';
  slot.displayMode = 'single';
  slot.slides = [makeSlide(1, { displayOrder: 2 }), makeSlide(2, { displayOrder: 1 })];
  slot.publishedSnapshot = buildPublishedSnapshotFromSlot(
    normalizePromoSlotConfig('campaign_01', slot),
    'rothykhan001@gmail.com',
    '2026-12-16T10:00:00.000Z'
  );

  const live = resolveActivePublishedPromo(slot);
  assert.ok(live);
  assert.equal(live.activeSlides.length, 1);
  assert.equal(live.activeSlides[0].id, 'slide-2');
});

test('7. Schedule window controls live, scheduled, and expired states accurately', () => {
  const slot = createDefaultPromoSlotConfig('campaign_02');
  slot.active = true;
  slot.status = 'published';
  slot.slides = [makeSlide(1)];
  slot.schedule = {
    startDateTime: '2026-12-16T10:00:00.000Z',
    endDateTime: '2026-12-20T10:00:00.000Z',
  };
  slot.publishedSnapshot = buildPublishedSnapshotFromSlot(
    slot,
    'rothykhan001@gmail.com',
    '2026-12-16T09:00:00.000Z'
  );

  const beforeStart = new Date('2026-12-16T09:30:00.000Z');
  const insideWindow = new Date('2026-12-18T12:00:00.000Z');
  const afterEnd = new Date('2026-12-21T00:00:00.000Z');

  assert.equal(isPromoScheduleActive(slot.schedule, beforeStart), false);
  assert.equal(getPromoScheduleState(slot, beforeStart), 'scheduled');
  assert.equal(resolveActivePublishedPromo(slot, { now: beforeStart }), null);

  assert.equal(isPromoScheduleActive(slot.schedule, insideWindow), true);
  assert.equal(getPromoScheduleState(slot, insideWindow), 'live');
  assert.ok(resolveActivePublishedPromo(slot, { now: insideWindow }));

  assert.equal(isPromoScheduleActive(slot.schedule, afterEnd), false);
  assert.equal(getPromoScheduleState(slot, afterEnd), 'expired');
  assert.equal(resolveActivePublishedPromo(slot, { now: afterEnd }), null);
});

test('8. Destination URL resolution handles product, category, internal custom, external HTTPS, and slide overrides', () => {
  assert.equal(
    resolvePromoDestinationUrl({ linkType: 'product', productId: 'prod-123' }),
    '/product/prod-123'
  );
  assert.equal(
    resolvePromoDestinationUrl({ linkType: 'category', categorySlug: 'Serums & Essences' }),
    '/shop?category=Serums%20%26%20Essences'
  );
  assert.equal(
    resolvePromoDestinationUrl({ linkType: 'custom', customUrl: '/shop?q=hydrating' }),
    '/shop?q=hydrating'
  );
  assert.equal(
    resolvePromoDestinationUrl({ linkType: 'custom', customUrl: 'https://orliva.com/shop' }),
    'https://orliva.com/shop'
  );
  // Slide-level override takes precedence over campaign default link
  assert.equal(
    resolvePromoDestinationUrl(
      { linkType: 'category', categorySlug: 'Cleansers' },
      { linkType: 'product', productId: 'prod-serum-01' }
    ),
    '/product/prod-serum-01'
  );
  // Javascript URLs rejected safely
  assert.equal(
    resolvePromoDestinationUrl({ linkType: 'custom', customUrl: 'javascript:alert(1)' }),
    null
  );
  assert.equal(isExternalDestinationUrl('https://orliva.com/offer'), true);
  assert.equal(isExternalDestinationUrl('/shop'), false);
});

test('9. Image URL guard and save validator block temporary blob: URLs, placeholder assets, and invalid schedules', () => {
  assert.equal(isValidSlideImageUrl('blob:https://orliva.com/abc-123'), false);
  assert.equal(isValidSlideImageUrl('fs-asset://asset_campaign_01'), false);
  assert.equal(isValidSlideImageUrl('store-asset://asset_campaign_01'), false);
  assert.equal(isValidSlideImageUrl('data:image/webp;base64,UklGRh4='), true);
  assert.equal(isValidSlideImageUrl('https://cdn.example.com/promo.jpg'), true);

  const blobSlot = createDefaultPromoSlotConfig('campaign_01');
  blobSlot.slides = [makeSlide(1, { imageUrl: 'blob:http://localhost:3000/1234' })];
  assert.match(String(validatePromoSlotForSave(blobSlot)), /temporary browser blob URL/i);

  const emptyPublishSlot = createDefaultPromoSlotConfig('campaign_01');
  assert.match(
    String(validatePromoSlotForSave(emptyPublishSlot, { requireSlides: true })),
    /at least one promotional image/i
  );

  const badScheduleSlot = createDefaultPromoSlotConfig('campaign_01');
  badScheduleSlot.slides = [makeSlide(1)];
  badScheduleSlot.schedule = {
    startDateTime: '2026-12-20T10:00',
    endDateTime: '2026-12-18T10:00',
  };
  assert.match(String(validatePromoSlotForSave(badScheduleSlot)), /End Date & Time must be after/i);

  const validSlot = createDefaultPromoSlotConfig('campaign_01');
  validSlot.slides = [makeSlide(1)];
  validSlot.adSettings.linkType = 'category';
  validSlot.adSettings.categorySlug = 'Skincare';
  assert.equal(validatePromoSlotForSave(validSlot, { requireSlides: true }), null);
});

test('10. Firestore and Storage security rules permit promo_campaign_01..03 and media/campaigns uploads exclusively for authorized admins', () => {
  const firestoreRules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const storageRules = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');

  // Verify website_settings rule supports promo_campaign_01..03 IDs & Super Admin writes
  assert.match(
    firestoreRules,
    /match \/website_settings\/\{settingId\}[\s\S]*?allow get: if isValidId\(settingId\);[\s\S]*?allow list: if true;[\s\S]*?allow create, update: if isSignedIn\(\) && isValidId\(settingId\) && isValidWebsiteSetting\(incoming\(\)\)[\s\S]*?isSuperAdmin\(\);/
  );
  for (const slotId of PROMO_SLOT_IDS) {
    assert.match(PROMO_SLOT_METADATA[slotId].docId, /^[a-zA-Z0-9_-]{1,128}$/);
  }

  // Verify Firebase Storage rule allows media/campaigns/{fileName} for catalog admins & public read
  assert.match(
    storageRules,
    /match \/media\/\{folder\}\/\{fileName\}[\s\S]*?'campaigns'[\s\S]*?allow create, update: if canManageCatalogMedia\(\)/
  );
});
