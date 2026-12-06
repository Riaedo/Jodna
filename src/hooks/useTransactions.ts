import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { User } from 'firebase/auth';
import {
  CreditCard,
  Transaction,
  CardDueStatus,
  MonthlyStats,
  CardMonthlyBillingDetail,
} from '../types';
import {
  calculateCardDueStatus,
  calculateMonthlyStats,
  getMonthlyCardBillingDetails,
  isTransactionInBillingCycle,
  formatThaiCurrency,
  formatThaiMonth,
  generateInstallmentSeries,
  isFutureInstallmentHidden,
  getTransactionBillingCycleMonth,
  calculateCardCutoffAlertStatus,
  getTagComparisonKey,
} from '../utils/cardUtils';
import {
  saveUserTransactionToFirestore,
  deleteUserTransactionFromFirestore,
} from '../services/firebase';
import {
  PayloadValidationError,
  sanitizeTransactionPayload,
  generateSafeId,
} from '../services/firestoreSanitizer';
import { enqueueOperation } from '../services/syncQueue';
import {
  STORAGE_KEY_TXS,
  ConfirmDialogState,
  ensureProductionCleanStartPurge,
} from './storageKeys';

ensureProductionCleanStartPurge();

export interface TransactionFilterCriteria {
  searchQuery?: string;
  monthFilter?: string;
  cardFilter?: string;
  categoryFilter?: string;
  tagFilter?: string;
  statusFilter?: 'all' | 'paid' | 'pending' | 'installment' | string;
}

export interface UseTransactionsOptions {
  currentUser: User | null;
  isOnline: boolean;
  isCloudDataReady: boolean;
  setCloudError: React.Dispatch<React.SetStateAction<string | null>>;
  setIsConflictModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  cards: CreditCard[];
  currentMonth: string;
  showToast: (msg: string) => void;
  setConfirmDialog: React.Dispatch<React.SetStateAction<ConfirmDialogState>>;
}

