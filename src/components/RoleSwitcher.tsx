import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRightLeft,
  KeyRound,
  Lock,
  Shield,
  ShieldAlert,
  Unlock,
  UserCheck,
  UserCog,
  X,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { useT } from '../i18n/translations';
import { STAFF_PERMISSION_KEYS } from './views/StaffPermissionsView';

interface RoleSwitcherProps {
  onManageStaff: () => void;
}

export const RoleSwitcher: React.FC<RoleSwitcherProps> = ({ onManageStaff }) => {
  const {
    lang,
    isAdmin,
    activeRole,
    activeStaff,
    staffMembers,
    hasAdminPin,
    setAdminPin,
    switchToStaff,
    switchToAdmin,
  } = usePos();
  const t = useT(lang);

  const [open, setOpen] = useState(false);

  // Admin PIN creation (when !hasAdminPin)
  const [newAdminPin, setNewAdminPin] = useState('');
  const [confirmAdminPin, setConfirmAdminPin] = useState('');
  const [pinSetupError, setPinSetupError] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  // Staff PIN prompt (when switching to staff with pinHash)
  const [pendingStaffId, setPendingStaffId] = useState<string | null>(null);
  const [staffPinInput, setStaffPinInput] = useState('');
  const [staffSwitchError, setStaffSwitchError] = useState('');

  // Admin unlock prompt (when activeRole === 'staff')
  const [unlockPin, setUnlockPin] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [switching, setSwitching] = useState(false);

  const activeStaffList = useMemo(
    () => staffMembers.filter((s) => s.active),
    [staffMembers]
  );

  const pendingStaff = useMemo(
    () => activeStaffList.find((s) => s.id === pendingStaffId) || null,
    [activeStaffList, pendingStaffId]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const resetModalState = () => {
    setNewAdminPin('');
    setConfirmAdminPin('');
    setPinSetupError('');
    setPendingStaffId(null);
    setStaffPinInput('');
    setStaffSwitchError('');
    setUnlockPin('');
    setUnlockError('');
  };

  const handleOpen = () => {
    resetModalState();
    setOpen(true);
  };

  const handleSetupAdminPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinSetupError('');
    const p1 = newAdminPin.trim();
    const p2 = confirmAdminPin.trim();
    if (p1.length < 4) {
      setPinSetupError(t('pinTooShort'));
      return;
    }
    if (p1 !== p2) {
      setPinSetupError(t('pinMismatch'));
      return;
    }
    setSavingPin(true);
    const ok = await setAdminPin(p1);
    setSavingPin(false);
    if (ok) {
      setNewAdminPin('');
      setConfirmAdminPin('');
    }
  };

  const handleSelectStaff = async (staffId: string, requiresPin: boolean) => {
    setStaffSwitchError('');
    if (requiresPin) {
      setPendingStaffId(staffId);
      setStaffPinInput('');
      return;
    }
    setSwitching(true);
    const res = await switchToStaff(staffId, '');
    setSwitching(false);
    if (!res.ok) {
      setStaffSwitchError(res.error || t('incorrectPin'));
      return;
    }
    setOpen(false);
  };

  const handleConfirmStaffPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingStaffId) return;
    setStaffSwitchError('');
    setSwitching(true);
    const res = await switchToStaff(pendingStaffId, staffPinInput);
    setSwitching(false);
    if (!res.ok) {
      setStaffSwitchError(res.error || t('incorrectPin'));
      return;
    }
    setOpen(false);
  };

  const handleUnlockAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError('');
    setSwitching(true);
    const res = await switchToAdmin(unlockPin, false);
    setSwitching(false);
    if (!res.ok) {
      setUnlockError(res.error || t('incorrectPin'));
      return;
    }
    setOpen(false);
  };

  const handleEmergencyUnlock = async () => {
    setUnlockError('');
    setSwitching(true);
    const res = await switchToAdmin('', true);
    setSwitching(false);
    if (res.ok) setOpen(false);
  };

  const countEnabledPerms = (perms: Record<string, boolean>) =>
    STAFF_PERMISSION_KEYS.reduce((acc, k) => (perms[k] ? acc + 1 : acc), 0);

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        title={t('switchRole')}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
          activeRole === 'admin'
            ? 'bg-burgundy-50 hover:bg-burgundy-100 text-burgundy-900 border-burgundy-200 dark:bg-burgundy-950/60 dark:hover:bg-burgundy-900/60 dark:text-burgundy-200 dark:border-burgundy-800'
            : 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 dark:text-amber-200 dark:border-amber-700'
        }`}
      >
        {activeRole === 'admin' ? (
          <Shield className="w-3.5 h-3.5 text-burgundy-700 dark:text-burgundy-300 shrink-0" />
        ) : (
          <UserCheck className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300 shrink-0" />
        )}
        <span className="max-w-[110px] sm:max-w-[140px] truncate">
          {activeRole === 'admin'
            ? lang === 'my'
              ? 'Admin'
              : 'Admin'
            : activeStaff?.name || t('roleStaffLabel')}
        </span>
        <ArrowRightLeft className="w-3 h-3 opacity-70 shrink-0" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto">
            <div
              className="fixed inset-0 bg-titanium-950/60 backdrop-blur-[1px]"
              onClick={() => setOpen(false)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t('switchRole')}
              className="relative z-10 w-full max-w-md max-h-[calc(100vh-2rem)] flex flex-col bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 rounded-xl shadow-xl overflow-hidden my-auto"
            >
              {/* Header */}
              <div className="px-5 py-4 border-b border-titanium-200 dark:border-titanium-800 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      activeRole === 'admin'
                        ? 'bg-burgundy-50 text-burgundy-700 dark:bg-burgundy-950 dark:text-burgundy-300'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                    }`}
                  >
                    {activeRole === 'admin' ? (
                      <Shield className="w-5 h-5" />
                    ) : (
                      <UserCheck className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-titanium-900 dark:text-titanium-50 truncate">
                      {t('switchRole')}
                    </h2>
                    <p className="text-xs text-titanium-500 dark:text-titanium-400 truncate">
                      {activeRole === 'admin'
                        ? t('roleAdminLabel')
                        : `${t('roleStaffLabel')} · ${activeStaff?.name || ''}`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1.5 text-titanium-400 hover:text-titanium-700 dark:hover:text-titanium-200 rounded-lg"
                  aria-label={t('close')}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 space-y-4 flex-1 overflow-y-auto">
              {activeRole === 'admin' ? (
                <>
                  {!hasAdminPin ? (
                    <form
                      onSubmit={handleSetupAdminPin}
                      className="p-4 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 space-y-3"
                    >
                      <div className="flex items-start gap-2.5">
                        <KeyRound className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
                        <div className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                          {t('setupAdminPinFirstHint')}
                        </div>
                      </div>
                      <div className="space-y-2">
                        <input
                          type="password"
                          inputMode="numeric"
                          value={newAdminPin}
                          onChange={(e) => setNewAdminPin(e.target.value)}
                          placeholder={t('newPinPlaceholder')}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-titanium-950 border border-titanium-300 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-500"
                        />
                        <input
                          type="password"
                          inputMode="numeric"
                          value={confirmAdminPin}
                          onChange={(e) => setConfirmAdminPin(e.target.value)}
                          placeholder={t('confirmPinPlaceholder')}
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-titanium-950 border border-titanium-300 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-500"
                        />
                      </div>
                      {pinSetupError && (
                        <p className="text-xs font-medium text-red-600 dark:text-red-400">
                          {pinSetupError}
                        </p>
                      )}
                      <button
                        type="submit"
                        disabled={savingPin}
                        className="w-full py-2 px-4 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 disabled:opacity-50 rounded-lg transition-colors"
                      >
                        {savingPin ? '...' : t('setAdminPin')}
                      </button>
                    </form>
                  ) : pendingStaff ? (
                    <form onSubmit={handleConfirmStaffPin} className="space-y-3">
                      <div className="p-3 rounded-lg bg-titanium-50 dark:bg-titanium-800/60 border border-titanium-200 dark:border-titanium-700 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-titanium-900 dark:text-titanium-100 truncate">
                            {pendingStaff.name}
                          </div>
                          <div className="text-xs text-titanium-500 dark:text-titanium-400 truncate">
                            {pendingStaff.position}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingStaffId(null);
                            setStaffPinInput('');
                            setStaffSwitchError('');
                          }}
                          className="text-xs font-medium text-burgundy-700 dark:text-burgundy-300 hover:underline shrink-0"
                        >
                          {t('cancel')}
                        </button>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-titanium-700 dark:text-titanium-300 mb-1.5">
                          {t('staffPinPrompt')}
                        </label>
                        <input
                          type="password"
                          inputMode="numeric"
                          autoFocus
                          value={staffPinInput}
                          onChange={(e) => setStaffPinInput(e.target.value)}
                          placeholder="••••"
                          className="w-full px-3 py-2 text-sm bg-white dark:bg-titanium-950 border border-titanium-300 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-500"
                        />
                      </div>
                      {staffSwitchError && (
                        <p className="text-xs font-medium text-red-600 dark:text-red-400">
                          {staffSwitchError}
                        </p>
                      )}
                      <button
                        type="submit"
                        disabled={switching}
                        className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 disabled:opacity-50 rounded-lg transition-colors"
                      >
                        {switching ? '...' : t('switchToStaffMode')}
                      </button>
                    </form>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="text-xs font-semibold text-titanium-600 dark:text-titanium-300">
                        {t('switchToStaffMode')}
                      </div>

                      {staffSwitchError && (
                        <p className="text-xs font-medium text-red-600 dark:text-red-400">
                          {staffSwitchError}
                        </p>
                      )}

                      {activeStaffList.length === 0 ? (
                        <div className="p-4 rounded-xl border border-dashed border-titanium-300 dark:border-titanium-700 text-center space-y-2">
                          <p className="text-xs text-titanium-500 dark:text-titanium-400 leading-relaxed">
                            {t('staffEmptyHint')}
                          </p>
                        </div>
                      ) : (
                        <div className="divide-y divide-titanium-100 dark:divide-titanium-800 border border-titanium-200 dark:border-titanium-800 rounded-xl overflow-hidden">
                          {activeStaffList.map((member) => {
                            const permCount = countEnabledPerms(
                              member.permissions as unknown as Record<string, boolean>
                            );
                            return (
                              <button
                                key={member.id}
                                type="button"
                                disabled={switching}
                                onClick={() =>
                                  handleSelectStaff(member.id, Boolean(member.pinHash))
                                }
                                className="w-full px-3.5 py-3 text-left flex items-center justify-between gap-3 hover:bg-burgundy-50/60 dark:hover:bg-titanium-800/70 transition-colors"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="text-sm font-semibold text-titanium-900 dark:text-titanium-100 truncate">
                                      {member.name}
                                    </span>
                                    {member.pinHash && (
                                      <Lock className="w-3.5 h-3.5 text-titanium-400 shrink-0" />
                                    )}
                                  </div>
                                  <div className="text-xs text-titanium-500 dark:text-titanium-400 truncate mt-0.5">
                                    {member.position} ·{' '}
                                    <span className="font-mono-num">
                                      {permCount}/{STAFF_PERMISSION_KEYS.length}
                                    </span>
                                  </div>
                                </div>
                                <span className="text-xs font-semibold text-burgundy-700 dark:text-burgundy-300 shrink-0">
                                  {t('switchRole')}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="pt-2 border-t border-titanium-100 dark:border-titanium-800">
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onManageStaff();
                      }}
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-burgundy-800 dark:text-burgundy-200 bg-burgundy-50 hover:bg-burgundy-100 dark:bg-burgundy-950/60 dark:hover:bg-burgundy-900/60 border border-burgundy-200 dark:border-burgundy-800 rounded-lg transition-colors"
                    >
                      <UserCog className="w-4 h-4" />
                      {t('navStaff')}
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 flex items-center gap-3">
                    <UserCheck className="w-5 h-5 text-amber-700 dark:text-amber-300 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-titanium-900 dark:text-titanium-100 truncate">
                        {activeStaff?.name || t('roleStaffLabel')}
                      </div>
                      <div className="text-xs text-titanium-600 dark:text-titanium-400 truncate">
                        {activeStaff?.position || t('staffInactiveStatus')}
                      </div>
                    </div>
                  </div>

                  <form onSubmit={handleUnlockAdmin} className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-titanium-700 dark:text-titanium-300 mb-1.5">
                        {t('enterAdminPin')}
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        autoFocus
                        value={unlockPin}
                        onChange={(e) => setUnlockPin(e.target.value)}
                        placeholder="••••"
                        className="w-full px-3 py-2.5 text-sm bg-white dark:bg-titanium-950 border border-titanium-300 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-500"
                      />
                    </div>

                    {unlockError && (
                      <p className="text-xs font-medium text-red-600 dark:text-red-400">
                        {unlockError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={switching}
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 disabled:opacity-50 rounded-lg transition-colors"
                    >
                      <Unlock className="w-4 h-4" />
                      {switching ? '...' : t('unlockAdminMode')}
                    </button>
                  </form>

                  {isAdmin && (
                    <div className="pt-2 border-t border-titanium-100 dark:border-titanium-800">
                      <button
                        type="button"
                        disabled={switching}
                        onClick={handleEmergencyUnlock}
                        className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 text-xs font-semibold text-titanium-700 dark:text-titanium-200 bg-titanium-100 hover:bg-titanium-200 dark:bg-titanium-800 dark:hover:bg-titanium-700 rounded-lg transition-colors"
                      >
                        <ShieldAlert className="w-4 h-4 text-burgundy-600 dark:text-burgundy-400" />
                        {t('emergencyAdminUnlock')}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>,
          document.body
        )}
    </>
  );
};
