import { CreditCard, Transaction } from '../../types';
import {
  generateSafeId,
  deriveSafeAsciiId,
  isValidFirestoreId,
} from '../../services/firestoreSanitizer';
import { getNextBillingMonth, calculateMonthDifference } from './billingCycle';

/**
 * Calculates the transaction date for a future installment month.
 * Keeps the same day-of-month, clamped to the maximum days in that target month.
 */
export const getInstallmentDate = (startDateStr: string, offsetMonths: number): string => {
  const [startYear, startMonth, startDay] = startDateStr.split('-').map(Number);
  let targetYear = startYear;
  let targetMonth = startMonth + offsetMonths;

  while (targetMonth > 12) {
    targetMonth -= 12;
    targetYear += 1;
  }
  while (targetMonth < 1) {
    targetMonth += 12;
    targetYear -= 1;
  }

  const daysInMonth = new Date(targetYear, targetMonth, 0).getDate();
  const targetDay = Math.min(startDay, daysInMonth);

  return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
};

export interface ShiftScheduleResult {
  shiftedItems: Transaction[];
  monthDelta: number;
  hasCollision: boolean;
  collisionDetails?: {
    cycleMonth: string;
    conflictingInstallmentNum: number;
    targetInstallmentNum: number;
  };
  hasPaidSubsequent: boolean;
  paidSubsequentNums: number[];
}

/**
 * Calculates the shifted schedule for an entire installment plan when moving installment N.
 * - Leaves prior installments (< N) completely unchanged.
 * - Shifts installment N and all subsequent installments (>= N) by monthDelta.
 * - Detects collisions within the same plan (e.g. if moving N backward into N-1's cycle).
 * - Identifies if any subsequent installments are already paid.
 */
export const calculateShiftedInstallmentSchedule = (
  allPlanItems: Transaction[],
  targetInstallment: Transaction,
  newCycle: string,
  newDate: string,
  newNote?: string
): ShiftScheduleResult => {
  const currentInst = targetInstallment.currentInstallment || 1;
  const oldCycle = targetInstallment.billingCycleMonth || (targetInstallment.date ? targetInstallment.date.slice(0, 7) : '');
  const monthDelta = calculateMonthDifference(oldCycle, newCycle);

  const projectedCycles = new Map<number, string>();
  const shiftedItems: Transaction[] = [];
  const paidSubsequentNums: number[] = [];

  const sortedPlan = [...allPlanItems].sort(
    (a, b) => (a.currentInstallment || 1) - (b.currentInstallment || 1)
  );

  for (const item of sortedPlan) {
    const instNum = item.currentInstallment || 1;
    if (instNum < currentInst) {
      projectedCycles.set(instNum, item.billingCycleMonth);
    } else if (item.id === targetInstallment.id) {
      projectedCycles.set(instNum, newCycle);
      const updatedItem: Transaction = {
        ...item,
        billingCycleMonth: newCycle,
        date: newDate,
        note: newNote !== undefined ? (newNote.trim() || undefined) : item.note,
      };
      shiftedItems.push(updatedItem);
    } else {
      const nextCycle = getNextBillingMonth(item.billingCycleMonth, monthDelta);
      projectedCycles.set(instNum, nextCycle);

      if (item.isPaid) {
        paidSubsequentNums.push(instNum);
      }

      const updatedItem: Transaction = {
        ...item,
        billingCycleMonth: nextCycle,
        date: item.date, // Strictly preserve original transaction purchase date!
      };
      shiftedItems.push(updatedItem);
    }
  }

  let hasCollision = false;
  let collisionDetails: ShiftScheduleResult['collisionDetails'] = undefined;

  const cycleToInstMap = new Map<string, number>();
  for (const [instNum, cycle] of projectedCycles.entries()) {
    if (cycleToInstMap.has(cycle)) {
      hasCollision = true;
      collisionDetails = {
        cycleMonth: cycle,
        conflictingInstallmentNum: cycleToInstMap.get(cycle)!,
        targetInstallmentNum: instNum,
      };
      break;
    }
    cycleToInstMap.set(cycle, instNum);
  }

  return {
    shiftedItems,
    monthDelta,
    hasCollision,
    collisionDetails,
    hasPaidSubsequent: paidSubsequentNums.length > 0,
    paidSubsequentNums,
  };
};

