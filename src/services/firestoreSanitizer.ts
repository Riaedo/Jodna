import { CreditCard, Transaction, TransactionCategory } from '../types';

export const FIRESTORE_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

export const FIRESTORE_LIMITS = {
  ID_MAX_LEN: 128,
  BRAND_NAME_MAX_LEN: 100,
  BRAND_TAGLINE_MAX_LEN: 200,
  BRAND_LOGO_MAX_CHARS: 200000,
  BG_IMAGE_MAX_CHARS: 600000,
  BG_OPACITY_MIN: 0,
  BG_OPACITY_MAX: 1,
  BG_BLUR_MIN: 0,
  BG_BLUR_MAX: 50,
  CARD_NAME_MAX_LEN: 100,
  CARD_BANK_MAX_LEN: 100,
  CARD_LAST4_MAX_LEN: 10,
  CARD_GRADIENT_MAX_LEN: 200,
  CARD_ACCENT_MAX_LEN: 50,
  CARD_TYPE_MAX_LEN: 50,
  CARD_CUTOFF_MIN: 1,
  CARD_CUTOFF_MAX: 31,
  CARD_DUE_MIN: 1,
  CARD_DUE_MAX: 31,
  TX_TITLE_MAX_LEN: 200,
  TX_CATEGORY_MAX_LEN: 50,
  TX_NOTE_MAX_LEN: 500,
  TX_TAGS_MAX_COUNT: 10,
  TX_INSTALLMENTS_MIN: 1,
  TX_INSTALLMENTS_MAX: 240,
  TX_INSTALLMENT_GROUP_MAX_LEN: 128,
  TX_PAID_DATE_MAX_LEN: 40,
} as const;

export class PayloadValidationError extends Error {
  public readonly code = 'PAYLOAD_VALIDATION_ERROR';
  public readonly entityType: 'profile' | 'card' | 'transaction';
  public readonly field: string;
  public readonly path: string | null;

  constructor(
    message: string,
    options: {
      entityType: 'profile' | 'card' | 'transaction';
      field: string;
      path?: string | null;
    }
  ) {
    super(message);
    this.name = 'PayloadValidationError';
    this.entityType = options.entityType;
    this.field = options.field;
    this.path = options.path ?? null;
  }
}

export interface SanitizationResult<T> {
  payload: T;
  repaired: boolean;
  repairNotes: string[];
}

export function isValidFirestoreId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.length >= 1 &&
    id.length <= FIRESTORE_LIMITS.ID_MAX_LEN &&
    FIRESTORE_ID_REGEX.test(id)
  );
}

/**
 * Generates a cryptographically strong (when available) Firestore-safe ID
 * strictly matching ^[a-zA-Z0-9_\-]+$ and <= 128 chars.
 */
