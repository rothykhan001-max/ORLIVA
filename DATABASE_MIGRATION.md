# ORLIVA (অরলিভা) — Firebase Firestore to MySQL/MariaDB Migration Plan

This document is the authoritative migration specification for transitioning **ORLIVA – অরলিভা** from Firebase Auth & Firestore (`gen-lang-client-0339811319` / database `ai-studio-1f969c08-a0e2-4173-8f76-9c7bd31e5d79`) to an **independent Node.js + MySQL/MariaDB architecture** hosted on **PutulHost PRO 5GB cPanel Node.js Hosting**.

> **Zero-Data-Loss Policy:** Live Firebase project data (`gen-lang-client-0339811319`) is treated as read-only source data during migration. Nothing is deleted or modified in Firebase, and live cutover happens **only after** MySQL import reconciliation, media migration, and end-to-end verification pass.

---

## 1. Pre-Change Source Checkpoint
- **Checkpoint Archive:** `orliva-pre-mysql-checkpoint.tar.gz` (stored outside web root in artifact directory; excludes `node_modules`, `.git`, `dist`, `uploads`, `.aistudio`).
- **Dual-Mode Architecture During Transition:**
  - `DATA_PROVIDER=auto` (default): Automatically activates independent MySQL + Session Auth mode whenever `DB_HOST`, `DB_NAME`, and `DB_USER` are configured and reachable; otherwise preserves legacy Firebase mode cleanly so preview/staging environments keep working safely.
  - `DATA_PROVIDER=mysql`: Strictly enforces independent MySQL + local session authentication with zero runtime dependency on Firebase/Google services.

---

## 2. Firestore Collection → MySQL Table Mapping

| Firestore Source Collection / File Store | Target MySQL Table(s) | Key Preservation & Integrity Rules |
|---|---|---|
| Firebase Auth users + `/customers` | `users`, `customer_addresses` | Preserves original `uid` / ID; sets `password_claim_required = 1` for Firebase users without local scrypt hashes (no hardcoded/invented passwords) |
| `/admins/{uid}` | `admins` (FK → `users.id`) | Preserves UID, email, displayName, `role` (`super_admin`, `order_manager`, `inventory_manager`, `accountant`, `customer_support`), `active` status |
| `/categories` / `categories.json` | `categories` | Preserves category ID, slug uniqueness, image URL, subcategories JSON, homepage visibility, display order |
| `/suppliers` | `suppliers` | Preserves supplier ID, outstanding balances (`DECIMAL(12,2)`), totals |
| `/products` | `products`, `product_variants` | Preserves ID, SKU (unique), barcode, regular/selling/discount prices (`DECIMAL(12,2)`), current physical stock, multilingual EN/BN content, AI research metadata JSON |
| `/product_costing` | `product_costing` (FK → `products.id`) | Kept strictly staff-only; NEVER exposed in public storefront APIs |
| `/products.currentStock` | `inventory` + `products.current_stock` | Reconciled 1:1 with `products.current_stock` and latest stock ledger balance |
| `/stockMovements` | `stock_movements` | Immutable ledger (`stock_in`, `order_deduction`, `cancel_restore`, `return_restore`, `adjustment`), batch numbers, purchase costs |
| `/purchaseOrders` | `purchase_orders`, `purchase_order_items` | Preserves supplier purchase history, paid/due amounts (`DECIMAL(12,2)`) |
| `/coupons` | `coupons` | Preserves unique uppercase code, discount type/value, minOrderAmount, atomic `usage_count` |
| `/orders` | `orders`, `order_items` | Preserves ID, unique `order_number`, customer snapshot, status, coupon discount, delivery charge, total (`DECIMAL(12,2)`), `cogs_total`, itemized COGS & quantities |
| `/payment_transactions` & `/payments` | `payments` | Preserves paymentId, merchantInvoice, gateway/method, requested vs verified amount (`DECIMAL(12,2)`), verification logs JSON |
| `/payment_submissions` & `/payment_verifications` | `manual_payment_submissions`, `payment_verifications` | Preserves manual bKash/Nagad TrxID submissions, private proof path (`ORLIVA_DATA_DIR`), verifier decision history |
| `/verificationCodes` | `authenticity_serials` | Unique serial verification codes, batch numbers, scan counts, suspicious flags |
| `/expenses` | `expenses` | Preserves category, finalized flag, amount (`DECIMAL(12,2)`), expense date |
| Derived Order Revenue & COGS / Settlement Ledger | `sales_financial_records` | Consolidated per-order financial record for fast indexed accounting reports |
| `/storeSettings/default` | `website_settings`, `shipping_settings` | Preserves logo, favicon, hero slides/video/offers, social links, SEO, contacts, FAQs, policies, delivery charges, `aiFeaturesEnabled` |
| `/homepagePromoSlots/*` & `/homepageCampaigns/*` | `homepage_campaigns` | Preserves `campaign_01`, `campaign_02`, `campaign_03` slots + hero promotional campaigns & published snapshots |
| `/landingPages/*` | `landing_pages` | Preserves draft & published campaign landing page JSON |
| `/payment_settings/*` & courier operational settings | `courier_integrations` & `app_secrets_config` | Preserves courier preferences & manual bKash/Nagad receiving settings |
| Disk / `fs-asset://*` / `data:image/*` references | `media_assets` + `${ORLIVA_DATA_DIR}/public/*` | Decodes base64/`fs-asset` data to clean WebP/image files under `ORLIVA_DATA_DIR` and rewrites broken URLs |
| `/reviews` | `reviews` | Preserves product reviews & approval state |
| `/returnRequests` | `return_requests` | Preserves return/exchange requests |
| `/newsletterSubscribers` | `newsletter_subscribers` | Preserves unique subscriber emails |
| `/auditLogs` | `audit_logs` | Immutable staff audit trail |
| `admin_sessions.json`, `login_history.json`, `admin_security_vault.enc.json` | `auth_sessions`, `login_history`, `two_factor_auth`, `password_reset_tokens` | Independent cookie/session store, encrypted TOTP 2FA secrets + scrypt recovery codes, hashed reset tokens |
| `/notifications` / prefs | `notifications` | Preserves admin notification feed & delivery status |

