import {
  CreditCard,
  Transaction,
  CardCutoffAlertStatus,
} from '../../types';

/**
 * Calculates billing cycle month (YYYY-MM) for a transaction date based on card's cut-off day.
 * If transaction day <= cut-off day, it belongs to the current month's statement.
 * If transaction day > cut-off day, it belongs to next month's statement.
 */
export const calculateBillingCycle = (dateStr: string, cutoffDay: number): string => {
  const parts = dateStr.split('-');
  let year = parseInt(parts[0], 10);
  let month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);

  if (day > cutoffDay) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  return `${year}-${String(month).padStart(2, '0')}`;
};

/**
 * Resolves the billing cycle month (YYYY-MM) for a transaction.
 * If cards are provided, calculates dynamically based on card's billing cut-off day.
 */
export const getTransactionBillingCycleMonth = (
  tx: Transaction,
  cards?: CreditCard[]
): string => {
  if (tx.isInstallment && tx.billingCycleMonth) {
    return tx.billingCycleMonth;
  }
  if (cards && tx.cardId && tx.date) {
    const card = cards.find((c) => c.id === tx.cardId);
    if (card?.billingCutoffDay) {
      return calculateBillingCycle(tx.date, card.billingCutoffDay);
    }
  }
  return tx.billingCycleMonth || (tx.date ? tx.date.slice(0, 7) : '');
};

/**
 * Calculates next billing cycle month given a start cycle (YYYY-MM) and offset number of months.
 */
export const getNextBillingMonth = (monthStr: string, offsetMonths: number = 1): string => {
  const parts = monthStr.split('-');
  let year = parseInt(parts[0], 10);
  let month = parseInt(parts[1], 10) + offsetMonths;

  while (month > 12) {
    month -= 12;
    year += 1;
  }
  while (month < 1) {
    month += 12;
    year -= 1;
  }

  return `${year}-${String(month).padStart(2, '0')}`;
};

/**
 * Calculates the exact month difference between two billing cycles (YYYY-MM).
 * Positive if toCycle is after fromCycle, negative if before.
 */
export const calculateMonthDifference = (fromCycle: string, toCycle: string): number => {
  if (!fromCycle || !toCycle) return 0;
  const [fromY, fromM] = fromCycle.split('-').map(Number);
  const [toY, toM] = toCycle.split('-').map(Number);
  if (isNaN(fromY) || isNaN(fromM) || isNaN(toY) || isNaN(toM)) return 0;
  return (toY - fromY) * 12 + (toM - fromM);
};

/**
 * Calculates whether a card is within 3 days before its billing cut-off day (0 to 3 days).
 * Returns status, days remaining until cutoff, and formatted alert message.
 */
export const calculateCardCutoffAlertStatus = (
  card: CreditCard,
  referenceDate: Date = new Date()
): CardCutoffAlertStatus => {
  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth();
  const refDay = referenceDate.getDate();

  // Reference date at start of day (midnight)
  const todayZero = new Date(refYear, refMonth, refDay, 0, 0, 0, 0);

  // Check cut-off date in current month:
  const daysInCurrentMonth = new Date(refYear, refMonth + 1, 0).getDate();
  const actualCutoffDayThisMonth = Math.min(card.billingCutoffDay, daysInCurrentMonth);
  let cutoffDate = new Date(refYear, refMonth, actualCutoffDayThisMonth, 0, 0, 0, 0);

  // If this month's cutoff date has already passed, target next month's cutoff:
  if (cutoffDate.getTime() < todayZero.getTime()) {
    const nextMonth = refMonth + 1;
    const nextYear = nextMonth > 11 ? refYear + 1 : refYear;
    const normalizedMonth = nextMonth % 12;
    const daysInNextMonth = new Date(nextYear, normalizedMonth + 1, 0).getDate();
    const actualCutoffDayNextMonth = Math.min(card.billingCutoffDay, daysInNextMonth);
    cutoffDate = new Date(nextYear, normalizedMonth, actualCutoffDayNextMonth, 0, 0, 0, 0);
  }

  // Calculate difference in whole calendar days:
  const diffMs = cutoffDate.getTime() - todayZero.getTime();
  const daysUntilCutoff = Math.round(diffMs / (1000 * 60 * 60 * 24));

  // Alert condition: 0 to 3 days before cutoff (แจ้งเตือนล่วงหน้า 3 วันก่อนถึงวันตัดรอบบิล)
  const isNearCutoff = daysUntilCutoff >= 0 && daysUntilCutoff <= 3;

  let label = '';
  if (daysUntilCutoff === 0) {
    label = 'ตัดรอบบิลวันนี้!';
  } else if (daysUntilCutoff === 1) {
    label = 'ตัดรอบพรุ่งนี้ (อีก 1 วัน)';
  } else if (daysUntilCutoff === 2) {
    label = 'อีก 2 วันตัดรอบบิล';
  } else if (daysUntilCutoff === 3) {
    label = 'อีก 3 วันตัดรอบบิล';
  } else {
    label = `อีก ${daysUntilCutoff} วันตัดรอบ`;
  }

  const cutoffDateStr = `${cutoffDate.getFullYear()}-${String(cutoffDate.getMonth() + 1).padStart(2, '0')}-${String(cutoffDate.getDate()).padStart(2, '0')}`;

  return {
    cardId: card.id,
    isNearCutoff,
    daysUntilCutoff,
    cutoffDate,
    cutoffDateStr,
    label,
  };
};

