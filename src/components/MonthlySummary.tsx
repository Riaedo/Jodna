import React, { useMemo } from 'react';
import {
  MonthlyStats,
  CreditCard,
  Transaction,
  TransactionCategory,
  CardMonthlyBillingDetail,
} from '../types';
import {
  formatThaiCurrency,
  formatThaiMonth,
  getMonthlyCardBillingDetails,
  getTopFrequentItemsForBillingCycle,
} from '../utils/cardUtils';
import { CategoryPieChart } from './CategoryPieChart';
import {
  Wallet,
  Clock,
  CheckCircle2,
  PieChart,
  Layers,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  TrendingUp,
  CreditCard as CardIcon,
  Check,
  BarChart2,
} from 'lucide-react';

const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
] as const;

interface MonthlySummaryProps {
  currentMonth: string; // YYYY-MM
  availableMonths: string[];
  onChangeMonth: (month: string) => void;
  stats: MonthlyStats;
  cards: CreditCard[];
  cardBillingDetails?: CardMonthlyBillingDetail[];
  transactions: Transaction[];
  installmentCount: number;
  totalInstallmentMonthly: number;
  selectedCategory?: TransactionCategory | null;
  onSelectCategory?: (category: TransactionCategory | null) => void;
  onOpenInstallmentModal?: () => void;
  onMarkMonthPaid?: (cycleMonth: string) => void;
  onUnmarkMonthPaid?: (cycleMonth: string) => void;
  onMarkCardPaid?: (cardId: string, cycleMonth: string) => void;
  onUnmarkCardPaid?: (cardId: string, cycleMonth: string) => void;
}

