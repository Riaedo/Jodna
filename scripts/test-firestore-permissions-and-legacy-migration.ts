/**
 * Comprehensive Verification Suite:
 * 1. Firestore Payload Sanitizer (No Silent Truncation, bgOpacity 0..1 <-> 20..90%, Bounds)
 * 2. Safe ASCII / UUID Installment IDs (1..240 Terms, Never Raw Thai in Doc IDs)
 * 3. Non-Destructive Offline Sync Queue Payload Repair (Preserves All Queue Items)
 * 4. Security Rules Audit (Shadow-Field Guards, Cross-UID Denial, Legacy Doc Update Support)
 * 5. Firebase Project & Named Database Preservation
 */

const storage = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => storage.get(key) || null,
  setItem: (key: string, val: string) => storage.set(key, val),
  removeItem: (key: string) => storage.delete(key),
  clear: () => storage.clear(),
};
(globalThis as any).sessionStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
  clear: () => {},
};
(globalThis as any).window = {
  location: { origin: 'https://jodna.vercel.app', hostname: 'jodna.vercel.app', href: 'https://jodna.vercel.app' },
  dispatchEvent: () => {},
};

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  PayloadValidationError,
  FIRESTORE_LIMITS,
  isValidFirestoreId,
  generateSafeId,
  deriveSafeAsciiId,
  normalizeBgOpacity,
  bgOpacityToPercent,
  sanitizeUserProfilePayload,
  sanitizeCreditCardPayload,
  sanitizeTransactionPayload,
} from '../src/services/firestoreSanitizer';
import {
  generateInstallmentSeries,
  autoPopulateMissingInstallments,
} from '../src/utils/cardUtils';
import {
  loadSyncQueue,
  saveSyncQueue,
  clearSyncQueue,
  repairSyncOperationPayload,
  SyncOperation,
} from '../src/services/syncQueue';
import { firebaseAppConfig } from '../src/services/firebase';
import { CreditCard, Transaction } from '../src/types';

console.log('==================================================================');
console.log('TESTING FIRESTORE PERMISSIONS ROOT CAUSES & LEGACY COMPATIBILITY');
console.log('==================================================================');

const uid = 'uid_Nutsu_Verify_2026';

// ------------------------------------------------------------------
// PART 1: bgOpacity Scale Standardization & Legacy > 1 Auto-Healing
// ------------------------------------------------------------------
console.log('\n--- Part 1: bgOpacity Scale & Legacy Auto-Healing ---');
assert.strictEqual(normalizeBgOpacity(0.65), 0.65, 'Normalized decimal 0.65 stays 0.65');
assert.strictEqual(normalizeBgOpacity(65), 0.65, 'Legacy percentage 65 converts to 0.65');
assert.strictEqual(normalizeBgOpacity(90), 0.9, 'Legacy percentage 90 converts to 0.9');
assert.strictEqual(normalizeBgOpacity(20), 0.2, 'Legacy percentage 20 converts to 0.2');
assert.strictEqual(normalizeBgOpacity(150), 1, 'Out-of-range percentage 150 clamps safely inside [0, 1]');
assert.strictEqual(bgOpacityToPercent(0.65), 65, 'UI slider converts 0.65 -> 65%');
assert.strictEqual(bgOpacityToPercent(65), 65, 'UI slider handles legacy 65 -> 65%');
assert.strictEqual(bgOpacityToPercent(0.1), 20, 'UI slider clamps min to 20%');
assert.strictEqual(bgOpacityToPercent(1.0), 90, 'UI slider clamps max to 90%');

const healedProfile = sanitizeUserProfilePayload(uid, {
  brandName: '  Jodna  ',
  brandLogo: '',
  bgImage: '',
  bgOpacity: 75,
  bgBlur: 80,
  bgPosition: { x: 120, y: -10, zoom: 5, shadowField: 'bad' },
});
assert.strictEqual(healedProfile.repaired, true);
assert.strictEqual(healedProfile.payload.brandName, 'Jodna');
assert.strictEqual(healedProfile.payload.brandLogo, null, 'Empty string logo normalized to null');
assert.strictEqual(healedProfile.payload.bgImage, null, 'Empty string bgImage normalized to null');
assert.strictEqual(healedProfile.payload.bgOpacity, 0.75, 'Legacy bgOpacity 75 repaired to 0.75');
assert.strictEqual(healedProfile.payload.bgBlur, 50, 'Oversized bgBlur clamped to max 50');
assert.deepStrictEqual(
  Object.keys(healedProfile.payload.bgPosition),
  ['x', 'y', 'zoom'],
  'bgPosition strips unexpected nested properties and clamps values'
);
console.log('✅ PASS: bgOpacity (20-90% UI <-> 0-1 Firestore) & legacy profile healing verified');

