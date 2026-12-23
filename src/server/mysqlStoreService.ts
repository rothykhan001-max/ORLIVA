import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import type { RowDataPacket } from 'mysql2/promise';
import type {
  AdminRole,
  AuditLog,
  CategoryRecord,
  Coupon,
  Customer,
  DeliveryMethod,
  ExpenseRecord,
  HomepageAdvertisingSettings,
  HomepageCampaign,
  HomepagePromoSlotConfig,
  HomepagePromoSlotId,
  LandingPageConfig,
  LoginHistoryRecord,
  ManualPaymentMethodId,
  ManualPaymentSettings,
  NewsletterSubscriber,
  Order,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  PaymentRecord,
  PaymentSubmission,
  PaymentTransaction,
  PaymentVerificationRecord,
  Product,
  ProductReview,
  PurchaseOrder,
  ReturnRequest,
  StockMovement,
  StoreSettings,
  Supplier,
  VerificationCode,
} from '../types/orliva.ts';
import { getOrlivaDataDir } from './dataDir.ts';
import { executeSql, fromMysqlDateTime, mysqlDateTime, queryOne, queryRows, withMysqlTransaction } from './mysqlDb.ts';
import { issueCheckoutSessionToken, issueGuestCancelToken } from './securityHelpers.ts';

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function roundMoney(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function mapProductRow(row: RowDataPacket, includeCosting = false): Product {
  const localized = safeJsonParse<Record<string, any>>(row.localized_payload_json, {});
  const tagsObj = safeJsonParse<{ en?: string[]; bn?: string[] }>(row.tags_json, {});
  const gallery = safeJsonParse<string[]>(row.gallery_json, []);
  const researchMeta = safeJsonParse<Product['researchMeta']>(row.research_meta_json, undefined);

  const product: Product = {
    id: String(row.id),
    sku: String(row.sku),
    barcode: String(row.barcode || ''),
    slug: row.slug ? String(row.slug) : undefined,
    name: String(row.name),
    nameBn: String(row.name_bn || row.name),
    title: row.title ? String(row.title) : undefined,
    titleBn: row.title_bn ? String(row.title_bn) : undefined,
    tags: tagsObj.en,
    tagsBn: tagsObj.bn,
    brand: String(row.brand || 'ORLIVA'),
    category: String(row.category || 'Skincare'),
    productType: row.product_type ? String(row.product_type) : undefined,
    regularPrice: roundMoney(row.regular_price),
    sellingPrice: roundMoney(row.selling_price),
    discountPrice: row.discount_price != null ? roundMoney(row.discount_price) : undefined,
    purchasePrice: includeCosting ? roundMoney(row.purchase_price) : 0,
    currentStock: Math.max(0, Math.round(Number(row.current_stock || 0))),
    minStockAlert: Math.max(0, Math.round(Number(row.min_stock_alert ?? 5))),
    supplierName: includeCosting ? String(row.costing_supplier_name || '') : '',
    batchNumber: String(row.batch_number || ''),
    manufacturingDate: String(row.manufacturing_date || ''),
    expiryDate: String(row.expiry_date || ''),
    imageUrl: String(row.image_url || ''),
    gallery,
    galleryImageUrls: gallery,
    shortDescription: row.short_description ? String(row.short_description) : undefined,
    shortDescriptionBn: row.short_description_bn ? String(row.short_description_bn) : undefined,
    description: String(row.description || ''),
    descriptionBn: String(row.description_bn || ''),
    ingredients: String(row.ingredients || ''),
    ingredientsBn: row.ingredients_bn ? String(row.ingredients_bn) : undefined,
    benefits: String(row.benefits || ''),
    benefitsBn: row.benefits_bn ? String(row.benefits_bn) : undefined,
    howToUse: String(row.how_to_use || ''),
    howToUseBn: row.how_to_use_bn ? String(row.how_to_use_bn) : undefined,
    size: String(row.size || ''),
    countryOfOrigin: String(row.country_of_origin || ''),
    rating: Number(row.rating ?? 5),
    reviewCount: Number(row.review_count ?? 0),
    featured: row.featured === 1,
    bestSeller: row.best_seller === 1,
    newArrival: row.new_arrival === 1,
    trending: row.trending === 1,
    seoTitle: row.seo_title ? String(row.seo_title) : undefined,
    seoDescription: row.seo_description ? String(row.seo_description) : undefined,
    translationStatus: (row.translation_status as Product['translationStatus']) || 'not_translated',
    researchMeta,
    ...localized,
    createdAt: fromMysqlDateTime(row.created_at),
    updatedAt: fromMysqlDateTime(row.updated_at),
  };

  if (!includeCosting) {
    product.purchasePrice = 0;
    product.supplierName = '';
  }
  return product;
}

export async function listProductsMysql(options?: { includeCosting?: boolean }): Promise<Product[]> {
  const includeCosting = Boolean(options?.includeCosting);
  const rows = await queryRows<RowDataPacket>(
    includeCosting
      ? `SELECT p.*, pc.purchase_price, pc.supplier_name AS costing_supplier_name
           FROM products p
           LEFT JOIN product_costing pc ON pc.product_id = p.id
          ORDER BY p.created_at DESC`
      : `SELECT p.* FROM products p ORDER BY p.created_at DESC`
  );
  return rows.map((r) => mapProductRow(r, includeCosting));
}

export async function listCategoriesMysql(): Promise<CategoryRecord[]> {
  const rows = await queryRows<RowDataPacket>(
    'SELECT * FROM categories ORDER BY display_order ASC, name ASC'
  );
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    slug: String(r.slug),
    imageUrl: String(r.image_url || ''),
    description: String(r.description || ''),
    subcategories: safeJsonParse<string[]>(r.subcategories_json, []),
    active: r.active === 1,
    showOnHomepage: r.show_on_homepage === 1,
    displayOrder: Number(r.display_order || 0),
    createdAt: fromMysqlDateTime(r.created_at),
    updatedAt: fromMysqlDateTime(r.updated_at),
  }));
}

