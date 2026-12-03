import React from 'react';
import { Calendar, CalendarDays, CalendarRange, RotateCcw } from 'lucide-react';
import type { Language } from '../types/pos';
import { useT } from '../i18n/translations';
import { getTodayISO } from '../lib/format';

export type DateFilterMode = 'all' | 'day' | 'month' | 'range';

export interface DateFilterValue {
  mode: DateFilterMode;
  date: string;
  month: string;
  startDate: string;
  endDate: string;
}

export function createDefaultDateFilter(defaultMode: DateFilterMode = 'all'): DateFilterValue {
  const today = getTodayISO();
  return {
    mode: defaultMode,
    date: today,
    month: today.slice(0, 7),
    startDate: `${today.slice(0, 8)}01`,
    endDate: today,
  };
}

export function matchesDateFilter(
  dateStr: string | undefined | null,
  filter: DateFilterValue
): boolean {
  if (filter.mode === 'all') return true;
  const normalized = (dateStr || '').trim().slice(0, 10);
  if (!normalized) return false;

  if (filter.mode === 'day') {
    return !filter.date || normalized === filter.date;
  }
  if (filter.mode === 'month') {
    return !filter.month || normalized.startsWith(filter.month);
  }
  if (filter.mode === 'range') {
    if (filter.startDate && normalized < filter.startDate) return false;
    if (filter.endDate && normalized > filter.endDate) return false;
    return true;
  }
  return true;
}

export function describeDateFilter(filter: DateFilterValue, lang: Language): string {
  if (filter.mode === 'all') {
    return lang === 'my' ? 'အားလုံး' : 'All Time';
  }
  if (filter.mode === 'day') {
    return filter.date || getTodayISO();
  }
  if (filter.mode === 'month') {
    return filter.month || getTodayISO().slice(0, 7);
  }
  const from = filter.startDate || '...';
  const to = filter.endDate || '...';
  return `${from} → ${to}`;
}

interface DateFilterBarProps {
  value: DateFilterValue;
  onChange: (next: DateFilterValue) => void;
  lang: Language;
  resultCount?: number;
  totalCount?: number;
  compact?: boolean;
  className?: string;
}

export const DateFilterBar: React.FC<DateFilterBarProps> = ({
  value,
  onChange,
  lang,
  resultCount,
  totalCount,
  compact = false,
  className = '',
}) => {
  const t = useT(lang);
  const today = getTodayISO();
  const currentMonth = today.slice(0, 7);

  const modes: {
    id: DateFilterMode;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'all', label: t('filterAll'), Icon: Calendar },
    { id: 'day', label: t('filterByDate'), Icon: Calendar },
    { id: 'month', label: t('filterByMonth'), Icon: CalendarDays },
    { id: 'range', label: t('filterByRange'), Icon: CalendarRange },
  ];

  const handleModeChange = (mode: DateFilterMode) => {
    onChange({
      ...value,
      mode,
      date: value.date || today,
      month: value.month || currentMonth,
      startDate: value.startDate || `${currentMonth}-01`,
      endDate: value.endDate || today,
    });
  };

  const containerClasses = compact
    ? 'flex flex-wrap items-center justify-between gap-2'
    : 'bg-white dark:bg-titanium-900 border border-titanium-200/90 dark:border-titanium-800 rounded-xl px-4 py-2.5 shadow-xs flex flex-wrap items-center justify-between gap-2.5';

  return (
    <div className={`${containerClasses} ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        {/* Segmented Mode Selector */}
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-titanium-100 dark:bg-titanium-800 rounded-lg">
          {modes.map(({ id, label, Icon }) => {
            const active = value.mode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleModeChange(id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-titanium-900 text-burgundy-800 dark:text-burgundy-200 shadow-xs font-semibold'
                    : 'text-titanium-600 dark:text-titanium-300 hover:text-titanium-900 dark:hover:text-titanium-50'
                }`}
              >
                {id !== 'all' && <Icon className="w-3.5 h-3.5 shrink-0 opacity-80" />}
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Contextual Date / Month / Range Inputs */}
        {value.mode === 'day' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="date"
              value={value.date}
              onChange={(e) => onChange({ ...value, date: e.target.value })}
              aria-label={t('filterByDate')}
              className="px-2.5 py-1.5 text-xs font-mono-num bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-600"
            />
            {value.date !== today && (
              <button
                type="button"
                onClick={() => onChange({ ...value, date: today })}
                className="px-2.5 py-1.5 text-xs font-medium text-burgundy-700 dark:text-burgundy-300 bg-burgundy-50 hover:bg-burgundy-100 dark:bg-burgundy-950/60 dark:hover:bg-burgundy-900/60 border border-burgundy-200/70 dark:border-burgundy-800/70 rounded-lg whitespace-nowrap transition-colors"
              >
                {t('todayLabel')}
              </button>
            )}
          </div>
        )}

        {value.mode === 'month' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="month"
              value={value.month}
              onChange={(e) => onChange({ ...value, month: e.target.value })}
              aria-label={t('filterByMonth')}
              className="px-2.5 py-1.5 text-xs font-mono-num bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-600"
            />
            {value.month !== currentMonth && (
              <button
                type="button"
                onClick={() => onChange({ ...value, month: currentMonth })}
                className="px-2.5 py-1.5 text-xs font-medium text-burgundy-700 dark:text-burgundy-300 bg-burgundy-50 hover:bg-burgundy-100 dark:bg-burgundy-950/60 dark:hover:bg-burgundy-900/60 border border-burgundy-200/70 dark:border-burgundy-800/70 rounded-lg whitespace-nowrap transition-colors"
              >
                {t('thisMonthLabel')}
              </button>
            )}
          </div>
        )}

        {value.mode === 'range' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="date"
              value={value.startDate}
              onChange={(e) => onChange({ ...value, startDate: e.target.value })}
              aria-label={t('fromDateLabel')}
              className="px-2.5 py-1.5 text-xs font-mono-num bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-600"
            />
            <span className="text-xs text-titanium-400">→</span>
            <input
              type="date"
              value={value.endDate}
              onChange={(e) => onChange({ ...value, endDate: e.target.value })}
              aria-label={t('toDateLabel')}
              className="px-2.5 py-1.5 text-xs font-mono-num bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-600"
            />
          </div>
        )}

        {value.mode !== 'all' && (
          <button
            type="button"
            onClick={() => handleModeChange('all')}
            title={t('clearFilter')}
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-titanium-500 hover:text-titanium-900 dark:text-titanium-400 dark:hover:text-titanium-100 rounded-lg hover:bg-titanium-100 dark:hover:bg-titanium-800 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            <span>{t('clearFilter')}</span>
          </button>
        )}
      </div>

      {typeof resultCount === 'number' && (
        <div className="text-xs font-mono-num text-titanium-500 dark:text-titanium-400 whitespace-nowrap">
          {typeof totalCount === 'number' && totalCount !== resultCount
            ? `${resultCount} / ${totalCount} ${t('filteredRecords')}`
            : `${resultCount} ${t('filteredRecords')}`}
        </div>
      )}
    </div>
  );
};
