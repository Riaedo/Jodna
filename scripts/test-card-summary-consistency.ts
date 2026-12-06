import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { CreditCard, Transaction } from '../src/types';
import {
  calculateMonthlyStats,
  getMonthlyCardBillingDetails,
  calculateCardDueStatus,
  isTransactionInBillingCycle,
  getTransactionChargeAmount,
} from '../src/utils/cardUtils';

const refDate = new Date('2026-12-05T10:00:00');
const selectedMonth = '2026-12';

const cards: CreditCard[] = [
  {
    id: 'ktc-visa',
    name: 'KTC VISA PLATINUM',
    bank: 'เคทีซี',
    last4: '4321',
    creditLimit: 50000,
    billingCutoffDay: 20,
    paymentDueDay: 10, // paymentDueDay < billingCutoffDay (classic cycle mismatch repro)
    colorGradient: 'from-slate-800 to-slate-900',
    accentColor: '#ef4444',
  },
  {
    id: 'kbank-passion',
    name: 'KBank Passion',
    bank: 'กสิกรไทย',
    last4: '9876',
    creditLimit: 100000,
    billingCutoffDay: 5,
    paymentDueDay: 25, // paymentDueDay > billingCutoffDay
    colorGradient: 'from-emerald-800 to-slate-900',
    accentColor: '#10b981',
  },
  {
    id: 'scb-empty',
    name: 'SCB Empty Card',
    bank: 'ไทยพาณิชย์',
    last4: '0000',
    creditLimit: 30000,
    billingCutoffDay: 15,
    paymentDueDay: 5,
    colorGradient: 'from-purple-800 to-slate-900',
    accentColor: '#a855f7',
  },
];

// Initial transactions:
// - KTC 2026-11 cycle: ฿999 (paid) -> must NOT leak into 2026-12
// - KTC 2026-12 cycle:
//   * Nov 25 regular tx ฿600.85 (after Nov 20 cutoff -> belongs to 2026-12 even if stored billingCycleMonth is stale '2026-11')
//   * Dec 02 installment 1/3 monthly ฿400 (belongs to 2026-12)
//   * Jan 02 installment 2/3 monthly ฿400 (future installment 2027-01 -> hidden & excluded from 2026-12)
//   Total KTC 2026-12 = ฿1,000.85
// - KBank 2026-12 cycle:
//   * Nov 10 regular tx ฿2,500 (after Nov 5 cutoff -> belongs to 2026-12)
const baseTxs: Transaction[] = [
  {
    id: 'ktc-prev-paid',
    cardId: 'ktc-visa',
    date: '2026-11-10',
    title: 'Prev Cycle Dinner',
    category: 'food',
    amount: 999,
    billingCycleMonth: '2026-11',
    isPaid: true,
    createdAt: '2026-11-10T10:00:00Z',
  },
  {
    id: 'ktc-dec-1',
    cardId: 'ktc-visa',
    date: '2026-11-25',
    title: 'Supermarket',
    category: 'supermarket',
    amount: 600.85,
    billingCycleMonth: '2026-11', // Intentionally stale; cutoff=20 means Nov 25 is in 2026-12
    isPaid: false,
    createdAt: '2026-11-25T10:00:00Z',
  },
  {
    id: 'ktc-dec-inst-1',
    cardId: 'ktc-visa',
    date: '2026-12-02',
    title: 'Gadget 0%',
    category: 'shopping',
    amount: 1200,
    isInstallment: true,
    totalInstallments: 3,
    currentInstallment: 1,
    monthlyInstallmentAmount: 400,
    installmentGroupId: 'grp-gadget',
    billingCycleMonth: '2026-12',
    isPaid: false,
    createdAt: '2026-12-02T10:00:00Z',
  },
  {
    id: 'ktc-jan-inst-2',
    cardId: 'ktc-visa',
    date: '2027-01-02',
    title: 'Gadget 0%',
    category: 'shopping',
    amount: 1200,
    isInstallment: true,
    totalInstallments: 3,
    currentInstallment: 2,
    monthlyInstallmentAmount: 400,
    installmentGroupId: 'grp-gadget',
    billingCycleMonth: '2027-01',
    isPaid: false,
    createdAt: '2026-12-02T10:00:00Z',
  },
  {
    id: 'kbank-dec-1',
    cardId: 'kbank-passion',
    date: '2026-11-10',
    title: 'Flight Ticket',
    category: 'travel',
    amount: 2500,
    billingCycleMonth: '2026-12',
    isPaid: false,
    createdAt: '2026-11-10T10:00:00Z',
  },
];