export function generateSafeId(prefix = 'id'): string {
  const safePrefix =
    prefix
      .replace(/[^a-zA-Z0-9_\-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24) || 'id';

  let uniquePart = '';
  try {
    if (typeof globalThis !== 'undefined' && (globalThis as any).crypto?.randomUUID) {
      uniquePart = (globalThis as any).crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    }
  } catch {
    // fallback below
  }

  if (!uniquePart) {
    const rand1 = Math.random().toString(36).substring(2, 10);
    const rand2 = Math.random().toString(36).substring(2, 8);
    uniquePart = `${Date.now().toString(36)}_${rand1}${rand2}`;
  }

  const candidate = `${safePrefix}-${uniquePart}`;
  return candidate.slice(0, FIRESTORE_LIMITS.ID_MAX_LEN);
}

/**
 * Deterministically converts an arbitrary legacy string key (which might contain
 * Thai characters or symbols) into a strictly valid ASCII Firestore ID.
 */
export function deriveSafeAsciiId(prefix: string, rawSeed: string, suffix?: string): string {
  const safePrefix =
    prefix
      .replace(/[^a-zA-Z0-9_\-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 20) || 'id';

  // FNV-1a 32-bit hash (deterministic across sessions and devices)
  let hash = 0x811c9dc5;
  for (let i = 0; i < rawSeed.length; i++) {
    hash ^= rawSeed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const hexHash = (hash >>> 0).toString(16).padStart(8, '0');

  let safeSuffix = '';
  if (suffix) {
    safeSuffix = suffix.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 16);
  }

  const full = safeSuffix ? `${safePrefix}-${hexHash}-${safeSuffix}` : `${safePrefix}-${hexHash}`;
  return full.slice(0, FIRESTORE_LIMITS.ID_MAX_LEN);
}

/**
 * Normalizes opacity into Firestore-compliant [0, 1] scale.
 * Supports legacy percentage integers (> 1, e.g. 20..90 or 65) by dividing by 100.
 */
export function normalizeBgOpacity(value: unknown, fallback = 0.7): number {
  const parsed = typeof value === 'string' ? parseFloat(value) : typeof value === 'number' ? value : NaN;
  if (!Number.isFinite(parsed)) return fallback;

  let normalized = parsed;
  if (normalized > 1) {
    normalized = normalized / 100;
  }
  normalized = Math.min(FIRESTORE_LIMITS.BG_OPACITY_MAX, Math.max(FIRESTORE_LIMITS.BG_OPACITY_MIN, normalized));
  return Math.round(normalized * 100) / 100;
}

/**
 * Converts stored opacity (0..1 or legacy 20..90) into UI slider percentage (20..90).
 */
export function bgOpacityToPercent(value: unknown, fallbackPercent = 70): number {
  const parsed = typeof value === 'string' ? parseFloat(value) : typeof value === 'number' ? value : NaN;
  if (!Number.isFinite(parsed)) return fallbackPercent;

  const percent = parsed <= 1 ? Math.round(parsed * 100) : Math.round(parsed);
  return Math.min(90, Math.max(20, percent));
}

export function normalizeBgBlur(value: unknown, fallback = 4): number {
  const parsed = typeof value === 'string' ? parseFloat(value) : typeof value === 'number' ? value : NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(FIRESTORE_LIMITS.BG_BLUR_MAX, Math.max(FIRESTORE_LIMITS.BG_BLUR_MIN, Math.round(parsed * 10) / 10));
}

export function sanitizeBgPosition(pos: unknown): { x: number; y: number; zoom: number } | null {
  if (pos === null || pos === undefined) return null;
  if (typeof pos !== 'object') return null;
  const raw = pos as Record<string, unknown>;
  const x = typeof raw.x === 'number' && Number.isFinite(raw.x) ? Math.min(100, Math.max(0, Math.round(raw.x))) : 50;
  const y = typeof raw.y === 'number' && Number.isFinite(raw.y) ? Math.min(100, Math.max(0, Math.round(raw.y))) : 50;
  const zoom =
    typeof raw.zoom === 'number' && Number.isFinite(raw.zoom)
      ? Math.min(5, Math.max(0.5, Math.round(raw.zoom * 100) / 100))
      : 1;
  return { x, y, zoom };
}

export function normalizeDateYmd(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  // Accept exact YYYY-MM-DD or ISO datetime string starting with YYYY-MM-DD
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/);
  if (!match) return null;

  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function normalizeBillingCycleMonth(value: unknown, fallbackDateYmd?: string | null): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const match = trimmed.match(/^(\d{4})-(\d{2})(?:$|-\d{2})/);
    if (match) {
      const month = parseInt(match[2], 10);
      if (month >= 1 && month <= 12) {
        return `${match[1]}-${match[2]}`;
      }
    }
  }
  if (fallbackDateYmd) {
    return fallbackDateYmd.slice(0, 7);
  }
  return null;
}

export function normalizePaidDate(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const ymd = normalizeDateYmd(trimmed);
  if (ymd) return ymd;
  if (trimmed.length <= FIRESTORE_LIMITS.TX_PAID_DATE_MAX_LEN) {
    return trimmed;
  }
  return null;
}

