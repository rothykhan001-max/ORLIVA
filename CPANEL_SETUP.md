# ORLIVA (অরলিভা) — PutulHost PRO 5GB cPanel Node.js & MySQL Setup Guide

Complete step-by-step instructions to deploy **ORLIVA** as a 100% independent Node.js + MySQL/MariaDB platform on **PutulHost PRO 5GB** (5 GB NVMe, 2 CPU Cores, 2 GB RAM, cPanel Node.js Version Selector, SSH/Terminal, Custom Domain & SSL)—requiring **zero Firebase or Google Cloud runtime dependencies**.

---

## 1. Create MySQL Database & User in cPanel

1. Log in to **PutulHost cPanel → Databases → MySQL® Databases**.
2. Under **Create New Database**, create `cpaneluser_orliva` (replace `cpaneluser` with your cPanel username).
3. Under **MySQL Users → Add New User**, create `cpaneluser_orliva_usr` with a strong random password.
4. Under **Add User To Database**, select both and grant **ALL PRIVILEGES** (`Make Changes`).

---

## 2. Import the ORLIVA MySQL Schema (`database/schema.sql`)

You can import using **phpMyAdmin** or **cPanel Terminal / SSH**:

- **Option A — phpMyAdmin**:
  1. Open **cPanel → phpMyAdmin** and select `cpaneluser_orliva`.
  2. Click **Import**, choose `database/schema.sql` from the clean source package, leave format as **SQL**, and click **Go**.
- **Option B — SSH / cPanel Terminal**:
  ```bash
  mysql -u cpaneluser_orliva_usr -p cpaneluser_orliva < /home/cpaneluser/orliva/database/schema.sql
  ```

All 37 tables use `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci` (preserving Bengali Unicode text and `DECIMAL(12,2)` monetary precision).

---

## 3. Prepare Persistent Data Directory (`ORLIVA_DATA_DIR`)

Store storefront media, private customer payment proofs, logs, and encrypted vaults **outside** the application folder and **never** inside `public_html`:

```bash
mkdir -p /home/cpaneluser/orliva-data/public/{products,categories,branding,favicon,hero,banners,campaigns,landing,videos}
mkdir -p /home/cpaneluser/orliva-data/private/payment-proofs
mkdir -p /home/cpaneluser/orliva-data/logs
chmod 750 /home/cpaneluser/orliva-data
chmod 700 /home/cpaneluser/orliva-data/private /home/cpaneluser/orliva-data/private/payment-proofs
```

---

## 4. Upload & Extract the Clean Production Package

1. Create `/home/cpaneluser/orliva` (outside `public_html`).
2. Upload `ORLIVA_PutulHost_MySQL_Production.zip` into `/home/cpaneluser/orliva` via **cPanel File Manager** or **SFTP**, then extract so `package.json`, `app.cjs`, `server.ts`, `database/`, `scripts/`, and `src/` reside directly inside `/home/cpaneluser/orliva/`.
3. Copy `.env.example` to `/home/cpaneluser/orliva/.env` (`chmod 600 .env`) and configure:

```env
DATA_PROVIDER="mysql"
DB_HOST="127.0.0.1"
DB_PORT="3306"
DB_NAME="cpaneluser_orliva"
DB_USER="cpaneluser_orliva_usr"
DB_PASSWORD="YOUR_STRONG_MYSQL_PASSWORD"
DB_POOL_LIMIT="10"
DB_SSL="false"

NODE_ENV="production"
APP_URL="https://yourdomain.com"
ORLIVA_DATA_DIR="/home/cpaneluser/orliva-data"

# Generate 64-hex random secrets via: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
SESSION_SECRET="..."
SECURITY_ENCRYPTION_KEY="..."
PAYMENT_CANCEL_TOKEN_SECRET="..."
INTEGRATIONS_MASTER_KEY="..."
ADMIN_BOOTSTRAP_TOKEN="..."

# Optional integrations (leave empty if unused)
GEMINI_API_KEY=""
GEMINI_CONFIG_ENCRYPTION_KEY=""
TELEGRAM_BOT_TOKEN=""
TELEGRAM_CHAT_ID=""
```

---

## 5. Configure cPanel Node.js Version Selector