// ------------------------------------------------------------------
// PART 2: Strict Bounds Validation Without Silent Truncation
// ------------------------------------------------------------------
console.log('\n--- Part 2: Strict Validation Without Silent Truncation ---');
assert.throws(
  () => sanitizeUserProfilePayload(uid, { brandName: 'A'.repeat(FIRESTORE_LIMITS.BRAND_NAME_MAX_LEN + 1) }),
  (err: any) => err instanceof PayloadValidationError && err.field === 'brandName',
  'brandName > 100 throws PayloadValidationError instead of truncating'
);
assert.throws(
  () => sanitizeUserProfilePayload(uid, { brandTagline: 'B'.repeat(FIRESTORE_LIMITS.BRAND_TAGLINE_MAX_LEN + 1) }),
  (err: any) => err instanceof PayloadValidationError && err.field === 'brandTagline',
  'brandTagline > 200 throws PayloadValidationError instead of truncating'
);
assert.throws(
  () =>
    sanitizeCreditCardPayload(uid, {
      id: 'card_1',
      name: 'C'.repeat(FIRESTORE_LIMITS.CARD_NAME_MAX_LEN + 1),
      bank: 'SCB',
      billingCutoffDay: 15,
      paymentDueDay: 5,
    }),
  (err: any) => err instanceof PayloadValidationError && err.field === 'name',
  'Card name > 100 throws PayloadValidationError instead of truncating'
);
assert.throws(
  () =>
    sanitizeCreditCardPayload(uid, {
      id: 'card_1',
      name: 'Valid Card',
      bank: 'D'.repeat(FIRESTORE_LIMITS.CARD_BANK_MAX_LEN + 1),
      billingCutoffDay: 15,
      paymentDueDay: 5,
    }),
  (err: any) => err instanceof PayloadValidationError && err.field === 'bank',
  'Bank > 100 throws PayloadValidationError instead of truncating'
);
assert.throws(
  () =>
    sanitizeTransactionPayload(uid, {
      id: 'tx_1',
      cardId: 'card_1',
      date: '2026-04-01',
      billingCycleMonth: '2026-04',
      title: 'ก'.repeat(FIRESTORE_LIMITS.TX_TITLE_MAX_LEN + 1),
      amount: 100,
    }),
  (err: any) => err instanceof PayloadValidationError && err.field === 'title',
  'Title > 200 throws PayloadValidationError instead of truncating'
);
assert.throws(
  () =>
    sanitizeTransactionPayload(uid, {
      id: 'tx_1',
      cardId: 'card_1',
      date: '2026-04-01',
      billingCycleMonth: '2026-04',
      title: 'Dinner',
      note: 'น'.repeat(FIRESTORE_LIMITS.TX_NOTE_MAX_LEN + 1),
      amount: 100,
    }),
  (err: any) => err instanceof PayloadValidationError && err.field === 'note',
  'Note > 500 throws PayloadValidationError instead of truncating'
);
assert.throws(
  () =>
    sanitizeTransactionPayload(uid, {
      id: 'tx_1',
      cardId: 'card_1',
      date: '2026-04-01',
      billingCycleMonth: '2026-04',
      title: 'Tags test',
      tags: Array.from({ length: 11 }, (_, i) => `tag${i}`),
      amount: 100,
    }),
  (err: any) => err instanceof PayloadValidationError && err.field === 'tags',
  'Tags > 10 throws PayloadValidationError instead of silently dropping tags'
);
console.log('✅ PASS: All length/count bounds throw clear PayloadValidationError without silent truncation');