---

## 3. Data Integrity, Financial & Inventory Reconciliation Rules
1. **Duplicate Prevention:** Every imported record uses idempotent `INSERT ... ON DUPLICATE KEY UPDATE` keyed by primary ID and unique business keys (`sku`, `order_number`, `code`), ensuring re-running imports never duplicates orders, stock deductions, or products.
2. **Financial Totals Verification:** After import, the migration tool compares:
   - Total Order Count (`sourceCount === targetCount`)
   - Total Order Revenue (`SUM(total_amount)`) within `0.00 BDT` variance
   - Total Order COGS (`SUM(cogs_total)`) within `0.00 BDT` variance
   - Total Expenses (`SUM(amount)`) within `0.00 BDT` variance
   - Total Physical Inventory Units (`SUM(current_stock)`) exact match
3. **Zero Truncation & Encoding Safety:** All tables use `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci` to preserve full Bengali (অরলিভা) Unicode text, emojis, and rich descriptions without truncation.

---

## 4. Dry-Run, Import Execution & Rollback Workflow

### Step A — Provision MySQL Schema (cPanel phpMyAdmin or SSH)
1. Create database & dedicated MySQL user in **cPanel → MySQL Databases**, grant **ALL PRIVILEGES**.
2. Import `/database/schema.sql` via **phpMyAdmin → Import** OR run via SSH:
   ```bash
   mysql -u YOUR_DB_USER -p YOUR_DB_NAME < database/schema.sql
   ```
   *(Or let the built-in migration runner apply `database/migrations/` on boot/CLI.)*

### Step B — Export Firestore Snapshot & Run Dry-Run Validation
Export using an authorized Firebase Admin / Service Account JSON (`FIREBASE_SERVICE_ACCOUNT_PATH` — **NEVER commit inside git or public folders**) or an exported JSON backup:
```bash
# 1. Dry-run export + validation (reads Firestore/backup, writes ZERO rows to MySQL)
npx tsx scripts/migrate-firestore-to-mysql.ts --dry-run --export-file ./tmp-firestore-export.json
```
Review the generated reconciliation summary (`recordCounts`, `financialTotals`, `inventoryTotals`, `mediaWarnings`).

### Step C — Execute Transactional MySQL Import & Media Migration
```bash
# 2. Import validated snapshot into MySQL + extract inline/fs-asset media to ORLIVA_DATA_DIR/public
npx tsx scripts/migrate-firestore-to-mysql.ts --import --input ./tmp-firestore-export.json --migrate-media
```
Verify exit code `0` and matching `preImportTotals === postImportTotals` report.

### Step D — First-Time Independent Super Admin Claim
Because Firebase passwords and Google OAuth credentials are not exported in plaintext:
1. Open `/orliva-jisan/login` on the independent MySQL deployment (or call `POST /api/auth/admin/bootstrap-claim` once).
2. If no local password is set yet for the migrated Super Admin (`rothykhan001@gmail.com`), use the one-time **Super Admin Bootstrap Claim** form (guarded by a server-side bootstrap token or allowed strictly once when zero admins have a password hash configured) to set a strong independent password and re-verify TOTP 2FA.
3. For migrated customer accounts (`password_claim_required = 1`), customers simply click **Claim Account / Reset Password** to receive a single-use cryptographic reset token and set their independent password.

### Step E — Rollback Procedure
If any issue occurs during verification before DNS/domain cutover:
1. Keep DNS / storefront pointed at existing setup (Firebase data remains completely untouched).
2. If you need to reset a partial staging import into an empty target MySQL DB, use the generated rollback manifest or drop/re-import the staging MySQL schema safely without touching Firebase.
3. Once verified in staging (`mysql_compat_ok`, login, checkout, order cancellation, payment verification, media upload, CMS save all pass), switch `DATA_PROVIDER=mysql` in production `.env` and restart the Node.js App in cPanel.