/**
 * Computes a map of cardId -> CardCutoffAlertStatus for all cards
 */
export const calculateAllCardsCutoffAlerts = (
  cards: CreditCard[],
  referenceDate: Date = new Date()
): Map<string, CardCutoffAlertStatus> => {
  const map = new Map<string, CardCutoffAlertStatus>();
  cards.forEach((card) => {
    map.set(card.id, calculateCardCutoffAlertStatus(card, referenceDate));
  });
  return map;
};

export const formatThaiDate = (dateStr: string): string => {
  if (!dateStr) return '';
  const [year, month, day] = dateStr.split('-');
  const thaiYear = parseInt(year, 10) + 543;
  const monthNames = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
  ];
  const mIndex = parseInt(month, 10) - 1;
  return `${parseInt(day, 10)} ${monthNames[mIndex] || month} ${thaiYear}`;
};

export const formatThaiMonth = (monthStr: string): string => {
  if (!monthStr) return '';
  const [year, month] = monthStr.split('-');
  const thaiYear = parseInt(year, 10) + 543;
  const fullMonths = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
  ];
  const mIndex = parseInt(month, 10) - 1;
  return `${fullMonths[mIndex] || month} ${thaiYear}`;
};

/**
 * Computes exact statement cycle start, cut-off end, and payment due dates for a given card and cycle month.
 */
export const getCardBillingCyclePeriod = (
  card: CreditCard,
  cycleMonthStr: string
): {
  startDateStr: string;
  endDateStr: string;
  periodLabel: string;
  dueDateStr: string;
  dueDateLabel: string;
  cutoffDayLabel: string;
} => {
  const [yearStr, monthStr] = cycleMonthStr.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10); // 1-12

  // Cut-off date in target month (cycle month)
  const daysInTargetMonth = new Date(year, month, 0).getDate();
  const actualCutoffDay = Math.min(card.billingCutoffDay, daysInTargetMonth);
  const endDate = new Date(year, month - 1, actualCutoffDay);

  // Previous month cut-off date
  let prevYear = year;
  let prevMonth = month - 1;
  if (prevMonth < 1) {
    prevMonth = 12;
    prevYear -= 1;
  }
  const daysInPrevMonth = new Date(prevYear, prevMonth, 0).getDate();
  const actualPrevCutoffDay = Math.min(card.billingCutoffDay, daysInPrevMonth);
  const prevCutoffDate = new Date(prevYear, prevMonth - 1, actualPrevCutoffDay);

  // Cycle start date is 1 day after previous month's cut-off
  const startDate = new Date(prevCutoffDate);
  startDate.setDate(startDate.getDate() + 1);

  // Payment due date:
  // If paymentDueDay < billingCutoffDay: due in next month relative to cycle cut-off month
  // Else: due in same month
  let dueYear = year;
  let dueMonth = month;
  if (card.paymentDueDay < card.billingCutoffDay) {
    dueMonth += 1;
    if (dueMonth > 12) {
      dueMonth = 1;
      dueYear += 1;
    }
  }
  const daysInDueMonth = new Date(dueYear, dueMonth, 0).getDate();
  const actualDueDay = Math.min(card.paymentDueDay, daysInDueMonth);
  const dueDate = new Date(dueYear, dueMonth - 1, actualDueDay);

  const pad = (n: number) => String(n).padStart(2, '0');
  const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  const startDateStr = toIso(startDate);
  const endDateStr = toIso(endDate);
  const dueDateStr = toIso(dueDate);

  const thaiShortMonths = [
    'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
  ];
  const thaiShortYear = (y: number) => (y + 543).toString().slice(-2);

  const startLabel = `${startDate.getDate()} ${thaiShortMonths[startDate.getMonth()]}`;
  const endLabel = `${endDate.getDate()} ${thaiShortMonths[endDate.getMonth()]} '${thaiShortYear(endDate.getFullYear())}`;
  const periodLabel = `${startLabel} - ${endLabel}`;
  const dueDateLabel = `${dueDate.getDate()} ${thaiShortMonths[dueDate.getMonth()]} '${thaiShortYear(dueDate.getFullYear())}`;
  const cutoffDayLabel = `ตัดรอบทุกวันที่ ${card.billingCutoffDay}`;

  return {
    startDateStr,
    endDateStr,
    periodLabel,
    dueDateStr,
    dueDateLabel,
    cutoffDayLabel,
  };
};
