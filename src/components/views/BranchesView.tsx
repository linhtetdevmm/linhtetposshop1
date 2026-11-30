import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Edit3,
  MapPin,
  Percent,
  Phone,
  Plus,
  Search,
  ShoppingCart,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import type { NavTab, ShopBranch } from '../../types/pos';
import { usePos } from '../../context/PosContext';
import { useT } from '../../i18n/translations';

interface BranchesViewProps {
  onNavigate: (tab: NavTab) => void;
}

export const BranchesView: React.FC<BranchesViewProps> = ({ onNavigate }) => {
  const {
    branches,
    activeShopId,
    shop,
    products,
    selectBranch,
    createBranch,
    updateBranchInfo,
    deleteBranch,
    lang,
    showToast,
    adminTargetShopId,
  } = usePos();
  const t = useT(lang);

  const [search, setSearch] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingBranch, setEditingBranch] = useState<ShopBranch | null>(null);
  const [deletingBranch, setDeletingBranch] = useState<ShopBranch | null>(null);
  const [saving, setSaving] = useState(false);

  // Add Form State
  const [newName, setNewName] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newMargin, setNewMargin] = useState(() => String(shop.defaultMarginPercent ?? 25));
  const [copyProducts, setCopyProducts] = useState(true);

  // Edit Form State
  const [editName, setEditName] = useState('');
  const [editSubtitle, setEditSubtitle] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editMargin, setEditMargin] = useState('25');

  const filteredBranches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter(
      (b) =>
        b.shopName.toLowerCase().includes(q) ||
        b.shopSubtitle.toLowerCase().includes(q) ||
        b.phone.toLowerCase().includes(q) ||
        b.address.toLowerCase().includes(q)
    );
  }, [branches, search]);

  const activeBranch = useMemo(
    () => branches.find((b) => b.shopId === activeShopId) || null,
    [branches, activeShopId]
  );

  const openAddModal = () => {
    setNewName('');
    setNewSubtitle(shop.shopSubtitle || 'POS & Inventory Management');
    setNewPhone('');
    setNewAddress('');
    setNewMargin(String(shop.defaultMarginPercent ?? 25));
    setCopyProducts(products.length > 0);
    setShowAddModal(true);
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSaving(true);
    try {
      const createdId = await createBranch({
        shopName: newName.trim(),
        shopSubtitle: newSubtitle.trim(),
        phone: newPhone.trim(),
        address: newAddress.trim(),
        defaultMarginPercent: Number(newMargin) || 25,
        copyProducts,
      });
      if (createdId) {
        setShowAddModal(false);
      }
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (branch: ShopBranch) => {
    setEditingBranch(branch);
    setEditName(branch.shopName);
    setEditSubtitle(branch.shopSubtitle || '');
    setEditPhone(branch.phone || '');
    setEditAddress(branch.address || '');
    setEditMargin(String(branch.defaultMarginPercent ?? 25));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBranch || !editName.trim()) return;
    setSaving(true);
    try {
      const ok = await updateBranchInfo(editingBranch.shopId, {
        shopName: editName.trim(),
        shopSubtitle: editSubtitle.trim(),
        phone: editPhone.trim(),
        address: editAddress.trim(),
        defaultMarginPercent: Number(editMargin) || 25,
      });
      if (ok) {
        setEditingBranch(null);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingBranch) return;
    setSaving(true);
    try {
      const ok = await deleteBranch(deletingBranch.shopId);
      if (ok) {
        setDeletingBranch(null);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSwitch = (branch: ShopBranch) => {
    selectBranch(branch.shopId);
    showToast(`${t('branchSwitchedToast')} (${branch.shopName})`);
  };

  return (
    <div className="space-y-6">
      {/* Top Active Branch Overview Card */}
      <div className="bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-burgundy-50 dark:bg-burgundy-950 border border-burgundy-200 dark:border-burgundy-900 flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5 text-burgundy-700 dark:text-burgundy-300" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-titanium-900 dark:text-titanium-50">
                {t('branchesTitle')}
              </h2>
              <span className="px-2 py-0.5 text-[11px] font-mono-num font-semibold rounded bg-burgundy-50 dark:bg-burgundy-950/70 text-burgundy-800 dark:text-burgundy-200 border border-burgundy-200 dark:border-burgundy-800">
                {branches.length} {lang === 'my' ? 'ဆိုင်' : branches.length === 1 ? 'Shop' : 'Shops'}
              </span>
            </div>
            <p className="text-xs text-titanium-500 dark:text-titanium-400 leading-relaxed">
              {t('branchesSubtitle')}
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-titanium-500 dark:text-titanium-400">
                {t('currentActiveBranch')}:
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {activeBranch?.shopName || shop.shopName}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-titanium-700 dark:text-titanium-200 bg-titanium-100 hover:bg-titanium-200 dark:bg-titanium-800 dark:hover:bg-titanium-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            {t('goToPos')}
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 rounded-lg shadow-xs transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            {t('addBranch')}
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-titanium-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('searchBranchesPlaceholder')}
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100 focus:outline-none focus:border-burgundy-500"
          />
        </div>
        <div className="text-xs text-titanium-500 dark:text-titanium-400 font-mono-num">
          {lang === 'my'
            ? `စုစုပေါင်း ${filteredBranches.length} / ${branches.length} ဆိုင်`
            : `Showing ${filteredBranches.length} of ${branches.length}`}
        </div>
      </div>

      {/* Branch Cards Grid */}
      {filteredBranches.length === 0 ? (
        <div className="bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-xl p-10 text-center text-sm text-titanium-500 dark:text-titanium-400">
          {t('noBranchesFound')}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredBranches.map((branch) => {
            const isActive = branch.shopId === activeShopId && !adminTargetShopId;
            return (
              <div
                key={branch.shopId}
                className={`bg-white dark:bg-titanium-900 rounded-xl p-5 flex flex-col justify-between gap-4 border transition-all ${
                  isActive
                    ? 'border-burgundy-600 dark:border-burgundy-500 ring-2 ring-burgundy-600/15 dark:ring-burgundy-500/20 shadow-sm'
                    : 'border-titanium-200 dark:border-titanium-800 hover:border-burgundy-300 dark:hover:border-titanium-700'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          isActive
                            ? 'bg-burgundy-700 text-white dark:bg-burgundy-600'
                            : 'bg-titanium-100 text-titanium-700 dark:bg-titanium-800 dark:text-titanium-300'
                        }`}
                      >
                        <Store className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-titanium-900 dark:text-titanium-50 truncate">
                          {branch.shopName}
                        </h3>
                        <p className="text-xs text-titanium-500 dark:text-titanium-400 truncate">
                          {branch.shopSubtitle || 'POS & Inventory Management'}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded shrink-0 ${
                        branch.isMain
                          ? 'bg-burgundy-100 dark:bg-burgundy-950 text-burgundy-800 dark:text-burgundy-200 border border-burgundy-200 dark:border-burgundy-800'
                          : 'bg-titanium-100 dark:bg-titanium-800 text-titanium-700 dark:text-titanium-300'
                      }`}
                    >
                      {branch.isMain ? t('mainBranchBadge') : t('subBranchBadge')}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs text-titanium-600 dark:text-titanium-400 pt-1 border-t border-titanium-100 dark:border-titanium-800/80">
                    <div className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-titanium-400 shrink-0" />
                      <span className="font-mono-num truncate">
                        {branch.phone || (lang === 'my' ? 'ဖုန်းနံပါတ် မထည့်ရသေး' : 'No phone set')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-titanium-400 shrink-0" />
                      <span className="truncate">
                        {branch.address || (lang === 'my' ? 'လိပ်စာ မထည့်ရသေး' : 'No address set')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Percent className="w-3.5 h-3.5 text-titanium-400 shrink-0" />
                      <span className="font-mono-num">
                        {t('defaultMargin')}: {branch.defaultMarginPercent}%
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card Actions */}
                <div className="flex items-center justify-between gap-2 pt-3 border-t border-titanium-100 dark:border-titanium-800">
                  {isActive ? (
                    <button
                      type="button"
                      onClick={() => onNavigate('pos')}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-950/80 border border-emerald-200 dark:border-emerald-900 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {t('currentActiveBranch')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSwitch(branch)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Store className="w-3.5 h-3.5" />
                      {t('switchBranch')}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => openEditModal(branch)}
                    title={t('editBranch')}
                    aria-label={t('editBranch')}
                    className="p-2 text-titanium-600 dark:text-titanium-300 bg-titanium-100 hover:bg-titanium-200 dark:bg-titanium-800 dark:hover:bg-titanium-700 rounded-lg transition-colors shrink-0"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>

                  {!branch.isMain && (
                    <button
                      type="button"
                      onClick={() => setDeletingBranch(branch)}
                      title={t('deleteBranch')}
                      aria-label={t('deleteBranch')}
                      className="p-2 text-red-600 dark:text-red-400 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-950/70 rounded-lg transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Branch Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-titanium-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateBranch}
            className="w-full max-w-md bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-2xl p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-titanium-900 dark:text-titanium-50 flex items-center gap-2">
                <Store className="w-4 h-4 text-burgundy-700 dark:text-burgundy-300" />
                {t('addBranch')}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 text-titanium-500 hover:text-titanium-900 dark:hover:text-titanium-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-titanium-700 dark:text-titanium-300 mb-1">
                  {t('shopName')} *
                </label>
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={lang === 'my' ? 'ဥပမာ - ဆိုင်ခွဲ (၂) မန္တလေး' : 'e.g. Branch 2 - Mandalay'}
                  className="w-full px-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-titanium-700 dark:text-titanium-300 mb-1">
                  {t('shopSubtitle')}
                </label>
                <input
                  value={newSubtitle}
                  onChange={(e) => setNewSubtitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-titanium-700 dark:text-titanium-300 mb-1">
                    {t('shopPhone')}
                  </label>
                  <input
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="09..."
                    className="w-full px-3 py-2 text-sm font-mono-num bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-titanium-700 dark:text-titanium-300 mb-1">
                    {t('defaultMargin')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    value={newMargin}
                    onChange={(e) => setNewMargin(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-titanium-700 dark:text-titanium-300 mb-1">
                  {t('shopAddress')}
                </label>
                <input
                  value={newAddress}
                  onChange={(e) => setNewAddress(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100"
                />
              </div>

              {products.length > 0 && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-burgundy-50/60 dark:bg-burgundy-950/30 border border-burgundy-200/80 dark:border-burgundy-900/60 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={copyProducts}
                    onChange={(e) => setCopyProducts(e.target.checked)}
                    className="mt-0.5 rounded border-titanium-300 text-burgundy-700 focus:ring-burgundy-600"
                  />
                  <span className="text-xs text-titanium-700 dark:text-titanium-200 leading-relaxed">
                    {t('copyProductsToBranch')} ({products.length} {t('items')})
                  </span>
                </label>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 text-xs font-medium text-titanium-600 dark:text-titanium-300 bg-titanium-100 dark:bg-titanium-800 rounded-lg"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 disabled:opacity-50 rounded-lg"
              >
                {saving ? '...' : t('addBranch')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Branch Modal */}
      {editingBranch && (
        <div className="fixed inset-0 z-50 bg-titanium-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-2xl p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-titanium-900 dark:text-titanium-50">
                {t('editBranch')}
              </h3>
              <button
                type="button"
                onClick={() => setEditingBranch(null)}
                className="p-1 text-titanium-500 hover:text-titanium-900 dark:hover:text-titanium-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-titanium-700 dark:text-titanium-300 mb-1">
                  {t('shopName')} *
                </label>
                <input
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-titanium-700 dark:text-titanium-300 mb-1">
                  {t('shopSubtitle')}
                </label>
                <input
                  value={editSubtitle}
                  onChange={(e) => setEditSubtitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-titanium-700 dark:text-titanium-300 mb-1">
                    {t('shopPhone')}
                  </label>
                  <input
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-titanium-700 dark:text-titanium-300 mb-1">
                    {t('defaultMargin')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    value={editMargin}
                    onChange={(e) => setEditMargin(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-titanium-700 dark:text-titanium-300 mb-1">
                  {t('shopAddress')}
                </label>
                <input
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg text-titanium-900 dark:text-titanium-100"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingBranch(null)}
                className="px-4 py-2 text-xs font-medium text-titanium-600 dark:text-titanium-300 bg-titanium-100 dark:bg-titanium-800 rounded-lg"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 disabled:opacity-50 rounded-lg"
              >
                {saving ? '...' : t('save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Custom Delete Branch Confirmation Modal */}
      {deletingBranch && (
        <div className="fixed inset-0 z-50 bg-titanium-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-2xl p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-titanium-900 dark:text-titanium-50">
                  {t('confirmDeleteBranchTitle')}
                </h3>
                <p className="text-xs font-semibold text-burgundy-700 dark:text-burgundy-300">
                  {deletingBranch.shopName}
                </p>
                <p className="text-xs text-titanium-600 dark:text-titanium-400 leading-relaxed">
                  {t('confirmDeleteBranchDesc')}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingBranch(null)}
                className="px-4 py-2 text-xs font-medium text-titanium-600 dark:text-titanium-300 bg-titanium-100 dark:bg-titanium-800 rounded-lg"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg"
              >
                {saving ? '...' : t('deleteBranch')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
