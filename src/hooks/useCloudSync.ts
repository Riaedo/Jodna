import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { User } from 'firebase/auth';
import { CreditCard, Transaction } from '../types';
import { INITIAL_DEMO_CARDS } from '../utils/cardUtils';
import type { BackgroundPosition } from '../components/BackgroundModal';
import { SyncState } from '../components/Header';
import { useAuth } from '../context/AuthContext';
import {
  logAuthDiagnostic,
  getAuthErrorMessage,
  subscribeUserCards,
  subscribeUserTransactions,
  subscribeUserProfile,
  saveUserProfileToFirestore,
  migrateLegacyProfileFieldsIfNeeded,
  checkAndMigrateUserData,
  cleanStartUserCloudData,
} from '../services/firebase';
import {
  PayloadValidationError,
  sanitizeUserProfilePayload,
  normalizeBgOpacity,
  normalizeBgBlur,
} from '../services/firestoreSanitizer';
import {
  enqueueOperation,
  processSyncQueue,
  subscribeSyncQueue,
  resolveConflict,
  clearSyncQueue,
  loadSyncQueue,
  getSyncQueueErrorSummary,
  SyncOperation,
  SyncStats,
} from '../services/syncQueue';
import {
  STORAGE_KEY_CARDS,
  STORAGE_KEY_TXS,
  STORAGE_KEY_BG_IMAGE,
  STORAGE_KEY_BG_OPACITY,
  STORAGE_KEY_BG_BLUR,
  STORAGE_KEY_BG_POSITION,
  STORAGE_KEY_BRAND_NAME,
  STORAGE_KEY_BRAND_LOGO,
  STORAGE_KEY_BRAND_TAGLINE,
  STORAGE_KEY_PRODUCTION_CLEAN,
  ConfirmDialogState,
  ensureProductionCleanStartPurge,
} from './storageKeys';

ensureProductionCleanStartPurge();

export interface UseCloudSyncOptions {
  showToast: (msg: string) => void;
}

export interface CloudSyncReturn {
  currentUser: User | null;
  isAuthLoading: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  setIsSyncing: React.Dispatch<React.SetStateAction<boolean>>;
  isCloudDataReady: boolean;
  setIsCloudDataReady: React.Dispatch<React.SetStateAction<boolean>>;
  cloudError: string | null;
  setCloudError: React.Dispatch<React.SetStateAction<string | null>>;
  syncState: SyncState;
  syncStats: SyncStats;
  conflicts: SyncOperation[];
  isConflictModalOpen: boolean;
  setIsConflictModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  handleTriggerSync: () => Promise<void>;
  handleResolveConflict: (opId: string, resolution: 'keep_local' | 'keep_server') => Promise<void>;
  handleLogin: () => Promise<void>;
  handleLogout: () => Promise<void>;
  brandName: string;
  setBrandName: React.Dispatch<React.SetStateAction<string>>;
  brandLogo: string | null;
  setBrandLogo: React.Dispatch<React.SetStateAction<string | null>>;
  brandTagline: string;
  setBrandTagline: React.Dispatch<React.SetStateAction<string>>;
  bgImage: string | null;
  setBgImage: React.Dispatch<React.SetStateAction<string | null>>;
  bgOpacity: number;
  setBgOpacity: React.Dispatch<React.SetStateAction<number>>;
  bgBlur: number;
  setBgBlur: React.Dispatch<React.SetStateAction<number>>;
  bgPosition: BackgroundPosition | null;
  setBgPosition: React.Dispatch<React.SetStateAction<BackgroundPosition | null>>;
  handleSaveBackground: (
    newBg: string | null,
    newOpacity: number,
    newBlur: number,
    newPosition?: BackgroundPosition | null
  ) => void;
  handleSaveBrand: (newName: string, newLogo: string | null, newTagline: string) => void;
}

