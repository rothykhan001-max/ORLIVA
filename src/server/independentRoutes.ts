import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import type { RowDataPacket } from 'mysql2/promise';
import type {
  AdminRole,
  Coupon,
  ExpenseRecord,
  HomepagePromoSlotConfig,
  Product,
  StoreSettings,
  Supplier,
} from '../types/orliva.ts';
import {
  appendAuditLogMysql,
  changePasswordMysql,
  claimInitialSuperAdminMysql,
  clearAuthCookies,
  consumePasswordResetTokenMysql,
  createPasswordResetTokenMysql,
  getAdminBootstrapStatusMysql,
  loginAdminMysql,
  loginCustomerMysql,
  registerCustomerMysql,
  resolveMysqlSessionFromRequest,
  revokeSessionMysql,
  verifyCsrfForSession,
  verifyMysqlTwoFactorChallenge,
} from './authService.ts';
import { appendRotatingAppLog, runHostingCompatibilityDiagnostics } from './hostingDiagnostics.ts';
import { runFirestoreToMysqlImport, type FirestoreExportBundle } from './migrationService.ts';
import {
  executeSql,
  getMysqlConfigSummary,
  isMysqlActive,
  mysqlDateTime,
  queryOne,
  resolveDataProviderMode,
} from './mysqlDb.ts';
import {
  buildPublicMediaBackupZipBuffer,
  cancelOrReturnOrderAndRestoreStockMysql,
  deleteCategoryMysql,
  exportDatabaseBackupMysql,
  getPublicWebsiteSettingsMysql,
  listCategoriesMysql,
  listProductsMysql,
  loadAdminWorkspaceMysql,
  saveCategoryMysql,
  saveHomepagePromoSlotMysql,
  saveProductMysql,
  saveWebsiteSettingsMysql,
  verifySerialCodeMysql,
} from './mysqlStoreService.ts';
import {
  hasEffectiveGeminiKey,
  isGeminiFeatureEnabled,
  saveGeminiAdminConfig,
} from './geminiConfigService.ts';

export type StaffVerifierFn = (
  req: Request,
  res: Response,
  allowedRoles?: AdminRole[],
  forbiddenMessage?: string
) => Promise<{
  ok: true;
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  sessionId?: string;
} | null>;

