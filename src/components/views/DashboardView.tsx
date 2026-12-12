import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Award,
  BellRing,
  CalendarCheck2,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  FileDown,
  Lock,
  Plus,
  Receipt,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import type { NavTab, Sale } from '../../types/pos';
import type { BillingOrderRecord } from '../../lib/billingPackages';
import { usePos } from '../../context/PosContext';
import { useT } from '../../i18n/translations';
import { exportElementToPdf, formatMMK, getTodayISO } from '../../lib/format';
import {
  computeMonthlyBestSellers,
  formatYearMonthLabel,
  shiftYearMonth,
} from '../../lib/bestSellers';
import {
  filterAndSortProductsByDates,
  formatExpiryCountdown,
  getDaysUntilExpiry,
  getExpiryBadgeClasses,
  getExpiryStatus,
  getShopExpiryAlertDays,
  isExpiryTrackingEnabled,
} from '../../lib/expiryAlerts';
import {
  DateFilterBar,
  createDefaultDateFilter,
  describeDateFilter,
  matchesDateFilter,
  type DateFilterValue,
} from '../DateFilterBar';

const EXPENSE_CATEGORIES = ['Rent', 'Utilities', 'Staff', 'Transport', 'Packaging', 'Marketing', 'Misc'];

interface DashboardViewProps {
  onNavigate: (tab: NavTab) => void;
  onOpenVoucher: (sale: Sale) => void;
  onOpenBestSellers?: (month: string) => void;
  pendingBillingOrders?: BillingOrderRecord[];
  onOpenAdminBilling?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onNavigate,
  onOpenVoucher,
  onOpenBestSellers,
  pendingBillingOrders = [],
  onOpenAdminBilling,
}) => {
  const {
    shop,
    products,
    sales,
    purchases,
    debts,
    expenses,
    deliveries,
    lang,
    darkMode,
    saveExpense,
    showToast,
    effectivePermissions,
  } = usePos();
  const t = useT(lang);

  const trackingEnabled = isExpiryTrackingEnabled(shop);
  const alertDays = getShopExpiryAlertDays(shop);

  const canViewCostProfit = effectivePermissions.viewCostAndProfit;
  const canViewExpenses = effectivePermissions.viewExpenses || canViewCostProfit;
  const canViewPurchases = effectivePermissions.viewPurchases || canViewCostProfit;
  const canViewCashOut = canViewExpenses || canViewPurchases;
  const canQuickExpense = effectivePermissions.manageDebtsAndExpenses;

  const today = getTodayISO();
  const [dateFilter, setDateFilter] = useState<DateFilterValue>(() =>
    createDefaultDateFilter('day')
  );
  const activePeriodLabel = describeDateFilter(dateFilter, lang);
  const activeMonth =
    dateFilter.mode === 'month'
      ? dateFilter.month || today.slice(0, 7)
      : dateFilter.mode === 'day'
      ? (dateFilter.date || today).slice(0, 7)
      : today.slice(0, 7);

  const dailyReportRef = useRef<HTMLDivElement>(null);
  const [exportingDailyPdf, setExportingDailyPdf] = useState(false);

  // Monthly Best Sellers state
  const currentMonthISO = today.slice(0, 7);
  const [bestSellerMonth, setBestSellerMonth] = useState<string>(currentMonthISO);
  const [bestSellerSort, setBestSellerSort] = useState<'qty' | 'revenue'>('qty');
  const [showAllBestSellers, setShowAllBestSellers] = useState(false);

  useEffect(() => {
    if (dateFilter.mode === 'month' && dateFilter.month) {
      setBestSellerMonth(dateFilter.month);
    }
  }, [dateFilter.mode, dateFilter.month]);

  // Quick Expense Modal State
  const [quickExpenseOpen, setQuickExpenseOpen] = useState(false);
  const [expDate, setExpDate] = useState(today);
  const [expCategory, setExpCategory] = useState('Utilities');
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expNote, setExpNote] = useState('');
  const [savingExpense, setSavingExpense] = useState(false);

  const handleExportDailyPdf = async () => {
    if (!dailyReportRef.current || exportingDailyPdf) return;
    setExportingDailyPdf(true);
    try {
      const cleanShop =
        (shop.shopName || 'LinPos').replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'LinPos';
      const fileSlug =
        dateFilter.mode === 'all'
          ? 'All_Time'
          : dateFilter.mode === 'day'
          ? dateFilter.date || today
          : dateFilter.mode === 'month'
          ? dateFilter.month || today.slice(0, 7)
          : `${dateFilter.startDate || 'start'}_to_${dateFilter.endDate || 'end'}`;
      await exportElementToPdf(
        dailyReportRef.current,
        `${cleanShop}_Summary_${fileSlug}.pdf`,
        'invoice'
      );
      showToast(t('dailyPdfSuccess'));
    } catch {
      showToast(t('dailyPdfFailed'), 'error');
    } finally {
      setExportingDailyPdf(false);
    }
  };

  const openQuickExpense = () => {
    setExpDate(getTodayISO());
    setExpCategory('Utilities');
    setExpTitle('');
    setExpAmount('');
    setExpNote('');
    setQuickExpenseOpen(true);
  };

  const handleQuickExpenseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expTitle.trim() || savingExpense) return;
    setSavingExpense(true);
    try {
      await saveExpense({
        date: expDate || getTodayISO(),
        category: expCategory,
        title: expTitle.trim(),
        amount: Number(expAmount) || 0,
        note: expNote.trim(),
      });
      setQuickExpenseOpen(false);
    } finally {
      setSavingExpense(false);
    }
  };

  const stats = useMemo(() => {
    const filteredSalesList = sales.filter((s) => matchesDateFilter(s.date, dateFilter));
    const filteredSalesTotal = filteredSalesList.reduce((sum, s) => sum + s.total, 0);
    const filteredCashIn = filteredSalesList.reduce(
      (sum, s) => sum + Math.min(Number(s.paidAmount ?? s.total) || 0, Number(s.total) || 0),
      0
    );
    const filteredGrossProfit = filteredSalesList.reduce((sum, s) => sum + s.profit, 0);
    const filteredExpensesList = expenses.filter((e) => matchesDateFilter(e.date, dateFilter));
    const filteredExpensesTotal = filteredExpensesList.reduce((sum, e) => sum + e.amount, 0);
    const filteredPurchasesList = purchases.filter((p) => matchesDateFilter(p.date, dateFilter));
    const filteredPurchasesPaid = filteredPurchasesList.reduce((sum, p) => sum + p.paidAmount, 0);
    const filteredCashOut = filteredExpensesTotal + filteredPurchasesPaid;
    const filteredNetProfit = filteredGrossProfit - filteredExpensesTotal;
    const filteredNetCashFlow = filteredCashIn - filteredCashOut;

    const monthSales = sales.filter((s) => s.date.startsWith(activeMonth));
    const monthSalesTotal = monthSales.reduce((sum, s) => sum + s.total, 0);
    const monthGrossProfit = monthSales.reduce((sum, s) => sum + s.profit, 0);

    const monthExpensesTotal = expenses
      .filter((e) => e.date.startsWith(activeMonth))
      .reduce((sum, e) => sum + e.amount, 0);

    const netProfit = monthGrossProfit - monthExpensesTotal;
    const lowStockProducts = products.filter((p) => p.stock <= p.minStock);

    const totalReceivable = debts
      .filter((d) => d.type === 'receivable' && d.status !== 'settled')
      .reduce((sum, d) => sum + d.remainingAmount, 0);

    const totalPayable = debts
      .filter((d) => d.type === 'payable' && d.status !== 'settled')
      .reduce((sum, d) => sum + d.remainingAmount, 0);

    const activeDeliveries = deliveries.filter(
      (d) => d.status === 'pending' || d.status === 'dispatched'
    ).length;

    return {
      todaySalesList: filteredSalesList,
      todayExpensesList: filteredExpensesList,
      todayPurchasesList: filteredPurchasesList,
      todayOrdersCount: filteredSalesList.length,
      todaySalesTotal: filteredSalesTotal,
      todayCashIn: filteredCashIn,
      todayExpensesTotal: filteredExpensesTotal,
      todayPurchasesPaid: filteredPurchasesPaid,
      todayCashOut: filteredCashOut,
      todayGrossProfit: filteredGrossProfit,
      todayNetProfit: filteredNetProfit,
      todayNetCashFlow: filteredNetCashFlow,
      monthSalesTotal,
      monthExpensesTotal,
      netProfit,
      lowStockProducts,
      totalReceivable,
      totalPayable,
      activeDeliveries,
    };
  }, [sales, purchases, expenses, products, debts, deliveries, dateFilter, activeMonth]);

  const monthlyChartData = useMemo(() => {
    const map = new Map<
      string,
      { month: string; revenue: number; profit: number; expense: number }
    >();

    const chartUseFiltered = dateFilter.mode === 'month' || dateFilter.mode === 'range';

    for (const s of sales) {
      if (chartUseFiltered && !matchesDateFilter(s.date, dateFilter)) continue;
      const m = s.date.slice(0, 7);
      const cur = map.get(m) || { month: m, revenue: 0, profit: 0, expense: 0 };
      cur.revenue += s.total;
      cur.profit += s.profit;
      map.set(m, cur);
    }

    for (const e of expenses) {
      if (chartUseFiltered && !matchesDateFilter(e.date, dateFilter)) continue;
      const m = e.date.slice(0, 7);
      const cur = map.get(m) || { month: m, revenue: 0, profit: 0, expense: 0 };
      cur.expense += e.amount;
      map.set(m, cur);
    }

    return Array.from(map.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-6);
  }, [sales, expenses, dateFilter]);

  const expiryAlertsSummary = useMemo(() => {
    if (!trackingEnabled) return { items: [], expiredCount: 0, expiringCount: 0 };
    const alerted = filterAndSortProductsByDates(products, {
      sortBy: 'expiry_asc',
      alertDays,
    }).filter((p) => {
      const st = getExpiryStatus(p.expiryDate, alertDays);
      return st === 'expired' || st === 'expiring_soon';
    });
    let expiredCount = 0;
    let expiringCount = 0;
    for (const p of alerted) {
      if (getExpiryStatus(p.expiryDate, alertDays) === 'expired') expiredCount += 1;
      else expiringCount += 1;
    }
    return { items: alerted, expiredCount, expiringCount };
  }, [products, trackingEnabled, alertDays]);

  const bestSellersSummary = useMemo(
    () =>
      computeMonthlyBestSellers({
        sales,
        products,
        month: bestSellerMonth,
        sortBy: bestSellerSort,
      }),
    [sales, products, bestSellerMonth, bestSellerSort]
  );

  const visibleBestSellers = useMemo(
    () =>
      showAllBestSellers
        ? bestSellersSummary.items.slice(0, 20)
        : bestSellersSummary.items.slice(0, 5),
    [bestSellersSummary.items, showAllBestSellers]
  );

  const isTodaySelected = dateFilter.mode === 'day' && dateFilter.date === today;

  return (
    <div className="space-y-6 pb-20">
      {/* Outer Dashboard Admin Renewal & Billing Notifications */}
      {onOpenAdminBilling && pendingBillingOrders.length > 0 && (
        <section
          aria-label={
            lang === 'my'
              ? 'Admin သက်တမ်းတိုးနှင့် အဝယ်သတိပေးချက်များ'
              : 'Admin Renewal & Billing Notifications'
          }
          className="bg-white dark:bg-titanium-900 border border-amber-300/90 dark:border-amber-700/70 rounded-xl shadow-xs overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-3.5 bg-amber-50/80 dark:bg-amber-950/35 border-b border-amber-200/80 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-900/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 flex items-center justify-center shrink-0">
                <BellRing className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-titanium-900 dark:text-titanium-50 truncate">
                  {lang === 'my'
                    ? `သက်တမ်းတိုး / ဝယ်ယူမှု သတိပေးချက် (${pendingBillingOrders.length})`
                    : `Pending Renewal & Billing Requests (${pendingBillingOrders.length})`}
                </h2>
                <p className="text-xs text-titanium-600 dark:text-titanium-400 truncate">
                  {lang === 'my'
                    ? 'Customer များမှ ငွေလွှဲအတည်ပြုချက် တင်ပြထားပါသည် — စစ်ဆေးပြီး Pass ထုတ်/သက်တမ်းတိုးပေးနိုင်ပါသည်။'
                    : 'Customer payment proofs are waiting for Admin review and approval.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenAdminBilling}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span>
                {lang === 'my' ? 'Billing & QR Orders တွင် ဖွင့်စစ်မည်' : 'Review & Approve'}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-titanium-100 dark:divide-titanium-800">
            {pendingBillingOrders.slice(0, 4).map((ord) => {
              const isRenewal = Boolean(ord.currentPassCode);
              return (
                <button
                  key={ord.id}
                  type="button"
                  onClick={onOpenAdminBilling}
                  className="w-full px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-titanium-50 dark:hover:bg-titanium-800/40 transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-semibold text-titanium-900 dark:text-titanium-50 truncate">
                      {ord.customerName || ord.customerEmail || ord.customerPhone || 'Customer'}
                    </div>
                    <div className="text-xs text-titanium-500 dark:text-titanium-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span
                        className={
                          isRenewal
                            ? 'font-medium text-burgundy-700 dark:text-burgundy-300'
                            : 'font-medium text-emerald-700 dark:text-emerald-400'
                        }
                      >
                        {isRenewal
                          ? lang === 'my'
                            ? `သက်တမ်းတိုး (${ord.currentPassCode})`
                            : `Renewal (${ord.currentPassCode})`
                          : lang === 'my'
                          ? 'ဝယ်ယူမှုအသစ်'
                          : 'New Purchase'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{ord.paymentMethod.toUpperCase()}</span>
                      {ord.transactionRef && ord.paymentMethod !== 'free_trial' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num">Tx {ord.transactionRef}</span>
                        </>
                      )}
                      {ord.customerPhone && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num">{ord.customerPhone}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold font-mono-num text-burgundy-700 dark:text-burgundy-300">
                      {ord.amountMmk === 0
                        ? 'FREE'
                        : `${ord.amountMmk.toLocaleString('en-US')} mmk`}
                    </div>
                    <div className="text-xs font-mono-num text-titanium-500 dark:text-titanium-400">
                      {ord.packageName} · +{ord.durationDays} {lang === 'my' ? 'ရက်' : 'd'}
                    </div>
                  </div>
                </button>
              );
            })}
            {pendingBillingOrders.length > 4 && (
              <div className="px-4 sm:px-5 py-2.5 text-xs text-titanium-500 dark:text-titanium-400 flex items-center justify-between">
                <span>
                  {lang === 'my'
                    ? `နောက်ထပ် စစ်ဆေးရန် ${pendingBillingOrders.length - 4} ခု ကျန်ရှိပါသေးသည်`
                    : `+${pendingBillingOrders.length - 4} more pending orders`}
                </span>
                <button
                  type="button"
                  onClick={onOpenAdminBilling}
                  className="font-semibold text-burgundy-700 dark:text-burgundy-300 hover:underline whitespace-nowrap"
                >
                  {lang === 'my' ? 'အားလုံးကြည့်မည်' : 'View All'}
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Global Dashboard Data Filter (All / By Date / By Month / Range) */}
      <DateFilterBar
        value={dateFilter}
        onChange={setDateFilter}
        lang={lang}
        resultCount={stats.todayOrdersCount}
        totalCount={sales.length}
      />

      {/* Primary KPI Strip */}
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          canViewCostProfit ? 'xl:grid-cols-4' : 'xl:grid-cols-3'
        } gap-4`}
      >
        <div className="bg-gradient-to-br from-burgundy-800 via-burgundy-700 to-burgundy-900 dark:from-burgundy-800 dark:via-burgundy-900 dark:to-titanium-900 text-white border border-burgundy-700 dark:border-burgundy-700/70 rounded-xl p-5 shadow-md shadow-burgundy-900/15">
          <div className="text-xs font-medium text-burgundy-100">
            {isTodaySelected
              ? t('todaySales')
              : `${t('revenue')} (${activePeriodLabel})`}
          </div>
          <div className="mt-2 text-2xl font-bold font-mono-num text-white">
            {formatMMK(stats.todaySalesTotal)}
          </div>
          <div className="mt-2 text-xs text-burgundy-100/90">
            {stats.todayOrdersCount} {t('orders')} · {activePeriodLabel}
          </div>
        </div>

        <div className="bg-white dark:bg-titanium-900 border border-titanium-200/90 dark:border-titanium-800 rounded-xl p-5 shadow-xs">
          <div className="text-xs font-medium text-titanium-500 dark:text-titanium-400">
            {t('totalSalesMonth')}
          </div>
          <div className="mt-2 text-2xl font-bold font-mono-num text-burgundy-800 dark:text-burgundy-200">
            {formatMMK(stats.monthSalesTotal)}
          </div>
          <div className="mt-2 text-xs text-titanium-500 dark:text-titanium-400">
            {activeMonth}
            {canViewExpenses && (
              <>
                {' '}· {t('monthlyExpenses')}:{' '}
                <span className="font-mono-num">{formatMMK(stats.monthExpensesTotal)}</span>
              </>
            )}
          </div>
        </div>

        {canViewCostProfit && (
          <div className="bg-white dark:bg-titanium-900 border border-titanium-200/90 dark:border-titanium-800 rounded-xl p-5 shadow-xs">
            <div className="text-xs font-medium text-titanium-500 dark:text-titanium-400">
              {t('netProfit')} ({activeMonth})
            </div>
            <div
              className={`mt-2 text-2xl font-bold font-mono-num ${
                stats.netProfit >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {formatMMK(stats.netProfit)}
            </div>
            <div className="mt-2 text-xs text-titanium-500 dark:text-titanium-400">
              {t('grossProfit')} − {t('expensesCol')}
            </div>
          </div>
        )}

        <div className="bg-white dark:bg-titanium-900 border border-titanium-200/90 dark:border-titanium-800 rounded-xl p-5 shadow-xs">
          <div className="text-xs font-medium text-titanium-500 dark:text-titanium-400">
            {t('lowStockCount')}
          </div>
          <div
            className={`mt-2 text-2xl font-bold font-mono-num ${
              stats.lowStockProducts.length > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-titanium-900 dark:text-titanium-50'
            }`}
          >
            {stats.lowStockProducts.length} / {products.length}
          </div>
          <div className="mt-2 text-xs text-titanium-500 dark:text-titanium-400">
            {t('pendingDeliveries')}:{' '}
            <span className="font-mono-num font-medium text-titanium-700 dark:text-titanium-300">
              {stats.activeDeliveries}
            </span>
          </div>
        </div>
      </div>

      {/* Daily Summary Card: Cash-In, Cash-Out & Net Profit for Today */}
      <section
        aria-label={t('dailySummary')}
        className="bg-white dark:bg-titanium-900 border border-titanium-200/90 dark:border-titanium-800 rounded-xl shadow-xs overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-titanium-200/80 dark:border-titanium-800 bg-titanium-50/60 dark:bg-titanium-950/50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-burgundy-50 dark:bg-burgundy-950/80 border border-burgundy-200/70 dark:border-burgundy-800/70 flex items-center justify-center text-burgundy-700 dark:text-burgundy-300 shrink-0">
              <CalendarCheck2 className="w-4 h-4" />
            </div>
            <h2 className="text-sm font-semibold text-titanium-900 dark:text-titanium-50 truncate">
              {t('dailySummary')}
            </h2>
            <span className="text-xs font-mono-num text-titanium-500 dark:text-titanium-400">
              · {activePeriodLabel}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {canViewCashOut && (
              <div className="text-xs text-titanium-600 dark:text-titanium-400 font-mono-num">
                {t('netCashFlow')}:{' '}
                <span
                  className={`font-semibold ${
                    stats.todayNetCashFlow >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {stats.todayNetCashFlow > 0 ? '+' : ''}
                  {formatMMK(stats.todayNetCashFlow)}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => void handleExportDailyPdf()}
              disabled={exportingDailyPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-burgundy-800 dark:text-burgundy-200 bg-burgundy-50 hover:bg-burgundy-100 dark:bg-burgundy-950/70 dark:hover:bg-burgundy-900/70 border border-burgundy-200/80 dark:border-burgundy-800 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5 shrink-0" />
              <span>{exportingDailyPdf ? '...' : t('exportDailyPdf')}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-titanium-200/80 dark:divide-titanium-800">
          {/* Cash-In */}
          <div className="p-5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-titanium-500 dark:text-titanium-400">
                {t('todayCashIn')}
              </span>
              <span className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <ArrowDownLeft className="w-4 h-4" />
              </span>
            </div>
            <div className="text-2xl font-bold font-mono-num text-emerald-700 dark:text-emerald-400">
              {formatMMK(stats.todayCashIn)}
            </div>
            <div className="text-xs text-titanium-500 dark:text-titanium-400">
              <span className="font-mono-num">{stats.todayOrdersCount}</span> {t('orders')} ·{' '}
              {t('todaySales')}:{' '}
              <span className="font-mono-num font-medium text-titanium-700 dark:text-titanium-300">
                {formatMMK(stats.todaySalesTotal)}
              </span>
            </div>
          </div>

          {/* Cash-Out */}
          <div className="p-5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-titanium-500 dark:text-titanium-400">
                {t('todayCashOut')}
              </span>
              <span className="w-7 h-7 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                <ArrowUpRight className="w-4 h-4" />
              </span>
            </div>
            {canViewCashOut ? (
              <>
                <div className="text-2xl font-bold font-mono-num text-amber-700 dark:text-amber-400">
                  {formatMMK(stats.todayCashOut)}
                </div>
                <div className="text-xs text-titanium-500 dark:text-titanium-400">
                  {canViewExpenses && (
                    <>
                      {t('expensesCol')}:{' '}
                      <span className="font-mono-num font-medium text-titanium-700 dark:text-titanium-300">
                        {formatMMK(stats.todayExpensesTotal)}
                      </span>
                    </>
                  )}
                  {canViewExpenses && canViewPurchases && ' · '}
                  {canViewPurchases && (
                    <>
                      {t('navPurchases')}:{' '}
                      <span className="font-mono-num font-medium text-titanium-700 dark:text-titanium-300">
                        {formatMMK(stats.todayPurchasesPaid)}
                      </span>
                    </>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="text-2xl font-bold font-mono-num text-titanium-400 dark:text-titanium-600">
                  ••••••
                </div>
                <div className="text-xs text-titanium-500 dark:text-titanium-400">
                  {lang === 'my' ? 'Admin ခွင့်ပြုချက်ဖြင့်သာ ကြည့်နိုင်သည်' : 'Restricted to Admin'}
                </div>
              </>
            )}
          </div>

          {/* Net Profit (Today) */}
          <div className="p-5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-titanium-500 dark:text-titanium-400">
                {t('todayNetProfit')}
              </span>
              <span
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                  !canViewCostProfit
                    ? 'bg-titanium-100 dark:bg-titanium-800 text-titanium-500 dark:text-titanium-400'
                    : stats.todayNetProfit >= 0
                    ? 'bg-burgundy-50 dark:bg-burgundy-950/60 text-burgundy-700 dark:text-burgundy-300'
                    : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400'
                }`}
              >
                {canViewCostProfit ? (
                  <TrendingUp className="w-4 h-4" />
                ) : (
                  <Lock className="w-4 h-4" />
                )}
              </span>
            </div>
            {canViewCostProfit ? (
              <>
                <div
                  className={`text-2xl font-bold font-mono-num ${
                    stats.todayNetProfit >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {formatMMK(stats.todayNetProfit)}
                </div>
                <div className="text-xs text-titanium-500 dark:text-titanium-400">
                  {t('grossProfit')}{' '}
                  <span className="font-mono-num font-medium text-titanium-700 dark:text-titanium-300">
                    ({formatMMK(stats.todayGrossProfit)})
                  </span>{' '}
                  − {t('expensesCol')}{' '}
                  <span className="font-mono-num font-medium text-titanium-700 dark:text-titanium-300">
                    ({formatMMK(stats.todayExpensesTotal)})
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="text-2xl font-bold font-mono-num text-titanium-400 dark:text-titanium-600">
                  ••••••
                </div>
                <div className="text-xs text-titanium-500 dark:text-titanium-400">
                  {lang === 'my' ? 'Admin ခွင့်ပြုချက်ဖြင့်သာ ကြည့်နိုင်သည်' : 'Restricted to Admin'}
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Secondary Operational Summary Row (Flat Hairline Bar) */}
      {(effectivePermissions.viewDebts ||
        effectivePermissions.viewDelivery ||
        effectivePermissions.viewReports) && (
        <div className="bg-white dark:bg-titanium-900 border border-titanium-200/90 dark:border-titanium-800 rounded-xl px-5 py-3.5 shadow-xs flex flex-wrap items-center justify-between gap-4 text-sm">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {effectivePermissions.viewDebts && (
              <>
                <div>
                  <span className="text-xs text-titanium-500 dark:text-titanium-400 mr-2">
                    {t('totalReceivable')}:
                  </span>
                  <span className="font-mono-num font-semibold text-burgundy-700 dark:text-burgundy-300">
                    {formatMMK(stats.totalReceivable)}
                  </span>
                </div>
                <span className="text-titanium-300 dark:text-titanium-700" aria-hidden="true">
                  |
                </span>
                <div>
                  <span className="text-xs text-titanium-500 dark:text-titanium-400 mr-2">
                    {t('totalPayable')}:
                  </span>
                  <span className="font-mono-num font-semibold text-amber-700 dark:text-amber-400">
                    {formatMMK(stats.totalPayable)}
                  </span>
                </div>
              </>
            )}
            {effectivePermissions.viewDebts && effectivePermissions.viewDelivery && (
              <span className="text-titanium-300 dark:text-titanium-700" aria-hidden="true">
                |
              </span>
            )}
            {effectivePermissions.viewDelivery && (
              <div>
                <span className="text-xs text-titanium-500 dark:text-titanium-400 mr-2">
                  {t('pendingDeliveries')}:
                </span>
                <span className="font-mono-num font-semibold text-titanium-800 dark:text-titanium-200">
                  {stats.activeDeliveries}
                </span>
              </div>
            )}
          </div>
          {effectivePermissions.viewReports && (
            <button
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-burgundy-700 dark:text-burgundy-300 hover:underline whitespace-nowrap shrink-0"
            >
              {t('navReports')}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Main Chart + Low Stock Watchlist */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-titanium-900 border border-titanium-200/90 dark:border-titanium-800 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-titanium-900 dark:text-titanium-50">
              {canViewCostProfit ? t('revenueProfitChart') : t('revenue')}
            </h3>
            <span className="text-xs text-titanium-500 dark:text-titanium-400 font-mono-num">
              MMK (Ks)
            </span>
          </div>
          <div className="h-72 w-full">
            {monthlyChartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-titanium-500 dark:text-titanium-400">
                No chart data yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={monthlyChartData}
                  margin={{ top: 8, right: 8, left: 4, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke={darkMode ? '#1b253b' : '#dce3ef'}
                  />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 12, fill: darkMode ? '#8c99b2' : '#606e88' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: darkMode ? '#8c99b2' : '#606e88' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                  />
                  <Tooltip
                    formatter={(value: unknown) => formatMMK(Number(value) || 0)}
                    contentStyle={{
                      backgroundColor: darkMode ? '#101729' : '#ffffff',
                      borderColor: darkMode ? '#1b253b' : '#dce3ef',
                      color: darkMode ? '#f6f8fc' : '#101729',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="revenue"
                    name={t('revenue')}
                    fill={darkMode ? '#5c8eff' : '#1738b5'}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={32}
                  />
                  {canViewCostProfit && (
                    <Bar
                      dataKey="profit"
                      name={t('profit')}
                      fill={darkMode ? '#4ade80' : '#2f7d4e'}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                  )}
                  {canViewExpenses && (
                    <Bar
                      dataKey="expense"
                      name={t('expense')}
                      fill={darkMode ? '#fb923c' : '#d95d24'}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Low Stock Watchlist */}
        <div className="bg-white dark:bg-titanium-900 border border-titanium-200/90 dark:border-titanium-800 rounded-xl p-5 shadow-xs flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-titanium-900 dark:text-titanium-50">
              {t('lowStockAlerts')}
            </h3>
            {effectivePermissions.viewStock && (
              <button
                onClick={() => onNavigate('stock')}
                className="text-xs font-medium text-burgundy-700 dark:text-burgundy-300 hover:underline whitespace-nowrap"
              >
                {t('viewAll')}
              </button>
            )}
          </div>
          {stats.lowStockProducts.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-sm text-titanium-500 dark:text-titanium-400 text-center py-8">
              {t('noLowStock')}
            </div>
          ) : (
            <div className="divide-y divide-titanium-100 dark:divide-titanium-800 flex-1">
              {stats.lowStockProducts.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-titanium-900 dark:text-titanium-50 truncate">
                      {item.name}
                    </div>
                    <div className="text-xs text-titanium-500 dark:text-titanium-400 font-mono-num">
                      {item.sku} · min {item.minStock}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-sm font-bold font-mono-num ${
                        item.stock <= 0
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {item.stock} {item.unit}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pharmacy Expiry & Shelf-Life Watchlist */}
      {trackingEnabled && (
        <section
          aria-label={t('expiryAlertWatchlist')}
          className="bg-white dark:bg-titanium-900 border border-titanium-200/90 dark:border-titanium-800 rounded-xl p-5 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200/80 dark:border-red-800/70 flex items-center justify-center text-red-700 dark:text-red-300 shrink-0">
                <CalendarClock className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-titanium-900 dark:text-titanium-50">
                  {t('expiryAlertWatchlist')}
                </h3>
                <p className="text-[11px] text-titanium-500 dark:text-titanium-400">
                  {lang === 'my'
                    ? `သတိပေးချိန် ${alertDays} ရက်အတွင်း နှင့် သက်တမ်းကုန်ပြီး ပစ္စည်းများ`
                    : `Items expired or expiring within ${alertDays} days`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {expiryAlertsSummary.expiredCount > 0 && (
                <span className="px-2 py-0.5 text-[11px] font-mono-num font-semibold rounded-md bg-red-100 text-red-700 border border-red-200 dark:bg-red-950/70 dark:text-red-300 dark:border-red-800/70">
                  {t('expiryExpired')}: {expiryAlertsSummary.expiredCount}
                </span>
              )}
              {expiryAlertsSummary.expiringCount > 0 && (
                <span className="px-2 py-0.5 text-[11px] font-mono-num font-semibold rounded-md bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800/70">
                  {t('expiryExpiringSoon')}: {expiryAlertsSummary.expiringCount}
                </span>
              )}
              {effectivePermissions.viewProducts && (
                <button
                  type="button"
                  onClick={() => onNavigate('products')}
                  className="text-xs font-medium text-burgundy-700 dark:text-burgundy-300 hover:underline whitespace-nowrap"
                >
                  {t('viewAll')}
                </button>
              )}
            </div>
          </div>

          {expiryAlertsSummary.items.length === 0 ? (
            <div className="text-sm text-titanium-500 dark:text-titanium-400 py-4 text-center">
              {t('noExpiryAlerts')}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {expiryAlertsSummary.items.slice(0, 6).map((item) => {
                const expStatus = getExpiryStatus(item.expiryDate, alertDays);
                const daysLeft = getDaysUntilExpiry(item.expiryDate);
                return (
                  <div
                    key={item.id}
                    className="p-3 rounded-lg border border-titanium-200 dark:border-titanium-800 bg-titanium-50/60 dark:bg-titanium-950/50 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-titanium-900 dark:text-titanium-50 truncate">
                        {item.name}
                      </div>
                      <div className="text-[11px] font-mono-num text-titanium-500 dark:text-titanium-400 truncate">
                        {item.sku} · {item.stock} {item.unit}
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <div className="text-xs font-mono-num font-semibold text-titanium-800 dark:text-titanium-200">
                        {item.expiryDate}
                      </div>
                      <span
                        className={`inline-block px-1.5 py-0.5 text-[10px] font-mono-num font-semibold rounded border ${getExpiryBadgeClasses(
                          expStatus
                        )}`}
                      >
                        {formatExpiryCountdown(daysLeft, lang)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Monthly Best-Selling Products Card */}
      <section
        aria-label={t('monthlyBestSellers')}
        className="bg-white dark:bg-titanium-900 border border-titanium-200/90 dark:border-titanium-800 rounded-xl shadow-xs overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-titanium-200/80 dark:border-titanium-800 bg-titanium-50/60 dark:bg-titanium-950/50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/70 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
              <Award className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-titanium-900 dark:text-titanium-50 truncate">
                {t('monthlyBestSellers')}
              </h3>
              <p className="text-xs text-titanium-500 dark:text-titanium-400 truncate">
                {formatYearMonthLabel(bestSellerMonth, lang)} ·{' '}
                <span className="font-mono-num">
                  {bestSellersSummary.totalUnitsSold.toLocaleString('en-US')}
                </span>{' '}
                {lang === 'my' ? 'ခု ရောင်းရ' : 'units sold'} ·{' '}
                <span className="font-mono-num">{bestSellersSummary.distinctProductsCount}</span>{' '}
                {t('items')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Month Picker with Prev/Next */}
            <div className="inline-flex items-center gap-1 bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setBestSellerMonth((m) => shiftYearMonth(m, -1))}
                aria-label={lang === 'my' ? 'ပြီးခဲ့သောလ' : 'Previous month'}
                className="p-1.5 text-titanium-600 dark:text-titanium-300 hover:bg-titanium-100 dark:hover:bg-titanium-800 rounded-md transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <input
                type="month"
                value={bestSellerMonth}
                onChange={(e) => {
                  if (e.target.value) setBestSellerMonth(e.target.value);
                }}
                aria-label={t('filterByMonth')}
                className="px-1.5 py-1 text-xs font-mono-num bg-transparent text-titanium-900 dark:text-titanium-100 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setBestSellerMonth((m) => shiftYearMonth(m, 1))}
                aria-label={lang === 'my' ? 'နောက်လ' : 'Next month'}
                className="p-1.5 text-titanium-600 dark:text-titanium-300 hover:bg-titanium-100 dark:hover:bg-titanium-800 rounded-md transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {bestSellerMonth !== currentMonthISO && (
              <button
                type="button"
                onClick={() => setBestSellerMonth(currentMonthISO)}
                className="px-2.5 py-1.5 text-xs font-medium text-burgundy-700 dark:text-burgundy-300 bg-burgundy-50 hover:bg-burgundy-100 dark:bg-burgundy-950/60 dark:hover:bg-burgundy-900/60 border border-burgundy-200/70 dark:border-burgundy-800/70 rounded-lg whitespace-nowrap transition-colors"
              >
                {t('thisMonthLabel')}
              </button>
            )}

            {/* Sort Toggle */}
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-titanium-200/70 dark:bg-titanium-800 rounded-lg">
              <button
                type="button"
                onClick={() => setBestSellerSort('qty')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  bestSellerSort === 'qty'
                    ? 'bg-white dark:bg-titanium-900 text-burgundy-800 dark:text-burgundy-200 shadow-xs font-semibold'
                    : 'text-titanium-600 dark:text-titanium-400 hover:text-titanium-900 dark:hover:text-titanium-100'
                }`}
              >
                {t('sortByQty')}
              </button>
              <button
                type="button"
                onClick={() => setBestSellerSort('revenue')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  bestSellerSort === 'revenue'
                    ? 'bg-white dark:bg-titanium-900 text-burgundy-800 dark:text-burgundy-200 shadow-xs font-semibold'
                    : 'text-titanium-600 dark:text-titanium-400 hover:text-titanium-900 dark:hover:text-titanium-100'
                }`}
              >
                {t('sortByRevenue')}
              </button>
            </div>

            {effectivePermissions.viewReports && onOpenBestSellers && (
              <button
                type="button"
                onClick={() => onOpenBestSellers(bestSellerMonth)}
                className="inline-flex items-center gap-1 text-xs font-medium text-burgundy-700 dark:text-burgundy-300 hover:underline whitespace-nowrap ml-1"
              >
                {t('viewFullRanking')}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {bestSellersSummary.items.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-titanium-500 dark:text-titanium-400">
            {t('noBestSellersForMonth')}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-titanium-50/80 dark:bg-titanium-950/60 text-xs text-titanium-500 dark:text-titanium-400 border-b border-titanium-200 dark:border-titanium-800">
                  <tr>
                    <th className="px-5 py-2.5 font-medium w-14 text-center">#</th>
                    <th className="px-4 py-2.5 font-medium">{t('productName')}</th>
                    <th className="px-4 py-2.5 font-medium text-right">{t('unitsSold')}</th>
                    <th className="px-4 py-2.5 font-medium w-36 hidden md:table-cell">{t('salesShare')}</th>
                    <th className="px-4 py-2.5 font-medium text-right">{t('revenue')}</th>
                    {canViewCostProfit && (
                      <th className="px-5 py-2.5 font-medium text-right">{t('profit')}</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-titanium-100 dark:divide-titanium-800">
                  {visibleBestSellers.map((item) => {
                    const share =
                      bestSellerSort === 'qty'
                        ? item.qtySharePercent
                        : item.revenueSharePercent;
                    const rankClass =
                      item.rank === 1
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border-amber-300/80 dark:border-amber-700'
                        : item.rank === 2
                        ? 'bg-titanium-200/80 text-titanium-800 dark:bg-titanium-800 dark:text-titanium-200 border-titanium-300 dark:border-titanium-700'
                        : item.rank === 3
                        ? 'bg-orange-100 text-orange-800 dark:bg-orange-950/70 dark:text-orange-300 border-orange-300/80 dark:border-orange-700'
                        : 'bg-titanium-50 text-titanium-600 dark:bg-titanium-900 dark:text-titanium-400 border-titanium-200 dark:border-titanium-800';
                    return (
                      <tr
                        key={`${item.productId}-${item.sku}`}
                        className="hover:bg-titanium-50/70 dark:hover:bg-titanium-800/40 transition-colors"
                      >
                        <td className="px-5 py-3 text-center">
                          <span
                            className={`inline-flex items-center justify-center w-6 h-6 rounded-md border text-xs font-mono-num font-bold ${rankClass}`}
                          >
                            {item.rank}
                          </span>
                        </td>
                        <td className="px-4 py-3 min-w-[180px]">
                          <div className="font-medium text-titanium-900 dark:text-titanium-50 truncate max-w-xs">
                            {item.name}
                          </div>
                          <div className="text-xs text-titanium-500 dark:text-titanium-400 font-mono-num">
                            {item.sku} · {item.category}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="font-mono-num font-bold text-burgundy-800 dark:text-burgundy-200">
                            {item.qtySold.toLocaleString('en-US')} {item.unit}
                          </div>
                          <div className="text-[11px] font-mono-num text-titanium-500 dark:text-titanium-400">
                            {item.orderCount} {t('orders')}
                          </div>
                        </td>
                        <td className="px-4 py-3 hidden md:table-cell">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 bg-titanium-100 dark:bg-titanium-800 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-burgundy-600 dark:bg-burgundy-400 rounded-full transition-all"
                                style={{ width: `${Math.min(100, Math.max(4, share))}%` }}
                              />
                            </div>
                            <span className="text-xs font-mono-num text-titanium-600 dark:text-titanium-300 w-11 text-right">
                              {share}%
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono-num font-semibold text-titanium-900 dark:text-titanium-50 whitespace-nowrap">
                          {formatMMK(item.revenue)}
                        </td>
                        {canViewCostProfit && (
                          <td
                            className={`px-5 py-3 text-right font-mono-num font-semibold whitespace-nowrap ${
                              item.profit >= 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                            }`}
                          >
                            {item.profit >= 0 ? '+' : ''}
                            {formatMMK(item.profit)}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {bestSellersSummary.items.length > 5 && (
              <div className="px-5 py-2.5 border-t border-titanium-100 dark:border-titanium-800 bg-titanium-50/50 dark:bg-titanium-950/40 flex items-center justify-between gap-3">
                <span className="text-xs text-titanium-500 dark:text-titanium-400 font-mono-num">
                  {visibleBestSellers.length} / {bestSellersSummary.items.length} {t('items')}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllBestSellers((prev) => !prev)}
                  className="text-xs font-semibold text-burgundy-700 dark:text-burgundy-300 hover:underline"
                >
                  {showAllBestSellers
                    ? lang === 'my'
                      ? 'ထိပ်တန်း (၅) ခုသာ ပြမည်'
                      : 'Show Top 5'
                    : lang === 'my'
                    ? `ထိပ်တန်း (${Math.min(20, bestSellersSummary.items.length)}) ခုအထိ ချဲ့ကြည့်မည်`
                    : `Show Top ${Math.min(20, bestSellersSummary.items.length)}`}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Recent Sales Table */}
      <div className="bg-white dark:bg-titanium-900 border border-titanium-200/90 dark:border-titanium-800 rounded-xl overflow-hidden shadow-xs">
        <div className="flex items-center justify-between px-5 py-4 border-b border-titanium-200 dark:border-titanium-800">
          <h3 className="text-sm font-semibold text-titanium-900 dark:text-titanium-50">
            {t('recentSales')}
          </h3>
          {effectivePermissions.usePos && (
            <button
              onClick={() => onNavigate('pos')}
              className="text-xs font-medium text-burgundy-700 dark:text-burgundy-300 hover:underline whitespace-nowrap"
            >
              {t('viewAll')}
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-burgundy-50/55 dark:bg-titanium-950/60 text-xs text-burgundy-900 dark:text-titanium-400 border-b border-titanium-200 dark:border-titanium-800">
              <tr>
                <th className="px-5 py-3 font-medium">{t('voucherNo')}</th>
                <th className="px-4 py-3 font-medium">{t('date')}</th>
                <th className="px-4 py-3 font-medium">{t('customerName')}</th>
                <th className="px-4 py-3 font-medium">{t('paymentMethod')}</th>
                <th className="px-4 py-3 font-medium text-right">{t('grandTotal')}</th>
                {canViewCostProfit && (
                  <th className="px-4 py-3 font-medium text-right">{t('profit')}</th>
                )}
                <th className="px-5 py-3 font-medium text-right">{t('voucher')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-titanium-100 dark:divide-titanium-800">
              {stats.todaySalesList.slice(0, 12).map((sale) => {
                const isUnsettledCredit =
                  sale.paymentMethod === 'credit' && sale.paidAmount < sale.total;
                return (
                <tr
                  key={sale.id}
                  className="hover:bg-titanium-50/80 dark:hover:bg-titanium-800/40 transition-colors"
                >
                  <td className="px-5 py-3 font-mono-num font-medium text-titanium-900 dark:text-titanium-50 whitespace-nowrap">
                    {sale.voucherNo}
                  </td>
                  <td className="px-4 py-3 font-mono-num text-titanium-600 dark:text-titanium-400 whitespace-nowrap">
                    {sale.date}
                  </td>
                  <td className="px-4 py-3 text-titanium-800 dark:text-titanium-200">
                    {sale.customerName || t('walkInCustomer')}
                  </td>
                  <td className="px-4 py-3 text-xs uppercase font-medium text-titanium-600 dark:text-titanium-300">
                    {sale.paymentMethod}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-num font-semibold text-titanium-900 dark:text-titanium-50 whitespace-nowrap">
                    {isUnsettledCredit ? '' : formatMMK(sale.total)}
                  </td>
                  {canViewCostProfit && (
                    <td className="px-4 py-3 text-right font-mono-num text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      {isUnsettledCredit ? '' : `+${formatMMK(sale.profit)}`}
                    </td>
                  )}
                  <td className="px-5 py-3 text-right">
                    <button
                      onClick={() => onOpenVoucher(sale)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-burgundy-700 dark:text-burgundy-300 hover:underline whitespace-nowrap"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      {t('voucher')}
                    </button>
                  </td>
                </tr>
                );
              })}
              {stats.todaySalesList.length === 0 && (
                <tr>
                  <td colSpan={canViewCostProfit ? 7 : 6} className="px-5 py-10 text-center text-titanium-500 dark:text-titanium-400">
                    {lang === 'my'
                      ? `${activePeriodLabel} အတွက် အရောင်းစာရင်း မရှိသေးပါ။`
                      : `No sales recorded for ${activePeriodLabel}.`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Floating Quick Expense Button */}
      {canQuickExpense && (
        <button
          type="button"
          onClick={openQuickExpense}
          className="fixed bottom-6 right-6 z-30 inline-flex items-center gap-2 px-4 py-3 text-xs sm:text-sm font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 rounded-xl shadow-lg shadow-burgundy-900/25 border border-burgundy-500/30 transition-all active:scale-[0.98] whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>{t('quickExpense')}</span>
        </button>
      )}

      {/* Quick Expense Modal */}
      {canQuickExpense && quickExpenseOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-titanium-950/60 backdrop-blur-xs p-4">
          <form
            onSubmit={handleQuickExpenseSubmit}
            className="w-full max-w-md bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-2xl overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-titanium-200 dark:border-titanium-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-burgundy-50 dark:bg-burgundy-950/80 text-burgundy-700 dark:text-burgundy-300 flex items-center justify-center shrink-0">
                  <Wallet className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-titanium-900 dark:text-titanium-50 truncate">
                    {t('quickExpense')}
                  </h3>
                  <p className="text-[11px] text-titanium-500 dark:text-titanium-400 truncate">
                    {t('quickExpenseSubtitle')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuickExpenseOpen(false)}
                className="p-1.5 text-titanium-500 hover:text-titanium-900 dark:hover:text-titanium-100 rounded-lg hover:bg-titanium-100 dark:hover:bg-titanium-800 transition-colors"
                aria-label={t('close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-titanium-500 dark:text-titanium-400 mb-1">
                    {t('date')}
                  </label>
                  <input
                    type="date"
                    required
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-burgundy-600/30 focus:border-burgundy-600"
                  />
                </div>
                <div>
                  <label className="block text-xs text-titanium-500 dark:text-titanium-400 mb-1">
                    {t('category')}
                  </label>
                  <select
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-burgundy-600/30 focus:border-burgundy-600"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-titanium-500 dark:text-titanium-400 mb-1">
                  {t('expenseTitle')}
                </label>
                <input
                  required
                  autoFocus
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  placeholder={lang === 'my' ? 'ဥပမာ - မီတာခ / ဆီဖိုး / ပစ္စည်းပို့ခ' : 'e.g. Electricity bill, fuel, supplies'}
                  className="w-full px-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-burgundy-600/30 focus:border-burgundy-600"
                />
              </div>

              <div>
                <label className="block text-xs text-titanium-500 dark:text-titanium-400 mb-1">
                  {t('amount')}
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  inputMode="numeric"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 text-sm font-mono-num bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-burgundy-600/30 focus:border-burgundy-600"
                />
              </div>

              <div>
                <label className="block text-xs text-titanium-500 dark:text-titanium-400 mb-1">
                  {t('note')}
                </label>
                <input
                  value={expNote}
                  onChange={(e) => setExpNote(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-burgundy-600/30 focus:border-burgundy-600"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-titanium-200 dark:border-titanium-800 bg-titanium-50/70 dark:bg-titanium-950/40">
              <button
                type="button"
                onClick={() => setQuickExpenseOpen(false)}
                className="px-4 py-2 text-xs font-medium text-titanium-600 dark:text-titanium-300 hover:bg-titanium-100 dark:hover:bg-titanium-800 rounded-lg"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={savingExpense || !expTitle.trim()}
                className="px-4 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 disabled:opacity-45 rounded-lg"
              >
                {savingExpense ? '...' : t('save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Offscreen Clean Printable A4 Daily Summary Report Sheet */}
      <div className="fixed -left-[99999px] top-0 pointer-events-none" aria-hidden="true">
        <div
          ref={dailyReportRef}
          className="w-[720px] bg-white text-slate-900 p-8 space-y-6"
        >
          {/* Report Header */}
          <div className="flex items-start justify-between gap-6 pb-5 border-b-2 border-[#1738b5]">
            <div className="space-y-1">
              <div className="text-xl font-bold text-[#112a8c]">{shop.shopName}</div>
              {shop.shopSubtitle && (
                <div className="text-xs font-medium text-slate-600">{shop.shopSubtitle}</div>
              )}
              {(shop.phone || shop.address) && (
                <div className="text-[11px] text-slate-500 pt-1 space-y-0.5">
                  {shop.address && <div>{shop.address}</div>}
                  {shop.phone && <div>Tel: {shop.phone}</div>}
                </div>
              )}
            </div>
            <div className="text-right space-y-1 shrink-0">
              <div className="inline-block px-2.5 py-1 rounded bg-[#eef2ff] text-[#1738b5] text-[11px] font-bold tracking-wide uppercase">
                {lang === 'my' ? 'နေ့စဉ် အနှစ်ချုပ် အစီရင်ခံစာ' : 'Daily Summary Report'}
              </div>
              <div className="text-sm font-bold font-mono-num text-slate-900 pt-1">
                {t('selectedPeriod')}: {activePeriodLabel}
              </div>
              <div className="text-[11px] text-slate-500 font-mono-num">
                {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
          </div>

          {/* Key Daily Summary Boxes */}
          <div className="grid grid-cols-3 gap-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-1">
              <div className="text-[11px] font-semibold text-emerald-800 uppercase">
                {t('todayCashIn')}
              </div>
              <div className="text-lg font-bold font-mono-num text-emerald-700">
                {formatMMK(stats.todayCashIn)}
              </div>
              <div className="text-[11px] text-slate-600">
                {stats.todayOrdersCount} {t('orders')} · {t('todaySales')}: {formatMMK(stats.todaySalesTotal)}
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 space-y-1">
              <div className="text-[11px] font-semibold text-amber-800 uppercase">
                {t('todayCashOut')}
              </div>
              <div className="text-lg font-bold font-mono-num text-amber-700">
                {canViewCashOut ? formatMMK(stats.todayCashOut) : '••••••'}
              </div>
              <div className="text-[11px] text-slate-600">
                {canViewCashOut
                  ? `${canViewExpenses ? `${t('expensesCol')}: ${formatMMK(stats.todayExpensesTotal)}` : ''}${
                      canViewExpenses && canViewPurchases ? ' · ' : ''
                    }${canViewPurchases ? `${t('navPurchases')}: ${formatMMK(stats.todayPurchasesPaid)}` : ''}`
                  : lang === 'my'
                  ? 'Admin ခွင့်ပြုချက် လိုအပ်သည်'
                  : 'Restricted'}
              </div>
            </div>

            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 space-y-1">
              <div className="text-[11px] font-semibold text-[#1738b5] uppercase">
                {t('todayNetProfit')}
              </div>
              <div
                className={`text-lg font-bold font-mono-num ${
                  !canViewCostProfit
                    ? 'text-slate-400'
                    : stats.todayNetProfit >= 0
                    ? 'text-emerald-700'
                    : 'text-red-700'
                }`}
              >
                {canViewCostProfit ? formatMMK(stats.todayNetProfit) : '••••••'}
              </div>
              <div className="text-[11px] text-slate-600">
                {canViewCostProfit
                  ? `${t('grossProfit')}: ${formatMMK(stats.todayGrossProfit)} − ${formatMMK(stats.todayExpensesTotal)}`
                  : lang === 'my'
                  ? 'Admin ခွင့်ပြုချက် လိုအပ်သည်'
                  : 'Restricted'}
              </div>
            </div>
          </div>

          {canViewCashOut && (
            <div className="flex items-center justify-between px-4 py-2.5 rounded-lg bg-slate-100 border border-slate-200 text-xs">
              <span className="font-semibold text-slate-700">{t('netCashFlow')}</span>
              <span
                className={`font-bold font-mono-num ${
                  stats.todayNetCashFlow >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {stats.todayNetCashFlow > 0 ? '+' : ''}
                {formatMMK(stats.todayNetCashFlow)}
              </span>
            </div>
          )}

          {/* Today's Sales Ledger */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-800 uppercase tracking-wide">
              {t('todaySales')} ({stats.todaySalesList.length})
            </div>
            <table className="w-full text-xs text-left border border-slate-200 rounded-lg overflow-hidden">
              <thead className="bg-slate-100 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2 font-semibold">{t('voucherNo')}</th>
                  <th className="px-3 py-2 font-semibold">{t('customerName')}</th>
                  <th className="px-3 py-2 font-semibold">{t('paymentMethod')}</th>
                  <th className="px-3 py-2 font-semibold text-right">{t('grandTotal')}</th>
                  <th className="px-3 py-2 font-semibold text-right">{t('paidAmount')}</th>
                  {canViewCostProfit && (
                    <th className="px-3 py-2 font-semibold text-right">{t('profit')}</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {stats.todaySalesList.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canViewCostProfit ? 6 : 5}
                      className="px-3 py-4 text-center text-slate-500"
                    >
                      {lang === 'my' ? 'ယနေ့ အရောင်းစာရင်း မရှိသေးပါ။' : 'No sales recorded today.'}
                    </td>
                  </tr>
                ) : (
                  stats.todaySalesList.slice(0, 20).map((s) => (
                    <tr key={s.id}>
                      <td className="px-3 py-2 font-mono-num font-medium text-slate-900">
                        {s.voucherNo}
                      </td>
                      <td className="px-3 py-2 text-slate-700">
                        {s.customerName || t('walkInCustomer')}
                      </td>
                      <td className="px-3 py-2 uppercase text-slate-600">{s.paymentMethod}</td>
                      <td className="px-3 py-2 text-right font-mono-num text-slate-900">
                        {formatMMK(s.total)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num text-emerald-700">
                        {formatMMK(Math.min(Number(s.paidAmount ?? s.total) || 0, Number(s.total) || 0))}
                      </td>
                      {canViewCostProfit && (
                        <td className="px-3 py-2 text-right font-mono-num text-slate-700">
                          {formatMMK(s.profit)}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Today's Cash-Out Items (Expenses + Purchases) */}
          {canViewCashOut &&
            ((canViewExpenses && stats.todayExpensesList.length > 0) ||
              (canViewPurchases && stats.todayPurchasesList.length > 0)) && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                  {t('todayCashOut')}
                </div>
                <table className="w-full text-xs text-left border border-slate-200 rounded-lg overflow-hidden">
                  <thead className="bg-slate-100 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2 font-semibold">{t('category')}</th>
                      <th className="px-3 py-2 font-semibold">{t('expenseTitle')}</th>
                      <th className="px-3 py-2 font-semibold text-right">{t('amount')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {canViewExpenses &&
                      stats.todayExpensesList.map((e) => (
                        <tr key={e.id}>
                          <td className="px-3 py-2 text-slate-600">{e.category}</td>
                          <td className="px-3 py-2 text-slate-900">{e.title}</td>
                          <td className="px-3 py-2 text-right font-mono-num font-medium text-amber-700">
                            {formatMMK(e.amount)}
                          </td>
                        </tr>
                      ))}
                    {canViewPurchases &&
                      stats.todayPurchasesList
                        .filter((p) => p.paidAmount > 0)
                        .map((p) => (
                          <tr key={p.id}>
                            <td className="px-3 py-2 text-slate-600">{t('navPurchases')}</td>
                            <td className="px-3 py-2 text-slate-900">
                              {p.refNo} · {p.supplierName || '-'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-num font-medium text-amber-700">
                              {formatMMK(p.paidAmount)}
                            </td>
                          </tr>
                        ))}
                  </tbody>
                </table>
              </div>
            )}

          {/* Footer */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
            <span>{shop.receiptFooter || 'Lin Pos System'}</span>
            <span className="font-mono-num">{activePeriodLabel}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