export const MonthlySummary: React.FC<MonthlySummaryProps> = ({
  currentMonth,
  availableMonths,
  onChangeMonth,
  stats,
  cards,
  cardBillingDetails: externalCardBillingDetails,
  transactions,
  installmentCount,
  totalInstallmentMonthly,
  selectedCategory,
  onSelectCategory,
  onOpenInstallmentModal,
  onMarkMonthPaid,
  onUnmarkMonthPaid,
  onMarkCardPaid,
  onUnmarkCardPaid,
}) => {
  // Reuse shared Single Source of Truth per-card billing breakdown when provided
  const cardBillingDetails = useMemo(() => {
    return (
      externalCardBillingDetails ??
      getMonthlyCardBillingDetails(cards, transactions, currentMonth)
    );
  }, [externalCardBillingDetails, cards, transactions, currentMonth]);

  // Compute Top 5 most frequently used transaction items strictly within the selected billing cycle
  const topFrequentItems = useMemo(() => {
    return getTopFrequentItemsForBillingCycle(transactions, cards, currentMonth, 5);
  }, [transactions, cards, currentMonth]);

  // Parse selected YYYY-MM into numeric year & month
  const [parsedYear, parsedMonth] = useMemo(() => {
    const parts = currentMonth.split('-');
    const now = new Date();
    const y = Number(parts[0]);
    const m = Number(parts[1]);
    return [
      Number.isFinite(y) && y > 1900 ? y : now.getFullYear(),
      Number.isFinite(m) && m >= 1 && m <= 12 ? m : now.getMonth() + 1,
    ];
  }, [currentMonth]);

  // Derive available years from transactions, availableMonths, selected year, and current/adjacent years
  const availableYears = useMemo(() => {
    const yearSet = new Set<number>();
    const nowYear = new Date().getFullYear();
    yearSet.add(nowYear - 1);
    yearSet.add(nowYear);
    yearSet.add(nowYear + 1);
    yearSet.add(parsedYear);

    for (const m of availableMonths) {
      const y = Number(m.split('-')[0]);
      if (Number.isFinite(y) && y > 1900) yearSet.add(y);
    }
    for (const tx of transactions) {
      const cy = Number((tx.billingCycleMonth || '').split('-')[0]);
      if (Number.isFinite(cy) && cy > 1900) yearSet.add(cy);
      const dy = Number((tx.date || '').split('-')[0]);
      if (Number.isFinite(dy) && dy > 1900) yearSet.add(dy);
    }

    return Array.from(yearSet).sort((a, b) => b - a);
  }, [availableMonths, transactions, parsedYear]);

  const formatYearMonth = (year: number, month: number) =>
    `${year}-${String(month).padStart(2, '0')}`;

  const handleSelectYear = (nextYear: number) => {
    if (!Number.isFinite(nextYear)) return;
    onChangeMonth(formatYearMonth(nextYear, parsedMonth));
  };

  const handleSelectMonth = (nextMonth: number) => {
    if (!Number.isFinite(nextMonth) || nextMonth < 1 || nextMonth > 12) return;
    onChangeMonth(formatYearMonth(parsedYear, nextMonth));
  };

  // Seamless month navigation with automatic year rollover
  const handlePrevMonth = () => {
    if (parsedMonth === 1) {
      onChangeMonth(formatYearMonth(parsedYear - 1, 12));
    } else {
      onChangeMonth(formatYearMonth(parsedYear, parsedMonth - 1));
    }
  };
  const handleNextMonth = () => {
    if (parsedMonth === 12) {
      onChangeMonth(formatYearMonth(parsedYear + 1, 1));
    } else {
      onChangeMonth(formatYearMonth(parsedYear, parsedMonth + 1));
    }
  };

  const isAllMonthPaid = stats.totalSpent > 0 && stats.totalPending === 0;

  return (
    <div className="space-y-4 min-w-0 max-w-full">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 shrink-0">
            <PieChart className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-white tracking-tight">สรุปยอดใช้จ่ายรายเดือน</h2>
            <span className="px-2 py-0.5 text-[11px] font-medium rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
              คำนวณตามวันตัดรอบบิล
            </span>
          </div>
        </div>

        {/* Right-Aligned Split Year & Month Controls */}
        <div className="flex items-center justify-end gap-2 w-full sm:w-auto min-w-0">
          {/* 1. Year Selector (Thai Buddhist Era) */}
          <div className="relative inline-flex items-center gap-1 bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-lg py-1 px-2.5 text-xs w-fit shrink-0 focus-within:ring-1 focus-within:ring-indigo-500/60 transition">
            <span className="text-xs font-semibold text-slate-200 whitespace-nowrap leading-none pointer-events-none select-none tabular-nums">
              ปี {parsedYear + 543}
            </span>
            <ChevronDown className="w-3 h-3 text-slate-400 shrink-0 pointer-events-none" />
            <select
              aria-label="เลือกปี พ.ศ."
              value={parsedYear}
              onChange={(e) => handleSelectYear(Number(e.target.value))}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            >
              {availableYears.map((y) => (
                <option key={y} value={y} className="bg-slate-900 text-slate-200">
                  ปี {y + 543}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Month Selector (Thai Month Name + Prev/Next Arrows) */}
          <div className="inline-flex items-center gap-1 bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-lg py-1 px-2 text-xs w-fit shrink-0 transition">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
              title="เดือนก่อนหน้า"
              aria-label="เดือนก่อนหน้า"
            >
              <ChevronLeft className="w-3 h-3" />
            </button>

            <div className="relative inline-flex items-center gap-1 px-1 py-0.5 rounded focus-within:ring-1 focus-within:ring-indigo-500/60 min-w-0">
              <span className="text-xs font-semibold text-slate-200 whitespace-nowrap leading-none pointer-events-none select-none">
                {THAI_MONTHS[parsedMonth - 1]}
              </span>
              <ChevronDown className="w-3 h-3 text-slate-400 shrink-0 pointer-events-none" />
              <select
                aria-label="เลือกเดือน"
                value={parsedMonth}
                onChange={(e) => handleSelectMonth(Number(e.target.value))}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              >
                {THAI_MONTHS.map((label, idx) => (
                  <option key={label} value={idx + 1} className="bg-slate-900 text-slate-200">
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleNextMonth}
              className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
              title="เดือนถัดไป"
              aria-label="เดือนถัดไป"
            >
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Category Pie Chart Summary (Placed above the 2x2 Summary Stat Cards) */}
      <CategoryPieChart
        categoryBreakdown={stats.categoryBreakdown}
        totalSpent={stats.totalSpent}
        selectedCategory={selectedCategory}
        onSelectCategory={onSelectCategory}
        title="สัดส่วนค่าใช้จ่ายตามหมวดหมู่"
        subtitle={`รอบบิล ${formatThaiMonth(currentMonth)}`}
      />

      {/* 4 Stat Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        {/* Total Spend */}
        <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-900/80 border border-slate-800/80 hover:border-slate-700 transition min-w-0 overflow-hidden">
          <div className="flex items-center justify-between gap-1 text-slate-400 mb-2">
            <span className="text-xs font-medium truncate">ยอดใช้จ่ายรวม</span>
            <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-400 shrink-0">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className="text-lg sm:text-2xl font-bold text-white tracking-tight truncate tabular-nums">
            {formatThaiCurrency(stats.totalSpent)}
          </div>
          <div className="mt-2 flex items-center gap-1 text-[11px] text-slate-400 min-w-0">
            <TrendingUp className="w-3 h-3 text-indigo-400 shrink-0" />
            <span className="truncate">รอบบิล {formatThaiMonth(currentMonth)}</span>
          </div>
        </div>

        {/* Due / Pending */}
        <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-900/80 border border-slate-800/80 hover:border-slate-700 transition relative min-w-0 overflow-hidden group">
          <div className="flex items-center justify-between gap-1 text-slate-400 mb-2">
            <span className="text-xs font-medium truncate">ยอดที่ต้องชำระ (ค้างจ่าย)</span>
            <div className="p-1.5 rounded-lg bg-rose-500/10 text-rose-400 shrink-0">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-lg sm:text-2xl font-bold text-rose-300 tracking-tight truncate tabular-nums">
            {formatThaiCurrency(stats.totalPending)}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[11px]">
            {stats.totalPending === 0 ? (
              <div className="flex items-center justify-between gap-1 w-full">
                <span className="text-emerald-400 flex items-center gap-1 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> ชำระครบแล้ว
                </span>
                {isAllMonthPaid && onUnmarkMonthPaid && (
                  <button
                    type="button"
                    onClick={() => onUnmarkMonthPaid(currentMonth)}
                    className="text-[10px] text-slate-400 hover:text-rose-400 hover:underline cursor-pointer"
                    title="ยกเลิกสถานะชำระแล้วของเดือนนี้"
                  >
                    (ยกเลิก)
                  </button>
                )}
              </div>
            ) : (
              <>
                <span className="text-slate-400">รอการชำระเงิน</span>
                {onMarkMonthPaid && (
                  <button
                    type="button"
                    onClick={() => onMarkMonthPaid(currentMonth)}
                    className="text-emerald-400 hover:text-emerald-300 hover:underline font-semibold flex items-center gap-0.5 cursor-pointer"
                  >
                    จ่ายแล้ว <ChevronRight className="w-3 h-3" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Paid Amount */}
        <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-900/80 border border-slate-800/80 hover:border-slate-700 transition min-w-0 overflow-hidden">
          <div className="flex items-center justify-between gap-1 text-slate-400 mb-2">
            <span className="text-xs font-medium truncate">ชำระแล้ว</span>
            <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-lg sm:text-2xl font-bold text-emerald-400 tracking-tight truncate tabular-nums">
            {formatThaiCurrency(stats.totalPaid)}
          </div>
          <div className="mt-2 text-[11px] text-slate-400 truncate">
            {stats.totalSpent > 0
              ? `ชำระแล้ว ${Math.round((stats.totalPaid / stats.totalSpent) * 100)}%`
              : 'ยังไม่มียอด'}
          </div>
        </div>

        {/* Installments in this month */}
        <div
          onClick={onOpenInstallmentModal}
          className="p-3.5 sm:p-4 rounded-2xl bg-slate-900/80 border border-slate-800/80 hover:border-amber-500/40 hover:bg-slate-900/90 transition cursor-pointer group min-w-0 overflow-hidden"
          title="คลิกเพื่อดูตารางผ่อนชำระทุกรอบบิล"
        >
          <div className="flex items-center justify-between gap-1 text-slate-400 mb-2">
            <span className="text-xs font-medium group-hover:text-amber-300 transition truncate">
              ผ่อนชำระ 0% รอบนี้
            </span>
            <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400 group-hover:bg-amber-500/20 transition shrink-0">
              <Layers className="w-4 h-4" />
            </div>
          </div>
          <div className="text-lg sm:text-2xl font-bold text-amber-300 tracking-tight truncate tabular-nums">
            {formatThaiCurrency(totalInstallmentMonthly)}
          </div>
          <div className="mt-2 text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-1">
            <span>{installmentCount} รายการผ่อน</span>
            {onOpenInstallmentModal && (
              <span className="text-amber-400/90 hover:underline flex items-center gap-0.5 text-[10px] font-medium">
                ดูตารางผ่อนทุกงวด <ChevronRight className="w-3 h-3" />
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Card Breakdown with Billing Cycles & Individual "จ่ายแล้ว" Buttons */}
      <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/80 border border-slate-800/80 flex flex-col justify-between min-w-0 overflow-hidden">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <CardIcon className="w-4 h-4 text-indigo-400 shrink-0" />
                <span>ยอดใช้จ่ายแยกตามรอบตัดบิลแต่ละบัตร</span>
              </h3>
              <span className="text-xs font-medium text-slate-400 shrink-0">
                {cards.length} บัตร
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mb-3.5">
              คำนวณจากวันตัดรอบบิลของแต่ละบัตร แล้วนำมารวมในรอบเดือน {formatThaiMonth(currentMonth)}
            </p>

            {/* 2-column horizontal grid for cards so height balances with the pie chart or empty state */}
            {cardBillingDetails.length === 0 ? (
              <div className="p-6 text-center rounded-xl bg-slate-800/30 border border-dashed border-slate-700/60 text-xs text-slate-400">
                ยังไม่มีข้อมูลบัตรเครดิตสำหรับแสดงสัดส่วนรอบบิล
              </div>
            ) : (
              <div className={`grid gap-2.5 ${cardBillingDetails.length > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                {cardBillingDetails.map((detail, index) => {
                  const { card, totalSpent, totalPending, installmentAmount, isPaid, cyclePeriod } = detail;
                  const pct = stats.totalSpent > 0 ? Math.round((totalSpent / stats.totalSpent) * 100) : 0;
                  // If odd number of cards and this is the last one, span 2 columns on sm screens
                  const isOddLast = cardBillingDetails.length % 2 === 1 && index === cardBillingDetails.length - 1;

                  return (
                    <div
                      key={card.id}
                      className={`p-3 rounded-xl bg-slate-800/50 border border-slate-700/60 hover:border-slate-600 transition flex flex-col justify-between gap-2 min-w-0 overflow-hidden ${
                        isOddLast ? 'sm:col-span-2' : ''
                      }`}
                    >
                      {/* Card Title & Amount */}
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-white text-xs truncate max-w-[140px]" title={card.name}>
                              {card.name}
                            </span>
                            <span className="text-slate-400 text-[11px] shrink-0">(•••• {card.last4})</span>
                          </div>
                          <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5 flex-wrap">
                            <span className="text-indigo-300 font-medium bg-indigo-500/10 px-1.5 py-0.2 rounded text-[10px]">
                              {cyclePeriod.cutoffDayLabel}
                            </span>
                            <span className="text-slate-300 truncate">{cyclePeriod.periodLabel}</span>
                          </div>
                        </div>

                        {/* Amount & Percentage */}
                        <div className="text-right shrink-0">
                          <div className="font-bold text-white text-xs sm:text-sm">
                            {formatThaiCurrency(totalSpent)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {pct}% ของยอดรวม
                          </div>
                        </div>
                      </div>

                      {/* Due Date & Installment info */}
                      <div className="flex flex-wrap items-center justify-between text-[10px] pt-1 border-t border-slate-800/80 gap-1">
                        <div className="text-slate-400 flex items-center gap-1 truncate">
                          <span>ครบกำหนด:</span>
                          <span className="text-amber-300 font-medium">{cyclePeriod.dueDateLabel}</span>
                        </div>

                        {/* Payment Status & Quick "จ่ายแล้ว" Action Button for this card */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          {totalSpent === 0 ? (
                            <span className="text-slate-500 text-[10px] italic">ไม่มีรายการ</span>
                          ) : !isPaid && totalPending > 0 ? (
                            <div className="flex items-center gap-1">
                              <span className="text-rose-400 font-semibold text-[10px]">
                                ค้าง {formatThaiCurrency(totalPending)}
                              </span>
                              {onMarkCardPaid && (
                                <button
                                  type="button"
                                  onClick={() => onMarkCardPaid(card.id, currentMonth)}
                                  className="px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-medium flex items-center gap-1 shadow-sm transition active:scale-95 cursor-pointer"
                                  title={`บันทึกว่าจ่ายยอดรอบนี้ของ ${card.name} แล้ว`}
                                >
                                  <CheckCircle2 className="w-3 h-3 text-emerald-200" />
                                  <span>จ่ายแล้ว</span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center gap-1">
                              <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 text-[10px] font-semibold flex items-center gap-0.5 border border-emerald-500/30">
                                <Check className="w-3 h-3 text-emerald-400" /> ชำระแล้ว
                              </span>
                              {onUnmarkCardPaid && (
                                <button
                                  type="button"
                                  onClick={() => onUnmarkCardPaid(card.id, currentMonth)}
                                  className="text-[10px] text-slate-500 hover:text-rose-400 hover:underline cursor-pointer ml-0.5"
                                  title="ยกเลิกสถานะชำระแล้วของบัตรนี้"
                                >
                                  ยกเลิก
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Progress Bar */}
                      <div className="w-full bg-slate-800 rounded-full h-1 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400"
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bottom Summary Note */}
          <div className="mt-3 pt-2.5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>รวมทุกรอบบิลบัตรเครดิต</span>
            <span className="font-semibold text-slate-200">
              ยอดสุทธิ: {formatThaiCurrency(stats.totalSpent)}
            </span>
          </div>
      </div>

      {/* Top 5 Frequently Used Items in Selected Billing Cycle */}
      <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/80 border border-slate-800/80 min-w-0 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 mb-3">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-400 shrink-0">
              <BarChart2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white tracking-tight">
                Top 5 รายการที่ใช้บ่อย
              </h3>
              <p className="text-[11px] text-slate-400">
                จัดอันดับตามความถี่การใช้งานเฉพาะรอบบิล {formatThaiMonth(currentMonth)}
              </p>
            </div>
          </div>
          {topFrequentItems.length > 0 && (
            <span className="text-[11px] text-slate-400 tabular-nums self-start sm:self-auto">
              แสดง {topFrequentItems.length} อันดับแรก
            </span>
          )}
        </div>

        {topFrequentItems.length === 0 ? (
          <div className="py-5 px-4 text-center rounded-xl bg-slate-800/30 border border-dashed border-slate-700/60 text-xs text-slate-400">
            ยังไม่มีข้อมูลรายการในรอบบิลนี้
          </div>
        ) : (
          <div className="space-y-2.5">
            {topFrequentItems.map((item) => (
              <div key={`${item.rank}-${item.title}`} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-md text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums ${
                        item.rank === 1
                          ? 'bg-indigo-500 text-white'
                          : 'bg-slate-800 text-slate-300 border border-slate-700/70'
                      }`}
                    >
                      {item.rank}
                    </span>
                    <span
                      className="text-xs sm:text-sm font-medium text-slate-100 truncate"
                      title={item.title}
                    >
                      {item.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span className="text-xs font-semibold text-indigo-300 whitespace-nowrap">
                      {item.count} ครั้ง
                    </span>
                    <span className="text-[11px] text-slate-400 w-9 text-right">
                      {item.percentage}%
                    </span>
                  </div>
                </div>
                <div className="w-full bg-slate-800 rounded-full h-1.5 sm:h-2 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      item.rank === 1
                        ? 'bg-gradient-to-r from-indigo-500 via-cyan-400 to-emerald-400'
                        : 'bg-gradient-to-r from-indigo-500 to-cyan-400'
                    }`}
                    style={{ width: `${item.percentage}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