export function sanitizeUserProfilePayload(
  uid: string,
  rawData: Record<string, any> | null | undefined,
  options?: { isCreate?: boolean }
): SanitizationResult<Record<string, any>> {
  const path = `users/${uid}`;
  if (!isValidFirestoreId(uid)) {
    throw new PayloadValidationError('รหัสผู้ใช้ (UID) ไม่ถูกต้องตามรูปแบบความปลอดภัย', {
      entityType: 'profile',
      field: 'userId',
      path,
    });
  }

  const data = rawData && typeof rawData === 'object' ? rawData : {};
  const repairNotes: string[] = [];
  const sanitized: Record<string, any> = {
    userId: uid,
  };

  if (data.brandName !== undefined) {
    if (data.brandName === null) {
      sanitized.brandName = null;
    } else if (typeof data.brandName === 'string') {
      const trimmed = data.brandName.trim();
      if (trimmed.length > FIRESTORE_LIMITS.BRAND_NAME_MAX_LEN) {
        throw new PayloadValidationError(
          `ชื่อแบรนด์ยาวเกิน ${FIRESTORE_LIMITS.BRAND_NAME_MAX_LEN} ตัวอักษร (ปัจจุบัน ${trimmed.length} ตัวอักษร)`,
          { entityType: 'profile', field: 'brandName', path }
        );
      }
      sanitized.brandName = trimmed || 'CardPulse';
    } else {
      throw new PayloadValidationError('รูปแบบชื่อแบรนด์ไม่ถูกต้อง', {
        entityType: 'profile',
        field: 'brandName',
        path,
      });
    }
  }

  if (data.brandLogo !== undefined) {
    if (data.brandLogo === null || data.brandLogo === '') {
      if (data.brandLogo === '') repairNotes.push('brandLogo: empty string normalized to null');
      sanitized.brandLogo = null;
    } else if (typeof data.brandLogo === 'string') {
      if (data.brandLogo.length > FIRESTORE_LIMITS.BRAND_LOGO_MAX_CHARS) {
        throw new PayloadValidationError(
          `ไฟล์โลโก้มีขนาดตัวอักษรเกิน ${FIRESTORE_LIMITS.BRAND_LOGO_MAX_CHARS.toLocaleString()} ตัวอักษร กรุณาอัปโหลดภาพขนาดเล็กลง`,
          { entityType: 'profile', field: 'brandLogo', path }
        );
      }
      sanitized.brandLogo = data.brandLogo;
    } else {
      throw new PayloadValidationError('รูปแบบข้อมูลโลโก้ไม่ถูกต้อง', {
        entityType: 'profile',
        field: 'brandLogo',
        path,
      });
    }
  }

  if (data.brandTagline !== undefined) {
    if (data.brandTagline === null) {
      sanitized.brandTagline = null;
    } else if (typeof data.brandTagline === 'string') {
      const trimmed = data.brandTagline.trim();
      if (trimmed.length > FIRESTORE_LIMITS.BRAND_TAGLINE_MAX_LEN) {
        throw new PayloadValidationError(
          `คำโปรยใต้แบรนด์ยาวเกิน ${FIRESTORE_LIMITS.BRAND_TAGLINE_MAX_LEN} ตัวอักษร (ปัจจุบัน ${trimmed.length} ตัวอักษร)`,
          { entityType: 'profile', field: 'brandTagline', path }
        );
      }
      sanitized.brandTagline = trimmed;
    } else {
      throw new PayloadValidationError('รูปแบบคำโปรยใต้แบรนด์ไม่ถูกต้อง', {
        entityType: 'profile',
        field: 'brandTagline',
        path,
      });
    }
  }

  if (data.bgImage !== undefined) {
    if (data.bgImage === null || data.bgImage === '') {
      if (data.bgImage === '') repairNotes.push('bgImage: empty string normalized to null');
      sanitized.bgImage = null;
    } else if (typeof data.bgImage === 'string') {
      if (data.bgImage.length > FIRESTORE_LIMITS.BG_IMAGE_MAX_CHARS) {
        throw new PayloadValidationError(
          `ภาพพื้นหลังมีขนาดเกินขีดจำกัด (${FIRESTORE_LIMITS.BG_IMAGE_MAX_CHARS.toLocaleString()} ตัวอักษร) กรุณาเลือกภาพขนาดเล็กลง`,
          { entityType: 'profile', field: 'bgImage', path }
        );
      }
      sanitized.bgImage = data.bgImage;
    } else {
      throw new PayloadValidationError('รูปแบบภาพพื้นหลังไม่ถูกต้อง', {
        entityType: 'profile',
        field: 'bgImage',
        path,
      });
    }
  }

  if (data.bgOpacity !== undefined) {
    const rawNum = Number(data.bgOpacity);
    const normalized = normalizeBgOpacity(data.bgOpacity, 0.7);
    if (!Number.isFinite(rawNum) || rawNum > 1 || rawNum < 0 || rawNum !== normalized) {
      repairNotes.push(`bgOpacity: ${String(data.bgOpacity)} -> ${normalized}`);
    }
    sanitized.bgOpacity = normalized;
  }

  if (data.bgBlur !== undefined) {
    const rawNum = Number(data.bgBlur);
    const normalized = normalizeBgBlur(data.bgBlur, 4);
    if (!Number.isFinite(rawNum) || rawNum < 0 || rawNum > FIRESTORE_LIMITS.BG_BLUR_MAX) {
      repairNotes.push(`bgBlur: ${String(data.bgBlur)} -> ${normalized}`);
    }
    sanitized.bgBlur = normalized;
  }

  if (data.bgPosition !== undefined) {
    const normalizedPos = sanitizeBgPosition(data.bgPosition);
    if (data.bgPosition !== null && normalizedPos === null) {
      repairNotes.push('bgPosition: invalid value normalized to null');
    }
    sanitized.bgPosition = normalizedPos;
  }

  if (data.isMigrated !== undefined) {
    sanitized.isMigrated = Boolean(data.isMigrated);
  }
  if (data.migrationVersion !== undefined) {
    const ver = Math.max(1, Math.round(Number(data.migrationVersion) || 1));
    sanitized.migrationVersion = ver;
  }

  if (options?.isCreate && sanitized.bgOpacity === undefined && data.bgImage !== undefined) {
    sanitized.bgOpacity = 0.7;
  }

  return {
    payload: sanitized,
    repaired: repairNotes.length > 0,
    repairNotes,
  };
}

