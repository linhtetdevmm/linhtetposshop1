import type { Language, Product, ShopSettings } from '../types/pos';
import { clampNumber, sanitizeOptionalDate } from '../types/pos';
import { getTodayISO } from './format';

export type ExpiryStatus = 'expired' | 'expiring_soon' | 'valid' | 'none';
export type ExpiryFilterOption =
  | 'all'
  | 'expired'
  | 'expiring_soon'
  | 'valid'
  | 'has_expiry'
  | 'no_expiry';
export type ProductDateSortOption =
  | 'default'
  | 'expiry_asc'
  | 'expiry_desc'
  | 'purchase_desc';

export function isExpiryTrackingEnabled(shop?: Partial<ShopSettings> | null): boolean {
  return shop?.enableExpiryTracking !== false;
}

export function getShopExpiryAlertDays(shop?: Partial<ShopSettings> | null): number {
  return Math.round(clampNumber(shop?.expiryAlertDays ?? 30, 1, 3650));
}

function parseIsoDateUtcMs(iso: string): number | null {
  const clean = sanitizeOptionalDate(iso);
  if (!clean) return null;
  const [yStr, mStr, dStr] = clean.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  return Date.UTC(y, m - 1, d);
}

export function getDaysUntilExpiry(
  expiryDate?: string | null,
  refDateISO = getTodayISO()
): number | null {
  const expMs = parseIsoDateUtcMs(expiryDate || '');
  const refMs = parseIsoDateUtcMs(refDateISO);
  if (expMs === null || refMs === null) return null;
  return Math.round((expMs - refMs) / 86_400_000);
}

export function getExpiryStatus(
  productOrDate: Pick<Product, 'expiryDate'> | string | null | undefined,
  alertDays = 30,
  refDateISO = getTodayISO()
): ExpiryStatus {
  const rawDate =
    typeof productOrDate === 'string'
      ? productOrDate
      : productOrDate && typeof productOrDate === 'object'
      ? productOrDate.expiryDate
      : '';
  const days = getDaysUntilExpiry(rawDate, refDateISO);
  if (days === null) return 'none';
  if (days < 0) return 'expired';
  if (days <= Math.max(1, alertDays)) return 'expiring_soon';
  return 'valid';
}

export function addMonthsISO(baseDateISO: string, months: number): string {
  const baseMs = parseIsoDateUtcMs(baseDateISO) ?? parseIsoDateUtcMs(getTodayISO())!;
  const dt = new Date(baseMs);
  dt.setUTCMonth(dt.getUTCMonth() + months);
  return dt.toISOString().slice(0, 10);
}

export function formatExpiryCountdown(
  daysLeft: number | null,
  lang: Language
): string {
  if (daysLeft === null) return '';
  if (daysLeft < 0) {
    const abs = Math.abs(daysLeft);
    return lang === 'my'
      ? `သက်တမ်းကုန်ပြီး (${abs} ရက်)`
      : `Expired (${abs}d ago)`;
  }
  if (daysLeft === 0) {
    return lang === 'my' ? 'ယနေ့ သက်တမ်းကုန်မည်' : 'Expires today';
  }
  return lang === 'my' ? `${daysLeft} ရက်ကျန်` : `${daysLeft}d left`;
}

export function getExpiryBadgeClasses(status: ExpiryStatus): string {
  switch (status) {
    case 'expired':
      return 'bg-red-100 text-red-700 border-red-200 dark:bg-red-950/70 dark:text-red-300 dark:border-red-800/70';
    case 'expiring_soon':
      return 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800/70';
    case 'valid':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70';
    default:
      return 'bg-titanium-100 text-titanium-600 border-titanium-200 dark:bg-titanium-800 dark:text-titanium-400 dark:border-titanium-700';
  }
}

export interface ProductDateFilterCriteria {
  expiryStatus?: ExpiryFilterOption;
  expiryBefore?: string;
  expiryMonth?: string;
  purchaseDate?: string;
  purchaseMonth?: string;
  sortBy?: ProductDateSortOption;
  alertDays?: number;
  refDateISO?: string;
}

export function filterAndSortProductsByDates(
  products: Product[],
  criteria: ProductDateFilterCriteria
): Product[] {
  const {
    expiryStatus = 'all',
    expiryBefore = '',
    expiryMonth = '',
    purchaseDate = '',
    purchaseMonth = '',
    sortBy = 'default',
    alertDays = 30,
    refDateISO = getTodayISO(),
  } = criteria;

  const cleanExpBefore = sanitizeOptionalDate(expiryBefore);
  const cleanExpMonth = /^\d{4}-\d{2}$/.test(expiryMonth.trim()) ? expiryMonth.trim() : '';
  const cleanPurDate = sanitizeOptionalDate(purchaseDate);
  const cleanPurMonth = /^\d{4}-\d{2}$/.test(purchaseMonth.trim()) ? purchaseMonth.trim() : '';

  const filtered = products.filter((p) => {
    const exp = sanitizeOptionalDate(p.expiryDate);
    const pur = sanitizeOptionalDate(p.purchaseDate);
    const status = getExpiryStatus(exp, alertDays, refDateISO);

    if (expiryStatus === 'expired' && status !== 'expired') return false;
    if (expiryStatus === 'expiring_soon' && status !== 'expiring_soon') return false;
    if (expiryStatus === 'valid' && status !== 'valid') return false;
    if (expiryStatus === 'has_expiry' && !exp) return false;
    if (expiryStatus === 'no_expiry' && Boolean(exp)) return false;

    if (cleanExpBefore && (!exp || exp > cleanExpBefore)) return false;
    if (cleanExpMonth && (!exp || !exp.startsWith(cleanExpMonth))) return false;
    if (cleanPurDate && pur !== cleanPurDate) return false;
    if (cleanPurMonth && (!pur || !pur.startsWith(cleanPurMonth))) return false;

    return true;
  });

  if (sortBy === 'default') return filtered;

  const sorted = [...filtered];
  if (sortBy === 'expiry_asc') {
    sorted.sort((a, b) => {
      const ae = sanitizeOptionalDate(a.expiryDate);
      const be = sanitizeOptionalDate(b.expiryDate);
      if (!ae && !be) return 0;
      if (!ae) return 1;
      if (!be) return -1;
      return ae.localeCompare(be);
    });
  } else if (sortBy === 'expiry_desc') {
    sorted.sort((a, b) => {
      const ae = sanitizeOptionalDate(a.expiryDate);
      const be = sanitizeOptionalDate(b.expiryDate);
      if (!ae && !be) return 0;
      if (!ae) return 1;
      if (!be) return -1;
      return be.localeCompare(ae);
    });
  } else if (sortBy === 'purchase_desc') {
    sorted.sort((a, b) => {
      const ap = sanitizeOptionalDate(a.purchaseDate);
      const bp = sanitizeOptionalDate(b.purchaseDate);
      if (!ap && !bp) return 0;
      if (!ap) return 1;
      if (!bp) return -1;
      return bp.localeCompare(ap);
    });
  }

  return sorted;
}
