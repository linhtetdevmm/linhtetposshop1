import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { usePos } from '../../context/PosContext';
import { useT } from '../../i18n/translations';
import { exportToCsv, formatMMK, getTodayISO } from '../../lib/format';
import {
  DateFilterBar,
  createDefaultDateFilter,
  matchesDateFilter,
  type DateFilterValue,
} from '../DateFilterBar';

interface SummaryRow {
  period: string;
  orders: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
}

export const ReportsView: React.FC = () => {
  const { sales, expenses, shop, lang, darkMode, showToast, effectivePermissions } = usePos();
  const t = useT(lang);

  const canViewCostProfit = effectivePermissions.viewCostAndProfit;
  const canViewExpenses = effectivePermissions.viewExpenses || canViewCostProfit;

  const [mode, setMode] = useState<'daily' | 'monthly' | 'yearly'>('monthly');
  const [dateFilter, setDateFilter] = useState<DateFilterValue>(() =>
    createDefaultDateFilter('all')
  );

  const filteredSales = useMemo(
    () => sales.filter((s) => matchesDateFilter(s.date, dateFilter)),
    [sales, dateFilter]
  );

  const filteredExpenses = useMemo(
    () => expenses.filter((e) => matchesDateFilter(e.date, dateFilter)),
    [expenses, dateFilter]
  );

  const summaryRows = useMemo<SummaryRow[]>(() => {
    const map = new Map<string, SummaryRow>();
    const keyLen = mode === 'daily' ? 10 : mode === 'monthly' ? 7 : 4;

    for (const s of filteredSales) {
      const period = s.date.slice(0, keyLen);
      const row = map.get(period) || {
        period,
        orders: 0,
        revenue: 0,
        cogs: 0,
        grossProfit: 0,
        expenses: 0,
        netProfit: 0,
      };
      row.orders += 1;
      row.revenue += s.total;
      row.cogs += s.totalCost;
      row.grossProfit += s.profit;
      map.set(period, row);
    }

    for (const e of filteredExpenses) {
      const period = e.date.slice(0, keyLen);
      const row = map.get(period) || {
        period,
        orders: 0,
        revenue: 0,
        cogs: 0,
        grossProfit: 0,
        expenses: 0,
        netProfit: 0,
      };
      row.expenses += e.amount;
      map.set(period, row);
    }

    return Array.from(map.values())
      .map((r) => ({ ...r, netProfit: r.grossProfit - r.expenses }))
      .sort((a, b) => b.period.localeCompare(a.period));
  }, [filteredSales, filteredExpenses, mode]);

  const totals = useMemo(
    () =>
      summaryRows.reduce(
        (acc, r) => ({
          orders: acc.orders + r.orders,
          revenue: acc.revenue + r.revenue,
          cogs: acc.cogs + r.cogs,
          grossProfit: acc.grossProfit + r.grossProfit,
          expenses: acc.expenses + r.expenses,
          netProfit: acc.netProfit + r.netProfit,
        }),
        { orders: 0, revenue: 0, cogs: 0, grossProfit: 0, expenses: 0, netProfit: 0 }
      ),
    [summaryRows]
  );

  const handleExportSummaryCsv = () => {
    const headers = [
      t('period'),
      t('orderCount'),
      `${t('revenue')} (MMK)`,
      ...(canViewCostProfit ? [`${t('cogs')} (MMK)`, `${t('grossProfit')} (MMK)`] : []),
      ...(canViewExpenses ? [`${t('expensesCol')} (MMK)`] : []),
      ...(canViewCostProfit ? [`${t('netProfitCol')} (MMK)`] : []),
    ];
    const rows = summaryRows.map((r) => [
      r.period,
      r.orders,
      r.revenue,
      ...(canViewCostProfit ? [r.cogs, r.grossProfit] : []),
      ...(canViewExpenses ? [r.expenses] : []),
      ...(canViewCostProfit ? [r.netProfit] : []),
    ]);
    rows.push([
      'TOTAL',
      totals.orders,
      totals.revenue,
      ...(canViewCostProfit ? [totals.cogs, totals.grossProfit] : []),
      ...(canViewExpenses ? [totals.expenses] : []),
      ...(canViewCostProfit ? [totals.netProfit] : []),
    ]);
    const cleanShop = shop.shopName.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'Shop';
    const modeLabel = mode === 'daily' ? 'Daily' : mode === 'monthly' ? 'Monthly' : 'Yearly';
    const modeLabelMy = mode === 'daily' ? 'နေ့စဉ်' : mode === 'monthly' ? 'လချုပ်' : 'နှစ်ချုပ်';
    exportToCsv(
      `${cleanShop}_${modeLabel}_Report_${getTodayISO()}.csv`,
      headers,
      rows
    );
    showToast(
      lang === 'my'
        ? `${modeLabelMy} CSV ဖိုင် ဒေါင်းလုဒ်လုပ်ပြီးပါပြီ။`
        : 'Summary CSV exported.'
    );
  };

  const handleExportSalesDetailCsv = () => {
    const headers = [
      t('voucherNo'),
      t('date'),
      t('customerName'),
      t('customerPhone'),
      t('paymentMethod'),
      t('itemCol'),
      `${t('subtotal')} (MMK)`,
      `${t('discount')} (MMK)`,
      `${t('grandTotal')} (MMK)`,
      t('paidAmount'),
      ...(canViewCostProfit ? [`${t('cogs')} (MMK)`, `${t('profit')} (MMK)`] : []),
    ];
    const rows = filteredSales.map((s) => [
      s.voucherNo,
      s.date,
      s.customerName || 'Walk-in',
      s.customerPhone || '',
      s.paymentMethod,
      s.items.map((i) => `${i.name} x${i.qty}`).join(' | '),
      s.subtotal,
      s.discount,
      s.total,
      s.paidAmount,
      ...(canViewCostProfit ? [s.totalCost, s.profit] : []),
    ]);
    const cleanShop = shop.shopName.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'Shop';
    exportToCsv(`${cleanShop}_Sales_Accounting_${getTodayISO()}.csv`, headers, rows);
    showToast(
      lang === 'my'
        ? `အရောင်းစာရင်း (${filteredSales.length} ခု) CSV ဖိုင် ဒေါင်းလုဒ်လုပ်ပြီးပါပြီ။`
        : `Exported ${filteredSales.length} sales records to CSV.`
    );
  };

  const chartData = useMemo(() => [...summaryRows].reverse(), [summaryRows]);

  return (
    <div className="space-y-6 pb-20">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-titanium-200/70 dark:bg-titanium-800 rounded-lg">
          <button
            onClick={() => setMode('daily')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'daily'
                ? 'bg-white dark:bg-titanium-900 text-burgundy-800 dark:text-burgundy-200 shadow-xs'
                : 'text-titanium-600 dark:text-titanium-400 hover:text-titanium-900 dark:hover:text-titanium-50'
            }`}
          >
            {t('dailySummaryReport')}
          </button>
          <button
            onClick={() => setMode('monthly')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'monthly'
                ? 'bg-white dark:bg-titanium-900 text-burgundy-800 dark:text-burgundy-200 shadow-xs'
                : 'text-titanium-600 dark:text-titanium-400 hover:text-titanium-900 dark:hover:text-titanium-50'
            }`}
          >
            {t('monthlySummary')}
          </button>
          <button
            onClick={() => setMode('yearly')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'yearly'
                ? 'bg-white dark:bg-titanium-900 text-burgundy-800 dark:text-burgundy-200 shadow-xs'
                : 'text-titanium-600 dark:text-titanium-400 hover:text-titanium-900 dark:hover:text-titanium-50'
            }`}
          >
            {t('yearlySummary')}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExportSummaryCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 rounded-lg whitespace-nowrap transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            {mode === 'daily'
              ? t('exportDailyCsv')
              : mode === 'monthly'
              ? t('exportMonthlyCsv')
              : t('exportYearlyCsv')}
          </button>
          <button
            onClick={handleExportSalesDetailCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-titanium-700 dark:text-titanium-200 bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 hover:bg-titanium-50 dark:hover:bg-titanium-800 rounded-lg whitespace-nowrap transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            {t('exportSalesCsv')}
          </button>
        </div>
      </div>

      {/* Data Filter Bar */}
      <DateFilterBar
        value={dateFilter}
        onChange={setDateFilter}
        lang={lang}
        resultCount={filteredSales.length}
        totalCount={sales.length}
      />

      {/* Chart */}
      <div className="bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-titanium-900 dark:text-titanium-50">
            {mode === 'daily'
              ? t('dailySummaryReport')
              : mode === 'monthly'
              ? t('monthlySummary')
              : t('yearlySummary')}
          </h3>
          <span className="text-xs font-mono-num text-titanium-500 dark:text-titanium-400">MMK (Ks)</span>
        </div>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={darkMode ? '#1b253b' : '#dce3ef'}
              />
              <XAxis
                dataKey="period"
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
              <Bar dataKey="revenue" name={t('revenue')} fill={darkMode ? '#5c8eff' : '#1738b5'} radius={[4, 4, 0, 0]} maxBarSize={36} />
              {canViewCostProfit && (
                <Bar dataKey="netProfit" name={t('netProfitCol')} fill={darkMode ? '#4ade80' : '#2f7d4e'} radius={[4, 4, 0, 0]} maxBarSize={36} />
              )}
              {canViewExpenses && (
                <Bar dataKey="expenses" name={t('expensesCol')} fill={darkMode ? '#fb923c' : '#d95d24'} radius={[4, 4, 0, 0]} maxBarSize={36} />
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Summary Ledger Table */}
      <div className="bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-titanium-50 dark:bg-titanium-950/60 text-xs text-titanium-500 dark:text-titanium-400 border-b border-titanium-200 dark:border-titanium-800">
              <tr>
                <th className="px-5 py-3 font-medium">{t('period')}</th>
                <th className="px-4 py-3 font-medium text-right">{t('orderCount')}</th>
                <th className="px-4 py-3 font-medium text-right">{t('revenue')}</th>
                {canViewCostProfit && (
                  <>
                    <th className="px-4 py-3 font-medium text-right">{t('cogs')}</th>
                    <th className="px-4 py-3 font-medium text-right">{t('grossProfit')}</th>
                  </>
                )}
                {canViewExpenses && (
                  <th className="px-4 py-3 font-medium text-right">{t('expensesCol')}</th>
                )}
                {canViewCostProfit && (
                  <th className="px-5 py-3 font-medium text-right">{t('netProfitCol')}</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-titanium-100 dark:divide-titanium-800">
              {summaryRows.map((row) => (
                <tr key={row.period} className="hover:bg-titanium-50/70 dark:hover:bg-titanium-800/40">
                  <td className="px-5 py-3 font-mono-num font-semibold text-titanium-900 dark:text-titanium-50">
                    {row.period}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-num text-titanium-600 dark:text-titanium-400">
                    {row.orders}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-num font-medium text-titanium-900 dark:text-titanium-50">
                    {formatMMK(row.revenue)}
                  </td>
                  {canViewCostProfit && (
                    <>
                      <td className="px-4 py-3 text-right font-mono-num text-titanium-500 dark:text-titanium-400">
                        {formatMMK(row.cogs)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-burgundy-700 dark:text-burgundy-300">
                        {formatMMK(row.grossProfit)}
                      </td>
                    </>
                  )}
                  {canViewExpenses && (
                    <td className="px-4 py-3 text-right font-mono-num text-amber-700 dark:text-amber-400">
                      {formatMMK(row.expenses)}
                    </td>
                  )}
                  {canViewCostProfit && (
                    <td
                      className={`px-5 py-3 text-right font-mono-num font-bold ${
                        row.netProfit >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {formatMMK(row.netProfit)}
                    </td>
                  )}
                </tr>
              ))}
              {summaryRows.length > 0 && (
                <tr className="bg-titanium-50 dark:bg-titanium-950/60 font-bold border-t border-titanium-200 dark:border-titanium-800 text-titanium-900 dark:text-titanium-50">
                  <td className="px-5 py-3">TOTAL</td>
                  <td className="px-4 py-3 text-right font-mono-num">{totals.orders}</td>
                  <td className="px-4 py-3 text-right font-mono-num">{formatMMK(totals.revenue)}</td>
                  {canViewCostProfit && (
                    <>
                      <td className="px-4 py-3 text-right font-mono-num">{formatMMK(totals.cogs)}</td>
                      <td className="px-4 py-3 text-right font-mono-num text-burgundy-700 dark:text-burgundy-300">
                        {formatMMK(totals.grossProfit)}
                      </td>
                    </>
                  )}
                  {canViewExpenses && (
                    <td className="px-4 py-3 text-right font-mono-num text-amber-700 dark:text-amber-400">
                      {formatMMK(totals.expenses)}
                    </td>
                  )}
                  {canViewCostProfit && (
                    <td className="px-5 py-3 text-right font-mono-num text-emerald-700 dark:text-emerald-400">
                      {formatMMK(totals.netProfit)}
                    </td>
                  )}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* One-Click Accounting 'Download CSV' Floating Action Button */}
      <button
        type="button"
        onClick={handleExportSalesDetailCsv}
        title={
          lang === 'my'
            ? 'စာရင်းကိုင်အတွက် အရောင်းဒေတာ CSV ဖိုင် ဒေါင်းလုဒ်လုပ်မည်'
            : 'Download sales accounting CSV'
        }
        aria-label="Download CSV"
        className="fixed bottom-6 right-6 z-40 inline-flex items-center gap-2 px-5 py-3 text-xs sm:text-sm font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 rounded-xl shadow-lg hover:shadow-xl active:scale-95 transition-all"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Download CSV</span>
      </button>
    </div>
  );
};
