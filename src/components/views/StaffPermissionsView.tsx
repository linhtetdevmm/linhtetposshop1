import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  Edit3,
  KeyRound,
  Lock,
  Plus,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserCog,
  UserX,
  X,
} from 'lucide-react';
import { usePos } from '../../context/PosContext';
import { useT, type TranslationKey } from '../../i18n/translations';
import {
  ADMIN_ALL_PERMISSIONS,
  STAFF_PRESET_PERMISSIONS,
  type ShopStaffMember,
  type StaffPermissions,
  type StaffPresetKey,
} from '../../types/pos';

export const STAFF_PAGE_PERMISSION_KEYS: (keyof StaffPermissions)[] = [
  'viewDashboard',
  'usePos',
  'viewProducts',
  'useBarcodes',
  'viewPurchases',
  'viewStock',
  'viewDebts',
  'viewExpenses',
  'viewDelivery',
  'viewReports',
  'switchBranches',
  'viewSettings',
];

export const STAFF_ACTION_PERMISSION_KEYS: (keyof StaffPermissions)[] = [
  'viewCostAndProfit',
  'manageProducts',
  'deleteProducts',
  'giveDiscounts',
  'editOrDeleteSales',
  'adjustStock',
  'manageDebtsAndExpenses',
  'deleteRecords',
];

export const STAFF_PERMISSION_KEYS: (keyof StaffPermissions)[] = [
  ...STAFF_PAGE_PERMISSION_KEYS,
  ...STAFF_ACTION_PERMISSION_KEYS,
];