export const useTransactions = ({
  currentUser,
  isOnline,
  isCloudDataReady,
  setCloudError,
  setIsConflictModalOpen,
  cards,
  currentMonth,
  showToast,
  setConfirmDialog,
}: UseTransactionsOptions) => {
  const [transactions, setTransactions] = useState<Transaction[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_TXS);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const prevUserUidRef = useRef<string | null>(null);

  // React to authenticated user changes: pre-populate scoped cache on login; reset on explicit logout
  useEffect(() => {
    if (currentUser) {
      prevUserUidRef.current = currentUser.uid;
      try {
        const cachedTxs = localStorage.getItem(`${STORAGE_KEY_TXS}_${currentUser.uid}`);
        if (cachedTxs) {
          const parsedTxs = JSON.parse(cachedTxs);
          if (Array.isArray(parsedTxs) && parsedTxs.length > 0) {
            setTransactions((prev) => (prev.length === 0 ? parsedTxs : prev));
          }
        }
      } catch {}
    } else if (prevUserUidRef.current !== null) {
      prevUserUidRef.current = null;
      setTransactions([]);
      try {
        localStorage.removeItem(STORAGE_KEY_TXS);
      } catch {}
    }
  }, [currentUser]);

  // Save to localStorage safely - prevent transient empty state from overwriting local storage
  useEffect(() => {
    if (currentUser && !isCloudDataReady) return;
    if (!currentUser && prevUserUidRef.current !== null) return;
    const scopedKey = currentUser ? `${STORAGE_KEY_TXS}_${currentUser.uid}` : STORAGE_KEY_TXS;
    try {
      localStorage.setItem(scopedKey, JSON.stringify(transactions));
      localStorage.setItem(STORAGE_KEY_TXS, JSON.stringify(transactions));
    } catch {}
  }, [transactions, currentUser, isCloudDataReady]);

  // Helpers for Offline Sync Queue of Transactions
  const syncOrQueueTransaction = useCallback(
    (tx: Transaction, opType: 'create' | 'update') => {
      if (!currentUser) return;
      if (isOnline && isCloudDataReady) {
        saveUserTransactionToFirestore(
          currentUser.uid,
          tx,
          opType === 'update' ? tx.version : undefined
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
                entityType: 'transaction',
                documentId: tx.id,
                operationType: opType,
                payload: tx,
                baseVersion: tx.version || 1,
              });
              setIsConflictModalOpen(true);
              showToast(`ตรวจพบข้อมูลรายการ "${tx.title}" ขัดแย้งกับคลาวด์`);
            } else {
              enqueueOperation(currentUser.uid, {
                entityType: 'transaction',
                documentId: tx.id,
                operationType: opType,
                payload: tx,
                baseVersion: tx.version || 1,
              });
            }
          });
      } else {
        enqueueOperation(currentUser.uid, {
          entityType: 'transaction',
          documentId: tx.id,
          operationType: opType,
          payload: tx,
          baseVersion: tx.version || 1,
        });
      }
    },
    [currentUser, isOnline, isCloudDataReady, setCloudError, setIsConflictModalOpen, showToast]
  );

  const deleteOrQueueTransaction = useCallback(
    (txId: string) => {
      if (!currentUser) return;
      if (isOnline && isCloudDataReady) {
        deleteUserTransactionFromFirestore(currentUser.uid, txId).catch(() => {
          enqueueOperation(currentUser.uid, {
            entityType: 'transaction',
            documentId: txId,
            operationType: 'delete',
            payload: null,
          });
        });
      } else {
        enqueueOperation(currentUser.uid, {
          entityType: 'transaction',
          documentId: txId,
          operationType: 'delete',
          payload: null,
        });
      }
    },
    [currentUser, isOnline, isCloudDataReady]
  );

  // Cascade delete all transactions belonging to a deleted card
  const deleteTransactionsForCard = useCallback(
    (cardId: string) => {
      const relatedTxs = transactions.filter((t) => t.cardId === cardId);
      setTransactions((prev) => prev.filter((t) => t.cardId !== cardId));
      relatedTxs.forEach((t) => {
        deleteOrQueueTransaction(t.id);
      });
    },
    [transactions, deleteOrQueueTransaction]
  );

  // Reusable memoized transaction filter/search helper
  const filterTransactions = useCallback(
    (criteria: TransactionFilterCriteria): Transaction[] => {
      const {
        searchQuery = '',
        monthFilter = 'all',
        cardFilter = 'all',
        categoryFilter = 'all',
        tagFilter = 'all',
        statusFilter = 'all',
      } = criteria;

      const visible = transactions.filter((tx) => !isFutureInstallmentHidden(tx, cards));
      const trimmedSearch = searchQuery.trim().toLowerCase();

      return visible
        .filter((tx) => {
          if (monthFilter !== 'all') {
            const txCycle = getTransactionBillingCycleMonth(tx, cards);
            const matchCycle = txCycle === monthFilter || tx.billingCycleMonth === monthFilter;
            const matchDateMonth = tx.date && tx.date.startsWith(monthFilter);
            if (!matchCycle && !matchDateMonth) return false;
          }

          if (trimmedSearch) {
            const matchTitle = tx.title.toLowerCase().includes(trimmedSearch);
            const matchNote = tx.note?.toLowerCase().includes(trimmedSearch) || false;
            const matchAmount = tx.amount.toString().includes(trimmedSearch);
            const matchTags = tx.tags?.some((t) => t.toLowerCase().includes(trimmedSearch)) || false;
            if (!matchTitle && !matchNote && !matchAmount && !matchTags) return false;
          }

          if (cardFilter !== 'all' && tx.cardId !== cardFilter) return false;
          if (categoryFilter !== 'all' && tx.category !== categoryFilter) return false;

          if (tagFilter !== 'all') {
            const targetKey = getTagComparisonKey(tagFilter);
            if (!tx.tags || !tx.tags.some((t) => getTagComparisonKey(t) === targetKey)) {
              return false;
            }
          }

          if (statusFilter === 'paid' && !tx.isPaid) return false;
          if (statusFilter === 'pending' && tx.isPaid) return false;
          if (statusFilter === 'installment' && !tx.isInstallment) return false;

          return true;
        })
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    },
    [transactions, cards]
  );

  // Derive available months from transactions + cards
  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    const now = new Date();
    const thisMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    months.add(thisMonthStr);

    transactions.forEach((tx) => {
      const m = getTransactionBillingCycleMonth(tx, cards);
      months.add(m);
    });

    return Array.from(months).sort().reverse();
  }, [transactions, cards]);

  // Past and current months for Historical Analytics Dashboard (strictly excludes future cycles)
  const historicalPastMonths = useMemo(() => {
    const now = new Date();
    const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return availableMonths.filter((m) => m <= currentMonthStr);
  }, [availableMonths]);

  // Shared single-source-of-truth per-card billing details for the selected month
  const cardBillingDetails: CardMonthlyBillingDetail[] = useMemo(() => {
    return getMonthlyCardBillingDetails(cards, transactions, currentMonth);
  }, [cards, transactions, currentMonth]);

  // Compute due status for each card aligned to the selected billing month
  const dueStatuses: CardDueStatus[] = useMemo(() => {
    const now = new Date();
    return cards.map((card) =>
      calculateCardDueStatus(card, transactions, now, cards, currentMonth)
    );
  }, [cards, transactions, currentMonth]);

  // Urgent cards count (includes cards with unpaid urgent due dates + 3-day cutoff alerts)
  const urgentDueCount = useMemo(() => {
    const dueCount = dueStatuses.filter((s) => {
      const remaining = s.pendingAmount ?? s.cycleAmount;
      return !s.isPaid && remaining > 0 && (s.severity === 'overdue' || s.severity === 'critical');
    }).length;
    const cutoffCount = cards.filter(
      (c) => calculateCardCutoffAlertStatus(c).isNearCutoff
    ).length;
    return dueCount + cutoffCount;
  }, [dueStatuses, cards]);

  // Compute monthly stats for current selected month
  const monthlyStats: MonthlyStats = useMemo(() => {
    return calculateMonthlyStats(transactions, currentMonth, cards);
  }, [transactions, currentMonth, cards]);

  // Add / Edit Transaction
  const handleSaveTransaction = useCallback(
    (
      txData: Omit<Transaction, 'id' | 'createdAt'> & { id?: string; installmentGroupId?: string },
      options?: { autoGenerateRemaining?: boolean; updateEntireSeries?: boolean }
    ) => {
      const uidForValidation = currentUser?.uid || 'local_guest_user';
      const validationTargetId = txData.id || generateSafeId('tx-check');
      try {
        sanitizeTransactionPayload(uidForValidation, txData, validationTargetId, {
          isExistingDoc: Boolean(txData.id),
        });
      } catch (err: any) {
        showToast(err?.message || 'ข้อมูลรายการใช้จ่ายไม่ถูกต้องตามข้อกำหนด');
        return;
      }

      let updatedTxs: Transaction[];
      if (txData.id) {
        if (txData.isInstallment && options?.updateEntireSeries && txData.installmentGroupId) {
          updatedTxs = transactions.map((t) => {
            if (t.installmentGroupId === txData.installmentGroupId) {
              const updatedItem: Transaction = {
                ...t,
                title: txData.title,
                cardId: txData.cardId,
                category: txData.category,
                tags: txData.tags,
                amount: txData.amount,
                totalInstallments: txData.totalInstallments,
                monthlyInstallmentAmount: txData.monthlyInstallmentAmount,
              };
              syncOrQueueTransaction(updatedItem, 'update');
              return updatedItem;
            }
            return t.id === txData.id ? { ...t, ...txData } : t;
          });
          showToast('อัปเดตข้อมูลแผนผ่อนชำระทุกงวดเรียบร้อยแล้ว');
        } else {
          updatedTxs = transactions.map((t) => {
            if (t.id === txData.id) {
              const updatedItem: Transaction = { ...t, ...txData };
              syncOrQueueTransaction(updatedItem, 'update');
              return updatedItem;
            }
            return t;
          });
          showToast('แก้ไขข้อมูลรายการใช้จ่ายเรียบร้อยแล้ว');
        }
      } else {
        if (txData.isInstallment && options?.autoGenerateRemaining) {
          const fullSeries = generateInstallmentSeries(txData, true);
          updatedTxs = [...transactions, ...fullSeries];
          fullSeries.forEach((item) => {
            syncOrQueueTransaction(item, 'create');
          });
          showToast(
            `บันทึกรายการผ่อนชำระและสร้างครบ ${fullSeries.length} งวดล่วงหน้าเรียบร้อยแล้ว`
          );
        } else {
          const newTx: Transaction = {
            ...txData,
            id: generateSafeId('tx'),
            createdAt: new Date().toISOString(),
            version: 1,
          };
          updatedTxs = [newTx, ...transactions];
          syncOrQueueTransaction(newTx, 'create');
          showToast('บันทึกรายการใช้จ่ายใหม่เรียบร้อยแล้ว');
        }
      }

      setTransactions(updatedTxs);
    },
    [currentUser, transactions, syncOrQueueTransaction, showToast]
  );

  // Toggle Transaction Paid status
  const handleTogglePaid = useCallback(
    (txId: string) => {
      setTransactions((prev) =>
        prev.map((t) => {
          if (t.id === txId) {
            const item = { ...t, isPaid: !t.isPaid };
            syncOrQueueTransaction(item, 'update');
            return item;
          }
          return t;
        })
      );
    },
    [syncOrQueueTransaction]
  );

  // Mark all transactions of a card in a cycle as paid (exact same cycle rule as CardSlider & MonthlySummary)
  const handleMarkCardPaid = useCallback(
    (cardId: string, cycleMonth: string) => {
      const card = cards.find((c) => c.id === cardId);
      const todayStr = new Date().toISOString().split('T')[0];
      setTransactions((prev) =>
        prev.map((t) => {
          if (t.cardId === cardId && isTransactionInBillingCycle(t, cycleMonth, cards)) {
            if (t.isPaid) return t;
            const item = { ...t, isPaid: true, paidDate: todayStr };
            syncOrQueueTransaction(item, 'update');
            return item;
          }
          return t;
        })
      );
      showToast(`บันทึกชำระยอดรอบบิล ${formatThaiMonth(cycleMonth)} ของ ${card?.name || 'บัตร'} เรียบร้อยแล้ว`);
    },
    [cards, syncOrQueueTransaction, showToast]
  );

  // Unmark all transactions of a card in a cycle
  const handleUnmarkCardPaid = useCallback(
    (cardId: string, cycleMonth: string) => {
      const card = cards.find((c) => c.id === cardId);
      setTransactions((prev) =>
        prev.map((t) => {
          if (t.cardId === cardId && isTransactionInBillingCycle(t, cycleMonth, cards)) {
            if (!t.isPaid) return t;
            const item = { ...t, isPaid: false, paidDate: undefined };
            syncOrQueueTransaction(item, 'update');
            return item;
          }
          return t;
        })
      );
      showToast(`ยกเลิกสถานะชำระรอบบิล ${formatThaiMonth(cycleMonth)} ของ ${card?.name || 'บัตร'} แล้ว`);
    },
    [cards, syncOrQueueTransaction, showToast]
  );

  // Mark all transactions across all cards for the entire month as paid
  const handleMarkMonthPaid = useCallback(
    (cycleMonth: string) => {
      const todayStr = new Date().toISOString().split('T')[0];
      let affectedCount = 0;
      const updated = transactions.map((t) => {
        if (isTransactionInBillingCycle(t, cycleMonth, cards)) {
          if (t.isPaid) return t;
          affectedCount++;
          const item = { ...t, isPaid: true, paidDate: todayStr };
          syncOrQueueTransaction(item, 'update');
          return item;
        }
        return t;
      });

      setTransactions(updated);
      showToast(`บันทึกชำระยอดรอบเดือน ${formatThaiMonth(cycleMonth)} ครบทุกบัตรเรียบร้อยแล้ว (${affectedCount} รายการ)`);
    },
    [transactions, cards, syncOrQueueTransaction, showToast]
  );

  // Unmark all transactions for the entire month
  const handleUnmarkMonthPaid = useCallback(
    (cycleMonth: string) => {
      setTransactions((prev) =>
        prev.map((t) => {
          if (isTransactionInBillingCycle(t, cycleMonth, cards)) {
            if (!t.isPaid) return t;
            const item = { ...t, isPaid: false, paidDate: undefined };
            syncOrQueueTransaction(item, 'update');
            return item;
          }
          return t;
        })
      );
      showToast(`ยกเลิกสถานะชำระรอบเดือน ${formatThaiMonth(cycleMonth)} ทุกรายการแล้ว`);
    },
    [cards, syncOrQueueTransaction, showToast]
  );

  // Delete Transaction with Confirmation Modal
  const handleDeleteTransaction = useCallback(
    (tx: Transaction) => {
      const isPlan = tx.isInstallment && Boolean(tx.installmentGroupId);
      const planGroup = isPlan
        ? transactions.filter((t) => t.installmentGroupId === tx.installmentGroupId)
        : [];
      const groupCount = planGroup.length;

      setConfirmDialog({
        isOpen: true,
        title: isPlan ? 'ยืนยันการลบรายการผ่อนชำระ' : 'ยืนยันการลบรายการใช้จ่าย',
        message: isPlan
          ? `คุณต้องการลบรายการผ่อนชำระ "${tx.title}" (งวดที่ ${tx.currentInstallment || 1}/${tx.totalInstallments || 1}) ใช่หรือไม่? แผนนี้มีทั้งหมด ${groupCount} งวดในระบบ`
          : `คุณต้องการลบรายการ "${tx.title}" ยอดเงิน ${formatThaiCurrency(tx.amount)} ใช่หรือไม่?`,
        detail: isPlan
          ? `สามารถเลือกลบเฉพาะงวดนี้ หรือลบทุกงวดในแผนผ่อนชำระนี้ออกจากระบบได้`
          : `รายการนี้จะถูกลบออกจากระบบอย่างถาวร`,
        confirmLabel: isPlan && groupCount > 1 ? `ลบทุกงวดในแผน (${groupCount} งวด)` : 'ลบรายการนี้',
        secondaryAction:
          isPlan && groupCount > 1
            ? {
                label: `ลบเฉพาะงวดนี้ (งวด ${tx.currentInstallment || 1})`,
                onClick: () => {
                  setTransactions((prev) => prev.filter((t) => t.id !== tx.id));
                  deleteOrQueueTransaction(tx.id);
                  showToast(`ลบเฉพาะงวดที่ ${tx.currentInstallment || 1} เรียบร้อยแล้ว`);
                  setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
                },
              }
            : undefined,
        onConfirm: () => {
          setTransactions((prev) =>
            isPlan && groupCount > 1
              ? prev.filter((t) => t.installmentGroupId !== tx.installmentGroupId)
              : prev.filter((t) => t.id !== tx.id)
          );
          if (isPlan && groupCount > 1) {
            planGroup.forEach((p) => {
              deleteOrQueueTransaction(p.id);
            });
          } else {
            deleteOrQueueTransaction(tx.id);
          }
          showToast(
            isPlan && groupCount > 1
              ? `ลบแผนผ่อนชำระครบทั้ง ${groupCount} งวดเรียบร้อยแล้ว`
              : 'ลบรายการใช้จ่ายเรียบร้อยแล้ว'
          );
          setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
        },
      });
    },
    [transactions, deleteOrQueueTransaction, showToast, setConfirmDialog]
  );

  return {
    transactions,
    setTransactions,
    availableMonths,
    historicalPastMonths,
    cardBillingDetails,
    dueStatuses,
    urgentDueCount,
    monthlyStats,
    filterTransactions,
    syncOrQueueTransaction,
    deleteOrQueueTransaction,
    deleteTransactionsForCard,
    handleSaveTransaction,
    handleTogglePaid,
    handleMarkCardPaid,
    handleUnmarkCardPaid,
    handleMarkMonthPaid,
    handleUnmarkMonthPaid,
    handleDeleteTransaction,
  };
};
