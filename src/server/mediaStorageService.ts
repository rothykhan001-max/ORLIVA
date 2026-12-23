import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getOrlivaDataDir } from './dataDir.ts';

export const PUBLIC_MEDIA_FOLDERS = [
  'products',
  'categories',
  'branding',
  'favicon',
  'hero',
  'banners',
  'campaigns',
  'landing',
  'videos',
] as const;

export type PublicMediaFolder = (typeof PUBLIC_MEDIA_FOLDERS)[number];

const PUBLIC_FOLDER_SET = new Set<string>(PUBLIC_MEDIA_FOLDERS);
const SVG_ALLOWED_FOLDERS = new Set<string>(['branding', 'favicon']);
const VIDEO_ALLOWED_FOLDERS = new Set<string>(['videos', 'campaigns', 'hero']);

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_SVG_UPLOAD_BYTES = 512 * 1024; // 512 KB
export const MAX_VIDEO_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_PAYMENT_PROOF_BYTES = 2 * 1024 * 1024; // 2 MB

const SAFE_PUBLIC_FILENAME_RE = /^[a-zA-Z0-9_-]{4,160}\.(png|jpg|jpeg|webp|ico|svg|mp4|webm|mov)$/;
const SAFE_PRIVATE_PROOF_FILENAME_RE = /^[a-zA-Z0-9_-]{4,160}\.(png|jpg|jpeg|webp)$/;

export interface ValidatedMediaFile {
  ok: true;
  buffer: Buffer;
  mimeType: string;
  ext: string;
  kind: 'image' | 'video';
}

export interface MediaValidationError {
  ok: false;
  status: number;
  code: string;
  error: string;
}

export type MediaValidationResult = ValidatedMediaFile | MediaValidationError;

export function isAllowedPublicMediaFolder(folder: string): folder is PublicMediaFolder {
  return PUBLIC_FOLDER_SET.has(folder);
}

export function normalizePublicMediaFolder(raw?: string): PublicMediaFolder {
  const clean = String(raw || '').trim().toLowerCase();
  if (PUBLIC_FOLDER_SET.has(clean)) {
    return clean as PublicMediaFolder;
  }
  return 'products';
}

export function resolvePublicMediaRoot(baseDir?: string): string {
  const root = baseDir ? path.resolve(baseDir) : getOrlivaDataDir();
  return path.resolve(root, 'public');
}

export function resolvePrivatePaymentProofsDir(baseDir?: string): string {
  const root = baseDir ? path.resolve(baseDir) : getOrlivaDataDir();
  return path.resolve(root, 'private', 'payment-proofs');
}

export function resolveLegacyPaymentProofsDir(baseDir?: string): string {
  const root = baseDir ? path.resolve(baseDir) : getOrlivaDataDir();
  return path.resolve(root, 'payment-proofs');
}

export function resolveLegacyPublicMediaDir(baseDir?: string): string {
  const root = baseDir ? path.resolve(baseDir) : getOrlivaDataDir();
  return path.resolve(root, 'media');
}

function isPngSignature(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
}

function isJpegSignature(buf: Buffer): boolean {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function isWebpSignature(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  );
}

function isIcoSignature(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00;
}

function isMp4OrQuickTimeSignature(buf: Buffer): boolean {
  return buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp';
}

function isWebmSignature(buf: Buffer): boolean {
  return (
    buf.length >= 4 &&
    buf[0] === 0x1a &&
    buf[1] === 0x45 &&
    buf[2] === 0xdf &&
    buf[3] === 0xa3
  );
}

/**
 * Strictly inspects an SVG payload to prevent XSS/script execution when served.
 */
