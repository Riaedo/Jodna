/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useCallback, lazy, Suspense } from 'react';
import { CreditCard, Transaction } from './types';
import { formatThaiMonth } from './utils/cardUtils';

import { Header, NavTab } from './components/Header';
import { DueAlertBanner } from './components/DueAlertBanner';
import { CardSlider } from './components/CardSlider';
import { MonthlySummary } from './components/MonthlySummary';
import { TransactionList } from './components/TransactionList';
import { ConfirmModal } from './components/ConfirmModal';
import { HistoricalDashboard } from './components/HistoricalDashboard';
import { BrandCustomizationModal } from './components/BrandCustomizationModal';
import { ConflictModal } from './components/ConflictModal';
import { DiagnosticsModal } from './components/DiagnosticsModal';

const TransactionModal = lazy(() =>
  import('./components/TransactionModal').then((m) => ({ default: m.TransactionModal }))
);
const CardModal = lazy(() =>
  import('./components/CardModal').then((m) => ({ default: m.CardModal }))
);
const ExportCsvModal = lazy(() =>
  import('./components/ExportCsvModal').then((m) => ({ default: m.ExportCsvModal }))
);
const BackgroundModal = lazy(() =>
  import('./components/BackgroundModal').then((m) => ({ default: m.BackgroundModal }))
);
const InstallmentPlansModal = lazy(() =>
  import('./components/InstallmentPlansModal').then((m) => ({ default: m.InstallmentPlansModal }))
);
import { BarChart3, Loader2, LayoutDashboard, Receipt } from 'lucide-react';
import { firebaseAppConfig } from './services/firebase';

import { ConfirmDialogState } from './hooks/storageKeys';
import { useCloudSync, useCloudFirestoreSync } from './hooks/useCloudSync';
import { useCards } from './hooks/useCards';
import { useTransactions } from './hooks/useTransactions';
import { useInstallments } from './hooks/useInstallments';

