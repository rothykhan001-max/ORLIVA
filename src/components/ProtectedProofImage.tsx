import React, { useEffect, useState } from 'react';
import { Loader2, ShieldAlert } from 'lucide-react';
import { auth } from '../lib/firebase';
import { independentFetch } from '../lib/independentApi';

interface ProtectedProofImageProps {
  src: string;
  alt: string;
  className?: string;
}

function isProtectedProofPath(url: string): boolean {
  const trimmed = (url || '').trim();
  const isPrivateRoute =
    trimmed.startsWith('/api/manual-payments/proofs/') ||
    trimmed.startsWith('/api/media/private/');
  if (!isPrivateRoute) return false;
  // If a short-lived signed ?token= query parameter is already attached (e.g., uploader preview), render directly
  return !trimmed.includes('token=');
}

/**
 * Renders private payment proof screenshots securely.
 * For protected `/api/manual-payments/proofs/*` endpoints without a scoped query token,
 * attaches the signed-in admin Firebase Bearer token (or HttpOnly session cookie in MySQL mode)
 * via fetch() and displays a local object URL.
 */
export const ProtectedProofImage: React.FC<ProtectedProofImageProps> = ({ src, alt, className }) => {
  const needsAuthFetch = isProtectedProofPath(src);
  const [resolvedSrc, setResolvedSrc] = useState<string>(needsAuthFetch ? '' : src);
  const [loading, setLoading] = useState<boolean>(needsAuthFetch);
  const [error, setError] = useState<string>('');

  useEffect(() => {
    if (!needsAuthFetch) {
      setResolvedSrc(src);
      setLoading(false);
      setError('');
      return;
    }

    let cancelled = false;
    let objectUrl = '';

    const loadProof = async () => {
      setLoading(true);
      setError('');
      try {
        const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
        const resp = await independentFetch(
          src,
          token ? { headers: { Authorization: `Bearer ${token}` } } : {}
        );
        if (!resp.ok) {
          throw new Error(
            resp.status === 401 || resp.status === 403
              ? 'Administrator sign-in is required to view this private payment screenshot.'
              : 'Payment screenshot file could not be found.'
          );
        }
        const blob = await resp.blob();
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setResolvedSrc(objectUrl);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load payment screenshot.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadProof();

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [src, needsAuthFetch]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#123B25]/70">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading protected payment proof...</span>
      </div>
    );
  }

  if (error || !resolvedSrc) {
    return (
      <div className="flex items-center justify-center gap-2 py-8 px-4 text-xs text-amber-800 bg-amber-50 rounded-lg border border-amber-200">
        <ShieldAlert className="w-4 h-4 shrink-0" />
        <span>{error || 'Protected payment screenshot unavailable.'}</span>
      </div>
    );
  }

  return <img src={resolvedSrc} alt={alt} className={className} />;
};
