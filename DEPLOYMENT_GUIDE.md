# ORLIVA (অরলিভা) — Production Hosting Migration & Deployment Guide

This guide covers everything needed to deploy the existing **ORLIVA** e-commerce storefront and Admin Panel to a production Node.js host while preserving your Firebase project, Admin accounts, products, inventory, orders, payments, and website settings.

---

## 1. Architecture & Runtime Specification

- **Application Stack**: React 19 + Vite 8 frontend served by an Express 4 (`server.ts`) Node.js backend + Firebase Authentication, Cloud Firestore, and Firebase Storage.
- **Required Node.js Version**: **Node.js `22.18.0` or higher** (tested on `v22.24.0`, which supports native TypeScript execution for `node server.ts`).
  - *Fallback if host only offers Node.js 20.x*: Start with `npx tsx server.ts` (requires `devDependencies` installed).
- **Production Build Command**:
  ```bash
  npm ci && npm run build
  ```
- **Build Output Directory**: `dist/` (automatically served by `server.ts` whenever `NODE_ENV=production`).
- **Backend Entry File**: `server.ts` (project root).
- **Application Startup Command**:
  ```bash
  NODE_ENV=production npm start
  ```
  (`npm start` executes `node server.ts`, listens on `0.0.0.0:${PORT || 3000}`).
- **Health Check Endpoint**: `GET /api/health` (returns HTTP `200`).

---

## 2. Minimum Hosting Requirements

- **OS**: Linux (Ubuntu 22.04/24.04 LTS or CloudLinux).
- **CPU**: 1 vCPU minimum (2 vCPU recommended).
- **RAM**: 1 GB minimum (2 GB recommended for smooth Vite builds and Express runtime).
- **Storage**: 5 GB+ **persistent SSD disk** (required for `uploads/`).
- **Runtime**: Always-on Node.js 22.18+ process (managed via PM2, systemd, Docker, or platform container) behind Nginx / Reverse Proxy with HTTPS.
- **Recommended Hosts**: Hostinger VPS, PutulHost VPS / Node.js 22 hosting, Render (Web Service + Persistent Disk), Railway (Service + Volume), DigitalOcean Droplet, or Google Cloud Run (with persistent storage/Cloud Storage if relying on local `uploads/`).
- **Not Recommended**: Static-only hosting (GitHub Pages, Netlify static, shared PHP-only cPanel without Node.js) or stateless serverless hosts without persistent disk if you rely on server-side 2FA secrets or Telegram outbox files.

---

## 3. Persistent Disk & Media Storage Requirements

- **Primary Business Data (Cloud-Persisted)**: Products, inventory stock movements, orders, customers, manual payment settings/submissions, verification logs, coupons, expenses, suppliers, website settings, categories, landing pages, and Admin RBAC (`/admins/{uid}`) are stored in **Firebase Firestore**:
  - Project ID: `gen-lang-client-0339811319`
  - Database ID: `ai-studio-1f969c08-a0e2-4173-8f76-9c7bd31e5d79`
- **Product Media (Cloud-Persisted)**: Product images upload permanently to **Firebase Storage** (`gs://gen-lang-client-0339811319.firebasestorage.app`, path `products/{productId}/images/{uniqueFileName}`) with Firestore fallback.
- **Server Persistent Disk Directory (`./uploads/`)**: Must be writable (`chmod 750 uploads`) and **persist across restarts/deploys**. It stores:
  - `uploads/payment-proofs/` — Customer-uploaded manual bKash/Nagad payment screenshots
  - `uploads/telegram_config.enc.json`, `uploads/.telegram_master.key`, `uploads/telegram_outbox.json`, `uploads/telegram_notifications.json` — Encrypted Telegram credentials & delivery history
  - `uploads/admin_security_vault.enc.json`, `uploads/.security_master.key`, `uploads/admin_sessions.json`, `uploads/login_history.json` — Admin 2FA (TOTP) secrets & active session records
  - `uploads/orders_store.json`, `uploads/manual_payment_settings.json`, `uploads/notification_feed.json` — Server-side order mirror & notification feed

> **Security Warning**: Never commit `.env` or any files inside `uploads/` to Git or public archives. `.gitignore` is configured to exclude them automatically.

---

## 4. Environment Variables (`.env`)

Copy `.env.example` to `.env` on your production server and set:

