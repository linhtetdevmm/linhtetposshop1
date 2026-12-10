import type { Product, Sale } from '../types/pos';

export type BestSellerSortBy = 'qty' | 'revenue' | 'profit';

export interface MonthlyBestSellerItem {
  rank: number;
  productId: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  qtySold: number;
  orderCount: number;
  revenue: number;
  cost: number;
  profit: number;
  revenueSharePercent: number;
  qtySharePercent: number;
  currentStock: number | null;
  minStock: number | null;
}

export interface MonthlyBestSellerSummary {
  month: string;
  totalOrders: number;
  totalUnitsSold: number;
  totalRevenue: number;
  totalProfit: number;
  distinctProductsCount: number;
  items: MonthlyBestSellerItem[];
}

/**
 * Shift a YYYY-MM string by `deltaMonths` (+1 or -1).
 */
export function shiftYearMonth(ym: string, deltaMonths: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec((ym || '').trim());
  if (!match) {
    const now = new Date();
    now.setMonth(now.getMonth() + deltaMonths);
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const d = new Date(year, monthIdx + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Format YYYY-MM into human-friendly month label for Myanmar or English UI.
 */
export function formatYearMonthLabel(ym: string, lang: 'my' | 'en'): string {
  const match = /^(\d{4})-(\d{2})$/.exec((ym || '').trim());
  if (!match) return ym;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return ym;

  const enMonths = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const myMonths = [
    'ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်',
    'ဇူလိုင်', 'ဩဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ',
  ];
  return lang === 'my'
    ? `${year} ခုနှစ် ${myMonths[month - 1]}`
    : `${enMonths[month - 1]} ${year}`;
}

/**
 * Compute monthly best-selling products ranked by quantity sold, revenue, or profit.
 * Allocates voucher-level discount proportionally across line items so totals reconcile with sales revenue.
 */
export function computeMonthlyBestSellers(options: {
  sales: Sale[];
  products: Product[];
  month: string; // YYYY-MM or 'all'
  sortBy?: BestSellerSortBy;
  category?: string; // 'ALL' or specific category
  search?: string;
}): MonthlyBestSellerSummary {
  const {
    sales,
    products,
    month,
    sortBy = 'qty',
    category = 'ALL',
    search = '',
  } = options;

  const productById = new Map<string, Product>();
  const productBySku = new Map<string, Product>();
  for (const p of products) {
    productById.set(p.id, p);
    if (p.sku) productBySku.set(p.sku.toLowerCase(), p);
  }

  interface Accumulator {
    productId: string;
    sku: string;
    name: string;
    category: string;
    unit: string;
    qtySold: number;
    voucherIds: Set<string>;
    revenue: number;
    cost: number;
    profit: number;
    currentStock: number | null;
    minStock: number | null;
  }

  const accMap = new Map<string, Accumulator>();
  const normalizedMonth = (month || '').trim();
  const isAllMonths = normalizedMonth === '' || normalizedMonth === 'all';

  let matchingOrders = 0;

  for (const sale of sales) {
    const saleDate = (sale.date || '').trim();
    if (!isAllMonths && !saleDate.startsWith(normalizedMonth)) continue;
    matchingOrders += 1;

    const saleSubtotal = Number(sale.subtotal) || 0;
    const saleTotal = Number(sale.total) || 0;
    const discountRatio =
      saleSubtotal > 0 && sale.discount > 0
        ? Math.max(0, Math.min(1, saleTotal / saleSubtotal))
        : 1;

    for (const item of sale.items || []) {
      const qty = Number(item.qty) || 0;
      if (qty <= 0) continue;

      const prod =
        (item.productId ? productById.get(item.productId) : undefined) ||
        (item.sku ? productBySku.get(item.sku.toLowerCase()) : undefined);

      const key = prod?.id || item.productId || (item.sku ? `sku:${item.sku}` : `name:${item.name}`);
      const itemLineTotal = Number(item.lineTotal) || qty * (Number(item.unitPrice) || 0);
      const netRevenue = itemLineTotal * discountRatio;
      const itemCost = (Number(item.costPrice) || 0) * qty;

      const existing = accMap.get(key);
      if (existing) {
        existing.qtySold += qty;
        existing.voucherIds.add(sale.id);
        existing.revenue += netRevenue;
        existing.cost += itemCost;
        existing.profit += netRevenue - itemCost;
      } else {
        accMap.set(key, {
          productId: prod?.id || item.productId || key,
          sku: prod?.sku || item.sku || '-',
          name: prod?.name || item.name || 'Unnamed Item',
          category: prod?.category || 'General',
          unit: prod?.unit || item.unit || 'pcs',
          qtySold: qty,
          voucherIds: new Set([sale.id]),
          revenue: netRevenue,
          cost: itemCost,
          profit: netRevenue - itemCost,
          currentStock: prod ? prod.stock : null,
          minStock: prod ? prod.minStock : null,
        });
      }
    }
  }

  let rows = Array.from(accMap.values());

  if (category && category !== 'ALL') {
    rows = rows.filter((r) => r.category === category);
  }

  const q = search.trim().toLowerCase();
  if (q) {
    rows = rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.sku.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
    );
  }

  rows.sort((a, b) => {
    if (sortBy === 'revenue') {
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      return b.qtySold - a.qtySold;
    }
    if (sortBy === 'profit') {
      if (b.profit !== a.profit) return b.profit - a.profit;
      return b.revenue - a.revenue;
    }
    if (b.qtySold !== a.qtySold) return b.qtySold - a.qtySold;
    return b.revenue - a.revenue;
  });

  const totalUnitsSold = rows.reduce((sum, r) => sum + r.qtySold, 0);
  const totalRevenue = rows.reduce((sum, r) => sum + r.revenue, 0);
  const totalProfit = rows.reduce((sum, r) => sum + r.profit, 0);

  const items: MonthlyBestSellerItem[] = rows.map((r, idx) => ({
    rank: idx + 1,
    productId: r.productId,
    sku: r.sku,
    name: r.name,
    category: r.category,
    unit: r.unit,
    qtySold: r.qtySold,
    orderCount: r.voucherIds.size,
    revenue: Math.round(r.revenue),
    cost: Math.round(r.cost),
    profit: Math.round(r.profit),
    revenueSharePercent:
      totalRevenue > 0 ? Math.round((r.revenue / totalRevenue) * 1000) / 10 : 0,
    qtySharePercent:
      totalUnitsSold > 0 ? Math.round((r.qtySold / totalUnitsSold) * 1000) / 10 : 0,
    currentStock: r.currentStock,
    minStock: r.minStock,
  }));

  return {
    month: normalizedMonth,
    totalOrders: matchingOrders,
    totalUnitsSold,
    totalRevenue: Math.round(totalRevenue),
    totalProfit: Math.round(totalProfit),
    distinctProductsCount: items.length,
    items,
  };
}