// 1. Single Source of Truth parity when unpaid
{
  const details = getMonthlyCardBillingDetails(cards, baseTxs, selectedMonth, refDate);
  const stats = calculateMonthlyStats(baseTxs, selectedMonth, cards, refDate);
  const ktcDetail = details.find((d) => d.card.id === 'ktc-visa')!;
  const kbankDetail = details.find((d) => d.card.id === 'kbank-passion')!;
  const emptyDetail = details.find((d) => d.card.id === 'scb-empty')!;
  const ktcDue = calculateCardDueStatus(cards[0], baseTxs, refDate, cards, selectedMonth);
  const emptyDue = calculateCardDueStatus(cards[2], baseTxs, refDate, cards, selectedMonth);

  assert.strictEqual(Number(ktcDetail.totalSpent.toFixed(2)), 1000.85, 'KTC totalSpent matches cutoff + installment');
  assert.strictEqual(Number(ktcDetail.totalPending.toFixed(2)), 1000.85, 'KTC unpaid pending equals totalSpent');
  assert.strictEqual(ktcDetail.isPaid, false);
  assert.strictEqual(Number(ktcDue.cycleAmount.toFixed(2)), 1000.85, 'CardDueStatus matches MonthlySummary exactly');
  assert.strictEqual(Number((ktcDue.totalSpent || 0).toFixed(2)), 1000.85);
  assert.strictEqual(ktcDue.cycleMonth, selectedMonth);

  assert.strictEqual(kbankDetail.totalSpent, 2500);
  assert.strictEqual(Number(stats.totalSpent.toFixed(2)), 3500.85);
  assert.strictEqual(stats.totalPaid, 0);
  assert.strictEqual(Number(stats.totalPending.toFixed(2)), 3500.85);

  // Empty card must NOT falsely show Paid
  assert.strictEqual(emptyDetail.txCount, 0);
  assert.strictEqual(emptyDetail.isPaid, false);
  assert.strictEqual(emptyDetail.totalPending, 0);
  assert.strictEqual(emptyDue.isPaid, false);
  assert.strictEqual(emptyDue.severity, 'normal');

  console.log('✅ PASS 1: Single Source of Truth parity across CardSlider, MonthlySummary & DueStatus');
}

// 2. Mark KTC VISA PLATINUM paid -> CardSlider shows ฿0 & 0% utilization; MonthlySummary moves ฿1,000.85 to Paid
const paidKtcTxs = baseTxs.map((t) =>
  t.cardId === 'ktc-visa' && isTransactionInBillingCycle(t, selectedMonth, cards, refDate)
    ? { ...t, isPaid: true, paidDate: '2026-12-05' }
    : t
);

{
  const details = getMonthlyCardBillingDetails(cards, paidKtcTxs, selectedMonth, refDate);
  const stats = calculateMonthlyStats(paidKtcTxs, selectedMonth, cards, refDate);
  const ktcDetail = details.find((d) => d.card.id === 'ktc-visa')!;
  const ktcDue = calculateCardDueStatus(cards[0], paidKtcTxs, refDate, cards, selectedMonth);

  assert.strictEqual(ktcDetail.isPaid, true, 'KTC cycle marked paid');
  assert.strictEqual(Number(ktcDetail.totalSpent.toFixed(2)), 1000.85, 'KTC total billed remains 1,000.85');
  assert.strictEqual(Number(ktcDetail.totalPaid.toFixed(2)), 1000.85, 'KTC paid total equals 1,000.85');
  assert.strictEqual(ktcDetail.totalPending, 0, 'CardSlider remaining balance must be ฿0 when paid');
  assert.strictEqual(ktcDue.isPaid, true);
  assert.strictEqual(ktcDue.cycleAmount, 0);
  assert.strictEqual(ktcDue.pendingAmount, 0);
  assert.strictEqual(ktcDue.severity, 'paid');

  // MonthlySummary totals stay in exact sync
  assert.strictEqual(Number(stats.totalSpent.toFixed(2)), 3500.85);
  assert.strictEqual(Number(stats.totalPaid.toFixed(2)), 1000.85, 'MonthlySummary Paid includes KTC');
  assert.strictEqual(Number(stats.totalPending.toFixed(2)), 2500, 'MonthlySummary Pending deducts KTC');

  // Verify previous month and future installment were untouched
  assert.strictEqual(paidKtcTxs.find((t) => t.id === 'ktc-jan-inst-2')!.isPaid, false);

  console.log('✅ PASS 2: Paid card resets CardSlider balance to ฿0 and syncs MonthlySummary Paid/Pending');
}

