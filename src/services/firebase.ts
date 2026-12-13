import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
  signOut,
  setPersistence,
  browserLocalPersistence,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  collection,
  setDoc,
  deleteDoc,
  getDoc,
  getDocs,
  onSnapshot,
  getDocFromServer,
  writeBatch,
  serverTimestamp,
  runTransaction,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { CreditCard, Transaction } from '../types';
import {
  PayloadValidationError,
  sanitizeUserProfilePayload,
  sanitizeCreditCardPayload,
  sanitizeTransactionPayload,
  normalizeBgOpacity,
  normalizeBgBlur,
  isValidFirestoreId,
} from './firestoreSanitizer';

// Resolve configuration: Merge import.meta.env (Vercel / Production env vars) with fallback to firebase-applet-config.json
const rawConfig = (typeof firebaseConfig !== 'undefined' ? firebaseConfig : {}) as Record<string, any>;

export const firebaseAppConfig = {
  projectId: import.meta.env?.VITE_FIREBASE_PROJECT_ID || rawConfig.projectId || 'gen-lang-client-0967357802',
  appId: import.meta.env?.VITE_FIREBASE_APP_ID || rawConfig.appId || '1:881575334440:web:67cdc6d318f546a5f15b1d',
  apiKey: import.meta.env?.VITE_FIREBASE_API_KEY || rawConfig.apiKey || 'AIzaSyAONglDA2Jss3-PCn4NKXeFFwg9XA8w6z8',
  authDomain: import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN || rawConfig.authDomain || 'gen-lang-client-0967357802.firebaseapp.com',
  firestoreDatabaseId:
    import.meta.env?.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
    import.meta.env?.VITE_FIRESTORE_DATABASE_ID ||
    rawConfig.firestoreDatabaseId ||
    'ai-studio-creditcardrecord-d130ca53-bac9-4d31-b18a-c5ec1ec9582c',
  storageBucket: import.meta.env?.VITE_FIREBASE_STORAGE_BUCKET || rawConfig.storageBucket || 'gen-lang-client-0967357802.firebasestorage.app',
  messagingSenderId: import.meta.env?.VITE_FIREBASE_MESSAGING_SENDER_ID || rawConfig.messagingSenderId || '881575334440',
  measurementId: import.meta.env?.VITE_FIREBASE_MEASUREMENT_ID || rawConfig.measurementId || '',
  oAuthClientId: import.meta.env?.VITE_FIREBASE_OAUTH_CLIENT_ID || rawConfig.oAuthClientId || '881575334440-qhocurg4d54pla931n5gcccqv8a7b9bv.apps.googleusercontent.com',
};

// 1. Initialize Firebase App and Services
export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseAppConfig);
export const auth = getAuth(app);

// Explicitly configure browserLocalPersistence to survive iOS Safari & Android mobile browser reloads
if (typeof window !== 'undefined') {
  setPersistence(auth, browserLocalPersistence).catch((err) => {
    console.warn('Set persistence warning:', err);
  });
}

// Initialize Firestore using custom databaseId if configured, or default
export const db = firebaseAppConfig.firestoreDatabaseId
  ? getFirestore(app, firebaseAppConfig.firestoreDatabaseId)
  : getFirestore(app);

// Google Auth Provider with account selection prompt
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});
googleProvider.addScope('email');
googleProvider.addScope('profile');

// 2. Validate Connection to Firestore safely (Mandatory per Skill guidelines)
export async function testConnection() {
  try {
    if (auth.currentUser) {
      await getDocFromServer(doc(db, 'test', 'connection'));
    }
  } catch (error: any) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firebase client is offline.');
    }
  }
}
testConnection();

// Mask email for safe privacy-compliant diagnostic logging (e.g. m***e@gmail.com)
export const maskEmail = (email?: string | null): string | null => {
  if (!email) return null;
  const parts = email.split('@');
  if (parts.length !== 2) return '***';
  const name = parts[0];
  const domain = parts[1];
  if (name.length <= 2) return `${name[0]}***@${domain}`;
  return `${name[0]}***${name[name.length - 1]}@${domain}`;
};

// 3. Error Handling conforming to FirestoreErrorInfo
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

export function buildAndLogFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo & { code: string } {
  const errCode = (error as any)?.code || 'unknown';
  const errMsg = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: errMsg,
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: maskEmail(auth.currentUser?.email),
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: maskEmail(provider.email),
        })) || [],
    },
  };
  console.error(`Firestore Error [${errCode}]: `, JSON.stringify(errInfo));
  return { ...errInfo, code: errCode };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = buildAndLogFirestoreError(error, operationType, path);
  const thrown = new Error(JSON.stringify(errInfo));
  (thrown as any).code = errInfo.code;
  (thrown as any).firestoreErrorInfo = errInfo;
  throw thrown;
}

