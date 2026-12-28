import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  signInAnonymously,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  serverTimestamp,
  addDoc,
  collection,
} from 'firebase/firestore';
import {
  getStorage,
  ref as storageRef,
  uploadBytes,
  getDownloadURL,
} from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import { compressImageToBlobAndDataUrl, generateCode, getLimaNowParts, safeDocId } from './format.ts';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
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
  path: string | null,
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

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Por favor verifica tu configuración de Firebase.');
      return false;
    }
    return true;
  }
}

export const signInWithGoogle = () => signInWithPopup(auth, googleProvider);
export const signInAsAnonymousWorker = async () => {
  try {
    return await signInAnonymously(auth);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('DB_TIMEOUT') || msg.includes('auth/internal-error')) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return await signInAnonymously(auth);
    }
    throw err;
  }
};
export const signInWithEmail = (email: string, password: string) =>
  signInWithEmailAndPassword(auth, email.trim(), password);
export const registerWithEmail = async (email: string, password: string, displayName: string) => {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(cred.user, { displayName: displayName.trim() });
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // non-fatal
  }
  return cred;
};
export const logOut = () => signOut(auth);

/**
 * Upload compressed photo to Firebase Storage first; if Storage bucket rules
 * are not yet enabled in the project, stores a compressed JPEG (<340KB) in
 * the dedicated immutable `/media/{mediaId}` collection so photo evidence
 * always works end-to-end across devices.
 */
export async function uploadEvidencePhoto(
  input: File | string,
  purpose: 'yape' | 'receipt' | 'attendance' | 'cash' | 'product',
): Promise<{ url: string; mediaId: string }> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Debes iniciar sesión para subir fotografías.');

  const { blob, dataUrl, mimeType } = await compressImageToBlobAndDataUrl(input, 760, 0.65);
  const mediaId = safeDocId(`med_${purpose}`);

  try {
    const fileRef = storageRef(storage, `congelatto/${purpose}/${uid}/${mediaId}.jpg`);
    await uploadBytes(fileRef, blob, { contentType: mimeType });
    const downloadUrl = await getDownloadURL(fileRef);
    return { url: downloadUrl, mediaId };
  } catch {
    // Fallback to dedicated immutable media collection (compressed <= 340KB)
    try {
      await setDoc(doc(db, 'media', mediaId), {
        ownerUid: uid,
        purpose,
        mimeType,
        dataUrl,
        createdAt: serverTimestamp(),
      });
      return { url: '', mediaId };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `media/${mediaId}`);
    }
  }
}

const mediaCache = new Map<string, string>();

export async function resolvePhotoUrl(url?: string, mediaId?: string): Promise<string | null> {
  if (url && (url.startsWith('https://') || url.startsWith('http://') || url.startsWith('/') || url.startsWith('data:image/'))) {
    return url;
  }
  if (!mediaId) return null;
  if (mediaCache.has(mediaId)) return mediaCache.get(mediaId)!;
  try {
    const snap = await getDoc(doc(db, 'media', mediaId));
    if (snap.exists()) {
      const dataUrl = String(snap.data().dataUrl || '');
      if (dataUrl.startsWith('data:image/')) {
        mediaCache.set(mediaId, dataUrl);
        return dataUrl;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function logAudit(params: {
  operationType: string;
  module: string;
  entityId: string;
  summary: string;
  reason?: string;
  userUid: string;
  userName: string;
  userEmail?: string;
}): Promise<void> {
  const { dateKey, timeStr } = getLimaNowParts();
  try {
    await addDoc(collection(db, 'audit_logs'), {
      code: generateCode('AUD'),
      operationType: params.operationType,
      module: params.module,
      entityId: params.entityId,
      summary: params.summary.slice(0, 300),
      ...(params.reason ? { reason: params.reason.slice(0, 400) } : {}),
      userUid: params.userUid,
      userName: params.userName.slice(0, 100),
      ...(params.userEmail ? { userEmail: params.userEmail.slice(0, 160) } : {}),
      dateKey,
      timeStr,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.error('No se pudo registrar auditoría:', err);
  }
}
