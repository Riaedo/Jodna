import React, { useState, useRef, useEffect } from 'react';
import {
  CreditCard as CardIcon,
  FileSpreadsheet,
  Plus,
  Bell,
  BarChart3,
  Image as ImageIcon,
  Menu,
  X,
  Settings,
  ChevronRight,
  Sparkles,
  Edit2,
  FileText,
  Trash2,
  LayoutDashboard,
  Receipt,
} from 'lucide-react';

import { User } from 'firebase/auth';
import {
  Cloud,
  CloudCheck,
  LogIn,
  LogOut,
  Loader2,
  Wifi,
  WifiOff,
  AlertTriangle,
  AlertCircle,
  Clock,
  RefreshCw,
  Activity,
} from 'lucide-react';
import { UserAuthButton } from './UserAuthButton';

export type SyncState = 'synced' | 'syncing' | 'pending' | 'failed' | 'conflict';
export type NavTab = 'overview' | 'records' | 'dashboard';

interface HeaderProps {
  brandName?: string;
  brandLogo?: string | null;
  brandTagline?: string;
  onOpenBrandModal?: () => void;
  onOpenNewTxModal: () => void;
  onOpenCardManageModal: () => void;
  onOpenBackgroundModal?: () => void;
  onOpenExportModal: () => void;
  hasCustomBg?: boolean;
  urgentDueCount: number;
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  currentUser?: User | null;
  onLogin?: () => void;
  onLogout?: () => void;
  isSyncing?: boolean;
  isAuthLoading?: boolean;
  isOnline?: boolean;
  syncState?: SyncState;
  pendingCount?: number;
  conflictCount?: number;
  onTriggerSync?: () => void;
  onOpenConflictModal?: () => void;
  onOpenDiagnosticsModal?: () => void;
  onCleanStart?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  brandName = 'CardPulse',
  brandLogo = null,
  brandTagline = 'ระบบติดตามและจัดการค่าบัตรเครดิต',
  onOpenBrandModal,
  onOpenNewTxModal,
  onOpenCardManageModal,
  onOpenBackgroundModal,
  onOpenExportModal,
  hasCustomBg,
  urgentDueCount,
  activeTab,
  onTabChange,
  currentUser,
  onLogin,
  onLogout,
  isSyncing,
  isAuthLoading = false,
  isOnline = true,
  syncState = 'synced',
  pendingCount = 0,
  conflictCount = 0,
  onTriggerSync,
  onOpenConflictModal,
  onOpenDiagnosticsModal,
  onCleanStart,
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close hamburger menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    if (isMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isMenuOpen]);

  return (
    <header className="sticky top-0 z-40 w-full max-w-[100vw] bg-[#0b0f19]/95 backdrop-blur-md border-b border-slate-800 pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-2 min-h-16 sm:min-h-20 py-2 min-w-0">
          {/* Brand Logo, Name & Tagline (Customizable via onOpenBrandModal) */}
          <button
            type="button"
            onClick={onOpenBrandModal}
            className="flex items-center gap-2 sm:gap-3 group text-left cursor-pointer p-1 -ml-1 rounded-2xl hover:bg-slate-800/50 transition duration-150 min-w-0"
            title="คลิกเพื่อปรับแต่งชื่อแบรนด์ โลโก้ และข้อความคำโปรย"
          >
            {/* Logo Image or Default Icon */}
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-tr from-indigo-600 via-violet-600 to-cyan-500 p-0.5 shadow-lg shadow-indigo-600/30 flex items-center justify-center shrink-0 group-hover:scale-105 transition duration-200 overflow-hidden">
              <div className="w-full h-full bg-slate-950/50 rounded-[14px] flex items-center justify-center overflow-hidden">
                {brandLogo ? (
                  <img
                    src={brandLogo}
                    alt={brandName}
                    className="w-full h-full object-cover rounded-[14px]"
                  />
                ) : (
                  <CardIcon className="w-5 h-5 text-white" />
                )}
              </div>
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <h1 className="text-base sm:text-xl font-extrabold tracking-tight bg-gradient-to-r from-white via-slate-100 to-indigo-200 bg-clip-text text-transparent group-hover:text-indigo-200 transition truncate">
                  {brandName}
                </h1>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 hidden xs:inline-block shrink-0">
                  Tracker
                </span>
                {urgentDueCount > 0 && (
                  <span
                    className="flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold animate-pulse shrink-0"
                    title={`มีรายการแจ้งเตือนด่วน ${urgentDueCount} รายการ`}
                  >
                    <Bell className="w-3 h-3 fill-rose-400" />
                    <span>{urgentDueCount}</span>
                  </span>
                )}
                <Edit2 className="w-3 h-3 text-slate-500 opacity-0 group-hover:opacity-100 transition hidden sm:inline-block shrink-0" />
              </div>
              <p className="text-[11px] text-slate-400 font-medium hidden sm:block truncate max-w-[280px]">
                {brandTagline}
              </p>
            </div>
          </button>

          {/* Navigation Tabs (Center) */}
          <nav
            aria-label="เมนูนำทางหลัก"
            className="hidden lg:flex items-center p-1 bg-slate-950/70 border border-slate-800 rounded-xl gap-1"
          >
            <button
              type="button"
              onClick={() => onTabChange('overview')}
              aria-current={activeTab === 'overview' ? 'page' : undefined}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'overview'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
              <span>ภาพรวม</span>
            </button>
            <button
              type="button"
              onClick={() => onTabChange('records')}
              aria-current={activeTab === 'records' ? 'page' : undefined}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'records'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Receipt className="w-3.5 h-3.5 shrink-0" />
              <span>บันทึก</span>
            </button>
            <button
              type="button"
              onClick={() => onTabChange('dashboard')}
              aria-current={activeTab === 'dashboard' ? 'page' : undefined}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'dashboard'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
              <span>แดชบอร์ดย้อนหลัง</span>
            </button>
          </nav>

          {/* Right Action Controls: Quick Add Expense Button + Sync Status + Hamburger Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0" ref={menuRef}>
            {/* Quick Add Expense Button (Reduced by 60% in size) */}
            <button
              type="button"
              onClick={onOpenNewTxModal}
              className="px-2 py-1.5 sm:px-3 sm:py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-indigo-500 to-indigo-600 hover:from-indigo-400 hover:to-indigo-500 text-white shadow-md shadow-indigo-600/25 flex items-center gap-1 transition active:scale-95 cursor-pointer shrink-0 whitespace-nowrap"
              title="บันทึกรายการใช้จ่ายใหม่"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>บันทึกรายจ่าย</span>
            </button>

            {/* Task 6: Network & Sync Status Badge in Header Bar */}
            {!isOnline ? (
              <div
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-semibold shrink-0"
                title="กำลังทำงานในโหมดออฟไลน์ ข้อมูลจะถูกบันทึกลงเครื่องและซิงก์เมื่อออนไลน์"
              >
                <WifiOff className="w-3 h-3 text-amber-400 shrink-0" />
                <span className="hidden xs:inline">ออฟไลน์</span>
              </div>
            ) : conflictCount > 0 ? (
              <button
                type="button"
                onClick={onOpenConflictModal}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[11px] font-bold animate-pulse cursor-pointer shrink-0"
                title="ตรวจพบข้อมูลขัดแย้ง คลิกเพื่อตรวจสอบและเลือกเวอร์ชัน"
              >
                <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                <span>ขัดแย้ง ({conflictCount})</span>
              </button>
            ) : pendingCount > 0 ? (
              <button
                type="button"
                onClick={onTriggerSync}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[11px] font-semibold hover:bg-amber-500/25 transition cursor-pointer shrink-0"
                title="มีข้อมูลรอซิงก์ คลิกเพื่อส่งข้อมูลขึ้นคลาวด์ทันที"
              >
                <Clock className="w-3 h-3 text-amber-400 shrink-0" />
                <span>รอซิงก์ ({pendingCount})</span>
              </button>
            ) : syncState === 'syncing' || isSyncing ? (
              <div
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-[11px] font-medium shrink-0"
                title="กำลังซิงก์ข้อมูลกับ Firestore..."
              >
                <Loader2 className="w-3 h-3 text-indigo-400 animate-spin shrink-0" />
                <span className="hidden xs:inline">กำลังซิงก์...</span>
              </div>
            ) : syncState === 'failed' ? (
              <button
                type="button"
                onClick={onTriggerSync}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[11px] font-medium hover:bg-rose-500/25 transition cursor-pointer shrink-0"
                title="ซิงก์ไม่สำเร็จ คลิกเพื่อลองใหม่"
              >
                <AlertCircle className="w-3 h-3 text-rose-400 shrink-0" />
                <span className="hidden xs:inline">ซิงก์ไม่สำเร็จ</span>
              </button>
            ) : currentUser && syncState === 'synced' && pendingCount === 0 ? (
              <div
                className="hidden md:flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-[11px] font-medium shrink-0"
                title="ข้อมูลทั้งหมดตรงกับ Firestore แล้ว"
              >
                <CloudCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>ซิงก์แล้ว</span>
              </div>
            ) : null}

            {/* JodnaOT-Aligned Google Auth Button & Profile Dropdown */}
            <UserAuthButton />

            {/* Hamburger Button (Export and settings reside ONLY here as requested) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsMenuOpen(!isMenuOpen)}
                className={`p-1.5 sm:p-2 rounded-lg border transition flex items-center justify-center cursor-pointer relative ${
                  isMenuOpen
                    ? 'bg-indigo-600 text-white border-indigo-500 shadow-md shadow-indigo-500/20'
                    : 'bg-slate-800/90 hover:bg-slate-700/90 text-slate-300 hover:text-white border-slate-700'
                }`}
                title="เมนูตั้งค่าและบริการ"
                aria-label="เมนูหลัก"
              >
                {isMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}

                {/* Badge indicator if custom background is active */}
                {hasCustomBg && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-slate-900" />
                )}
              </button>

              {/* Hamburger Dropdown Menu */}
              {isMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-72 sm:w-80 max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-y-auto overflow-x-hidden bg-slate-900/95 border border-slate-700/90 rounded-2xl shadow-2xl shadow-black/70 p-3 space-y-2 backdrop-blur-md z-50 animate-in fade-in zoom-in-95 duration-150">
                  {/* Menu Header */}
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800 px-1">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      <Settings className="w-3.5 h-3.5 text-indigo-400" />
                      <span>เมนูและการตั้งค่า</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {isSyncing && (
                        <span className="flex items-center gap-1 text-[10px] text-indigo-400 animate-pulse">
                          <Loader2 className="w-2.5 h-2.5 animate-spin" />
                          ซิงก์...
                        </span>
                      )}
                      <span className="text-[10px] text-slate-400">{brandName}</span>
                    </div>
                  </div>

                  {/* 0. Firebase Cloud Firestore & Account Sync */}
                  <div className="p-2.5 rounded-xl bg-gradient-to-br from-indigo-950/60 to-slate-850 border border-indigo-500/30 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 min-w-0">
                        {currentUser?.photoURL ? (
                          <img
                            src={currentUser.photoURL}
                            alt={currentUser.displayName || 'User'}
                            className="w-7 h-7 rounded-full border border-indigo-400/40 object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-7 h-7 rounded-full bg-indigo-600/30 border border-indigo-500/40 flex items-center justify-center text-indigo-300 text-xs font-bold shrink-0">
                            <Cloud className="w-3.5 h-3.5 text-indigo-400" />
                          </div>
                        )}
                        <div className="min-w-0">
                          {currentUser ? (
                            <>
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-semibold text-white truncate block">
                                  {currentUser.displayName || 'ผู้ใช้งาน Firebase'}
                                </span>
                                <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                                  Firestore เชื่อมต่อแล้ว
                                </span>
                              </div>
                              <span className="text-[10px] text-slate-400 truncate block">
                                {currentUser.email}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="text-xs font-semibold text-white block">
                                Cloud Firestore ซิงก์
                              </span>
                              <span className="text-[10px] text-slate-400 block">
                                สำรองและซิงก์ข้อมูลข้ามอุปกรณ์
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {currentUser ? (
                      <div className="pt-2 space-y-2 border-t border-indigo-500/20">
                        {/* Task 6 Detailed Sync State Banner inside dropdown */}
                        <div className="p-2 rounded-lg bg-slate-900/80 border border-slate-700/60 space-y-1.5 text-[11px]">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400">สถานะเครือข่าย:</span>
                            <span className="flex items-center gap-1 font-semibold">
                              {isOnline ? (
                                <>
                                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                                  <span className="text-emerald-400">ออนไลน์ (Online)</span>
                                </>
                              ) : (
                                <>
                                  <span className="w-2 h-2 rounded-full bg-amber-400" />
                                  <span className="text-amber-400">ออฟไลน์ (Offline)</span>
                                </>
                              )}
                            </span>
                          </div>

                          <div className="flex items-center justify-between">
                            <span className="text-slate-400">สถานะข้อมูล:</span>
                            <span className="font-semibold">
                              {conflictCount > 0 ? (
                                <span className="text-rose-400 flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3" />
                                  พบข้อมูลขัดแย้ง ({conflictCount})
                                </span>
                              ) : pendingCount > 0 ? (
                                <span className="text-amber-300 flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  รอซิงก์ {pendingCount} รายการ
                                </span>
                              ) : syncState === 'syncing' || isSyncing ? (
                                <span className="text-indigo-400 flex items-center gap-1">
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                  กำลังซิงก์...
                                </span>
                              ) : syncState === 'failed' ? (
                                <span className="text-rose-400 flex items-center gap-1">
                                  <AlertCircle className="w-3 h-3" />
                                  ซิงก์ไม่สำเร็จ
                                </span>
                              ) : (
                                <span className="text-emerald-400 flex items-center gap-1">
                                  <CloudCheck className="w-3 h-3" />
                                  ตรงกับคลาวด์แล้ว
                                </span>
                              )}
                            </span>
                          </div>

                          {/* Action Button for Pending or Conflict */}
                          {conflictCount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setIsMenuOpen(false);
                                onOpenConflictModal && onOpenConflictModal();
                              }}
                              className="w-full mt-1 py-1 px-2.5 rounded bg-rose-600/30 hover:bg-rose-600/50 border border-rose-500/40 text-rose-200 text-[10px] font-bold flex items-center justify-center gap-1 transition cursor-pointer"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              <span>ตรวจสอบและเลือกเวอร์ชันที่ขัดแย้ง</span>
                            </button>
                          )}

                          {pendingCount > 0 && isOnline && (
                            <button
                              type="button"
                              onClick={() => {
                                onTriggerSync && onTriggerSync();
                              }}
                              className="w-full mt-1 py-1 px-2.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>ซิงก์ข้อมูลที่ค้างอยู่ตอนนี้ ({pendingCount} รายการ)</span>
                            </button>
                          )}
                        </div>

                        <div className="flex items-center justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setIsMenuOpen(false);
                              onLogout && onLogout();
                            }}
                            className="flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300 hover:underline cursor-pointer"
                          >
                            <LogOut className="w-3 h-3" />
                            <span>ออกจากระบบ</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isAuthLoading}
                        onClick={() => {
                          if (isAuthLoading) return;
                          setIsMenuOpen(false);
                          onLogin && onLogin();
                        }}
                        className={`w-full mt-1 py-1.5 px-3 rounded-lg text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition shadow-sm ${
                          isAuthLoading
                            ? 'bg-indigo-700/60 text-slate-300 cursor-not-allowed'
                            : 'bg-indigo-600 hover:bg-indigo-500 cursor-pointer active:scale-98'
                        }`}
                      >
                        {isAuthLoading ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                            <span>กำลังเข้าสู่ระบบ Google...</span>
                          </>
                        ) : (
                          <>
                            <LogIn className="w-3.5 h-3.5" />
                            <span>เข้าสู่ระบบ Google เพื่อเชื่อมต่อ Cloud</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {/* 1. Export Data (CSV & PDF) - ONLY accessible in hamburger button */}
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onOpenExportModal();
                      }}
                      className="w-full flex items-center justify-between p-2.5 rounded-xl bg-slate-800/60 hover:bg-slate-800 border border-slate-700/50 hover:border-emerald-500/40 transition text-left cursor-pointer group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 group-hover:scale-105 transition shrink-0">
                          <FileSpreadsheet className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-semibold text-white block group-hover:text-emerald-300 transition">
                            ส่งออกข้อมูล (Export CSV / PDF)
                          </span>
                          <span className="text-[10px] text-slate-400 block truncate">
                            ดาวน์โหลดรายงานสรุป PDF หรือไฟล์ CSV สำหรับ Excel
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300 shrink-0" />
                    </button>
                  </div>

                  {/* 2. Brand & Logo Customization */}
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onOpenBrandModal && onOpenBrandModal();
                      }}
                      className="w-full flex items-center justify-between p-2.5 rounded-xl bg-slate-800/60 hover:bg-slate-800 border border-slate-700/50 hover:border-violet-500/40 transition text-left cursor-pointer group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-2 rounded-lg bg-violet-500/10 text-violet-400 group-hover:scale-105 transition shrink-0">
                          <Sparkles className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-semibold text-white block group-hover:text-violet-300 transition">
                            ตั้งค่าชื่อแบรนด์และโลโก้
                          </span>
                          <span className="text-[10px] text-slate-400 block truncate">
                            เปลี่ยนชื่อแอป, โลโก้ และคำโปรยใต้ชื่อ
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300 shrink-0" />
                    </button>
                  </div>

                  {/* 3. Change Background Wallpaper Item */}
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onOpenBackgroundModal && onOpenBackgroundModal();
                      }}
                      className="w-full flex items-center justify-between p-2.5 rounded-xl bg-slate-800/60 hover:bg-slate-800 border border-slate-700/50 hover:border-indigo-500/40 transition text-left cursor-pointer group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-400 group-hover:scale-105 transition shrink-0">
                          <ImageIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-semibold text-white block">
                            เปลี่ยนภาพพื้นหลัง
                          </span>
                          <span className="text-[10px] text-slate-400 block truncate">
                            อัปโหลดรูปภาพและปรับกรอบพรีวิว
                          </span>
                        </div>
                      </div>
                      {hasCustomBg ? (
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                          เปิดใช้งาน
                        </span>
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300 shrink-0" />
                      )}
                    </button>
                  </div>

                  {/* 4. Credit Card Management Item */}
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onOpenCardManageModal();
                      }}
                      className="w-full flex items-center justify-between p-2.5 rounded-xl bg-slate-800/60 hover:bg-slate-800 border border-slate-700/50 hover:border-indigo-500/40 transition text-left cursor-pointer group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-400 group-hover:scale-105 transition shrink-0">
                          <CardIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-semibold text-white block">
                            จัดการบัตรเครดิต
                          </span>
                          <span className="text-[10px] text-slate-400 block truncate">
                            เพิ่ม/แก้ไขบัตร, วันตัดรอบ & วันครบกำหนด
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300 shrink-0" />
                    </button>
                  </div>

                  {/* 5. System Diagnostics (AI Studio vs Vercel Sync Status) */}
                  {onOpenDiagnosticsModal && (
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          onOpenDiagnosticsModal();
                        }}
                        className="w-full flex items-center justify-between p-2.5 rounded-xl bg-slate-800/60 hover:bg-slate-800 border border-slate-700/50 hover:border-cyan-500/40 transition text-left cursor-pointer group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400 group-hover:scale-105 transition shrink-0">
                            <Activity className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs font-semibold text-white block group-hover:text-cyan-300 transition">
                              ตรวจสอบระบบ & คลาวด์ (Diagnostics)
                            </span>
                            <span className="text-[10px] text-slate-400 block truncate">
                              เปรียบเทียบ UID, Project ID และสถานะ Firestore
                            </span>
                          </div>
                        </div>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-cyan-400 shrink-0" />
                      </button>
                    </div>
                  )}

                  {/* 6. Clean Production Start Item */}
                  {onCleanStart && (
                    <div className="pt-1.5 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          onCleanStart();
                        }}
                        className="w-full flex items-center justify-between p-2.5 rounded-xl bg-rose-950/20 hover:bg-rose-950/40 border border-rose-500/20 hover:border-rose-500/40 transition text-left cursor-pointer group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="p-2 rounded-lg bg-rose-500/10 text-rose-400 group-hover:scale-105 transition shrink-0">
                            <Trash2 className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs font-semibold text-rose-300 block group-hover:text-rose-200 transition">
                              เริ่มต้นใช้งานจริง (Clean Start)
                            </span>
                            <span className="text-[10px] text-slate-400 block truncate">
                              ล้างข้อมูลตัวอย่าง/บัตรเดิมทั้งหมด เพื่อเริ่มนับหนึ่งใหม่
                            </span>
                          </div>
                        </div>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-rose-400 shrink-0" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};