export function sanitizeCreditCardPayload(
  uid: string,
  rawCard: Partial<CreditCard> & Record<string, any>,
  documentId?: string
): SanitizationResult<Record<string, any>> {
  const targetId = documentId || rawCard?.id;
  const path = `users/${uid}/cards/${targetId || 'unknown'}`;

  if (!isValidFirestoreId(uid)) {
    throw new PayloadValidationError('รหัสผู้ใช้ (UID) ไม่ถูกต้องตามรูปแบบความปลอดภัย', {
      entityType: 'card',
      field: 'userId',
      path,
    });
  }

  if (!isValidFirestoreId(targetId)) {
    throw new PayloadValidationError('รหัสบัตรเครดิต (Card ID) ไม่ถูกต้อง (ต้องเป็น A-Z, a-z, 0-9, _ หรือ - เท่านั้น)', {
      entityType: 'card',
      field: 'id',
      path,
    });
  }

  const repairNotes: string[] = [];
  const data = rawCard && typeof rawCard === 'object' ? rawCard : {};

  const name = typeof data.name === 'string' ? data.name.trim() : '';
  if (!name) {
    throw new PayloadValidationError('กรุณาระบุชื่อบัตรเครดิต', {
      entityType: 'card',
      field: 'name',
      path,
    });
  }
  if (name.length > FIRESTORE_LIMITS.CARD_NAME_MAX_LEN) {
    throw new PayloadValidationError(
      `ชื่อบัตรเครดิตยาวเกิน ${FIRESTORE_LIMITS.CARD_NAME_MAX_LEN} ตัวอักษร (ปัจจุบัน ${name.length} ตัวอักษร)`,
      { entityType: 'card', field: 'name', path }
    );
  }

  const bank = typeof data.bank === 'string' ? data.bank.trim() : '';
  if (!bank) {
    throw new PayloadValidationError('กรุณาระบุชื่อธนาคารหรือผู้ออกบัตร', {
      entityType: 'card',
      field: 'bank',
      path,
    });
  }
  if (bank.length > FIRESTORE_LIMITS.CARD_BANK_MAX_LEN) {
    throw new PayloadValidationError(
      `ชื่อธนาคารยาวเกิน ${FIRESTORE_LIMITS.CARD_BANK_MAX_LEN} ตัวอักษร (ปัจจุบัน ${bank.length} ตัวอักษร)`,
      { entityType: 'card', field: 'bank', path }
    );
  }

  let last4: string | null = '';
  if (data.last4 === null) {
    last4 = null;
  } else if (data.last4 !== undefined) {
    const rawLast4 = String(data.last4).trim();
    if (rawLast4.length > FIRESTORE_LIMITS.CARD_LAST4_MAX_LEN) {
      throw new PayloadValidationError(
        `เลขท้ายบัตรต้องไม่เกิน ${FIRESTORE_LIMITS.CARD_LAST4_MAX_LEN} ตัวอักษร`,
        { entityType: 'card', field: 'last4', path }
      );
    }
    last4 = rawLast4;
  }

  const rawLimit = data.creditLimit === undefined || data.creditLimit === null ? 0 : Number(data.creditLimit);
  if (!Number.isFinite(rawLimit) || rawLimit < 0) {
    throw new PayloadValidationError('วงเงินบัตรเครดิตต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป', {
      entityType: 'card',
      field: 'creditLimit',
      path,
    });
  }

  const rawCutoff = Number(data.billingCutoffDay);
  if (!Number.isFinite(rawCutoff) || rawCutoff < FIRESTORE_LIMITS.CARD_CUTOFF_MIN || rawCutoff > FIRESTORE_LIMITS.CARD_CUTOFF_MAX) {
    throw new PayloadValidationError('วันตัดรอบบิลต้องอยู่ระหว่างวันที่ 1 ถึง 31', {
      entityType: 'card',
      field: 'billingCutoffDay',
      path,
    });
  }
  const billingCutoffDay = Math.round(rawCutoff);
  if (billingCutoffDay !== rawCutoff) {
    repairNotes.push(`billingCutoffDay: ${rawCutoff} -> ${billingCutoffDay}`);
  }

  const rawDue = Number(data.paymentDueDay);
  if (!Number.isFinite(rawDue) || rawDue < FIRESTORE_LIMITS.CARD_DUE_MIN || rawDue > FIRESTORE_LIMITS.CARD_DUE_MAX) {
    throw new PayloadValidationError('วันครบกำหนดชำระต้องอยู่ระหว่างวันที่ 1 ถึง 31', {
      entityType: 'card',
      field: 'paymentDueDay',
      path,
    });
  }
  const paymentDueDay = Math.round(rawDue);
  if (paymentDueDay !== rawDue) {
    repairNotes.push(`paymentDueDay: ${rawDue} -> ${paymentDueDay}`);
  }

  const colorGradient = typeof data.colorGradient === 'string' ? data.colorGradient : '';
  if (colorGradient.length > FIRESTORE_LIMITS.CARD_GRADIENT_MAX_LEN) {
    throw new PayloadValidationError(
      `ค่าสีพื้นหลังบัตรยาวเกิน ${FIRESTORE_LIMITS.CARD_GRADIENT_MAX_LEN} ตัวอักษร`,
      { entityType: 'card', field: 'colorGradient', path }
    );
  }

  const accentColor = typeof data.accentColor === 'string' ? data.accentColor : '';
  if (accentColor.length > FIRESTORE_LIMITS.CARD_ACCENT_MAX_LEN) {
    throw new PayloadValidationError(
      `ค่าสีไฮไลต์บัตรยาวเกิน ${FIRESTORE_LIMITS.CARD_ACCENT_MAX_LEN} ตัวอักษร`,
      { entityType: 'card', field: 'accentColor', path }
    );
  }

  let cardType: string | null | undefined = undefined;
  if (data.cardType === null) {
    cardType = null;
  } else if (typeof data.cardType === 'string' && data.cardType.trim()) {
    const trimmedType = data.cardType.trim();
    if (trimmedType.length > FIRESTORE_LIMITS.CARD_TYPE_MAX_LEN) {
      throw new PayloadValidationError(
        `ประเภทบัตรยาวเกิน ${FIRESTORE_LIMITS.CARD_TYPE_MAX_LEN} ตัวอักษร`,
        { entityType: 'card', field: 'cardType', path }
      );
    }
    cardType = trimmedType;
  }

  const status: 'active' | 'inactive' = data.status === 'inactive' ? 'inactive' : 'active';
  if (data.status !== undefined && data.status !== 'active' && data.status !== 'inactive') {
    repairNotes.push(`status: ${String(data.status)} -> active`);
  }

  const rawOrder = data.orderIndex !== undefined ? Number(data.orderIndex) : 0;
  const orderIndex = Number.isFinite(rawOrder) ? Math.max(0, Math.round(rawOrder)) : 0;
  if (!Number.isFinite(rawOrder) || rawOrder < 0 || rawOrder !== orderIndex) {
    if (data.orderIndex !== undefined) {
      repairNotes.push(`orderIndex: ${String(data.orderIndex)} -> ${orderIndex}`);
    }
  }

  const payload: Record<string, any> = {
    id: targetId,
    userId: uid,
    name,
    bank,
    last4,
    creditLimit: rawLimit,
    billingCutoffDay,
    paymentDueDay,
    colorGradient,
    accentColor,
    status,
    orderIndex,
  };

  if (cardType !== undefined) {
    payload.cardType = cardType;
  }

  return {
    payload,
    repaired: repairNotes.length > 0,
    repairNotes,
  };
}

