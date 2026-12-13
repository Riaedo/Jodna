import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import {
  auth,
  googleProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  User,
  detectBrowserEnv,
  firebaseAppConfig,
  getAuthErrorMessage,
  isRedirectLoginPending,
  setRedirectLoginFlag,
  clearRedirectLoginFlag,
  logAuthDiagnostic,
  getSystemDiagnosticSummary,
  maskEmail,
  testConnection,
} from '../services/firebase';

export type SyncStatus = 'synced' | 'saving' | 'pending' | 'offline' | 'error' | 'local';

export interface AuthErrorInfo {
  code: string;
  message: string;
  domain?: string;
  solution?: string;
  inAppBrowserName?: string;
}

export interface AuthContextType {
  user: User | null;
  loading: boolean;
  syncStatus: SyncStatus;
  syncErrorDetail: string | null;
  pendingSyncCount: number;
  authError: AuthErrorInfo | null;
  setSyncStatus: (status: SyncStatus) => void;
  setSyncErrorDetail: (detail: string | null) => void;
  setPendingSyncCount: (count: number) => void;
  registerRetrySync: (handler: (() => void) | null) => void;
  triggerRetrySync: () => void;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  syncStatus: 'local',
  syncErrorDetail: null,
  pendingSyncCount: 0,
  authError: null,
  setSyncStatus: () => {},
  setSyncErrorDetail: () => {},
  setPendingSyncCount: () => {},
  registerRetrySync: () => {},
  triggerRetrySync: () => {},
  clearAuthError: () => {},
  signInWithGoogle: async () => {},
  logout: async () => {},
});

