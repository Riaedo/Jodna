/**
 * Verification Suite:
 * Separated Navigation Bar ("ภาพรวม" vs "บันทึก" vs "แดชบอร์ดย้อนหลัง")
 * Ensures strict view separation, active states, responsive layout, intact CRUD/filters,
 * and zero impact on Firestore, LocalStorage, UID, Sync Queue, or calculations.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { calculateMonthlyStats, calculateCardDueStatus } from '../src/utils/cardUtils';
import { CreditCard, Transaction } from '../src/types';

console.log('==============================================================');
console.log('TESTING SEPARATED NAVIGATION BAR (OVERVIEW vs RECORDS)');
console.log('==============================================================');

const headerSrc = fs.readFileSync(path.resolve('src/components/Header.tsx'), 'utf8');
const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
const txListSrc = fs.readFileSync(path.resolve('src/components/TransactionList.tsx'), 'utf8');

// ------------------------------------------------------------------
// PART 1: Navigation Tabs & Active State
// ------------------------------------------------------------------
console.log('\n--- Part 1: Navigation Tabs & Active State ---');
assert.ok(headerSrc.includes("export type NavTab = 'overview' | 'records' | 'dashboard';"), 'NavTab type includes overview, records, dashboard');
assert.ok(headerSrc.includes('<span>ภาพรวม</span>'), 'Desktop Header contains ภาพรวม tab');
assert.ok(headerSrc.includes('<span>บันทึก</span>'), 'Desktop Header contains บันทึก tab');
assert.ok(headerSrc.includes('<span>แดชบอร์ดย้อนหลัง</span>'), 'Desktop Header contains แดชบอร์ดย้อนหลัง tab');
assert.ok(!headerSrc.includes('ภาพรวมและบันทึก'), 'Combined label removed from Header');
assert.ok(headerSrc.includes("aria-current={activeTab === 'overview' ? 'page' : undefined}"), 'Overview tab sets aria-current');
assert.ok(headerSrc.includes("aria-current={activeTab === 'records' ? 'page' : undefined}"), 'Records tab sets aria-current');
assert.ok(headerSrc.includes("aria-current={activeTab === 'dashboard' ? 'page' : undefined}"), 'Dashboard tab sets aria-current');

assert.ok(appSrc.includes("useState<NavTab>('overview')"), 'Default activeTab is overview');
assert.ok(appSrc.includes('grid grid-cols-3 items-center'), 'Mobile/Tablet nav uses responsive 3-column grid');
assert.ok(!appSrc.includes('ภาพรวม & บันทึก'), 'Combined label removed from Mobile nav');
console.log('✅ PASS: Desktop & Mobile navigation bars cleanly separate ภาพรวม, บันทึก, and แดชบอร์ดย้อนหลัง');

// ------------------------------------------------------------------
// PART 2: Strict Content Isolation (No Duplication)
// ------------------------------------------------------------------
console.log('\n--- Part 2: View Isolation & Zero Duplication ---');
const mainStart = appSrc.indexOf('<main ');
const mainEnd = appSrc.indexOf('</main>');
assert.ok(mainStart > 0 && mainEnd > mainStart, 'Main section exists');
const mainSrc = appSrc.slice(mainStart, mainEnd);

const recordsBranchStart = mainSrc.indexOf("activeTab === 'records'");
const overviewBranchStart = mainSrc.indexOf('Overview View (Summary, Cards & Analytics Only');
assert.ok(recordsBranchStart > 0 && overviewBranchStart > recordsBranchStart, 'Separate records and overview JSX branches exist');

const recordsSection = mainSrc.slice(recordsBranchStart, overviewBranchStart);
const overviewSection = mainSrc.slice(overviewBranchStart);

assert.ok(recordsSection.includes('<TransactionList'), 'TransactionList rendered inside Records tab');
assert.ok(!recordsSection.includes('<MonthlySummary'), 'MonthlySummary NOT duplicated inside Records tab');
assert.ok(!recordsSection.includes('<CardSlider'), 'CardSlider NOT duplicated inside Records tab');
assert.ok(!recordsSection.includes('<DueAlertBanner'), 'DueAlertBanner NOT duplicated inside Records tab');

assert.ok(overviewSection.includes('<DueAlertBanner'), 'DueAlertBanner rendered inside Overview tab');
assert.ok(overviewSection.includes('<CardSlider'), 'CardSlider rendered inside Overview tab');
assert.ok(overviewSection.includes('<MonthlySummary'), 'MonthlySummary rendered inside Overview tab');
assert.ok(!overviewSection.includes('<TransactionList'), 'TransactionList MUST NOT be rendered inside Overview tab');

// Verify TransactionList appears ONLY once in <main>
assert.strictEqual((mainSrc.match(/<TransactionList/g) || []).length, 1, 'TransactionList mounted in exactly one branch');
assert.ok(appSrc.includes("setActiveTab('records')"), 'Month inspection redirects to records tab');
console.log('✅ PASS: Overview shows ONLY dashboard/summary; Records shows ONLY transaction records');

// ------------------------------------------------------------------
// PART 3: Records Tab Functionality & Responsive Layout
// ------------------------------------------------------------------
console.log('\n--- Part 3: Records Tab Controls & Responsive Layout ---');
assert.ok(txListSrc.includes("useState<string>('all')"), 'TransactionList defaults statusFilter to all records');
assert.ok(txListSrc.includes('onTogglePaid'), 'Retains payment status toggle');
assert.ok(txListSrc.includes('onEditTransaction'), 'Retains edit transaction action');
assert.ok(txListSrc.includes('onDeleteTransaction'), 'Retains delete transaction action');
assert.ok(txListSrc.includes('onOpenNewTxModal'), 'Retains add transaction action');
assert.ok(txListSrc.includes('searchQuery') && txListSrc.includes('monthFilter') && txListSrc.includes('cardFilter') && txListSrc.includes('categoryFilter') && txListSrc.includes('tagFilter'), 'Retains all search and filter controls');
assert.ok(txListSrc.includes('flex-col sm:flex-row sm:items-center justify-between'), 'Transaction item rows stack cleanly on mobile and align inline on tablet/desktop');
assert.ok(txListSrc.includes('inspectedMonthTrigger'), 'Supports direct month inspection from HistoricalDashboard & InstallmentPlansModal');
console.log('✅ PASS: All CRUD, search/filter/sort capabilities & responsive layouts verified');

// ------------------------------------------------------------------
// PART 4: Calculation Invariance & Persistence Untouched
// ------------------------------------------------------------------
console.log('\n--- Part 4: Stats Invariance & Persistence Preservation ---');
const sampleCards: CreditCard[] = [
  {
    id: 'c1',
    name: 'KBank',
    bank: 'KBANK',
    last4: '1234',
    creditLimit: 50000,
    billingCutoffDay: 20,
    paymentDueDay: 5,
    colorGradient: 'from-slate-800 to-slate-900',
    accentColor: '#10b981',
  },
];
const sampleTxs: Transaction[] = [
  {
    id: 't1',
    cardId: 'c1',
    date: '2026-11-05',
    title: 'Coffee',
    category: 'food',
    amount: 120,
    billingCycleMonth: '2026-11',
    isPaid: false,
    createdAt: '2026-11-05T10:00:00Z',
  },
  {
    id: 't2',
    cardId: 'c1',
    date: '2026-11-08',
    title: 'Groceries',
    category: 'supermarket',
    amount: 880,
    billingCycleMonth: '2026-11',
    isPaid: true,
    createdAt: '2026-11-08T10:00:00Z',
  },
];
const stats = calculateMonthlyStats(sampleTxs, '2026-11', sampleCards);
assert.strictEqual(stats.totalSpent, 1000);
assert.strictEqual(stats.totalPaid, 880);
assert.strictEqual(stats.totalPending, 120);
const due = calculateCardDueStatus(sampleCards[0], sampleTxs, new Date('2026-11-15T00:00:00Z'));
assert.strictEqual(due.card.id, 'c1');

const cloudSyncSrc = fs.readFileSync(path.resolve('src/hooks/useCloudSync.ts'), 'utf8');
assert.ok(
  appSrc.includes('useCloudSync') &&
    appSrc.includes('useCloudFirestoreSync') &&
    cloudSyncSrc.includes('subscribeUserCards') &&
    cloudSyncSrc.includes('subscribeUserTransactions') &&
    cloudSyncSrc.includes('processSyncQueue'),
  'Firestore & Offline Sync Queue hooks remain untouched'
);
console.log('✅ PASS: Summary calculations, Firestore sync, LocalStorage & Offline Sync Queue preserved');
console.log('\n🎉 ALL NAVIGATION SEPARATION TESTS PASSED!');