/**
 * Generates an array of installment transactions for subsequent billing cycles.
 */
export const generateInstallmentSeries = (
  baseTx: Omit<Transaction, 'id' | 'createdAt'> & { id?: string },
  generateRemaining: boolean = true
): Transaction[] => {
  const safeBaseId =
    baseTx.id && isValidFirestoreId(baseTx.id) ? baseTx.id : generateSafeId('tx');

  if (!baseTx.isInstallment || !baseTx.totalInstallments || !baseTx.monthlyInstallmentAmount) {
    return [
      {
        ...baseTx,
        id: safeBaseId,
        createdAt: new Date().toISOString(),
      } as Transaction,
    ];
  }

  const total = baseTx.totalInstallments;
  const current = baseTx.currentInstallment || 1;
  const groupId =
    baseTx.installmentGroupId && isValidFirestoreId(baseTx.installmentGroupId)
      ? baseTx.installmentGroupId
      : generateSafeId('inst-grp');
  const baseNote = baseTx.note ? baseTx.note.replace(/\s*\(งวดที่.*?\)/, '').trim() : '';

  if (!generateRemaining) {
    return [
      {
        ...baseTx,
        id: safeBaseId,
        installmentGroupId: groupId,
        createdAt: new Date().toISOString(),
      } as Transaction,
    ];
  }

  const series: Transaction[] = [];

  for (let instNum = current; instNum <= total; instNum++) {
    const offset = instNum - current;
    const targetCycle = getNextBillingMonth(baseTx.billingCycleMonth, offset);
    const targetDate = getInstallmentDate(baseTx.date, offset);
    const noteText = baseNote
      ? `${baseNote} (งวดที่ ${instNum}/${total})`
      : `ผ่อนชำระงวดที่ ${instNum}/${total}`;
    const candidateId = `tx-${groupId}-${instNum}`;
    const safeItemId =
      offset === 0 && baseTx.id && isValidFirestoreId(baseTx.id)
        ? baseTx.id
        : isValidFirestoreId(candidateId)
        ? candidateId
        : generateSafeId(`tx-inst-${instNum}`);

    series.push({
      ...baseTx,
      id: safeItemId,
      currentInstallment: instNum,
      billingCycleMonth: targetCycle,
      date: targetDate,
      installmentGroupId: groupId,
      isPaid: offset === 0 ? Boolean(baseTx.isPaid) : false,
      note: noteText,
      createdAt: new Date().toISOString(),
    });
  }

  return series;
};

/**
 * Checks existing transactions and generates any missing installments for subsequent billing cycles.
 * Ensures existing installment plans automatically appear across all future billing months.
 */