1. Open **cPanel → Software → Setup Node.js App → Create Application**:
   - **Node.js version**: `22.18+` (recommended) or `20.19+`
   - **Application mode**: `Production`
   - **Application root**: `orliva`
   - **Application URL**: `yourdomain.com` (path `/`)
   - **Application startup file**: `app.cjs`
   - **Environment variables**: *(Wait to avoid duplicating `.env`, or add `NODE_ENV=production` here; do **not** hardcode `PORT` inside cPanel Node.js Selector because Phusion Passenger binds automatically.)*
2. Click **Create**, then click **Stop App** while installing packages.
3. Activate the Node.js virtual environment in **cPanel Terminal / SSH** and install + build:
   ```bash
   source /home/cpaneluser/nodevenv/orliva/22/bin/activate && cd /home/cpaneluser/orliva
   npm ci
   npm run build
   node scripts/check-hosting-env.mjs
   ```
   > **2 GB RAM Tip**: If `vite build` hits CloudLinux process memory limits during bundling, run `npm ci && npm run build` locally on your computer, upload the compiled `dist/` directory to `/home/cpaneluser/orliva/dist`, and run `npm ci --omit=dev` on cPanel.

---

## 6. Migrate Existing Firestore Data & Inline Media (Optional if Starting Fresh, Required for Live Store Migration)

Keep your existing Firebase project (`gen-lang-client-0339811319`) untouched as read-only source data:

1. **Dry-Run Export & Reconciliation Check** *(writes zero rows to MySQL)*:
   ```bash
   # Either pass a service account temporarily via env OR import an existing JSON export bundle
   npx tsx scripts/migrate-firestore-to-mysql.ts --dry-run --input ./backup.json
   # OR directly from Firestore:
   FIREBASE_SERVICE_ACCOUNT_PATH=/tmp/sa-readonly.json npx tsx scripts/migrate-firestore-to-mysql.ts --dry-run --output ./tmp-export.json
   ```
2. **Execute Transactional Import + Disk Media Extraction**:
   ```bash
   npx tsx scripts/migrate-firestore-to-mysql.ts --import --input ./tmp-export.json --migrate-media
   rm -f /tmp/sa-readonly.json ./tmp-export.json
   ```
3. Verify zero discrepancies in the printed JSON reconciliation report (`reconciliationMatched: true`).

---

## 7. Enable SSL & Start Application

1. Open **cPanel → Security → SSL/TLS Status**, run **Run AutoSSL** for `yourdomain.com` and `www.yourdomain.com`.
2. Open **cPanel → Domains**, enable **Force HTTPS Redirect**.
3. Return to **Setup Node.js App** and click **Start App**.
4. Verify:
   - `https://yourdomain.com/api/health` returns `{"ok":true,"service":"orliva-api"}`.
   - `https://yourdomain.com/api/runtime/config` returns `"dataProvider":"mysql","authProvider":"mysql_session"`.

---

## 8. One-Time Super Admin Bootstrap & Security Hardening

Because Firebase passwords are never exported in plaintext:

1. Navigate to `https://yourdomain.com/orliva-jisan` (hidden Admin login route).
2. Complete the **One-Time Super Admin Initial Setup** card (`/api/auth/admin/bootstrap-claim`) with your Super Admin email (`rothykhan001@gmail.com`), strong password (min 10 characters), and `ADMIN_BOOTSTRAP_TOKEN` (if configured in `.env`).
3. Once claimed, `/api/auth/admin/bootstrap-claim` permanently locks itself (`403`).
4. Inside **Admin Panel → Account & Security**:
   - Click **Run PutulHost Environment Diagnostics** to verify MySQL latency, pool limit, writable `ORLIVA_DATA_DIR`, and security keys.
   - Enroll **TOTP 2FA** and store your 10 recovery codes securely offline.
5. Inside **Admin Panel → Settings → Gemini AI Configuration**, review `GEMINI_API_KEY` status (preferred from `.env`) or save an encrypted Super Admin fallback key, choose your Gemini model, and run **Test API Connection**.
6. Inside **Admin Panel → Settings → Backup & Restore**, test **Export Full Database Backup (JSON)** and **Download Storefront Media Archive (ZIP)**.
