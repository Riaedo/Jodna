import React, { useState, useEffect, useMemo } from 'react';
import { Transaction, CreditCard, TransactionCategory } from '../types';
import {
  CATEGORY_INFO,
  calculateBillingCycle,
  getFrequentlyUsedTitlesFromHistory,
  getFrequentTagsFromHistory,
  cleanTagName,
  getTagComparisonKey,
  hasTagCaseInsensitive,
  normalizeUniqueTags,
  FrequentUserItem,
} from '../utils/cardUtils';
import {
  X,
  Layers,
  Calendar,
  Tag,
  Plus,
  CreditCard as CardIcon,
  Clock,
  Check,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import { FIRESTORE_LIMITS } from '../services/firestoreSanitizer';
import { useLockBodyScroll } from '../hooks/useLockBodyScroll';

interface TransactionModalProps {
  isOpen: boolean;
  initialData?: Transaction | null;
  cards: CreditCard[];
  existingTransactions?: Transaction[];
  onClose: () => void;
  onSave: (
    txData: Omit<Transaction, 'id' | 'createdAt'> & { id?: string; installmentGroupId?: string },
    options?: { autoGenerateRemaining?: boolean; updateEntireSeries?: boolean }
  ) => void;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  isOpen,
  initialData,
  cards,
  existingTransactions = [],
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState<string>('');
  const [cardId, setCardId] = useState<string>(cards[0]?.id || '');
  const [category, setCategory] = useState<TransactionCategory>('food');
  const [date, setDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [tags, setTags] = useState<string[]>([]);
  const [newTagInput, setNewTagInput] = useState('');
  const [tagFeedback, setTagFeedback] = useState<string | null>(null);
  const [isInstallment, setIsInstallment] = useState(false);
  const [totalInstallments, setTotalInstallments] = useState<number | string>(10);
  const [currentInstallment, setCurrentInstallment] = useState<number | string>(1);
  const [autoGenerateRemaining, setAutoGenerateRemaining] = useState(true);
  const [updateEntireSeries, setUpdateEntireSeries] = useState(false);
  const [note, setNote] = useState('');
  const [isPaid, setIsPaid] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useLockBodyScroll(isOpen);

  useEffect(() => {
    setTagFeedback(null);
    setFormError(null);
    if (initialData) {
      setTitle(initialData.title);
      setAmount(initialData.amount.toString());
      setCardId(initialData.cardId);
      setCategory(initialData.category);
      setDate(initialData.date);
      setTags(initialData.tags || []);
      setNewTagInput('');
      setIsInstallment(initialData.isInstallment || false);
      setTotalInstallments(initialData.totalInstallments || 10);
      setCurrentInstallment(initialData.currentInstallment || 1);
      setAutoGenerateRemaining(false);
      setUpdateEntireSeries(false);
      setNote(initialData.note || '');
      setIsPaid(initialData.isPaid || false);
    } else {
      setTitle('');
      setAmount('');
      setCardId(cards[0]?.id || '');
      setCategory('food');
      setDate(new Date().toISOString().split('T')[0]);
      setTags([]);
      setNewTagInput('');
      setIsInstallment(false);
      setTotalInstallments(10);
      setCurrentInstallment(1);
      setAutoGenerateRemaining(true);
      setUpdateEntireSeries(false);
      setNote('');
      setIsPaid(false);
    }
  }, [initialData, isOpen, cards]);

  const selectedCard = cards.find((c) => c.id === cardId);
  const numAmount = parseFloat(amount) || 0;

  const parsedTotal = typeof totalInstallments === 'number'
    ? totalInstallments
    : parseInt(totalInstallments || '0', 10);
  const effectiveTotal = Math.max(1, parsedTotal || 1);

  const parsedCurrent = typeof currentInstallment === 'number'
    ? currentInstallment
    : parseInt(currentInstallment || '0', 10);
  const effectiveCurrent = Math.max(1, Math.min(parsedCurrent || 1, effectiveTotal));

  const monthlyInstallment = isInstallment && effectiveTotal > 0
    ? Math.round((numAmount / effectiveTotal) * 100) / 100
    : numAmount;

  // Compute billing cycle
  const billingCycleMonth = selectedCard
    ? calculateBillingCycle(date, selectedCard.billingCutoffDay)
    : date.slice(0, 7);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedTitle = title.trim();
    const trimmedNote = note.trim();

    if (!trimmedTitle) {
      setFormError('กรุณาระบุชื่อรายการใช้จ่าย');
      return;
    }
    if (trimmedTitle.length > FIRESTORE_LIMITS.TX_TITLE_MAX_LEN) {
      setFormError(
        `ชื่อรายการใช้จ่ายยาวเกิน ${FIRESTORE_LIMITS.TX_TITLE_MAX_LEN} ตัวอักษร (ปัจจุบัน ${trimmedTitle.length} ตัวอักษร) กรุณาแก้ไขให้สั้นลง`
      );
      return;
    }
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setFormError('จำนวนเงินต้องเป็นตัวเลขที่มากกว่า 0 บาท');
      return;
    }
    if (!cardId) {
      setFormError('กรุณาเลือกบัตรเครดิต');
      return;
    }
    if (trimmedNote.length > FIRESTORE_LIMITS.TX_NOTE_MAX_LEN) {
      setFormError(
        `หมายเหตุยาวเกิน ${FIRESTORE_LIMITS.TX_NOTE_MAX_LEN} ตัวอักษร (ปัจจุบัน ${trimmedNote.length} ตัวอักษร) กรุณาแก้ไขให้สั้นลง`
      );
      return;
    }
    if (
      isInstallment &&
      (!Number.isFinite(parsedTotal) ||
        parsedTotal < FIRESTORE_LIMITS.TX_INSTALLMENTS_MIN ||
        parsedTotal > FIRESTORE_LIMITS.TX_INSTALLMENTS_MAX)
    ) {
      setFormError(
        `จำนวนงวดผ่อนชำระต้องอยู่ระหว่าง ${FIRESTORE_LIMITS.TX_INSTALLMENTS_MIN} ถึง ${FIRESTORE_LIMITS.TX_INSTALLMENTS_MAX} เดือน`
      );
      return;
    }

    const finalTags = normalizeUniqueTags(tags, undefined, Number.MAX_SAFE_INTEGER);
    if (finalTags.length > FIRESTORE_LIMITS.TX_TAGS_MAX_COUNT) {
      setFormError(`เลือกได้สูงสุด ${FIRESTORE_LIMITS.TX_TAGS_MAX_COUNT} แท็กต่อรายการ (ปัจจุบัน ${finalTags.length} แท็ก)`);
      return;
    }

    onSave(
      {
        id: initialData?.id,
        installmentGroupId: initialData?.installmentGroupId,
        title: trimmedTitle,
        amount: numAmount,
        cardId,
        category,
        tags: finalTags.length > 0 ? finalTags : initialData ? [] : undefined,
        date,
        billingCycleMonth,
        isInstallment,
        totalInstallments: isInstallment ? effectiveTotal : undefined,
        currentInstallment: isInstallment ? effectiveCurrent : undefined,
        monthlyInstallmentAmount: isInstallment ? monthlyInstallment : undefined,
        note: trimmedNote || undefined,
        isPaid,
      },
      {
        autoGenerateRemaining: isInstallment ? autoGenerateRemaining : false,
        updateEntireSeries: isInstallment && Boolean(initialData?.installmentGroupId) ? updateEntireSeries : false,
      }
    );
    onClose();
  };

  // Smart Tag Suggestions: Top 10 most frequently used tags from saved records ONLY
  const { frequentTags, canonicalTagLookup } = useMemo(() => {
    if (!isOpen) {
      return {
        frequentTags: [] as ReturnType<typeof getFrequentTagsFromHistory>,
        canonicalTagLookup: new Map<string, string>(),
      };
    }
    const allRanked = getFrequentTagsFromHistory(existingTransactions, Number.MAX_SAFE_INTEGER);
    const lookup = new Map<string, string>();
    for (const item of allRanked) {
      lookup.set(getTagComparisonKey(item.tag), item.tag);
    }
    return {
      frequentTags: allRanked.slice(0, 10),
      canonicalTagLookup: lookup,
    };
  }, [isOpen, existingTransactions]);

  const handleToggleTag = (tagText: string) => {
    const cleaned = cleanTagName(tagText);
    if (!cleaned) return;
    const key = cleaned.toLowerCase();

    if (hasTagCaseInsensitive(tags, cleaned)) {
      setTags((prev) => prev.filter((t) => getTagComparisonKey(t) !== key));
      setTagFeedback(null);
      return;
    }

    if (tags.length >= 10) {
      setTagFeedback('เลือกได้สูงสุด 10 แท็กต่อรายการ');
      return;
    }

    const canonical = canonicalTagLookup.get(key) || cleaned;
    setTags((prev) => (hasTagCaseInsensitive(prev, canonical) ? prev : [...prev, canonical]));
    setTagFeedback(null);
  };

  const handleAddCustomTag = (e: React.KeyboardEvent | React.MouseEvent) => {
    if ('key' in e && e.key !== 'Enter') return;
    e.preventDefault();

    const rawParts = newTagInput.split(',').map((part) => cleanTagName(part)).filter(Boolean);
    if (rawParts.length === 0) return;

    let addedCount = 0;
    let hadDuplicate = false;
    let hitLimit = false;

    const nextTags = [...tags];
    for (const candidate of rawParts) {
      if (hasTagCaseInsensitive(nextTags, candidate)) {
        hadDuplicate = true;
        continue;
      }
      if (nextTags.length >= 10) {
        hitLimit = true;
        break;
      }
      const key = candidate.toLowerCase();
      nextTags.push(canonicalTagLookup.get(key) || candidate);
      addedCount += 1;
    }

    if (addedCount > 0) {
      setTags(nextTags);
      setNewTagInput('');
      setTagFeedback(hitLimit ? 'เพิ่มได้สูงสุด 10 แท็กต่อรายการ' : null);
    } else if (hitLimit) {
      setTagFeedback('เลือกได้สูงสุด 10 แท็กต่อรายการ');
    } else if (hadDuplicate) {
      setTagFeedback('มีแท็กนี้อยู่ในรายการแล้ว');
      setNewTagInput('');
    }
  };

  // User's frequent titles from past transaction history ONLY (excluding installments, max 8 items)
  const historyFrequentItems = useMemo(() => {
    if (!isOpen) return [];
    return getFrequentlyUsedTitlesFromHistory(existingTransactions, 8);
  }, [isOpen, existingTransactions]);

  // Datalist options for native autocomplete from history ONLY
  const allDatalistOptions = useMemo(() => {
    return historyFrequentItems.map((h) => h.title);
  }, [historyFrequentItems]);

  const handleSelectHistoryItem = (item: FrequentUserItem) => {
    setTitle(item.title);
    if (item.category) {
      setCategory(item.category);
    }
    if (item.tags && item.tags.length > 0) {
      setTags((prev) => normalizeUniqueTags([...prev, ...item.tags!], undefined, 10));
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150 overflow-x-hidden">
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl w-[calc(100vw-1.5rem)] max-w-lg p-4 sm:p-6 shadow-2xl text-slate-100 max-h-[90dvh] overflow-y-auto overflow-x-hidden">
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 shrink-0">
              <CardIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-white tracking-tight truncate">
                {initialData ? 'แก้ไขรายการใช้จ่าย' : 'บันทึกรายการใช้จ่ายบัตรเครดิต'}
              </h3>
              <p className="text-xs text-slate-400">
                รอบบิลจะถูกคำนวณอัตโนมัติตามวันตัดรอบของบัตร
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* Title with Frequently Used Items Selector from History ONLY */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                ชื่อรายการ / ร้านค้า / วัตถุประสงค์ <span className="text-rose-400">*</span>
              </label>
              <span
                className={`text-[10px] font-mono ${
                  title.trim().length > FIRESTORE_LIMITS.TX_TITLE_MAX_LEN
                    ? 'text-rose-400 font-bold'
                    : 'text-slate-500'
                }`}
              >
                {title.trim().length}/{FIRESTORE_LIMITS.TX_TITLE_MAX_LEN}
              </span>
            </div>

            <input
              type="text"
              required
              list="frequent-expense-history"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="เช่น 7-Eleven, Tops Market, เติมน้ำมัน, Shopee"
              className="w-full px-3.5 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition"
            />
            <datalist id="frequent-expense-history">
              {allDatalistOptions.map((opt) => (
                <option key={opt} value={opt} />
              ))}
            </datalist>

            {/* Quick-select chips: Derived ONLY from transaction history */}
            {historyFrequentItems.length > 0 ? (
              <div className="mt-2 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="flex items-center gap-1.5 text-slate-300 font-medium">
                    <Clock className="w-3 h-3 text-amber-400" />
                    <span>รายการที่ใช้บ่อยจากประวัติ:</span>
                  </span>
                  <span className="text-[10px] text-slate-400">คลิกเพื่อเลือกทันที</span>
                </div>

                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-0.5">
                  {historyFrequentItems.map((item) => {
                    const isMatched = title.trim().toLowerCase() === item.title.toLowerCase();
                    const itemCatInfo = item.category ? CATEGORY_INFO[item.category] : null;
                    return (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => handleSelectHistoryItem(item)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition flex items-center gap-1.5 cursor-pointer ${
                          isMatched
                            ? 'bg-indigo-600/30 border-indigo-500 text-white shadow-sm ring-1 ring-indigo-500/50'
                            : 'bg-slate-800/80 border-slate-700/70 text-slate-300 hover:bg-slate-700 hover:text-white hover:border-slate-600'
                        }`}
                      >
                        {itemCatInfo && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0 shadow-sm"
                            style={{ backgroundColor: itemCatInfo.hexColor }}
                          />
                        )}
                        <span className="truncate max-w-[170px]">{item.title}</span>
                        {item.count > 1 && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-700 text-amber-300/90 font-mono">
                            {item.count} ครั้ง
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="mt-1.5 text-[11px] text-slate-500 flex items-center gap-1">
                <Clock className="w-3 h-3 text-slate-500 shrink-0" />
                <span>จะแสดงรายการที่ใช้บ่อยจากประวัติการใช้จ่ายของคุณที่นี่โดยอัตโนมัติ</span>
              </p>
            )}
          </div>

          {/* Amount & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                จำนวนเงิน (บาท) <span className="text-rose-400">*</span>
              </label>
              <input
                type="number"
                step="any"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full min-w-0 px-3.5 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-sm font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition"
              />
            </div>

            <div className="min-w-0">
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                วันที่ทำรายการ <span className="text-rose-400">*</span>
              </label>
              <div className="relative min-w-0">
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full min-w-0 px-3.5 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:border-indigo-500 transition cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Card Selection */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              เลือกบัตรเครดิตที่ใช้ <span className="text-rose-400">*</span>
            </label>
            <select
              value={cardId}
              onChange={(e) => setCardId(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:border-indigo-500 transition cursor-pointer"
            >
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.bank} •••• {c.last4}) - ตัดรอบวันที่ {c.billingCutoffDay}
                </option>
              ))}
            </select>
            {selectedCard && (
              <p className="text-[11px] text-indigo-300/80 mt-1">
                รอบบิลคำนวณได้: {billingCycleMonth} (ตัดรอบทุกวันที่ {selectedCard.billingCutoffDay}, กำหนดชำระวันที่ {selectedCard.paymentDueDay})
              </p>
            )}
          </div>

          {/* Category */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              หมวดหมู่ค่าใช้จ่าย
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(Object.keys(CATEGORY_INFO) as TransactionCategory[]).map((cat) => {
                const info = CATEGORY_INFO[cat];
                const isSelected = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`p-2 rounded-xl text-xs font-medium border text-left transition flex items-center gap-2 cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-600/20 border-indigo-500 text-white shadow-sm ring-1 ring-indigo-500/50'
                        : 'bg-slate-800/50 border-slate-700/60 text-slate-300 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 shadow-sm"
                      style={{ backgroundColor: info.hexColor }}
                    />
                    <span className="truncate">{info.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Category Tagging System with Smart Tag Suggestions */}
          <div className="space-y-2.5 p-3.5 rounded-xl bg-slate-800/40 border border-slate-700/60 overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 min-w-0">
                <Tag className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="truncate">แท็กกำกับรายการ (Tags)</span>
              </label>
              <span className="text-[11px] text-slate-400 shrink-0 font-mono">
                {tags.length > 0 ? `เลือกแล้ว ${tags.length}/10` : 'สูงสุด 10 แท็ก'}
              </span>
            </div>

            {/* Selected Tags Display */}
            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {tags.map((tagItem) => (
                  <span
                    key={tagItem}
                    className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[30px] max-w-full rounded-lg text-xs font-medium bg-indigo-500/20 text-indigo-200 border border-indigo-500/40"
                  >
                    <span className="truncate">#{tagItem}</span>
                    <button
                      type="button"
                      onClick={() => handleToggleTag(tagItem)}
                      className="p-0.5 text-indigo-300 hover:text-white rounded transition cursor-pointer shrink-0"
                      aria-label={`ลบแท็ก ${tagItem}`}
                      title={`ลบแท็ก #${tagItem}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Smart Tag Suggestions (Top 10 Most Frequently Used from History) */}
            <div className="space-y-1.5 pt-0.5">
              {frequentTags.length > 0 ? (
                <>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span className="flex items-center gap-1 text-slate-300 font-medium">
                      <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
                      <span>แท็กที่ใช้บ่อย (แนะนำอัตโนมัติ):</span>
                    </span>
                    <span className="text-[10px] text-slate-400 shrink-0 hidden xs:inline">
                      แตะเพื่อเลือก/ยกเลิก
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {frequentTags.map((item) => {
                      const isSelected = hasTagCaseInsensitive(tags, item.tag);
                      return (
                        <button
                          key={item.tag}
                          type="button"
                          onClick={() => handleToggleTag(item.tag)}
                          aria-pressed={isSelected}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] max-w-full rounded-lg text-xs font-medium transition cursor-pointer border active:scale-95 ${
                            isSelected
                              ? 'bg-indigo-600 border-indigo-400 text-white shadow-sm ring-1 ring-indigo-400/50'
                              : 'bg-slate-800/90 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700 hover:border-slate-500'
                          }`}
                          title={
                            isSelected
                              ? `คลิกเพื่อนำแท็ก #${item.tag} ออก`
                              : `คลิกเพื่อเพิ่มแท็ก #${item.tag} (ใช้แล้ว ${item.count} ครั้ง)`
                          }
                        >
                          {isSelected && <Check className="w-3 h-3 shrink-0" />}
                          <span className="truncate">#{item.tag}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono shrink-0 ${
                              isSelected
                                ? 'bg-indigo-500/50 text-indigo-100'
                                : 'bg-slate-700/80 text-amber-300/90'
                            }`}
                          >
                            {item.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  ยังไม่มีประวัติแท็กที่บันทึกไว้ — เมื่อบันทึกแท็กใหม่ ระบบจะแนะนำแท็กที่ใช้บ่อยสูงสุด 10 อันดับที่นี่โดยอัตโนมัติ
                </p>
              )}
            </div>

            {/* Custom Tag Input */}
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={newTagInput}
                onChange={(e) => {
                  setNewTagInput(e.target.value);
                  if (tagFeedback) setTagFeedback(null);
                }}
                onKeyDown={handleAddCustomTag}
                placeholder="พิมพ์แท็กใหม่ เช่น ท่องเที่ยวญี่ปุ่น, ของแต่งบ้าน..."
                className="min-w-0 flex-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition"
              />
              <button
                type="button"
                onClick={handleAddCustomTag}
                disabled={!cleanTagName(newTagInput)}
                className="shrink-0 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-700 hover:bg-slate-600 disabled:opacity-40 text-slate-200 transition flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>เพิ่ม</span>
              </button>
            </div>

            {tagFeedback && (
              <p className="text-[11px] text-amber-300 font-medium">{tagFeedback}</p>
            )}
          </div>

          {/* Installment Options */}
          <div className="p-3.5 rounded-xl bg-slate-800/50 border border-slate-700/60 space-y-3">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isInstallment}
                onChange={(e) => setIsInstallment(e.target.checked)}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 bg-slate-700 border-slate-600"
              />
              <span className="text-xs font-semibold text-slate-200 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-amber-400" />
                ผ่อนชำระ 0% / รายเดือน
              </span>
            </label>

            {isInstallment && (
              <div className="space-y-3 pt-2 border-t border-slate-700/50">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Total Installments - Free input with quick presets */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[11px] font-semibold text-slate-300">
                        จำนวนงวดทั้งหมด (เดือน) <span className="text-rose-400">*</span>
                      </label>
                      <span className="text-[10px] text-amber-400/90 font-medium">
                        ใส่อิสระได้ทุกเดือน
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        min="1"
                        max="240"
                        value={totalInstallments}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '') {
                            setTotalInstallments('');
                          } else {
                            const num = parseInt(val, 10);
                            if (!isNaN(num)) {
                              setTotalInstallments(Math.max(1, num));
                              if (Number(currentInstallment) > num) {
                                setCurrentInstallment(num);
                              }
                            }
                          }
                        }}
                        onBlur={() => {
                          if (!totalInstallments || Number(totalInstallments) < 1) {
                            setTotalInstallments(1);
                          }
                        }}
                        placeholder="เช่น 3, 6, 10, 18, 36..."
                        className="w-full px-3 py-2 pr-12 bg-slate-800 border border-slate-700 rounded-xl text-sm font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400 pointer-events-none">
                        เดือน
                      </span>
                    </div>

                    {/* Quick presets */}
                    <div className="flex items-center gap-1.5 flex-wrap mt-2">
                      <span className="text-[10px] text-slate-400">ปุ่มลัด:</span>
                      {[3, 4, 6, 10, 12, 18, 24, 36].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setTotalInstallments(m);
                            if (Number(currentInstallment) > m) {
                              setCurrentInstallment(m);
                            }
                          }}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium transition cursor-pointer border ${
                            Number(totalInstallments) === m
                              ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-bold'
                              : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white hover:bg-slate-700'
                          }`}
                        >
                          {m} ด.
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Current Installment */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[11px] font-semibold text-slate-300">
                        งวดปัจจุบัน <span className="text-rose-400">*</span>
                      </label>
                      <span className="text-[10px] text-slate-400">
                        เริ่มต้นงวดที่
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        min="1"
                        max={effectiveTotal}
                        value={currentInstallment}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '') {
                            setCurrentInstallment('');
                          } else {
                            const num = parseInt(val, 10);
                            if (!isNaN(num)) {
                              setCurrentInstallment(Math.max(1, Math.min(num, effectiveTotal)));
                            }
                          }
                        }}
                        onBlur={() => {
                          if (!currentInstallment || Number(currentInstallment) < 1) {
                            setCurrentInstallment(1);
                          }
                        }}
                        className="w-full px-3 py-2 pr-16 bg-slate-800 border border-slate-700 rounded-xl text-sm font-semibold text-white focus:outline-none focus:border-indigo-500 transition"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400 pointer-events-none">
                        / {effectiveTotal} งวด
                      </span>
                    </div>

                    {/* Quick current installment presets */}
                    <div className="flex items-center gap-1.5 flex-wrap mt-2">
                      <span className="text-[10px] text-slate-400">เริ่มต้นที่:</span>
                      {[1, 2, 3].filter((n) => n <= effectiveTotal).map((inst) => (
                        <button
                          key={inst}
                          type="button"
                          onClick={() => setCurrentInstallment(inst)}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium transition cursor-pointer border ${
                            Number(currentInstallment) === inst
                              ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300 font-bold'
                              : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white hover:bg-slate-750'
                          }`}
                        >
                          งวด {inst}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="text-xs text-amber-300/90 font-medium bg-amber-500/10 p-2.5 rounded-xl border border-amber-500/20 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    ยอดเรียกเก็บต่องวด: <strong className="text-white text-sm">{monthlyInstallment.toLocaleString('th-TH')} บาท</strong>
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-semibold border border-amber-500/30">
                    งวดที่ {effectiveCurrent} จากทั้งหมด {effectiveTotal} งวด
                  </span>
                </div>

                {!initialData ? (
                  <div className="pt-2 border-t border-slate-700/50 space-y-1">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoGenerateRemaining}
                        onChange={(e) => setAutoGenerateRemaining(e.target.checked)}
                        className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 bg-slate-700 border-slate-600 cursor-pointer"
                      />
                      <span className="text-xs font-semibold text-indigo-300">
                        ให้รายการผ่อนชำระ ปรากฏในรอบบิลถัดไปโดยอัตโนมัติ
                      </span>
                    </label>
                    {autoGenerateRemaining && (
                      <p className="text-[11px] text-slate-400 pl-6 leading-relaxed">
                        ระบบจะสร้างรายการยอดละ {monthlyInstallment.toLocaleString('th-TH')} บาท บันทึกลงในรอบบิลถัดไปจนครบงวดที่ {effectiveTotal} อัตโนมัติ
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="pt-2 border-t border-slate-700/50 space-y-2">
                    {initialData.installmentGroupId && (
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={updateEntireSeries}
                          onChange={(e) => setUpdateEntireSeries(e.target.checked)}
                          className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 bg-slate-700 border-slate-600 cursor-pointer"
                        />
                        <span className="text-xs font-semibold text-indigo-300">
                          อัปเดตข้อมูลทุกงวดในแผนนี้ ({effectiveTotal} งวด)
                        </span>
                      </label>
                    )}
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoGenerateRemaining}
                        onChange={(e) => setAutoGenerateRemaining(e.target.checked)}
                        className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 bg-slate-700 border-slate-600 cursor-pointer"
                      />
                      <span className="text-xs font-semibold text-amber-300">
                        สร้างงวดถัดไปที่ยังไม่มีในระบบให้ครบ {effectiveTotal} งวดอัตโนมัติ
                      </span>
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Note */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                หมายเหตุเพิ่มเติม (ถ้ามี)
              </label>
              <span
                className={`text-[10px] font-mono ${
                  note.trim().length > FIRESTORE_LIMITS.TX_NOTE_MAX_LEN
                    ? 'text-rose-400 font-bold'
                    : 'text-slate-500'
                }`}
              >
                {note.trim().length}/{FIRESTORE_LIMITS.TX_NOTE_MAX_LEN}
              </span>
            </div>
            <input
              type="text"
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="เช่น มี cash back 1%, ใช้คะแนนแลกส่วนลด, สลิปเก็บในกระเป๋า"
              className="w-full px-3.5 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition"
            />
          </div>

          {/* Payment Status Checkbox */}
          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="isPaidCheckbox"
              checked={isPaid}
              onChange={(e) => setIsPaid(e.target.checked)}
              className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 bg-slate-700 border-slate-600 cursor-pointer"
            />
            <label htmlFor="isPaidCheckbox" className="text-xs text-slate-300 cursor-pointer">
              ทำเครื่องหมายว่าชำระยอดรายการนี้แล้ว
            </label>
          </div>

          {/* Action Buttons */}
          <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5 sm:gap-3 pt-4 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 transition cursor-pointer"
            >
              {initialData ? 'บันทึกการแก้ไข' : 'บันทึกรายการ'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