export interface SystemDiagnosticSummary {
  projectId: string;
  authDomain: string;
  firestoreDatabaseId: string;
  currentHostname: string;
  origin: string;
  authState: 'authenticated' | 'unauthenticated' | 'loading';
  authenticatedUid: string | null;
  authenticatedEmailMasked: string | null;
  isVercel: boolean;
  isAiStudio: boolean;
  timestamp: string;
}

export const getSystemDiagnosticSummary = (
  currentUser?: User | null,
  isAuthLoading = false
): SystemDiagnosticSummary => {
  const hostname = typeof window !== 'undefined' ? window.location.hostname : 'unknown';
  const origin = typeof window !== 'undefined' ? window.location.origin : 'unknown';
  const isVercel = hostname.includes('vercel.app');
  const isAiStudio = hostname.includes('run.app') || hostname.includes('google');

  return {
    projectId: firebaseAppConfig.projectId,
    authDomain: firebaseAppConfig.authDomain,
    firestoreDatabaseId: firebaseAppConfig.firestoreDatabaseId,
    currentHostname: hostname,
    origin,
    authState: isAuthLoading ? 'loading' : currentUser ? 'authenticated' : 'unauthenticated',
    authenticatedUid: currentUser?.uid || null,
    authenticatedEmailMasked: maskEmail(currentUser?.email),
    isVercel,
    isAiStudio,
    timestamp: new Date().toISOString(),
  };
};

if (typeof window !== 'undefined') {
  (window as any).__cardpulse_system_diagnostics = getSystemDiagnosticSummary;
}

// 4. Browser Environment Detection & Mobile Diagnostic Logging
export interface BrowserEnv {
  isMobile: boolean;
  isInAppBrowser: boolean;
  inAppBrowserName?: string;
  isIOS: boolean;
  isAndroid: boolean;
}

export type AuthDiagnosticMilestone =
  | 'Login Started'
  | 'Redirect Initiated'
  | 'Redirect Returned'
  | 'Redirect Result Received'
  | 'Auth State Changed'
  | 'User UID Confirmed'
  | 'Firestore User Data Loaded'
  | 'Auth Error Code';

export interface AuthDiagnosticEvent {
  timestamp: string;
  milestone: AuthDiagnosticMilestone;
  details?: Record<string, any>;
}

const REDIRECT_PENDING_KEY = 'cardpulse_auth_redirect_pending';
const REDIRECT_TIME_KEY = 'cardpulse_auth_redirect_time';
const DIAGNOSTICS_STORAGE_KEY = 'cardpulse_auth_diagnostics';

// Diagnostic Logger: Logs sanitized milestones without any token or secret
export const logAuthDiagnostic = (
  milestone: AuthDiagnosticMilestone,
  details?: Record<string, any>
) => {
  const timestamp = new Date().toISOString();
  // Strictly filter out any credentials, tokens, or private secrets
  const safeDetails: Record<string, any> = {};
  if (details && typeof details === 'object') {
    Object.keys(details).forEach((key) => {
      const lower = key.toLowerCase();
      if (
        lower.includes('token') ||
        lower.includes('secret') ||
        lower.includes('credential') ||
        lower.includes('password')
      ) {
        safeDetails[key] = '[REDACTED]';
      } else {
        safeDetails[key] = details[key];
      }
    });
  }

  console.log(`[Auth Diagnostic] [${timestamp}] ${milestone}`, safeDetails);

  if (typeof window !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(DIAGNOSTICS_STORAGE_KEY);
      const list: AuthDiagnosticEvent[] = raw ? JSON.parse(raw) : [];
      list.push({ timestamp, milestone, details: safeDetails });
      sessionStorage.setItem(DIAGNOSTICS_STORAGE_KEY, JSON.stringify(list.slice(-30)));
    } catch {
      // ignore storage limitations
    }
  }
};

export const getAuthDiagnostics = (): AuthDiagnosticEvent[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(DIAGNOSTICS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

if (typeof window !== 'undefined') {
  (window as any).__cardpulse_get_auth_diagnostics = getAuthDiagnostics;
}

// Dual-Storage Redirect State Helpers (survives iOS Safari / WebKit cross-site navigation)
export const isRedirectLoginPending = (): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    const pendingSession = sessionStorage.getItem(REDIRECT_PENDING_KEY) === 'true';
    const pendingLocal = localStorage.getItem(REDIRECT_PENDING_KEY) === 'true';
    const timeStr = localStorage.getItem(REDIRECT_TIME_KEY) || sessionStorage.getItem(REDIRECT_TIME_KEY);

    if (pendingSession || pendingLocal) {
      if (timeStr) {
        const elapsed = Date.now() - parseInt(timeStr, 10);
        // Expire after 10 minutes to prevent stale stuck states
        if (elapsed > 10 * 60 * 1000) {
          clearRedirectLoginFlag();
          return false;
        }
      }
      return true;
    }
    return false;
  } catch {
    return false;
  }
};