export const useCloudSync = ({ showToast }: UseCloudSyncOptions): CloudSyncReturn => {
  // Firebase Auth (Single Source of Truth via AuthContext)
  const {
    user: currentUser,
    loading: isAuthLoading,
    setSyncStatus,
    setSyncErrorDetail,
    setPendingSyncCount,
    registerRetrySync,
    signInWithGoogle,
    logout,
  } = useAuth();

  const prevUserUidRef = useRef<string | null>(null);

  // Cloud & Sync state
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isCloudDataReady, setIsCloudDataReady] = useState<boolean>(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  // Offline & Network Detection state
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncStats, setSyncStats] = useState<SyncStats>({
    pendingCount: 0,
    conflictCount: 0,
    failedCount: 0,
    isProcessing: false,
  });
  const [conflicts, setConflicts] = useState<SyncOperation[]>([]);
  const [isConflictModalOpen, setIsConflictModalOpen] = useState<boolean>(false);

  // Background Customization State (Stored in localStorage & synced to profile)
  const [bgImage, setBgImage] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_BG_IMAGE) || null;
    } catch {
      return null;
    }
  });
  const [bgOpacity, setBgOpacity] = useState<number>(() => {
    try {
      const val = localStorage.getItem(STORAGE_KEY_BG_OPACITY);
      if (val === null) return 0.7;
      const normalized = normalizeBgOpacity(val, 0.7);
      if (String(normalized) !== val) {
        try {
          localStorage.setItem(STORAGE_KEY_BG_OPACITY, String(normalized));
        } catch {}
      }
      return normalized;
    } catch {
      return 0.7;
    }
  });
  const [bgBlur, setBgBlur] = useState<number>(() => {
    try {
      const val = localStorage.getItem(STORAGE_KEY_BG_BLUR);
      return val !== null ? normalizeBgBlur(val, 4) : 4;
    } catch {
      return 4;
    }
  });
  const [bgPosition, setBgPosition] = useState<BackgroundPosition | null>(() => {
    try {
      const val = localStorage.getItem(STORAGE_KEY_BG_POSITION);
      return val ? JSON.parse(val) : null;
    } catch {
      return null;
    }
  });

  // Brand customization state
  const [brandName, setBrandName] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_BRAND_NAME) || 'CardPulse';
    } catch {
      return 'CardPulse';
    }
  });
  const [brandLogo, setBrandLogo] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_BRAND_LOGO) || null;
    } catch {
      return null;
    }
  });
  const [brandTagline, setBrandTagline] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_BRAND_TAGLINE) || 'ระบบติดตามและจัดการค่าบัตรเครดิต';
    } catch {
      return 'ระบบติดตามและจัดการค่าบัตรเครดิต';
    }
  });

  // Compute discrete sync state
  const syncState = useMemo<SyncState>(() => {
    if (!isOnline) return 'pending';
    if (syncStats.isProcessing || isSyncing) return 'syncing';
    if (syncStats.conflictCount > 0) return 'conflict';
    if (syncStats.failedCount > 0 || Boolean(cloudError)) return 'failed';
    if (syncStats.pendingCount > 0) return 'pending';
    // Must never show synced before cloud confirms
    if (currentUser && isCloudDataReady) return 'synced';
    return 'pending';
  }, [isOnline, syncStats, isSyncing, cloudError, currentUser, isCloudDataReady]);

  // Reset profile & cloud flags cleanly on explicit logout
  useEffect(() => {
    if (currentUser) {
      prevUserUidRef.current = currentUser.uid;
    } else if (prevUserUidRef.current !== null) {
      prevUserUidRef.current = null;
      setIsCloudDataReady(false);
      setCloudError(null);
      setBrandName('CardPulse');
      setBrandLogo(null);
      setBrandTagline('ระบบติดตามและจัดการค่าบัตรเครดิต');
      setBgImage(null);
      setBgOpacity(0.7);
      setBgBlur(4);
      setBgPosition(null);
    }
  }, [currentUser]);

  // Bridge Jodna syncState & network state into AuthContext.syncStatus for UserAuthButton
  useEffect(() => {
    setPendingSyncCount(syncStats.pendingCount + syncStats.failedCount);

    if (!currentUser) {
      setSyncStatus(isOnline ? 'local' : 'offline');
      setSyncErrorDetail(null);
      return;
    }

    if (!isOnline) {
      setSyncStatus('offline');
      setSyncErrorDetail(null);
    } else if (syncState === 'syncing') {
      setSyncStatus('saving');
    } else if (syncState === 'conflict') {
      const summary = getSyncQueueErrorSummary(currentUser.uid);
      setSyncStatus('error');
      setSyncErrorDetail(
        summary.latestError ||
          `ตรวจพบข้อมูลขัดแย้งระหว่างเครื่องกับคลาวด์ (${syncStats.conflictCount} รายการ)`
      );
    } else if (syncState === 'failed') {
      const summary = getSyncQueueErrorSummary(currentUser.uid);
      setSyncStatus('error');
      setSyncErrorDetail(
        cloudError || summary.latestError || 'เกิดข้อผิดพลาดในการซิงก์ข้อมูลกับ Firestore'
      );
    } else if (syncState === 'synced') {
      setSyncStatus('synced');
      setSyncErrorDetail(null);
    } else {
      setSyncStatus('pending');
      setSyncErrorDetail(null);
    }
  }, [
    currentUser,
    isOnline,
    syncState,
    syncStats.pendingCount,
    syncStats.failedCount,
    syncStats.conflictCount,
    cloudError,
    setSyncStatus,
    setSyncErrorDetail,
    setPendingSyncCount,
  ]);

  // Network Status & Automatic Sync on Reconnection
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setCloudError(null);
      showToast('สัญญาณอินเทอร์เน็ตกลับมาแล้ว กำลังตรวจสอบและซิงก์ข้อมูลคลาวด์...');
      if (currentUser) {
        processSyncQueue(currentUser.uid, {
          forceRetryNow: true,
          onConflict: () => {
            setIsConflictModalOpen(true);
            showToast('ตรวจพบข้อมูลขัดแย้งกับคลาวด์ โปรดตรวจสอบ');
          },
        });
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      showToast('คุณอยู่ในโหมดออฟไลน์ ข้อมูลที่บันทึกจะถูกเก็บในเครื่องและซิงก์อัตโนมัติเมื่อออนไลน์');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const handleQuotaExceeded = () => {
      showToast('⚠️ พื้นที่จัดเก็บข้อมูลบนอุปกรณ์เต็ม ข้อมูลยังปลอดภัยในหน่วยความจำแต่ไม่สามารถบันทึกลงแคชได้');
    };
    window.addEventListener('cardpulse:storage_quota_exceeded', handleQuotaExceeded);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('cardpulse:storage_quota_exceeded', handleQuotaExceeded);
    };
  }, [currentUser, showToast]);

  // Subscribe to per-UID Offline Sync Queue
  useEffect(() => {
    if (!currentUser) {
      setSyncStats({ pendingCount: 0, conflictCount: 0, failedCount: 0, isProcessing: false });
      setConflicts([]);
      return;
    }

    const unsub = subscribeSyncQueue(currentUser.uid, (ops, stats) => {
      setSyncStats(stats);
      setConflicts(ops.filter((o) => o.status === 'conflict'));
    });

    return () => unsub();
  }, [currentUser]);

  // Auto-process pending/failed operations when online & cloud ready (with backoff timer)
  useEffect(() => {
    if (!currentUser || !isOnline || !isCloudDataReady || syncStats.isProcessing) return;
    const queue = loadSyncQueue(currentUser.uid);
    const retryable = queue.filter((op) => op.status === 'pending' || op.status === 'failed');
    if (retryable.length === 0) return;

    const now = Date.now();
    const readyNow = retryable.some((op) => !op.nextRetryAt || now >= op.nextRetryAt);

    const runSync = () => {
      processSyncQueue(currentUser.uid, {
        onConflict: () => {
          setIsConflictModalOpen(true);
          showToast('ตรวจพบข้อมูลขัดแย้งกับคลาวด์ โปรดตรวจสอบ');
        },
      });
    };

    if (readyNow) {
      runSync();
      return;
    }

    const earliestRetryAt = Math.min(
      ...retryable.map((op) => op.nextRetryAt || now + 2000)
    );
    const delay = Math.max(500, earliestRetryAt - now);
    const timer = setTimeout(runSync, delay);
    return () => clearTimeout(timer);
  }, [currentUser, isOnline, isCloudDataReady, syncStats, showToast]);

  // Manual trigger for sync
  const handleTriggerSync = useCallback(async () => {
    if (!currentUser) {
      showToast('กรุณาเข้าสู่ระบบเพื่อเชื่อมต่อคลาวด์');
      return;
    }
    if (!isOnline) {
      showToast('อุปกรณ์ยังออฟไลน์อยู่ ระบบจะซิงก์อัตโนมัติเมื่อเชื่อมต่ออินเทอร์เน็ต');
      return;
    }
    setCloudError(null);
    showToast('กำลังซิงก์ข้อมูลขึ้น Cloud Firestore...');
    const res = await processSyncQueue(currentUser.uid, {
      forceRetryNow: true,
      onConflict: () => {
        setIsConflictModalOpen(true);
      },
    });
    if (res.conflicts > 0) {
      setIsConflictModalOpen(true);
      showToast(`ตรวจพบข้อมูลขัดแย้ง ${res.conflicts} รายการ โปรดเลือกเวอร์ชันที่ต้องการเก็บไว้`);
    } else if (res.failed > 0) {
      const summary = getSyncQueueErrorSummary(currentUser.uid);
      const errText = summary.latestError || `ซิงก์ไม่สำเร็จ ${res.failed} รายการ`;
      setCloudError(errText);
      showToast(`ซิงก์ไม่สำเร็จ: ${errText}`);
    } else if (res.succeeded > 0) {
      setCloudError(null);
      showToast(`ซิงก์ข้อมูลขึ้นคลาวด์สำเร็จแล้ว (${res.succeeded} รายการ)`);
    } else {
      setCloudError(null);
      showToast('ข้อมูลทั้งหมดบนเครื่องตรงกับคลาวด์แล้ว');
    }
  }, [currentUser, isOnline, showToast]);

  useEffect(() => {
    registerRetrySync(handleTriggerSync);
    return () => registerRetrySync(null);
  }, [registerRetrySync, handleTriggerSync]);

  // Resolve Conflict handler
  const handleResolveConflict = useCallback(
    async (opId: string, resolution: 'keep_local' | 'keep_server') => {
      if (!currentUser) return;
      try {
        await resolveConflict(currentUser.uid, opId, resolution);
        showToast(
          resolution === 'keep_local'
            ? 'เลือกใช้ข้อมูลบนเครื่องและเขียนทับคลาวด์เรียบร้อยแล้ว'
            : 'เลือกใช้ข้อมูลบนคลาวด์และยกเลิกการแก้ไขบนเครื่องแล้ว'
        );
        if (conflicts.length <= 1) {
          setIsConflictModalOpen(false);
        }
      } catch (err: any) {
        showToast(err.message || 'เกิดข้อผิดพลาดในการแก้ปัญหาข้อขัดแย้ง');
      }
    },
    [currentUser, conflicts.length, showToast]
  );

  // Auth Handlers delegating directly to AuthContext
  const handleLogin = useCallback(async () => {
    try {
      await signInWithGoogle();
    } catch (err: any) {
      if (err?.message) {
        showToast(getAuthErrorMessage(err));
      }
    }
  }, [signInWithGoogle, showToast]);

  const handleLogout = useCallback(async () => {
    try {
      await logout();
      showToast('ออกจากระบบเรียบร้อยแล้ว');
    } catch (err: any) {
      showToast(err?.message || 'เกิดข้อผิดพลาดในการออกจากระบบ');
    }
  }, [logout, showToast]);

  // Handle saving background settings (stores 0..1 opacity in localStorage & Firestore)
  const handleSaveBackground = useCallback(
    (
      newBg: string | null,
      newOpacity: number,
      newBlur: number,
      newPosition?: BackgroundPosition | null
    ) => {
      const safeOpacity = normalizeBgOpacity(newOpacity, 0.7);
      const safeBlur = normalizeBgBlur(newBlur, 4);

      let bgPayload = {
        bgImage: newBg === '' ? null : newBg,
        bgOpacity: safeOpacity,
        bgBlur: safeBlur,
        bgPosition: newPosition ?? null,
      };

      try {
        const uidForValidation = currentUser?.uid || 'local_guest_user';
        const sanitizedResult = sanitizeUserProfilePayload(uidForValidation, bgPayload);
        bgPayload = {
          bgImage: sanitizedResult.payload.bgImage ?? null,
          bgOpacity: sanitizedResult.payload.bgOpacity ?? safeOpacity,
          bgBlur: sanitizedResult.payload.bgBlur ?? safeBlur,
          bgPosition: sanitizedResult.payload.bgPosition ?? null,
        };
      } catch (err: any) {
        showToast(err?.message || 'ข้อมูลภาพพื้นหลังไม่ถูกต้องตามข้อกำหนด');
        return;
      }

      setBgImage(bgPayload.bgImage);
      setBgOpacity(bgPayload.bgOpacity);
      setBgBlur(bgPayload.bgBlur);
      setBgPosition(bgPayload.bgPosition);

      if (bgPayload.bgImage) {
        localStorage.setItem(STORAGE_KEY_BG_IMAGE, bgPayload.bgImage);
      } else {
        localStorage.removeItem(STORAGE_KEY_BG_IMAGE);
      }
      localStorage.setItem(STORAGE_KEY_BG_OPACITY, String(bgPayload.bgOpacity));
      localStorage.setItem(STORAGE_KEY_BG_BLUR, String(bgPayload.bgBlur));
      if (bgPayload.bgPosition) {
        localStorage.setItem(STORAGE_KEY_BG_POSITION, JSON.stringify(bgPayload.bgPosition));
      } else {
        localStorage.removeItem(STORAGE_KEY_BG_POSITION);
      }

      if (currentUser) {
        if (isOnline && isCloudDataReady) {
          saveUserProfileToFirestore(currentUser.uid, bgPayload)
            .then(() => {
              setCloudError(null);
            })
            .catch((err: any) => {
              if (err instanceof PayloadValidationError) {
                showToast(err.message);
                return;
              }
              enqueueOperation(currentUser.uid, {
                entityType: 'profile',
                documentId: 'profile',
                operationType: 'update',
                payload: bgPayload,
              });
              showToast('บันทึกในเครื่องแล้ว และเพิ่มลงคิวรอซิงก์คลาวด์');
            });
        } else {
          enqueueOperation(currentUser.uid, {
            entityType: 'profile',
            documentId: 'profile',
            operationType: 'update',
            payload: bgPayload,
          });
        }
      }

      showToast(bgPayload.bgImage ? 'บันทึกภาพพื้นหลังเรียบร้อยแล้ว' : 'รีเซ็ตภาพพื้นหลังเป็นค่าเริ่มต้นแล้ว');
    },
    [currentUser, isOnline, isCloudDataReady, showToast]
  );

  // Handle saving brand name, logo, and tagline
  const handleSaveBrand = useCallback(
    (newName: string, newLogo: string | null, newTagline: string) => {
      let brandPayload = {
        brandName: newName,
        brandLogo: newLogo === '' ? null : newLogo,
        brandTagline: newTagline,
      };

      try {
        const uidForValidation = currentUser?.uid || 'local_guest_user';
        const sanitizedResult = sanitizeUserProfilePayload(uidForValidation, brandPayload);
        brandPayload = {
          brandName: sanitizedResult.payload.brandName,
          brandLogo: sanitizedResult.payload.brandLogo ?? null,
          brandTagline: sanitizedResult.payload.brandTagline,
        };
      } catch (err: any) {
        showToast(err?.message || 'ข้อมูลชื่อแบรนด์หรือโลโก้ไม่ถูกต้องตามข้อกำหนด');
        return;
      }

      setBrandName(brandPayload.brandName);
      setBrandLogo(brandPayload.brandLogo);
      setBrandTagline(brandPayload.brandTagline);

      localStorage.setItem(STORAGE_KEY_BRAND_NAME, brandPayload.brandName);
      if (brandPayload.brandLogo) {
        localStorage.setItem(STORAGE_KEY_BRAND_LOGO, brandPayload.brandLogo);
      } else {
        localStorage.removeItem(STORAGE_KEY_BRAND_LOGO);
      }
      localStorage.setItem(STORAGE_KEY_BRAND_TAGLINE, brandPayload.brandTagline);

      if (currentUser) {
        if (isOnline && isCloudDataReady) {
          saveUserProfileToFirestore(currentUser.uid, brandPayload)
            .then(() => {
              setCloudError(null);
            })
            .catch((err: any) => {
              if (err instanceof PayloadValidationError) {
                showToast(err.message);
                return;
              }
              enqueueOperation(currentUser.uid, {
                entityType: 'profile',
                documentId: 'profile',
                operationType: 'update',
                payload: brandPayload,
              });
              showToast('บันทึกในเครื่องแล้ว และเพิ่มลงคิวรอซิงก์คลาวด์');
            });
        } else {
          enqueueOperation(currentUser.uid, {
            entityType: 'profile',
            documentId: 'profile',
            operationType: 'update',
            payload: brandPayload,
          });
        }
      }

      showToast('บันทึกการตั้งค่าชื่อแบรนด์และโลโก้เรียบร้อยแล้ว');
    },
    [currentUser, isOnline, isCloudDataReady, showToast]
  );

  return {
    currentUser,
    isAuthLoading,
    isOnline,
    isSyncing,
    setIsSyncing,
    isCloudDataReady,
    setIsCloudDataReady,
    cloudError,
    setCloudError,
    syncState,
    syncStats,
    conflicts,
    isConflictModalOpen,
    setIsConflictModalOpen,
    handleTriggerSync,
    handleResolveConflict,
    handleLogin,
    handleLogout,
    brandName,
    setBrandName,
    brandLogo,
    setBrandLogo,
    brandTagline,
    setBrandTagline,
    bgImage,
    setBgImage,
    bgOpacity,
    setBgOpacity,
    bgBlur,
    setBgBlur,
    bgPosition,
    setBgPosition,
    handleSaveBackground,
    handleSaveBrand,
  };
};

