# ORLIVA (অরলিভা) — Backup, Migration & Disaster Recovery Guide

Follow this procedure before PutulHost updates, server moves, or database imports so zero products, orders, inventory ledgers, financial records, customer accounts, or media files are ever lost.

---

## 1. What Must Be Backed Up

| Store | Contents | Recommended Frequency |
| --- | --- | --- |
| **MySQL / MariaDB Database** (`DB_NAME`) | All 37 tables (`users`, `admins`, `products`, `product_costing`, `inventory`, `stock_movements`, `orders`, `order_items`, `sales_financial_records`, `payments`, `manual_payment_submissions`, `payment_verifications`, `expenses`, `suppliers`, `coupons`, `authenticity_serials`, `website_settings`, `homepage_campaigns`, `landing_pages`, `auth_sessions`, `two_factor_auth`, `audit_logs`, etc.) | Daily + before updates |
| **Persistent Disk Data (`$ORLIVA_DATA_DIR`)** | Public storefront media (`public/{products,categories,branding,favicon,hero,banners,campaigns,landing,videos}/`), private customer payment proofs (`private/payment-proofs/`), rotating logs (`logs/`), and encrypted vaults (`*.enc.json`, `.gemini_master.key`, `.telegram_master.key`) | Daily encrypted off-server archive |
| **Environment Secrets (`.env`)** | `DB_PASSWORD`, `SESSION_SECRET`, `SECURITY_ENCRYPTION_KEY`, `PAYMENT_CANCEL_TOKEN_SECRET`, `INTEGRATIONS_MASTER_KEY`, optional `GEMINI_API_KEY` / `GEMINI_CONFIG_ENCRYPTION_KEY` / `TELEGRAM_BOT_TOKEN` | Secure offline password-manager backup |

---

## 2. In-App Super Admin Backup & Restore Center

Sign in as **Super Admin** at `/orliva-jisan` → **Settings → Backup & Restore** to access all 7 controls:

1. **Export Full Database Backup (JSON)** (`GET /api/admin/backup/export?format=json`) — Exports a clean, portable JSON bundle of all business tables, storefront settings, campaigns, inventory, and financial records.
2. **Export Full Database Backup (SQL)** (`GET /api/admin/backup/export?format=sql`) — Downloads an idempotent SQL dump of the database for direct phpMyAdmin / CLI recovery.
3. **Download Storefront Media Archive (ZIP)** (`GET /api/admin/backup/media-zip`) — Packages uploaded storefront media files from `${ORLIVA_DATA_DIR}/public/`.
4. **Download Clean Source ZIP** (`GET /api/admin/export-deploy-zip`) — Generates a secret-free code package (automatically excludes `.env`, keys, `node_modules`, `.git`, `.tar.gz`, `uploads/`, and encrypted vaults).
5. **Restore Database Backup (Dry-Run Validation)** (`POST /api/admin/backup/restore` with `dryRun: true`) — Parses and reconciles entity counts, revenue, COGS, expenses, and physical inventory units without modifying any rows.
6. **Restore Database Backup (Execute)** (`POST /api/admin/backup/restore` with `dryRun: false`) — Protected by a strict typed **`"CONFIRM RESTORE"`** modal confirmation; executes an atomic transaction with `reconcileTotals` verification.
7. **Import Migrated Firestore Snapshot** — Imports an exported legacy Firestore JSON bundle cleanly into MySQL with inline/base64 media extraction to `${ORLIVA_DATA_DIR}/public/`.

---

## 3. Automated cPanel / SSH Backup & Restore Commands

### A. Export MySQL + `$ORLIVA_DATA_DIR` + `.env`
```bash
DATA_DIR="${ORLIVA_DATA_DIR:-/home/YOUR_CPANEL_USER/orliva-data}"
APP_DIR="/home/YOUR_CPANEL_USER/orliva"
STAMP="$(date +%Y-%m-%d_%H%M)"
mkdir -p "/home/YOUR_CPANEL_USER/backups"

# 1. Logical MySQL dump (UTF-8mb4 safe, single transaction)
mysqldump --single-transaction --default-character-set=utf8mb4 \
  -u "$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" > "/tmp/orliva-db-${STAMP}.sql"

# 2. Bundle SQL dump + persistent media/proofs + .env encrypted with AES-256
tar -czf "/tmp/orliva-full-${STAMP}.tar.gz" \
  -C /tmp "orliva-db-${STAMP}.sql" \
  -C "$(dirname "$DATA_DIR")" "$(basename "$DATA_DIR")" \
  -C "$APP_DIR" .env

gpg --symmetric --cipher-algo AES256 \
  -o "/home/YOUR_CPANEL_USER/backups/orliva-full-${STAMP}.tar.gz.gpg" \
  "/tmp/orliva-full-${STAMP}.tar.gz"

rm -f "/tmp/orliva-db-${STAMP}.sql" "/tmp/orliva-full-${STAMP}.tar.gz"
```

### B. Restore on PutulHost or a New Linux Host
```bash
gpg --decrypt orliva-full-YYYY-MM-DD_HHMM.tar.gz.gpg | tar -xzf - -C /tmp/orliva-restore
mysql --default-character-set=utf8mb4 -u "$DB_USER" -p "$DB_NAME" < /tmp/orliva-restore/orliva-db-YYYY-MM-DD_HHMM.sql
cp -a /tmp/orliva-restore/orliva-data/. "$ORLIVA_DATA_DIR/"
cp /tmp/orliva-restore/.env /home/YOUR_CPANEL_USER/orliva/.env

chmod 600 /home/YOUR_CPANEL_USER/orliva/.env
chmod 750 "$ORLIVA_DATA_DIR"
chmod 700 "$ORLIVA_DATA_DIR/private" "$ORLIVA_DATA_DIR/private/payment-proofs" 2>/dev/null || true
```
Restart the app via **cPanel → Setup Node.js App → Restart** (or `touch /home/YOUR_CPANEL_USER/orliva/tmp/restart.txt`) and verify:
- `GET /api/health` → `200 OK`
- `GET /api/runtime/config` → `"dataProvider":"mysql"`
- Unauthenticated `GET /api/manual-payments/proofs/<filename>` → `401`
- Super Admin sign-in, 2FA, order history, and product images render cleanly.