export async function saveCategoryMysql(cat: Partial<CategoryRecord> & { name: string }): Promise<CategoryRecord> {
  const id = (cat.id || `cat-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`).trim();
  const slug =
    (cat.slug ||
      cat.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')) ||
    id;
  const nowSql = mysqlDateTime();
  await executeSql(
    `INSERT INTO categories
      (id, name, slug, image_url, description, subcategories_json, active, show_on_homepage, display_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
      name = VALUES(name), slug = VALUES(slug), image_url = VALUES(image_url), description = VALUES(description),
      subcategories_json = VALUES(subcategories_json), active = VALUES(active), show_on_homepage = VALUES(show_on_homepage),
      display_order = VALUES(display_order), updated_at = VALUES(updated_at)`,
    [
      id,
      cat.name.trim(),
      slug,
      cat.imageUrl || '',
      cat.description || '',
      JSON.stringify(Array.isArray(cat.subcategories) ? cat.subcategories : []),
      cat.active === false ? 0 : 1,
      cat.showOnHomepage === false ? 0 : 1,
      Number(cat.displayOrder ?? 0),
      cat.createdAt ? mysqlDateTime(cat.createdAt) : nowSql,
      nowSql,
    ]
  );
  return {
    id,
    name: cat.name.trim(),
    slug,
    imageUrl: cat.imageUrl || '',
    description: cat.description || '',
    subcategories: Array.isArray(cat.subcategories) ? cat.subcategories : [],
    active: cat.active !== false,
    showOnHomepage: cat.showOnHomepage !== false,
    displayOrder: Number(cat.displayOrder ?? 0),
    createdAt: cat.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function deleteCategoryMysql(categoryId: string): Promise<void> {
  await executeSql('DELETE FROM categories WHERE id = ?', [categoryId]);
}

export async function getPublicWebsiteSettingsMysql(): Promise<{
  storeSettings: Partial<StoreSettings> | null;
  advertisingSettings: HomepageAdvertisingSettings | null;
  homepagePromoSlots: Record<HomepagePromoSlotId, HomepagePromoSlotConfig> | null;
  homepageCampaigns: HomepageCampaign[];
  aiFeaturesEnabled: boolean;
}> {
  const row = await queryOne<RowDataPacket>(
    "SELECT * FROM website_settings WHERE settings_key = 'default' LIMIT 1"
  );
  const ship = await queryOne<RowDataPacket>(
    "SELECT * FROM shipping_settings WHERE id = 'default' LIMIT 1"
  );
  const campaignRows = await queryRows<RowDataPacket>(
    'SELECT * FROM homepage_campaigns ORDER BY display_order ASC, created_at ASC'
  );

  const promoSlots: Partial<Record<HomepagePromoSlotId, HomepagePromoSlotConfig>> = {};
  const heroCampaigns: HomepageCampaign[] = [];

  for (const cr of campaignRows) {
    const cfg = safeJsonParse<Record<string, any>>(cr.config_json, {});
    if (cr.campaign_kind === 'promo_slot' && cr.slot_id) {
      const slotId = String(cr.slot_id) as HomepagePromoSlotId;
      const pubSnap = safeJsonParse<HomepagePromoSlotConfig['publishedSnapshot']>(
        cr.published_snapshot_json,
        null
      );
      promoSlots[slotId] = {
        ...cfg,
        id: slotId,
        slotId,
        publishedSnapshot: pubSnap,
      } as HomepagePromoSlotConfig;
    } else {
      heroCampaigns.push({
        ...cfg,
        id: String(cr.id),
      } as HomepageCampaign);
    }
  }

  let parsedSettings: Partial<StoreSettings> | null = row
    ? safeJsonParse<Partial<StoreSettings>>(row.settings_json, {})
    : null;

  if (parsedSettings && ship) {
    parsedSettings = {
      ...parsedSettings,
      insideDhakaDeliveryCharge: roundMoney(ship.inside_dhaka_charge),
      outsideDhakaDeliveryCharge: roundMoney(ship.outside_dhaka_charge),
      expressDhakaDeliveryCharge: roundMoney(ship.express_dhaka_charge),
      freeDeliveryThreshold: roundMoney(ship.free_delivery_threshold),
      codAdvancePaymentRequired: ship.cod_advance_payment_required === 1,
      codAdvanceNumber: ship.cod_advance_number ? String(ship.cod_advance_number) : parsedSettings.codAdvanceNumber,
      codAdvanceInstruction: ship.cod_advance_instruction
        ? String(ship.cod_advance_instruction)
        : parsedSettings.codAdvanceInstruction,
    };
  }

  if (parsedSettings && Object.keys(promoSlots).length > 0) {
    parsedSettings.homepagePromoSlots = promoSlots as Record<HomepagePromoSlotId, HomepagePromoSlotConfig>;
  }

  const advertisingSettings = row?.advertising_settings_json
    ? safeJsonParse<HomepageAdvertisingSettings | null>(row.advertising_settings_json, null)
    : null;

  return {
    storeSettings: parsedSettings,
    advertisingSettings,
    homepagePromoSlots:
      Object.keys(promoSlots).length > 0
        ? (promoSlots as Record<HomepagePromoSlotId, HomepagePromoSlotConfig>)
        : null,
    homepageCampaigns: heroCampaigns,
    aiFeaturesEnabled: row ? row.ai_features_enabled !== 0 : true,
  };
}

export async function saveWebsiteSettingsMysql(params: {
  patch: Partial<StoreSettings>;
  advertisingSettings?: HomepageAdvertisingSettings;
  aiFeaturesEnabled?: boolean;
  updatedBy: string;
}): Promise<{ storeSettings: StoreSettings; aiFeaturesEnabled: boolean }> {
  return withMysqlTransaction(async (conn) => {
    const [existingRows] = await conn.query<RowDataPacket[]>(
      "SELECT * FROM website_settings WHERE settings_key = 'default' LIMIT 1 FOR UPDATE"
    );
    const existingRow = existingRows[0];
    const currentSettings = existingRow
      ? safeJsonParse<Record<string, any>>(existingRow.settings_json, {})
      : {};

    // Never drop saved settings on partial update: deep merge top-level & preserve saved arrays if undefined in patch
    const cleanPatch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(params.patch || {})) {
      if (v !== undefined) {
        cleanPatch[k] = v;
      }
    }

    const nowIso = new Date().toISOString();
    const merged: StoreSettings = {
      ...(currentSettings as StoreSettings),
      ...(cleanPatch as Partial<StoreSettings>),
      id: 'default',
      updatedAt: nowIso,
    };

    const nextAiEnabled =
      typeof params.aiFeaturesEnabled === 'boolean'
        ? params.aiFeaturesEnabled
        : existingRow
          ? existingRow.ai_features_enabled !== 0
          : true;

    const advJson = params.advertisingSettings
      ? JSON.stringify(params.advertisingSettings)
      : existingRow?.advertising_settings_json || null;

    const nowSql = mysqlDateTime(nowIso);
    await conn.execute(
      `INSERT INTO website_settings
        (settings_key, brand_name, hero_title, hero_subtitle, announcement, logo_url, favicon_url, seo_title, seo_description, currency_code, currency_symbol, ai_features_enabled, settings_json, advertising_settings_json, updated_by, updated_at)
       VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        brand_name = VALUES(brand_name),
        hero_title = VALUES(hero_title),
        hero_subtitle = VALUES(hero_subtitle),
        announcement = VALUES(announcement),
        logo_url = VALUES(logo_url),
        favicon_url = VALUES(favicon_url),
        seo_title = VALUES(seo_title),
        seo_description = VALUES(seo_description),
        currency_code = VALUES(currency_code),
        currency_symbol = VALUES(currency_symbol),
        ai_features_enabled = VALUES(ai_features_enabled),
        settings_json = VALUES(settings_json),
        advertising_settings_json = VALUES(advertising_settings_json),
        updated_by = VALUES(updated_by),
        updated_at = VALUES(updated_at)`,
      [
        String(merged.brandName || 'ORLIVA').slice(0, 191),
        merged.heroTitle ? String(merged.heroTitle).slice(0, 255) : null,
        merged.heroSubtitle ? String(merged.heroSubtitle) : null,
        merged.announcement ? String(merged.announcement) : null,
        merged.logoUrl ? String(merged.logoUrl) : null,
        merged.faviconUrl ? String(merged.faviconUrl) : null,
        merged.seoTitle ? String(merged.seoTitle).slice(0, 255) : null,
        merged.seoDescription ? String(merged.seoDescription) : null,
        String(merged.currencyCode || 'BDT').slice(0, 16),
        String(merged.currencySymbol || '৳').slice(0, 16),
        nextAiEnabled ? 1 : 0,
        JSON.stringify(merged),
        advJson,
        params.updatedBy,
        nowSql,
      ]
    );

    // Sync delivery/COD charges into normalized shipping_settings
    await conn.execute(
      `INSERT INTO shipping_settings
        (id, inside_dhaka_charge, outside_dhaka_charge, express_dhaka_charge, free_delivery_threshold, cod_advance_payment_required, cod_advance_number, cod_advance_instruction, updated_at)
       VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        inside_dhaka_charge = VALUES(inside_dhaka_charge),
        outside_dhaka_charge = VALUES(outside_dhaka_charge),
        express_dhaka_charge = VALUES(express_dhaka_charge),
        free_delivery_threshold = VALUES(free_delivery_threshold),
        cod_advance_payment_required = VALUES(cod_advance_payment_required),
        cod_advance_number = VALUES(cod_advance_number),
        cod_advance_instruction = VALUES(cod_advance_instruction),
        updated_at = VALUES(updated_at)`,
      [
        roundMoney(merged.insideDhakaDeliveryCharge ?? 70),
        roundMoney(merged.outsideDhakaDeliveryCharge ?? 130),
        roundMoney(merged.expressDhakaDeliveryCharge ?? 140),
        roundMoney(merged.freeDeliveryThreshold ?? 5000),
        merged.codAdvancePaymentRequired === false ? 0 : 1,
        merged.codAdvanceNumber ? String(merged.codAdvanceNumber) : null,
        merged.codAdvanceInstruction ? String(merged.codAdvanceInstruction) : null,
        nowSql,
      ]
    );

    // If homepagePromoSlots were sent inside website settings patch, sync them into homepage_campaigns too
    if (cleanPatch.homepagePromoSlots && typeof cleanPatch.homepagePromoSlots === 'object') {
      for (const [slotId, slotVal] of Object.entries(
        cleanPatch.homepagePromoSlots as Record<string, HomepagePromoSlotConfig>
      )) {
        if (!slotVal) continue;
        await conn.execute(
          `INSERT INTO homepage_campaigns
            (id, campaign_kind, slot_id, campaign_name, status, active, display_order, config_json, published_snapshot_json, updated_by, published_at, created_at, updated_at)
           VALUES (?, 'promo_slot', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
            campaign_name = VALUES(campaign_name), status = VALUES(status), active = VALUES(active),
            config_json = VALUES(config_json), published_snapshot_json = VALUES(published_snapshot_json),
            updated_by = VALUES(updated_by), published_at = VALUES(published_at), updated_at = VALUES(updated_at)`,
          [
            `slot-${slotId}`,
            slotId,
            String(slotVal.campaignName || slotId),
            String(slotVal.status || 'published'),
            slotVal.active ? 1 : 0,
            slotId === 'campaign_01' ? 1 : slotId === 'campaign_02' ? 2 : 3,
            JSON.stringify(slotVal),
            slotVal.publishedSnapshot ? JSON.stringify(slotVal.publishedSnapshot) : null,
            params.updatedBy,
            slotVal.publishedAt ? mysqlDateTime(slotVal.publishedAt) : null,
            nowSql,
            nowSql,
          ]
        );
      }
    }

    return { storeSettings: merged, aiFeaturesEnabled: nextAiEnabled };
  });
}

export async function saveHomepagePromoSlotMysql(
  slot: HomepagePromoSlotConfig,
  updatedBy: string
): Promise<HomepagePromoSlotConfig> {
  const nowSql = mysqlDateTime();
  const slotId = slot.slotId || slot.id;
  await executeSql(
    `INSERT INTO homepage_campaigns
      (id, campaign_kind, slot_id, campaign_name, status, active, display_order, config_json, published_snapshot_json, updated_by, published_at, created_at, updated_at)
     VALUES (?, 'promo_slot', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
      campaign_name = VALUES(campaign_name), status = VALUES(status), active = VALUES(active),
      config_json = VALUES(config_json), published_snapshot_json = VALUES(published_snapshot_json),
      updated_by = VALUES(updated_by), published_at = VALUES(published_at), updated_at = VALUES(updated_at)`,
    [
      `slot-${slotId}`,
      slotId,
      String(slot.campaignName || slotId),
      String(slot.status || 'published'),
      slot.active ? 1 : 0,
      slotId === 'campaign_01' ? 1 : slotId === 'campaign_02' ? 2 : 3,
      JSON.stringify(slot),
      slot.publishedSnapshot ? JSON.stringify(slot.publishedSnapshot) : null,
      updatedBy,
      slot.publishedAt ? mysqlDateTime(slot.publishedAt) : null,
      nowSql,
      nowSql,
    ]
  );
  return slot;
}

export async function saveProductMysql(
  product: Product,
  options?: { includeCosting?: boolean; updatedBy?: string; stockAdjustmentReason?: string }
): Promise<Product> {
  const nowIso = new Date().toISOString();
  const nowSql = mysqlDateTime(nowIso);
  const localizedPayload = {
    nameI18n: product.nameI18n,
    titleI18n: product.titleI18n,
    tagsI18n: product.tagsI18n,
    shortDescriptionI18n: product.shortDescriptionI18n,
    descriptionI18n: product.descriptionI18n,
    aboutProduct: product.aboutProduct,
    aboutProductBn: product.aboutProductBn,
    aboutProductI18n: product.aboutProductI18n,
    ingredientsI18n: product.ingredientsI18n,
    ingredientBenefits: product.ingredientBenefits,
    ingredientBenefitsBn: product.ingredientBenefitsBn,
    ingredientBenefitsI18n: product.ingredientBenefitsI18n,
    benefitsI18n: product.benefitsI18n,
    benefitsList: product.benefitsList,
    features: product.features,
    featuresBn: product.featuresBn,
    featuresI18n: product.featuresI18n,
    featuresList: product.featuresList,
    importantNotes: product.importantNotes,
    importantNotesBn: product.importantNotesBn,
    importantNotesI18n: product.importantNotesI18n,
    whyChooseThis: product.whyChooseThis,
    whyChooseThisBn: product.whyChooseThisBn,
    whyChooseThisI18n: product.whyChooseThisI18n,
    usageInstructions: product.usageInstructions,
    suitability: product.suitability,
    seoSummary: product.seoSummary,
  };

  await withMysqlTransaction(async (conn) => {
    const [existingRows] = await conn.query<RowDataPacket[]>(
      'SELECT current_stock FROM products WHERE id = ? LIMIT 1 FOR UPDATE',
      [product.id]
    );
    const prevStock = existingRows[0] ? Math.round(Number(existingRows[0].current_stock || 0)) : null;
    const nextStock = Math.max(0, Math.round(Number(product.currentStock || 0)));

    await conn.execute(
      `INSERT INTO products
        (id, sku, barcode, slug, name, name_bn, title, title_bn, brand, category, product_type,
         regular_price, selling_price, discount_price, current_stock, min_stock_alert,
         batch_number, manufacturing_date, expiry_date, size, country_of_origin, image_url,
         gallery_json, short_description, short_description_bn, description, description_bn,
         ingredients, ingredients_bn, benefits, benefits_bn, how_to_use, how_to_use_bn,
         tags_json, localized_payload_json, research_meta_json, rating, review_count,
         featured, best_seller, new_arrival, trending, seo_title, seo_description, translation_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         sku = VALUES(sku), barcode = VALUES(barcode), slug = VALUES(slug),
         name = VALUES(name), name_bn = VALUES(name_bn), title = VALUES(title), title_bn = VALUES(title_bn),
         brand = VALUES(brand), category = VALUES(category), product_type = VALUES(product_type),
         regular_price = VALUES(regular_price), selling_price = VALUES(selling_price), discount_price = VALUES(discount_price),
         current_stock = VALUES(current_stock), min_stock_alert = VALUES(min_stock_alert),
         batch_number = VALUES(batch_number), manufacturing_date = VALUES(manufacturing_date), expiry_date = VALUES(expiry_date),
         size = VALUES(size), country_of_origin = VALUES(country_of_origin), image_url = VALUES(image_url),
         gallery_json = VALUES(gallery_json), short_description = VALUES(short_description), short_description_bn = VALUES(short_description_bn),
         description = VALUES(description), description_bn = VALUES(description_bn),
         ingredients = VALUES(ingredients), ingredients_bn = VALUES(ingredients_bn),
         benefits = VALUES(benefits), benefits_bn = VALUES(benefits_bn),
         how_to_use = VALUES(how_to_use), how_to_use_bn = VALUES(how_to_use_bn),
         tags_json = VALUES(tags_json), localized_payload_json = VALUES(localized_payload_json),
         research_meta_json = VALUES(research_meta_json), rating = VALUES(rating), review_count = VALUES(review_count),
         featured = VALUES(featured), best_seller = VALUES(best_seller), new_arrival = VALUES(new_arrival), trending = VALUES(trending),
         seo_title = VALUES(seo_title), seo_description = VALUES(seo_description), translation_status = VALUES(translation_status),
         updated_at = VALUES(updated_at)`,
      [
        product.id,
        product.sku,
        product.barcode || '',
        product.slug || null,
        product.name,
        product.nameBn || product.name,
        product.title || null,
        product.titleBn || null,
        product.brand || 'ORLIVA',
        product.category || 'Skincare',
        product.productType || null,
        roundMoney(product.regularPrice),
        roundMoney(product.sellingPrice),
        product.discountPrice != null ? roundMoney(product.discountPrice) : null,
        nextStock,
        Math.max(0, Math.round(Number(product.minStockAlert ?? 5))),
        product.batchNumber || '',
        product.manufacturingDate || '',
        product.expiryDate || '',
        product.size || '',
        product.countryOfOrigin || '',
        product.imageUrl || '',
        JSON.stringify(product.gallery || product.galleryImageUrls || []),
        product.shortDescription || null,
        product.shortDescriptionBn || null,
        product.description || '',
        product.descriptionBn || '',
        product.ingredients || '',
        product.ingredientsBn || null,
        product.benefits || '',
        product.benefitsBn || null,
        product.howToUse || '',
        product.howToUseBn || null,
        JSON.stringify({ en: product.tags || [], bn: product.tagsBn || [] }),
        JSON.stringify(localizedPayload),
        product.researchMeta ? JSON.stringify(product.researchMeta) : null,
        Number(product.rating ?? 5),
        Math.round(Number(product.reviewCount ?? 0)),
        product.featured ? 1 : 0,
        product.bestSeller ? 1 : 0,
        product.newArrival ? 1 : 0,
        product.trending ? 1 : 0,
        product.seoTitle || null,
        product.seoDescription || null,
        product.translationStatus || 'not_translated',
        product.createdAt ? mysqlDateTime(product.createdAt) : nowSql,
        nowSql,
      ]
    );

    await conn.execute(
      `INSERT INTO inventory (product_id, sku, physical_stock, reserved_stock, min_stock_alert, last_movement_at, updated_at)
       VALUES (?, ?, ?, 0, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         sku = VALUES(sku), physical_stock = VALUES(physical_stock), min_stock_alert = VALUES(min_stock_alert), updated_at = VALUES(updated_at)`,
      [product.id, product.sku, nextStock, Math.max(0, Math.round(Number(product.minStockAlert ?? 5))), nowSql, nowSql]
    );

    if (options?.includeCosting) {
      await conn.execute(
        `INSERT INTO product_costing (product_id, purchase_price, supplier_name, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           purchase_price = VALUES(purchase_price), supplier_name = VALUES(supplier_name), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
        [
          product.id,
          roundMoney(product.purchasePrice),
          product.supplierName || '',
          options.updatedBy || 'admin',
          nowSql,
        ]
      );
    }

    if (prevStock !== null && prevStock !== nextStock) {
      await conn.execute(
        `INSERT INTO stock_movements
          (id, product_id, product_name, sku, movement_type, quantity_delta, previous_stock, new_stock, unit_purchase_price, batch_number, reason, performed_by, created_at)
         VALUES (?, ?, ?, ?, 'adjustment', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `sm-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
          product.id,
          product.name,
          product.sku,
          nextStock - prevStock,
          prevStock,
          nextStock,
          roundMoney(product.purchasePrice),
          product.batchNumber || '',
          options?.stockAdjustmentReason || 'Admin product stock update',
          options?.updatedBy || 'admin',
          nowSql,
        ]
      );
    }
  });

  return { ...product, updatedAt: nowIso };
}

export async function createAuthoritativeOrderMysql(params: {
  items: Array<{ productId: string; quantity: number }>;
  customerName: string;
  phone: string;
  altPhone?: string;
  district: string;
  upazila: string;
  address: string;
  deliveryMethod: DeliveryMethod;
  paymentMethod: PaymentMethod;
  couponCode?: string;
  userId?: string;
  orderNumber?: string;
  orderNotes?: string;
  source?: string;
  isSimulated?: boolean;
  validateOnly?: boolean;
  cancelTokenSecret: string;
}): Promise<
  | {
      ok: true;
      order: Order;
      checkoutSessionToken: string;
      guestCancelToken: string;
      committedStocks: Record<string, number>;
    }
  | { ok: false; status: number; code: string; error: string }
> {
  if (!Array.isArray(params.items) || params.items.length === 0) {
    return { ok: false, status: 400, code: 'EMPTY_ITEMS', error: 'At least one product item is required.' };
  }

  // Aggregate duplicate productId entries safely
  const qtyByProduct = new Map<string, number>();
  for (const raw of params.items) {
    const pid = String(raw.productId || '').trim();
    const qty = Math.floor(Number(raw.quantity || 0));
    if (!pid || qty <= 0) {
      return { ok: false, status: 400, code: 'INVALID_ITEM', error: 'Invalid product quantity in order.' };
    }
    qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + qty);
  }

  const orderedProductIds = Array.from(qtyByProduct.keys()).sort();

  return withMysqlTransaction(async (conn) => {
    const placeholders = orderedProductIds.map(() => '?').join(',');
    // Lock product & costing rows in deterministic order to avoid deadlocks under concurrent checkouts
    const [prodRows] = await conn.query<RowDataPacket[]>(
      `SELECT p.id, p.sku, p.name, p.name_bn, p.title, p.title_bn, p.brand, p.image_url,
              p.selling_price, p.discount_price, p.current_stock, p.batch_number,
              COALESCE(pc.purchase_price, 0) AS purchase_price
         FROM products p
         LEFT JOIN product_costing pc ON pc.product_id = p.id
        WHERE p.id IN (${placeholders})
        ORDER BY p.id ASC
        FOR UPDATE`,
      orderedProductIds
    );

    const productMap = new Map<string, RowDataPacket>();
    for (const r of prodRows) {
      productMap.set(String(r.id), r);
    }

    let subtotal = 0;
    let cogsTotal = 0;
    const verifiedItems: OrderItem[] = [];
    const committedStocks: Record<string, number> = {};

    for (const pid of orderedProductIds) {
      const row = productMap.get(pid);
      const requestedQty = qtyByProduct.get(pid)!;
      if (!row) {
        return {
          ok: false,
          status: 404,
          code: 'PRODUCT_NOT_FOUND',
          error: `Product "${pid}" is no longer available.`,
        };
      }
      const currentStock = Math.round(Number(row.current_stock || 0));
      if (currentStock < requestedQty) {
        return {
          ok: false,
          status: 409,
          code: 'OUT_OF_STOCK',
          error: `Insufficient stock for "${String(row.name)}". Available: ${currentStock}, requested: ${requestedQty}.`,
        };
      }
      const unitPrice = roundMoney(row.discount_price ?? row.selling_price);
      const unitPurchasePrice = roundMoney(row.purchase_price);
      const lineTotal = roundMoney(unitPrice * requestedQty);
      subtotal = roundMoney(subtotal + lineTotal);
      cogsTotal = roundMoney(cogsTotal + unitPurchasePrice * requestedQty);

      verifiedItems.push({
        productId: pid,
        sku: String(row.sku),
        name: String(row.name),
        nameBn: row.name_bn ? String(row.name_bn) : undefined,
        title: row.title ? String(row.title) : undefined,
        titleBn: row.title_bn ? String(row.title_bn) : undefined,
        brand: String(row.brand || 'ORLIVA'),
        imageUrl: String(row.image_url || ''),
        quantity: requestedQty,
        unitPrice,
        unitPurchasePrice,
        lineTotal,
      });

      committedStocks[pid] = currentStock - requestedQty;
    }

    // Authoritative shipping settings
    const [shipRows] = await conn.query<RowDataPacket[]>(
      "SELECT * FROM shipping_settings WHERE id = 'default' LIMIT 1"
    );
    const ship = shipRows[0];
    const baseDelivery =
      params.deliveryMethod === 'express_dhaka'
        ? roundMoney(ship?.express_dhaka_charge ?? 140)
        : params.deliveryMethod === 'inside_dhaka'
          ? roundMoney(ship?.inside_dhaka_charge ?? 70)
          : roundMoney(ship?.outside_dhaka_charge ?? 130);
    const freeThreshold = roundMoney(ship?.free_delivery_threshold ?? 5000);
    let deliveryCharge = freeThreshold > 0 && subtotal >= freeThreshold ? 0 : baseDelivery;

    // Authoritative coupon validation & atomic increment
    let discount = 0;
    let appliedCoupon: string | undefined;
    const rawCoupon = (params.couponCode || '').trim().toUpperCase();
    if (rawCoupon) {
      const [couponRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM coupons WHERE code = ? LIMIT 1 FOR UPDATE',
        [rawCoupon]
      );
      const coupon = couponRows[0];
      if (!coupon || coupon.active !== 1) {
        return { ok: false, status: 400, code: 'INVALID_COUPON', error: `Coupon "${rawCoupon}" is inactive or invalid.` };
      }
      if (coupon.expires_at) {
        const expMs = new Date(fromMysqlDateTime(coupon.expires_at)).getTime();
        if (Number.isFinite(expMs) && Date.now() > expMs) {
          return { ok: false, status: 400, code: 'COUPON_EXPIRED', error: `Coupon "${rawCoupon}" has expired.` };
        }
      }
      if (subtotal < roundMoney(coupon.min_order_amount)) {
        return {
          ok: false,
          status: 400,
          code: 'COUPON_MIN_NOT_MET',
          error: `Coupon "${rawCoupon}" requires minimum order ৳${roundMoney(coupon.min_order_amount)}.`,
        };
      }
      if (coupon.type === 'percentage') {
        discount = Math.min(subtotal, Math.round((subtotal * Number(coupon.value || 0)) / 100));
      } else if (coupon.type === 'fixed') {
        discount = Math.min(subtotal, roundMoney(coupon.value));
      } else if (coupon.type === 'free_delivery') {
        deliveryCharge = 0;
      }
      appliedCoupon = rawCoupon;
      if (!params.validateOnly) {
        await conn.execute('UPDATE coupons SET usage_count = usage_count + 1, updated_at = ? WHERE id = ?', [
          mysqlDateTime(),
          coupon.id,
        ]);
      }
    }

    const totalAmount = roundMoney(Math.max(0, subtotal - discount + deliveryCharge));
    const orderId = `ord-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const orderNumber =
      (params.orderNumber || '').trim() ||
      `ORL-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;

    const guestCancelToken = issueGuestCancelToken({
      paymentId: orderNumber,
      orderId,
      secret: params.cancelTokenSecret,
    });
    const guestCancelTokenHash = crypto.createHash('sha256').update(guestCancelToken).digest('hex');

    const nowIso = new Date().toISOString();

    if (params.validateOnly) {
      const checkoutSessionToken = issueCheckoutSessionToken({
        orderId,
        orderNumber,
        totalAmount,
        userId: params.userId,
        secret: params.cancelTokenSecret,
      });
      const previewOrder: Order = {
        id: orderId,
        orderNumber,
        userId: params.userId || '',
        customerId: params.userId || `cust-${params.phone.replace(/\D/g, '')}`,
        customerName: params.customerName,
        phone: params.phone,
        altPhone: params.altPhone,
        district: params.district,
        upazila: params.upazila,
        address: params.address,
        deliveryMethod: params.deliveryMethod,
        paymentMethod: params.paymentMethod,
        paymentStatus: 'pending',
        status: 'awaiting_payment',
        subtotal,
        discount,
        deliveryCharge,
        totalAmount,
        cogsTotal,
        couponCode: appliedCoupon,
        stockDeducted: false,
        stockReserved: false,
        stockFinalized: false,
        orderNotes: params.orderNotes,
        items: verifiedItems,
        activityLog: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      return { ok: true, order: previewOrder, checkoutSessionToken, guestCancelToken, committedStocks };
    }

    const nowSql = mysqlDateTime(nowIso);
    const isCod = params.paymentMethod === 'cod';
    const isManualMobile = params.paymentMethod === 'bkash' || params.paymentMethod === 'nagad';
    const initialStatus: OrderStatus = isCod
      ? ship?.cod_advance_payment_required === 1 && deliveryCharge > 0
        ? 'awaiting_payment_verification'
        : 'new'
      : isManualMobile
        ? 'awaiting_payment_verification'
        : 'awaiting_payment';
    const initialPaymentStatus = isCod
      ? ship?.cod_advance_payment_required === 1 && deliveryCharge > 0
        ? 'pending_verification'
        : 'unpaid'
      : isManualMobile
        ? 'pending_verification'
        : 'pending';

    const customerId = params.userId || `cust-${params.phone.replace(/\D/g, '')}`;

    // Upsert customer summary row
    const [custRows] = await conn.query<RowDataPacket[]>('SELECT id FROM users WHERE id = ? LIMIT 1', [
      customerId,
    ]);
    if (custRows.length === 0 && !params.isSimulated) {
      const placeholderEmail = `guest-${customerId}@guest.orliva.local`;
      await conn.execute(
        `INSERT IGNORE INTO users
          (id, email, phone, full_name, user_type, customer_type, district, address, total_orders, first_purchase_at, last_purchase_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'customer', 'new', ?, ?, 1, ?, ?, ?, ?)`,
        [
          customerId,
          placeholderEmail,
          params.phone,
          params.customerName,
          params.district,
          params.address,
          nowSql,
          nowSql,
          nowSql,
          nowSql,
        ]
      );
    } else if (custRows.length > 0 && !params.isSimulated) {
      await conn.execute(
        `UPDATE users SET total_orders = total_orders + 1, last_purchase_at = ?, updated_at = ? WHERE id = ?`,
        [nowSql, nowSql, customerId]
      );
    }

    const activityLog = [
      {
        timestamp: nowIso,
        actor: params.customerName,
        action: `Order ${orderNumber} placed via ${params.paymentMethod.toUpperCase()}`,
      },
    ];

    await conn.execute(
      `INSERT INTO orders
        (id, order_number, user_id, customer_id, customer_name, phone, alt_phone, district, upazila, address,
         delivery_method, payment_method, payment_status, status, subtotal, discount, delivery_charge, total_amount,
         cogs_total, coupon_code, stock_deducted, stock_reserved, stock_finalized, order_notes, source, is_simulated,
         guest_cancel_token_hash, activity_log_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        orderNumber,
        params.userId || null,
        customerId,
        params.customerName,
        params.phone,
        params.altPhone || null,
        params.district,
        params.upazila,
        params.address,
        params.deliveryMethod,
        params.paymentMethod,
        initialPaymentStatus,
        initialStatus,
        subtotal,
        discount,
        deliveryCharge,
        totalAmount,
        cogsTotal,
        appliedCoupon || null,
        isCod && initialStatus === 'new' ? 1 : 0,
        params.orderNotes || null,
        params.source || 'storefront_checkout',
        params.isSimulated ? 1 : 0,
        guestCancelTokenHash,
        JSON.stringify(activityLog),
        nowSql,
        nowSql,
      ]
    );

    // Insert itemized lines, deduct physical stock, log immutable stock movements
    for (const item of verifiedItems) {
      const prodRow = productMap.get(item.productId)!;
      const prevStock = Math.round(Number(prodRow.current_stock || 0));
      const newStock = committedStocks[item.productId];

      await conn.execute(
        `INSERT INTO order_items
          (id, order_id, product_id, sku, name, name_bn, title, title_bn, brand, image_url, quantity, unit_price, unit_purchase_price, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `oi-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
          orderId,
          item.productId,
          item.sku,
          item.name,
          item.nameBn || null,
          item.title || null,
          item.titleBn || null,
          item.brand,
          item.imageUrl,
          item.quantity,
          item.unitPrice,
          item.unitPurchasePrice,
          item.lineTotal,
        ]
      );

      await conn.execute('UPDATE products SET current_stock = ?, updated_at = ? WHERE id = ?', [
        newStock,
        nowSql,
        item.productId,
      ]);
      await conn.execute(
        `INSERT INTO inventory (product_id, sku, physical_stock, last_movement_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE physical_stock = VALUES(physical_stock), last_movement_at = VALUES(last_movement_at), updated_at = VALUES(updated_at)`,
        [item.productId, item.sku, newStock, nowSql, nowSql]
      );
      await conn.execute(
        `INSERT INTO stock_movements
          (id, product_id, product_name, sku, movement_type, quantity_delta, previous_stock, new_stock, unit_purchase_price, batch_number, order_id, reason, performed_by, created_at)
         VALUES (?, ?, ?, ?, 'order_deduction', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `sm-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
          item.productId,
          item.name,
          item.sku,
          -item.quantity,
          prevStock,
          newStock,
          item.unitPurchasePrice,
          String(prodRow.batch_number || ''),
          orderId,
          `Order ${orderNumber} placement`,
          params.customerName,
          nowSql,
        ]
      );
    }

    // Sales financial ledger entry
    const countable = initialStatus !== 'awaiting_payment' && initialStatus !== 'awaiting_payment_verification' ? 1 : 0;
    await conn.execute(
      `INSERT INTO sales_financial_records
        (id, order_id, order_number, order_date, gross_subtotal, discount_amount, delivery_charge, total_revenue, cogs_total, gross_profit, payment_method, payment_status, order_status, countable_sale, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `sfr-${orderId}`,
        orderId,
        orderNumber,
        nowSql,
        subtotal,
        discount,
        deliveryCharge,
        totalAmount,
        cogsTotal,
        roundMoney(totalAmount - deliveryCharge - cogsTotal),
        params.paymentMethod,
        initialPaymentStatus,
        initialStatus,
        countable,
        nowSql,
      ]
    );

    const checkoutSessionToken = issueCheckoutSessionToken({
      orderId,
      orderNumber,
      totalAmount,
      userId: params.userId,
      secret: params.cancelTokenSecret,
    });

    const order: Order = {
      id: orderId,
      orderNumber,
      userId: params.userId || '',
      customerId,
      customerName: params.customerName,
      phone: params.phone,
      altPhone: params.altPhone,
      district: params.district,
      upazila: params.upazila,
      address: params.address,
      deliveryMethod: params.deliveryMethod,
      paymentMethod: params.paymentMethod,
      paymentStatus: initialPaymentStatus,
      status: initialStatus,
      subtotal,
      discount,
      deliveryCharge,
      totalAmount,
      cogsTotal,
      couponCode: appliedCoupon,
      stockDeducted: true,
      stockReserved: false,
      stockFinalized: isCod && initialStatus === 'new',
      orderNotes: params.orderNotes,
      items: verifiedItems,
      activityLog,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    return { ok: true, order, checkoutSessionToken, guestCancelToken, committedStocks };
  });
}

export async function cancelOrReturnOrderAndRestoreStockMysql(params: {
  orderId: string;
  nextStatus: 'cancelled' | 'returned';
  actorName: string;
  note?: string;
}): Promise<{ ok: true; stockRestored: boolean } | { ok: false; status: number; error: string }> {
  return withMysqlTransaction(async (conn) => {
    const [orderRows] = await conn.query<RowDataPacket[]>(
      'SELECT * FROM orders WHERE id = ? LIMIT 1 FOR UPDATE',
      [params.orderId]
    );
    const ord = orderRows[0];
    if (!ord) return { ok: false, status: 404, error: 'Order not found.' };

    const nowSql = mysqlDateTime();
    let stockRestored = false;

    if (ord.stock_deducted === 1) {
      const [itemRows] = await conn.query<RowDataPacket[]>(
        'SELECT * FROM order_items WHERE order_id = ? ORDER BY product_id ASC',
        [params.orderId]
      );
      for (const item of itemRows) {
        const pid = String(item.product_id);
        const qty = Math.round(Number(item.quantity || 0));
        if (qty <= 0) continue;
        const [pRows] = await conn.query<RowDataPacket[]>(
          'SELECT id, sku, name, current_stock FROM products WHERE id = ? LIMIT 1 FOR UPDATE',
          [pid]
        );
        const p = pRows[0];
        if (!p) continue;
        const prevStock = Math.round(Number(p.current_stock || 0));
        const newStock = prevStock + qty;

        await conn.execute('UPDATE products SET current_stock = ?, updated_at = ? WHERE id = ?', [
          newStock,
          nowSql,
          pid,
        ]);
        await conn.execute(
          'UPDATE inventory SET physical_stock = ?, last_movement_at = ?, updated_at = ? WHERE product_id = ?',
          [newStock, nowSql, nowSql, pid]
        );
        await conn.execute(
          `INSERT INTO stock_movements
            (id, product_id, product_name, sku, movement_type, quantity_delta, previous_stock, new_stock, order_id, reason, performed_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `sm-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
            pid,
            String(p.name),
            String(p.sku),
            params.nextStatus === 'returned' ? 'return_restore' : 'cancel_restore',
            qty,
            prevStock,
            newStock,
            params.orderId,
            params.note || `Stock restored on order ${params.nextStatus}`,
            params.actorName,
            nowSql,
          ]
        );
      }
      stockRestored = true;
    }

    const log = safeJsonParse<Order['activityLog']>(ord.activity_log_json, []);
    log.push({
      timestamp: new Date().toISOString(),
      actor: params.actorName,
      action: `Status updated to ${params.nextStatus}`,
      note: params.note,
    });

    await conn.execute(
      `UPDATE orders SET status = ?, stock_deducted = 0, activity_log_json = ?, updated_at = ? WHERE id = ?`,
      [params.nextStatus, JSON.stringify(log), nowSql, params.orderId]
    );
    await conn.execute(
      `UPDATE sales_financial_records SET order_status = ?, countable_sale = 0, updated_at = ? WHERE order_id = ?`,
      [params.nextStatus, nowSql, params.orderId]
    );

    return { ok: true, stockRestored };
  });
}

export async function verifySerialCodeMysql(code: string) {
  const clean = code.trim().toUpperCase();
  if (!clean) {
    return { valid: false, status: 'invalid' as const, message: 'Please enter a valid ORLIVA serial code.' };
  }

  return withMysqlTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>(
      'SELECT * FROM authenticity_serials WHERE code = ? LIMIT 1 FOR UPDATE',
      [clean]
    );
    const rec = rows[0];
    if (!rec) {
      return {
        valid: false,
        status: 'not_found' as const,
        message: 'No authentic ORLIVA product matched this serial code.',
      };
    }
    const nextCount = Number(rec.scan_count || 0) + 1;
    const suspicious = rec.flagged_suspicious === 1 || nextCount > 3;
    const nowSql = mysqlDateTime();

    await conn.execute(
      `UPDATE authenticity_serials
          SET scan_count = ?, flagged_suspicious = ?, first_scanned_at = COALESCE(first_scanned_at, ?), last_scanned_at = ?
        WHERE id = ?`,
      [nextCount, suspicious ? 1 : 0, nowSql, nowSql, rec.id]
    );

    return {
      valid: true,
      status: suspicious ? ('suspicious' as const) : nextCount === 1 ? ('authentic_first' as const) : ('authentic_repeat' as const),
      code: {
        id: String(rec.id),
        code: String(rec.code),
        productId: String(rec.product_id),
        productName: String(rec.product_name),
        productImage: String(rec.product_image || ''),
        sku: String(rec.sku),
        batchNumber: String(rec.batch_number),
        scanCount: nextCount,
        flaggedSuspicious: suspicious,
        firstScannedAt: rec.first_scanned_at ? fromMysqlDateTime(rec.first_scanned_at) : new Date().toISOString(),
        lastScannedAt: new Date().toISOString(),
        createdAt: fromMysqlDateTime(rec.created_at),
      } satisfies VerificationCode,
      message: suspicious
        ? `Warning: Serial code scanned ${nextCount} times.`
        : nextCount === 1
          ? '100% Authentic ORLIVA Product (First-time verification).'
          : `Authentic ORLIVA Product (Verified ${nextCount} times).`,
    };
  });
}

export async function recordMediaAssetMysql(asset: {
  scope: 'public' | 'private';
  folder: string;
  filename: string;
  publicUrl?: string;
  relativePath: string;
  mimeType: string;
  byteSize: number;
  sha256Hash?: string;
  entityType?: string;
  entityId?: string;
  uploadedBy?: string;
}): Promise<void> {
  try {
    await executeSql(
      `INSERT INTO media_assets
        (id, scope, folder, filename, public_url, relative_path, mime_type, byte_size, sha256_hash, entity_type, entity_id, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
        byte_size = VALUES(byte_size), mime_type = VALUES(mime_type), sha256_hash = VALUES(sha256_hash), uploaded_by = VALUES(uploaded_by)`,
      [
        `med-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        asset.scope,
        asset.folder,
        asset.filename,
        asset.publicUrl || null,
        asset.relativePath,
        asset.mimeType,
        asset.byteSize,
        asset.sha256Hash || null,
        asset.entityType || null,
        asset.entityId || null,
        asset.uploadedBy || null,
        mysqlDateTime(),
      ]
    );
  } catch (err) {
    console.warn('Non-blocking media_assets index warning:', err);
  }
}

export async function loadAdminWorkspaceMysql(role: AdminRole) {
  const includeCosting = role === 'super_admin' || role === 'inventory_manager' || role === 'accountant';
  const [
    products,
    categories,
    orderRows,
    orderItemRows,
    customerRows,
    stockRows,
    serialRows,
    supplierRows,
    poRows,
    paymentRows,
    subRows,
    pvRows,
    expenseRows,
    couponRows,
    reviewRows,
    returnRows,
    adminRows,
    auditRows,
    loginRows,
    nlRows,
    lpRow,
    settingsData,
  ] = await Promise.all([
    listProductsMysql({ includeCosting }),
    listCategoriesMysql(),
    queryRows<RowDataPacket>('SELECT * FROM orders ORDER BY created_at DESC LIMIT 500'),
    queryRows<RowDataPacket>('SELECT * FROM order_items'),
    queryRows<RowDataPacket>("SELECT * FROM users WHERE user_type = 'customer' ORDER BY created_at DESC LIMIT 500"),
    queryRows<RowDataPacket>('SELECT * FROM stock_movements ORDER BY created_at DESC LIMIT 500'),
    queryRows<RowDataPacket>('SELECT * FROM authenticity_serials ORDER BY created_at DESC LIMIT 500'),
    queryRows<RowDataPacket>('SELECT * FROM suppliers ORDER BY name ASC'),
    queryRows<RowDataPacket>('SELECT * FROM purchase_orders ORDER BY created_at DESC LIMIT 300'),
    queryRows<RowDataPacket>('SELECT * FROM payments ORDER BY initiated_at DESC LIMIT 500'),
    queryRows<RowDataPacket>('SELECT * FROM manual_payment_submissions ORDER BY submitted_at DESC LIMIT 300'),
    queryRows<RowDataPacket>('SELECT * FROM payment_verifications ORDER BY created_at DESC LIMIT 300'),
    queryRows<RowDataPacket>('SELECT * FROM expenses ORDER BY expense_date DESC LIMIT 500'),
    queryRows<RowDataPacket>('SELECT * FROM coupons ORDER BY created_at DESC'),
    queryRows<RowDataPacket>('SELECT * FROM reviews ORDER BY created_at DESC LIMIT 300'),
    queryRows<RowDataPacket>('SELECT * FROM return_requests ORDER BY created_at DESC LIMIT 200'),
    queryRows<RowDataPacket>('SELECT * FROM admins ORDER BY created_at ASC'),
    queryRows<RowDataPacket>('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 300'),
    queryRows<RowDataPacket>('SELECT * FROM login_history ORDER BY created_at DESC LIMIT 300'),
    queryRows<RowDataPacket>('SELECT * FROM newsletter_subscribers ORDER BY subscribed_at DESC LIMIT 500'),
    queryOne<RowDataPacket>('SELECT * FROM landing_pages ORDER BY updated_at DESC LIMIT 1'),
    getPublicWebsiteSettingsMysql(),
  ]);

  const itemsByOrder = new Map<string, OrderItem[]>();
  for (const ir of orderItemRows) {
    const oid = String(ir.order_id);
    const arr = itemsByOrder.get(oid) || [];
    arr.push({
      productId: String(ir.product_id),
      sku: String(ir.sku),
      name: String(ir.name),
      nameBn: ir.name_bn ? String(ir.name_bn) : undefined,
      title: ir.title ? String(ir.title) : undefined,
      titleBn: ir.title_bn ? String(ir.title_bn) : undefined,
      brand: String(ir.brand),
      imageUrl: String(ir.image_url),
      quantity: Number(ir.quantity),
      unitPrice: roundMoney(ir.unit_price),
      unitPurchasePrice: includeCosting ? roundMoney(ir.unit_purchase_price) : 0,
      lineTotal: roundMoney(ir.line_total),
    });
    itemsByOrder.set(oid, arr);
  }

  const orders: Order[] = orderRows.map((o) => ({
    id: String(o.id),
    orderNumber: String(o.order_number),
    userId: String(o.user_id || ''),
    customerId: String(o.customer_id || ''),
    customerName: String(o.customer_name),
    phone: String(o.phone),
    altPhone: o.alt_phone ? String(o.alt_phone) : undefined,
    district: String(o.district),
    upazila: String(o.upazila),
    address: String(o.address),
    deliveryMethod: o.delivery_method as DeliveryMethod,
    paymentMethod: o.payment_method as PaymentMethod,
    paymentStatus: o.payment_status as Order['paymentStatus'],
    paymentPurpose: o.payment_purpose as Order['paymentPurpose'],
    advancePaymentRequired: o.advance_payment_required === 1,
    requiredAdvanceAmount: o.required_advance_amount != null ? roundMoney(o.required_advance_amount) : undefined,
    advancePaymentStatus: o.advance_payment_status as Order['advancePaymentStatus'],
    advancePaidAmount: o.advance_paid_amount != null ? roundMoney(o.advance_paid_amount) : undefined,
    remainingCODAmount: o.remaining_cod_amount != null ? roundMoney(o.remaining_cod_amount) : undefined,
    paymentId: o.payment_id ? String(o.payment_id) : undefined,
    paymentSubmissionId: o.payment_submission_id ? String(o.payment_submission_id) : undefined,
    merchantInvoice: o.merchant_invoice ? String(o.merchant_invoice) : undefined,
    gatewayName: o.gateway_name as Order['gatewayName'],
    verifiedTransactionId: o.verified_transaction_id ? String(o.verified_transaction_id) : undefined,
    paidAt: o.paid_at ? fromMysqlDateTime(o.paid_at) : undefined,
    status: o.status as OrderStatus,
    subtotal: roundMoney(o.subtotal),
    discount: roundMoney(o.discount),
    deliveryCharge: roundMoney(o.delivery_charge),
    totalAmount: roundMoney(o.total_amount),
    cogsTotal: includeCosting ? roundMoney(o.cogs_total) : 0,
    couponCode: o.coupon_code ? String(o.coupon_code) : undefined,
    courierName: o.courier_name as Order['courierName'],
    courierTrackingId: o.courier_tracking_id ? String(o.courier_tracking_id) : undefined,
    courierStatus: o.courier_status ? String(o.courier_status) : undefined,
    courierMode: o.courier_mode as Order['courierMode'],
    stockDeducted: o.stock_deducted === 1,
    stockReserved: o.stock_reserved === 1,
    stockFinalized: o.stock_finalized === 1,
    orderNotes: o.order_notes ? String(o.order_notes) : undefined,
    items: itemsByOrder.get(String(o.id)) || [],
    activityLog: safeJsonParse<Order['activityLog']>(o.activity_log_json, []),
    createdAt: fromMysqlDateTime(o.created_at),
    updatedAt: fromMysqlDateTime(o.updated_at),
  }));

  const customers: Customer[] = customerRows.map((c) => ({
    id: String(c.id),
    userId: String(c.id),
    fullName: String(c.full_name),
    phone: String(c.phone || ''),
    altPhone: c.alt_phone ? String(c.alt_phone) : undefined,
    email: String(c.email),
    address: String(c.address || ''),
    district: String(c.district || ''),
    totalOrders: Number(c.total_orders || 0),
    deliveredOrders: Number(c.delivered_orders || 0),
    cancelledOrders: Number(c.cancelled_orders || 0),
    returnedOrders: Number(c.returned_orders || 0),
    totalSpending: roundMoney(c.total_spending),
    customerType: (c.customer_type || 'new') as Customer['customerType'],
    manualRiskNote: c.manual_risk_note ? String(c.manual_risk_note) : undefined,
    blocked: c.blocked === 1,
    blockedReason: c.blocked_reason ? String(c.blocked_reason) : undefined,
    blockedAt: c.blocked_at ? fromMysqlDateTime(c.blocked_at) : undefined,
    firstPurchaseDate: fromMysqlDateTime(c.first_purchase_at || c.created_at),
    lastPurchaseDate: fromMysqlDateTime(c.last_purchase_at || c.updated_at),
    createdAt: fromMysqlDateTime(c.created_at),
    updatedAt: fromMysqlDateTime(c.updated_at),
  }));

  return {
    products,
    categories,
    orders,
    customers,
    stockMovements: stockRows.map((s) => ({
      id: String(s.id),
      productId: String(s.product_id),
      productName: String(s.product_name),
      sku: String(s.sku),
      type: s.movement_type as StockMovement['type'],
      quantityDelta: Number(s.quantity_delta),
      previousStock: Number(s.previous_stock),
      newStock: Number(s.new_stock),
      unitPurchasePrice: includeCosting && s.unit_purchase_price != null ? roundMoney(s.unit_purchase_price) : undefined,
      batchNumber: s.batch_number ? String(s.batch_number) : undefined,
      supplierName: s.supplier_name ? String(s.supplier_name) : undefined,
      orderId: s.order_id ? String(s.order_id) : undefined,
      reason: String(s.reason),
      performedBy: String(s.performed_by),
      createdAt: fromMysqlDateTime(s.created_at),
    })) satisfies StockMovement[],
    verificationCodes: serialRows.map((v) => ({
      id: String(v.id),
      code: String(v.code),
      productId: String(v.product_id),
      productName: String(v.product_name),
      productImage: String(v.product_image || ''),
      sku: String(v.sku),
      batchNumber: String(v.batch_number),
      scanCount: Number(v.scan_count || 0),
      flaggedSuspicious: v.flagged_suspicious === 1,
      firstScannedAt: v.first_scanned_at ? fromMysqlDateTime(v.first_scanned_at) : undefined,
      lastScannedAt: v.last_scanned_at ? fromMysqlDateTime(v.last_scanned_at) : undefined,
      createdAt: fromMysqlDateTime(v.created_at),
    })) satisfies VerificationCode[],
    suppliers: supplierRows.map((s) => ({
      id: String(s.id),
      name: String(s.name),
      companyName: String(s.company_name),
      phone: String(s.phone),
      address: String(s.address || ''),
      productsSupplied: String(s.products_supplied || ''),
      totalPurchaseAmount: roundMoney(s.total_purchase_amount),
      outstandingPayment: roundMoney(s.outstanding_payment),
      createdAt: fromMysqlDateTime(s.created_at),
      updatedAt: fromMysqlDateTime(s.updated_at),
    })) satisfies Supplier[],
    purchases: poRows.map((p) => ({
      id: String(p.id),
      poNumber: p.po_number ? String(p.po_number) : undefined,
      supplierId: String(p.supplier_id),
      supplierName: String(p.supplier_name),
      productId: String(p.product_id),
      productName: String(p.product_name),
      quantity: Number(p.quantity),
      unitCost: roundMoney(p.unit_cost),
      totalCost: roundMoney(p.total_cost),
      paidAmount: roundMoney(p.paid_amount),
      dueAmount: roundMoney(p.due_amount),
      batchNumber: String(p.batch_number),
      status: p.status as PurchaseOrder['status'],
      createdAt: fromMysqlDateTime(p.created_at),
    })) satisfies PurchaseOrder[],
    payments: paymentRows.map((p) => ({
      id: String(p.id),
      orderId: String(p.order_id),
      orderNumber: String(p.order_number),
      customerName: String(p.customer_name),
      method: p.method as PaymentMethod,
      amount: roundMoney(p.verified_amount ?? p.requested_amount),
      status: p.payment_status as PaymentRecord['status'],
      transactionId: p.transaction_id ? String(p.transaction_id) : undefined,
      courierSettlementRef: p.courier_settlement_ref ? String(p.courier_settlement_ref) : undefined,
      createdAt: fromMysqlDateTime(p.initiated_at),
      updatedAt: fromMysqlDateTime(p.updated_at),
    })) satisfies PaymentRecord[],
    paymentTransactions: paymentRows.map((p) => ({
      paymentId: String(p.id),
      orderId: String(p.order_id),
      orderNumber: String(p.order_number),
      customerId: String(p.customer_id || ''),
      customerName: String(p.customer_name),
      customerPhone: p.customer_phone ? String(p.customer_phone) : undefined,
      userId: p.user_id ? String(p.user_id) : undefined,
      gatewayName: (p.gateway_name || 'cod') as PaymentTransaction['gatewayName'],
      method: p.method as PaymentMethod,
      merchantInvoice: String(p.merchant_invoice || ''),
      transactionId: p.transaction_id ? String(p.transaction_id) : undefined,
      gatewayReference: p.gateway_reference ? String(p.gateway_reference) : undefined,
      requestedAmount: roundMoney(p.requested_amount),
      verifiedAmount: p.verified_amount != null ? roundMoney(p.verified_amount) : undefined,
      currency: 'BDT' as const,
      paymentStatus: p.payment_status as PaymentTransaction['paymentStatus'],
      orderStatus: p.order_status as OrderStatus,
      mode: (p.mode || 'cod') as PaymentTransaction['mode'],
      verificationLogs: safeJsonParse<PaymentTransaction['verificationLogs']>(p.verification_logs_json, []),
      reconciledManually: p.reconciled_manually === 1,
      reconciledBy: p.reconciled_by ? String(p.reconciled_by) : undefined,
      reconciliationReason: p.reconciliation_reason ? String(p.reconciliation_reason) : undefined,
      initiatedAt: fromMysqlDateTime(p.initiated_at),
      verifiedAt: p.verified_at ? fromMysqlDateTime(p.verified_at) : undefined,
      expiresAt: p.expires_at ? fromMysqlDateTime(p.expires_at) : undefined,
      updatedAt: fromMysqlDateTime(p.updated_at),
    })) satisfies PaymentTransaction[],
    paymentSubmissions: subRows.map((s) => ({
      paymentSubmissionId: String(s.id),
      orderId: String(s.order_id),
      orderNumber: String(s.order_number),
      customerId: String(s.customer_id || ''),
      userId: s.user_id ? String(s.user_id) : undefined,
      customerName: String(s.customer_name),
      customerPhone: s.customer_phone ? String(s.customer_phone) : undefined,
      paymentMethod: s.payment_method as ManualPaymentMethodId,
      paymentPurpose: s.payment_purpose as PaymentSubmission['paymentPurpose'],
      deliveryMethod: s.delivery_method as DeliveryMethod,
      senderNumber: String(s.sender_number),
      receivingNumber: String(s.receiving_number),
      transactionId: String(s.transaction_id),
      normalizedTransactionId: String(s.normalized_transaction_id),
      submittedAmount: roundMoney(s.submitted_amount),
      requiredAmount: s.required_amount != null ? roundMoney(s.required_amount) : undefined,
      requiredAdvanceAmount: s.required_advance_amount != null ? roundMoney(s.required_advance_amount) : undefined,
      remainingCODAmount: s.remaining_cod_amount != null ? roundMoney(s.remaining_cod_amount) : undefined,
      orderAmount: roundMoney(s.order_amount),
      currency: 'BDT' as const,
      screenshotUrl: s.screenshot_url ? String(s.screenshot_url) : undefined,
      paymentStatus: s.payment_status as PaymentSubmission['paymentStatus'],
      orderStatus: s.order_status as OrderStatus,
      submittedAt: fromMysqlDateTime(s.submitted_at),
      verifiedBy: s.verified_by ? String(s.verified_by) : undefined,
      verifiedByEmail: s.verified_by_email ? String(s.verified_by_email) : undefined,
      verifiedAt: s.verified_at ? fromMysqlDateTime(s.verified_at) : undefined,
      rejectedBy: s.rejected_by ? String(s.rejected_by) : undefined,
      rejectedAt: s.rejected_at ? fromMysqlDateTime(s.rejected_at) : undefined,
      rejectionReason: s.rejection_reason ? String(s.rejection_reason) : undefined,
      inventoryFinalized: s.inventory_finalized === 1,
      updatedAt: fromMysqlDateTime(s.updated_at),
    })) satisfies PaymentSubmission[],
    paymentVerifications: pvRows.map((v) => ({
      id: String(v.id),
      paymentSubmissionId: String(v.payment_submission_id),
      orderId: String(v.order_id),
      orderNumber: String(v.order_number),
      paymentMethod: v.payment_method as ManualPaymentMethodId,
      paymentPurpose: v.payment_purpose as PaymentVerificationRecord['paymentPurpose'],
      transactionId: String(v.transaction_id),
      normalizedTransactionId: String(v.normalized_transaction_id),
      senderNumber: String(v.sender_number),
      receivingNumber: String(v.receiving_number),
      submittedAmount: roundMoney(v.submitted_amount),
      requiredAmount: v.required_amount != null ? roundMoney(v.required_amount) : undefined,
      remainingCODAmount: v.remaining_cod_amount != null ? roundMoney(v.remaining_cod_amount) : undefined,
      orderAmount: roundMoney(v.order_amount),
      decision: v.decision as 'verified' | 'rejected',
      verifiedBy: String(v.verified_by),
      verifiedByEmail: v.verified_by_email ? String(v.verified_by_email) : undefined,
      adminConfirmedActualReceipt: v.admin_confirmed_actual_receipt === 1,
      note: v.note ? String(v.note) : undefined,
      rejectionReason: v.rejection_reason ? String(v.rejection_reason) : undefined,
      createdAt: fromMysqlDateTime(v.created_at),
    })) satisfies PaymentVerificationRecord[],
    expenses: expenseRows.map((e) => ({
      id: String(e.id),
      category: e.category as ExpenseRecord['category'],
      title: String(e.title),
      amount: roundMoney(e.amount),
      finalized: e.finalized === 1,
      date: e.expense_date instanceof Date ? e.expense_date.toISOString().slice(0, 10) : String(e.expense_date).slice(0, 10),
      notes: e.notes ? String(e.notes) : undefined,
      createdBy: String(e.created_by),
      createdAt: fromMysqlDateTime(e.created_at),
    })) satisfies ExpenseRecord[],
    coupons: couponRows.map((c) => ({
      id: String(c.id),
      code: String(c.code),
      type: c.type as Coupon['type'],
      value: roundMoney(c.value),
      minOrderAmount: roundMoney(c.min_order_amount),
      active: c.active === 1,
      usageCount: Number(c.usage_count || 0),
      expiresAt: c.expires_at ? fromMysqlDateTime(c.expires_at) : undefined,
      createdAt: fromMysqlDateTime(c.created_at),
    })) satisfies Coupon[],
    reviews: reviewRows.map((r) => ({
      id: String(r.id),
      productId: String(r.product_id),
      userId: String(r.user_id || ''),
      authorName: String(r.author_name),
      rating: Number(r.rating),
      comment: String(r.comment),
      approved: r.approved === 1,
      createdAt: fromMysqlDateTime(r.created_at),
    })) satisfies ProductReview[],
    returnRequests: returnRows.map((r) => ({
      id: String(r.id),
      orderId: String(r.order_id),
      orderNumber: String(r.order_number),
      userId: String(r.user_id || ''),
      type: r.type as ReturnRequest['type'],
      reason: String(r.reason),
      status: r.status as ReturnRequest['status'],
      createdAt: fromMysqlDateTime(r.created_at),
    })) satisfies ReturnRequest[],
    adminUsers: adminRows.map((a) => ({
      id: String(a.id),
      email: String(a.email),
      displayName: String(a.display_name),
      role: a.role as AdminRole,
      active: a.active === 1,
      twoFactorEnabled: a.two_factor_enabled === 1,
      updatedAt: fromMysqlDateTime(a.updated_at),
      createdAt: fromMysqlDateTime(a.created_at),
    })),
    auditLogs: auditRows.map((a) => ({
      id: String(a.id),
      actorUid: String(a.actor_uid),
      actorEmail: String(a.actor_email),
      actorRole: a.actor_role as AdminRole,
      action: String(a.action),
      targetCollection: String(a.target_collection),
      targetId: String(a.target_id),
      details: a.details ? String(a.details) : undefined,
      createdAt: fromMysqlDateTime(a.created_at),
    })) satisfies AuditLog[],
    loginHistory: loginRows.map((l) => ({
      id: String(l.id),
      uid: String(l.uid),
      email: String(l.email),
      displayName: String(l.display_name),
      role: l.role as AdminRole,
      status: l.status as LoginHistoryRecord['status'],
      provider: l.provider ? String(l.provider) : undefined,
      twoFactorUsed: l.two_factor_used === 1,
      ipAddress: l.ip_address ? String(l.ip_address) : undefined,
      eventType: l.event_type ? String(l.event_type) : undefined,
      userAgent: l.user_agent ? String(l.user_agent) : undefined,
      createdAt: fromMysqlDateTime(l.created_at),
    })) satisfies LoginHistoryRecord[],
    newsletterSubscribers: nlRows.map((n) => ({
      id: String(n.id),
      email: String(n.email),
      name: n.name ? String(n.name) : undefined,
      source: String(n.source || 'footer'),
      subscribedAt: fromMysqlDateTime(n.subscribed_at),
    })) satisfies NewsletterSubscriber[],
    landingPageConfig: lpRow
      ? ({
          id: String(lpRow.id),
          status: lpRow.status as 'draft' | 'published',
          draft: safeJsonParse(lpRow.draft_json, {}),
          published: lpRow.published_json ? safeJsonParse(lpRow.published_json, null) : null,
          updatedAt: fromMysqlDateTime(lpRow.updated_at),
          publishedAt: lpRow.published_at ? fromMysqlDateTime(lpRow.published_at) : undefined,
          updatedBy: lpRow.updated_by ? String(lpRow.updated_by) : undefined,
        } as LandingPageConfig)
      : null,
    ...settingsData,
  };
}

// ============================================================================
// SUPER-ADMIN BACKUP EXPORTS & MEDIA ARCHIVE STREAMING
// ============================================================================

export async function exportDatabaseBackupMysql(format: 'json' | 'sql' = 'json') {
  const workspace = await loadAdminWorkspaceMysql('super_admin');
  const exportedAt = new Date().toISOString();
  const payload = {
    version: 'orliva-mysql-backup-v2',
    exportedAt,
    summary: {
      products: workspace.products.length,
      categories: workspace.categories.length,
      orders: workspace.orders.length,
      customers: workspace.customers.length,
      expenses: workspace.expenses.length,
      coupons: workspace.coupons.length,
      suppliers: workspace.suppliers.length,
    },
    data: {
      storeSettings: workspace.storeSettings,
      advertisingSettings: workspace.advertisingSettings,
      homepagePromoSlots: workspace.homepagePromoSlots,
      homepageCampaigns: workspace.homepageCampaigns,
      landingPageConfig: workspace.landingPageConfig,
      categories: workspace.categories,
      products: workspace.products,
      suppliers: workspace.suppliers,
      purchases: workspace.purchases,
      coupons: workspace.coupons,
      orders: workspace.orders,
      customers: workspace.customers,
      stockMovements: workspace.stockMovements,
      verificationCodes: workspace.verificationCodes,
      payments: workspace.payments,
      paymentSubmissions: workspace.paymentSubmissions,
      paymentVerifications: workspace.paymentVerifications,
      expenses: workspace.expenses,
      reviews: workspace.reviews,
      returnRequests: workspace.returnRequests,
      newsletterSubscribers: workspace.newsletterSubscribers,
    },
  };

  if (format === 'json') {
    return {
      filename: `orliva-mysql-backup-${exportedAt.slice(0, 10)}.json`,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(payload, null, 2),
    };
  }

  // Generate SQL backup script of portable records using escaped string literals
  const esc = (val: unknown): string => {
    if (val === null || val === undefined) return 'NULL';
    if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
    if (typeof val === 'boolean') return val ? '1' : '0';
    return `'${String(val).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r')}'`;
  };

  const lines: string[] = [
    `-- ORLIVA Full MySQL Data Backup (${exportedAt})`,
    'SET NAMES utf8mb4;',
    'SET FOREIGN_KEY_CHECKS = 0;',
    '',
  ];

  for (const cat of workspace.categories) {
    lines.push(
      `INSERT INTO \`categories\` (\`id\`, \`name\`, \`slug\`, \`image_url\`, \`description\`, \`subcategories_json\`, \`active\`, \`show_on_homepage\`, \`display_order\`) VALUES (${esc(cat.id)}, ${esc(cat.name)}, ${esc(cat.slug)}, ${esc(cat.imageUrl)}, ${esc(cat.description)}, ${esc(JSON.stringify(cat.subcategories || []))}, ${cat.active ? 1 : 0}, ${cat.showOnHomepage ? 1 : 0}, ${Number(cat.displayOrder || 0)}) ON DUPLICATE KEY UPDATE \`name\`=VALUES(\`name\`), \`image_url\`=VALUES(\`image_url\`), \`display_order\`=VALUES(\`display_order\`);`
    );
  }
  for (const p of workspace.products) {
    lines.push(
      `INSERT INTO \`products\` (\`id\`, \`sku\`, \`name\`, \`name_bn\`, \`brand\`, \`category\`, \`regular_price\`, \`selling_price\`, \`discount_price\`, \`current_stock\`, \`min_stock_alert\`, \`image_url\`, \`description\`, \`description_bn\`) VALUES (${esc(p.id)}, ${esc(p.sku)}, ${esc(p.name)}, ${esc(p.nameBn)}, ${esc(p.brand)}, ${esc(p.category)}, ${roundMoney(p.regularPrice)}, ${roundMoney(p.sellingPrice)}, ${p.discountPrice != null ? roundMoney(p.discountPrice) : 'NULL'}, ${Math.round(p.currentStock)}, ${Math.round(p.minStockAlert)}, ${esc(p.imageUrl)}, ${esc(p.description)}, ${esc(p.descriptionBn)}) ON DUPLICATE KEY UPDATE \`selling_price\`=VALUES(\`selling_price\`), \`current_stock\`=VALUES(\`current_stock\`);`
    );
    lines.push(
      `INSERT INTO \`product_costing\` (\`product_id\`, \`purchase_price\`, \`supplier_name\`) VALUES (${esc(p.id)}, ${roundMoney(p.purchasePrice)}, ${esc(p.supplierName || '')}) ON DUPLICATE KEY UPDATE \`purchase_price\`=VALUES(\`purchase_price\`);`
    );
  }
  if (workspace.storeSettings) {
    lines.push(
      `INSERT INTO \`website_settings\` (\`settings_key\`, \`brand_name\`, \`ai_features_enabled\`, \`settings_json\`, \`advertising_settings_json\`) VALUES ('default', ${esc(workspace.storeSettings.brandName || 'ORLIVA')}, ${workspace.aiFeaturesEnabled ? 1 : 0}, ${esc(JSON.stringify(workspace.storeSettings))}, ${esc(workspace.advertisingSettings ? JSON.stringify(workspace.advertisingSettings) : null)}) ON DUPLICATE KEY UPDATE \`settings_json\`=VALUES(\`settings_json\`), \`advertising_settings_json\`=VALUES(\`advertising_settings_json\`);`
    );
  }

  lines.push('', 'SET FOREIGN_KEY_CHECKS = 1;');

  return {
    filename: `orliva-mysql-backup-${exportedAt.slice(0, 10)}.sql`,
    contentType: 'application/sql; charset=utf-8',
    body: lines.join('\n'),
  };
}

/**
 * Generates an in-memory PKZIP buffer of `${ORLIVA_DATA_DIR}/public` media files
 * ONLY for authenticated Super Admin download — never written to public directories.
 */
export function buildPublicMediaBackupZipBuffer(): { buffer: Buffer; fileCount: number } {
  const dataDir = getOrlivaDataDir();
  const publicRoot = path.resolve(dataDir, 'public');
  const files: Array<{ relPosix: string; absPath: string }> = [];

  if (fs.existsSync(publicRoot)) {
    const walk = (dir: string, relBase: string) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, rel);
        else if (entry.isFile()) files.push({ relPosix: `public/${rel}`, absPath: full });
      }
    };
    walk(publicRoot, '');
  }

  // Standard PKZIP builder (shared pattern with deployZipService, strict confinement)
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const stat = fs.statSync(file.absPath);
    const raw = fs.readFileSync(file.absPath);
    const deflated = zlib.deflateRawSync(raw, { level: 6 });
    const useDeflate = deflated.length < raw.length;
    const compressed = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const sum = crc32(raw);
    const nameBuf = Buffer.from(file.relPosix, 'utf8');
    const year = Math.max(1980, stat.mtime.getFullYear());
    const dosDate = ((year - 1980) << 9) | ((stat.mtime.getMonth() + 1) << 5) | stat.mtime.getDate();
    const dosTime = (stat.mtime.getHours() << 11) | (stat.mtime.getMinutes() << 5) | Math.floor(stat.mtime.getSeconds() / 2);

    const lh = Buffer.alloc(30 + nameBuf.length);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(dosTime, 10);
    lh.writeUInt16LE(dosDate, 12);
    lh.writeUInt32LE(sum, 14);
    lh.writeUInt32LE(compressed.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    nameBuf.copy(lh, 30);
    localParts.push(lh, compressed);

    const ch = Buffer.alloc(46 + nameBuf.length);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(dosTime, 12);
    ch.writeUInt16LE(dosDate, 14);
    ch.writeUInt32LE(sum, 16);
    ch.writeUInt32LE(compressed.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    nameBuf.copy(ch, 46);
    centralParts.push(ch);
    offset += lh.length + compressed.length;
  }

  const cd = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return { buffer: Buffer.concat([...localParts, cd, eocd]), fileCount: files.length };
}
