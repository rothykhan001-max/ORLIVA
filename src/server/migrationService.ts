import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { RowDataPacket } from 'mysql2/promise';
import {
  normalizePublicMediaFolder,
  parseDataUrlPayload,
  savePublicMediaFile,
} from './mediaStorageService.ts';
import { executeSql, mysqlDateTime, queryOne, withMysqlTransaction } from './mysqlDb.ts';

export interface FirestoreExportBundle {
  exportedAt: string;
  sourceProjectId: string;
  sourceDatabaseId: string;
  collections: {
    admins?: Array<Record<string, any>>;
    customers?: Array<Record<string, any>>;
    categories?: Array<Record<string, any>>;
    suppliers?: Array<Record<string, any>>;
    products?: Array<Record<string, any>>;
    product_costing?: Array<Record<string, any>>;
    stockMovements?: Array<Record<string, any>>;
    purchaseOrders?: Array<Record<string, any>>;
    coupons?: Array<Record<string, any>>;
    orders?: Array<Record<string, any>>;
    payment_transactions?: Array<Record<string, any>>;
    payment_submissions?: Array<Record<string, any>>;
    payment_verifications?: Array<Record<string, any>>;
    verificationCodes?: Array<Record<string, any>>;
    expenses?: Array<Record<string, any>>;
    storeSettings?: Array<Record<string, any>>;
    homepagePromoSlots?: Array<Record<string, any>>;
    homepageCampaigns?: Array<Record<string, any>>;
    landingPages?: Array<Record<string, any>>;
    reviews?: Array<Record<string, any>>;
    returnRequests?: Array<Record<string, any>>;
    newsletterSubscribers?: Array<Record<string, any>>;
    auditLogs?: Array<Record<string, any>>;
  };
}

export interface MigrationReconciliationSummary {
  counts: {
    admins: number;
    customers: number;
    categories: number;
    suppliers: number;
    products: number;
    orders: number;
    orderItems: number;
    expenses: number;
    coupons: number;
    verificationCodes: number;
  };
  financialTotals: {
    orderRevenue: number;
    orderCogs: number;
    expenseTotal: number;
  };
  inventoryTotals: {
    totalPhysicalUnits: number;
    stockMovements: number;
  };
  mediaReferences: {
    dataUriCount: number;
    fsAssetCount: number;
    publicDiskCount: number;
    remoteUrlCount: number;
  };
}

function roundMoney(n: unknown): number {
  const num = Number(n);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
}

function inspectMediaRef(url: unknown, stats: MigrationReconciliationSummary['mediaReferences']) {
  const str = typeof url === 'string' ? url.trim() : '';
  if (!str) return;
  if (str.startsWith('data:')) stats.dataUriCount += 1;
  else if (str.startsWith('fs-asset://')) stats.fsAssetCount += 1;
  else if (str.startsWith('/api/media/')) stats.publicDiskCount += 1;
  else stats.remoteUrlCount += 1;
}

export function computeBundleReconciliationSummary(
  bundle: FirestoreExportBundle
): MigrationReconciliationSummary {
  const cols = bundle.collections || {};
  const orders = Array.isArray(cols.orders) ? cols.orders : [];
  const products = Array.isArray(cols.products) ? cols.products : [];
  const expenses = Array.isArray(cols.expenses) ? cols.expenses : [];
  const categories = Array.isArray(cols.categories) ? cols.categories : [];
  const stockMovements = Array.isArray(cols.stockMovements) ? cols.stockMovements : [];

  const mediaStats: MigrationReconciliationSummary['mediaReferences'] = {
    dataUriCount: 0,
    fsAssetCount: 0,
    publicDiskCount: 0,
    remoteUrlCount: 0,
  };

  let orderItems = 0;
  let orderRevenue = 0;
  let orderCogs = 0;
  for (const o of orders) {
    orderRevenue = roundMoney(orderRevenue + roundMoney(o.totalAmount));
    orderCogs = roundMoney(orderCogs + roundMoney(o.cogsTotal));
    if (Array.isArray(o.items)) {
      orderItems += o.items.length;
    }
  }

  let totalPhysicalUnits = 0;
  for (const p of products) {
    totalPhysicalUnits += Math.max(0, Math.round(Number(p.currentStock || 0)));
    inspectMediaRef(p.imageUrl, mediaStats);
    if (Array.isArray(p.gallery)) {
      for (const g of p.gallery) inspectMediaRef(g, mediaStats);
    }
  }

  for (const c of categories) inspectMediaRef(c.imageUrl, mediaStats);

  let expenseTotal = 0;
  for (const e of expenses) {
    expenseTotal = roundMoney(expenseTotal + roundMoney(e.amount));
  }

  return {
    counts: {
      admins: Array.isArray(cols.admins) ? cols.admins.length : 0,
      customers: Array.isArray(cols.customers) ? cols.customers.length : 0,
      categories: categories.length,
      suppliers: Array.isArray(cols.suppliers) ? cols.suppliers.length : 0,
      products: products.length,
      orders: orders.length,
      orderItems,
      expenses: expenses.length,
      coupons: Array.isArray(cols.coupons) ? cols.coupons.length : 0,
      verificationCodes: Array.isArray(cols.verificationCodes) ? cols.verificationCodes.length : 0,
    },
    financialTotals: {
      orderRevenue,
      orderCogs,
      expenseTotal,
    },
    inventoryTotals: {
      totalPhysicalUnits,
      stockMovements: stockMovements.length,
    },
    mediaReferences: mediaStats,
  };
}

