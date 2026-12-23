import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveImageForVision, ProductAiError } from './productAi.ts';
import { buildProductResearchFingerprint } from '../utils/productLocalization.ts';

test('Legacy /api/uploads/media/<existing-file>.webp resolves safely for AI Vision', async () => {
  const mediaDir = path.resolve(process.cwd(), 'uploads/media');
  await fs.mkdir(mediaDir, { recursive: true });
  const files = await fs.readdir(mediaDir).catch(() => []);
  let target = files.find((f) => /\.(webp|png|jpe?g)$/i.test(f));
  let createdFixture = false;

  if (!target) {
    target = `test-fixture-${Date.now()}.webp`;
    // Minimal valid WebP RIFF/WEBP VP8L header (>100 bytes when base64 encoded)
    const sampleWebp = Buffer.from(
      '524946462e000000574542505650384c220000002f00000010071011118888fe070000000000000000000000000000000000000000000000',
      'hex'
    );
    const padded = Buffer.concat([sampleWebp, Buffer.alloc(64, 0x00)]);
    await fs.writeFile(path.join(mediaDir, target), padded);
    createdFixture = true;
  }

  try {
    const resolved = await resolveImageForVision(`/api/uploads/media/${target}`);
    assert.equal(resolved.sourceKind, 'local_asset');
    assert.match(resolved.mimeType, /^image\/(webp|png|jpeg)$/);
    assert.ok(resolved.data.length > 100, 'Expected non-empty base64 image payload');
  } finally {
    if (createdFixture && target) {
      await fs.unlink(path.join(mediaDir, target)).catch(() => {});
    }
  }
});

test('Missing legacy /api/uploads/media/<nonexistent>.webp throws actionable VISION_INPUT_ERROR', async () => {
  await assert.rejects(
    () => resolveImageForVision('/api/uploads/media/media-nonexistent-123456.webp'),
    (err: unknown) => {
      assert.ok(err instanceof ProductAiError);
      assert.equal(err.code, 'VISION_INPUT_ERROR');
      assert.equal(err.stage, 'image_input');
      assert.match(err.message, /Re-upload Image/i);
      return true;
    }
  );
});

test('Path traversal attempts via /api/uploads/media/ are strictly rejected', async () => {
  for (const badPath of [
    '/api/uploads/media/../../package.json',
    '/api/uploads/media/..%2F..%2F.env',
    '/api/uploads/media/../../uploads/.telegram_master.key',
  ]) {
    await assert.rejects(
      () => resolveImageForVision(badPath),
      (err: unknown) => {
        assert.ok(err instanceof ProductAiError);
        assert.equal(err.code, 'VISION_INPUT_ERROR');
        assert.equal(err.stage, 'image_input');
        return true;
      }
    );
  }
});

test('SSRF attempts targeting localhost or cloud metadata IPs are strictly blocked', async () => {
  for (const badUrl of [
    'http://127.0.0.1:3000/api/health',
    'http://localhost:3000/api/uploads/media/test.webp',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/secret.png',
  ]) {
    await assert.rejects(
      () => resolveImageForVision(badUrl),
      (err: unknown) => {
        assert.ok(err instanceof ProductAiError);
        assert.equal(err.code, 'VISION_INPUT_ERROR');
        assert.equal(err.stage, 'image_input');
        return true;
      }
    );
  }
});

test('Cloud-persisted base64 data URI validates magic bytes and resolves cleanly', async () => {
  // Minimal valid 1x1 PNG bytes
  const validPngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8n8AAAAASUVORK5CYII=';
  const resolved = await resolveImageForVision(`data:image/png;base64,${validPngBase64}`);
  assert.equal(resolved.sourceKind, 'data_uri');
  assert.equal(resolved.mimeType, 'image/png');
  assert.equal(resolved.data, validPngBase64);

  // Corrupted non-image bytes disguised as image/png must be rejected
  await assert.rejects(
    () => resolveImageForVision(`data:image/png;base64,${Buffer.from('not-an-image-at-all').toString('base64')}`),
    (err: unknown) => {
      assert.ok(err instanceof ProductAiError);
      assert.equal(err.code, 'VISION_INPUT_ERROR');
      assert.equal(err.stage, 'image_input');
      return true;
    }
  );
});

test('Distinct products and updated images always produce distinct research fingerprints (no cross-product leakage)', () => {
  const fpA1 = buildProductResearchFingerprint({
    productId: 'prod-A',
    nameEn: 'CeraVe Foaming Facial Cleanser',
    brand: 'CeraVe',
    imageUrl: 'https://firebasestorage.googleapis.com/v0/b/demo/o/products%2Fprod-A%2Fimages%2Fimg1.webp?alt=media',
  });
  const fpA2 = buildProductResearchFingerprint({
    productId: 'prod-A',
    nameEn: 'CeraVe Foaming Facial Cleanser',
    brand: 'CeraVe',
    imageUrl: 'https://firebasestorage.googleapis.com/v0/b/demo/o/products%2Fprod-A%2Fimages%2Fimg2.webp?alt=media',
  });
  const fpB = buildProductResearchFingerprint({
    productId: 'prod-B',
    nameEn: 'COSRX Advanced Snail 96 Mucin Power Essence',
    brand: 'COSRX',
    imageUrl: 'https://firebasestorage.googleapis.com/v0/b/demo/o/products%2Fprod-B%2Fimages%2Fimg1.webp?alt=media',
  });

  assert.notEqual(fpA1, fpA2, 'Changing product image must invalidate previous research fingerprint');
  assert.notEqual(fpA1, fpB, 'Two different products must never share a research fingerprint');
});
