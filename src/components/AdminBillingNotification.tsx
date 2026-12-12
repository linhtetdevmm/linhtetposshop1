import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, BellRing, CheckCircle2, CreditCard } from 'lucide-react';
import type { BillingOrderRecord } from '../lib/billingPackages';
import type { Language } from '../types/pos';

interface AdminBillingNotificationProps {
  orders: BillingOrderRecord[];
  lang: Language;
  onOpenBillingOrders: () => void;
}

export const AdminBillingNotification: React.FC<AdminBillingNotificationProps> = ({
  orders,
  lang,
  onOpenBillingOrders,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const count = orders.length;
  const hasPending = count > 0;
  const titleText = hasPending
    ? lang === 'my'
      ? `သက်တမ်းတိုး / အဝယ်တောင်းဆိုမှု ${count} ခု`
      : `${count} pending renewal / billing order${count === 1 ? '' : 's'}`
    : lang === 'my'
    ? 'သက်တမ်းတိုး သတိပေးချက် မရှိသေးပါ'
    : 'No pending renewal orders';

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={titleText}
        title={titleText}
        className={`relative h-9 inline-flex items-center justify-center gap-1.5 px-2.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
          hasPending
            ? 'border-amber-300 dark:border-amber-800 bg-amber-50 hover:bg-amber-100/80 dark:bg-amber-950/45 dark:hover:bg-amber-950/70 text-amber-900 dark:text-amber-200'
            : 'border-titanium-200 dark:border-titanium-700 bg-white dark:bg-titanium-900 hover:bg-titanium-50 dark:hover:bg-titanium-800 text-titanium-600 dark:text-titanium-300'
        }`}
      >
        <BellRing className="w-4 h-4 shrink-0" />
        {hasPending && (
          <span className="font-mono-num text-[11px] font-bold leading-none">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 max-w-[calc(100vw-2rem)] bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-xl shadow-lg p-4 z-50 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-titanium-100 dark:border-titanium-800">
            <div className="flex items-center gap-2 min-w-0">
              <CreditCard
                className={`w-4 h-4 shrink-0 ${
                  hasPending
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              />
              <span className="text-xs font-semibold text-titanium-900 dark:text-titanium-50 truncate">
                {lang === 'my'
                  ? 'သက်တမ်းတိုး / ဝယ်ယူမှု Noti များ'
                  : 'Renewal & Billing Alerts'}
              </span>
            </div>
            <span className="text-[11px] font-mono-num text-titanium-500 dark:text-titanium-400 shrink-0">
              {count} {lang === 'my' ? 'ခု' : 'pending'}
            </span>
          </div>

          {count === 0 ? (
            <div className="py-5 px-3 text-center space-y-1.5">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <p className="text-xs text-titanium-500 dark:text-titanium-400">
                {lang === 'my'
                  ? 'စစ်ဆေးရန်ကျန်သော သက်တမ်းတိုး/အဝယ် အော်ဒါ မရှိသေးပါ။'
                  : 'All customer billing & renewal orders are cleared.'}
              </p>
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto divide-y divide-titanium-100 dark:divide-titanium-800 -mx-1 px-1">
              {orders.slice(0, 8).map((ord) => {
                const isRenewal = Boolean(ord.currentPassCode);
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenBillingOrders();
                    }}
                    className="w-full py-2.5 px-1.5 flex items-start justify-between gap-3 text-left hover:bg-titanium-50 dark:hover:bg-titanium-800/60 rounded-lg transition-colors"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-semibold text-titanium-900 dark:text-titanium-50 truncate">
                        {ord.customerName || ord.customerEmail || ord.customerPhone || 'Customer'}
                      </div>
                      <div className="text-[11px] text-titanium-500 dark:text-titanium-400 truncate">
                        {isRenewal
                          ? lang === 'my'
                            ? `သက်တမ်းတိုး (${ord.currentPassCode})`
                            : `Renewal (${ord.currentPassCode})`
                          : lang === 'my'
                          ? 'ဝယ်ယူမှုအသစ်'
                          : 'New Purchase'}{' '}
                        · {ord.paymentMethod.toUpperCase()}
                        {ord.transactionRef && ord.paymentMethod !== 'free_trial'
                          ? ` · Tx ${ord.transactionRef}`
                          : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-0.5">
                      <div className="text-xs font-bold font-mono-num text-burgundy-700 dark:text-burgundy-300">
                        {ord.amountMmk === 0
                          ? 'FREE'
                          : `${ord.amountMmk.toLocaleString('en-US')} mmk`}
                      </div>
                      <div className="text-[11px] font-mono-num text-titanium-500 dark:text-titanium-400">
                        +{ord.durationDays} {lang === 'my' ? 'ရက်' : 'd'}
                      </div>
                    </div>
                  </button>
                );
              })}
              {count > 8 && (
                <div className="py-2 text-center text-[11px] text-titanium-500 dark:text-titanium-400">
                  {lang === 'my'
                    ? `နောက်ထပ် ${count - 8} ခု ကျန်ရှိသေးသည်`
                    : `+${count - 8} more orders`}
                </div>
              )}
            </div>
          )}

          <div className="pt-2 border-t border-titanium-100 dark:border-titanium-800">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenBillingOrders();
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 rounded-lg transition-colors whitespace-nowrap"
            >
              {lang === 'my'
                ? 'Billing & QR Orders တွင် ဖွင့်စစ်မည်'
                : 'Review in Billing & QR Orders'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
