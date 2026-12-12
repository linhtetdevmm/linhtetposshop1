import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock3,
  Copy,
  CreditCard,
  ImagePlus,
  KeyRound,
  QrCode,
  RefreshCw,
  Save,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  doc,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, isFirestoreOfflineError, OperationType } from '../../lib/firebase';
import {
  createSupabaseAccessPass,
  updateSupabaseAccessPass,
} from '../../lib/supabaseSync';
import {
  formatExpiryDate,
  generateRandomPassCode,
  normalizePassCode,
} from '../../lib/accessControl';
import {
  DEFAULT_BILLING_PAYMENT_CONFIG,
  type BillingOrderRecord,
  type BillingPaymentConfig,
} from '../../lib/billingPackages';
import {
  fetchAdminBillingOrders,
  fetchBillingPaymentConfig,
  saveBillingPaymentConfig,
  subscribeAdminBillingOrders,
  updateBillingOrderStatus,
} from '../../lib/billingService';
import { processUploadedQrImage } from '../../lib/qrCode';
import {
  clampNumber,
  clampString,
  type AccessPass,
  type AuthUser,
  type Language,
  type UserLicense,
} from '../../types/pos';

interface AdminBillingTabProps {
  user: AuthUser | null;
  lang: Language;
  isSupabaseMode: boolean;
  passes: AccessPass[];
  licenses: UserLicense[];
  showToast: (text: string, type?: 'success' | 'error' | 'info') => void;
  onReloadPasses: () => Promise<void>;
  onOrdersCountChange?: (pendingCount: number) => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function getMaxDevicesForPackage(packageId: string): number {
  if (packageId === 'trial_1m') return 1;
  if (packageId === 'pkg_3m_15d') return 3;
  if (packageId === 'pkg_5m_30d' || packageId === 'pkg_10m_60d') return 5;
  return 2;
}

export const AdminBillingTab: React.FC<AdminBillingTabProps> = ({
  user,
  lang,
  isSupabaseMode,
  passes,
  licenses,
  showToast,
  onReloadPasses,
  onOrdersCountChange,
}) => {
  const [config, setConfig] = useState<BillingPaymentConfig>(DEFAULT_BILLING_PAYMENT_CONFIG);
  const [savingConfig, setSavingConfig] = useState(false);
  const [orders, setOrders] = useState<BillingOrderRecord[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [previewOrder, setPreviewOrder] = useState<BillingOrderRecord | null>(null);
  const hasSyncedOrdersCountRef = useRef(false);

  const loadAll = useCallback(async () => {
    setLoadingOrders(true);
    try {
      const [cfg, list] = await Promise.all([
        fetchBillingPaymentConfig(),
        fetchAdminBillingOrders(user?.provider),
      ]);
      setConfig(cfg);
      setOrders(list);
    } finally {
      setLoadingOrders(false);
    }
  }, [user?.provider]);

  useEffect(() => {
    void loadAll();
    const unsubscribe = subscribeAdminBillingOrders((list) => {
      setOrders(list);
      setLoadingOrders(false);
    }, user?.provider);
    return () => {
      unsubscribe();
    };
  }, [loadAll, user?.provider]);

  useEffect(() => {
    if (loadingOrders && orders.length === 0 && !hasSyncedOrdersCountRef.current) return;
    hasSyncedOrdersCountRef.current = true;
    onOrdersCountChange?.(orders.filter((o) => o.status === 'pending').length);
  }, [orders, loadingOrders, onOrdersCountChange]);

  const filteredOrders = useMemo(() => {
    if (statusFilter === 'all') return orders;
    return orders.filter((o) => o.status === statusFilter);
  }, [orders, statusFilter]);

  const handleUploadQr = async (
    target: 'kpayQrImage' | 'waveQrImage',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSavingConfig(true);
    try {
      const result = await processUploadedQrImage(file);
      const nextCfg: BillingPaymentConfig = {
        ...config,
        [target]: result.dataUrl,
        updatedAtMs: Date.now(),
      };
      setConfig(nextCfg);

      if (user) {
        const saveRes = await saveBillingPaymentConfig(nextCfg, user.uid, user.provider);
        if (!saveRes.ok) {
          showToast(saveRes.error || 'QR uploaded locally but failed to sync to cloud.', 'error');
          return;
        }
        if (saveRes.warning) {
          showToast(saveRes.warning, 'info');
        }
      }

      if (result.detectedText) {
        showToast(
          lang === 'my'
            ? result.cropped
              ? 'QR ကုဒ် ဖတ်မိပြီး ကြည်လင်အောင် ဖြတ်တောက်၍ System တစ်ခုလုံးသို့ Sync သိမ်းပြီးပါပြီ။'
              : 'QR ကုဒ် စစ်မှန်ကြောင်း ဖတ်မိပြီး System တစ်ခုလုံးသို့ Sync သိမ်းပြီးပါပြီ။'
            : result.cropped
            ? 'QR verified, auto-cropped, and synced across the system!'
            : 'QR verified and synced across the system!',
          'success'
        );
      } else {
        showToast(
          lang === 'my'
            ? 'QR ပုံ တင်ပြီး System တစ်ခုလုံးသို့ Sync သိမ်းပြီးပါပြီ (ပိုမိုကြည်လင်စေရန် QR အကွက်သီးသန့် Crop ဖြတ်တင်နိုင်ပါသည်)။'
            : 'QR image uploaded and synced across the system!',
          'success'
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not load QR image', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRemoveQr = async (target: 'kpayQrImage' | 'waveQrImage') => {
    const nextCfg: BillingPaymentConfig = {
      ...config,
      [target]: '',
      updatedAtMs: Date.now(),
    };
    setConfig(nextCfg);
    if (!user) return;
    setSavingConfig(true);
    try {
      const res = await saveBillingPaymentConfig(nextCfg, user.uid, user.provider);
      if (!res.ok) {
        showToast(res.error || 'Failed to remove QR from cloud.', 'error');
        return;
      }
      showToast(
        lang === 'my' ? 'QR ပုံ ဖယ်ရှားပြီး Sync လုပ်ပြီးပါပြီ။' : 'QR removed and synced.',
        'info'
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingConfig(true);
    try {
      const res = await saveBillingPaymentConfig(config, user.uid, user.provider);
      if (!res.ok) {
        showToast(res.error || 'Failed to save QR settings', 'error');
        return;
      }
      setConfig((prev) => ({ ...prev, updatedAtMs: Date.now() }));
      if (res.warning) {
        showToast(res.warning, 'info');
      } else {
        showToast(
          lang === 'my'
            ? 'KPay / WavePay QR ဆက်တင်များ System တစ်ခုလုံးသို့ Sync သိမ်းပြီးပါပြီ။'
            : 'KPay / WavePay QR settings saved & synced across the system.',
          'success'
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save QR settings', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleApproveOrder = async (order: BillingOrderRecord) => {
    if (!user) return;
    setBusyOrderId(order.id);
    try {
      const addDays = clampNumber(order.durationDays || 30, 1, 3650);
      const existingPassCode = normalizePassCode(order.currentPassCode || '');
      const existingPass = existingPassCode
        ? passes.find((p) => p.code === existingPassCode)
        : undefined;

      let finalPassCode = '';

      if (existingPass) {
        finalPassCode = existingPass.code;
        const baseMs = Math.max(Date.now(), existingPass.expiresAtMs || 0);
        const nextMs = baseMs + addDays * DAY_MS;

        if (isSupabaseMode) {
          const linkedLic = existingPass.assignedUid
            ? licenses.find((l) => l.userId === existingPass.assignedUid)
            : undefined;
          const res = await updateSupabaseAccessPass(
            existingPass.code,
            {
              status: 'active',
              durationDays: clampNumber((existingPass.durationDays || 30) + addDays, 1, 3650),
              expiresAtMs: nextMs,
            },
            linkedLic
              ? { userId: existingPass.assignedUid, status: 'active', expiresAtMs: nextMs }
              : undefined
          );
          if (!res.ok) {
            showToast(res.error || 'Failed to extend pass', 'error');
            return;
          }
          await onReloadPasses();
        } else {
          const nextTs = Timestamp.fromMillis(nextMs);
          try {
            const batch = writeBatch(db);
            batch.update(doc(db, 'accessPasses', existingPass.code), {
              status: 'active',
              durationDays: clampNumber((existingPass.durationDays || 30) + addDays, 1, 3650),
              expiresAt: nextTs,
              subscription_expiry: nextTs,
              updatedAt: serverTimestamp(),
            });
            if (existingPass.assignedUid) {
              const linkedLic = licenses.find((l) => l.userId === existingPass.assignedUid);
              if (linkedLic) {
                batch.update(doc(db, 'userLicenses', existingPass.assignedUid), {
                  status: 'active',
                  expiresAt: nextTs,
                  subscription_expiry: nextTs,
                  updatedAt: serverTimestamp(),
                });
              }
            }
            await batch.commit();
          } catch (err) {
            if (!isFirestoreOfflineError(err)) {
              handleFirestoreError(err, OperationType.UPDATE, `accessPasses/${existingPass.code}`);
            }
          }
        }
      } else {
        finalPassCode = generateRandomPassCode('LIN');
        const nextMs = Date.now() + addDays * DAY_MS;
        const cleanLabel = clampString(
          order.customerName || order.customerEmail || order.packageName,
          120,
          order.packageName
        );
        const cleanEmail = order.customerEmail.trim().toLowerCase().slice(0, 160);
        const cleanNote = clampString(
          `${order.packageName} · ${order.paymentMethod.toUpperCase()} ${order.transactionRef}`.trim(),
          240
        );
        const maxDevices = getMaxDevicesForPackage(order.packageId);

        if (isSupabaseMode) {
          const res = await createSupabaseAccessPass({
            code: finalPassCode,
            label: cleanLabel,
            note: cleanNote,
            durationDays: addDays,
            expiresAtMs: nextMs,
            maxDevices,
            assignedEmail: cleanEmail,
            createdBy: user.uid,
          });
          if (!res.ok) {
            showToast(res.error || 'Failed to generate pass', 'error');
            return;
          }
          await onReloadPasses();
        } else {
          const expiresTs = Timestamp.fromMillis(nextMs);
          try {
            await setDoc(doc(db, 'accessPasses', finalPassCode), {
              code: finalPassCode,
              label: cleanLabel,
              note: cleanNote,
              status: 'active',
              durationDays: addDays,
              expiresAt: expiresTs,
              subscription_expiry: expiresTs,
              maxDevices,
              boundDevices: [],
              assignedUid: '',
              assignedEmail: cleanEmail,
              createdBy: user.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            if (!isFirestoreOfflineError(err)) {
              handleFirestoreError(err, OperationType.CREATE, `accessPasses/${finalPassCode}`);
            }
          }
        }
      }

      await updateBillingOrderStatus({
        order,
        status: 'approved',
        issuedPassCode: finalPassCode,
        adminNote: existingPass
          ? `Extended ${finalPassCode} (+${addDays} days)`
          : `Issued ${finalPassCode} (${addDays} days)`,
        provider: user.provider,
      });

      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? { ...o, status: 'approved' as const, issuedPassCode: finalPassCode }
            : o
        )
      );

      try {
        await navigator.clipboard.writeText(finalPassCode);
      } catch {
        // Ignore clipboard denial
      }

      showToast(
        lang === 'my'
          ? `အတည်ပြုပြီး! Pass: ${finalPassCode} (${addDays} ရက်) ကို Clipboard ထဲ ကူးယူပြီးပါပြီ။`
          : `Approved! Pass ${finalPassCode} (+${addDays} days) issued & copied.`,
        'success'
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRejectOrder = async (order: BillingOrderRecord) => {
    if (!user) return;
    setBusyOrderId(order.id);
    try {
      await updateBillingOrderStatus({
        order,
        status: 'rejected',
        adminNote: 'Payment not matched',
        provider: user.provider,
      });
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: 'rejected' as const } : o))
      );
      showToast(lang === 'my' ? 'ငြင်းပယ်မှတ်သားပြီးပါပြီ။' : 'Order marked rejected.', 'info');
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Section 1: KPay & WavePay QR Settings */}
      <form
        onSubmit={handleSaveConfig}
        className="bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-burgundy-700 dark:text-burgundy-300" />
            <h3 className="text-sm font-bold text-titanium-900 dark:text-titanium-50">
              {lang === 'my'
                ? 'KBZPay & WavePay QR လက်ခံမည့် အကောင့်ဆက်တင်'
                : 'KBZPay & WavePay QR Merchant Settings'}
            </h3>
          </div>
          <button
            type="submit"
            disabled={savingConfig}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 disabled:opacity-50 rounded-lg transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            {savingConfig
              ? lang === 'my'
                ? 'သိမ်းနေသည်...'
                : 'Saving...'
              : lang === 'my'
              ? 'QR ဆက်တင်သိမ်းမည်'
              : 'Save QR Settings'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* KBZPay Card */}
          <div className="p-4 rounded-xl border border-titanium-200 dark:border-titanium-800 bg-titanium-50 dark:bg-titanium-950/60 space-y-3">
            <div className="text-xs font-bold text-[#0052A5] dark:text-sky-400">
              KBZPay (KPay)
            </div>
            <input
              type="text"
              value={config.kpayAccountName}
              onChange={(e) => setConfig((p) => ({ ...p, kpayAccountName: e.target.value }))}
              placeholder="Account Name"
              className="w-full px-3 py-1.5 text-xs bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 rounded-lg"
            />
            <input
              type="text"
              value={config.kpayNumber}
              onChange={(e) => setConfig((p) => ({ ...p, kpayNumber: e.target.value }))}
              placeholder="09970340032"
              className="w-full px-3 py-1.5 text-xs font-mono-num bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 rounded-lg"
            />
            <div className="flex items-center gap-3">
              {config.kpayQrImage ? (
                <img
                  src={config.kpayQrImage}
                  alt="KPay QR"
                  className="w-14 h-14 rounded-lg object-contain bg-white border border-titanium-200"
                />
              ) : (
                <div className="w-14 h-14 rounded-lg bg-white dark:bg-titanium-900 border border-dashed border-titanium-300 dark:border-titanium-700 flex items-center justify-center text-[10px] text-titanium-400 text-center p-1">
                  Auto QR
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 rounded-md cursor-pointer hover:border-burgundy-500">
                  <ImagePlus className="w-3.5 h-3.5" />
                  {lang === 'my' ? 'KPay QR ပုံတင်မည်' : 'Upload KPay QR'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleUploadQr('kpayQrImage', e)}
                    className="hidden"
                  />
                </label>
                {config.kpayQrImage && (
                  <button
                    type="button"
                    disabled={savingConfig}
                    onClick={() => void handleRemoveQr('kpayQrImage')}
                    className="inline-flex items-center gap-1 text-[11px] text-red-600 hover:underline disabled:opacity-50"
                  >
                    <Trash2 className="w-3 h-3" />
                    {lang === 'my' ? 'ပုံဖယ်မည်' : 'Remove'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* WavePay Card */}
          <div className="p-4 rounded-xl border border-titanium-200 dark:border-titanium-800 bg-titanium-50 dark:bg-titanium-950/60 space-y-3">
            <div className="text-xs font-bold text-amber-600 dark:text-amber-400">WavePay</div>
            <input
              type="text"
              value={config.waveAccountName}
              onChange={(e) => setConfig((p) => ({ ...p, waveAccountName: e.target.value }))}
              placeholder="Account Name"
              className="w-full px-3 py-1.5 text-xs bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 rounded-lg"
            />
            <input
              type="text"
              value={config.waveNumber}
              onChange={(e) => setConfig((p) => ({ ...p, waveNumber: e.target.value }))}
              placeholder="09970340032"
              className="w-full px-3 py-1.5 text-xs font-mono-num bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 rounded-lg"
            />
            <div className="flex items-center gap-3">
              {config.waveQrImage ? (
                <img
                  src={config.waveQrImage}
                  alt="WavePay QR"
                  className="w-14 h-14 rounded-lg object-contain bg-white border border-titanium-200"
                />
              ) : (
                <div className="w-14 h-14 rounded-lg bg-white dark:bg-titanium-900 border border-dashed border-titanium-300 dark:border-titanium-700 flex items-center justify-center text-[10px] text-titanium-400 text-center p-1">
                  Auto QR
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 rounded-md cursor-pointer hover:border-burgundy-500">
                  <ImagePlus className="w-3.5 h-3.5" />
                  {lang === 'my' ? 'Wave QR ပုံတင်မည်' : 'Upload Wave QR'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleUploadQr('waveQrImage', e)}
                    className="hidden"
                  />
                </label>
                {config.waveQrImage && (
                  <button
                    type="button"
                    disabled={savingConfig}
                    onClick={() => void handleRemoveQr('waveQrImage')}
                    className="inline-flex items-center gap-1 text-[11px] text-red-600 hover:underline disabled:opacity-50"
                  >
                    <Trash2 className="w-3 h-3" />
                    {lang === 'my' ? 'ပုံဖယ်မည်' : 'Remove'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Viber Contact */}
          <div className="p-4 rounded-xl border border-titanium-200 dark:border-titanium-800 bg-titanium-50 dark:bg-titanium-950/60 space-y-3">
            <div className="text-xs font-bold text-titanium-900 dark:text-titanium-100">
              {lang === 'my' ? 'ဆက်သွယ်ရန် Viber ဖုန်း' : 'Support Viber Number'}
            </div>
            <input
              type="text"
              value={config.viberPhone}
              onChange={(e) => setConfig((p) => ({ ...p, viberPhone: e.target.value }))}
              placeholder="09970340032"
              className="w-full px-3 py-1.5 text-xs font-mono-num bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 rounded-lg"
            />
            <p className="text-[11px] text-titanium-500 dark:text-titanium-400 leading-relaxed">
              {lang === 'my'
                ? 'KBZPay / WavePay App ထဲမှ "Receive QR" Screenshot ကို တိုက်ရိုက်တင်ပေးပါ (စနစ်မှ QR အကွက်ကို အလိုအလျောက် ကြည်လင်အောင် ဖြတ်တောက်ပေးပါမည်)။ QR ပုံမတင်သေးပါက ဖုန်းနံပါတ်ဖြင့် တိုက်ရိုက်ငွေလွှဲရန် ပြသပေးပါမည်။'
                : 'Upload your Receive QR screenshot from KBZPay or WavePay — the app automatically crops and verifies the QR square. If no QR is uploaded, customers see your direct transfer phone number.'}
            </p>
          </div>
        </div>
      </form>

      {/* Section 2: Customer Billing Orders & Screenshots */}
      <div className="bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-burgundy-700 dark:text-burgundy-300" />
            <h3 className="text-sm font-bold text-titanium-900 dark:text-titanium-50">
              {lang === 'my'
                ? `ဝယ်ယူမှု / ငွေလွှဲ Screenshot စာရင်း (${orders.length})`
                : `Submitted Payment Orders (${orders.length})`}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'pending', 'approved', 'rejected'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                  statusFilter === st
                    ? 'bg-burgundy-700 text-white border-burgundy-700'
                    : 'bg-titanium-50 dark:bg-titanium-950 text-titanium-600 dark:text-titanium-300 border-titanium-200 dark:border-titanium-700'
                }`}
              >
                {st === 'all'
                  ? lang === 'my'
                    ? 'အားလုံး'
                    : 'All'
                  : st === 'pending'
                  ? lang === 'my'
                    ? 'စစ်ဆေးရန်'
                    : 'Pending'
                  : st === 'approved'
                  ? lang === 'my'
                    ? 'အတည်ပြုပြီး'
                    : 'Approved'
                  : lang === 'my'
                  ? 'ငြင်းပယ်ထား'
                  : 'Rejected'}
              </button>
            ))}

            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loadingOrders}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-titanium-100 dark:bg-titanium-800 hover:bg-titanium-200 dark:hover:bg-titanium-700 rounded-lg"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingOrders ? 'animate-spin' : ''}`} />
              {lang === 'my' ? 'ပြန်စစ်' : 'Refresh'}
            </button>
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="py-8 text-center text-xs text-titanium-500 dark:text-titanium-400">
            {lang === 'my' ? 'ငွေလွှဲတင်ပြထားသော စာရင်းမရှိသေးပါ။' : 'No billing orders found.'}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredOrders.map((ord) => {
              const busy = busyOrderId === ord.id;
              return (
                <div
                  key={ord.id}
                  className="p-4 rounded-xl border border-titanium-200 dark:border-titanium-800 bg-titanium-50/70 dark:bg-titanium-950/60 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    {ord.screenshotUrl ? (
                      <button
                        type="button"
                        onClick={() => setPreviewOrder(ord)}
                        className="w-16 h-16 rounded-xl overflow-hidden border border-titanium-300 dark:border-titanium-700 shrink-0 hover:ring-2 hover:ring-burgundy-500 transition-all"
                        title={lang === 'my' ? 'Screenshot အကြီးကြည့်မည်' : 'View Screenshot'}
                      >
                        <img
                          src={ord.screenshotUrl}
                          alt="Receipt screenshot"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ) : (
                      <div className="w-16 h-16 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-[10px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0 text-center p-1">
                        FREE TRIAL
                      </div>
                    )}

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs sm:text-sm font-bold text-titanium-900 dark:text-titanium-50">
                          {ord.packageName} ({ord.durationDays} {lang === 'my' ? 'ရက်' : 'd'})
                        </span>
                        <span className="text-xs font-extrabold font-mono-num text-burgundy-700 dark:text-burgundy-300">
                          {ord.amountMmk === 0
                            ? 'FREE'
                            : `${ord.amountMmk.toLocaleString('en-US')} mmk`}
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700">
                          {ord.paymentMethod}
                        </span>
                        {ord.transactionRef && ord.paymentMethod !== 'free_trial' && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-mono-num font-bold bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                            Tx: {ord.transactionRef}
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-titanium-700 dark:text-titanium-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>{ord.customerName || '—'}</span>
                        {ord.customerPhone && (
                          <span className="font-mono-num">{ord.customerPhone}</span>
                        )}
                        {ord.customerEmail && <span>{ord.customerEmail}</span>}
                        {ord.currentPassCode && (
                          <span className="font-mono-num text-burgundy-700 dark:text-burgundy-300">
                            Renewing: {ord.currentPassCode}
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] font-mono-num text-titanium-500 dark:text-titanium-400">
                        {ord.createdAtMs ? formatExpiryDate(ord.createdAtMs) : ''} · ID: {ord.id}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {ord.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleApproveOrder(ord)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {lang === 'my'
                            ? ord.currentPassCode
                              ? 'အတည်ပြုပြီး သက်တမ်းတိုးမည်'
                              : 'အတည်ပြုပြီး Pass ထုတ်မည်'
                            : ord.currentPassCode
                            ? 'Approve & Extend'
                            : 'Approve & Issue Pass'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRejectOrder(ord)}
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 border border-red-200 dark:border-red-900 rounded-lg transition-colors"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          {lang === 'my' ? 'ငြင်းပယ်' : 'Reject'}
                        </button>
                      </>
                    ) : ord.status === 'approved' ? (
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {lang === 'my' ? 'အတည်ပြုပြီး' : 'Approved'}
                        </span>
                        {ord.issuedPassCode && (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(ord.issuedPassCode);
                              showToast(`Copied ${ord.issuedPassCode}`, 'success');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono-num font-bold bg-white dark:bg-titanium-900 border border-titanium-300 dark:border-titanium-700 hover:border-burgundy-500"
                          >
                            <KeyRound className="w-3 h-3 text-burgundy-600" />
                            <span>{ord.issuedPassCode}</span>
                            <Copy className="w-3 h-3 text-titanium-400" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300">
                        <Clock3 className="w-3.5 h-3.5" />
                        {lang === 'my' ? 'ငြင်းပယ်ထား' : 'Rejected'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Screenshot Lightbox */}
      {previewOrder && previewOrder.screenshotUrl && (
        <div
          className="fixed inset-0 z-50 bg-titanium-950/80 flex items-center justify-center p-4"
          onClick={() => setPreviewOrder(null)}
        >
          <div
            className="max-w-md w-full bg-white dark:bg-titanium-900 rounded-2xl border border-titanium-200 dark:border-titanium-800 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-titanium-200 dark:border-titanium-800">
              <div className="text-xs font-bold text-titanium-900 dark:text-titanium-50">
                {previewOrder.paymentMethod.toUpperCase()} · Tx: {previewOrder.transactionRef} ·{' '}
                {previewOrder.amountMmk.toLocaleString('en-US')} mmk
              </div>
              <button
                type="button"
                onClick={() => setPreviewOrder(null)}
                className="p-1 text-titanium-500 hover:text-titanium-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-titanium-100 dark:bg-titanium-950 flex items-center justify-center">
              <img
                src={previewOrder.screenshotUrl}
                alt="Customer payment screenshot"
                className="max-h-[70vh] w-auto rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