export function validateSafeSvgBuffer(buf: Buffer): { ok: true } | { ok: false; error: string } {
  if (buf.length === 0 || buf.length > MAX_SVG_UPLOAD_BYTES) {
    return { ok: false, error: 'SVG file must be 512 KB or smaller.' };
  }
  const text = buf.toString('utf8').trim();
  if (!text.startsWith('<svg') && !text.startsWith('<?xml')) {
    return { ok: false, error: 'Uploaded SVG does not start with a valid XML/SVG header.' };
  }
  if (!/<svg[\s>]/i.test(text) || !/<\/svg>/i.test(text)) {
    return { ok: false, error: 'Uploaded SVG is incomplete or malformed.' };
  }
  const forbiddenPatterns = [
    /<script\b/i,
    /<foreignObject\b/i,
    /<iframe\b/i,
    /<object\b/i,
    /<embed\b/i,
    /<meta\b/i,
    /javascript\s*:/i,
    /vbscript\s*:/i,
    /data\s*:\s*text\/html/i,
    /\bon[a-z]+\s*=/i,
    /(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/|javascript:)/i,
  ];
  for (const pattern of forbiddenPatterns) {
    if (pattern.test(text)) {
      return {
        ok: false,
        error: 'SVG rejected: embedded scripts, event handlers, or external active references are not permitted.',
      };
    }
  }
  return { ok: true };
}

export function validateMediaBuffer(params: {
  buffer: Buffer;
  declaredMime: string;
  folder: PublicMediaFolder | 'payment-proofs';
}): MediaValidationResult {
  const { buffer, folder } = params;
  const rawMime = String(params.declaredMime || '').trim().toLowerCase().split(';')[0];
  const mime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { ok: false, status: 400, code: 'EMPTY_FILE', error: 'Uploaded file is empty.' };
  }

  // Private payment proofs: strict raster images only (max 2MB)
  if (folder === 'payment-proofs') {
    if (buffer.length > MAX_PAYMENT_PROOF_BYTES) {
      return {
        ok: false,
        status: 400,
        code: 'FILE_TOO_LARGE',
        error: 'Payment proof screenshot must be 2 MB or smaller.',
      };
    }
    if (mime === 'image/png' && isPngSignature(buffer)) {
      return { ok: true, buffer, mimeType: 'image/png', ext: 'png', kind: 'image' };
    }
    if (mime === 'image/jpeg' && isJpegSignature(buffer)) {
      return { ok: true, buffer, mimeType: 'image/jpeg', ext: 'jpg', kind: 'image' };
    }
    if (mime === 'image/webp' && isWebpSignature(buffer)) {
      return { ok: true, buffer, mimeType: 'image/webp', ext: 'webp', kind: 'image' };
    }
    return {
      ok: false,
      status: 400,
      code: 'INVALID_FILE_SIGNATURE',
      error: 'Only valid PNG, JPEG, or WebP payment screenshots are accepted.',
    };
  }

  // Video uploads (MP4, WebM, QuickTime) — allowed only in video-capable storefront folders
  if (mime === 'video/mp4' || mime === 'video/webm' || mime === 'video/quicktime') {
    if (!VIDEO_ALLOWED_FOLDERS.has(folder)) {
      return {
        ok: false,
        status: 400,
        code: 'VIDEO_NOT_ALLOWED_IN_FOLDER',
        error: `Video uploads are only allowed in videos, hero, or campaigns folders (not "${folder}").`,
      };
    }
    if (buffer.length > MAX_VIDEO_UPLOAD_BYTES) {
      return {
        ok: false,
        status: 413,
        code: 'FILE_TOO_LARGE',
        error: 'Video file size must be 50 MB or smaller.',
      };
    }
    if ((mime === 'video/mp4' || mime === 'video/quicktime') && isMp4OrQuickTimeSignature(buffer)) {
      return {
        ok: true,
        buffer,
        mimeType: mime,
        ext: mime === 'video/quicktime' ? 'mov' : 'mp4',
        kind: 'video',
      };
    }
    if (mime === 'video/webm' && isWebmSignature(buffer)) {
      return {
        ok: true,
        buffer,
        mimeType: 'video/webm',
        ext: 'webm',
        kind: 'video',
      };
    }
    return {
      ok: false,
      status: 400,
      code: 'INVALID_FILE_SIGNATURE',
      error: 'Uploaded video header does not match a valid MP4, WebM, or QuickTime video.',
    };
  }

  // SVG uploads (branding & favicon only)
  if (mime === 'image/svg+xml') {
    if (!SVG_ALLOWED_FOLDERS.has(folder)) {
      return {
        ok: false,
        status: 400,
        code: 'SVG_NOT_ALLOWED_IN_FOLDER',
        error: 'SVG uploads are only permitted for branding logos and favicons.',
      };
    }
    const svgCheck = validateSafeSvgBuffer(buffer);
    if (!svgCheck.ok) {
      return { ok: false, status: 400, code: 'UNSAFE_SVG', error: svgCheck.error };
    }
    return { ok: true, buffer, mimeType: 'image/svg+xml', ext: 'svg', kind: 'image' };
  }

  // Standard images (PNG, JPEG, WebP, ICO)
  if (buffer.length > MAX_IMAGE_UPLOAD_BYTES) {
    return {
      ok: false,
      status: 413,
      code: 'FILE_TOO_LARGE',
      error: 'Image file size must be 5 MB or smaller.',
    };
  }

  if (mime === 'image/png' && isPngSignature(buffer)) {
    return { ok: true, buffer, mimeType: 'image/png', ext: 'png', kind: 'image' };
  }
  if (mime === 'image/jpeg' && isJpegSignature(buffer)) {
    return { ok: true, buffer, mimeType: 'image/jpeg', ext: 'jpg', kind: 'image' };
  }
  if (mime === 'image/webp' && isWebpSignature(buffer)) {
    return { ok: true, buffer, mimeType: 'image/webp', ext: 'webp', kind: 'image' };
  }
  if (
    (mime === 'image/x-icon' || mime === 'image/vnd.microsoft.icon') &&
    (isIcoSignature(buffer) || isPngSignature(buffer))
  ) {
    return { ok: true, buffer, mimeType: 'image/x-icon', ext: 'ico', kind: 'image' };
  }

  return {
    ok: false,
    status: 400,
    code: 'INVALID_FILE_SIGNATURE',
    error: 'Uploaded file signature does not match an allowed image format (PNG, JPEG, WebP, ICO, or SVG for branding).',
  };
}