export const setRedirectLoginFlag = () => {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now().toString();
    sessionStorage.setItem(REDIRECT_PENDING_KEY, 'true');
    sessionStorage.setItem(REDIRECT_TIME_KEY, now);
    localStorage.setItem(REDIRECT_PENDING_KEY, 'true');
    localStorage.setItem(REDIRECT_TIME_KEY, now);
  } catch (e) {
    console.warn('Failed to set redirect flag in storage:', e);
  }
};

export const clearRedirectLoginFlag = () => {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(REDIRECT_PENDING_KEY);
    sessionStorage.removeItem(REDIRECT_TIME_KEY);
    localStorage.removeItem(REDIRECT_PENDING_KEY);
    localStorage.removeItem(REDIRECT_TIME_KEY);
  } catch (e) {
    console.warn('Failed to clear redirect flag from storage:', e);
  }
};

export const detectBrowserEnv = (): BrowserEnv => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { isMobile: false, isInAppBrowser: false, isIOS: false, isAndroid: false };
  }
  const ua = navigator.userAgent || '';
  const isIPadOS =
    typeof navigator !== 'undefined' &&
    navigator.platform === 'MacIntel' &&
    (navigator.maxTouchPoints || 0) > 1;
  const isIOS = (/iPad|iPhone|iPod/.test(ua) || isIPadOS) && !(window as any).MSStream;
  const isAndroid = /Android/i.test(ua);
  const isMobile = isIOS || isAndroid || /webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua);

  let isInAppBrowser = false;
  let inAppBrowserName: string | undefined;

  if (/Line\//i.test(ua)) {
    isInAppBrowser = true;
    inAppBrowserName = 'LINE';
  } else if (/FBAN|FBAV/i.test(ua)) {
    isInAppBrowser = true;
    inAppBrowserName = 'Facebook';
  } else if (/Instagram/i.test(ua)) {
    isInAppBrowser = true;
    inAppBrowserName = 'Instagram';
  } else if (/MicroMessenger/i.test(ua)) {
    isInAppBrowser = true;
    inAppBrowserName = 'WeChat';
  } else if (/Twitter|TwitterAndroid|TwitterforiPhone/i.test(ua)) {
    isInAppBrowser = true;
    inAppBrowserName = 'Twitter/X';
  } else if (/TikTok/i.test(ua)) {
    isInAppBrowser = true;
    inAppBrowserName = 'TikTok';
  }

  return { isMobile, isInAppBrowser, inAppBrowserName, isIOS, isAndroid };
};

// JodnaOT-compatible mobile detector (merges UA + iPadOS touch detection + narrow viewport)
export const isMobileDevice = (): boolean => {
  if (typeof window === 'undefined') return false;
  const env = detectBrowserEnv();
  return env.isMobile || window.innerWidth <= 768;
};

// Error Message Mapping with dynamic domain resolution
export const getAuthErrorMessage = (error: any): string => {
  const code = error?.code || '';
  const currentDomain = typeof window !== 'undefined' ? window.location.hostname : '';
  const isVercel = currentDomain.includes('vercel.app');

  switch (code) {
    case 'auth/popup-blocked':
      return 'เบราว์เซอร์บล็อกหน้าต่าง Pop-up กำลังเปลี่ยนไปใช้การเข้าสู่ระบบแบบเต็มหน้าจอ...';
    case 'auth/operation-not-supported-in-this-environment':
      return 'สภาพแวดล้อมนี้ไม่รองรับหน้าต่าง Pop-up กำลังเปลี่ยนไปใช้การเข้าสู่ระบบแบบเต็มหน้าจอ...';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'ยกเลิกการเข้าสู่ระบบแล้ว';
    case 'auth/unauthorized-domain':
      return isVercel || currentDomain.includes('jodna')
        ? `โดเมน "${currentDomain || 'jodna.vercel.app'}" ยังไม่ได้รับอนุญาตใน Firebase Console โปรดไปที่ Firebase Console (Project: ${firebaseAppConfig.projectId}) > Authentication > Settings > Authorized domains แล้วเพิ่มโดเมน "${currentDomain || 'jodna.vercel.app'}" เพื่อเปิดใช้งาน Google Sign-in`
        : `โดเมน "${currentDomain || 'ปัจจุบัน'}" ยังไม่ได้รับอนุญาตใน Firebase Console โปรดไปที่ Firebase Console (Project: ${firebaseAppConfig.projectId}) > Authentication > Settings > Authorized domains แล้วเพิ่มโดเมน "${currentDomain}"`;
    case 'auth/configuration-not-found':
      return `ไม่พบการตั้งค่า Identity Platform สำหรับโดเมน "${currentDomain}" โปรดตรวจสอบ Authorized domains ใน Firebase Console (Project: ${firebaseAppConfig.projectId})`;
    case 'permission-denied':
    case 'auth/permission-denied':
      return 'ไม่มีสิทธิ์เข้าถึงข้อมูล (Permission Denied 403) โปรดตรวจสอบว่าเข้าสู่ระบบด้วยบัญชี Google ที่ถูกต้อง';
    case 'auth/operation-not-allowed':
      return 'ระบบ Google Sign-in ยังไม่เปิดใช้งานใน Firebase Console โปรดเปิดใช้งาน Google Provider ในเมนู Authentication Settings';
    case 'auth/network-request-failed':
      return 'ไม่สามารถเชื่อมต่อเครือข่ายได้ โปรดตรวจสอบสัญญาณอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง';
    case 'auth/user-disabled':
      return 'บัญชีผู้ใช้นี้ถูกระงับการใช้งาน โปรดติดต่อผู้ดูแลระบบ';
    case 'auth/disallowed_useragent':
      return 'Google ไม่อนุญาตให้ล็อกอินผ่านเบราว์เซอร์ภายในแอปเพื่อความปลอดภัย โปรดกดที่เมนู (•••) แล้วเลือก "เปิดใน Safari" หรือ "เปิดใน Chrome"';
    default:
      return error?.message || 'เกิดข้อผิดพลาดในการเข้าสู่ระบบด้วย Google';
  }
};

