import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';

export interface InviteLinkRecord {
  code: string;
  label: string;
  status: 'active' | 'revoked';
  usesCount: number;
  createdAt: Timestamp | null;
  lastUsedAt: Timestamp | null;
}

export interface AccessContactSettings {
  allowRegistration: boolean;
  contactNote: string;
  updatedAt: Timestamp | null;
}

const INVITE_COL = 'invite_links';
const SETTINGS_COL = 'app_settings';
const ACCESS_DOC_ID = 'access';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/**
 * Generates an unguessable 16-character alphanumeric invite code using Web Crypto.
 */
export function generateInviteCode(length = 16): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

/**
 * Extracts a valid invite code from either a raw code or a full pasted URL containing ?ref=... / ?key=...
 */
export function extractInviteCode(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?')) {
    try {
      const url = new URL(
        /^https?:\/\//i.test(trimmed) ? trimmed : `https://example.local/${trimmed.replace(/^\/+/, '')}`
      );
      const fromParam =
        url.searchParams.get('ref') ||
        url.searchParams.get('key') ||
        url.searchParams.get('code');
      if (fromParam && /^[a-zA-Z0-9_-]{12,64}$/.test(fromParam.trim())) {
        return fromParam.trim();
      }
    } catch {
      return null;
    }
  }

  if (/^[a-zA-Z0-9_-]{12,64}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

const DEV_ORIGIN = 'https://ais-dev-vgkgqqlomlzwn7msy3r6hx-646717596137.asia-northeast1.run.app';
const SHARED_ORIGIN = 'https://ais-pre-vgkgqqlomlzwn7msy3r6hx-646717596137.asia-northeast1.run.app';
const GITHUB_PAGES_BASE = 'https://vailplum-del.github.io/column-validation';

export function getPublicOrigin(): string {
  const origin = window.location.origin;
  if (origin === DEV_ORIGIN || origin === SHARED_ORIGIN) {
    return GITHUB_PAGES_BASE;
  }
  const path = window.location.pathname.replace(/\/index\.html$/i, '').replace(/\/+$/, '');
  return `${origin}${path}`;
}

export function buildGuestUrl(): string {
  return `${getPublicOrigin()}/?guest=1`;
}

export function buildInviteUrl(code: string): string {
  return `${getPublicOrigin()}/?ref=${encodeURIComponent(code)}`;
}

export async function verifyInviteLink(code: string): Promise<InviteLinkRecord | null> {
  const clean = code.trim();
  if (!/^[a-zA-Z0-9_-]{12,64}$/.test(clean)) return null;
  const path = `${INVITE_COL}/${clean}`;
  try {
    const snap = await getDoc(doc(db, INVITE_COL, clean));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      code: String(d.code || clean),
      label: String(d.label || 'Ссылка'),
      status: d.status === 'revoked' ? 'revoked' : 'active',
      usesCount: typeof d.usesCount === 'number' ? d.usesCount : 0,
      createdAt: d.createdAt instanceof Timestamp ? d.createdAt : null,
      lastUsedAt: d.lastUsedAt instanceof Timestamp ? d.lastUsedAt : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function recordInviteUsage(code: string): Promise<void> {
  const clean = code.trim();
  if (!/^[a-zA-Z0-9_-]{12,64}$/.test(clean)) return;
  const path = `${INVITE_COL}/${clean}`;
  try {
    await updateDoc(doc(db, INVITE_COL, clean), {
      usesCount: increment(1),
      lastUsedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: usage telemetry should never block a verified link holder
  }
}

export async function createInviteLink(label: string): Promise<InviteLinkRecord> {
  const cleanLabel = label.trim().slice(0, 80) || 'Коллега';
  const code = generateInviteCode(16);
  const path = `${INVITE_COL}/${code}`;
  try {
    await setDoc(doc(db, INVITE_COL, code), {
      code,
      label: cleanLabel,
      status: 'active',
      usesCount: 0,
      createdAt: serverTimestamp(),
      lastUsedAt: null,
    });
    return {
      code,
      label: cleanLabel,
      status: 'active',
      usesCount: 0,
      createdAt: null,
      lastUsedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listInviteLinks(): Promise<InviteLinkRecord[]> {
  try {
    const q = query(
      collection(db, INVITE_COL),
      orderBy('createdAt', 'desc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        code: String(d.code || docSnap.id),
        label: String(d.label || 'Ссылка'),
        status: d.status === 'revoked' ? 'revoked' : 'active',
        usesCount: typeof d.usesCount === 'number' ? d.usesCount : 0,
        createdAt: d.createdAt instanceof Timestamp ? d.createdAt : null,
        lastUsedAt: d.lastUsedAt instanceof Timestamp ? d.lastUsedAt : null,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, INVITE_COL);
  }
}

export async function setInviteLinkStatus(
  code: string,
  status: 'active' | 'revoked'
): Promise<void> {
  const path = `${INVITE_COL}/${code}`;
  try {
    await updateDoc(doc(db, INVITE_COL, code), { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInviteLink(code: string): Promise<void> {
  const path = `${INVITE_COL}/${code}`;
  try {
    await deleteDoc(doc(db, INVITE_COL, code));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchContactSettings(): Promise<AccessContactSettings> {
  const path = `${SETTINGS_COL}/${ACCESS_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, SETTINGS_COL, ACCESS_DOC_ID));
    if (!snap.exists()) {
      return { allowRegistration: false, contactNote: '', updatedAt: null };
    }
    const d = snap.data();
    return {
      allowRegistration: d.allowRegistration === true,
      contactNote: typeof d.contactNote === 'string' ? d.contactNote : '',
      updatedAt: d.updatedAt instanceof Timestamp ? d.updatedAt : null,
    };
  } catch {
    return { allowRegistration: false, contactNote: '', updatedAt: null };
  }
}

export async function saveContactSettings(
  contactNote: string
): Promise<void> {
  const path = `${SETTINGS_COL}/${ACCESS_DOC_ID}`;
  const cleanNote = contactNote.trim().slice(0, 160);
  try {
    await setDoc(doc(db, SETTINGS_COL, ACCESS_DOC_ID), {
      allowRegistration: false,
      contactNote: cleanNote,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
