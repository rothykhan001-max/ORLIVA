import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { auth, storage } from '../lib/firebase';
import { independentFetch, readCsrfCookie } from '../lib/independentApi';

export interface UploadedImageMeta {
  url: string;
  storagePath: string;
  provider: 'external_disk' | 'firebase_storage' | 'firestore_cloud';
  updatedAt: string;
  fileName: string;
}

interface ImageUploaderProps {
  label: string;
  value: string;
  onChange: (url: string) => void;
  multiple?: boolean;
  onMultipleChange?: (urls: string[]) => void;
  multipleValues?: string[];
  helperText?: string;
  productId?: string;
  mediaFolder?: 'products' | 'banners' | 'hero' | 'categories' | 'campaigns' | 'branding' | 'favicon' | 'landing';
  accept?: string;
  allowIco?: boolean;
  onUploadingChange?: (uploading: boolean) => void;
  onUploadComplete?: (meta: UploadedImageMeta) => void;
  onMultipleUploadComplete?: (items: UploadedImageMeta[], allUrls: string[]) => void;
}

export function isLegacyLocalMediaPath(url: string | undefined | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return trimmed.startsWith('/api/uploads/media/') || trimmed.startsWith('/uploads/media/');
}

export function isPersistentServerMediaPath(url: string | undefined | null): boolean {
  if (!url) return false;
  return url.trim().startsWith('/api/media/public/');
}

export function isFirebaseStorageUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return /^https:\/\/firebasestorage\.googleapis\.com\//i.test(trimmed);
}

// Session-scoped dedup cache keyed by productId + file fingerprint so the same file isn't uploaded twice
const sessionUploadCache = new Map<string, UploadedImageMeta>();

const MAX_FILE_BYTES = 5 * 1024 * 1024;
// Keep Firestore cloud persistence well below sanitizeMediaUrlForFirestore's 350,000 char cap
// while preserving crisp 1024px detail for Gemini Vision OCR on product labels.
const MAX_CLOUD_FALLBACK_DATA_URL_CHARS = 280_000;
const FIREBASE_UPLOAD_STALL_TIMEOUT_MS = 25_000;
const FIREBASE_UPLOAD_MAX_TIMEOUT_MS = 90_000;

function sanitizeSegment(raw: string, fallback: string): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 64);
  return cleaned || fallback;
}

