import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AdminNotificationItem,
  CategoryRecord,
  LandingPageConfig,
  LandingPageData,
  LoginHistoryRecord,
  NewsletterSubscriber,
  NotificationEventKey,
  NotificationPreferences,
  PRODUCT_CATEGORIES,
} from '../types/orliva.ts';
import { getOrlivaDataDir } from './dataDir.ts';

const UPLOADS_DIR = getOrlivaDataDir();

const CATEGORIES_FILE = path.resolve(UPLOADS_DIR, 'categories.json');
const LANDING_PAGE_FILE = path.resolve(UPLOADS_DIR, 'landing_page.json');
const NEWSLETTER_FILE = path.resolve(UPLOADS_DIR, 'newsletter_subscribers.json');
const NOTIFICATION_PREFS_FILE = path.resolve(UPLOADS_DIR, 'notification_preferences.json');
const NOTIFICATION_FEED_FILE = path.resolve(UPLOADS_DIR, 'notification_feed.json');
const LOGIN_HISTORY_FILE = path.resolve(UPLOADS_DIR, 'login_history.json');

function ensureUploadsDir(): void {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      return JSON.parse(raw) as T;
    }
  } catch (err) {
    console.warn(`Could not read JSON store ${path.basename(filePath)}:`, err);
  }
  return fallback;
}