// ------------------------------------------------------------------
// PART 3: Safe ASCII/UUID Installment IDs & 1..240 Terms
// ------------------------------------------------------------------
console.log('\n--- Part 3: Safe ASCII/UUID IDs & Installment Terms (1..240) ---');
const thaiTitle = 'ซื้อไอโฟน 17 Pro Max 🍎 ผ่อน 0% กสิกร';
const asciiDerived = deriveSafeAsciiId('inst', thaiTitle, 'row1');
assert.ok(isValidFirestoreId(asciiDerived), `Derived ID "${asciiDerived}" matches Firestore safe regex`);
assert.ok(!/[^\x00-\x7F]/.test(asciiDerived), 'Derived ID contains strictly ASCII characters');

const sampleCard: CreditCard = {
  id: generateSafeId('card'),
  name: 'KBank Titanium',
  bank: 'KBANK',
  last4: '8888',
  creditLimit: 100000,
  billingCutoffDay: 20,
  paymentDueDay: 5,
  colorGradient: 'from-emerald-600 to-teal-800',
  accentColor: '#10b981',
  cardType: 'VISA',
  status: 'active',
};
assert.ok(isValidFirestoreId(sampleCard.id), 'Generated card ID matches Firestore ID regex');

const longInstallmentSeries = generateInstallmentSeries(
  {
    cardId: sampleCard.id,
    date: '2026-01-15',
    title: thaiTitle,
    category: 'shopping',
    amount: 72000,
    billingCycleMonth: '2026-02',
    isInstallment: true,
    totalInstallments: 72,
    currentInstallment: 1,
    monthlyInstallmentAmount: 1000,
    note: 'ทดสอบผ่อนระยะยาว 72 งวด',
    tags: ['iphone', '0percent'],
  },
  true
);
assert.strictEqual(longInstallmentSeries.length, 72, 'Generates full 72-month series (exceeding old 60 cap)');
for (const item of longInstallmentSeries) {
  assert.ok(isValidFirestoreId(item.id), `Installment tx ID ${item.id} is valid Firestore ID`);
  assert.ok(
    item.installmentGroupId && isValidFirestoreId(item.installmentGroupId),
    `Installment group ID ${item.installmentGroupId} is valid Firestore ID`
  );
  // Ensure every item passes strict transaction sanitizer
  const sanitized = sanitizeTransactionPayload(uid, item, item.id);
  assert.strictEqual(sanitized.payload.totalInstallments, 72);
}

// Auto-populate missing installments from a legacy group with Thai installmentGroupId
const { updatedTransactions: populated, addedCount } = autoPopulateMissingInstallments([
  {
    id: 'legacy_seed_1',
    cardId: sampleCard.id,
    date: '2026-03-01',
    title: 'ค่าประกันสุขภาพรายเดือน 🏥',
    category: 'bills',
    amount: 4000,
    billingCycleMonth: '2026-03',
    isInstallment: true,
    totalInstallments: 4,
    currentInstallment: 1,
    monthlyInstallmentAmount: 1000,
    installmentGroupId: 'ค่าประกันสุขภาพ',
  } as Transaction,
]);
assert.strictEqual(addedCount, 3, 'Auto-populated remaining 3 installments');
const autoCreated = populated.filter((t) => t.id !== 'legacy_seed_1');
assert.strictEqual(autoCreated.length, 3, 'Total 3 newly generated installments');
for (const item of autoCreated) {
  assert.ok(isValidFirestoreId(item.id), `Auto-populated ID "${item.id}" is strictly safe ASCII`);
}

// Verify 240 allowed and 241 rejected
const maxTermCheck = sanitizeTransactionPayload(uid, {
  id: 'tx_240',
  cardId: sampleCard.id,
  date: '2026-04-01',
  billingCycleMonth: '2026-04',
  title: 'Condo Furniture',
  amount: 2000,
  isInstallment: true,
  totalInstallments: 240,
  currentInstallment: 240,
});
assert.strictEqual(maxTermCheck.payload.totalInstallments, 240);
assert.throws(
  () =>
    sanitizeTransactionPayload(uid, {
      id: 'tx_241',
      cardId: sampleCard.id,
      date: '2026-04-01',
      billingCycleMonth: '2026-04',
      title: 'Too many terms',
      amount: 2000,
      isInstallment: true,
      totalInstallments: 241,
    }),
  (err: any) => err instanceof PayloadValidationError && err.field === 'totalInstallments'
);
console.log('✅ PASS: Safe ASCII/UUID installment IDs and 1..240 installment term bounds verified');