function generateUniqueFileName(originalName: string): string {
  const timestamp = Date.now();
  const randBytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(randBytes);
  } else {
    for (let i = 0; i < randBytes.length; i += 1) {
      randBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const uniqueHex = Array.from(randBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const cleanName = (originalName || 'product.jpg')
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .replace(/_+/g, '_')
    .slice(-80);
  return `${timestamp}-${uniqueHex}-${cleanName}`;
}

export const ImageUploader: React.FC<ImageUploaderProps> = ({
  label,
  value,
  onChange,
  multiple = false,
  onMultipleChange,
  multipleValues = [],
  helperText,
  productId = 'general',
  mediaFolder,
  accept = 'image/jpeg,image/png,image/webp,image/jpg',
  allowIco = false,
  onUploadingChange,
  onUploadComplete,
  onMultipleUploadComplete,
}) => {
  const [uploading, setUploading] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [imgBroken, setImgBroken] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const safeProductId = sanitizeSegment(productId, 'general');
  const legacyLocal = !multiple && isLegacyLocalMediaPath(value);
  const storedOnServerDisk = !multiple && isPersistentServerMediaPath(value);
  const storedInFirebaseBucket = !multiple && isFirebaseStorageUrl(value);
  const storedInFirestoreCloud = !multiple && Boolean(value && (value.startsWith('data:image/') || value.startsWith('fs-asset://')));

  useEffect(() => {
    setImgBroken(false);
  }, [value]);

  const setUploadingState = (next: boolean) => {
    setUploading(next);
    onUploadingChange?.(next);
  };

  const validateFile = (file: File): boolean => {
    const validTypes = [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      ...(allowIco ? ['image/x-icon', 'image/vnd.microsoft.icon', 'image/svg+xml'] : []),
    ];
    const extLower = file.name.toLowerCase();
    const validExt =
      /\.(jpg|jpeg|png|webp)$/i.test(extLower) || (allowIco && /\.(ico|svg)$/i.test(extLower));
    if (!validTypes.includes(file.type) && !validExt) {
      setErrorMsg(
        allowIco
          ? 'Please upload a valid JPG, PNG, WEBP, SVG, or ICO image.'
          : 'Please upload a valid JPG, PNG, or WEBP image.'
      );
      return false;
    }
    if (file.size <= 0) {
      setErrorMsg('Selected image file is empty. Please choose a valid image.');
      return false;
    }
    if (file.size > MAX_FILE_BYTES) {
      setErrorMsg('Image file size must be under 5MB.');
      return false;
    }
    setErrorMsg('');
    return true;
  };

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const result = String(event.target?.result || '');
        if (!result) reject(new Error('Could not read selected image file.'));
        else resolve(result);
      };
      reader.onerror = () => reject(new Error('Failed to read image file from disk.'));
      reader.readAsDataURL(file);
    });

  /**
   * High-clarity Firestore cloud persistence encoder used ONLY if Firebase Storage bucket
   * is not yet activated or temporarily unreachable. Keeps product packaging text sharp for
   * Gemini Vision while fitting comfortably within Firestore document boundaries.
   */
  const encodeHighClarityCloudDataUrl = async (file: File): Promise<string> => {
    const rawDataUrl = await readFileAsDataUrl(file);
    // Keep small icons/SVGs or already-compact WebP/JPEG/PNG images intact
    if (
      rawDataUrl.length <= MAX_CLOUD_FALLBACK_DATA_URL_CHARS &&
      (/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(rawDataUrl) ||
        (allowIco && /^data:image\/(x-icon|vnd\.microsoft\.icon|svg\+xml);base64,/i.test(rawDataUrl)))
    ) {
      return rawDataUrl;
    }

    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const renderAt = (maxDim: number, mime: 'image/webp' | 'image/jpeg', quality: number): string => {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const ratio = Math.min(maxDim / width, maxDim / height);
            width = Math.max(1, Math.round(width * ratio));
            height = Math.max(1, Math.round(height * ratio));
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return '';
          if (mime === 'image/jpeg') {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, width, height);
          }
          ctx.drawImage(img, 0, 0, width, height);
          const out = canvas.toDataURL(mime, quality);
          // Verify browser actually encoded the requested mime (Safari fallback check)
          if (mime === 'image/webp' && !out.startsWith('data:image/webp')) {
            return canvas.toDataURL('image/jpeg', quality);
          }
          return out;
        };

        // Step down gradually from high-res 1200px to guarantee sharp label text under 280KB chars
        const presets: Array<[number, 'image/webp' | 'image/jpeg', number]> = [
          [1200, 'image/webp', 0.86],
          [1024, 'image/webp', 0.82],
          [900, 'image/webp', 0.76],
          [800, 'image/jpeg', 0.78],
          [680, 'image/jpeg', 0.72],
          [560, 'image/jpeg', 0.65],
        ];

        for (const [maxDim, mime, quality] of presets) {
          const candidate = renderAt(maxDim, mime, quality);
          if (candidate && candidate.length <= MAX_CLOUD_FALLBACK_DATA_URL_CHARS) {
            resolve(candidate);
            return;
          }
        }
        reject(new Error('Image is too complex to optimize for persistent cloud storage. Please use a smaller JPG/WEBP image.'));
      };
      img.onerror = () => reject(new Error('Could not decode selected image file.'));
      img.src = rawDataUrl;
    });
  };

  /**
   * Uploads permanently using ORLIVA's persistent external hosting media storage (`POST /api/media/upload` -> `ORLIVA_DATA_DIR/public/<folder>/`).
   * Firebase Cloud Storage is optional (used first ONLY when `VITE_ENABLE_FIREBASE_STORAGE=true`).
   * If server disk upload is unreachable, falls back cleanly to Firestore cloud storage so images never disappear.
   */
  const uploadFilePermanently = async (file: File): Promise<UploadedImageMeta> => {
    const cacheKey = `${safeProductId}:${file.name}:${file.size}:${file.lastModified}`;
    const cached = sessionUploadCache.get(cacheKey);
    if (cached && cached.url) {
      setProgress(100);
      return cached;
    }

    const uniqueFileName = generateUniqueFileName(file.name);
    const resolvedFolder =
      mediaFolder || (allowIco ? (safeProductId === 'favicon' ? 'favicon' : 'branding') : 'products');
    const storagePath =
      resolvedFolder === 'products'
        ? `products/${safeProductId}/images/${uniqueFileName}`
        : `media/${resolvedFolder}/${uniqueFileName}`;
    const updatedAt = new Date().toISOString();

    const tryExternalServerStorage = async (): Promise<UploadedImageMeta> => {
      const csrfToken = readCsrfCookie();
      if (!auth.currentUser && !csrfToken) {
        throw new Error('media/unauthenticated');
      }
      setProgress(25);
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
      const rawDataUrl = await readFileAsDataUrl(file);
      setProgress(55);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
      if (csrfToken) {
        headers['X-CSRF-Token'] = csrfToken;
      }
      const resp = await independentFetch('/api/media/upload', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          dataUrl: rawDataUrl,
          folder: resolvedFolder,
          prefix: safeProductId,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        url?: string;
        storagePath?: string;
        filename?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.url) {
        throw new Error(data.error || `Server media upload failed (HTTP ${resp.status}).`);
      }
      setProgress(100);
      return {
        url: data.url,
        storagePath: data.storagePath || `public/${resolvedFolder}/${data.filename || uniqueFileName}`,
        provider: 'external_disk',
        updatedAt,
        fileName: data.filename || uniqueFileName,
      };
    };

    const tryFirebaseStorage = async (): Promise<UploadedImageMeta> => {
      if (!auth.currentUser) {
        throw new Error('storage/unauthenticated');
      }
      const storageRef = ref(storage, storagePath);
      const lowerName = file.name.toLowerCase();
      const contentType =
        file.type && file.type.startsWith('image/')
          ? file.type
          : /\.svg$/i.test(lowerName)
            ? 'image/svg+xml'
            : /\.ico$/i.test(lowerName)
              ? 'image/x-icon'
              : /\.png$/i.test(lowerName)
                ? 'image/png'
                : /\.webp$/i.test(lowerName)
                  ? 'image/webp'
                  : 'image/jpeg';

      return new Promise<UploadedImageMeta>((resolve, reject) => {
        let settled = false;
        let lastBytes = -1;
        const uploadTask = uploadBytesResumable(storageRef, file, {
          contentType,
          cacheControl: 'public, max-age=31536000',
          customMetadata: {
            productId: safeProductId,
            uploadedAt: updatedAt,
          },
        });

        let stallTimer: ReturnType<typeof setTimeout> | null = null;
        let maxTimer: ReturnType<typeof setTimeout> | null = null;

        const clearTimers = () => {
          if (stallTimer) clearTimeout(stallTimer);
          if (maxTimer) clearTimeout(maxTimer);
        };

        const cancelForTimeout = () => {
          if (!settled) {
            settled = true;
            clearTimers();
            try {
              uploadTask.cancel();
            } catch {
              // Ignore cancel errors
            }
            reject(new Error('storage/timeout'));
          }
        };

        const resetStallTimer = () => {
          if (stallTimer) clearTimeout(stallTimer);
          stallTimer = setTimeout(cancelForTimeout, FIREBASE_UPLOAD_STALL_TIMEOUT_MS);
        };

        resetStallTimer();
        maxTimer = setTimeout(cancelForTimeout, FIREBASE_UPLOAD_MAX_TIMEOUT_MS);

        uploadTask.on(
          'state_changed',
          (snapshot) => {
            if (settled) return;
            if (snapshot.bytesTransferred > lastBytes) {
              lastBytes = snapshot.bytesTransferred;
              resetStallTimer();
            }
            const prog =
              snapshot.totalBytes > 0
                ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 90)
                : 15;
            setProgress(Math.max(10, Math.min(92, prog)));
          },
          (err) => {
            if (settled) return;
            settled = true;
            clearTimers();
            reject(err);
          },
          async () => {
            if (settled) return;
            settled = true;
            clearTimers();
            try {
              const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
              if (!downloadUrl || !/^https:\/\//i.test(downloadUrl)) {
                throw new Error('Firebase Storage returned an empty download URL.');
              }
              setProgress(100);
              resolve({
                url: downloadUrl,
                storagePath,
                provider: 'firebase_storage',
                updatedAt,
                fileName: uniqueFileName,
              });
            } catch (urlErr) {
              reject(urlErr);
            }
          }
        );
      });
    };

    const preferFirebaseStorage =
      String((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_ENABLE_FIREBASE_STORAGE || '').toLowerCase() === 'true';

    // 1. Optional Firebase Storage first ONLY when explicitly enabled
    if (preferFirebaseStorage) {
      try {
        const meta = await tryFirebaseStorage();
        sessionUploadCache.set(cacheKey, meta);
        setStatusNotice('Uploaded permanently to Firebase Storage.');
        return meta;
      } catch {
        // Fall through to persistent server media storage
      }
    }

    // 2. Primary external hosting persistent storage (`ORLIVA_DATA_DIR/public/<folder>/`)
    try {
      const meta = await tryExternalServerStorage();
      sessionUploadCache.set(cacheKey, meta);
      setStatusNotice('Saved permanently to ORLIVA persistent media storage.');
      return meta;
    } catch (diskErr: unknown) {
      // 3. Resilient Firestore cloud fallback if server disk endpoint is unavailable
      const errMsg = diskErr instanceof Error ? diskErr.message : '';
      setProgress(70);
      const dataUrl = await encodeHighClarityCloudDataUrl(file);
      setProgress(100);

      const meta: UploadedImageMeta = {
        url: dataUrl,
        storagePath: `firestore-cloud/${storagePath}`,
        provider: 'firestore_cloud',
        updatedAt,
        fileName: uniqueFileName,
      };
      sessionUploadCache.set(cacheKey, meta);

      if (errMsg.includes('unauthenticated')) {
        setStatusNotice('Saved to Firestore cloud storage (sign in as Admin for server media storage).');
      } else {
        setStatusNotice('Saved to persistent Firestore cloud storage (survives refreshes and restarts).');
      }
      return meta;
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadingState(true);
    setProgress(5);
    setErrorMsg('');
    setStatusNotice('');

    try {
      if (multiple && onMultipleChange) {
        const uploadedMetas: UploadedImageMeta[] = [];
        const newUrls: string[] = [...multipleValues];
        for (let i = 0; i < files.length; i += 1) {
          const file = files[i];
          if (!validateFile(file)) continue;
          const meta = await uploadFilePermanently(file);
          if (meta.url) {
            uploadedMetas.push(meta);
            newUrls.push(meta.url);
          }
        }
        if (uploadedMetas.length > 0) {
          onMultipleChange(newUrls);
          onMultipleUploadComplete?.(uploadedMetas, newUrls);
        }
      } else {
        const file = files[0];
        if (!validateFile(file)) {
          return;
        }
        const meta = await uploadFilePermanently(file);
        if (meta.url) {
          setImgBroken(false);
          onChange(meta.url);
          onUploadComplete?.(meta);
        }
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Image upload failed due to a network or file error.';
      setErrorMsg(`${msg} Your previous product image has been preserved.`);
    } finally {
      setUploadingState(false);
      setProgress(0);
      if (e.target) e.target.value = '';
    }
  };

  /**
   * Safely migrates a legacy `/api/uploads/media/...` image into permanent Firebase Storage / Firestore
   * cloud storage WITHOUT clearing or losing the existing reference if anything fails.
   */
  const handleMigrateLegacyImage = async () => {
    if (!value || !isLegacyLocalMediaPath(value) || uploading || migrating) return;
    setMigrating(true);
    setUploadingState(true);
    setErrorMsg('');
    setStatusNotice('');
    setProgress(15);

    try {
      const resp = await fetch(value);
      if (!resp.ok) {
        throw new Error(
          `Legacy image (${value}) is no longer on the server (HTTP ${resp.status}). Please click "Re-upload Image" to select a fresh image.`
        );
      }
      const blob = await resp.blob();
      if (!blob || blob.size === 0) {
        throw new Error('Legacy image file is empty. Please click "Re-upload Image".');
      }
      const rawName = value.split('/').pop() || 'migrated-product.webp';
      const mimeType =
        blob.type && blob.type.startsWith('image/')
          ? blob.type
          : rawName.endsWith('.png')
            ? 'image/png'
            : rawName.endsWith('.webp')
              ? 'image/webp'
              : 'image/jpeg';
      const file = new File([blob], rawName, { type: mimeType });
      const meta = await uploadFilePermanently(file);
      setImgBroken(false);
      onChange(meta.url);
      onUploadComplete?.(meta);
      setStatusNotice(
        meta.provider === 'firebase_storage'
          ? 'Migrated legacy image permanently to Firebase Storage.'
          : 'Migrated legacy image permanently to Firestore cloud storage (AI Vision ready).'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Migration failed.';
      setErrorMsg(`${msg} Previous reference kept intact until you re-upload.`);
    } finally {
      setMigrating(false);
      setUploadingState(false);
      setProgress(0);
    }
  };

  const fileAccept = allowIco
    ? `${accept},.ico,.svg,image/x-icon,image/svg+xml`
    : accept;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="block text-xs font-medium text-neutral-700">{label}</label>
        {!multiple && value && !uploading && (
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
              imgBroken || legacyLocal
                ? 'bg-amber-50 text-amber-800 border-amber-300'
                : storedOnServerDisk || storedInFirebaseBucket || storedInFirestoreCloud
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-neutral-50 text-neutral-600 border-neutral-200'
            }`}
          >
            {imgBroken ? (
              <>
                <AlertTriangle className="w-3 h-3" />
                <span>Image Unavailable — Re-upload Required</span>
              </>
            ) : legacyLocal ? (
              <>
                <AlertTriangle className="w-3 h-3" />
                <span>Legacy Local Path — Migrate / Re-upload</span>
              </>
            ) : storedOnServerDisk ? (
              <>
                <CheckCircle2 className="w-3 h-3" />
                <span>Persistent Media Storage</span>
              </>
            ) : storedInFirebaseBucket ? (
              <>
                <CheckCircle2 className="w-3 h-3" />
                <span>Firebase Storage</span>
              </>
            ) : storedInFirestoreCloud ? (
              <>
                <CheckCircle2 className="w-3 h-3" />
                <span>Cloud Persisted</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3 h-3" />
                <span>External HTTPS URL</span>
              </>
            )}
          </span>
        )}
      </div>

      {helperText && <p className="text-[11px] text-neutral-500">{helperText}</p>}

      {errorMsg && (
        <p role="alert" className="text-xs text-red-700 bg-red-50 p-2.5 rounded-lg border border-red-200">
          {errorMsg}
        </p>
      )}

      {statusNotice && !errorMsg && (
        <p className="text-[11px] text-emerald-800 bg-emerald-50 px-2.5 py-1.5 rounded-lg border border-emerald-200">
          {statusNotice}
        </p>
      )}

      {/* Legacy or broken image recovery banner (never silently removes existing reference) */}
      {!multiple && (legacyLocal || imgBroken) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 border border-amber-300 text-amber-900 rounded-lg px-3 py-2 text-xs"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                {imgBroken
                  ? 'Existing product image could not be loaded.'
                  : 'This product uses an older local server image path.'}
              </p>
              <p className="text-[11px] text-amber-800">
                {imgBroken
                  ? 'Re-upload a product image to store it permanently in cloud storage. The existing reference will be kept until your new upload succeeds.'
                  : 'Migrate or re-upload this image so it persists permanently across deployments and restarts.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {legacyLocal && !imgBroken && (
              <button
                type="button"
                disabled={uploading || migrating}
                onClick={handleMigrateLegacyImage}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#123B25] text-[#FAF7F0] rounded-lg text-[11px] font-semibold hover:bg-[#0B2618] disabled:opacity-60"
              >
                {migrating ? <Loader2 className="w-3 h-3 animate-spin" /> : <CloudUpload className="w-3 h-3 text-[#DFC784]" />}
                <span>{migrating ? 'Migrating...' : 'Migrate to Cloud'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={uploading || migrating}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-700 text-white rounded-lg text-[11px] font-semibold hover:bg-amber-800 disabled:opacity-60"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Re-upload Image</span>
            </button>
          </div>
        </div>
      )}

      {!multiple ? (
        <div className="flex items-center gap-4">
          {value && !imgBroken ? (
            <div className="relative w-20 h-20 rounded-xl overflow-hidden border border-neutral-200 bg-neutral-50 shrink-0">
              <img
                src={value}
                alt="Preview"
                onError={() => setImgBroken(true)}
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => {
                  setStatusNotice('');
                  setErrorMsg('');
                  onChange('');
                }}
                className="absolute top-1 right-1 p-1 bg-red-600 text-white rounded-full hover:bg-red-700 transition-colors shadow-sm disabled:opacity-50"
                title="Remove image"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <div className="w-20 h-20 rounded-xl border-2 border-dashed border-neutral-300 flex flex-col items-center justify-center bg-neutral-50 text-neutral-400 shrink-0 text-[10px] text-center px-1">
              <ImageIcon className="w-5 h-5" />
              {imgBroken && <span className="text-amber-700 font-medium mt-0.5">Broken</span>}
            </div>
          )}

          <div className="flex-1 space-y-2">
            <label
              className={`cursor-pointer inline-flex items-center gap-2 px-4 py-2 bg-[#123B25] text-[#FAF7F0] text-xs font-semibold rounded-xl hover:bg-[#0B2618] transition-colors shadow-xs ${
                uploading ? 'opacity-75 pointer-events-none' : ''
              }`}
            >
              {uploading ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#DFC784]" />
              ) : (
                <Upload className="w-4 h-4 text-[#DFC784]" />
              )}
              <span>
                {uploading
                  ? `Uploading... (${progress}%)`
                  : imgBroken
                    ? 'Re-upload Image'
                    : value
                      ? 'Replace Image'
                      : 'Upload Image'}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept={fileAccept}
                onChange={handleFileSelect}
                className="hidden"
                disabled={uploading}
              />
            </label>
            <p className="text-[11px] text-neutral-400">
              {allowIco
                ? 'JPG, PNG, WEBP, SVG, ICO up to 5MB. Stored permanently.'
                : 'JPG, PNG, WEBP up to 5MB. Stored permanently in ORLIVA media storage.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
            {multipleValues.map((url, idx) => (
              <div
                key={`${url.slice(0, 48)}-${idx}`}
                className="relative aspect-square rounded-xl overflow-hidden border border-neutral-200 bg-neutral-50 group"
              >
                <img src={url} alt={`Gallery ${idx + 1}`} className="w-full h-full object-cover" />
                {isLegacyLocalMediaPath(url) && (
                  <span
                    className="absolute top-1 left-1 px-1 py-0.5 bg-amber-600 text-white text-[9px] font-bold rounded"
                    title="Legacy local server path — replace with a new upload"
                  >
                    Legacy
                  </span>
                )}
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => {
                    const next = multipleValues.filter((_, i) => i !== idx);
                    if (onMultipleChange) onMultipleChange(next);
                  }}
                  className="absolute inset-0 bg-black/50 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-30"
                  title="Remove"
                >
                  <Trash2 className="w-4 h-4 text-red-400" />
                </button>
              </div>
            ))}
            <label
              className={`aspect-square rounded-xl border-2 border-dashed border-[#123B25]/30 flex flex-col items-center justify-center bg-[#FAF7F0] text-[#123B25] cursor-pointer hover:border-[#C5A34A] transition-colors ${
                uploading ? 'opacity-70 pointer-events-none' : ''
              }`}
            >
              {uploading ? (
                <Loader2 className="w-5 h-5 animate-spin text-[#8C6D1F]" />
              ) : (
                <Upload className="w-5 h-5 text-[#8C6D1F]" />
              )}
              <span className="text-[10px] font-semibold mt-1">{uploading ? `${progress}%` : 'Add More'}</span>
              <input
                type="file"
                multiple
                accept={fileAccept}
                onChange={handleFileSelect}
                className="hidden"
                disabled={uploading}
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