export const StaffPermissionsView: React.FC = () => {
  const {
    lang,
    activeRole,
    staffMembers,
    hasAdminPin,
    setAdminPin,
    saveStaffMember,
    deleteStaffMember,
    toggleStaffActive,
    switchToStaff,
    showToast,
  } = usePos();
  const t = useT(lang);

  // Admin PIN form
  const [adminPinInput, setAdminPinInput] = useState('');
  const [adminPinConfirm, setAdminPinConfirm] = useState('');
  const [pinError, setPinError] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  // Add / Edit staff modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<ShopStaffMember | null>(null);
  const [name, setName] = useState('');
  const [position, setPosition] = useState('');
  const [active, setActive] = useState(true);
  const [staffPin, setStaffPin] = useState('');
  const [clearStaffPin, setClearStaffPin] = useState(false);
  const [permissions, setPermissions] = useState<StaffPermissions>(() => ({
    ...STAFF_PRESET_PERMISSIONS.cashier,
  }));
  const [savingStaff, setSavingStaff] = useState(false);
  const [formError, setFormError] = useState('');

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<ShopStaffMember | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Quick Switch Staff PIN modal
  const [switchPinTarget, setSwitchPinTarget] = useState<ShopStaffMember | null>(null);
  const [switchPinValue, setSwitchPinValue] = useState('');
  const [switchPinError, setSwitchPinError] = useState('');

  const enabledCountForForm = useMemo(
    () => STAFF_PERMISSION_KEYS.reduce((acc, k) => (permissions[k] ? acc + 1 : acc), 0),
    [permissions]
  );

  if (activeRole !== 'admin') {
    return (
      <div className="bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-xl p-8 text-center space-y-2">
        <Shield className="w-8 h-8 text-burgundy-700 dark:text-burgundy-300 mx-auto" />
        <h2 className="text-base font-bold text-titanium-900 dark:text-titanium-50">
          {t('permissionDeniedToast')}
        </h2>
      </div>
    );
  }

  const handleSaveAdminPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    const p1 = adminPinInput.trim();
    const p2 = adminPinConfirm.trim();
    if (p1.length < 4) {
      setPinError(t('pinTooShort'));
      return;
    }
    if (p1 !== p2) {
      setPinError(t('pinMismatch'));
      return;
    }
    setSavingPin(true);
    const ok = await setAdminPin(p1);
    setSavingPin(false);
    if (ok) {
      setAdminPinInput('');
      setAdminPinConfirm('');
    }
  };

  const openCreateModal = () => {
    setEditingMember(null);
    setName('');
    setPosition(lang === 'my' ? 'ငွေကိုင် (Cashier)' : 'Cashier');
    setActive(true);
    setStaffPin('');
    setClearStaffPin(false);
    setPermissions({ ...STAFF_PRESET_PERMISSIONS.cashier });
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (member: ShopStaffMember) => {
    setEditingMember(member);
    setName(member.name);
    setPosition(member.position);
    setActive(member.active);
    setStaffPin('');
    setClearStaffPin(false);
    setPermissions({ ...member.permissions });
    setFormError('');
    setModalOpen(true);
  };

  const applyPreset = (presetKey: StaffPresetKey) => {
    setPermissions({ ...STAFF_PRESET_PERMISSIONS[presetKey] });
  };

  const togglePermission = (key: keyof StaffPermissions) => {
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setGroupPermissions = (keys: (keyof StaffPermissions)[], value: boolean) => {
    setPermissions((prev) => {
      const next = { ...prev };
      keys.forEach((k) => {
        next[k] = value;
      });
      return next;
    });
  };

  const handleSubmitStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!name.trim()) {
      setFormError(lang === 'my' ? 'ဝန်ထမ်းအမည် ထည့်သွင်းပါ။' : 'Enter staff name.');
      return;
    }
    if (!clearStaffPin && staffPin.trim().length > 0 && staffPin.trim().length < 4) {
      setFormError(t('pinTooShort'));
      return;
    }
    setSavingStaff(true);
    const ok = await saveStaffMember(
      {
        name: name.trim(),
        position: position.trim() || 'Staff',
        pin: clearStaffPin ? undefined : staffPin.trim() || undefined,
        clearPin: clearStaffPin,
        active,
        permissions,
      },
      editingMember?.id
    );
    setSavingStaff(false);
    if (ok) setModalOpen(false);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    await deleteStaffMember(deleteTarget.id);
    setDeleting(false);
    setDeleteTarget(null);
  };

  const handleSwitchStaffClick = async (member: ShopStaffMember) => {
    if (!hasAdminPin) {
      showToast(t('setupAdminPinFirstHint'), 'error');
      return;
    }
    if (member.pinHash) {
      setSwitchPinTarget(member);
      setSwitchPinValue('');
      setSwitchPinError('');
      return;
    }
    await switchToStaff(member.id, '');
  };

  const handleConfirmQuickSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!switchPinTarget) return;
    setSwitchPinError('');
    const res = await switchToStaff(switchPinTarget.id, switchPinValue);
    if (!res.ok) {
      setSwitchPinError(res.error || t('incorrectPin'));
      return;
    }
    setSwitchPinTarget(null);
  };

  const presets: { key: StaffPresetKey; label: string }[] = [
    { key: 'cashier', label: t('presetCashier') },
    { key: 'stock_clerk', label: t('presetStockClerk') },
    { key: 'manager', label: t('presetManager') },
    { key: 'full_staff', label: t('presetFullStaff') },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-titanium-900 dark:text-titanium-50 flex items-center gap-2">
            <UserCog className="w-5 h-5 text-burgundy-700 dark:text-burgundy-300" />
            <span>{t('navStaff')}</span>
          </h2>
          <p className="text-xs text-titanium-500 dark:text-titanium-400 mt-1">
            {t('adminPinSubtitle')}
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 rounded-xl shadow-xs transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          {t('addStaffMember')}
        </button>
      </div>

      {/* Admin Security PIN Card */}
      <section className="bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-burgundy-700 dark:text-burgundy-300" />
              <h3 className="text-sm font-bold text-titanium-900 dark:text-titanium-50">
                {t('adminPinTitle')}
              </h3>
              <span className="text-xs text-titanium-500 dark:text-titanium-400">
                ·{' '}
                <span
                  className={
                    hasAdminPin
                      ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                      : 'font-semibold text-amber-600 dark:text-amber-400'
                  }
                >
                  {hasAdminPin
                    ? lang === 'my'
                      ? 'သတ်မှတ်ပြီး'
                      : 'Configured'
                    : lang === 'my'
                    ? 'မသတ်မှတ်ရသေးပါ'
                    : 'Not set'}
                </span>
              </span>
            </div>
            <p className="text-xs text-titanium-500 dark:text-titanium-400">
              {t('adminPinSubtitle')}
            </p>
          </div>

          <form
            onSubmit={handleSaveAdminPin}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto"
          >
            <input
              type="password"
              inputMode="numeric"
              value={adminPinInput}
              onChange={(e) => setAdminPinInput(e.target.value)}
              placeholder={t('newPinPlaceholder')}
              className="px-3 py-2 text-xs bg-titanium-50 dark:bg-titanium-950 border border-titanium-300 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-500 sm:w-44"
            />
            <input
              type="password"
              inputMode="numeric"
              value={adminPinConfirm}
              onChange={(e) => setAdminPinConfirm(e.target.value)}
              placeholder={t('confirmPinPlaceholder')}
              className="px-3 py-2 text-xs bg-titanium-50 dark:bg-titanium-950 border border-titanium-300 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-500 sm:w-44"
            />
            <button
              type="submit"
              disabled={savingPin}
              className="px-4 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {savingPin ? '...' : hasAdminPin ? t('changeAdminPin') : t('setAdminPin')}
            </button>
          </form>
        </div>
        {pinError && (
          <p className="text-xs font-medium text-red-600 dark:text-red-400 mt-2">{pinError}</p>
        )}
      </section>

      {/* Staff Profiles Grid */}
      {staffMembers.length === 0 ? (
        <div className="bg-white dark:bg-titanium-900 border border-dashed border-titanium-300 dark:border-titanium-700 rounded-xl p-10 text-center space-y-3">
          <UserCheck className="w-9 h-9 text-titanium-400 mx-auto" />
          <p className="text-sm text-titanium-600 dark:text-titanium-300 max-w-md mx-auto">
            {t('staffEmptyHint')}
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 rounded-lg transition-colors"
          >
            <Plus className="w-4 h-4" />
            {t('addStaffMember')}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {staffMembers.map((member) => {
            const enabledCount = STAFF_PERMISSION_KEYS.reduce(
              (acc, k) => (member.permissions[k] ? acc + 1 : acc),
              0
            );
            const activePermLabels = STAFF_PERMISSION_KEYS.filter(
              (k) => member.permissions[k]
            ).slice(0, 4);

            return (
              <div
                key={member.id}
                className="bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-titanium-900 dark:text-titanium-50 truncate">
                        {member.name}
                      </h3>
                      <div className="flex items-center gap-1.5 text-xs text-titanium-500 dark:text-titanium-400 mt-0.5">
                        <span className="truncate">{member.position}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            member.active
                              ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                              : 'font-semibold text-red-600 dark:text-red-400'
                          }
                        >
                          {member.active ? t('staffActiveStatus') : t('staffInactiveStatus')}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {member.pinHash && (
                        <span
                          title="PIN Protected"
                          className="p-1.5 rounded-lg bg-titanium-100 dark:bg-titanium-800 text-titanium-600 dark:text-titanium-300"
                        >
                          <Lock className="w-3.5 h-3.5" />
                        </span>
                      )}
                      <span className="px-2 py-1 text-xs font-mono-num font-bold rounded-lg bg-burgundy-50 dark:bg-burgundy-950/60 text-burgundy-800 dark:text-burgundy-200 border border-burgundy-200/70 dark:border-burgundy-800">
                        {enabledCount}/{STAFF_PERMISSION_KEYS.length}
                      </span>
                    </div>
                  </div>

                  {/* Brief Permission Preview (clean unboxed text list) */}
                  <div className="text-xs text-titanium-600 dark:text-titanium-300 space-y-1 border-t border-titanium-100 dark:border-titanium-800 pt-3">
                    <div className="text-[11px] font-semibold text-titanium-500 dark:text-titanium-400">
                      {enabledCount} {t('permissionsEnabledCount')}
                    </div>
                    {activePermLabels.length > 0 ? (
                      <p className="text-xs text-titanium-700 dark:text-titanium-300 leading-relaxed">
                        {activePermLabels
                          .map((k) => t(`perm_${k}` as TranslationKey))
                          .join(' · ')}
                        {enabledCount > activePermLabels.length
                          ? ` · +${enabledCount - activePermLabels.length}`
                          : ''}
                      </p>
                    ) : (
                      <p className="text-xs text-titanium-400">
                        {lang === 'my' ? 'လုပ်ပိုင်ခွင့် မရွေးရသေးပါ' : 'No permissions enabled'}
                      </p>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="pt-3 border-t border-titanium-100 dark:border-titanium-800 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!member.active}
                    onClick={() => handleSwitchStaffClick(member)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    {t('switchToStaffMode')}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(member)}
                    title={t('editStaffMember')}
                    className="p-2 text-titanium-700 dark:text-titanium-200 bg-titanium-100 hover:bg-titanium-200 dark:bg-titanium-800 dark:hover:bg-titanium-700 rounded-lg transition-colors"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleStaffActive(member.id)}
                    title={member.active ? t('staffInactiveStatus') : t('staffActiveStatus')}
                    className={`p-2 rounded-lg transition-colors ${
                      member.active
                        ? 'text-amber-700 dark:text-amber-300 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 dark:hover:bg-amber-900/50'
                        : 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50'
                    }`}
                  >
                    {member.active ? (
                      <UserX className="w-4 h-4" />
                    ) : (
                      <UserCheck className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(member)}
                    title={t('delete')}
                    className="p-2 text-red-600 dark:text-red-400 bg-red-50 hover:bg-red-100 dark:bg-red-950/50 dark:hover:bg-red-900/50 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Staff & Permission Matrix Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-titanium-950/60 backdrop-blur-[1px]"
            onClick={() => setModalOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingMember ? t('editStaffMember') : t('addStaffMember')}
            className="relative z-10 w-full max-w-3xl bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="px-5 py-4 border-b border-titanium-200 dark:border-titanium-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldCheck className="w-5 h-5 text-burgundy-700 dark:text-burgundy-300 shrink-0" />
                <h3 className="text-base font-bold text-titanium-900 dark:text-titanium-50 truncate">
                  {editingMember ? t('editStaffMember') : t('addStaffMember')}
                </h3>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-xs font-mono-num font-semibold text-burgundy-700 dark:text-burgundy-300">
                  {enabledCountForForm}/{STAFF_PERMISSION_KEYS.length}
                </span>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-1.5 text-titanium-400 hover:text-titanium-700 dark:hover:text-titanium-200 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmitStaff} className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Basic Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-titanium-700 dark:text-titanium-300 mb-1.5">
                    {t('staffName')} *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={lang === 'my' ? 'ဥပမာ - မအေးအေး' : 'e.g. Aye Aye'}
                    className="w-full px-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-300 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-titanium-700 dark:text-titanium-300 mb-1.5">
                    {t('staffPosition')}
                  </label>
                  <input
                    type="text"
                    value={position}
                    onChange={(e) => setPosition(e.target.value)}
                    placeholder={lang === 'my' ? 'ငွေကိုင် / မန်နေဂျာ' : 'Cashier / Manager'}
                    className="w-full px-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-300 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-titanium-700 dark:text-titanium-300 mb-1.5">
                    {t('staffPinOptional')}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    disabled={clearStaffPin}
                    value={staffPin}
                    onChange={(e) => setStaffPin(e.target.value)}
                    placeholder={
                      editingMember?.pinHash
                        ? lang === 'my'
                          ? 'ပြောင်းလိုမှ PIN အသစ်ထည့်ပါ'
                          : 'Leave blank to keep existing PIN'
                        : t('newPinPlaceholder')
                    }
                    className="w-full px-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-300 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-500 disabled:opacity-50"
                  />
                  {editingMember?.pinHash && (
                    <label className="inline-flex items-center gap-2 mt-1.5 text-xs text-titanium-600 dark:text-titanium-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={clearStaffPin}
                        onChange={(e) => setClearStaffPin(e.target.checked)}
                        className="rounded border-titanium-300 text-burgundy-700 focus:ring-burgundy-500"
                      />
                      <span>{lang === 'my' ? 'PIN ဖယ်ရှားမည်' : 'Remove staff PIN'}</span>
                    </label>
                  )}
                </div>

                <div className="flex items-end pb-1">
                  <label className="inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border border-titanium-200 dark:border-titanium-700 bg-titanium-50 dark:bg-titanium-950 cursor-pointer w-full">
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={(e) => setActive(e.target.checked)}
                      className="rounded border-titanium-300 text-burgundy-700 focus:ring-burgundy-500"
                    />
                    <span className="text-xs font-semibold text-titanium-800 dark:text-titanium-200">
                      {t('staffActiveStatus')}
                    </span>
                  </label>
                </div>
              </div>

              {/* Quick Role Presets */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-titanium-800 dark:text-titanium-200">
                    {t('quickRolePresets')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPermissions({ ...ADMIN_ALL_PERMISSIONS })}
                    className="text-xs font-semibold text-burgundy-700 dark:text-burgundy-300 hover:underline"
                  >
                    {lang === 'my' ? 'အားလုံးရွေးမည် (20/20)' : 'Select All (20/20)'}
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {presets.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyPreset(p.key)}
                      className="px-3 py-2 text-xs font-semibold text-titanium-800 dark:text-titanium-100 bg-titanium-100 hover:bg-burgundy-50 hover:text-burgundy-800 dark:bg-titanium-800 dark:hover:bg-burgundy-950/60 dark:hover:text-burgundy-200 border border-titanium-200 dark:border-titanium-700 rounded-lg transition-colors text-center truncate"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Group 1: Pages */}
              <div className="space-y-2.5 border-t border-titanium-200 dark:border-titanium-800 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-titanium-900 dark:text-titanium-100">
                    {t('permGroupPages')} ({STAFF_PAGE_PERMISSION_KEYS.length})
                  </h4>
                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => setGroupPermissions(STAFF_PAGE_PERMISSION_KEYS, true)}
                      className="font-semibold text-burgundy-700 dark:text-burgundy-300 hover:underline"
                    >
                      {lang === 'my' ? 'အားလုံးဖွင့်' : 'All On'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroupPermissions(STAFF_PAGE_PERMISSION_KEYS, false)}
                      className="font-medium text-titanium-500 hover:text-titanium-800 dark:hover:text-titanium-200 hover:underline"
                    >
                      {lang === 'my' ? 'အားလုံးပိတ်' : 'Clear'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {STAFF_PAGE_PERMISSION_KEYS.map((key) => {
                    const checked = permissions[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => togglePermission(key)}
                        className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg border text-left transition-colors ${
                          checked
                            ? 'bg-burgundy-50/70 dark:bg-burgundy-950/40 border-burgundy-300 dark:border-burgundy-800 text-burgundy-950 dark:text-burgundy-100'
                            : 'bg-white dark:bg-titanium-950 border-titanium-200 dark:border-titanium-800 text-titanium-600 dark:text-titanium-400 hover:bg-titanium-50 dark:hover:bg-titanium-800/40'
                        }`}
                      >
                        <span className="text-xs font-medium leading-snug">
                          {t(`perm_${key}` as TranslationKey)}
                        </span>
                        <span
                          className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                            checked
                              ? 'bg-burgundy-700 border-burgundy-700 text-white dark:bg-burgundy-500 dark:border-burgundy-500'
                              : 'bg-white dark:bg-titanium-900 border-titanium-300 dark:border-titanium-700'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Group 2: Actions */}
              <div className="space-y-2.5 border-t border-titanium-200 dark:border-titanium-800 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-titanium-900 dark:text-titanium-100">
                    {t('permGroupActions')} ({STAFF_ACTION_PERMISSION_KEYS.length})
                  </h4>
                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => setGroupPermissions(STAFF_ACTION_PERMISSION_KEYS, true)}
                      className="font-semibold text-burgundy-700 dark:text-burgundy-300 hover:underline"
                    >
                      {lang === 'my' ? 'အားလုံးဖွင့်' : 'All On'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroupPermissions(STAFF_ACTION_PERMISSION_KEYS, false)}
                      className="font-medium text-titanium-500 hover:text-titanium-800 dark:hover:text-titanium-200 hover:underline"
                    >
                      {lang === 'my' ? 'အားလုံးပိတ်' : 'Clear'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {STAFF_ACTION_PERMISSION_KEYS.map((key) => {
                    const checked = permissions[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => togglePermission(key)}
                        className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg border text-left transition-colors ${
                          checked
                            ? 'bg-burgundy-50/70 dark:bg-burgundy-950/40 border-burgundy-300 dark:border-burgundy-800 text-burgundy-950 dark:text-burgundy-100'
                            : 'bg-white dark:bg-titanium-950 border-titanium-200 dark:border-titanium-800 text-titanium-600 dark:text-titanium-400 hover:bg-titanium-50 dark:hover:bg-titanium-800/40'
                        }`}
                      >
                        <span className="text-xs font-medium leading-snug">
                          {t(`perm_${key}` as TranslationKey)}
                        </span>
                        <span
                          className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                            checked
                              ? 'bg-burgundy-700 border-burgundy-700 text-white dark:bg-burgundy-500 dark:border-burgundy-500'
                              : 'bg-white dark:bg-titanium-900 border-titanium-300 dark:border-titanium-700'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {formError && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400">{formError}</p>
              )}

              <div className="pt-3 border-t border-titanium-200 dark:border-titanium-800 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-titanium-700 dark:text-titanium-200 bg-titanium-100 hover:bg-titanium-200 dark:bg-titanium-800 dark:hover:bg-titanium-700 rounded-lg transition-colors"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingStaff}
                  className="px-5 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 disabled:opacity-50 rounded-lg transition-colors"
                >
                  {savingStaff ? '...' : t('save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Staff Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-titanium-950/60 backdrop-blur-[1px]"
            onClick={() => setDeleteTarget(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            className="relative z-10 w-full max-w-sm bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 rounded-xl shadow-xl p-5 space-y-4"
          >
            <div className="space-y-1.5">
              <h3 className="text-sm font-bold text-titanium-900 dark:text-titanium-50">
                {t('confirmDeleteStaffTitle')}
              </h3>
              <p className="text-xs text-titanium-500 dark:text-titanium-400 leading-relaxed">
                <span className="font-semibold text-titanium-800 dark:text-titanium-200">
                  {deleteTarget.name}
                </span>{' '}
                — {t('confirmDeleteStaffDesc')}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 text-xs font-semibold text-titanium-700 dark:text-titanium-200 bg-titanium-100 hover:bg-titanium-200 dark:bg-titanium-800 dark:hover:bg-titanium-700 rounded-lg"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg"
              >
                {deleting ? '...' : t('delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Switch Staff PIN Prompt */}
      {switchPinTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-titanium-950/60 backdrop-blur-[1px]"
            onClick={() => setSwitchPinTarget(null)}
          />
          <form
            onSubmit={handleConfirmQuickSwitch}
            className="relative z-10 w-full max-w-sm bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 rounded-xl shadow-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-titanium-900 dark:text-titanium-50 truncate">
                {switchPinTarget.name} — {t('staffPinPrompt')}
              </h3>
              <button
                type="button"
                onClick={() => setSwitchPinTarget(null)}
                className="p-1 text-titanium-400 hover:text-titanium-700 dark:hover:text-titanium-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              value={switchPinValue}
              onChange={(e) => setSwitchPinValue(e.target.value)}
              placeholder="••••"
              className="w-full px-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-300 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-500"
            />
            {switchPinError && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">
                {switchPinError}
              </p>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSwitchPinTarget(null)}
                className="px-3.5 py-2 text-xs font-semibold text-titanium-700 dark:text-titanium-200 bg-titanium-100 hover:bg-titanium-200 dark:bg-titanium-800 rounded-lg"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 rounded-lg"
              >
                {t('switchToStaffMode')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
