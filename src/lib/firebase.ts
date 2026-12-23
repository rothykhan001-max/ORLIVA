import { initializeApp, setLogLevel as setAppLogLevel } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  unlink,
  updatePassword,
  updateProfile,
  verifyBeforeUpdateEmail,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  setLogLevel as setFirestoreLogLevel,
  type Firestore,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

setAppLogLevel('error');
setFirestoreLogLevel('error');

const app = initializeApp(firebaseConfig);

function createOptimizedFirestore(): Firestore {
  const isBrowser = typeof window !== 'undefined';
  const transportSettings = isBrowser
    ? {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 30 },
        ignoreUndefinedProperties: true,
      }
    : {
        ignoreUndefinedProperties: true,
      };

  try {
    return initializeFirestore(
      app,
      {
        ...transportSettings,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          ...transportSettings,
          localCache: memoryLocalCache(),
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
}

export const db = createOptimizedFirestore();
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();

// Re-apply after lazy service initialization so all @firebase/* loggers stay at error level
setAppLogLevel('error');
setFirestoreLogLevel('error');

/**
 * Bootstrap-only Super Admin email used strictly for initial first-run provisioning
 * when no /admins/{uid} document exists yet. Production authorization always resolves
 * via the immutable Firebase User UID in /admins/{uid}.
 */
export const SUPER_ADMIN_EMAIL = 'rothykhan001@gmail.com';
export function isSuperAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase());
}
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const FIREBASE_AUTH_DOMAIN = firebaseConfig.authDomain;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export const FIREBASE_CONSOLE_DATABASE_UPGRADE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
export const FIRESTORE_PRICING_URL = 'https://firebase.google.com/pricing#cloud-firestore';

const WRITE_QUOTA_STORAGE_KEY = `orliva_fs_write_quota_paused_v1:${firebaseConfig.firestoreDatabaseId}`;
const READ_QUOTA_STORAGE_KEY = `orliva_fs_read_quota_paused_v1:${firebaseConfig.firestoreDatabaseId}`;

function getPacificDateKey(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function readPersistedQuotaFlag(storageKey: string): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { pacificDate?: string };
    if (parsed?.pacificDate === getPacificDateKey()) {
      return true;
    }
    window.localStorage.removeItem(storageKey);
    return false;
  } catch {
    return false;
  }
}

function writePersistedQuotaFlag(storageKey: string, paused: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (paused) {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({ pacificDate: getPacificDateKey(), pausedAt: new Date().toISOString() })
      );
    } else {
      window.localStorage.removeItem(storageKey);
    }
  } catch {
    // Ignore storage errors
  }
}

let firestoreWriteQuotaExhausted = readPersistedQuotaFlag(WRITE_QUOTA_STORAGE_KEY);
let firestoreReadQuotaExhausted = readPersistedQuotaFlag(READ_QUOTA_STORAGE_KEY);

export interface FirestoreQuotaState {
  writePaused: boolean;
  readPaused: boolean;
}

const quotaStatusListeners = new Set<(state: FirestoreQuotaState) => void>();

