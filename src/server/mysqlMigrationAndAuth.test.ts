import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { Request } from 'express';
import {
  computeTotpCode,
  generateTotpSecret,
  verifyTotpCode,
} from './adminSecurityService.ts';
import {
  decryptSmallPayload,
  encryptSmallPayload,
  hashPasswordScrypt,
  verifyCsrfForSession,
  verifyPasswordScrypt,
  type MysqlAuthenticatedUser,
} from './authService.ts';
import { PROJECT_ROOT } from './dataDir.ts';
import { collectDeploySourceFiles, isExcludedFromDeployZip } from './deployZipService.ts';
import {
  computeBundleReconciliationSummary,
  migrateInlineMediaInBundle,
  runFirestoreToMysqlImport,
  type FirestoreExportBundle,
} from './migrationService.ts';
import { splitSqlStatements } from './mysqlDb.ts';

// Valid 1x1 transparent PNG bytes for realistic magic-byte validation during media migration tests
const TINY_VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('1. database/schema.sql parses cleanly, defines all 37 tables, uses DECIMAL(12,2) and utf8mb4_unicode_ci', () => {
  const schemaPath = path.resolve(PROJECT_ROOT, 'database/schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  const statements = splitSqlStatements(schemaSql);

  assert.ok(statements.length >= 39, `Expected >= 39 SQL statements, found ${statements.length}`);

  const createTableStmts = statements.filter((s) => /^CREATE\s+TABLE\s+/i.test(s));
  assert.equal(createTableStmts.length, 38, 'Expected all 38 CREATE TABLE statements in database/schema.sql');

  const tableNames = createTableStmts.map((stmt) => {
    const match = stmt.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?([a-zA-Z0-9_]+)`?/i);
    return match ? match[1] : '';
  });

  for (const required of [
    'schema_migrations',
    'users',
    'admins',
    'customer_addresses',
    'categories',
    'suppliers',
    'products',
    'product_variants',
    'product_costing',
    'inventory',
    'stock_movements',
    'purchase_orders',
    'purchase_order_items',
    'coupons',
    'shipping_settings',
    'orders',
    'order_items',
    'payments',
    'manual_payment_submissions',
    'payment_verifications',
    'return_requests',
    'authenticity_serials',
    'expenses',
    'sales_financial_records',
    'website_settings',
    'homepage_campaigns',
    'landing_pages',
    'media_assets',
    'courier_integrations',
    'notifications',
    'reviews',
    'newsletter_subscribers',
    'audit_logs',
    'login_history',
    'auth_sessions',
    'password_reset_tokens',
    'two_factor_auth',
    'app_secrets_config',
  ]) {
    assert.ok(tableNames.includes(required), `Missing required table ${required}`);
  }

  for (const stmt of createTableStmts) {
    assert.match(stmt, /ENGINE=InnoDB/i);
    assert.match(stmt, /CHARSET=utf8mb4/i);
    assert.match(stmt, /COLLATE=utf8mb4_unicode_ci/i);
  }

  // Monetary precision checks
  const productsTable = createTableStmts.find((s) => /CREATE TABLE.*`products`/i.test(s)) || '';
  const ordersTable = createTableStmts.find((s) => /CREATE TABLE.*`orders`/i.test(s)) || '';
  const expensesTable = createTableStmts.find((s) => /CREATE TABLE.*`expenses`/i.test(s)) || '';
  assert.match(productsTable, /`selling_price`\s+DECIMAL\(12,2\)/i);
  assert.match(ordersTable, /`total_amount`\s+DECIMAL\(12,2\)/i);
  assert.match(expensesTable, /`amount`\s+DECIMAL\(12,2\)/i);
});

test('2. hashPasswordScrypt and verifyPasswordScrypt generate unique salts and validate securely', async () => {
  const pw = 'OrlivaSuperSecret!2026';
  const a = await hashPasswordScrypt(pw);
  const b = await hashPasswordScrypt(pw);

  assert.notEqual(a.salt, b.salt, 'Salts must be unique per hash');
  assert.notEqual(a.hash, b.hash, 'Derived hashes with unique salts must differ');
  assert.equal(a.hash.length, 128, '64-byte scrypt hash should be 128 hex chars');

  assert.equal(await verifyPasswordScrypt(pw, a.salt, a.hash), true);
  assert.equal(await verifyPasswordScrypt('WrongPassword!2026', a.salt, a.hash), false);
  assert.equal(await verifyPasswordScrypt(pw, a.salt, 'not-valid-hex'), false);
  assert.equal(await verifyPasswordScrypt('', a.salt, a.hash), false);
});

test('3. AES-256-GCM TOTP envelope encryption and TOTP verification with replay defense', () => {
  const prevSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  try {
    const secret = generateTotpSecret();
    assert.ok(secret.length >= 16);

    const encrypted = encryptSmallPayload(secret);
    assert.ok(!encrypted.includes(secret), 'Ciphertext envelope must never contain plaintext secret');
    const decrypted = decryptSmallPayload(encrypted);
    assert.equal(decrypted, secret);
    assert.equal(decryptSmallPayload('{"v":1,"iv":"bad","tag":"bad","ct":"bad"}'), null);

    const fixedNowMs = 1_770_000_000_000;
    const step = Math.floor(fixedNowMs / 1000 / 30);
    const validCode = computeTotpCode(secret, step);

    const first = verifyTotpCode(secret, validCode, fixedNowMs);
    assert.equal(first.valid, true);
    assert.equal(first.matchedStep, step);

    // Replay with the same step must be rejected
    const replay = verifyTotpCode(secret, validCode, fixedNowMs, first.matchedStep);
    assert.equal(replay.valid, false);
    assert.equal(replay.replayed, true);

    const invalid = verifyTotpCode(secret, '000000', fixedNowMs);
    if (validCode !== '000000') {
      assert.equal(invalid.valid, false);
    }
  } finally {
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
  }
});

test('4. verifyCsrfForSession enforces double-submit header + cookie token on mutations', () => {
  const user: MysqlAuthenticatedUser = {
    id: 'adm-1',
    email: 'admin@orliva.example',
    fullName: 'Admin',
    phone: '',
    userType: 'staff',
    emailVerified: true,
    adminRole: 'super_admin',
    adminActive: true,
    twoFactorEnabled: false,
    twoFactorVerified: true,
    sessionId: 'sess-1',
    csrfToken: 'csrf_token_alpha_1234567890',
  };

  const makeReq = (method: string, headerToken?: string, cookieToken?: string): Request =>
    ({
      method,
      headers: {
        ...(headerToken ? { 'x-csrf-token': headerToken } : {}),
        ...(cookieToken ? { cookie: `orliva_csrf=${encodeURIComponent(cookieToken)}` } : {}),
      },
    }) as unknown as Request;

  // Safe methods always allowed
  assert.equal(verifyCsrfForSession(makeReq('GET'), user), true);

  // Matching header + cookie + session token succeeds
  assert.equal(verifyCsrfForSession(makeReq('POST', user.csrfToken, user.csrfToken), user), true);

  // Missing or mismatched tokens fail
  assert.equal(verifyCsrfForSession(makeReq('POST', undefined, user.csrfToken), user), false);
  assert.equal(verifyCsrfForSession(makeReq('POST', user.csrfToken, undefined), user), false);
  assert.equal(verifyCsrfForSession(makeReq('DELETE', 'wrong_token', user.csrfToken), user), false);
  assert.equal(verifyCsrfForSession(makeReq('PUT', 'wrong_token', 'wrong_token'), user), false);
});

test('5. Migration dry-run reconciliation and inline data:image extraction to temporary ORLIVA_DATA_DIR', async () => {
  const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orliva-mig-test-'));
  const prevDataDir = process.env.ORLIVA_DATA_DIR;
  process.env.ORLIVA_DATA_DIR = tempDataDir;

  try {
    const sampleBundle: FirestoreExportBundle = {
      exportedAt: '2026-12-17T00:00:00.000Z',
      sourceProjectId: 'gen-lang-client-0339811319',
      sourceDatabaseId: 'ai-studio-1f969c08-a0e2-4173-8f76-9c7bd31e5d79',
      collections: {
        admins: [
          { id: 'v1mlTpTd6wWZdKgYtHUOjq85mFq1', email: 'rothykhan001@gmail.com', role: 'super_admin', active: true },
        ],
        customers: [{ id: 'cust-1', fullName: 'রুবাইয়া ইসলাম', email: 'rubaiya@example.com' }],
        categories: [
          {
            id: 'cat-skincare',
            name: 'Skincare',
            imageUrl: `data:image/png;base64,${TINY_VALID_PNG_BASE64}`,
          },
        ],
        products: [
          {
            id: 'prod-1',
            sku: 'ORL-001',
            name: 'ORLIVA Saffron Serum',
            nameBn: 'অরলিভা জাফরান সিরাম',
            sellingPrice: 1250,
            currentStock: 18,
            imageUrl: `data:image/png;base64,${TINY_VALID_PNG_BASE64}`,
            gallery: ['fs-asset://legacy-product-thumb.webp'],
          },
        ],
        orders: [
          {
            id: 'ord-1',
            orderNumber: 'ORL-10001',
            customerName: 'Rubaiya',
            phone: '01711112222',
            totalAmount: 1320,
            cogsTotal: 600,
            items: [{ productId: 'prod-1', quantity: 1, unitPrice: 1250, lineTotal: 1250 }],
          },
        ],
        expenses: [{ id: 'exp-1', title: 'Packaging Boxes', amount: 450.5 }],
        stockMovements: [{ id: 'sm-1', productId: 'prod-1', quantityDelta: 18 }],
      },
    };

    const summary = computeBundleReconciliationSummary(sampleBundle);
    assert.equal(summary.counts.admins, 1);
    assert.equal(summary.counts.products, 1);
    assert.equal(summary.counts.orders, 1);
    assert.equal(summary.financialTotals.orderRevenue, 1320);
    assert.equal(summary.financialTotals.orderCogs, 600);
    assert.equal(summary.financialTotals.expenseTotal, 450.5);
    assert.equal(summary.inventoryTotals.totalPhysicalUnits, 18);
    assert.equal(summary.mediaReferences.dataUriCount, 2);
    assert.equal(summary.mediaReferences.fsAssetCount, 1);

    const dryRunReport = await runFirestoreToMysqlImport({
      bundle: sampleBundle,
      dryRun: true,
    });
    assert.equal(dryRunReport.dryRun, true);
    assert.equal(dryRunReport.ok, true);
    assert.equal(dryRunReport.reconciliationMatched, true);
    assert.equal(dryRunReport.discrepancies.length, 0);

    const mediaRes = migrateInlineMediaInBundle(sampleBundle);
    assert.equal(mediaRes.migratedFiles, 2);
    assert.deepEqual(mediaRes.fsAssetsFlagged, ['fs-asset://legacy-product-thumb.webp']);

    const migratedProdUrl = mediaRes.bundle.collections.products?.[0]?.imageUrl || '';
    const migratedCatUrl = mediaRes.bundle.collections.categories?.[0]?.imageUrl || '';
    assert.ok(migratedProdUrl.startsWith('/api/media/public/products/'));
    assert.ok(migratedCatUrl.startsWith('/api/media/public/categories/'));

    const prodFilename = migratedProdUrl.split('/').pop()!;
    const catFilename = migratedCatUrl.split('/').pop()!;
    assert.equal(fs.existsSync(path.join(tempDataDir, 'public', 'products', prodFilename)), true);
    assert.equal(fs.existsSync(path.join(tempDataDir, 'public', 'categories', catFilename)), true);
  } finally {
    if (prevDataDir === undefined) delete process.env.ORLIVA_DATA_DIR;
    else process.env.ORLIVA_DATA_DIR = prevDataDir;
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
});

test('6. collectDeploySourceFiles includes MySQL schema/docs and strictly excludes secrets & runtime artifacts', () => {
  const files = collectDeploySourceFiles(PROJECT_ROOT);

  // Must include required MySQL, cPanel & build files
  for (const required of [
    'database/schema.sql',
    'database/migrations/001_initial_schema.sql',
    'CPANEL_SETUP.md',
    'DATABASE_MIGRATION.md',
    'BACKUP_AND_RESTORE.md',
    'DEPLOYMENT.md',
    'SECURITY.md',
    '.env.example',
    'app.cjs',
    'server.ts',
    'package.json',
  ]) {
    assert.ok(files.includes(required), `Deploy ZIP missing required file: ${required}`);
  }

  // Must never include secrets, node_modules, uploads, tarballs, or keys
  for (const f of files) {
    assert.equal(f.startsWith('node_modules/'), false, `Unexpected node_modules file: ${f}`);
    assert.equal(f.startsWith('uploads/'), false, `Unexpected uploads file: ${f}`);
    assert.equal(f.startsWith('.git/'), false, `Unexpected .git file: ${f}`);
    assert.equal(f === '.env', false, 'Unexpected .env file');
    assert.equal(f.endsWith('.enc.json'), false, `Unexpected vault file: ${f}`);
    assert.equal(f.endsWith('.key'), false, `Unexpected key file: ${f}`);
    assert.equal(f.endsWith('.tar.gz'), false, `Unexpected tarball file: ${f}`);
  }

  // Explicit exclusion rules check
  assert.equal(isExcludedFromDeployZip('.env'), true);
  assert.equal(isExcludedFromDeployZip('.env.production'), true);
  assert.equal(isExcludedFromDeployZip('.env.example'), false);
  assert.equal(isExcludedFromDeployZip('tmp-backup.json'), true);
  assert.equal(isExcludedFromDeployZip('orliva-pre-mysql-checkpoint.tar.gz'), true);
  assert.equal(isExcludedFromDeployZip('backup.backup.sql'), true);
  assert.equal(isExcludedFromDeployZip('server/data/orders.json'), true);
  assert.equal(isExcludedFromDeployZip('storage/file.jpg'), true);
  assert.equal(isExcludedFromDeployZip('firebase-adminsdk-xyz.json'), true);
  assert.equal(isExcludedFromDeployZip('database/schema.sql'), false);
});