/**
 * Safely migrates inline `data:image/*` payloads in products/categories/settings
 * onto persistent external disk under `${ORLIVA_DATA_DIR}/public/*`.
 */
export function migrateInlineMediaInBundle(
  bundle: FirestoreExportBundle
): { bundle: FirestoreExportBundle; migratedFiles: number; fsAssetsFlagged: string[] } {
  const cloned = JSON.parse(JSON.stringify(bundle)) as FirestoreExportBundle;
  const cols = cloned.collections || {};
  let migratedFiles = 0;
  const fsAssetsFlagged: string[] = [];

  const maybePersistDataUri = (rawUrl: unknown, folder: string, hint: string): string => {
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (trimmed.startsWith('fs-asset://')) {
      fsAssetsFlagged.push(trimmed);
      return trimmed;
    }
    if (!trimmed.startsWith('data:image/')) return trimmed;
    const parsed = parseDataUrlPayload(trimmed);
    if (!parsed.ok) return trimmed;
    const saved = savePublicMediaFile({
      buffer: parsed.buffer,
      declaredMime: parsed.mimeType,
      folder: normalizePublicMediaFolder(folder),
      prefix: hint,
    });
    if (saved.ok && saved.url) {
      migratedFiles += 1;
      return saved.url;
    }
    return trimmed;
  };

  for (const p of cols.products || []) {
    if (p.imageUrl) p.imageUrl = maybePersistDataUri(p.imageUrl, 'products', `${p.id || 'product'}-main`);
    if (Array.isArray(p.gallery)) {
      p.gallery = p.gallery.map((g: unknown, idx: number) =>
        maybePersistDataUri(g, 'products', `${p.id || 'product'}-g${idx}`)
      );
    }
  }
  for (const c of cols.categories || []) {
    if (c.imageUrl) c.imageUrl = maybePersistDataUri(c.imageUrl, 'categories', `${c.id || 'cat'}-cover`);
  }
  for (const s of cols.storeSettings || []) {
    if (s.logoUrl) s.logoUrl = maybePersistDataUri(s.logoUrl, 'branding', 'orliva-logo');
    if (s.faviconUrl) s.faviconUrl = maybePersistDataUri(s.faviconUrl, 'favicon', 'orliva-favicon');
    if (Array.isArray(s.heroSlides)) {
      s.heroSlides = s.heroSlides.map((sl: any, idx: number) => ({
        ...sl,
        imageUrl: maybePersistDataUri(sl.imageUrl, 'banners', `hero-slide-${idx}`),
      }));
    }
  }

  return { bundle: cloned, migratedFiles, fsAssetsFlagged };
}

export interface MigrationExecutionReport {
  dryRun: boolean;
  ok: boolean;
  sourceProjectId: string;
  sourceDatabaseId: string;
  preImportSummary: MigrationReconciliationSummary;
  postImportSummary?: MigrationReconciliationSummary;
  reconciliationMatched: boolean;
  discrepancies: string[];
  migratedMediaCount: number;
  fsAssetWarnings: string[];
  error?: string;
}

