import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
] as const;

function isBlockedOrSupabaseAuthDomain(host: string): boolean {
  const lower = host.toLowerCase();
  if (!lower || lower === 'localhost' || lower.startsWith('127.0.0.1')) return true;
  if (
    lower.endsWith('.supabase.co') ||
    lower.endsWith('.supabase.in') ||
    lower.endsWith('.supabase.net') ||
    lower.includes('supabase.')
  ) {
    return true;
  }
  return false;
}

function parseHostnameSafe(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withProto).host;
  } catch {
    return trimmed.replace(/^https?:\/\//i, '').split('/')[0] || '';
  }
}

function resolveAuthDomain(): string {
  const envDomain = (
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined
  )?.trim();

  const currentHost = typeof window !== 'undefined' ? window.location.host : '';
  const currentHostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const isLocalOrPreviewHost =
    !currentHostname ||
    currentHostname === 'localhost' ||
    currentHostname === '127.0.0.1' ||
    currentHostname.endsWith('.run.app');

  if (envDomain === 'auto') {
    if (!isLocalOrPreviewHost && currentHost && !isBlockedOrSupabaseAuthDomain(currentHost)) {
      return currentHost;
    }
    return firebaseConfig.authDomain;
  }

  if (envDomain) {
    const parsedHost = parseHostnameSafe(envDomain);
    if (!parsedHost || isBlockedOrSupabaseAuthDomain(parsedHost)) {
      return firebaseConfig.authDomain;
    }
    if (
      isLocalOrPreviewHost &&
      !parsedHost.endsWith('.firebaseapp.com') &&
      !parsedHost.endsWith('.web.app')
    ) {
      return firebaseConfig.authDomain;
    }
    return parsedHost;
  }

  return firebaseConfig.authDomain;
}

export const activeAuthDomain = resolveAuthDomain();

const app = initializeApp({
  ...firebaseConfig,
  authDomain: activeAuthDomain,
});

const configuredDatabaseId = (
  firebaseConfig as { firestoreDatabaseId?: string }
).firestoreDatabaseId;

// Use persistent local IndexedDB cache for instant offline-first POS speed
export const db = initializeFirestore(
  app,
  {
    experimentalAutoDetectLongPolling: true,
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  },
  configuredDatabaseId || undefined
);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const workspaceGoogleProvider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => {
  workspaceGoogleProvider.addScope(scope);
});
workspaceGoogleProvider.setCustomParameters({ prompt: 'select_account' });

// In-memory only cache for Google Workspace OAuth access token (never persisted to localStorage/sessionStorage)
let cachedWorkspaceAccessToken: string | null = null;
let isWorkspaceSigningIn = false;
const workspaceTokenListeners = new Set<(token: string | null) => void>();

function notifyWorkspaceTokenListeners() {
  workspaceTokenListeners.forEach((cb) => {
    try {
      cb(cachedWorkspaceAccessToken);
    } catch {
      // Ignore listener error
    }
  });
}

onAuthStateChanged(auth, (user) => {
  if (!user && !isWorkspaceSigningIn) {
    if (cachedWorkspaceAccessToken !== null) {
      cachedWorkspaceAccessToken = null;
      notifyWorkspaceTokenListeners();
    }
  }
});

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceAccessToken;
}

export function clearWorkspaceAccessToken(): void {
  if (cachedWorkspaceAccessToken !== null) {
    cachedWorkspaceAccessToken = null;
    notifyWorkspaceTokenListeners();
  }
}

export function subscribeWorkspaceAccessToken(
  listener: (token: string | null) => void
): () => void {
  workspaceTokenListeners.add(listener);
  listener(cachedWorkspaceAccessToken);
  return () => {
    workspaceTokenListeners.delete(listener);
  };
}

export async function signInWithGoogleWorkspace(): Promise<{
  email: string | null;
  displayName: string | null;
  accessToken: string;
}> {
  isWorkspaceSigningIn = true;
  try {
    const result = await signInWithPopup(auth, workspaceGoogleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to obtain Google Workspace access token.');
    }
    cachedWorkspaceAccessToken = credential.accessToken;
    notifyWorkspaceTokenListeners();
    return {
      email: result.user.email,
      displayName: result.user.displayName,
      accessToken: credential.accessToken,
    };
  } finally {
    isWorkspaceSigningIn = false;
  }
}

export const firebaseProjectInfo = {
  projectId: firebaseConfig.projectId,
  databaseId: configuredDatabaseId || '(default)',
  authDomain: activeAuthDomain,
};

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

export function isFirestoreOfflineError(error: unknown): boolean {
  const code = (error as { code?: string })?.code;
  if (code === 'unavailable') return true;
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('network error')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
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

async function testConnection() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  try {
    await Promise.race([
      getDocFromServer(doc(db, 'test', 'connection')),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000)),
    ]);
  } catch {
    // Ignore connectivity errors when Firebase is unreachable or offline
  }
}
void testConnection();

export async function signInWithGoogle() {
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    cachedWorkspaceAccessToken = credential.accessToken;
    notifyWorkspaceTokenListeners();
  }
  return result;
}

export async function signOutUser() {
  cachedWorkspaceAccessToken = null;
  notifyWorkspaceTokenListeners();
  return signOut(auth);
}
