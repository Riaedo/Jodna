import React, { useState, useEffect, useCallback, useRef } from 'react';
import { User } from 'firebase/auth';
import { CreditCard, Transaction } from '../types';
import {
  saveUserCardToFirestore,
  saveCardOrderToFirestore,
  deleteUserCardFromFirestore,
} from '../services/firebase';
import {
  PayloadValidationError,
  sanitizeCreditCardPayload,
  generateSafeId,
} from '../services/firestoreSanitizer';
import { enqueueOperation } from '../services/syncQueue';
import {
  STORAGE_KEY_CARDS,
  ConfirmDialogState,
  ensureProductionCleanStartPurge,
} from './storageKeys';

ensureProductionCleanStartPurge();

export interface UseCardsOptions {
  currentUser: User | null;
  isOnline: boolean;
  isCloudDataReady: boolean;
  setCloudError: React.Dispatch<React.SetStateAction<string | null>>;
  setIsConflictModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  showToast: (msg: string) => void;
  setConfirmDialog: React.Dispatch<React.SetStateAction<ConfirmDialogState>>;
}

export const useCards = ({
  currentUser,
  isOnline,
  isCloudDataReady,
  setCloudError,
  setIsConflictModalOpen,
  showToast,
  setConfirmDialog,
}: UseCardsOptions) => {
  const [cards, setCards] = useState<CreditCard[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_CARDS);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const prevUserUidRef = useRef<string | null>(null);

  // React to authenticated user changes: pre-populate scoped cache on login; clean state on explicit logout
  useEffect(() => {
    if (currentUser) {
      prevUserUidRef.current = currentUser.uid;
      try {
        const scopedCardsKey = `${STORAGE_KEY_CARDS}_${currentUser.uid}`;
        const cachedCards = localStorage.getItem(scopedCardsKey);
        if (cachedCards) {
          const parsed = JSON.parse(cachedCards);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setCards((prev) => (prev.length === 0 ? parsed : prev));
          }
        }
      } catch {}
    } else if (prevUserUidRef.current !== null) {
      prevUserUidRef.current = null;
      setCards([]);
      setSelectedCardId(null);
      try {
        localStorage.removeItem(STORAGE_KEY_CARDS);
      } catch {}
    }
  }, [currentUser]);

  // Save to localStorage safely - prevent transient empty state from overwriting local storage
  useEffect(() => {
    if (currentUser && !isCloudDataReady) return;
    if (!currentUser && prevUserUidRef.current !== null) return;
    const scopedKey = currentUser ? `${STORAGE_KEY_CARDS}_${currentUser.uid}` : STORAGE_KEY_CARDS;
    try {
      localStorage.setItem(scopedKey, JSON.stringify(cards));
      localStorage.setItem(STORAGE_KEY_CARDS, JSON.stringify(cards));
    } catch {}
  }, [cards, currentUser, isCloudDataReady]);

  // Add / Edit Card
  const handleSaveCard = useCallback(
    (cardData: Omit<CreditCard, 'id'> & { id?: string }) => {
      let updatedCards: CreditCard[];
      let targetCard: CreditCard;
      const isEditing = Boolean(cardData.id);

      if (isEditing) {
        const existingCard = cards.find((c) => c.id === cardData.id);
        targetCard = { ...(existingCard || {}), ...cardData } as CreditCard;
        updatedCards = cards.map((c) => (c.id === cardData.id ? targetCard : c));
      } else {
        targetCard = {
          ...cardData,
          id: generateSafeId('card'),
          orderIndex: cards.length,
          version: 1,
        };
        updatedCards = [...cards, targetCard];
      }

      try {
        const uidForValidation = currentUser?.uid || 'local_guest_user';
        sanitizeCreditCardPayload(uidForValidation, targetCard, targetCard.id);
      } catch (err: any) {
        showToast(err?.message || 'ข้อมูลบัตรเครดิตไม่ถูกต้องตามข้อกำหนด');
        return;
      }

      setCards(updatedCards);
      showToast(isEditing ? 'แก้ไขข้อมูลบัตรเครดิตเรียบร้อยแล้ว' : 'เพิ่มบัตรเครดิตใหม่เรียบร้อยแล้ว');

      if (currentUser) {
        if (isOnline && isCloudDataReady) {
          saveUserCardToFirestore(
            currentUser.uid,
            targetCard,
            isEditing ? targetCard.version : undefined
          )
            .then(() => {
              setCloudError(null);
            })
            .catch((err: any) => {
              if (err instanceof PayloadValidationError) {
                showToast(err.message);
                return;
              }
              if (err?.code === 'DATA_CONFLICT') {
                enqueueOperation(currentUser.uid, {
                  entityType: 'card',
                  documentId: targetCard.id,
                  operationType: isEditing ? 'update' : 'create',
                  payload: targetCard,
                  baseVersion: targetCard.version || 1,
                });
                setIsConflictModalOpen(true);
                showToast('ตรวจพบข้อมูลบัตรขัดแย้งกับคลาวด์ โปรดตรวจสอบ');
              } else {
                enqueueOperation(currentUser.uid, {
                  entityType: 'card',
                  documentId: targetCard.id,
                  operationType: isEditing ? 'update' : 'create',
                  payload: targetCard,
                  baseVersion: targetCard.version || 1,
                });
                showToast('บันทึกในเครื่องแล้ว และเพิ่มลงคิวรอซิงก์');
              }
            });
        } else {
          enqueueOperation(currentUser.uid, {
            entityType: 'card',
            documentId: targetCard.id,
            operationType: isEditing ? 'update' : 'create',
            payload: targetCard,
            baseVersion: targetCard.version || 1,
          });
          showToast('บันทึกในเครื่องเรียบร้อยแล้ว (จะซิงก์อัตโนมัติเมื่อออนไลน์)');
        }
      }
    },
    [
      cards,
      currentUser,
      isOnline,
      isCloudDataReady,
      setCloudError,
      setIsConflictModalOpen,
      showToast,
    ]
  );

  // Delete Card with Confirmation Modal (cascading related transactions deletion)
  const handleDeleteCard = useCallback(
    (
      card: CreditCard,
      transactions: Transaction[],
      onDeleteRelatedTransactions: (cardId: string) => void
    ) => {
      const txCount = transactions.filter((t) => t.cardId === card.id).length;
      setConfirmDialog({
        isOpen: true,
        title: 'ยืนยันการลบบัตรเครดิต',
        message: `คุณต้องการลบบัตร "${card.name} (•••• ${card.last4})"${
          txCount > 0 ? ` พร้อมรายการใช้จ่ายที่ผูกอยู่ ${txCount} รายการ` : ''
        } ใช่หรือไม่?`,
        detail: 'ข้อมูลบัตรนี้และรายการที่เกี่ยวข้องจะถูกลบออกจากระบบ',
        confirmLabel: 'ยืนยันลบบัตร',
        onConfirm: () => {
          setCards((prev) => prev.filter((c) => c.id !== card.id));
          onDeleteRelatedTransactions(card.id);
          setSelectedCardId((prev) => (prev === card.id ? null : prev));

          if (currentUser) {
            if (isOnline && isCloudDataReady) {
              deleteUserCardFromFirestore(currentUser.uid, card.id).catch(() => {
                enqueueOperation(currentUser.uid, {
                  entityType: 'card',
                  documentId: card.id,
                  operationType: 'delete',
                  payload: null,
                });
              });
            } else {
              enqueueOperation(currentUser.uid, {
                entityType: 'card',
                documentId: card.id,
                operationType: 'delete',
                payload: null,
              });
            }
          }
          showToast(`ลบบัตร ${card.name} เรียบร้อยแล้ว`);
          setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
        },
      });
    },
    [currentUser, isOnline, isCloudDataReady, showToast, setConfirmDialog]
  );

  // Reorder Cards with Firestore sync
  const handleReorderCards = useCallback(
    (newCards: CreditCard[]) => {
      const cardsWithOrder = newCards.map((c, idx) => ({ ...c, orderIndex: idx }));
      setCards(cardsWithOrder);
      try {
        localStorage.setItem(STORAGE_KEY_CARDS, JSON.stringify(cardsWithOrder));
      } catch {}
      if (currentUser) {
        if (isOnline && isCloudDataReady) {
          saveCardOrderToFirestore(currentUser.uid, cardsWithOrder)
            .then(() => {
              setCloudError(null);
            })
            .catch((err) => {
              if (err instanceof PayloadValidationError) {
                showToast(err.message);
                return;
              }
              console.warn('Failed to sync card order to Firestore, queueing:', err);
              cardsWithOrder.forEach((c) => {
                enqueueOperation(currentUser.uid, {
                  entityType: 'card',
                  documentId: c.id,
                  operationType: 'update',
                  payload: c,
                  baseVersion: c.version || 1,
                });
              });
            });
        } else {
          cardsWithOrder.forEach((c) => {
            enqueueOperation(currentUser.uid, {
              entityType: 'card',
              documentId: c.id,
              operationType: 'update',
              payload: c,
              baseVersion: c.version || 1,
            });
          });
        }
      }
      showToast('จัดลำดับบัตรเครดิตเรียบร้อยแล้ว');
    },
    [currentUser, isOnline, isCloudDataReady, setCloudError, showToast]
  );

  return {
    cards,
    setCards,
    selectedCardId,
    setSelectedCardId,
    handleSaveCard,
    handleDeleteCard,
    handleReorderCards,
  };
};