export default function App() {
  // Navigation & active billing month UI state
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [inspectedMonthTrigger, setInspectedMonthTrigger] = useState<{
    month: string;
    triggerId: number;
  } | null>(null);
  const [currentMonth, setCurrentMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });

  // Modals & transient feedback UI state
  const [isNewTxModalOpen, setIsNewTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [isCardModalOpen, setIsCardModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCard | null>(null);
  const [isBgModalOpen, setIsBgModalOpen] = useState(false);
  const [isInstallmentModalOpen, setIsInstallmentModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isBrandModalOpen, setIsBrandModalOpen] = useState(false);
  const [isDiagnosticsModalOpen, setIsDiagnosticsModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  // Domain & Sync Hooks
  const cloudSync = useCloudSync({ showToast });

  const {
    cards,
    setCards,
    selectedCardId,
    setSelectedCardId,
    handleSaveCard,
    handleDeleteCard: deleteCardWithCascade,
    handleReorderCards,
  } = useCards({
    currentUser: cloudSync.currentUser,
    isOnline: cloudSync.isOnline,
    isCloudDataReady: cloudSync.isCloudDataReady,
    setCloudError: cloudSync.setCloudError,
    setIsConflictModalOpen: cloudSync.setIsConflictModalOpen,
    showToast,
    setConfirmDialog,
  });

  const {
    transactions,
    setTransactions,
    availableMonths,
    historicalPastMonths,
    cardBillingDetails,
    dueStatuses,
    urgentDueCount,
    monthlyStats,
    syncOrQueueTransaction,
    deleteTransactionsForCard,
    handleSaveTransaction,
    handleTogglePaid,
    handleMarkCardPaid,
    handleUnmarkCardPaid,
    handleMarkMonthPaid,
    handleUnmarkMonthPaid,
    handleDeleteTransaction,
  } = useTransactions({
    currentUser: cloudSync.currentUser,
    isOnline: cloudSync.isOnline,
    isCloudDataReady: cloudSync.isCloudDataReady,
    setCloudError: cloudSync.setCloudError,
    setIsConflictModalOpen: cloudSync.setIsConflictModalOpen,
    cards,
    currentMonth,
    showToast,
    setConfirmDialog,
  });

  const {
    installmentCount,
    totalInstallmentMonthly,
    handleUpdateInstallment,
    handleUpdateInstallments,
  } = useInstallments({
    currentUser: cloudSync.currentUser,
    isOnline: cloudSync.isOnline,
    isCloudDataReady: cloudSync.isCloudDataReady,
    setCloudError: cloudSync.setCloudError,
    setIsConflictModalOpen: cloudSync.setIsConflictModalOpen,
    cards,
    transactions,
    setTransactions,
    currentMonth,
    syncOrQueueTransaction,
    showToast,
  });

  const { handleCleanStart } = useCloudFirestoreSync({
    cloudSync,
    cards,
    setCards,
    transactions,
    setTransactions,
    setSelectedCardId,
    showToast,
    setConfirmDialog,
  });

  // View-level callbacks
  const handleTabChange = useCallback((tab: NavTab) => {
    setInspectedMonthTrigger(null);
    setActiveTab(tab);
  }, []);

  const handleInspectMonth = useCallback(
    (month: string) => {
      setCurrentMonth(month);
      setInspectedMonthTrigger({ month, triggerId: Date.now() });
      setActiveTab('records');
      showToast(`เปิดดูรายการรอบบิล ${formatThaiMonth(month)}`);
    },
    [showToast]
  );

  const handleOpenNewTxModal = useCallback(() => {
    setEditingTx(null);
    setIsNewTxModalOpen(true);
  }, []);

  const handleEditTransaction = useCallback((tx: Transaction) => {
    setEditingTx(tx);
    setIsNewTxModalOpen(true);
  }, []);

  const handleOpenAddCardModal = useCallback(() => {
    setEditingCard(null);
    setIsCardModalOpen(true);
  }, []);

  const handleOpenEditCardModal = useCallback((card: CreditCard) => {
    setEditingCard(card);
    setIsCardModalOpen(true);
  }, []);

  const handleDeleteCard = useCallback(
    (card: CreditCard) => {
      deleteCardWithCascade(card, transactions, deleteTransactionsForCard);
    },
    [deleteCardWithCascade, transactions, deleteTransactionsForCard]
  );

  const {
    currentUser,
    isAuthLoading,
    isOnline,
    isSyncing,
    isCloudDataReady,
    syncState,
    syncStats,
    conflicts,
    isConflictModalOpen,
    setIsConflictModalOpen,
    handleTriggerSync,
    handleResolveConflict,
    handleLogin,
    handleLogout,
    brandName,
    brandLogo,
    brandTagline,
    bgImage,
    bgOpacity,
    bgBlur,
    bgPosition,
    handleSaveBackground,
    handleSaveBrand,
  } = cloudSync;

  return (
    <div
      className="min-h-screen w-full max-w-[100vw] overflow-x-hidden text-slate-100 flex flex-col font-sans antialiased selection:bg-indigo-500 selection:text-white relative bg-[#0b0f19] bg-fixed bg-cover transition-all duration-300"
      style={
        bgImage
          ? {
              backgroundImage: `url(${bgImage})`,
              backgroundPosition: bgPosition ? `${bgPosition.x}% ${bgPosition.y}%` : 'center center',
              backgroundSize: bgPosition && bgPosition.zoom > 1 ? `${bgPosition.zoom * 100}%` : 'cover',
            }
          : undefined
      }
    >
      {/* Background Dimming & Blur Overlay for high readability */}
      {bgImage && (
        <div
          className="fixed inset-0 pointer-events-none transition-all duration-300 z-0"
          style={{
            backgroundColor: `rgba(11, 15, 25, ${bgOpacity})`,
            backdropFilter: bgBlur > 0 ? `blur(${bgBlur}px)` : 'none',
          }}
        />
      )}

      {/* Main Content Wrapper (Relative to sit above background overlay) */}
      <div className="relative z-10 flex flex-col min-h-screen w-full min-w-0 pb-[env(safe-area-inset-bottom)]">
        {/* Toast Alert */}
        {toastMessage && (
          <aside
            aria-live="polite"
            className="fixed bottom-[calc(env(safe-area-inset-bottom)+1rem)] left-3 right-3 sm:left-auto sm:bottom-[calc(env(safe-area-inset-bottom)+1.25rem)] sm:right-5 sm:max-w-md z-50 bg-slate-800 text-white px-4 py-3 rounded-2xl shadow-2xl border border-indigo-500/50 flex items-center gap-3 animate-in slide-in-from-bottom duration-200"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0 animate-ping" />
            <span className="text-sm font-medium min-w-0 flex-1 break-words">{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage(null)}
              className="text-slate-400 hover:text-white text-xs ml-2 cursor-pointer shrink-0"
            >
              ✕
            </button>
          </aside>
        )}

        {/* Mobile & Redirect Return Auth Processing Sticky Banner */}
        {isAuthLoading && (
          <aside
            aria-live="polite"
            className="bg-indigo-600/95 text-white text-xs font-semibold py-2.5 pt-[calc(env(safe-area-inset-top)+0.625rem)] px-4 text-center flex items-center justify-center gap-2 sticky top-0 z-50 shadow-lg backdrop-blur border-b border-indigo-400/30"
          >
            <Loader2 className="w-4 h-4 animate-spin text-white shrink-0" />
            <span>กำลังตรวจสอบสถานะการเข้าสู่ระบบกับ Google กรุณารอสักครู่...</span>
          </aside>
        )}

        {/* Header */}
        <Header
          brandName={brandName}
          brandLogo={brandLogo}
          brandTagline={brandTagline}
          onOpenBrandModal={() => setIsBrandModalOpen(true)}
          onOpenNewTxModal={handleOpenNewTxModal}
          onOpenCardManageModal={handleOpenAddCardModal}
          onOpenBackgroundModal={() => setIsBgModalOpen(true)}
          onOpenExportModal={() => setIsExportModalOpen(true)}
          hasCustomBg={Boolean(bgImage)}
          urgentDueCount={urgentDueCount}
          activeTab={activeTab}
          onTabChange={handleTabChange}
          currentUser={currentUser}
          onLogin={handleLogin}
          onLogout={handleLogout}
          isSyncing={isSyncing}
          isAuthLoading={isAuthLoading}
          isOnline={isOnline}
          syncState={syncState}
          pendingCount={syncStats.pendingCount}
          conflictCount={syncStats.conflictCount}
          onTriggerSync={handleTriggerSync}
          onOpenConflictModal={() => setIsConflictModalOpen(true)}
          onOpenDiagnosticsModal={() => setIsDiagnosticsModalOpen(true)}
          onCleanStart={handleCleanStart}
        />

        {/* Mobile & Tablet Tab Bar */}
        <nav
          aria-label="เมนูนำทางหลักสำหรับมือถือ"
          className="lg:hidden flex items-center justify-center px-3 py-2.5 bg-slate-900 border-b border-slate-800"
        >
          <div className="grid grid-cols-3 items-center p-1 bg-slate-950/90 border border-slate-800 rounded-xl w-full max-w-md gap-1">
            <button
              type="button"
              onClick={() => handleTabChange('overview')}
              aria-current={activeTab === 'overview' ? 'page' : undefined}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'overview'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
              <span>ภาพรวม</span>
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('records')}
              aria-current={activeTab === 'records' ? 'page' : undefined}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'records'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Receipt className="w-3.5 h-3.5 shrink-0" />
              <span>บันทึก</span>
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('dashboard')}
              aria-current={activeTab === 'dashboard' ? 'page' : undefined}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'dashboard'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">ย้อนหลัง</span>
              <span className="hidden sm:inline">แดชบอร์ดย้อนหลัง</span>
            </button>
          </div>
        </nav>

        {/* Main Content View */}
        <main className="flex-1 max-w-7xl w-full min-w-0 mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5 sm:space-y-6 overflow-x-hidden">
          {activeTab === 'dashboard' ? (
            /* Historical Analytics Dashboard View */
            <HistoricalDashboard
              transactions={transactions}
              cards={cards}
              allMonths={historicalPastMonths}
              onSelectMonthToInspect={handleInspectMonth}
            />
          ) : activeTab === 'records' ? (
            /* Dedicated Records View (Transaction List Only) */
            <section aria-label="Transaction Records">
              {currentUser && !isCloudDataReady && transactions.length === 0 && cards.length === 0 ? (
                <div className="bg-slate-900/60 border border-slate-800 rounded-3xl p-8 sm:p-12 text-center flex flex-col items-center justify-center gap-3">
                  <Loader2 className="w-8 h-8 text-indigo-400 animate-spin" />
                  <p className="text-sm font-semibold text-white">กำลังโหลดรายการใช้จ่ายของคุณจากคลาวด์...</p>
                  <p className="text-xs text-slate-400">กำลังเชื่อมต่อฐานข้อมูล Firestore ({firebaseAppConfig.projectId})</p>
                </div>
              ) : (
                <TransactionList
                  transactions={transactions}
                  cards={cards}
                  selectedCardId={selectedCardId}
                  availableMonths={availableMonths}
                  currentMonth={currentMonth}
                  inspectedMonthTrigger={inspectedMonthTrigger}
                  onTogglePaid={handleTogglePaid}
                  onEditTransaction={handleEditTransaction}
                  onDeleteTransaction={handleDeleteTransaction}
                  onOpenNewTxModal={handleOpenNewTxModal}
                  onOpenInstallmentModal={() => setIsInstallmentModalOpen(true)}
                />
              )}
            </section>
          ) : (
            /* Overview View (Summary, Cards & Analytics Only — No Transaction List) */
            <>
              {/* 1. Due Date Alert Banner */}
              <section aria-label="Due Alerts">
                <DueAlertBanner
                  dueStatuses={dueStatuses}
                  cards={cards}
                  onMarkCardPaid={handleMarkCardPaid}
                />
              </section>

              {/* 2. Visual Credit Cards Section */}
              <section aria-label="Credit Cards Overview">
                {currentUser && !isCloudDataReady && cards.length === 0 ? (
                  <div className="bg-slate-900/60 border border-slate-800 rounded-3xl p-8 sm:p-12 text-center flex flex-col items-center justify-center gap-3">
                    <Loader2 className="w-8 h-8 text-indigo-400 animate-spin" />
                    <p className="text-sm font-semibold text-white">กำลังโหลดข้อมูลบัตรเครดิตของคุณจากคลาวด์...</p>
                    <p className="text-xs text-slate-400">กำลังเชื่อมต่อฐานข้อมูล Firestore ({firebaseAppConfig.projectId})</p>
                  </div>
                ) : (
                  <CardSlider
                    cards={cards}
                    dueStatuses={dueStatuses}
                    cardBillingDetails={cardBillingDetails}
                    selectedCardId={selectedCardId}
                    onSelectCard={setSelectedCardId}
                    onOpenAddCard={handleOpenAddCardModal}
                    onOpenEditCard={handleOpenEditCardModal}
                    onDeleteCard={handleDeleteCard}
                    onReorderCards={handleReorderCards}
                  />
                )}
              </section>

              {/* 3. Monthly Cycle Summary & Analytics */}
              <section aria-label="Monthly Expense Summary">
                <MonthlySummary
                  stats={monthlyStats}
                  cards={cards}
                  cardBillingDetails={cardBillingDetails}
                  currentMonth={currentMonth}
                  availableMonths={availableMonths}
                  onChangeMonth={setCurrentMonth}
                  onMarkMonthPaid={handleMarkMonthPaid}
                  onUnmarkMonthPaid={handleUnmarkMonthPaid}
                  onMarkCardPaid={handleMarkCardPaid}
                  onUnmarkCardPaid={handleUnmarkCardPaid}
                  transactions={transactions}
                  installmentCount={installmentCount}
                  totalInstallmentMonthly={totalInstallmentMonthly}
                  onOpenInstallmentModal={() => setIsInstallmentModalOpen(true)}
                />
              </section>
            </>
          )}
        </main>

        {/* Footer */}
        <footer className="border-t border-slate-800/80 bg-slate-950/60 py-6 text-center text-xs text-slate-500">
          <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
            <p>© 2026 {brandName} • {brandTagline}</p>
            <p className="text-slate-500">ระบบติดตามการใช้จ่ายและบริหารจัดการบัตรเครดิต</p>
          </div>
        </footer>

        {/* Modals */}
        {isNewTxModalOpen && (
          <Suspense fallback={null}>
            <TransactionModal
              isOpen={isNewTxModalOpen}
              initialData={editingTx}
              cards={cards}
              existingTransactions={transactions}
              onClose={() => {
                setIsNewTxModalOpen(false);
                setEditingTx(null);
              }}
              onSave={handleSaveTransaction}
            />
          </Suspense>
        )}

        {isCardModalOpen && (
          <Suspense fallback={null}>
            <CardModal
              isOpen={isCardModalOpen}
              initialCard={editingCard}
              onClose={() => {
                setIsCardModalOpen(false);
                setEditingCard(null);
              }}
              onSave={handleSaveCard}
            />
          </Suspense>
        )}

        {isExportModalOpen && (
          <Suspense fallback={null}>
            <ExportCsvModal
              isOpen={isExportModalOpen}
              onClose={() => setIsExportModalOpen(false)}
              transactions={transactions}
              cards={cards}
              availableMonths={availableMonths}
              currentSelectedMonth={currentMonth}
              brandName={brandName}
              brandLogo={brandLogo}
              brandTagline={brandTagline}
            />
          </Suspense>
        )}

        <BrandCustomizationModal
          isOpen={isBrandModalOpen}
          onClose={() => setIsBrandModalOpen(false)}
          brandName={brandName}
          brandLogo={brandLogo}
          brandTagline={brandTagline}
          onSaveBrand={handleSaveBrand}
        />

        {isInstallmentModalOpen && (
          <Suspense fallback={null}>
            <InstallmentPlansModal
              isOpen={isInstallmentModalOpen}
              onClose={() => setIsInstallmentModalOpen(false)}
              transactions={transactions}
              cards={cards}
              onSelectMonth={handleInspectMonth}
              onTogglePaid={handleTogglePaid}
              onOpenNewTxModal={handleOpenNewTxModal}
              onUpdateInstallment={handleUpdateInstallment}
              onUpdateInstallments={handleUpdateInstallments}
            />
          </Suspense>
        )}

        <ConfirmModal
          isOpen={confirmDialog.isOpen}
          title={confirmDialog.title}
          message={confirmDialog.message}
          detail={confirmDialog.detail}
          confirmLabel={confirmDialog.confirmLabel}
          secondaryAction={confirmDialog.secondaryAction}
          onConfirm={confirmDialog.onConfirm}
          onCancel={() => setConfirmDialog((prev) => ({ ...prev, isOpen: false }))}
        />

        {isBgModalOpen && (
          <Suspense fallback={null}>
            <BackgroundModal
              isOpen={isBgModalOpen}
              onClose={() => setIsBgModalOpen(false)}
              currentBgImage={bgImage}
              currentOpacity={bgOpacity}
              currentBlur={bgBlur}
              currentPosition={bgPosition}
              onSaveBackground={handleSaveBackground}
            />
          </Suspense>
        )}

        <ConflictModal
          isOpen={isConflictModalOpen}
          onClose={() => setIsConflictModalOpen(false)}
          conflicts={conflicts}
          onResolve={handleResolveConflict}
        />

        <DiagnosticsModal
          isOpen={isDiagnosticsModalOpen}
          onClose={() => setIsDiagnosticsModalOpen(false)}
          currentUser={currentUser}
          cardsCount={cards.length}
          txsCount={transactions.length}
          isCloudDataReady={isCloudDataReady}
          isSyncing={isSyncing}
          isOnline={isOnline}
        />
      </div>
    </div>
  );
}