export function parseDataUrlPayload(
  dataUrl: string
): { ok: true; mimeType: string; buffer: Buffer } | { ok: false; error: string } {
  const match =
    /^data:(image\/(?:png|jpeg|jpg|webp|x-icon|vnd\.microsoft\.icon|svg\+xml));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
      String(dataUrl || '').trim()
    );
  if (!match) {
    return {
      ok: false,
      error: 'Only PNG, JPEG, WebP, ICO, or SVG data URLs are accepted.',
    };
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64Body = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0) {
    return { ok: false, error: 'Decoded image payload is empty.' };
  }
  return { ok: true, mimeType, buffer };
}

export function savePublicMediaFile(params: {
  folder: PublicMediaFolder;
  buffer: Buffer;
  declaredMime: string;
  prefix?: string;
  baseDir?: string;
}):
  | {
      ok: true;
      url: string;
      folder: PublicMediaFolder;
      filename: string;
      mimeType: string;
      sizeBytes: number;
      storagePath: string;
    }
  | MediaValidationError {
  if (!isAllowedPublicMediaFolder(params.folder)) {
    return { ok: false, status: 400, code: 'INVALID_FOLDER', error: 'Invalid media folder.' };
  }
  const validated = validateMediaBuffer({
    buffer: params.buffer,
    declaredMime: params.declaredMime,
    folder: params.folder,
  });
  if (!validated.ok) return validated;

  const safePrefix = String(params.prefix || params.folder)
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 24) || params.folder;
  const filename = `${safePrefix}-${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${validated.ext}`;
  const publicRoot = resolvePublicMediaRoot(params.baseDir);
  const folderDir = path.resolve(publicRoot, params.folder);
  if (!folderDir.startsWith(publicRoot + path.sep)) {
    return { ok: false, status: 400, code: 'INVALID_PATH', error: 'Invalid media directory.' };
  }

  fs.mkdirSync(folderDir, { recursive: true });
  const resolvedPath = path.resolve(folderDir, filename);
  if (!resolvedPath.startsWith(folderDir + path.sep)) {
    return { ok: false, status: 400, code: 'INVALID_PATH', error: 'Invalid media file path.' };
  }

  fs.writeFileSync(resolvedPath, validated.buffer, { mode: 0o644 });
  return {
    ok: true,
    url: `/api/media/public/${params.folder}/${filename}`,
    folder: params.folder,
    filename,
    mimeType: validated.mimeType,
    sizeBytes: validated.buffer.length,
    storagePath: `public/${params.folder}/${filename}`,
  };
}