// Helper: Detect whether local state contains customized user data or untouched demo data
const checkIfRealUserData = (currentCards: CreditCard[], currentTxs: Transaction[]): boolean => {
  if (currentCards.length === 0 && currentTxs.length === 0) {
    return false;
  }

  const demoCardIds = new Set(['card-1', 'card-2', 'card-3']);
  const hasCustomCards = currentCards.some((c) => !demoCardIds.has(c.id));
  if (hasCustomCards || currentCards.length !== INITIAL_DEMO_CARDS.length) {
    return true;
  }

  const isCardModified = currentCards.some((c) => {
    const initial = INITIAL_DEMO_CARDS.find((d) => d.id === c.id);
    if (!initial) return true;
    return (
      c.name !== initial.name ||
      c.last4 !== initial.last4 ||
      c.creditLimit !== initial.creditLimit ||
      c.billingCutoffDay !== initial.billingCutoffDay ||
      c.paymentDueDay !== initial.paymentDueDay
    );
  });
  if (isCardModified) return true;

  const hasCustomTxs = currentTxs.some(
    (t) =>
      !t.id.startsWith('tx-1') &&
      !t.id.startsWith('tx-2') &&
      !t.id.startsWith('tx-3') &&
      !t.id.startsWith('tx-2025')
  );
  if (hasCustomTxs) return true;

  return false;
};