- **Required for Launch**:
  - `NODE_ENV="production"`
  - `PORT="3000"` (or the port assigned by your host)
  - `APP_URL="https://yourdomain.com"`
  - `GEMINI_API_KEY` (required for Admin AI Product Research & Bengali/English Translation)
  - `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (for automatic new order alerts)
  - `SECURITY_ENCRYPTION_KEY` (generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
  - `TELEGRAM_CONFIG_ENCRYPTION_KEY` (32+ char random secret)
- **Keep Empty / Disabled Until Verified**:
  - Leave all `PATHAO_*`, `STEADFAST_*`, `REDX_*`, and `PAPERFLY_*` variables empty so couriers stay safely in **Simulation Mode** until official credentials are tested.
  - Leave all `BKASH_*`, `NAGAD_*`, and `SSLCOMMERZ_*` variables empty until merchant API credentials are verified. **Manual bKash/Nagad payment verification and COD advance delivery payments work fully without these keys.**

---

## 5. Firebase Authorized Domains & Console Setup

Do **not** create a new Firebase project or reset your database. Open **Firebase Console → Project `gen-lang-client-0339811319`**:

1. **Authorized Domains**: Go to **Authentication → Settings → Authorized domains → Add domain** and add both:
   - `yourdomain.com`
   - `www.yourdomain.com`
   *(Without this, Google Sign-In and Admin authentication will fail on your custom domain.)*
2. **Sign-in Providers**: Confirm **Google** and **Email/Password** are enabled under **Authentication → Sign-in method**.
3. **Firebase Storage**: Open **Storage** in Firebase Console and verify the default bucket (`gen-lang-client-0339811319.firebasestorage.app`) is active and `storage.rules` is deployed.
4. **Firestore Security Rules**: Keep `firestore.rules` deployed unchanged (UID-first `/admins/{uid}` RBAC preserves your Super Admin account even if you change your Admin login email).

---

## 6. Custom Domain, Reverse Proxy & SSL Configuration

1. **DNS Records**: Point your domain's `A` record (`@` and `www`) to your server's public IPv4 address (or configure the CNAME provided by Render/Railway).
2. **Nginx Reverse Proxy** (for VPS):
   ```nginx
   server {
       listen 80;
       server_name yourdomain.com www.yourdomain.com;

       location / {
           proxy_pass http://127.0.0.1:3000;
           proxy_http_version 1.1;
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
           client_max_body_size 10M;
       }
   }
   ```
3. **Free SSL (Let's Encrypt)**:
   ```bash
   sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com
   ```
4. **Update `APP_URL`** in `.env` to `https://yourdomain.com` and update `public/sitemap.xml` URLs to use `https://yourdomain.com/...` before rebuilding.
5. **Process Manager (PM2)**:
   ```bash
   pm2 start "npm start" --name orliva-store
   pm2 save
   pm2 startup
   ```

---

## 7. cPanel Deployment Instructions (Conditional Support)

cPanel **is supported ONLY if** your hosting plan includes **cPanel "Setup Node.js App" (CloudLinux Node.js Selector)** with **Node.js 20.x or 22.x** and SSH/Terminal access. Standard PHP-only shared cPanel hosting is **not** supported.

1. Upload the project source code (excluding `node_modules/`, `.env`, and local `uploads/` secrets) into a directory such as `/home/youruser/orliva`.
2. Open **cPanel → Setup Node.js App → Create Application**:
   - **Node.js version**: Select **22.x** (preferred). If only **20.x** is available, see Step 5.
   - **Application mode**: `Production`
   - **Application root**: `orliva`
   - **Application URL**: `yourdomain.com`
   - **Application startup file**: `server.ts` (on Node 22.18+)
3. Add all required environment variables from `.env.example` in the cPanel Node.js App environment variables table (or place `.env` inside `/home/youruser/orliva`).
4. Open **cPanel Terminal**, enter the app's virtual environment command shown at the top of Setup Node.js App, then run:
   ```bash
   npm install
   npm run build
   mkdir -p uploads/payment-proofs uploads/media
   ```
5. **If cPanel Phusion Passenger does not directly execute `.ts` files** (common on Node 20.x or older Passenger builds):
   - Create a 2-line root launcher file `app.cjs` on the server (or run via PM2 on a VPS instead):
     ```js
     import('tsx/esm/api').then(({ register }) => {
       register();
       return import('./server.ts');
     });
     ```
     and set **Application startup file** to `app.cjs`.
