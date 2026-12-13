import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const rootDir = process.cwd();

function read(relPath: string): string {
  return fs.readFileSync(path.join(rootDir, relPath), 'utf8');
}

// 1. Verify index.html viewport meta tag
const indexHtml = read('index.html');
assert.match(
  indexHtml,
  /<meta\s+name="viewport"\s+content="width=device-width,\s*initial-scale=1\.0,\s*maximum-scale=1\.0,\s*user-scalable=no,\s*viewport-fit=cover"\s*\/>/,
  'index.html must include the exact mobile no-zoom viewport meta tag'
);
console.log('✓ 1. index.html viewport meta tag prevents mobile zoom and supports viewport-fit=cover');

// 2. Verify src/index.css global overflow, touch-action, and 16px mobile input font-size
const indexCss = read('src/index.css');
assert.ok(indexCss.includes('max-width: 100vw;'), 'src/index.css must cap root width to 100vw');
assert.ok(indexCss.includes('overflow-x: hidden;'), 'src/index.css must hide horizontal overflow');
assert.ok(indexCss.includes('touch-action: manipulation;'), 'src/index.css must set touch-action: manipulation');
assert.match(
  indexCss,
  /@media\s*\(max-width:\s*768px\)[\s\S]*?input[\s\S]*?select[\s\S]*?textarea[\s\S]*?font-size:\s*16px\s*!important;/,
  'src/index.css must enforce 16px !important font-size on inputs/selects/textareas at max-width: 768px'
);
console.log('✓ 2. src/index.css prevents double-tap zoom, horizontal drift, and iOS input auto-zoom');

// 3. Verify reference-counted body scroll lock hook
const scrollLockHook = read('src/hooks/useLockBodyScroll.ts');
assert.match(scrollLockHook, /export\s+(const|function)\s+useLockBodyScroll/, 'useLockBodyScroll hook must be exported');
assert.ok(scrollLockHook.includes("overflow = 'hidden'"), 'useLockBodyScroll must lock body overflow');
console.log('✓ 3. src/hooks/useLockBodyScroll.ts exists and locks background scrolling');

// 4. Verify all 11 modals + UserAuthButton auth-error modal
const modalFiles = [
  'src/components/TransactionModal.tsx',
  'src/components/CardModal.tsx',
  'src/components/EditInstallmentModal.tsx',
  'src/components/InstallmentPlansModal.tsx',
  'src/components/ExportCsvModal.tsx',
  'src/components/BackgroundModal.tsx',
  'src/components/BrandCustomizationModal.tsx',
  'src/components/ReorderCardsModal.tsx',
  'src/components/ConflictModal.tsx',
  'src/components/DiagnosticsModal.tsx',
  'src/components/ConfirmModal.tsx',
  'src/components/UserAuthButton.tsx',
];

for (const file of modalFiles) {
  const src = read(file);
  assert.ok(
    src.includes('useLockBodyScroll'),
    `${file} must import and invoke useLockBodyScroll`
  );
  assert.ok(
    src.includes('w-[calc(100vw-1.5rem)]'),
    `${file} must constrain modal width with w-[calc(100vw-1.5rem)]`
  );
  assert.ok(
    src.includes('max-h-[90dvh]'),
    `${file} must constrain modal height with max-h-[90dvh]`
  );
  assert.ok(
    src.includes('overflow-x-hidden'),
    `${file} must prevent horizontal overflow inside modal`
  );
}
console.log(`✓ 4. All ${modalFiles.length} modal components enforce mobile viewport sizing, overflow-x-hidden, and scroll lock`);

// 5. Verify Main Views & Charts overflow protection
const layoutFiles = [
  { path: 'src/App.tsx', tokens: ['max-w-[100vw]', 'overflow-x-hidden', 'min-w-0'] },
  { path: 'src/components/Header.tsx', tokens: ['max-w-[calc(100vw-1.5rem)]', 'min-w-0'] },
  { path: 'src/components/CardSlider.tsx', tokens: ['min-w-0', 'flex-wrap', 'max-w-full overflow-hidden', 'flex overflow-x-auto snap-x snap-mandatory gap-3 pb-1 no-scrollbar', 'shrink-0 snap-center', 'mt-2 flex items-center justify-between px-1 md:hidden', 'w-7 h-7 rounded-full', 'text-[11px] text-slate-400 tabular-nums'] },
  { path: 'src/components/MonthlySummary.tsx', tokens: ['min-w-0', 'overflow-hidden'] },
  { path: 'src/components/TransactionList.tsx', tokens: ['min-w-0', 'max-w-full'] },
  { path: 'src/components/HistoricalDashboard.tsx', tokens: ['overflow-x-auto', 'max-w-full', 'flex-wrap'] },
  { path: 'src/components/CategoryPieChart.tsx', tokens: ['min-w-0', 'overflow-hidden'] },
  { path: 'src/components/CategoryTrendLineChart.tsx', tokens: ['overflow-x-auto', 'max-w-full', 'min-w-0'] },
  { path: 'src/components/YearOverYearTrendChart.tsx', tokens: ['overflow-x-auto', 'max-w-full', 'min-w-0'] },
];

