# ORLIVA (অরলিভা) — PutulHost PRO 5GB & External Node.js Deployment Guide

This guide covers deploying **ORLIVA** as a **fully independent Node.js + MySQL/MariaDB application** on **PutulHost PRO 5GB (cPanel Node.js Hosting)**, Hostinger, or a Linux Node.js VPS—with **no Firebase Hosting, no Google Cloud Run, and zero mandatory runtime cloud dependencies**.

For the cPanel step-by-step walkthrough (MySQL creation, phpMyAdmin import, Node.js Selector, SSL, and bootstrap claim), see **`CPANEL_SETUP.md`**. For Firestore-to-MySQL collection mappings and reconciliation checks, see **`DATABASE_MIGRATION.md`**.

---

## 1. Independent Dual-Mode Architecture (`mysql` & `firebase` fallback)

- **`DATA_PROVIDER=mysql` (Production on PutulHost)**:
  - Runs 100% against your cPanel MySQL/MariaDB database (`mysql2/promise` connection pool) and independent **HttpOnly cookie + CSRF (`orliva_csrf` / `X-CSRF-Token`)** authentication backed by `crypto.scrypt` (`N=16384, r=8, p=1`) password hashes and TOTP 2FA.
  - Authoritative multi-item order creation uses InnoDB row-level locks (`SELECT ... FOR UPDATE`), verified coupon arithmetic, COGS calculation, and stock deduction inside a single ACID transaction, plus automatic stock restoration on cancellation/return.
  - **Optional AI Assistant**: Gemini AI (`GEMINI_API_KEY`) is completely optional and controlled by the Super Admin **Optional Gemini AI Assistant** toggle (`aiFeaturesEnabled` in `website_settings`).
- **`DATA_PROVIDER=auto` (Default)**: Automatically enables independent MySQL mode whenever `DB_HOST`, `DB_NAME`, and `DB_USER` are present; keeps legacy Firebase mode working in sandbox/staging if MySQL env vars are absent.
- **Persistent External Media (`ORLIVA_DATA_DIR`)**:
  - Public storefront media: `${ORLIVA_DATA_DIR}/public/{products,categories,branding,favicon,hero,banners,campaigns,landing,videos}/` served at `GET /api/media/public/:folder/:filename` (supports byte-range video streaming).
  - Private customer payment proofs: `${ORLIVA_DATA_DIR}/private/payment-proofs/` accessible **only** to verified active staff or scoped HMAC preview tokens (`401` when unauthenticated).
- **Compression, Caching & Rotating Logs**: Gzip/Brotli HTTP compression (`compression`), `ETag` static asset caching, and 2 MB × 3 rotating logs inside `${ORLIVA_DATA_DIR}/logs/orliva-app.log` sized safely for 5 GB NVMe limits.

---

## 2. Production Environment Variables (`.env`)

Copy `.env.example` to `.env` inside `/home/YOUR_CPANEL_USER/orliva/.env` (`chmod 600 .env`). Never commit `.env` or share secrets.

| Variable | Required? | Purpose |
| --- | --- | --- |
| `DATA_PROVIDER` | **Yes** | Set to `mysql` for independent PutulHost operation (`auto` also activates MySQL when `DB_*` are set). |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | **Yes** | PutulHost cPanel MySQL/MariaDB host (`127.0.0.1`), port (`3306`), database, user, password. |
| `DB_POOL_LIMIT`, `DB_SSL` | Optional | Pool size (`10` default, clamped 2–25) and TLS flag (`false` for localhost). |
| `NODE_ENV` | **Yes** | `production` (serves compiled Vite bundle `dist/` with SPA fallback and HSTS). |
| `APP_URL` | **Yes** | Public HTTPS URL without trailing slash (e.g. `https://yourdomain.com`). |
| `ORLIVA_DATA_DIR` | **Yes** | Persistent directory outside app code & `public_html` (e.g. `/home/cpaneluser/orliva-data`). |
| `SESSION_SECRET` | **Yes** | 64-hex random secret used for session signing and TOTP encryption. |
| `SECURITY_ENCRYPTION_KEY` | **Yes** | 64-hex random secret for security/vault encryption. |
| `PAYMENT_CANCEL_TOKEN_SECRET` | **Yes** | 64-hex random secret for guest cancel tokens and private proof preview tokens. |
| `INTEGRATIONS_MASTER_KEY` | Recommended | 64-hex random secret for `integrations_vault.enc.json` (falls back to `SECURITY_ENCRYPTION_KEY`). |
| `ADMIN_BOOTSTRAP_TOKEN` | Recommended | One-time secret protecting initial Super Admin claim at `/orliva-jisan`. |
| `GEMINI_API_KEY` | Optional | Server-side Gemini API key if Admin AI content/translation features are enabled. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Optional | Telegram notifications for orders and security events. |
| `PATHAO_*`, `STEADFAST_*`, `REDX_*`, `PAPERFLY_*` | Optional | Leave blank to run courier workflows in simulation mode until live credentials are approved. |
| `BKASH_*`, `NAGAD_*`, `SSLCOMMERZ_*` | Optional | Leave blank until official merchant verification; manual bKash/Nagad and COD Advance work without them. |

Generate strong random keys:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## 3. Standalone Linux VPS Deployment (Ubuntu 22.04 / 24.04 + PM2 + Nginx)

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get update && sudo apt-get install -y nodejs mysql-server nginx certbot python3-certbot-nginx unzip
sudo npm install -g pm2

sudo mkdir -p /var/www/orliva /var/lib/orliva-data/public /var/lib/orliva-data/private/payment-proofs /var/lib/orliva-data/logs
sudo chown -R $USER:$USER /var/www/orliva /var/lib/orliva-data
chmod 750 /var/lib/orliva-data && chmod 700 /var/lib/orliva-data/private /var/lib/orliva-data/private/payment-proofs
```

Extract `ORLIVA_PutulHost_MySQL_Production.zip` into `/var/www/orliva`, create `.env` (`chmod 600`), import `database/schema.sql`, then run:

```bash
cd /var/www/orliva
npm ci
npm run build
node scripts/check-hosting-env.mjs
NODE_ENV=production pm2 start "node app.cjs" --name orliva-store
pm2 save && pm2 startup
```

In Nginx, set `client_max_body_size 55M;` and proxy to `http://127.0.0.1:3000`.

---

## 4. PutulHost Post-Deployment Verification Checklist

Run these checks after starting the cPanel Node.js App:

1. `node scripts/check-hosting-env.mjs` inside SSH shows `Missing Build Artifacts: None (Ready)` and all `DB_*` / encryption secrets `CONFIGURED`.
2. `GET https://yourdomain.com/api/health` returns `200 OK` (`{"ok":true,"service":"orliva-api"}`).
3. `GET https://yourdomain.com/api/runtime/config` returns `"dataProvider":"mysql","authProvider":"mysql_session"`.
4. `GET https://yourdomain.com/api/orders` (unauthenticated) returns `401`.
5. `GET https://yourdomain.com/api/manual-payments/proofs/test.jpg` (unauthenticated) returns `401`.
6. Super Admin claim & login at `/orliva-jisan` succeeds, **Run PutulHost Environment Diagnostics** inside **Admin → Account & Security** passes all checks, and settings/media changes persist across browser refresh and server restart.