export async function runFirestoreToMysqlImport(params: {
  bundle: FirestoreExportBundle;
  dryRun?: boolean;
  migrateMedia?: boolean;
}): Promise<MigrationExecutionReport> {
  const dryRun = Boolean(params.dryRun);
  let workingBundle = params.bundle;
  let migratedMediaCount = 0;
  let fsAssetWarnings: string[] = [];

  if (params.migrateMedia && !dryRun) {
    const mediaRes = migrateInlineMediaInBundle(workingBundle);
    workingBundle = mediaRes.bundle;
    migratedMediaCount = mediaRes.migratedFiles;
    fsAssetWarnings = mediaRes.fsAssetsFlagged;
  }

  const preImportSummary = computeBundleReconciliationSummary(workingBundle);

  if (dryRun) {
    return {
      dryRun: true,
      ok: true,
      sourceProjectId: workingBundle.sourceProjectId || 'gen-lang-client-0339811319',
      sourceDatabaseId: workingBundle.sourceDatabaseId || 'ai-studio-1f969c08-a0e2-4173-8f76-9c7bd31e5d79',
      preImportSummary,
      reconciliationMatched: true,
      discrepancies: [],
      migratedMediaCount,
      fsAssetWarnings,
    };
  }

  const cols = workingBundle.collections || {};
  const costingByProductId = new Map<string, { purchasePrice: number; supplierName: string }>();
  for (const c of cols.product_costing || []) {
    const pid = String(c.productId || c.id || '').trim();
    if (!pid) continue;
    costingByProductId.set(pid, {
      purchasePrice: roundMoney(c.purchasePrice),
      supplierName: String(c.supplierName || ''),
    });
  }

  try {
    await withMysqlTransaction(async (conn) => {
      const nowSql = mysqlDateTime();

      // 1. Admins -> Users (migrated accounts have password_claim_required = 1, zero plaintext passwords)
      for (const adm of cols.admins || []) {
        const uid = String(adm.id || adm.uid || `adm-${crypto.randomBytes(4).toString('hex')}`);
        const email = String(adm.email || '').trim().toLowerCase();
        if (!email) continue;
        const displayName = String(adm.displayName || email.split('@')[0]);
        const role = String(adm.role || 'customer_support');
        const active = adm.active === false ? 0 : 1;

        await conn.execute(
          `INSERT INTO users
            (id, email, full_name, password_claim_required, email_verified, user_type, customer_type, legacy_firebase_uid, created_at, updated_at)
           VALUES (?, ?, ?, 1, 1, 'staff', 'vip', ?, ?, ?)
           ON DUPLICATE KEY UPDATE
            full_name = VALUES(full_name), user_type = 'staff', legacy_firebase_uid = VALUES(legacy_firebase_uid), updated_at = VALUES(updated_at)`,
          [uid, email, displayName, uid, adm.createdAt ? mysqlDateTime(adm.createdAt) : nowSql, nowSql]
        );
        await conn.execute(
          `INSERT INTO admins (id, user_id, email, display_name, role, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
            email = VALUES(email), display_name = VALUES(display_name), role = VALUES(role), active = VALUES(active), updated_at = VALUES(updated_at)`,
          [uid, uid, email, displayName, role, active, adm.createdAt ? mysqlDateTime(adm.createdAt) : nowSql, nowSql]
        );
      }

      // 2. Customers -> Users
      for (const cust of cols.customers || []) {
        const id = String(cust.id || cust.userId || `cust-${crypto.randomBytes(4).toString('hex')}`);
        const email = String(cust.email || `${id}@migrated.orliva.local`).trim().toLowerCase();
        await conn.execute(
          `INSERT INTO users
            (id, email, phone, full_name, password_claim_required, email_verified, user_type, customer_type, district, address, alt_phone,
             total_orders, delivered_orders, cancelled_orders, returned_orders, total_spending, manual_risk_note, blocked, blocked_reason,
             first_purchase_at, last_purchase_at, legacy_firebase_uid, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, 1, 'customer', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
            phone = VALUES(phone), full_name = VALUES(full_name), total_orders = VALUES(total_orders),
            delivered_orders = VALUES(delivered_orders), cancelled_orders = VALUES(cancelled_orders),
            returned_orders = VALUES(returned_orders), total_spending = VALUES(total_spending), updated_at = VALUES(updated_at)`,
          [
            id,
            email,
            cust.phone || null,
            String(cust.fullName || 'Customer'),
            String(cust.customerType || 'new'),
            cust.district || null,
            cust.address || null,
            cust.altPhone || null,
            Number(cust.totalOrders || 0),
            Number(cust.deliveredOrders || 0),
            Number(cust.cancelledOrders || 0),
            Number(cust.returnedOrders || 0),
            roundMoney(cust.totalSpending),
            cust.manualRiskNote || null,
            cust.blocked ? 1 : 0,
            cust.blockedReason || null,
            cust.firstPurchaseDate ? mysqlDateTime(cust.firstPurchaseDate) : nowSql,
            cust.lastPurchaseDate ? mysqlDateTime(cust.lastPurchaseDate) : nowSql,
            cust.userId || null,
            cust.createdAt ? mysqlDateTime(cust.createdAt) : nowSql,
            nowSql,
          ]
        );
      }

      // 3. Categories
      for (const cat of cols.categories || []) {
        const id = String(cat.id);
        await conn.execute(
          `INSERT INTO categories
            (id, name, slug, image_url, description, subcategories_json, active, show_on_homepage, display_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
            name = VALUES(name), image_url = VALUES(image_url), subcategories_json = VALUES(subcategories_json),
            active = VALUES(active), display_order = VALUES(display_order), updated_at = VALUES(updated_at)`,
          [
            id,
            String(cat.name),
            String(cat.slug || id),
            String(cat.imageUrl || ''),
            String(cat.description || ''),
            JSON.stringify(cat.subcategories || []),
            cat.active === false ? 0 : 1,
            cat.showOnHomepage === false ? 0 : 1,
            Number(cat.displayOrder || 0),
            cat.createdAt ? mysqlDateTime(cat.createdAt) : nowSql,
            nowSql,
          ]
        );
      }

      // 4. Suppliers
      for (const sup of cols.suppliers || []) {
        await conn.execute(
          `INSERT INTO suppliers
            (id, name, company_name, phone, address, products_supplied, total_purchase_amount, outstanding_payment, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
            total_purchase_amount = VALUES(total_purchase_amount), outstanding_payment = VALUES(outstanding_payment), updated_at = VALUES(updated_at)`,
          [
            String(sup.id),
            String(sup.name),
            String(sup.companyName || ''),
            String(sup.phone || ''),
            String(sup.address || ''),
            String(sup.productsSupplied || ''),
            roundMoney(sup.totalPurchaseAmount),
            roundMoney(sup.outstandingPayment),
            sup.createdAt ? mysqlDateTime(sup.createdAt) : nowSql,
            nowSql,
          ]
        );
      }

      // 5. Products, Inventory & Staff-only Costing
      for (const p of cols.products || []) {
        const pid = String(p.id);
        const stock = Math.max(0, Math.round(Number(p.currentStock || 0)));
        const costInfo = costingByProductId.get(pid);
        const purchasePrice = costInfo?.purchasePrice ?? roundMoney(p.purchasePrice);
        const supplierName = costInfo?.supplierName ?? String(p.supplierName || '');

        await conn.execute(
          `INSERT INTO products
            (id, sku, barcode, slug, name, name_bn, title, title_bn, brand, category, product_type,
             regular_price, selling_price, discount_price, current_stock, min_stock_alert,
             batch_number, manufacturing_date, expiry_date, size, country_of_origin, image_url,
             gallery_json, short_description, short_description_bn, description, description_bn,
             ingredients, ingredients_bn, benefits, benefits_bn, how_to_use, how_to_use_bn,
             tags_json, rating, review_count, featured, best_seller, new_arrival, trending,
             seo_title, seo_description, translation_status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
            selling_price = VALUES(selling_price), current_stock = VALUES(current_stock), updated_at = VALUES(updated_at)`,
          [
            pid,
            String(p.sku || pid),
            String(p.barcode || ''),
            p.slug || null,
            String(p.name),
            String(p.nameBn || p.name),
            p.title || null,
            p.titleBn || null,
            String(p.brand || 'ORLIVA'),
            String(p.category || 'Skincare'),
            p.productType || null,
            roundMoney(p.regularPrice),
            roundMoney(p.sellingPrice),
            p.discountPrice != null ? roundMoney(p.discountPrice) : null,
            stock,
            Math.max(0, Math.round(Number(p.minStockAlert ?? 5))),
            String(p.batchNumber || ''),
            String(p.manufacturingDate || ''),
            String(p.expiryDate || ''),
            String(p.size || ''),
            String(p.countryOfOrigin || ''),
            String(p.imageUrl || ''),
            JSON.stringify(p.gallery || p.galleryImageUrls || []),
            p.shortDescription || null,
            p.shortDescriptionBn || null,
            String(p.description || ''),
            String(p.descriptionBn || ''),
            String(p.ingredients || ''),
            p.ingredientsBn || null,
            String(p.benefits || ''),
            p.benefitsBn || null,
            String(p.howToUse || ''),
            p.howToUseBn || null,
            JSON.stringify({ en: p.tags || [], bn: p.tagsBn || [] }),
            Number(p.rating ?? 5),
            Number(p.reviewCount ?? 0),
            p.featured ? 1 : 0,
            p.bestSeller ? 1 : 0,
            p.newArrival ? 1 : 0,
            p.trending ? 1 : 0,
            p.seoTitle || null,
            p.seoDescription || null,
            String(p.translationStatus || 'not_translated'),
            p.createdAt ? mysqlDateTime(p.createdAt) : nowSql,
            nowSql,
          ]
        );
        await conn.execute(
          `INSERT INTO inventory (product_id, sku, physical_stock, min_stock_alert, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE physical_stock = VALUES(physical_stock), updated_at = VALUES(updated_at)`,
          [pid, String(p.sku || pid), stock, Math.max(0, Math.round(Number(p.minStockAlert ?? 5))), nowSql]
        );
        await conn.execute(
          `INSERT INTO product_costing (product_id, purchase_price, supplier_name, updated_by, updated_at)
           VALUES (?, ?, ?, 'migration', ?)
           ON DUPLICATE KEY UPDATE purchase_price = VALUES(purchase_price), supplier_name = VALUES(supplier_name), updated_at = VALUES(updated_at)`,
          [pid, purchasePrice, supplierName, nowSql]
        );
      }

      // 6. Coupons
      for (const cp of cols.coupons || []) {
        await conn.execute(
          `INSERT INTO coupons (id, code, type, value, min_order_amount, active, usage_count, expires_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE usage_count = VALUES(usage_count), active = VALUES(active), updated_at = VALUES(updated_at)`,
          [
            String(cp.id),
            String(cp.code).toUpperCase(),
            String(cp.type || 'fixed'),
            roundMoney(cp.value),
            roundMoney(cp.minOrderAmount),
            cp.active === false ? 0 : 1,
            Number(cp.usageCount || 0),
            cp.expiresAt ? mysqlDateTime(cp.expiresAt) : null,
            cp.createdAt ? mysqlDateTime(cp.createdAt) : nowSql,
            nowSql,
          ]
        );
      }

      // 7. Orders, Order Items & Sales Financial Records
      for (const o of cols.orders || []) {
        const oid = String(o.id);
        const createdSql = o.createdAt ? mysqlDateTime(o.createdAt) : nowSql;
        const subtotal = roundMoney(o.subtotal);
        const discount = roundMoney(o.discount);
        const deliveryCharge = roundMoney(o.deliveryCharge);
        const totalAmount = roundMoney(o.totalAmount);
        const cogsTotal = roundMoney(o.cogsTotal);
        const status = String(o.status || 'new');
        const paymentStatus = String(o.paymentStatus || 'pending');

        await conn.execute(
          `INSERT INTO orders
            (id, order_number, user_id, customer_id, customer_name, phone, alt_phone, district, upazila, address,
             delivery_method, payment_method, payment_status, status, subtotal, discount, delivery_charge, total_amount,
             cogs_total, coupon_code, courier_name, courier_tracking_id, courier_status, stock_deducted, stock_finalized,
             order_notes, activity_log_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             status = VALUES(status), payment_status = VALUES(payment_status), updated_at = VALUES(updated_at)`,
          [
            oid,
            String(o.orderNumber),
            o.userId || null,
            o.customerId || null,
            String(o.customerName),
            String(o.phone),
            o.altPhone || null,
            String(o.district || ''),
            String(o.upazila || ''),
            String(o.address || ''),
            String(o.deliveryMethod || 'inside_dhaka'),
            String(o.paymentMethod || 'cod'),
            paymentStatus,
            status,
            subtotal,
            discount,
            deliveryCharge,
            totalAmount,
            cogsTotal,
            o.couponCode || null,
            o.courierName || null,
            o.courierTrackingId || null,
            o.courierStatus || null,
            o.stockDeducted ? 1 : 0,
            o.stockFinalized ? 1 : 0,
            o.orderNotes || null,
            JSON.stringify(o.activityLog || []),
            createdSql,
            nowSql,
          ]
        );

        await conn.execute('DELETE FROM order_items WHERE order_id = ?', [oid]);
        for (let idx = 0; idx < (o.items || []).length; idx += 1) {
          const item = o.items[idx];
          await conn.execute(
            `INSERT INTO order_items
              (id, order_id, product_id, sku, name, name_bn, brand, image_url, quantity, unit_price, unit_purchase_price, line_total)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              `${oid}-item-${idx + 1}`,
              oid,
              String(item.productId),
              String(item.sku || ''),
              String(item.name || ''),
              item.nameBn || null,
              String(item.brand || 'ORLIVA'),
              String(item.imageUrl || ''),
              Math.max(1, Math.round(Number(item.quantity || 1))),
              roundMoney(item.unitPrice),
              roundMoney(item.unitPurchasePrice),
              roundMoney(item.lineTotal),
            ]
          );
        }

        const countable =
          status !== 'cancelled' &&
          status !== 'returned' &&
          status !== 'awaiting_payment' &&
          status !== 'awaiting_payment_verification'
            ? 1
            : 0;
        await conn.execute(
          `INSERT INTO sales_financial_records
            (id, order_id, order_number, order_date, gross_subtotal, discount_amount, delivery_charge, total_revenue, cogs_total, gross_profit, payment_method, payment_status, order_status, countable_sale, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             order_status = VALUES(order_status), payment_status = VALUES(payment_status), countable_sale = VALUES(countable_sale), updated_at = VALUES(updated_at)`,
          [
            `sfr-${oid}`,
            oid,
            String(o.orderNumber),
            createdSql,
            subtotal,
            discount,
            deliveryCharge,
            totalAmount,
            cogsTotal,
            roundMoney(totalAmount - deliveryCharge - cogsTotal),
            String(o.paymentMethod || 'cod'),
            paymentStatus,
            status,
            countable,
            nowSql,
          ]
        );
      }

      // 8. Stock Movements
      for (const sm of cols.stockMovements || []) {
        await conn.execute(
          `INSERT IGNORE INTO stock_movements
            (id, product_id, product_name, sku, movement_type, quantity_delta, previous_stock, new_stock, unit_purchase_price, batch_number, supplier_name, order_id, reason, performed_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            String(sm.id),
            String(sm.productId),
            String(sm.productName || ''),
            String(sm.sku || ''),
            String(sm.type || 'adjustment'),
            Math.round(Number(sm.quantityDelta || 0)),
            Math.round(Number(sm.previousStock || 0)),
            Math.round(Number(sm.newStock || 0)),
            sm.unitPurchasePrice != null ? roundMoney(sm.unitPurchasePrice) : null,
            sm.batchNumber || null,
            sm.supplierName || null,
            sm.orderId || null,
            String(sm.reason || 'Migrated ledger entry'),
            String(sm.performedBy || 'migration'),
            sm.createdAt ? mysqlDateTime(sm.createdAt) : nowSql,
          ]
        );
      }

      // 9. Expenses
      for (const exp of cols.expenses || []) {
        await conn.execute(
          `INSERT INTO expenses (id, category, title, amount, finalized, expense_date, notes, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE amount = VALUES(amount), finalized = VALUES(finalized), updated_at = VALUES(updated_at)`,
          [
            String(exp.id),
            String(exp.category || 'other'),
            String(exp.title || 'Expense'),
            roundMoney(exp.amount),
            exp.finalized ? 1 : 0,
            String(exp.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
            exp.notes || null,
            String(exp.createdBy || 'migration'),
            exp.createdAt ? mysqlDateTime(exp.createdAt) : nowSql,
            nowSql,
          ]
        );
      }

      // 10. Verification Codes
      for (const vc of cols.verificationCodes || []) {
        await conn.execute(
          `INSERT INTO authenticity_serials
            (id, code, product_id, product_name, product_image, sku, batch_number, scan_count, flagged_suspicious, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE scan_count = VALUES(scan_count), flagged_suspicious = VALUES(flagged_suspicious)`,
          [
            String(vc.id),
            String(vc.code).toUpperCase(),
            String(vc.productId || ''),
            String(vc.productName || ''),
            vc.productImage || '',
            String(vc.sku || ''),
            String(vc.batchNumber || ''),
            Number(vc.scanCount || 0),
            vc.flaggedSuspicious ? 1 : 0,
            vc.createdAt ? mysqlDateTime(vc.createdAt) : nowSql,
          ]
        );
      }

      // 11. Website Settings + Homepage Promo Slots
      const primarySettings = cols.storeSettings?.[0];
      if (primarySettings) {
        await conn.execute(
          `INSERT INTO website_settings
            (settings_key, brand_name, hero_title, hero_subtitle, announcement, logo_url, favicon_url, seo_title, seo_description, settings_json, updated_by, updated_at)
           VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'migration', ?)
           ON DUPLICATE KEY UPDATE
            brand_name = VALUES(brand_name), logo_url = VALUES(logo_url), favicon_url = VALUES(favicon_url),
            settings_json = VALUES(settings_json), updated_at = VALUES(updated_at)`,
          [
            String(primarySettings.brandName || 'ORLIVA'),
            primarySettings.heroTitle || null,
            primarySettings.heroSubtitle || null,
            primarySettings.announcement || null,
            primarySettings.logoUrl || null,
            primarySettings.faviconUrl || null,
            primarySettings.seoTitle || null,
            primarySettings.seoDescription || null,
            JSON.stringify(primarySettings),
            nowSql,
          ]
        );
      }

      for (const slot of cols.homepagePromoSlots || []) {
        const slotId = String(slot.slotId || slot.id);
        await conn.execute(
          `INSERT INTO homepage_campaigns
            (id, campaign_kind, slot_id, campaign_name, status, active, display_order, config_json, published_snapshot_json, updated_by, updated_at)
           VALUES (?, 'promo_slot', ?, ?, ?, ?, ?, ?, ?, 'migration', ?)
           ON DUPLICATE KEY UPDATE config_json = VALUES(config_json), published_snapshot_json = VALUES(published_snapshot_json), updated_at = VALUES(updated_at)`,
          [
            `slot-${slotId}`,
            slotId,
            String(slot.campaignName || slotId),
            String(slot.status || 'published'),
            slot.active === false ? 0 : 1,
            slotId === 'campaign_01' ? 1 : slotId === 'campaign_02' ? 2 : 3,
            JSON.stringify(slot),
            slot.publishedSnapshot ? JSON.stringify(slot.publishedSnapshot) : null,
            nowSql,
          ]
        );
      }
    });

    // Post-import live SQL reconciliation check
    const orderStats = await queryOne<RowDataPacket>(
      'SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount), 0) AS rev, COALESCE(SUM(cogs_total), 0) AS cogs FROM orders'
    );
    const prodStats = await queryOne<RowDataPacket>(
      'SELECT COUNT(*) AS cnt, COALESCE(SUM(current_stock), 0) AS units FROM products'
    );
    const expStats = await queryOne<RowDataPacket>(
      'SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS amt FROM expenses'
    );

    const postOrders = Number(orderStats?.cnt || 0);
    const postRev = roundMoney(orderStats?.rev);
    const postCogs = roundMoney(orderStats?.cogs);
    const postUnits = Number(prodStats?.units || 0);
    const postExp = roundMoney(expStats?.amt);

    const discrepancies: string[] = [];
    if (postOrders < preImportSummary.counts.orders) {
      discrepancies.push(`Order count mismatch: source=${preImportSummary.counts.orders}, mysql=${postOrders}`);
    }
    if (Math.abs(postRev - preImportSummary.financialTotals.orderRevenue) > 0.01 && postOrders === preImportSummary.counts.orders) {
      discrepancies.push(
        `Order revenue mismatch: source=${preImportSummary.financialTotals.orderRevenue}, mysql=${postRev}`
      );
    }
    if (postUnits < preImportSummary.inventoryTotals.totalPhysicalUnits && Number(prodStats?.cnt || 0) === preImportSummary.counts.products) {
      discrepancies.push(
        `Inventory unit mismatch: source=${preImportSummary.inventoryTotals.totalPhysicalUnits}, mysql=${postUnits}`
      );
    }

    return {
      dryRun: false,
      ok: discrepancies.length === 0,
      sourceProjectId: workingBundle.sourceProjectId || 'gen-lang-client-0339811319',
      sourceDatabaseId: workingBundle.sourceDatabaseId || 'ai-studio-1f969c08-a0e2-4173-8f76-9c7bd31e5d79',
      preImportSummary,
      postImportSummary: {
        ...preImportSummary,
        counts: {
          ...preImportSummary.counts,
          orders: postOrders,
          products: Number(prodStats?.cnt || 0),
          expenses: Number(expStats?.cnt || 0),
        },
        financialTotals: {
          orderRevenue: postRev,
          orderCogs: postCogs,
          expenseTotal: postExp,
        },
        inventoryTotals: {
          ...preImportSummary.inventoryTotals,
          totalPhysicalUnits: postUnits,
        },
      },
      reconciliationMatched: discrepancies.length === 0,
      discrepancies,
      migratedMediaCount,
      fsAssetWarnings,
    };
  } catch (err) {
    return {
      dryRun: false,
      ok: false,
      sourceProjectId: workingBundle.sourceProjectId || 'gen-lang-client-0339811319',
      sourceDatabaseId: workingBundle.sourceDatabaseId || 'ai-studio-1f969c08-a0e2-4173-8f76-9c7bd31e5d79',
      preImportSummary,
      reconciliationMatched: false,
      discrepancies: [],
      migratedMediaCount,
      fsAssetWarnings,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Signs a Google Service Account JWT & fetches an OAuth access token using Node built-in crypto (zero extra deps).
 */
export async function getGoogleAccessTokenFromServiceAccount(serviceAccountPath: string): Promise<string> {
  const abs = path.resolve(serviceAccountPath);
  const raw = JSON.parse(fs.readFileSync(abs, 'utf8')) as {
    client_email: string;
    private_key: string;
    token_uri?: string;
  };
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: raw.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: raw.token_uri || 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    })
  ).toString('base64url');
  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  const signature = signer.sign(raw.private_key).toString('base64url');
  const jwt = `${signingInput}.${signature}`;

  const resp = await fetch(raw.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!resp.ok) {
    throw new Error(`Service account OAuth token exchange failed (HTTP ${resp.status})`);
  }
  const data = (await resp.json()) as { access_token?: string };
  if (!data.access_token) throw new Error('No access_token returned by Google OAuth.');
  return data.access_token;
}

function decodeFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return null;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) return (val.arrayValue.values || []).map(decodeFirestoreValue);
  if ('mapValue' in val) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export async function exportFirestoreCollectionWithToken(params: {
  projectId: string;
  databaseId: string;
  collectionName: string;
  accessToken: string;
}): Promise<Array<Record<string, any>>> {
  const docs: Array<Record<string, any>> = [];
  let pageToken = '';
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    params.projectId
  )}/databases/${encodeURIComponent(params.databaseId)}/documents/${encodeURIComponent(
    params.collectionName
  )}`;

  do {
    const url = `${base}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    });
    if (!resp.ok) {
      throw new Error(`Firestore export failed for ${params.collectionName}: HTTP ${resp.status}`);
    }
    const payload = (await resp.json()) as {
      documents?: Array<{ name: string; fields?: Record<string, any> }>;
      nextPageToken?: string;
    };
    for (const doc of payload.documents || []) {
      const id = doc.name.split('/').pop() || '';
      const mapped: Record<string, any> = { id };
      for (const [k, v] of Object.entries(doc.fields || {})) {
        mapped[k] = decodeFirestoreValue(v);
      }
      docs.push(mapped);
    }
    pageToken = payload.nextPageToken || '';
  } while (pageToken);

  return docs;
}