function notifyQuotaStatusListeners(): void {
  const snapshot: FirestoreQuotaState = {
    writePaused: firestoreWriteQuotaExhausted,
    readPaused: firestoreReadQuotaExhausted,
  };
  for (const listener of quotaStatusListeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeFirestoreQuotaStatus(
  listener: (state: FirestoreQuotaState) => void
): () => void {
  quotaStatusListeners.add(listener);
  return () => {
    quotaStatusListeners.delete(listener);
  };
}

export function isFirestoreQuotaExceededError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const combined = `${code} ${msg}`.toLowerCase();
  return combined.includes('resource-exhausted') || combined.includes('quota limit exceeded');
}

export function classifyFirestoreQuotaErrorKind(error: unknown): 'read' | 'write' | 'unknown' {
  const msg = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  if (msg.includes('free daily read') || msg.includes('read units')) return 'read';
  if (msg.includes('free daily write') || msg.includes('write units')) return 'write';
  return 'unknown';
}

export function isFirestoreWriteQuotaExhausted(): boolean {
  if (firestoreWriteQuotaExhausted && !readPersistedQuotaFlag(WRITE_QUOTA_STORAGE_KEY)) {
    firestoreWriteQuotaExhausted = false;
    notifyQuotaStatusListeners();
  }
  return firestoreWriteQuotaExhausted;
}

export function isFirestoreReadQuotaExhausted(): boolean {
  if (firestoreReadQuotaExhausted && !readPersistedQuotaFlag(READ_QUOTA_STORAGE_KEY)) {
    firestoreReadQuotaExhausted = false;
    notifyQuotaStatusListeners();
  }
  return firestoreReadQuotaExhausted;
}

export function markFirestoreWriteQuotaExhausted(error?: unknown): boolean {
  if (!error || isFirestoreQuotaExceededError(error)) {
    const kind = error ? classifyFirestoreQuotaErrorKind(error) : 'write';
    if (kind === 'read') {
      firestoreReadQuotaExhausted = true;
      writePersistedQuotaFlag(READ_QUOTA_STORAGE_KEY, true);
    } else {
      firestoreWriteQuotaExhausted = true;
      writePersistedQuotaFlag(WRITE_QUOTA_STORAGE_KEY, true);
    }
    notifyQuotaStatusListeners();
    return true;
  }
  return false;
}

export function markFirestoreReadQuotaExhausted(error?: unknown): boolean {
  if (!error || isFirestoreQuotaExceededError(error)) {
    const kind = error ? classifyFirestoreQuotaErrorKind(error) : 'read';
    if (kind === 'write') {
      firestoreWriteQuotaExhausted = true;
      writePersistedQuotaFlag(WRITE_QUOTA_STORAGE_KEY, true);
    } else {
      firestoreReadQuotaExhausted = true;
      writePersistedQuotaFlag(READ_QUOTA_STORAGE_KEY, true);
    }
    notifyQuotaStatusListeners();
    return true;
  }
  return false;
}

export function resetFirestoreWriteQuotaFlag(): void {
  firestoreWriteQuotaExhausted = false;
  writePersistedQuotaFlag(WRITE_QUOTA_STORAGE_KEY, false);
  notifyQuotaStatusListeners();
}

export function resetFirestoreReadQuotaFlag(): void {
  firestoreReadQuotaExhausted = false;
  writePersistedQuotaFlag(READ_QUOTA_STORAGE_KEY, false);
  notifyQuotaStatusListeners();
}

export function resetAllFirestoreQuotaFlags(): void {
  firestoreWriteQuotaExhausted = false;
  firestoreReadQuotaExhausted = false;
  writePersistedQuotaFlag(WRITE_QUOTA_STORAGE_KEY, false);
  writePersistedQuotaFlag(READ_QUOTA_STORAGE_KEY, false);
  notifyQuotaStatusListeners();
}

export function assertFirestoreWriteQuotaAvailable(path?: string): void {
  if (!isFirestoreWriteQuotaExhausted()) return;
  const err = new Error(
    `[code=resource-exhausted]: Daily Firestore free-tier write quota exceeded${path ? ` (paused write to ${path})` : ''}. Retry after daily reset (midnight Pacific) or upgrade the database plan in Firebase Console.`
  ) as Error & { code?: string };
  err.code = 'resource-exhausted';
  throw err;
}

export function assertFirestoreReadQuotaAvailable(path?: string): void {
  if (!isFirestoreReadQuotaExhausted()) return;
  const err = new Error(
    `[code=resource-exhausted]: Daily Firestore free-tier read quota exceeded${path ? ` (paused read on ${path})` : ''}. Retry after daily reset (midnight Pacific) or upgrade the database plan in Firebase Console.`
  ) as Error & { code?: string };
  err.code = 'resource-exhausted';
  throw err;
}

// Session read & cache measurement counters (never triggers network calls)
export interface FirestoreReadSessionStats {
  totalReads: number;
  cacheHits: number;
  byCollection: Record<string, number>;
  lastReadAt: string | null;
}

const sessionReadStats: FirestoreReadSessionStats = {
  totalReads: 0,
  cacheHits: 0,
  byCollection: {},
  lastReadAt: null,
};

const readStatsListeners = new Set<(stats: FirestoreReadSessionStats) => void>();

export function recordFirestoreRead(collectionKey: string, docsRead: number): void {
  const count = Math.max(0, Math.floor(docsRead));
  if (count <= 0) return;
  sessionReadStats.totalReads += count;
  sessionReadStats.byCollection[collectionKey] =
    (sessionReadStats.byCollection[collectionKey] || 0) + count;
  sessionReadStats.lastReadAt = new Date().toISOString();
  const snapshot = getFirestoreReadStats();
  for (const listener of readStatsListeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore listener errors
    }
  }
}

