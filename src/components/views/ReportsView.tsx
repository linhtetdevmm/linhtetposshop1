import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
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
import {
  exportToCsv,
  exportToExcelSpreadsheet,
  formatMMK,
  getTodayISO,
  type ExcelExportColumn,
} from '../../lib/format';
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

  const buildSummaryDataset = () => {
    const columns: ExcelExportColumn[] = [
      { header: lang === 'my' ? 'စဉ်' : 'No.', widthPx: 55, align: 'center', type: 'number' },
      { header: t('period'), widthPx: 120, align: 'left', type: 'text' },
      { header: t('orderCount'), widthPx: 110, align: 'right', type: 'number' },
      { header: `${t('revenue')} (MMK)`, widthPx: 145, align: 'right', type: 'number' },
      ...(canViewCostProfit
        ? [
            { header: `${t('cogs')} (MMK)`, widthPx: 145, align: 'right' as const, type: 'number' as const },
            { header: `${t('grossProfit')} (MMK)`, widthPx: 145, align: 'right' as const, type: 'number' as const },
          ]
        : []),
      ...(canViewExpenses
        ? [{ header: `${t('expensesCol')} (MMK)`, widthPx: 145, align: 'right' as const, type: 'number' as const }]
        : []),
      ...(canViewCostProfit
        ? [{ header: `${t('netProfitCol')} (MMK)`, widthPx: 150, align: 'right' as const, type: 'number' as const }]
        : []),
    ];

    const rows: (string | number)[][] = summaryRows.map((r, idx) => [
      idx + 1,
      r.period,
      r.orders,
      Math.round(r.revenue),
      ...(canViewCostProfit ? [Math.round(r.cogs), Math.round(r.grossProfit)] : []),
      ...(canViewExpenses ? [Math.round(r.expenses)] : []),
      ...(canViewCostProfit ? [Math.round(r.netProfit)] : []),
    ]);

    rows.push([
      '',
      lang === 'my' ? 'စုစုပေါင်း (TOTAL)' : 'TOTAL',
      totals.orders,
      Math.round(totals.revenue),
      ...(canViewCostProfit ? [Math.round(totals.cogs), Math.round(totals.grossProfit)] : []),
      ...(canViewExpenses ? [Math.round(totals.expenses)] : []),
      ...(canViewCostProfit ? [Math.round(totals.netProfit)] : []),
    ]);

    return { columns, rows };
  };

  const handleExportSummaryCsv = () => {
    const { columns, rows } = buildSummaryDataset();
    const cleanShop = shop.shopName.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'Shop';
    const modeLabel = mode === 'daily' ? 'Daily' : mode === 'monthly' ? 'Monthly' : 'Yearly';
    const modeLabelMy = mode === 'daily' ? 'နေ့စဉ်' : mode === 'monthly' ? 'လချုပ်' : 'နှစ်ချုပ်';
    exportToCsv(
      `${cleanShop}_${modeLabel}_Report_${getTodayISO()}.csv`,
      columns.map((c) => c.header),
      rows
    );
    showToast(
      lang === 'my'
        ? `${modeLabelMy} CSV ဖိုင် ဒေါင်းလုဒ်လုပ်ပြီးပါပြီ။`
        : 'Summary CSV exported.'
    );
  };

  const handleExportSummaryExcel = () => {
    const { columns, rows } = buildSummaryDataset();
    const cleanShop = shop.shopName.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'Shop';
    const modeLabel = mode === 'daily' ? 'Daily' : mode === 'monthly' ? 'Monthly' : 'Yearly';
    const modeTitle =
      mode === 'daily'
        ? t('dailySummaryReport')
        : mode === 'monthly'
        ? t('monthlySummary')
        : t('yearlySummary');
    exportToExcelSpreadsheet({
      filename: `${cleanShop}_${modeLabel}_Report_${getTodayISO()}.xls`,
      sheetName: `${modeLabel} Report`,
      title: `${shop.shopName} — ${modeTitle}`,
      subtitle: `${lang === 'my' ? 'ထုတ်ယူသည့်ရက်စွဲ' : 'Exported'}: ${getTodayISO()}`,
      columns,
      rows,
      hasTotalRow: true,
    });
    showToast(
      lang === 'my' ? 'Excel (.xls) ဖိုင် ဒေါင်းလုဒ်လုပ်ပြီးပါပြီ။' : 'Excel report exported.'
    );
  };

  const formatPaymentLabel = (pm: string): string => {
    if (pm === 'kbzpay') return 'KBZPay';
    if (pm === 'wavepay') return 'WavePay';
    if (pm === 'credit') return lang === 'my' ? 'အကြွေး (Credit)' : 'Credit';
    return lang === 'my' ? 'ငွေသား (Cash)' : 'Cash';
  };

  const buildSalesDetailDataset = () => {
    const columns: ExcelExportColumn[] = [
      { header: lang === 'my' ? 'စဉ်' : 'No.', widthPx: 55, align: 'center', type: 'number' },
      { header: t('voucherNo'), widthPx: 145, align: 'left', type: 'text' },
      { header: t('date'), widthPx: 110, align: 'center', type: 'text' },
      { header: t('customerName'), widthPx: 140, align: 'left', type: 'text' },
      { header: t('customerPhone'), widthPx: 120, align: 'left', type: 'text' },
      { header: t('paymentMethod'), widthPx: 120, align: 'center', type: 'text' },
      { header: lang === 'my' ? 'အရေအတွက်' : 'Qty', widthPx: 80, align: 'right', type: 'number' },
      { header: t('itemCol'), widthPx: 260, align: 'left', type: 'text' },
      { header: `${t('subtotal')} (MMK)`, widthPx: 135, align: 'right', type: 'number' },
      { header: `${t('discount')} (MMK)`, widthPx: 125, align: 'right', type: 'number' },
      { header: `${t('grandTotal')} (MMK)`, widthPx: 140, align: 'right', type: 'number' },
      { header: `${t('paidAmount')} (MMK)`, widthPx: 140, align: 'right', type: 'number' },
      {
        header: lang === 'my' ? 'လက်ကျန်ငွေ (MMK)' : 'Balance Due (MMK)',
        widthPx: 140,
        align: 'right',
        type: 'number',
      },
      ...(canViewCostProfit
        ? [
            { header: `${t('cogs')} (MMK)`, widthPx: 135, align: 'right' as const, type: 'number' as const },
            { header: `${t('profit')} (MMK)`, widthPx: 135, align: 'right' as const, type: 'number' as const },
          ]
        : []),
      { header: t('note'), widthPx: 160, align: 'left', type: 'text' },
    ];

    let sumQty = 0;
    let sumSubtotal = 0;
    let sumDiscount = 0;
    let sumTotal = 0;
    let sumPaid = 0;
    let sumBalance = 0;
    let sumCogs = 0;
    let sumProfit = 0;

    const sorted = [...filteredSales].sort((a, b) => b.date.localeCompare(a.date));
    const rows: (string | number)[][] = sorted.map((s, idx) => {
      const qtyTotal = s.items.reduce((acc, it) => acc + (Number(it.qty) || 0), 0);
      const balance = Math.max(0, Math.round(s.total - s.paidAmount));
      sumQty += qtyTotal;
      sumSubtotal += Math.round(s.subtotal);
      sumDiscount += Math.round(s.discount);
      sumTotal += Math.round(s.total);
      sumPaid += Math.round(s.paidAmount);
      sumBalance += balance;
      sumCogs += Math.round(s.totalCost);
      sumProfit += Math.round(s.profit);

      return [
        idx + 1,
        s.voucherNo,
        s.date,
        s.customerName || (lang === 'my' ? 'လက်လီဝယ်သူ' : 'Walk-in'),
        s.customerPhone || '',
        formatPaymentLabel(s.paymentMethod),
        qtyTotal,
        s.items.map((i) => `${i.name} (x${i.qty})`).join(' / '),
        Math.round(s.subtotal),
        Math.round(s.discount),
        Math.round(s.total),
        Math.round(s.paidAmount),
        balance,
        ...(canViewCostProfit ? [Math.round(s.totalCost), Math.round(s.profit)] : []),
        s.note || '',
      ];
    });

    if (rows.length > 0) {
      rows.push([
        '',
        lang === 'my' ? 'စုစုပေါင်း (TOTAL)' : 'TOTAL',
        '',
        '',
        '',
        '',
        sumQty,
        `${sorted.length} ${lang === 'my' ? 'ဘောင်ချာ' : 'vouchers'}`,
        sumSubtotal,
        sumDiscount,
        sumTotal,
        sumPaid,
        sumBalance,
        ...(canViewCostProfit ? [sumCogs, sumProfit] : []),
        '',
      ]);
    }

    return { columns, rows, count: sorted.length };
  };

  const handleExportSalesDetailCsv = () => {
    const { columns, rows, count } = buildSalesDetailDataset();
    const cleanShop = shop.shopName.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'Shop';
    exportToCsv(
      `${cleanShop}_Sales_Accounting_${getTodayISO()}.csv`,
      columns.map((c) => c.header),
      rows
    );
    showToast(
      lang === 'my'
        ? `အရောင်းစာရင်း (${count} ခု) CSV ဖိုင် ဒေါင်းလုဒ်လုပ်ပြီးပါပြီ။`
        : `Exported ${count} sales records to CSV.`
    );
  };

  const handleExportSalesDetailExcel = () => {
    const { columns, rows, count } = buildSalesDetailDataset();
    const cleanShop = shop.shopName.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'Shop';
    exportToExcelSpreadsheet({
      filename: `${cleanShop}_Sales_Accounting_${getTodayISO()}.xls`,
      sheetName: 'Sales Accounting',
      title: `${shop.shopName} — ${lang === 'my' ? 'အရောင်းအသေးစိတ် စာရင်းချုပ်' : 'Detailed Sales Accounting'}`,
      subtitle: `${lang === 'my' ? 'စုစုပေါင်း ဘောင်ချာ' : 'Vouchers'}: ${count} · ${lang === 'my' ? 'ထုတ်ယူသည့်ရက်စွဲ' : 'Exported'}: ${getTodayISO()}`,
      columns,
      rows,
      hasTotalRow: rows.length > 0,
    });
    showToast(
      lang === 'my'
        ? `အရောင်းစာရင်း (${count} ခု) Excel ဖိုင် ဒေါင်းလုဒ်လုပ်ပြီးပါပြီ။`
        : `Exported ${count} sales records to Excel.`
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
            onClick={handleExportSummaryExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-lg whitespace-nowrap transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {lang === 'my' ? 'Excel (.xls) ထုတ်မည်' : 'Export Excel (.xls)'}
          </button>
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
            onClick={handleExportSalesDetailExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg whitespace-nowrap transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {lang === 'my' ? 'အရောင်းအသေးစိတ် Excel' : 'Detailed Sales Excel'}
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