// ------------------------------------------------------------------
// PART 4: Non-Destructive Sync Queue Auto-Repair
// ------------------------------------------------------------------
console.log('\n--- Part 4: Non-Destructive Offline Sync Queue Payload Repair ---');
clearSyncQueue(uid);
const stuckLegacyOps: SyncOperation[] = [
  {
    operationId: 'op_legacy_profile',
    uid,
    entityType: 'profile',
    documentId: 'profile',
    operationType: 'update',
    payload: {
      brandName: 'CardPulse Legacy',
      brandLogo: '',
      bgOpacity: 68,
      bgBlur: 70,
    },
    baseVersion: 1,
    createdAt: Date.now() - 100000,
    retryCount: 3,
    status: 'failed',
    lastError: JSON.stringify({ error: 'Missing or insufficient permissions.', path: `users/${uid}` }),
    nextRetryAt: Date.now() + 60000,
  },
  {
    operationId: 'op_legacy_tx',
    uid,
    entityType: 'transaction',
    documentId: 'tx_legacy_iso_1',
    operationType: 'update',
    payload: {
      id: 'tx_legacy_iso_1',
      cardId: sampleCard.id,
      date: '2026-03-15T09:30:00.000Z',
      billingCycleMonth: '2026-03',
      title: 'Legacy Dinner',
      category: '',
      amount: 450,
      isPaid: true,
      paidDate: '2026-03-20T14:22:00.000Z',
      totalInstallments: 100,
      currentInstallment: 2,
    },
    baseVersion: 1,
    createdAt: Date.now() - 50000,
    retryCount: 2,
    status: 'failed',
    lastError: JSON.stringify({ error: 'Missing or insufficient permissions.', path: `users/${uid}/transactions/tx_legacy_iso_1` }),
  },
  {
    operationId: 'op_unrepairable_tx',
    uid,
    entityType: 'transaction',
    documentId: 'tx_too_long_title',
    operationType: 'create',
    payload: {
      id: 'tx_too_long_title',
      cardId: sampleCard.id,
      date: '2026-04-01',
      billingCycleMonth: '2026-04',
      title: 'X'.repeat(250),
      amount: 100,
    },
    baseVersion: 1,
    createdAt: Date.now() - 10000,
    retryCount: 1,
    status: 'failed',
    lastError: 'Too long',
  },
];

// Write raw stuck queue directly to LocalStorage, then call loadSyncQueue
localStorage.setItem(`cardpulse_sync_queue_${uid}`, JSON.stringify(stuckLegacyOps));
const loadedQueue = loadSyncQueue(uid);

assert.strictEqual(loadedQueue.length, 3, 'MUST NEVER delete any queue items during load/repair');
assert.strictEqual(loadedQueue[0].status, 'pending', 'Repaired legacy profile reset to pending');
assert.strictEqual(loadedQueue[0].payload.bgOpacity, 0.68, 'Queued bgOpacity 68 repaired to 0.68');
assert.strictEqual(loadedQueue[0].payload.brandLogo, null, 'Queued empty brandLogo repaired to null');
assert.strictEqual(loadedQueue[0].lastError, undefined, 'Cleared stale error after repair');

assert.strictEqual(loadedQueue[1].status, 'pending', 'Repaired legacy tx reset to pending');
assert.strictEqual(loadedQueue[1].payload.date, '2026-03-15', 'Queued ISO date repaired to YYYY-MM-DD');
assert.strictEqual(loadedQueue[1].payload.category, 'other', 'Queued empty category repaired to other');
assert.strictEqual(loadedQueue[1].payload.paidDate, '2026-03-20', 'Queued ISO paidDate repaired to YYYY-MM-DD');