export function recordFirestoreCacheHit(): void {
  sessionReadStats.cacheHits += 1;
  const snapshot = getFirestoreReadStats();
  for (const listener of readStatsListeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore listener errors
    }
  }
}

export function getFirestoreReadStats(): FirestoreReadSessionStats {
  return {
    totalReads: sessionReadStats.totalReads,
    cacheHits: sessionReadStats.cacheHits,
    byCollection: { ...sessionReadStats.byCollection },
    lastReadAt: sessionReadStats.lastReadAt,
  };
}

export function subscribeFirestoreReadStats(
  listener: (stats: FirestoreReadSessionStats) => void
): () => void {
  readStatsListeners.add(listener);
  return () => {
    readStatsListeners.delete(listener);
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isFirestoreQuotaExceededError(error)) {
    const isReadOp = operationType === OperationType.GET || operationType === OperationType.LIST;
    if (isReadOp) {
      markFirestoreReadQuotaExhausted(error);
    } else {
      markFirestoreWriteQuotaExhausted(error);
    }
    const err = new Error(
      getFirestoreFriendlyErrorMessage(
        error,
        isReadOp
          ? 'Daily Firestore free-tier read quota exceeded.'
          : 'Daily Firestore free-tier write quota exceeded.'
      )
    ) as Error & { code?: string };
    err.code = 'resource-exhausted';
    throw err;
  }

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface ParsedFirestoreErrorDetails {
  code: string;
  message: string;
  operationType?: string;
  path?: string | null;
}

export function extractFirestoreErrorDetails(error: unknown): ParsedFirestoreErrorDetails {
  const rawCode =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const rawMsg = error instanceof Error ? error.message : String(error ?? '');

  // Parse structured FirestoreErrorInfo JSON emitted by handleFirestoreError()
  if (rawMsg.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMsg) as Partial<FirestoreErrorInfo>;
      if (parsed && typeof parsed.error === 'string') {
        const inner = parsed.error;
        const derivedCode =
          rawCode ||
          (inner.toLowerCase().includes('missing or insufficient permissions') ||
          inner.toLowerCase().includes('permission-denied')
            ? 'permission-denied'
            : '');
        return {
          code: derivedCode,
          message: inner,
          operationType: parsed.operationType,
          path: parsed.path ?? null,
        };
      }
    } catch {
      // Fall through to raw message
    }
  }

  const lower = `${rawCode} ${rawMsg}`.toLowerCase();
  const normalizedCode =
    rawCode ||
    (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')
      ? 'permission-denied'
      : lower.includes('resource-exhausted') || lower.includes('quota limit exceeded')
        ? 'resource-exhausted'
        : lower.includes('unauthenticated')
          ? 'unauthenticated'
          : lower.includes('unavailable') || lower.includes('client is offline')
            ? 'unavailable'
            : lower.includes('deadline-exceeded')
              ? 'deadline-exceeded'
              : '');

  return {
    code: normalizedCode,
    message: rawMsg,
  };
}