for (const item of layoutFiles) {
  const src = read(item.path);
  for (const token of item.tokens) {
    assert.ok(
      src.includes(token),
      `${item.path} must contain mobile responsiveness guard "${token}"`
    );
  }
}
assert.ok(indexCss.includes('.no-scrollbar'), 'src/index.css must define .no-scrollbar utility');
console.log(`✓ 5. All ${layoutFiles.length} main view and chart components include mobile overflow & carousel guards`);

// 6. Verify MonthlySummary & CategoryPieChart compact layout updates
const summarySrc = read('src/components/MonthlySummary.tsx');
assert.ok(!summarySrc.includes('จ่ายแล้วในรอบนี้'), 'MonthlySummary must remove green จ่ายแล้วในรอบนี้ pill button');
assert.ok(!summarySrc.includes('รวมยอดตามรอบบิลของแต่ละบัตรเครดิต'), 'MonthlySummary must remove redundant subtitle below badge');
assert.ok(!summarySrc.includes('การคำนวณรอบบิล:'), 'MonthlySummary must remove billing cycle info banner box');
assert.ok(
  summarySrc.includes('flex items-center justify-end gap-2 w-full') &&
    summarySrc.includes('ปี {parsedYear + 543}') &&
    summarySrc.includes('THAI_MONTHS[parsedMonth - 1]') &&
    summarySrc.includes('formatYearMonth(parsedYear - 1, 12)') &&
    summarySrc.includes('formatYearMonth(parsedYear + 1, 1)') &&
    summarySrc.includes('w-fit') &&
    summarySrc.includes('w-3 h-3'),
  'MonthlySummary must render right-aligned split Year (BE) and Month selectors with seamless rollover'
);
const pieIdx = summarySrc.indexOf('<CategoryPieChart');
const statCardsIdx = summarySrc.indexOf('ยอดใช้จ่ายรวม');
assert.ok(pieIdx > 0 && statCardsIdx > pieIdx, 'CategoryPieChart must be placed above the 2x2 summary stat cards grid');

const pieSrc = read('src/components/CategoryPieChart.tsx');
assert.ok(pieSrc.includes('flex items-center gap-3'), 'CategoryPieChart must use horizontal side-by-side layout');
assert.ok(pieSrc.includes('flex-1 min-w-0 flex flex-col gap-1'), 'CategoryPieChart right list must use compact vertical gap-1 layout');
assert.ok(
  pieSrc.includes('py-1 px-2') && pieSrc.includes('text-[10px]') && pieSrc.includes('w-1.5 h-1.5') && pieSrc.includes('leading-tight'),
  'CategoryPieChart legend items must use compact py-1 px-2 text-[10px] leading-tight and w-1.5 h-1.5 dots'
);
console.log('✓ 6. MonthlySummary & CategoryPieChart ultra-compact header, month selector, and category legend verified');

// 7. Verify iOS PWA Standalone Safe-Area Support
const headerSrc = read('src/components/Header.tsx');
assert.ok(
  headerSrc.includes('pt-[env(safe-area-inset-top)]') &&
    headerSrc.includes('bg-[#0b0f19]/95') &&
    headerSrc.includes('min-h-16 sm:min-h-20'),
  'Header must apply top safe-area inset padding, #0b0f19/95 status bar backdrop, and non-clipping min-h'
);
const appSrc = read('src/App.tsx');
assert.ok(
  appSrc.includes('pb-[env(safe-area-inset-bottom)]'),
  'App main wrapper must include bottom safe-area padding for iPhone home indicator'
);
assert.ok(
  indexHtml.includes('viewport-fit=cover') &&
    indexHtml.includes('name="apple-mobile-web-app-status-bar-style" content="black-translucent"'),
  'index.html must preserve viewport-fit=cover and black-translucent iOS status bar style'
);
console.log('✓ 7. iOS PWA safe-area top/bottom insets and status bar blending verified');

// 8. Verify Unified Single-Button Google Sign-In UI & Smart Fallback Logic
const authBtnSrc = read('src/components/UserAuthButton.tsx');
assert.ok(
  !authBtnSrc.includes('เลือกวิธีเข้าสู่ระบบ') &&
    !authBtnSrc.includes('signInWithGoogleRedirect') &&
    !authBtnSrc.includes('signInWithGooglePopup') &&
    authBtnSrc.includes('onClick={handleSignIn}') &&
    authBtnSrc.includes('<span>เข้าสู่ระบบ</span>'),
  'UserAuthButton must show only a single compact Google Sign-In button without Popup/Redirect dropdown'
);
const authCtxSrc = read('src/context/AuthContext.tsx');
assert.ok(
  authCtxSrc.includes('signInWithPopup(auth, googleProvider)') &&
    authCtxSrc.includes("code === 'auth/popup-blocked'") &&
    authCtxSrc.includes("code === 'auth/operation-not-supported-in-this-environment'") &&
    authCtxSrc.includes('signInWithRedirect(auth, googleProvider)') &&
    authCtxSrc.includes("code === 'auth/popup-closed-by-user'") &&
    authCtxSrc.includes("code === 'auth/cancelled-popup-request'") &&
    authCtxSrc.includes('getRedirectResult(auth)'),
  'AuthContext must use unified popup-first signInWithGoogle with redirect fallback and silent user-cancel reset'
);
console.log('✓ 8. Unified single-button Google Sign-In UI and smart popup-to-redirect logic verified');

console.log('\nALL MOBILE RESPONSIVENESS & NO-ZOOM CHECKS PASSED!');
