import React, { useState, useMemo } from 'react';
import type { CardDueStatus, CreditCard } from '../types';
import {
  formatThaiCurrency,
  formatThaiDate,
  formatThaiMonth,
  calculateCardCutoffAlertStatus,
} from '../utils/cardUtils';
import {
  AlertTriangle,
  Clock,
  CheckCircle2,
  BellRing,
  CreditCard as CardIcon,
  Check,
  ChevronRight,
  ShieldAlert,
  Bell,
} from 'lucide-react';

interface DueAlertBannerProps {
  dueStatuses: CardDueStatus[];
  cards?: CreditCard[];
  onMarkCardPaid: (cardId: string, cycleMonth: string) => void;
}

export const DueAlertBanner: React.FC<DueAlertBannerProps> = ({
  dueStatuses,
  cards,
  onMarkCardPaid,
}) => {
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported');
  const [testNotificationSent, setTestNotificationSent] = useState(false);

  // Filter urgent cards: unpaid with remaining balance due and overdue, critical (<=3 days), or warning (<=7 days)
  const urgentCards = dueStatuses.filter((s) => {
    const remaining = s.pendingAmount ?? s.cycleAmount;
    return (
      !s.isPaid &&
      remaining > 0 &&
      (s.severity === 'overdue' || s.severity === 'critical' || s.severity === 'warning')
    );
  });

  // Calculate cards nearing cutoff (0 to 3 days before billing cycle cutoff)
  const cutoffAlerts = useMemo(() => {
    if (!cards || cards.length === 0) return [];
    return cards
      .map((c) => ({ card: c, alert: calculateCardCutoffAlertStatus(c) }))
      .filter((item) => item.alert.isNearCutoff);
  }, [cards]);

  const requestBrowserNotification = async () => {
    if (!('Notification' in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setNotificationPermission(perm);
      if (perm === 'granted') {
        const urgent = urgentCards[0];
        let msg = '';
        if (urgent) {
          msg = `เตือนกำหนดชำระ: ${urgent.card.name} ยอด ${formatThaiCurrency(urgent.pendingAmount ?? urgent.cycleAmount)} ครบกำหนด ${formatThaiDate(urgent.nextDueDate)}`;
        } else if (cutoffAlerts.length > 0) {
          msg = `เตือนวันตัดรอบบิล: ${cutoffAlerts[0].card.name} (${cutoffAlerts[0].alert.label})`;
        } else {
          msg = 'เปิดระบบแจ้งเตือนกำหนดชำระและวันตัดรอบบิลเรียบร้อยแล้ว!';
        }
        new Notification('💳 CardPulse Alert', {
          body: msg,
          icon: '/favicon.ico',
        });
        setTestNotificationSent(true);
        setTimeout(() => setTestNotificationSent(false), 5000);
      }
    } catch (e) {
      console.error(e);
    }
  };

  if (dueStatuses.length === 0 && (!cards || cards.length === 0)) return null;

  return (
    <div className="space-y-1.5">
      {/* If there are urgent cards, show ultra-compact warning banner (~50% smaller height) */}
      {urgentCards.length > 0 ? (
        <div className="relative overflow-hidden rounded-xl border border-rose-500/30 bg-gradient-to-r from-rose-950/70 via-slate-900 to-amber-950/50 px-2.5 py-2 sm:px-3 sm:py-2 shadow-md shadow-rose-950/20 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-rose-500/20">
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="p-1 rounded-md bg-rose-500/20 text-rose-400 border border-rose-500/30 shrink-0">
                <BellRing className="w-3.5 h-3.5" />
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-[11px] sm:text-xs font-bold text-white tracking-tight truncate">
                  แจ้งเตือนกำหนดชำระ ({urgentCards.length} ใบ)
                </h2>
                <span className="hidden md:inline text-[10px] font-medium text-rose-300/90 shrink-0">
                  · ตรวจสอบยอดเพื่อเลี่ยงดอกเบี้ย
                </span>
              </div>
            </div>

            {/* Compact Notification permission button */}
            <div className="flex items-center gap-1.5 shrink-0">
              {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={requestBrowserNotification}
                  className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center gap-1 transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <BellRing className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                  <span className="hidden sm:inline">เปิดเตือนบนเบราว์เซอร์</span>
                  <span className="sm:hidden">แจ้งเตือน</span>
                </button>
              )}
              {testNotificationSent && (
                <span className="text-[10px] text-emerald-400 flex items-center gap-1 whitespace-nowrap">
                  <Check className="w-2.5 h-2.5" /> ส่งทดสอบแล้ว
                </span>
              )}
            </div>
          </div>

          {/* Ultra-Compact Alert Cards List */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 mt-1.5 max-h-[140px] sm:max-h-[112px] overflow-y-auto pr-0.5">
            {urgentCards.map((status) => {
              const isOverdue = status.severity === 'overdue';
              const isCritical = status.severity === 'critical';

              return (
                <div
                  key={status.card.id}
                  className={`px-2 py-1.5 rounded-lg border transition-all flex flex-col gap-1 min-w-0 ${
                    isOverdue
                      ? 'bg-rose-950/50 border-rose-500/50 hover:border-rose-400'
                      : isCritical
                      ? 'bg-amber-950/40 border-amber-500/40 hover:border-amber-400'
                      : 'bg-slate-900/80 border-slate-700/80 hover:border-slate-600'
                  }`}
                >
                  {/* Row 1: Card name + last4 + days badge */}
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <div className="w-4 h-4 rounded bg-slate-800 flex items-center justify-center text-slate-300 shrink-0">
                        <CardIcon className="w-2.5 h-2.5 text-indigo-400" />
                      </div>
                      <h3 className="text-[11px] font-semibold text-white truncate leading-tight">
                        {status.card.name}
                      </h3>
                      {status.card.last4 && (
                        <span className="text-[9.5px] text-slate-400 shrink-0 tabular-nums">
                          ••{status.card.last4}
                        </span>
                      )}
                    </div>

                    <div className="shrink-0">
                      {isOverdue ? (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-rose-500 text-white whitespace-nowrap tabular-nums leading-none">
                          <ShieldAlert className="w-2.5 h-2.5 shrink-0" />
                          เลย {Math.abs(status.daysRemaining)} ว.
                        </span>
                      ) : isCritical ? (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 whitespace-nowrap tabular-nums leading-none">
                          <Clock className="w-2.5 h-2.5 shrink-0" />
                          อีก {status.daysRemaining} ว.
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-slate-800 text-slate-300 border border-slate-700 whitespace-nowrap tabular-nums leading-none">
                          <Clock className="w-2.5 h-2.5 shrink-0" />
                          อีก {status.daysRemaining} ว.
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Row 2: Amount + Due Date + Cycle + Quick Pay Button */}
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-baseline gap-1.5 min-w-0 flex-1 overflow-hidden">
                      <span className="text-xs font-bold text-white tracking-tight tabular-nums whitespace-nowrap shrink-0">
                        {formatThaiCurrency(status.pendingAmount ?? status.cycleAmount)}
                      </span>
                      <span className="text-[9.5px] text-rose-300/90 truncate tabular-nums">
                        กำหนด {formatThaiDate(status.nextDueDate)} · {formatThaiMonth(status.cycleMonth)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onMarkCardPaid(status.card.id, status.cycleMonth)}
                      className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/30 transition inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                      <span>ชำระแล้ว</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Ultra-slim Good Standing Status Bar (~50% smaller height) */
        <div className="px-2.5 py-1.5 rounded-xl bg-slate-900/60 border border-slate-800 flex items-center justify-between gap-2 text-slate-300">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[11px] sm:text-xs font-semibold text-white truncate">
                สถานะการชำระปกติทุกบัตร
              </span>
              <span className="hidden sm:inline text-[10px] text-slate-400 truncate">
                · ไม่มีบัตรรอชำระด่วนใน 7 วัน
              </span>
            </div>
          </div>
          {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={requestBrowserNotification}
              className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 flex items-center gap-1 transition whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BellRing className="w-2.5 h-2.5 text-indigo-400 shrink-0" />
              <span className="hidden sm:inline">เปิดเตือนบนเบราว์เซอร์</span>
              <span className="sm:hidden">แจ้งเตือน</span>
            </button>
          )}
        </div>
      )}

      {/* 3-Day Billing Cutoff Alerts Banner (Ultra-Compact) */}
      {cutoffAlerts.length > 0 && (
        <div className="relative overflow-hidden rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-950/70 via-slate-900 to-amber-950/40 px-2.5 py-2 sm:px-3 sm:py-2 shadow-md shadow-amber-950/20 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-amber-500/20">
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="p-1 rounded-md bg-amber-400 text-slate-950 shrink-0">
                <Bell className="w-3.5 h-3.5 fill-slate-950" />
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                <h3 className="text-[11px] sm:text-xs font-bold text-white tracking-tight truncate">
                  แจ้งเตือนก่อนตัดรอบบิล ({cutoffAlerts.length} ใบ)
                </h3>
                <span className="hidden md:inline text-[10px] text-amber-200/85 truncate">
                  · ยอดหลังตัดรอบยกไปรอบถัดไป
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 mt-1.5 max-h-[104px] overflow-y-auto pr-0.5">
            {cutoffAlerts.map(({ card, alert }) => (
              <div
                key={card.id}
                className="px-2 py-1.5 rounded-lg bg-slate-900/90 border border-amber-500/30 flex items-center justify-between gap-1.5 min-w-0"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="w-4 h-4 rounded bg-amber-400/15 text-amber-300 border border-amber-400/30 flex items-center justify-center shrink-0">
                    <CardIcon className="w-2.5 h-2.5" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-[11px] font-semibold text-white truncate leading-tight">
                      {card.name}
                    </h4>
                    <p className="text-[9.5px] text-slate-400 truncate tabular-nums">
                      ตัดรอบวันที่ {card.billingCutoffDay} · ••{card.last4}
                    </p>
                  </div>
                </div>

                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-amber-400 text-slate-950 whitespace-nowrap tabular-nums shrink-0 leading-none">
                  <Bell className="w-2.5 h-2.5 fill-slate-950 shrink-0" />
                  <span>{alert.daysUntilCutoff === 0 ? 'ตัดรอบวันนี้' : `อีก ${alert.daysUntilCutoff} ว.`}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