export function parseAuthError(err: any): AuthErrorInfo {
  const code = err?.code || 'auth/unknown-error';
  const currentDomain = typeof window !== 'undefined' ? window.location.hostname : '';
  const env = detectBrowserEnv();
  let message = err?.message || getAuthErrorMessage(err) || 'เกิดข้อผิดพลาดในการเข้าสู่ระบบ';
  let solution = '';

  if (code === 'auth/unauthorized-domain') {
    message = `โดเมน "${currentDomain}" ยังไม่ได้ถูกเพิ่มใน Authorized Domains ของ Firebase (Project: ${firebaseAppConfig.projectId})`;
    solution = `กรุณาเพิ่มโดเมน "${currentDomain}" ใน Firebase Console -> Authentication -> Settings -> Authorized Domains`;
  } else if (code === 'auth/popup-closed-by-user') {
    message = 'หน้าต่าง Popup เข้าสู่ระบบถูกปิดลงก่อนทำรายการเสร็จ';
    solution = 'สามารถลองกดเข้าสู่ระบบอีกครั้ง หรือเลือกวิธี "เปลี่ยนหน้าเว็บ (Redirect)" เพื่อความเสถียรยิ่งขึ้น';
  } else if (code === 'auth/popup-blocked') {
    message = 'เบราว์เซอร์บล็อกหน้าต่าง Popup เข้าสู่ระบบ';
    solution = 'กรุณาอนุญาต Pop-up ในเบราว์เซอร์ หรือกดใช้วิธี "เปลี่ยนหน้าเว็บ (Redirect)"';
  } else if (code === 'auth/cancelled-popup-request') {
    message = 'มีคำขอเข้าสู่ระบบซ้ำซ้อนหรือถูกยกเลิก';
    solution = 'กรุณารอสักครู่แล้วลองใหม่อีกครั้ง';
  } else if (code === 'auth/disallowed_useragent') {
    message = `ตรวจพบการใช้งานผ่าน ${env.inAppBrowserName || 'In-app'} Browser ซึ่ง Google ไม่อนุญาตให้ล็อกอินเพื่อความปลอดภัย`;
    solution = 'กรุณากดเมนู (•••) แล้วเลือก "เปิดใน Safari" หรือ "เปิดใน Chrome"';
  } else if (code === 'auth/operation-not-allowed') {
    message = getAuthErrorMessage(err);
    solution = 'เปิดใช้งาน Google Provider ใน Firebase Console -> Authentication -> Sign-in method';
  } else if (code === 'auth/network-request-failed') {
    message = getAuthErrorMessage(err);
    solution = 'ตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่อีกครั้ง';
  } else if (code === 'auth/configuration-not-found') {
    message = getAuthErrorMessage(err);
    solution = `ตรวจสอบ Authorized domains ใน Firebase Console (Project: ${firebaseAppConfig.projectId})`;
  } else if (code === 'auth/user-disabled') {
    message = getAuthErrorMessage(err);
    solution = 'โปรดติดต่อผู้ดูแลระบบ';
  }

  return {
    code,
    message,
    domain: currentDomain,
    solution,
    inAppBrowserName: code === 'auth/disallowed_useragent' ? env.inAppBrowserName : undefined,
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local');
  const [syncErrorDetail, setSyncErrorDetail] = useState<string | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [authError, setAuthError] = useState<AuthErrorInfo | null>(null);

  // Concurrency mutex to prevent duplicate rapid sign-in clicks / race conditions
  const isLoginInProgressRef = useRef<boolean>(false);
  const retrySyncHandlerRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let isMounted = true;
    let authSettled = false;
    let redirectSettled = false;
    const pending = isRedirectLoginPending();

    const maybeFinishLoading = () => {
      if (isMounted && authSettled && redirectSettled) {
        setLoading(false);
      }
    };

    if (pending) {
      logAuthDiagnostic('Redirect Returned', {
        pending: true,
        currentOrigin: typeof window !== 'undefined' ? window.location.origin : '',
        currentHref: typeof window !== 'undefined' ? window.location.href : '',
      });
    }

    // 1. Process result from redirect login on page mount (with authStateReady + 8s timeout safeguard)
    const resolveRedirect = async () => {
      try {
        if (typeof (auth as any).authStateReady === 'function') {
          try {
            await Promise.race([
              (auth as any).authStateReady(),
              new Promise((resolve) => setTimeout(resolve, 4000)),
            ]);
          } catch (readyErr) {
            console.warn('authStateReady notice:', readyErr);
          }
        }

        const result = await Promise.race([
          getRedirectResult(auth),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
        ]);

        if (!isMounted) return;

        if (result?.user) {
          clearRedirectLoginFlag();
          isLoginInProgressRef.current = false;
          setUser(result.user);
          setAuthError(null);
          logAuthDiagnostic('Redirect Result Received', {
            resolvedVia: 'getRedirectResult',
            uid: result.user.uid,
            email: maskEmail(result.user.email),
          });
          logAuthDiagnostic('User UID Confirmed', {
            uid: result.user.uid,
            email: maskEmail(result.user.email),
            flow: 'Redirect',
          });
        } else if (pending) {
          clearRedirectLoginFlag();
          isLoginInProgressRef.current = false;
          const lateUser = auth.currentUser as User | null;
          if (lateUser) {
            setUser(lateUser);
            logAuthDiagnostic('Redirect Result Received', {
              resolvedVia: 'auth.currentUserAfterRace',
              uid: lateUser.uid,
              email: maskEmail(lateUser.email),
            });
          } else {
            logAuthDiagnostic('Redirect Result Received', {
              hasUser: false,
              pendingWasSet: true,
            });
          }
        }
      } catch (error: any) {
        clearRedirectLoginFlag();
        isLoginInProgressRef.current = false;
        logAuthDiagnostic('Auth Error Code', {
          source: 'getRedirectResult',
          code: error?.code,
          message: error?.message,
        });
        console.error('Redirect sign-in error:', error);
        if (isMounted) {
          setAuthError(parseAuthError(error));
          setSyncStatus('error');
        }
      } finally {
        redirectSettled = true;
        maybeFinishLoading();
      }
    };

    resolveRedirect();

    // 2. Auth state observer (Single Source of Truth)
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (!isMounted) return;
      logAuthDiagnostic('Auth State Changed', {
        hasUser: !!currentUser,
        uid: currentUser?.uid,
        email: maskEmail(currentUser?.email),
      });

      setUser(currentUser);
      if (currentUser) {
        clearRedirectLoginFlag();
        isLoginInProgressRef.current = false;
        setAuthError(null);
        setSyncErrorDetail(null);
        logAuthDiagnostic('User UID Confirmed', {
          uid: currentUser.uid,
          email: maskEmail(currentUser.email),
        });
        console.log('[CardPulse System Diagnostics]', getSystemDiagnosticSummary(currentUser));
        testConnection();
      } else {
        setSyncErrorDetail(null);
        setPendingSyncCount(0);
        setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'local');
      }

      authSettled = true;
      // Release loading immediately if user is already resolved or redirect check settled
      if (currentUser || redirectSettled) {
        setLoading(false);
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
    if (!auth.currentUser) {
      setSyncErrorDetail(null);
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'local');
    }
  }, []);

  const registerRetrySync = useCallback((handler: (() => void) | null) => {
    retrySyncHandlerRef.current = handler;
  }, []);

  const triggerRetrySync = useCallback(() => {
    if (retrySyncHandlerRef.current) {
      retrySyncHandlerRef.current();
    }
  }, []);

  const assertSupportedBrowser = useCallback(() => {
    const env = detectBrowserEnv();
    if (env.isInAppBrowser) {
      const err: any = new Error(
        `ตรวจพบการใช้งานผ่าน ${env.inAppBrowserName || 'In-app'} Browser ซึ่ง Google ไม่อนุญาตให้ล็อกอินเพื่อความปลอดภัย โปรดเปิดด้วย Safari หรือ Chrome`
      );
      err.code = 'auth/disallowed_useragent';
      logAuthDiagnostic('Auth Error Code', {
        code: 'auth/disallowed_useragent',
        inAppBrowserName: env.inAppBrowserName,
      });
      setAuthError(parseAuthError(err));
      throw err;
    }
  }, []);

  // Unified Smart Google Sign-In:
  // 1. Calls signInWithPopup synchronously inside the user gesture (desktop, mobile & iOS PWA)
  // 2. Falls back automatically to signInWithRedirect if popup is blocked or unsupported
  // 3. Silently resets loading state if the user closes/cancels the popup
  const signInWithGoogle = useCallback(async () => {
    if (isLoginInProgressRef.current) {
      logAuthDiagnostic('Login Started', { status: 'rejected_already_in_progress' });
      return;
    }

    setAuthError(null);
    const env = detectBrowserEnv();

    logAuthDiagnostic('Login Started', {
      platform: env.isIOS ? 'iOS' : env.isAndroid ? 'Android' : 'Desktop',
      isInAppBrowser: env.isInAppBrowser,
      inAppBrowserName: env.inAppBrowserName,
      flow: 'UnifiedPopupWithRedirectFallback',
      currentOrigin: typeof window !== 'undefined' ? window.location.origin : '',
    });

    assertSupportedBrowser();

    isLoginInProgressRef.current = true;
    let redirectInitiated = false;
    setSyncStatus('saving');

    try {
      const res = await signInWithPopup(auth, googleProvider);
      if (res.user) {
        logAuthDiagnostic('User UID Confirmed', {
          uid: res.user.uid,
          email: maskEmail(res.user.email),
          flow: 'Popup',
        });
      }
    } catch (popupErr: any) {
      const code = popupErr?.code || '';

      // User intentionally closed or cancelled the popup -> silently reset state without error or redirect
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        logAuthDiagnostic('Auth Error Code', {
          code,
          action: 'silent_cancel_reset',
        });
        setAuthError(null);
        if (!auth.currentUser) {
          setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'local');
        }
        return;
      }

      // Popup blocked or unsupported environment -> automatically fall back to signInWithRedirect
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        logAuthDiagnostic('Auth Error Code', {
          code,
          fallback: 'signInWithRedirect',
        });
        try {
          setRedirectLoginFlag();
          redirectInitiated = true;
          logAuthDiagnostic('Redirect Initiated', {
            provider: 'google.com',
            reason: code,
            currentOrigin: typeof window !== 'undefined' ? window.location.origin : '',
            currentPath: typeof window !== 'undefined' ? window.location.pathname : '',
          });
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr: any) {
          redirectInitiated = false;
          clearRedirectLoginFlag();
          logAuthDiagnostic('Auth Error Code', {
            source: 'signInWithRedirect_fallback',
            code: redirectErr?.code,
            message: redirectErr?.message,
          });
          console.error('signInWithRedirect fallback failed:', redirectErr);
          const parsed = parseAuthError(redirectErr);
          setAuthError(parsed);
          setSyncErrorDetail(parsed.message);
          setSyncStatus('error');
          throw redirectErr;
        }
      }

      // Genuine auth error (e.g. unauthorized-domain, network-request-failed)
      logAuthDiagnostic('Auth Error Code', {
        source: 'signInWithPopup',
        code,
        message: popupErr?.message,
      });
      console.error('signInWithGoogle failed:', popupErr);
      const parsed = parseAuthError(popupErr);
      setAuthError(parsed);
      setSyncErrorDetail(parsed.message);
      setSyncStatus('error');
      throw popupErr;
    } finally {
      if (!redirectInitiated) {
        isLoginInProgressRef.current = false;
      }
    }
  }, [assertSupportedBrowser]);

  const logout = useCallback(async () => {
    try {
      isLoginInProgressRef.current = false;
      clearRedirectLoginFlag();
      logAuthDiagnostic('Auth State Changed', { action: 'logout' });
      await signOut(auth);
      setUser(null);
      setAuthError(null);
      setSyncErrorDetail(null);
      setPendingSyncCount(0);
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'local');
    } catch (error) {
      console.error('Sign out failed:', error);
      throw error;
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        syncStatus,
        syncErrorDetail,
        pendingSyncCount,
        authError,
        setSyncStatus,
        setSyncErrorDetail,
        setPendingSyncCount,
        registerRetrySync,
        triggerRetrySync,
        clearAuthError,
        signInWithGoogle,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
