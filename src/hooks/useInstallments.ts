import React, { useMemo, useCallback } from 'react';
import { User } from 'firebase/auth';
import { CreditCard, Transaction } from '../types';
import {
  formatThaiMonth,
  isTransactionInBillingCycle,
  getTransactionChargeAmount,
} from '../utils/cardUtils';
import { saveBatchTransactionsToFirestore } from '../services/firebase';
import { PayloadValidationError } from '../services/firestoreSanitizer';
import {
  enqueueOperation,
  loadSyncQueue,
  saveSyncQueue,
} from '../services/syncQueue';

export interface UseInstallmentsOptions {
  currentUser: User | null;
  isOnline: boolean;
  isCloudDataReady: boolean;
  setCloudError: React.Dispatch<React.SetStateAction<string | null>>;
  setIsConflictModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  cards: CreditCard[];
  transactions: Transaction[];
  setTransactions: React.Dispatch<React.SetStateAction<Transaction[]>>;
  currentMonth: string;
  syncOrQueueTransaction: (tx: Transaction, opType: 'create' | 'update') => void;
  showToast: (msg: string) => void;
}

export const useInstallments = ({
  currentUser,
  isOnline,
  isCloudDataReady,
  setCloudError,
  setIsConflictModalOpen,
  cards,
  transactions,
  setTransactions,
  currentMonth,
  syncOrQueueTransaction,
  showToast,
}: UseInstallmentsOptions) => {
  // Active installment transactions for current month (exact same billing cycle rule)
  const activeInstallments = useMemo(() => {
    return transactions.filter(
      (t) => t.isInstallment && isTransactionInBillingCycle(t, currentMonth, cards)
    );
  }, [transactions, cards, currentMonth]);

  const installmentCount = activeInstallments.length;

  const totalInstallmentMonthly = useMemo(() => {
    return activeInstallments.reduce((sum, t) => sum + getTransactionChargeAmount(t), 0);
  }, [activeInstallments]);

  // Update individual installment schedule item
  const handleUpdateInstallment = useCallback(
    (updatedTx: Transaction) => {
      setTransactions((prev) => {
        const next = prev.map((t) => (t.id === updatedTx.id ? updatedTx : t));
        syncOrQueueTransaction(updatedTx, 'update');
        return next;
      });
      showToast(
        `อัปเดตงวดที่ ${updatedTx.currentInstallment || 1} เป็นรอบ ${formatThaiMonth(
          updatedTx.billingCycleMonth
        )} เรียบร้อยแล้ว`
      );
    },
    [setTransactions, syncOrQueueTransaction, showToast]
  );

  // Update multiple installment schedule items in the same plan with cascading shift
  const handleUpdateInstallments = useCallback(
    async (updatedTxs: Transaction[]) => {
      if (updatedTxs.length === 0) return;

      // 1. Update React state immediately
      const updatedMap = new Map(updatedTxs.map((tx) => [tx.id, tx]));
      setTransactions((prev) => prev.map((t) => updatedMap.get(t.id) || t));

      // 2. Synchronize to Firestore or Offline Queue
      if (currentUser) {
        if (isOnline && isCloudDataReady) {
          try {
            await saveBatchTransactionsToFirestore(currentUser.uid, updatedTxs);
            setCloudError(null);
          } catch (err: any) {
            if (err instanceof PayloadValidationError) {
              showToast(err.message);
              return;
            }
            if (err?.code === 'DATA_CONFLICT') {
              console.warn('Batch firestore save encountered OCC DATA_CONFLICT:', err);
              updatedTxs.forEach((tx) => {
                enqueueOperation(currentUser.uid, {
                  entityType: 'transaction',
                  documentId: tx.id,
                  operationType: 'update',
                  payload: tx,
                  baseVersion: tx.version || 1,
                });
              });
              const queue = loadSyncQueue(currentUser.uid);
              const targetOp = queue.find(
                (q) => q.documentId === (err.conflictingTxId || updatedTxs[0].id)
              );
              if (targetOp) {
                targetOp.status = 'conflict';
                targetOp.conflictServerData = err.serverData;
                targetOp.lastError = err.message;
                saveSyncQueue(currentUser.uid, queue);
              }
              setIsConflictModalOpen(true);
              showToast('ตรวจพบข้อมูลแผนผ่อนชำระขัดแย้งกับคลาวด์ โปรดตรวจสอบ');
              return;
            }

            console.warn('Batch firestore save failed, enqueuing to offline sync queue:', err);
            updatedTxs.forEach((tx) => {
              enqueueOperation(currentUser.uid, {
                entityType: 'transaction',
                documentId: tx.id,
                operationType: 'update',
                payload: tx,
                baseVersion: tx.version || 1,
              });
            });
            showToast('บันทึกในเครื่องแล้ว และเพิ่มลงคิวรอซิงก์');
            return;
          }
        } else {
          // Offline
          updatedTxs.forEach((tx) => {
            enqueueOperation(currentUser.uid, {
              entityType: 'transaction',
              documentId: tx.id,
              operationType: 'update',
              payload: tx,
              baseVersion: tx.version || 1,
            });
          });
        }
      }

      const firstItem = updatedTxs[0];
      showToast(
        updatedTxs.length > 1
          ? `อัปเดตและปรับรอบบิลผ่อนชำระต่อเนื่อง ${updatedTxs.length} งวดเรียบร้อยแล้ว`
          : `อัปเดตงวดที่ ${firstItem.currentInstallment || 1} เป็นรอบ ${formatThaiMonth(
              firstItem.billingCycleMonth
            )} เรียบร้อยแล้ว`
      );
    },
    [
      currentUser,
      isOnline,
      isCloudDataReady,
      setTransactions,
      setCloudError,
      setIsConflictModalOpen,
      showToast,
    ]
  );

  return {
    activeInstallments,
    installmentCount,
    totalInstallmentMonthly,
    handleUpdateInstallment,
    handleUpdateInstallments,
  };
};