6. Click **Restart** in Setup Node.js App and verify `https://yourdomain.com/api/health` returns `200 OK`.
7. Enable **AutoSSL / Let's Encrypt** in **cPanel → SSL/TLS Status** and enable **Force HTTPS Redirect** under **Domains**.

---

## 8. Firebase, Database & Media Backup Strategy

1. **In-App Full Business Snapshot**:
   - Sign in to Admin Panel → **Settings → Account & Security → Backup & Hosting Migration** (or **Backup & Export**) and download the full JSON snapshot before migrating and weekly thereafter.
2. **Firestore Automated Export (Recommended on Blaze Plan)**:
   - Use Google Cloud CLI / scheduled Cloud Scheduler job:
     ```bash
     gcloud firestore export gs://YOUR-BACKUP-BUCKET/orliva-backups \
       --project=gen-lang-client-0339811319 \
       --database=ai-studio-1f969c08-a0e2-4173-8f76-9c7bd31e5d79
     ```
3. **Firebase Storage Media Backup**:
   - Mirror product images periodically:
     ```bash
     gcloud storage rsync -r gs://gen-lang-client-0339811319.firebasestorage.app gs://YOUR-BACKUP-BUCKET/orliva-media
     ```
4. **Server Persistent `uploads/` Backup**:
   - Schedule a daily cron archive of `/path/to/orliva/uploads` to off-server encrypted storage (preserves payment proof screenshots, Telegram delivery history, and Admin 2FA vault).

---

## 9. Telegram Bot Production Configuration

1. Set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, and `TELEGRAM_CONFIG_ENCRYPTION_KEY` in your production `.env` (never in frontend code).
2. Restart the production server.
3. Log in to **Admin Panel → Notifications → Order Notifications (Telegram)**:
   - Confirm the bot status shows configured.
   - Click **Test Telegram Connection** and confirm the test alert arrives in your Telegram chat.
4. Keep **Telegram Order Alerts** enabled — genuine new COD, COD-Advance, and Online orders persisted via `/api/orders` will dispatch automatically via the server outbox worker.

---

## 10. Final Mobile & Desktop Checkout Smoke Test Checklist

Run these checks on your live `https://yourdomain.com` using **both an Android/iOS phone and Desktop Chrome** before announcing your launch:

1. **HTTPS & Public Assets**: Open `https://yourdomain.com`, `/robots.txt`, `/sitemap.xml`, and `/api/health` — verify valid SSL padlock and HTTP 200.
2. **Storefront & Product Media**: Confirm homepage banners, categories, Bengali/English toggle, and product images load cleanly with no broken URLs.
3. **Mobile Navigation & WhatsApp Bubble**: Verify bottom nav bar does not overlap the floating WhatsApp bubble and tapping WhatsApp opens your live number.
4. **Cash on Delivery (Standard) Order**: Add an item to cart → Checkout → select Inside/Outside Dhaka COD → submit test order → confirm order appears in Admin Orders AND automatic Telegram notification arrives.
5. **COD Advance Delivery Payment (bKash/Nagad Manual)**:
   - Place a COD order requiring advance delivery charge (e.g., Total ৳1,880, Advance ৳130).
   - Verify checkout displays your live bKash/Nagad receiving number (`01758968811` or updated Admin setting), accepts `৳130`, and sets status to `Pending Verification` (never auto-`PAID`).
   - Open Admin Panel → **Payment Verification** → verify modal shows Full Amount (৳1,880), Required Advance (৳130), Submitted (৳130), Remaining COD (৳1,750).
   - Manually verify receipt → confirm order becomes `PARTIALLY_PAID` (Advance Paid `৳130`, Remaining COD `৳1,750`), refresh the page to confirm it stays `PARTIALLY_PAID`, and check **Couriers** shows `৳1,750` due (not `৳1,880`).
6. **Duplicate TrxID & Invalid Amount Protection**: Attempt reusing the same TrxID or wrong advance amount → verify rejection.
7. **Admin Login & Security**: Verify `/admin/login` signs in via your Super Admin account, unauthenticated access to `/api/orders` returns `401`, and delete/cancel your test orders cleanly afterward.
