import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  CreditCard,
  Download,
  ImagePlus,
  KeyRound,
  LayoutGrid,
  Phone,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import {
  formatExpiryDateTime,
  formatRemainingDetailed,
  normalizePassCode,
} from '../lib/accessControl';
import {
  DEFAULT_BILLING_PAYMENT_CONFIG,
  LIN_POS_PACKAGES,
  type BillingOrderRecord,
  type BillingPaymentConfig,
  type BillingPaymentMethod,
} from '../lib/billingPackages';
import {
  fetchBillingPaymentConfig,
  fetchMyBillingOrders,
  submitBillingOrder,
  subscribeBillingPaymentConfig,
} from '../lib/billingService';
import { compressProductImageFile } from '../lib/imageUtils';
import { downloadQrImage } from '../lib/qrCode';
import { PricingTable, type PricingPlan } from './ui/pricing-table';
import { VitraPricing, type VitraPlan } from './ui/vitra-glass-pricing';

interface BillingModalProps {
  open: boolean;
  onClose: () => void;
}

export const BillingModal: React.FC<BillingModalProps> = ({ open, onClose }) => {
  const {
    lang,
    user,
    isAdmin,
    shop,
    accessStatus,
    activeLicense,
    activePass,
    subscriptionExpiry,
    isSubscriptionExpired,
    supabaseAuthReady,
    redeemAccessPass,
    loginWithPassLink,
    refreshSubscriptionStatus,
    showToast,
  } = usePos();

  const [selectedPkgId, setSelectedPkgId] = useState<string>('pkg_3m_15d');
  const [pricingView, setPricingView] = useState<'table' | 'glass'>('table');
  const [paymentMethod, setPaymentMethod] = useState<'kbzpay' | 'wavepay'>('kbzpay');
  const [paymentConfig, setPaymentConfig] = useState<BillingPaymentConfig>(
    DEFAULT_BILLING_PAYMENT_CONFIG
  );

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [transactionRef, setTransactionRef] = useState('');
  const [screenshotUrl, setScreenshotUrl] = useState('');
  const [screenshotBusy, setScreenshotBusy] = useState(false);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [submittedOrder, setSubmittedOrder] = useState<BillingOrderRecord | null>(null);
  const [myOrders, setMyOrders] = useState<BillingOrderRecord[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [passInput, setPassInput] = useState('');
  const [passBusy, setPassBusy] = useState(false);
  const [passError, setPassError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const checkoutPanelRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setCustomerName((prev) => prev || shop.shopName || user?.displayName || '');
    setCustomerPhone((prev) => prev || shop.phone || '');
    setCustomerEmail((prev) => prev || user?.email || '');

    let active = true;
    const unsubscribeConfig = subscribeBillingPaymentConfig((cfg) => {
      if (active) setPaymentConfig(cfg);
    });
    void fetchMyBillingOrders(user?.uid, user?.provider).then((orders) => {
      if (active) setMyOrders(orders);
    });
    return () => {
      active = false;
      unsubscribeConfig();
    };
  }, [open, shop.shopName, shop.phone, user?.displayName, user?.email, user?.uid, user?.provider]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const hasPurchasedBefore =
    !isAdmin && Boolean(activeLicense || activePass || subscriptionExpiry);

  const visiblePackages = useMemo(
    () =>
      hasPurchasedBefore
        ? LIN_POS_PACKAGES.filter((pkg) => !pkg.isTrial)
        : LIN_POS_PACKAGES,
    [hasPurchasedBefore]
  );

  const vitraPlans = useMemo<VitraPlan[]>(() => {
    return visiblePackages.map((pkg) => ({
      id: pkg.id,
      name: lang === 'my' ? pkg.titleMy : pkg.titleEn,
      badge: lang === 'my' ? pkg.bonusLabelMy : pkg.bonusLabelEn,
      description: lang === 'my' ? pkg.baseLabelMy : pkg.baseLabelEn,
      periodLabel: pkg.isTrial
        ? lang === 'my'
          ? '/ ၃၀ ရက် အခမဲ့'
          : '/ 30 days free'
        : lang === 'my'
        ? `/ ${pkg.totalDays} ရက်`
        : `/ ${pkg.totalDays} days`,
      monthly: pkg.priceMmk,
      yearly: pkg.priceMmk,
      popular: pkg.popular,
      features: lang === 'my' ? pkg.featuresMy : pkg.featuresEn,
    }));
  }, [lang, visiblePackages]);

  const pricingTablePlans = useMemo<PricingPlan[]>(() => {
    return visiblePackages.map((pkg) => {
      const isSelected = pkg.id === selectedPkgId;
      return {
        id: pkg.id,
        name: lang === 'my' ? pkg.titleMy : pkg.titleEn,
        description: lang === 'my' ? pkg.baseLabelMy : pkg.baseLabelEn,
        badge: isSelected
          ? lang === 'my'
            ? 'ရွေးချယ်ထားသည်'
            : 'Selected'
          : pkg.popular
          ? lang === 'my'
            ? 'အတန်ဆုံး'
            : 'Best Value'
          : lang === 'my'
          ? pkg.bonusLabelMy
          : pkg.bonusLabelEn,
        periodLabel: pkg.isTrial
          ? lang === 'my'
            ? '/ ၃၀ ရက် အခမဲ့'
            : '/ 30 days free'
          : lang === 'my'
          ? `/ ${pkg.totalDays} ရက်`
          : `/ ${pkg.totalDays} days`,
        priceCaption: pkg.isTrial
          ? lang === 'my'
            ? 'ပထမ ၁ လ အခမဲ့ စမ်းသုံးခွင့်'
            : 'First Month FREE Trial'
          : lang === 'my'
          ? `${pkg.bonusLabelMy} · တစ်ကြိမ်ပေးချေရုံ`
          : `${pkg.bonusLabelEn} · One-time payment`,
        monthly: pkg.priceMmk,
        yearly: pkg.priceMmk,
        featured: isSelected,
        ctaLabel: isSelected
          ? lang === 'my'
            ? 'ရွေးချယ်ပြီး · အောက်တွင် ငွေချေပါ'
            : 'Selected · Pay Below'
          : hasPurchasedBefore
          ? lang === 'my'
            ? 'ဤ Package ဖြင့် သက်တမ်းတိုးမည်'
            : 'Select Renewal Plan'
          : lang === 'my'
          ? 'ဤ Package ကို ဝယ်မည်'
          : 'Select & Pay',
        features: lang === 'my' ? pkg.featuresMy : pkg.featuresEn,
      };
    });
  }, [lang, selectedPkgId, visiblePackages, hasPurchasedBefore]);

  const selectedPkg = useMemo(
    () =>
      visiblePackages.find((p) => p.id === selectedPkgId) ||
      visiblePackages.find((p) => p.id === 'pkg_3m_15d') ||
      visiblePackages[0],
    [selectedPkgId, visiblePackages]
  );

  const isTrialPkg = Boolean(selectedPkg.isTrial || selectedPkg.priceMmk === 0);

  const activeAccount = useMemo(() => {
    if (paymentMethod === 'kbzpay') {
      return {
        label: 'KBZPay (KPay)',
        name: paymentConfig.kpayAccountName || 'Lin Pos System',
        number: paymentConfig.kpayNumber || '09970340032',
        qrImage: paymentConfig.kpayQrImage || '',
      };
    }
    return {
      label: 'WavePay',
      name: paymentConfig.waveAccountName || 'Lin Pos System',
      number: paymentConfig.waveNumber || '09970340032',
      qrImage: paymentConfig.waveQrImage || '',
    };
  }, [paymentMethod, paymentConfig]);

  if (!open) return null;

  const isExistingSubscriber = Boolean(user);
  const currentPassCode = activeLicense?.passCode || activePass?.code || '';

  const copyValue = async (key: string, value: string, toastMsg: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      showToast(toastMsg, 'success');
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      showToast(lang === 'my' ? 'ကူးယူ၍မရပါ။' : 'Could not copy.', 'error');
    }
  };

  const handleSelectPlanId = (planId: string) => {
    setSelectedPkgId(planId);
    setSubmittedOrder(null);
    window.setTimeout(() => {
      checkoutPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 120);
  };

  const handleSelectPlan = (plan: VitraPlan) => {
    handleSelectPlanId(plan.id);
  };

  const handlePickScreenshot = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScreenshotBusy(true);
    try {
      const compressed = await compressProductImageFile(file, 720, 0.78);
      setScreenshotUrl(compressed);
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : lang === 'my'
          ? 'Screenshot ပုံတင်မရပါ။'
          : 'Could not process screenshot image.',
        'error'
      );
    } finally {
      setScreenshotBusy(false);
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.trim();
    const cleanEmail = customerEmail.trim();
    const cleanTx = transactionRef.replace(/\D/g, '').slice(0, 6);

    if (!cleanName && !cleanPhone && !cleanEmail) {
      showToast(
        lang === 'my'
          ? 'ဆိုင်အမည် သို့မဟုတ် ဖုန်းနံပါတ် ထည့်သွင်းပေးပါ။'
          : 'Please enter your Shop Name or Phone Number.',
        'error'
      );
      return;
    }

    if (!isTrialPkg) {
      if (!/^\d{6}$/.test(cleanTx)) {
        showToast(
          lang === 'my'
            ? 'ငွေလွှဲလုပ်ငန်းစဉ်နံပါတ် ၆ လုံး တိတိ ထည့်သွင်းပေးပါ။'
            : 'Please enter the exact 6-digit Transaction Reference Number.',
          'error'
        );
        return;
      }
      if (!screenshotUrl) {
        showToast(
          lang === 'my'
            ? 'ငွေလွှဲ Screenshot ပုံ တင်ပေးပါ။'
            : 'Please upload your payment screenshot.',
          'error'
        );
        return;
      }
    }

    const method: BillingPaymentMethod = isTrialPkg ? 'free_trial' : paymentMethod;

    setSubmittingOrder(true);
    try {
      const res = await submitBillingOrder({
        ownerId: user?.uid || 'guest',
        provider: user?.provider,
        packageId: selectedPkg.id,
        packageName: selectedPkg.titleEn,
        durationDays: selectedPkg.totalDays,
        amountMmk: selectedPkg.priceMmk,
        paymentMethod: method,
        transactionRef: isTrialPkg ? 'FREE00' : cleanTx,
        screenshotUrl: isTrialPkg ? '' : screenshotUrl,
        customerName: cleanName,
        customerPhone: cleanPhone,
        customerEmail: cleanEmail,
        currentPassCode,
      });

      if (!res.ok || !res.order) {
        showToast(
          res.error ||
            (lang === 'my' ? 'ပေးပို့မှု မအောင်မြင်ပါ။' : 'Failed to submit order.'),
          'error'
        );
        return;
      }

      setSubmittedOrder(res.order);
      setMyOrders((prev) => [res.order!, ...prev.filter((x) => x.id !== res.order!.id)]);
      setTransactionRef('');
      setScreenshotUrl('');
      showToast(
        lang === 'my'
          ? 'ငွေလွှဲအတည်ပြုချက်နှင့် Screenshot ပေးပို့ပြီးပါပြီ! Admin စစ်ဆေးပြီး Pass ထုတ်ပေးပါမည်။'
          : 'Payment proof submitted! Admin will verify and issue your license pass shortly.',
        'success'
      );
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleRefreshAll = async () => {
    setRefreshing(true);
    try {
      const [ok, orders, cfg] = await Promise.all([
        user ? refreshSubscriptionStatus() : Promise.resolve(true),
        fetchMyBillingOrders(user?.uid, user?.provider),
        fetchBillingPaymentConfig(),
      ]);
      setMyOrders(orders);
      setPaymentConfig(cfg);
      showToast(
        ok
          ? lang === 'my'
            ? 'အချက်အလက်များ ပြန်လည်စစ်ဆေးပြီးပါပြီ။'
            : 'Billing status refreshed.'
          : lang === 'my'
          ? 'သက်တမ်းအသစ် မတွေ့ရှိသေးပါ။'
          : 'No updated renewal detected yet.',
        ok ? 'success' : 'info'
      );
    } finally {
      setRefreshing(false);
    }
  };

  const handleRedeemOrSignIn = async (e: React.FormEvent, codeOverride?: string) => {
    e.preventDefault();
    const cleaned = normalizePassCode(codeOverride ?? passInput);
    if (cleaned.length < 6) {
      setPassError(
        lang === 'my'
          ? 'Admin ပေးထားသော Pass ကုဒ် (ဥပမာ LIN-XXXX-XXXX-XXXX) ကို မှန်ကန်စွာ ထည့်ပါ။'
          : 'Please enter a valid Admin-issued Pass Code.'
      );
      return;
    }

    setPassBusy(true);
    setPassError(null);
    try {
      if (user) {
        const res = await redeemAccessPass(cleaned);
        if (!res.ok) {
          setPassError(
            res.error || (lang === 'my' ? 'Pass ကုဒ် မမှန်ကန်ပါ။' : 'Invalid pass code.')
          );
          return;
        }
        setPassInput('');
        showToast(
          lang === 'my'
            ? 'လိုင်စင်သက်တမ်း အတည်ပြုဖွင့်လှစ်ပြီးပါပြီ!'
            : 'Subscription activated & extended!',
          'success'
        );
        onClose();
      } else if (supabaseAuthReady) {
        const res = await loginWithPassLink(cleaned);
        if (!res.ok) {
          setPassError(
            res.error ||
              (lang === 'my'
                ? 'Pass ကုဒ်ဖြင့် ဝင်ရောက်၍မရပါ။'
                : 'Could not sign in with that pass.')
          );
          return;
        }
        setPassInput('');
        onClose();
      } else {
        try {
          sessionStorage.setItem('linpos_pending_pass', cleaned);
        } catch {
          // Ignore storage error
        }
        showToast(
          lang === 'my'
            ? 'Pass ကို မှတ်သားထားပြီးပါပြီ။ Google Account ဖြင့် ဝင်လိုက်သည်နှင့် အလိုအလျောက် ဖွင့်ပေးပါမည်။'
            : 'Pass saved! Sign in with Google on the gate screen to activate immediately.',
          'info'
        );
        onClose();
      }
    } finally {
      setPassBusy(false);
    }
  };

  const viberNumber = paymentConfig.viberPhone || '09970340032';

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-titanium-950/80 backdrop-blur-md p-2 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Billing and KPay/WavePay Checkout"
    >
      <div className="relative w-full max-w-6xl my-auto rounded-3xl bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 shadow-2xl overflow-hidden">
        {/* Top Modal Header */}
        <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4 bg-white/95 dark:bg-titanium-900/95 backdrop-blur-md border-b border-titanium-200 dark:border-titanium-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-burgundy-700 text-white flex items-center justify-center shadow-sm shrink-0">
              <CreditCard className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-titanium-900 dark:text-titanium-50 truncate">
                  {hasPurchasedBefore
                    ? lang === 'my'
                      ? 'သက်တမ်းတိုးရန် · Lin Pos System'
                      : 'Renew Subscription · Lin Pos System'
                    : 'Billing · Lin Pos System'}
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap">
                  <Sparkles className="w-3 h-3" />
                  {hasPurchasedBefore
                    ? lang === 'my'
                      ? 'KPay / WavePay QR ဖြင့် တိုက်ရိုက် သက်တမ်းတိုး'
                      : 'Instant KPay / WavePay Renewal'
                    : lang === 'my'
                    ? 'ပထမ ၁ လ အခမဲ့ + KPay/WavePay QR'
                    : 'First Month FREE · KPay/WavePay QR'}
                </span>
              </div>
              <p className="text-xs text-titanium-500 dark:text-titanium-400 truncate">
                {hasPurchasedBefore
                  ? lang === 'my'
                    ? 'သက်တမ်းတိုးမည့် Package ရွေးချယ်ပြီး KBZPay / WavePay QR ဖြင့် ငွေချေပါ (လက်ရှိ Pass တွင် ရက်ပေါင်းထည့်ပေးပါမည်)။'
                    : 'Choose a renewal package and pay via KBZPay or WavePay QR to extend your active pass.'
                  : lang === 'my'
                  ? 'Package ရွေးချယ်ပြီး KBZPay / WavePay QR ဖြင့် တန်းဝယ်ယူ သို့မဟုတ် သက်တမ်းတိုးနိုင်ပါသည်။'
                  : 'Choose a promotional package and pay instantly via KBZPay or WavePay QR.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                copyValue(
                  'viber',
                  viberNumber,
                  lang === 'my'
                    ? `Viber ဖုန်း (${viberNumber}) ကို ကူးယူပြီးပါပြီ။`
                    : `Copied Viber phone (${viberNumber}).`
                )
              }
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-950/70 transition-colors whitespace-nowrap"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Viber: {viberNumber}</span>
              {copiedKey === 'viber' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3 opacity-70" />}
            </button>

            <button
              type="button"
              onClick={handleRefreshAll}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-titanium-100 dark:bg-titanium-800 hover:bg-titanium-200 dark:hover:bg-titanium-700 rounded-lg transition-colors whitespace-nowrap"
              title={lang === 'my' ? 'ပြန်စစ်မည်' : 'Refresh'}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">{lang === 'my' ? 'ပြန်စစ်မည်' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-titanium-500 hover:text-titanium-900 dark:text-titanium-400 dark:hover:text-titanium-50 hover:bg-titanium-100 dark:hover:bg-titanium-800 transition-colors"
              aria-label="Close billing"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-6">
          {/* Promotional Banner & Current Status */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {hasPurchasedBefore ? (
              <div className="lg:col-span-7 rounded-2xl bg-gradient-to-r from-burgundy-800 via-burgundy-700 to-burgundy-900 text-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-md">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-400 text-titanium-950">
                    <CalendarClock className="w-3 h-3" />
                    {lang === 'my' ? 'လိုင်စင် သက်တမ်းတိုးရန်' : 'SUBSCRIPTION RENEWAL'}
                  </div>
                  <h3 className="text-base sm:text-lg font-extrabold tracking-tight">
                    {lang === 'my'
                      ? 'လက်ရှိဆိုင်ဒေတာ မပျက်စီးဘဲ သက်တမ်းတိုးပါ'
                      : 'Extend Your Active Lin Pos License'}
                  </h3>
                  <p className="text-xs text-burgundy-100">
                    {lang === 'my'
                      ? `အောက်မှ Package တစ်ခုရွေး၍ ငွေချေပါက လက်ရှိ Pass တွင် ရက်အပိုများ ပေါင်းထည့်ပေးပါမည် · Viber: ${viberNumber}`
                      : `Days from your selected renewal plan are added to your current pass · Viber: ${viberNumber}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    checkoutPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                  }}
                  className="px-4 py-2 text-xs font-bold bg-white text-burgundy-900 hover:bg-amber-100 rounded-xl shadow-sm transition-colors whitespace-nowrap shrink-0"
                >
                  {lang === 'my' ? 'သက်တမ်းတိုး ငွေချေမည်' : 'Proceed to Renew'}
                </button>
              </div>
            ) : (
              <div className="lg:col-span-7 rounded-2xl bg-gradient-to-r from-burgundy-800 via-burgundy-700 to-burgundy-900 text-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-md">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-400 text-titanium-950">
                    <Sparkles className="w-3 h-3" />
                    FIRST MONTH FREE · 100%
                  </div>
                  <h3 className="text-base sm:text-lg font-extrabold tracking-tight">
                    {lang === 'my'
                      ? 'ပထမ ၁ လ အစမ်းသုံး FREE! (POS & Inventory)'
                      : 'First Month FREE Trial — Smart Business, Smart Solution'}
                  </h3>
                  <p className="text-xs text-burgundy-100">
                    {lang === 'my'
                      ? `အဝယ်အရောင်းနှင့် စာရင်းချုပ်စနစ် · Viber ဆက်သွယ်ရန်: ${viberNumber}`
                      : `Complete POS, Inventory & Accounting · Viber Support: ${viberNumber}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPkgId('trial_1m');
                    checkoutPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                  }}
                  className="px-4 py-2 text-xs font-bold bg-white text-burgundy-900 hover:bg-amber-100 rounded-xl shadow-sm transition-colors whitespace-nowrap shrink-0"
                >
                  {lang === 'my' ? '၁ လ အခမဲ့ စမ်းသုံးမည်' : 'Claim First Month Free'}
                </button>
              </div>
            )}

            <div className="lg:col-span-5 rounded-2xl border border-titanium-200 dark:border-titanium-800 bg-titanium-50 dark:bg-titanium-950/70 px-4 py-3.5 flex items-center justify-between gap-3">
              {isExistingSubscriber ? (
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                      isAdmin
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                        : isSubscriptionExpired || accessStatus === 'expired'
                        ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                        : 'bg-burgundy-50 dark:bg-burgundy-950/50 border-burgundy-200 dark:border-burgundy-800 text-burgundy-700 dark:text-burgundy-300'
                    }`}
                  >
                    {isAdmin ? <ShieldCheck className="w-4 h-4" /> : <CalendarClock className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-titanium-900 dark:text-titanium-50 flex flex-wrap items-center gap-1.5">
                      <span className="truncate">{user?.email || shop.shopName}</span>
                      {currentPassCode && (
                        <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 text-burgundy-700 dark:text-burgundy-300">
                          {currentPassCode}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-titanium-600 dark:text-titanium-400">
                      {isAdmin
                        ? lang === 'my'
                          ? 'Super Admin — အကန့်အသတ်မရှိ'
                          : 'Super Admin — Unlimited Access'
                        : subscriptionExpiry
                        ? `${formatExpiryDateTime(subscriptionExpiry)} (${formatRemainingDetailed(
                            subscriptionExpiry,
                            lang
                          )})`
                        : lang === 'my'
                        ? 'License Pass မရှိသေးပါ — Package ရွေးဝယ်နိုင်ပါသည်'
                        : 'No active pass yet — choose a package below'}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-burgundy-50 dark:bg-burgundy-950/60 border border-burgundy-200 dark:border-burgundy-800 text-burgundy-700 dark:text-burgundy-300 flex items-center justify-center shrink-0">
                    <QrCode className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-titanium-900 dark:text-titanium-50">
                      {lang === 'my' ? 'တိုက်ရိုက် QR ဖြင့် တန်းဝယ်ယူနိုင်သည်' : 'Instant KPay / WavePay Checkout'}
                    </div>
                    <div className="text-[11px] text-titanium-500 dark:text-titanium-400">
                      {lang === 'my'
                        ? 'Package ရွေးပြီး လုပ်ငန်းစဉ်နံပါတ် ၆ လုံးနှင့် Screenshot ပို့ပါ'
                        : 'Select package, pay via QR, enter 6-digit Tx ID & screenshot'}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Package Selection View Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-titanium-900 dark:text-titanium-50">
                {hasPurchasedBefore
                  ? lang === 'my'
                    ? `သက်တမ်းတိုး Package ရွေးချယ်ပါ (${visiblePackages.length} မျိုး)`
                    : `Choose a Renewal Package (${visiblePackages.length} Plans)`
                  : lang === 'my'
                  ? `သင့်လုပ်ငန်းအတွက် Package ရွေးချယ်ပါ (${visiblePackages.length} မျိုး)`
                  : `Choose Your Lin Pos System Package (${visiblePackages.length} Plans)`}
              </h3>
              <p className="text-[11px] text-titanium-500 dark:text-titanium-400">
                {lang === 'my'
                  ? 'Package တစ်ခုခုကို နှိပ်ရွေးပြီး အောက်တွင် KBZPay / WavePay ဖြင့် ချက်ချင်း ငွေချေနိုင်ပါသည်။'
                  : 'Select a package below and pay via KBZPay or WavePay QR.'}
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-titanium-100 dark:bg-titanium-800 border border-titanium-200 dark:border-titanium-700 text-xs">
              <button
                type="button"
                onClick={() => setPricingView('table')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                  pricingView === 'table'
                    ? 'bg-white dark:bg-titanium-900 text-burgundy-800 dark:text-burgundy-200 shadow-xs'
                    : 'text-titanium-600 dark:text-titanium-400 hover:text-titanium-900 dark:hover:text-titanium-100'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                {lang === 'my' ? 'ဇယားပုံစံ' : 'Pricing Table'}
              </button>
              <button
                type="button"
                onClick={() => setPricingView('glass')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                  pricingView === 'glass'
                    ? 'bg-white dark:bg-titanium-900 text-burgundy-800 dark:text-burgundy-200 shadow-xs'
                    : 'text-titanium-600 dark:text-titanium-400 hover:text-titanium-900 dark:hover:text-titanium-100'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {lang === 'my' ? 'Glass ကတ်' : 'Glass Cards'}
              </button>
            </div>
          </div>

          {pricingView === 'table' ? (
            <PricingTable
              plans={pricingTablePlans}
              currency="mmk"
              showToggle={false}
              onSelect={(planId) => handleSelectPlanId(planId)}
            />
          ) : (
            <VitraPricing
              plans={vitraPlans}
              showBillingToggle={false}
              selectedId={selectedPkgId}
              currency="mmk"
              currencyPosition="suffix"
              ctaLabel={lang === 'my' ? 'ဤ Package ကို ဝယ်မည်' : 'Select & Pay'}
              popularLabel={lang === 'my' ? 'အတန်ဆုံး' : 'Best Value'}
              selectedLabel={lang === 'my' ? 'ရွေးချယ်ပြီး' : 'Selected'}
              onSelect={handleSelectPlan}
            />
          )}

          {/* KPay / WavePay QR Checkout + 6-Digit Tx Ref + Screenshot Upload */}
          <div
            ref={checkoutPanelRef}
            className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch"
          >
            {/* Left Column: KPay & WavePay QR Card */}
            <div className="lg:col-span-5 rounded-2xl border border-titanium-200 dark:border-titanium-800 bg-titanium-50 dark:bg-titanium-950/75 p-4 sm:p-5 flex flex-col justify-between gap-4">
              {isTrialPkg ? (
                <div className="space-y-4 my-auto text-center py-4">
                  <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-300">
                    <Sparkles className="w-7 h-7" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-base font-bold text-titanium-900 dark:text-titanium-50">
                      {lang === 'my'
                        ? 'ပထမ ၁ လ အစမ်းသုံး (FREE)'
                        : 'First Month FREE Trial (30 Days)'}
                    </h3>
                    <p className="text-xs text-titanium-600 dark:text-titanium-400 leading-relaxed">
                      {lang === 'my'
                        ? 'ငွေပေးချေရန် မလိုပါ။ ညာဘက်တွင် ဆိုင်အမည်နှင့် ဖုန်း/Viber ဖြည့်၍ တောင်းဆိုလိုက်ရုံဖြင့် ၃၀ ရက် စမ်းသုံးခွင့် Pass ထုတ်ပေးပါမည်။'
                        : 'No payment needed! Fill in your Shop Name & Phone/Viber on the right to request your free 30-day starter trial pass.'}
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 text-xs font-mono-num">
                    <Phone className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Viber: {viberNumber}</span>
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold uppercase tracking-wider text-titanium-500 dark:text-titanium-400">
                        {lang === 'my' ? 'ငွေပေးချေရန် QR ရွေးချယ်ပါ' : 'Scan & Pay via QR'}
                      </div>
                      <span className="text-xs font-bold font-mono-num text-burgundy-700 dark:text-burgundy-300">
                        {selectedPkg.priceMmk.toLocaleString('en-US')} mmk
                      </span>
                    </div>

                    {/* KBZPay / WavePay Tabs */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('kbzpay')}
                        className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold border transition-all ${
                          paymentMethod === 'kbzpay'
                            ? 'bg-[#0052A5] text-white border-[#004085] shadow-sm'
                            : 'bg-white dark:bg-titanium-900 text-titanium-700 dark:text-titanium-200 border-titanium-200 dark:border-titanium-700 hover:border-[#0052A5]/60'
                        }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-sky-300 shrink-0" />
                        KBZPay (KPay)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('wavepay')}
                        className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold border transition-all ${
                          paymentMethod === 'wavepay'
                            ? 'bg-amber-500 text-titanium-950 border-amber-600 shadow-sm'
                            : 'bg-white dark:bg-titanium-900 text-titanium-700 dark:text-titanium-200 border-titanium-200 dark:border-titanium-700 hover:border-amber-500/70'
                        }`}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-yellow-200 border border-amber-700 shrink-0" />
                        WavePay
                      </button>
                    </div>

                    {/* QR Display / Direct Account Box */}
                    <div
                      className={`rounded-2xl p-4 border text-center space-y-3 ${
                        paymentMethod === 'kbzpay'
                          ? 'bg-gradient-to-b from-[#0052A5]/10 to-white dark:from-[#0052A5]/20 dark:to-titanium-900 border-[#0052A5]/30'
                          : 'bg-gradient-to-b from-amber-500/15 to-white dark:from-amber-500/20 dark:to-titanium-900 border-amber-400/40'
                      }`}
                    >
                      <div className="text-xs font-bold text-titanium-900 dark:text-titanium-50">
                        {activeAccount.label} · {activeAccount.name}
                      </div>

                      {activeAccount.qrImage ? (
                        <div className="mx-auto w-52 h-52 sm:w-56 sm:h-56 rounded-2xl bg-white p-3 border border-titanium-200 shadow-sm flex items-center justify-center overflow-hidden">
                          <img
                            src={activeAccount.qrImage}
                            alt={`${activeAccount.label} QR`}
                            className="w-full h-full object-contain"
                          />
                        </div>
                      ) : (
                        <div className="mx-auto max-w-xs rounded-2xl bg-white dark:bg-titanium-900 p-4 border border-dashed border-titanium-300 dark:border-titanium-700 space-y-2.5">
                          <div className="mx-auto w-11 h-11 rounded-xl bg-burgundy-50 dark:bg-burgundy-950/60 text-burgundy-700 dark:text-burgundy-300 flex items-center justify-center">
                            <Phone className="w-5 h-5" />
                          </div>
                          <div className="text-xs font-bold text-titanium-900 dark:text-titanium-50">
                            {lang === 'my'
                              ? 'ဖုန်းနံပါတ်ဖြင့် တိုက်ရိုက် ငွေလွှဲပေးပါ'
                              : 'Transfer Directly via Phone Number'}
                          </div>
                          <p className="text-[11px] text-titanium-500 dark:text-titanium-400 leading-relaxed">
                            {lang === 'my'
                              ? `${activeAccount.label} App မှ "Transfer / ငွေလွှဲ" ထဲဝင်၍ အောက်ပါဖုန်းနံပါတ်သို့ ငွေလွှဲပေးပါ (Admin မှ QR ပုံ တင်ပြီးပါက ဤနေရာတွင် QR ပေါ်လာပါမည်)။`
                              : `Open ${activeAccount.label} → Transfer and send to the account number below. (Official QR appears here once uploaded by Admin.)`}
                          </p>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            copyValue(
                              'pay-phone',
                              activeAccount.number,
                              lang === 'my'
                                ? `${activeAccount.label} ဖုန်း (${activeAccount.number}) ကို ကူးယူပြီးပါပြီ။`
                                : `Copied ${activeAccount.label} number (${activeAccount.number}).`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-titanium-800 border border-titanium-200 dark:border-titanium-700 text-xs font-mono-num font-bold text-titanium-900 dark:text-titanium-50 hover:border-burgundy-500"
                        >
                          <span>{activeAccount.number}</span>
                          {copiedKey === 'pay-phone' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-titanium-400" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            copyValue(
                              'pay-amount',
                              String(selectedPkg.priceMmk),
                              lang === 'my'
                                ? `ငွေပမာဏ (${selectedPkg.priceMmk.toLocaleString('en-US')} mmk) ကို ကူးယူပြီးပါပြီ။`
                                : `Copied amount (${selectedPkg.priceMmk.toLocaleString('en-US')} mmk).`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-titanium-800 border border-titanium-200 dark:border-titanium-700 text-xs font-mono-num font-bold text-burgundy-700 dark:text-burgundy-300 hover:border-burgundy-500"
                        >
                          <span>{selectedPkg.priceMmk.toLocaleString('en-US')} mmk</span>
                          {copiedKey === 'pay-amount' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 opacity-70" />
                          )}
                        </button>

                        {activeAccount.qrImage && (
                          <button
                            type="button"
                            onClick={() =>
                              downloadQrImage({
                                filename: `linpos-${paymentMethod}-qr.png`,
                                customImageUrl: activeAccount.qrImage,
                                payload: activeAccount.number,
                                title: `${activeAccount.label} (${selectedPkg.priceMmk.toLocaleString(
                                  'en-US'
                                )} MMK)`,
                                accountLine: `${activeAccount.name} · ${activeAccount.number}`,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-titanium-800 border border-titanium-200 dark:border-titanium-700 text-xs font-semibold text-titanium-700 dark:text-titanium-200 hover:border-burgundy-500"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {lang === 'my' ? 'QR သိမ်းမည်' : 'Save QR'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-titanium-500 dark:text-titanium-400 leading-relaxed text-center">
                    {lang === 'my'
                      ? 'ငွေလွှဲပြီးပါက ညာဘက်တွင် လုပ်ငန်းစဉ်နံပါတ် ၆ လုံးနှင့် Screenshot ပုံ ထည့်ပေးပို့ပါ။'
                      : 'After transferring, submit your 6-digit Transaction ID & payment screenshot on the right.'}
                  </p>
                </>
              )}
            </div>

            {/* Right Column: Buyer Info + 6-Digit Transaction ID + Screenshot Upload */}
            <form
              onSubmit={handleSubmitOrder}
              className="lg:col-span-7 rounded-2xl border border-titanium-200 dark:border-titanium-800 bg-white dark:bg-titanium-900 p-4 sm:p-5 space-y-4 flex flex-col justify-between"
            >
              <div className="space-y-4">
                {/* Selected Package Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-titanium-100 dark:border-titanium-800">
                  <div>
                    <div className="text-xs text-titanium-500 dark:text-titanium-400">
                      {lang === 'my' ? 'ရွေးချယ်ထားသော Package' : 'Selected Package'}
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-titanium-900 dark:text-titanium-50">
                      {lang === 'my' ? selectedPkg.titleMy : selectedPkg.titleEn}{' '}
                      <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                        ({selectedPkg.totalDays} {lang === 'my' ? 'ရက်' : 'Days'})
                      </span>
                    </h3>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-titanium-500 dark:text-titanium-400">
                      {lang === 'my' ? 'ကျသင့်ငွေ' : 'Amount'}
                    </div>
                    <div className="text-lg font-extrabold font-mono-num text-burgundy-700 dark:text-burgundy-300">
                      {selectedPkg.priceMmk === 0
                        ? 'FREE (0 mmk)'
                        : `${selectedPkg.priceMmk.toLocaleString('en-US')} mmk`}
                    </div>
                  </div>
                </div>

                {/* Customer Info Row */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-titanium-600 dark:text-titanium-400 mb-1">
                      {lang === 'my' ? 'ဆိုင်အမည် / အမည် *' : 'Shop / Your Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder={lang === 'my' ? 'ဥပမာ - ရွှေမြန်မာဆိုင်' : 'Your Shop Name'}
                      className="w-full px-3 py-2 text-xs bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-xl focus:outline-none focus:border-burgundy-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-titanium-600 dark:text-titanium-400 mb-1">
                      {lang === 'my' ? 'ဖုန်း / Viber နံပါတ် *' : 'Phone / Viber *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="09..."
                      className="w-full px-3 py-2 text-xs font-mono-num bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-xl focus:outline-none focus:border-burgundy-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-titanium-600 dark:text-titanium-400 mb-1">
                      {lang === 'my' ? 'Email (ရှိပါက)' : 'Account Email (Optional)'}
                    </label>
                    <input
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="shop@gmail.com"
                      className="w-full px-3 py-2 text-xs bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-xl focus:outline-none focus:border-burgundy-600"
                    />
                  </div>
                </div>

                {/* 6-Digit Transaction Ref + Screenshot Upload (Paid Packages) */}
                {!isTrialPkg && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    {/* 6-Digit Transaction Number */}
                    <div className="rounded-xl border border-titanium-200 dark:border-titanium-800 bg-titanium-50 dark:bg-titanium-950/60 p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold text-titanium-900 dark:text-titanium-50">
                          {lang === 'my'
                            ? 'လုပ်ငန်းစဉ်နံပါတ် ၆ လုံး *'
                            : '6-Digit Transaction ID *'}
                        </label>
                        <span
                          className={`text-[11px] font-mono-num font-bold px-2 py-0.5 rounded ${
                            transactionRef.length === 6
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-titanium-200 text-titanium-600 dark:bg-titanium-800 dark:text-titanium-400'
                          }`}
                        >
                          {transactionRef.length}/6
                        </span>
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="\d{6}"
                        maxLength={6}
                        required
                        value={transactionRef}
                        onChange={(e) =>
                          setTransactionRef(e.target.value.replace(/\D/g, '').slice(0, 6))
                        }
                        placeholder="••••••"
                        className="w-full px-3 py-3 text-lg font-mono-num font-bold tracking-[0.45em] text-center bg-white dark:bg-titanium-900 border border-titanium-300 dark:border-titanium-700 rounded-xl focus:outline-none focus:border-burgundy-600"
                      />
                      <p className="text-[11px] text-titanium-500 dark:text-titanium-400">
                        {lang === 'my'
                          ? `${activeAccount.label} ပြေစာပါ နောက်ဆုံး လုပ်ငန်းစဉ်နံပါတ် ၆ လုံး ထည့်ပါ။`
                          : `Enter the last 6 digits of your ${activeAccount.label} Transaction Ref.`}
                      </p>
                    </div>

                    {/* Screenshot Upload */}
                    <div className="rounded-xl border border-titanium-200 dark:border-titanium-800 bg-titanium-50 dark:bg-titanium-950/60 p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold text-titanium-900 dark:text-titanium-50">
                          {lang === 'my'
                            ? 'ငွေလွှဲ Screenshot ပုံ *'
                            : 'Payment Screenshot *'}
                        </label>
                        {screenshotUrl && (
                          <button
                            type="button"
                            onClick={() => setScreenshotUrl('')}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 dark:text-red-400 hover:underline"
                          >
                            <Trash2 className="w-3 h-3" />
                            {lang === 'my' ? 'ဖျက်မည်' : 'Remove'}
                          </button>
                        )}
                      </div>

                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handlePickScreenshot}
                        className="hidden"
                      />

                      {screenshotUrl ? (
                        <div className="relative flex items-center gap-3 p-2 rounded-xl bg-white dark:bg-titanium-900 border border-emerald-300 dark:border-emerald-800">
                          <img
                            src={screenshotUrl}
                            alt="Payment screenshot"
                            className="w-16 h-16 rounded-lg object-cover border border-titanium-200 dark:border-titanium-700 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              {lang === 'my' ? 'Screenshot တင်ပြီးပါပြီ' : 'Screenshot Attached'}
                            </div>
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="mt-1 text-[11px] font-semibold text-burgundy-700 dark:text-burgundy-300 hover:underline"
                            >
                              {lang === 'my' ? 'ပုံပြန်ရွေးမည်' : 'Change image'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={screenshotBusy}
                          onClick={() => fileInputRef.current?.click()}
                          className="w-full h-[86px] rounded-xl border-2 border-dashed border-titanium-300 dark:border-titanium-700 hover:border-burgundy-500 dark:hover:border-burgundy-400 bg-white dark:bg-titanium-900 flex flex-col items-center justify-center gap-1 text-xs text-titanium-600 dark:text-titanium-300 transition-colors"
                        >
                          <ImagePlus className="w-5 h-5 text-burgundy-700 dark:text-burgundy-300" />
                          <span className="font-semibold">
                            {screenshotBusy
                              ? lang === 'my'
                                ? 'ပုံပြင်ဆင်နေသည်...'
                                : 'Compressing...'
                              : lang === 'my'
                              ? 'Screenshot ပုံရွေးတင်ရန် နှိပ်ပါ'
                              : 'Tap to Upload Screenshot'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-3 pt-1">
                <button
                  type="submit"
                  disabled={submittingOrder || screenshotBusy}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-xs sm:text-sm font-bold text-white bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 disabled:opacity-50 rounded-xl shadow-sm transition-colors whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  {submittingOrder
                    ? lang === 'my'
                      ? 'ပေးပို့နေသည်...'
                      : 'Submitting...'
                    : isTrialPkg
                    ? lang === 'my'
                      ? 'ပထမ ၁ လ အခမဲ့ တောင်းဆိုမှု ပေးပို့မည်'
                      : 'Request First Month Free Trial'
                    : lang === 'my'
                    ? `${activeAccount.label} ငွေလွှဲအတည်ပြုချက်နှင့် Screenshot ပေးပို့မည်`
                    : `Submit ${activeAccount.label} Payment Proof`}
                </button>

                {submittedOrder && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 space-y-1.5 text-xs text-emerald-900 dark:text-emerald-200">
                    <div className="font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      {lang === 'my'
                        ? 'ပေးပို့မှု အောင်မြင်ပါသည်! Admin မှ စစ်ဆေးပြီး Pass ထုတ်ပေးပါမည်။'
                        : 'Submitted Successfully! Admin is reviewing your payment.'}
                    </div>
                    <div className="text-[11px] font-mono-num">
                      Order ID: {submittedOrder.id} ·{' '}
                      {submittedOrder.transactionRef
                        ? `Tx: ${submittedOrder.transactionRef} · `
                        : ''}
                      Viber: {viberNumber}
                    </div>
                  </div>
                )}
              </div>
            </form>
          </div>

          {/* Bottom Row: Submitted Orders Status + Instant Pass Redemption */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* My Submitted Billing Orders */}
            <div className="lg:col-span-7 rounded-2xl border border-titanium-200 dark:border-titanium-800 bg-white dark:bg-titanium-900 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-titanium-900 dark:text-titanium-50">
                  {lang === 'my' ? 'ပေးပို့ထားသော ဝယ်ယူမှုမှတ်တမ်း' : 'Your Submitted Payment Orders'}
                </h3>
                <button
                  type="button"
                  onClick={handleRefreshAll}
                  className="text-[11px] font-semibold text-burgundy-700 dark:text-burgundy-300 hover:underline inline-flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
                  {lang === 'my' ? 'အခြေအနေစစ်မည်' : 'Check Status'}
                </button>
              </div>

              {myOrders.length === 0 ? (
                <p className="text-xs text-titanium-500 dark:text-titanium-400 py-3">
                  {lang === 'my'
                    ? 'ဝယ်ယူ/သက်တမ်းတိုး တင်ပြထားသော မှတ်တမ်း မရှိသေးပါ။'
                    : 'No billing orders submitted from this browser/account yet.'}
                </p>
              ) : (
                <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                  {myOrders.map((ord) => (
                    <div
                      key={ord.id}
                      className="p-3 rounded-xl bg-titanium-50 dark:bg-titanium-950/70 border border-titanium-200 dark:border-titanium-800 flex flex-wrap items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-bold text-titanium-900 dark:text-titanium-50 flex flex-wrap items-center gap-2">
                          <span>{ord.packageName}</span>
                          <span className="font-mono-num text-burgundy-700 dark:text-burgundy-300">
                            {ord.amountMmk === 0
                              ? 'FREE'
                              : `${ord.amountMmk.toLocaleString('en-US')} mmk`}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono-num text-titanium-500 dark:text-titanium-400">
                          {ord.paymentMethod.toUpperCase()}
                          {ord.transactionRef ? ` · Tx: ${ord.transactionRef}` : ''} ·{' '}
                          {ord.createdAtMs
                            ? new Date(ord.createdAtMs).toLocaleDateString('en-CA')
                            : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {ord.status === 'approved' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {lang === 'my' ? 'အတည်ပြုပြီး' : 'Approved'}
                          </span>
                        ) : ord.status === 'rejected' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300">
                            <XCircle className="w-3.5 h-3.5" />
                            {lang === 'my' ? 'ငြင်းပယ်ထား' : 'Rejected'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            <Clock3 className="w-3.5 h-3.5" />
                            {lang === 'my' ? 'စစ်ဆေးနေသည်' : 'Pending'}
                          </span>
                        )}

                        {ord.status === 'approved' && ord.issuedPassCode && (
                          <button
                            type="button"
                            onClick={(e) => void handleRedeemOrSignIn(e, ord.issuedPassCode)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700"
                          >
                            <KeyRound className="w-3 h-3" />
                            {ord.issuedPassCode}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Instant Access Pass Redemption */}
            <form
              onSubmit={(e) => void handleRedeemOrSignIn(e)}
              className="lg:col-span-5 rounded-2xl border border-titanium-200 dark:border-titanium-800 bg-titanium-50 dark:bg-titanium-950/70 p-4 sm:p-5 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-burgundy-700 dark:text-burgundy-300 shrink-0" />
                  <h3 className="text-sm font-bold text-titanium-900 dark:text-titanium-50">
                    {lang === 'my'
                      ? 'Pass ကုဒ် ရရှိပြီးပြီလား? ချက်ချင်းဖွင့်မည်'
                      : 'Have a Pass Code? Activate Now'}
                  </h3>
                </div>
                <p className="text-[11px] text-titanium-600 dark:text-titanium-400 leading-relaxed">
                  {user
                    ? lang === 'my'
                      ? 'Admin မှ အတည်ပြုထုတ်ပေးထားသော Access Pass ကို ထည့်သွင်းပြီး ချက်ချင်း သက်တမ်းတိုးနိုင်ပါသည်။'
                      : 'Enter your Admin-issued Access Pass to activate or extend immediately.'
                    : lang === 'my'
                    ? 'Admin ထုတ်ပေးထားသော Access Pass ရှိပါက ဤနေရာတွင် ထည့်၍ တိုက်ရိုက်စတင်နိုင်ပါသည်။'
                    : 'Enter your Admin-issued Access Pass to unlock your workspace.'}
                </p>

                <input
                  type="text"
                  value={passInput}
                  onChange={(e) => {
                    setPassInput(e.target.value.toUpperCase());
                    if (passError) setPassError(null);
                  }}
                  placeholder="LIN-XXXX-XXXX-XXXX"
                  spellCheck={false}
                  autoComplete="off"
                  className="w-full px-3.5 py-2.5 text-sm font-mono-num tracking-wider uppercase text-center bg-white dark:bg-titanium-900 border border-titanium-300 dark:border-titanium-700 rounded-xl focus:outline-none focus:border-burgundy-600"
                />

                {passError && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 font-medium">
                    {passError}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={passBusy || passInput.trim().length < 6}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl transition-colors whitespace-nowrap"
              >
                <KeyRound className="w-4 h-4" />
                {passBusy
                  ? lang === 'my'
                    ? 'စစ်ဆေးနေသည်...'
                    : 'Activating...'
                  : user
                  ? lang === 'my'
                    ? 'Pass ဖြင့် သက်တမ်းတိုးမည်'
                    : 'Redeem & Extend'
                  : supabaseAuthReady
                  ? lang === 'my'
                    ? 'Pass ဖြင့် တန်းဝင်မည်'
                    : 'Activate & Sign In'
                  : lang === 'my'
                  ? 'Pass မှတ်သားပြီး ဝင်မည်'
                  : 'Save Pass & Continue'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
