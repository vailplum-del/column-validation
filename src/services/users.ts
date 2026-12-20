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
import {
  db,
  emailToLogin,
  handleFirestoreError,
  isVerifiedOwnerEmail,
  OperationType,
} from '../firebase';
import { User } from 'firebase/auth';

export interface UserAccountRecord {
  uid: string;
  login: string;
  role: 'user' | 'admin';
  status: 'active' | 'blocked';
  checksCount: number;
  createdAt: Timestamp | null;
  lastActiveAt: Timestamp | null;
}

export interface AccessSettingsRecord {
  allowRegistration: boolean;
  updatedAt: Timestamp | null;
}

const USERS_COL = 'users';
const SETTINGS_PATH = 'app_settings';
const ACCESS_DOC_ID = 'access';

export async function fetchUserProfile(uid: string): Promise<UserAccountRecord | null> {
  const path = `${USERS_COL}/${uid}`;
  try {
    const snap = await getDoc(doc(db, USERS_COL, uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid: String(d.uid || uid),
      login: String(d.login || 'user'),
      role: d.role === 'admin' ? 'admin' : 'user',
      status: d.status === 'blocked' ? 'blocked' : 'active',
      checksCount: typeof d.checksCount === 'number' ? d.checksCount : 0,
      createdAt: d.createdAt instanceof Timestamp ? d.createdAt : null,
      lastActiveAt: d.lastActiveAt instanceof Timestamp ? d.lastActiveAt : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createUserProfile(
  authUser: User,
  loginOverride?: string
): Promise<UserAccountRecord> {
  const uid = authUser.uid;
  const login = (loginOverride || emailToLogin(authUser.email))
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 32);
  const safeLogin = login.length >= 3 ? login : `user_${uid.slice(0, 6).toLowerCase()}`;
  const isOwner = isVerifiedOwnerEmail(authUser.email, authUser.emailVerified);
  const path = `${USERS_COL}/${uid}`;

  try {
    await setDoc(doc(db, USERS_COL, uid), {
      uid,
      login: safeLogin,
      role: isOwner ? 'admin' : 'user',
      status: 'active',
      checksCount: 1,
      createdAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
    });
    return {
      uid,
      login: safeLogin,
      role: isOwner ? 'admin' : 'user',
      status: 'active',
      checksCount: 1,
      createdAt: null,
      lastActiveAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function touchUserSession(
  uid: string,
  incrementChecks = false
): Promise<void> {
  const path = `${USERS_COL}/${uid}`;
  try {
    const payload: Record<string, unknown> = {
      lastActiveAt: serverTimestamp(),
    };
    if (incrementChecks) {
      payload.checksCount = increment(1);
    }
    await updateDoc(doc(db, USERS_COL, uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function checkIsAdminRecord(uid: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function listAllUsers(): Promise<UserAccountRecord[]> {
  try {
    const q = query(
      collection(db, USERS_COL),
      orderBy('lastActiveAt', 'desc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        uid: String(d.uid || docSnap.id),
        login: String(d.login || 'user'),
        role: d.role === 'admin' ? 'admin' : 'user',
        status: d.status === 'blocked' ? 'blocked' : 'active',
        checksCount: typeof d.checksCount === 'number' ? d.checksCount : 0,
        createdAt: d.createdAt instanceof Timestamp ? d.createdAt : null,
        lastActiveAt: d.lastActiveAt instanceof Timestamp ? d.lastActiveAt : null,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, USERS_COL);
  }
}

export async function setUserStatus(
  uid: string,
  status: 'active' | 'blocked'
): Promise<void> {
  const path = `${USERS_COL}/${uid}`;
  try {
    await updateDoc(doc(db, USERS_COL, uid), {
      status,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeUserRecord(uid: string): Promise<void> {
  const path = `${USERS_COL}/${uid}`;
  try {
    await deleteDoc(doc(db, USERS_COL, uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAccessSettings(): Promise<AccessSettingsRecord> {
  const path = `${SETTINGS_PATH}/${ACCESS_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, SETTINGS_PATH, ACCESS_DOC_ID));
    if (!snap.exists()) {
      return { allowRegistration: true, updatedAt: null };
    }
    const d = snap.data();
    return {
      allowRegistration: d.allowRegistration !== false,
      updatedAt: d.updatedAt instanceof Timestamp ? d.updatedAt : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateAccessSettings(
  allowRegistration: boolean
): Promise<void> {
  const path = `${SETTINGS_PATH}/${ACCESS_DOC_ID}`;
  try {
    await setDoc(doc(db, SETTINGS_PATH, ACCESS_DOC_ID), {
      allowRegistration,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