function writeJsonFile(filePath: string, payload: unknown): void {
  try {
    ensureUploadsDir();
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch (err) {
    console.error(`Failed to write JSON store ${path.basename(filePath)}:`, err);
  }
}

// ============================================================================
// DEFAULT DATA HELPERS
// ============================================================================

export function createDefaultNotificationPreferences(): NotificationPreferences {
  return {
    soundEnabled: true,
    soundVolume: 0.75,
    telegramEnabled: true,
    events: {
      new_order: true,
      new_customer: true,
      payment_received: true,
      payment_verification: true,
      low_stock: true,
      cancelled_order: true,
      delivered_order: true,
    },
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultLandingPageData(): LandingPageData {
  return {
    hero: {
      enabled: true,
      badgeText: '100% AUTHENTIC BANGLADESH BEAUTY',
      heading: 'Clinical Glow Meets Botanical Luxury',
      subheading: 'Verified Korean & European skincare curated for Dhaka humidity.',
      description:
        'Explore dermatologist-tested serums, barrier-repair creams, and authentic haircare with QR verification and Cash on Delivery across Bangladesh.',
      primaryButtonText: 'Shop Authentic Collection',
      primaryButtonLink: '/shop',
      secondaryButtonText: 'Verify Product Authenticity',
      secondaryButtonLink: '/verify-product',
      heroImageUrl: '',
      mobileHeroImageUrl: '',
    },
    banners: [
      {
        id: 'lp-banner-1',
        title: 'Dhaka Same-Day Express Delivery',
        subtitle: 'Order before 2 PM for doorstep delivery across Dhaka Metro.',
        imageUrl: '',
        buttonText: 'Explore Bestsellers',
        buttonLink: '/shop?filter=best',
        enabled: true,
        displayOrder: 1,
      },
    ],
    sections: [
      {
        id: 'lp-sec-1',
        type: 'trust',
        title: 'Why Bangladeshi Skincare Lovers Trust ORLIVA',
        subtitle: 'Authenticity Guaranteed',
        description:
          'Every ORLIVA product ships with a tamper-evident batch code verifiable through our digital serial lookup portal.',
        buttonText: 'Verify Code Now',
        buttonLink: '/verify-product',
        backgroundColor: '#FAF7F0',
        enabled: true,
        displayOrder: 1,
      },
      {
        id: 'lp-sec-2',
        type: 'content',
        title: 'Curated For South Asian Skin Barriers',
        subtitle: 'Dermatologist Formulated',
        description:
          'Lightweight, non-comedogenic formulas selected specifically for tropical humidity, uneven tone, and daily UV defense.',
        buttonText: 'Browse Serums & Sunscreens',
        buttonLink: '/shop?category=Serum+%26+Toner',
        backgroundColor: '#FFFFFF',
        enabled: true,
        displayOrder: 2,
      },
    ],
    featuredSection: {
      enabled: true,
      title: 'Signature Bestsellers',
      subtitle: 'Top-rated serums, cleansers, and botanical hair treatments.',
      productIds: [],
    },
    categorySection: {
      enabled: true,
      title: 'Shop by Routine',
      subtitle: 'Targeted solutions across skincare, haircare, and body rituals.',
      categoryIds: [],
    },
    promoSection: {
      enabled: true,
      badge: 'LIMITED SEASONAL CAMPAIGN',
      heading: 'Build Your Complete Barrier Routine',
      description:
        'Combine any 2 targeted serums or sunscreens and unlock priority dispatch across 64 districts.',
      imageUrl: '',
      ctaText: 'Claim Offer',
      ctaLink: '/shop',
    },
    ctaSection: {
      enabled: true,
      heading: 'Need Personalized Skincare Advice?',
      description:
        'Our beauty specialists help you choose the right active ingredients for your skin type.',
      buttonText: 'Contact Concierge',
      buttonLink: '/contact',
    },
    faqSection: {
      enabled: true,
      title: 'Frequently Asked Questions',
      items: [
        {
          id: 'lp-faq-1',
          question: 'Are all ORLIVA beauty products 100% authentic?',
          answer:
            'Yes. Every product includes a QR/serial batch verification code that can be authenticated instantly on our Verify Product page.',
          enabled: true,
          displayOrder: 1,
        },
        {
          id: 'lp-faq-2',
          question: 'How fast is Cash on Delivery outside Dhaka?',
          answer:
            'Inside Dhaka deliveries arrive within 24 hours; outside Dhaka orders arrive within 2–4 business days via Steadfast or Pathao.',
          enabled: true,
          displayOrder: 2,
        },
      ],
    },
    seo: {
      title: 'ORLIVA — Authentic Luxury Skincare & Beauty Store Bangladesh',
      description:
        'Shop 100% authentic Korean and clinical skincare, serums, sunscreens, and haircare in Bangladesh with fast COD delivery.',
      keywords: 'ORLIVA, skincare Bangladesh, authentic serum Dhaka, cosmetics COD',
    },
    settings: {
      enableFloatingCta: true,
      showUrgencyBanner: true,
      urgencyText: 'Authentic Batch Guaranteed • Fast Cash on Delivery Nationwide',
      customSlug: 'landing',
    },
  };
}

export function createDefaultLandingPageConfig(): LandingPageConfig {
  const now = new Date().toISOString();
  const data = createDefaultLandingPageData();
  return {
    id: 'main',
    status: 'draft',
    draft: data,
    published: null,
    updatedAt: now,
  };
}

// ============================================================================
// STORE ACCESSORS
// ============================================================================

export function listCategoriesFromServer(defaultNames: readonly string[]): CategoryRecord[] {
  const saved = readJsonFile<CategoryRecord[] | null>(CATEGORIES_FILE, null);
  if (Array.isArray(saved) && saved.length > 0) return saved;
  const now = new Date().toISOString();
  const seeded: CategoryRecord[] = defaultNames.map((name, idx) => ({
    id: `cat-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
    name,
    slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    imageUrl: '',
    description: `Explore authentic ${name} essentials curated for ORLIVA.`,
    subcategories: [],
    active: true,
    showOnHomepage: idx < 6,
    displayOrder: idx + 1,
    createdAt: now,
    updatedAt: now,
  }));
  writeJsonFile(CATEGORIES_FILE, seeded);
  return seeded;
}

export function saveCategoryToServer(
  record: CategoryRecord,
  defaultNames: readonly string[]
): CategoryRecord[] {
  const existing = listCategoriesFromServer(defaultNames);
  const idx = existing.findIndex((c) => c.id === record.id);
  const next = [...existing];
  if (idx !== -1) {
    next[idx] = { ...next[idx], ...record, updatedAt: new Date().toISOString() };
  } else {
    next.push({
      ...record,
      createdAt: record.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }
  next.sort((a, b) => a.displayOrder - b.displayOrder);
  writeJsonFile(CATEGORIES_FILE, next);
  return next;
}

export function deleteCategoryFromServer(
  id: string,
  defaultNames: readonly string[]
): CategoryRecord[] {
  const next = listCategoriesFromServer(defaultNames).filter((c) => c.id !== id);
  writeJsonFile(CATEGORIES_FILE, next);
  return next;
}

export function getLandingPageConfigFromServer(): LandingPageConfig {
  const saved = readJsonFile<LandingPageConfig | null>(LANDING_PAGE_FILE, null);
  if (saved && saved.draft) return saved;
  const initial = createDefaultLandingPageConfig();
  writeJsonFile(LANDING_PAGE_FILE, initial);
  return initial;
}

export function saveLandingPageDraftOnServer(
  draft: LandingPageData,
  updatedBy: string
): LandingPageConfig {
  const current = getLandingPageConfigFromServer();
  const next: LandingPageConfig = {
    ...current,
    draft,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  writeJsonFile(LANDING_PAGE_FILE, next);
  return next;
}

export function publishLandingPageOnServer(
  draftOverride: LandingPageData | undefined,
  updatedBy: string
): LandingPageConfig {
  const current = getLandingPageConfigFromServer();
  const draftToPublish = draftOverride || current.draft;
  const now = new Date().toISOString();
  const next: LandingPageConfig = {
    ...current,
    status: 'published',
    draft: draftToPublish,
    published: JSON.parse(JSON.stringify(draftToPublish)) as LandingPageData,
    updatedAt: now,
    publishedAt: now,
    updatedBy,
  };
  writeJsonFile(LANDING_PAGE_FILE, next);
  return next;
}

export function unpublishLandingPageOnServer(updatedBy: string): LandingPageConfig {
  const current = getLandingPageConfigFromServer();
  const next: LandingPageConfig = {
    ...current,
    status: 'draft',
    published: null,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  writeJsonFile(LANDING_PAGE_FILE, next);
  return next;
}

export function listNewsletterSubscribersFromServer(): NewsletterSubscriber[] {
  return readJsonFile<NewsletterSubscriber[]>(NEWSLETTER_FILE, []);
}

export function addNewsletterSubscriberToServer(input: {
  email: string;
  name?: string;
  source?: string;
}): { ok: true; subscriber: NewsletterSubscriber; alreadySubscribed: boolean } | { ok: false; error: string } {
  const cleanEmail = String(input.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  const existing = listNewsletterSubscribersFromServer();
  const found = existing.find((s) => s.email.toLowerCase() === cleanEmail);
  if (found) {
    return { ok: true, subscriber: found, alreadySubscribed: true };
  }
  const created: NewsletterSubscriber = {
    id: `sub-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    email: cleanEmail,
    name: input.name ? String(input.name).trim().slice(0, 120) : undefined,
    source: String(input.source || 'storefront_footer').slice(0, 64),
    subscribedAt: new Date().toISOString(),
  };
  const next = [created, ...existing].slice(0, 5000);
  writeJsonFile(NEWSLETTER_FILE, next);
  return { ok: true, subscriber: created, alreadySubscribed: false };
}

export function deleteNewsletterSubscriberFromServer(id: string): NewsletterSubscriber[] {
  const next = listNewsletterSubscribersFromServer().filter((s) => s.id !== id);
  writeJsonFile(NEWSLETTER_FILE, next);
  return next;
}

export function getNotificationPreferencesFromServer(): NotificationPreferences {
  const saved = readJsonFile<NotificationPreferences | null>(NOTIFICATION_PREFS_FILE, null);
  const defaults = createDefaultNotificationPreferences();
  if (!saved) return defaults;
  return {
    ...defaults,
    ...saved,
    events: {
      ...defaults.events,
      ...(saved.events || {}),
    },
  };
}

export function updateNotificationPreferencesOnServer(
  patch: Partial<NotificationPreferences>
): NotificationPreferences {
  const current = getNotificationPreferencesFromServer();
  const next: NotificationPreferences = {
    ...current,
    ...patch,
    events: {
      ...current.events,
      ...(patch.events || {}),
    },
    updatedAt: new Date().toISOString(),
  };
  writeJsonFile(NOTIFICATION_PREFS_FILE, next);
  return next;
}

export function listAdminNotificationFeedFromServer(): AdminNotificationItem[] {
  return readJsonFile<AdminNotificationItem[]>(NOTIFICATION_FEED_FILE, []);
}

export function appendAdminNotificationItemOnServer(item: {
  eventType: NotificationEventKey;
  title: string;
  message: string;
  targetModule: string;
  targetSubmenu?: string;
  entityId?: string;
}): AdminNotificationItem {
  const feed = listAdminNotificationFeedFromServer();
  const created: AdminNotificationItem = {
    id: `notif-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    eventType: item.eventType,
    title: item.title.slice(0, 140),
    message: item.message.slice(0, 400),
    targetModule: item.targetModule,
    targetSubmenu: item.targetSubmenu,
    entityId: item.entityId,
    read: false,
    createdAt: new Date().toISOString(),
  };
  const next = [created, ...feed].slice(0, 200);
  writeJsonFile(NOTIFICATION_FEED_FILE, next);
  return created;
}

export function markAdminNotificationsReadOnServer(ids?: string[]): AdminNotificationItem[] {
  const feed = listAdminNotificationFeedFromServer();
  const idSet = ids && ids.length > 0 ? new Set(ids) : null;
  const next = feed.map((item) => (!idSet || idSet.has(item.id) ? { ...item, read: true } : item));
  writeJsonFile(NOTIFICATION_FEED_FILE, next);
  return next;
}

export function listLoginHistoryFromServer(): LoginHistoryRecord[] {
  return readJsonFile<LoginHistoryRecord[]>(LOGIN_HISTORY_FILE, []);
}

export function appendLoginHistoryOnServer(entry: Omit<LoginHistoryRecord, 'id' | 'createdAt'>): LoginHistoryRecord {
  const existing = listLoginHistoryFromServer();
  const record: LoginHistoryRecord = {
    id: `login-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    ...entry,
    createdAt: new Date().toISOString(),
  };
  writeJsonFile(LOGIN_HISTORY_FILE, [record, ...existing].slice(0, 500));
  return record;
}