export function isPermanentFirestoreError(error: unknown): boolean {
  const details = extractFirestoreErrorDetails(error);
  const combined = `${details.code} ${details.message}`.toLowerCase();
  return (
    combined.includes('permission-denied') ||
    combined.includes('missing or insufficient permissions') ||
    combined.includes('unauthenticated') ||
    combined.includes('invalid-argument') ||
    combined.includes('failed-precondition') ||
    combined.includes('not-found') ||
    combined.includes('already-exists') ||
    combined.includes('out-of-range') ||
    combined.includes('unimplemented') ||
    combined.includes('resource-exhausted') ||
    combined.includes('quota')
  );
}

export function isTransientFirestoreError(error: unknown): boolean {
  if (isPermanentFirestoreError(error)) return false;
  const details = extractFirestoreErrorDetails(error);
  const combined = `${details.code} ${details.message}`.toLowerCase();
  return (
    combined.includes('unavailable') ||
    combined.includes('deadline-exceeded') ||
    combined.includes('aborted') ||
    combined.includes('internal') ||
    combined.includes('client is offline') ||
    combined.includes('network') ||
    combined.includes('timeout') ||
    combined.includes('failed to fetch')
  );
}

export async function runWithTransientFirestoreRetry<T>(
  operationLabel: string,
  fn: () => Promise<T>,
  options?: { maxRetries?: number; baseDelayMs?: number }
): Promise<T> {
  const maxRetries = Math.max(0, Math.min(3, options?.maxRetries ?? 2));
  const baseDelayMs = Math.max(200, options?.baseDelayMs ?? 600);

  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      // Never auto-retry permanent errors (permission-denied, quota, validation, unauthenticated)
      if (isPermanentFirestoreError(err) || !isTransientFirestoreError(err) || attempt >= maxRetries) {
        throw err;
      }
      attempt += 1;
      const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
      console.warn(
        `Transient Firestore error during ${operationLabel} (retry ${attempt}/${maxRetries} in ${delayMs}ms)`
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export function getFirestoreFriendlyErrorMessage(error: unknown, fallback: string): string {
  if (isFirestoreQuotaExceededError(error)) {
    const kind = classifyFirestoreQuotaErrorKind(error);
    if (kind === 'read') {
      return 'Daily Firestore free-tier read quota exceeded. Cached data is preserved. Quotas reset at midnight Pacific, or upgrade this database in Firebase Console.';
    }
    return 'Daily Firestore free-tier write quota exceeded. Quotas reset at midnight Pacific, or you can upgrade this database in Firebase Console.';
  }

  const details = extractFirestoreErrorDetails(error);
  const target = details.path ? ` (${details.operationType || 'write'} → ${details.path})` : '';

  if (
    details.code === 'permission-denied' ||
    details.message.toLowerCase().includes('missing or insufficient permissions')
  ) {
    return `Permission denied${target}: Missing or insufficient permissions. Please verify your active Super Admin account and Firestore rules.`;
  }
  if (details.code === 'unauthenticated') {
    return `Authentication required${target}: Your admin session has expired. Please sign in again.`;
  }
  if (details.message) {
    return details.path ? `Operation failed${target}: ${details.message}` : details.message;
  }
  return fallback;
}

export async function testFirestoreConnection(): Promise<boolean> {
  if (isFirestoreReadQuotaExhausted()) return true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (isFirestoreQuotaExceededError(error)) {
      markFirestoreReadQuotaExhausted(error);
      return true;
    }
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission denied on nonexistent test/connection doc still proves online connectivity
    return true;
  }
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithEmail(email: string, pass: string) {
  return signInWithEmailAndPassword(auth, email, pass);
}

export async function createSuperAdminAccount(email: string, pass: string) {
  return createUserWithEmailAndPassword(auth, email, pass);
}

export async function signOutUser() {
  return signOut(auth);
}

export async function sendPasswordReset(email: string) {
  return sendPasswordResetEmail(auth, email);
}

export async function updateUserPassword(newPass: string) {
  if (!auth.currentUser) throw new Error('No authenticated user found.');
  return updatePassword(auth.currentUser, newPass);
}

export interface LinkedProviderSummary {
  providerId: string;
  email: string | null;
  displayName: string | null;
  uid: string;
}

export function getLinkedProviders(user: User | null | undefined): LinkedProviderSummary[] {
  if (!user) return [];
  return (user.providerData || []).map((p) => ({
    providerId: p.providerId,
    email: p.email,
    displayName: p.displayName,
    uid: p.uid,
  }));
}

export function hasPasswordProvider(user: User | null | undefined): boolean {
  return Boolean(user?.providerData?.some((p) => p.providerId === 'password'));
}

export function hasGoogleProvider(user: User | null | undefined): boolean {
  return Boolean(user?.providerData?.some((p) => p.providerId === 'google.com'));
}

export function isRecentLoginRequiredError(error: unknown): boolean {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return code === 'auth/requires-recent-login' || msg.includes('requires-recent-login');
}

export async function reauthenticateWithPassword(currentPassword: string): Promise<User> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('No authenticated email account found.');
  }
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  const res = await reauthenticateWithCredential(user, credential);
  return res.user;
}

