#!/usr/bin/env tsx
/**
 * ORLIVA CLI Migration Tool — Firestore -> MySQL/MariaDB
 * Usage:
 *   npx tsx scripts/migrate-firestore-to-mysql.ts --dry-run --input ./backup.json
 *   npx tsx scripts/migrate-firestore-to-mysql.ts --import --input ./backup.json --migrate-media
 *   npx tsx scripts/migrate-firestore-to-mysql.ts --export-only --service-account /path/to/sa.json --output ./firestore-export.json
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import {
  exportFirestoreCollectionWithToken,
  getGoogleAccessTokenFromServiceAccount,
  runFirestoreToMysqlImport,
  type FirestoreExportBundle,
} from '../src/server/migrationService.ts';
import { closeMysqlPool, runMysqlSchemaMigrations } from '../src/server/mysqlDb.ts';

const args = process.argv.slice(2);
const hasFlag = (flag: string) => args.includes(flag);
const getArg = (flag: string): string => {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : '';
};

async function main() {
  const dryRun = hasFlag('--dry-run');
  const doImport = hasFlag('--import');
  const exportOnly = hasFlag('--export-only');
  const migrateMedia = hasFlag('--migrate-media');
  const inputPath = getArg('--input');
  const outputPath = getArg('--output');
  const saPath = getArg('--service-account') || process.env.FIREBASE_SERVICE_ACCOUNT_PATH || '';

  const projectId = process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0339811319';
  const databaseId = process.env.FIREBASE_DATABASE_ID || 'ai-studio-1f969c08-a0e2-4173-8f76-9c7bd31e5d79';

  let bundle: FirestoreExportBundle | null = null;

  if (inputPath) {
    const raw = JSON.parse(fs.readFileSync(path.resolve(inputPath), 'utf8'));
    // Support both raw export bundle and Admin JSON backup formats cleanly
    bundle = raw.collections
      ? (raw as FirestoreExportBundle)
      : {
          exportedAt: raw.exportedAt || new Date().toISOString(),
          sourceProjectId: projectId,
          sourceDatabaseId: databaseId,
          collections: {
            categories: raw.data?.categories || raw.categories || [],
            products: raw.data?.products || raw.products || [],
            coupons: raw.data?.coupons || raw.coupons || [],
            suppliers: raw.data?.suppliers || raw.suppliers || [],
            orders: raw.data?.orders || raw.orders || [],
            customers: raw.data?.customers || raw.customers || [],
            expenses: raw.data?.expenses || raw.expenses || [],
            stockMovements: raw.data?.stockMovements || raw.stockMovements || [],
            verificationCodes: raw.data?.verificationCodes || raw.verificationCodes || [],
            storeSettings: raw.data?.storeSettings || raw.storeSettings ? [raw.data?.storeSettings || raw.storeSettings] : [],
            admins: raw.data?.admins || raw.admins || [],
          },
        };
  } else if (saPath) {
    console.log(`Authenticating with Google Service Account (${saPath})...`);
    const token = await getGoogleAccessTokenFromServiceAccount(saPath);
    const collectionNames = [
      'admins',
      'customers',
      'categories',
      'suppliers',
      'products',
      'product_costing',
      'stockMovements',
      'purchaseOrders',
      'coupons',
      'orders',
      'payment_transactions',
      'payment_submissions',
      'payment_verifications',
      'verificationCodes',
      'expenses',
      'storeSettings',
      'homepagePromoSlots',
      'homepageCampaigns',
      'landingPages',
      'reviews',
      'returnRequests',
      'newsletterSubscribers',
      'auditLogs',
    ] as const;

    const collections: Record<string, Array<Record<string, any>>> = {};
    for (const col of collectionNames) {
      try {
        collections[col] = await exportFirestoreCollectionWithToken({
          projectId,
          databaseId,
          collectionName: col,
          accessToken: token,
        });
        console.log(`  Exported ${col}: ${collections[col].length} records`);
      } catch (err) {
        console.warn(`  Warning exporting ${col}:`, err instanceof Error ? err.message : err);
        collections[col] = [];
      }
    }

    bundle = {
      exportedAt: new Date().toISOString(),
      sourceProjectId: projectId,
      sourceDatabaseId: databaseId,
      collections: collections as FirestoreExportBundle['collections'],
    };

    if (outputPath) {
      fs.writeFileSync(path.resolve(outputPath), JSON.stringify(bundle, null, 2), 'utf8');
      console.log(`Saved Firestore export bundle to ${outputPath}`);
    }
  } else {
    console.error('Provide either --input <file.json> or --service-account <sa.json>');
    process.exit(1);
  }

  if (exportOnly) {
    process.exit(0);
  }

  if (!dryRun && doImport) {
    console.log('Applying MySQL schema migrations...');
    const mig = await runMysqlSchemaMigrations();
    if (!mig.ok) {
      console.error('Schema migration failed:', mig.error);
      process.exit(1);
    }
  }

  const report = await runFirestoreToMysqlImport({
    bundle,
    dryRun: dryRun || !doImport,
    migrateMedia,
  });

  console.log('\n=== ORLIVA MIGRATION RECONCILIATION REPORT ===');
  console.log(JSON.stringify(report, null, 2));

  await closeMysqlPool();
  process.exit(report.ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error('Migration failed:', err);
  await closeMysqlPool();
  process.exit(1);
});