export const autoPopulateMissingInstallments = (
  transactions: Transaction[]
): { updatedTransactions: Transaction[]; addedCount: number } => {
  const newlyCreated: Transaction[] = [];

  // Group transactions by plan
  const groupedPlans = new Map<string, Transaction[]>();

  transactions.forEach((t) => {
    if (t.isInstallment && t.totalInstallments && t.totalInstallments > 1) {
      const key =
        t.installmentGroupId && isValidFirestoreId(t.installmentGroupId)
          ? t.installmentGroupId
          : deriveSafeAsciiId(
              'plan',
              `${t.cardId}-${t.title.replace(/\s+/g, '')}-${t.totalInstallments}`
            );
      const list = groupedPlans.get(key) || [];
      list.push(t);
      groupedPlans.set(key, list);
    }
  });

  groupedPlans.forEach((planTxs, key) => {
    const existingInstNums = new Set(planTxs.map((t) => t.currentInstallment || 1));
    const sorted = [...planTxs].sort(
      (a, b) => (a.currentInstallment || 1) - (b.currentInstallment || 1)
    );
    const refTx = sorted[0];
    const total = refTx.totalInstallments || 1;
    const monthlyAmt =
      refTx.monthlyInstallmentAmount ||
      Math.round((refTx.amount / total) * 100) / 100;
    const groupId =
      refTx.installmentGroupId && isValidFirestoreId(refTx.installmentGroupId)
        ? refTx.installmentGroupId
        : key;
    const baseNote = refTx.note ? refTx.note.replace(/\s*\(งวดที่.*?\)/, '').trim() : '';

    for (let inst = 1; inst <= total; inst++) {
      if (!existingInstNums.has(inst)) {
        const offset = inst - (refTx.currentInstallment || 1);
        const targetCycle = getNextBillingMonth(refTx.billingCycleMonth, offset);
        const targetDate = getInstallmentDate(refTx.date, offset);
        const rawItemId = `tx-${groupId}-${inst}`;
        const safeItemId = isValidFirestoreId(rawItemId)
          ? rawItemId
          : deriveSafeAsciiId('tx', `${groupId}-${inst}`, String(inst));

        const newInstTx: Transaction = {
          id: safeItemId,
          cardId: refTx.cardId,
          date: targetDate,
          title: refTx.title,
          category: refTx.category,
          tags: refTx.tags ? [...refTx.tags] : ['ผ่อน 0%'],
          amount: refTx.amount,
          billingCycleMonth: targetCycle,
          isInstallment: true,
          totalInstallments: total,
          currentInstallment: inst,
          monthlyInstallmentAmount: monthlyAmt,
          installmentGroupId: groupId,
          note: baseNote
            ? `${baseNote} (งวดที่ ${inst}/${total})`
            : `ผ่อนชำระงวดที่ ${inst}/${total}`,
          isPaid: false,
          createdAt: new Date().toISOString(),
        };

        newlyCreated.push(newInstTx);
      }
    }
  });

  if (newlyCreated.length === 0) {
    return { updatedTransactions: transactions, addedCount: 0 };
  }

  return {
    updatedTransactions: [...transactions, ...newlyCreated],
    addedCount: newlyCreated.length,
  };
};

/**
 * Determines whether an installment transaction is for a cycle after the current month
 * and has not yet reached that cycle's statement cut-off date.
 *
 * Rules:
 * 1. Non-installment transactions are never hidden.
 * 2. If it is an installment:
 *    - Check if its billingCycleMonth is strictly after the current month.
 *    - If cycle > currentMonth: check if today has passed the card's cutoff date for that cycle.
 *    - If today <= cutoff date, it is HIDDEN from the credit card spending list (TransactionList).
 *    - Once today > cutoff date, it is revealed in the list.
 * 3. In the all-installments table (InstallmentPlansModal), it is always displayed.
 */
export const isFutureInstallmentHidden = (
  tx: Transaction,
  cards: CreditCard[],
  referenceDate: Date = new Date()
): boolean => {
  if (!tx.isInstallment) return false;

  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth() + 1; // 1-12
  const currentMonthStr = `${refYear}-${String(refMonth).padStart(2, '0')}`;

  const cycleMonth = tx.billingCycleMonth || (tx.date ? tx.date.slice(0, 7) : currentMonthStr);

  // If this installment belongs to current month or past months, it is not a future installment
  if (cycleMonth <= currentMonthStr) {
    return false;
  }

  // Find the corresponding card to get the statement cut-off day
  const card = cards.find((c) => c.id === tx.cardId);
  const cutoffDay = card ? card.billingCutoffDay : 15;

  const [cycleYearStr, cycleMonthNumStr] = cycleMonth.split('-');
  const cycleYear = parseInt(cycleYearStr, 10);
  const cycleMonthNum = parseInt(cycleMonthNumStr, 10);

  // Days in that cycle month
  const daysInCycleMonth = new Date(cycleYear, cycleMonthNum, 0).getDate();
  const actualCutoffDay = Math.min(cutoffDay, daysInCycleMonth);

  // Statement cut-off timestamp for that specific cycle (end of that day: 23:59:59.999)
  const cutoffTimestamp = new Date(
    cycleYear,
    cycleMonthNum - 1,
    actualCutoffDay,
    23,
    59,
    59,
    999
  ).getTime();

  // If today is past that cycle's statement cut-off, it is no longer hidden
  return referenceDate.getTime() <= cutoffTimestamp;
};
