import assert from 'node:assert/strict';
import test from 'node:test';
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  computeTotpCode,
  decryptSecurityVault,
  disableAdminTwoFactor,
  enableAdminTwoFactor,
  encryptSecurityVault,
  generateRecoveryCodeBatch,
  generateTotpSecret,
  getAdminTwoFactorStatus,
  heartbeatAdminSession,
  listAdminSessionsForUid,
  markSessionTwoFactorVerified,
  parseUserAgentSummary,
  regenerateAdminRecoveryCodes,
  registerAdminSession,
  revokeAdminSession,
  revokeOtherAdminSessions,
  verifyAdminTwoFactorChallenge,
  verifyTotpCode,
  beginAdminTwoFactorSetup,
} from './adminSecurityService.ts';

test('1. RFC 6238 Base32 & TOTP code generation, verification, and replay protection', () => {
  const raw = Buffer.from('12345678901234567890', 'utf8');
  const encoded = base32Encode(raw);
  assert.equal(encoded, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.deepEqual(base32Decode(encoded), raw);

  // RFC 6238 Appendix B SHA1 test vector at T = 59s -> step 1 -> 287082
  assert.equal(computeTotpCode(encoded, 1), '287082');

  const secret = generateTotpSecret();
  const nowMs = 1_700_000_000_000;
  const step = Math.floor(nowMs / 1000 / 30);
  const code = computeTotpCode(secret, step);
  assert.match(code, /^\d{6}$/);

  const first = verifyTotpCode(secret, code, nowMs);
  assert.equal(first.valid, true);
  assert.equal(first.matchedStep, step);

  // Replay with same step must be rejected
  const replay = verifyTotpCode(secret, code, nowMs, first.matchedStep);
  assert.equal(replay.valid, false);
  assert.equal(replay.replayed, true);

  // Wrong code rejected
  const bad = verifyTotpCode(secret, '000000' === code ? '111111' : '000000', nowMs);
  assert.equal(bad.valid, false);

  const uri = buildOtpAuthUri('owner@orliva.com', secret);
  assert.ok(uri.startsWith('otpauth://totp/'));
  assert.ok(uri.includes(`secret=${secret}`));
});

test('2. AES-256-GCM encrypted security vault roundtrip & tamper detection', () => {
  const sampleVault = {
    'uid-test-1': {
      uid: 'uid-test-1',
      email: 'owner@orliva.com',
      enabled: true,
      secretBase32: generateTotpSecret(),
      recoveryCodes: [],
    },
  };
  const envelope = encryptSecurityVault(sampleVault);
  assert.equal(envelope.alg, 'aes-256-gcm');
  assert.ok(!envelope.ciphertext.includes('owner@orliva.com'));

  const decrypted = decryptSecurityVault(envelope);
  assert.ok(decrypted);
  assert.equal(decrypted!['uid-test-1'].email, 'owner@orliva.com');
  assert.equal(decrypted!['uid-test-1'].secretBase32, sampleVault['uid-test-1'].secretBase32);

  // Tampered auth tag must fail decryption cleanly
  const tampered = { ...envelope, tag: Buffer.from('0000000000000000').toString('base64') };
  assert.equal(decryptSecurityVault(tampered), null);
});

test('3. Recovery code batch generates 10 unique formatted codes with salted scrypt hashes', () => {
  const batch = generateRecoveryCodeBatch(10);
  assert.equal(batch.plaintextCodes.length, 10);
  assert.equal(batch.hashedRecords.length, 10);
  const unique = new Set(batch.plaintextCodes);
  assert.equal(unique.size, 10);
  for (let i = 0; i < 10; i += 1) {
    assert.match(batch.plaintextCodes[i], /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.equal(batch.hashedRecords[i].used, false);
    assert.notEqual(batch.hashedRecords[i].hash, batch.plaintextCodes[i]);
  }
});

test('4. Full 2FA lifecycle: setup, enable, verify TOTP, consume recovery code once, regenerate, disable', async () => {
  const testUid = `test-2fa-uid-${Date.now()}`;
  const testEmail = 'custom-admin@orliva.com';

  const setup = await beginAdminTwoFactorSetup(testUid, testEmail);
  assert.ok(setup.qrCodeDataUrl.startsWith('data:image/png;base64,'));
  assert.ok(setup.secretKey.length >= 16);

  // Reject wrong code during enable
  const badEnable = enableAdminTwoFactor(testUid, testEmail, '999999');
  assert.equal(badEnable.ok, false);

  // Compute valid live code for the pending secret
  const step = Math.floor(Date.now() / 1000 / 30);
  const validEnableCode = computeTotpCode(setup.secretKey, step);
  const enabled = enableAdminTwoFactor(testUid, testEmail, validEnableCode);
  assert.equal(enabled.ok, true);
  assert.equal(enabled.recoveryCodes?.length, 10);
  assert.equal(getAdminTwoFactorStatus(testUid).enabled, true);

  // Same code in same 30s window is blocked by replay protection
  const replayRes = verifyAdminTwoFactorChallenge(testUid, validEnableCode);
  assert.equal(replayRes.ok, false);

  // Single-use recovery code succeeds once and fails on second attempt
  const firstRecovery = enabled.recoveryCodes![0];
  const recUse1 = verifyAdminTwoFactorChallenge(testUid, firstRecovery);
  assert.equal(recUse1.ok, true);
  assert.equal(recUse1.usedRecoveryCode, true);
  assert.equal(recUse1.recoveryCodesRemaining, 9);

  const recUse2 = verifyAdminTwoFactorChallenge(testUid, firstRecovery);
  assert.equal(recUse2.ok, false);

  // Regenerate requires a fresh TOTP code (using next step +1 window)
  const nextCode = computeTotpCode(setup.secretKey, step + 1);
  const regen = regenerateAdminRecoveryCodes(testUid, nextCode);
  assert.equal(regen.ok, true);
  assert.equal(regen.recoveryCodes?.length, 10);

  // Disable using one of the freshly regenerated recovery codes
  const disabled = disableAdminTwoFactor(testUid, regen.recoveryCodes![0]);
  assert.equal(disabled.ok, true);
  assert.equal(getAdminTwoFactorStatus(testUid).enabled, false);
});

test('5. Active admin session tracking, heartbeat, 2FA marking, and remote revocation', () => {
  const testUid = `test-sess-uid-${Date.now()}`;
  const uaSummary = parseUserAgentSummary(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36'
  );
  assert.equal(uaSummary.browser, 'Google Chrome');
  assert.equal(uaSummary.os, 'macOS');

  const s1 = registerAdminSession({
    uid: testUid,
    email: 'admin@orliva.com',
    role: 'super_admin',
    provider: 'password',
    userAgent: 'Chrome/125.0 Windows NT 10.0',
    ipAddress: '203.0.113.10',
    hostOrigin: 'https://orliva.com',
  });
  const s2 = registerAdminSession({
    uid: testUid,
    email: 'admin@orliva.com',
    role: 'super_admin',
    provider: 'password',
    userAgent: 'Safari/17.0 iPhone',
    ipAddress: '203.0.113.11',
    hostOrigin: 'https://orliva.com',
  });

  assert.equal(s1.isNewSession, true);
  assert.equal(s2.isNewSession, true);
  assert.equal(markSessionTwoFactorVerified(testUid, s1.session.sessionId), true);

  const list = listAdminSessionsForUid(testUid, s1.session.sessionId);
  assert.equal(list.length, 2);
  assert.equal(list.find((s) => s.sessionId === s1.session.sessionId)?.isCurrent, true);

  // Revoke all other sessions keeping s1
  const revokedOthers = revokeOtherAdminSessions(testUid, s1.session.sessionId, 'Password changed');
  assert.equal(revokedOthers.revokedCount, 1);

  const hb1 = heartbeatAdminSession(testUid, s1.session.sessionId);
  const hb2 = heartbeatAdminSession(testUid, s2.session.sessionId);
  assert.equal(hb1.revoked, false);
  assert.equal(hb2.revoked, true);

  // Revoke s1 individually
  const rev1 = revokeAdminSession(testUid, s1.session.sessionId, 'Manual logout');
  assert.equal(rev1.revokedCount, 1);
  assert.equal(heartbeatAdminSession(testUid, s1.session.sessionId).revoked, true);
});