export function sanitizeTransactionPayload(
  uid: string,
  rawTx: Partial<Transaction> & Record<string, any>,
  documentId?: string,
  options?: { isExistingDoc?: boolean }
): SanitizationResult<Record<string, any>> {
  const targetId = documentId || rawTx?.id;
  const path = `users/${uid}/transactions/${targetId || 'unknown'}`;

  if (!isValidFirestoreId(uid)) {
    throw new PayloadValidationError('รหัสผู้ใช้ (UID) ไม่ถูกต้องตามรูปแบบความปลอดภัย', {
      entityType: 'transaction',
      field: 'userId',
      path,
    });
  }

  if (!isValidFirestoreId(targetId)) {
    throw new PayloadValidationError(
      'รหัสรายการใช้จ่าย (Transaction ID) ไม่ถูกต้อง (ต้องเป็น A-Z, a-z, 0-9, _ หรือ - เท่านั้น)',
      { entityType: 'transaction', field: 'id', path }
    );
  }

  const data = rawTx && typeof rawTx === 'object' ? rawTx : {};
  const repairNotes: string[] = [];

  if (!isValidFirestoreId(data.cardId)) {
    throw new PayloadValidationError('ไม่พบบัตรเครดิตที่ผูกกับรายการนี้ หรือ Card ID ไม่ถูกต้อง', {
      entityType: 'transaction',
      field: 'cardId',
      path,
    });
  }

  const normalizedDate = normalizeDateYmd(data.date);
  if (!normalizedDate) {
    throw new PayloadValidationError('รูปแบบวันที่ทำรายการไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)', {
      entityType: 'transaction',
      field: 'date',
      path,
    });
  }
  if (normalizedDate !== data.date) {
    repairNotes.push(`date: ${String(data.date)} -> ${normalizedDate}`);
  }

  const normalizedCycle = normalizeBillingCycleMonth(data.billingCycleMonth, normalizedDate);
  if (!normalizedCycle) {
    throw new PayloadValidationError('รูปแบบรอบบิล (billingCycleMonth) ไม่ถูกต้อง (ต้องเป็น YYYY-MM)', {
      entityType: 'transaction',
      field: 'billingCycleMonth',
      path,
    });
  }
  if (normalizedCycle !== data.billingCycleMonth) {
    repairNotes.push(`billingCycleMonth: ${String(data.billingCycleMonth)} -> ${normalizedCycle}`);
  }

  const title = typeof data.title === 'string' ? data.title.trim() : '';
  if (!title) {
    throw new PayloadValidationError('กรุณาระบุชื่อรายการใช้จ่าย', {
      entityType: 'transaction',
      field: 'title',
      path,
    });
  }
  if (title.length > FIRESTORE_LIMITS.TX_TITLE_MAX_LEN) {
    throw new PayloadValidationError(
      `ชื่อรายการใช้จ่ายยาวเกิน ${FIRESTORE_LIMITS.TX_TITLE_MAX_LEN} ตัวอักษร (ปัจจุบัน ${title.length} ตัวอักษร)`,
      { entityType: 'transaction', field: 'title', path }
    );
  }

  let category: string = typeof data.category === 'string' ? data.category.trim() : '';
  if (!category) {
    category = 'other' satisfies TransactionCategory;
    repairNotes.push('category: missing -> other');
  }
  if (category.length > FIRESTORE_LIMITS.TX_CATEGORY_MAX_LEN) {
    throw new PayloadValidationError(
      `หมวดหมู่ยาวเกิน ${FIRESTORE_LIMITS.TX_CATEGORY_MAX_LEN} ตัวอักษร`,
      { entityType: 'transaction', field: 'category', path }
    );
  }

  const amount = Number(data.amount);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new PayloadValidationError('จำนวนเงินต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป', {
      entityType: 'transaction',
      field: 'amount',
      path,
    });
  }

  const payload: Record<string, any> = {
    id: targetId,
    userId: uid,
    cardId: data.cardId,
    date: normalizedDate,
    title,
    category,
    amount,
    billingCycleMonth: normalizedCycle,
    isPaid: Boolean(data.isPaid),
  };

  if (data.isInstallment !== undefined) {
    payload.isInstallment = Boolean(data.isInstallment);
  }

  if (data.totalInstallments !== undefined && data.totalInstallments !== null) {
    const rawTotal = Number(data.totalInstallments);
    const total = Math.round(rawTotal);
    if (
      !Number.isFinite(rawTotal) ||
      total < FIRESTORE_LIMITS.TX_INSTALLMENTS_MIN ||
      total > FIRESTORE_LIMITS.TX_INSTALLMENTS_MAX
    ) {
      throw new PayloadValidationError(
        `จำนวนงวดผ่อนชำระต้องอยู่ระหว่าง ${FIRESTORE_LIMITS.TX_INSTALLMENTS_MIN} ถึง ${FIRESTORE_LIMITS.TX_INSTALLMENTS_MAX} เดือน`,
        { entityType: 'transaction', field: 'totalInstallments', path }
      );
    }
    if (total !== rawTotal) repairNotes.push(`totalInstallments: ${rawTotal} -> ${total}`);
    payload.totalInstallments = total;
  } else if (data.totalInstallments === null) {
    payload.totalInstallments = null;
  }

  if (data.currentInstallment !== undefined && data.currentInstallment !== null) {
    const rawCurr = Number(data.currentInstallment);
    const curr = Math.round(rawCurr);
    if (
      !Number.isFinite(rawCurr) ||
      curr < FIRESTORE_LIMITS.TX_INSTALLMENTS_MIN ||
      curr > FIRESTORE_LIMITS.TX_INSTALLMENTS_MAX
    ) {
      throw new PayloadValidationError(
        `งวดปัจจุบันต้องอยู่ระหว่าง ${FIRESTORE_LIMITS.TX_INSTALLMENTS_MIN} ถึง ${FIRESTORE_LIMITS.TX_INSTALLMENTS_MAX}`,
        { entityType: 'transaction', field: 'currentInstallment', path }
      );
    }
    if (curr !== rawCurr) repairNotes.push(`currentInstallment: ${rawCurr} -> ${curr}`);
    payload.currentInstallment = curr;
  } else if (data.currentInstallment === null) {
    payload.currentInstallment = null;
  }

  if (data.monthlyInstallmentAmount !== undefined && data.monthlyInstallmentAmount !== null) {
    const monthly = Number(data.monthlyInstallmentAmount);
    if (!Number.isFinite(monthly) || monthly < 0) {
      throw new PayloadValidationError('ยอดผ่อนต่องวดต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป', {
        entityType: 'transaction',
        field: 'monthlyInstallmentAmount',
        path,
      });
    }
    payload.monthlyInstallmentAmount = monthly;
  } else if (data.monthlyInstallmentAmount === null) {
    payload.monthlyInstallmentAmount = null;
  }

  if (data.installmentGroupId === null) {
    payload.installmentGroupId = null;
  } else if (typeof data.installmentGroupId === 'string' && data.installmentGroupId.trim()) {
    const grp = data.installmentGroupId.trim();
    if (grp.length > FIRESTORE_LIMITS.TX_INSTALLMENT_GROUP_MAX_LEN) {
      throw new PayloadValidationError(
        `รหัสกลุ่มผ่อนชำระยาวเกิน ${FIRESTORE_LIMITS.TX_INSTALLMENT_GROUP_MAX_LEN} ตัวอักษร`,
        { entityType: 'transaction', field: 'installmentGroupId', path }
      );
    }
    payload.installmentGroupId = grp;
  }

  if (data.note === null) {
    payload.note = null;
  } else if (typeof data.note === 'string') {
    const trimmedNote = data.note.trim();
    if (trimmedNote.length > FIRESTORE_LIMITS.TX_NOTE_MAX_LEN) {
      throw new PayloadValidationError(
        `หมายเหตุยาวเกิน ${FIRESTORE_LIMITS.TX_NOTE_MAX_LEN} ตัวอักษร (ปัจจุบัน ${trimmedNote.length} ตัวอักษร)`,
        { entityType: 'transaction', field: 'note', path }
      );
    }
    if (trimmedNote) {
      payload.note = trimmedNote;
    } else if (options?.isExistingDoc) {
      payload.note = null;
    }
  }

  if (data.tags === null) {
    payload.tags = null;
  } else if (Array.isArray(data.tags)) {
    const seen = new Set<string>();
    const cleanedTags: string[] = [];
    for (const rawTag of data.tags) {
      if (typeof rawTag !== 'string') continue;
      const cleaned = rawTag.trim().replace(/^#+/, '').replace(/\s+/g, ' ').trim();
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      cleanedTags.push(cleaned);
    }
    if (cleanedTags.length > FIRESTORE_LIMITS.TX_TAGS_MAX_COUNT) {
      throw new PayloadValidationError(
        `จำนวนแท็กเกินกำหนด (เลือกได้สูงสุด ${FIRESTORE_LIMITS.TX_TAGS_MAX_COUNT} แท็ก ปัจจุบันมี ${cleanedTags.length} แท็ก)`,
        { entityType: 'transaction', field: 'tags', path }
      );
    }
    payload.tags = cleanedTags;
  }

  if (data.paidDate === null) {
    payload.paidDate = null;
  } else if (data.paidDate !== undefined) {
    const normalizedPaid = normalizePaidDate(data.paidDate);
    if (normalizedPaid) {
      if (normalizedPaid !== data.paidDate) {
        repairNotes.push(`paidDate: ${String(data.paidDate)} -> ${normalizedPaid}`);
      }
      payload.paidDate = normalizedPaid;
    } else if (!payload.isPaid && options?.isExistingDoc) {
      payload.paidDate = null;
    }
  } else if (!payload.isPaid && options?.isExistingDoc) {
    payload.paidDate = null;
  }

  return {
    payload,
    repaired: repairNotes.length > 0,
    repairNotes,
  };
}