export function registerIndependentMysqlRoutes(params: {
  app: Express;
  requireVerifiedStaff: StaffVerifierFn;
  createRateLimiter: (maxRequests: number, windowMs: number) => (req: Request, res: Response, next: () => void) => void;
}) {
  const { app, requireVerifiedStaff, createRateLimiter } = params;
  const authLimiter = createRateLimiter(25, 60_000);

  // =========================================================================
  // RUNTIME CONFIGURATION (Zero Secrets — Tells Frontend Active Provider Mode)
  // =========================================================================
  app.get('/api/runtime/config', async (_req: Request, res: Response) => {
    const provider = resolveDataProviderMode();
    const mysqlCfg = getMysqlConfigSummary();
    let mysqlAiEnabled = true;

    if (isMysqlActive()) {
      try {
        const ws = await getPublicWebsiteSettingsMysql();
        mysqlAiEnabled = ws.aiFeaturesEnabled;
      } catch {
        // Non-blocking fallback
      }
    }

    res.json({
      ok: true,
      dataProvider: provider,
      authProvider: provider === 'mysql' ? 'mysql_session' : 'firebase',
      mysqlConfigured: mysqlCfg.configured,
      geminiConfigured: hasEffectiveGeminiKey(),
      aiFeaturesEnabled: isGeminiFeatureEnabled() && mysqlAiEnabled,
      externalMediaStorage: true,
    });
  });

  // =========================================================================
  // INDEPENDENT MYSQL AUTHENTICATION & SESSIONS
  // =========================================================================
  app.get('/api/auth/me', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.json({ ok: true, mode: 'firebase', authenticated: false, user: null });
      return;
    }
    try {
      const user = await resolveMysqlSessionFromRequest(req);
      if (!user) {
        res.json({ ok: true, mode: 'mysql', authenticated: false, user: null });
        return;
      }
      res.json({
        ok: true,
        mode: 'mysql',
        authenticated: true,
        csrfToken: user.csrfToken,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          phone: user.phone,
          userType: user.userType,
          emailVerified: user.emailVerified,
          adminRole: user.adminRole,
          twoFactorEnabled: user.twoFactorEnabled,
          twoFactorVerified: user.twoFactorVerified,
          sessionId: user.sessionId,
        },
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Auth check failed.' });
    }
  });

  app.post('/api/auth/register', authLimiter, async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL authentication is not active in this environment.' });
      return;
    }
    const result = await registerCustomerMysql(req, res, req.body || {});
    if (!result.ok) {
      res.status(result.status).json(result);
      return;
    }
    res.status(201).json({ ok: true, user: result.user, csrfToken: result.user.csrfToken });
  });

  app.post('/api/auth/login', authLimiter, async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL authentication is not active in this environment.' });
      return;
    }
    const result = await loginCustomerMysql(req, res, req.body || {});
    if (!result.ok) {
      res.status(result.status).json(result);
      return;
    }
    res.json({ ok: true, user: result.user, csrfToken: result.user.csrfToken });
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    if (isMysqlActive()) {
      const user = await resolveMysqlSessionFromRequest(req).catch(() => null);
      if (user) {
        await revokeSessionMysql({
          userId: user.id,
          sessionId: user.sessionId,
          reason: 'user_logout',
        }).catch(() => {});
      }
    }
    clearAuthCookies(req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', authLimiter, async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL authentication is not active.' });
      return;
    }
    const user = await resolveMysqlSessionFromRequest(req);
    if (!user) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    if (!verifyCsrfForSession(req, user)) {
      res.status(403).json({ ok: false, error: 'Invalid CSRF token.' });
      return;
    }
    const result = await changePasswordMysql({
      userId: user.id,
      currentPassword: String(req.body?.currentPassword || ''),
      newPassword: String(req.body?.newPassword || ''),
      minLength: user.adminRole ? 10 : 8,
      revokeOtherSessions: req.body?.revokeOtherSessions !== false,
      currentSessionId: user.sessionId,
    });
    if (!result.ok) {
      res.status(result.status).json(result);
      return;
    }
    await appendAuditLogMysql({
      actorUid: user.id,
      actorEmail: user.email,
      actorRole: user.adminRole || 'customer',
      action: 'Password changed via independent auth',
      targetCollection: 'users',
      targetId: user.id,
    });
    res.json({ ok: true, message: 'Password updated successfully.' });
  });

  app.post('/api/auth/forgot-password', authLimiter, async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL authentication is not active.' });
      return;
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
      return;
    }
    await createPasswordResetTokenMysql({
      email,
      ipAddress: String(req.ip || ''),
    });
    // Security: Always return non-enumerating confirmation; never leak reset token in unauthenticated HTTP response
    res.json({
      ok: true,
      message:
        'If an account exists for that email, a reset request has been logged. Migrated customers can also request an authorized recovery link from ORLIVA Support.',
    });
  });

  app.post('/api/auth/reset-password', authLimiter, async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL authentication is not active.' });
      return;
    }
    const result = await consumePasswordResetTokenMysql({
      rawToken: String(req.body?.token || ''),
      newPassword: String(req.body?.newPassword || ''),
    });
    if (!result.ok) {
      res.status(result.status).json(result);
      return;
    }
    res.json({ ok: true, message: 'Password updated successfully. You may now sign in.' });
  });

  // One-Time Super Admin Bootstrap Claim (Locks permanently after completion)
  app.get('/api/auth/admin/bootstrap-status', async (_req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.json({ ok: true, mysqlActive: false, needsBootstrap: false });
      return;
    }
    const status = await getAdminBootstrapStatusMysql();
    res.json({ ok: true, mysqlActive: true, ...status });
  });

  app.post('/api/auth/admin/bootstrap-claim', authLimiter, async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL authentication is not active.' });
      return;
    }
    const result = await claimInitialSuperAdminMysql(req, res, req.body || {});
    if (!result.ok) {
      res.status(result.status).json(result);
      return;
    }
    appendRotatingAppLog('INFO', `Super Admin one-time bootstrap claimed by ${result.user.email}`);
    res.json({ ok: true, user: result.user, csrfToken: result.user.csrfToken });
  });

  app.post('/api/auth/admin/login', authLimiter, async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL authentication is not active.' });
      return;
    }
    const result = await loginAdminMysql(req, res, req.body || {});
    if (!result.ok) {
      res.status(result.status).json(result);
      return;
    }
    res.json({
      ok: true,
      user: result.user,
      csrfToken: result.user.csrfToken,
      twoFactorRequired: result.twoFactorRequired,
    });
  });

  app.post('/api/auth/admin/2fa/verify', authLimiter, async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL authentication is not active.' });
      return;
    }
    const user = await resolveMysqlSessionFromRequest(req);
    if (!user || !user.adminRole) {
      res.status(401).json({ ok: false, error: 'Admin login session required.' });
      return;
    }
    if (!verifyCsrfForSession(req, user)) {
      res.status(403).json({ ok: false, error: 'Invalid CSRF token.' });
      return;
    }
    const verify = await verifyMysqlTwoFactorChallenge(
      user.id,
      user.sessionId,
      String(req.body?.code || '')
    );
    if (!verify.ok) {
      res.status(400).json(verify);
      return;
    }
    res.json(verify);
  });

  // =========================================================================
  // PUBLIC MYSQL STOREFRONT BOOTSTRAP & SERIAL VERIFICATION
  // =========================================================================
  app.get('/api/storefront/bootstrap', async (_req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.json({ ok: true, provider: 'firebase' });
      return;
    }
    try {
      const [products, categories, website] = await Promise.all([
        listProductsMysql({ includeCosting: false }),
        listCategoriesMysql(),
        getPublicWebsiteSettingsMysql(),
      ]);
      res.json({
        ok: true,
        provider: 'mysql',
        products,
        categories,
        storeSettings: website.storeSettings,
        advertisingSettings: website.advertisingSettings,
        homepagePromoSlots: website.homepagePromoSlots,
        homepageCampaigns: website.homepageCampaigns,
        geminiConfigured: hasEffectiveGeminiKey(),
        aiFeaturesEnabled: website.aiFeaturesEnabled && isGeminiFeatureEnabled(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Storefront load error.' });
    }
  });

  app.post('/api/verify-serial', createRateLimiter(30, 60_000), async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL serial lookup is only active in MySQL mode.' });
      return;
    }
    const result = await verifySerialCodeMysql(String(req.body?.code || ''));
    res.json({ ok: true, ...result });
  });

  // =========================================================================
  // ADMIN MYSQL WORKSPACE, CRUD, AI TOGGLE & USER RESET LINKS
  // =========================================================================
  app.get('/api/admin/mysql/workspace', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL provider is not active.' });
      return;
    }
    const staff = await requireVerifiedStaff(req, res);
    if (!staff) return;
    try {
      const workspace = await loadAdminWorkspaceMysql(staff.role);
      res.json({ ok: true, workspace });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to load MySQL workspace.' });
    }
  });

  app.post('/api/admin/mysql/products', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL provider is not active.' });
      return;
    }
    const staff = await requireVerifiedStaff(req, res, ['super_admin', 'inventory_manager']);
    if (!staff) return;
    const product = req.body?.product as Product | undefined;
    if (!product || !product.id || !product.name) {
      res.status(400).json({ ok: false, error: 'Valid product payload is required.' });
      return;
    }
    const saved = await saveProductMysql(product, {
      includeCosting: true,
      updatedBy: staff.email,
      stockAdjustmentReason:
        typeof req.body?.stockAdjustmentReason === 'string' ? req.body.stockAdjustmentReason : undefined,
    });
    await appendAuditLogMysql({
      actorUid: staff.uid,
      actorEmail: staff.email,
      actorRole: staff.role,
      action: `Saved product ${saved.name} (${saved.sku})`,
      targetCollection: 'products',
      targetId: saved.id,
    });
    res.json({ ok: true, product: saved });
  });

  app.post('/api/admin/mysql/promo-slot', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL provider is not active.' });
      return;
    }
    const staff = await requireVerifiedStaff(req, res, ['super_admin']);
    if (!staff) return;
    const slot = req.body?.slot as HomepagePromoSlotConfig | undefined;
    if (!slot || !slot.id) {
      res.status(400).json({ ok: false, error: 'Valid promotional slot payload is required.' });
      return;
    }
    const saved = await saveHomepagePromoSlotMysql(slot, staff.email);
    res.json({ ok: true, slot: saved });
  });

  app.post('/api/admin/mysql/categories', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL provider is not active.' });
      return;
    }
    const staff = await requireVerifiedStaff(req, res, ['super_admin', 'inventory_manager']);
    if (!staff) return;
    const cat = req.body?.category;
    if (!cat?.name) {
      res.status(400).json({ ok: false, error: 'Category name is required.' });
      return;
    }
    const saved = await saveCategoryMysql(cat);
    res.json({ ok: true, category: saved });
  });

  app.delete('/api/admin/mysql/categories/:id', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL provider is not active.' });
      return;
    }
    const staff = await requireVerifiedStaff(req, res, ['super_admin', 'inventory_manager']);
    if (!staff) return;
    await deleteCategoryMysql(String(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/admin/mysql/orders/:id/status', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL provider is not active.' });
      return;
    }
    const staff = await requireVerifiedStaff(req, res, ['super_admin', 'order_manager']);
    if (!staff) return;
    const orderId = String(req.params.id);
    const nextStatus = String(req.body?.status || '').trim();
    const note = typeof req.body?.note === 'string' ? req.body.note : undefined;

    if (nextStatus === 'cancelled' || nextStatus === 'returned') {
      const restored = await cancelOrReturnOrderAndRestoreStockMysql({
        orderId,
        nextStatus,
        actorName: staff.email,
        note,
      });
      if (!restored.ok) {
        res.status(restored.status).json(restored);
        return;
      }
      res.json({ ok: true, stockRestored: restored.stockRestored });
      return;
    }

    await executeSql('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?', [
      nextStatus,
      mysqlDateTime(),
      orderId,
    ]);
    await executeSql('UPDATE sales_financial_records SET order_status = ?, updated_at = ? WHERE order_id = ?', [
      nextStatus,
      mysqlDateTime(),
      orderId,
    ]);
    res.json({ ok: true });
  });

  app.post('/api/admin/mysql/coupons', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL provider is not active.' });
      return;
    }
    const staff = await requireVerifiedStaff(req, res, ['super_admin', 'order_manager']);
    if (!staff) return;
    const c = req.body?.coupon as Partial<Coupon> | undefined;
    if (!c?.code || !c?.type) {
      res.status(400).json({ ok: false, error: 'Coupon code and type are required.' });
      return;
    }
    const id = c.id || `cp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const nowSql = mysqlDateTime();
    await executeSql(
      `INSERT INTO coupons (id, code, type, value, min_order_amount, active, usage_count, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE type = VALUES(type), value = VALUES(value), min_order_amount = VALUES(min_order_amount), active = VALUES(active), updated_at = VALUES(updated_at)`,
      [
        id,
        c.code.trim().toUpperCase(),
        c.type,
        Number(c.value || 0),
        Number(c.minOrderAmount || 0),
        c.active === false ? 0 : 1,
        Number(c.usageCount || 0),
        c.expiresAt ? mysqlDateTime(c.expiresAt) : null,
        nowSql,
        nowSql,
      ]
    );
    res.json({ ok: true, id });
  });

  app.post('/api/admin/mysql/expenses', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL provider is not active.' });
      return;
    }
    const staff = await requireVerifiedStaff(req, res, ['super_admin', 'accountant']);
    if (!staff) return;
    const exp = req.body?.expense as Partial<ExpenseRecord> | undefined;
    if (!exp?.title || !Number.isFinite(Number(exp.amount))) {
      res.status(400).json({ ok: false, error: 'Valid expense title and amount are required.' });
      return;
    }
    const id = exp.id || `exp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const nowSql = mysqlDateTime();
    await executeSql(
      `INSERT INTO expenses (id, category, title, amount, finalized, expense_date, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE category = VALUES(category), title = VALUES(title), amount = VALUES(amount), finalized = VALUES(finalized), expense_date = VALUES(expense_date), notes = VALUES(notes), updated_at = VALUES(updated_at)`,
      [
        id,
        exp.category || 'operations',
        exp.title.trim(),
        Number(exp.amount),
        exp.finalized ? 1 : 0,
        String(exp.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
        exp.notes || null,
        staff.email,
        nowSql,
        nowSql,
      ]
    );
    res.json({ ok: true, id });
  });

  app.post('/api/admin/mysql/suppliers', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL provider is not active.' });
      return;
    }
    const staff = await requireVerifiedStaff(req, res, ['super_admin', 'inventory_manager', 'accountant']);
    if (!staff) return;
    const sup = req.body?.supplier as Partial<Supplier> | undefined;
    if (!sup?.name) {
      res.status(400).json({ ok: false, error: 'Supplier name is required.' });
      return;
    }
    const id = sup.id || `sup-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const nowSql = mysqlDateTime();
    await executeSql(
      `INSERT INTO suppliers (id, name, company_name, phone, address, products_supplied, total_purchase_amount, outstanding_payment, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), company_name = VALUES(company_name), phone = VALUES(phone), address = VALUES(address), products_supplied = VALUES(products_supplied), updated_at = VALUES(updated_at)`,
      [
        id,
        sup.name.trim(),
        sup.companyName || '',
        sup.phone || '',
        sup.address || '',
        sup.productsSupplied || '',
        Number(sup.totalPurchaseAmount || 0),
        Number(sup.outstandingPayment || 0),
        nowSql,
        nowSql,
      ]
    );
    res.json({ ok: true, id });
  });

  // Super Admin toggle for optional Gemini AI features
  app.post('/api/admin/mysql/ai-toggle', async (req: Request, res: Response) => {
    const staff = await requireVerifiedStaff(req, res, ['super_admin']);
    if (!staff) return;
    const enabled = Boolean(req.body?.enabled);
    await saveGeminiAdminConfig({
      enabled,
      updatedBy: staff.email,
    });
    if (isMysqlActive()) {
      await saveWebsiteSettingsMysql({
        patch: {},
        aiFeaturesEnabled: enabled,
        updatedBy: staff.email,
      });
    }
    res.json({ ok: true, aiFeaturesEnabled: enabled });
  });

  // Super Admin: Generate single-use password claim / reset link for migrated users
  app.post('/api/admin/users/:userId/reset-link', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL auth is not active.' });
      return;
    }
    const staff = await requireVerifiedStaff(req, res, ['super_admin']);
    if (!staff) return;

    const userId = String(req.params.userId || '').trim();
    const row = await queryOne<RowDataPacket>('SELECT email FROM users WHERE id = ? LIMIT 1', [userId]);
    if (!row) {
      res.status(404).json({ ok: false, error: 'User not found.' });
      return;
    }

    const issued = await createPasswordResetTokenMysql({
      email: String(row.email),
      ipAddress: String(req.ip || ''),
      purpose: 'migrated_account_claim',
    });
    if (!issued.created || !issued.rawToken) {
      res.status(400).json({ ok: false, error: 'Could not issue password reset token.' });
      return;
    }

    const origin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const resetPath = `/account?resetToken=${encodeURIComponent(issued.rawToken)}`;
    res.json({
      ok: true,
      resetUrl: origin ? `${origin}${resetPath}` : resetPath,
      expiresAt: issued.expiresAt,
    });
  });

  // =========================================================================
  // SUPER-ADMIN HOSTING DIAGNOSTICS, BACKUP EXPORTS & RESTORE
  // =========================================================================
  app.get('/api/admin/hosting-compatibility', async (req: Request, res: Response) => {
    const staff = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can inspect hosting diagnostics.'
    );
    if (!staff) return;
    const report = await runHostingCompatibilityDiagnostics();
    res.json({ ok: true, report });
  });

  app.get('/api/admin/backup/database', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL database is not configured.' });
      return;
    }
    const staff = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can export database backups.'
    );
    if (!staff) return;
    const fmt = String(req.query?.format || 'json').toLowerCase() === 'sql' ? 'sql' : 'json';
    const dump = await exportDatabaseBackupMysql(fmt);
    res.setHeader('Content-Type', dump.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${dump.filename}"`);
    res.send(dump.body);
  });

  app.get('/api/admin/backup/website-settings', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL database is not configured.' });
      return;
    }
    const staff = await requireVerifiedStaff(req, res, ['super_admin']);
    if (!staff) return;
    const website = await getPublicWebsiteSettingsMysql();
    const categories = await listCategoriesMysql();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="orliva-website-settings-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(
      JSON.stringify(
        {
          version: 'orliva-website-settings-v1',
          exportedAt: new Date().toISOString(),
          ...website,
          categories,
        },
        null,
        2
      )
    );
  });

  app.get('/api/admin/backup/products-inventory', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL database is not configured.' });
      return;
    }
    const staff = await requireVerifiedStaff(req, res, ['super_admin', 'inventory_manager']);
    if (!staff) return;
    const workspace = await loadAdminWorkspaceMysql(staff.role);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="orliva-products-inventory-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(
      JSON.stringify(
        {
          version: 'orliva-inventory-backup-v1',
          exportedAt: new Date().toISOString(),
          products: workspace.products,
          categories: workspace.categories,
          suppliers: workspace.suppliers,
          purchases: workspace.purchases,
          stockMovements: workspace.stockMovements,
          verificationCodes: workspace.verificationCodes,
        },
        null,
        2
      )
    );
  });

  app.get('/api/admin/backup/orders-financials', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL database is not configured.' });
      return;
    }
    const staff = await requireVerifiedStaff(req, res, ['super_admin', 'accountant']);
    if (!staff) return;
    const workspace = await loadAdminWorkspaceMysql(staff.role);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="orliva-orders-financials-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(
      JSON.stringify(
        {
          version: 'orliva-financials-backup-v1',
          exportedAt: new Date().toISOString(),
          orders: workspace.orders,
          payments: workspace.payments,
          paymentSubmissions: workspace.paymentSubmissions,
          paymentVerifications: workspace.paymentVerifications,
          expenses: workspace.expenses,
          customers: workspace.customers,
        },
        null,
        2
      )
    );
  });

  // Super Admin ONLY: Streams public media ZIP directly to HTTP response — NEVER writes archive into public directory
  app.get('/api/admin/backup/media-zip', async (req: Request, res: Response) => {
    const staff = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can download the ORLIVA media backup archive.'
    );
    if (!staff) return;
    const { buffer, fileCount } = buildPublicMediaBackupZipBuffer();
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="orliva-media-backup-${new Date().toISOString().slice(0, 10)}.zip"`
    );
    res.setHeader('X-Included-Media-Files', String(fileCount));
    res.send(buffer);
  });

  app.post('/api/admin/backup/restore', async (req: Request, res: Response) => {
    if (!isMysqlActive()) {
      res.status(503).json({ ok: false, error: 'MySQL database is not configured.' });
      return;
    }
    const staff = await requireVerifiedStaff(
      req,
      res,
      ['super_admin'],
      'Only Super Admin can restore database backups.'
    );
    if (!staff) return;

    const confirmation = String(req.body?.confirmation || '').trim();
    if (confirmation !== 'CONFIRM RESTORE') {
      res.status(400).json({
        ok: false,
        error: 'Explicit confirmation phrase "CONFIRM RESTORE" is required before restoring backup data.',
      });
      return;
    }

    const raw = req.body?.backup;
    if (!raw || typeof raw !== 'object') {
      res.status(400).json({ ok: false, error: 'Valid backup JSON object is required.' });
      return;
    }

    const dataObj = (raw.data || raw.collections || raw) as Record<string, any>;
    const bundle: FirestoreExportBundle = {
      exportedAt: String(raw.exportedAt || new Date().toISOString()),
      sourceProjectId: 'mysql-backup-restore',
      sourceDatabaseId: 'orliva-mysql',
      collections: {
        categories: Array.isArray(dataObj.categories) ? dataObj.categories : [],
        products: Array.isArray(dataObj.products) ? dataObj.products : [],
        coupons: Array.isArray(dataObj.coupons) ? dataObj.coupons : [],
        suppliers: Array.isArray(dataObj.suppliers) ? dataObj.suppliers : [],
        orders: Array.isArray(dataObj.orders) ? dataObj.orders : [],
        customers: Array.isArray(dataObj.customers) ? dataObj.customers : [],
        stockMovements: Array.isArray(dataObj.stockMovements) ? dataObj.stockMovements : [],
        verificationCodes: Array.isArray(dataObj.verificationCodes) ? dataObj.verificationCodes : [],
        expenses: Array.isArray(dataObj.expenses) ? dataObj.expenses : [],
        storeSettings: dataObj.storeSettings
          ? Array.isArray(dataObj.storeSettings)
            ? dataObj.storeSettings
            : [dataObj.storeSettings]
          : [],
        homepagePromoSlots: dataObj.homepagePromoSlots
          ? Object.values(dataObj.homepagePromoSlots as Record<string, any>)
          : [],
      },
    };

    const report = await runFirestoreToMysqlImport({
      bundle,
      dryRun: false,
      migrateMedia: Boolean(req.body?.migrateMedia),
    });

    await appendAuditLogMysql({
      actorUid: staff.uid,
      actorEmail: staff.email,
      actorRole: staff.role,
      action: 'Restored workspace backup into MySQL',
      targetCollection: 'database',
      targetId: 'restore',
      details: `reconciled=${report.reconciliationMatched}`,
    });

    res.status(report.ok ? 200 : 400).json(report);
  });
}