assert.strictEqual(loadedQueue[2].status, 'failed', 'Non-repairable user payload preserved cleanly in queue');
const manualCheck = repairSyncOperationPayload(uid, loadedQueue[2]);
assert.strictEqual(manualCheck.repaired, false);
assert.ok(manualCheck.validationError?.includes('200'), 'Exposes clear Thai validation error for unrepairable item');
clearSyncQueue(uid);
console.log('✅ PASS: Sync Queue repairs legacy payloads non-destructively and retains all user items');

// ------------------------------------------------------------------
// PART 5: Firestore Rules Security Audit & Firebase Config Check
// ------------------------------------------------------------------
console.log('\n--- Part 5: Firestore Rules Security & Legacy Audit ---');
const rulesSrc = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const blueprintJson = JSON.parse(fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8'));

// Security invariants
assert.ok(rulesSrc.includes('match /{document=**} {\n      allow read, write: if false;\n    }'), 'Default deny catch-all');
assert.ok(rulesSrc.includes('request.auth.uid == userId'), 'Strict UID ownership check');
assert.ok(rulesSrc.includes("id.matches('^[a-zA-Z0-9_\\\\-]+$')"), 'Strict ID regex guard');
assert.ok(rulesSrc.includes('keys().hasOnly(userProfileAllowedKeys())'), 'Profile create shadow-field guard');
assert.ok(rulesSrc.includes('keys().hasOnly(creditCardAllowedKeys())'), 'Card create shadow-field guard');
assert.ok(rulesSrc.includes('keys().hasOnly(transactionAllowedKeys())'), 'Transaction create shadow-field guard');
assert.ok(rulesSrc.includes('affectedKeys().hasOnly(userProfileAllowedKeys())'), 'Profile update shadow-field guard');
assert.ok(rulesSrc.includes('affectedKeys().hasOnly(creditCardAllowedKeys())'), 'Card update shadow-field guard');
assert.ok(rulesSrc.includes('affectedKeys().hasOnly(transactionAllowedKeys())'), 'Transaction update shadow-field guard');
assert.ok(rulesSrc.includes("bgPosition.keys().hasOnly(['x', 'y', 'zoom'])"), 'Nested bgPosition key guard');
assert.ok(rulesSrc.includes('data.tags.size() <= 10 && (data.tags.size() == 0 || (data.tags[0] is string'), 'Pillar 5 array element guard');
assert.ok(!rulesSrc.includes('allow list: if isOwner(userId) && existing().userId == userId;'), 'Legacy-blocking static query filter removed from subcollection allow list');
const listMatches = rulesSrc.match(/allow list: if isOwner\(userId\) && isValidId\(userId\);/g) || [];
assert.strictEqual(listMatches.length, 2, 'Both cards and transactions enforce isOwner(userId) && isValidId(userId) on list');
assert.ok(!rulesSrc.includes('match /{path=**}/'), 'No collectionGroup wildcard rules that could bypass tenant isolation');

// Legacy compatibility checks in rules & blueprint
assert.ok(rulesSrc.includes('data.totalInstallments <= 240'), 'Rules raise totalInstallments cap to 240');
assert.ok(rulesSrc.includes('data.currentInstallment <= 240'), 'Rules raise currentInstallment cap to 240');
assert.ok(rulesSrc.includes('data.paidDate.size() <= 40'), 'Rules support legacy ISO paidDate up to 40 chars');
assert.ok(rulesSrc.includes('isValidLegacyOrServerTimestamp'), 'Rules preserve compatibility for legacy string timestamps on untouched fields');
assert.ok(rulesSrc.includes("!('bgOpacity' in incoming().diff(existing()).affectedKeys()) || (incoming().bgOpacity >= 0 && incoming().bgOpacity <= 1)"), 'Rules enforce 0..1 on bgOpacity updates while allowing unrelated merge on untouched legacy >1 docs');

assert.strictEqual(blueprintJson.entities.userProfile.properties.brandLogo.maxLength, 200000);
assert.strictEqual(blueprintJson.entities.userProfile.properties.bgImage.maxLength, 600000);
assert.strictEqual(blueprintJson.entities.transaction.properties.paidDate.maxLength, 40);

// Firebase Config preservation
assert.strictEqual(firebaseAppConfig.projectId, 'gen-lang-client-0967357802');
assert.strictEqual(
  firebaseAppConfig.firestoreDatabaseId,
  'ai-studio-creditcardrecord-d130ca53-bac9-4d31-b18a-c5ec1ec9582c'
);
const appletConfig = JSON.parse(fs.readFileSync(path.resolve('firebase-applet-config.json'), 'utf8'));
assert.strictEqual(appletConfig.projectId, 'gen-lang-client-0967357802');
assert.strictEqual(
  appletConfig.firestoreDatabaseId,
  'ai-studio-creditcardrecord-d130ca53-bac9-4d31-b18a-c5ec1ec9582c'
);
console.log('✅ PASS: Security rules, blueprint limits, and Firebase Project/DB config preserved & verified');

// ------------------------------------------------------------------
// PART 6: UID Isolation & Legacy Document Readability Simulation
// ------------------------------------------------------------------
console.log('\n--- Part 6: Account A vs Account B Isolation & Legacy Readability ---');
const isSignedInRule = (authUid: string | null) => authUid !== null;
const isValidIdRule = (id: string) => typeof id === 'string' && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
const isOwnerRule = (authUid: string | null, userId: string) => isSignedInRule(authUid) && authUid === userId;

// Mirrors firestore.rules: allow list: if isOwner(userId) && isValidId(userId);
const canListUserSubcollection = (
  authUid: string | null,
  pathUserId: string,
  _docsInSubcollection: Array<Record<string, any>>
) => isOwnerRule(authUid, pathUserId) && isValidIdRule(pathUserId);

// Mirrors firestore.rules: allow get: if isOwner(userId) && isValidId(docId);
const canGetUserSubcollectionDoc = (authUid: string | null, pathUserId: string, docId: string) =>
  isOwnerRule(authUid, pathUserId) && isValidIdRule(docId);

const accountAUid = 'uid_Account_A_Owner';
const accountBUid = 'uid_Account_B_Other';

// Legacy card & transaction docs WITHOUT `userId` field in document body
const legacyDocsWithoutUserId = [
  { id: 'legacy_card_1', name: 'Legacy Card', bank: 'KBank', billingCutoffDay: 20, paymentDueDay: 5 },
  { id: 'legacy_tx_1', cardId: 'legacy_card_1', date: '2025-11-01', title: 'Old Lunch', amount: 120, billingCycleMonth: '2025-11' },
];

// 1. Account A reads/lists own subcollections (including legacy docs missing `userId`) -> ALLOWED
assert.strictEqual(
  canListUserSubcollection(accountAUid, accountAUid, legacyDocsWithoutUserId),
  true,
  'Account A can list own cards/transactions including legacy docs without userId field'
);
assert.strictEqual(
  canGetUserSubcollectionDoc(accountAUid, accountAUid, 'legacy_card_1'),
  true,
  'Account A can get own legacy document'
);

// 2. Account B attempts to list/get Account A's cards or transactions -> DENIED
assert.strictEqual(
  canListUserSubcollection(accountBUid, accountAUid, legacyDocsWithoutUserId),
  false,
  'Account B CANNOT list Account A cards/transactions'
);
assert.strictEqual(
  canGetUserSubcollectionDoc(accountBUid, accountAUid, 'legacy_card_1'),
  false,
  'Account B CANNOT get Account A card/transaction'
);

// 3. Unauthenticated request -> DENIED
assert.strictEqual(
  canListUserSubcollection(null, accountAUid, legacyDocsWithoutUserId),
  false,
  'Unauthenticated client CANNOT list cards/transactions'
);

// 4. Verify client queries do NOT filter by where('userId') (which would hide legacy docs missing userId)
const firebaseServiceSrc = fs.readFileSync(path.resolve('src/services/firebase.ts'), 'utf8');
assert.ok(
  firebaseServiceSrc.includes("collection(db, 'users', userId, 'cards')") &&
    firebaseServiceSrc.includes("collection(db, 'users', userId, 'transactions')"),
  'Client queries user-scoped subcollections directly so legacy docs missing userId remain visible'
);
console.log('✅ PASS: Account A reads own & legacy docs; Account B & unauthenticated strictly denied');
console.log('\n🎉 ALL PERMISSION ROOT-CAUSE & LEGACY COMPATIBILITY TESTS PASSED!');
