import {
  CreditCard,
  Transaction,
  MonthlyStats,
  TransactionCategory,
  CardMonthlyBillingDetail,
  CardDueStatus,
} from '../../types';
import {
  getTransactionBillingCycleMonth,
  getNextBillingMonth,
  getCardBillingCyclePeriod,
} from './billingCycle';
import { isFutureInstallmentHidden } from './installment';

const parseTimestampSafe = (val?: string): number => {
  if (!val || typeof val !== 'string') return 0;
  const parsed = Date.parse(val);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Canonical charge amount for a transaction within a single billing cycle.
 * Installment transactions contribute their monthly installment amount.
 */
export const getTransactionChargeAmount = (tx: Transaction): number => {
  return tx.isInstallment && tx.monthlyInstallmentAmount
    ? tx.monthlyInstallmentAmount
    : tx.amount;
};

/**
 * Canonical predicate determining whether a transaction belongs to a given billing cycle
 * and should be included in card & monthly summary calculations.
 */
export const isTransactionInBillingCycle = (
  tx: Transaction,
  cycleMonth: string,
  cards?: CreditCard[],
  referenceDate: Date = new Date()
): boolean => {
  if (cards && isFutureInstallmentHidden(tx, cards, referenceDate)) {
    return false;
  }
  const txCycle = cards ? getTransactionBillingCycleMonth(tx, cards) : tx.billingCycleMonth;
  return txCycle === cycleMonth;
};

export const formatThaiCurrency = (amount: number): string => {
  return new Intl.NumberFormat('th-TH', {
    style: 'currency',
    currency: 'THB',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
};

export const calculateMonthlyStats = (
  transactions: Transaction[],
  monthStr: string,
  cards?: CreditCard[],
  referenceDate: Date = new Date()
): MonthlyStats => {
  const filtered = transactions.filter((t) =>
    isTransactionInBillingCycle(t, monthStr, cards, referenceDate)
  );

  let totalSpent = 0;
  let totalPaid = 0;
  let totalPending = 0;
  const categoryBreakdown: { [category in TransactionCategory]?: number } = {};
  const cardBreakdown: { [cardId: string]: number } = {};

  filtered.forEach((t) => {
    const charge = getTransactionChargeAmount(t);
    totalSpent += charge;

    if (t.isPaid) {
      totalPaid += charge;
    } else {
      totalPending += charge;
    }

    categoryBreakdown[t.category] = (categoryBreakdown[t.category] || 0) + charge;
    cardBreakdown[t.cardId] = (cardBreakdown[t.cardId] || 0) + charge;
  });

  return {
    month: monthStr,
    totalSpent,
    totalDue: totalPending,
    totalPaid,
    totalPending,
    categoryBreakdown,
    cardBreakdown,
  };
};

export interface HistoricalTrendItem {
  month: string;
  monthLabel: string;
  totalSpent: number;
  totalPaid: number;
  totalPending: number;
  txCount: number;
  installmentAmount: number;
}

export interface HistoricalDashboardData {
  timeframe: '3m' | '6m' | '12m' | 'all';
  selectedMonths: string[];
  trends: HistoricalTrendItem[];
  totalSpent: number;
  totalPaid: number;
  totalPending: number;
  avgMonthlySpent: number;
  highestMonth: { month: string; amount: number } | null;
  lowestMonth: { month: string; amount: number } | null;
  topCategories: { category: TransactionCategory; amount: number; percentage: number }[];
  cardSpending: { cardId: string; amount: number; percentage: number }[];
  momGrowth: number | null; // % change between latest 2 months
  totalTxCount: number;
}

export const calculateHistoricalDashboard = (
  transactions: Transaction[],
  allMonths: string[], // sorted descending e.g. ["2026-10", "2026-09", ...]
  timeframe: '3m' | '6m' | '12m' | 'all',
  cards?: CreditCard[],
  referenceDate: Date = new Date()
): HistoricalDashboardData => {
  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth() + 1; // 1-12
  const currentCycleStr = `${refYear}-${String(refMonth).padStart(2, '0')}`;

  // TASK 1: Ensure NO future months exist in the dashboard analytics.
  // Generate exact historical continuous periods ending at currentCycleStr.
  let targetMonths: string[];
  if (timeframe === '3m') {
    // Current 1 + 2 past = 3 months
    targetMonths = [0, -1, -2].map((offset) => getNextBillingMonth(currentCycleStr, offset));
  } else if (timeframe === '6m') {
    // Current 1 + 5 past = 6 months
    targetMonths = [0, -1, -2, -3, -4, -5].map((offset) => getNextBillingMonth(currentCycleStr, offset));
  } else if (timeframe === '12m') {
    // Current 1 + 11 past = 12 months
    targetMonths = Array.from({ length: 12 }, (_, i) => getNextBillingMonth(currentCycleStr, -i));
  } else {
    // "all": from earliest past transaction cycle up to current cycle (strictly no future cycles)
    let earliestCycle = currentCycleStr;
    transactions.forEach((tx) => {
      const cycle = cards ? getTransactionBillingCycleMonth(tx, cards) : (tx.billingCycleMonth || (tx.date ? tx.date.slice(0, 7) : ''));
      if (cycle && cycle <= currentCycleStr && cycle < earliestCycle) {
        earliestCycle = cycle;
      }
    });

    allMonths.forEach((m) => {
      if (m <= currentCycleStr && m < earliestCycle) {
        earliestCycle = m;
      }
    });

    const monthsList: string[] = [];
    let curr = currentCycleStr;
    while (curr >= earliestCycle || monthsList.length < 6) {
      monthsList.push(curr);
      curr = getNextBillingMonth(curr, -1);
      if (monthsList.length >= 120) break; // Safety cutoff 10 years
    }
    targetMonths = monthsList;
  }

  // Reverse so trends are chronological (older -> newer) for bar/trend visualization
  const chronologicalMonths = [...targetMonths].reverse();

  let totalSpent = 0;
  let totalPaid = 0;
  let totalPending = 0;
  let totalTxCount = 0;
  const categoryTotals: { [cat in TransactionCategory]?: number } = {};
  const cardTotals: { [cardId: string]: number } = {};

  const trends: HistoricalTrendItem[] = chronologicalMonths.map((m) => {
    const monthTxs = transactions.filter((t) => {
      const txCycle = cards ? getTransactionBillingCycleMonth(t, cards) : t.billingCycleMonth;
      // Strictly exclude any future transaction cycle
      if (txCycle > currentCycleStr) return false;
      // Exclude future installments if still hidden
      if (cards && isFutureInstallmentHidden(t, cards, referenceDate)) return false;
      return txCycle === m;
    });
    let mSpent = 0;
    let mPaid = 0;
    let mPending = 0;
    let mInstallment = 0;

    monthTxs.forEach((t) => {
      const charge = t.isInstallment && t.monthlyInstallmentAmount ? t.monthlyInstallmentAmount : t.amount;
      mSpent += charge;
      if (t.isPaid) {
        mPaid += charge;
      } else {
        mPending += charge;
      }
      if (t.isInstallment) {
        mInstallment += charge;
      }

      categoryTotals[t.category] = (categoryTotals[t.category] || 0) + charge;
      cardTotals[t.cardId] = (cardTotals[t.cardId] || 0) + charge;
    });

    totalSpent += mSpent;
    totalPaid += mPaid;
    totalPending += mPending;
    totalTxCount += monthTxs.length;

    const [year, month] = m.split('-');
    const thaiShortMonths = [
      'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
      'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
    ];
    const monthLabel = `${thaiShortMonths[parseInt(month, 10) - 1]} '${(parseInt(year, 10) + 543).toString().slice(-2)}`;

    return {
      month: m,
      monthLabel,
      totalSpent: mSpent,
      totalPaid: mPaid,
      totalPending: mPending,
      txCount: monthTxs.length,
      installmentAmount: mInstallment,
    };
  });

  const activeMonthCount = Math.max(1, targetMonths.length);
  const avgMonthlySpent = Math.round(totalSpent / activeMonthCount);

  // Highest and lowest spending months
  let highestMonth: { month: string; amount: number } | null = null;
  let lowestMonth: { month: string; amount: number } | null = null;

  trends.forEach((item) => {
    if (!highestMonth || item.totalSpent > highestMonth.amount) {
      highestMonth = { month: item.month, amount: item.totalSpent };
    }
    if (!lowestMonth || (item.totalSpent > 0 && item.totalSpent < lowestMonth.amount)) {
      lowestMonth = { month: item.month, amount: item.totalSpent };
    }
  });

  // Top categories sorted
  const topCategories = (Object.keys(categoryTotals) as TransactionCategory[])
    .map((cat) => ({
      category: cat,
      amount: categoryTotals[cat] || 0,
      percentage: totalSpent > 0 ? Math.round(((categoryTotals[cat] || 0) / totalSpent) * 100) : 0,
    }))
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  // Card spending sorted
  const cardSpending = Object.keys(cardTotals)
    .map((cId) => ({
      cardId: cId,
      amount: cardTotals[cId] || 0,
      percentage: totalSpent > 0 ? Math.round(((cardTotals[cId] || 0) / totalSpent) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  // Month-over-month change for latest 2 months in targetMonths
  let momGrowth: number | null = null;
  if (targetMonths.length >= 2) {
    const latestMonth = targetMonths[0]; // e.g. 2026-10
    const prevMonth = targetMonths[1]; // e.g. 2026-09
    const latestSpent = trends.find((t) => t.month === latestMonth)?.totalSpent || 0;
    const prevSpent = trends.find((t) => t.month === prevMonth)?.totalSpent || 0;
    if (prevSpent > 0) {
      momGrowth = Math.round(((latestSpent - prevSpent) / prevSpent) * 100);
    }
  }

  return {
    timeframe,
    selectedMonths: targetMonths,
    trends,
    totalSpent,
    totalPaid,
    totalPending,
    avgMonthlySpent,
    highestMonth,
    lowestMonth,
    topCategories,
    cardSpending,
    momGrowth,
    totalTxCount,
  };
};

/**
 * Single Source of Truth: Calculates billing totals and payment state for a single card in a billing cycle.
 * Used identically by CardSlider, MonthlySummary, and DueAlertBanner.
 */
export const getCardCycleBillingSummary = (
  card: CreditCard,
  cards: CreditCard[],
  transactions: Transaction[],
  cycleMonth: string,
  referenceDate: Date = new Date()
): CardMonthlyBillingDetail => {
  const effectiveCards = cards.length > 0 ? cards : [card];
  const cyclePeriod = getCardBillingCyclePeriod(card, cycleMonth);

  const cardTxs = transactions.filter(
    (t) =>
      t.cardId === card.id &&
      isTransactionInBillingCycle(t, cycleMonth, effectiveCards, referenceDate)
  );

  let totalSpent = 0;
  let totalPaid = 0;
  let totalPending = 0;
  let installmentCount = 0;
  let installmentAmount = 0;

  cardTxs.forEach((t) => {
    const charge = getTransactionChargeAmount(t);
    totalSpent += charge;

    if (t.isPaid) {
      totalPaid += charge;
    } else {
      totalPending += charge;
    }

    if (t.isInstallment) {
      installmentCount += 1;
      installmentAmount += charge;
    }
  });

  // A cycle is marked Paid only when it has transactions and every transaction in the cycle is paid
  const isPaid = cardTxs.length > 0 && cardTxs.every((t) => Boolean(t.isPaid));

  return {
    card,
    cycleMonth,
    cyclePeriod,
    totalSpent,
    totalPaid,
    totalPending,
    txCount: cardTxs.length,
    installmentCount,
    installmentAmount,
    isPaid,
    transactions: cardTxs,
  };
};

/**
 * Calculates per-card spending and payment details for a specific monthly billing cycle.
 * Incorporates each card's individual cut-off date and due date, aggregating into the month.
 */
export const getMonthlyCardBillingDetails = (
  cards: CreditCard[],
  transactions: Transaction[],
  cycleMonth: string,
  referenceDate: Date = new Date()
): CardMonthlyBillingDetail[] => {
  return cards.map((card) =>
    getCardCycleBillingSummary(card, cards, transactions, cycleMonth, referenceDate)
  );
};

/**
 * Computes due status for a given card using the canonical billing cycle summary.
 * When `targetCycleMonth` is provided, aligns strictly with that selected billing month.
 * Otherwise, determines the active upcoming due cycle relative to `referenceDate`.
 */
export const calculateCardDueStatus = (
  card: CreditCard,
  transactions: Transaction[],
  referenceDate: Date = new Date(),
  allCards?: CreditCard[],
  targetCycleMonth?: string
): CardDueStatus => {
  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth();
  const refDay = referenceDate.getDate();
  const todayZero = new Date(refYear, refMonth, refDay, 0, 0, 0, 0);

  const formatIsoDate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  let cycleMonthStr: string;
  let nextDueDateStr: string;
  let cutoffDateStr: string;
  let daysRemaining: number;

  if (targetCycleMonth) {
    cycleMonthStr = targetCycleMonth;
    const period = getCardBillingCyclePeriod(card, targetCycleMonth);
    nextDueDateStr = period.dueDateStr;
    cutoffDateStr = period.endDateStr;
    const [dueY, dueM, dueD] = period.dueDateStr.split('-').map(Number);
    const dueZero = new Date(dueY, dueM - 1, dueD, 0, 0, 0, 0);
    daysRemaining = Math.round((dueZero.getTime() - todayZero.getTime()) / (1000 * 60 * 60 * 24));
  } else {
    const daysInRefMonth = new Date(refYear, refMonth + 1, 0).getDate();
    const tentativeDueDay = Math.min(card.paymentDueDay, daysInRefMonth);
    const tentativeDueDate = new Date(refYear, refMonth, tentativeDueDay, 0, 0, 0, 0);

    const diffDaysFromTentative = Math.round(
      (tentativeDueDate.getTime() - todayZero.getTime()) / (1000 * 60 * 60 * 24)
    );

    let activeDueDate = tentativeDueDate;
    if (diffDaysFromTentative < -1) {
      let nextMonth = refMonth + 1;
      let nextYear = refYear;
      if (nextMonth > 11) {
        nextMonth = 0;
        nextYear += 1;
      }
      const daysInNextMonth = new Date(nextYear, nextMonth + 1, 0).getDate();
      activeDueDate = new Date(nextYear, nextMonth, Math.min(card.paymentDueDay, daysInNextMonth), 0, 0, 0, 0);
    }

    daysRemaining = Math.round(
      (activeDueDate.getTime() - todayZero.getTime()) / (1000 * 60 * 60 * 24)
    );

    let cutoffMonth = activeDueDate.getMonth();
    let cutoffYear = activeDueDate.getFullYear();
    if (card.paymentDueDay < card.billingCutoffDay) {
      cutoffMonth -= 1;
      if (cutoffMonth < 0) {
        cutoffMonth = 11;
        cutoffYear -= 1;
      }
    }
    const daysInCutoffMonth = new Date(cutoffYear, cutoffMonth + 1, 0).getDate();
    const cutoffDate = new Date(
      cutoffYear,
      cutoffMonth,
      Math.min(card.billingCutoffDay, daysInCutoffMonth),
      0,
      0,
      0,
      0
    );

    cycleMonthStr = `${cutoffYear}-${String(cutoffMonth + 1).padStart(2, '0')}`;
    nextDueDateStr = formatIsoDate(activeDueDate);
    cutoffDateStr = formatIsoDate(cutoffDate);
  }

  const effectiveCards = allCards && allCards.length > 0 ? allCards : [card];
  const summary = getCardCycleBillingSummary(
    card,
    effectiveCards,
    transactions,
    cycleMonthStr,
    referenceDate
  );

  let severity: CardDueStatus['severity'] = 'normal';
  if (summary.isPaid) {
    severity = 'paid';
  } else if (summary.totalPending <= 0) {
    severity = 'normal';
  } else if (daysRemaining < 0) {
    severity = 'overdue';
  } else if (daysRemaining <= 3) {
    severity = 'critical';
  } else if (daysRemaining <= 7) {
    severity = 'warning';
  } else {
    severity = 'normal';
  }

  return {
    card,
    nextDueDate: nextDueDateStr,
    cutoffDate: cutoffDateStr,
    daysRemaining,
    severity,
    cycleAmount: summary.totalPending,
    pendingAmount: summary.totalPending,
    totalSpent: summary.totalSpent,
    isPaid: summary.isPaid,
    cycleMonth: cycleMonthStr,
  };
};

export interface BillingCycleTopItem {
  rank: number;
  title: string;
  count: number;
  percentage: number;
  totalAmount: number;
  category: TransactionCategory;
}

/**
 * Computes the Top N (default 5) most frequently used transaction items within a specific billing cycle.
 * - Filters strictly to valid transactions belonging to `cycleMonth` (never mixes other cycles).
 * - Excludes deleted/invalid transactions (empty titles, non-finite or negative amounts).
 * - Calculates proportional progress bar percentage with highest-frequency item at 100%.
 */
export const getTopFrequentItemsForBillingCycle = (
  transactions: Transaction[],
  cards: CreditCard[],
  cycleMonth: string,
  limit: number = 5
): BillingCycleTopItem[] => {
  if (!Array.isArray(transactions) || !cycleMonth || limit <= 0) {
    return [];
  }

  interface ItemAccumulator {
    title: string;
    count: number;
    totalAmount: number;
    lastTimestampMs: number;
    category: TransactionCategory;
  }

  const itemMap = new Map<string, ItemAccumulator>();

  for (const tx of transactions) {
    if (!tx || typeof tx.title !== 'string') continue;
    const cleanTitle = tx.title.trim().replace(/\s+/g, ' ');
    if (!cleanTitle) continue;
    if (!Number.isFinite(tx.amount) || tx.amount < 0) continue;

    const txCycle = getTransactionBillingCycleMonth(tx, cards);
    if (txCycle !== cycleMonth) continue;

    const charge =
      tx.isInstallment && tx.monthlyInstallmentAmount && Number.isFinite(tx.monthlyInstallmentAmount)
        ? tx.monthlyInstallmentAmount
        : tx.amount;

    const txTimestampMs = Math.max(
      parseTimestampSafe(tx.date),
      parseTimestampSafe(tx.updatedAt),
      parseTimestampSafe(tx.createdAt)
    );

    const key = cleanTitle.toLowerCase();
    const existing = itemMap.get(key);
    if (existing) {
      existing.count += 1;
      existing.totalAmount += charge;
      if (txTimestampMs >= existing.lastTimestampMs) {
        existing.lastTimestampMs = txTimestampMs;
        existing.title = cleanTitle;
        existing.category = tx.category;
      }
    } else {
      itemMap.set(key, {
        title: cleanTitle,
        count: 1,
        totalAmount: charge,
        lastTimestampMs: txTimestampMs,
        category: tx.category,
      });
    }
  }

  if (itemMap.size === 0) {
    return [];
  }

  const sorted = Array.from(itemMap.values())
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (b.totalAmount !== a.totalAmount) return b.totalAmount - a.totalAmount;
      if (b.lastTimestampMs !== a.lastTimestampMs) return b.lastTimestampMs - a.lastTimestampMs;
      return a.title.localeCompare(b.title, 'th');
    })
    .slice(0, limit);

  const maxCount = sorted[0]?.count || 0;

  return sorted.map((item, index) => ({
    rank: index + 1,
    title: item.title,
    count: item.count,
    percentage: maxCount > 0 ? Math.round((item.count / maxCount) * 100) : 0,
    totalAmount: item.totalAmount,
    category: item.category,
  }));
};
