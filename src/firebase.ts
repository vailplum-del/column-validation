import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const OWNER_ADMIN_EMAIL = 'vailplum@me.com';
export const LOGIN_EMAIL_DOMAIN = 'geoopora.app';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

export function normalizeLogin(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidLogin(login: string): boolean {
  return /^[a-z0-9._-]{3,32}$/.test(login);
}

export function loginToEmail(login: string): string {
  return `${normalizeLogin(login)}@${LOGIN_EMAIL_DOMAIN}`;
}

export function emailToLogin(email: string | null | undefined): string {
  if (!email) return 'user';
  if (email.toLowerCase().endsWith(`@${LOGIN_EMAIL_DOMAIN}`)) {
    return email.slice(0, -(`@${LOGIN_EMAIL_DOMAIN}`.length)).toLowerCase();
  }
  const prefix = email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '');
  if (prefix.length >= 3) return prefix.slice(0, 32);
  return 'owner';
}

export function isVerifiedOwnerEmail(
  email: string | null | undefined,
  emailVerified: boolean | undefined
): boolean {
  return Boolean(
    emailVerified && email && email.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase()
  );
}

// Startup connection check (catches offline / misconfiguration errors early)
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();
