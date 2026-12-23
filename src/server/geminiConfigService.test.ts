import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  getEffectiveGeminiRuntime,
  getPublicGeminiConfig,
  maskGeminiApiKey,
  normalizeGeminiModel,
  readGeminiUsageStats,
  recordGeminiUsageEvent,
  sanitizeGeminiLogText,
  saveGeminiAdminConfig,
  testGeminiConnectionLive,
} from './geminiConfigService.ts';

function withIsolatedEnv(fn: (tmpDir: string) => Promise<void> | void) {
  return async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orliva-gemini-test-'));
    const prevDataDir = process.env.ORLIVA_DATA_DIR;
    const prevEnvKey = process.env.GEMINI_API_KEY;
    const prevEncKey = process.env.GEMINI_CONFIG_ENCRYPTION_KEY;
    const prevModel = process.env.GEMINI_MODEL;

    process.env.ORLIVA_DATA_DIR = tmpDir;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_CONFIG_ENCRYPTION_KEY;
    delete process.env.GEMINI_MODEL;

    try {
      await fn(tmpDir);
    } finally {
      if (prevDataDir === undefined) delete process.env.ORLIVA_DATA_DIR;
      else process.env.ORLIVA_DATA_DIR = prevDataDir;

      if (prevEnvKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevEnvKey;

      if (prevEncKey === undefined) delete process.env.GEMINI_CONFIG_ENCRYPTION_KEY;
      else process.env.GEMINI_CONFIG_ENCRYPTION_KEY = prevEncKey;

      if (prevModel === undefined) delete process.env.GEMINI_MODEL;
      else process.env.GEMINI_MODEL = prevModel;

      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  };
}

test(
  'Gemini admin vault encrypts API key with isolated AES-256-GCM key and never exposes raw secret',
  withIsolatedEnv(async (tmpDir) => {
    process.env.GEMINI_CONFIG_ENCRYPTION_KEY = 'isolated-gemini-encryption-secret-01';
    const fakeSecretKey = 'AIzaSyFakeTestKeyForEncryptionAudit987654321';

    const saved = await saveGeminiAdminConfig({
      enabled: true,
      model: 'gemini-4-hydrogen',
      apiKey: fakeSecretKey,
      updatedBy: 'rothykhan001@gmail.com',
    });

    assert.equal(saved.enabled, true);
    assert.equal(saved.model, 'gemini-4-hydrogen');
    assert.equal(saved.keySource, 'encrypted_admin_vault');
    assert.equal(saved.adminKeyConfigured, true);
    assert.equal(saved.envKeyConfigured, false);
    assert.equal(saved.connectionStatus, 'untested');
    assert.equal(saved.maskedKey, maskGeminiApiKey(fakeSecretKey));
    assert.ok(!JSON.stringify(saved).includes(fakeSecretKey), 'Public config must never include plaintext API key');

    const encFile = path.join(tmpDir, 'gemini_config.enc.json');
    assert.equal(fs.existsSync(encFile), true);
    const encRaw = fs.readFileSync(encFile, 'utf8');
    assert.ok(!encRaw.includes(fakeSecretKey), 'Encrypted file on disk must never contain plaintext API key');

    // Wrong separate encryption key must fail decryption gracefully rather than leaking or crashing
    process.env.GEMINI_CONFIG_ENCRYPTION_KEY = 'completely-different-key-99';
    const runtimeWrongKey = getEffectiveGeminiRuntime();
    assert.equal(runtimeWrongKey.apiKey, '');

    // Original encryption key restores exact admin key
    process.env.GEMINI_CONFIG_ENCRYPTION_KEY = 'isolated-gemini-encryption-secret-01';
    const runtimeRightKey = getEffectiveGeminiRuntime();
    assert.equal(runtimeRightKey.apiKey, fakeSecretKey);
    assert.equal(runtimeRightKey.keySource, 'encrypted_admin_vault');
  })
);

test(
  'Server GEMINI_API_KEY takes preference over encrypted Admin Vault key, and Admin key replace/clear works safely',
  withIsolatedEnv(async () => {
    const adminKey1 = 'AIzaSyAdminVaultKeyOne1111111111111111';
    const adminKey2 = 'AIzaSyAdminVaultKeyTwo2222222222222222';
    const envKey = 'AIzaSyProductionEnvPreferred999999999';

    await saveGeminiAdminConfig({
      enabled: true,
      model: 'gemini-3.5-flash-lite',
      apiKey: adminKey1,
      updatedBy: 'superadmin@orliva.com',
    });

    process.env.GEMINI_API_KEY = envKey;
    const withEnv = getPublicGeminiConfig();
    assert.equal(withEnv.keySource, 'server_env');
    assert.equal(withEnv.envKeyConfigured, true);
    assert.equal(withEnv.adminKeyConfigured, true);
    assert.equal(withEnv.maskedKey, maskGeminiApiKey(envKey));
    assert.equal(getEffectiveGeminiRuntime().apiKey, envKey);

    // Removing server env falls back cleanly to encrypted admin vault key
    delete process.env.GEMINI_API_KEY;
    assert.equal(getEffectiveGeminiRuntime().apiKey, adminKey1);

    // Replacing admin key updates active key and keeps untested status until verified
    const replaced = await saveGeminiAdminConfig({
      apiKey: adminKey2,
      updatedBy: 'superadmin@orliva.com',
    });
    assert.equal(replaced.connectionStatus, 'untested');
    assert.equal(getEffectiveGeminiRuntime().apiKey, adminKey2);

    // Removing admin key leaves status not_configured cleanly without throwing
    const cleared = await saveGeminiAdminConfig({
      clearAdminKey: true,
      updatedBy: 'superadmin@orliva.com',
    });
    assert.equal(cleared.adminKeyConfigured, false);
    assert.equal(cleared.connectionStatus, 'not_configured');
    assert.equal(getEffectiveGeminiRuntime().apiKey, '');
  })
);

test(
  'Model validation allows supported Gemini 3.5/4 models and rejects deprecated models',
  withIsolatedEnv(async () => {
    assert.equal(normalizeGeminiModel('gemini-3.5-flash-lite'), 'gemini-3.5-flash-lite');
    assert.equal(normalizeGeminiModel('gemini-4-hydrogen'), 'gemini-4-hydrogen');
    assert.equal(normalizeGeminiModel('gemini-4-neon'), 'gemini-4-neon');
    assert.equal(normalizeGeminiModel('gemini-4-carbon'), 'gemini-4-carbon');
    assert.equal(normalizeGeminiModel('gemini-4-argon'), 'gemini-4-argon');

    assert.throws(() => normalizeGeminiModel('gemini-1.5-flash'), /deprecated/i);
    assert.throws(() => normalizeGeminiModel('gemini-2.0-flash'), /deprecated/i);
    assert.throws(() => normalizeGeminiModel('gemini-pro'), /deprecated/i);
    assert.throws(() => normalizeGeminiModel('unknown-model-xyz'), /Unsupported/i);
  })
);

test(
  'Usage metrics track calls/tokens and redact API keys from stored error diagnostics',
  withIsolatedEnv(async () => {
    const secretLike = 'AIzaSySecretLeakAttempt1234567890ABCDEF';

    recordGeminiUsageEvent({
      ok: true,
      modelUsed: 'gemini-3.5-flash-lite',
      usageMetadata: { promptTokens: 120, outputTokens: 45, totalTokens: 165 },
    });
    recordGeminiUsageEvent({
      ok: false,
      modelUsed: 'gemini-4-hydrogen',
      errorCode: 'RATE_LIMIT_EXCEEDED',
      errorMessage: `Upstream rejected request using key ${secretLike} with 429 quota error.`,
    });

    const stats = readGeminiUsageStats();
    assert.equal(stats.totalRequests, 2);
    assert.equal(stats.successfulRequests, 1);
    assert.equal(stats.failedRequests, 1);
    assert.equal(stats.totalTokensUsed, 165);
    assert.equal(stats.lastPromptTokens, 120);
    assert.equal(stats.lastOutputTokens, 45);
    assert.equal(stats.lastErrorCode, 'RATE_LIMIT_EXCEEDED');
    assert.ok(!String(stats.lastErrorMessage || '').includes(secretLike));
    assert.ok(String(stats.lastErrorMessage || '').includes('[REDACTED_API_KEY]'));
    assert.equal(
      sanitizeGeminiLogText(`bad key ${secretLike}`, secretLike).includes(secretLike),
      false
    );

    // Live test with no key configured reports missing key honestly without faking Connected
    const missingTest = await testGeminiConnectionLive({ testedBy: 'rothykhan001@gmail.com' });
    assert.equal(missingTest.ok, false);
    assert.equal(missingTest.connectionStatus, 'not_configured');
    assert.equal(missingTest.errorCode, 'MISSING_API_KEY');
  })
);