// 3. Add a NEW unpaid transaction to an already-paid card -> CardSlider shows ONLY the new unpaid amount
const paidPlusNewUnpaidTxs: Transaction[] = [
  ...paidKtcTxs,
  {
    id: 'ktc-dec-new-unpaid',
    cardId: 'ktc-visa',
    date: '2026-12-05',
    title: 'Coffee After Payment',
    category: 'food',
    amount: 349.15,
    billingCycleMonth: '2026-12',
    isPaid: false,
    createdAt: '2026-12-05T12:00:00Z',
  },
];

{
  const details = getMonthlyCardBillingDetails(cards, paidPlusNewUnpaidTxs, selectedMonth, refDate);
  const stats = calculateMonthlyStats(paidPlusNewUnpaidTxs, selectedMonth, cards, refDate);
  const ktcDetail = details.find((d) => d.card.id === 'ktc-visa')!;
  const ktcDue = calculateCardDueStatus(cards[0], paidPlusNewUnpaidTxs, refDate, cards, selectedMonth);

  assert.strictEqual(ktcDetail.isPaid, false, 'New unpaid tx flips isPaid back to false');
  assert.strictEqual(Number(ktcDetail.totalSpent.toFixed(2)), 1350);
  assert.strictEqual(Number(ktcDetail.totalPaid.toFixed(2)), 1000.85);
  assert.strictEqual(Number(ktcDetail.totalPending.toFixed(2)), 349.15, 'CardSlider shows ONLY new unpaid amount');
  assert.strictEqual(Number(ktcDue.cycleAmount.toFixed(2)), 349.15);

  assert.strictEqual(Number(stats.totalSpent.toFixed(2)), 3850);
  assert.strictEqual(Number(stats.totalPaid.toFixed(2)), 1000.85);
  assert.strictEqual(Number(stats.totalPending.toFixed(2)), 2849.15);

  const installmentSum = paidPlusNewUnpaidTxs
    .filter((t) => t.isInstallment && isTransactionInBillingCycle(t, selectedMonth, cards, refDate))
    .reduce((sum, t) => sum + getTransactionChargeAmount(t), 0);
  assert.strictEqual(installmentSum, 400, 'Installment total excludes hidden future installment');

  console.log('✅ PASS 3: New unpaid transaction after payment shows only new unpaid balance');
}

// 4. Switching selected month updates both CardSlider and MonthlySummary together
{
  const prevMonth = '2026-11';
  const prevDetails = getMonthlyCardBillingDetails(cards, baseTxs, prevMonth, refDate);
  const prevStats = calculateMonthlyStats(baseTxs, prevMonth, cards, refDate);
  const prevKtc = prevDetails.find((d) => d.card.id === 'ktc-visa')!;
  const prevKtcDue = calculateCardDueStatus(cards[0], baseTxs, refDate, cards, prevMonth);

  assert.strictEqual(prevKtc.totalSpent, 999);
  assert.strictEqual(prevKtc.totalPaid, 999);
  assert.strictEqual(prevKtc.totalPending, 0);
  assert.strictEqual(prevKtc.isPaid, true);
  assert.strictEqual(prevKtcDue.cycleAmount, 0);
  assert.strictEqual(prevKtcDue.isPaid, true);
  assert.strictEqual(prevStats.totalPaid, 999);
  assert.strictEqual(prevStats.totalPending, 0);

  console.log('✅ PASS 4: Month switching keeps CardSlider and MonthlySummary synchronized');
}

// 5. Static component wiring assertions
{
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  const sliderSrc = fs.readFileSync(path.resolve('src/components/CardSlider.tsx'), 'utf8');
  const summarySrc = fs.readFileSync(path.resolve('src/components/MonthlySummary.tsx'), 'utf8');

  assert.ok(appSrc.includes('cardBillingDetails={cardBillingDetails}'), 'App passes shared cardBillingDetails');
  assert.ok(sliderSrc.includes('billingDetail.totalPending'), 'CardSlider displays remaining totalPending');
  assert.ok(sliderSrc.includes('ยอดรอบนี้') && sliderSrc.includes('ชำระแล้ว'), 'CardSlider preserves Thai labels');
  assert.ok(summarySrc.includes('externalCardBillingDetails'), 'MonthlySummary accepts shared cardBillingDetails');
  assert.ok(
    summarySrc.includes('ยอดที่ต้องชำระ (ค้างจ่าย)') && summarySrc.includes('ชำระแล้ว'),
    'MonthlySummary preserves Thai labels'
  );

  console.log('✅ PASS 5: Component wiring and Thai UI labels verified');
}

console.log('\n🎉 ALL CARD & SUMMARY CONSISTENCY TESTS PASSED!');
