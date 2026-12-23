# ORLIVA (অরলিভা) — Production Security Architecture & Operations Guide

This document defines the security controls for the ORLIVA e-commerce platform across independent **MySQL/MariaDB + Session/CSRF Authentication**, persistent disk storage (`ORLIVA_DATA_DIR`), and optional Firebase migration mode.

---

## 1. Independent Authentication, Password Hashing & CSRF Protection (`src/server/authService.ts`)

- **Password Storage**: Every user and admin password is salted per-account (16 random bytes) and hashed using Node.js native **`crypto.scrypt`** (`N=16384, r=8, p=1`, 64-byte key length), verified strictly with `crypto.timingSafeEqual`. No plaintext or weak-hashed passwords are ever stored.
- **Migrated Account Claim Safety**: Accounts migrated from Firebase have `password_claim_required = 1` and `NULL` local hashes—never invented or hardcoded default passwords.
  - **Super Admin One-Time Bootstrap (`/api/auth/admin/bootstrap-claim`)**: Protected by an optional `ADMIN_BOOTSTRAP_TOKEN` and permanently locks (`403`) once any active admin has a verified local scrypt password.
  - **Password Reset Tokens**: Generated via `crypto.randomBytes(32)`, stored strictly as SHA-256 hashes (`password_reset_tokens.token_hash`), single-use (`used_at`), short-lived (30 minutes), and revoke all existing active sessions when consumed.
- **HttpOnly Session Cookies + Double-Submit CSRF**:
  - Sessions use random 256-bit tokens stored strictly as SHA-256 hashes inside `auth_sessions` (`orliva_session` cookie with `HttpOnly`, `SameSite=Lax`, and `Secure` on HTTPS).
  - State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) verify matching `orliva_csrf` cookie + `X-CSRF-Token` request header via `crypto.timingSafeEqual`.
- **Two-Factor Authentication (TOTP 2FA) & Session Control**:
  - Admin TOTP secrets are encrypted at rest with **AES-256-GCM** (`SESSION_SECRET` / `SECURITY_ENCRYPTION_KEY`) inside `two_factor_auth`, enforce replay protection (`last_used_step`), and issue 10 single-use scrypt-hashed recovery codes.
  - Brute-force lockout limits failed login attempts (`8` failures → `15m` cooldown) and records full audit trails (`login_history`, `audit_logs`).

---

## 2. Role-Based Access Control (RBAC) & Secret Isolation

- **Backend Route Enforcement**:
  - Administrative APIs require an active, unblocked staff account in `admins` (`super_admin`, `order_manager`, `inventory_manager`, `accountant`, `customer_support`), with role-restricted access for financial settings, manual payment verification, staff management, and backup/restore operations.
  - Customer PII (`orders`, `payment_submissions`, customer profiles) is strictly scoped to the authenticated owner (`user_id == sessionUser.id`) or verified active staff.
- **Wholesale Costing Isolation (`product_costing`)**:
  - Public catalog endpoints (`GET /api/storefront/bootstrap`, `GET /api/products`) query `products` only and **never** expose wholesale `purchase_price` or `supplier_name`, which remain isolated inside `product_costing` for authorized staff only.
- **Zero Secrets in Client Bundles, Settings JSON, or Source Archives**:
  - `DB_PASSWORD`, `SESSION_SECRET`, `SECURITY_ENCRYPTION_KEY`, `PAYMENT_CANCEL_TOKEN_SECRET`, `INTEGRATIONS_MASTER_KEY`, `GEMINI_API_KEY`, `GEMINI_CONFIG_ENCRYPTION_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CONFIG_ENCRYPTION_KEY`, courier keys, and gateway keys live exclusively on the server.
  - `collectDeploySourceFiles()` (`src/server/deployZipService.ts`) excludes `.env`, `.env.*`, `*.key`, `*.pem`, `*.enc.json`, `*.tar.gz`, `*.backup.sql`, `tmp-*`, `uploads/`, `storage/`, `server/data/`, `dist/`, `node_modules/`, and `.git/`.

---

## 3. Server-Authoritative Commerce, Inventory & SQL Injection Defense

- **Parameterized Queries**: Every MySQL query in `mysqlDb.ts`, `authService.ts`, `mysqlStoreService.ts`, `migrationService.ts`, and `independentRoutes.ts` uses `mysql2/promise` prepared/parameterized `?` placeholders—eliminating SQL injection vectors.
- **ACID Row-Locked Orders (`createAuthoritativeOrderMysql`)**:
  - Multi-item order creation opens an InnoDB transaction and locks inventory (`SELECT ... FROM products ... FOR UPDATE`), validates live selling/discount prices, calculates subtotal/delivery/COGS server-side, validates coupons inside the transaction, deducts stock atomically, and rejects negative stock or forged payment confirmations.
  - Cancelling or returning a stock-deducted order atomically restores physical inventory (`cancelOrReturnOrderAndRestoreStockMysql`) and appends immutable `stock_movements` entries.
- **Scoped Payment Cancellation & Proof Viewing**:
  - Guest payment cancellations and private payment proof previews verify short-lived HMAC-SHA256 signed tokens scoped to the specific order/filename.

---

## 4. Persistent Media Isolation (`ORLIVA_DATA_DIR`)

- **Public Media (`${ORLIVA_DATA_DIR}/public/*`)**: Staff-only upload, magic-byte file signature validation (PNG/JPEG/WebP/ICO/MP4/QuickTime/WebM), sanitized SVG allowlist (`branding`/`favicon` only, served with `Content-Security-Policy: sandbox`), and `path.resolve` traversal confinement.
- **Private Payment Proofs (`${ORLIVA_DATA_DIR}/private/payment-proofs/`)**: Never publicly accessible (`401` if unauthenticated); readable only by verified active staff or short-lived HMAC `previewToken`s with `Cache-Control: private, no-store`.

---

## 5. Legacy Firebase Mode Security Rules (Preserved for Staging / Migration)

- Legacy Firestore rules (`firestore.rules`) and Storage rules (`storage.rules`) remain untouched and tested for safe parallel staging or read-only migration from project `gen-lang-client-0339811319` (`ai-studio-1f969c08-a0e2-4173-8f76-9c7bd31e5d79`).
- Run security verification suites before deploying:
  ```bash
  npx tsx --test src/server/mysqlMigrationAndAuth.test.ts src/server/orderSecurity.test.ts src/server/externalHostingSecurity.test.ts
  npm audit --omit=dev
  ```
