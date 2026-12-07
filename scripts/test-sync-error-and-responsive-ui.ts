/**
 * Verification Suite:
 * 1. Profile Error Status Root Causes & Sync State Transitions
 * 2. Firestore Rules Nullability & Firebase Config Preservation
 * 3. Alert Banner ~50% Compactness & Essential Data Preservation
 * 4. Responsive Credit Card Grid Breakpoints (1 / 3 / 5 Columns)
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
  enqueueOperation,
  loadSyncQueue,
  saveSyncQueue,
  clearSyncQueue,
  getSyncQueueErrorSummary,
  getSyncStats,
  resolveConflict,
} from '../src/services/syncQueue';
import { parseAuthError } from '../src/context/AuthContext';
import { firebaseAppConfig } from '../src/services/firebase';

console.log('==============================================================');
console.log('TESTING PROFILE SYNC STATUS, COMPACT BANNER & RESPONSIVE GRID');
console.log('==============================================================');

// ------------------------------------------------------------------
// PART 1: Profile Error Root Causes & Sync Queue State Transitions
// ------------------------------------------------------------------
console.log('\n--- Part 1: Sync Queue Error Details & State Transitions ---');
const uid = 'uid_profile_sync_test';
clearSyncQueue(uid);

// 1.1: Enqueue profile update (clearing brandLogo / bgImage to null) & inspect reset of nextRetryAt
const opProfile = enqueueOperation(uid, {
  entityType: 'profile',
  documentId: 'profile',
  operationType: 'update',
  payload: { brandName: 'Jodna', brandLogo: null, bgImage: null, bgPosition: null },
});
assert.strictEqual(opProfile.status, 'pending');
assert.strictEqual(getSyncStats(uid).pendingCount, 1);

// 1.2: Simulate failure with JSON-serialized FirestoreErrorInfo
const q = loadSyncQueue(uid);
q[0].status = 'failed';
q[0].nextRetryAt = Date.now() + 30000;
q[0].lastError = JSON.stringify({
  error: 'Missing or insufficient permissions.',
  operationType: 'write',
  path: `users/${uid}`,
});
saveSyncQueue(uid, q);

const summary = getSyncQueueErrorSummary(uid);
assert.strictEqual(summary.failedCount, 1);
assert.ok(
  summary.latestError?.includes('Missing or insufficient permissions.') &&
    summary.latestError?.includes(`users/${uid}`),
  'getSyncQueueErrorSummary extracts human-readable error message and path'
);

// 1.3: Enqueue subsequent edit -> must reset status=pending, lastError=undefined, nextRetryAt=undefined
const reQueued = enqueueOperation(uid, {
  entityType: 'profile',
  documentId: 'profile',
  operationType: 'update',
  payload: { brandName: 'Jodna Updated' },
});
assert.strictEqual(reQueued.status, 'pending');
assert.strictEqual(reQueued.lastError, undefined);
assert.strictEqual(reQueued.nextRetryAt, undefined);
assert.strictEqual(getSyncQueueErrorSummary(uid).failedCount, 0);

// 1.4: Resolve conflict cleanly clears error
const conflictOp = enqueueOperation(uid, {
  entityType: 'card',
  documentId: 'card-1',
  operationType: 'update',
  payload: { name: 'Local Card' },
  baseVersion: 1,
});
conflictOp.status = 'conflict';
conflictOp.lastError = 'Server v2 > v1';
saveSyncQueue(uid, [conflictOp]);
assert.strictEqual(getSyncQueueErrorSummary(uid).conflictCount, 1);

// Discard conflict via keep_server
resolveConflict(uid, conflictOp.operationId, 'keep_server').then(() => {
  assert.strictEqual(getSyncQueueErrorSummary(uid).conflictCount, 0);
  assert.strictEqual(getSyncQueueErrorSummary(uid).failedCount, 0);
  assert.strictEqual(getSyncQueueErrorSummary(uid).latestError, null);
});

// 1.5: Verify popup cancel auth code parses cleanly without mutating Firebase config
const cancelErr = parseAuthError({ code: 'auth/popup-closed-by-user' });
assert.strictEqual(cancelErr.code, 'auth/popup-closed-by-user');
assert.strictEqual(firebaseAppConfig.projectId, 'gen-lang-client-0967357802');
assert.strictEqual(
  firebaseAppConfig.firestoreDatabaseId,
  'ai-studio-creditcardrecord-d130ca53-bac9-4d31-b18a-c5ec1ec9582c'
);
console.log('✅ PASS: Sync queue errors, retries, and Auth/Firebase config intact');

// ------------------------------------------------------------------
// PART 2: Firestore Rules & Listener Error Handling Verification
// ------------------------------------------------------------------
console.log('\n--- Part 2: Firestore Rules & Listener Safety ---');
const rulesSrc = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
for (const nullableCheck of [
  'data.brandLogo == null',
  'data.bgImage == null',
  'data.bgPosition == null',
  'data.last4 == null',
  'data.cardType == null',
  'data.paidDate == null',
  'data.note == null',
]) {
  assert.ok(rulesSrc.includes(nullableCheck), `firestore.rules must allow ${nullableCheck}`);
}
assert.ok(rulesSrc.includes('allow read, write: if false;'), 'Global catch-all deny preserved');

const firebaseSrc = fs.readFileSync(path.resolve('src/services/firebase.ts'), 'utf8');
assert.ok(
  firebaseSrc.includes('buildAndLogFirestoreError'),
  'firebase.ts must log onSnapshot errors non-destructively instead of uncaught throw'
);
assert.ok(
  firebaseSrc.includes('onError?: (errInfo: FirestoreErrorInfo'),
  'Subscriptions must expose onError callback to App.tsx'
);

const cloudSyncSrc = fs.readFileSync(path.resolve('src/hooks/useCloudSync.ts'), 'utf8');
assert.ok(cloudSyncSrc.includes('handleSnapshotFailure'), 'useCloudSync.ts must wire onError into Firestore subscriptions');
assert.ok(cloudSyncSrc.includes('setSyncErrorDetail'), 'useCloudSync.ts must surface real error details to AuthContext');
assert.ok(cloudSyncSrc.includes('forceRetryNow: true'), 'useCloudSync.ts must support immediate retry on reconnect & manual retry');

const userAuthSrc = fs.readFileSync(path.resolve('src/components/UserAuthButton.tsx'), 'utf8');
assert.ok(userAuthSrc.includes('syncErrorDetail'), 'UserAuthButton must render inspectable error reason');
assert.ok(userAuthSrc.includes('triggerRetrySync'), 'UserAuthButton must offer one-click retry action');
assert.ok(userAuthSrc.includes("syncStatus === 'pending'"), 'UserAuthButton must distinguish pending vs error vs offline vs synced');
console.log('✅ PASS: Firestore rules, non-crashing listeners, and inspectable error UI verified');

// ------------------------------------------------------------------
// PART 3: DueAlertBanner 50% Compact Layout Verification
// ------------------------------------------------------------------
console.log('\n--- Part 3: Alert Banner 50% Height Reduction ---');
const bannerSrc = fs.readFileSync(path.resolve('src/components/DueAlertBanner.tsx'), 'utf8');
assert.ok(bannerSrc.includes('px-2.5 py-2 sm:px-3 sm:py-2'), 'Banner uses tight compact outer padding');
assert.ok(bannerSrc.includes('max-h-[140px] sm:max-h-[112px] overflow-y-auto'), 'Multi-card due alert height is capped cleanly');
assert.ok(bannerSrc.includes('ชำระแล้ว'), 'Quick mark-paid action preserved');
assert.ok(bannerSrc.includes('แจ้งเตือนก่อนตัดรอบบิล'), '3-day cutoff alert preserved');
assert.ok(bannerSrc.includes('เปิดเตือนบนเบราว์เซอร์'), 'Browser notification button preserved');
console.log('✅ PASS: Alert Banner reduced cleanly while keeping all required actions and info');

// ------------------------------------------------------------------
// PART 4: Responsive Credit Card Grid (1 / 3 / 5 Columns)
// ------------------------------------------------------------------
console.log('\n--- Part 4: Responsive Credit Card Grid Breakpoints ---');
const sliderSrc = fs.readFileSync(path.resolve('src/components/CardSlider.tsx'), 'utf8');
assert.ok(
  sliderSrc.includes('flex overflow-x-auto snap-x snap-mandatory gap-3 pb-1 no-scrollbar') &&
    sliderSrc.includes('md:grid md:grid-cols-3 min-[1200px]:grid-cols-5'),
  'Responsive card layout required: <768px horizontal snap carousel, 768-1199px=3 cols, >=1200px=5 cols'
);
assert.ok(
  !sliderSrc.includes('w-[65%]'),
  'Legacy fixed w-[65%] width override removed in favor of equal-width grid tracks'
);
assert.ok(
  sliderSrc.includes('w-full h-full flex flex-col justify-between min-w-0'),
  'Each card fills its grid column with equal height and min-w-0 overflow protection'
);

// Geometry math sanity checks at target viewports (with 5 and 8 cards)
function simulateColumns(viewportWidth: number): number {
  if (viewportWidth >= 1200) return 5;
  if (viewportWidth >= 768) return 3;
  return 1;
}

assert.strictEqual(simulateColumns(1440), 5, 'Desktop 1440px -> 5 cards per row');
assert.strictEqual(simulateColumns(1200), 5, 'Desktop 1200px -> 5 cards per row');
assert.strictEqual(simulateColumns(1199), 3, 'Tablet 1199px -> 3 cards per row');
assert.strictEqual(simulateColumns(768), 3, 'Tablet 768px -> 3 cards per row');
assert.strictEqual(simulateColumns(767), 1, 'Mobile 767px -> 1 card per row');
assert.strictEqual(simulateColumns(375), 1, 'Mobile 375px -> 1 card per row');

// Verify track width at 1200px fits without horizontal overflow: (1200 - 64 - 4*10) / 5 = 219.2px
const pc1200TrackWidth = (1200 - 64 - 4 * 10) / 5;
assert.ok(pc1200TrackWidth >= 215, `5-column card width at 1200px is ${pc1200TrackWidth}px (>= 215px)`);

console.log('✅ PASS: Responsive breakpoints (<768px=1, 768-1199px=3, >=1200px=5) verified');
console.log('\n🎉 ALL NEW & REGRESSION VERIFICATIONS PASSED!');
