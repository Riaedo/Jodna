export const STORAGE_KEY_CARDS = 'cardpulse_cards_v1';
export const STORAGE_KEY_TXS = 'cardpulse_transactions_v1';
export const STORAGE_KEY_BG_IMAGE = 'cardpulse_bg_image_v1';
export const STORAGE_KEY_BG_OPACITY = 'cardpulse_bg_opacity_v1';
export const STORAGE_KEY_BG_BLUR = 'cardpulse_bg_blur_v1';
export const STORAGE_KEY_BG_POSITION = 'cardpulse_bg_position_v1';
export const STORAGE_KEY_BRAND_NAME = 'cardpulse_brand_name_v1';
export const STORAGE_KEY_BRAND_LOGO = 'cardpulse_brand_logo_v1';
export const STORAGE_KEY_BRAND_TAGLINE = 'cardpulse_brand_tagline_v1';
export const STORAGE_KEY_PRODUCTION_CLEAN = 'cardpulse_production_clean_v2';

export interface ConfirmDialogState {
  isOpen: boolean;
  title: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  secondaryAction?: { label: string; onClick: () => void };
  onConfirm: () => void;
}

// Production Clean Start: One-time purge of demo sample data from LocalStorage
let hasRunCleanStartPurge = false;

export const ensureProductionCleanStartPurge = (): void => {
  if (hasRunCleanStartPurge || typeof window === 'undefined') return;
  hasRunCleanStartPurge = true;
  try {
    if (!localStorage.getItem(STORAGE_KEY_PRODUCTION_CLEAN)) {
      localStorage.removeItem(STORAGE_KEY_CARDS);
      localStorage.removeItem(STORAGE_KEY_TXS);
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('cardpulse_sync_queue_') || k.startsWith('cardpulse_sync_lock_'))) {
          localStorage.removeItem(k);
        }
      }
      localStorage.setItem(STORAGE_KEY_PRODUCTION_CLEAN, 'true');
    }
  } catch {
    // Ignore storage access restrictions
  }
};
