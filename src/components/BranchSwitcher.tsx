import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  MapPin,
  Plus,
  Search,
  Store,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { useT } from '../i18n/translations';

interface BranchSwitcherProps {
  onOpenBranches: () => void;
}

export const BranchSwitcher: React.FC<BranchSwitcherProps> = ({ onOpenBranches }) => {
  const {
    branches,
    activeShopId,
    selectBranch,
    shop,
    lang,
    showToast,
    adminTargetShopId,
    effectivePermissions,
  } = usePos();
  const t = useT(lang);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  const filteredBranches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter(
      (b) =>
        b.shopName.toLowerCase().includes(q) ||
        b.shopSubtitle.toLowerCase().includes(q) ||
        b.address.toLowerCase().includes(q) ||
        b.phone.toLowerCase().includes(q)
    );
  }, [branches, query]);

  const activeBranch = useMemo(
    () => branches.find((b) => b.shopId === activeShopId) || null,
    [branches, activeShopId]
  );

  const handlePickBranch = (shopId: string, shopName: string) => {
    setOpen(false);
    if (shopId === activeShopId && !adminTargetShopId) return;
    selectBranch(shopId);
    showToast(`${t('branchSwitchedToast')} (${shopName})`);
  };

  if (!effectivePermissions.switchBranches) {
    return (
      <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-burgundy-50/70 dark:bg-titanium-800/70 border border-burgundy-200/70 dark:border-titanium-700 text-burgundy-900 dark:text-burgundy-200 max-w-[200px] sm:max-w-[250px]">
        <Store className="w-4 h-4 text-burgundy-700 dark:text-burgundy-300 shrink-0" />
        <span className="text-xs sm:text-sm font-semibold truncate">
          {activeBranch?.shopName || shop.shopName}
        </span>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        title={t('allBranchesDropdown')}
        className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-burgundy-50/90 hover:bg-burgundy-100/90 dark:bg-titanium-800/90 dark:hover:bg-titanium-800 border border-burgundy-200/80 dark:border-titanium-700 text-burgundy-900 dark:text-burgundy-200 transition-colors max-w-[200px] sm:max-w-[250px]"
      >
        <Store className="w-4 h-4 text-burgundy-700 dark:text-burgundy-300 shrink-0" />
        <span className="text-xs sm:text-sm font-semibold truncate">
          {activeBranch?.shopName || shop.shopName}
        </span>
        {branches.length > 1 && (
          <span className="hidden xs:inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-mono-num font-bold rounded bg-burgundy-700 text-white dark:bg-burgundy-500 leading-none shrink-0">
            {branches.length}
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 text-burgundy-600 dark:text-titanium-400 shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t('allBranchesDropdown')}
          className="absolute left-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-700 rounded-xl shadow-xl z-50 overflow-hidden"
        >
          {/* Popover Header */}
          <div className="px-3.5 py-2.5 border-b border-titanium-100 dark:border-titanium-800 flex items-center justify-between gap-2 bg-titanium-50/70 dark:bg-titanium-950/60">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-titanium-800 dark:text-titanium-100">
              <Building2 className="w-3.5 h-3.5 text-burgundy-700 dark:text-burgundy-300" />
              <span>{t('allBranchesDropdown')}</span>
            </div>
            <span className="text-[11px] font-mono-num font-medium text-titanium-500 dark:text-titanium-400">
              {branches.length} {lang === 'my' ? 'ဆိုင်' : branches.length === 1 ? 'shop' : 'shops'}
            </span>
          </div>

          {/* Search Bar */}
          <div className="p-2.5 border-b border-titanium-100 dark:border-titanium-800">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-titanium-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('searchBranchesPlaceholder')}
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-500"
              />
            </div>
          </div>

          {/* Branch List */}
          <div className="max-h-72 overflow-y-auto divide-y divide-titanium-100 dark:divide-titanium-800/80">
            {filteredBranches.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-titanium-500 dark:text-titanium-400">
                {t('noBranchesFound')}
              </div>
            ) : (
              filteredBranches.map((b) => {
                const isActive = b.shopId === activeShopId && !adminTargetShopId;
                return (
                  <button
                    key={b.shopId}
                    type="button"
                    onClick={() => handlePickBranch(b.shopId, b.shopName)}
                    className={`w-full px-3.5 py-2.5 text-left flex items-start justify-between gap-2.5 transition-colors ${
                      isActive
                        ? 'bg-burgundy-50/90 dark:bg-burgundy-950/50'
                        : 'hover:bg-titanium-50 dark:hover:bg-titanium-800/60'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-xs font-semibold truncate ${
                            isActive
                              ? 'text-burgundy-900 dark:text-burgundy-200'
                              : 'text-titanium-900 dark:text-titanium-100'
                          }`}
                        >
                          {b.shopName}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-semibold rounded shrink-0 leading-none ${
                            b.isMain
                              ? 'bg-burgundy-100 dark:bg-burgundy-900/70 text-burgundy-800 dark:text-burgundy-200'
                              : 'bg-titanium-100 dark:bg-titanium-800 text-titanium-600 dark:text-titanium-300'
                          }`}
                        >
                          {b.isMain ? t('mainBranchBadge') : t('subBranchBadge')}
                        </span>
                      </div>
                      {(b.address || b.phone) && (
                        <div className="flex items-center gap-1 text-[11px] text-titanium-500 dark:text-titanium-400 truncate">
                          <MapPin className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            {[b.address, b.phone].filter(Boolean).join(' · ')}
                          </span>
                        </div>
                      )}
                    </div>
                    {isActive && (
                      <Check className="w-4 h-4 text-burgundy-700 dark:text-burgundy-300 shrink-0 mt-0.5" />
                    )}
                  </button>
                );
              })
            )}
          </div>

          {/* Footer Management Link */}
          <div className="p-2 border-t border-titanium-100 dark:border-titanium-800 bg-titanium-50/70 dark:bg-titanium-950/60">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenBranches();
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-burgundy-800 dark:text-burgundy-200 bg-burgundy-50 hover:bg-burgundy-100 dark:bg-burgundy-950/60 dark:hover:bg-burgundy-900/60 border border-burgundy-200 dark:border-burgundy-800 rounded-lg transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('manageAllBranches')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
