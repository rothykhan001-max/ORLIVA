import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  resolvePrivatePaymentProofFileForRead,
  resolvePublicMediaFileForRead,
  savePrivatePaymentProofFile,
  savePublicMediaFile,
  validateMediaBuffer,
} from './mediaStorageService.ts';
import {
  issueCheckoutSessionToken,
  issueProofViewToken,
  verifyCheckoutSessionToken,
  verifyProofViewToken,
} from './securityHelpers.ts';
import { validateAndPersistOrder, type AuthoritativeOrderContext } from './orderService.ts';
import { buildProductionDeployZipBuffer, isExcludedFromDeployZip } from './deployZipService.ts';

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const VALID_WEBP = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([0x10, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP', 'ascii'),
  Buffer.from('VP8 ', 'ascii'),
]);
const VALID_MP4 = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftypisom', 'ascii'),
  Buffer.from([0x00, 0x00, 0x02, 0x00]),
]);
const VALID_WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);
const SAFE_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="24"/></svg>', 'utf8');
const XSS_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
const ONLOAD_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="10" height="10"/></svg>', 'utf8');

test('Persistent public media storage saves valid images & videos under ORLIVA_DATA_DIR/public/*', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'orliva-media-test-'));
  try {
    const imgSaved = savePublicMediaFile({
      folder: 'products',
      buffer: VALID_PNG,
      declaredMime: 'image/png',
      prefix: 'prod_1',
      baseDir: tmpRoot,
    });
    assert.equal(imgSaved.ok, true);
    if (!imgSaved.ok) return;
    assert.match(imgSaved.url, /^\/api\/media\/public\/products\/prod_1-.*\.png$/);
    assert.equal(fs.existsSync(path.join(tmpRoot, 'public', 'products', imgSaved.filename)), true);

    const resolvedImg = resolvePublicMediaFileForRead({
      folder: 'products',
      filename: imgSaved.filename,
      baseDir: tmpRoot,
    });
    assert.equal(resolvedImg.ok, true);

    const svgSaved = savePublicMediaFile({
      folder: 'branding',
      buffer: SAFE_SVG,
      declaredMime: 'image/svg+xml',
      prefix: 'logo',
      baseDir: tmpRoot,
    });
    assert.equal(svgSaved.ok, true);

    const mp4Saved = savePublicMediaFile({
      folder: 'videos',
      buffer: VALID_MP4,
      declaredMime: 'video/mp4',
      prefix: 'promo',
      baseDir: tmpRoot,
    });
    assert.equal(mp4Saved.ok, true);
    if (mp4Saved.ok) {
      assert.match(mp4Saved.url, /^\/api\/media\/public\/videos\/promo-.*\.mp4$/);
    }

    const webmSaved = savePublicMediaFile({
      folder: 'campaigns',
      buffer: VALID_WEBM,
      declaredMime: 'video/webm',
      prefix: 'camp',
      baseDir: tmpRoot,
    });
    assert.equal(webmSaved.ok, true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Media storage rejects disguised files, XSS SVGs, wrong folders, oversize files, and path traversal', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'orliva-media-sec-'));
  try {
    // Disguised HTML pretending to be PNG
    const fakePng = validateMediaBuffer({
      buffer: Buffer.from('<html>not a png</html>', 'utf8'),
      declaredMime: 'image/png',
      folder: 'products',
    });
    assert.equal(fakePng.ok, false);
    if (!fakePng.ok) assert.equal(fakePng.code, 'INVALID_FILE_SIGNATURE');

    // Disguised text pretending to be MP4
    const fakeMp4 = validateMediaBuffer({
      buffer: Buffer.from('plain text masquerading as mp4 video', 'utf8'),
      declaredMime: 'video/mp4',
      folder: 'videos',
    });
    assert.equal(fakeMp4.ok, false);

    // XSS SVGs rejected even in branding folder
    const xssRes = validateMediaBuffer({ buffer: XSS_SVG, declaredMime: 'image/svg+xml', folder: 'branding' });
    assert.equal(xssRes.ok, false);
    if (!xssRes.ok) assert.equal(xssRes.code, 'UNSAFE_SVG');

    const onloadRes = validateMediaBuffer({ buffer: ONLOAD_SVG, declaredMime: 'image/svg+xml', folder: 'favicon' });
    assert.equal(onloadRes.ok, false);

    // SVG rejected in products folder
    const svgInProducts = validateMediaBuffer({ buffer: SAFE_SVG, declaredMime: 'image/svg+xml', folder: 'products' });
    assert.equal(svgInProducts.ok, false);
    if (!svgInProducts.ok) assert.equal(svgInProducts.code, 'SVG_NOT_ALLOWED_IN_FOLDER');

    // Video rejected in products folder
    const vidInProducts = validateMediaBuffer({ buffer: VALID_MP4, declaredMime: 'video/mp4', folder: 'products' });
    assert.equal(vidInProducts.ok, false);

    // Oversize payment proof (>2MB) rejected
    const oversizedProof = Buffer.concat([VALID_JPEG, Buffer.alloc(2 * 1024 * 1024 + 32)]);
    const proofErr = validateMediaBuffer({
      buffer: oversizedProof,
      declaredMime: 'image/jpeg',
      folder: 'payment-proofs',
    });
    assert.equal(proofErr.ok, false);
    if (!proofErr.ok) assert.equal(proofErr.code, 'FILE_TOO_LARGE');

    // Path traversal attempts blocked on public media resolver
    assert.equal(
      resolvePublicMediaFileForRead({ folder: '../private', filename: 'proof-1234.jpg', baseDir: tmpRoot }).ok,
      false
    );
    assert.equal(
      resolvePublicMediaFileForRead({ folder: 'products', filename: '../../.env', baseDir: tmpRoot }).ok,
      false
    );
    assert.equal(
      resolvePublicMediaFileForRead({ folder: 'private', filename: 'proof-1234.jpg', baseDir: tmpRoot }).ok,
      false
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Private payment proofs live strictly outside public/ and support legacy payment-proofs fallback', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'orliva-proofs-'));
  try {
    const saved = savePrivatePaymentProofFile({
      buffer: VALID_WEBP,
      declaredMime: 'image/webp',
      baseDir: tmpRoot,
    });
    assert.equal(saved.ok, true);
    if (!saved.ok) return;

    assert.equal(fs.existsSync(path.join(tmpRoot, 'private', 'payment-proofs', saved.filename)), true);
    assert.equal(fs.existsSync(path.join(tmpRoot, 'public', saved.filename)), false);

    const resolvedNew = resolvePrivatePaymentProofFileForRead({ filename: saved.filename, baseDir: tmpRoot });
    assert.equal(resolvedNew.ok, true);
    if (resolvedNew.ok) assert.equal(resolvedNew.isLegacyLocation, false);

    // Legacy location fallback works for pre-existing payment proofs
    const legacyDir = path.join(tmpRoot, 'payment-proofs');
    fs.mkdirSync(legacyDir, { recursive: true });
    const legacyName = 'proof-1797412813566-d23597bf124ea4fa.jpg';
    fs.writeFileSync(path.join(legacyDir, legacyName), VALID_JPEG);

    const resolvedLegacy = resolvePrivatePaymentProofFileForRead({ filename: legacyName, baseDir: tmpRoot });
    assert.equal(resolvedLegacy.ok, true);
    if (resolvedLegacy.ok) assert.equal(resolvedLegacy.isLegacyLocation, true);

    // Path traversal on private proofs rejected
    assert.equal(
      resolvePrivatePaymentProofFileForRead({ filename: '../orders_store.json', baseDir: tmpRoot }).ok,
      false
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Scoped HMAC proof view tokens and checkout session tokens enforce exact binding & expiry', () => {
  const secret = 'test-secret-0123456789abcdef0123456789abcdef';
  const now = 1_750_000_000_000;

  // Proof view tokens
  const proofToken = issueProofViewToken({
    filename: 'proof-12345-abcdef.jpg',
    secret,
    ttlMs: 60_000,
    nowMs: now,
  });
  assert.equal(
    verifyProofViewToken({ token: proofToken, expectedFilename: 'proof-12345-abcdef.jpg', secret, nowMs: now + 1000 }).ok,
    true
  );
  assert.equal(
    verifyProofViewToken({ token: proofToken, expectedFilename: 'proof-other.jpg', secret, nowMs: now + 1000 }).ok,
    false
  );
  assert.equal(
    verifyProofViewToken({ token: `${proofToken}x`, expectedFilename: 'proof-12345-abcdef.jpg', secret, nowMs: now + 1000 }).ok,
    false
  );
  assert.equal(
    verifyProofViewToken({ token: proofToken, expectedFilename: 'proof-12345-abcdef.jpg', secret, nowMs: now + 65_000 }).ok,
    false
  );

  // Checkout session tokens
  const sessionToken = issueCheckoutSessionToken({
    orderId: 'ord-multi-1',
    orderNumber: 'ORL-2026-9001',
    totalAmount: 2470,
    userId: 'cust-uid-1',
    secret,
    ttlMs: 120_000,
    nowMs: now,
  });
  assert.equal(
    verifyCheckoutSessionToken({
      token: sessionToken,
      expectedOrderId: 'ord-multi-1',
      expectedOrderNumber: 'ORL-2026-9001',
      expectedAmount: 2470,
      verifiedFirebaseUid: 'cust-uid-1',
      secret,
      nowMs: now + 1000,
    }).ok,
    true
  );
  // Tampered amount rejected
  assert.equal(
    verifyCheckoutSessionToken({
      token: sessionToken,
      expectedOrderId: 'ord-multi-1',
      expectedOrderNumber: 'ORL-2026-9001',
      expectedAmount: 100,
      verifiedFirebaseUid: 'cust-uid-1',
      secret,
      nowMs: now + 1000,
    }).ok,
    false
  );
  // Wrong authenticated user rejected
  assert.equal(
    verifyCheckoutSessionToken({
      token: sessionToken,
      expectedOrderId: 'ord-multi-1',
      expectedOrderNumber: 'ORL-2026-9001',
      expectedAmount: 2470,
      verifiedFirebaseUid: 'attacker-uid',
      secret,
      nowMs: now + 1000,
    }).ok,
    false
  );
  // Expired session rejected
  assert.equal(
    verifyCheckoutSessionToken({
      token: sessionToken,
      expectedOrderId: 'ord-multi-1',
      expectedOrderNumber: 'ORL-2026-9001',
      expectedAmount: 2470,
      verifiedFirebaseUid: 'cust-uid-1',
      secret,
      nowMs: now + 125_000,
    }).ok,
    false
  );
});

test('Multi-item order validation rejects forged product IDs, item #2 price tampering, and split-line stock bypass', () => {
  const catalog: AuthoritativeOrderContext = {
    catalogReachable: true,
    productsById: {
      'prod-a': { id: 'prod-a', sellingPrice: 1200, discountPrice: 950, currentStock: 5 },
      'prod-b': { id: 'prod-b', sellingPrice: 800, currentStock: 4 },
    },
    missingProductIds: ['prod-forged-999'],
    deliverySettings: {
      insideDhaka: 70,
      outsideDhaka: 130,
      expressDhaka: 150,
      freeDeliveryThreshold: 5000,
    },
    couponsLoaded: true,
    matchedCoupon: null,
  };

  const baseOrder = {
    id: 'ord-multi-valid-1',
    orderNumber: 'ORL-2026-8801',
    customerName: 'Nadia Rahman',
    phone: '01712345678',
    district: 'Dhaka',
    upazila: 'Dhanmondi',
    address: 'House 12, Road 5, Dhanmondi',
    deliveryMethod: 'inside_dhaka',
    paymentMethod: 'cod',
    paymentStatus: 'unpaid',
    status: 'confirmed',
  };

  // 1. Valid multi-item order succeeds
  const validRes = validateAndPersistOrder({
    order: {
      ...baseOrder,
      items: [
        { productId: 'prod-a', name: 'Serum A', quantity: 2, unitPrice: 950 },
        { productId: 'prod-b', name: 'Cleanser B', quantity: 1, unitPrice: 800 },
      ],
      subtotal: 2700,
      discount: 0,
      deliveryCharge: 70,
      totalAmount: 2770,
    },
    authoritative: catalog,
    skipPersist: true,
  });
  assert.equal(validRes.ok, true);

  // 2. Forged/non-existent product ID in multi-item cart MUST be rejected
  const missingProdRes = validateAndPersistOrder({
    order: {
      ...baseOrder,
      id: 'ord-multi-forged-2',
      orderNumber: 'ORL-2026-8802',
      items: [
        { productId: 'prod-a', name: 'Serum A', quantity: 1, unitPrice: 950 },
        { productId: 'prod-forged-999', name: 'Fake Cheap Item', quantity: 1, unitPrice: 10 },
      ],
      subtotal: 960,
      discount: 0,
      deliveryCharge: 70,
      totalAmount: 1030,
    },
    authoritative: catalog,
    skipPersist: true,
  });
  assert.equal(missingProdRes.ok, false);
  if (!missingProdRes.ok) assert.equal(missingProdRes.code, 'PRODUCT_NOT_FOUND');

  // 3. Price tampering on item #2 MUST be rejected
  const tamperedItem2Res = validateAndPersistOrder({
    order: {
      ...baseOrder,
      id: 'ord-multi-tamper-3',
      orderNumber: 'ORL-2026-8803',
      items: [
        { productId: 'prod-a', name: 'Serum A', quantity: 1, unitPrice: 950 },
        { productId: 'prod-b', name: 'Cleanser B', quantity: 1, unitPrice: 50 },
      ],
      subtotal: 1000,
      discount: 0,
      deliveryCharge: 70,
      totalAmount: 1070,
    },
    authoritative: catalog,
    skipPersist: true,
  });
  assert.equal(tamperedItem2Res.ok, false);
  if (!tamperedItem2Res.ok) assert.equal(tamperedItem2Res.code, 'PRICE_TAMPERING_DETECTED');

  // 4. Duplicate productId lines exceeding stock (3 + 3 > 5) MUST be rejected
  const splitStockRes = validateAndPersistOrder({
    order: {
      ...baseOrder,
      id: 'ord-multi-split-4',
      orderNumber: 'ORL-2026-8804',
      items: [
        { productId: 'prod-a', name: 'Serum A', quantity: 3, unitPrice: 950 },
        { productId: 'prod-a', name: 'Serum A', quantity: 3, unitPrice: 950 },
      ],
      subtotal: 5700,
      discount: 0,
      deliveryCharge: 0,
      totalAmount: 5700,
    },
    authoritative: catalog,
    skipPersist: true,
  });
  assert.equal(splitStockRes.ok, false);
  if (!splitStockRes.ok) assert.equal(splitStockRes.code, 'INSUFFICIENT_STOCK');
});

test('Production deploy ZIP strictly excludes secrets, keys, uploads, and service accounts', () => {
  assert.equal(isExcludedFromDeployZip('.env'), true);
  assert.equal(isExcludedFromDeployZip('.env.production'), true);
  assert.equal(isExcludedFromDeployZip('.env.example'), false);
  assert.equal(isExcludedFromDeployZip('uploads/private/payment-proofs/proof-1.jpg'), true);
  assert.equal(isExcludedFromDeployZip('gen-lang-firebase-adminsdk.json'), true);
  assert.equal(isExcludedFromDeployZip('service-account-key.json'), true);
  assert.equal(isExcludedFromDeployZip('secrets/.security_master.key'), true);

  const { buffer, files } = buildProductionDeployZipBuffer();
  assert.ok(buffer.length > 50_000, 'Deploy ZIP should contain the project source files');
  assert.equal(files.includes('app.cjs'), true);
  assert.equal(files.includes('server.ts'), true);
  assert.equal(files.includes('DEPLOYMENT.md'), true);
  assert.equal(files.includes('BACKUP_AND_RESTORE.md'), true);
  assert.equal(files.includes('src/server/mediaStorageService.ts'), true);
  assert.equal(files.some((f) => f === '.env' || f.startsWith('uploads/') || f.endsWith('.key')), false);
});