export function resolvePublicMediaFileForRead(params: {
  folder: string;
  filename: string;
  baseDir?: string;
}): { ok: true; filePath: string; ext: string } | { ok: false; status: number; error: string } {
  const folder = String(params.folder || '').trim().toLowerCase();
  const filename = String(params.filename || '').trim();
  if (!isAllowedPublicMediaFolder(folder)) {
    return { ok: false, status: 400, error: 'Invalid media folder.' };
  }
  if (!SAFE_PUBLIC_FILENAME_RE.test(filename)) {
    return { ok: false, status: 400, error: 'Invalid media filename.' };
  }

  const publicRoot = resolvePublicMediaRoot(params.baseDir);
  const folderDir = path.resolve(publicRoot, folder);
  if (!folderDir.startsWith(publicRoot + path.sep)) {
    return { ok: false, status: 400, error: 'Invalid media path.' };
  }
  const resolvedPath = path.resolve(folderDir, filename);
  if (!resolvedPath.startsWith(folderDir + path.sep) || !fs.existsSync(resolvedPath)) {
    return { ok: false, status: 404, error: 'Media file not found.' };
  }
  const ext = path.extname(filename).slice(1).toLowerCase();
  return { ok: true, filePath: resolvedPath, ext };
}

export function savePrivatePaymentProofFile(params: {
  buffer: Buffer;
  declaredMime: string;
  baseDir?: string;
}):
  | {
      ok: true;
      filename: string;
      screenshotUrl: string;
      mimeType: string;
      sizeBytes: number;
      storagePath: string;
    }
  | MediaValidationError {
  const validated = validateMediaBuffer({
    buffer: params.buffer,
    declaredMime: params.declaredMime,
    folder: 'payment-proofs',
  });
  if (!validated.ok) return validated;

  const filename = `proof-${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${validated.ext}`;
  const privateDir = resolvePrivatePaymentProofsDir(params.baseDir);
  fs.mkdirSync(privateDir, { recursive: true });
  const resolvedPath = path.resolve(privateDir, filename);
  if (!resolvedPath.startsWith(privateDir + path.sep)) {
    return { ok: false, status: 400, code: 'INVALID_PATH', error: 'Invalid payment proof path.' };
  }

  fs.writeFileSync(resolvedPath, validated.buffer, { mode: 0o600 });
  return {
    ok: true,
    filename,
    screenshotUrl: `/api/manual-payments/proofs/${filename}`,
    mimeType: validated.mimeType,
    sizeBytes: validated.buffer.length,
    storagePath: `private/payment-proofs/${filename}`,
  };
}

/**
 * Resolves a private payment proof file from `${ORLIVA_DATA_DIR}/private/payment-proofs/`
 * with backward-compatible fallback to legacy `${ORLIVA_DATA_DIR}/payment-proofs/`.
 * Callers MUST authenticate & authorize before calling or serving this path.
 */
export function resolvePrivatePaymentProofFileForRead(params: {
  filename: string;
  baseDir?: string;
}): { ok: true; filePath: string; isLegacyLocation: boolean } | { ok: false; status: number; error: string } {
  const filename = String(params.filename || '').trim();
  if (!SAFE_PRIVATE_PROOF_FILENAME_RE.test(filename)) {
    return { ok: false, status: 400, error: 'Invalid screenshot filename.' };
  }

  const privateDir = resolvePrivatePaymentProofsDir(params.baseDir);
  const privatePath = path.resolve(privateDir, filename);
  if (privatePath.startsWith(privateDir + path.sep) && fs.existsSync(privatePath)) {
    return { ok: true, filePath: privatePath, isLegacyLocation: false };
  }

  const legacyDir = resolveLegacyPaymentProofsDir(params.baseDir);
  const legacyPath = path.resolve(legacyDir, filename);
  if (legacyPath.startsWith(legacyDir + path.sep) && fs.existsSync(legacyPath)) {
    return { ok: true, filePath: legacyPath, isLegacyLocation: true };
  }

  return { ok: false, status: 404, error: 'Payment screenshot not found.' };
}
