import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  getCourierExternalTrackingUrl,
  getPathaoBaseUrlForMode,
  IntegrationsVault,
  maskSecretValue,
} from './integrationsVault.ts';

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'orliva-vault-test-'));
}

test('All merchant payment gateways and couriers start disabled and Not Connected by default', () => {
  const dir = createTempDir();
  try {
    const vault = new IntegrationsVault(dir);
    const gateways = vault.getAllMaskedMerchantGateways();
    assert.equal(gateways.length, 3);
    for (const gw of gateways) {
      assert.equal(gw.enabled, false, `${gw.id} must be disabled by default`);
      assert.equal(gw.verified, false, `${gw.id} must be unverified by default`);
      assert.equal(gw.checkoutAvailable, false, `${gw.id} must be hidden from checkout by default`);
      assert.equal(gw.connectionStatus, 'not_connected');
    }

    const couriers = vault.getAllMaskedCouriers();
    assert.equal(couriers.length, 2);
    for (const c of couriers) {
      assert.equal(c.enabled, false, `${c.id} must be disabled by default`);
      assert.equal(c.verified, false, `${c.id} must be unverified by default`);
      assert.equal(c.connectionStatus, 'not_connected');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Credentials are AES-256-GCM encrypted at rest, never exposed in plaintext, and persist across restarts', () => {
  const dir = createTempDir();
  try {
    const vault = new IntegrationsVault(dir);
    const saveRes = vault.saveMerchantGatewayConfig(
      'sslcommerz',
      {
        mode: 'sandbox',
        storeId: 'orliva_store_9911',
        storePassword: 'SuperSecretStorePassword!42',
      },
      'rothykhan001@gmail.com'
    );
    assert.equal(saveRes.ok, true);
    assert.equal(saveRes.view?.configured, true);
    assert.equal(saveRes.view?.enabled, false);

    // Raw ciphertext file on disk must NOT contain plaintext secrets
    const rawDisk = fs.readFileSync(path.join(dir, 'integrations_vault.enc.json'), 'utf8');
    assert.equal(rawDisk.includes('SuperSecretStorePassword!42'), false);
    assert.equal(rawDisk.includes('orliva_store_9911'), false);
    assert.equal(rawDisk.includes('aes-256-gcm'), true);

    // Masked view & public status must NEVER contain plaintext secrets
    const maskedJson = JSON.stringify(vault.getAllMaskedMerchantGateways());
    const publicJson = JSON.stringify(vault.getPublicMerchantGatewaysStatus());
    assert.equal(maskedJson.includes('SuperSecretStorePassword!42'), false);
    assert.equal(publicJson.includes('SuperSecretStorePassword!42'), false);
    assert.equal(publicJson.includes('orliva_store_9911'), false);

    // Simulate fresh server restart by constructing a new IntegrationsVault instance on the same directory
    const restartedVault = new IntegrationsVault(dir);
    const reloaded = restartedVault.getMerchantGatewayCredentials('sslcommerz');
    assert.equal(reloaded.credentials.storeId, 'orliva_store_9911');
    assert.equal(reloaded.credentials.storePassword, 'SuperSecretStorePassword!42');
    assert.equal(reloaded.mode, 'sandbox');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Merchant gateway and courier enable toggle requires saved credentials AND verified connection', () => {
  const dir = createTempDir();
  try {
    const vault = new IntegrationsVault(dir);

    // Attempt enabling unconfigured bKash Merchant -> blocked
    const unconfiguredEnable = vault.saveMerchantGatewayConfig('bkash', { enabled: true }, 'admin@orliva.com');
    assert.equal(unconfiguredEnable.ok, false);

    // Save credentials -> still unverified -> enabling still blocked
    const saved = vault.saveMerchantGatewayConfig(
      'bkash',
      {
        mode: 'sandbox',
        appKey: 'bkash_key_123456',
        appSecret: 'bkash_secret_987654',
        username: 'orliva_merchant',
        password: 'bkash_password_abc',
      },
      'admin@orliva.com'
    );
    assert.equal(saved.ok, true);
    assert.equal(vault.saveMerchantGatewayConfig('bkash', { enabled: true }, 'admin@orliva.com').ok, false);

    // Record genuine connection verification -> enabling succeeds & checkoutAvailable becomes true
    vault.recordMerchantGatewayTestResult('bkash', { connected: true, message: 'Connected' }, 'admin@orliva.com');
    const enabled = vault.saveMerchantGatewayConfig('bkash', { enabled: true }, 'admin@orliva.com');
    assert.equal(enabled.ok, true);
    assert.equal(enabled.view?.enabled, true);
    assert.equal(enabled.view?.checkoutAvailable, true);

    // Changing mode or password resets verified & enabled to false until re-verified
    const changedMode = vault.saveMerchantGatewayConfig('bkash', { mode: 'production' }, 'admin@orliva.com');
    assert.equal(changedMode.ok, true);
    assert.equal(changedMode.view?.verified, false);
    assert.equal(changedMode.view?.enabled, false);
    assert.equal(changedMode.view?.checkoutAvailable, false);
    // Existing saved secrets remain preserved during partial update
    assert.equal(vault.getMerchantGatewayCredentials('bkash').credentials.appSecret, 'bkash_secret_987654');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Pathao pickup store selection and Steadfast credentials save independently and map sandbox/production URLs', () => {
  const dir = createTempDir();
  try {
    const vault = new IntegrationsVault(dir);

    const sfSave = vault.saveCourierConfig(
      'steadfast',
      { apiKey: 'sf_api_key_abc123', secretKey: 'sf_secret_key_xyz789' },
      'admin@orliva.com'
    );
    assert.equal(sfSave.ok, true);
    assert.equal(sfSave.view?.configured, true);
    assert.equal(sfSave.view?.enabled, false);

    const pathaoSave = vault.saveCourierConfig(
      'pathao',
      {
        mode: 'sandbox',
        clientId: 'pth_client_1234',
        clientSecret: 'pth_secret_5678',
        username: 'hub@orliva.com',
        password: 'PathaoPassword!1',
        storeId: '98214',
        storeName: 'ORLIVA Dhaka Main Hub',
      },
      'admin@orliva.com'
    );
    assert.equal(pathaoSave.ok, true);
    assert.equal(pathaoSave.view?.storeId, '98214');
    assert.equal(pathaoSave.view?.storeName, 'ORLIVA Dhaka Main Hub');
    assert.equal(getPathaoBaseUrlForMode('sandbox'), 'https://courier-api-sandbox.pathao.com');
    assert.equal(getPathaoBaseUrlForMode('production'), 'https://api-hermes.pathao.com');

    // Verify Steadfast test failure disables it & marks error
    const sfFail = vault.recordCourierTestResult(
      'steadfast',
      { connected: false, message: 'Invalid Api-Key' },
      'admin@orliva.com'
    );
    assert.equal(sfFail.connectionStatus, 'error');
    assert.equal(sfFail.enabled, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('External courier tracking URL builder generates official links and blocks simulated IDs', () => {
  assert.equal(getCourierExternalTrackingUrl('steadfast', '15BA4A229'), 'https://steadfast.com.bd/t/15BA4A229');
  assert.equal(
    getCourierExternalTrackingUrl('pathao', 'DT123456789'),
    'https://merchant.pathao.com/tracking?consignment_id=DT123456789'
  );
  assert.equal(getCourierExternalTrackingUrl('steadfast', 'SF-SIM-123456'), null);
  assert.equal(getCourierExternalTrackingUrl('pathao', 'PTH-SIM-987654'), null);
  assert.equal(maskSecretValue('-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----'), 'PEM Key Saved (••••••)');
});