export interface UseCloudFirestoreSyncOptions {
  cloudSync: CloudSyncReturn;
  cards: CreditCard[];
  setCards: React.Dispatch<React.SetStateAction<CreditCard[]>>;
  transactions: Transaction[];
  setTransactions: React.Dispatch<React.SetStateAction<Transaction[]>>;
  setSelectedCardId: React.Dispatch<React.SetStateAction<string | null>>;
  showToast: (msg: string) => void;
  setConfirmDialog: React.Dispatch<React.SetStateAction<ConfirmDialogState>>;
}

/**
 * Binds real-time Firestore subscriptions (cards, transactions, profile) with
 * initial migration, offline queue overlay protection, and Clean Start reset.
 */
export const useCloudFirestoreSync = ({
  cloudSync,
  cards,
  setCards,
  transactions,
  setTransactions,
  setSelectedCardId,
  showToast,
  setConfirmDialog,
}: UseCloudFirestoreSyncOptions) => {
  const {
    currentUser,
    setIsSyncing,
    setIsCloudDataReady,
    setCloudError,
    brandName,
    setBrandName,
    brandLogo,
    setBrandLogo,
    brandTagline,
    setBrandTagline,
    bgImage,
    setBgImage,
    bgOpacity,
    setBgOpacity,
    bgBlur,
    setBgBlur,
    bgPosition,
    setBgPosition,
  } = cloudSync;

  const migratedLegacyProfileUidsRef = useRef<Set<string>>(new Set());

  // Latest local state refs for initial migration check when currentUser changes
  const latestLocalDataRef = useRef({
    cards,
    transactions,
    brandName,
    brandLogo,
    brandTagline,
    bgImage,
    bgOpacity,
    bgBlur,
    bgPosition,
  });
  latestLocalDataRef.current = {
    cards,
    transactions,
    brandName,
    brandLogo,
    brandTagline,
    bgImage,
    bgOpacity,
    bgBlur,
    bgPosition,
  };

  // Sync with Firestore when user is authenticated
  useEffect(() => {
    if (!currentUser) {
      setIsCloudDataReady(false);
      setIsSyncing(false);
      return;
    }

    let isMounted = true;
    setIsSyncing(true);
    setIsCloudDataReady(false);
    setCloudError(null);

    let unsubCards: (() => void) | null = null;
    let unsubTxs: (() => void) | null = null;
    let unsubProfile: (() => void) | null = null;

    const setupSync = async () => {
      try {
        // Check and perform Initial Migration BEFORE starting real-time sync
        try {
          const snap = latestLocalDataRef.current;
          const isReal = checkIfRealUserData(snap.cards, snap.transactions);
          const migrationResult = await checkAndMigrateUserData(
            currentUser.uid,
            snap.cards,
            snap.transactions,
            {
              brandName: snap.brandName,
              brandLogo: snap.brandLogo,
              brandTagline: snap.brandTagline,
              bgImage: snap.bgImage,
              bgOpacity: normalizeBgOpacity(snap.bgOpacity, 0.7),
              bgBlur: normalizeBgBlur(snap.bgBlur, 4),
              bgPosition: snap.bgPosition,
            },
            isReal
          );

          if (!isMounted) return;

          if (migrationResult.status === 'migrated_real_data') {
            showToast(`นำเข้าข้อมูลจากเครื่องของคุณขึ้นสู่คลาวด์เรียบร้อยแล้ว (${migrationResult.cloudCardCount} บัตร)`);
          }
        } catch (migErr: any) {
          console.warn('[CardPulse Sync] Non-fatal initial migration check notice:', migErr);
        }

        let cardsReceived = false;
        let txsReceived = false;
        let profileReceived = false;
        let latestCardsCount = 0;
        let latestTxsCount = 0;
        let loggedDataLoaded = false;

        const checkAllReady = () => {
          if (cardsReceived && txsReceived && profileReceived && isMounted) {
            setIsCloudDataReady(true);
            setIsSyncing(false);
            setCloudError(null);
            if (!loggedDataLoaded) {
              loggedDataLoaded = true;
              logAuthDiagnostic('Firestore User Data Loaded', {
                uid: currentUser.uid,
                cardCount: latestCardsCount,
                txCount: latestTxsCount,
              });
            }
          }
        };

        const handleSnapshotFailure = (errInfo: { code: string; error: string; path: string | null }) => {
          if (!isMounted) return;
          setIsSyncing(false);
          setCloudError(
            `ไม่สามารถเชื่อมต่อฐานข้อมูลคลาวด์ [${errInfo.code}]: ${errInfo.error}${errInfo.path ? ` (${errInfo.path})` : ''}`
          );
        };

        // Subscribe to Cards with Empty Array support and offline queue preservation
        unsubCards = subscribeUserCards(
          currentUser.uid,
          (cloudCards) => {
            if (!isMounted) return;
            latestCardsCount = cloudCards.length;
            const pendingOps = loadSyncQueue(currentUser.uid).filter(
              (op) =>
                (op.status === 'pending' || op.status === 'in_progress') &&
                op.entityType === 'card'
            );
            if (pendingOps.length > 0) {
              const pendingMap = new Map(pendingOps.map((o) => [o.documentId, o]));
              const merged = cloudCards
                .filter((c) => {
                  const op = pendingMap.get(c.id);
                  return !(op && op.operationType === 'delete');
                })
                .map((c) => {
                  const op = pendingMap.get(c.id);
                  if (op && (op.operationType === 'update' || op.operationType === 'create')) {
                    return { ...c, ...op.payload };
                  }
                  return c;
                });
              pendingOps.forEach((op) => {
                if (
                  op.operationType === 'create' &&
                  op.payload &&
                  !merged.some((m) => m.id === op.documentId)
                ) {
                  merged.push(op.payload);
                }
              });
              setCards(merged);
            } else {
              setCards(cloudCards);
            }
            cardsReceived = true;
            checkAllReady();
          },
          handleSnapshotFailure
        );

        // Subscribe to Transactions with Empty Array support and offline queue preservation
        unsubTxs = subscribeUserTransactions(
          currentUser.uid,
          (cloudTxs) => {
            if (!isMounted) return;
            latestTxsCount = cloudTxs.length;
            const pendingOps = loadSyncQueue(currentUser.uid).filter(
              (op) =>
                (op.status === 'pending' || op.status === 'in_progress') &&
                op.entityType === 'transaction'
            );
            if (pendingOps.length > 0) {
              const pendingMap = new Map(pendingOps.map((o) => [o.documentId, o]));
              const merged = cloudTxs
                .filter((tx) => {
                  const op = pendingMap.get(tx.id);
                  return !(op && op.operationType === 'delete');
                })
                .map((tx) => {
                  const op = pendingMap.get(tx.id);
                  if (op && (op.operationType === 'update' || op.operationType === 'create')) {
                    return { ...tx, ...op.payload };
                  }
                  return tx;
                });
              pendingOps.forEach((op) => {
                if (
                  op.operationType === 'create' &&
                  op.payload &&
                  !merged.some((m) => m.id === op.documentId)
                ) {
                  merged.unshift(op.payload);
                }
              });
              setTransactions(merged);
            } else {
              setTransactions(cloudTxs);
            }
            txsReceived = true;
            checkAllReady();
          },
          handleSnapshotFailure
        );

        // Subscribe to User Profile & normalize/migrate legacy fields cleanly
        unsubProfile = subscribeUserProfile(
          currentUser.uid,
          (profile) => {
            if (!isMounted) return;
            if (profile) {
              if (profile.brandName) setBrandName(profile.brandName);
              if (profile.brandLogo !== undefined) setBrandLogo(profile.brandLogo);
              if (profile.brandTagline) setBrandTagline(profile.brandTagline);
              if (profile.bgImage !== undefined) setBgImage(profile.bgImage);
              if (profile.bgOpacity !== undefined) {
                const normalizedOpacity = normalizeBgOpacity(profile.bgOpacity, 0.7);
                setBgOpacity(normalizedOpacity);
                try {
                  localStorage.setItem(STORAGE_KEY_BG_OPACITY, String(normalizedOpacity));
                } catch {}
              }
              if (profile.bgBlur !== undefined) {
                setBgBlur(normalizeBgBlur(profile.bgBlur, 4));
              }
              if (profile.bgPosition !== undefined) setBgPosition(profile.bgPosition);

              const needsLegacyMigration =
                !profile.userId ||
                profile.userId !== currentUser.uid ||
                (typeof profile.bgOpacity === 'number' && (profile.bgOpacity > 1 || profile.bgOpacity < 0)) ||
                (typeof profile.bgBlur === 'number' && (profile.bgBlur > 50 || profile.bgBlur < 0)) ||
                profile.brandLogo === '' ||
                profile.bgImage === '';

              if (needsLegacyMigration && !migratedLegacyProfileUidsRef.current.has(currentUser.uid)) {
                migratedLegacyProfileUidsRef.current.add(currentUser.uid);
                migrateLegacyProfileFieldsIfNeeded(currentUser.uid, profile).catch((err) => {
                  console.warn('[CardPulse Migration] Legacy profile auto-migration warning:', err);
                  migratedLegacyProfileUidsRef.current.delete(currentUser.uid);
                });
              }
            }
            profileReceived = true;
            checkAllReady();
          },
          handleSnapshotFailure
        );
      } catch (err: any) {
        console.error('Error during initial cloud setup:', err);
        if (isMounted) {
          setIsSyncing(false);
          setCloudError(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อคลาวด์');
          showToast('เกิดข้อผิดพลาดในการเชื่อมต่อคลาวด์ กำลังทำงานในโหมดออฟไลน์');
        }
      }
    };

    setupSync();

    return () => {
      isMounted = false;
      if (unsubCards) unsubCards();
      if (unsubTxs) unsubTxs();
      if (unsubProfile) unsubProfile();
    };
  }, [
    currentUser,
    setCards,
    setTransactions,
    setIsSyncing,
    setIsCloudDataReady,
    setCloudError,
    setBrandName,
    setBrandLogo,
    setBrandTagline,
    setBgImage,
    setBgOpacity,
    setBgBlur,
    setBgPosition,
    showToast,
  ]);

  // Production Clean Start Handler (Purges test/demo data on Cloud and Local for clean start)
  const handleCleanStart = useCallback(() => {
    setConfirmDialog({
      isOpen: true,
      title: 'เริ่มต้นใช้งานจริง (Production Clean Start)',
      message: 'คุณต้องการล้างข้อมูลบัตรเครดิต รายการใช้จ่าย และข้อมูลตัวอย่างทั้งหมด เพื่อเริ่มต้นบันทึกข้อมูลจริงตั้งแต่ศูนย์ ใช่หรือไม่?',
      detail: currentUser
        ? `ระบบจะล้างข้อมูลบน Cloud Firestore ของบัญชี (${currentUser.email || currentUser.uid}) และข้อมูลในเครื่องนี้อย่างถาวร`
        : 'ระบบจะล้างข้อมูลแคชและข้อมูลตัวอย่างในเครื่องนี้อย่างถาวร',
      confirmLabel: 'ยืนยันล้างข้อมูลเริ่มใหม่',
      onConfirm: async () => {
        try {
          if (currentUser) {
            showToast('กำลังล้างข้อมูลบน Cloud Firestore...');
            const res = await cleanStartUserCloudData(currentUser.uid);
            clearSyncQueue(currentUser.uid);
            showToast(`ล้างข้อมูลบนคลาวด์สำเร็จ (ลบ ${res.deletedCards} บัตร, ${res.deletedTxs} รายการ)`);
          }

          // Clear local states
          setCards([]);
          setTransactions([]);
          setSelectedCardId(null);

          // Clear local storage
          localStorage.removeItem(STORAGE_KEY_CARDS);
          localStorage.removeItem(STORAGE_KEY_TXS);
          if (currentUser) {
            localStorage.removeItem(`cardpulse_sync_queue_${currentUser.uid}`);
            localStorage.removeItem(`cardpulse_sync_lock_${currentUser.uid}`);
          }
          localStorage.setItem(STORAGE_KEY_PRODUCTION_CLEAN, 'true');

          showToast('CardPulse ว่างพร้อมสำหรับการบันทึกข้อมูลจริงตั้งแต่ศูนย์เรียบร้อยแล้ว');
          setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
        } catch (err: any) {
          console.error('Clean start failed:', err);
          showToast(err.message || 'เกิดข้อผิดพลาดในการล้างข้อมูล');
          setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  }, [currentUser, setCards, setTransactions, setSelectedCardId, showToast, setConfirmDialog]);

  return {
    handleCleanStart,
  };
};