// Re-export Firebase Auth primitives for AuthContext.tsx (Single Source of Truth)
export {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
};
export type { User };

// 5. User Profile / Settings
export interface UserPreferencesPayload {
  userId: string;
  brandName?: string;
  brandLogo?: string | null;
  brandTagline?: string;
  bgImage?: string | null;
  bgOpacity?: number;
  bgBlur?: number;
  bgPosition?: any;
  isMigrated?: boolean;
  migrationVersion?: number;
  migratedAt?: any;
}

export const subscribeUserProfile = (
  userId: string,
  callback: (data: UserPreferencesPayload | null) => void,
  onError?: (errInfo: FirestoreErrorInfo & { code: string }, rawError: unknown) => void
) => {
  const path = `users/${userId}`;
  return onSnapshot(
    doc(db, 'users', userId),
    (snapshot) => {
      if (snapshot.exists()) {
        callback(snapshot.data() as UserPreferencesPayload);
      } else {
        callback(null);
      }
    },
    (error) => {
      const errInfo = buildAndLogFirestoreError(error, OperationType.GET, path);
      if (onError) {
        onError(errInfo, error);
      }
    }
  );
};

export const migrateLegacyProfileFieldsIfNeeded = async (
  userId: string,
  rawProfile: Partial<UserPreferencesPayload> | null | undefined
): Promise<{ migrated: boolean; repairedFields: string[] }> => {
  if (!rawProfile || typeof rawProfile !== 'object') {
    return { migrated: false, repairedFields: [] };
  }
  const path = `users/${userId}`;
  const patch: Record<string, any> = {};
  const repairedFields: string[] = [];

  if (!rawProfile.userId || rawProfile.userId !== userId) {
    patch.userId = userId;
    repairedFields.push('userId');
  }

  if (typeof rawProfile.bgOpacity === 'number' && (rawProfile.bgOpacity > 1 || rawProfile.bgOpacity < 0)) {
    patch.bgOpacity = normalizeBgOpacity(rawProfile.bgOpacity, 0.7);
    repairedFields.push(`bgOpacity (${rawProfile.bgOpacity} -> ${patch.bgOpacity})`);
  }

  if (typeof rawProfile.bgBlur === 'number' && (rawProfile.bgBlur > 50 || rawProfile.bgBlur < 0)) {
    patch.bgBlur = normalizeBgBlur(rawProfile.bgBlur, 4);
    repairedFields.push(`bgBlur (${rawProfile.bgBlur} -> ${patch.bgBlur})`);
  }

  if (rawProfile.brandLogo === '') {
    patch.brandLogo = null;
    repairedFields.push('brandLogo (empty -> null)');
  }

  if (rawProfile.bgImage === '') {
    patch.bgImage = null;
    repairedFields.push('bgImage (empty -> null)');
  }

  if (repairedFields.length === 0) {
    return { migrated: false, repairedFields: [] };
  }

  try {
    const docRef = doc(db, 'users', userId);
    await setDoc(
      docRef,
      {
        userId,
        ...patch,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    console.info(`[Firestore Migration] Migrated legacy profile fields for ${userId}:`, repairedFields);
    return { migrated: true, repairedFields };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

export const saveUserProfileToFirestore = async (
  userId: string,
  data: Partial<UserPreferencesPayload>
) => {
  const path = `users/${userId}`;
  const { payload: sanitized } = sanitizeUserProfilePayload(userId, data);

  try {
    const docRef = doc(db, 'users', userId);
    await runTransaction(db, async (txn) => {
      const existingSnap = await txn.get(docRef);
      const writePayload: Record<string, any> = {
        ...sanitized,
        userId,
        updatedAt: serverTimestamp(),
      };

      if (!existingSnap.exists()) {
        writePayload.createdAt = serverTimestamp();
      } else {
        const existingData = existingSnap.data();
        if (
          writePayload.bgOpacity === undefined &&
          typeof existingData?.bgOpacity === 'number' &&
          (existingData.bgOpacity > 1 || existingData.bgOpacity < 0)
        ) {
          writePayload.bgOpacity = normalizeBgOpacity(existingData.bgOpacity, 0.7);
        }
        if (
          writePayload.bgBlur === undefined &&
          typeof existingData?.bgBlur === 'number' &&
          (existingData.bgBlur > 50 || existingData.bgBlur < 0)
        ) {
          writePayload.bgBlur = normalizeBgBlur(existingData.bgBlur, 4);
        }
      }

      txn.set(docRef, writePayload, { merge: true });
    });
  } catch (error) {
    if (error instanceof PayloadValidationError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

// 6. Credit Cards Synchronization with Order and Optimistic Concurrency
export const subscribeUserCards = (
  userId: string,
  callback: (cards: CreditCard[]) => void,
  onError?: (errInfo: FirestoreErrorInfo & { code: string }, rawError: unknown) => void
) => {
  const path = `users/${userId}/cards`;
  return onSnapshot(
    collection(db, 'users', userId, 'cards'),
    (snapshot) => {
      const cards: CreditCard[] = [];
      snapshot.forEach((d) => {
        const item = d.data() as any;
        cards.push({
          id: item.id || d.id,
          name: item.name,
          bank: item.bank,
          last4: item.last4 || '',
          creditLimit: item.creditLimit || 0,
          billingCutoffDay: Number(item.billingCutoffDay),
          paymentDueDay: Number(item.paymentDueDay),
          colorGradient: item.colorGradient || '',
          accentColor: item.accentColor || '',
          cardType: item.cardType,
          status: item.status || 'active',
          orderIndex: item.orderIndex !== undefined ? Number(item.orderIndex) : undefined,
          version: typeof item.version === 'number' ? item.version : 1,
          updatedAt: item.updatedAt?.toDate ? item.updatedAt.toDate().toISOString() : item.updatedAt || undefined,
        });
      });
      // Sort by orderIndex so order is strictly maintained across devices
      cards.sort((a, b) => {
        const orderA = a.orderIndex !== undefined ? a.orderIndex : 9999;
        const orderB = b.orderIndex !== undefined ? b.orderIndex : 9999;
        return orderA - orderB;
      });
      callback(cards);
    },
    (error) => {
      const errInfo = buildAndLogFirestoreError(error, OperationType.LIST, path);
      if (onError) {
        onError(errInfo, error);
      }
    }
  );
};

export const saveUserCardToFirestore = async (
  userId: string,
  card: CreditCard,
  expectedVersion?: number
): Promise<{ success: boolean; version: number }> => {
  const path = `users/${userId}/cards/${card.id}`;
  const { payload: sanitizedCard } = sanitizeCreditCardPayload(userId, card);

  try {
    const docRef = doc(db, 'users', userId, 'cards', card.id);
    let newVersion = 1;

    await runTransaction(db, async (txn) => {
      const existingSnap = await txn.get(docRef);
      if (existingSnap.exists()) {
        const existingData = existingSnap.data();
        const currentVer = typeof existingData.version === 'number' ? existingData.version : 1;
        // Optimistic concurrency check: If server version is greater than client's expected version
        if (expectedVersion !== undefined && currentVer > expectedVersion) {
          const conflictErr = new Error(`CONFLICT_DETECTED: Card "${card.name}" was modified by another session (v${currentVer} > v${expectedVersion})`);
          (conflictErr as any).code = 'DATA_CONFLICT';
          (conflictErr as any).serverData = existingData;
          throw conflictErr;
        }
        newVersion = currentVer + 1;
      } else {
        newVersion = 1;
      }

      const payload: Record<string, any> = {
        ...sanitizedCard,
        version: newVersion,
        updatedAt: serverTimestamp(),
      };
      if (!existingSnap.exists()) {
        payload.createdAt = serverTimestamp();
      }

      txn.set(docRef, payload, { merge: true });
    });

    return { success: true, version: newVersion };
  } catch (error: any) {
    if (error?.code === 'DATA_CONFLICT' || error instanceof PayloadValidationError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

export const saveCardOrderToFirestore = async (
  userId: string,
  cards: CreditCard[]
) => {
  const path = `users/${userId}/cards`;
  const sanitizedCards = cards.map((card, index) =>
    sanitizeCreditCardPayload(userId, { ...card, orderIndex: index }).payload
  );

  try {
    const batch = writeBatch(db);
    sanitizedCards.forEach((sanitizedCard) => {
      const cardRef = doc(db, 'users', userId, 'cards', sanitizedCard.id);
      batch.set(
        cardRef,
        {
          ...sanitizedCard,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    });
    await batch.commit();
  } catch (error) {
    if (error instanceof PayloadValidationError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

export const deleteUserCardFromFirestore = async (userId: string, cardId: string) => {
  const path = `users/${userId}/cards/${cardId}`;
  if (!isValidFirestoreId(userId) || !isValidFirestoreId(cardId)) {
    throw new PayloadValidationError('รหัสบัตรเครดิตหรือ UID ไม่ถูกต้องสำหรับการลบ', {
      entityType: 'card',
      field: 'id',
      path,
    });
  }
  try {
    await deleteDoc(doc(db, 'users', userId, 'cards', cardId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

// 7. Transactions Synchronization with Optimistic Concurrency
export const subscribeUserTransactions = (
  userId: string,
  callback: (transactions: Transaction[]) => void,
  onError?: (errInfo: FirestoreErrorInfo & { code: string }, rawError: unknown) => void
) => {
  const path = `users/${userId}/transactions`;
  return onSnapshot(
    collection(db, 'users', userId, 'transactions'),
    (snapshot) => {
      const txs: Transaction[] = [];
      snapshot.forEach((d) => {
        const item = d.data() as any;
        txs.push({
          id: item.id || d.id,
          cardId: item.cardId,
          date: item.date,
          title: item.title,
          category: item.category,
          amount: Number(item.amount),
          billingCycleMonth: item.billingCycleMonth,
          isInstallment: !!item.isInstallment,
          totalInstallments: item.totalInstallments ? Number(item.totalInstallments) : undefined,
          currentInstallment: item.currentInstallment ? Number(item.currentInstallment) : undefined,
          monthlyInstallmentAmount: item.monthlyInstallmentAmount
            ? Number(item.monthlyInstallmentAmount)
            : undefined,
          installmentGroupId: item.installmentGroupId,
          note: item.note || '',
          tags: item.tags || [],
          isPaid: !!item.isPaid,
          paidDate: item.paidDate || undefined,
          version: typeof item.version === 'number' ? item.version : 1,
          createdAt: item.createdAt?.toDate ? item.createdAt.toDate().toISOString() : item.createdAt || new Date().toISOString(),
          updatedAt: item.updatedAt?.toDate ? item.updatedAt.toDate().toISOString() : item.updatedAt || undefined,
        });
      });
      callback(txs);
    },
    (error) => {
      const errInfo = buildAndLogFirestoreError(error, OperationType.LIST, path);
      if (onError) {
        onError(errInfo, error);
      }
    }
  );
};

export const saveUserTransactionToFirestore = async (
  userId: string,
  tx: Transaction,
  expectedVersion?: number
): Promise<{ success: boolean; version: number }> => {
  const path = `users/${userId}/transactions/${tx.id}`;
  // Pre-validate user input strictly before starting network transaction
  sanitizeTransactionPayload(userId, tx, tx.id);

  try {
    const docRef = doc(db, 'users', userId, 'transactions', tx.id);
    let newVersion = 1;

    await runTransaction(db, async (txn) => {
      const existingSnap = await txn.get(docRef);
      const isExistingDoc = existingSnap.exists();

      if (isExistingDoc) {
        const existingData = existingSnap.data();
        const currentVer = typeof existingData.version === 'number' ? existingData.version : 1;
        // Optimistic concurrency check
        if (expectedVersion !== undefined && currentVer > expectedVersion) {
          const conflictErr = new Error(`CONFLICT_DETECTED: Transaction "${tx.title}" was modified by another session (v${currentVer} > v${expectedVersion})`);
          (conflictErr as any).code = 'DATA_CONFLICT';
          (conflictErr as any).serverData = existingData;
          throw conflictErr;
        }
        newVersion = currentVer + 1;
      } else {
        newVersion = 1;
      }

      const { payload: sanitizedTx } = sanitizeTransactionPayload(userId, tx, tx.id, { isExistingDoc });
      const payload: Record<string, any> = {
        ...sanitizedTx,
        version: newVersion,
        updatedAt: serverTimestamp(),
      };

      if (!isExistingDoc) {
        payload.createdAt = serverTimestamp();
      }

      txn.set(docRef, payload, { merge: true });
    });

    return { success: true, version: newVersion };
  } catch (error: any) {
    if (error?.code === 'DATA_CONFLICT' || error instanceof PayloadValidationError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

export const saveBatchTransactionsToFirestore = async (
  userId: string,
  transactions: Transaction[]
): Promise<{ success: boolean; updatedCount: number }> => {
  if (transactions.length === 0) return { success: true, updatedCount: 0 };

  // 1. Strict UID Validation
  if (!userId || typeof userId !== 'string' || userId.trim() === '') {
    throw new Error('Unauthorized: Missing or invalid UID for batch update');
  }
  if (auth.currentUser && auth.currentUser.uid !== userId) {
    throw new Error(`Unauthorized: UID mismatch (expected ${auth.currentUser.uid}, got ${userId})`);
  }

  // 2. Pre-validate every payload before transaction
  transactions.forEach((tx) => {
    sanitizeTransactionPayload(userId, tx, tx.id);
  });

  const path = `users/${userId}/transactions`;

  try {
    // 3. Execute under Firestore runTransaction to ensure atomic OCC version check and commit
    await runTransaction(db, async (txn) => {
      // Step A: Read Phase - Read all documents and verify optimistic concurrency versions
      const planOperations: {
        docRef: any;
        tx: Transaction;
        newVersion: number;
        existingData: any;
      }[] = [];

      for (const tx of transactions) {
        const docRef = doc(db, 'users', userId, 'transactions', tx.id);
        const snap = await txn.get(docRef);

        let newVersion = 1;
        let existingData: any = null;

        if (snap.exists()) {
          existingData = snap.data();
          const currentVer = typeof existingData.version === 'number' ? existingData.version : 1;
          const expectedVer = tx.version !== undefined ? tx.version : 1;

          // Optimistic Concurrency Check: If current server version is greater than base version, conflict!
          if (currentVer > expectedVer) {
            const conflictErr = new Error(
              `DATA_CONFLICT: Transaction "${tx.title}" (งวดที่ ${tx.currentInstallment || 1}) was modified by another session (v${currentVer} > v${expectedVer})`
            );
            (conflictErr as any).code = 'DATA_CONFLICT';
            (conflictErr as any).conflictingTxId = tx.id;
            (conflictErr as any).serverData = existingData;
            (conflictErr as any).localData = tx;
            throw conflictErr;
          }
          newVersion = currentVer + 1;
        } else {
          newVersion = 1;
        }

        planOperations.push({ docRef, tx, newVersion, existingData });
      }

      // Step B: Write Phase - All OCC checks succeeded; write all items atomically!
      for (const { docRef, tx, newVersion, existingData } of planOperations) {
        const { payload: sanitizedTx } = sanitizeTransactionPayload(userId, tx, tx.id, {
          isExistingDoc: Boolean(existingData),
        });
        const payload: Record<string, any> = {
          ...sanitizedTx,
          version: newVersion,
          updatedAt: serverTimestamp(),
        };
        if (!existingData) {
          payload.createdAt = serverTimestamp();
        }

        txn.set(docRef, payload, { merge: true });
      }
    });

    return { success: true, updatedCount: transactions.length };
  } catch (error: any) {
    if (error?.code === 'DATA_CONFLICT' || error instanceof PayloadValidationError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

export const deleteUserTransactionFromFirestore = async (
  userId: string,
  transactionId: string
) => {
  const path = `users/${userId}/transactions/${transactionId}`;
  if (!isValidFirestoreId(userId) || !isValidFirestoreId(transactionId)) {
    throw new PayloadValidationError('รหัสรายการหรือ UID ไม่ถูกต้องสำหรับการลบ', {
      entityType: 'transaction',
      field: 'id',
      path,
    });
  }
  try {
    await deleteDoc(doc(db, 'users', userId, 'transactions', transactionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

// 8. Robust Initial Migration conforming to Task 1 & Task 3
export interface MigrationResult {
  status: 'already_migrated' | 'migrated_real_data' | 'initialized_empty';
  cloudCardCount: number;
  cloudTxCount: number;
}

export const checkAndMigrateUserData = async (
  userId: string,
  localCards: CreditCard[],
  localTransactions: Transaction[],
  localPreferences: Partial<UserPreferencesPayload>,
  hasRealLocalData: boolean
): Promise<MigrationResult> => {
  const userRef = doc(db, 'users', userId);
  const cardsCol = collection(db, 'users', userId, 'cards');
  const txsCol = collection(db, 'users', userId, 'transactions');

  // 1. Fetch current status from Cloud
  const [userSnap, cardsSnap, txsSnap] = await Promise.all([
    getDoc(userRef),
    getDocs(cardsCol),
    getDocs(txsCol),
  ]);

  const existingProfileData = userSnap.exists() ? (userSnap.data() as Record<string, any>) : null;
  const isCloudMigrated = Boolean(existingProfileData?.isMigrated === true);
  const hasCloudCards = !cardsSnap.empty;
  const hasCloudTxs = !txsSnap.empty;

  // If Cloud is already migrated or already has data, Cloud is authoritative
  if (isCloudMigrated || hasCloudCards || hasCloudTxs) {
    if (!isCloudMigrated) {
      const legacyFix: Record<string, any> = {
        userId,
        isMigrated: true,
        migrationVersion: 1,
        migratedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (!existingProfileData) {
        legacyFix.createdAt = serverTimestamp();
      } else if (
        typeof existingProfileData.bgOpacity === 'number' &&
        (existingProfileData.bgOpacity > 1 || existingProfileData.bgOpacity < 0)
      ) {
        legacyFix.bgOpacity = normalizeBgOpacity(existingProfileData.bgOpacity, 0.7);
      }
      await setDoc(userRef, legacyFix, { merge: true });
    } else if (existingProfileData) {
      await migrateLegacyProfileFieldsIfNeeded(userId, existingProfileData);
    }
    return {
      status: 'already_migrated',
      cloudCardCount: cardsSnap.size,
      cloudTxCount: txsSnap.size,
    };
  }

  const { payload: sanitizedPrefs } = sanitizeUserProfilePayload(
    userId,
    {
      brandName: localPreferences.brandName || 'CardPulse',
      brandLogo: localPreferences.brandLogo || null,
      brandTagline: localPreferences.brandTagline || 'ระบบติดตามและจัดการค่าบัตรเครดิต',
      bgImage: localPreferences.bgImage || null,
      bgOpacity: localPreferences.bgOpacity !== undefined ? localPreferences.bgOpacity : 0.7,
      bgBlur: localPreferences.bgBlur !== undefined ? localPreferences.bgBlur : 4,
      bgPosition: localPreferences.bgPosition || null,
    },
    { isCreate: true }
  );

  // 2. Cloud is empty and not migrated yet
  if (hasRealLocalData && localCards.length > 0) {
    // Write cards batch
    const cardBatch = writeBatch(db);
    localCards.forEach((c, idx) => {
      const cRef = doc(db, 'users', userId, 'cards', c.id);
      const { payload: sanitizedCard } = sanitizeCreditCardPayload(userId, {
        ...c,
        orderIndex: c.orderIndex !== undefined ? c.orderIndex : idx,
      });
      cardBatch.set(cRef, {
        ...sanitizedCard,
        version: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await cardBatch.commit();

    // Write transactions in batches
    const chunkSize = 400;
    for (let i = 0; i < localTransactions.length; i += chunkSize) {
      const chunk = localTransactions.slice(i, i + chunkSize);
      const txBatch = writeBatch(db);
      chunk.forEach((t) => {
        const tRef = doc(db, 'users', userId, 'transactions', t.id);
        const { payload: sanitizedTx } = sanitizeTransactionPayload(userId, t, t.id);
        txBatch.set(
          tRef,
          {
            ...sanitizedTx,
            version: 1,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      });
      await txBatch.commit();
    }

    // Set User Document with isMigrated = true ONLY AFTER all subcollections successfully commit
    await setDoc(
      userRef,
      {
        ...sanitizedPrefs,
        userId,
        isMigrated: true,
        migrationVersion: 1,
        migratedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        ...(existingProfileData ? {} : { createdAt: serverTimestamp() }),
      },
      { merge: true }
    );

    return {
      status: 'migrated_real_data',
      cloudCardCount: localCards.length,
      cloudTxCount: localTransactions.length,
    };
  } else {
    // Local has only default demo data or empty -> Do NOT push demo data to cloud!
    // Initialize cloud with empty collections and mark isMigrated: true
    await setDoc(
      userRef,
      {
        ...sanitizedPrefs,
        userId,
        isMigrated: true,
        migrationVersion: 1,
        migratedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        ...(existingProfileData ? {} : { createdAt: serverTimestamp() }),
      },
      { merge: true }
    );

    return {
      status: 'initialized_empty',
      cloudCardCount: 0,
      cloudTxCount: 0,
    };
  }
};

/**
 * Production Clean Start:
 * Safely purges only the specified user's cards and transactions from Cloud Firestore
 * and resets their preferences to clean defaults.
 */
export const cleanStartUserCloudData = async (
  userId: string
): Promise<{ deletedCards: number; deletedTxs: number }> => {
  const cardsCol = collection(db, 'users', userId, 'cards');
  const txsCol = collection(db, 'users', userId, 'transactions');
  const userRef = doc(db, 'users', userId);

  const [cardsSnap, txsSnap] = await Promise.all([
    getDocs(cardsCol),
    getDocs(txsCol),
  ]);

  // Batch delete cards in chunks of 400
  const cardBatches: Promise<void>[] = [];
  const cardDocs = cardsSnap.docs;
  for (let i = 0; i < cardDocs.length; i += 400) {
    const batch = writeBatch(db);
    cardDocs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
    cardBatches.push(batch.commit());
  }
  await Promise.all(cardBatches);

  // Batch delete transactions in chunks of 400
  const txBatches: Promise<void>[] = [];
  const txDocs = txsSnap.docs;
  for (let i = 0; i < txDocs.length; i += 400) {
    const batch = writeBatch(db);
    txDocs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
    txBatches.push(batch.commit());
  }
  await Promise.all(txBatches);

  // Reset user document to clean production defaults while preserving createdAt rules invariant
  await setDoc(
    userRef,
    {
      userId,
      isMigrated: true,
      migrationVersion: 1,
      migratedAt: serverTimestamp(),
      brandName: 'CardPulse',
      brandTagline: 'ระบบติดตามและจัดการค่าบัตรเครดิต',
      brandLogo: null,
      bgImage: null,
      bgOpacity: 0.7,
      bgBlur: 4,
      bgPosition: null,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  return { deletedCards: cardDocs.length, deletedTxs: txDocs.length };
};