export async function reauthenticateWithGoogle(): Promise<User> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No authenticated user found.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const res = await reauthenticateWithPopup(user, provider);
  return res.user;
}

/**
 * Securely links an independent Email/Password credential to an existing Google-only
 * Firebase user while preserving the exact same Firebase User UID and Super Admin role.
 */
export async function linkEmailPasswordToCurrentUser(newPassword: string): Promise<User> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('No authenticated admin account found.');
  }
  if (hasPasswordProvider(user)) {
    throw new Error('Email & Password authentication is already linked to this account.');
  }
  const credential = EmailAuthProvider.credential(user.email, newPassword);
  const res = await linkWithCredential(user, credential);
  await reload(res.user);
  return res.user;
}

/**
 * Initiates Firebase's verifyBeforeUpdateEmail flow so the new email address must be verified
 * by its owner before Firebase Auth updates the account's login email (preserving UID).
 */
export async function sendVerifyBeforeUpdateEmail(
  newEmail: string,
  continueUrl?: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No authenticated admin account found.');
  }
  const cleanEmail = newEmail.trim().toLowerCase();
  const actionCodeSettings =
    continueUrl && /^https?:\/\//i.test(continueUrl)
      ? { url: continueUrl, handleCodeInApp: false }
      : undefined;
  await verifyBeforeUpdateEmail(user, cleanEmail, actionCodeSettings);
}

/**
 * Safely unlinks the Google OAuth provider so an old Gmail cannot retain access after
 * switching to a new independent admin email. Strictly blocked if no password provider is linked.
 */
export async function unlinkGoogleProvider(): Promise<User> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No authenticated admin account found.');
  }
  if (!hasPasswordProvider(user)) {
    throw new Error(
      'Link an Email & Password credential first before disconnecting Google Sign-In so you never lose account access.'
    );
  }
  if (!hasGoogleProvider(user)) {
    throw new Error('Google Sign-In is not currently linked to this account.');
  }
  const updated = await unlink(user, 'google.com');
  await reload(updated);
  return updated;
}

export async function updateAdminDisplayName(displayName: string): Promise<User> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No authenticated admin account found.');
  }
  await updateProfile(user, { displayName: displayName.trim().slice(0, 120) });
  await reload(user);
  return user;
}

export async function reloadCurrentUser(): Promise<User | null> {
  const user = auth.currentUser;
  if (!user) return null;
  await reload(user);
  await user.getIdToken(true);
  return auth.currentUser;
}

export async function sendVerificationEmailToCurrentUser(): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('No authenticated admin account found.');
  }
  await sendEmailVerification(user);
}

